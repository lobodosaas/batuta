import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { atualizarBaseLocal } from '../plugin/hub/lib/base-local.mjs';

const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).trim();
const por = (dir, f, texto) => { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), texto); };
const ler = (dir, f) => readFileSync(join(dir, f), 'utf8');
const quem = (dir, nome, email) => { git(dir, 'config', 'user.name', nome); git(dir, 'config', 'user.email', email); };

/** Projeto do dono (`repo`) e o que entrou no GitHub por PR (`fora`), com o mesmo começo. */
function cenario() {
  const dir = mkdtempSync(join(tmpdir(), 'base-local-')); const bare = join(dir, 'o.git'); const repo = join(dir, 'repo'); const fora = join(dir, 'fora');
  git(dir, 'init', '-q', '--bare', '-b', 'main', bare); git(dir, 'clone', '-q', bare, repo); quem(repo, 'dono', 'dono@x'); git(repo, 'checkout', '-q', '-b', 'main');
  por(repo, 'a.txt', 'a\n'); por(repo, 'docs/decisions.md', '# Decisões\n\n## antiga\n'); git(repo, 'add', '.'); git(repo, 'commit', '-q', '-m', 'começo'); git(repo, 'push', '-q', 'origin', 'main');
  git(dir, 'clone', '-q', bare, fora); quem(fora, 'x', 'x@x');
  return { repo, entrarPorPr(arquivos) { for (const [f, t] of Object.entries(arquivos)) por(fora, f, t); git(fora, 'add', '.'); git(fora, 'commit', '-q', '-m', 'pr'); git(fora, 'push', '-q', 'origin', 'main'); } };
}
const emDia = (repo) => assert.equal(git(repo, 'rev-list', '--count', 'main..origin/main'), '0', 'a base local tem tudo do GitHub');

test('orientação solta igual à da PR não barra; a mais nova do orquestrador fica; arquivo solto do dono não é tocado', () => {
  const { repo, entrarPorPr } = cenario();
  por(repo, 'specs/x/orientacao.md', 'igual\n'); por(repo, 'specs/x/tarefas/dev-1.md', 'mais nova\n'); por(repo, 'anotacao.txt', 'minha\n');
  entrarPorPr({ 'specs/x/orientacao.md': 'igual\n', 'specs/x/tarefas/dev-1.md': 'da PR\n', 'novo.txt': 'n\n' });
  assert.deepEqual(atualizarBaseLocal(repo, 'main'), { base_local: 'atualizada' });
  emDia(repo);
  assert.equal(ler(repo, 'specs/x/tarefas/dev-1.md'), 'mais nova\n');
  assert.equal(ler(repo, 'anotacao.txt'), 'minha\n');
  assert.deepEqual(git(repo, 'status', '--porcelain').split('\n').map((l) => l.trim().split(' ').pop()).sort(), ['anotacao.txt', 'specs/x/tarefas/dev-1.md']);
});

test('decisão anotada na pasta e outra que veio na PR: ficam as duas', () => {
  const { repo, entrarPorPr } = cenario();
  por(repo, 'docs/decisions.md', '# Decisões\n\n## do orquestrador\n\n## antiga\n');
  entrarPorPr({ 'docs/decisions.md': '# Decisões\n\n## da demanda\n\n## antiga\n' });
  assert.equal(atualizarBaseLocal(repo, 'main').base_local, 'atualizada');
  emDia(repo);
  for (const t of ['do orquestrador', 'da demanda', 'antiga']) assert.equal(ler(repo, 'docs/decisions.md').split(`## ${t}\n`).length, 2, t);
});

test('demandas em paralelo: o planejamento da outra na base local não a deixa para trás; commit do dono, sim, com aviso', () => {
  const { repo, entrarPorPr } = cenario();
  por(repo, 'intent/y.md', 'y\n'); git(repo, 'add', 'intent'); git(repo, '-c', 'user.name=agy-sdlc', '-c', 'user.email=agy-sdlc@local', 'commit', '-q', '-m', 'docs(y): planejamento');
  entrarPorPr({ 'x.txt': 'x\n' });
  assert.equal(atualizarBaseLocal(repo, 'main').base_local, 'atualizada');
  emDia(repo); assert.equal(ler(repo, 'intent/y.md'), 'y\n');
  por(repo, 'b.txt', 'b\n'); git(repo, 'add', 'b.txt'); git(repo, 'commit', '-q', '-m', 'do dono'); entrarPorPr({ 'z.txt': 'z\n' });
  const antes = git(repo, 'rev-parse', 'main'); const r = atualizarBaseLocal(repo, 'main');
  assert.equal(r.base_local, 'nao_atualizada'); assert.match(r.aviso_base, /commit seu/);
  assert.equal(git(repo, 'rev-parse', 'main'), antes);
});

test('arquivo do dono que a PR sobrescreveria: nada muda, nem o planejamento, e o motivo sai', () => {
  const { repo, entrarPorPr } = cenario();
  por(repo, 'a.txt', 'mexi\n'); por(repo, 'specs/x/orientacao.md', 'igual\n');
  entrarPorPr({ 'a.txt': 'da PR\n', 'specs/x/orientacao.md': 'igual\n' });
  const antes = git(repo, 'rev-parse', 'main'); const r = atualizarBaseLocal(repo, 'main');
  assert.equal(r.base_local, 'nao_atualizada'); assert.match(r.aviso_base, /a\.txt/);
  assert.equal(git(repo, 'rev-parse', 'main'), antes);
  assert.equal(ler(repo, 'a.txt'), 'mexi\n'); assert.equal(ler(repo, 'specs/x/orientacao.md'), 'igual\n');
});
