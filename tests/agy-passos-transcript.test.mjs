// O agy em TUI grava o resultado de toda ferramenta como GENERIC, sem nome nem comando. O hub guardava só isso, e o tester que
// rodou a suíte (medido na demanda c1-somar do projeto de teste) era recusado com "e2e sem execução".
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventosDoTranscript } from '../plugin/hub/lib/worker-tui.mjs';
import { eEvidenciaDeExecucao } from '../plugin/hub/lib/evidencia-e2e.mjs';

const j = (v) => JSON.stringify(v);
const chama = (...tool_calls) => ({ type: 'PLANNER_RESPONSE', status: 'DONE', tool_calls });
const cmd = (c) => ({ name: 'run_command', args: { CommandLine: j(c), WaitMsBeforeAsync: '5000' } });
const ler = (p) => ({ name: 'read_file', args: { Path: j(p) } });
const mcp = (servidor, ferramenta) => ({ name: 'call_mcp_tool', args: { Arguments: '{}', ServerName: j(servidor), ToolName: j(ferramenta) } });
const saiu = (n = 0) => ({ type: 'GENERIC', status: 'DONE', exit_code: n, content: `Created At: x\nCompleted At: y\nCommand exited with code ${n}.\n\nCommand output:\nok` });
const leu = { type: 'GENERIC', status: 'DONE', content: 'Created At: x\nCompleted At: y\nShowing lines 1-2 of 2\n1: a' };
const execucoes = (passos, op) => eventosDoTranscript(passos).filter((e) => eEvidenciaDeExecucao(e, op)).length;

test('resultado GENERIC ganha o nome e o comando da chamada, na ordem', () => {
  const ev = eventosDoTranscript([
    { type: 'USER_INPUT', content: 'tarefa' },
    chama(ler('/p/README.md'), cmd('node --test "tests/aceite/**/*.test.mjs"'), cmd('node --test')),
    leu, saiu(), saiu(1),
  ]).filter((e) => e.ferramenta !== 'PLANNER_RESPONSE');
  assert.deepEqual(ev.map((e) => [e.ferramenta, e.titulo]), [
    ['read_file', '/p/README.md'],
    ['run_command', 'node --test "tests/aceite/**/*.test.mjs"'],
    ['run_command', 'node --test'],
  ]);
});

test('o tester que rodou a suíte tem evidência de execução; o que só leu e entregou não tem', () => {
  const rodou = [chama(ler('/p/SPEC.md'), cmd('node --test')), leu, saiu(), chama(mcp('batuta_28c7fec8', 'entregar_resultado')), { type: 'GENERIC', status: 'DONE', content: 'recebido (entrega 1). Pode encerrar.' }];
  assert.equal(execucoes(rodou, { semApp: true }), 1);
  assert.equal(execucoes(rodou), 1);
  const soLeu = [chama(ler('/p/SPEC.md'), cmd('cat README.md')), leu, saiu(), chama(mcp('batuta', 'entregar_resultado')), { type: 'GENERIC', status: 'DONE', content: 'recebido (entrega 1). Pode encerrar.' }];
  assert.equal(execucoes(soLeu, { semApp: true }), 0);
});

test('ferramenta do playwright conta; chamada que falhou não conta e mantém o erro no título', () => {
  assert.equal(execucoes([chama(mcp('playwright_0a1b2c3d', 'browser_navigate')), { type: 'GENERIC', status: 'DONE', content: 'Page URL' }]), 1);
  const [, falha] = eventosDoTranscript([chama(cmd('node --test')), { type: 'GENERIC', status: 'ERROR', error: 'permission denied' }]);
  assert.deepEqual([falha.ferramenta, falha.titulo, falha.status], ['run_command', 'permission denied', 'failed']);
  assert.equal(eEvidenciaDeExecucao(falha, { semApp: true }), false);
});

test('chamada lida num lote e resultado no seguinte: o casamento não se perde nem repete evento', () => {
  const passos = [chama(ler('/p/a'), cmd('node --test')), leu, saiu()];
  const ev = eventosDoTranscript(passos, 2);
  assert.equal(ev.length, 1);
  assert.deepEqual([ev[0].ferramenta, ev[0].titulo], ['run_command', 'node --test']);
});

test('comando sem código de saída não vira evidência pelo resultado de outra ferramenta', () => {
  const passos = [chama(cmd('node --test'), ler('/p/a')), leu];
  assert.equal(execucoes(passos, { semApp: true }), 0);
  assert.equal(eventosDoTranscript(passos).at(-1).ferramenta, 'read_file');
});

test('senha da conta de teste (segredo conhecido da sessão) não fica no evento', () => {
  const senha = 'flor-de-maio-9';
  const [, e] = eventosDoTranscript([chama(cmd(`node login.mjs --senha ${senha}`)), saiu()], 0, [senha]);
  assert.ok(e.titulo.startsWith('node login.mjs'));
  assert.ok(!e.titulo.includes(senha));
});

test('segredo no comando sai mascarado; sem tool_calls o evento fica como antes', () => {
  const segredo = `ghp_${'a1B2'.repeat(9)}`;
  const [, e] = eventosDoTranscript([chama(cmd(`curl -H "Authorization: Bearer ${segredo}" x`)), saiu()]);
  assert.ok(!e.titulo.includes(segredo));
  const [antigo] = eventosDoTranscript([saiu()]);
  assert.deepEqual([antigo.ferramenta, antigo.titulo], ['GENERIC', 'Command exited with code 0.']);
});
