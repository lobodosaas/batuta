// Política do aceite por shell. A regra aceite-protegido negava todo comando que citasse a pasta da suíte de aceite e gravasse
// em qualquer lugar: o tester do e2e sem app, que roda a suíte e guarda o log na pasta tmp do run, era barrado e a demanda
// bloqueava. Agora o que conta é o destino da gravação; na dúvida (destino que não dá para ler) a regra nega como antes.
// Fora daqui, como antes: o comando que não cita a pasta por extenso (`cd tests && echo x > aceite/a.mjs`) a regra nunca viu;
// quem pega esse caso é o hash do hub (aceite.mjs, barraDoAceite).
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decidir } from '../plugin/hub/lib/policy.mjs';
import { explicarNegacao, permitidoDoPapel } from '../plugin/hub/lib/aviso-negacao.mjs';
import { promptTester } from '../plugin/hub/lib/prompts.mjs';

const wt = join(tmpdir(), 'agy-wt', 'integracao');
const tmp = join(tmpdir(), 'agy-runs', 'e2e-1', 'tester', 'tmp');
const ctx = (papel, extra = {}) => ({ papel, cwd: wt, leitura: [wt, tmp], escrita: [tmp], mcp: [], rede: [], qualidadePasta: 'tests/aceite', ...extra });
const shell = (cmd, papel = 'tester', extra = {}) => decidir({ toolCall: { kind: 'execute', name: 'run_command', rawInput: { CommandLine: cmd } }, options: [] }, ctx(papel, extra));

test('o comando real do tester (roda a suíte de aceite e guarda o log na tmp do run) passa', () => {
  const cmd = `cd ${wt}; T=${tmp}; mkdir -p $T\necho '== aceite'; node --test "tests/aceite/**/*.test.mjs" 2>&1 | tee $T/aceite.log; echo "exit=\${pipestatus[1]}"\necho '== verify'; node --test 2>&1 | tee $T/verify.log`;
  const d = shell(cmd);
  assert.equal(d.decisao, 'permitir', `${d.regra}: ${d.motivo || ''}`);
});

test('gravar fora da pasta de aceite passa: redirecionamento, tee, mkdir e touch com destino por extenso', () => {
  for (const cmd of [
    `node --test tests/aceite/soma.test.mjs > ${tmp}/aceite.log 2>&1`,
    `node --test "tests/aceite/**/*.test.mjs" | tee -a ${tmp}/aceite.log`,
    `mkdir -p ${tmp}/logs && node --test tests/aceite/soma.test.mjs >> ${tmp}/logs/a.log`,
    `touch ${tmp}/rodou && node --test tests/aceite/soma.test.mjs`,
    `LOG="${tmp}/a.log"; node --test tests/aceite/soma.test.mjs > "\${LOG}"`,
  ]) {
    const d = shell(cmd);
    assert.equal(d.decisao, 'permitir', `${cmd} → ${d.regra}`);
  }
});

test('gravar na pasta de aceite continua negado, para o tester e para o dev', () => {
  for (const cmd of [
    'echo "x" > tests/aceite/soma.test.mjs',
    'echo "x" >> ./tests/aceite/novo.test.mjs',
    'node gera.mjs | tee tests/aceite/soma.test.mjs',
    'mkdir -p tests/aceite/novos',
    'touch tests/aceite/vazio.test.mjs',
    `cd ${wt}/tests/aceite && echo x > soma.test.mjs`,
    'D=tests/aceite; echo x > $D/soma.test.mjs',
    `cp ${tmp}/novo.mjs tests/aceite/soma.test.mjs`,
    `mv ${tmp}/novo.mjs tests/aceite/soma.test.mjs`,
    "sed -i 's/4/5/' tests/aceite/soma.test.mjs",
  ]) {
    for (const papel of ['tester', 'dev']) {
      const d = shell(cmd, papel, papel === 'dev' ? { escrita: [wt] } : {});
      assert.equal(d.decisao, 'negar', `${papel}: ${cmd}`);
      assert.equal(d.regra, 'aceite-protegido', `${papel}: ${cmd}`);
    }
  }
});

test('destino que não dá para ler (variável sem valor, substituição, curinga, comando disfarçado) nega, como antes', () => {
  for (const cmd of [
    'node --test tests/aceite/soma.test.mjs > $SAIDA/a.log',
    'node --test tests/aceite/soma.test.mjs > "$(pwd)/a.log"',
    'node --test tests/aceite/soma.test.mjs > `pwd`/a.log',
    `node --test tests/aceite/soma.test.mjs | tee ${tmp}/*.log`,
    `X=${tmp}; X=tests/aceite; echo x > $X/a.log`,
    'echo x | te""e tests/aceite/soma.test.mjs',
    'cd "$ONDE" && node --test tests/aceite/soma.test.mjs > a.log',
  ]) {
    const d = shell(cmd, 'dev', { escrita: [wt] });
    assert.equal(d.decisao, 'negar', cmd);
    assert.equal(d.regra, 'aceite-protegido', cmd);
  }
});

test('a negação por shell diz o que barrou e como seguir, em vez de mandar usar o navegador', () => {
  const d = shell('node --test tests/aceite/soma.test.mjs > $SAIDA/a.log');
  assert.equal(d.regra, 'aceite-protegido');
  assert.match(d.motivo, /grava/);
  assert.match(d.motivo, /por extenso|comando separado/);
  const texto = explicarNegacao(d, ctx('tester', { semApp: true }));
  assert.match(texto, /grava/);
  assert.doesNotMatch(texto, /playwright/i);
  assert.doesNotMatch(texto, /comandos de shell não são permitidos/);
});

test('permitidoDoPapel: o tester do e2e sem app roda a suíte pelo shell; com app, o texto de antes', () => {
  const semApp = permitidoDoPapel(ctx('tester', { semApp: true })).join('; ');
  assert.match(semApp, /rode a suíte/);
  assert.doesNotMatch(semApp, /não são permitidos/);
  const comApp = permitidoDoPapel(ctx('tester', { mcp: ['playwright'], rede: ['127.0.0.1'] })).join('; ');
  assert.match(comApp, /leitura simples/);
  assert.match(comApp, /playwright/);
});

test('o prompt do tester sem app e a política dizem a mesma coisa: rodar pelo shell, log na tmp, sem navegador', () => {
  const p = promptTester({ slug: 'x', wt, spec: 's', url: '', semApp: true, comandos: { aceite: 'node --test {arquivos}', verify: 'node --test' }, criterios: 'A1', tarefas: [], licoes: [], resultado: '/r.json', orientacao: '', tmp });
  assert.match(p, /não use o MCP playwright/);
  assert.match(p, new RegExp(tmp.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(p, /nunca na pasta dos testes/);
});
