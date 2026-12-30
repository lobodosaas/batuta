// Relatório de erros: o que falhou em todos os projetos, somado por causa. Começa pela gravação: ferramenta que falha
// precisa deixar o motivo no eventos.jsonl do run, em qualquer IA.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { ALERTAS } from '../plugin/hub/lib/alertas.mjs';
import { relatorioDeErros, TIPOS_DE_ERRO } from '../plugin/hub/lib/erros.mjs';
import { hooksDaPonte, prepararHarness, runDoOrq } from '../plugin/hub/lib/harness-tui.mjs';
import { executarPonte, passosDaPonte } from '../plugin/hub/lib/ponte-tui.mjs';
import { listarProjetos, registrarProjeto, removerProjeto } from '../plugin/hub/lib/projetos.mjs';
import { lerJsonl } from '../plugin/hub/lib/util.mjs';
import { falhaDoUpdate } from '../plugin/hub/lib/worker.mjs';
import { eventoDoTranscript } from '../plugin/hub/lib/worker-tui.mjs';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const HUB = join(RAIZ, 'plugin', 'hub', 'agy-hub.mjs');
const TELA = join(RAIZ, 'plugin', 'estudio', 'public', 'mod-portal', 'erros.js');
const temp = (p = 'agy-erros-') => mkdtempSync(join(tmpdir(), p));
const AGORA = Date.parse('2026-12-30T12:00:00Z');
const ha = (dias, seg = 0) => new Date(AGORA - dias * 86400000 + seg * 1000).toISOString();

function projeto(nome) {
  const repo = join(temp(), nome);
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  execFileSync('git', ['init', '-q', '-b', 'main'], { windowsHide: true, cwd: repo });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ pr_base: 'main' }));
  return repo;
}
const linhas = (l) => l.map((x) => JSON.stringify(x)).join('\n') + '\n';
/** Um run gravado como o hub grava: eventos.jsonl e sessao.json em specs/<slug>/runs/<run>/<agente>. */
function run(repo, { slug = 'loja', run: r = 'build-1', agente = 'dev-1', motor = 'opencode' }, eventos, cru = '') {
  const dir = join(repo, 'specs', slug, 'runs', r, agente);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'sessao.json'), JSON.stringify({ motor }));
  writeFileSync(join(dir, 'eventos.jsonl'), linhas(eventos) + cru);
  return join(dir, 'eventos.jsonl');
}
const falha = (t, ferramenta, erro, extra = {}) => ({ t, tipo: 'passo', ferramenta, titulo: ferramenta, status: 'failed', ...(erro ? { erro } : {}), ...extra });
const nega = (t, regra, alvo, extra = {}) => ({ t, tipo: 'permissao', ferramenta: 'Bash', alvo, decisao: 'negar', regra, ...extra });

// ---------------------------------------------------------------- gravação
test('Claude Code: a falha chega por PostToolUseFailure; a ponte escuta e grava o motivo, sem segredo', () => {
  const claude = hooksDaPonte('claude', 'x');
  assert.equal(claude.PostToolUseFailure[0].matcher, '*');
  assert.equal(hooksDaPonte('codex', 'x').PostToolUseFailure, undefined, 'o Codex não tem esse evento');
  const h = prepararHarness({ motor: 'claude', ptyId: 'e.build-1.dev-1', runDir: temp(), cwd: temp(), papel: 'dev', permissoes: {}, mcps: [], nome: 'dev-1' });
  const manda = (e) => executarPonte(JSON.stringify(e), h.arqPonte);
  // Formato visto no Claude Code 2.1.358.
  manda({ hook_event_name: 'PostToolUseFailure', tool_name: 'Read', tool_input: { file_path: '/x/a.txt' }, error: 'File does not exist. API_KEY=abc123segredo', is_interrupt: false });
  manda({ hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_input: { command: 'npm test' }, error: 'interrompido', is_interrupt: true });
  const ev = lerJsonl(h.eventos);
  assert.equal(ev.length, 1, 'interrupção do dono ou do hub não é falha da ferramenta');
  assert.equal(ev[0].falhou, true);
  assert.match(ev[0].saida, /^File does not exist\./);
  assert.doesNotMatch(ev[0].saida, /abc123segredo/);
  const e = eventoDoTranscript(passosDaPonte(ev)[0]);
  assert.deepEqual([e.tipo, e.ferramenta, e.status], ['passo', 'Read', 'failed']);
  assert.match(e.erro, /^File does not exist\./);
});

test('orquestrador: ferramenta que falhou fica no eventos.jsonl dele (a ponte.jsonl zera a cada abertura)', () => {
  const repo = projeto('orq'); const runDir = runDoOrq(repo);
  const h = prepararHarness({ motor: 'claude', ptyId: 'orq', runDir, cwd: repo, papel: 'orquestrador', permissoes: {}, mcps: [], nome: 'orq' });
  executarPonte(JSON.stringify({ hook_event_name: 'PostToolUseFailure', tool_name: 'Read', tool_input: { file_path: 'x' }, error: 'File does not exist.' }), h.arqPonte);
  executarPonte(JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'Read', tool_input: { file_path: 'y' }, tool_response: {} }), h.arqPonte);
  const ev = lerJsonl(join(runDir, 'eventos.jsonl'));
  assert.deepEqual(ev.map((e) => [e.tipo, e.motor, e.ferramenta, e.status, e.erro]), [['passo', 'claude', 'Read', 'failed', 'File does not exist.']]);
});

test('a recusa da trava guarda por que recusou', () => {
  const repo = projeto('recusa'); const runDir = temp();
  const h = prepararHarness({ motor: 'claude', ptyId: 'orq', runDir, cwd: repo, papel: 'orquestrador', permissoes: { raiz: repo }, mcps: [], nome: 'orq' });
  executarPonte(JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: `node ${HUB} freios --limites x` }, cwd: repo }), h.arqPonte);
  const [e] = lerJsonl(join(runDir, 'eventos.jsonl'));
  assert.deepEqual([e.decisao, e.regra], ['negar', 'orquestrador-shell']);
  assert.ok(e.motivo?.length > 10, JSON.stringify(e));
});

test('OpenCode e Codex: o motivo sai da resposta da ferramenta', () => {
  // Formato visto no OpenCode 2.6.7 (opencode acp).
  const u = { status: 'failed', title: 'read', content: [{ type: 'content', content: { type: 'text', text: 'File not found: nao-existe.txt' } }], rawOutput: { metadata: {}, error: 'File not found: nao-existe.txt' } };
  assert.deepEqual(falhaDoUpdate(u, { entrada: { path: 'nao-existe.txt' } }), { erro: 'File not found: nao-existe.txt', alvo: 'nao-existe.txt' });
  assert.deepEqual(falhaDoUpdate({ status: 'failed', rawOutput: 'EPERM: x' }, {}), { erro: 'EPERM: x' });
  assert.deepEqual(falhaDoUpdate({ status: 'failed' }, {}), {});
  assert.doesNotMatch(falhaDoUpdate({ rawOutput: { error: 'token=abc123segredo' } }, { entrada: { command: 'x --token abc123segredo' } }).erro + '', /abc123segredo/);
  const h = prepararHarness({ motor: 'codex', ptyId: 'e.build-1.dev-2', runDir: temp(), cwd: temp(), papel: 'dev', permissoes: {}, mcps: [], nome: 'dev-2' });
  executarPonte(JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'rg x' }, tool_response: { exit_code: 1, stderr: 'nada' } }), h.arqPonte);
  assert.match(lerJsonl(h.eventos)[0].saida, /^Exit code 1\nnada/);
});

// ---------------------------------------------------------------- relatório
test('soma por causa em todos os projetos: ferramenta, trava, sessão e demanda; o mais repetido vem primeiro', () => {
  const a = projeto('alfa'); const b = projeto('beta');
  run(a, {}, [falha(ha(1), 'read', 'File not found: src/a.ts'), falha(ha(1, 5), 'read', 'File not found: "/tmp/área/b 2.ts"'), nega(ha(1, 9), 'plano-protegido', 'cat specs/x/plano.html')]);
  run(b, { agente: 'tester' }, [falha(ha(0, -60), 'read', 'File not found: lib/c.go'), falha(ha(2), 'edit', 'oldString not found')]);
  writeFileSync(join(b, '.agy-sdlc', 'alertas.jsonl'), linhas([
    { t: ha(1), slug: 'loja', run: 'e2e-1', agente: 'tester', codigo: 'nao_abriu', nivel: 'erro', detalhe: 'a TUI não ficou pronta em 90 s' },
    { t: ha(1), slug: 'loja', run: 'build-1', agente: 'dev-1', codigo: 'bloqueado', nivel: 'atencao', detalhe: 'app fora do ar' },
    { t: ha(1), slug: '-', codigo: 'config_fora', nivel: 'info', detalhe: 'mudou' },
    { t: ha(1), slug: '-', codigo: 'aviso', nivel: 'info', detalhe: 'fim' },
  ]));
  const r = relatorioDeErros({ projetos: { alfa: a, beta: b }, dias: 7, agora: AGORA });
  assert.equal(r.total, 7);
  assert.deepEqual(r.porTipo, { ferramenta: 4, trava: 1, sessao: 1, demanda: 1, comando: 0 });
  const [g] = r.grupos;
  assert.deepEqual([g.tipo, g.motor, g.codigo, g.vezes, g.projetos], ['ferramenta', 'opencode', 'read', 3, { alfa: 2, beta: 1 }]);
  assert.equal(g.ultima, ha(0, -60)); assert.equal(g.primeira, ha(1));
  assert.deepEqual([g.exemplos[0].projeto, g.exemplos[0].slug, g.exemplos[0].run, g.exemplos[0].agente], ['beta', 'loja', 'build-1', 'tester'], 'o exemplo mais novo primeiro');
  assert.deepEqual(r.grupos.map((x) => x.codigo).sort(), ['bloqueado', 'edit', 'nao_abriu', 'plano-protegido', 'read'], 'aviso e mudança de configuração não são erro');
});

test('uma recusa conta uma vez: a ferramenta que falhou porque a trava barrou não vira segundo erro', () => {
  const a = projeto('recusado');
  run(a, {}, [nega(ha(1), 'leitura-fora-do-projeto', '/etc/x'), falha(ha(1, 1), 'read'), falha(ha(1, 2), 'read', 'File not found: y')]);
  const r = relatorioDeErros({ projetos: { a }, dias: 7, agora: AGORA });
  assert.deepEqual(r.porTipo, { ferramenta: 1, trava: 1, sessao: 0, demanda: 0, comando: 0 });
});

test('trava com motivo: cada motivo é um grupo, com nome legível no lugar da expressão da regra', () => {
  const a = projeto('motivos');
  run(a, {}, [
    nega(ha(1), 'comando-indireto:comando-vem-de-variavel', '$X a', { via: 'hook' }), nega(ha(1), 'comando-indireto:xargs-com-comando-sensivel', 'xargs rm', { via: 'hook' }),
    nega(ha(1), 'comando-proibido:(^|[\\s;&|(`\'"])(rm|rmdir|unlink', 'rm -r x', { via: 'hook' }), nega(ha(1), 'comando-proibido:\\bgit(\\.exe)?(?:\\s+', 'git push', { via: 'hook' }), nega(ha(1), 'plano-protegido', 'x', { via: 'hook' }),
  ]);
  const r = relatorioDeErros({ projetos: { a }, dias: 7, agora: AGORA });
  assert.deepEqual(r.grupos.map((g) => [g.codigo, g.detalhe]).sort(), [['comando-indireto', 'comando-vem-de-variavel'], ['comando-indireto', 'xargs-com-comando-sensivel'], ['comando-proibido', 'git'], ['comando-proibido', 'rm'], ['plano-protegido', undefined]]);
});

test('comando que rodou e saiu com erro fica à parte: teste vermelho não é defeito da ferramenta', () => {
  const a = projeto('vermelho');
  run(a, { motor: 'claude' }, [falha(ha(1), 'Bash', 'Exit code 1\n2 failing'), falha(ha(1, 1), 'Bash', 'Command timed out after 2m')]);
  const r = relatorioDeErros({ projetos: { a }, dias: 7, agora: AGORA });
  assert.equal(r.porTipo.comando, 1); assert.equal(r.porTipo.ferramenta, 1);
  assert.equal(r.grupos.at(-1).tipo, 'comando', 'vai por último, mesmo repetido');
});

test('o orquestrador entra na conta, com o que a trava barrou e a ferramenta que falhou', () => {
  const a = projeto('maestro');
  mkdirSync(runDoOrq(a), { recursive: true });
  writeFileSync(join(runDoOrq(a), 'eventos.jsonl'), linhas([nega(ha(1), 'orquestrador-shell', 'node x.mjs', { motivo: 'variável antes do comando', via: 'hook' }), falha(ha(1), 'Read', 'File does not exist.', { motor: 'claude' })]));
  const r = relatorioDeErros({ projetos: { a }, dias: 7, agora: AGORA });
  const trava = r.grupos.find((g) => g.tipo === 'trava');
  assert.equal(trava.exemplos[0].agente, 'orquestrador');
  assert.match(trava.exemplos[0].texto, /node x\.mjs.*variável antes do comando/);
  assert.equal(r.grupos.find((g) => g.tipo === 'ferramenta').motor, 'claude');
});

test('período, registro antigo sem motivo, linha quebrada e segredo no texto', () => {
  const a = projeto('periodo');
  const velho = run(a, { run: 'build-0' }, [falha(ha(40), 'read', 'File not found: a')]);
  utimesSync(velho, new Date(AGORA - 40 * 86400000), new Date(AGORA - 40 * 86400000));
  run(a, {}, [falha(ha(1), 'shell', null, { titulo: 'deploy --token abc123segredo' }), falha(ha(20), 'read', 'File not found: b')], '{"t":"2026-12\n');
  const de = (dias) => relatorioDeErros({ projetos: { a, sumiu: join(a, 'nao-existe') }, dias, agora: AGORA });
  assert.equal(de(7).total, 1); assert.equal(de(30).total, 2); assert.equal(de(0).total, 3, '0 = tudo');
  assert.equal(de(7).grupos[0].semMotivo, true);
  assert.doesNotMatch(JSON.stringify(de(0)), /abc123segredo/);
});

test('Antigravity, registro antigo: o motivo já estava no título', () => {
  const a = projeto('antigo'); const cru = 'Encountered error in step execution: declaring permissions: failed to parse path: src/a.ts must be absolute';
  run(a, { motor: 'agy' }, [falha(ha(1), 'read_file', null, { titulo: cru }), falha(ha(1, 1), 'read_file', cru.replace('a.ts', 'b/c.ts'), { titulo: cru })]);
  const r = relatorioDeErros({ projetos: { a }, dias: 7, agora: AGORA });
  assert.deepEqual(r.grupos.map((g) => [g.vezes, g.semMotivo]), [[2, undefined]], 'soma com o registro novo');
});

test('todo código de alerta foi classificado ou deixado de fora de propósito', () => {
  for (const c of Object.keys(ALERTAS)) assert.ok(c in TIPOS_DE_ERRO, `alerta ${c}: diga o tipo em erros.mjs (null = não é erro)`);
});

// ---------------------------------------------------------------- comando do hub, rota e tela
test('agy-hub erros: mostra o projeto; --todos é só do dono', () => {
  const a = projeto('linha');
  run(a, {}, [falha(new Date().toISOString(), 'read', 'File not found: a')]);
  registrarProjeto(a);
  const hub = (args, env = {}) => spawnSync(process.execPath, [HUB, 'erros', ...args], { cwd: a, encoding: 'utf8', windowsHide: true, env: { ...process.env, AGY_SDLC_ORQ: '', ...env } });
  const um = JSON.parse(hub([]).stdout);
  assert.equal(um.ok, true); assert.equal(um.total, 1); assert.deepEqual(Object.keys(um.grupos[0].projetos), ['linha']);
  assert.equal(JSON.parse(hub(['--todos', '--dias', '1']).stdout).total, 1);
  assert.match(JSON.parse(hub(['--todos'], { AGY_SDLC_ORQ: '1' }).stdout).erro, /é do dono/);
  assert.match(JSON.parse(hub(['--dias', 'x']).stdout).erro, /--dias/);
  for (const n of Object.keys(listarProjetos())) removerProjeto(n);
});

test('portal de verdade: /api/erros exige o token, e a página carrega a tela', { timeout: 60000 }, async () => {
  const antes = { reg: process.env.AGY_SDLC_ESTUDIO_REGISTRAR, vigia: process.env.AGY_SDLC_VIGIA };
  process.env.AGY_SDLC_ESTUDIO_REGISTRAR = '0'; process.env.AGY_SDLC_VIGIA = '0';
  const a = projeto('rota'); registrarProjeto(a);
  run(a, {}, [falha(new Date().toISOString(), 'read', '<img src=x onerror=alert(1)>')]);
  const { iniciarPortal } = await import('../plugin/estudio/portal.mjs');
  const p = await iniciarPortal(0); const B = `http://127.0.0.1:${p.porta}`; const H = { 'x-portal-token': p.token };
  try {
    assert.equal((await fetch(`${B}/api/erros`)).status, 403);
    const r = await (await fetch(`${B}/api/erros?dias=30`, { headers: H })).json();
    assert.equal(r.dias, 30); assert.equal(r.total, 1);
    assert.equal(r.grupos[0].exemplos[0].texto, '<img src=x onerror=alert(1)>', 'vai como dado; quem desenha é o textContent');
    assert.equal((await (await fetch(`${B}/api/erros?dias=lixo`, { headers: H })).json()).dias, 7, 'período inválido cai no padrão');
    assert.equal((await fetch(`${B}/api/erros`, { method: 'POST', headers: H })).status, 404);
    const html = await (await fetch(`${B}/`)).text();
    assert.match(html, /mod-portal\/erros\.js/); assert.match(html, /mod-portal\/erros\.css/);
  } finally {
    await p.fechar(); removerProjeto('rota');
    for (const [k, v] of [['AGY_SDLC_ESTUDIO_REGISTRAR', antes.reg], ['AGY_SDLC_VIGIA', antes.vigia]]) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});

test('tela: erro de agente só por textContent; mesmos textos em pt, en e es; todo código tem nome simples', () => {
  const js = readFileSync(TELA, 'utf8');
  assert.doesNotMatch(js, /innerHTML|insertAdjacentHTML|outerHTML|document\.write/);
  const bloco = js.slice(js.indexOf('const TEXTOS = {'), js.indexOf('\n  };', js.indexOf('const TEXTOS = {')) + 5);
  const T = runInNewContext(`${bloco}\nTEXTOS`);
  const chaves = (i) => Object.keys(T[i]).sort().join();
  assert.equal(chaves('en'), chaves('pt')); assert.equal(chaves('es'), chaves('pt'));
  for (const [codigo, tipo] of Object.entries(TIPOS_DE_ERRO)) if (tipo) assert.ok(T.pt[`c.${codigo}`], `falta o nome de ${codigo}`);
});
