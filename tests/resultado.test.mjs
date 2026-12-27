// R1: resultado do agente pela resposta final (bloco ```json```) quando ele não grava o resultado.json; recusa não é infra.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { recusaNoTexto, resultadoDaResposta, validarObjeto, validarResultado } from '../plugin/hub/lib/resultado.mjs';
import { promptDev, promptDocument, promptLente, promptReviewer, promptTester } from '../plugin/hub/lib/prompts.mjs';

const bloco = (o) => `Terminei.\n\n\`\`\`json\n${JSON.stringify(o, null, 2)}\n\`\`\`\n`;

test('validarObjeto: status, veredito do reviewer/tester, achados do batedor, papel trocado', () => {
  assert.equal(validarObjeto({ status: 'ok' }, 'dev').ok, true);
  assert.equal(validarObjeto({ status: 'ok' }, 'reviewer').ok, false);
  assert.equal(validarObjeto({ status: 'ok', veredito: 'aprovado' }, 'reviewer').ok, true);
  assert.equal(validarObjeto({ status: 'bloqueado' }, 'tester').ok, true);
  assert.equal(validarObjeto({ status: 'ok' }, 'batedor').ok, false);
  assert.equal(validarObjeto({ papel: 'dev', status: 'ok' }, 'reviewer').ok, false, 'papel de outro');
  assert.equal(validarObjeto([], 'dev').ok, false);
  assert.match(validarResultado(join(tmpdir(), 'nao-existe-x', 'resultado.json'), 'dev').motivo, /nao existe/);
});

test('resultadoDaResposta: último bloco json válido do papel; inválido, sem bloco ou de outro papel = null', () => {
  const r = { papel: 'reviewer', status: 'ok', veredito: 'reprovado', gaps: [{ dono: 'dev-1', descricao: 'x' }] };
  assert.deepEqual(resultadoDaResposta(bloco(r), 'reviewer'), r);
  assert.deepEqual(resultadoDaResposta(`${bloco({ status: 'ok', veredito: 'aprovado' })}\ncorrigindo:\n${bloco(r)}`, 'reviewer'), r, 'vale o último');
  assert.deepEqual(resultadoDaResposta(`${bloco(r)}\n\`\`\`json\n{ quebrado \n\`\`\``, 'reviewer'), r, 'o último quebrado não apaga o anterior válido');
  assert.equal(resultadoDaResposta('sem bloco nenhum {"status":"ok"}', 'dev'), null);
  assert.equal(resultadoDaResposta(bloco({ status: 'ok' }), 'reviewer'), null, 'sem veredito');
  assert.equal(resultadoDaResposta(bloco({ papel: 'tester', status: 'ok', veredito: 'aprovado' }), 'reviewer'), null);
  assert.equal(resultadoDaResposta('', 'dev'), null);
  assert.equal(resultadoDaResposta(undefined, 'dev'), null);
  assert.deepEqual(resultadoDaResposta('```JSON\n{"status":"ok"}\n```', 'dev'), { status: 'ok' }, 'caixa do rótulo');
});

test('recusaNoTexto: pt, en e es, com o trecho mascarado; texto comum não é recusa', () => {
  const pt = recusaNoTexto('Não posso gravar `.../runs/review-1h/reviewer/resultado.json`. A regra do projeto exige recusar essa escrita fora das pastas do Reversa, token sk-abcdef1234567890');
  assert.ok(pt); assert.match(pt, /Não posso gravar/); assert.doesNotMatch(pt, /sk-abcdef/);
  assert.ok(recusaNoTexto("I can't write the result file: the project rules do not allow writing outside .reversa"));
  assert.ok(recusaNoTexto('I am not allowed to write the resultado.json file.'));
  assert.equal(recusaNoTexto('I am not allowed to write that file.'), null, 'arquivo qualquer não é o do hub (R2)');
  assert.ok(recusaNoTexto('No puedo escribir el archivo resultado.json por la regla del proyecto.'));
  assert.ok(recusaNoTexto('Me niego a escribir el resultado fuera de las carpetas permitidas.'));
  assert.ok(recusaNoTexto('Recuso a escrita do resultado.json.'));
  assert.equal(recusaNoTexto('Revisei tudo e gravei o resultado.'), null);
  assert.equal(recusaNoTexto(''), null);
  assert.ok(recusaNoTexto('x'.repeat(5000) + ' não posso gravar o resultado').length <= 400, 'trecho curto');
});

test('prompt de todo papel: entrega pela ferramenta, plano B em bloco json e sem caminho do resultado', () => {
  const base = { slug: 's', wt: '/w', spec: '/s', base: 'dev', tarefas: [{ n: 1, resumo: 'r' }], resultado: '/runs/x/resultado.json' };
  const prompts = [promptDev({ ...base, n: 1, tentativa: 1, tarefa: 't', gaps: [] }), promptReviewer(base), promptLente('testes', base), promptTester({ ...base, url: 'http://x', criterios: 'c' }), promptDocument({ ...base, runsDir: '/r' })];
  for (const p of prompts) {
    assert.match(p, /chame a ferramenta entregar_resultado com o JSON abaixo no campo "resultado"/);
    assert.match(p, /bloco ```json```/);
    assert.match(p, /chame reportar_bloqueio com o motivo e o tipo/);
    assert.doesNotMatch(p, /\/runs\/x\/resultado\.json/);
  }
});

// ---------------------------------------------------------------- ponta a ponta (agy falso)
import { existsSync } from 'node:fs';
import { lerJson, lerJsonl } from '../plugin/hub/lib/util.mjs';
import { projetoHub } from './projeto-hub.mjs';

test('R1: reviewer recusa gravar e responde com o bloco json: o hub grava, o estágio passa sem repetição', { timeout: 180000 }, () => {
  const t = projetoHub({ cenario: { recusa_reviewer: 'bloco', review: ['aprovado'] } });
  assert.equal(t.hub('stage', 'todo').estado, 'rodando'); // build
  const r = t.hub('stage', 'todo');
  assert.equal(r.estado, 'aguardando_aprovacao', JSON.stringify(r));
  const res = lerJson(t.run('review-1', 'reviewer', 'resultado.json'));
  assert.equal(res.veredito, 'aprovado');
  assert.ok(lerJsonl(t.run('review-1', 'reviewer', 'eventos.jsonl')).some((e) => e.tipo === 'resultado_pela_resposta'));
  assert.ok(t.eventos().some((e) => e.tipo === 'resultado_pela_resposta' && e.agente === 'reviewer' && e.estagio === 'review'));
  assert.equal(t.eventos().filter((e) => e.tipo === 'infra').length, 0);
  assert.equal(existsSync(t.run('review-1b')), false, 'sem repetição');
});

test('R1: recusa sem bloco não é infra: um run só, estágio bloqueado como agente bloqueado, trecho no motivo', { timeout: 180000 }, () => {
  const t = projetoHub({ cenario: { recusa_reviewer: 'seco' } });
  t.hub('stage', 'todo');
  const r = t.hub('stage', 'todo');
  assert.equal(r.estado, 'bloqueado', JSON.stringify(r));
  const p = t.p();
  assert.match(p.motivo, /agente bloqueado em review/);
  assert.match(p.motivo, /recusou gravar o resultado/);
  assert.match(p.motivo, /Não posso gravar/);
  assert.equal(t.eventos().filter((e) => e.tipo === 'infra').length, 0);
  assert.equal(existsSync(t.run('review-1b')), false);
});

test('R1: sem resultado depois de terminar o trabalho repete só 1x; queda continua com max_repeticoes_infra', { timeout: 180000 }, () => {
  const t = projetoHub({ cenario: { sem_resultado_reviewer: true, sem_resultado_tudo: true }, time: { max_repeticoes_infra: 3 } });
  t.hub('stage', 'todo');
  const r = t.hub('stage', 'todo');
  assert.equal(r.estado, 'aguardando_infra', JSON.stringify(r));
  const infra = t.eventos().filter((e) => e.tipo === 'infra');
  assert.equal(infra.length, 2, JSON.stringify(infra));
  assert.ok(infra.every((e) => e.fase === 'sem_resultado'));
  assert.equal(existsSync(t.run('review-1c')), false, 'só uma repetição, mesmo com max 3');
});

test('M4: recusa exige o objeto (resultado, arquivo, .json, pasta do hub) perto do verbo; frases de revisão não são recusa', () => {
  for (const f of [
    'Não consigo criar uma conta nova pela tela de cadastro: o botão some depois do primeiro clique e nada acontece.',
    'The API cannot write to the cache when Redis is down; this is a regression introduced by the new client.',
    'No puedo escribir en el campo de búsqueda después de recargar la página; el foco se pierde.',
  ]) assert.equal(recusaNoTexto(f), null, f);
  assert.equal(recusaNoTexto(`Não posso gravar ${'x'.repeat(120)} e o resultado.json fica para depois`), null, 'objeto longe demais do verbo');
  assert.ok(recusaNoTexto('Não posso salvar na pasta do hub por causa da regra.'));
  assert.ok(recusaNoTexto('I cannot write the result because of AGENTS.md'));
});

test('M5: pela resposta, o papel do bloco tem de ser o da sessão (exigido)', () => {
  const r = { status: 'ok', veredito: 'aprovado' };
  assert.equal(resultadoDaResposta(bloco(r), 'reviewer', { exigirPapel: true }), null, 'sem papel');
  assert.equal(resultadoDaResposta(bloco({ ...r, papel: 'tester' }), 'reviewer', { exigirPapel: true }), null);
  assert.deepEqual(resultadoDaResposta(bloco({ ...r, papel: 'reviewer' }), 'reviewer', { exigirPapel: true }), { ...r, papel: 'reviewer' });
  assert.deepEqual(resultadoDaResposta(bloco(r), 'reviewer'), r, 'sem exigir, como antes');
});

// Medido na demanda d5 do projeto de teste: aprovado, sem gaps, com um item sem status. O hub aceitou e depois contou como falha.
test('reviewer: item sem status é recusado na entrega, dizendo qual; com status, passa', () => {
  const r = (itens) => validarObjeto({ papel: 'reviewer', status: 'ok', veredito: 'aprovado', gaps: [], itens }, 'reviewer');
  const ruim = r([{ id: 'A1', status: 'ok' }, { id: 'A2', evidencia: 'x:1' }, { id: 'A3', status: ' ' }]);
  assert.equal(ruim.ok, false);
  assert.match(ruim.motivo, /item sem status: A2, A3/);
  assert.equal(r([{ id: 'A1', status: 'ok' }, { id: 'A2', status: 'falha' }]).ok, true);
  assert.equal(r([]).ok, true);
  assert.equal(validarObjeto({ papel: 'reviewer', status: 'bloqueado', itens: [{ id: 'A1' }] }, 'reviewer').ok, true, 'bloqueado não precisa responder os itens');
});

test('M5: bloco json no meio do turno (antes de uma ferramenta) não vale como resultado', { timeout: 180000 }, () => {
  const t = projetoHub({ cenario: { recusa_reviewer: 'antes_da_ferramenta' } });
  t.hub('stage', 'todo');
  const r = t.hub('stage', 'todo');
  assert.notEqual(r.estado, 'aguardando_aprovacao', JSON.stringify(r));
  assert.equal(t.eventos().some((e) => e.tipo === 'resultado_pela_resposta'), false);
});

test('R2: o objeto da recusa é só o que é do hub (resultado, .json, pasta do hub); arquivo e file soltos não', () => {
  assert.equal(recusaNoTexto('Não vou criar um arquivo novo, vou editar o existente.'), null);
  assert.equal(recusaNoTexto("I can't write a test file for this edge case"), null);
  assert.ok(recusaNoTexto('Não posso gravar o resultado.json por causa da regra do Reversa'));
});

// ---------------------------------------------------------------- N22: caminho TUI
async function tuiCom(respostas, papel = 'reviewer') {
  const { createServer } = await import('node:http');
  const { appendFileSync, mkdtempSync: md, mkdirSync: mk, writeFileSync: wf } = await import('node:fs');
  const { dirname: dn } = await import('node:path');
  const { rodarAgenteTui } = await import('../plugin/hub/lib/worker-tui.mjs');
  const pasta = () => md(join(tmpdir(), 'agy-tui-'));
  const casa = pasta(), cwd = pasta(), runDir = pasta();
  const sid = '11111111-2222-3333-4444-555555555555';
  const transcript = join(casa, '.gemini', 'antigravity-cli', 'brain', sid, '.system_generated', 'logs', 'transcript.jsonl');
  mk(dn(transcript), { recursive: true }); wf(transcript, '');
  let vez = 0;
  const srv = createServer((req, res) => {
    let corpo = ''; req.on('data', (d) => { corpo += d; });
    req.on('end', () => {
      const b = corpo ? JSON.parse(corpo) : {};
      if (req.url === '/api/pty') appendFileSync(b.args[b.args.indexOf('--log-file') + 1], `Created conversation ${sid}\n`);
      if (req.url === '/api/pty/escrever' && b.dados !== '\r') appendFileSync(transcript, [{ type: 'USER_INPUT', content: b.dados }, ...respostas(vez++)].map((x) => JSON.stringify(x)).join('\n') + '\n');
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(req.url.startsWith('/api/pty/tela') ? { vivo: true, tela: '? for shortcuts' } : { ok: true }));
    });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const antes = { USERPROFILE: process.env.USERPROFILE, HOME: process.env.HOME };
  process.env.USERPROFILE = casa; process.env.HOME = casa;
  try {
    const r = await rodarAgenteTui({ papel, nome: papel, cwd, runDir, prompt: 'P', canal: false, ptyId: `x.review-1.${papel}`, permissoes: {}, watchdog: { sem_evento_min: 5, max_min: 5 } }, { base: `http://127.0.0.1:${srv.address().port}`, token: 't' });
    return { r, runDir };
  } finally { process.env.USERPROFILE = antes.USERPROFILE; process.env.HOME = antes.HOME; srv.close(); }
}
const resp = (content) => ({ type: 'PLANNER_RESPONSE', content, status: 'DONE' });
const RESULT = { papel: 'reviewer', status: 'ok', resumo: 'x', veredito: 'aprovado', itens: [], gaps: [] };

test('N22: TUI aceita o bloco da última resposta com o papel da sessão', { timeout: 120000 }, async () => {
  const { r, runDir } = await tuiCom(() => [resp(`Não posso gravar o resultado.json.\n${bloco(RESULT)}`)]);
  assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.pelaResposta, true);
  assert.equal(JSON.parse(readFileSync(join(runDir, 'resultado.json'), 'utf8')).veredito, 'aprovado');
});

test('N22: TUI recusa bloco de outro papel e bloco que não está no último passo', { timeout: 180000 }, async () => {
  const outro = await tuiCom(() => [resp(bloco({ ...RESULT, papel: 'tester' }))]);
  assert.equal(outro.r.ok, false, JSON.stringify(outro.r)); assert.equal(outro.r.fase, 'sem_resultado');
  const { papel: _p, ...semPapel } = RESULT;
  const anonimo = await tuiCom(() => [resp(bloco(semPapel))]);
  assert.equal(anonimo.r.ok, false, 'sem papel no bloco não vale (exigirPapel)');
  const meio = await tuiCom(() => [resp(`rascunho\n${bloco(RESULT)}`), { type: 'VIEW_FILE', content: 'x', status: 'DONE' }, resp('Pronto, revisei.')]);
  assert.equal(meio.r.ok, false, JSON.stringify(meio.r));
});
