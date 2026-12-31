// Painel Time do Estúdio: a seção Autonomia escolhe o modo (manual, plano, escura = fábrica escura) e retomadas_max, com a
// validação do hub (autonomia.mjs), gravando pelo caminho do painel (origem registrada, sem alerta de config fora).
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { conferirOrigem } from '../plugin/hub/lib/config-origem.mjs';
import { configAutonomia, MODOS_AUTONOMIA, validarAutonomia } from '../plugin/hub/lib/autonomia.mjs';

function repoCom(team) {
  const repo = mkdtempSync(join(tmpdir(), 'agy-time-auto-'));
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify(team));
  return repo;
}
const ler = (repo) => JSON.parse(readFileSync(join(repo, '.agy-sdlc', 'team.json'), 'utf8'));

test('Autonomia: o hub expõe os modos e a validação que o painel usa', () => {
  assert.deepEqual(MODOS_AUTONOMIA, ['manual', 'plano', 'escura']);
  assert.deepEqual(validarAutonomia({ modo: 'escura', retomadas_max: 5 }), { modo: 'escura', retomadas_max: 5 });
  assert.deepEqual(validarAutonomia({ modo: 'plano' }), { modo: 'plano' });
  assert.throws(() => validarAutonomia({ modo: 'turbo' }), /manual\|plano\|escura|modo/);
  assert.throws(() => validarAutonomia({ modo: 'escura', retomadas_max: -1 }), /retomadas/);
  assert.throws(() => validarAutonomia({ modo: 'escura', retomadas_max: 2.5 }), /retomadas/);
});

test('Autonomia: configTime traz o modo, as retomadas efetivas e os modos aceitos', async () => {
  const { configTime } = await import('../plugin/estudio/server.mjs');
  assert.deepEqual(configTime(repoCom({ motores: { padrao: 'agy' } })).autonomia, { modo: 'plano', retomadas_max: 0, externos: false, livre: false, modos: ['manual', 'plano', 'escura'] });
  assert.equal(configTime(repoCom({ autonomia: 'escura' })).autonomia.retomadas_max, 3);
});

test('Autonomia: salvarTime grava modo e retomadas no objeto, preserva externos e registra a origem do painel', async () => {
  const { salvarTime } = await import('../plugin/estudio/server.mjs');
  const repo = repoCom({ motores: { padrao: 'agy' }, autonomia: { modo: 'plano', externos: true } });
  salvarTime(repo, { autonomia: { modo: 'escura', retomadas_max: 4 } });
  const t = ler(repo);
  assert.deepEqual(t.autonomia, { modo: 'escura', externos: true, retomadas_max: 4 });
  assert.deepEqual(configAutonomia(t), { modo: 'escura', retomadas_max: 4, externos: true });
  assert.equal(conferirOrigem(repo), null, 'veio do painel: sem alerta de config fora');
  assert.equal(existsSync(join(repo, '.agy-sdlc', 'alertas.jsonl')), false);
  // Só o modo: a retomada explícita que já existia fica; texto antigo ("manual") vira objeto.
  salvarTime(repo, { autonomia: { modo: 'manual' } });
  assert.deepEqual(ler(repo).autonomia, { modo: 'manual', externos: true, retomadas_max: 4 });
  const r2 = repoCom({ autonomia: 'escura' });
  salvarTime(r2, { autonomia: { modo: 'plano' } });
  assert.deepEqual(ler(r2).autonomia, { modo: 'plano' }, 'sem retomadas explícitas, o plano não liga retomada automática');
});

test('Autonomia: salvarTime recusa modo desconhecido e retomadas inválidas sem gravar nada', async () => {
  const { salvarTime } = await import('../plugin/estudio/server.mjs');
  const repo = repoCom({ autonomia: 'plano' });
  const antes = readFileSync(join(repo, '.agy-sdlc', 'team.json'), 'utf8');
  assert.throws(() => salvarTime(repo, { autonomia: { modo: 'turbo' } }));
  assert.throws(() => salvarTime(repo, { autonomia: { modo: 'escura', retomadas_max: 99 } }), /retomadas/);
  assert.throws(() => salvarTime(repo, { porPapel: { dev: { motor: 'agy', modelo: '', esforco: null } }, autonomia: 'escura' }));
  assert.equal(readFileSync(join(repo, '.agy-sdlc', 'team.json'), 'utf8'), antes);
});

test('Autonomia: dentro da sessão do orquestrador o painel não troca o modo (chave do dono)', async () => {
  const { salvarTime } = await import('../plugin/estudio/server.mjs');
  const repo = repoCom({ autonomia: 'plano' });
  process.env.AGY_SDLC_ORQ = '1';
  try { assert.throws(() => salvarTime(repo, { autonomia: { modo: 'escura' } }), /dono/); } finally { delete process.env.AGY_SDLC_ORQ; }
  assert.equal(ler(repo).autonomia, 'plano');
});

test('Autonomia: CLI `autonomia --modo` troca só o modo, mantém retomadas e externos e registra a origem', async () => {
  const { gravarModoAutonomia } = await import('../plugin/hub/lib/autonomia.mjs');
  const { timeDoPainel } = await import('../plugin/hub/lib/config-origem.mjs');
  const team = { motores: { padrao: 'agy' }, autonomia: { modo: 'plano', retomadas_max: 4, externos: true } };
  const repo = repoCom(team);
  gravarModoAutonomia(repo, 'escura', ler(repo));
  assert.deepEqual(ler(repo).autonomia, { modo: 'escura', retomadas_max: 4, externos: true });
  assert.equal(timeDoPainel(repo), true);
  const repo2 = repoCom({ motores: { padrao: 'agy' }, autonomia: 'plano' });
  gravarModoAutonomia(repo2, 'escura', ler(repo2));
  assert.equal(ler(repo2).autonomia, 'escura');
});
