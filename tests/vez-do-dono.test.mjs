// "Aguardando você" acendia com a caixa vazia: bastava o orquestrador ficar quieto.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pedidoNaConversa, pedidoNoFim } from '../plugin/estudio/orq-api-erro.mjs';

const fala = (type, texto) => JSON.stringify({ type, message: { content: [{ type: 'text', text: texto }] } });
const ferramenta = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash' }] } });

test('pedidoNoFim: pergunta ou decisão pedida no fim da fala conta; relato, não', () => {
  assert.equal(pedidoNoFim(fala('assistant', 'd7 entregue em dev. Suíte verde.')), false);
  assert.equal(pedidoNoFim(fala('assistant', 'Fundação parada. Qual opção você quer?')), true);
  assert.equal(pedidoNoFim(fala('assistant', '**Decida como seguir:** O1 ou O2.')), true);
  assert.equal(pedidoNoFim(`${fala('assistant', 'Qual opção?')}\n${fala('user', 'O1')}`), false, 'o dono já respondeu');
  assert.equal(pedidoNoFim(`${fala('assistant', 'Qual opção?')}\n${ferramenta}\n{"type":"system"}`), true, 'passo sem texto não apaga a pergunta');
  assert.equal(pedidoNoFim(fala('assistant', `Por que isso? Explico.${'x'.repeat(2000)}`)), false, 'pergunta no meio de um texto longo não é pedido');
  assert.equal(pedidoNoFim(''), null);
});

test('pedidoNaConversa: relê quando a conversa muda; sem arquivo não afirma nada', () => {
  const arq = join(mkdtempSync(join(tmpdir(), 'agy-vez-')), 'c.jsonl');
  writeFileSync(arq, `${fala('assistant', 'Pronto.')}\n`);
  assert.equal(pedidoNaConversa(arq), false);
  writeFileSync(arq, `${fala('assistant', 'Pronto.')}\n${fala('assistant', 'Posso seguir?')}\n`);
  assert.equal(pedidoNaConversa(arq), true);
  assert.equal(pedidoNaConversa(null), null);
  assert.equal(pedidoNaConversa('/nao/existe'), null);
});

test('Estúdio: sem nada em aberto e sem pedido, o orquestrador está livre e o botão não aparece', () => {
  const s = readFileSync(join(import.meta.dirname, '..', 'plugin', 'estudio', 'server.mjs'), 'utf8');
  assert.match(s, /return pediu === false \? \{ vez: 'livre' \}/);
  assert.match(readFileSync(join(import.meta.dirname, '..', 'plugin', 'estudio', 'public', 'estudio.js'), 'utf8'), /b\.hidden = v\?\.vez !== 'voce'/);
});
