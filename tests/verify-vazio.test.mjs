// verify.cmd vazio não pode passar em silêncio: num projeto sem manifesto o adopt o deixava em branco sem avisar, e o build
// integrava sem rodar teste nem checagem nenhuma. O adopt avisa e o init repete o aviso em toda demanda aberta assim.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { projetoHub } from './projeto-hub.mjs';

const HUB = join(dirname(fileURLToPath(import.meta.url)), '..', 'plugin', 'hub', 'agy-hub.mjs');
const git = (dir, ...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { windowsHide: true, cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const adoptSimulado = (repo) => JSON.parse(execFileSync(process.execPath, [HUB, 'adopt', '--simular'], { windowsHide: true, cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split('\n').pop());

function repoCom(arquivos) {
  const repo = mkdtempSync(join(tmpdir(), 'agy-verify-vazio-'));
  git(repo, 'init', '-q', '-b', 'main');
  for (const [a, c] of Object.entries(arquivos)) writeFileSync(join(repo, a), c);
  git(repo, 'add', '.'); git(repo, 'commit', '-q', '-m', 'init');
  git(repo, 'branch', 'dev');
  return repo;
}

test('adopt em projeto sem manifesto: avisa que o verify fica vazio e o que isso causa', () => {
  const s = adoptSimulado(repoCom({ 'LEIAME.md': '# projeto novo\n' }));
  assert.equal(s.team_sugerido.verify, undefined, 'nada a detectar num projeto vazio');
  const aviso = s.avisos.find((a) => /verify\.cmd fica vazio/.test(a));
  assert.ok(aviso, `falta o aviso do verify vazio: ${JSON.stringify(s.avisos)}`);
  assert.match(aviso, /build/);
  assert.match(aviso, /team\.json/);
});

test('adopt em projeto com verify detectado: sem o aviso do verify vazio', () => {
  const s = adoptSimulado(repoCom({ 'package.json': JSON.stringify({ name: 'x', scripts: { test: 'node --test' } }) }));
  assert.equal(s.team_sugerido.verify.cmd, 'npm test');
  assert.ok(!s.avisos.some((a) => /verify\.cmd fica vazio/.test(a)));
});

test('init com verify.cmd vazio: abre a demanda, avisa na saída e registra o evento', { timeout: 170000 }, () => {
  const t = projetoHub({ iniciar: false });
  const i = t.hub('init', 'todo', '--adw', 'hotfix');
  assert.equal(i.ok, true, JSON.stringify(i));
  assert.match(i.aviso_verify, /verify\.cmd/);
  assert.match(i.aviso_verify, /build/);
  assert.ok(t.eventos().some((e) => e.tipo === 'config_faltando' && e.chave === 'verify.cmd' && e.slug === 'todo'));
});

test('init com verify.cmd preenchido: sem aviso', { timeout: 170000 }, () => {
  const t = projetoHub({ iniciar: false, time: { verify: { cmd: 'node -e "process.exit(0)"' } } });
  const i = t.hub('init', 'todo', '--adw', 'hotfix');
  assert.equal(i.ok, true, JSON.stringify(i));
  assert.equal(i.aviso_verify, undefined);
  assert.ok(!t.eventos().some((e) => e.tipo === 'config_faltando'));
});
