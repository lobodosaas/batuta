import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { catalogoOpencode, modelosDoClaude, nomesDoAgy, nomesDoCodex } from '../plugin/estudio/catalogo-modelos.mjs';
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
