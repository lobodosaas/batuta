// A fila sem parar: a anotação do orquestrador em docs/decisions.md ficava sem commit na base e barrava a entrega seguinte, e duas demandas
// paralelas davam conflito no histórico, que as duas escrevem no topo. Visto no projeto de teste (demanda contas-lista).
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { atualizarComBase, mergear } from '../plugin/hub/lib/entrega.mjs';
import { commitarDecisoes, unirHistorico } from '../plugin/hub/lib/historico-docs.mjs';
import { lerJsonl } from '../plugin/hub/lib/util.mjs';
import { projetoHub } from './projeto-hub.mjs';

const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).trim();
const CABECA = '# Histórico\n\nMais recentes primeiro.\n\n';
const VELHA = '## antiga\n\n- Já estava aqui.\n';
const com = (titulo) => `${CABECA}## ${titulo}\n\n- Texto de ${titulo}.\n\n${VELHA}`;

/** Base aberta na pasta do dono e uma demanda numa branch; as duas escrevem no topo do mesmo arquivo. */
function cenario(arquivo, { base = 'dev' } = {}) {
  const repo = mkdtempSync(join(tmpdir(), 'agy-hist-'));
  git(repo, 'init', '-q', '-b', base); git(repo, 'config', 'user.name', 't'); git(repo, 'config', 'user.email', 't@t');
  mkdirSync(join(repo, 'docs')); writeFileSync(join(repo, arquivo), CABECA + VELHA); writeFileSync(join(repo, 'a.txt'), 'a\n');
  git(repo, 'add', '.'); git(repo, 'commit', '-q', '-m', 'base');
  git(repo, 'checkout', '-q', '-b', 'feat/x'); writeFileSync(join(repo, arquivo), com('demanda x')); writeFileSync(join(repo, 'x.txt'), 'x\n');
  git(repo, 'add', '.'); git(repo, 'commit', '-q', '-m', 'x');
  const sha = git(repo, 'rev-parse', 'HEAD');
  git(repo, 'checkout', '-q', base);
  return { repo, sha };
}

test('entrega local: a decisão que o orquestrador anotou na base entra no git e não barra; a da demanda fica junto', () => {
  const { repo, sha } = cenario('docs/decisions.md');
  writeFileSync(join(repo, 'docs', 'decisions.md'), com('do orquestrador'));
  const r = mergear(repo, { branch: 'feat/x', slug: 'x' }, 'dev', sha);
  assert.equal(r.via, 'local');
  const texto = readFileSync(join(repo, 'docs', 'decisions.md'), 'utf8');
  for (const t of ['do orquestrador', 'demanda x', 'antiga']) assert.equal(texto.split(`## ${t}\n`).length, 2, `${t}: uma vez`);
  assert.equal(git(repo, 'status', '--porcelain', '-uno'), '');
  assert.ok(lerJsonl(join(repo, '.agy-sdlc', 'eventos.jsonl')).some((e) => e.tipo === 'decisoes_na_base' && e.commit));
});

test('outro arquivo sujo na base continua barrando, e base protegida não recebe commit do hub', () => {
  const { repo, sha } = cenario('docs/decisions.md');
  writeFileSync(join(repo, 'a.txt'), 'mudei à mão\n');
  assert.throws(() => mergear(repo, { branch: 'feat/x', slug: 'x' }, 'dev', sha), /alterações não commitadas \(a\.txt\)/);
  const main = cenario('docs/decisions.md', { base: 'main' }).repo;
  writeFileSync(join(main, 'docs', 'decisions.md'), com('do orquestrador'));
  assert.equal(commitarDecisoes(main, 'main'), null);
  assert.match(git(main, 'status', '--porcelain'), /decisions\.md/, 'fica para o dono');
});

test('duas demandas paralelas que escrevem no topo do histórico se juntam na entrega, sem conflito', () => {
  const { repo } = cenario('docs/progress.md');
  writeFileSync(join(repo, 'docs', 'progress.md'), com('demanda y')); git(repo, 'commit', '-qam', 'y entregue antes');
  const wt = `${repo}-wt`; git(repo, 'worktree', 'add', '-q', wt, 'feat/x');
  const r = atualizarComBase(wt, 'dev', () => ({ status: 'pass' }));
  assert.equal(r.status, 'atualizado', JSON.stringify(r));
  const texto = readFileSync(join(wt, 'docs', 'progress.md'), 'utf8');
  for (const t of ['demanda x', 'demanda y', 'antiga']) assert.ok(texto.includes(`## ${t}\n`), t);
  assert.equal(unirHistorico(repo), false, 'grava uma vez só');
});

test('init: a branch da demanda nasce com a decisão anotada na base (na entrega por PR ela vai junto)', { timeout: 170000 }, () => {
  const t = projetoHub({ iniciar: false });
  git(t.repo, 'checkout', '-q', 'dev');
  mkdirSync(join(t.repo, 'docs'), { recursive: true }); writeFileSync(join(t.repo, 'docs', 'decisions.md'), CABECA + VELHA);
  git(t.repo, 'add', 'docs/decisions.md'); git(t.repo, 'commit', '-q', '-m', 'decisões');
  writeFileSync(join(t.repo, 'docs', 'decisions.md'), com('do orquestrador'));
  const i = t.hub('init', 'todo', '--adw', 'hotfix');
  assert.equal(i.ok, true, JSON.stringify(i));
  assert.equal(git(t.repo, 'status', '--porcelain', '--', 'docs'), '');
  assert.match(git(t.repo, 'show', 'feat/todo:docs/decisions.md'), /## do orquestrador/);
});
