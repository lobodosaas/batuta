// E4/E1 A12–A15: autonomia "escura": aprovar intent e SPEC, rodada extra no teto, entrega automática em dev, ocioso > 15 min.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { executar, lerLaco, marcarOcioso, OCIOSO_MAX, passo, registrarEntrega } from '../plugin/hub/lib/laco.mjs';
import { pendencias } from '../plugin/hub/lib/ausente.mjs';
import { gravarModoAutonomia } from '../plugin/hub/lib/autonomia.mjs';
import { gates } from '../plugin/hub/lib/entrega.mjs';
import { aprovadoPeloDono } from '../plugin/hub/lib/aprovacao.mjs';
import { lerTeam, transicionar } from '../plugin/hub/lib/pipeline.mjs';
import { pausar } from '../plugin/hub/lib/freios.mjs';
import { lerJsonl } from '../plugin/hub/lib/util.mjs';

const AGORA = new Date(2026, 11, 8, 12, 0, 0).getTime();
const MIN = 60000;
const repoNovo = (team = {}) => {
  const repo = mkdtempSync(join(tmpdir(), 'agy-e4-escura-'));
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ laco: 'hub', pr_base: 'dev', ...team }));
  return repo;
};
const demanda = (repo, slug, p) => {
  mkdirSync(join(repo, 'specs', slug), { recursive: true });
  writeFileSync(join(repo, 'specs', slug, 'pipeline.json'), JSON.stringify({ slug, estado: 'rodando', estagio: 'build', estagios: ['build', 'review', 'aprovar'], tentativa_build: 1, historico: [], base: 'dev', atualizado: new Date(AGORA - 60 * MIN).toISOString(), ...p }));
};
const intent = (repo, slug, texto) => { mkdirSync(join(repo, 'intent'), { recursive: true }); writeFileSync(join(repo, 'intent', `${slug}.md`), texto); };
const spec = (repo, slug, status) => { mkdirSync(join(repo, 'specs', slug), { recursive: true }); writeFileSync(join(repo, 'specs', slug, 'SPEC.md'), `# SPEC\nStatus: ${status}\n`); };
const acoes = (repo, opts = {}) => passo(repo, AGORA, { freios: () => null, lerTrava: () => null, ...opts });

test('A12: pendências da escura: SPEC em rascunho e intent de autor confiável são do orquestrador; os de fora não', () => {
  const repo = repoNovo({ autonomia: 'escura' });
  intent(repo, 'meu', '# Intent: meu\nStatus: draft\n');
  intent(repo, 'fora', '# Intent: fora\nOrigem: github #4\nStatus: draft\n');
  intent(repo, 'pronto', '# Intent: pronto\nStatus: approved\n');
  spec(repo, 'pronto', 'draft');
  const itens = pendencias(repo, null, { plano: true });
  assert.ok(itens.some((i) => i.slug === 'meu' && /intent em rascunho/.test(i.situacao)));
  assert.ok(itens.some((i) => i.slug === 'pronto' && /SPEC em rascunho/.test(i.situacao)), 'o orquestrador aprova a SPEC');
  assert.ok(!itens.some((i) => i.slug === 'fora'), 'intent de fora continua com o dono');

  // no modo plano, nada disso é do orquestrador
  const plano = repoNovo({ autonomia: 'plano' });
  intent(plano, 'meu', '# Intent: meu\nStatus: draft\n'); intent(plano, 'pronto', '# Intent: pronto\nStatus: approved\n'); spec(plano, 'pronto', 'draft');
  assert.deepEqual(pendencias(plano, null, { plano: true }), []);
});

// Visto no jundrun-mobile: dois pedidos entregues antes da fábrica apareciam como rascunho, e na escura seriam refeitos.
test('pedido encerrado (entregue por fora, cancelado, substituído) não é rascunho nem trabalho', () => {
  const repo = repoNovo({ autonomia: 'escura' }); mkdirSync(join(repo, 'intent'), { recursive: true });
  const status = { a: 'delivered', b: 'entregue (PR #5)', c: 'cancelled', d: 'Concluído', e: 'draft', f: 'delivered-soon', g: 'pronto' };
  for (const [slug, s] of Object.entries(status)) writeFileSync(join(repo, 'intent', `${slug}.md`), `---\nstatus: ${s}\n---\n\n# Intent: ${slug}\n`);
  assert.deepEqual(pendencias(repo, null, { plano: true }).filter((i) => i.situacao === 'intent em rascunho').map((i) => i.slug).sort(), ['e', 'f', 'g'], 'na dúvida, continua aparecendo');
});

test('A12: com autonomia_externos o laço aprova o intent de fora; sem a chave, não', async () => {
  const sem = repoNovo({ autonomia: 'escura' });
  intent(sem, 'fora', '# Intent: fora\nOrigem: github #4\nStatus: draft\n');
  assert.deepEqual(acoes(sem).filter((a) => a.acao === 'aprovar_intent'), []);
  const com = repoNovo({ autonomia: { modo: 'escura', externos: true } });
  intent(com, 'fora', '# Intent: fora\nOrigem: github #4\nStatus: draft\n');
  const a = acoes(com).filter((x) => x.acao === 'aprovar_intent');
  assert.equal(a.length, 1);
  await executar(com, a, {});
  assert.match(readFileSync(join(com, 'intent', 'fora.md'), 'utf8'), /^Status: approved/m);
  assert.equal(aprovadoPeloDono(com, 'fora'), true);
  const plano = repoNovo({ autonomia: { modo: 'plano', externos: true } });
  intent(plano, 'fora', '# Intent: fora\nOrigem: github #4\nStatus: draft\n');
  assert.deepEqual(acoes(plano).filter((x) => x.acao === 'aprovar_intent'), [], 'a chave só vale na escura');
});

const teto = { rodada: 3, max: 3, abertos: 2 };
const resultadoTeto = { resultado: 'fail', teto, gaps: [{ dono: 'dev-1', descricao: 'k1' }], motivo: 'teto de rodadas de revisão (3)', inicio: 'x' };
const pipelineDeTeto = () => ({ slug: 'a', estado: 'rodando', estagio: 'review', estagios: ['build', 'review', 'aprovar'], tentativa_build: 3, historico: [] });

test('A13: na escura o teto de revisão dá uma rodada extra sozinho; a segunda vai ao dono', () => {
  const repo = repoNovo({ autonomia: 'escura' });
  const team = lerTeam(repo);
  const p = transicionar(repo, pipelineDeTeto(), team, resultadoTeto);
  assert.equal(p.estado, 'rodando');
  assert.equal(p.estagio, 'build');
  assert.equal(p.rodadas_extra, 1);
  assert.equal(p.revisao_teto, undefined);
  assert.equal(p.tentativa_build, 4);
  assert.ok(lerJsonl(join(repo, '.agy-sdlc', 'eventos.jsonl')).some((e) => e.tipo === 'rodada_extra_auto'));
  const p2 = transicionar(repo, { ...p, estagio: 'review', estado: 'rodando' }, team, resultadoTeto);
  assert.equal(p2.estado, 'bloqueado');
  assert.ok(p2.revisao_teto, 'a segunda vez é do dono');
});

test('A13: no modo plano o teto vai direto ao dono (como antes)', () => {
  const repo = repoNovo({ autonomia: 'plano' });
  const p = transicionar(repo, pipelineDeTeto(), lerTeam(repo), resultadoTeto);
  assert.equal(p.estado, 'bloqueado');
  assert.ok(p.revisao_teto);
  assert.equal(p.rodadas_extra, undefined);
});

const concluida = (extra = {}) => ({ estado: 'concluido', estagio: 'fim', base: 'dev', ...extra });

test('A14: concluída na base dev é entregue pelo laço; main, área protegida, freio e entrega feita, não', async () => {
  const repo = repoNovo({ autonomia: 'escura' });
  demanda(repo, 'a', concluida());
  demanda(repo, 'principal', concluida({ base: 'main' }));
  demanda(repo, 'dono', concluida({ espera_dono: { motivo: 'toca área protegida' } }));
  demanda(repo, 'feita', concluida({ entrega: { quando: 'x' } }));
  const a = acoes(repo);
  assert.deepEqual(a.map((x) => [x.slug, x.acao]), [['a', 'entregar']]);
  const chamadas = [];
  const r = await executar(repo, a, { entregar: (_r, slug) => { chamadas.push(slug); return { ok: true }; } });
  assert.deepEqual(chamadas, ['a']);
  assert.equal(r[0].executado, true);
  assert.equal(lerLaco(repo).entregas.a.n, 1);

  // freio: pausa bloqueia
  pausar(repo, { tipo: 'bloqueios', motivo: 'x', escopo: 'entregas' }, AGORA);
  assert.deepEqual(acoes(repo).map((x) => [x.slug, x.acao]), [['a', 'nada']]);
});

test('main só é entregue sem o dono quando ele libera: gates, laço e pendências concordam', () => {
  const p = { slug: 'principal', estado: 'concluido', estagios: [], historico: [] };
  const barra = (team) => gates(p, { base: 'main', plano: true, team }).filter((f) => /main\/master/.test(f)).length;
  const liberado = { modo: 'escura', main: true };
  assert.deepEqual([barra({ autonomia: 'escura' }), barra({ autonomia: { modo: 'escura' } }), barra({ autonomia: { modo: 'escura', main: 'sim' } }), barra({ autonomia: liberado })], [1, 1, 1, 0]);
  for (const [autonomia, esperado] of [['escura', []], [liberado, [['principal', 'entregar']]]]) {
    const repo = repoNovo({ autonomia });
    demanda(repo, 'principal', concluida({ base: 'main' }));
    assert.deepEqual(acoes(repo).map((x) => [x.slug, x.acao]), esperado);
    assert.equal(pendencias(repo, null, { plano: true }).some((i) => /entregar/.test(i.instrucao)), esperado.length > 0);
  }
  // Só o dono liga e desliga, e trocar o modo não mexe na liberação.
  const repo = repoNovo({ autonomia: 'plano' }); const arq = join(repo, '.agy-sdlc', 'team.json');
  const ler = () => JSON.parse(readFileSync(arq, 'utf8'));
  gravarModoAutonomia(repo, 'escura', ler(), { main: true });
  assert.deepEqual(ler().autonomia, { modo: 'escura', main: true });
  gravarModoAutonomia(repo, 'plano', ler());
  assert.deepEqual(ler().autonomia, { modo: 'plano', main: true });
  gravarModoAutonomia(repo, 'escura', ler(), { main: false });
  assert.equal(ler().autonomia.main, false);
});

test('A14: duas entregas sem sucesso acordam o orquestrador; no modo plano o laço não entrega', () => {
  const repo = repoNovo({ autonomia: 'escura' });
  demanda(repo, 'a', concluida());
  const atualizado = new Date(AGORA - 60 * MIN).toISOString();
  registrarEntrega(repo, 'a', atualizado); registrarEntrega(repo, 'a', atualizado);
  const a = acoes(repo);
  assert.deepEqual([a[0].acao, a[0].motivo], ['acordar_orq', 'entrega_falhou']);
  const plano = repoNovo({ autonomia: 'plano' });
  demanda(plano, 'a', concluida());
  assert.deepEqual(acoes(plano), []);
});

test('A15: ocioso há mais de 15 min acorda o orquestrador; menos de 15, não; só na escura; no máximo 3 vezes', async () => {
  const repo = repoNovo({ autonomia: 'escura' });
  demanda(repo, 'a', { estagio: 'review' }); // review é do orquestrador neste teste
  const opts = { estagiosHub: ['build'] };
  const a = acoes(repo, opts);
  assert.deepEqual([a[0].acao, a[0].motivo], ['acordar_orq', 'ocioso']);
  const acordou = [];
  await executar(repo, a, { acordar: async (texto) => { acordou.push(texto); return true; } });
  assert.match(acordou[0], /parada há mais de 15 min/);
  assert.equal(lerLaco(repo).ociosos.a.n, 1);
  // logo depois (< 15 min do último aviso): quieto
  assert.equal(passo(repo, Date.now(), { freios: () => null, lerTrava: () => null, ...opts })[0].acao, 'nada');

  const recente = repoNovo({ autonomia: 'escura' });
  demanda(recente, 'a', { estagio: 'review', atualizado: new Date(AGORA - 5 * MIN).toISOString() });
  assert.equal(acoes(recente, opts)[0].acao, 'nada');

  const plano = repoNovo({ autonomia: 'plano' });
  demanda(plano, 'a', { estagio: 'review' });
  assert.equal(acoes(plano, opts)[0].acao, 'nada');

  // teto: 3 avisos por versão, espaçados de 15 min
  const teto3 = repoNovo({ autonomia: 'escura' });
  demanda(teto3, 'a', { estagio: 'review' });
  const versao = new Date(AGORA - 60 * MIN).toISOString();
  for (let i = 0; i < OCIOSO_MAX; i++) marcarOcioso(teto3, 'a', versao, AGORA - (OCIOSO_MAX + 1 - i) * 20 * MIN);
  assert.equal(acoes(teto3, opts)[0].acao, 'nada');
  assert.ok(existsSync(join(teto3, '.agy-sdlc', 'laco.json')));
});

test('A15: estágio com trava viva, freio e infra aguardando não são ociosidade', () => {
  const repo = repoNovo({ autonomia: 'escura' });
  demanda(repo, 'a', {});
  assert.equal(acoes(repo, { lerTrava: () => ({ pid: process.pid, vivo: true }) })[0].acao, 'nada');
  demanda(repo, 'b', { estado: 'aguardando_infra', infra: { proxima: new Date(AGORA + 10 * MIN).toISOString() } });
  assert.equal(acoes(repo, { lerTrava: () => ({ pid: process.pid, vivo: true }) }).find((x) => x.slug === 'b').acao, 'nada');
});

test('N6: aprovar_intent é idempotente: já aprovado e registrado não regrava nem repete o evento', async () => {
  const repo = repoNovo({ autonomia: { modo: 'escura', externos: true } });
  intent(repo, 'fora', '# Intent: fora\nOrigem: github #4\nStatus: draft\n');
  const a = acoes(repo).filter((x) => x.acao === 'aprovar_intent');
  assert.equal(a.length, 1);
  const r1 = await executar(repo, a, {});
  assert.equal(r1[0].executado, true);
  const arq = join(repo, '.agy-sdlc', 'intents-aprovados.json');
  const antes = readFileSync(arq, 'utf8');
  const r2 = await executar(repo, a, {}); // a mesma ação de novo (plano velho)
  assert.equal(r2[0].executado, false);
  assert.match(r2[0].detalhe, /já aprovado/);
  assert.equal(readFileSync(arq, 'utf8'), antes, 'o registro não é regravado');
});
