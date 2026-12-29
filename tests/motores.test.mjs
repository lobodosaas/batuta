import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COTA, MODELOS_CONHECIDOS, acpDe, ajustarEsforco, avisoDeCota, envOpencodeTime, marcarForaDoAr, modeloDe, modelosDoCodex, motorDe, motorForaDoAr, niveisAgy, normalizarModelos, resetDaCota, separarSufixoAgy } from '../plugin/hub/lib/motores.mjs';
import { lerEstadoFake } from './estado-fake.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const HUB = join(AQUI, '..', 'plugin', 'hub', 'agy-hub.mjs');
const FAKE = join(AQUI, 'fake-agy.mjs');

test('motores: padrão agy; formato antigo de modelos vale para o agy; OpenCode com GLM-5.3-Flash por padrão', () => {
  const antigo = { modelos: { padrao: 'gemini-x', reviewer: 'gemini-y' } };
  assert.equal(motorDe(antigo, 'dev'), 'agy');
  assert.equal(modeloDe(antigo, 'reviewer').modelo, 'gemini-y');
  assert.equal(normalizarModelos(antigo.modelos).opencode.padrao, 'opencode-go/glm-5.3-flash');
  const misto = { motores: { padrao: 'agy', reviewer: 'opencode' }, modelos: { opencode: { tester: 'opencode/big-pickle' } } };
  assert.deepEqual([motorDe(misto, 'dev'), motorDe(misto, 'reviewer')], ['agy', 'opencode']);
  assert.equal(modeloDe(misto, 'reviewer').modelo, 'opencode-go/glm-5.3-flash');
  assert.equal(modeloDe(misto, 'dev').modelo, 'gemini-4-hydrogen-medium');
  assert.equal(motorDe({ motores: { dev: 'outro' } }, 'dev'), 'agy', 'motor desconhecido cai no agy');
});

test('motores: reviewer no OpenCode — o hub abre o motor certo, com permissões em "perguntar" e a persona na tarefa', { timeout: 120000 }, () => {
  const repo = mkdtempSync(join(tmpdir(), 'agy-motor-'));
  const g = (...a) => execFileSync('git', a, { windowsHide: true, cwd: repo, stdio: 'ignore' });
  g('init', '-q', '-b', 'main');
  writeFileSync(join(repo, '.gitignore'), '.agy-sdlc/\nspecs/*/runs/\nspecs/*/.lock\ncenario.json\nestado*.json\n');
  g('add', '.'); g('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init');
  g('branch', 'dev');
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ pr_base: 'dev', execucao: 'acp', verify: { cmd: '' }, motores: { padrao: 'agy', reviewer: 'opencode' }, run: { cmd: 'node -e "require(\'http\').createServer((q,s)=>s.end(\'ok\')).listen({port})"', health: 'http://127.0.0.1:{port}/', port: 18770, timeout_s: 20 } }));
  mkdirSync(join(repo, 'specs', 'x', 'tarefas'), { recursive: true });
  writeFileSync(join(repo, 'specs', 'x', 'SPEC.md'), '# SPEC\n');
  writeFileSync(join(repo, 'specs', 'x', 'tarefas', 'dev-1.md'), '# dev-1\n');
  writeFileSync(join(repo, 'cenario.json'), '{}');
  const estado = join(repo, 'estado-fake.json');
  // Os dois motores apontam para o agy falso; ele conta quando é aberto como OpenCode.
  const env = { ...process.env, AGY_SDLC_AGY_BIN: `${process.execPath}|${FAKE}`, AGY_SDLC_OPENCODE_BIN: `${process.execPath}|${FAKE}`, FAKE_AGY_CENARIO: join(repo, 'cenario.json'), FAKE_AGY_ESTADO: estado, AGY_SDLC_ESTUDIO_AUTO: '0' };
  const hub = (...a) => JSON.parse(execFileSync(process.execPath, [HUB, ...a], { windowsHide: true, cwd: repo, env, encoding: 'utf8' }).trim().split('\n').pop());
  hub('init', 'x');
  assert.equal(hub('stage', 'x').resultado, 'pass', 'build (agy)');
  const r = hub('stage', 'x');
  assert.equal(r.estagio, 'review'); assert.equal(r.resultado, 'pass');
  const sessaoRev = JSON.parse(readFileSync(join(repo, 'specs', 'x', 'runs', 'review-1', 'reviewer', 'sessao.json'), 'utf8'));
  assert.equal(sessaoRev.motor, 'opencode');
  const sessaoDev = JSON.parse(readFileSync(join(repo, 'specs', 'x', 'runs', 'build-1', 'dev-1', 'sessao.json'), 'utf8'));
  assert.equal(sessaoDev.motor, 'agy');
  assert.equal(lerEstadoFake(estado)['opencode:ask'], 1, 'só o reviewer abriu como OpenCode, com bash "ask"');
  const prompt = readFileSync(join(repo, 'specs', 'x', 'runs', 'review-1', 'reviewer', 'prompt.md'), 'utf8');
  assert.match(prompt, /sdlc-reviewer/, 'persona do time no começo da tarefa');
  assert.match(prompt, /^# Revisão/m);
  const ev = readFileSync(join(repo, 'specs', 'x', 'runs', 'review-1', 'reviewer', 'eventos.jsonl'), 'utf8');
  assert.match(ev, /"modelo":"opencode-go\/glm-5.3-flash"/, 'modelo padrão do OpenCode aplicado');
  // Fase 2: servidor HTTP da sessão (para o card abrir "opencode attach"), com senha, fora do que o navegador recebe.
  const srv = JSON.parse(readFileSync(join(repo, 'specs', 'x', 'runs', 'review-1', 'reviewer', 'opencode-servidor.json'), 'utf8'));
  assert.match(srv.url, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal(srv.senha.length, 36);
  assert.ok(!existsSync(join(repo, 'specs', 'x', 'runs', 'build-1', 'dev-1', 'opencode-servidor.json')), 'agy não sobe servidor');
});

test('motores: a política do hub entende as ferramentas do OpenCode (filePath, bash)', async () => {
  const { decidir } = await import('../plugin/hub/lib/policy.mjs');
  const wt = join(tmpdir(), 'wt-x');
  const ctx = { papel: 'dev', leitura: [wt], escrita: [wt], mcp: [], rede: [] };
  const opts = [{ optionId: 'once', kind: 'allow_once' }, { optionId: 'rej', kind: 'reject_once' }];
  const edit = (p) => decidir({ toolCall: { kind: 'edit', title: 'edit', rawInput: { filePath: p } }, options: opts }, ctx);
  assert.equal(edit(join(wt, 'a.js')).decisao, 'permitir');
  assert.equal(edit(join(tmpdir(), 'fora.js')).decisao, 'negar', 'edição fora do worktree negada');
  const bash = (c) => decidir({ toolCall: { kind: 'execute', title: c, rawInput: { command: c, description: 'x' } }, options: opts }, ctx).decisao;
  // Um verify de verdade rodando nesta máquina segura a trava de teste pesado e negaria o `npm test`: não é o que se mede aqui.
  const trava = process.env.AGY_SDLC_VERIFY_COM_TRAVA;
  process.env.AGY_SDLC_VERIFY_COM_TRAVA = '1';
  try { assert.equal(bash('npm test'), 'permitir'); } finally { if (trava === undefined) delete process.env.AGY_SDLC_VERIFY_COM_TRAVA; else process.env.AGY_SDLC_VERIFY_COM_TRAVA = trava; }
  assert.equal(bash('git push origin main'), 'negar');
  // Pedido de pasta externa do OpenCode (kind other + parentDir) e o campo filepath minúsculo.
  const repo = join(tmpdir(), 'repo-x');
  const ctxRev = { papel: 'reviewer', leitura: [repo], escrita: [join(repo, 'specs', 's', 'runs')], mcp: [], rede: [] };
  const externo = (p) => decidir({ toolCall: { kind: 'other', title: dirname(p), locations: [{ path: p }, { path: dirname(p) }], rawInput: { filepath: p, parentDir: dirname(p) } }, options: opts }, ctxRev);
  assert.equal(externo(join(repo, 'specs', 's', 'SPEC.md')).decisao, 'permitir');
  assert.equal(externo(join(tmpdir(), 'outro', 'segredo.txt')).decisao, 'negar', 'pasta fora do projeto negada');
  const escreve = (p) => decidir({ toolCall: { kind: 'edit', title: p, locations: [{ path: p }], rawInput: { filepath: p } }, options: opts }, ctxRev).decisao;
  assert.equal(escreve(join(repo, 'specs', 's', 'runs', 'resultado.json')), 'permitir');
  assert.equal(escreve(join(repo, 'app.js')), 'negar', 'reviewer não edita o projeto');
});

test('motores: OpenCode do time sem instruções pessoais, com servidor protegido por senha', () => {
  const a = acpDe('opencode', 'sdlc-reviewer', { porta: 47555, senha: 's3nha' });
  assert.deepEqual(a.args, ['--port', '47555', '--hostname', '127.0.0.1']);
  assert.equal(a.env.OPENCODE_SERVER_PASSWORD, 's3nha');
  assert.equal(a.env.OPENCODE_DISABLE_CLAUDE_CODE, '1');
  assert.equal(a.env.OPENCODE_DISABLE_EXTERNAL_SKILLS, '1');
  const cfg = JSON.parse(a.env.OPENCODE_CONFIG_CONTENT);
  assert.equal(cfg.permission.external_directory, 'ask');
  const { servers = {}, ...soltos } = cfg.mcp;
  assert.ok(Object.values(soltos).every((m) => m.enabled === false) && Object.values(servers).every((m) => m.disabled === true));
  assert.deepEqual(acpDe('agy', 'sdlc-dev').args, ['--agent', 'sdlc-dev']);
});

test('motores: cota/API do agy esgotada → a tarefa refaz no motor reserva e o próximo agente já abre nele', { timeout: 180000 }, () => {
  const repo = mkdtempSync(join(tmpdir(), 'agy-reserva-'));
  const g = (...a) => execFileSync('git', a, { windowsHide: true, cwd: repo, stdio: 'ignore' });
  g('init', '-q', '-b', 'main');
  writeFileSync(join(repo, '.gitignore'), '.agy-sdlc/\nspecs/*/runs/\nspecs/*/.lock\ncenario.json\nestado*.json\n');
  g('add', '.'); g('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init');
  g('branch', 'dev');
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ pr_base: 'dev', execucao: 'acp', verify: { cmd: '' }, motores: { padrao: 'agy', reserva: 'opencode' }, modelos: { agy: { padrao: 'gemini-x', reservas: [] } }, revisao: { cruzada: false } })); // sem a escolha da revisão cruzada (F5): aqui o teste é o reserva do executar
  mkdirSync(join(repo, 'specs', 'x', 'tarefas'), { recursive: true });
  writeFileSync(join(repo, 'specs', 'x', 'SPEC.md'), '# SPEC\n');
  writeFileSync(join(repo, 'specs', 'x', 'tarefas', 'dev-1.md'), '# dev-1\n');
  writeFileSync(join(repo, 'cenario.json'), JSON.stringify({ api_erro: 2 })); // as 2 primeiras respostas: erro de API
  const estado = join(repo, 'estado-fake.json');
  const env = { ...process.env, AGY_SDLC_AGY_BIN: `${process.execPath}|${FAKE}`, AGY_SDLC_OPENCODE_BIN: `${process.execPath}|${FAKE}`, FAKE_AGY_CENARIO: join(repo, 'cenario.json'), FAKE_AGY_ESTADO: estado, AGY_SDLC_ESTUDIO_AUTO: '0', AGY_SDLC_ESPERA_API: '0' };
  const hub = (...a) => JSON.parse(execFileSync(process.execPath, [HUB, ...a], { windowsHide: true, cwd: repo, env, encoding: 'utf8' }).trim().split('\n').pop());
  hub('init', 'x', '--adw', 'hotfix');
  const b = hub('stage', 'x');
  assert.equal(b.resultado, 'pass', JSON.stringify(b));
  const runDev = join(repo, 'specs', 'x', 'runs', 'build-1', 'dev-1');
  assert.equal(JSON.parse(readFileSync(join(runDev, 'sessao.json'), 'utf8')).motor, 'opencode', 'dev refeito no reserva');
  assert.match(readFileSync(join(runDev, 'eventos.jsonl'), 'utf8'), /"tipo":"reserva","de":"agy","para":"opencode"/);
  assert.ok(motorForaDoAr(repo, 'agy', 'gemini-x'), 'agy (família do modelo) marcado fora do ar');
  assert.match(readFileSync(join(repo, '.agy-sdlc', 'alertas.jsonl'), 'utf8'), /"codigo":"reserva"/);
  const r = hub('stage', 'x');
  assert.equal(r.resultado, 'pass', JSON.stringify(r));
  const evRev = readFileSync(join(repo, 'specs', 'x', 'runs', 'review-1', 'reviewer', 'eventos.jsonl'), 'utf8');
  assert.match(evRev, /fora do ar/, 'reviewer foi direto ao reserva');
  assert.equal(JSON.parse(readFileSync(join(repo, 'specs', 'x', 'runs', 'review-1', 'reviewer', 'sessao.json'), 'utf8')).motor, 'opencode');
});

test('motores: o navegador do tester só chega ao app em teste (--allowed-origins no Playwright MCP)', async () => {
  const { mcpServer, origensPermitidas } = await import('../plugin/hub/lib/acp.mjs');
  assert.deepEqual(origensPermitidas(['http://127.0.0.1:8766/']), ['http://127.0.0.1:8766', 'http://localhost:8766']);
  const args = mcpServer('playwright', { origens: origensPermitidas(['http://localhost:3000/app']) }).args;
  assert.equal(args[args.indexOf('--allowed-origins') + 1], 'http://localhost:3000;http://127.0.0.1:3000');
  assert.ok(!mcpServer('playwright').args.includes('--allowed-origins'), 'sem origens, sem a trava (papéis fora do e2e)');
});

test('motores: sem Google Chrome na máquina, o Playwright MCP usa o Chromium (--browser chromium)', async () => {
  const { argsNavegador, caminhosChrome } = await import('../plugin/hub/lib/acp.mjs');
  assert.deepEqual(argsNavegador({ temChrome: false }), ['--browser', 'chromium']);
  assert.deepEqual(argsNavegador({ temChrome: true }), [], 'com Chrome, fica o padrão do MCP');
  assert.deepEqual(caminhosChrome('linux'), ['/opt/google/chrome/chrome']);
  assert.ok(caminhosChrome('win32', { PROGRAMFILES: 'C:\\PF' })[0].endsWith('chrome.exe'));
});

test('esforço: nível mais próximo que o modelo aceita, empate vai para o menor; sufixo do agy', () => {
  assert.equal(ajustarEsforco('max', ['low', 'high', 'max']), 'max');
  assert.equal(ajustarEsforco('medium', ['low', 'high', 'max']), 'low', 'empate: o menor');
  assert.equal(ajustarEsforco('xhigh', ['low', 'high', 'max']), 'high');
  assert.equal(ajustarEsforco('low', ['high', 'max']), 'high');
  assert.equal(ajustarEsforco('max', ['low', 'medium', 'high', 'xhigh']), 'xhigh');
  assert.equal(ajustarEsforco('high', []), null, 'modelo sem níveis');
  assert.equal(ajustarEsforco(null, ['low']), null);
  assert.deepEqual(separarSufixoAgy('gemini-4-hydrogen-medium'), { base: 'gemini-4-hydrogen', esforco: 'medium' });
  assert.deepEqual(separarSufixoAgy('gemini-pro-orchestrator-neon'), { base: 'gemini-pro-orchestrator-neon', esforco: null });
  assert.deepEqual(niveisAgy('gemini-3.8-flash', ['gemini-3.8-flash-high', 'gemini-3.8-flash-low', 'gemini-4-neon-xhigh']), ['low', 'high']);
  // Formato antigo: sem esforço explícito, o id fica como está (o nível já vem no fim).
  assert.equal(modeloDe({}, 'dev').esforco, null);
  assert.equal(modeloDe({}, 'dev').modelo, 'gemini-4-hydrogen-medium');
  assert.equal(modeloDe({ esforco: { padrao: 'high', reviewer: 'max' } }, 'reviewer').esforco, 'max');
  assert.equal(modeloDe({ esforco: { padrao: 'high' } }, 'tester').esforco, 'high');
  assert.equal(modeloDe({ esforco: { dev: 'turbo' } }, 'dev').esforco, null, 'valor inválido é ignorado');
});

test('esforço: agy troca o sufixo do modelo; OpenCode recebe set_config_option effort ajustado', { timeout: 120000 }, () => {
  const BR = String.fromCharCode(10);
  const repo = mkdtempSync(join(tmpdir(), 'agy-esforco-'));
  const g = (...a) => execFileSync('git', a, { windowsHide: true, cwd: repo, stdio: 'ignore' });
  g('init', '-q', '-b', 'main');
  writeFileSync(join(repo, '.gitignore'), '.agy-sdlc/' + BR + 'specs/*/runs/' + BR + 'specs/*/.lock' + BR + 'cenario.json' + BR + 'estado*.json' + BR);
  g('add', '.'); g('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init');
  g('branch', 'dev');
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ pr_base: 'dev', execucao: 'acp', verify: { cmd: '' }, motores: { padrao: 'agy', reviewer: 'opencode' }, esforco: { dev: 'high', reviewer: 'medium' } }));
  mkdirSync(join(repo, 'specs', 'x', 'tarefas'), { recursive: true });
  writeFileSync(join(repo, 'specs', 'x', 'SPEC.md'), '# SPEC' + BR);
  writeFileSync(join(repo, 'specs', 'x', 'tarefas', 'dev-1.md'), '# dev-1' + BR);
  writeFileSync(join(repo, 'cenario.json'), '{}');
  const estado = join(repo, 'estado-fake.json');
  const env = { ...process.env, AGY_SDLC_AGY_BIN: `${process.execPath}|${FAKE}`, AGY_SDLC_OPENCODE_BIN: `${process.execPath}|${FAKE}`, FAKE_AGY_CENARIO: join(repo, 'cenario.json'), FAKE_AGY_ESTADO: estado, AGY_SDLC_ESTUDIO_AUTO: '0' };
  const hub = (...a) => JSON.parse(execFileSync(process.execPath, [HUB, ...a], { windowsHide: true, cwd: repo, env, encoding: 'utf8' }).trim().split(BR).pop());
  hub('init', 'x');
  assert.equal(hub('stage', 'x').resultado, 'pass', 'build (agy)');
  assert.equal(hub('stage', 'x').resultado, 'pass', 'review (OpenCode)');
  const est = lerEstadoFake(estado);
  assert.ok(est['modelo:gemini-4-hydrogen-high'] >= 1, 'agy: hydrogen + high → gemini-4-hydrogen-high');
  assert.equal(est['effort:low'], 1, 'OpenCode: medium não existe no glm (low/high/max) → low');
  const sessaoDev = JSON.parse(readFileSync(join(repo, 'specs', 'x', 'runs', 'build-1', 'dev-1', 'sessao.json'), 'utf8'));
  assert.equal(sessaoDev.esforco, 'high');
  const sessaoRev = JSON.parse(readFileSync(join(repo, 'specs', 'x', 'runs', 'review-1', 'reviewer', 'sessao.json'), 'utf8'));
  assert.equal(sessaoRev.esforco, 'low');
  const ev = readFileSync(join(repo, 'specs', 'x', 'runs', 'review-1', 'reviewer', 'eventos.jsonl'), 'utf8');
  assert.match(ev, /"tipo":"esforco-ajustado","pedido":"medium","aplicado":"low"/);
});

test('esforço na TUI do agy: modelo base + --effort ajustado (o agy recusa id com sufixo junto de --effort)', async () => {
  const { argsModeloAgy } = await import('../plugin/hub/lib/worker-tui.mjs');
  const ids = ['gemini-4-hydrogen-low', 'gemini-4-hydrogen-high', 'gemini-3.8-flash-low', 'gemini-3.8-flash-high'];
  assert.deepEqual(argsModeloAgy('gemini-4-hydrogen-medium', 'high', ids).args, ['--model', 'gemini-4-hydrogen', '--effort', 'high']);
  assert.deepEqual(argsModeloAgy('gemini-3.8-flash-high', 'max', ids).args, ['--model', 'gemini-3.8-flash', '--effort', 'high']);
  assert.deepEqual(argsModeloAgy('gemini-4-hydrogen-medium', null, ids).args, ['--model', 'gemini-4-hydrogen-medium']);
  assert.deepEqual(argsModeloAgy('gemini-pro-orchestrator-neon', 'high', ids).args, ['--model', 'gemini-pro-orchestrator-neon'], 'modelo fixo');
});

test('cota esgotada: reconhece o aviso, lê o reset e pausa o motor até ele', () => {
  const tela = 'Edited 1 file\n⚠ Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 1h17m43s.\nError ID: 597571c5\n> ';
  assert.ok(COTA.test(tela));
  assert.equal(resetDaCota(tela), (3600 + 17 * 60 + 43) * 1000);
  assert.equal(resetDaCota('Resets in 45m'), 45 * 60000);
  assert.equal(resetDaCota('resets in 2h'), 2 * 3600000);
  assert.equal(resetDaCota('sem reset'), null);
  assert.match(avisoDeCota(tela), /^⚠ Individual quota reached/);
  assert.ok(COTA.test('error: RESOURCE_EXHAUSTED'));
  // Texto comum do projeto não conta (um sistema de cobrança fala de "quota" o tempo todo).
  for (const t of ['quota mensal do plano', 'const quota = 10', 'Context: 7% | Quota: 5h 0% · week 3%']) assert.ok(!COTA.test(t), t);

  const repo = mkdtempSync(join(tmpdir(), 'agy-cota-'));
  marcarForaDoAr(repo, 'agy', 'cota', 2 * 3600000);
  const m = motorForaDoAr(repo, 'agy');
  assert.ok(m && Date.parse(m.ate) - Date.now() > 2 * 3600000 - 5000, 'pausa até o reset');
  marcarForaDoAr(repo, 'opencode', 'api');
  assert.ok(Date.parse(motorForaDoAr(repo, 'opencode').ate) - Date.now() <= 30 * 60000 + 1000, 'sem reset: 30 min');
  marcarForaDoAr(repo, 'agy', 'cota', 99 * 3600000);
  assert.ok(Date.parse(motorForaDoAr(repo, 'agy').ate) - Date.now() <= 24 * 3600000 + 1000, 'teto de 24 h');
});

test('motores: cota do agy acabou → sem repetir, a tarefa vai ao reserva e o agy fica fora até o reset', { timeout: 180000 }, () => {
  const repo = mkdtempSync(join(tmpdir(), 'agy-cota-'));
  const g = (...a) => execFileSync('git', a, { windowsHide: true, cwd: repo, stdio: 'ignore' });
  g('init', '-q', '-b', 'main');
  writeFileSync(join(repo, '.gitignore'), '.agy-sdlc/\nspecs/*/runs/\nspecs/*/.lock\ncenario.json\nestado*.json\n');
  g('add', '.'); g('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init');
  g('branch', 'dev');
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ pr_base: 'dev', execucao: 'acp', verify: { cmd: '' }, motores: { padrao: 'agy', reserva: 'opencode' }, modelos: { agy: { padrao: 'gemini-x', reservas: ['gemini-y'] } } }));
  mkdirSync(join(repo, 'specs', 'x', 'tarefas'), { recursive: true });
  writeFileSync(join(repo, 'specs', 'x', 'SPEC.md'), '# SPEC\n');
  writeFileSync(join(repo, 'specs', 'x', 'tarefas', 'dev-1.md'), '# dev-1\n');
  writeFileSync(join(repo, 'cenario.json'), JSON.stringify({ cota_agy: true }));
  const estado = join(repo, 'estado-fake.json');
  const env = { ...process.env, AGY_SDLC_AGY_BIN: `${process.execPath}|${FAKE}`, AGY_SDLC_OPENCODE_BIN: `${process.execPath}|${FAKE}`, FAKE_AGY_CENARIO: join(repo, 'cenario.json'), FAKE_AGY_ESTADO: estado, AGY_SDLC_ESTUDIO_AUTO: '0', AGY_SDLC_ESPERA_API: '0' };
  const hub = (...a) => JSON.parse(execFileSync(process.execPath, [HUB, ...a], { windowsHide: true, cwd: repo, env, encoding: 'utf8' }).trim().split('\n').pop());
  hub('init', 'x', '--adw', 'hotfix');
  const b = hub('stage', 'x');
  assert.equal(b.resultado, 'pass', JSON.stringify(b));
  const runDev = join(repo, 'specs', 'x', 'runs', 'build-1', 'dev-1');
  assert.equal(JSON.parse(readFileSync(join(runDev, 'sessao.json'), 'utf8')).motor, 'opencode', 'dev refeito no reserva');
  assert.equal(lerEstadoFake(estado).cota, 1, 'uma tentativa só no agy: nada de repetir nem trocar de modelo no mesmo motor');
  assert.match(readFileSync(join(runDev, 'eventos.jsonl'), 'utf8'), /"fase":"cota"/);
  const fora = motorForaDoAr(repo, 'agy', 'gemini-x');
  assert.ok(Date.parse(fora.ate) - Date.now() > 110 * 60000, 'agy fora até o reset (2 h), não só 30 min');
});

test('motores: o dono troca o motor de um agente no meio da tarefa → recomeça no escolhido', { timeout: 180000 }, async () => {
  const { spawn } = await import('node:child_process');
  const repo = mkdtempSync(join(tmpdir(), 'agy-troca-'));
  const g = (...a) => execFileSync('git', a, { windowsHide: true, cwd: repo, stdio: 'ignore' });
  g('init', '-q', '-b', 'main');
  writeFileSync(join(repo, '.gitignore'), '.agy-sdlc/\nspecs/*/runs/\nspecs/*/.lock\ncenario.json\nestado*.json\n');
  g('add', '.'); g('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init');
  g('branch', 'dev');
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ pr_base: 'dev', execucao: 'acp', verify: { cmd: '' }, motores: { padrao: 'agy' } }));
  mkdirSync(join(repo, 'specs', 'x', 'tarefas'), { recursive: true });
  writeFileSync(join(repo, 'specs', 'x', 'SPEC.md'), '# SPEC\n');
  writeFileSync(join(repo, 'specs', 'x', 'tarefas', 'dev-1.md'), '# dev-1\n');
  writeFileSync(join(repo, 'cenario.json'), JSON.stringify({ demora_dev_ms: 6000 }));
  const env = { ...process.env, AGY_SDLC_AGY_BIN: `${process.execPath}|${FAKE}`, AGY_SDLC_OPENCODE_BIN: `${process.execPath}|${FAKE}`, FAKE_AGY_CENARIO: join(repo, 'cenario.json'), FAKE_AGY_ESTADO: join(repo, 'estado-fake.json'), AGY_SDLC_ESTUDIO_AUTO: '0' };
  const hub = (...a) => JSON.parse(execFileSync(process.execPath, [HUB, ...a], { windowsHide: true, cwd: repo, env, encoding: 'utf8' }).trim().split('\n').pop());
  hub('init', 'x', '--adw', 'hotfix');
  assert.throws(() => execFileSync(process.execPath, [HUB, 'controle', 'x', 'dev-1', 'trocar', '--motor', 'xyz'], { windowsHide: true, cwd: repo, env, stdio: 'pipe' }), 'motor inválido');
  const p = spawn(process.execPath, [HUB, 'stage', 'x'], { cwd: repo, env, stdio: ['ignore', 'pipe', 'ignore'] });
  let out = ''; p.stdout.on('data', (d) => { out += d; });
  const fim = new Promise((ok) => p.on('exit', ok));
  const sessao = join(repo, 'specs', 'x', 'runs', 'build-1', 'dev-1', 'sessao.json');
  // Sessão aberta de verdade (com id): só então a troca tem o que refazer.
  await esperar(() => sessaoDe(sessao)?.sessionId, 'a sessão do dev-1 abrir');
  const c = hub('controle', 'x', 'dev-1', 'trocar', '--motor', 'opencode', '--modelo', 'opencode-go/glm-5.3-flash');
  assert.equal(c.acao, 'trocar');
  await fim;
  const b = JSON.parse(out.trim().split('\n').pop());
  assert.equal(b.resultado, 'pass', out);
  const s = JSON.parse(readFileSync(sessao, 'utf8'));
  assert.equal(s.motor, 'opencode', 'refeito no motor escolhido');
  assert.match(readFileSync(join(repo, 'specs', 'x', 'runs', 'build-1', 'dev-1', 'eventos.jsonl'), 'utf8'), /"tipo":"trocado"/);
});


/** Espera a condição (verificada a cada 100 ms) até `ms`; termina assim que ela vale. Estourou: falha com `oque`. */
async function esperar(cond, oque, ms = 60000) {
  const fim = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > fim) throw new Error(`esperei ${ms / 1000} s e não aconteceu: ${oque}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}
const sessaoDe = (arq) => { try { return JSON.parse(readFileSync(arq, 'utf8')); } catch { return null; } };

test('assumir: com o dono no controle o hub não cutuca nem cobra; o resultado gravado fecha o estágio', { timeout: 180000 }, async () => {
  const { spawn } = await import('node:child_process');
  const repo = mkdtempSync(join(tmpdir(), 'agy-assumir-'));
  const g = (...a) => execFileSync('git', a, { windowsHide: true, cwd: repo, stdio: 'ignore' });
  g('init', '-q', '-b', 'main');
  writeFileSync(join(repo, '.gitignore'), '.agy-sdlc/\nspecs/*/runs/\nspecs/*/.lock\ncenario.json\nestado*.json\n');
  g('add', '.'); g('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init');
  g('branch', 'dev');
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  // Vigia apertado: sem o Assumir, o hub cutucaria em segundos.
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ pr_base: 'dev', execucao: 'acp', verify: { cmd: '' }, motores: { padrao: 'agy' }, watchdog: { sem_evento_min: 0.05, cutucadas: 1, max_min: 0.2 } }));
  mkdirSync(join(repo, 'specs', 'x', 'tarefas'), { recursive: true });
  writeFileSync(join(repo, 'specs', 'x', 'SPEC.md'), '# SPEC\n');
  writeFileSync(join(repo, 'specs', 'x', 'tarefas', 'dev-1.md'), '# dev-1\n');
  writeFileSync(join(repo, 'cenario.json'), JSON.stringify({ mudo_dev: true, demora_dev_ms: 3000 }));
  const env = { ...process.env, AGY_SDLC_AGY_BIN: `${process.execPath}|${FAKE}`, FAKE_AGY_CENARIO: join(repo, 'cenario.json'), FAKE_AGY_ESTADO: join(repo, 'estado-fake.json'), AGY_SDLC_ESTUDIO_AUTO: '0' };
  execFileSync(process.execPath, [HUB, 'init', 'x', '--adw', 'hotfix'], { windowsHide: true, cwd: repo, env, stdio: 'ignore' });
  const run = join(repo, 'specs', 'x', 'runs', 'build-1', 'dev-1');
  const p = spawn(process.execPath, [HUB, 'stage', 'x'], { cwd: repo, env, stdio: ['ignore', 'pipe', 'ignore'] });
  let out = ''; p.stdout.on('data', (d) => { out += d; });
  const fim = new Promise((ok) => p.on('exit', ok));
  await esperar(() => existsSync(join(run, 'sessao.json')), 'o sessao.json do dev-1');
  writeFileSync(join(run, 'controle.jsonl'), JSON.stringify({ acao: 'assumir' }) + '\n', { flag: 'a' });
  await new Promise((r) => setTimeout(r, 20000)); // passa do sem_evento (3 s) e do max_min (12 s)
  assert.equal(JSON.parse(readFileSync(join(run, 'sessao.json'), 'utf8')).assumido, true);
  assert.equal(JSON.parse(readFileSync(join(run, 'sessao.json'), 'utf8')).fim, null, 'continua esperando o dono');
  writeFileSync(join(run, 'resultado.json'), JSON.stringify({ papel: 'dev', status: 'ok', resumo: 'feito à mão com o dono' }));
  await fim;
  const b = JSON.parse(out.trim().split('\n').pop());
  assert.equal(b.resultado, 'pass', out);
  const ev = readFileSync(join(run, 'eventos.jsonl'), 'utf8');
  assert.match(ev, /"tipo":"assumido"/);
  assert.doesNotMatch(ev, /"tipo":"cutucada"/, 'sem cutucada com o dono no controle');
});

test('modelosDoCodex: lê os modelos que o Codex lista para a conta; sem o cache, lista vazia (vale a conhecida)', () => {
  const home = mkdtempSync(join(tmpdir(), 'codex-home-'));
  assert.deepEqual(modelosDoCodex(home), [], 'sem o arquivo');
  writeFileSync(join(home, 'models_cache.json'), 'não é json');
  assert.deepEqual(modelosDoCodex(home), [], 'arquivo ilegível');
  writeFileSync(join(home, 'models_cache.json'), JSON.stringify({ models: [
    { slug: 'gpt-6.3-astra', visibility: 'list' }, { slug: 'gpt-reserve', visibility: 'hide' }, { slug: 'gpt-6-luna', visibility: 'list' },
    { slug: 'gpt-6.3-astra', visibility: 'list' }, { slug: 'com espaco', visibility: 'list' }, { visibility: 'list' },
  ] }));
  assert.deepEqual(modelosDoCodex(home), ['gpt-6.3-astra', 'gpt-6-luna'], 'só os listados, sem repetição, na ordem do Codex');
  assert.ok(MODELOS_CONHECIDOS.codex.includes('gpt-6.3-astra'), 'a lista conhecida também traz o modelo novo');
});

// O OpenCode 2 ignora `{ enabled: false }` sozinho e guarda os servidores em `mcp.servers`: cada agente subia os MCPs pessoais do usuário.
test('OpenCode: os MCPs globais do usuário saem desligados nos dois formatos, com entrada completa e sem copiar nada dele', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-oc-mcp-')); const antes = process.env.AGY_SDLC_OPENCODE_CONFIG_DIR; process.env.AGY_SDLC_OPENCODE_CONFIG_DIR = dir;
  const com = (cfg, arq = 'opencode.json') => { writeFileSync(join(dir, arq), typeof cfg === 'string' ? cfg : JSON.stringify(cfg)); const env = envOpencodeTime().OPENCODE_CONFIG_CONTENT; rmSync(join(dir, arq)); return [JSON.parse(env).mcp, env]; };
  const solto = { type: 'local', command: ['true'], enabled: false }; const novo = { type: 'local', command: ['true'], disabled: true };
  try {
    const [mcp, env] = com({ mcp: { timeout: 5000, playwright: { type: 'local', command: ['npx', 'x'], environment: { CHAVE: 'segredo-1' } }, servers: { kaneo: { type: 'remote', url: 'https://x', headers: { Authorization: 'segredo-2' } }, 'gemini-media': { type: 'local', command: ['node'], disabled: false } } } });
    assert.deepEqual(mcp, { playwright: solto, servers: { kaneo: novo, 'gemini-media': novo } });
    assert.doesNotMatch(env, /segredo|https:/);
    assert.deepEqual(com({ mcp: { timeout: { startup: 1 }, servers: {} } })[0], {}, 'opções do formato novo não viram servidor');
    assert.deepEqual(com({ mcp: { a: { type: 'remote', url: 'u' }, servers: { type: 'local', command: ['x'] } } })[0], { a: solto, servers: solto }, 'formato antigo com um MCP chamado servers');
    assert.deepEqual(com('// meu\n{ "mcp": { "b": { "type": "local", "command": ["x"] } } }', 'opencode.jsonc')[0], { b: solto });
    assert.deepEqual(com('\uFEFF{ "mcp": { /* x */ "servers": { "c": { "type": "local", }, }, }, }', 'opencode.jsonc')[0], { servers: { c: novo } }, 'vírgula sobrando e BOM');
    assert.deepEqual(com({})[0], {}); assert.deepEqual(com('{quebrado')[0], {});
  } finally { if (antes === undefined) delete process.env.AGY_SDLC_OPENCODE_CONFIG_DIR; else process.env.AGY_SDLC_OPENCODE_CONFIG_DIR = antes; }
});
