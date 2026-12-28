// F34: o document recebe, por agente que caiu, os últimos eventos relevantes do run e a regra de citar a causa registrada.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { quedasDosAgentes, eventoRelevante } from '../plugin/hub/lib/quedas.mjs';
import { promptDocument, secaoQuedas } from '../plugin/hub/lib/prompts.mjs';

function runs(agentes) {
  const dir = mkdtempSync(join(tmpdir(), 'agy-quedas-'));
  for (const [caminho, eventos] of Object.entries(agentes)) {
    mkdirSync(join(dir, caminho), { recursive: true });
    writeFileSync(join(dir, caminho, 'eventos.jsonl'), eventos.map((e, i) => JSON.stringify({ t: `2026-12-01T08:0${i}:00.000Z`, ...e })).join('\n') + '\n');
  }
  return dir;
}

const TESTER_CAIU = [
  { tipo: 'passo', ferramenta: 'browser_click', status: 'completed' },
  { tipo: 'permissao', ferramenta: 'run_command', alvo: 'mv contraste.json /tmp/x', decisao: 'negar', regra: 'tester-shell-restrito' },
  { tipo: 'passo', ferramenta: 'browser_snapshot', status: 'completed' },
  { tipo: 'erro', fase: 'processo', erro: 'acp saiu (code=1 sinal=null)' },
];

test('F34: agente que caiu entra com os últimos eventos relevantes; quem terminou bem fica de fora', () => {
  const dir = runs({
    'e2e-1/tester': TESTER_CAIU,
    'build-1/dev-1': [{ tipo: 'passo', ferramenta: 'write', status: 'completed' }, { tipo: 'permissao', decisao: 'permitir', ferramenta: 'write', alvo: 'a.js' }, { tipo: 'fim', status: 'ok' }],
    'review-1/reviewer': [{ tipo: 'permissao', ferramenta: 'bash', alvo: 'rm x', decisao: 'negar', regra: 'reviewer-somente-leitura' }, { tipo: 'fim', status: 'ok' }],
  });
  const q = quedasDosAgentes(dir);
  assert.deepEqual(q.map((x) => `${x.run}/${x.agente}`), ['e2e-1/tester']);
  assert.deepEqual(q[0].eventos.map((e) => e.tipo), ['permissao', 'erro']);
  assert.match(q[0].eventos[0].texto, /permissão negada: run_command mv contraste\.json \/tmp\/x \(regra tester-shell-restrito\)/);
  assert.match(q[0].ultimo.texto, /erro \(processo\): acp saiu/);
  assert.deepEqual(quedasDosAgentes(join(dir, 'nao-existe')), []);
});

// Visto no projeto de teste: a qualidade gravou no lugar errado, foi negada, corrigiu na mesma conversa e entregou, e docs/bugs.md do
// projeto registrou "queda do agente qualidade".
test('F34: negação corrigida na mesma conversa até a entrega não é queda; sem entrega depois, é', () => {
  const NEGADA = [{ tipo: 'permissao', ferramenta: 'write', alvo: '/x/a.test.mjs', decisao: 'negar', regra: 'fora' }, { tipo: 'sessao_encerrada_por_negacao', ferramenta: 'write', alvo: '/x/a.test.mjs', regra: 'fora' }];
  const dir = runs({ 'aceite-1/qualidade': [...NEGADA, { tipo: 'entrega', via: 'canal' }], 'aceite-2/qualidade': NEGADA, 'aceite-3/qualidade': [...NEGADA, { tipo: 'relancado', motivo: 'processo morreu' }, { tipo: 'entrega', via: 'canal' }] });
  assert.deepEqual(quedasDosAgentes(dir).map((x) => x.run), ['aceite-2', 'aceite-3']);
});

test('F34: sessao_encerrada_por_negacao e alerta de queda contam; alerta comum e passos não', () => {
  assert.equal(eventoRelevante({ tipo: 'passo' }), null);
  assert.equal(eventoRelevante({ tipo: 'permissao', decisao: 'permitir' }), null);
  assert.equal(eventoRelevante({ tipo: 'sessao_encerrada_por_negacao', regra: 'x', ferramenta: 'bash', alvo: 'mv a b' }).queda, true);
  assert.equal(eventoRelevante({ tipo: 'alerta', codigo: 'caiu', detalhe: 'processo morreu' }).queda, true);
  assert.equal(eventoRelevante({ tipo: 'alerta', codigo: 'permissao', detalhe: '3 pedidos negados' }).queda, false);
  const dir = runs({ 'e2e-1/tester': [{ tipo: 'alerta', codigo: 'permissao', detalhe: '3 negados' }, { tipo: 'alerta', codigo: 'caiu', detalhe: 'processo morreu; relançado (1)' }] });
  assert.equal(quedasDosAgentes(dir).length, 1);
});

test('F34: o prompt do document traz a seção, os eventos e a regra de citar a causa registrada', () => {
  const dir = runs({ 'e2e-1/tester': TESTER_CAIU });
  const p = promptDocument({ slug: 'x', wt: 'C:/wt', spec: 'S', base: 'main', runsDir: dir, resultado: 'r.json', orientacao: '', lentes: [], quedas: quedasDosAgentes(dir) });
  assert.match(p, /## Agentes que caíram \(registro do hub\)/);
  assert.match(p, /run e2e-1, agente tester:/);
  assert.match(p, /· .*permissão negada: run_command mv contraste\.json/);
  assert.match(p, /→ último .*erro \(processo\)/);
  assert.match(p, /a causa da queda de cada agente é a que está registrada acima: cite o evento/);
  assert.match(p, /nunca suponha/);
  assert.match(p, /não "timeout"/);
  assert.match(p, /causa não registrada/);
  assert.match(p, /Para agente que caiu, a causa é a registrada na seção "Agentes que caíram"/);
  const sem = promptDocument({ slug: 'x', wt: 'C:/wt', spec: 'S', base: 'main', runsDir: dir, resultado: 'r.json', orientacao: '', lentes: [], quedas: [] });
  assert.match(sem, /- nenhum agente caiu nesta demanda/);
  assert.match(secaoQuedas(undefined), /nenhum agente caiu/);
});
