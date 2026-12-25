// R2 (etapa 6): cota do orquestrador. O hub só decide e avisa (despertar na hora de volta + alerta ao dono); a troca para o
// harness reserva é do Estúdio (W9), que lê a decisão.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MARCA_COTA, decidirCotaOrquestrador, registrarCotaOrquestrador } from '../plugin/hub/lib/cota-orquestrador.mjs';
import { ALERTAS, listarAlertas } from '../plugin/hub/lib/alertas.mjs';
import { listar } from '../plugin/hub/lib/despertador.mjs';

const AGORA = Date.parse('2026-12-16T12:00:00.000Z');
const repoTemp = () => {
  const repo = mkdtempSync(join(tmpdir(), 'agy-cota-'));
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: repo, windowsHide: true });
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  return repo;
};

test('R2: sem reserva, espera o reset: despertar na hora de volta e alerta do dono', () => {
  const d = decidirCotaOrquestrador({ team: {}, resetMs: 2 * 3600000, agora: AGORA });
  assert.equal(d.acao, 'esperar');
  assert.equal(d.harness, 'claude');
  assert.equal(d.voltaEm, new Date(AGORA + 2 * 3600000).toISOString());
  assert.equal(d.despertar.em, d.voltaEm);
  assert.ok(d.despertar.nota.startsWith(MARCA_COTA));
  assert.equal(d.alerta.tipo, 'cota_orquestrador');
  assert.match(d.alerta.texto, /Claude Code/);
  assert.match(d.alerta.texto, /sem harness reserva/);
});

test('R2: com reserva que serve (outro harness, pela ponte): troca, e ainda agenda a volta ao principal', () => {
  const team = { orquestrador: { harness: 'claude', reserva: { harness: 'codex', modelo: 'gpt-6-luna' } } };
  const d = decidirCotaOrquestrador({ team, resetMs: 3600000, agora: AGORA });
  assert.equal(d.acao, 'reserva');
  assert.deepEqual(d.reserva, { harness: 'codex', modelo: 'gpt-6-luna' });
  assert.equal(d.despertar, null);
  assert.match(d.alerta.texto, /Codex/);
  assert.match(d.alerta.texto, /Estúdio/);
});

test('R2: reserva igual ao principal ou que não serve não troca: espera', () => {
  for (const reserva of [{ harness: 'claude' }, { harness: 'xpto' }]) {
    const d = decidirCotaOrquestrador({ team: { orquestrador: { harness: 'claude', reserva } }, resetMs: 600000, agora: AGORA });
    assert.equal(d.acao, 'esperar', JSON.stringify(reserva));
  }
  // já estava na reserva e a cota dela também acabou: não volta para o principal por conta própria.
  const d = decidirCotaOrquestrador({ team: { orquestrador: { harness: 'claude', reserva: { harness: 'codex' } } }, harness: 'codex', resetMs: 600000, agora: AGORA });
  assert.equal(d.acao, 'esperar');
  assert.equal(d.harness, 'codex');
});

test('R2: reset desconhecido espera 60 min; o teto do despertador (7 dias) vale', () => {
  assert.equal(decidirCotaOrquestrador({ team: {}, agora: AGORA }).voltaEm, new Date(AGORA + 3600000).toISOString());
  assert.equal(decidirCotaOrquestrador({ team: {}, resetMs: 30 * 86400000, agora: AGORA }).voltaEm, new Date(AGORA + 7 * 86400000 - 60000).toISOString());
  assert.equal(decidirCotaOrquestrador({ team: {}, resetMs: 1000, agora: AGORA }).voltaEm, new Date(AGORA + 60000).toISOString(), 'no mínimo 1 min à frente');
});

test('R2: registrar agenda o despertar e alerta o dono uma vez; repetir a mesma cota não duplica', async () => {
  const repo = repoTemp();
  const avisos = [];
  const avisar = async (x) => { avisos.push(x); return { configurado: true, envios: [] }; };
  const d = decidirCotaOrquestrador({ team: {}, resetMs: 3600000, agora: AGORA });
  const r1 = await registrarCotaOrquestrador(repo, d, { agora: AGORA, avisar });
  assert.ok(r1.despertador);
  assert.equal(r1.alerta.ok, true);
  const l = listar(repo);
  assert.equal(l.length, 1);
  assert.equal(l[0].em, d.voltaEm);
  assert.ok(l[0].nota.startsWith(MARCA_COTA));
  const a = listarAlertas(repo);
  assert.equal(a.length, 1);
  assert.equal(a[0].codigo, 'cota_orquestrador');
  assert.equal(a[0].agente, 'orquestrador');
  assert.equal(avisos.length, 1);
  assert.equal(avisos[0].gravidade, ALERTAS.cota_orquestrador.nivel);
  // o Estúdio vê a mesma mensagem de limite de novo na checagem seguinte: nada novo.
  const r2 = await registrarCotaOrquestrador(repo, d, { agora: AGORA + 5000, avisar });
  assert.equal(r2.repetido, true);
  assert.equal(listar(repo).length, 1);
  assert.equal(listarAlertas(repo).length, 1);
});

test('D9: quando a própria reserva bate a cota, o alerta não manda configurar reserva', () => {
  const team = { orquestrador: { motor: 'claude', reserva: { harness: 'codex' } } };
  const d = decidirCotaOrquestrador({ team, harness: 'codex', resetMs: 600000, agora: AGORA });
  assert.equal(d.acao, 'esperar');
  assert.equal(d.harness, 'codex');
  assert.match(d.alerta.texto, /reserva/i);
  assert.match(d.alerta.texto, /Codex/);
  assert.match(d.alerta.texto, /também acabou/i);
  assert.doesNotMatch(d.alerta.texto, /configure uma reserva/i);
  assert.ok(d.despertar);
});

test('R2: o alerta cota_orquestrador existe, é do orquestrador para o dono e diz o que fazer', () => {
  assert.ok(ALERTAS.cota_orquestrador);
  assert.notEqual(ALERTAS.cota_orquestrador.nivel, 'info');
  assert.match(ALERTAS.cota_orquestrador.acao, /despertador|despertar/i);
});
