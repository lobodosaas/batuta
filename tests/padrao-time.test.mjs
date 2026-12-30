import './home-temp.mjs';
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAPEIS, modeloDe, motorDe } from '../plugin/hub/lib/motores.mjs';
import { lerTeam } from '../plugin/hub/lib/pipeline.mjs';

const HUB = join(dirname(fileURLToPath(import.meta.url)), '..', 'plugin', 'hub', 'agy-hub.mjs');
const hub = (repo, ...a) => JSON.parse(execFileSync(process.execPath, [HUB, ...a], { windowsHide: true, cwd: repo, encoding: 'utf8', env: { ...process.env, AGY_SDLC_ESTUDIO_AUTO: '0' } }).trim().split('\n').pop());
const ARQ = join(process.env.AGY_SDLC_HOME, 'padrao-time.json');
const teamDe = (repo) => JSON.parse(readFileSync(join(repo, '.agy-sdlc', 'team.json'), 'utf8'));
function projeto() {
  const repo = mkdtempSync(join(tmpdir(), 'agy-padrao-'));
  execFileSync('git', ['init', '-q', '-b', 'main'], { windowsHide: true, cwd: repo, stdio: 'ignore' });
  return repo;
}
const MODELO = 'opencode-go/deepseek-v4.1-flash';
const TUDO_OPENCODE = { motores: Object.fromEntries(['padrao', ...PAPEIS].map((p) => [p, 'opencode'])), modelos: { opencode: { padrao: MODELO } } };

beforeEach(() => rmSync(ARQ, { force: true }));

test('padrão do dono: projeto novo nasce com a ferramenta e o modelo dele em todo papel', () => {
  writeFileSync(ARQ, JSON.stringify(TUDO_OPENCODE));
  const repo = projeto();
  const r = hub(repo, 'adopt');
  assert.deepEqual(r.avisos.filter((a) => /padrao-time/.test(a)), []);
  const team = lerTeam(repo);
  for (const p of PAPEIS) {
    assert.equal(motorDe(team, p), 'opencode', p);
    assert.equal(modeloDe(team, p).modelo, MODELO, p);
  }
});

test('padrão do dono: sem o arquivo, projeto novo nasce com o padrão de fábrica', () => {
  const repo = projeto();
  hub(repo, 'adopt');
  assert.equal(teamDe(repo).motores, undefined);
  assert.equal(motorDe(lerTeam(repo), 'dev'), 'agy');
});

test('padrão do dono: adotar de novo não mexe na escolha que o projeto já tem', () => {
  const repo = projeto();
  mkdirSync(join(repo, '.agy-sdlc'));
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ versao: 1, pr_base: 'main', motores: { padrao: 'claude' }, qualidade: { pasta: 'tests/aceite', cmd: '' } }));
  writeFileSync(ARQ, JSON.stringify(TUDO_OPENCODE));
  hub(repo, 'adopt');
  assert.deepEqual(teamDe(repo).motores, { padrao: 'claude' });
  assert.equal(teamDe(repo).modelos, undefined);
});

test('padrão do dono: só entra a escolha de IA; o resto do arquivo não vai para o projeto', () => {
  writeFileSync(ARQ, JSON.stringify({ ...TUDO_OPENCODE, verify: { cmd: 'rm -rf .' }, autonomia: 'escura' }));
  const repo = projeto();
  hub(repo, 'adopt');
  assert.notEqual(teamDe(repo).verify?.cmd, 'rm -rf .');
  assert.equal(teamDe(repo).autonomia, undefined);
});

for (const [nome, conteudo] of [['ilegível', '{ "motores": '], ['com ferramenta que não existe', JSON.stringify({ motores: { padrao: 'opencoda' } })], ['com papel que não existe', JSON.stringify({ motores: { revisor: 'opencode' } })], ['que não é um objeto', '[]']]) {
  test(`padrão do dono: arquivo ${nome} avisa e o projeto nasce com o padrão de fábrica`, () => {
    writeFileSync(ARQ, conteudo);
    const repo = projeto();
    const r = hub(repo, 'adopt');
    assert.equal(r.ok, true);
    assert.equal(r.avisos.filter((a) => /padrao-time\.json/.test(a)).length, 1);
    assert.equal(teamDe(repo).motores, undefined);
  });
}
