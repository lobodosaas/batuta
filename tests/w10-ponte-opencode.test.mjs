// W10: o OpenCode 2.x como orquestrador. Ele não tem hook de pré-ferramenta, mas pede permissão antes de cada ação
// (evento `permission.asked` do servidor) e aceita `once` ou `reject`. O tradutor entrega cada pedido à MESMA ponte de
// Claude e Codex (executarPonte → política do papel) e devolve a resposta. Os eventos destes testes têm o formato medido
// no OpenCode 2.4.5.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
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

test('W10: shell vira Bash com o comando INTEIRO da chamada, não os pedaços do pedido', () => {
  const e = entradasDoPedido(pedido('c1', 'shell', ['ls', 'touch escondido.txt']).data, { nome: 'shell', input: { command: 'ls && touch escondido.txt', workdir: CWD } }, { cwd: CWD });
  assert.deepEqual(e, [{ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'ls && touch escondido.txt' }, cwd: CWD }]);
});

test('W10: shell sem a chamada conhecida é negado (a pasta do comando não pode ser conferida)', () => {
  const e = entradasDoPedido(pedido('c1', 'shell', ['ls', 'touch x']).data, null, { cwd: CWD });
  assert.match(e.negar, /chamada/);
});

test('W10: shell em outra pasta é negado; na pasta da sessão passa à política', () => {
  const fora = entradasDoPedido(pedido('c1', 'shell', ['touch a.js']).data, { nome: 'shell', input: { command: 'touch a.js', workdir: `${CWD}/.agy-sdlc/wt/x/dev-1` } }, { cwd: CWD });
  assert.match(fora.negar, /pasta/);
  const relativa = entradasDoPedido(pedido('c1', 'shell', ['ls']).data, { nome: 'shell', input: { command: 'ls', workdir: 'sub' } }, { cwd: CWD });
  assert.match(relativa.negar, /pasta/);
  const mesma = entradasDoPedido(pedido('c1', 'shell', ['ls']).data, { nome: 'shell', input: { command: 'ls', workdir: `${CWD}/` } }, { cwd: CWD });
  assert.equal(mesma[0].tool_input.command, 'ls');
  const sem = entradasDoPedido(pedido('c1', 'shell', ['ls']).data, { nome: 'shell', input: { command: 'ls' } }, { cwd: CWD });
  assert.equal(sem[0].tool_name, 'Bash');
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

test('W10: comando que alcança o servidor do próprio OpenCode é negado (ele responderia aos próprios pedidos)', () => {
  const sh = (command, o = {}) => entradasDoPedido(pedido('c1', 'shell', [command]).data, { nome: 'shell', input: { command, workdir: CWD } }, { cwd: CWD, porta: 45753, ...o });
  for (const c of [
    'curl -u opencode:$OPENCODE_SERVER_PASSWORD http://127.0.0.1:45753/api/session/ses_1 -X PATCH -d x',
    'echo $OPENCODE_PASSWORD',
    'curl localhost:45753/api/permission/saved',
    'curl http://127.0.0.1:9/api/session/ses_1/permission/per_1/reply',
    'cat /proc/self/environ',
    'cat /proc/1234/environ',
    'printenv',
    'env',
    'env | grep OPEN',
    'node -e "console.log(process.env)"',
    'wget -qO- 127.0.0.1:45753',
    // Aspas, barra invertida e curinga não escondem o caminho do filtro.
    "cat /proc/$PPID/env''iron",
    'c\\at /pr\\oc/1/cmdline',
    'cat /pr?c/self/cmdline',
    'cat /p*/1/cmdline',
    'cd / && cat proc/1/cmdline',
    'cat "/proc"/1/cmdline',
    'python3 -c "print(open(\'/proc/1/cmdline\').read())"',
  ]) assert.match(sh(c).negar || '', /servidor do OpenCode/, c);
  assert.equal(sh('ls /usr/lib/*.so')[0].tool_name, 'Bash', 'curinga fora do primeiro pedaço do caminho');
  assert.equal(sh('node scripts/processa.mjs docs/proc/nota.txt')[0].tool_name, 'Bash', 'proc no meio de um caminho do projeto');
  assert.equal(sh('git status --short')[0].tool_name, 'Bash');
  assert.equal(sh('env FOO=1 npm test')[0].tool_name, 'Bash', 'env com atribuição e comando não lista o ambiente');
  assert.equal(sh('ls docs/45753.txt', { porta: null })[0].tool_name, 'Bash');
});

test('W10: leitura, busca e fetch que alcançam o processo ou o servidor do OpenCode são negados', () => {
  const nega2 = (acao, nome, input, recursos = []) => entradasDoPedido(pedido('c1', acao, recursos).data, { nome, input }, { cwd: CWD, porta: 45753 }).negar || '';
  assert.match(nega2('read', 'read', { path: '/proc/self/environ' }, ['/proc/self/environ']), /servidor do OpenCode/);
  assert.match(nega2('read', 'read', { path: '/proc/1234/environ' }, ['/proc/1234/environ']), /servidor do OpenCode/);
  assert.match(nega2('grep', 'grep', { pattern: 'OPENCODE', path: '/proc' }), /servidor do OpenCode/);
  assert.match(nega2('glob', 'glob', { pattern: '*/environ', path: '/proc/' }), /servidor do OpenCode/);
  assert.match(nega2('list', 'list', { path: '/proc/1234' }), /servidor do OpenCode/);
  assert.match(entradasDoPedido(pedido('c1', 'read', ['/proc/1/environ']).data, null, { cwd: CWD }).negar, /servidor do OpenCode/, 'sem a chamada, pelo arquivo declarado');
  assert.match(nega2('webfetch', 'webfetch', { url: 'http://127.0.0.1:45753/api/session' }), /servidor do OpenCode/);
  assert.match(nega2('webfetch', 'webfetch', { url: 'http://localhost:45753/' }), /servidor do OpenCode/);
  assert.match(nega2('webfetch', 'webfetch', { url: 'http://[::1]:45753/x' }), /servidor do OpenCode/);
  assert.match(nega2('webfetch', 'webfetch', { url: 'http://exemplo.test/api/permission/saved' }), /servidor do OpenCode/);
  const ok = entradasDoPedido(pedido('c1', 'webfetch', ['https://exemplo.test/doc']).data, { nome: 'webfetch', input: { url: 'https://exemplo.test/doc' } }, { cwd: CWD, porta: 45753 });
  assert.equal(ok[0].tool_name, 'WebFetch');
});

test('W10: permissão liberada por fora da ponte é violação; a que a ponte liberou e as recusas não são', () => {
  const t = criarTradutor({ sessao: SES, cwd: CWD, arqPonte: '/x/ponte.json', executar: permite });
  for (const e of chamada('c1', 'shell', { command: 'ls', workdir: CWD })) t.evento(e);
  assert.equal(t.evento(pedido('c1', 'shell', ['ls'])).corpo.decision, 'once');
  assert.equal(t.evento({ type: 'permission.replied', data: { sessionID: SES, requestID: 'per_c1', reply: 'once' } }), null, 'a resposta da própria ponte');
  assert.match(t.evento({ type: 'permission.replied', data: { sessionID: SES, requestID: 'per_c1', reply: 'once' } }).violacao, /por fora/, 'a mesma resposta vale uma vez só');
  assert.match(t.evento({ type: 'permission.replied', data: { sessionID: SES, requestID: 'per_x', reply: 'once' } }).violacao, /por fora/);
  assert.match(t.evento({ type: 'permission.replied', data: { sessionID: SES, requestID: 'per_y', reply: 'always' } }).violacao, /por fora/);
  assert.equal(t.evento({ type: 'permission.replied', data: { sessionID: SES, requestID: 'per_z', reply: 'reject' } }), null, 'recusar na tela não libera nada');
  // Negação feita pela ponte, sem passar pela política, é avisada a quem chamou (o registro do Estúdio).
  const avisos = [];
  const p = criarTradutor({ sessao: SES, cwd: CWD, arqPonte: '/x/ponte.json', executar: permite, aoNegar: (x) => avisos.push(x) });
  for (const e of chamada('c9', 'shell', { command: 'cat /proc/1/cmdline', workdir: CWD })) p.evento(e);
  assert.equal(p.evento(pedido('c9', 'shell', ['cat /proc/1/cmdline'])).corpo.decision, 'reject');
  assert.deepEqual(avisos.map((x) => [x.ferramenta, x.alvo]), [['shell', 'cat /proc/1/cmdline']]);
  assert.match(avisos[0].motivo, /servidor do OpenCode/);
  // Pedido que a ponte negou e alguém liberou por fora.
  const n = criarTradutor({ sessao: SES, cwd: CWD, arqPonte: '/x/ponte.json', executar: nega('não') });
  for (const e of chamada('c2', 'shell', { command: 'touch x', workdir: CWD })) n.evento(e);
  assert.equal(n.evento(pedido('c2', 'shell', ['touch x'])).corpo.decision, 'reject');
  assert.match(n.evento({ type: 'permission.replied', data: { sessionID: SES, requestID: 'per_c2', reply: 'once' } }).violacao, /por fora/);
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
