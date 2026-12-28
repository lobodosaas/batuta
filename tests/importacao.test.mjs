// Cada módulo do hub tem de carregar sozinho. Um ciclo de importação só quebra quando o módulo certo é o primeiro a entrar, e nenhum outro
// teste garante essa ordem: `rota.mjs` parou de carregar assim, com todo o resto verde.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const LIB = join(import.meta.dirname, '..', 'plugin', 'hub', 'lib');
const carregar = (f) => new Promise((resolve) => {
  execFile(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(pathToFileURL(join(LIB, f)).href)}); process.exit(0);`], { windowsHide: true, timeout: 60000 }, (e, _s, err) => resolve(e ? `${f}: ${String(err).split('\n').find((l) => /Error/.test(l)) || e.message}` : null));
});

test('todo módulo de hub/lib carrega sozinho, sem ciclo de importação', { timeout: 180000 }, async () => {
  const ENTRADAS = ['aceite-prova-thread.mjs', 'abrir-demanda.mjs']; // thread e comando: executam ao carregar, não são importados
  const fila = readdirSync(LIB).filter((f) => f.endsWith('.mjs') && !ENTRADAS.includes(f));
  assert.ok(fila.length > 50);
  const erros = [];
  await Promise.all(Array.from({ length: 4 }, async () => { while (fila.length) { const e = await carregar(fila.shift()); if (e) erros.push(e); } }));
  assert.deepEqual(erros, []);
});
