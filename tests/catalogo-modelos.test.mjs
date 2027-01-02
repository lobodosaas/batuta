import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { catalogoOpencode, lerCatalogoOpencode, modelosDoClaude, nomesDoAgy, nomesDoCodex, validadeDoCatalogo } from '../plugin/estudio/catalogo-modelos.mjs';
import { motoresDeInicio, orquestradorCom, teamDoDono } from '../plugin/estudio/inicio-motores.mjs';
import { salvarTime } from '../plugin/estudio/server.mjs';
import { lerTeam } from '../plugin/hub/lib/pipeline.mjs';

const pasta = () => mkdtempSync(join(tmpdir(), 'catalogo-'));

test('OpenCode: ids, nomes, níveis e provedores vêm da API dele; o desligado e o inválido ficam fora', () => {
  const modelos = { data: [
    { id: 'deepseek-v4.1-flash', providerID: 'opencode-go', name: 'DeepSeek V4.1 Flash 1214', variants: [{ id: 'max' }, { id: 'low' }, { id: 'estranho' }], enabled: true },
    { id: 'sem-nome', providerID: 'openai' }, { id: 'desligado', providerID: 'openai', name: 'X', enabled: false }, { id: 'com espaço', providerID: 'x', name: 'Y' }, null, { name: 'sem id' },
  ] };
  const c = catalogoOpencode(JSON.stringify(modelos), JSON.stringify({ data: [{ id: 'opencode-go', name: 'OpenCode Go' }] }));
  assert.deepEqual(c, { ids: ['opencode-go/deepseek-v4.1-flash', 'openai/sem-nome'], nomes: { 'opencode-go/deepseek-v4.1-flash': 'DeepSeek V4.1 Flash 1214', 'openai/sem-nome': 'sem-nome' }, niveis: { 'opencode-go/deepseek-v4.1-flash': ['low', 'max'], 'openai/sem-nome': [] }, provedores: { 'opencode-go': 'OpenCode Go' } });
  for (const ruim of ['', 'DESCRIPTION\n  List all', '{}', 'null']) assert.deepEqual(catalogoOpencode(ruim, ruim).ids, [], 'versão sem a API: vale o caminho antigo');
});

test('agy, Codex e Claude Code: o nome de cada um; o modelo base do agy sem o nível', () => {
  assert.deepEqual(nomesDoAgy('Fetching available models...\ngemini-4-hydrogen-medium\tGemini Hydrogen (Medium)\ngemini-4-hydrogen-high\tGemini Hydrogen (High)\ngemini-pro-orchestrator\tOrchestrator (Carbon)\n'),
    { 'gemini-4-hydrogen-medium': 'Gemini Hydrogen (Medium)', 'gemini-4-hydrogen': 'Gemini Hydrogen', 'gemini-4-hydrogen-high': 'Gemini Hydrogen (High)', 'gemini-pro-orchestrator': 'Orchestrator (Carbon)' });
  const d = pasta(); writeFileSync(join(d, 'models_cache.json'), JSON.stringify({ models: [{ slug: 'gpt-6.3-astra', display_name: 'GPT-6.3-Astra' }, { slug: 'x' }] }));
  assert.deepEqual(nomesDoCodex(d), { 'gpt-6.3-astra': 'GPT-6.3-Astra' }); assert.deepEqual(nomesDoCodex(pasta()), {});
  const arq = join(d, 'c.json'); writeFileSync(arq, JSON.stringify({ additionalModelCostsCache: { 'claude-opus-4-8': {}, 'claude-haiku-4-5-20251001': {}, 'claude-fable-5-2': {}, 'claude-opus-5': {}, 'claude-opus-5-6': {}, 'claude-sonnet-5-6': {} } }));
  assert.deepEqual(modelosDoClaude(arq).map((m) => m.nome), ['Claude Opus 5.6', 'Claude Sonnet 5.6', 'Claude Fable 5.2', 'Claude Opus 5']);
  assert.deepEqual(modelosDoClaude(join(d, 'nao-existe')), []);
});

const TIME = { orquestrador: { motor: 'claude', modelo: 'claude-opus-5-6', esforco: 'medium', reserva: { motor: 'codex', modelo: 'gpt-6.3-astra' } }, modelos: { codex: { padrao: 'gpt-6.3-astra', esforcos: { padrao: 'low' } }, agy: { padrao: 'gemini-4-hydrogen-medium' } } };
const temMotor = (m) => m !== 'opencode';

test('começar com outra IA: usa o modelo que o dono pôs para ela, e a reserva nunca fica igual à principal', () => {
  const com = (m) => orquestradorCom(TIME, m, { temMotor });
  assert.deepEqual(com('agy'), { motor: 'agy', modelo: 'gemini-4-hydrogen-medium', reserva: { motor: 'codex', modelo: 'gpt-6.3-astra' } });
  assert.deepEqual(com('codex'), { motor: 'codex', modelo: 'gpt-6.3-astra', esforco: 'low', reserva: { motor: 'claude', modelo: 'claude-opus-5-6' } }, 'era a reserva: troca de lugar');
  assert.equal(com('claude'), null, 'já é a principal');
  assert.throws(() => com('opencode'), /não está instalado/); assert.throws(() => com('outro'), /inválido/);
  assert.deepEqual(orquestradorCom({}, 'codex', { temMotor }), { motor: 'codex', reserva: null }, 'sem escolha do dono, o modelo é o da ferramenta, não o padrão do hub');
});

test('o cartão lista as quatro com nome, e a escolha gravada no team.json conserva o resto', () => {
  const repo = pasta(); mkdirSync(join(repo, '.agy-sdlc')); writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ ...TIME, autonomia: { modo: 'escura', main: true }, e2e: { origens: ['https://a.com'] } }));
  const lista = motoresDeInicio(repo, { agy: { 'gemini-4-hydrogen-medium': 'Gemini Hydrogen (Medium)' } }, { temMotor });
  assert.deepEqual(lista.map((x) => [x.motor, x.nomeModelo, x.instalado, x.atual]), [['claude', 'claude-opus-5-6', true, true], ['codex', 'gpt-6.3-astra', true, false], ['agy', 'Gemini Hydrogen (Medium)', true, false], ['opencode', null, false, false]]);
  salvarTime(repo, { orquestrador: orquestradorCom(teamDoDono(repo), 'agy', { temMotor }) });
  const t = lerTeam(repo); assert.equal(t.orquestrador.motor, 'agy'); assert.deepEqual([t.autonomia, t.e2e.origens, t.modelos.codex.padrao], [{ modo: 'escura', main: true }, ['https://a.com'], 'gpt-6.3-astra']);
});

const CHEIO = JSON.stringify({ data: [{ id: 'gpt-6.3-astra', providerID: 'openai', name: 'GPT-6.3 Astra', variants: [{ id: 'low' }, { id: 'max' }] }] });

test('OpenCode ainda subindo: a leitura que falhou é repetida, e o catálogo vem com nomes e níveis', async () => {
  const pedidos = []; let falhas = 2;
  const rodar = async (args) => { pedidos.push(args.at(-1)); return args.at(-1) === '/api/provider' ? '{"data":[]}' : falhas-- > 0 ? '' : CHEIO; };
  const c = await lerCatalogoOpencode(rodar, { esperaMs: 1 });
  assert.deepEqual(c.niveis, { 'openai/gpt-6.3-astra': ['low', 'max'] });
  assert.equal(c.nomes['openai/gpt-6.3-astra'], 'GPT-6.3 Astra');
  assert.equal(pedidos.filter((x) => x === '/api/model').length, 3);
  let n = 0; const vazio = await lerCatalogoOpencode(async (a) => { if (a.at(-1) === '/api/model') n++; return ''; }, { esperaMs: 1 });
  assert.deepEqual([vazio.ids, n], [[], 3], 'desiste depois de três e vale o caminho antigo');
  n = 0; await lerCatalogoOpencode(async (a) => { if (a.at(-1) === '/api/model') n++; return null; }, { esperaMs: 1 });
  assert.equal(n, 1, 'sem o OpenCode na máquina não há o que repetir');
});

test('lista sem os níveis do OpenCode vale segundos, não dez minutos', () => {
  assert.equal(validadeDoCatalogo({ opencode: ['a/b'], niveis: { opencode: { 'a/b': ['max'] } } }), 600000);
  assert.equal(validadeDoCatalogo({ opencode: ['a/b'], niveis: { opencode: {} } }), 15000);
  assert.equal(validadeDoCatalogo({ opencode: [], niveis: { opencode: {} } }, { temOpencode: true }), 15000);
  assert.equal(validadeDoCatalogo({ opencode: [], niveis: { opencode: {} } }, { temOpencode: false }), 600000, 'sem o OpenCode instalado a lista está completa');
});

test('painel Time: cada modelo mostra o thinking máximo; fixo quando não tem níveis; nada quando não se sabe', () => {
  const fonte = readFileSync(new URL('../plugin/estudio/public/estudio.js', import.meta.url), 'utf8');
  const fn = /const sufixoThinking = (\(niveis\) => .*);/.exec(fonte)?.[1];
  assert.ok(fn, 'sufixoThinking existe');
  const sufixo = new Function('t', `return ${fn}`)((c, v) => (v ? `até ${v.nivel}` : c));
  assert.equal(sufixo(['low', 'high', 'max']), ' · até max');
  assert.equal(sufixo(['low', 'medium', 'high', 'xhigh']), ' · até xhigh');
  assert.equal(sufixo([]), ' · time.thinkingFixo'); assert.equal(sufixo(['none']), ' · time.thinkingFixo'); assert.equal(sufixo(undefined), '');
  const i18n = readFileSync(new URL('../plugin/estudio/public/i18n.js', import.meta.url), 'utf8');
  for (const k of ['time.thinkingAte', 'time.thinkingFixo']) assert.equal(i18n.split(`'${k}':`).length - 1, 3, `${k} nos três idiomas`);
});

test('a lista começa pelos modelos do OpenCode, depois OpenCode Go, depois os outros', () => {
  const m = (providerID, id) => ({ providerID, id, name: id });
  const c = catalogoOpencode(JSON.stringify({ data: [m('openai', 'a'), m('opencode-go', 'b'), m('zai', 'c'), m('opencode', 'd'), m('openai', 'e')] }), '');
  assert.deepEqual(c.ids, ['opencode/d', 'opencode-go/b', 'openai/a', 'zai/c', 'openai/e']);
});
