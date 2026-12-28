// F17: `retomar <slug> --refazer-revisao` (só o dono) descarta os gaps da revisão reprovada e devolve a demanda ao review.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TEAM_PADRAO, transicionar } from '../plugin/hub/lib/pipeline.mjs';
import { refazerRevisao } from '../plugin/hub/lib/retomar.mjs';
import { gravarRevisao, lerRevisao, novoEstado } from '../plugin/hub/lib/rodadas.mjs';
import { lerJsonl } from '../plugin/hub/lib/util.mjs';

const HUB = join(import.meta.dirname, '..', 'plugin', 'hub', 'agy-hub.mjs');
const git = (dir, ...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { windowsHide: true, cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const lerP = (repo, slug) => JSON.parse(readFileSync(join(repo, 'specs', slug, 'pipeline.json'), 'utf8'));
const gravarP = (repo, p) => { mkdirSync(join(repo, 'specs', p.slug), { recursive: true }); writeFileSync(join(repo, 'specs', p.slug, 'pipeline.json'), JSON.stringify(p)); };
const eventos = (repo) => lerJsonl(join(repo, '.agy-sdlc', 'eventos.jsonl'));

/** Repo git temporário com a integração em .agy-sdlc/wt/<slug>/integracao e a demanda no review, com 1 tentativa de build. */
function projeto() {
  const repo = mkdtempSync(join(tmpdir(), 'agy-refrev-'));
  git(repo, 'init', '-q', '-b', 'main');
  writeFileSync(join(repo, '.gitignore'), '.agy-sdlc/\nspecs/\n');
  writeFileSync(join(repo, 'app.txt'), 'linha 1\n');
  git(repo, 'add', '.'); git(repo, 'commit', '-q', '-m', 'init');
  git(repo, 'branch', 'dev');
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ pr_base: 'dev' }));
  const integ = join(repo, '.agy-sdlc', 'wt', 'd', 'integracao');
  git(repo, 'worktree', 'add', '-q', '-b', 'feat/d', integ, 'dev');
  writeFileSync(join(integ, 'a.txt'), 'x\n'); git(integ, 'add', 'a.txt'); git(integ, 'commit', '-q', '-m', 'feat: a');
  const p = { slug: 'd', estado: 'rodando', estagio: 'review', tentativa_build: 1, estagios: ['build', 'review', 'aprovar'], historico: [], branch: 'feat/d', base: 'dev' };
  gravarP(repo, p);
  return { repo, integ, p };
}

/** A revisão reprova: o hub grava a checklist (rodada 1) e a transição manda a demanda de volta ao build com os gaps. */
function reprovar(repo, p, integ) {
  const gaps = [{ dono: 'dev-1', descricao: 'cobra teste da fase 2', evidencia: 'a.txt:1', item: 'K1' }];
  const rev = novoEstado('d');
  rev.rodada = 1; rev.commit_revisado = git(integ, 'rev-parse', 'HEAD');
  rev.checklist.push({ id: 'K1', dono: 'dev-1', descricao: 'cobra teste da fase 2', estado: 'aberto', rodada_aberta: 1, rodada_fechada: null, origem: 'review' });
  gravarRevisao(repo, 'd', rev);
  return transicionar(repo, p, TEAM_PADRAO, { resultado: 'fail', motivo: 'revisão reprovada: 1 gap(s)', inicio: 'a', run: 'review-1', commit_revisado: rev.commit_revisado, gaps });
}

test('descarta os gaps da revisão, devolve ao review sem gastar tentativa e registra gaps_descartados com o motivo', () => {
  const { repo, integ, p } = projeto();
  const q = reprovar(repo, p, integ);
  assert.equal(q.estagio, 'build');
  assert.equal(q.tentativa_build, 2, 'a reprovação gastou uma tentativa');
  assert.equal(q.gaps_pendentes.length, 1);
  const r = refazerRevisao(repo, 'd', { motivo: 'a lente cobrou a fase 3' });
  assert.deepEqual({ estagio: r.estagio, estado: r.estado, gaps_descartados: r.gaps_descartados, tentativa_build: r.tentativa_build }, { estagio: 'review', estado: 'rodando', gaps_descartados: 1, tentativa_build: 1 });
  const d = lerP(repo, 'd');
  assert.equal(d.estagio, 'review');
  assert.deepEqual(d.gaps_pendentes, []);
  assert.equal(d.tentativa_build, 1);
  assert.equal(d.revisao_ao_dev, undefined);
  assert.equal(d.revisao_reprovada, undefined);
  const ev = eventos(repo).find((e) => e.tipo === 'gaps_descartados');
  assert.equal(ev.motivo, 'a lente cobrou a fase 3');
  assert.equal(ev.n, 1);
  assert.match(ev.gaps[0].descricao, /fase 2/);
  const rev = lerRevisao(repo, 'd');
  assert.equal(rev.rodada, 0);
  assert.deepEqual(rev.checklist, [], 'a checklist daquela rodada some');
  assert.equal(rev.commit_revisado, null);
});

test('vale também quando a reprovação foi ao arquiteto: os itens dele são descartados e a demanda volta ao review', () => {
  const { repo, integ, p } = projeto();
  const commit = git(integ, 'rev-parse', 'HEAD');
  const q = transicionar(repo, p, TEAM_PADRAO, { resultado: 'fail', motivo: 'reprovada', inicio: 'a', run: 'review-1', commit_revisado: commit, gaps: [{ dono: 'dev-1', descricao: 'módulo fora do pedido', evidencia: 'docs/arquitetura/arquitetura.json:3' }] });
  assert.equal(q.estagio, 'arquitetura');
  const r = refazerRevisao(repo, 'd', { motivo: 'o plano pede o módulo' });
  assert.deepEqual([r.estagio, r.gaps_descartados, r.tentativa_build], ['review', 1, 1]);
  const d = lerP(repo, 'd');
  for (const k of ['gaps_arquitetura', 'gaps_aceite', 'volta_dono', 'so_conferir']) assert.equal(d[k], undefined, k);
});

test('recusa quando a integração mudou desde a revisão, e nada é descartado', () => {
  const { repo, integ, p } = projeto();
  reprovar(repo, p, integ);
  writeFileSync(join(integ, 'b.txt'), 'y\n'); git(integ, 'add', 'b.txt'); git(integ, 'commit', '-q', '-m', 'fix: b');
  assert.throws(() => refazerRevisao(repo, 'd', {}), (e) => e.codigo === 'commit' && /mudou desde a revisão/.test(e.message));
  const d = lerP(repo, 'd');
  assert.equal(d.estagio, 'build');
  assert.equal(d.gaps_pendentes.length, 1);
  assert.equal(eventos(repo).filter((e) => e.tipo === 'gaps_descartados').length, 0);
});

test('recusa fora de "build logo depois da reprovação": review, ou build depois de outro estágio andar', () => {
  const { repo, integ, p } = projeto();
  assert.throws(() => refazerRevisao(repo, 'd', {}), (e) => e.codigo === 'estado');
  const q = reprovar(repo, p, integ);
  transicionar(repo, q, TEAM_PADRAO, { resultado: 'pass', motivo: 'ok', inicio: 'a' }); // o build andou: a marca some
  assert.throws(() => refazerRevisao(repo, 'd', {}), (e) => e.codigo === 'estado');
});

test('CLI: só o dono; a sessão do orquestrador é recusada e o estado fica como estava', () => {
  const { repo, integ, p } = projeto();
  reprovar(repo, p, integ);
  const rodar = (env) => {
    const e = { ...process.env, ...env };
    if (env.AGY_SDLC_ORQ === undefined) delete e.AGY_SDLC_ORQ;
    const r = spawnSync(process.execPath, [HUB, 'retomar', 'd', '--refazer-revisao', '--motivo', 'defeito do hub', '--repo', repo], { encoding: 'utf8', env: e, windowsHide: true, timeout: 30000 });
    return JSON.parse(r.stdout.trim().split('\n').pop());
  };
  const negado = rodar({ AGY_SDLC_ORQ: '1' });
  assert.equal(negado.ok, false);
  assert.match(negado.erro, /do dono/);
  assert.equal(lerP(repo, 'd').estagio, 'build');
  const ok = rodar({});
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.equal(ok.estagio, 'review');
});
