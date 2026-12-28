// Segundo teste real do enxame: verify pesado sob a trava, verify afetado na fase, gap de verify com log e linhas de falha,
// falha com sinais de carga em teste alheio é infra (re-roda sozinho) e a repetição por ambiente espera a trava.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { arqTrava, comTravaDeVerifyAsync, esperaMaxMs, travaOcupada } from '../plugin/hub/lib/verify-trava.mjs';
import { descricaoGapVerify, extrairFalhas, sinaisDeCarga } from '../plugin/hub/lib/verify-falhas.mjs';
import { comandoAfetado } from '../plugin/hub/lib/stages.mjs';
import { retomarInfra } from '../plugin/hub/lib/retomar-infra.mjs';
import { lerPausa, verificarBase } from '../plugin/hub/lib/freios.mjs';
import { lerTeam } from '../plugin/hub/lib/pipeline.mjs';
import { lerJsonl } from '../plugin/hub/lib/util.mjs';
import { git, projetoHub } from './projeto-hub.mjs';
import { projetoEnxame } from './projeto-enxame.mjs';

const dirTemp = () => mkdtempSync(join(tmpdir(), 'agy-venx-'));
const vivo = () => spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true });

// Saída de vitest como a do crm-farma (suíte disputando CPU).
const VITEST_CARGA = [
  ' RUN  v3.2.4 /app/apps/crm',
  ' ✓ src/lib/datas.test.ts (12 tests) 40ms',
  ' FAIL  src/pages/ConfigBulas.test.tsx > ConfigBulas > lista as bulas',
  'TestingLibraryElementError: Unable to find an element with the text: Bula A',
  ' × src/pages/ConfigBulas.test.tsx > ConfigBulas > lista as bulas 5012ms',
  'Error: [vitest-worker]: Timeout calling "onTaskUpdate"',
  'Error: [vitest-worker]: Timeout calling "resolveSnapshotPath"',
  ' Test Files  1 failed | 40 passed (41)',
].join('\n');

test('trava: espera padrão cobre o verify mais longo; a trava guarda o teto do dono e quem espera respeita', async () => {
  assert.equal(esperaMaxMs({ esperaMaxS: 5 }), 5000, 'espera declarada vale');
  assert.ok(esperaMaxMs({ tetoS: 1800 }) >= 1860 * 1000, 'sem espera declarada, ninguém roda junto de um verify de 1800 s');
  assert.equal(esperaMaxMs({}), 900 * 1000);

  // Dono com timeout de 1800 s, há 100 s na trava; quem espera tem timeout curto: a trava não é "presa" para ele.
  const dir = dirTemp();
  const outro = vivo();
  try {
    writeFileSync(arqTrava(dir), JSON.stringify({ pid: outro.pid, inicio: Date.now() - 100000, teto_s: 1860 }));
    const r = await comTravaDeVerifyAsync(async () => 'rodou', { dir, esperaMaxS: 0.6, tetoS: 1 });
    assert.equal(r.semTrava, 'espera', 'não tirou a trava viva do outro');
    assert.ok(existsSync(arqTrava(dir)));
    assert.equal(travaOcupada(dir), true);
  } finally { outro.kill(); }
  assert.equal(travaOcupada(dirTemp()), false);
});

test('trava: a espera conta por dono; trocou o dono, o relógio recomeça (fila de verifies pesados, um por vez)', async () => {
  const dir = dirTemp();
  const a = vivo(); const b = vivo();
  try {
    writeFileSync(arqTrava(dir), JSON.stringify({ pid: a.pid, inicio: Date.now() }));
    setTimeout(() => writeFileSync(arqTrava(dir), JSON.stringify({ pid: b.pid, inicio: Date.now() })), 700);
    setTimeout(() => rmSync(arqTrava(dir), { force: true }), 1500);
    const r = await comTravaDeVerifyAsync(async () => 'rodou', { dir, esperaMaxS: 1.1, tetoS: 60 });
    assert.equal(r.semTrava, undefined, 'esperou cada dono menos que o limite: pegou a trava, não rodou junto');
    assert.ok(r.esperouMs >= 1400, `esperou os dois donos (${r.esperouMs} ms)`);
  } finally { a.kill(); b.kill(); }
});

test('extrairFalhas lê vitest, jest, tsc e TAP; sinaisDeCarga reconhece timeout de RPC do worker', () => {
  const v = extrairFalhas(VITEST_CARGA);
  assert.deepEqual(v.arquivos, ['src/pages/ConfigBulas.test.tsx']);
  assert.ok(v.linhas.some((l) => /× src\/pages\/ConfigBulas\.test\.tsx > ConfigBulas > lista as bulas/.test(l)), v.linhas.join('\n'));
  assert.ok(v.linhas.some((l) => /FAIL {2}src\/pages\/ConfigBulas/.test(l)));
  assert.ok(!v.linhas.some((l) => /✓/.test(l)), 'linha que passou não entra');
  const ts = extrairFalhas("src/api/x.ts(12,5): error TS2345: Argument of type 'a' is not assignable.\nsrc/b.ts:3:1 - error TS1005: ';' expected.");
  assert.deepEqual(ts.arquivos, ['src/api/x.ts', 'src/b.ts']);
  assert.equal(ts.linhas.length, 2);
  assert.deepEqual(extrairFalhas('FAIL src/a.test.js\n  ● soma › dá 3\n').arquivos, ['src/a.test.js']);
  assert.deepEqual(extrairFalhas("not ok 1 - quebra\n  ---\n  location: 'tests/x.test.mjs:3:4'\n  ...").linhas, ['not ok 1 - quebra']);
  assert.equal(sinaisDeCarga(VITEST_CARGA), true);
  assert.equal(sinaisDeCarga('Error: Test timed out in 5000ms.'), true);
  assert.equal(sinaisDeCarga(' FAIL  src/a.test.ts > soma\nAssertionError: expected 2 to be 3'), false);
});

test('sinaisDeCarga reconhece timeout assíncrono da Testing Library (findBy/waitFor) e ignora falha real', () => {
  const findBy = ' FAIL  src/pages/Home.test.tsx > Home > mostra o titulo\nTestingLibraryElementError: Unable to find an element with the text: Bem-vindo. This could be because the text is broken up by multiple elements.\n ❯ Object.getElementError node_modules/@testing-library/dom/dist/config.js:37:19\n ❯ waitForElement node_modules/@testing-library/dom/dist/wait-for.js\n ❯ src/pages/Home.test.tsx:20:30\n   const titulo = await screen.findByText("Bem-vindo");\n × Home > mostra o titulo 1343ms';
  const waitFor = ' FAIL  src/a.test.tsx > a\nError: Timed out in waitFor after 1000ms.';
  for (const t of [findBy, waitFor, 'Error: Test timed out in 5000ms.', 'Error: Exceeded timeout of 5000 ms for a test.', 'Error: exceeded timeout of 5000ms', 'connect ETIMEDOUT 127.0.0.1:5432', 'Unable to find an element by: [data-testid="x"]\n  at waitFor (node_modules/@testing-library/dom/dist/wait-for.js:50)']) assert.equal(sinaisDeCarga(t), true, t);
  const getBy = ' FAIL  src/a.test.tsx > a\nTestingLibraryElementError: Unable to find an element with the text: Salvar.\n ❯ src/a.test.tsx:9:20\n   screen.getByText("Salvar");';
  for (const t of [getBy, 'AssertionError: expected "a" to be "b"', "TS2345: Argument of type 'a'", 'ok 1 - lista findByText sem timeout']) assert.equal(sinaisDeCarga(t), false, t);
});

test('gap de verify reprovado leva o caminho do verify.log, as linhas de falha e o arquivo, antes do resto', () => {
  const cmd = 'bash scripts/check-no-supabase.sh && cd apps/crm && npm run lint && npx tsc --noEmit -p tsconfig.app.json && npm run test:coverage && npm run build';
  const lixo = Array.from({ length: 80 }, (_, i) => `stderr | src/x${i}.test.tsx > algo\nconsole.error: Warning: An update to X inside a test was not wrapped in act(...)`).join('\n');
  const g = descricaoGapVerify([], cmd, `${lixo}\n${VITEST_CARGA}`, { log: '/repo/specs/s/runs/build-1/integracao/verify.log', completa: `${lixo}\n${VITEST_CARGA}` });
  assert.equal(g.arquivo, 'src/pages/ConfigBulas.test.tsx');
  assert.equal(g.evidencia, 'src/pages/ConfigBulas.test.tsx');
  const inicio = g.descricao.replace(/\s+/g, ' ').slice(0, 1500); // o que chega ao dev (itensDaCorrecao corta em 1500)
  assert.match(inicio, /verify\.log/);
  assert.match(inicio, /× src\/pages\/ConfigBulas\.test\.tsx > ConfigBulas > lista as bulas/);
  assert.match(inicio, /src\/pages\/ConfigBulas\.test\.tsx/);
  assert.match(g.motivo, /ConfigBulas/);
});

test('comandoAfetado: fase que só toca uma pasta declarada roda o verify dela; fora dela ou sem declaração, a suíte inteira', () => {
  const team = { verify: { cmd: 'npm test', pastas: { 'apps/agent/': 'cd apps/agent && npm test', 'apps/crm/': 'cd apps/crm && npm test' } } };
  const ign = ['specs/crm--ia/'];
  assert.deepEqual(comandoAfetado(team, ['apps/agent/src/a.ts', 'apps/agent/test/a.test.ts', 'specs/crm--ia/SPEC.md'], ign), { cmd: 'cd apps/agent && npm test', pastas: ['apps/agent/'], motivo: 'verify afetado: apps/agent/' });
  assert.equal(comandoAfetado(team, ['apps/agent/a.ts', 'apps/crm/b.ts'], ign).cmd, '(cd apps/agent && npm test) && (cd apps/crm && npm test)');
  assert.equal(comandoAfetado(team, ['apps/agent/a.ts', 'package.json'], ign).cmd, null, 'arquivo fora das pastas: suíte inteira');
  assert.match(comandoAfetado(team, ['apps/agent/a.ts', 'package.json'], ign).motivo, /package\.json/);
  const sem = comandoAfetado({ verify: { cmd: 'npm test' } }, ['apps/agent/a.ts'], ign);
  assert.equal(sem.cmd, null);
  assert.match(sem.motivo, /verify\.pastas/, 'diz o que falta no team.json');
  assert.equal(comandoAfetado({ verify: { cmd: 'npm test', afetados: false, pastas: team.verify.pastas } }, ['apps/agent/a.ts'], ign).cmd, null);
});

// ------------------------------------------------------------ integração (hub de verdade, agy falso)
const projetoComVerify = (verify = {}) => {
  const t = projetoHub({ iniciar: false, time: { verify: { cmd: 'node verify-fixture.mjs', timeout_s: 60, trava: false, ...verify } } });
  const contagem = join(t.repo, '.agy-sdlc', 'suite-contagem.txt');
  mkdirSync(join(t.repo, 'tests'), { recursive: true });
  writeFileSync(join(t.repo, 'tests', 'alheio.test.mjs'), '');
  return { t, contagem };
};
const rodouVezes = (contagem) => (existsSync(contagem) ? readFileSync(contagem, 'utf8').length : 0);
const fixtureDe = (t, contagem, corpo) => {
  writeFileSync(join(t.repo, 'verify-fixture.mjs'), `import { appendFileSync, readFileSync } from 'node:fs';\nif (process.cwd().includes('integracao')) {\n  appendFileSync(${JSON.stringify(contagem)}, 'x');\n  const n = readFileSync(${JSON.stringify(contagem)}, 'utf8').length;\n  ${corpo}\n}\n`);
  git(t.repo, 'checkout', 'dev');
  git(t.repo, 'add', 'tests/alheio.test.mjs', 'verify-fixture.mjs');
  git(t.repo, 'commit', '-q', '-m', 'verify fixture');
  assert.equal(t.hub('init', 'todo', '--adw', 'hotfix').ok, true);
};
const saidaVitest = (arquivo, carga) => JSON.stringify([` FAIL  ${arquivo} > suite > quebra`, 'AssertionError: expected 2 to be 3', ` × ${arquivo} > suite > quebra 12ms`, ...(carga ? ['Error: [vitest-worker]: Timeout calling "onTaskUpdate"'] : [])].join('\n'));

test('build: verify reprovado (vitest) manda ao dev o log, as linhas de falha e o arquivo do teste', { timeout: 180000 }, () => {
  const { t, contagem } = projetoComVerify();
  fixtureDe(t, contagem, `console.log(${saidaVitest('tests/alheio.test.mjs', false)}); process.exitCode = 1;`);
  const r = t.hub('stage', 'todo');
  assert.equal(r.resultado, 'fail', JSON.stringify(r));
  const g = t.p().gaps_pendentes?.[0];
  assert.ok(g, JSON.stringify(t.p()));
  assert.equal(g.evidencia, 'tests/alheio.test.mjs');
  assert.match(g.descricao, /verify\.log/);
  assert.match(g.descricao, /× tests\/alheio\.test\.mjs > suite > quebra/);
  assert.equal(rodouVezes(contagem), 1, 'sem sinal de carga não repete');
});

test('build: falha com sinal de carga só em teste que a demanda não tocou re-roda sozinho e passa (infra)', { timeout: 180000 }, () => {
  const { t, contagem } = projetoComVerify();
  fixtureDe(t, contagem, `if (n === 1) { console.log(${saidaVitest('tests/alheio.test.mjs', true)}); process.exitCode = 1; }`);
  const r = t.hub('stage', 'todo');
  assert.equal(r.resultado, 'pass', JSON.stringify(r));
  assert.equal(rodouVezes(contagem), 2);
  assert.equal(t.eventos().find((e) => e.tipo === 'verify_instavel' && e.estagio === 'build')?.classe, 'infra');
});

test('build: carga de novo na segunda vez é infra (espera e retoma), sem gap para o dev', { timeout: 180000 }, () => {
  const { t, contagem } = projetoComVerify();
  fixtureDe(t, contagem, `console.log(${saidaVitest('tests/alheio.test.mjs', true)}); process.exitCode = 1;`);
  const r = t.hub('stage', 'todo');
  assert.equal(r.resultado, 'erro', JSON.stringify(r));
  const p = t.p();
  assert.equal(p.estado, 'aguardando_infra', JSON.stringify(p));
  assert.equal(p.infra.tipo, 'infra');
  assert.ok(!(p.gaps_pendentes || []).length);
  assert.equal(rodouVezes(contagem), 2);
});

test('build: sinal de carga em teste que a demanda tocou continua reprovando (não é infra)', { timeout: 180000 }, () => {
  const { t, contagem } = projetoComVerify();
  fixtureDe(t, contagem, `console.log(${saidaVitest('arquivo-dev-1.txt', true)}); process.exitCode = 1;`);
  const r = t.hub('stage', 'todo');
  assert.equal(r.resultado, 'fail', JSON.stringify(r));
  assert.equal(t.p().gaps_pendentes?.[0]?.evidencia, 'arquivo-dev-1.txt');
});

test('enxame: o verify da integração da fase usa verify.pastas; a mãe roda a suíte inteira', { timeout: 900000 }, () => {
  const marcas = join(tmpdir(), `agy-venx-marcas-${process.pid}-${Date.now()}.txt`);
  const fixture = (tipo) => `import { appendFileSync } from 'node:fs';\nappendFileSync(${JSON.stringify(marcas)}, ${JSON.stringify(tipo)} + ' ' + process.cwd().replace(/\\\\/g, '/').split('/').slice(-2).join('/') + '\\n');\n`;
  const t = projetoEnxame({
    fases: [{ id: 'a', arquivos: 'src/a/', devs: 1 }, { id: 'b', arquivos: 'src/b/', devs: 1 }], iniciar: false, verify: fixture('F'),
    time: { verify: { cmd: 'node verify-fixture.mjs', timeout_s: 60, trava: false, afetados: true, pastas: { 'arquivo-grande--a-': 'node verify-parcial.mjs', 'arquivo-grande--b-': 'node verify-parcial.mjs' } }, enxame: { vigia_espera_s: 5 } },
    cenario: { dev_arquivo_por_fase: true, gerente: { cutucar_apos_s: 999 } },
  });
  writeFileSync(join(t.repo, 'verify-parcial.mjs'), fixture('P'));
  git(t.repo, 'checkout', 'dev'); git(t.repo, 'add', 'verify-parcial.mjs'); git(t.repo, 'commit', '-q', '-m', 'parcial'); git(t.repo, 'checkout', 'main');
  const ini = t.hub('init', t.mae);
  assert.equal(ini.ok, true, JSON.stringify(ini));
  const r = t.rodar('stage', t.mae);
  assert.equal(r.resultado, 'pass', JSON.stringify(r));
  const linhas = readFileSync(marcas, 'utf8').trim().split('\n');
  for (const f of ['a', 'b']) {
    assert.ok(linhas.includes(`P grande--${f}/integracao`), linhas.join(' | '));
    assert.ok(!linhas.includes(`F grande--${f}/integracao`), `a fase não rodou a suíte inteira: ${linhas.join(' | ')}`);
  }
  assert.ok(linhas.includes('F grande/integracao'), `a mãe roda a suíte inteira: ${linhas.join(' | ')}`);
  assert.ok(t.eventos().some((e) => e.tipo === 'verify' && e.slug === 'grande--a' && e.onde === 'integracao' && e.modo === 'afetado'));
});

// ------------------------------------------------------------ repetição por ambiente
function projetoInfra(infra) {
  const repo = mkdtempSync(join(tmpdir(), 'agy-venx-infra-'));
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  mkdirSync(join(repo, 'specs', 'demo'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ run: { health: 'http://127.0.0.1:{port}/health', port: 43128 }, infra: { max_retomadas: 3, esperas_min: [2, 5, 15] } }));
  writeFileSync(join(repo, 'specs', 'demo', 'pipeline.json'), JSON.stringify({ slug: 'demo', estado: 'aguardando_infra', estagio: infra.estagio, infra }));
  return repo;
}
const lerP = (repo) => JSON.parse(readFileSync(join(repo, 'specs', 'demo', 'pipeline.json'), 'utf8'));

test('ambiente no build espera a trava de verify (ou a carga) sair, sem contar; quem não roda suíte não espera', async () => {
  const repo = projetoInfra({ tipo: 'ambiente', motivo: 'x', estagio: 'build', tentativas: 3, proxima: new Date(0).toISOString() });
  const r = await retomarInfra(repo, 'demo', { agora: 1000, ocupada: () => true, stage() {} });
  assert.deepEqual(r.esgotadas, []);
  const p = lerP(repo);
  assert.equal(p.estado, 'aguardando_infra');
  assert.equal(p.infra.tentativas, 3, 'a espera pela trava não conta');
  assert.ok(Date.parse(p.infra.proxima) > 1000);
  const r2 = await retomarInfra(repo, 'demo', { agora: Date.parse(p.infra.proxima) + 1, ocupada: () => false, stage() {} });
  assert.deepEqual(r2.esgotadas, ['demo'], 'livre, volta a contar');
  for (const estagio of ['document', 'review', 'e2e', 'enxame', 'gerente', 'arquitetura']) {
    const outro = projetoInfra({ tipo: 'ambiente', motivo: 'x', estagio, tentativas: 0, proxima: new Date(0).toISOString() });
    assert.deepEqual((await retomarInfra(outro, 'demo', { agora: 1000, ocupada: () => true, stage() {} })).retomadas, ['demo'], estagio);
  }
});

test('enxame: verify da mãe com sinal de carga só em teste que nenhuma fase tocou re-roda sozinho, sem ir ao gerente', { timeout: 900000 }, () => {
  const contagem = join(tmpdir(), `agy-venx-mae-${process.pid}-${Date.now()}.txt`);
  writeFileSync(contagem, '');
  const saida = JSON.stringify(' FAIL  src/pages/ConfigBulas.test.tsx > ConfigBulas > lista\nError: [vitest-worker]: Timeout calling "onTaskUpdate"');
  const verify = `import { appendFileSync, readFileSync } from 'node:fs';\nif (process.cwd().replace(/\\\\/g, '/').endsWith('/grande/integracao')) {\n  appendFileSync(${JSON.stringify(contagem)}, 'x');\n  if (readFileSync(${JSON.stringify(contagem)}, 'utf8').length === 1) { console.log(${saida}); process.exit(1); }\n}\n`;
  const t = projetoEnxame({
    fases: [{ id: 'a', arquivos: 'src/a/', devs: 1 }, { id: 'b', arquivos: 'src/b/', devs: 1 }], verify, time: { enxame: { max_fases: 1, vigia_espera_s: 5 } },
    cenario: { dev_arquivo_por_fase: true, gerente: { cutucar_apos_s: 999 } },
  });
  const r = t.rodar('stage', t.mae);
  assert.equal(r.resultado, 'pass', JSON.stringify(r));
  assert.ok(!(t.fake().gerente_correcao >= 1), `não foi ao gerente: ${JSON.stringify(t.fake())}`);
  assert.ok(t.eventos().some((e) => e.tipo === 'verify_instavel' && e.estagio === 'enxame' && e.classe === 'infra'));
  assert.ok(!t.eventos().some((e) => e.tipo === 'fase_enxame' && e.estado === 'verify_falhou'));
});

// Verify da base depois do merge: a mesma regra de carga do build. A demanda só mexeu em apps/agent; o vitest do apps/crm
// (caminho relativo à subpasta) estourou o tempo sob carga.
const baseComFalhas = (respostas, tocados) => {
  const t = projetoHub({ iniciar: false, time: { verify: { cmd: 'node -e "0"', timeout_s: 60 } } });
  writeFileSync(join(t.repo, 'y.txt'), 'y'); git(t.repo, 'add', 'y.txt'); git(t.repo, 'commit', '-q', '-m', 'entrou');
  const chamadas = [];
  const verificar = (wt, opts) => { chamadas.push(opts || {}); const r = respostas[Math.min(chamadas.length, respostas.length) - 1]; return typeof r === 'string' ? { status: 'fail', saida: r, completa: r } : r; };
  const r = verificarBase(t.repo, { slug: 'todo', base: 'dev', team: lerTeam(t.repo), verificar, ...(tocados ? { tocados } : {}) });
  const alertas = () => lerJsonl(join(t.repo, '.agy-sdlc', 'alertas.jsonl'));
  return { r, t, chamadas, alertas, intents: () => (existsSync(join(t.repo, 'intent')) ? readdirSync(join(t.repo, 'intent')) : []) };
};
const DO_AGENTE = ['apps/agent/src/reenvio.ts', 'apps/agent/src/reenvio.test.ts'];

test('verify da base: carga só em teste que a demanda não tocou re-roda sob a trava; passou → verify_instavel infra, sem pausa nem intent', () => {
  const b = baseComFalhas([VITEST_CARGA, { status: 'pass' }], DO_AGENTE);
  assert.equal(b.r.status, 'pass', JSON.stringify(b.r));
  assert.equal(b.r.instavel, true);
  assert.equal(b.chamadas.length, 2);
  assert.equal(b.chamadas[1].reexecucao, true, 'a segunda vez é a reexecução (log próprio)');
  assert.ok(b.t.eventos().some((e) => e.tipo === 'verify_instavel' && e.estagio === 'base' && e.classe === 'infra'));
  assert.equal(lerPausa(b.t.repo), null, 'não pausou as entregas');
  assert.deepEqual(b.intents(), [], 'sem intent de correção');
});

test('verify da base: carga de novo na reexecução é infra (aviso), não regressão: sem pausa nem intent', () => {
  const b = baseComFalhas([VITEST_CARGA, VITEST_CARGA], DO_AGENTE);
  assert.equal(b.r.status, 'infra', JSON.stringify(b.r));
  assert.equal(b.chamadas.length, 2);
  assert.ok(b.t.eventos().some((e) => e.tipo === 'verify_infra' && e.estagio === 'base' && e.arquivos.includes('src/pages/ConfigBulas.test.tsx')));
  assert.equal(lerPausa(b.t.repo), null);
  assert.deepEqual(b.intents(), []);
  assert.ok(b.alertas().some((a) => a.codigo === 'verify_base_infra' && /ConfigBulas/.test(a.detalhe)), JSON.stringify(b.alertas()));
  assert.ok(!b.alertas().some((a) => a.codigo === 'verify_base'));
});

test('verify da base: regressão real continua pausando (falha em arquivo tocado, sem sinal de carga, ou sem saber o que a demanda tocou)', () => {
  const tocou = baseComFalhas([VITEST_CARGA], ['apps/crm/src/pages/ConfigBulas.test.tsx']);
  const semCarga = baseComFalhas([' FAIL  src/pages/ConfigBulas.test.tsx > soma\nAssertionError: expected 2 to be 3'], DO_AGENTE);
  const semTocados = baseComFalhas([VITEST_CARGA]);
  const naReexec = baseComFalhas([VITEST_CARGA, ' FAIL  src/pages/ConfigBulas.test.tsx > soma\nAssertionError: expected 2 to be 3'], DO_AGENTE);
  for (const [nome, b, vezes] of [['tocou', tocou, 1], ['sem carga', semCarga, 1], ['sem tocados', semTocados, 1], ['reexecução falhou sem carga', naReexec, 2]]) {
    assert.equal(b.r.status, 'fail', `${nome}: ${JSON.stringify(b.r)}`);
    assert.equal(b.chamadas.length, vezes, nome);
    assert.equal(lerPausa(b.t.repo)?.itens[0].tipo, 'verify_base', nome);
    assert.equal(b.intents().length, 1, nome);
  }
  assert.match(naReexec.r.saida, /AssertionError/, 'o intent leva a falha da reexecução');
});
