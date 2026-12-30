// Executor "tui": roda o agente como a TUI real do agy dentro do Estúdio (node-pty), visível e interativa.
// Mesma interface do rodarAgente (ACP). O hub cola a tarefa no terminal (sem teclado/foco), acompanha pelo
// transcript do agy e cobra o resultado.json. Permissões: listas allow/deny do próprio agy via --settings.
import { closeSync, copyFileSync, existsSync, openSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { agora, anexarJsonl, gravarJson, gravarTexto, lerJson, lerJsonl } from './util.mjs';
import { alertar } from './alertas.mjs';
import { encerrarProcessosEm } from './processos.mjs';
import { execFileSync } from 'node:child_process';
import { agyBin, mcpServer } from './acp.mjs';
import { HARNESS_TUI, NIVEIS_HARNESS, TELA, arqReabrir, canalDoHarness, prepararHarness, telaOcupada } from './harness-tui.mjs';
import { passosDaPonte, ultimaResposta } from './ponte-tui.mjs';
import { mascarar } from './mascarar.mjs';
import { idsPlanoDoRun, recusaNoTexto, validarObjeto } from './resultado.mjs';
import { COTA, INFO_MOTORES, ajustarEsforco, avisoDeCota, niveisAgy, resetDaCota, separarSufixoAgy, textoPersona } from './motores.mjs';
import { randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { gravarArquivoDeSegredos, notaDeSegredos, semSegredos } from './segredos.mjs';
import { registrarSessaoCanal, removerSessaoCanal, garantirCanalAgy } from './canal-sessao.mjs';
import { cobrancaEntrega, LEMBRETE_ENTREGA } from './canal.mjs';
import { entregaDoRun } from './resultado.mjs';
import { PERSONA } from './papeis.mjs';
import { decidir } from './policy.mjs';
import { explicarNegacao } from './aviso-negacao.mjs';

/** Ids de modelo do `agy models` (o esforço vem no fim do id). Vazio se não deu para listar. */
export function idsModelosAgy() {
  try {
    const [bin, ...pre] = agyBin();
    const out = execFileSync(bin, [...pre, 'models'], { encoding: 'utf8', windowsHide: true, timeout: 45000, stdio: ['ignore', 'pipe', 'ignore'] });
    return out.split(/\r?\n/).map((l) => l.trim().split(/\s+/)[0]).filter((m) => /^[A-Za-z0-9][\w.-]+$/.test(m));
  } catch { return []; }
}

/**
 * Argumentos de modelo e esforço para a TUI do agy. Com esforço, vai o modelo base + --effort com o nível que o modelo
 * aceita (o agy recusa "--model x-medium --effort high"). Sem esforço, o id como está.
 */
export function argsModeloAgy(modelo, esforco, ids) {
  if (!modelo) return { args: esforco ? ['--effort', esforco] : [], esforco: esforco || null };
  if (!esforco) return { args: ['--model', modelo], esforco: separarSufixoAgy(modelo).esforco };
  const { base } = separarSufixoAgy(modelo);
  const niveis = niveisAgy(base, ids);
  if (!ids.length) return { args: ['--model', base, '--effort', esforco], esforco }; // sem lista: tenta como pedido
  if (!niveis.length) return { args: ['--model', modelo], esforco: null }; // modelo sem níveis (fixo)
  const nivel = ajustarEsforco(esforco, niveis);
  return { args: ['--model', base, '--effort', nivel], esforco: nivel, niveis };
}

// Erro de sistema num comando do agente (sandbox/permissão): é ambiente, não código do agente.
const NEGADO_SISTEMA = /EPERM|operation not permitted|UnauthorizedAccess|Access is denied|acesso (?:ao caminho .* )?negado|EACCES/i;

const ERRO_API = /⚠\s*([A-Z_]+)\s*\(code (\d{3})\)/;
// Ocioso = rodapé "? for shortcuts" (trabalhando mostra "esc to cancel"). Na abertura também vale "Auto mode:".
const PRONTO = /for shortcuts|Auto mode: edits/i;
const PERGUNTA = /Allow (calling this tool|access to this (file|URL))\?|Do you want to (proceed|allow)/i;
const NEGAR_CMD = ['git push', 'git pull', 'git fetch', 'git commit', 'git merge', 'git rebase', 'git reset', 'git checkout', 'git switch', 'git stash', 'git clean', 'git tag', 'git remote', 'git worktree', 'gh', 'rm', 'rmdir', 'del', 'Remove-Item', 'curl', 'wget', 'Invoke-WebRequest', 'Invoke-RestMethod', 'ssh', 'scp', 'npm publish', 'format', 'shutdown'];
/** Passo do transcript do agy → evento do run, com o texto mascarado antes de cortar (null = não vira evento). */
export function eventoDoTranscript(s, segredos = []) {
  if (s.type === 'USER_INPUT') return null;
  // Segredo conhecido da sessão (senha da conta de teste, token do app) sai pelo valor exato, antes de cortar.
  const limpar = (t) => mascarar(segredos?.length ? semSegredos(t, segredos) : t);
  if (s.type === 'PLANNER_RESPONSE' && s.content) return { tipo: 'texto', mascarado: true, trecho: limpar(s.content).slice(-1500) };
  const linhas = (t) => limpar(String(t).slice(0, 20000)).split('\n').filter((l) => l.trim() && !/^(Created|Completed) At/.test(l));
  const passo = { tipo: 'passo', ferramenta: s.type, titulo: linhas(s.content || s.error || s.type)[0]?.slice(0, 140) || s.type };
  if (s.status !== 'ERROR') return { ...passo, status: 'completed' };
  return { ...passo, status: 'failed', erro: linhas(s.erro || s.content || s.error || '').join('\n').slice(0, 600) }; // o motivo inteiro: o relatório de erros soma por ele
}
/**
 * O agy não achou a persona e abriu no agente padrão: não cria a conversa, e a TUI nunca fica "pronta" para o hub. Esperar os
 * 90 s e repetir não resolve; é o plugin do agy ausente ou desligado.
 */
export const semPersona = (log, persona) => String(log || '').includes(`Agent "${persona}" not found`);
export const avisoSemPersona = (persona) => `o agy não achou a persona ${persona}: o plugin agy-sdlc está ausente ou desligado no agy. Confira com "agy agents"; ligue com "agy plugin enable agy-sdlc" ou rode o doctor --fix do hub`;
/**
 * Pedido de permissão aberto na TUI do agy, lido do log dela ("Surfacing tool confirmation ... at step 8" sem o "Responding ...
 * stepIdx=8" depois; no Esc do agy 1.6.5, "Interrupt cleared pending tool confirmation", sem o passo). → número do passo, ou null. Só o trecho da última abertura conta: o pedido de uma TUI que caiu não vale.
 */
export function permissaoAberta(log) {
  const t = String(log || '');
  const abertos = new Set();
  for (const m of t.slice(Math.max(0, t.lastIndexOf('Launching CLI mode'))).matchAll(/Surfacing tool confirmation: .*? at step (\d+)|Responding to tool confirmation: .*?stepIdx=(\d+)|Interrupt cleared pending tool confirmation/g)) { if (m[1]) abertos.add(Number(m[1])); else if (m[2]) abertos.delete(Number(m[2])); else abertos.clear(); }
  return abertos.size ? [...abertos].at(-1) : null;
}
/**
 * Chamadas da última resposta que ainda não têm resultado: [{ passo, cmd }] (cmd null: não é comando de shell). As chamadas de uma resposta ocupam os passos
 * seguintes a ela, na ordem. O pedido na tela é de um destes. Sai da transcrição, que fica fora da área do agente: o log da TUI
 * fica na pasta do run, onde o agente grava, e sozinho não basta para dizer qual comando se aprova.
 */
export function comandosPendentes(passos) {
  const r = passos.filter((s) => s.type === 'PLANNER_RESPONSE' && Array.isArray(s.tool_calls) && s.tool_calls.length && Number.isInteger(s.step_index)).at(-1);
  if (!r) return [];
  const feitos = new Set(passos.filter((s) => s !== r).map((s) => s.step_index));
  return r.tool_calls.map((c, i) => ({ passo: r.step_index + 1 + i, cmd: c?.name === 'run_command' ? String(valorDoArg(c.args?.CommandLine)) : null })).filter((c) => !feitos.has(c.passo));
}
const MENU_DE_COMANDO = /1\.\s*Yes, run command/i;
/** Rodapé do agy livre: sempre no começo da linha. A status line não serve, porque não diz se há pergunta aberta. */
const RODAPE_LIVRE = /^[ \t]*\? for shortcuts/gm;
/**
 * A última pergunta do agy que está na tela, ou null. A tela é o fluxo do terminal, e a pergunta já respondida continua nela.
 *   respondida: o rodapé livre foi desenhado depois dela.
 *   livre: e ele é o último rodapé, sem "esc to cancel" depois. Só isto autoriza um Enter: na dúvida ele aprovaria a pergunta.
 */
export function perguntaNaTela(tela, res = [PERGUNTA, MENU_DE_COMANDO]) {
  const t = String(tela || '').replace(/\r/g, '\n');
  const ultima = (re, de = 0) => Math.max(-1, ...[...t.matchAll(re)].map((m) => m.index).filter((i) => i >= de));
  const em = Math.max(...res.map((re) => ultima(new RegExp(re.source, 'gi'))));
  if (em < 0) return null;
  const livre = ultima(RODAPE_LIVRE, em);
  return { respondida: livre >= 0, livre: livre > ultima(/esc to (?:cancel|interrupt)/gi, em) };
}
/** Endereço da pergunta "Allow access to this URL?" (agy 1.6.5), se ela é a última da tela: está na linha acima dela. */
export function enderecoPedido(tela) {
  const m = [...String(tela || '').matchAll(/([^\s]+)\s*\r?\n\s*Allow access to this URL\?/g)].at(-1);
  return m && !/\n\s*\S*\s*1\.\s*Yes, run command/i.test(String(tela).slice(m.index)) ? m[1].slice(0, 200) : null;
}
/** Argumento da chamada no transcript: o agy grava cada valor como JSON (`"\"node --test\""`). */
const valorDoArg = (v) => { if (typeof v !== 'string') return v ?? ''; try { const x = JSON.parse(v); return typeof x === 'string' ? x : v; } catch { return v; } };
/** Nome e título de uma chamada de ferramenta do agy, no formato que o modo ACP já grava. */
function chamadaDoAgy(c) {
  const a = c?.args || {};
  if (c?.name === 'call_mcp_tool') {
    const servidor = String(valorDoArg(a.ServerName)).replace(/_[0-9a-f]{8}$/, ''); // o agy põe um hash no nome do servidor
    return { ferramenta: c.name, titulo: `MCP Tool ${servidor ? `${servidor}__` : ''}${valorDoArg(a.ToolName)}` };
  }
  return { ferramenta: String(c?.name || ''), titulo: String(valorDoArg(a.CommandLine ?? a.Path ?? a.AbsolutePath ?? a.TargetFile ?? '')) };
}
/**
 * Passos do transcript a partir de `desde` → eventos. O agy grava todo resultado de ferramenta como GENERIC ("Command exited
 * with code 0."), sem dizer qual foi; o nome e o comando estão nas `tool_calls` da resposta anterior, na mesma ordem. Sem
 * casar os dois, o e2e que rodou a suíte parecia "sem execução". Recebe a lista inteira: a chamada pode ter vindo no lote anterior.
 */
export function eventosDoTranscript(passos, desde = 0, segredos = []) {
  const eventos = [];
  let fila = [];
  passos.forEach((s, i) => {
    let ev = eventoDoTranscript(s, segredos);
    if (s.type === 'PLANNER_RESPONSE') fila = Array.isArray(s.tool_calls) ? [...s.tool_calls] : [];
    else if (s.type === 'GENERIC' && fila.length) {
      // Só comando terminado tem código de saída, e só ele vale como comando rodado: um resultado fora de ordem, ou o comando que
      // ficou em segundo plano, não vira evidência da chamada errada. Falha casa com a primeira da fila (não conta como evidência).
      const ehComando = Number.isInteger(s.exit_code) || /(^|\n)Command exited with code/.test(String(s.content || ''));
      const k = s.status === 'ERROR' ? 0 : fila.findIndex((c) => (c?.name === 'run_command') === ehComando);
      if (k >= 0) {
        const { ferramenta, titulo } = chamadaDoAgy(fila.splice(k, 1)[0]);
        // Na falha o título fica com o erro, que é o que explica o passo.
        if (ferramenta) ev = { ...ev, ferramenta, ...(titulo && ev.status !== 'failed' ? { titulo: mascarar(segredos?.length ? semSegredos(titulo, segredos) : titulo).replace(/\s+/g, ' ').slice(0, 300) } : {}) };
      }
    }
    if (ev && i >= desde) eventos.push(ev);
  });
  return eventos;
}
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
/**
 * Primeira mensagem ao Codex. A partir da 0.180 ele só dispara o SessionStart com a primeira mensagem, e o hub não manda a tarefa
 * sem esse sinal. Esta não pede nada: se os hooks não estiverem ativos, nenhuma ferramenta roda e a sessão fecha.
 */
export const ACENO = 'Sessão aberta pelo hub. Responda só "pronto", sem usar nenhuma ferramenta: a tarefa vem na próxima mensagem.';
/**
 * Em que ponto da abertura o Codex está: 'pasta' (a tela "Folder access" com "Open restricted" marcado), 'caixa' (pronto para
 * digitar) ou null. "Open restricted" é o que o hub quer: config, hooks e regras do repositório seguem desligados e a confiança
 * salva não muda. Outra opção marcada: ninguém aperta nada. O texto vem sem espaço quando a TUI o escreve movendo o cursor.
 */
export function aberturaDoCodex(tela) {
  const s = String(tela || '').slice(-4000).replace(/\s+/g, '').toLowerCase();
  const pasta = s.lastIndexOf('folderaccess'); const caixa = s.lastIndexOf('askcodextodoanything');
  if (pasta > caixa) return s.indexOf('›1.openrestricted', pasta) >= 0 ? 'pasta' : null;
  return caixa >= 0 ? 'caixa' : null;
}
const BRAIN = () => join(homedir(), '.gemini', 'antigravity-cli', 'brain');

/** Estúdio no ar para o projeto? Devolve { base, token } ou null. */
export async function estudioDoProjeto(repo) {
  let r;
  try { r = lerJson(join(repo, '.agy-sdlc', 'estudio-servidor.json'), null); } catch { return null; }
  if (!r?.url || !r?.pid) return null;
  try { process.kill(r.pid, 0); } catch { return null; }
  const u = new URL(r.url);
  const base = `${u.protocol}//${u.host}`;
  // O Estúdio pode estar ocupado abrindo outros terminais (devs em paralelo): ocupado não é fora do ar.
  for (let i = 0; i < 3; i++) {
    try { const x = await fetch(`${base}/`, { signal: AbortSignal.timeout(5000) }); if (x.status === 200) return { base, token: u.searchParams.get('t') }; } catch { /* tenta de novo */ }
    await new Promise((ok) => setTimeout(ok, 800));
  }
  return null;
}

/** Marca a pasta como confiável (trustedWorkspaces) para a TUI não parar na pergunta yes/no. */
// Vários devs abrem juntos e o próprio agy também grava esse arquivo: uma trava curta (arquivo criado com 'wx')
// serializa os hubs, e depois de gravar relê para conferir; se outro escritor apagou, grava de novo.
export function confiarPasta(pasta) {
  const arq = join(homedir(), '.gemini', 'antigravity-cli', 'settings.json');
  const trava = `${arq}.agy-sdlc.lock`;
  const norm = (p) => String(p).replace(/[\\/]+$/, '').toLowerCase();
  const tem = () => { try { const l = lerJson(arq, {}).trustedWorkspaces; return Array.isArray(l) && l.some((p) => norm(p) === norm(pasta)); } catch { return false; } };
  const limite = Date.now() + 30000; // máquina carregada com vários devs abrindo juntos
  while (Date.now() < limite && !tem()) {
    let fd = null;
    try { fd = openSync(trava, 'wx'); } catch {
      // Trava de outro hub: espera um pouco; trava velha (> 10 s) é de um processo que caiu.
      try { if (Date.now() - statSync(trava).mtimeMs > 10000) unlinkSync(trava); } catch { /* ok */ }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150 + Math.floor(Math.random() * 200));
      continue;
    }
    try {
      let s = {};
      // Leitura falhou (arquivo pela metade, gravado pelo próprio agy): solta a trava e tenta de novo.
      try { s = lerJson(arq, {}); } catch { continue; }
      const lista = Array.isArray(s.trustedWorkspaces) ? s.trustedWorkspaces : [];
      if (!lista.some((p) => norm(p) === norm(pasta))) {
        try { if (existsSync(arq)) copyFileSync(arq, `${arq}.bak-agy-sdlc`); } catch { /* sem backup */ }
        s.trustedWorkspaces = [...lista, pasta];
        // No Windows a troca do arquivo falha (EPERM/EBUSY) se outro processo o lê nesse instante: tenta de novo.
        try { gravarJson(arq, s); } catch { continue; }
      }
    } finally { try { closeSync(fd); unlinkSync(trava); } catch { /* ok */ } }
  }
}

/**
 * Mesma interface do rodarAgente. `o.retomar = { sessionId }`: abre a TUI com `--conversation <sessionId>` e manda
 * `o.prompt` (a correção); não abriu: evento `sessao_nao_retomada` e conversa nova com `o.promptNovo`. Devolve `retomada`.
 */
export async function rodarAgenteTui(o, estudio) {
  const ptyId = o.ptyId || `${o.nome}.${Date.now()}`;
  const info = { retomada: false };
  try { return { ...(await rodarSessaoTui({ ...o, ptyId }, estudio, info)), retomada: info.retomada }; } catch (e) {
    // Erro no meio (disco cheio, EPERM) não deixa a TUI do agente aberta.
    await fetch(`${estudio.base}/api/pty/encerrar`, { method: 'POST', headers: { 'x-estudio-token': estudio.token, 'content-type': 'application/json' }, body: JSON.stringify({ id: ptyId }), signal: AbortSignal.timeout(15000) }).catch(() => {});
    throw e;
  } finally { if (o.canal !== false) removerSessaoCanal({ cwd: o.cwd, runDir: o.runDir }); }
}

async function rodarSessaoTui(o, estudio, info) {
  const { papel, nome, cwd, runDir } = o;
  const wd = { sem_evento_min: 8, cutucadas: 2, relancamentos: 2, max_min: 90, ...(o.watchdog || {}) };
  const persona = o.persona || PERSONA[papel];
  const eventos = join(runDir, 'eventos.jsonl');
  const resultadoArq = join(runDir, 'resultado.json');
  const logArq = join(runDir, 'agy-tui.log');
  const settingsArq = join(runDir, 'agy-settings.json');
  const canalAtivo = o.canal !== false;
  const token = canalAtivo ? randomBytes(16).toString('hex') : null;
  const canalScript = fileURLToPath(new URL('../mcp-batuta.mjs', import.meta.url));
  let canalRegistrado = false;
  // E4/E6: Claude Code e Codex. O canal vai por sessão (env do servidor batuta), sem registro por pasta.
  const motor = o.motor || 'agy';
  const harness = HARNESS_TUI.includes(motor);
  try { unlinkSync(join(runDir, 'entrega-canal.json')); } catch { /* sem entrega anterior */ }
  if (canalAtivo && harness) canalRegistrado = true;
  else if (canalAtivo) {
    try {
      garantirCanalAgy({ script: canalScript });
      registrarSessaoCanal({ cwd, runDir, papel, token });
      canalRegistrado = true;
    } catch (e) { anexarJsonl(eventos, { tipo: 'erro', fase: 'canal', erro: e.message }); }
  }
  if (!canalRegistrado) { try { unlinkSync(join(runDir, 'entrega-canal.json')); } catch { /* sem entrega anterior */ } }
  const { ptyId } = o;
  const sessao = { papel, nome, persona, motor, cwd, commitInicio: o.commitInicio || null, modo: 'tui', pty: ptyId, modelo: o.modelo || null, esforco: null, inicio: agora(), fim: null, sessionId: null, cutucadas: 0, relancamentos: 0 };
  // Persona: Claude Code e Codex não carregam personas por nome; vai no começo da tarefa (como no ACP). Conversa retomada já a tem.
  if (harness) {
    const comPersona = (t) => `${textoPersona(persona)}\n\n---\n\n${t}`;
    o = { ...o, prompt: o.retomar?.sessionId ? o.prompt : comPersona(o.prompt), promptNovo: o.promptNovo ? comPersona(o.promptNovo) : o.promptNovo };
  }
  const salvarSessao = () => gravarJson(join(runDir, 'sessao.json'), sessao);
  // Pedidos do controle.jsonl já atendidos: os que a sessão anterior deste run leu (troca, mensagem). Run novo começa
  // do zero: o que o dono gravou enquanto a sessão abria vale para ela.
  const controleArq = join(runDir, 'controle.jsonl');
  let anterior = null;
  try { anterior = lerJson(join(runDir, 'sessao.json'), null); } catch { anterior = {}; }
  sessao.controleLidos = !anterior ? 0 : Number.isInteger(anterior.controleLidos) ? anterior.controleLidos : lerJsonl(controleArq).length;
  // G7: o agente da TUI lê o prompt.md; o segredo (token do Estúdio) vai por um arquivo fora do runDir e o prompt só diz onde.
  const comSegredos = o.segredos?.length && o.arquivoSegredos;
  if (comSegredos) gravarArquivoDeSegredos(o.arquivoSegredos, o.segredos);
  const paraArquivo = (t) => (comSegredos ? semSegredos(t, o.segredos) + notaDeSegredos(o.arquivoSegredos) : t);
  gravarTexto(join(runDir, 'prompt.md'), paraArquivo(o.prompt));
  anexarJsonl(eventos, { tipo: 'inicio', papel, nome, persona, cwd, modo: 'tui' });

  const api = async (caminho, corpo) => {
    // Conexão keep-alive que o servidor fechou por ociosidade (5 s no padrão do Node) chega como 'fetch failed' (ECONNRESET)
    // sem o pedido ter sido atendido: vale de novo numa conexão nova. Erro de HTTP (status) e timeout nunca repetem.
    let r;
    for (let t = 0; ; t++) {
      try { r = await fetch(`${estudio.base}${caminho}`, { method: corpo ? 'POST' : 'GET', headers: { 'x-estudio-token': estudio.token, 'content-type': 'application/json' }, body: corpo ? JSON.stringify(corpo) : undefined, signal: AbortSignal.timeout(15000) }); break; } catch (e) {
        if (t >= 2 || e?.name === 'TimeoutError' || e?.name === 'AbortError') throw e;
        await dormir(200 * (t + 1));
      }
    }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.erro || `estúdio HTTP ${r.status}`), { status: r.status });
    return j;
  };
  // Tela sem links (OSC 8) nem cores: com a status line e os links do agy, o texto cru enche o trecho lido e esconde o rodapé.
  const limparTela = (t) => String(t || '').replace(/\x1b\][\s\S]*?(?:\x07|\x1b\\)/g, '').replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, '');
  // Leitura que falhou (Estúdio ocupado, timeout, 5xx) não diz nada do pty: vivo null. Tratar como morto fazia o laço
  // relançar um terminal vivo e cair em "terminal já está rodando" (409). Só o 404 (o Estúdio não conhece o id) é morto.
  const tela = async () => {
    try { const r = await api(`/api/pty/tela?id=${encodeURIComponent(ptyId)}&n=12000`); return { ...r, tela: limparTela(r.tela) }; } catch (e) {
      return e.status === 404 ? { vivo: false, fim: 'sem terminal', tela: '' } : { vivo: null, tela: '', erro: e.message };
    }
  };
  // Nunca dois pty da mesma sessão. O Estúdio recusa (409) abrir um id com terminal vivo; aqui o worker decide:
  // reusar = o terminal vivo é a mesma conversa deste run (o card a reabriu depois da queda): segue nele. Senão (sobra de
  // outra rodada, TUI que não reabriu, kill ainda em curso), encerra, espera o processo sair e abre de novo.
  const esperarSair = async (s = 20) => {
    const fim = Date.now() + s * 1000;
    while (Date.now() < fim) { if ((await tela()).vivo === false) return true; await dormir(500); }
    return false;
  };
  const abrirPty = async (corpo, { reusar = false } = {}) => {
    try { await api('/api/pty', corpo); return 'novo'; } catch (e) {
      if (e.status !== 409) throw e;
      if (reusar) { anexarJsonl(eventos, { tipo: 'pty_reaproveitado', motivo: 'o terminal da sessão já está aberto (reaberto pelo card)' }); return 'vivo'; }
      anexarJsonl(eventos, { tipo: 'pty_encerrado', motivo: 'terminal anterior com o mesmo id ainda vivo' });
      await api('/api/pty/encerrar', { id: ptyId }).catch(() => {});
      if (!(await esperarSair())) throw new Error('o terminal anterior com o mesmo id não encerrou');
      await api('/api/pty', corpo);
      return 'novo';
    }
  };
  /** Um menu aberto (confiança da pasta, pergunta): Enter ali confirmaria a opção marcada. */
  const telaDeMenu = (t) => !!harness && [TELA[motor].confianca, TELA[motor].pergunta].some((re) => re.test(String(t || '').slice(-1500)));
  const colar = async (texto) => {
    await api('/api/pty/escrever', { id: ptyId, dados: `\x1b[200~${texto}\x1b[201~` });
    await dormir(700);
    if (await pedidoAberto()) return false;
    await api('/api/pty/escrever', { id: ptyId, dados: '\r' });
    return true;
  };

  // Permissões da sessão: o que o papel precisa, e o resto negado (o agy aplica).
  // Leitura: o projeto inteiro (a SPEC fica no checkout principal, fora do worktree do agente).
  // Claude Code e Codex: a política do hub pela ponte de hooks (harness-tui.mjs), configuração fora do projeto.
  let h = null;
  if (harness) {
    const mcps = [...(o.permissoes?.mcp || []).map((n) => mcpServer(n, { saida: join(runDir, n), origens: o.permissoes?.origens, visivel: o.permissoes?.navegador_visivel === true })), ...(canalRegistrado ? [canalDoHarness({ runDir, papel, cwd, token })] : [])];
    h = prepararHarness({ motor, ptyId, runDir, cwd, papel, permissoes: o.permissoes, mcps, modelo: o.modelo || null, esforco: o.esforco || null, nome });
    sessao.tuiCfg = h.cfg; sessao.esforco = h.esforco;
    if (o.esforco) {
      anexarJsonl(eventos, { tipo: 'esforco', pedido: o.esforco, aplicado: h.esforco, niveis: NIVEIS_HARNESS[motor] });
      if (h.esforco && h.esforco !== o.esforco) anexarJsonl(eventos, { tipo: 'esforco-ajustado', pedido: o.esforco, aplicado: h.esforco, niveis: NIVEIS_HARNESS[motor] });
    }
  } else {
    const allow = [...(o.permissoes?.leitura || []).map((p) => `read_file(${p})`), `write_file(${cwd})`, `write_file(${runDir})`, ...(o.permissoes?.escrita || []).map((p) => `write_file(${p})`), ...(o.permissoes?.mcp || []).map((m) => `mcp(${m}/*)`), ...(canalRegistrado ? ['mcp(batuta/*)'] : []),
      // O agy 1.6.5 pede licença por endereço, além do MCP: os do app do e2e já vão liberados, com a porta.
      ...(o.permissoes?.origens || []).map((u) => `execute_url(${new URL(u).host})`)];
    const deny = NEGAR_CMD.map((c) => `command(${c})`);
    gravarJson(settingsArq, { permissions: { allow: [...new Set(allow)], deny } });
    confiarPasta(cwd);
  }
  // Padrões de tela do motor: o agy como sempre; Claude/Codex só para ocupado e pergunta (o progresso vem da ponte).
  const RE = harness
    ? { pronto: /(?!)/, ocupado: TELA[motor].ocupado, livre: TELA[motor].livre, pergunta: TELA[motor].pergunta }
    : { pronto: PRONTO, ocupado: /esc to (cancel|interrupt)|Generating|Running command|Working/i, pergunta: PERGUNTA };

  const transcript = () => {
    if (harness) return passosDaPonte(lerJsonl(h.eventos), (arq) => ultimaResposta(arq || inicios().at(-1)?.transcript));
    return sessao.sessionId ? lerJsonl(join(BRAIN(), sessao.sessionId, '.system_generated', 'logs', 'transcript.jsonl')) : [];
  };
  const inicios = () => (harness ? lerJsonl(h.eventos).filter((e) => e.ev === 'inicio') : []);
  // Abertura do Claude Code / Codex: só segue depois do aperto de mão (SessionStart da ponte). Sem ele, a política não está
  // ativa e a sessão não recebe tarefa (fail closed).
  const abrirHarness = async (retomar, esperado = null, { reusar = false } = {}) => {
    const antes = inicios().length;
    const eventosAntes = lerJsonl(h.eventos).length;
    if (!retomar && motor === 'claude') sessao.sessionId = randomUUID();
    const args = h.args(retomar && !!sessao.sessionId, sessao.sessionId);
    if ((await abrirPty({ id: ptyId, cwd, motor, args, rotulo: `${nome} · ${INFO_MOTORES[motor].rotulo}`, cols: 120, rows: 34, env: h.env }, { reusar })) === 'vivo') return;
    gravarJson(arqReabrir(h.cfg), { motor, cwd, env: h.env, args: sessao.sessionId ? h.args(true, sessao.sessionId) : null }, { privado: true });
    const fim = Date.now() + (wd.abrir_s || 90) * 1000;
    let confiou = 0;
    let caixaDesde = 0; let acenou = false; let enterEm = 0; let enters = 0;
    while (Date.now() < fim) {
      const t = await tela();
      if (!t.vivo && t.fim) throw new Error(`a TUI do ${INFO_MOTORES[motor].nome} saiu ao abrir (código ${t.codigo})`);
      if (motor === 'codex') {
        const abertura = aberturaDoCodex(t.tela);
        if (abertura === 'pasta' && confiou < 2) { confiou++; await api('/api/pty/escrever', { id: ptyId, dados: '\r' }).catch(() => {}); await dormir(1500); continue; }
        if (abertura === 'caixa') caixaDesde ||= Date.now();
        // Uma folga para o Codex que ainda dispara o SessionStart sozinho ao abrir.
        if (caixaDesde && !acenou && Date.now() - caixaDesde > 3000 && inicios().length === antes) {
          acenou = true;
          await api('/api/pty/escrever', { id: ptyId, dados: `\x1b[200~${ACENO}\x1b[201~` }).catch(() => {});
          await dormir(700);
          await api('/api/pty/escrever', { id: ptyId, dados: '\r' }).catch(() => {});
          enterEm = Date.now();
        } else if (acenou && inicios().length === antes && enters < 8 && Date.now() - enterEm > 4000 && !telaDeMenu(t.tela)) {
          // O SessionStart vem assim que o aceno entra. Sem ele, o Enter chegou com o Codex ainda desenhando a abertura e se perdeu:
          // o texto fica na caixa. Só o Enter de novo; texto que nem na caixa está volta inteiro.
          enters++; enterEm = Date.now();
          if (!String(t.tela || '').replace(/\s+/g, '').includes(ACENO.replace(/\s+/g, ''))) { await api('/api/pty/escrever', { id: ptyId, dados: `\x1b[200~${ACENO}\x1b[201~` }).catch(() => {}); await dormir(700); }
          await api('/api/pty/escrever', { id: ptyId, dados: '\r' }).catch(() => {});
        }
      }
      // Confiança de pasta do Claude Code: é o worktree que o hub criou (C10). O Codex abre a pasta como untrusted.
      if (motor === 'claude' && confiou < 2 && TELA.claude.confianca.test((t.tela || '').slice(-3000))) { confiou++; await api('/api/pty/escrever', { id: ptyId, dados: '\r' }).catch(() => {}); await dormir(1500); continue; }
      const novo = inicios().slice(antes)[0];
      if (novo) {
        if (esperado && novo.session_id && novo.session_id !== esperado) throw new Error(`o ${INFO_MOTORES[motor].nome} abriu outra conversa (${novo.session_id}) em vez de ${esperado}`);
        sessao.sessionId = novo.session_id || sessao.sessionId;
        salvarSessao();
        gravarJson(arqReabrir(h.cfg), { motor, cwd, env: h.env, args: h.args(true, sessao.sessionId) }, { privado: true });
        anexarJsonl(eventos, { tipo: 'ponte', sessionId: sessao.sessionId });
        await dormir(1200); // a caixa de entrada desenha depois do SessionStart
        // O aceno abre um turno: a tarefa só entra depois que ele acaba, senão ficaria na fila do Codex.
        for (let i = 0; acenou && i < 60 && !lerJsonl(h.eventos).slice(eventosAntes).some((e) => e.ev === 'fim_turno'); i++) await dormir(1000);
        return;
      }
      await dormir(800);
    }
    throw new Error(`a ponte de hooks do ${INFO_MOTORES[motor].nome} não respondeu em ${wd.abrir_s || 90} s: sem a política do hub a sessão não abre`);
  };
  let modeloArgs = null;
  const abrirTui = async (retomar, esperado = null, { reusar = false } = {}) => {
    if (harness) return abrirHarness(retomar, esperado, { reusar });
    // Modelo e esforço por papel (team.json → modelos.<papel>, esforco.<papel>); sem isso o agy usaria o padrão global.
    if (!modeloArgs) {
      modeloArgs = argsModeloAgy(o.modelo, o.esforco, o.esforco ? idsModelosAgy() : []);
      sessao.esforco = modeloArgs.esforco;
      if (o.modelo && modeloArgs.esforco) sessao.modelo = `${separarSufixoAgy(o.modelo).base}-${modeloArgs.esforco}`;
      if (o.esforco) {
        anexarJsonl(eventos, { tipo: 'esforco', pedido: o.esforco, aplicado: modeloArgs.esforco, niveis: modeloArgs.niveis || [] });
        if (modeloArgs.esforco && modeloArgs.esforco !== o.esforco) anexarJsonl(eventos, { tipo: 'esforco-ajustado', pedido: o.esforco, aplicado: modeloArgs.esforco, niveis: modeloArgs.niveis || [] });
      }
    }
    const args = ['--agent', persona, '--settings', settingsArq, '--log-file', logArq, ...modeloArgs.args, ...(retomar && sessao.sessionId ? ['--conversation', sessao.sessionId] : [])];
    if ((await abrirPty({ id: ptyId, cwd, args, rotulo: `${nome} · ${persona}`, cols: 120, rows: 34, env: { CI: 'true', npm_config_yes: 'true' } }, { reusar })) === 'vivo') return;
    const fim = Date.now() + 90000;
    while (Date.now() < fim) {
      if ((!sessao.sessionId || esperado) && existsSync(logArq)) {
        const m = readFileSync(logArq, 'utf8').match(/Created conversation ([0-9a-f-]{36})/);
        if (m && esperado && m[1] !== esperado) throw new Error(`o agy abriu outra conversa (${m[1]}) em vez de ${esperado}`);
        if (m && !sessao.sessionId) { sessao.sessionId = m[1]; salvarSessao(); }
      }
      if (existsSync(logArq) && semPersona(readFileSync(logArq, 'utf8'), persona)) throw Object.assign(new Error(avisoSemPersona(persona)), { fase: 'persona' });
      const t = await tela();
      if (!t.vivo && t.fim) throw new Error(`a TUI do agy saiu ao abrir (código ${t.codigo})`);
      if (sessao.sessionId && (PRONTO.test(t.tela || '') || /Context: \d+% \| Model:/.test(t.tela || ''))) return;
      await dormir(800);
    }
    throw new Error('a TUI do agy não ficou pronta em 90 s');
  };

  const fechar = async (extra) => {
    sessao.fim = agora(); Object.assign(sessao, extra); salvarSessao();
    try { await api('/api/pty/encerrar', { id: ptyId }); } catch { /* já saiu */ }
    if (canalRegistrado) removerSessaoCanal({ cwd, token });
    // Servidores/smokes que o agente subiu em segundo plano e não encerrou seguram arquivos do worktree (EPERM depois).
    const sobra = o.pastaDividida ? [] : encerrarProcessosEm(cwd, { poupar: o.poupar?.() }); // dividida: o estágio limpa no fim
    if (sobra.length) anexarJsonl(eventos, { tipo: 'limpeza', encerrados: sobra.length, exemplos: sobra.slice(0, 3).map((p) => p.cmd) });
  };

  try {
    const retomar = o.retomar?.sessionId ? o.retomar : null;
    if (retomar) {
      sessao.sessionId = retomar.sessionId;
      try {
        await abrirTui(true, retomar.sessionId);
        info.retomada = true; sessao.retomada = true; salvarSessao();
        anexarJsonl(eventos, { tipo: 'sessao_retomada', sessionId: retomar.sessionId });
      } catch (e) {
        anexarJsonl(eventos, { tipo: 'sessao_nao_retomada', motivo: e.message });
        await api('/api/pty/encerrar', { id: ptyId }).catch(() => {}); // a TUI que não reabriu sai antes da nova
        await esperarSair();
        sessao.sessionId = null; sessao.retomada = false;
        gravarTexto(logArq, '');
        gravarTexto(join(runDir, 'prompt.md'), paraArquivo(o.promptNovo || o.prompt));
        await abrirTui(false);
      }
    } else await abrirTui(false);
  } catch (e) {
    anexarJsonl(eventos, { tipo: 'erro', fase: 'abrir', erro: e.message });
    await alertar(runDir, 'nao_abriu', e.message);
    await fechar({ erro: e.message });
    return { ok: false, erro: `nao abriu sessao: ${e.message}`, ...(e.fase ? { fase: e.fase } : {}) };
  }

  const enviar = async (texto, rotulo) => {
    const antes = transcript().filter((s) => s.type === 'USER_INPUT').length;
    // O terminal pode cair no meio do colar (409): o laço vê o pty morto e relança.
    // Pedido de permissão aberto: nenhum texto entra, de nenhum caminho, porque o Enter dele aprovaria o comando.
    if (await pedidoAberto()) return false;
    try { if (!(await colar(texto))) return false; } catch (e) { if ((await tela()).vivo) throw e; return false; }
    for (let i = 0; i < 20; i++) {
      await dormir(1000);
      if (transcript().filter((s) => s.type === 'USER_INPUT').length > antes) { anexarJsonl(eventos, { tipo: 'passo', ferramenta: 'prompt', titulo: rotulo, status: 'completed' }); return true; }
      // Claude Code e Codex avisam na hora que a mensagem entra: cinco segundos sem aviso é Enter perdido.
      if (harness && i % 5 === 4 && i < 19 && !telaDeMenu((await tela()).tela)) await api('/api/pty/escrever', { id: ptyId, dados: '\r' }).catch(() => {});
    }
    if (!(await pedidoAberto())) await api('/api/pty/escrever', { id: ptyId, dados: '\r' }).catch(() => {}); // Enter de novo, caso o colar tenha ficado na caixa; com pedido de permissão aberto ele aprovaria o comando
    return false;
  };

  const passoPedido = () => (harness || !existsSync(logArq) ? null : permissaoAberta(readFileSync(logArq, 'utf8')));
  const tecla = (dados) => api('/api/pty/escrever', { id: ptyId, dados }).catch(() => {});
  /**
   * Há pedido aberto? Pelo log ou pela tela: o log fica onde o agente grava, e a transcrição pode atrasar, então "sem pedido"
   * neles não basta para dar Enter. Tela que não deu para ler conta como aberto.
   */
  const pedidoAberto = async () => {
    if (harness) return false;
    if (passoPedido() !== null) return true;
    const t = await tela();
    if (t.vivo === null) return true;
    const p = t.vivo ? perguntaNaTela((t.tela || '').slice(-3000)) : null;
    return !!p && !(p.livre && !comandosPendentes(transcript()).length);
  };
  /** Depois do Esc: espera a tela mostrar que o pedido fechou, para a explicação da recusa poder entrar. */
  const esperarFechar = async () => { for (let i = 0; i < 10 && await pedidoAberto(); i++) await dormir(500); };
  const pedidosVistos = new Map(); // passo → { voltas, registrado }: a transcrição e a tela podem chegar depois do log
  const VOLTAS_DO_PEDIDO = 4;
  /**
   * Permitido: confirma a opção 1 ("Yes, run command", já marcada). Negado: Esc cancela, e o agente recebe a regra e o que pode
   * fazer. Comando que não dá para ler, menu diferente ou pedido que não fecha: fica para o dono, com um alerta só.
   */
  const decidirPermissao = async (passo, passos, tela_) => {
    const v = pedidosVistos.get(passo) || { voltas: 0, registrado: false };
    pedidosVistos.set(passo, v);
    v.voltas++;
    const ctx = { papel, cwd, ...(o.permissoes || {}), runDir };
    // Endereço: o que esta sessão pode abrir já foi liberado na abertura (execute_url), então o que o agy pergunta está fora.
    const endereco = comandosPendentes(passos).some((c) => c.passo === passo && c.cmd === null) ? enderecoPedido(tela_.slice(-3000)) : null;
    if (endereco && v.voltas < VOLTAS_DO_PEDIDO) {
      const alvo = mascarar(semSegredos(endereco, o.segredos));
      if (!v.registrado) { v.registrado = true; anexarJsonl(eventos, { tipo: 'permissao', ferramenta: 'execute_url', alvo, decisao: 'negar', regra: 'endereco-fora-do-e2e', via: 'tui' }); }
      if (passoPedido() !== passo) return; // respondido enquanto o hub decidia (o dono, pelo card)
      await tecla('\x1b');
      for (let i = 0; i < 6 && passoPedido() === passo; i++) await dormir(500);
      if (passoPedido() === passo) return;
      await esperarFechar();
      await enviar(`O hub não liberou o endereço ${alvo}: esta sessão só abre o app do teste e os endereços que o dono listou em e2e.origens do team.json. Se um critério depende dele, diga isso no resultado. Continue a MESMA tarefa. ${LEMBRETE_ENTREGA}`, 'endereço negado pela política');
      return;
    }
    // Com mais de um comando pendente não dá para ter certeza de qual está na tela: só aprova se todos passarem na política.
    const pendentes = comandosPendentes(passos);
    const decisoes = pendentes.some((c) => c.passo === passo) && pendentes.every((c) => c.cmd?.trim()) // outra ferramenta pendente: espera ela acabar, ou fica para o dono
      ? pendentes.map(({ cmd }) => ({ cmd, ...decidir({ toolCall: { name: 'run_command', kind: 'execute', title: cmd, rawInput: { CommandLine: cmd } }, options: [] }, ctx) })) : [];
    const d = decisoes.find((x) => x.decisao !== 'permitir') || decisoes[pendentes.findIndex((c) => c.passo === passo)] || null;
    const curto = d ? mascarar(semSegredos(d.cmd, o.segredos)).replace(/\s+/g, ' ').slice(0, 300) : '';
    if (d && !v.registrado) { v.registrado = true; anexarJsonl(eventos, { tipo: 'permissao', ferramenta: 'run_command', alvo: curto, decisao: d.decisao, regra: d.regra, via: 'tui' }); }
    if (d && v.voltas < VOLTAS_DO_PEDIDO && (d.decisao !== 'permitir' || MENU_DE_COMANDO.test(tela_.slice(-3000)))) {
      if (passoPedido() !== passo) return; // respondido enquanto o hub decidia (o dono, pelo card)
      await tecla(d.decisao === 'permitir' ? '\r' : '\x1b');
      for (let i = 0; i < 6 && passoPedido() === passo; i++) await dormir(500);
      if (passoPedido() === passo) return;
      if (d.decisao === 'permitir') return;
      await esperarFechar();
      await enviar(`${explicarNegacao(d, ctx, { resultado: resultadoArq })} Continue a MESMA tarefa. ${LEMBRETE_ENTREGA}`, 'comando negado pela política');
      return;
    }
    if (v.voltas === VOLTAS_DO_PEDIDO) await alertar(runDir, 'pergunta', `o agy pede permissão no terminal e o hub não conseguiu responder${curto ? `: ${curto} (${d.decisao}: ${d.regra})` : ''}`);
  };

  // A tarefa vai por arquivo (prompt.md): colar texto longo no terminal perde caracteres (ex.: "©") e polui a tela.
  await enviar(`Sua tarefa completa está no arquivo ${join(runDir, 'prompt.md')} . Leia esse arquivo inteiro agora e execute exatamente o que ele pede, incluindo a entrega do resultado.`, 'tarefa enviada');
  let passosVistos = 0;
  let ultimaMudanca = Date.now();
  let ociosoDesde = null;
  let cobrou = false;
  let tentativasApi = 0;
  let cotaDesde = null;
  let inicio = Date.now();
  let assumido = false; // o dono controla o agente pelo terminal do card: sem cutucada, cobrança nem tempo máximo
  let assumidoDesde = 0;

  while (true) {
    await dormir(3000);
    // E4/E6: o hub encerra a sessão (a vigia do gerente acaba quando o build acaba), como o `parar` do worker ACP: fecha sem cobrar resultado.
    if (o.parar?.()) {
      anexarJsonl(eventos, { tipo: 'parado', motivo: 'encerrado pelo hub' });
      await fechar({});
      return { ok: true, parado: true, resultado: { papel, status: 'ok', vigia: true, resumo: 'encerrado pelo hub' }, sessionId: sessao.sessionId };
    }
    if (!assumido && Date.now() - inicio > wd.max_min * 60000) { anexarJsonl(eventos, { tipo: 'erro', fase: 'tempo', erro: `passou de ${wd.max_min} min` }); await alertar(runDir, 'tempo', `passou de ${wd.max_min} min`); await fechar({ erro: 'tempo_maximo' }); return { ok: false, erro: 'tempo_maximo', sessionId: sessao.sessionId }; }

    // Passos novos do transcript viram eventos (painel, cronograma e inspetor).
    const passos = transcript();
    if (passos.length > passosVistos) {
      for (const ev of eventosDoTranscript(passos, passosVistos, o.segredos)) anexarJsonl(eventos, ev);
      for (const s of passos.slice(passosVistos)) {
        // Só comando que falhou (não texto do agente que cita "sandbox"/"EPERM", nem leitura de arquivo que contém a palavra).
        const conteudo = String(s.content || s.error || '');
        const comandoFalhou = s.status === 'ERROR' || /exited with code [1-9]|saiu com (?:o )?c[oó]digo [1-9]/i.test(conteudo);
        if (s.type !== 'USER_INPUT' && s.type !== 'PLANNER_RESPONSE' && s.type !== 'SYSTEM_MESSAGE' && comandoFalhou && NEGADO_SISTEMA.test(conteudo)) await alertar(runDir, 'sandbox', mascarar(semSegredos(String(s.content || s.error), o.segredos)).split('\n').filter((l) => NEGADO_SISTEMA.test(l)).slice(0, 3).join(' | ').slice(0, 600));
      }
      passosVistos = passos.length;
      ultimaMudanca = Date.now();
    }

    // Controle do Estúdio (mensagem/cutucada). Relançar = o Estúdio encerra o pty; tratado abaixo.
    const ctl = lerJsonl(controleArq);
    // Conta cada pedido como lido antes de atender: o "trocar" sai daqui com return, e a sessão seguinte do mesmo
    // run começa depois dele (salvo no sessao.json pelo fechar), sem trocar de novo nem repetir o resto do lote.
    const novos = ctl.slice(sessao.controleLidos);
    for (const [i, c] of novos.entries()) {
      // Mensagem e cutucada esperam a decisão do pedido de permissão aberto (enviar() não cola nada com ele na tela). Com uma
      // troca de motor atrás delas na fila, não: esta sessão vai fechar, e a troca é justamente a saída da pergunta parada.
      if (['mensagem', 'cutucar'].includes(c.acao) && await pedidoAberto()) {
        if (!novos.slice(i + 1).some((x) => x.acao === 'trocar' && x.motor)) break;
        sessao.controleLidos++;
        continue;
      }
      sessao.controleLidos++;
      anexarJsonl(eventos, { tipo: 'controle', acao: c.acao, texto: c.texto || '' });
      if (c.acao === 'mensagem' && c.texto) await enviar(`Orientação do orquestrador: ${String(c.texto).slice(0, 4000)}\nContinue a MESMA tarefa considerando isso. ${LEMBRETE_ENTREGA}`, 'orientação do orquestrador');
      if ((c.acao === 'assumir' && !assumido) || (c.acao === 'devolver' && assumido)) {
        assumido = c.acao === 'assumir';
        if (assumido) assumidoDesde = Date.now(); else { inicio += Date.now() - assumidoDesde; ultimaMudanca = Date.now(); ociosoDesde = null; cotaDesde = null; cobrou = false; }
        sessao.assumido = assumido; salvarSessao();
        anexarJsonl(eventos, { tipo: assumido ? 'assumido' : 'devolvido' });
      }
      if (c.acao === 'trocar' && c.motor) {
        anexarJsonl(eventos, { tipo: 'trocado', para: { motor: c.motor, modelo: c.modelo || null } });
        await fechar({ erro: 'trocado' });
        return { ok: false, erro: `trocado para ${c.motor}${c.modelo ? ` (${c.modelo})` : ''}`, trocar: { motor: c.motor, modelo: c.modelo || null }, sessionId: sessao.sessionId };
      }
      if (c.acao === 'cutucar') await enviar(`Continue a tarefa agora, sem refazer o que já fez. ${LEMBRETE_ENTREGA}`, 'cutucada');
    }

    const t = await tela();
    if (t.vivo === null) continue; // o Estúdio não respondeu: lê de novo na próxima volta (o max_min segue valendo)
    if (!t.vivo) {
      if (sessao.relancamentos >= wd.relancamentos) { anexarJsonl(eventos, { tipo: 'erro', fase: 'processo', erro: `TUI do ${INFO_MOTORES[motor]?.rotulo || motor} encerrou` }); await alertar(runDir, 'caiu_teto', `a TUI encerrou (código ${t.codigo}) e já foi relançada ${sessao.relancamentos} vez(es)`); await fechar({ erro: 'processo_morreu' }); return { ok: false, erro: `${motor} caiu e passou do teto de relancamentos`, sessionId: sessao.sessionId }; }
      sessao.relancamentos++; salvarSessao();
      anexarJsonl(eventos, { tipo: 'relancado', motivo: `TUI encerrou (código ${t.codigo})`, n: sessao.relancamentos });
      await alertar(runDir, 'caiu', `TUI encerrou (código ${t.codigo}); relançada (${sessao.relancamentos})`);
      try { await abrirTui(true, null, { reusar: true }); } catch (e) { anexarJsonl(eventos, { tipo: 'erro', fase: 'retomar', erro: e.message }); await fechar({ erro: 'nao_retomou' }); return { ok: false, erro: `nao retomou sessao: ${e.message}`, sessionId: sessao.sessionId }; }
      await enviar(`Você foi interrompido por uma queda técnica. Continue a MESMA tarefa de onde parou, sem refazer o que já está pronto. ${LEMBRETE_ENTREGA}`, 'retomada');
      ultimaMudanca = Date.now();
      continue;
    }

    const texto = t.tela || '';
    const ultimo = passos[passos.length - 1];
    // Ocioso = a conversa diz que o agente terminou o turno e a tela não mostra trabalho em andamento.
    // Não depende só do "? for shortcuts": com a status line do agy, o rodapé muda.
    const rodape = texto.slice(-1500);
    // Claude Code e Codex: o passo final só existe quando o hook Stop avisou o fim do turno, e isso basta. A tela é o fluxo do
    // terminal, redesenhado em pedaços: o "esc to interrupt" velho fica no fim do texto e o hub esperava a cutucada, 8 min depois.
    const ocioso = ultimo?.type === 'PLANNER_RESPONSE' && ultimo?.status === 'DONE' && (!!harness || RE.pronto.test(rodape) || !telaOcupada(rodape, RE));
    ociosoDesde = ocioso ? (ociosoDesde || Date.now()) : null;

    // Assumido: o hub só observa. Termina quando o resultado válido aparece com o agente parado.
    if (assumido) {
      let r = null;
      try { r = lerJson(resultadoArq, null); } catch { r = null; }
      const ok = validarObjeto(r, papel, { idsPlano: idsPlanoDoRun(runDir) }).ok;
      if (ok && ocioso) {
        const aceita = entregaDoRun({ runDir, papel, token: canalRegistrado ? token : null, texto: [...passos].reverse().find((s) => s.type === 'PLANNER_RESPONSE')?.content || '' });
        const via = aceita.ok ? aceita.via : 'arquivo';
        anexarJsonl(eventos, { tipo: 'entrega', via, motor: o.motor || 'agy', modo: 'tui' });
        anexarJsonl(eventos, { tipo: 'fim', status: r.status, assumido: true });
        await fechar({});
        return { ok: true, resultado: r, sessionId: sessao.sessionId, via };
      }
      ultimaMudanca = Date.now(); ociosoDesde = null; cotaDesde = null;
      continue;
    }

    // O agy pediu permissão para um comando: quem decide é a política do hub, a mesma do modo ACP. Antes o pedido não era
    // reconhecido: o agente ficava parado até a cutucada, e o Enter dela aprovava o comando sem ninguém conferir.
    const pedido = passoPedido();
    if (pedido !== null) {
      await decidirPermissao(pedido, passos, texto);
      ultimaMudanca = Date.now(); ociosoDesde = null;
      continue;
    }

    if (harness ? RE.pergunta.test(texto.slice(-1500)) : perguntaNaTela(texto.slice(-3000), [PERGUNTA])?.respondida === false) {
      // O agy perguntou algo fora das listas: aparece no card para o dono responder; só cutuca se travar.
      if (Date.now() - ultimaMudanca > 60000 && !sessao.perguntaAvisada) { sessao.perguntaAvisada = true; anexarJsonl(eventos, { tipo: 'cutucada', motivo: `o ${INFO_MOTORES[motor]?.rotulo || motor} está esperando uma resposta no terminal (permissão)` }); await alertar(runDir, 'pergunta', texto.slice(-1500).replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '').split('\n').map((l) => l.trim()).filter(Boolean).slice(-6).join(' | ')); }
      continue;
    }

    const ultimoPlanner = [...passos].reverse().find((s) => s.type === 'PLANNER_RESPONSE');
    const entrega = entregaDoRun({ runDir, papel, token: canalRegistrado ? token : null, texto: ultimoPlanner?.content || '' });
    let resultado = entrega.ok ? entrega.resultado : null;
    let valido = entrega.ok;
    // Sem arquivo (regra do projeto, sandbox), mas com o JSON no bloco da última resposta: o hub grava e segue.
    // Recusa: só as respostas do turno da cobrança e do turno antes dele (desde o penúltimo pedido).
    const respostas = () => { const ped = passos.map((s, i) => (s.type === 'USER_INPUT' ? i : -1)).filter((i) => i >= 0); return passos.slice(ped.length >= 2 ? ped[ped.length - 2] : 0).filter((s) => s.type === 'PLANNER_RESPONSE').map((s) => String(s.content || '')).join('\n'); };
    if (!valido && ocioso) {
      if (entrega.via === 'resposta') { gravarJson(resultadoArq, resultado); anexarJsonl(eventos, { tipo: 'resultado_pela_resposta', motivo: 'resultado.json ausente ou inválido' }); sessao.pelaResposta = true; }
    }
    if (valido && ocioso) {
      if (entrega.via === 'resposta') { gravarJson(resultadoArq, resultado); anexarJsonl(eventos, { tipo: 'resultado_pela_resposta', motivo: 'resultado.json ausente ou inválido' }); sessao.pelaResposta = true; }
      anexarJsonl(eventos, { tipo: 'entrega', via: entrega.via, motor: o.motor || 'agy', modo: 'tui' });
      anexarJsonl(eventos, { tipo: 'fim', status: resultado.status });
      if (resultado.status === 'bloqueado') await alertar(runDir, 'bloqueado', resultado.bloqueio || resultado.resumo || 'sem motivo');
      await fechar({});
      return { ok: true, resultado, sessionId: sessao.sessionId, via: entrega.via, ...(sessao.pelaResposta ? { pelaResposta: true } : {}) };
    }

    // Cota esgotada: cutucar só repete o erro. Encerra já, como falha de API, para o hub ir ao motor reserva
    // (ou o orquestrador saber quando volta). Só olha o fim da tela com o agente parado: texto antigo não conta.
    // O aviso pode vir no meio do turno (o último passo não é a resposta final): basta a tela parada com ele 5 s.
    const parado = !telaOcupada(rodape, RE);
    cotaDesde = parado && COTA.test(rodape.slice(-900)) ? (cotaDesde || Date.now()) : null;
    if (cotaDesde && Date.now() - cotaDesde > 5000) {
      const aviso = avisoDeCota(rodape) || 'cota esgotada';
      const reset = resetDaCota(rodape);
      anexarJsonl(eventos, { tipo: 'erro', fase: 'cota', erro: aviso, reset_ms: reset });
      await fechar({ erro: 'cota' });
      return { ok: false, erro: `api do modelo falhou: cota esgotada (${aviso})`, cota: { reset_ms: reset }, sessionId: sessao.sessionId };
    }

    if (ocioso && Date.now() - ociosoDesde > 8000) {
      const api404 = texto.slice(-1500).match(ERRO_API);
      if (api404) {
        if (tentativasApi >= 3) { anexarJsonl(eventos, { tipo: 'erro', fase: 'api', erro: api404[0] }); await alertar(runDir, 'api', api404[0]); await fechar({ erro: 'api' }); return { ok: false, erro: `api do modelo falhou ${tentativasApi + 1}x: ${api404[0]}`, sessionId: sessao.sessionId }; }
        const s = [10, 30, 60][tentativasApi++];
        anexarJsonl(eventos, { tipo: 'cutucada', motivo: `erro da api (${api404[1]} ${api404[2]}); nova tentativa em ${s}s` });
        await dormir(s * 1000);
        await enviar(`Houve um erro técnico do modelo. Continue a MESMA tarefa de onde parou. ${LEMBRETE_ENTREGA}`, 'retentativa após erro da api');
        ociosoDesde = null;
        continue;
      }
      const recusa = cobrou && recusaNoTexto(respostas());
      if (recusa) { anexarJsonl(eventos, { tipo: 'erro', fase: 'recusa', erro: recusa }); await alertar(runDir, 'bloqueado', `recusou gravar o resultado: ${recusa}`); await fechar({ erro: 'recusa' }); return { ok: false, erro: `bloqueado: recusou gravar o resultado e não entregou o bloco json (${recusa})`, fase: 'recusa', sessionId: sessao.sessionId }; }
      if (cobrou) { anexarJsonl(eventos, { tipo: 'erro', fase: 'resultado', erro: 'resultado.json ausente ou inválido' }); await alertar(runDir, 'sem_resultado', 'terminou sem resultado.json válido depois da cobrança'); await fechar({ erro: 'sem_resultado' }); return { ok: false, erro: 'agente terminou sem resultado valido', fase: 'sem_resultado', sessionId: sessao.sessionId }; }
      cobrou = true;
      anexarJsonl(eventos, { tipo: 'cutucada', motivo: 'resultado.json ausente ou inválido' });
      await enviar(cobrancaEntrega(entrega.motivo, resultadoArq), 'cobrança do resultado');
      ociosoDesde = null;
      continue;
    }

    if (Date.now() - ultimaMudanca > wd.sem_evento_min * 60000) {
      if (sessao.cutucadas >= wd.cutucadas) { await alertar(runDir, 'travado', `sem progresso há ${wd.sem_evento_min} min depois de ${sessao.cutucadas} cutucada(s)`); await fechar({ erro: 'travado' }); return { ok: false, erro: 'agente travado (passou do teto de cutucadas)', sessionId: sessao.sessionId }; }
      sessao.cutucadas++; salvarSessao();
      anexarJsonl(eventos, { tipo: 'cutucada', motivo: `sem progresso há ${wd.sem_evento_min} min` });
       await enviar(`Continue a tarefa agora, sem refazer o que já fez. ${LEMBRETE_ENTREGA}`, 'cutucada do watchdog');
      ultimaMudanca = Date.now();
    }
  }
}
