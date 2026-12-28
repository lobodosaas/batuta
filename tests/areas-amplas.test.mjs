// Visto na fundação do projeto de teste: `src/**` e `tests/**` como áreas protegidas parariam toda entrega no dono.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { areasAmplas, areasDaVisao, areasIgnoradasDaVisao } from '../plugin/hub/lib/freios.mjs';
import { iniciarFundacao, lerFundacao, rodarEstagio } from '../plugin/hub/lib/fundacao.mjs';

test('áreas amplas: raiz de código, ou glob que pega metade do projeto', () => {
  assert.deepEqual(areasAmplas(['src/**', 'tests/**', '**', 'src/auth/**', 'migrations/**', 'package.json']), ['src/**', 'tests/**', '**']);
  const arq = ['a', 'b', 'c', 'd', 'e', 'f'].map((x) => `loja/${x}.js`).concat('migrations/1.sql', 'docs/x.md', 'README.md');
  assert.deepEqual(areasAmplas(['loja/**', 'loja/a.js', 'migrations/**'], arq), ['loja/**']);
});

test('"nenhuma por enquanto" não vira área nem aviso', () => {
  const v = { secoes: { protegidas: '- nenhuma por enquanto' } };
  assert.deepEqual(areasDaVisao(v), []); assert.deepEqual(areasIgnoradasDaVisao(v), []);
});

test('fundação: visão que protege o código todo volta ao arquiteto com o motivo; corrigida, passa', async () => {
  const d = mkdtempSync(join(tmpdir(), 'agy-amplas-')); mkdirSync(join(d, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(d, '.agy-sdlc', 'team.json'), '{}'); execFileSync('git', ['init', '-q'], { cwd: d, windowsHide: true });
  iniciarFundacao(d, { descricao: 'Um gerenciador de tarefas para equipes pequenas: criar, atribuir e concluir tarefas.' });
  let protegidas = '- `src/**` — módulos do produto'; const prompts = [];
  const executar = async (o) => {
    if (o.runDir.includes('debate-r1')) return { ok: true, resultado: { status: 'ok', posicao: { resumo: 'r', decisoes: [{ tema: o.papel, escolha: `decisão de ${o.papel}`, motivo: 'm' }] } } };
    if (o.runDir.includes('debate-r2')) return { ok: true, resultado: { status: 'ok', objecoes: [] } };
    prompts.push(o.prompt);
    return { ok: true, resultado: { status: 'ok', frase: 'Tarefas para equipes pequenas', secoes: o.papel === 'produto' ? { objetivos: 'objetivos claros', usuarios: 'equipes pequenas', fora: 'fora do escopo' } : { principios: 'simplicidade primeiro', arquitetura: 'módulos em src/', protegidas } } };
  };
  await rodarEstagio(d, {}, { executar });
  const r = await rodarEstagio(d, {}, { executar });
  assert.equal(r.ok, false); assert.match(r.motivo, /cobre o código em que o time trabalha \(src\/\*\*\)/);
  assert.ok(prompts.some((p) => /PARA e espera o dono/.test(p)));
  protegidas = '- nenhuma por enquanto';
  assert.equal((await rodarEstagio(d, {}, { executar })).ok, true);
  assert.equal(lerFundacao(d).estagio, 'arquitetura');
});
