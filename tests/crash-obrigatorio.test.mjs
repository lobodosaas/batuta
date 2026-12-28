// E6 / W4d (LB7): derrubar ou travar o processo por entrada externa não é sugestão. Regra no pedido de todas as lentes e rede de
// segurança no hub: sugestão que descreve crash é promovida a gap (promovido_pelo_hub) e a revisão reprova.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { consolidar, descreveCrash, promoverCrashes } from '../plugin/hub/lib/revisao.mjs';
import { promptLente, promptReviewer } from '../plugin/hub/lib/prompts.mjs';

const REGRA = /derrubar ou travar o processo por entrada externa/i;
const baseLente = { slug: 's', wt: '/w', spec: '/s', base: 'main', tarefas: [{ n: 1, resumo: 'x' }], licoes: [], resultado: '/r' };

test('descreveCrash: pega crash em português e inglês; estilo e melhoria comum não', () => {
  for (const t of [
    'GET // derruba o servidor', 'uma exceção não tratada encerra o processo', 'unhandled promise rejection crashes the app',
    'Uncaught TypeError no handler: o processo sai', 'path vazio causa crash', 'entrada gigante trava o servidor (DoS)',
    'process.exit chamado na rota', 'requisição malformada derruba a aplicação', 'denial of service por regex catastrófica',
    'o JSON.parse sem try/catch pode matar o processo', 'unhandled exception kills the process',
  ]) assert.equal(descreveCrash(t), true, t);
  for (const t of [
    'renomear a variável x para contador', 'extrair a função de validação para um módulo', 'adicionar aria-label no botão',
    'falta teste do caso de erro no formulário', 'o crash report do Sentry poderia ter mais contexto', 'melhorar o nome do arquivo',
  ]) assert.equal(descreveCrash(t), false, t);
});

// Visto na demanda contas-lista do projeto de teste: "ao dos outros dois" virou "DoS", e a sugestão reprovou a revisão.
test('"dos" em português não é DoS; a sigla continua valendo, e sugestão só sobre teste fica sugestão', () => {
  for (const t of ['Alinhar o carregador ao dos outros dois', 'Um dos testes repete o critério', 'NOME DOS CAMPOS em maiúsculas']) assert.equal(descreveCrash(t), false, t);
  for (const t of ['Payload grande permite DoS', 'Sem limite: abre para DDoS', 'permite denial of service']) assert.equal(descreveCrash(t), true, t);
  const crash = 'Entrada nula derruba o servidor';
  assert.equal(promoverCrashes([{ texto: crash, evidencia: 'src/api.mjs:3' }]).gaps.length, 1);
  assert.equal(promoverCrashes([{ texto: crash, evidencia: '' }]).gaps.length, 1, 'sem arquivo, vale a regra');
  assert.equal(promoverCrashes([{ texto: crash, evidencia: 'tests/api.test.mjs:3; src/api.mjs:9' }]).gaps.length, 1);
  assert.deepEqual(promoverCrashes([{ texto: crash, evidencia: 'tests/aceite/api.aceite.test.mjs:3' }]).gaps, []);
  assert.equal(consolidar([{ lente: 'testes', resultado: { veredito: 'aprovado', gaps: [], sugestoes: [{ texto: crash, evidencia: 'src/api.test.ts:3' }] } }]).aprovado, true);
});

test('consolidar: lente de segurança aprova com a sugestão "GET // derruba o servidor" → reprovado com 1 gap promovido pelo hub', () => {
  const r = consolidar([
    { lente: 'conformidade', resultado: { veredito: 'aprovado', gaps: [], itens: [{ id: 'A1', status: 'ok' }] } },
    { lente: 'seguranca', resultado: { veredito: 'aprovado', gaps: [], sugestoes: [{ texto: 'GET // derruba o servidor (exceção não tratada)', evidencia: 'src/http/servidor.mjs:42' }, { texto: 'renomear a variável x', evidencia: 'src/a.mjs:3' }] } },
  ], ['dev-1']);
  assert.equal(r.aprovado, false);
  assert.equal(r.gaps.length, 1);
  assert.equal(r.gaps[0].promovido_pelo_hub, true);
  assert.equal(r.gaps[0].lente, 'seguranca');
  assert.equal(r.gaps[0].dono, '*');
  assert.equal(r.gaps[0].evidencia, 'src/http/servidor.mjs:42');
  assert.match(r.gaps[0].descricao, /GET \/\/ derruba o servidor/);
  assert.deepEqual(r.sugestoes.map((s) => s.texto), ['renomear a variável x'], 'só a de estilo continua sugestão');
  assert.equal(r.promovidas.length, 1);
});

test('consolidar: sugestão de estilo continua sugestão e a revisão continua aprovada', () => {
  const r = consolidar([{ lente: 'seguranca', resultado: { veredito: 'aprovado', gaps: [], sugestoes: [{ texto: 'extrair a validação para um módulo', evidencia: 'src/a.mjs:9' }] } }]);
  assert.equal(r.aprovado, true);
  assert.deepEqual(r.gaps, []);
  assert.equal(r.sugestoes.length, 1);
  assert.deepEqual(r.promovidas, []);
});

test('promoverCrashes (revisor único): separa o crash das demais sugestões', () => {
  const { sugestoes, gaps } = promoverCrashes([{ texto: 'o servidor crasha com corpo vazio', evidencia: 'a.mjs:1' }, { texto: 'doc a mais', evidencia: '' }], 'conformidade');
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0].promovido_pelo_hub, true);
  assert.equal(sugestoes.length, 1);
});

test('os pedidos das lentes e do reviewer trazem a regra; a de segurança reforça com o exemplo de GET //', () => {
  for (const lente of ['arquitetura', 'testes', 'seguranca', 'desempenho']) assert.match(promptLente(lente, baseLente), REGRA, lente);
  const seg = promptLente('seguranca', baseLente);
  assert.match(seg, /GET \/\//);
  assert.match(seg, /vazamento de segredo/i);
  assert.match(seg, /nunca (em|como) `?sugestoes`?|nunca sugestão/i);
  assert.doesNotMatch(promptLente('testes', baseLente), /GET \/\//, 'o exemplo reforçado é só da segurança');
  assert.match(promptReviewer({ ...baseLente, rodada: 1 }), REGRA);
  assert.match(promptReviewer({ ...baseLente, rodada: 2, desde: 'abc', checklist: [] }), REGRA);
  const persona = readFileSync(new URL('../plugin/agy-plugin/agents/sdlc-reviewer.md', import.meta.url), 'utf8');
  assert.match(persona, REGRA);
});

test('pelo hub (revisor único): aprovado com a sugestão "GET // derruba o servidor" reprova com 1 gap promovido e evento gap_promovido', { timeout: 170000 }, async () => {
  const { projetoHub } = await import('./projeto-hub.mjs');
  const t = projetoHub({ cenario: { rodadas_reviewer: [{ status: 'ok', veredito: 'aprovado', gaps: [], itens: [{ id: 'A1', status: 'ok', evidencia: 'app.js:1' }], sugestoes: [{ texto: 'GET // derruba o servidor (exceção não tratada)', evidencia: 'app.js:10' }, { texto: 'renomear a variável x', evidencia: 'app.js:3' }] }] } });
  assert.equal(t.hub('stage', 'todo').resultado, 'pass'); // build
  const r = t.hub('stage', 'todo'); // review
  assert.equal(r.resultado, 'fail', JSON.stringify(r));
  assert.equal(r.gaps.length, 1);
  assert.equal(r.gaps[0].promovido_pelo_hub, true);
  assert.match(r.gaps[0].descricao, /derruba o servidor/);
  const ev = t.eventos().find((e) => e.tipo === 'gap_promovido');
  assert.ok(ev, 'evento gap_promovido');
  assert.equal(ev.estagio, 'review');
  assert.equal(t.p().tentativa_build, 2, 'a revisão reprovada volta ao build como qualquer gap');
  assert.match(JSON.stringify(t.p().gaps_pendentes), /derruba o servidor/);
});
