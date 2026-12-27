// A suíte de aceite do build com `qualidade.cmd` em forma de modelo (`node --test {arquivos}`, o que o adopt sugere).
// Antes, o build rodava a palavra `{arquivos}` ao pé da letra: o node respondia "Could not find '{arquivos}'" e o hub
// reprovava trabalho correto, gastando uma tentativa do dev.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { suiteDeAceite, testesDaPastaDeAceite } from '../plugin/hub/lib/tdd-build.mjs';
import { rodarVerifyAsync } from '../plugin/hub/lib/stages.mjs';

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }).trim();
function novoRepo(arquivos) {
  const dir = mkdtempSync(join(tmpdir(), 'aceite-arq-'));
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 't@t'); git(dir, 'config', 'user.name', 't'); git(dir, 'config', 'commit.gpgsign', 'false');
  for (const [a, c] of Object.entries({ 'LEIAME.md': 'x\n', ...arquivos })) { mkdirSync(dirname(join(dir, a)), { recursive: true }); writeFileSync(join(dir, a), c); }
  git(dir, 'add', '.'); git(dir, 'commit', '-q', '-m', 'feat(story-1): dev-1 tentativa 1');
  return dir;
}
const limpar = (d) => rmSync(d, { recursive: true, force: true });
const SOMA = 'export const soma = (a, b) => a + b;\n';
const TESTE = (esperado) => `import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { soma } from '../../src/soma.mjs';\ntest('A1 soma 2+2', () => { assert.equal(soma(2, 2), ${esperado}); });\n`;
const TEAM = { verify: { timeout_s: 60, trava: false }, qualidade: { pasta: 'tests/aceite', cmd: 'node --test {arquivos}' } };

async function rodar(dir, team = TEAM) {
  const eventos = [];
  const comandos = [];
  // dentro do runner do node, o `node --test` filho herdaria NODE_TEST_CONTEXT e não falharia de verdade
  const ctx = process.env.NODE_TEST_CONTEXT; delete process.env.NODE_TEST_CONTEXT;
  try {
    const r = await suiteDeAceite({ wt: dir, base: 'HEAD', tocados: [], team, log: join(dir, 'aceite.log'), rodar: (cwd, verify, log) => { comandos.push(verify.cmd); return rodarVerifyAsync(cwd, verify, log); }, evento: (x) => eventos.push(x) });
    return { r, eventos, comandos };
  } finally { if (ctx !== undefined) process.env.NODE_TEST_CONTEXT = ctx; }
}

test('suíte de aceite com {arquivos}: o build troca a palavra pelos testes da pasta e trabalho correto passa', async () => {
  const dir = novoRepo({ 'src/soma.mjs': SOMA, 'tests/aceite/soma.aceite.test.mjs': TESTE(4), 'tests/aceite/apoio.mjs': 'export const x = 1;\n' });
  try {
    const { r, eventos, comandos } = await rodar(dir);
    assert.equal(r, null, `trabalho correto tem que passar: ${JSON.stringify(r)}`);
    assert.deepEqual(comandos, ['node --test tests/aceite/soma.aceite.test.mjs'], 'só os testes entram na lista; o arquivo de apoio fica fora');
    assert.ok(!comandos.some((c) => c.includes('{arquivos}')), 'a palavra {arquivos} nunca chega ao shell');
    assert.equal(eventos.at(-1).estado, 'ok');
    assert.equal(eventos.at(-1).placar, '1/1');
  } finally { limpar(dir); }
});

test('suíte de aceite com {arquivos}: teste que falha de verdade ainda reprova o build', async () => {
  const dir = novoRepo({ 'src/soma.mjs': SOMA, 'tests/aceite/soma.aceite.test.mjs': TESTE(5) });
  try {
    const { r } = await rodar(dir);
    assert.equal(r.resultado, 'fail');
    assert.ok(!r.falha_config, 'falha de asserção é do dev, não de configuração');
    assert.match(r.motivo, /suíte de aceite reprovou/);
  } finally { limpar(dir); }
});

test('suíte de aceite com {arquivos}: pasta sem teste não tem o que rodar e é pulada com o motivo', async () => {
  const dir = novoRepo({ 'src/soma.mjs': SOMA });
  try {
    const { r, eventos, comandos } = await rodar(dir);
    assert.equal(r, null);
    assert.deepEqual(comandos, [], 'nada roda');
    assert.equal(eventos.at(-1).estado, 'pulado');
    assert.match(eventos.at(-1).motivo, /tests\/aceite/);
  } finally { limpar(dir); }
});

test('suíte de aceite com {arquivos} e sem qualidade.pasta: é configuração do orquestrador, não falha do dev', async () => {
  const dir = novoRepo({ 'src/soma.mjs': SOMA });
  try {
    const { r, comandos } = await rodar(dir, { ...TEAM, qualidade: { cmd: 'node --test {arquivos}' } });
    assert.equal(r.resultado, 'fail');
    assert.equal(r.falha_config, true);
    assert.equal(r.gaps[0].dono, 'orquestrador');
    assert.deepEqual(comandos, []);
  } finally { limpar(dir); }
});

test('testesDaPastaDeAceite: lista os testes versionados e os novos da pasta, em ordem', () => {
  const dir = novoRepo({ 'tests/aceite/b.test.mjs': 'x\n', 'tests/aceite/sub/a.spec.mjs': 'x\n', 'tests/aceite/dados.json': '{}\n', 'tests/outro.test.mjs': 'x\n' });
  try {
    writeFileSync(join(dir, 'tests/aceite/novo aceite.mjs'), 'x\n');
    assert.deepEqual(testesDaPastaDeAceite(dir, 'tests/aceite'), ['tests/aceite/b.test.mjs', 'tests/aceite/novo aceite.mjs', 'tests/aceite/sub/a.spec.mjs']);
  } finally { limpar(dir); }
});
