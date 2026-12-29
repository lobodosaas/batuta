// E6/W8: o orquestrador trabalha só por ferramentas MCP do hub (token do Estúdio, escrita de planejamento conferida, nada bloqueante).
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sessaoDoCanal, ferramentasDoPapel, chamarFerramenta } from '../plugin/hub/lib/canal.mjs';
import { registrarSessaoCanal } from '../plugin/hub/lib/canal-sessao.mjs';
import { emitirTokenOrquestrador, tokenOrquestradorValido, revogarTokenOrquestrador, gravarMcpDoCanal, envSemCanal, FERRAMENTAS_ORQUESTRADOR } from '../plugin/hub/lib/canal-orquestrador.mjs';
import { montarEnv } from '../plugin/hub/lib/acp.mjs';
import { envDoHarness } from '../plugin/hub/lib/harness-tui.mjs';
import { envSemEstudio } from '../plugin/hub/lib/verify-falhas.mjs';
import { projetoHub } from './projeto-hub.mjs';

const MCP = fileURLToPath(new URL('../plugin/hub/mcp-batuta.mjs', import.meta.url));
const temp = () => mkdtempSync(join(tmpdir(), 'agy-w8-'));

/** Projeto adotado com a demanda `todo` ainda sem init e a sessão MCP do orquestrador com o token do Estúdio. */
function cenario({ iniciar = false } = {}) {
  const t = projetoHub({ iniciar });
  const home = temp();
  const token = emitirTokenOrquestrador({ repo: t.repo, home });
  const env = { BATUTA_PAPEL: 'orquestrador', BATUTA_CWD: t.repo, AGY_SDLC_ORQ_TOKEN: token };
  const s = sessaoDoCanal({ env, cwd: t.repo, home });
  assert.equal(s.ok, true, s.erro);
  return { t, home, token, env, ctx: s.ctx, chamar: (nome, args) => chamarFerramenta(s.ctx, nome, args) };
}
const json = (r) => JSON.parse(r.texto);

test('W8: o token do orquestrador só nasce no Estúdio e no disco fica só o hash', () => {
  const t = projetoHub({ iniciar: false }); const home = temp();
  const token = emitirTokenOrquestrador({ repo: t.repo, home });
  assert.match(token, /^orq_[0-9a-f]{64}$/);
  assert.equal(tokenOrquestradorValido({ repo: t.repo, token, home }), true);
  assert.equal(tokenOrquestradorValido({ repo: t.repo, token: 'orq_errado', home }), false);
  assert.equal(tokenOrquestradorValido({ repo: temp(), token, home }), false, 'token de outro projeto não vale');
  assert.equal(readFileSync(join(home, '.agy-sdlc', 'orquestrador-tokens.json'), 'utf8').includes(token), false, 'o token nunca fica em claro');
  const novo = emitirTokenOrquestrador({ repo: t.repo, home });
  assert.equal(tokenOrquestradorValido({ repo: t.repo, token, home }), false, 'a emissão nova invalida a anterior');
  assert.equal(tokenOrquestradorValido({ repo: t.repo, token: novo, home }), true);
  revogarTokenOrquestrador({ repo: t.repo, home });
  assert.equal(tokenOrquestradorValido({ repo: t.repo, token: novo, home }), false);
});

test('W8: token de agente (dev etc.) nunca abre as ferramentas do orquestrador', () => {
  const { t, home, ctx } = cenario();
  // Um dev tenta se declarar orquestrador com o próprio token (ou um inventado).
  for (const token of ['token-do-dev', 'orq_inventado']) {
    const r = sessaoDoCanal({ env: { BATUTA_PAPEL: 'orquestrador', BATUTA_CWD: t.repo, BATUTA_TOKEN: token }, cwd: t.repo, home });
    assert.equal(r.ok, false);
    assert.match(r.erro, /token do orquestrador/);
  }
  // Pelo registro de sessões do disco também.
  const cwd = temp();
  registrarSessaoCanal({ cwd, runDir: temp(), papel: 'orquestrador', token: 'token-do-dev', home });
  assert.equal(sessaoDoCanal({ env: {}, cwd, home }).ok, false);
  // E o papel dev, com sessão legítima, não lista nem chama nada do orquestrador.
  const nomes = FERRAMENTAS_ORQUESTRADOR.map((f) => f.name);
  const dev = ferramentasDoPapel('dev').map((f) => f.name);
  assert.deepEqual(nomes.filter((n) => dev.includes(n)), []);
  const devCtx = { runDir: temp(), papel: 'dev', cwd: t.repo, token: 'x' };
  assert.match(chamarFerramenta(devCtx, 'hub_status', {}).texto, /desconhecida/);
  assert.match(chamarFerramenta(devCtx, 'escrever_spec', { slug: 'todo', texto: 'x' }).texto, /desconhecida/);
  assert.equal(ctx.papel, 'orquestrador');
});

test('W8: tools/list no processo MCP: lista com o token do orquestrador, vazio com o de dev', () => {
  const { t, home, token } = cenario();
  const chamarMcp = (env) => {
    const r = spawnSync(process.execPath, [MCP], { cwd: t.repo, input: `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })}\n`, env: { ...process.env, HOME: home, USERPROFILE: home, AGY_SDLC_HOME: join(home, '.agy-sdlc'), ...env }, encoding: 'utf8', timeout: 20000, windowsHide: true });
    return JSON.parse(r.stdout.trim().split('\n')[0]).result.tools.map((x) => x.name);
  };
  const orq = chamarMcp({ BATUTA_PAPEL: 'orquestrador', BATUTA_CWD: t.repo, AGY_SDLC_ORQ_TOKEN: token });
  for (const n of ['hub_status', 'hub_init', 'hub_stage', 'hub_approve', 'hub_reject', 'hub_retomar', 'hub_entregar', 'hub_despertar', 'hub_alerta', 'escrever_spec', 'escrever_plano', 'ler_arquivo', 'diff_demanda', 'ler_verify']) assert.ok(orq.includes(n), n);
  assert.equal(orq.includes('entregar_resultado'), false);
  const dev = chamarMcp({ BATUTA_RUN_DIR: temp(), BATUTA_PAPEL: 'dev', BATUTA_CWD: t.repo, BATUTA_TOKEN: 'token-dev' });
  assert.ok(dev.includes('entregar_resultado'));
  assert.equal(dev.some((n) => n.startsWith('hub_') || n.startsWith('escrever_')), false);
  const falso = chamarMcp({ BATUTA_PAPEL: 'orquestrador', BATUTA_CWD: t.repo, BATUTA_TOKEN: 'token-dev' });
  assert.deepEqual(falso, [], 'declarar-se orquestrador sem o token do Estúdio não lista nada');
});

test('W8: init e status funcionam pelo MCP', () => {
  const { chamar } = cenario();
  const i = chamar('hub_init', { slug: 'todo', adw: 'hotfix' });
  assert.equal(i.ok, true, i.texto);
  assert.equal(json(i).slug, 'todo');
  const s = chamar('hub_status', {});
  assert.equal(s.ok, true, s.texto);
  assert.ok(json(s).demandas.some((d) => d.slug === 'todo'));
  assert.equal(json(chamar('hub_status', { slug: 'todo' })).pipeline.slug, 'todo');
  assert.equal(chamar('hub_status', { slug: '../fora' }).ok, false, 'slug inválido');
});

test('W8: escrever_* grava só o planejamento, no caminho que o hub confere', () => {
  const { t, chamar } = cenario();
  assert.equal(chamar('escrever_intent', { slug: 'nova', texto: '# intent\n' }).ok, true);
  assert.equal(readFileSync(join(t.repo, 'intent', 'nova.md'), 'utf8'), '# intent\n');
  assert.equal(chamar('escrever_spec', { slug: 'nova', texto: '# SPEC\n' }).ok, true);
  assert.equal(readFileSync(join(t.repo, 'specs', 'nova', 'SPEC.md'), 'utf8'), '# SPEC\n');
  assert.equal(chamar('escrever_tarefa', { slug: 'nova', n: 2, texto: '# dev-2\n' }).ok, true);
  assert.ok(existsSync(join(t.repo, 'specs', 'nova', 'tarefas', 'dev-2.md')));
  assert.equal(chamar('escrever_orientacao', { slug: 'nova', texto: 'orientação' }).ok, true);
  assert.ok(existsSync(join(t.repo, 'specs', 'nova', 'orientacao.md')));
  assert.equal(chamar('escrever_plano', { slug: 'nova', html: '<html></html>' }).ok, true);
  assert.ok(existsSync(join(t.repo, 'docs', 'planos', 'nova', 'plano.html')));
});

test('SPEC gerada do plano não se escreve à mão antes da obra; depois do init, sim', () => {
  const { t, chamar } = cenario();
  writeFileSync(join(t.repo, 'specs', 'todo', 'SPEC.md'), '<!-- gerado de docs/planos/todo/plano.html em abc; não edite -->\n# SPEC\nStatus: draft\n');
  const r = chamar('escrever_spec', { slug: 'todo', texto: '# SPEC\nStatus: approved\n' });
  assert.equal(r.ok, false);
  assert.match(r.texto, /é gerada do plano.*data-status=\\?"approved\\?" em todas as fases/);
  writeFileSync(join(t.repo, 'specs', 'todo', 'pipeline.json'), '{}');
  assert.equal(chamar('escrever_spec', { slug: 'todo', texto: '# SPEC\nStatus: approved\n' }).ok, true, 'no meio da obra as caixas do plano são do hub');
});

test('W8: escrever fora do planejamento é negado (src, VISION, .agy-sdlc, fuga por slug ou parâmetro extra)', async () => {
  const { t, chamar } = cenario();
  const { escreverPlanejamento } = await import('../plugin/hub/lib/canal-orquestrador.mjs');
  for (const rel of ['src/x.js', 'VISION.md', '.agy-sdlc/team.json', 'tests/aceite/a.test.mjs', 'docs/adr/0001.md', 'specs/nova/pipeline.json', 'package.json']) {
    const r = escreverPlanejamento(t.repo, rel, 'x');
    assert.equal(r.ok, false, rel);
  }
  assert.equal(existsSync(join(t.repo, 'src', 'x.js')), false);
  assert.equal(chamar('escrever_spec', { slug: '../src', texto: 'x' }).ok, false);
  assert.equal(chamar('escrever_spec', { slug: 'nova', texto: 'x', caminho: 'src/x.js' }).ok, false, 'não há parâmetro de caminho');
  assert.equal(chamar('escrever_tarefa', { slug: 'nova', n: 0, texto: 'x' }).ok, false);
  assert.equal(chamar('escrever_spec', { slug: 'nova', texto: 'x'.repeat(600000) }).ok, false, 'acima do limite');
});

test('W8: as formas do dono não existem: retomar --dono, entregar --confirmado, ausente ligar, autonomia --modo, freios --limites', () => {
  const { chamar } = cenario({ iniciar: true });
  for (const [nome, args] of [
    ['hub_retomar', { slug: 'todo', dono: true }], ['hub_retomar', { slug: 'todo', 'refazer-revisao': true }], ['hub_retomar', {}],
    ['hub_entregar', { slug: 'todo', confirmado: true }], ['hub_ausente', { acao: 'ligar' }], ['hub_autonomia', { acao: 'status', modo: 'plano' }],
    ['hub_freios', { limites: '{}' }], ['hub_alerta', { tipo: 'aviso', texto: 'x', dono: true }],
  ]) {
    const r = chamar(nome, args);
    assert.equal(r.ok, false, `${nome} ${JSON.stringify(args)}`);
  }
  assert.match(chamar('hub_retomar', { slug: 'todo', dono: true }).texto, /dono/);
});

test('W8: leitura de freios, visão, ausente e autonomia; alerta ao dono', () => {
  const { chamar } = cenario({ iniciar: true });
  assert.equal(chamar('hub_freios', {}).ok, true);
  assert.equal(chamar('hub_visao', {}).ok, true);
  assert.equal(chamar('hub_ausente', { acao: 'status' }).ok, true);
  assert.equal(chamar('hub_autonomia', { acao: 'status' }).ok, true);
  assert.equal(chamar('hub_despertar', { listar: true }).ok, true);
  const a = chamar('hub_alerta', { tipo: 'aviso', texto: 'teste do canal', slug: 'todo' });
  assert.equal(a.ok, true, a.texto);
  assert.equal(chamar('hub_memoria', { slug: 'todo' }).ok, true);
});

test('W8: stage volta na hora com o estágio em segundo plano', async () => {
  const { t, chamar } = cenario({ iniciar: true });
  const antes = { ...process.env };
  Object.assign(process.env, t.env);
  try {
    const ini = Date.now();
    const r = chamar('hub_stage', { slug: 'todo' });
    assert.ok(Date.now() - ini < 8000, 'a chamada não espera o estágio');
    assert.equal(r.ok, true, r.texto);
    const j = json(r);
    assert.ok(j.iniciado === true || j.estagio !== undefined, r.texto);
    // O hub segue sozinho: a trava cai e o pipeline anda.
    const limite = Date.now() + 120000;
    const lock = join(t.repo, 'specs', 'todo', '.lock');
    while (Date.now() < limite && (existsSync(lock) || t.p().estagio === 'build' && t.p().historico?.length === 0)) await new Promise((res) => setTimeout(res, 500));
    assert.ok(t.p().historico.length > 0, 'o estágio rodou e gravou o resultado');
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in antes)) delete process.env[k];
    Object.assign(process.env, antes);
  }
});

test('W8: ler_arquivo lê dentro do projeto e recusa segredo, token, .git e fuga', () => {
  const { t, chamar } = cenario({ iniciar: true });
  writeFileSync(join(t.repo, 'README.txt'), 'linha1\nlinha2\nlinha3\n');
  assert.match(chamar('ler_arquivo', { caminho: 'README.txt' }).texto, /linha2/);
  assert.equal(chamar('ler_arquivo', { caminho: 'README.txt', a_partir_da_linha: 2, linhas: 1 }).texto, 'linha2');
  mkdirSync(join(t.repo, '.agy-sdlc', 'segredos'), { recursive: true });
  writeFileSync(join(t.repo, '.agy-sdlc', 'segredos', 'conta.json'), '{"senha":"x"}');
  writeFileSync(join(t.repo, '.agy-sdlc', 'token-estudio.txt'), 'abc');
  writeFileSync(join(t.repo, '.env'), 'API_KEY=sk-123456789012');
  writeFileSync(join(t.repo, 'chave.pem'), 'x');
  // Registros de servidor do hub (endereço com token ou senha): o do OpenCode do time fica na pasta do run.
  mkdirSync(join(t.repo, 'specs', 'x', 'runs', 'r', 'dev-1'), { recursive: true });
  writeFileSync(join(t.repo, 'specs', 'x', 'runs', 'r', 'dev-1', 'opencode-servidor.json'), '{"senha":"x"}');
  writeFileSync(join(t.repo, '.agy-sdlc', 'estudio-servidor.json'), '{"url":"x"}');
  for (const c of ['.agy-sdlc/segredos/conta.json', '.agy-sdlc/token-estudio.txt', '.env', 'chave.pem', '.git/config', '../fora.txt', 'nao-existe.txt', 'specs/x/runs/r/dev-1/opencode-servidor.json', '.agy-sdlc/estudio-servidor.json']) assert.equal(chamar('ler_arquivo', { caminho: c }).ok, false, c);
  assert.match(chamar('ler_arquivo', { caminho: '.agy-sdlc/segredos/conta.json' }).texto, /segredo/);
  writeFileSync(join(t.repo, 'grande.txt'), 'a'.repeat(300000));
  assert.match(chamar('ler_arquivo', { caminho: 'grande.txt' }).texto, /cortado/);
});

test('W8: diff, log e verify da demanda', () => {
  const { t, chamar } = cenario({ iniciar: true });
  const d = chamar('diff_demanda', { slug: 'todo', estatistica: true });
  assert.equal(d.ok, true, d.texto);
  assert.equal(chamar('diff_demanda', { slug: 'todo', caminho: '--output=x' }).ok, false);
  const l = chamar('log_demanda', { slug: 'todo', n: 5 });
  assert.equal(l.ok, true);
  assert.equal(chamar('ler_verify', { slug: 'todo' }).ok, true);
  assert.equal(chamar('diff_demanda', { slug: 'nao-existe' }).ok, false);
  void t;
});

test('W8 GAP1: o token do canal não está no ambiente da sessão; vai só na config do servidor MCP, fora do repo', () => {
  const fonte = readFileSync(fileURLToPath(new URL('../plugin/estudio/server.mjs', import.meta.url)), 'utf8');
  const envOrq = /const ENV_ORQ = \{[^}]*\}/.exec(fonte)[0];
  assert.doesNotMatch(envOrq, /TOKEN|BATUTA/, 'ENV_ORQ não leva token nem identidade do canal');
  const t = projetoHub({ iniciar: false }); const home = temp();
  const token = emitirTokenOrquestrador({ repo: t.repo, home });
  const arq = gravarMcpDoCanal({ repo: t.repo, token, home });
  assert.equal(arq.startsWith(t.repo), false, 'fora do repo');
  assert.ok(arq.startsWith(home));
  const cfg = JSON.parse(readFileSync(arq, 'utf8')).mcpServers.batuta;
  assert.equal(cfg.env.BATUTA_PAPEL, 'orquestrador');
  assert.equal(cfg.env.BATUTA_TOKEN, token);
  assert.equal(cfg.env.BATUTA_CWD, t.repo);
  // A config funciona de ponta a ponta: o servidor MCP sobe com ela e lista as ferramentas.
  const r = spawnSync(process.execPath, cfg.args, { cwd: t.repo, input: `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })}\n`, env: { ...process.env, HOME: home, USERPROFILE: home, ...cfg.env, AGY_SDLC_HOME: join(home, '.agy-sdlc') }, encoding: 'utf8', timeout: 20000, windowsHide: true });
  assert.ok(JSON.parse(r.stdout.trim().split('\n')[0]).result.tools.some((x) => x.name === 'hub_status'));
});

test('W8 GAP1: o que o hub abre (agente ACP, harness TUI, filhos do canal) não herda o token nem a identidade do canal', () => {
  const antes = { ...process.env };
  Object.assign(process.env, { AGY_SDLC_ORQ_TOKEN: 'orq_segredo', BATUTA_PAPEL: 'orquestrador', BATUTA_TOKEN: 'orq_segredo', BATUTA_CWD: '/x', BATUTA_RUN_DIR: '/y' });
  try {
    const env = montarEnv({ FOO: '1' });
    for (const k of ['AGY_SDLC_ORQ_TOKEN', 'BATUTA_PAPEL', 'BATUTA_TOKEN', 'BATUTA_CWD', 'BATUTA_RUN_DIR']) assert.equal(env[k], undefined, k);
    assert.equal(env.FOO, '1');
    assert.equal(montarEnv(null).AGY_SDLC_ORQ_TOKEN, undefined);
    assert.equal(envDoHarness('claude').AGY_SDLC_ORQ_TOKEN, null, 'o harness TUI remove a variável');
    assert.equal(envDoHarness('codex').AGY_SDLC_ORQ_TOKEN, null);
    assert.equal(envSemCanal(process.env).BATUTA_TOKEN, undefined);
    assert.equal(envSemEstudio(process.env).AGY_SDLC_ORQ_TOKEN, undefined, 'o verify também não');
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in antes)) delete process.env[k];
    Object.assign(process.env, antes);
  }
});

test('W8 GAP1: BATUTA_PAPEL=orquestrador com o token de um run de agente é recusado', () => {
  const { t, home } = cenario();
  const cwd = t.repo;
  registrarSessaoCanal({ cwd, runDir: temp(), papel: 'dev', token: 'token-de-run-do-dev', home });
  const r = sessaoDoCanal({ env: { BATUTA_PAPEL: 'orquestrador', BATUTA_CWD: cwd, BATUTA_TOKEN: 'token-de-run-do-dev', BATUTA_RUN_DIR: temp() }, cwd, home });
  assert.equal(r.ok, false);
  assert.match(r.erro, /token do orquestrador/);
});

test('W8 GAP2: escrever_intent não aprova nem muda a origem de um intent que não veio do dono', () => {
  const { t, chamar } = cenario();
  mkdirSync(join(t.repo, 'intent'), { recursive: true });
  const de = join(t.repo, 'intent', 'de-fora.md');
  writeFileSync(de, '# Intent: De fora\n\nStatus: draft\nOrigem: cron x\n\nCorpo.\n');
  const aprovar = chamar('escrever_intent', { slug: 'de-fora', texto: '# Intent: De fora\n\nStatus: approved\nOrigem: cron x\n\nCorpo.\n' });
  assert.equal(aprovar.ok, false);
  assert.match(aprovar.texto, /veio de fora do dono/);
  assert.equal(chamar('escrever_intent', { slug: 'de-fora', texto: '# Intent: De fora\n\nStatus: draft\nCorpo.\n' }).ok, false, 'apagar a origem também');
  assert.match(readFileSync(de, 'utf8'), /Status: draft\nOrigem: cron x/, 'o arquivo não mudou');
  // Refinar o corpo, com a mesma linha de Status e de origem, pode.
  assert.equal(chamar('escrever_intent', { slug: 'de-fora', texto: '# Intent: De fora\n\nStatus: draft\nOrigem: cron x\n\nCorpo refinado.\n' }).ok, true);
  // Novo rascunho de fora pode nascer; intent do dono (sem origem) segue livre.
  assert.equal(chamar('escrever_intent', { slug: 'novo-de-fora', texto: '# Intent\n\nStatus: draft\nOrigem: issue 4\n' }).ok, true);
  assert.equal(chamar('escrever_intent', { slug: 'do-dono', texto: '# Intent\n\nStatus: approved\n' }).ok, true);
  // No registro do hub, o intent é de fora mesmo sem a linha de origem.
  writeFileSync(join(t.repo, 'intent', 'registrado.md'), '# Intent\n\nStatus: draft\n');
  mkdirSync(join(t.repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(t.repo, '.agy-sdlc', 'intents-de-fora.json'), JSON.stringify({ itens: { registrado: { origem: 'cron', quando: new Date().toISOString() } } }));
  assert.equal(chamar('escrever_intent', { slug: 'registrado', texto: '# Intent\n\nStatus: approved\n' }).ok, false);
});

test('W8 GAP3: o log do estágio destacado fica fora do git (adopt ignora .agy-sdlc/mcp/)', () => {
  const t = projetoHub({ iniciar: false });
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('../plugin/hub/agy-hub.mjs', import.meta.url)), 'adopt', '--repo', t.repo], { cwd: t.repo, env: { ...process.env, ...t.env }, encoding: 'utf8', timeout: 120000, windowsHide: true });
  assert.equal(JSON.parse(r.stdout.trim().split('\n').pop()).ok, true, r.stdout + r.stderr);
  assert.match(readFileSync(join(t.repo, '.gitignore'), 'utf8'), /^\.agy-sdlc\/mcp\/$/m);
});

test('hub_plano: o orquestrador sem shell chama produto e arquiteto e gera a SPEC', async () => {
  const { t, chamar } = cenario();
  assert.match(chamar('hub_plano', { slug: 'nova', acao: 'resultado' }).texto, /nenhum "stories"/);
  assert.equal(chamar('hub_plano', { slug: 'nova', acao: 'aprovar' }).ok, false, 'ação fora da lista');
  assert.equal(chamar('hub_plano', { slug: '../x', acao: 'gerar' }).ok, false, 'slug inválido');
  assert.match(chamar('hub_plano', { slug: 'nova', acao: 'gerar' }).texto, /falta o plano/);
  // Sem plano, o conferir do hub responde na hora: serve para provar o vaivém sem agente.
  const i = chamar('hub_plano', { slug: 'nova', acao: 'conferir' });
  assert.equal(i.ok, true, i.texto); assert.equal(json(i).em_segundo_plano, true);
  let r;
  for (let n = 0; n < 60; n++) { r = chamar('hub_plano', { slug: 'nova', acao: 'resultado' }); if (!/"rodando":true/.test(r.texto)) break; await new Promise((ok) => setTimeout(ok, 250)); }
  assert.equal(r.ok, false); assert.match(r.texto, /falta o plano/);
  // Rodou pelo terminal (`plano conferir --rodar`): o aviso de fim manda ler aqui, então o resultado tem que estar aqui.
  mkdirSync(join(t.repo, 'docs', 'planos', 'nova'), { recursive: true });
  writeFileSync(join(t.repo, 'docs', 'planos', 'nova', 'plano.html'), '<!doctype html><html><body data-slug="nova" data-intent="intent/nova.md"><h1>N</h1><div class="phase" data-fase="1" data-status="draft"><ul><li data-id="T1" data-tipo="tarefa" data-dono="dev-1" data-arquivos="src/a.js"><code class="status">[]</code> Faz</li><li data-id="A1" data-tipo="aceite" data-prova="teste"><code class="status">[]</code> Vale</li></ul></div></body></html>');
  const cli = spawnSync(process.execPath, [fileURLToPath(new URL('../plugin/hub/agy-hub.mjs', import.meta.url)), 'plano', 'conferir', 'nova', '--rodar', '--repo', t.repo], { cwd: t.repo, encoding: 'utf8', windowsHide: true });
  const terminal = JSON.parse(cli.stdout.trim().split('\n').pop());
  assert.equal(terminal.pulado, true, cli.stdout + cli.stderr);
  assert.deepEqual(json(chamar('hub_plano', { slug: 'nova', acao: 'resultado' })), terminal);
});
