// Pedido de permissão na TUI do agy (medido na demanda c2-somar-texto): o hub não reconhecia "Run this command?", o dev ficou 8 min
// parado e o Enter da cutucada aprovou o comando sem ninguém conferir. Quem decide agora é a política do hub, a mesma do modo ACP.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { comandosPendentes, perguntaNaTela, permissaoAberta, rodarAgenteTui } from '../plugin/hub/lib/worker-tui.mjs';
import { lerJsonl } from '../plugin/hub/lib/util.mjs';

const pasta = () => mkdtempSync(join(tmpdir(), 'agy-perm-'));
const ABRIU = 'I1227 14:53:11.776538       1 common.go:169] Launching CLI mode\n';
const pede = (n) => `I1227 14:53:22.664168     515 tool_confirmation_manager.go:301] Surfacing tool confirmation: "Bash" at step ${n}\n`;
const responde = (n, ok = true) => `I1227 15:01:24.305615     175 input_loop.go:1493] Responding to tool confirmation: convID=1b8bb5d0, stepIdx=${n}, approved=${ok}, sandboxOverride=false\n`;
// Esc no agy 1.6.5 (medido): não há "Responding ... approved=false"; a linha é esta, sem o passo.
const CANCELOU = 'I1229 22:21:21.683261     224 input_loop.go:865] Interrupt cleared pending tool confirmation: "McpTool"\n';
const chama = (step_index, ...cmds) => ({ step_index, type: 'PLANNER_RESPONSE', status: 'DONE', tool_calls: cmds.map((c) => (typeof c === 'string' ? { name: 'run_command', args: { CommandLine: JSON.stringify(c) } } : c)) });

test('permissaoAberta: só o pedido sem resposta, e só da última abertura da TUI', () => {
  assert.equal(permissaoAberta(''), null);
  assert.equal(permissaoAberta(ABRIU + pede(8)), 8);
  assert.equal(permissaoAberta(ABRIU + pede(8) + responde(8)), null);
  assert.equal(permissaoAberta(ABRIU + pede(14) + responde(14) + pede(13)), 13);
  assert.equal(permissaoAberta(ABRIU + pede(8) + ABRIU), null, 'a TUI que caiu com o pedido aberto não vale');
  assert.equal(permissaoAberta(ABRIU + pede(8) + CANCELOU), null, 'Esc fecha o pedido');
  assert.equal(permissaoAberta(ABRIU + pede(8) + CANCELOU + pede(12)), 12);
});

test('comandosPendentes: os da última resposta que ainda não têm resultado, com o passo de cada um', () => {
  const passos = [{ step_index: 0, type: 'USER_INPUT' }, chama(7, 'node --test a'), { step_index: 8, type: 'GENERIC' }, chama(12, 'node --test b', 'node --test')];
  assert.deepEqual(comandosPendentes(passos), [{ passo: 13, cmd: 'node --test b' }, { passo: 14, cmd: 'node --test' }]);
  assert.deepEqual(comandosPendentes([...passos, { step_index: 14, type: 'GENERIC' }]), [{ passo: 13, cmd: 'node --test b' }]);
  assert.deepEqual(comandosPendentes(passos.slice(0, 3)), []);
  assert.deepEqual(comandosPendentes([{ step_index: 1, type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'read_file', args: {} }] }]), [{ passo: 2, cmd: null }]);
});

/** TUI falsa do agy que pede permissão para `cmd` no passo 2 e entrega o resultado depois da resposta. */
async function comPedido(cmd, { menu = '> 1. Yes, run command\n  4. No, cancel', outros = [], controle = null, semLog = false, semEvento = 5, pergunta = 'Run this command?', origens = null, maxMin = null, rastro = false, semChamada = false } = {}) {
  const casa = pasta(), cwd = pasta(), runDir = join(pasta(), 'specs', 'x', 'runs', 'build-1', 'dev-1');
  mkdirSync(runDir, { recursive: true });
  const sid = '11111111-2222-3333-4444-555555555555';
  const transcript = join(casa, '.gemini', 'antigravity-cli', 'brain', sid, '.system_generated', 'logs', 'transcript.jsonl');
  mkdirSync(dirname(transcript), { recursive: true }); writeFileSync(transcript, '');
  const st = { teclas: [], textos: [], aberto: false, log: '' };
  const resultado = { papel: 'dev', status: 'ok', resumo: 'feito', arquivos: [] };
  const escrever = (...l) => appendFileSync(transcript, `${l.map((x) => JSON.stringify(x)).join('\n')}\n`);
  const fim = (n) => { escrever({ step_index: n, type: 'PLANNER_RESPONSE', status: 'DONE', content: `\`\`\`json\n${JSON.stringify(resultado)}\n\`\`\`` }); };
  const srv = createServer((req, res) => {
    let corpo = ''; req.on('data', (d) => { corpo += d; });
    req.on('end', () => {
      const b = corpo ? JSON.parse(corpo) : {};
      if (req.url === '/api/pty') { st.log = b.args[b.args.indexOf('--log-file') + 1]; appendFileSync(st.log, `${ABRIU}Created conversation ${sid}\n`); }
      if (req.url === '/api/pty/escrever') {
        if (st.aberto && (b.dados === '\r' || b.dados === '\x1b')) {
          st.teclas.push(b.dados); st.aberto = false;
          appendFileSync(st.log, b.dados === '\r' ? responde(2) : CANCELOU);
          if (b.dados === '\r') { escrever({ step_index: 2, type: 'GENERIC', status: 'DONE', exit_code: 0, content: 'Command exited with code 0.' }); fim(3); } else if (!semChamada) escrever({ step_index: 2, type: 'GENERIC', status: 'CANCELED', content: 'Step was canceled' });
        } else if (b.dados !== '\r') {
          st.textos.push({ dados: b.dados, comPedidoAberto: st.aberto }); st.naCaixa = b.dados;
        } else if (st.naCaixa) { // o Enter envia o que foi colado
          b.dados = st.naCaixa; st.naCaixa = null;
          if (st.textos.length === 1) { escrever({ step_index: 0, type: 'USER_INPUT', content: b.dados }, ...(semChamada ? [] : [chama(1, cmd, ...outros)])); if (!semLog) appendFileSync(st.log, pede(2)); st.aberto = true; for (const c of [controle].flat().filter(Boolean)) appendFileSync(join(runDir, 'controle.jsonl'), `${JSON.stringify(c)}\n`); } else { escrever({ step_index: 4, type: 'USER_INPUT', content: b.dados }); fim(5); }
        }
      }
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(req.url.startsWith('/api/pty/tela') ? { vivo: true, tela: st.aberto ? `${pergunta}\n${menu}\n esc to cancel` : `${rastro && st.teclas.length ? `${pergunta}\n${menu}\n` : ''}? for shortcuts` } : { ok: true }));
    });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const antes = { USERPROFILE: process.env.USERPROFILE, HOME: process.env.HOME };
  process.env.USERPROFILE = casa; process.env.HOME = casa;
  try {
    const r = await rodarAgenteTui({ papel: 'dev', nome: 'dev-1', cwd, runDir, prompt: 'P', canal: false, ptyId: 'x.build-1.dev-1', permissoes: { leitura: [cwd], escrita: [cwd, runDir], mcp: [], rede: [], ...(origens ? { origens } : {}) }, watchdog: { sem_evento_min: semEvento, max_min: maxMin ?? (menu.includes('Yes') && !semLog ? 5 : 0.6) } }, { base: `http://127.0.0.1:${srv.address().port}`, token: 't' });
    return { r, st, eventos: lerJsonl(join(runDir, 'eventos.jsonl')), settings: JSON.parse(readFileSync(join(runDir, 'agy-settings.json'), 'utf8')) };
  } finally { process.env.USERPROFILE = antes.USERPROFILE; process.env.HOME = antes.HOME; srv.close(); }
}

test('comando que a política libera: o hub aprova na hora e registra a decisão', { timeout: 120000 }, async () => {
  const t0 = Date.now();
  const { r, st, eventos } = await comPedido('node --test tests/somar-texto.test.mjs');
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(st.teclas, ['\r']);
  const p = eventos.filter((e) => e.tipo === 'permissao');
  assert.deepEqual(p.map((e) => [e.decisao, e.alvo, e.via]), [['permitir', 'node --test tests/somar-texto.test.mjs', 'tui']]);
  assert.equal(eventos.some((e) => e.tipo === 'cutucada'), false, 'sem esperar a cutucada');
  assert.ok(Date.now() - t0 < 60000);
});

test('comando que a política nega: Esc, nunca Enter, e o agente recebe a regra', { timeout: 120000 }, async () => {
  const { r, st, eventos } = await comPedido('git push origin main');
  assert.deepEqual(st.teclas, ['\x1b'], 'o comando negado não é aprovado');
  assert.equal(eventos.find((e) => e.tipo === 'permissao').decisao, 'negar');
  assert.equal(st.textos.length, 2);
  assert.match(st.textos[1].dados, /Negado pela política do hub/);
  assert.ok(st.textos.every((t) => !t.comPedidoAberto), 'nenhum texto colado com o pedido aberto');
  assert.equal(r.ok, true, JSON.stringify(r));
});

test('dois comandos pendentes e um proibido: o log não diz com certeza qual está na tela, então nada é aprovado', { timeout: 120000 }, async () => {
  const { st, eventos } = await comPedido('node --test', { outros: ['git push origin main'] });
  assert.deepEqual(st.teclas, ['\x1b']);
  assert.equal(eventos.find((e) => e.tipo === 'permissao').alvo, 'git push origin main');
});

test('cutucada do dono com o pedido aberto: espera a decisão, sem colar por cima', { timeout: 120000 }, async () => {
  const { st } = await comPedido('git push origin main', { controle: { acao: 'cutucar' } });
  assert.deepEqual(st.teclas, ['\x1b'], 'o Enter da cutucada não aprova o comando');
  assert.ok(st.textos.every((t) => !t.comPedidoAberto));
});

test('log sem o pedido (o agente grava na pasta dele): a tela mostra o menu, e a cutucada do watchdog não dá Enter', { timeout: 120000 }, async () => {
  const { r, st, eventos } = await comPedido('git push origin main', { semLog: true, semEvento: 0.1 });
  assert.ok(eventos.some((e) => e.tipo === 'cutucada'), 'o watchdog tentou');
  assert.deepEqual(st.teclas, [], 'nada foi aprovado');
  assert.equal(st.textos.length, 1);
  assert.equal(r.ok, false);
});

test('pedido de MCP ou de arquivo na tela, sem linha no log: a cutucada também não dá Enter', { timeout: 120000 }, async () => {
  const { st } = await comPedido('node --test', { semLog: true, semEvento: 0.1, menu: 'Allow calling this tool?\n> 1. Yes' });
  assert.deepEqual(st.teclas, []);
  assert.equal(st.textos.length, 1);
});

test('menu que o hub não reconhece: não aperta nada e avisa o dono', { timeout: 120000 }, async () => {
  const { r, st, eventos } = await comPedido('node --test', { menu: '> A. Outra coisa' });
  assert.deepEqual(st.teclas, []);
  assert.equal(r.ok, false, 'fica para o dono até o tempo máximo');
  assert.equal(eventos.filter((e) => e.tipo === 'alerta' && e.codigo === 'pergunta').length, 1, 'um aviso só');
  assert.equal(st.textos.length, 1, 'sem cutucada por cima do pedido');
});

// agy 1.6.5: abrir uma página pelo Playwright passou a pedir "Allow access to this URL?", mesmo com mcp(playwright/*) liberado.
// O testador do e2e ficava parado no endereço do próprio app, e nem mensagem nem troca de motor chegavam a ele.
const NAVEGA = { name: 'call_mcp_tool', args: { ServerName: '"playwright"', ToolName: '"browser_navigate"' } };
const MENU_URL = "> 1. Yes, allow access\n  2. Yes, and always allow access to 'exemplo.com' in this conversation\n  4. No, deny access";

test('endereço do app do e2e: já vai liberado para o agy, com a porta, e nenhum outro', { timeout: 120000 }, async () => {
  const { settings } = await comPedido('node --test', { origens: ['http://127.0.0.1:5180', 'http://localhost:5180', 'https://api.exemplo.com'] });
  const urls = settings.permissions.allow.filter((x) => /^execute_url/.test(x));
  assert.deepEqual(urls.sort(), ['execute_url(127.0.0.1:5180)', 'execute_url(api.exemplo.com)', 'execute_url(localhost:5180)']);
});

test('endereço fora dos liberados: o hub recusa com Esc e diz ao agente, sem ficar parado', { timeout: 120000 }, async () => {
  const { r, st, eventos } = await comPedido(NAVEGA, { pergunta: 'Browser action\nexemplo.com\nAllow access to this URL?', menu: MENU_URL, maxMin: 0.8 });
  assert.deepEqual(st.teclas, ['\x1b'], 'nunca Enter: ele liberaria o endereço');
  assert.match(st.textos[1].dados, /exemplo\.com/);
  assert.match(st.textos[1].dados, /e2e\.origens/);
  assert.deepEqual(eventos.filter((e) => e.tipo === 'permissao').map((e) => [e.decisao, e.alvo]), [['negar', 'exemplo.com']]);
  assert.equal(eventos.some((e) => e.tipo === 'alerta'), false);
  assert.equal(r.ok, true, JSON.stringify(r));
});

test('troca de motor com uma pergunta aberta: vale na hora, mesmo atrás de uma cutucada na fila', { timeout: 120000 }, async () => {
  const { r, st } = await comPedido('node --test', { menu: '> A. Outra coisa', maxMin: 0.5, controle: [{ acao: 'cutucar' }, { acao: 'trocar', motor: 'opencode' }] });
  assert.deepEqual(r.trocar, { motor: 'opencode', modelo: null }, JSON.stringify(r));
  assert.deepEqual(st.teclas, []);
  assert.equal(st.textos.length, 1, 'a cutucada não é colada por cima da pergunta');
});

test('endereço na tela, sem linha no log (o agente grava na pasta dele): a cutucada não dá Enter', { timeout: 120000 }, async () => {
  const { st } = await comPedido(NAVEGA, { pergunta: 'Browser action\nexemplo.com\nAllow access to this URL?', menu: MENU_URL, semLog: true, semEvento: 0.1, maxMin: 0.6 });
  assert.deepEqual(st.teclas, [], 'o Enter liberaria o endereço');
  assert.equal(st.textos.length, 1, 'nada é colado por cima da pergunta');
});

test('endereço recusado: a pergunta velha ainda no fim da tela não segura o agente', { timeout: 120000 }, async () => {
  const { r, st } = await comPedido(NAVEGA, { pergunta: 'Browser action\nexemplo.com\nAllow access to this URL?', menu: MENU_URL, maxMin: 0.8, rastro: true });
  assert.deepEqual(st.teclas, ['\x1b']);
  assert.equal(r.ok, true, JSON.stringify(r));
});

// Medido em 97 telas reais: "? for shortcuts" sempre começa a linha, e só aparece com o agy livre.
test('perguntaNaTela: o que prova que a pergunta fechou, e o que não prova', () => {
  const url = `127.0.0.1:5180\nAllow access to this URL?\n${MENU_URL}\n  Navigate\nesc to cancelauto · sdlc-tester\n`;
  const livre = '? for shortcutsauto · sdlc-tester\n';
  const aberta = { respondida: false, livre: false };
  assert.equal(perguntaNaTela(livre), null, 'sem pergunta');
  assert.deepEqual(perguntaNaTela(url), aberta);
  assert.deepEqual(perguntaNaTela(`${livre}${url}`), aberta, 'rodapé de antes não vale');
  assert.deepEqual(perguntaNaTela(`${url}${livre}${url}`), aberta, 'pergunta nova depois da fechada');
  assert.deepEqual(perguntaNaTela('Run this command?\n> 1. Yes, run command\nesc to cancel'), aberta);
  assert.deepEqual(perguntaNaTela(`${url}[####----] Context: 2% | Model: Gemini 4 Hydrogen · low\n`), aberta, 'a status line não diz que o agy está livre');
  assert.deepEqual(perguntaNaTela(url.replace('4. No, deny', "3. Yes, and always allow 'echo ? for shortcuts'\n  4. No, deny")), aberta, 'texto no meio da linha não é o rodapé');
  assert.deepEqual(perguntaNaTela("> 1. Yes, run command\n  2. Yes, and always allow 'x\n? for shortcuts'\n  4. No, cancel\nesc to cancel"), { respondida: true, livre: false }, 'linha forjada no menu: o rodapé de verdade vem depois, e sem livre ninguém dá Enter');
  assert.deepEqual(perguntaNaTela(`${url}  Interrupted · What should Antigravity CLI do instead?\n${livre}`), { respondida: true, livre: true });
  assert.deepEqual(perguntaNaTela(`${url}${livre}Generating...\nesc to cancel`), { respondida: true, livre: false }, 'já fechou; o agente voltou a trabalhar');
});

test('pergunta na tela sem linha no log e sem a chamada na conversa (gravação atrasada): nenhum Enter', { timeout: 120000 }, async () => {
  const { st } = await comPedido(NAVEGA, { pergunta: 'Browser action\nexemplo.com\nAllow access to this URL?', menu: MENU_URL, semLog: true, semChamada: true, semEvento: 0.1, maxMin: 0.6 });
  assert.deepEqual(st.teclas, []);
  assert.equal(st.textos.length, 1);
});

test('comando na tela sem linha no log e sem a chamada na conversa: nenhum Enter', { timeout: 120000 }, async () => {
  const { st } = await comPedido('git push origin main', { semLog: true, semChamada: true, semEvento: 0.1, maxMin: 0.6 });
  assert.deepEqual(st.teclas, []);
  assert.equal(st.textos.length, 1);
});

test('menu com um rodapé forjado no texto do comando, sem linha no log: nenhum Enter', { timeout: 120000 }, async () => {
  const { st } = await comPedido('git push origin main', { menu: "> 1. Yes, run command\n  2. Yes, and always allow 'x\n? for shortcuts'\n  4. No, cancel", semLog: true, semEvento: 0.1, maxMin: 0.6 });
  assert.deepEqual(st.teclas, []);
  assert.equal(st.textos.length, 1);
});
