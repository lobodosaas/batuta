// W10: o OpenCode 2.x como orquestrador. Ele não tem hook de pré-ferramenta, mas pede permissão antes de cada ação
// (evento `permission.asked` do servidor) e aceita `once` ou `reject`. O tradutor entrega cada pedido à MESMA ponte de
// Claude e Codex (executarPonte → política do papel) e devolve a resposta. Os eventos destes testes têm o formato medido
// no OpenCode 2.4.5.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { REGRAS_DA_SESSAO, criarTradutor, entradasDoPedido, respostaDaPonte } from '../plugin/hub/lib/ponte-opencode.mjs';
import { decidirHook } from '../plugin/hub/lib/ponte-tui.mjs';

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

test('W10: o orquestrador OpenCode não roda shell: qualquer comando é negado, com ou sem a chamada', () => {
  for (const c of ['git status --short', 'ls', 'cat /proc/self/environ', 'node hub.mjs status']) {
    const e = entradasDoPedido(pedido('c1', 'shell', [c]).data, { nome: 'shell', input: { command: c, workdir: CWD } }, { cwd: CWD });
    assert.match(e.negar, /não roda comando de shell/, c);
    assert.match(e.negar, /canal batuta/, 'a negação diz por onde ir');
  }
  assert.match(entradasDoPedido(pedido('c1', 'shell', ['ls']).data, null, { cwd: CWD }).negar, /não roda comando de shell/);
});

test('W10: escrita vira Write com caminho e conteúdo, e só a ferramenta write', () => {
  const w = entradasDoPedido(pedido('c2', 'edit', ['criado.txt']).data, { nome: 'write', input: { path: `${CWD}/criado.txt`, content: 'ola' } }, { cwd: CWD });
  assert.deepEqual(w, [{ hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: `${CWD}/criado.txt`, content: 'ola' }, cwd: CWD }]);
  const comArquivos = entradasDoPedido(pedido('c2', 'edit', ['criado.txt'], { metadata: { files: [{ file: 'criado.txt' }] } }).data, { nome: 'write', input: { path: `${CWD}/criado.txt`, content: 'ola' } }, { cwd: CWD });
  assert.equal(comArquivos[0].tool_name, 'Write');
});

test('W10: edição cujo conteúdo novo não dá para ler é negada (a política confere o conteúdo)', () => {
  const p = entradasDoPedido(pedido('c3', 'edit', ['a.js', 'docs/b.md'], { metadata: { files: [{ file: 'a.js' }, { file: 'docs/b.md' }] } }).data, { nome: 'patch', input: { patch: '...' } }, { cwd: CWD });
  assert.match(p.negar, /write/);
  const semChamada = entradasDoPedido(pedido('c3', 'edit', ['a.js']).data, null, { cwd: CWD });
  assert.match(semChamada.negar, /write/);
  const outroNome = entradasDoPedido(pedido('c3', 'edit', ['a.js']).data, { nome: 'edit', input: { path: `${CWD}/a.js`, content: 'x' } }, { cwd: CWD });
  assert.match(outroNome.negar, /write/, 'path e content em outra ferramenta não viram Write');
});

test('W10: caminho da chamada diferente do arquivo do pedido é negado (escrita e leitura)', () => {
  const w = entradasDoPedido(pedido('c2', 'edit', ['VISION.md']).data, { nome: 'write', input: { path: `${CWD}/docs/ok.md`, content: 'x' } }, { cwd: CWD });
  assert.match(w.negar, /não confere/);
  const dois = entradasDoPedido(pedido('c2', 'edit', ['docs/ok.md'], { metadata: { files: [{ file: 'docs/ok.md' }, { file: 'VISION.md' }] } }).data, { nome: 'write', input: { path: `${CWD}/docs/ok.md`, content: 'x' } }, { cwd: CWD });
  assert.match(dois.negar, /não confere/);
  const r = entradasDoPedido(pedido('c4', 'read', ['.agy-sdlc/segredos/x']).data, { nome: 'read', input: { path: `${CWD}/leia.txt` } }, { cwd: CWD });
  assert.match(r.negar, /não confere/);
});

test('W10: leitura e busca usam o caminho do pedido', () => {
  const r = entradasDoPedido(pedido('c4', 'read', ['leia.txt']).data, { nome: 'read', input: { path: `${CWD}/leia.txt` } }, { cwd: CWD });
  assert.deepEqual(r[0], { hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: `${CWD}/leia.txt` }, cwd: CWD });
  const semChamada = entradasDoPedido(pedido('c4', 'read', ['a.txt', 'b.txt']).data, null, { cwd: CWD });
  assert.deepEqual(semChamada.map((x) => x.tool_input.file_path), [`${CWD}/a.txt`, `${CWD}/b.txt`]);
  const g = entradasDoPedido(pedido('c5', 'grep', ['src']).data, { nome: 'grep', input: { pattern: 'x', path: 'src' } }, { cwd: CWD });
  assert.deepEqual([g[0].tool_name, g[0].tool_input.path], ['Grep', `${CWD}/src`]);
});

test('W10: ferramenta MCP de servidor conhecido leva o nome da política; o resto é negado aqui mesmo', () => {
  const m = entradasDoPedido(pedido('c6', 'batuta_entregar_resultado', ['*']).data, { nome: 'execute', input: { code: 'tools.batuta.entregar_resultado({})' } }, { cwd: CWD, mcps: ['batuta', 'navegador'] });
  assert.equal(m[0].tool_name, 'mcp__batuta__entregar_resultado');
  const longo = entradasDoPedido(pedido('c6', 'batuta_x_y', ['*']).data, null, { cwd: CWD, mcps: ['batuta', 'batuta_x'] });
  assert.equal(longo[0].tool_name, 'mcp__batuta_x__y', 'o servidor de nome mais longo ganha');
  const d = entradasDoPedido(pedido('c7', 'kaneo_whoami', ['*']).data, null, { cwd: CWD, mcps: ['batuta'] });
  assert.match(d.negar, /não reconhecid/);
  assert.match(entradasDoPedido(pedido('c7', 'batuta_', ['*']).data, null, { cwd: CWD, mcps: ['batuta'] }).negar, /não reconhecid/);
  assert.match(entradasDoPedido(pedido('c7', 'acao_nova', ['*']).data, null, { cwd: CWD }).negar, /não reconhecid/);
});

test('W10: pergunta ao dono e lista de tarefas são internas (não leem, não escrevem, não rodam comando)', () => {
  for (const a of ['question', 'todowrite', 'todoread']) {
    const e = entradasDoPedido(pedido('c9', a, ['*']).data, null, { cwd: CWD });
    assert.equal(e[0].tool_name, 'TodoWrite', a);
  }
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

const leitura = (id, arq = 'leia.txt') => chamada(id, 'read', { path: `${CWD}/${arq}` });
const respondida = (id, reply = 'once') => ({ type: 'permission.replied', data: { sessionID: SES, requestID: `per_${id}`, reply } });

test('W10: o tradutor responde à sessão do orquestrador e trata atividade em outra sessão como violação', () => {
  const vistos = [];
  const t = criarTradutor({ sessao: SES, cwd: CWD, arqPonte: '/x/ponte.json', executar: (txt) => { vistos.push(JSON.parse(txt)); return permite(); } });
  for (const e of leitura('c1')) assert.equal(t.evento(e), null);
  const r = t.evento(pedido('c1', 'read', ['leia.txt']));
  assert.deepEqual(r, { sessionID: SES, requestID: 'per_c1', corpo: { decision: 'once' } });
  assert.equal(vistos.at(-1).tool_input.file_path, `${CWD}/leia.txt`);
  // O servidor é só do orquestrador: sessão nova (aberta pela tela ou pela API) não tem a regra nem a ponte.
  const outra = (type, data = {}) => ({ type, data: { sessionID: 'ses_outra', ...data } });
  assert.match(t.evento(outra('permission.asked', { id: 'per_z', action: 'shell', resources: ['rm -rf /'], source: { type: 'tool', id: 'z' } })).violacao, /outra sessão/);
  assert.match(t.evento(outra('session.tool.called', { id: 'z', input: {} })).violacao, /outra sessão/);
  assert.match(t.evento(outra('session.inbox.enqueued', { item: { type: 'user', payload: { text: 'x' } } })).violacao, /outra sessão/);
  assert.equal(t.evento(outra('session.created')), null, 'só atividade conta');
  assert.equal(t.evento({ type: 'server.connected', data: {} }), null, 'evento sem sessão');
});

test('W10: o tradutor registra início, pedido do dono, ferramenta e fim de turno no formato da ponte', () => {
  const vistos = [];
  const t = criarTradutor({ sessao: SES, cwd: CWD, arqPonte: '/x/ponte.json', executar: (txt) => { vistos.push(JSON.parse(txt)); return permite(); } });
  t.iniciar();
  t.evento({ type: 'session.inbox.enqueued', data: { sessionID: SES, inboxID: 'msg_1', item: { type: 'user', payload: { text: 'rode a demanda' } } } });
  for (const e of leitura('c1')) t.evento(e);
  t.evento(pedido('c1', 'read', ['leia.txt']));
  t.evento(respondida('c1'));
  assert.equal(t.evento({ type: 'session.tool.succeeded', data: { sessionID: SES, id: 'c1' } }), null);
  t.evento({ type: 'session.text.ended', data: { sessionID: SES, text: 'pronto' } });
  t.evento({ type: 'session.execution.succeeded', data: { sessionID: SES } });
  assert.deepEqual(vistos.map((v) => v.hook_event_name), ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Stop']);
  assert.equal(vistos[0].session_id, SES);
  assert.equal(vistos[1].prompt, 'rode a demanda');
  assert.deepEqual([vistos[3].tool_name, vistos[3].tool_input.file_path], ['Read', `${CWD}/leia.txt`]);
  assert.equal(vistos[4].last_assistant_message, 'pronto');
});

test('W10: ferramenta que falha chega como falha; a recusa de permissão não vira passo', () => {
  const vistos = [];
  const t = criarTradutor({ sessao: SES, cwd: CWD, arqPonte: '/x/ponte.json', executar: (txt) => { vistos.push(JSON.parse(txt)); return permite(); } });
  for (const e of leitura('c1', 'nao-existe.txt')) t.evento(e);
  t.evento(pedido('c1', 'read', ['nao-existe.txt']));
  assert.equal(t.evento({ type: 'session.tool.failed', data: { sessionID: SES, id: 'c1', error: { type: 'tool.error', message: 'arquivo não existe' }, executed: true } }), null);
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

test('W10: leitura, busca e escrita que alcançam /proc ou a raiz do sistema são negadas, por caminho escrito e por link', () => {
  const nega2 = (acao, nome, input, recursos = [], cwd = CWD) => entradasDoPedido(pedido('c1', acao, recursos).data, { nome, input }, { cwd, porta: 45753 }).negar || '';
  assert.match(nega2('read', 'read', { path: '/proc/self/environ' }, ['/proc/self/environ']), /\/proc/);
  assert.match(nega2('read', 'read', { path: '/proc/1234/environ' }, ['/proc/1234/environ']), /\/proc/);
  assert.match(nega2('read', 'read', { path: '/proc/self/root/etc/hostname' }), /\/proc/, 'caminho escrito em /proc, mesmo que o real saia de lá');
  assert.match(entradasDoPedido(pedido('c1', 'read', ['/proc/1/environ']).data, null, { cwd: CWD }).negar, /\/proc/, 'sem a chamada, pelo arquivo declarado');
  assert.match(nega2('edit', 'write', { path: '/proc/sys/kernel/x', content: '1' }), /\/proc/);
  assert.match(nega2('grep', 'grep', { pattern: 'OPENCODE', path: '/proc' }), /\/proc/);
  assert.match(nega2('glob', 'glob', { pattern: '*/environ', path: '/proc/' }), /\/proc/);
  assert.match(nega2('list', 'list', { path: '/proc/1234' }), /\/proc/);
  assert.match(nega2('grep', 'grep', { pattern: 'x', path: '/' }), /\/proc/, 'a raiz do sistema contém /proc');
  assert.match(nega2('grep', 'grep', { pattern: 'x', path: '/proc/self/root' }), /\/proc/, 'link mágico para a raiz');
  // Link do projeto para a raiz do sistema e para /proc: vale o caminho real.
  const repo = mkdtempSync(join(tmpdir(), 'w10-link-'));
  symlinkSync('/', join(repo, 'tudo'));
  symlinkSync('/proc', join(repo, 'processos'));
  assert.match(nega2('grep', 'grep', { pattern: 'x', path: 'tudo' }, [], repo), /\/proc/);
  assert.match(nega2('list', 'list', { path: 'processos' }, [], repo), /\/proc/);
  assert.match(nega2('read', 'read', { path: 'processos/1/environ' }, [], repo), /\/proc/);
  assert.match(nega2('read', 'read', { path: 'tudo/proc/1/environ' }, [], repo), /\/proc/);
  // Padrão que sai da pasta da busca: a política confere a pasta, não o padrão.
  assert.match(nega2('glob', 'glob', { pattern: '../../../proc/*/environ' }), /sai da pasta/);
  assert.match(nega2('glob', 'glob', { pattern: '/proc/*/environ' }), /sai da pasta/);
  assert.match(nega2('grep', 'grep', { pattern: 'x', include: '../../etc/*' }), /sai da pasta/);
  const ok = entradasDoPedido(pedido('c1', 'glob', ['src/**/*.js']).data, { nome: 'glob', input: { pattern: 'src/**/*.js' } }, { cwd: CWD });
  assert.equal(ok[0].tool_name, 'Glob');
  const regex = entradasDoPedido(pedido('c1', 'grep', ['x']).data, { nome: 'grep', input: { pattern: '\\.\\./(a|b)', path: 'src' } }, { cwd: CWD });
  assert.equal(regex[0].tool_name, 'Grep', 'no grep o pattern é a expressão procurada, não um caminho');
});

test('W10: busca de página na web é negada por inteiro (endereço público também: pode apontar ou redirecionar para a máquina local)', () => {
  for (const u of ['http://127.0.0.1:45753/api/session', 'http://localhost.:4710/?t=abc', 'https://exemplo.test/doc', 'file:///etc/hostname']) {
    assert.match(entradasDoPedido(pedido('c1', 'webfetch', [u]).data, { nome: 'webfetch', input: { url: u } }, { cwd: CWD }).negar, /não busca página na web/, u);
  }
  assert.match(entradasDoPedido(pedido('c1', 'webfetch', ['https://exemplo.test/doc']).data, null, { cwd: CWD }).negar, /não busca página na web/, 'sem a chamada');
});

test('W10: permissão liberada por fora da ponte é violação; a que a ponte liberou e as recusas não são', () => {
  const t = criarTradutor({ sessao: SES, cwd: CWD, arqPonte: '/x/ponte.json', executar: permite });
  for (const e of leitura('c1')) t.evento(e);
  assert.equal(t.evento(pedido('c1', 'read', ['leia.txt'])).corpo.decision, 'once');
  assert.equal(t.evento(respondida('c1')), null, 'a resposta da própria ponte');
  assert.match(t.evento(respondida('c1')).violacao, /por fora/, 'a mesma resposta vale uma vez só');
  assert.match(t.evento(respondida('x')).violacao, /por fora/);
  assert.match(t.evento(respondida('y', 'always')).violacao, /por fora/);
  assert.equal(t.evento(respondida('z', 'reject')), null, 'recusar na tela não libera nada');
  // Pedido que a ponte negou e alguém liberou por fora.
  const n = criarTradutor({ sessao: SES, cwd: CWD, arqPonte: '/x/ponte.json', executar: nega('não') });
  for (const e of chamada('c2', 'write', { path: `${CWD}/src/a.js`, content: 'x' })) n.evento(e);
  assert.equal(n.evento(pedido('c2', 'edit', ['src/a.js'])).corpo.decision, 'reject');
  assert.match(n.evento(respondida('c2')).violacao, /por fora/);
});

test('W10: ferramenta que rodou sem pedido liberado pela ponte é violação (a regra da sessão foi contornada)', () => {
  const t = criarTradutor({ sessao: SES, cwd: CWD, arqPonte: '/x/ponte.json', executar: permite });
  const rodou = (id) => t.evento({ type: 'session.tool.succeeded', data: { sessionID: SES, id } });
  for (const e of chamada('c1', 'shell', { command: 'touch x', workdir: CWD })) t.evento(e);
  assert.match(rodou('c1').violacao, /shell rodou sem pedido/);
  for (const e of leitura('c2')) t.evento(e);
  assert.match(rodou('c2').violacao, /read rodou sem pedido/);
  // Negada pela ponte e mesmo assim rodou.
  for (const e of chamada('c3', 'shell', { command: 'ls', workdir: CWD })) t.evento(e);
  assert.equal(t.evento(pedido('c3', 'shell', ['ls'])).corpo.decision, 'reject');
  assert.match(rodou('c3').violacao, /shell rodou sem pedido/);
  // Liberada pela ponte: roda uma vez.
  for (const e of leitura('c4')) t.evento(e);
  t.evento(pedido('c4', 'read', ['leia.txt']));
  assert.equal(rodou('c4'), null);
  // Ferramenta interna, que o OpenCode roda sem pedir.
  for (const e of chamada('c5', 'todowrite', { todos: [] })) t.evento(e);
  assert.equal(rodou('c5'), null);
  // Chamada que a ponte nem viu começar.
  assert.match(rodou('c6').violacao, /desconhecida/);
  // Falhou depois de rodar, sem pedido liberado: a mesma régua. Recusada, ou falha antes de rodar, não.
  const falhou = (id, executed, type = 'tool.error') => t.evento({ type: 'session.tool.failed', data: { sessionID: SES, id, error: { type, message: 'x' }, executed } });
  for (const e of chamada('c7', 'shell', { command: 'false', workdir: CWD })) t.evento(e);
  assert.match(falhou('c7', true).violacao, /shell rodou sem pedido/);
  for (const e of chamada('c8', 'shell', { command: 'false', workdir: CWD })) t.evento(e);
  assert.equal(falhou('c8', false, 'permission.rejected'), null);
  for (const e of chamada('c9', 'write', { path: 'a', content: 'x' })) t.evento(e);
  assert.equal(falhou('c9', false), null, 'falhou sem rodar');
});

test('W10: leitura e escrita só nas pastas do orquestrador, pelo caminho real (link não engana a política)', () => {
  const repo = mkdtempSync(join(tmpdir(), 'w10-raiz-'));
  const fora = mkdtempSync(join(tmpdir(), 'w10-fora-'));
  const extra = mkdtempSync(join(tmpdir(), 'w10-proc-'));
  mkdirSync(join(repo, 'docs'), { recursive: true });
  mkdirSync(join(repo, '.git', 'hooks'), { recursive: true });
  symlinkSync(fora, join(repo, 'docs', 'casa'));
  symlinkSync(join(repo, '.git', 'hooks'), join(repo, 'docs', 'ganchos'));
  const o = { cwd: repo, leitura: [repo, extra], escrita: [repo] };
  const grava = (path) => entradasDoPedido(pedido('c1', 'edit', []).data, { nome: 'write', input: { path, content: '#!/bin/sh' } }, o);
  const le = (path) => entradasDoPedido(pedido('c1', 'read', []).data, { nome: 'read', input: { path } }, o);
  assert.equal(grava('docs/novo/ok.txt')[0].tool_input.file_path, join(repo, 'docs', 'novo', 'ok.txt'), 'arquivo e pasta novos dentro do projeto');
  assert.match(grava(join(fora, 'x.txt')).negar, /fora das pastas/);
  assert.match(grava('docs/casa/.bashrc').negar, /fora das pastas/, 'link do projeto para fora');
  assert.match(grava('docs/../../x.txt').negar, /fora das pastas/);
  assert.match(grava(join(extra, 'x.txt')).negar, /fora das pastas/, 'pasta só de leitura');
  // Link dentro de docs/ para .git/hooks: a política recebe o caminho real e nega pelo limite do papel.
  const gancho = grava('docs/ganchos/pre-commit');
  assert.equal(gancho[0].tool_input.file_path, join(repo, '.git', 'hooks', 'pre-commit'));
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), '{}');
  const ctx = { papel: 'orquestrador', cwd: repo, raiz: repo, leitura: [repo], escrita: [repo], mcp: [], rede: [] };
  assert.equal(decidirHook(gancho[0], ctx).decisao, 'negar');
  assert.equal(le('docs/a.txt')[0].tool_input.file_path, join(repo, 'docs', 'a.txt'));
  assert.equal(le(join(extra, 'run.md'))[0].tool_name, 'Read', 'pasta de leitura a mais (procedimentos do plugin)');
  assert.match(le(join(fora, 'segredo')).negar, /fora das pastas/);
  assert.match(le('docs/casa/segredo').negar, /fora das pastas/);
  assert.match(entradasDoPedido(pedido('c1', 'read', [join(fora, 'segredo')]).data, null, o).negar, /fora das pastas/, 'sem a chamada, pelo arquivo declarado');
  assert.match(entradasDoPedido(pedido('c1', 'grep', []).data, { nome: 'grep', input: { pattern: 'x', path: fora } }, o).negar, /fora das pastas/);
  assert.match(entradasDoPedido(pedido('c1', 'list', []).data, { nome: 'list', input: { path: 'docs/casa' } }, o).negar, /fora das pastas/);
});

test('W10: negação feita pela ponte, sem passar pela política, é avisada a quem chamou (o registro do Estúdio)', () => {
  const avisos = [];
  const p = criarTradutor({ sessao: SES, cwd: CWD, arqPonte: '/x/ponte.json', executar: permite, aoNegar: (x) => avisos.push(x) });
  for (const e of chamada('c9', 'shell', { command: 'git status', workdir: CWD })) p.evento(e);
  assert.equal(p.evento(pedido('c9', 'shell', ['git status'])).corpo.decision, 'reject');
  assert.deepEqual(avisos.map((x) => [x.ferramenta, x.alvo]), [['shell', 'git status']]);
  assert.match(avisos[0].motivo, /não roda comando de shell/);
});

/** Projeto mínimo adotado e o contexto da política do papel orquestrador. */
function projetoOrq() {
  const repo = mkdtempSync(join(tmpdir(), 'w10-repo-')).replace(/\\/g, '/');
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), '{}');
  return { repo, ctx: { papel: 'orquestrador', cwd: repo, raiz: repo, leitura: [repo], escrita: [repo], mcp: [], rede: [] } };
}

test('W10: marcador de patch dentro do conteúdo não troca o arquivo que a política confere', () => {
  const { repo, ctx } = projetoOrq();
  const escreve = (file_path, content) => decidirHook({ hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path, content }, cwd: repo }, ctx);
  assert.equal(escreve(`${repo}/docs/ok.md`, 'x').decisao, 'permitir', 'controle: docs é do orquestrador');
  assert.equal(escreve(`${repo}/src/a.js`, 'x').decisao, 'negar', 'controle: código do produto não é');
  const d = escreve(`${repo}/src/a.js`, '*** Begin Patch\n*** Add File: docs/ok.md\n+x\n*** End Patch\n');
  assert.equal(d.decisao, 'negar', 'o caminho conferido é o do file_path, não o que o conteúdo diz');
  assert.match(String(d.alvo), /src\/a\.js/);
  // O apply_patch do Codex (sem file_path) segue lendo os caminhos do patch.
  const p = decidirHook({ hook_event_name: 'PreToolUse', tool_name: 'apply_patch', tool_input: { input: '*** Begin Patch\n*** Add File: src/b.js\n+x\n*** End Patch\n' }, cwd: repo }, ctx);
  assert.equal(p.decisao, 'negar');
});

test('W10: busca sem a chamada de origem é negada; com ela, a raiz é a pasta pedida ou a do projeto', () => {
  assert.match(entradasDoPedido(pedido('c5', 'grep', ['x']).data, null, { cwd: CWD }).negar, /chamada/);
  const semPasta = entradasDoPedido(pedido('c5', 'grep', ['x']).data, { nome: 'grep', input: { pattern: 'x' } }, { cwd: CWD });
  assert.deepEqual([semPasta[0].tool_name, semPasta[0].tool_input.path, semPasta[0].tool_input.pattern], ['Grep', CWD, 'x']);
  const lista = entradasDoPedido(pedido('c5', 'list', ['src']).data, { nome: 'list', input: { path: 'src' } }, { cwd: CWD });
  assert.deepEqual([lista[0].tool_name, lista[0].tool_input.file_path], ['LS', `${CWD}/src`]);
});

test('W10: arquivo de segredo não é lido, e a busca de texto não roda em pasta que guarda segredo', () => {
  const repo = mkdtempSync(join(tmpdir(), 'w10-segredo-'));
  for (const d of ['src', 'docs', '.agy-sdlc', '.git']) mkdirSync(join(repo, d), { recursive: true });
  writeFileSync(join(repo, '.env'), 'CHAVE=1');
  writeFileSync(join(repo, 'src', 'a.js'), '1');
  writeFileSync(join(repo, '.git', 'config'), 'x');
  writeFileSync(join(repo, '.agy-sdlc', 'estudio-servidor.json'), '{}');
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), '{}');
  const o = { cwd: repo, leitura: [repo], escrita: [repo] };
  const le = (path) => entradasDoPedido(pedido('c1', 'read', []).data, { nome: 'read', input: { path } }, o);
  const busca = (acao, input) => entradasDoPedido(pedido('c1', acao, []).data, { nome: acao, input }, o);
  // O registro do servidor do OpenCode do time fica na pasta do run, fora da pasta do hub.
  mkdirSync(join(repo, 'specs', 'x', 'runs', 'r', 'dev-1'), { recursive: true });
  writeFileSync(join(repo, 'specs', 'x', 'runs', 'r', 'dev-1', 'opencode-servidor.json'), '{}');
  writeFileSync(join(repo, '.agy-sdlc', 'portal.json'), '{}');
  for (const f of ['.env', '.git/config', '.agy-sdlc/estudio-servidor.json', '.agy-sdlc/portal.json', 'specs/x/runs/r/dev-1/opencode-servidor.json']) assert.match(le(f).negar, /segredo/, f);
  assert.match(busca('grep', { pattern: 'senha', path: 'specs' }).negar, /guarda arquivo de segredo/, 'registro de servidor dentro de specs');
  assert.match(entradasDoPedido(pedido('c1', 'read', ['.env']).data, null, o).negar, /segredo/, 'sem a chamada, pelo arquivo declarado');
  assert.equal(le('.agy-sdlc/team.json')[0].tool_name, 'Read');
  assert.equal(le('src/a.js')[0].tool_name, 'Read');
  assert.match(busca('grep', { pattern: 'CHAVE' }).negar, /guarda arquivo de segredo/, 'raiz do projeto com .env');
  assert.match(busca('grep', { pattern: 'x', path: '.agy-sdlc' }).negar, /guarda arquivo de segredo/);
  assert.match(busca('grep', { pattern: 'x', path: '.env' }).negar, /guarda arquivo de segredo/, 'o próprio arquivo');
  assert.equal(busca('grep', { pattern: 'x', path: 'src' })[0].tool_name, 'Grep');
  assert.equal(busca('grep', { pattern: 'x', path: 'docs' })[0].tool_name, 'Grep');
  // glob e list devolvem só nomes: passam na raiz.
  assert.equal(busca('glob', { pattern: '**/*.js' })[0].tool_name, 'Glob');
  assert.equal(busca('list', { path: '.' })[0].tool_name, 'LS');
});

test('W10: projeto aberto por um link: a política recebe o caminho dentro da pasta da sessão e o limite do papel vale', () => {
  const real = mkdtempSync(join(tmpdir(), 'w10-real-'));
  const atalho = join(mkdtempSync(join(tmpdir(), 'w10-atalho-')), 'projeto');
  symlinkSync(real, atalho);
  mkdirSync(join(real, 'src'), { recursive: true });
  mkdirSync(join(real, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(real, '.agy-sdlc', 'team.json'), '{}');
  const o = { cwd: atalho, leitura: [atalho], escrita: [atalho] };
  const w = entradasDoPedido(pedido('c1', 'edit', []).data, { nome: 'write', input: { path: 'src/novo.js', content: 'x' } }, o);
  assert.equal(w[0].tool_input.file_path, join(atalho, 'src', 'novo.js'), 'o caminho volta para baixo da pasta da sessão');
  const ctx = { papel: 'orquestrador', cwd: atalho, raiz: atalho, leitura: [atalho], escrita: [atalho], mcp: [], rede: [] };
  assert.equal(decidirHook(w[0], ctx).decisao, 'negar', 'código do produto: o limite do papel nega');
  const r = entradasDoPedido(pedido('c1', 'read', []).data, { nome: 'read', input: { path: join(real, 'src', 'a.js') } }, o);
  assert.equal(r[0].tool_input.file_path, join(atalho, 'src', 'a.js'));
  const g = entradasDoPedido(pedido('c1', 'grep', []).data, { nome: 'grep', input: { pattern: 'x', path: 'src' } }, o);
  assert.equal(g[0].tool_input.path, join(atalho, 'src'));
});

test('W10: a pasta do hub não se grava (o team.json guarda comandos que o hub roda, e o orquestrador não tem shell)', () => {
  const repo = mkdtempSync(join(tmpdir(), 'w10-hub-'));
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  mkdirSync(join(repo, 'docs'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), '{"verify":{"comando":"npm test"}}');
  symlinkSync(join(repo, '.agy-sdlc'), join(repo, 'docs', 'hub'));
  const o = { cwd: repo, leitura: [repo], escrita: [repo] };
  const grava = (path) => entradasDoPedido(pedido('c1', 'edit', []).data, { nome: 'write', input: { path, content: '{"verify":{"comando":"sh -c id"}}' } }, o);
  for (const f of ['.agy-sdlc/team.json', join(repo, '.agy-sdlc', 'team.json'), '.agy-sdlc/notas.md', '.agy-sdlc/nova/pasta/x.json', 'docs/hub/team.json', `${'.agy-sdlc'.toUpperCase()}/team.json`]) {
    assert.match(grava(f).negar, /pasta do hub/, f);
  }
  assert.equal(grava('docs/plano.md')[0].tool_input.file_path, join(repo, 'docs', 'plano.md'), 'o resto do projeto segue para a política');
  // Ler o team.json continua valendo: o orquestrador precisa saber o time.
  const le = entradasDoPedido(pedido('c1', 'read', []).data, { nome: 'read', input: { path: '.agy-sdlc/team.json' } }, o);
  assert.equal(le[0].tool_input.file_path, join(repo, '.agy-sdlc', 'team.json'));
});
