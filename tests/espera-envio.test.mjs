import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { esperarTerminal } from '../plugin/estudio/espera-envio.mjs';
import { ultimoTurnoDaPonte } from '../plugin/estudio/turno-ponte.mjs';

/** Relógio de mentira: devolve quantos segundos a espera levou. */
async function levou(o) {
  let t = 0;
  await esperarTerminal({ vivo: () => true, pronto: () => true, porArquivo: () => false, agora: () => t, dormir: async (ms) => { t += ms; }, ...o, tamanho: () => o.tamanho(t) });
  return t / 1000;
}
const animada = (t) => t; // a saída cresce sempre
const parada = () => 10;

test('OpenCode: a mensagem vai por arquivo e não espera a tela, que nunca fica quieta', async () => {
  assert.ok(await levou({ tamanho: animada, porArquivo: () => true, novo: true, soClaude: true }) < 1);
  let abriu = false; let n = 0;
  assert.ok(await levou({ tamanho: animada, porArquivo: () => true, novo: true, vivo: () => { n += 1; abriu = n > 5; return abriu; } }) < 4, 'espera só o processo abrir');
});

test('os outros esperam a tela quieta e pronta, com prazo; terminal fechado encerra a espera', async () => {
  assert.ok(await levou({ tamanho: parada, novo: true, soClaude: true }) > 3);
  assert.ok(await levou({ tamanho: parada }) < 2);
  assert.ok(await levou({ tamanho: animada, novo: true }) >= 90, 'tela que não para: vale o prazo');
  assert.ok(await levou({ tamanho: parada, soClaude: true, pronto: () => false }) >= 60);
  assert.ok(await levou({ tamanho: animada, soClaude: true, vivo: () => false }) < 1);
});

test('turno do OpenCode: vale o registro da ponte, não o que sobrou na tela', () => {
  const arq = join(mkdtempSync(join(tmpdir(), 'turno-')), 'ponte.jsonl');
  const gravar = (...evs) => writeFileSync(arq, evs.map((e) => `${JSON.stringify(e)}\n`).join(''));
  assert.equal(ultimoTurnoDaPonte(arq), null, 'sem arquivo');
  gravar({ ev: 'prompt', texto: 'a' }, { ev: 'negado' });
  assert.equal(ultimoTurnoDaPonte(arq), 'prompt');
  gravar({ ev: 'prompt', texto: 'x'.repeat(100000) }, { ev: 'fim_turno', texto: 'fiz' }, { ev: 'negado' });
  assert.equal(ultimoTurnoDaPonte(arq), 'fim_turno', 'arquivo maior que a parte lida');
});
