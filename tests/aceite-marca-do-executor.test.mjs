// O executor que diz o resultado de cada arquivo (Jest, pytest) também cita na saída os que passaram: citar não é falhar.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { citadosComoFalha, provarVermelho } from '../plugin/hub/lib/aceite.mjs';

const NOVO = 'tests/aceite/deriva.aceite.test.ts'; const REGR = 'tests/aceite/deriva.regressao.test.ts';
// Saída real do Jest 30 (uso real, 29/12/2026), encurtada.
const JEST = `npm notice run 'jest' ${NOVO} ${REGR}
PASS ${REGR}
FAIL ${NOVO}
  ● Fase 1 › A1: parado não soma distância

    expect(received).toBe(expected) // Object.is equality

      at Object.toBe (${NOVO}:77:23)

Test Suites: 1 failed, 1 passed, 2 total
Tests:       5 failed, 37 passed, 42 total
Ran all test suites matching ${NOVO}|${REGR}.`;

test('Jest: só o arquivo marcado com FAIL falhou, mesmo com os outros citados na saída', () => {
  assert.deepEqual(citadosComoFalha(JEST, [NOVO, REGR]), [NOVO]);
  assert.deepEqual(citadosComoFalha(JEST.replace(`PASS ${REGR}`, `FAIL ${REGR}`), [NOVO, REGR]), [NOVO, REGR]);
  assert.deepEqual(citadosComoFalha(JEST.replace('PASS', '\x1b[7m\x1b[32m PASS \x1b[39m\x1b[27m').replace('FAIL', '\x1b[7m\x1b[31m FAIL \x1b[39m\x1b[27m'), [NOVO, REGR]), [NOVO], 'com cores');
  assert.deepEqual(citadosComoFalha(JEST.replace('FAIL', 'PASS'), [NOVO, REGR]), [], 'a falha é de outro arquivo');
  assert.deepEqual(citadosComoFalha(JEST.replaceAll('/', '\\'), [NOVO, REGR]), [NOVO], 'caminho do Windows');
});

test('pytest: o arquivo que passou aparece no progresso, a falha aparece em FAILED', () => {
  const s = 'test_verde.py .                [ 50%]\ntest_vermelho.py F             [100%]\n\ntest_vermelho.py:2: AssertionError\n=== short test summary info ===\nFAILED test_vermelho.py::test_ruim - assert 1 == 2\n';
  assert.deepEqual(citadosComoFalha(s, ['tests/aceite/test_verde.py', 'tests/aceite/test_vermelho.py']), ['tests/aceite/test_vermelho.py']);
});

test('sem marca por arquivo vale a citação, como antes', () => {
  assert.deepEqual(citadosComoFalha('✖ failing tests:\ntest at tests/aceite/a.test.mjs:3:1\nAssertionError', ['tests/aceite/a.test.mjs', 'tests/aceite/b.test.mjs']), ['tests/aceite/a.test.mjs']);
  assert.deepEqual(citadosComoFalha('ERROR ao ler x em a.test.mjs\ntest at tests/aceite/b.test.mjs:3:1', ['a.test.mjs', 'b.test.mjs']), ['a.test.mjs', 'b.test.mjs'], 'log do app não é marca');
  assert.deepEqual(citadosComoFalha(`FAIL tests/outro.test.ts\n${NOVO}`, [NOVO]), [NOVO], 'marca de arquivo de fora da story não decide');
});

/** Repositório com um "jest" de mentira: cada arquivo de teste diz se passa, e a saída é a do Jest. */
function cenario(arquivos) {
  const repo = mkdtempSync(join(tmpdir(), 'agy-jest-'));
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: repo, encoding: 'utf8', windowsHide: true }).trim();
  git('init', '-q', '-b', 'dev');
  writeFileSync(join(repo, 'jest.js'), `const { readFileSync } = require('node:fs'); let ruim = 0; const args = process.argv.slice(2);
for (const a of args) { const falha = readFileSync(a, 'utf8').includes('falha'); ruim += falha; console.error((falha ? 'FAIL ' : 'PASS ') + a + (falha ? '\\n  expect(received).toBe(expected)\\n  at Object.toBe (' + a + ':1:1)' : '')); }
console.error('Tests: ' + ruim + ' failed, ' + args.length + ' total\\nRan all test suites matching ' + args.join('|') + '.'); process.exit(ruim ? 1 : 0);\n`);
  git('add', '.'); git('commit', '-q', '-m', 'base');
  mkdirSync(join(repo, 'tests', 'aceite'), { recursive: true });
  for (const [a, texto] of Object.entries(arquivos)) writeFileSync(join(repo, a), texto);
  const regressao = Object.keys(arquivos).filter((a) => a.includes('regressao'));
  return provarVermelho({ repo, base: git('rev-parse', 'HEAD'), wt: repo, arquivos: Object.keys(arquivos), testes: Object.keys(arquivos).filter((a) => !regressao.includes(a)), regressao, q: { pasta: 'tests/aceite', cmd: 'node ./jest.js {arquivos}', timeout_s: 60 } });
}

test('prova do vermelho com Jest: regressão que passa não reprova; a que falha reprova', () => {
  const bom = cenario({ [NOVO]: 'falha', [REGR]: 'passa' });
  assert.equal(bom.ok, true, bom.motivo);
  assert.match(cenario({ [NOVO]: 'falha', [REGR]: 'falha' }).motivo, /teste de regressão tests\/aceite\/deriva\.regressao\.test\.ts falhou na base/);
});

test('prova do vermelho com Jest: teste novo que já passa não se esconde atrás do que falha', () => {
  const r = cenario({ [NOVO]: 'falha', 'tests/aceite/outro.aceite.test.ts': 'passa' });
  assert.equal(r.ok, false);
  assert.match(r.motivo, /outro\.aceite\.test\.ts.*já nasce verde/);
});
