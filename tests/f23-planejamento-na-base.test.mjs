// F23: o planejamento da demanda é commitado na base (só ele) antes de a branch nascer.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commitarPlanejamentoNaBase, ehPlanejamentoDaDemanda } from '../plugin/hub/lib/planejamento-base.mjs';

const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', windowsHide: true }).trim();
function repoGit() {
  const repo = mkdtempSync(join(tmpdir(), 'agy-f23-'));
  git(repo, 'init', '-q', '-b', 'dev');
  git(repo, 'config', 'user.email', 't@t'); git(repo, 'config', 'user.name', 't');
  writeFileSync(join(repo, 'README.md'), 'x\n');
  git(repo, 'add', 'README.md'); git(repo, 'commit', '-q', '-m', 'init');
  const w = (rel, txt = 'x\n') => { const f = join(repo, rel); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, txt); };
  w('intent/nucleo.md', '# intent\n'); w('specs/nucleo/SPEC.md'); w('specs/nucleo/orientacao.md');
  w('specs/nucleo/tarefas/dev-1.md'); w('specs/nucleo/tarefas/dev-2.md');
  w('specs/nucleo/pipeline.json', '{}'); w('src/codigo.js'); w('specs/outra/SPEC.md'); w('intent/outra.md');
  return repo;
}

test('F23: quais caminhos são planejamento da demanda', () => {
  for (const f of ['intent/n.md', 'specs/n/SPEC.md', 'specs/n/orientacao.md', 'specs/n/tarefas/dev-1.md', 'specs/n/fases/f1/tarefas/dev-1.md', 'specs/n--f1/SPEC.md', 'specs/n--f1/orientacao.md', 'specs/n--f1/tarefas/dev-1.md']) assert.equal(ehPlanejamentoDaDemanda('n', f), true, f);
  for (const f of ['intent/outra.md', 'specs/n/pipeline.json', 'specs/outra/SPEC.md', 'src/a.js', 'specs/n/tarefas/x.txt', 'specs/n--f1/pipeline.json', 'specs/n2/SPEC.md', 'specs/n-f1/SPEC.md']) assert.equal(ehPlanejamentoDaDemanda('n', f), false, f);
});

test('F23: commita só o planejamento na base e deixa o resto não rastreado', () => {
  const repo = repoGit();
  const r = commitarPlanejamentoNaBase(repo, 'nucleo', 'dev');
  assert.equal(r.status, 'commitado', JSON.stringify(r));
  const noCommit = git(repo, 'show', '--name-only', '--format=', 'HEAD').split('\n').sort();
  assert.deepEqual(noCommit, ['intent/nucleo.md', 'specs/nucleo/SPEC.md', 'specs/nucleo/orientacao.md', 'specs/nucleo/tarefas/dev-1.md', 'specs/nucleo/tarefas/dev-2.md']);
  const solto = git(repo, 'status', '--porcelain', '-uall').split('\n').map((l) => l.slice(3)).sort();
  assert.deepEqual(solto, ['intent/outra.md', 'specs/nucleo/pipeline.json', 'specs/outra/SPEC.md', 'src/codigo.js']);
  assert.equal(commitarPlanejamentoNaBase(repo, 'nucleo', 'dev').status, 'nada', 'segunda vez não commita de novo');
});

test('F23: a branch da demanda junta na base sem "would be overwritten"', () => {
  const repo = repoGit();
  commitarPlanejamentoNaBase(repo, 'nucleo', 'dev');
  git(repo, 'checkout', '-q', '-b', 'feat/nucleo');
  writeFileSync(join(repo, 'specs', 'nucleo', 'SPEC.md'), 'x\n');
  writeFileSync(join(repo, 'feito.js'), 'ok\n');
  git(repo, 'add', 'feito.js'); git(repo, 'commit', '-q', '-m', 'feat');
  git(repo, 'checkout', '-q', 'dev');
  git(repo, 'merge', '--no-ff', '-q', '-m', 'merge', 'feat/nucleo');
  assert.equal(git(repo, 'show', 'HEAD:feito.js'), 'ok');
});

test('F23: base que não é a branch atual não é tocada e devolve o aviso', () => {
  const repo = repoGit();
  git(repo, 'checkout', '-q', '-b', 'outra-branch');
  const r = commitarPlanejamentoNaBase(repo, 'nucleo', 'dev');
  assert.equal(r.status, 'outra_branch');
  assert.match(r.motivo, /outra-branch/);
  assert.equal(git(repo, 'log', '--oneline').split('\n').length, 1);
});
