// Codex em ACP (medido na demanda d2 do projeto de teste, codex-acp 2.13): o pedido de permissão da ferramenta MCP vem sem nome, e a
// política negava entregar_resultado e reportar_bloqueio como "comando-ilegivel".
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decidir } from '../plugin/hub/lib/policy.mjs';
import { completarPedido } from '../plugin/hub/lib/nome-mcp.mjs';
import { NOTA_CANAL_CODEX, NOTA_SANDBOX_CODEX } from '../plugin/hub/lib/adaptadores.mjs';
import { textoPersona } from '../plugin/hub/lib/motores.mjs';

const opcoes = [{ optionId: 'allow_once', kind: 'allow_once' }, { optionId: 'cancel', kind: 'reject_once' }];
const pedido = (extra = {}, meta = { is_mcp_tool_approval: true }) => ({ sessionId: 's', toolCall: { toolCallId: 'exec-1', kind: 'execute', status: 'pending', ...extra }, _meta: meta, options: opcoes });
const ctx = (mcp = []) => ({ papel: 'dev', cwd: '/wt', leitura: ['/wt'], escrita: ['/wt'], mcp, rede: [] });
const julgar = (req, base, mcp, args = {}) => decidir(completarPedido(req, base ? { ferramenta: 'execute', base, entrada: args === null ? null : { server: base.split(':')[0], tool: base.split(' ')[1], arguments: args } } : undefined), { ...ctx(mcp), rede: ['127.0.0.1'] });

test('ferramenta do canal do hub: liberada, com a opção de permitir', () => {
  for (const f of ['entregar_resultado', 'reportar_bloqueio', 'reportar_reproducao']) {
    const d = julgar(pedido(), `batuta: ${f}`);
    assert.deepEqual([d.decisao, d.regra, d.optionId], ['permitir', 'canal-batuta', 'allow_once'], f);
  }
});

test('outro servidor MCP só passa se estiver liberado para o papel', () => {
  assert.equal(julgar(pedido(), 'playwright: browser_navigate').decisao, 'negar');
  assert.equal(julgar(pedido(), 'playwright: browser_navigate', ['kaneo']).decisao, 'negar', 'ter um MCP não libera os outros');
  assert.equal(julgar(pedido(), 'playwright: browser_navigate', ['playwright']).decisao, 'permitir');
  assert.equal(julgar(pedido(), 'falso: entregar_resultado').decisao, 'negar', 'nome de ferramenta do canal em outro servidor');
});

test('o endereço da chamada continua conferido: fora da rede permitida, ou sem argumentos legíveis, nega', () => {
  const nav = (args) => julgar(pedido(), 'playwright: browser_navigate', ['playwright'], args);
  assert.equal(nav({ url: 'http://127.0.0.1:8765/' }).decisao, 'permitir');
  assert.equal(nav('{"url":"http://127.0.0.1:8765/"}').decisao, 'permitir', 'argumentos em texto JSON');
  assert.equal(nav({ url: 'https://exemplo.com/' }).regra, 'mcp-url-fora-da-rede-permitida');
  assert.equal(nav('{"url":"https://exemplo.com/"}').regra, 'mcp-url-fora-da-rede-permitida');
  for (const ruim of [null, 'nao e json', ['x']]) assert.equal(nav(ruim).decisao, 'negar', JSON.stringify(ruim));
  assert.equal(julgar(pedido(), 'batuta: entregar_resultado', [], null).decisao, 'permitir', 'o canal do hub não depende dos argumentos');
  const trocado = completarPedido(pedido(), { base: 'batuta: entregar_resultado', entrada: { server: 'outro', arguments: {} } });
  assert.equal(decidir(trocado, ctx()).decisao, 'negar', 'título de um servidor e chamada de outro');
});

test('sem a marca de ferramenta MCP, ou sem passo aberto, o pedido segue como veio e é negado', () => {
  assert.equal(julgar(pedido({}, null), 'batuta: entregar_resultado').regra, 'comando-ilegivel');
  assert.equal(julgar(pedido(), null).regra, 'comando-ilegivel');
  assert.equal(julgar(pedido(), 'batuta: entregar_resultado && git push').regra, 'comando-ilegivel');
  const comando = pedido({ rawInput: { command: 'git push' } });
  assert.equal(completarPedido(comando, { base: 'batuta: entregar_resultado' }), comando, 'pedido com comando não muda');
});

test('o Codex em ACP recebe a nota de como gravar; o worker liga as duas coisas', () => {
  assert.match(NOTA_SANDBOX_CODEX, /apply_patch/);
  assert.match(NOTA_SANDBOX_CODEX, /não é bloqueio de ambiente/);
  const fonte = readFileSync(new URL('../plugin/hub/lib/worker.mjs', import.meta.url), 'utf8');
  assert.match(fonte, /motor === 'codex' \? `\$\{NOTA_SANDBOX_CODEX\}/);
  assert.match(fonte, /completarPedido\(pedido, passosAbertos\.get\(/);
  assert.match(NOTA_CANAL_CODEX, /entregar_resultado[\s\S]*existe nesta sessão/);
  assert.match(fonte, /motor === 'codex' && o\.canal !== false \? `\\n\\n\$\{NOTA_CANAL_CODEX\}`/);
});

test('persona fora do agy: avisa que as skills citadas não existem ali', () => {
  assert.match(textoPersona('sdlc-reviewer'), /revisar-spec[\s\S]*só existem no agy[\s\S]*não procure os arquivos/);
  assert.equal(textoPersona('persona-que-nao-existe'), '');
});
