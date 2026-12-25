// W10: o OpenCode 2.x como orquestrador. Ele não tem hook de pré-ferramenta, mas pede permissão antes de cada ação
// (evento `permission.asked` do servidor) e aceita `once` ou `reject`. O tradutor entrega cada pedido à MESMA ponte de
// Claude e Codex (executarPonte → política do papel) e devolve a resposta. Os eventos destes testes têm o formato medido
// no OpenCode 2.4.5.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { REGRAS_DA_SESSAO, criarTradutor, entradasDoPedido, respostaDaPonte } from '../plugin/hub/lib/ponte-opencode.mjs';

const CWD = '/p/repo';
const SES = 'ses_1';
const chamada = (id, nome, input) => [
  { type: 'session.tool.input.started', data: { sessionID: SES, id, name: nome } },
  { type: 'session.tool.called', data: { sessionID: SES, id, input, executed: false } },
];
const pedido = (id, action, resources, extra = {}) => ({ type: 'permission.asked', data: { id: `per_${id}`, sessionID: SES, action, resources, source: { type: 'tool', id }, ...extra } });
const permite = () => ({ codigo: 0, saida: JSON.stringify({ hookSpecificOutput: { permissionDecision: 'allow' } }), erro: '' });
const nega = (motivo) => () => ({ codigo: 0, saida: JSON.stringify({ hookSpecificOutput: { permissionDecision: 'deny', permissionDecisionReason: motivo } }), erro: '' });

test('W10: a sessão pede permissão para tudo', () => {
  assert.deepEqual(REGRAS_DA_SESSAO, [{ action: '*', resource: '*', effect: 'ask' }]);
});

test('W10: shell vira Bash com o comando INTEIRO da chamada, não os pedaços do pedido', () => {
  const e = entradasDoPedido(pedido('c1', 'shell', ['ls', 'touch escondido.txt']).data, { nome: 'shell', input: { command: 'ls && touch escondido.txt', workdir: CWD } }, { cwd: CWD });
  assert.deepEqual(e, [{ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'ls && touch escondido.txt' }, cwd: CWD }]);
});

test('W10: shell sem a chamada conhecida junta os pedaços (nada passa sem ser lido)', () => {
  const e = entradasDoPedido(pedido('c1', 'shell', ['ls', 'touch x']).data, null, { cwd: CWD });
  assert.equal(e[0].tool_input.command, 'ls && touch x');
});

test('W10: escrita vira Write com caminho e conteúdo; edição sem conteúdo leva os arquivos do pedido', () => {
  const w = entradasDoPedido(pedido('c2', 'edit', ['criado.txt']).data, { nome: 'write', input: { path: `${CWD}/criado.txt`, content: 'ola' } }, { cwd: CWD });
  assert.deepEqual(w, [{ hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: `${CWD}/criado.txt`, content: 'ola' }, cwd: CWD }]);
  const p = entradasDoPedido(pedido('c3', 'edit', ['a.js', 'docs/b.md'], { metadata: { files: [{ file: 'a.js' }, { file: 'docs/b.md' }] } }).data, { nome: 'patch', input: { patch: '...' } }, { cwd: CWD });
  assert.deepEqual(p.map((x) => [x.tool_name, x.tool_input.file_path]), [['Edit', `${CWD}/a.js`], ['Edit', `${CWD}/docs/b.md`]]);
});

test('W10: leitura e busca usam o caminho do pedido', () => {
  const r = entradasDoPedido(pedido('c4', 'read', ['leia.txt']).data, { nome: 'read', input: { path: `${CWD}/leia.txt` } }, { cwd: CWD });
  assert.deepEqual(r[0], { hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: `${CWD}/leia.txt` }, cwd: CWD });
  const g = entradasDoPedido(pedido('c5', 'grep', ['src']).data, { nome: 'grep', input: { pattern: 'x', path: 'src' } }, { cwd: CWD });
  assert.deepEqual([g[0].tool_name, g[0].tool_input.path], ['Grep', `${CWD}/src`]);
});

test('W10: ferramenta MCP leva o nome no formato da política; servidor desconhecido não ganha nome de MCP', () => {
  const m = entradasDoPedido(pedido('c6', 'batuta_entregar_resultado', ['*']).data, { nome: 'execute', input: { code: 'tools.batuta.entregar_resultado({})' } }, { cwd: CWD, mcps: ['batuta', 'navegador'] });
  assert.equal(m[0].tool_name, 'mcp__batuta__entregar_resultado');
  const d = entradasDoPedido(pedido('c7', 'kaneo_whoami', ['*']).data, null, { cwd: CWD, mcps: ['batuta'] });
  assert.equal(d[0].tool_name, 'kaneo_whoami', 'vai como está: a política nega o que não reconhece');
});

test('W10: subagente é negado sem consultar a política (o orquestrador delega pelo hub)', () => {
  const e = entradasDoPedido(pedido('c8', 'subagent', ['general']).data, null, { cwd: CWD });
  assert.match(e.negar, /subagente/);
});

test('W10: a resposta nunca é `always`; só `allow` explícito libera, e o motivo da negação chega ao agente', () => {
  assert.deepEqual(respostaDaPonte([permite()]), { decision: 'once' });
  const n = respostaDaPonte([permite(), nega('agy-sdlc: limite-do-papel')()]);
  assert.equal(n.decision, 'reject');
  assert.match(n.message, /limite-do-papel/);
  assert.equal(respostaDaPonte([{ codigo: 2, saida: '', erro: 'ponte indisponível' }]).decision, 'reject', 'erro da ponte nega');
  assert.equal(respostaDaPonte([{ codigo: 0, saida: '', erro: '' }]).decision, 'reject', 'saída vazia não libera');
  assert.equal(respostaDaPonte([{ codigo: 0, saida: '{lixo', erro: '' }]).decision, 'reject', 'saída ilegível não libera');
  assert.equal(respostaDaPonte([]).decision, 'reject', 'pedido sem entrada não libera');
});

test('W10: o tradutor responde só à sessão do orquestrador', () => {
  const vistos = [];
  const t = criarTradutor({ sessao: SES, cwd: CWD, arqPonte: '/x/ponte.json', executar: (txt) => { vistos.push(JSON.parse(txt)); return permite(); } });
  for (const e of chamada('c1', 'shell', { command: 'ls', workdir: CWD })) assert.equal(t.evento(e), null);
  const r = t.evento(pedido('c1', 'shell', ['ls']));
  assert.deepEqual(r, { sessionID: SES, requestID: 'per_c1', corpo: { decision: 'once' } });
  assert.equal(vistos.at(-1).tool_input.command, 'ls');
  const outra = { type: 'permission.asked', data: { id: 'per_z', sessionID: 'ses_do_dono', action: 'shell', resources: ['rm -rf /'], source: { type: 'tool', id: 'z' } } };
  assert.equal(t.evento(outra), null, 'sessão de outra pessoa não é respondida');
});

test('W10: o tradutor registra início, pedido do dono, ferramenta e fim de turno no formato da ponte', () => {
  const vistos = [];
  const t = criarTradutor({ sessao: SES, cwd: CWD, arqPonte: '/x/ponte.json', executar: (txt) => { vistos.push(JSON.parse(txt)); return permite(); } });
  t.iniciar();
  t.evento({ type: 'session.inbox.enqueued', data: { sessionID: SES, inboxID: 'msg_1', item: { type: 'user', payload: { text: 'rode a demanda' } } } });
  for (const e of chamada('c1', 'shell', { command: 'ls', workdir: CWD })) t.evento(e);
  t.evento({ type: 'session.tool.succeeded', data: { sessionID: SES, id: 'c1' } });
  t.evento({ type: 'session.text.ended', data: { sessionID: SES, text: 'pronto' } });
  t.evento({ type: 'session.execution.succeeded', data: { sessionID: SES } });
  assert.deepEqual(vistos.map((v) => v.hook_event_name), ['SessionStart', 'UserPromptSubmit', 'PostToolUse', 'Stop']);
  assert.equal(vistos[0].session_id, SES);
  assert.equal(vistos[1].prompt, 'rode a demanda');
  assert.deepEqual([vistos[2].tool_name, vistos[2].tool_input.command], ['Bash', 'ls']);
  assert.equal(vistos[3].last_assistant_message, 'pronto');
});

test('W10: ferramenta que falha chega como falha; a recusa de permissão não vira passo', () => {
  const vistos = [];
  const t = criarTradutor({ sessao: SES, cwd: CWD, arqPonte: '/x/ponte.json', executar: (txt) => { vistos.push(JSON.parse(txt)); return permite(); } });
  for (const e of chamada('c1', 'shell', { command: 'false', workdir: CWD })) t.evento(e);
  t.evento({ type: 'session.tool.failed', data: { sessionID: SES, id: 'c1', error: { type: 'tool.error', message: 'exit 1' }, executed: true } });
  assert.equal(vistos.at(-1).tool_response.is_error, true);
  const antes = vistos.length;
  for (const e of chamada('c2', 'shell', { command: 'touch x', workdir: CWD })) t.evento(e);
  t.evento({ type: 'session.tool.failed', data: { sessionID: SES, id: 'c2', error: { type: 'permission.rejected', message: 'negado' }, executed: false } });
  assert.equal(vistos.length, antes, 'a negação já foi registrada pela ponte no pedido');
});

test('W10: com a ponte real e sem ponte.json, o pedido é negado (falha fechada)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'w10-'));
  const t = criarTradutor({ sessao: SES, cwd: CWD, arqPonte: join(dir, 'nao-existe.json') });
  for (const e of chamada('c1', 'write', { path: `${CWD}/a.txt`, content: 'x' })) t.evento(e);
  const r = t.evento(pedido('c1', 'edit', ['a.txt']));
  assert.equal(r.corpo.decision, 'reject');
  assert.match(r.corpo.message, /indisponível/);
});
