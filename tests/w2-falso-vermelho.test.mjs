// E6/W2: o vermelho do aceite só vale por asserção; import, sintaxe, coleta e zero testes reprovam; executor desconhecido pede confirmação.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { classificarVermelho, detectarExecutor, lerJest, lerNode, lerPytest, trechoConfere, ehModuloDoProduto, julgarEspec } from '../plugin/hub/lib/aceite-motivo.mjs';
import { provarVermelho, tarefaDeProduto } from '../plugin/hub/lib/aceite.mjs';

const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).trim();
function cenario(arquivos) {
  const repo = mkdtempSync(join(tmpdir(), 'agy-w2-'));
  git(repo, 'init', '-q', '-b', 'dev');
  writeFileSync(join(repo, 'lib.mjs'), 'export const dobro = (n) => n * 2;\n');
  git(repo, 'add', '.'); git(repo, 'commit', '-q', '-m', 'base');
  const base = git(repo, 'rev-parse', 'HEAD');
  const lista = [];
  for (const [nome, conteudo] of Object.entries(arquivos)) { const f = join(repo, nome); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, conteudo); lista.push(nome); }
  return { repo, base, lista };
}
const q = (cmd) => ({ pasta: 'tests/aceite', cmd, timeout_s: 60 });
const A = 'tests/aceite/a.test.mjs';
const rodar = (arquivos, cmd = 'node --test {arquivos}', extra = {}) => { const c = cenario(arquivos); return provarVermelho({ repo: c.repo, base: c.base, wt: c.repo, arquivos: c.lista, q: q(cmd), ...extra }); };

test('W2: falha de asserção no teste novo é vermelho válido', () => {
  const r = rodar({ [A]: "import test from 'node:test'; import assert from 'node:assert/strict'; import { dobro } from '../../lib.mjs';\ntest('triplica', () => assert.equal(dobro(2), 6));\n" });
  assert.equal(r.ok, true, r.motivo);
  assert.equal(r.confirmar, undefined);
});

test('W2: import de pacote que não existe reprova o aceite', () => {
  const r = rodar({ [A]: "import test from 'node:test'; import { x } from 'pacote-que-nao-existe-xyz';\ntest('a', () => { if (!x) throw new Error('x'); });\n" });
  assert.equal(r.ok, false);
  assert.match(r.motivo, /motivo errado, não por asserção/);
  assert.match(r.motivo, /import quebrado/);
  assert.equal(r.tipo_vermelho, 'import');
});

test('W2: import de helper de teste que não existe reprova', () => {
  const r = rodar({ [A]: "import test from 'node:test'; import { x } from '../helper-inexistente.mjs';\ntest('a', () => { if (!x) throw new Error('x'); });\n" });
  assert.equal(r.ok, false);
  assert.equal(r.tipo_vermelho, 'import');
});

test('W2: erro de sintaxe reprova o aceite', () => {
  const r = rodar({ [A]: "import test from 'node:test';\ntest('a', () => { const = ; });\n" });
  assert.equal(r.ok, false);
  assert.match(r.motivo, /sintaxe/);
  assert.equal(r.tipo_vermelho, 'sintaxe');
});

test('W2: (a) base com código: import estático de módulo novo do produto (src/novo.mjs inexistente) é vermelho válido', () => {
  const r = rodar({ [A]: "import test from 'node:test'; import { criar } from '../../src/novo.mjs';\ntest('a', () => criar());\n" });
  assert.equal(r.ok, true, r.motivo);
});

test('W2: (b) o mesmo com import dinâmico dentro do teste é vermelho válido', () => {
  const r = rodar({ [A]: "import test from 'node:test';\ntest('a', async () => { const m = await import('../../src/novo.mjs'); m.criar(); });\n" });
  assert.equal(r.ok, true, r.motivo);
  assert.equal(rodar({ [A]: "import test from 'node:test';\ntest('a', async () => { const m = await import('../../src/novo.mjs'); m.criar(); });\n" }, 'node --test {arquivos}', { baseVazia: true }).ok, true);
});

test('W2: export que falta em arquivo do produto que já existe é vermelho válido', () => {
  const r = rodar({ [A]: "import test from 'node:test'; import { triplo } from '../../lib.mjs';\ntest('a', () => triplo(1));\n" });
  assert.equal(r.ok, true, r.motivo);
});

test('W2: ehModuloDoProduto: caminho do repo que não é teste; pacote, helper de teste e fora do repo não', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-w2m-'));
  const ctx = { dir, pasta: 'tests/aceite', arquivo: 'tests/aceite/a.test.mjs' };
  assert.equal(ehModuloDoProduto('../../src/domain/csv.js', ctx), true);
  assert.equal(ehModuloDoProduto(join(dir, 'src', 'x.mjs'), ctx), true);
  assert.equal(ehModuloDoProduto('lodash', ctx), false);
  assert.equal(ehModuloDoProduto('./helper.mjs', ctx), false, 'dentro da pasta de aceite');
  assert.equal(ehModuloDoProduto('../helper-inexistente.mjs', ctx), false, 'em tests/');
  assert.equal(ehModuloDoProduto('../../../fora.mjs', ctx), false, 'fora do repo');
});

test('W2: (e) pytest: módulo do repo que falta é vermelho válido; pacote externo reprova', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-w2p-'));
  mkdirSync(join(dir, 'app'), { recursive: true });
  writeFileSync(join(dir, 'app', '__init__.py'), '');
  const saida = (mod) => `============ ERRORS ============\n____ ERROR collecting tests/aceite/test_a.py ____\nE   ModuleNotFoundError: No module named '${mod}'\n!!!! Interrupted: 1 error during collection !!!!\n`;
  const ctx = { dir, pasta: 'tests/aceite' };
  assert.equal(lerPytest(saida('app.novo'), ctx).veredito, 'assercao');
  assert.equal(lerPytest(saida('app.novo')).veredito, 'confirmar', 'sem o repo para conferir, o produto confirma');
  assert.equal(lerPytest(saida('tests.helper'), { ...ctx, dir: (mkdirSync(join(dir, 'tests')), writeFileSync(join(dir, 'tests', '__init__.py'), ''), dir) }).veredito, 'invalido', 'topo que é pasta de teste');
});

test('W2: GAP 2 pytest: topo que ainda não existe no repo vira "confirmar"; projeto vazio aceita; asserção segue valendo', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-w2q-'));
  const saida = (mod) => `============ ERRORS ============\nE   ModuleNotFoundError: No module named '${mod}'\n!!!! Interrupted: 1 error during collection !!!!\n`;
  const r = lerPytest(saida('gastos'), { dir, pasta: 'tests/aceite' });
  assert.equal(r.veredito, 'confirmar');
  assert.match(r.motivo, /gastos/);
  assert.ok(r.trecho.includes('No module named'));
  assert.equal(lerPytest(saida('gastos'), { dir, pasta: 'tests/aceite', baseVazia: true }).veredito, 'assercao');
  assert.equal(classificarVermelho({ cmd: 'pytest {arquivos}', saida: saida('requests'), dir, pasta: 'tests/aceite' }).veredito, 'confirmar');
});

test('W2: GAP 2 JS: alias de caminho do projeto vira "confirmar"; pacote comum e @scope/pkg continuam inválidos', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-w2a-'));
  const ctx = { dir, pasta: 'tests/aceite', arquivo: 'tests/aceite/a.test.mjs' };
  const jest = (m) => `FAIL tests/aceite/a.test.js\n  ● Test suite failed to run\n\n    Cannot find module '${m}' from 'tests/aceite/a.test.js'\n\nTests: 0 total\n`;
  for (const m of ['@/domain/csv', '~/lib/x', '#interno']) assert.equal(lerJest(jest(m), ctx).veredito, 'confirmar', m);
  assert.equal(lerJest(jest('@scope/pkg'), ctx).veredito, 'invalido');
  assert.equal(lerJest(jest('lodash'), ctx).veredito, 'invalido');
  assert.equal(julgarEspec('@/x', ctx), 'confirmar');
  assert.equal(julgarEspec('@scope/pkg', ctx), 'invalido');
  const tap = "TAP version 13\n# Error [ERR_MODULE_NOT_FOUND]: Cannot find package '@/x' imported from /p/a.test.mjs\nnot ok 1 - a.test.mjs\n  ---\n  failureType: 'testCodeFailure'\n  error: 'test failed'\n  code: 'ERR_TEST_FAILURE'\n  ...\n";
  assert.equal(lerNode(tap, ctx).veredito, 'confirmar');
});

test('W2: jest: Cannot find module de caminho do produto é vermelho válido; pacote reprova', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-w2j-'));
  const ctx = { dir, pasta: 'tests/aceite' };
  const saida = (m) => `FAIL tests/aceite/a.test.js\n  ● Test suite failed to run\n\n    Cannot find module '${m}' from 'tests/aceite/a.test.js'\n\nTests: 0 total\n`;
  assert.equal(lerJest(saida('../../src/novo'), ctx).veredito, 'assercao');
  assert.equal(lerJest(saida('lodash'), ctx).veredito, 'invalido');
});

test('W2: lerNode sobre TAP: asserção, arquivo que não carrega e zero testes', () => {
  const ass = "TAP version 13\nnot ok 1 - triplica\n  ---\n  failureType: 'testCodeFailure'\n  error: '4 == 6'\n  code: 'ERR_ASSERTION'\n  name: 'AssertionError'\n  ...\n";
  assert.equal(lerNode(ass).veredito, 'assercao');
  const carga = "TAP version 13\n# Error [ERR_MODULE_NOT_FOUND]: Cannot find module 'x' imported from a.test.mjs\nnot ok 1 - a.test.mjs\n  ---\n  failureType: 'testCodeFailure'\n  error: 'test failed'\n  code: 'ERR_TEST_FAILURE'\n  ...\n";
  assert.equal(lerNode(carga).tipo, 'import');
  assert.equal(lerNode('TAP version 13\n1..0\n# tests 0\n').veredito, 'invalido');
});

// Medido nas demandas c3a, c3b e c3d do projeto de teste: a qualidade escreveu a asserção certa, a mensagem citava o código do erro
// de import e o hub a recusava como "import quebrado", gastando uma tentativa de aceite.
const COM_CODIGO = "import test from 'node:test'; import assert from 'node:assert/strict';\nasync function carregar() { try { return (await import('../../src/novo.mjs')).criar; } catch (e) { assert.fail(`o ponto de entrada src/novo.mjs deve existir e exportar criar (${e.code})`); } }\ntest('A1', async () => { const criar = await carregar(); assert.equal(criar(), 1); });\n";
test('W2: asserção cuja mensagem cita ERR_MODULE_NOT_FOUND é vermelho válido (saída de texto)', () => {
  const r = rodar({ [A]: COM_CODIGO }, 'node --test "tests/aceite/**/*.test.mjs"');
  assert.equal(r.ok, true, r.motivo);
  assert.equal(rodar({ [A]: COM_CODIGO }).ok, true);
});

test('W2: asserção num arquivo não esconde o import quebrado de outro', () => {
  const r = rodar({ [A]: COM_CODIGO, 'tests/aceite/b.test.mjs': "import test from 'node:test'; import { x } from 'pacote-que-nao-existe-xyz';\ntest('b', () => x());\n" }, 'node --test "tests/aceite/**/*.test.mjs"');
  assert.equal(r.ok, false);
  assert.equal(r.tipo_vermelho, 'import');
  const juntos = "✖ A1 (1ms)\n\n✖ failing tests:\n\ntest at a.test.mjs:1:1\n✖ A1 (1ms)\n  AssertionError [ERR_ASSERTION]: falta src/x.mjs (ERR_MODULE_NOT_FOUND)\n      at f (a.mjs:1:1) {\n    code: 'ERR_ASSERTION'\n  }\n\ntest at b.test.mjs:1:1\n✖ B1 (1ms)\n  Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'pacote-x' imported from /r/b.test.mjs\n";
  assert.equal(lerNode(juntos).tipo, 'import');
});

test('W2: pytest: asserção é aceita; erro de coleta, import, sintaxe e zero testes reprovam', () => {
  const ass = '============ FAILURES ============\n____ test_triplo ____\n    def test_triplo():\n>       assert dobro(2) == 6\nE       assert 4 == 6\n\ntests/aceite/test_a.py:3: AssertionError\n1 failed in 0.02s\n';
  assert.equal(lerPytest(ass).veredito, 'assercao');
  const coleta = "============ ERRORS ============\n____ ERROR collecting tests/aceite/test_a.py ____\nImportError while importing test module\nE   ImportError: libfoo.so: cannot open shared object file\n!!!! Interrupted: 1 error during collection !!!!\n";
  const r = lerPytest(coleta);
  assert.equal(r.veredito, 'invalido');
  assert.equal(r.tipo, 'import');
  assert.equal(lerPytest('E   SyntaxError: invalid syntax\n!!!! Interrupted: 1 error during collection !!!!').tipo, 'sintaxe');
  assert.equal(lerPytest('============ no tests ran in 0.01s ============').tipo, 'zero_testes');
  assert.equal(lerPytest('!!!! Interrupted: 1 error during collection !!!!\nE   assert 1 == 2').veredito, 'invalido', 'a coleta vence a asserção');
});

test('W2: jest em texto e em --json', () => {
  const ass = '● triplica\n\n    expect(received).toBe(expected)\n\n    Expected: 6\n    Received: 4\n\nTests: 1 failed, 1 total\n';
  assert.equal(lerJest(ass).veredito, 'assercao');
  const coleta = "FAIL tests/a.test.js\n  ● Test suite failed to run\n\n    Cannot find module '../src/app' from 'tests/a.test.js'\n\nTests: 0 total\n";
  assert.equal(lerJest(coleta).veredito, 'invalido');
  const jsonCol = JSON.stringify({ numTotalTests: 0, testResults: [{ name: '/p/a.test.js', status: 'failed', message: 'Test suite failed to run\nCannot find module', assertionResults: [] }] });
  assert.equal(lerJest(jsonCol).tipo, 'zero_testes');
  const jsonCol2 = JSON.stringify({ numTotalTests: 1, testResults: [{ name: '/p/a.test.js', status: 'failed', message: 'Test suite failed to run', assertionResults: [] }, { name: '/p/b.test.js', status: 'failed', assertionResults: [{ status: 'failed', failureMessages: ['Error: expect(received).toBe(expected)'] }] }] });
  assert.equal(lerJest(jsonCol2).tipo, 'coleta');
  const jsonAss = JSON.stringify({ numTotalTests: 1, testResults: [{ name: '/p/a.test.js', status: 'failed', assertionResults: [{ status: 'failed', failureMessages: ['Error: expect(received).toBe(expected)\nExpected: 6'] }] }] });
  assert.equal(lerJest(jsonAss).veredito, 'assercao');
});

test('W2: executor é detectado pelo comando do aceite', () => {
  assert.equal(detectarExecutor('node --test {arquivos}'), 'node');
  assert.equal(detectarExecutor('npx jest --json {arquivos}'), 'jest');
  assert.equal(detectarExecutor('python -m pytest -q {arquivos}'), 'pytest');
  assert.equal(detectarExecutor('pytest tests/aceite'), 'pytest');
  assert.equal(detectarExecutor('go test ./...'), 'desconhecido');
  assert.equal(detectarExecutor('npm test'), 'desconhecido');
});

test('W2: executor desconhecido: o hub não aceita sozinho, pede confirmação com o trecho da saída', () => {
  const c = cenario({ [A]: "import test from 'node:test'; import assert from 'node:assert/strict'; import { dobro } from '../../lib.mjs';\ntest('triplica', () => assert.equal(dobro(2), 6));\n" });
  writeFileSync(join(c.repo, 'rodar.mjs'), "import { spawnSync } from 'node:child_process'; process.exit(spawnSync(process.execPath, ['--test', ...process.argv.slice(2)], { stdio: 'inherit', windowsHide: true }).status);\n");
  git(c.repo, 'add', 'rodar.mjs'); git(c.repo, 'commit', '-q', '-m', 'runner');
  const base = git(c.repo, 'rev-parse', 'HEAD');
  const r = provarVermelho({ repo: c.repo, base, wt: c.repo, arquivos: c.lista, q: q('node rodar.mjs {arquivos}') });
  assert.equal(r.ok, true, r.motivo);
  assert.equal(r.confirmar.executor, 'desconhecido');
  assert.ok(r.confirmar.trecho.length > 20);
  const linha = r.confirmar.trecho.split(/\r?\n/).find((l) => /expected|actual|triplica|assert/i.test(l) && l.trim().length >= 12);
  assert.equal(trechoConfere(linha, r.confirmar.trecho), true);
  assert.equal(trechoConfere('linha inventada que não está na saída', r.confirmar.trecho), false);
  assert.equal(classificarVermelho({ cmd: 'go test ./...', saida: 'FAIL' }).veredito, 'confirmar');
});

test('W2: o pedido ao produto traz o vermelho a confirmar e o formato da confirmação', () => {
  const story = { fase: 1, criterios: [{ id: 'A1', texto: 'triplica' }], tarefas: [] };
  const t = tarefaDeProduto({ slug: 'd', story, arquivos: [A], spec: 'plano', confirmar: { executor: 'desconhecido', trecho: 'FAIL triplica', arquivos: [A] } });
  assert.match(t, /Vermelho a confirmar/);
  assert.match(t, /vermelho_confirmado/);
  assert.match(t, /FAIL triplica/);
  assert.doesNotMatch(tarefaDeProduto({ slug: 'd', story, arquivos: [A], spec: 'plano' }), /Vermelho a confirmar/);
});
