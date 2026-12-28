// `plano stories --rodar` e `plano conferir --rodar`: o hub roda produto e arquiteto (executar injetado, sem agente real).
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { conferirPlanoRodando, errosDoArquivoDeStories, faltaConferencia, rodarStoriesProduto } from '../plugin/hub/lib/plano-papeis.mjs';
import { decidir } from '../plugin/hub/lib/policy.mjs';
import { lerJsonl } from '../plugin/hub/lib/util.mjs';
import { validarObjeto } from '../plugin/hub/lib/resultado.mjs';
import { PROVAS } from '../plugin/hub/lib/stories.mjs';

const STORIES_OK = '# Stories\n\n## S1 — Cadastrar\n- A1 [prova: teste] enviar nome -> pessoa criada\n- A2 [prova: tela] abrir a lista -> pessoa aparece\n';
const arquivoStories = (repo) => join(repo, 'specs', 'cad', 'stories', 'stories.md');
const eventos = (repo) => lerJsonl(join(repo, '.agy-sdlc', 'eventos.jsonl'));

const plano = (arq = 'src/a.mjs') => `<!doctype html><html><body data-slug="cad" data-intent="intent/cad.md">
<h1>Cadastro</h1><p data-tipo-demanda="feature">Tipo: feature</p>
<section id="objetivo"><p>Cadastrar pessoas</p></section>
<div class="phase" data-fase="1" data-status="draft"><h2>Fase 1</h2><ul>
<li data-id="T1.1" data-tipo="tarefa" data-dono="dev-1" data-arquivos="${arq}"><code class="status">[]</code> Implementar</li>
<li data-id="A1" data-tipo="aceite" data-prova="teste"><code class="status">[]</code> Enviar nome → criada</li></ul></div>
</body></html>`;

function repoCom({ arquitetura = false, html = plano() } = {}) {
  const repo = mkdtempSync(join(tmpdir(), 'agy-planopap-'));
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), '{}');
  mkdirSync(join(repo, 'docs', 'planos', 'cad'), { recursive: true });
  writeFileSync(join(repo, 'docs', 'planos', 'cad', 'plano.html'), html);
  if (arquitetura) {
    mkdirSync(join(repo, 'docs', 'arquitetura'), { recursive: true });
    writeFileSync(join(repo, 'docs', 'arquitetura', 'arquitetura.json'), JSON.stringify({ schema: 1, projeto: 'x', linguagem: 'js', modulos: [{ id: 'a', nome: 'A', papel: 'a', caminhos: ['src/**'] }], permite: [{ de: 'a', para: [] }] }));
  }
  return repo;
}

/** Agente falso: grava o que o cenário manda e devolve o resultado. Guarda as chamadas. */
function falso(fn) {
  const chamadas = [];
  const executar = async (o) => { chamadas.push(o); return fn(o); };
  return { executar, chamadas };
}

test('stories --rodar: o produto grava o arquivo, o hub confere e devolve ok com o resumo', async () => {
  const repo = repoCom();
  const { executar, chamadas } = falso((o) => {
    mkdirSync(join(o.cwd, 'specs', 'cad', 'stories'), { recursive: true });
    writeFileSync(arquivoStories(o.cwd), STORIES_OK);
    return { ok: true, resultado: { papel: 'produto', status: 'ok', resumo: 'uma story, dois aceites', arquivos: ['specs/cad/stories/stories.md'] } };
  });
  const r = await rodarStoriesProduto(repo, {}, 'cad', { executar });
  assert.deepEqual(r, { ok: true, slug: 'cad', arquivo: 'specs/cad/stories/stories.md', resumo: 'uma story, dois aceites' });
  assert.equal(readFileSync(arquivoStories(repo), 'utf8'), STORIES_OK);
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].papel, 'produto');
  assert.equal(chamadas[0].cwd, repo);
  assert.equal(chamadas[0].pastaDividida, true);
  assert.match(chamadas[0].runDir.replace(/\\/g, '/'), /specs\/cad\/runs\/stories-1\/produto$/);
  assert.match(chamadas[0].prompt, /specs\/cad\/stories\/stories\.md/);
  const ev = eventos(repo).find((e) => e.tipo === 'stories_produto');
  assert.equal(ev.ok, true);
  assert.equal(ev.slug, 'cad');
});

test('stories --rodar: produto que não entrega (sem arquivo, vazio, sem prova, bloqueado, exceção) dá ok:false com motivo', async () => {
  const casos = [
    ['sem arquivo', () => ({ ok: true, resultado: { status: 'ok', resumo: 'fiz' } }), /sem gravar specs\/cad\/stories\/stories\.md/],
    ['arquivo vazio', (o) => { mkdirSync(join(o.cwd, 'specs', 'cad', 'stories'), { recursive: true }); writeFileSync(arquivoStories(o.cwd), '  \n'); return { ok: true, resultado: { status: 'ok' } }; }, /vazio/],
    ['aceite sem prova', (o) => { mkdirSync(join(o.cwd, 'specs', 'cad', 'stories'), { recursive: true }); writeFileSync(arquivoStories(o.cwd), '## S1\n- A1 enviar -> criada\n'); return { ok: true, resultado: { status: 'ok' } }; }, /sem forma de prova.*A1/],
    ['bloqueado', () => ({ ok: true, resultado: { status: 'bloqueado', bloqueio: 'intent ambíguo' } }), /não entregou: intent ambíguo/],
    ['exceção', () => { throw new Error('sessão caiu'); }, /não entregou: sessão caiu/],
  ];
  for (const [nome, fn, re] of casos) {
    const repo = repoCom();
    const r = await rodarStoriesProduto(repo, {}, 'cad', { executar: falso(fn).executar });
    assert.equal(r.ok, false, nome);
    assert.match(r.erro, re, nome);
    assert.equal(eventos(repo).find((e) => e.tipo === 'stories_produto').ok, false, nome);
  }
});

test('a política nega o produto escrevendo fora de specs/<slug>/stories/ e do run', async () => {
  const repo = repoCom();
  const { executar, chamadas } = falso(() => ({ ok: false, erro: 'x' }));
  await rodarStoriesProduto(repo, {}, 'cad', { executar });
  const permissoes = chamadas[0].permissoes;
  const pedido = (alvo) => ({ toolCall: { kind: 'edit', title: 'edit', rawInput: { path: alvo }, locations: [{ path: alvo }] }, options: [{ optionId: 'a', kind: 'allow_once' }, { optionId: 'd', kind: 'reject_once' }] });
  const ctx = { papel: 'produto', cwd: repo, ...permissoes };
  for (const fora of [join(repo, 'src', 'a.mjs'), join(repo, 'docs', 'planos', 'cad', 'plano.html'), join(repo, 'specs', 'cad', 'SPEC.md'), join(repo, 'VISION.md')]) {
    assert.equal(decidir(pedido(fora), ctx).decisao, 'negar', fora);
  }
  assert.equal(decidir(pedido(arquivoStories(repo)), ctx).decisao, 'permitir');
  assert.deepEqual(permissoes.escrita, [chamadas[0].runDir, join(repo, 'specs', 'cad', 'stories')], 'escrita só no run e nas stories');
});

test('conferir --rodar: junta os conflitos do arquiteto com os determinísticos e grava plano_conferido', async () => {
  const repo = repoCom({ arquitetura: true, html: plano('docs/arquitetura/arquitetura.json') });
  const { executar, chamadas } = falso(() => ({ ok: true, resultado: { papel: 'arquiteto', status: 'ok', resumo: 'reprovado', veredito: 'reprovado', gaps: [{ descricao: 'rota com regra de negócio', regra: 'módulo rotas só HTTP', evidencia: 'T1.1' }] } }));
  const r = await conferirPlanoRodando(repo, {}, 'cad', { executar });
  assert.equal(r.ok, false);
  assert.equal(r.veredito, 'reprovado');
  assert.equal(r.conflitos.length, 2, JSON.stringify(r.conflitos)); // 1 do hub (dev altera a arquitetura) + 1 do arquiteto
  assert.deepEqual(r.conflitos.at(-1), { item: 'T1.1', regra: 'módulo rotas só HTTP', descricao: 'rota com regra de negócio' });
  assert.match(r.conflitos[0].regra, /nunca altera a arquitetura/);
  assert.equal(chamadas[0].papel, 'arquiteto');
  assert.deepEqual(chamadas[0].permissoes.escrita, [chamadas[0].runDir], 'arquiteto só escreve no run');
  assert.match(chamadas[0].prompt, /O hub já achou, sem você/);
  const ev = eventos(repo).find((e) => e.tipo === 'plano_conferido');
  assert.equal(ev.ok, false);
  assert.equal(ev.conflitos, 2);
});

test('conferir --rodar: arquiteto aprova e plano limpo dá ok; arquiteto que não roda não aprova', async () => {
  const repo = repoCom({ arquitetura: true });
  const aprova = await conferirPlanoRodando(repo, {}, 'cad', { executar: falso(() => ({ ok: true, resultado: { status: 'ok', veredito: 'aprovado', gaps: [], resumo: 'sem conflito' } })).executar });
  assert.equal(aprova.ok, true);
  assert.deepEqual(aprova.conflitos, []);
  const cai = await conferirPlanoRodando(repo, {}, 'cad', { executar: falso(() => ({ ok: false, erro: 'api caiu' })).executar });
  assert.equal(cai.ok, false);
  assert.match(cai.erro, /arquiteto não conferiu.*api caiu/);
  const semGap = await conferirPlanoRodando(repo, {}, 'cad', { executar: falso(() => ({ ok: true, resultado: { status: 'ok', veredito: 'reprovado', gaps: [], resumo: 'camada errada' } })).executar });
  assert.equal(semGap.ok, false);
  assert.equal(semGap.conflitos[0].descricao, 'camada errada');
});

test('conferir --rodar: sem arquitetura.json pula e não roda o arquiteto', async () => {
  const repo = repoCom();
  const { executar, chamadas } = falso(() => { throw new Error('não devia rodar'); });
  const r = await conferirPlanoRodando(repo, {}, 'cad', { executar });
  assert.equal(r.ok, true);
  assert.equal(r.pulado, true);
  assert.equal(chamadas.length, 0);
});

test('errosDoArquivoDeStories: vazio, sem aceite e aceite sem prova', () => {
  assert.deepEqual(errosDoArquivoDeStories(STORIES_OK), []);
  assert.match(errosDoArquivoDeStories('')[0], /vazio/);
  assert.match(errosDoArquivoDeStories('## S1\nnada')[0], /nenhum critério/);
  assert.match(errosDoArquivoDeStories('- A1 [prova: teste] a -> b\n- A2 c -> d')[0], /A2/);
});

// Visto na demanda media-lista do projeto de teste: o orquestrador chamou produto e qualidade e pulou o arquiteto.
test('init: função nova só abre com este plano conferido pelo arquiteto', async () => {
  const repo = repoCom({ arquitetura: true });
  const arquiteto = (veredito, gaps = []) => falso(() => ({ ok: true, resultado: { status: 'ok', veredito, gaps, resumo: 'r' } }));
  assert.match(faltaConferencia(repo, 'cad', 'feature'), /ainda não conferiu.*plano conferir cad --rodar/);
  assert.match(faltaConferencia(repo, 'cad', 'enxame'), /ainda não conferiu/);
  assert.equal(faltaConferencia(repo, 'cad', 'bug'), null, 'bug, hotfix e docs não esperam');
  await conferirPlanoRodando(repo, {}, 'cad', arquiteto('reprovado', [{ descricao: 'camada errada' }]));
  assert.match(faltaConferencia(repo, 'cad', 'feature'), /não aprovou/);
  await conferirPlanoRodando(repo, {}, 'cad', arquiteto('aprovado'));
  assert.equal(faltaConferencia(repo, 'cad', 'feature'), null);
  writeFileSync(join(repo, 'docs', 'planos', 'cad', 'plano.html'), plano('src/b.mjs'));
  assert.match(faltaConferencia(repo, 'cad', 'feature'), /mudou depois/);
  assert.equal(faltaConferencia(repoCom(), 'cad', 'feature'), null, 'projeto sem arquitetura.json segue como era');
});

test('conferência: marca de aprovação não pede outra; sem veredito, ou com o plano trocado no meio, não aprova', async () => {
  const repo = repoCom({ arquitetura: true });
  const arq = join(repo, 'docs', 'planos', 'cad', 'plano.html');
  const aprova = () => ({ ok: true, resultado: { status: 'ok', veredito: 'aprovado', gaps: [], resumo: 'r' } });
  await conferirPlanoRodando(repo, {}, 'cad', falso(aprova));
  writeFileSync(arq, plano().replace('data-status="draft"', 'data-status="approved"'));
  assert.equal(faltaConferencia(repo, 'cad', 'feature'), null, 'o dono aprovou as fases: é o mesmo plano');
  const mudo = await conferirPlanoRodando(repo, {}, 'cad', falso(() => ({ ok: true, resultado: { status: 'ok', resumo: 'parece bom' } })));
  assert.equal(mudo.ok, false); assert.match(mudo.erro, /não deu veredito/);
  assert.match(faltaConferencia(repo, 'cad', 'feature'), /não aprovou/);
  const trocado = await conferirPlanoRodando(repo, {}, 'cad', falso(() => { writeFileSync(arq, plano('src/outro.mjs')); return aprova(); }));
  assert.equal(trocado.ok, false); assert.match(trocado.erro, /mudou enquanto/);
});

test('projeto com arquitetura: função nova sem plano.html não abre', () => {
  const repo = repoCom({ arquitetura: true });
  assert.match(faltaConferencia(repo, 'outra', 'feature'), /falta o plano .*docs\/planos\/outra\/plano\.html/);
  assert.equal(faltaConferencia(repo, 'outra', 'bug'), null);
});

// O prompt do produto e o plano aceitam `regressao`; o arquivo de stories e a entrega recusavam.
test('stories: critério de preservação (regressao) é uma forma de prova válida', () => {
  const s = '## S1 — x\n- A1 [prova: teste] a -> b\n- A2 [prova: regressao] os defaults continuam iguais\n- A3 [prova: regressão] idem\n';
  assert.deepEqual(errosDoArquivoDeStories(s), []);
  assert.match(errosDoArquivoDeStories('- A1 [prova: olho] a -> b')[0], /teste, tela, regressao/);
  const r = (prova) => validarObjeto({ papel: 'produto', status: 'ok', arquivos: [], stories: [{ id: 'S1', aceite: [{ id: 'A1', criterio: 'c', prova }] }] }, 'produto');
  for (const p of PROVAS) assert.equal(r(p).ok, true, p);
  assert.match(r('olho').motivo, /prova do aceite deve ser teste, tela, regressao/);
});

test('o arquiteto sabe o que não é mudança de estrutura, e que o teste de aceite não é do plano', async () => {
  const { chamadas, executar } = falso(() => ({ ok: false, erro: 'x' }));
  await conferirPlanoRodando(repoCom({ arquitetura: true }), {}, 'cad', { executar });
  assert.match(chamadas[0].prompt, /mais uma função, tela, rota ou componente\), não é mudança de estrutura/);
  assert.match(chamadas[0].prompt, /testes de aceite são do papel qualidade/);
});

test('plano --rodar respeita a parada geral do dono', () => {
  const repo = repoCom({ arquitetura: true });
  execFileSync('git', ['init', '-q'], { cwd: repo, windowsHide: true });
  writeFileSync(join(repo, '.agy-sdlc', 'parada.json'), JSON.stringify({ desde: new Date().toISOString(), modo: 'imediata', motivo: 'teste' }));
  const hub = join(import.meta.dirname, '..', 'plugin', 'hub', 'agy-hub.mjs');
  for (const acao of ['stories', 'conferir']) {
    const r = spawnSync(process.execPath, [hub, 'plano', acao, 'cad', '--rodar', '--repo', repo], { cwd: repo, encoding: 'utf8', windowsHide: true, timeout: 30000 });
    assert.match(r.stdout, /"ok":false.*parada geral/, `${acao}: ${r.stdout}${r.stderr}`);
  }
});
