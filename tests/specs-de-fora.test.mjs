// Projeto adotado que já tinha uma pasta specs/ de outra ferramenta: pipeline.json em outro formato e link simbólico
// quebrado. O hub, o Estúdio e o painel listam só as demandas do hub, sem cair e sem alterar o que não é deles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipelineDoHub } from '../plugin/hub/lib/util.mjs';
import { demandas as demandasDoHub } from '../plugin/hub/lib/ausente.mjs';
import { demandas as demandasDoEstudio, freiosDaTela, grafoDemanda } from '../plugin/estudio/modelo.mjs';
import { instantaneo } from '../plugin/hub/painel/server.mjs';
import { itensDoProjeto } from '../plugin/hub/lib/caixa.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const HUB = join(AQUI, '..', 'plugin', 'hub', 'agy-hub.mjs');

// Formato de outra ferramenta: `stages` e `state` no lugar de `estagios` e `estado`.
const DE_FORA = { adw: 'feature', description: 'x', stages: ['build', 'review'], slug: 'antiga', branch: 'feat/antiga', base: 'main', state: { current: 'build', status: 'running', history: [] } };
const DO_HUB = { slug: 'nova', adw: 'feature', estado: 'concluido', estagio: 'document', tentativa_build: 1, estagios: ['build', 'review', 'document'], historico: [], branch: 'feat/nova', base: 'main', criado: '2026-01-01T00:00:00.000Z', atualizado: '2026-01-02T00:00:00.000Z' };

function projeto() {
  const repo = mkdtempSync(join(tmpdir(), 'agy-specs-fora-'));
  const g = (...a) => execFileSync('git', a, { windowsHide: true, cwd: repo, stdio: 'ignore' });
  g('init', '-q', '-b', 'main');
  writeFileSync(join(repo, 'LEIA.md'), 'x\n');
  g('add', '.'); g('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init');
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ pr_base: 'main' }));
  for (const [slug, p] of [['antiga', DE_FORA], ['nova', DO_HUB]]) {
    mkdirSync(join(repo, 'specs', slug), { recursive: true });
    writeFileSync(join(repo, 'specs', slug, 'pipeline.json'), JSON.stringify(p));
  }
  mkdirSync(join(repo, 'specs', 'quebrada'), { recursive: true });
  writeFileSync(join(repo, 'specs', 'quebrada', 'pipeline.json'), '{ não é json');
  return repo;
}

test('pipelineDoHub: reconhece o formato do hub e recusa o resto', () => {
  assert.equal(pipelineDoHub(DO_HUB), true);
  assert.equal(pipelineDoHub(DE_FORA), false);
  for (const v of [{ estado: 'rodando' }, { slug: 'x' }, { estado: 'rodando', state: {} }]) assert.equal(pipelineDoHub(v), true);
  for (const v of [null, undefined, 'x', 3, [], { state: { status: 'running' } }, { stages: [] }]) assert.equal(pipelineDoHub(v), false);
});

test('Estúdio: a lista de demandas pula o pipeline de outra ferramenta e o ilegível', () => {
  const repo = projeto();
  const lista = demandasDoEstudio(repo);
  assert.deepEqual(lista.map((d) => d.slug), ['nova']);
  assert.equal(freiosDaTela(repo, lista), null);
  assert.equal(grafoDemanda(repo, 'nova').slug, 'nova');
});

test('Estúdio e painel: link simbólico quebrado em specs/ não derruba a leitura', { skip: process.platform === 'win32' && 'criar link pede permissão no Windows' }, () => {
  const repo = projeto();
  symlinkSync(join(repo, 'nao-existe', 'node_modules'), join(repo, 'specs', 'node_modules'));
  assert.deepEqual(demandasDoEstudio(repo).map((d) => d.slug), ['nova']);
  assert.deepEqual(instantaneo(repo).demandas.map((d) => d.slug), ['nova']);
});

test('hub, painel e caixa: só a demanda do hub aparece', () => {
  const repo = projeto();
  assert.deepEqual(demandasDoHub(repo).map((d) => d.slug), ['nova']);
  assert.deepEqual(instantaneo(repo).demandas.map((d) => d.slug), ['nova']);
  assert.ok(!itensDoProjeto(repo).some((i) => i.slug === 'antiga' || i.slug === 'quebrada'));
});

test('status lista só a demanda do hub; init não sobrescreve o pipeline de outra ferramenta', () => {
  const repo = projeto();
  const hub = (...a) => spawnSync(process.execPath, [HUB, ...a], { cwd: repo, encoding: 'utf8', windowsHide: true });
  const st = JSON.parse(hub('status').stdout.trim().split(/\r?\n/).pop());
  assert.deepEqual(st.demandas.map((d) => d.slug), ['nova']);

  const antes = readFileSync(join(repo, 'specs', 'antiga', 'pipeline.json'), 'utf8');
  const r = hub('init', 'antiga');
  assert.equal(r.status, 1);
  assert.match(JSON.parse(r.stdout.trim().split(/\r?\n/).pop()).erro, /não é deste hub/);
  assert.equal(readFileSync(join(repo, 'specs', 'antiga', 'pipeline.json'), 'utf8'), antes);

  const ja = hub('init', 'nova');
  assert.equal(ja.status, 1);
  assert.match(JSON.parse(ja.stdout.trim().split(/\r?\n/).pop()).erro, /já iniciada/);
});
