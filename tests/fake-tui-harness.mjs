// Estúdio falso para a TUI de Claude Code e Codex (E4/E6). Faz o papel do pty: recebe o pedido /api/pty, roda os hooks
// DE VERDADE (plugin/hub/ponte-tui.mjs, com o BATUTA_PONTE que o worker mandou) como o harness rodaria, e entrega pelo
// canal batuta de verdade (mcp-batuta.mjs) ou por uma resposta com bloco json no transcript.
// Cenário: { entregar: 'canal'|'resposta', resultado, semPonte, morrerNaPrimeira, cota, sessionId, vivoAntes, morteLenta,
// telaFalha, reabertoPorFora, perderEnters (o texto colado espera o Enter na caixa, e os N primeiros se perdem) }. Como o Estúdio, recusa (409) abrir um id cujo terminal ainda está vivo.
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ACENO, rodarAgenteTui } from '../plugin/hub/lib/worker-tui.mjs';

const PONTE = fileURLToPath(new URL('../plugin/hub/ponte-tui.mjs', import.meta.url));
const CANAL = fileURLToPath(new URL('../plugin/hub/mcp-batuta.mjs', import.meta.url));

export async function rodarFake({ motor, cenario = {}, espera = 30, retomar = null, base = null, papel = 'reviewer', parar = null }) {
  const raiz = base || mkdtempSync(join(tmpdir(), 'agy-tuif-'));
  const cwd = join(raiz, 'wt'); const runDir = join(raiz, `run-${Date.now()}`);
  mkdirSync(cwd, { recursive: true }); mkdirSync(runDir, { recursive: true });
  const transcript = join(raiz, `transcript-${Date.now()}.jsonl`);
  writeFileSync(transcript, '');
  const pedidos = []; const colados = [];
  let caixa = null; let perdidos = 0;
  let menu = false; let iniciado = false; let entersNoMenu = 0; let fimDoAceno = 0; let tarefaEm = 0;
  let vivo = !!cenario.vivoAntes; let codigo = null; let telaFalha = 0; let reaberto = false; let mortoLido = 0; let encerrados = 0; let tela = '> '; let ponte = null; let sessionIdFake = cenario.sessionId || null; let entregou = false;
  const hook = (entrada) => spawnSync(process.execPath, [PONTE], { input: JSON.stringify(entrada), encoding: 'utf8', windowsHide: true, env: { ...process.env, BATUTA_PONTE: ponte } });
  const envCanal = (args) => {
    const i = args.indexOf('--mcp-config');
    return JSON.parse(readFileSync(args[i + 1], 'utf8')).mcpServers.batuta.env;
  };
  const entregar = () => {
    if (entregou) return;
    entregou = true;
    if (cenario.entregar === 'canal') {
      const env = envCanal(pedidos.at(-1).args);
      const chamada = spawnSync(process.execPath, [CANAL], { cwd, input: `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'entregar_resultado', arguments: { resultado: cenario.resultado } } })}\n`, encoding: 'utf8', windowsHide: true, env: { ...process.env, ...env } });
      if (chamada.status !== 0) throw new Error(`canal falhou: ${chamada.stderr}`);
      hook({ hook_event_name: 'Stop', last_assistant_message: 'entregue pelo canal', transcript_path: transcript });
    } else if (cenario.entregar === 'resposta') {
      appendFileSync(transcript, `${JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: `pronto\n\`\`\`json\n${JSON.stringify(cenario.resultado)}\n\`\`\`` }] } })}\n`);
      hook({ hook_event_name: 'Stop', transcript_path: transcript });
    } else hook({ hook_event_name: 'Stop', last_assistant_message: 'terminei', transcript_path: transcript });
  };
  const srv = createServer((req, res) => {
    let corpo = ''; req.on('data', (d) => { corpo += d; });
    req.on('end', () => {
      const b = corpo ? JSON.parse(corpo) : {};
      const responder = (o) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
      if (req.url === '/api/pty' && req.method === 'POST') {
        if (vivo) { res.statusCode = 409; return responder({ erro: 'terminal já está rodando', vivo: true }); }
        pedidos.push(b); vivo = true; codigo = null; tela = '> '; ponte = b.env?.BATUTA_PONTE;
        const a = b.args;
        if (motor === 'claude') sessionIdFake = a[a.indexOf('--session-id') + 1] && a.includes('--session-id') ? a[a.indexOf('--session-id') + 1] : a[a.indexOf('--resume') + 1];
        else sessionIdFake = a[0] === 'resume' ? a[1] : (sessionIdFake || randomUUID());
        // Codex 0.180 (medido): a pasta não confiável abre um menu, e o SessionStart só dispara com a primeira mensagem.
        if (cenario.codex180) { tela = `Folder access\n${cwd}\n› ${cenario.menuPasta || '1. Open restricted'}\n  2. Back to Agent Command Center\nenter continue · esc back`; menu = true; iniciado = false; return responder({ ok: true }); }
        if (!cenario.semPonte) hook({ hook_event_name: 'SessionStart', session_id: sessionIdFake, source: a.includes('--resume') || a[0] === 'resume' ? 'resume' : 'startup', transcript_path: transcript });
        return responder({ ok: true });
      }
      if (req.url.startsWith('/api/pty/tela')) {
        // Estúdio ocupado (timeout, 500) com o pty vivo: não é queda.
        if (vivo && telaFalha > 0) { telaFalha--; res.statusCode = 500; return responder({ erro: 'estúdio ocupado' }); }
        const r = { vivo, tela, codigo, fim: vivo ? null : 'x' };
        // O card reabriu a sessão (--resume) logo depois da queda (na n-ésima leitura do pty morto): o POST seguinte do
        // worker com o mesmo id dá 409.
        if (!vivo && cenario.reabertoPorFora && !reaberto && !encerrados && ++mortoLido >= cenario.reabertoPorFora) { reaberto = true; vivo = true; codigo = null; hook({ hook_event_name: 'SessionStart', session_id: sessionIdFake, source: 'resume', transcript_path: transcript }); }
        return responder(r);
      }
      if (req.url === '/api/pty/encerrar') {
        encerrados++;
        // O kill do pty é assíncrono: o processo pode seguir vivo um tempo (SIGHUP ignorado, árvore no Windows).
        if (cenario.morteLenta) setTimeout(() => { vivo = false; }, cenario.morteLenta); else vivo = false;
        return responder({ ok: true });
      }
      if (req.url === '/api/pty/escrever') {
        if (!vivo) { res.statusCode = 409; return responder({ erro: 'terminal encerrado' }); }
        if (b.dados === '\r' && menu) { menu = false; entersNoMenu++; tela += '\n>_ OpenAI Codex\n› Ask Codex to do anything'; return responder({ ok: true }); }
        if (b.dados === '\r' && (caixa === null || perdidos++ < cenario.perderEnters)) return responder({ ok: true });
        const texto = b.dados === '\r' ? caixa : String(b.dados).replace(/^\x1b\[200~/, '').replace(/\x1b\[201~$/, '');
        if (b.dados !== '\r') colados.push(texto);
        if (cenario.perderEnters && b.dados !== '\r') { caixa = texto; tela += `\n› ${texto}`; return responder({ ok: true }); }
        caixa = null;
        if (cenario.codex180) {
          if (cenario.semPonte) return responder({ ok: true });
          if (!iniciado) { iniciado = true; hook({ hook_event_name: 'SessionStart', session_id: sessionIdFake, source: 'startup', transcript_path: transcript }); }
          if (texto === ACENO) { hook({ hook_event_name: 'UserPromptSubmit', prompt: texto }); setTimeout(() => { fimDoAceno = Date.now(); hook({ hook_event_name: 'Stop', last_assistant_message: 'pronto', transcript_path: transcript }); }, 2500); return responder({ ok: true }); }
          tarefaEm ||= Date.now();
        }
        hook({ hook_event_name: 'UserPromptSubmit', prompt: texto });
        if (texto.includes('Sua tarefa completa')) {
          hook({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git push origin main' }, cwd });
          if (cenario.morrerNaPrimeira && pedidos.length === 1) { vivo = false; codigo = 1; return responder({ ok: true }); }
          if (cenario.telaFalha) telaFalha = cenario.telaFalha;
          if (cenario.cota) { tela = `> \n${cenario.cota}\n`; hook({ hook_event_name: 'Stop', last_assistant_message: cenario.cota }); return responder({ ok: true }); }
        }
        if (cenario.telaFinal && texto.includes('Sua tarefa completa')) tela = cenario.telaFinal; // o que ficou no fim do fluxo do terminal
        entregar();
        return responder({ ok: true });
      }
      return responder({ ok: true });
    });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const estudio = { base: `http://127.0.0.1:${srv.address().port}`, token: 't' };
  try {
    const o = { papel, nome: papel, motor, cwd, runDir, prompt: 'P', promptNovo: 'P', ptyId: `x.review-1.${papel}-${Date.now()}`, permissoes: { leitura: [cwd, runDir], escrita: [runDir], mcp: [] }, watchdog: { sem_evento_min: 1, max_min: 2, relancamentos: 2, abrir_s: espera }, modelo: motor === 'claude' ? 'sonnet' : 'gpt-6-luna', esforco: 'medium', ...(retomar ? { retomar: { sessionId: retomar } } : {}), ...(parar ? { parar } : {}) };
    const res = await rodarAgenteTui(o, estudio);
    return { res, pedidos, colados, runDir, sessionIdFake, base: raiz, entersNoMenu, fimDoAceno, tarefaEm, perdidos };
  } finally { srv.close(); }
}
