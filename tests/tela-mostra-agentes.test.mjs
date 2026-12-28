// Os cards dos agentes aparecem livres na tela, sem precisar de "Reorganizar".
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { grafoDemanda, semSobrepor } from '../plugin/estudio/modelo.mjs';

function projeto(arranjo) {
  const repo = mkdtempSync(join(tmpdir(), 'tela-agentes-'));
  const gravar = (arq, txt) => { mkdirSync(join(repo, arq, '..'), { recursive: true }); writeFileSync(join(repo, arq), typeof txt === 'string' ? txt : JSON.stringify(txt)); };
  gravar('.agy-sdlc/team.json', { pr_base: 'main' });
  if (arranjo) gravar('.agy-sdlc/estudio.json', arranjo);
  gravar('specs/nova/pipeline.json', { slug: 'nova', estado: 'rodando', estagio: 'review', estagios: ['build', 'review', 'aprovar'], historico: [{ estagio: 'build', resultado: 'pass' }], branch: 'b', base: 'main' });
  for (const d of ['dev-1', 'dev-2', 'dev-3']) { gravar(`specs/nova/tarefas/${d}.md`, `# ${d}\nArquivos seus (só estes): ${d}.txt\n`); gravar(`specs/nova/runs/build-1/${d}/sessao.json`, {}); }
  gravar('specs/nova/runs/review-1/reviewer/sessao.json', {});
  return grafoDemanda(repo, 'nova');
}
const caixas = (g) => [...g.nos, ...g.time];
const sobrepostos = (l) => l.flatMap((a, i) => l.slice(i + 1).filter((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).map((b) => `${a.id} × ${b.id}`));

test('demanda nova: nenhum card nasce em cima do outro', () => {
  assert.deepEqual(sobrepostos(caixas(projeto())), []);
});

test('demanda nova com os lugares herdados de outra (caso real de 28/12/2026): ninguém se sobrepõe e o orquestrador não sai do lugar', () => {
  const g = projeto({ '*': { orq: { x: 27, y: 0, w: 760, h: 520 }, 'dev-1': { x: 799, y: 594, w: 460, h: 290 }, hub: { x: 805, y: 337, w: 460, h: 150 } }, antiga: {} });
  assert.deepEqual(sobrepostos(caixas(g)), []);
  const orq = g.nos.find((n) => n.id === 'orq'); assert.deepEqual([orq.x, orq.y], [27, 0]);
});

test('o card que o dono pôs nesta demanda fica onde ele deixou, até por cima de outro', () => {
  const g = projeto({ nova: { 'dev-2': { x: 100, y: 100 } } });
  const d = g.nos.find((n) => n.id === 'dev-2'); assert.deepEqual([d.x, d.y], [100, 100]);
});

test('o lugar de cada card não muda quando outro aparece, e o herdado que não bate em ninguém fica', () => {
  const nos = () => [{ id: 'orq', x: 20, y: 20, w: 760, h: 520 }, { id: 'dev-1', x: 3000, y: 50, w: 460, h: 290 }, { id: 'dev-2', x: 100, y: 100, w: 460, h: 290 }];
  const padrao = { 'dev-1': { x: 860, y: 20 }, 'dev-2': { x: 860, y: 340 } };
  const a = semSobrepor(nos(), { padrao }); const b = semSobrepor([...nos(), { id: 'reviewer', x: 860, y: 340, w: 460, h: 290 }], { padrao });
  assert.deepEqual(a, b.slice(0, 3)); assert.equal(a[1].x, 3000); assert.deepEqual([a[2].x, a[2].y], [860, 340]); assert.equal(b[3].y, 650);
});
