// Fundação: o dono pode passar as divergências para o time. Os três papéis votam, o hub apura e registra; a aprovação segue do dono.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apurar, deixarOTimeDecidir, iniciarFundacao, lerFundacao, lerVotos, responderPerguntas, rodarEstagio, statusFundacao } from '../plugin/hub/lib/fundacao.mjs';
import { comandoDoDono } from '../plugin/hooks/dono.mjs';

const HUB = join(import.meta.dirname, '..', 'plugin', 'hub', 'agy-hub.mjs');
const PRODUTO = 'Um gerenciador de tarefas para equipes pequenas: criar, atribuir e concluir tarefas.';
const projeto = () => { const d = mkdtempSync(join(tmpdir(), 'agy-voto-')); mkdirSync(join(d, '.agy-sdlc'), { recursive: true }); writeFileSync(join(d, '.agy-sdlc', 'team.json'), '{}'); return d; };

// Debate com duas divergências (testes: duas opções; contrato: adiada ao dono, sem opção).
const dec = (tema, escolha, mais = {}) => ({ tema, escolha, motivo: 'm', estrutural: false, ...mais });
const POSICOES = {
  produto: [dec('usuários', 'Equipes pequenas de até dez pessoas')],
  arquiteto: [dec('testes', 'Testes em tests/ importando src/')],
  qualidade: [dec('testes', 'Aceite separado em tests/aceite/'), dec('contrato', 'manter como pergunta aberta ao dono', { ao_dono: true })],
};
const VOTOS = {
  produto: [{ id: 'Q1', opcao: 'O2', motivo: 'separa a prova' }, { id: 'Q2', opcao: '', texto: 'Entrada é sempre texto simples', motivo: 'mais simples' }],
  arquiteto: [{ id: 'Q1', opcao: 'O1', motivo: 'já existe' }, { id: 'Q2', texto: 'Entrada validada na borda do módulo', motivo: 'fronteira' }],
  qualidade: [{ id: 'Q1', opcao: 'o2', motivo: 'minha posição' }, { id: 'Q2', texto: 'Entrada documentada por exemplo', motivo: 'testável' }],
};
function agente(votos = VOTOS) {
  const etapas = [];
  const executar = async (o) => {
    const etapa = /-(debate-r1|debate-r2|debate-voto|visao)-/.exec(o.runDir)?.[1]; etapas.push(`${etapa}:${o.papel}`);
    if (etapa === 'debate-r1') return { ok: true, resultado: { status: 'ok', posicao: { resumo: 'r', decisoes: POSICOES[o.papel] } } };
    if (etapa === 'debate-r2') return { ok: true, resultado: { status: 'ok', objecoes: [] } };
    if (etapa === 'debate-voto') { assert.match(o.prompt, /Vote em CADA pergunta/); return { ok: true, resultado: { status: 'ok', votos: votos[o.papel] } }; }
    return { ok: false, erro: 'fim do teste' };
  };
  return { executar, etapas };
}

test('apurar: maioria vence; empate vai para o papel dono do assunto', () => {
  const v = (a, q, p) => ({ arquiteto: { opcao: a }, qualidade: { opcao: q }, produto: { opcao: p } });
  assert.deepEqual(apurar({ estrutural: false }, v('O1', 'O2', 'O2')), { opcao: 'O2', texto: undefined, papeis: ['qualidade', 'produto'] });
  assert.equal(apurar({ estrutural: true }, v('O1', 'O2', 'O3')).opcao, 'O1');
  assert.equal(apurar({ estrutural: true }, v('O1', 'O2', 'O3')).desempate, 'arquiteto');
  assert.equal(apurar({ estrutural: false }, v('O1', 'O2', 'O3')).opcao, 'O3');
});

test('lerVotos: falta de voto, opção inventada e voto que devolve ao dono são recusados', () => {
  const qs = [{ id: 'Q1', opcoes: [{ id: 'O1' }] }];
  assert.equal(lerVotos({ votos: [] }, qs), null);
  assert.equal(lerVotos({ votos: [{ id: 'Q1', opcao: 'O9' }] }, qs), null);
  assert.equal(lerVotos({ votos: [{ id: 'Q1', texto: 'perguntar ao dono' }] }, qs), null);
  assert.equal(lerVotos({ votos: [{ id: 'q1', opcao: 'o1' }] }, qs)[0].opcao, 'O1');
});

test('sem o dono passar a decisão, a divergência continua dele; passada, o time vota e a fundação segue para a visão', async () => {
  const d = projeto(); const a = agente();
  iniciarFundacao(d, { descricao: PRODUTO });
  assert.equal((await rodarEstagio(d, {}, a)).estado, 'aguardando_dono');
  assert.ok(!a.etapas.some((e) => e.startsWith('debate-voto')));
  deixarOTimeDecidir(d);
  const r = await rodarEstagio(d, {}, a);
  assert.equal(r.votadas, 2);
  const f = lerFundacao(d);
  assert.equal(f.estagio, 'visao'); assert.equal(f.estado, 'rodando');
  assert.equal(a.etapas.filter((e) => e.startsWith('debate-r1')).length, 3, 'o debate não roda de novo');
  const por = Object.fromEntries(f.decisoes.filter((x) => x.pergunta).map((x) => [x.pergunta, x]));
  assert.equal(por.Q1.escolha, 'Aceite separado em tests/aceite/'); assert.equal(por.Q1.origem, 'time');
  assert.equal(por.Q2.escolha, 'Entrada é sempre texto simples', 'cada um escreveu o seu: vale o produto');
  const debate = readFileSync(join(d, 'docs', 'fundacao', 'debate.md'), 'utf8');
  assert.match(debate, /## Votação do time[\s\S]*arquiteto: O1 \(já existe\)[\s\S]*empate: valeu o voto de produto/);
  assert.match(debate, /o time votou/);
  assert.throws(() => deixarOTimeDecidir(d), /não há divergência/);
});

test('resposta que o dono já deu fica; o time vota só no que está aberto', async () => {
  const d = projeto(); const a = agente({ produto: [VOTOS.produto[1]], arquiteto: [VOTOS.arquiteto[1]], qualidade: [VOTOS.qualidade[1]] });
  iniciarFundacao(d, { descricao: PRODUTO });
  await rodarEstagio(d, {}, a);
  responderPerguntas(d, { Q1: 'O1' });
  deixarOTimeDecidir(d);
  assert.equal((await rodarEstagio(d, {}, a)).votadas, 1);
  const f = lerFundacao(d);
  assert.equal(f.decisoes.find((x) => x.pergunta === 'Q1').origem, 'dono');
  assert.equal(f.decisoes.find((x) => x.pergunta === 'Q2').origem, 'time');
});

test('ligada desde o início, não para no dono; voto incompleto conta como falha do estágio', async () => {
  const d = projeto(); const a = agente();
  iniciarFundacao(d, { descricao: PRODUTO, timeDecide: true });
  assert.equal((await rodarEstagio(d, {}, a)).proximo, 'visao');
  assert.equal(statusFundacao(d, {}).decide, 'time');
  const e = projeto();
  iniciarFundacao(e, { descricao: PRODUTO, timeDecide: true });
  const r = await rodarEstagio(e, {}, agente({ ...VOTOS, qualidade: [] }));
  assert.equal(r.ok, false); assert.match(r.motivo, /qualidade: votos ausentes/);
});

test('só o dono passa a decisão ao time', () => {
  const d = projeto();
  spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: d, windowsHide: true });
  iniciarFundacao(d, { descricao: PRODUTO });
  const r = spawnSync(process.execPath, [HUB, 'fundacao', '--time-decide', '--repo', d], { windowsHide: true, encoding: 'utf8', env: { ...process.env, AGY_SDLC_ORQ: '1' } });
  assert.match(r.stdout, /"ok":false/); assert.match(r.stdout, /time-decide.*dono/);
  assert.notEqual(lerFundacao(d).decide, 'time');
  assert.ok(comandoDoDono(`node "${HUB}" fundacao --time-decide`), 'o hook também nega');
});
