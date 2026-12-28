// A conexão ao vivo da tela volta depois que o Estúdio reinicia.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const fonteJs = readFileSync(new URL('../plugin/estudio/public/estudio.js', import.meta.url), 'utf8');
const trecho = fonteJs.slice(fonteJs.indexOf('  let deNovo = null;'), fonteJs.indexOf('    fonte.onmessage = (m) => {'));

function tela() {
  const abertas = []; const timers = [];
  class EventSource { constructor(url) { this.url = url; this.readyState = 0; abertas.push(this); } close() { this.readyState = 2; } }
  const no = {}; const relogio = { setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; }, clearTimeout: (id) => { if (id) timers[id - 1] = null; } };
  const reconectar = new Function('EventSource', 'setTimeout', 'clearTimeout', '$', 't', `let fonte = null, conexao = ''; const token = 'x', estado = { slug: 'a' };\n${trecho}\n  }\n  return reconectar;`)(EventSource, relogio.setTimeout, relogio.clearTimeout, () => no, (x) => x);
  reconectar();
  return { abertas, pendentes: () => timers.filter(Boolean), no };
}

test('erro que encerra a conexão (503 do portal): tenta de novo sozinha, uma tentativa por vez', () => {
  const { abertas, pendentes } = tela();
  abertas[0].readyState = 2; abertas[0].onerror(); abertas[0].onerror();
  assert.equal(pendentes().length, 1); assert.equal(pendentes()[0].ms, 3000);
  pendentes()[0].f(); assert.equal(abertas.length, 2); assert.equal(abertas[1].url, abertas[0].url); assert.equal(pendentes().length, 0);
});

test('queda de rede: o próprio navegador reconecta, sem conexão duplicada', () => {
  const { abertas, pendentes, no } = tela();
  abertas[0].readyState = 0; abertas[0].onerror();
  assert.equal(pendentes().length, 0); assert.equal(no.textContent, 'conexao.reconectando');
});
