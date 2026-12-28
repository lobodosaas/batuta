// Estúdio no modo enxame: o gerente aparece com o run real (vigia, conflito, correção, revisão), os devs da fase aparecem
// enquanto preparam o worktree (sem sessão ainda) e a mãe não ganha cards vazios das tarefas dela.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { grafoDemanda } from '../plugin/estudio/modelo.mjs';
import { ADW } from '../plugin/hub/lib/pipeline.mjs';
import { projetoEnxame } from './projeto-enxame.mjs';

const AGORA = Date.parse('2026-12-09T12:00:30Z');

/** Fase gravada à mão (o hub não roda): estado, estágio e o estado de cada dev no pipeline da fase. */
function fase(repo, id, { estado = 'rodando', estagio = 'build', devs = ['dev-1', 'dev-2'], integrada = false, estagios = ADW.fase } = {}) {
  const slug = `grande--${id}`;
  mkdirSync(join(repo, 'specs', slug, 'runs'), { recursive: true });
  writeFileSync(join(repo, 'specs', slug, 'pipeline.json'), JSON.stringify({
    slug, adw: 'fase', fase_de: 'grande', fase_id: id, estado, estagio, tentativa_build: 1, depende_de: [], estagios, historico: [],
    tarefas: Object.fromEntries(devs.map((d) => [d, { estado: 'trabalhando', rodada: 1 }])), branch: `feat/${slug}`, base: 'feat/grande', ...(integrada ? { integrada_em: 'x' } : {}),
  }));
  return slug;
}

/** Sessão de um agente num run da fase. `fim`: a sessão terminou. `mtime`: ordem entre runs. */
function sessao(repo, slug, run, agente, { fim = false, mtime } = {}) {
  const dir = join(repo, 'specs', slug, 'runs', run, agente);
  mkdirSync(dir, { recursive: true });
  const ev = [{ t: '2026-12-09T12:00:00Z', tipo: 'inicio', persona: agente, cwd: '/w' }, { t: '2026-12-09T12:00:20Z', tipo: 'passo', status: 'completed', ferramenta: 'read_file', titulo: 'src/a.js' }];
  if (fim) ev.push({ t: '2026-12-09T12:00:25Z', tipo: 'fim', status: 'ok' });
  writeFileSync(join(dir, 'eventos.jsonl'), ev.map((e) => JSON.stringify(e)).join('\n') + '\n');
  writeFileSync(join(dir, 'sessao.json'), JSON.stringify({ motor: 'agy', modelo: 'gemini-x', inicio: '2026-12-09T12:00:00Z', ...(fim ? { fim: '2026-12-09T12:00:25Z' } : {}) }));
  if (mtime) { const d = new Date(mtime); utimesSync(dir, d, d); }
}

const mae = (repo) => join(repo, 'specs', 'grande');
const rodando = (repo) => writeFileSync(join(mae(repo), '.lock'), JSON.stringify({ pid: process.pid }));

test('enxame: o card do gerente acha o run da vigia (vigia-N/gerente) e fica ativo durante o build da fase', () => {
  const t = projetoEnxame({ fases: [{ id: 'a', arquivos: 'src/a/' }, { id: 'b', arquivos: 'src/b/' }] });
  const slug = fase(t.repo, 'a');
  sessao(t.repo, slug, 'vigia-1', 'gerente');
  sessao(t.repo, slug, 'build-1', 'dev-1');
  rodando(t.repo);
  const g = grafoDemanda(t.repo, 'grande', AGORA);
  const ger = g.nos.find((n) => n.id === 'a/gerente');
  assert.ok(ger, 'o card do gerente aparece');
  assert.equal(ger.run, 'vigia-1');
  assert.equal(ger.estado, 'ativo');
  assert.equal(ger.lider, true, 'o gerente é o líder do grupo');
  assert.equal(ger.modelo, 'gemini-x');
  assert.ok(ger.linhas.length > 0, 'com as linhas ao vivo, como um dev');
  assert.ok(g.fios.some((f) => f.de === 'a/gerente' && f.para === 'a/dev-1' && f.enxame), 'fio gerente → dev do grupo');
});

test('enxame: o gerente mostra o run mais recente entre vigia, conflito, correção e revisão (gerente-N)', () => {
  const t = projetoEnxame({ fases: [{ id: 'a', arquivos: 'src/a/' }, { id: 'b', arquivos: 'src/b/' }] });
  const slug = fase(t.repo, 'a', { estado: 'concluido', estagio: 'gerente' });
  sessao(t.repo, slug, 'vigia-1', 'gerente', { fim: true, mtime: '2026-12-09T11:00:00Z' });
  sessao(t.repo, slug, 'gerente-1', 'gerente', { fim: true, mtime: '2026-12-09T11:10:00Z' });
  sessao(t.repo, slug, 'conflito-1', 'gerente', { mtime: '2026-12-09T11:20:00Z' });
  rodando(t.repo);
  const ger = grafoDemanda(t.repo, 'grande', AGORA).nos.find((n) => n.id === 'a/gerente');
  assert.equal(ger.run, 'conflito-1');
  assert.equal(ger.estado, 'ativo', 'a fase pronta está entrando na mãe: o conflito é a sessão viva');
});

test('enxame: dev da fase sem sessão aparece como preparando (worktree) e, sem a mãe rodando, na fila', () => {
  const t = projetoEnxame({ fases: [{ id: 'a', arquivos: 'src/a/' }, { id: 'b', arquivos: 'src/b/' }] });
  const slug = fase(t.repo, 'a');
  sessao(t.repo, slug, 'build-1', 'dev-1');
  fase(t.repo, 'b', { estado: 'concluido', integrada: true, devs: ['dev-1'] });
  rodando(t.repo);
  let g = grafoDemanda(t.repo, 'grande', AGORA);
  const dev2 = g.nos.find((n) => n.id === 'a/dev-2');
  assert.ok(dev2, 'o dev sem sessão continua na tela');
  assert.equal(dev2.estado, 'preparando');
  assert.equal(dev2.statusChave, 'preparando');
  assert.equal(dev2.faseAberta, true);
  assert.equal(g.nos.find((n) => n.id === 'a/dev-1').estado, 'ativo');
  assert.ok(g.nos.find((n) => n.id === 'a/gerente'), 'o gerente sem sessão também aparece (na fila)');
  assert.ok(!g.nos.some((n) => n.grupo === 'b'), 'fase integrada sem sessão não ganha card vazio');
  assert.deepEqual(g.fases.map((f) => [f.id, f.estado]), [['a', 'rodando'], ['b', 'integrada']]);
  rmSync(join(mae(t.repo), '.lock'));
  g = grafoDemanda(t.repo, 'grande', AGORA);
  assert.equal(g.nos.find((n) => n.id === 'a/dev-2').estado, 'fila', 'mãe parada: ninguém está preparando');
});

test('enxame: a mãe não mostra card vazio das próprias tarefas (dev-1 da mãe sem sessão fica oculto)', () => {
  const t = projetoEnxame({ fases: [{ id: 'a', arquivos: 'src/a/' }, { id: 'b', arquivos: 'src/b/' }] });
  mkdirSync(join(mae(t.repo), 'tarefas'), { recursive: true });
  writeFileSync(join(mae(t.repo), 'tarefas', 'dev-1.md'), '# dev-1\nArquivos seus: src/x\n');
  fase(t.repo, 'a');
  rodando(t.repo);
  const g = grafoDemanda(t.repo, 'grande', AGORA);
  assert.ok(!g.nos.some((n) => n.id === 'dev-1'), 'dev-1 da mãe sem sessão não vira card');
  assert.ok(g.nos.some((n) => n.id === 'a/dev-1'), 'o dev-1 da fase aparece');
});

test('enxame: fase com aceite próprio mostra a qualidade e o produto trabalhando nela', () => {
  const t = projetoEnxame({ fases: [{ id: 'a', arquivos: 'src/a/' }, { id: 'b', arquivos: 'src/b/' }] });
  const slug = fase(t.repo, 'a', { estagio: 'aceite', estagios: ['aceite', ...ADW.fase] });
  fase(t.repo, 'b');
  sessao(t.repo, slug, 'aceite-1', 'qualidade');
  rodando(t.repo);
  const g = grafoDemanda(t.repo, 'grande', AGORA);
  const q = g.nos.find((n) => n.id === 'a/qualidade');
  assert.equal(q?.estado, 'ativo');
  assert.equal(q.papel, 'qualidade');
  assert.equal(g.nos.find((n) => n.id === 'a/produto')?.estado, 'fila');
  assert.equal(g.nos.some((n) => n.id === 'b/qualidade'), false, 'fase sem aceite segue como era');
});
