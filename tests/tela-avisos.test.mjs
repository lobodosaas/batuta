// Defeitos de tela achados no teste ponta a ponta: card vermelho por uma pergunta que o Claude Code retira sozinho, "última
// entrega" sem dizer o motor que entregou (o card mostra o motor de agora) e um item na caixa por edição do team.json.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { PASSAGEIRA_MS, criarOrqEstado, perguntaPassageira } from '../plugin/estudio/orq-estado.mjs';
import { varrerEntregas } from '../plugin/estudio/time.mjs';
import { conferirOrigem } from '../plugin/hub/lib/config-origem.mjs';
import { itensDoProjeto } from '../plugin/hub/lib/caixa.mjs';

const gravar = (arq, obj) => { mkdirSync(dirname(arq), { recursive: true }); writeFileSync(arq, JSON.stringify(obj)); };
const pasta = () => mkdtempSync(join(tmpdir(), 'agy-tela-'));

// Texto gravado na tela.ansi da c5-cubo (os espaços somem onde a TUI move o cursor).
const LSP = `LSP plugin recommendation
 LSP provides code intelligence like go-to-definition and error checking
 Plugin: typescript-lsp
 Marketplace: claude-plugins-official
 Triggered by: .mjs files
 Would you like to install this LSP plugin?
 ❯ 1. Not now
   2. Yes, install
   3. Never for this plugin
   4. Disable all LSP recommendations
 Enter to confirm · Esc to cancel`;
const PERMISSAO = 'Do you want to proceed?\n ❯ 1. Yes\n   2. No\n Esc to cancel';

function estadoCom(tela) {
  const T0 = Date.parse('2026-12-27T18:00:00Z');
  const ctx = { agora: T0, tela };
  const orq = { vivo: true, proc: null, ultimaSaida: T0, inicio: new Date(T0).toISOString(), direto: true, harness: 'claude', tela: () => ctx.tela };
  const e = criarOrqEstado({ orq, ocupado: () => false, lerReg: () => ({}), gravarReg: () => {}, relogio: () => ctx.agora });
  return { ctx, e };
}

test('sugestão de plugin LSP: o card não pede o dono, mas a mensagem automática segue barrada', () => {
  const { ctx, e } = estadoCom(LSP);
  const s = e.estado();
  assert.equal(s.precisaDoDono, false, 'some sozinha: não é atenção');
  assert.equal(s.pergunta, true, 'o Enter automático escolheria pelo dono');
  ctx.agora += PASSAGEIRA_MS + 1000;
  assert.equal(e.estado().precisaDoDono, true, 'não sumiu no prazo: aí é com o dono');
  ctx.tela = '❯ '; assert.equal(e.estado().precisaDoDono, false);
  ctx.tela = LSP; assert.equal(e.estado().precisaDoDono, false, 'sugestão nova conta do zero');
});

// Como o Claude Code escreve de verdade: palavra, movimento do cursor, palavra. Sem os espaços depois de tirar o ANSI.
const semEspaco = (t) => t.split('\n').map((l) => l.trim().split(/ +/).join('')).join('\n');
const RETIDA = 'Held message from another session\n Another Claude session sent a message\n Deliver by default: /config\n ❯ Deny — drop it and tell the sender it was declined\n   Deliver this message to Claude\n ctrl+x a to always deliver › · esc to cancel';

test('menu do Claude Code escrito com movimento de cursor é pergunta aberta: card em atenção e nada colado', () => {
  for (const [nome, tela] of [['mensagem retida', RETIDA], ['permissão', PERMISSAO], ['menu numerado', 'Qual?\n❯ 1. Sim\n 2. Não']]) {
    const s = estadoCom(semEspaco(tela)).e.estado();
    assert.equal(s.pergunta, true, nome);
    assert.equal(s.precisaDoDono, true, nome);
  }
  const lsp = estadoCom(semEspaco(LSP)).e.estado();
  assert.deepEqual([lsp.pergunta, lsp.precisaDoDono], [true, false], 'a sugestão de LSP continua passageira');
});

test('menu já respondido que ficou na tela não segura o orquestrador', () => {
  for (const rodape of ["❯ \n don't ask on (shift+tab to cycle)", '❯ \n ? for shortcuts', '❯ \n bypass permissions on']) assert.equal(estadoCom(semEspaco(`${RETIDA}\n${rodape}`)).e.estado().pergunta, false, rodape);
  assert.equal(estadoCom('❯ escreva aqui').e.estado().pergunta, false);
});

test('pergunta de permissão pede o dono na hora, inclusive depois de uma sugestão de LSP', () => {
  assert.equal(estadoCom(PERMISSAO).e.estado().precisaDoDono, true);
  assert.equal(perguntaPassageira(`${LSP}\n${PERMISSAO}`), false);
  assert.equal(estadoCom(`${LSP}\n${PERMISSAO}`).e.estado().precisaDoDono, true);
  assert.equal(perguntaPassageira(`${LSP}\nTrust this folder?`), false);
});

test('última entrega diz o motor da sessão que entregou; run antigo sem registro fica sem motor', () => {
  const repo = pasta();
  const run = (r, ag) => join(repo, 'specs', 'demo', 'runs', r, ag);
  gravar(join(run('e2e-1', 'tester'), 'resultado.json'), { status: 'ok', veredito: 'aprovado' });
  gravar(join(run('e2e-1', 'tester'), 'sessao.json'), { motor: 'agy' });
  gravar(join(run('build-1', 'dev-1'), 'resultado.json'), { status: 'ok' });
  const e = varrerEntregas(repo);
  assert.match(e.tester.motor, /agy|antigravity/i);
  assert.equal(e.dev.motor, null);
  const js = readFileSync(new URL('../plugin/estudio/public/estudio.js', import.meta.url), 'utf8');
  assert.match(js, /ultimaEntrega\.motor/, 'a tela mostra');
});

function timeEditado(...versoes) {
  const repo = pasta(); const arq = join(repo, '.agy-sdlc', 'team.json');
  for (const v of versoes) { gravar(arq, v); conferirOrigem(repo); }
  return (op = {}) => itensDoProjeto(repo, Date.now(), { idioma: 'pt', ...op }).filter((i) => i.tipo === 'config_fora');
}
const time = (tester, dev = 'agy') => ({ motores: { padrao: 'agy', tester, dev } });

test('três edições do team.json fora do painel: um item, com o saldo e a contagem', () => {
  const itens = timeEditado(time('agy'), time('opencode'), time('claude'), time('claude', 'opencode'));
  const l = itens();
  assert.equal(l.length, 1);
  assert.match(l[0].detalhe, /motores\.tester: agy → claude/);
  assert.match(l[0].detalhe, /motores\.dev: agy → opencode/);
  assert.doesNotMatch(l[0].detalhe, /tester: opencode/);
  assert.match(l[0].detalhe, /3 edições/);
  assert.match(itens({ idioma: 'en' })[0].detalhe, /3 edits/);
  assert.match(itens({ idioma: 'es' })[0].detalhe, /3 ediciones/);
});

test('team.json que voltou ao que era sai da caixa; uma edição só fica como antes', () => {
  assert.deepEqual(timeEditado(time('agy'), time('claude'), time('agy'))(), []);
  const [i] = timeEditado(time('agy'), time('claude'))();
  assert.match(i.detalhe, /motores\.tester: agy → claude$/);
});

test('trocar, voltar e trocar de novo: o item mostra a troca que ficou', () => {
  const l = timeEditado(time('agy'), time('claude'), time('agy'), time('claude'))();
  assert.equal(l.length, 1);
  assert.match(l[0].detalhe, /motores\.tester: agy → claude/);
});

test('o painel gravou entre duas edições: a mudança nova não some na conta', async () => {
  const { registrarOrigem } = await import('../plugin/hub/lib/config-origem.mjs');
  const repo = pasta(); const arq = join(repo, '.agy-sdlc', 'team.json');
  gravar(arq, time('agy')); conferirOrigem(repo);
  gravar(arq, time('claude')); conferirOrigem(repo); // fora: agy → claude
  registrarOrigem(repo, time('opencode'), time('claude')); gravar(arq, time('opencode')); conferirOrigem(repo); // painel
  gravar(arq, time('agy')); conferirOrigem(repo); // fora: opencode → agy
  const l = itensDoProjeto(repo, Date.now(), { idioma: 'pt' }).filter((i) => i.tipo === 'config_fora');
  assert.equal(l.length, 1);
  assert.match(l[0].detalhe, /motores\.tester: opencode → agy/);
});

test('registro do painel estragado não é engolido pelo agrupamento', () => {
  const repo = pasta(); const arq = join(repo, '.agy-sdlc', 'team.json');
  gravar(arq, time('agy')); conferirOrigem(repo);
  gravar(arq, time('claude')); conferirOrigem(repo);
  writeFileSync(join(repo, '.agy-sdlc', 'team-origem.json'), 'lixo');
  gravar(arq, time('agy')); conferirOrigem(repo);
  const l = itensDoProjeto(repo, Date.now(), { idioma: 'pt' }).filter((i) => i.tipo === 'config_fora');
  assert.ok(l.some((i) => /team-origem\.json/.test(i.detalhe)), JSON.stringify(l.map((i) => i.detalhe)));
});
