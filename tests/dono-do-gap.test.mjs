// A revisão devolve cada problema a quem pode escrever o arquivo. Visto na demanda maximo-lista do projeto de teste: os gaps eram de
// docs/arquitetura/arquitetura.json, foram ao dev, que é proibido de mexer ali, e a demanda bloqueou.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { arquivosDoGap, desviarAoDono, donoDoGap, proximoDaVolta } from '../plugin/hub/lib/dono-do-gap.mjs';
import { refazerIntegracao, reprovacoesSeguidas } from '../plugin/hub/lib/convergencia.mjs';
import { inicioDaFase } from '../plugin/hub/lib/barreira-fase.mjs';
import { TEAM_PADRAO, transicionar } from '../plugin/hub/lib/pipeline.mjs';
import { gerarDoPlano, lerPlano } from '../plugin/hub/lib/plano.mjs';
import { promptCorrecao, promptGerente, promptLente, promptReviewer, secaoRespostasDev } from '../plugin/hub/lib/prompts.mjs';
import { retomarDemanda } from '../plugin/hub/lib/retomar.mjs';
import { lerOrientacao } from '../plugin/hub/lib/orientacao.mjs';
import { arquivosDaSpec } from '../plugin/hub/lib/freios.mjs';
import { agentesDoEstagio } from '../plugin/hub/lib/vagas.mjs';
import { lerJsonl } from '../plugin/hub/lib/util.mjs';
import { git, projetoHub } from './projeto-hub.mjs';

const ARQ = 'docs/arquitetura/arquitetura.json';
const DO_ARQUITETO = { dono: 'dev-1', lente: 'conformidade', evidencia: `${ARQ}:15-16,31-32`, descricao: 'registra media, fora do pedido', item: 'K1' };
const DA_QUALIDADE = { dono: '*', evidencia: 'tests/aceite/soma.aceite.test.mjs:9', descricao: 'asserção fraca', item: 'K2' };
const DO_DEV = { dono: 'dev-1', evidencia: 'src/soma.mjs:3', descricao: 'soma errada', item: 'K3' };
const TEAM = { ...TEAM_PADRAO, qualidade: { pasta: 'tests/aceite', cmd: 'node --test' } };
const repoVazio = (team = TEAM) => { const r = mkdtempSync(join(tmpdir(), 'agy-dono-')); mkdirSync(join(r, '.agy-sdlc'), { recursive: true }); mkdirSync(join(r, 'specs', 'x'), { recursive: true }); writeFileSync(join(r, '.agy-sdlc', 'team.json'), JSON.stringify(team)); return r; };
const noReview = (extra = {}) => ({ slug: 'x', estado: 'rodando', estagio: 'review', estagios: ['aceite', 'build', 'review', 'aprovar'], tentativa_build: 1, historico: [], ...extra });
const reprova = (repo, p, gaps, team = TEAM) => transicionar(repo, p, team, { resultado: 'fail', motivo: 'reprovada', inicio: 'a', run: null, commit_revisado: 'abc', gaps });
const passa = (repo, p, team = TEAM) => transicionar(repo, p, team, { resultado: 'pass', inicio: 'a' });

test('dono do gap: vem do arquivo da evidência, não do nome que o revisor escreveu', () => {
  assert.deepEqual(arquivosDoGap(DO_ARQUITETO), [ARQ]);
  assert.deepEqual(arquivosDoGap({ evidencia: '`src/a.mjs:3` e docs/adr/0001-x.md:2; ./src/b.ts#L9' }), ['src/a.mjs', 'docs/adr/0001-x.md', 'src/b.ts']);
  assert.deepEqual(arquivosDoGap({ evidencia: `${ARQ}:31 (Object.is, 1.5)` }), [ARQ], 'com arquivo:linha, o resto do texto não vira arquivo');
  assert.deepEqual(arquivosDoGap({ evidencia: 'https://x.dev/a.html e nada mais' }), []);
  assert.equal(donoDoGap(DO_ARQUITETO, 'tests/aceite'), 'arquiteto');
  assert.equal(donoDoGap({ evidencia: 'docs/adr/0008-x.md:1' }), 'arquiteto');
  assert.equal(donoDoGap(DA_QUALIDADE, 'tests/aceite/'), 'qualidade');
  assert.equal(donoDoGap(DA_QUALIDADE, null), 'dev', 'projeto sem suíte de aceite');
  assert.equal(donoDoGap(DO_DEV, 'tests/aceite'), 'dev');
  assert.equal(donoDoGap({ evidencia: `${ARQ}:3; src/a.mjs:9` }), 'dev', 'aponta código também: o conserto costuma ser lá');
  assert.equal(donoDoGap({ evidencia: 'docs/progress.md:3' }), 'dev');
  assert.equal(donoDoGap({ dono: 'arquiteto', descricao: 'sem evidência' }), 'arquiteto', 'o orquestrador pode dizer');
  assert.equal(donoDoGap({ descricao: 'sem evidência' }), 'dev');
});

test('reprovação mista: arquiteto, depois qualidade, depois o dev, cada um só com o que é dele', () => {
  const repo = repoVazio();
  let p = reprova(repo, noReview(), [DO_ARQUITETO, DA_QUALIDADE, DO_DEV]);
  assert.equal(p.estagio, 'arquitetura');
  assert.equal(p.estado, 'rodando');
  assert.deepEqual(p.gaps_arquitetura.map((g) => [g.item, g.dono]), [['K1', 'arquiteto']]);
  assert.deepEqual(p.gaps_pendentes.map((g) => g.item), ['K3']);
  assert.ok(p.estagios.includes('arquitetura'), 'a demanda não tinha o estágio');
  assert.equal(lerJsonl(join(repo, '.agy-sdlc', 'eventos.jsonl')).filter((e) => e.tipo === 'volta_ao_dono').length, 1);
  p = passa(repo, p);
  assert.equal(p.estagio, 'aceite');
  assert.equal(p.gaps_arquitetura, undefined);
  assert.deepEqual(p.gaps_aceite.map((g) => [g.item, g.dono]), [['K2', 'qualidade']]);
  p.gaps_aceite = [{ dono: 'qualidade', descricao: 'o hub não viu vermelho' }];
  p = transicionar(repo, p, TEAM, { resultado: 'fail', motivo: 'sem prova', gaps: p.gaps_aceite, inicio: 'a' });
  assert.equal(p.estagio, 'aceite', 'a rodada da qualidade que não fecha continua com ela');
  delete p.gaps_aceite; // o estágio apaga ao provar
  p = passa(repo, p);
  assert.equal(p.estagio, 'build');
  assert.equal(p.so_conferir, undefined, 'há o que o dev corrigir');
  assert.deepEqual(p.gaps_pendentes.map((g) => g.item), ['K3']);
  assert.equal(p.volta_dono, undefined);
  p = passa(repo, p);
  assert.equal(p.estagio, 'review');
});

test('só do arquiteto: o build seguinte só confere, e a reprovação não conta para jogar fora o trabalho do dev', () => {
  const repo = repoVazio();
  let p = reprova(repo, noReview(), [DO_ARQUITETO]);
  assert.equal(reprovacoesSeguidas(p), 0);
  p = transicionar(repo, p, TEAM, { resultado: 'fail', motivo: 'sem ADR', gaps: p.gaps_arquitetura, inicio: 'a' });
  assert.equal(reprovacoesSeguidas(p), 0, 'nem a rodada que o arquiteto não fechou');
  p = passa(repo, p);
  assert.equal(p.estagio, 'build');
  assert.equal(p.so_conferir, true);
  assert.equal(agentesDoEstagio(repo, { ...p, slug: 'x' }, TEAM), 1);
  p = passa(repo, p);
  assert.equal(p.so_conferir, undefined);
  assert.equal(p.estagio, 'review');
  p = reprova(repo, p, [DO_DEV]);
  assert.equal(p.estagio, 'build');
  assert.equal(reprovacoesSeguidas(p), 1, 'a primeira que é do dev');
});

test('sem estágio de aceite na demanda, o que é da suíte continua com o dev; só código não desvia', () => {
  const semAceite = { estagios: ['build', 'review'], gaps_pendentes: [DA_QUALIDADE], estagio: 'build' };
  assert.equal(desviarAoDono(semAceite, 'tests/aceite'), null);
  assert.equal(semAceite.estagio, 'build');
  const nomeado = { estagios: ['build', 'review'], gaps_pendentes: [{ ...DO_ARQUITETO }, { dono: 'qualidade', descricao: 'x' }], estagio: 'build' };
  assert.equal(desviarAoDono(nomeado, null), 'arquitetura');
  assert.equal(nomeado.gaps_pendentes[0].dono, '*', 'dono que o build não conhece vira de todos');
  const p = { estagios: ['build', 'review'], gaps_pendentes: [DO_DEV], estagio: 'build' };
  assert.equal(desviarAoDono(p, 'tests/aceite'), null);
  assert.deepEqual(proximoDaVolta({ gaps_pendentes: [] }), 'build');
});

test('retomar: demanda parada com item do arquiteto na mão do dev volta pelo arquiteto', () => {
  const repo = repoVazio();
  const parada = { ...noReview(), estagio: 'build', estado: 'bloqueado', motivo: 'dev-1 bloqueado', gaps_pendentes: [{ ...DO_ARQUITETO, origem: 'review' }] };
  writeFileSync(join(repo, 'specs', 'x', 'pipeline.json'), JSON.stringify(parada));
  assert.equal(retomarDemanda(repo, 'x', { motivo: 'teste' }).estagio, 'arquitetura');
  const p = JSON.parse(readFileSync(join(repo, 'specs', 'x', 'pipeline.json'), 'utf8'));
  assert.equal(p.gaps_arquitetura.length, 1);
  assert.deepEqual(p.gaps_pendentes, []);
});

test('recomeço do zero: some o código do dev; a arquitetura, a ADR e o teste de aceite corrigidos ficam', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-dono-refazer-'));
  const gravar = (f, t) => { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), t); };
  const commit = (m) => { git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', m); return git(dir, 'rev-parse', 'HEAD'); };
  git(dir, 'init', '-q', '-b', 'main');
  gravar(ARQ, '{"v":1}\n'); gravar('docs/adr/0001-velha.md', 'velha\n'); commit('init');
  git(dir, 'checkout', '-q', '-b', 'feat/x');
  gravar('tests/aceite/a.test.mjs', 'fraco\n'); const aceite1 = commit('aceite');
  gravar('src/a.mjs', 'tentativa 1\n'); commit('dev');
  gravar(ARQ, '{"v":2}\n'); gravar('docs/adr/0002-nova.md', 'nova\n'); git(dir, 'rm', '-q', 'docs/adr/0001-velha.md'); commit('arquiteto');
  gravar('tests/aceite/a.test.mjs', 'forte\n'); const aceite2 = commit('qualidade');
  git(dir, 'checkout', '-q', 'main'); gravar('docs/adr/0003-da-base.md', 'outra demanda\n'); commit('base andou'); git(dir, 'checkout', '-q', 'feat/x');
  const p = { slug: 'x', commit_inicial: 'nunca', aceite: { chave: 'unica', pasta: 'tests/aceite', commit: aceite2, piso: aceite1 }, historico: [{ estagio: 'aceite', resultado: 'pass' }, { estagio: 'aceite', resultado: 'pass' }] };
  assert.equal(inicioDaFase(p, null), aceite1);
  const r = refazerIntegracao(dir, p, 'main');
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.alvo, aceite1);
  assert.ok(!existsSync(join(dir, 'src', 'a.mjs')), 'a abordagem do dev foi fora');
  assert.equal(readFileSync(join(dir, ARQ), 'utf8'), '{"v":2}\n');
  assert.ok(existsSync(join(dir, 'docs', 'adr', '0002-nova.md')));
  assert.ok(!existsSync(join(dir, 'docs', 'adr', '0001-velha.md')));
  assert.ok(existsSync(join(dir, 'docs', 'adr', '0003-da-base.md')), 'o que a base trouxe não é apagado');
  assert.equal(readFileSync(join(dir, 'tests', 'aceite', 'a.test.mjs'), 'utf8'), 'forte\n');
  assert.match(git(dir, 'log', '--format=%s'), /docs\(x\): ADR e arquitetura/, 'plano.mjs acha o arquiteto por este texto');
});

test('SPEC gerada lista a tarefa do arquiteto; o dev não ganha arquivo dela', () => {
  const html = `<!doctype html><html><body data-slug="x" data-intent="intent/x.md"><h1>X</h1><section id="objetivo"><p>o</p></section>
<div class="phase" data-fase="1" data-status="approved"><h2>Fase 1</h2><ul>
<li data-id="T1.1" data-tipo="tarefa" data-dono="dev-1" data-arquivos="src/x.mjs"><code class="status">[]</code> Implementar</li>
<li data-id="T1.2" data-tipo="tarefa" data-dono="arquiteto" data-arquivos="docs/adr/0008-x.md, ${ARQ}"><code class="status">[]</code> Registrar o módulo</li>
<li data-id="A1" data-tipo="aceite" data-prova="teste"><code class="status">[]</code> chamar x → 1</li></ul></div></body></html>`;
  const { spec, tarefas } = gerarDoPlano(lerPlano(html), 'abc');
  assert.deepEqual(arquivosDaSpec(spec), ['src/x.mjs', 'docs/adr/0008-x.md', ARQ]);
  assert.match(spec, new RegExp(`\\| ${ARQ} \\| arquiteto \\| Registrar o módulo \\|`));
  assert.deepEqual(Object.keys(tarefas), ['dev-1']);
  assert.doesNotMatch(tarefas['dev-1'], /docs\/adr/);
});

test('a orientação do orquestrador chega na correção que retoma a conversa, e a revisão lê a resposta de quem corrigiu', () => {
  const itens = [{ id: 'K1', evidencia: 'a:1', texto: 't' }];
  assert.match(promptCorrecao({ itens, resultado: '/r', orientacao: 'K1 não pede mudança sua' }), /## Orientação do orquestrador\nK1 não pede mudança sua/);
  assert.doesNotMatch(promptCorrecao({ itens, resultado: '/r' }), /Orientação do orquestrador/);
  assert.match(secaoRespostasDev({ arquiteto: [{ id: 'K1', feito: false, motivo: 'o plano pede este módulo' }] }), /- arquiteto K1: diz que não fez \(o plano pede este módulo\)/);
});

// Visto com o gerente (Codex) no projeto de teste: ele reprovou a fase porque a SPEC dela e o teste de aceite estavam no diff.
test('quem revisa sabe o que no diff não é de dev', () => {
  const o = { slug: 's', wt: '/w', spec: '/s', base: 'x', tarefas: [{ n: 1, resumo: 'r', texto: '' }], resultado: '/r', licoes: [], orientacao: '' };
  const pedidos = [promptReviewer(o), promptReviewer({ ...o, rodada: 2, desde: 'abc', checklist: [] }), promptLente('testes', o), promptGerente({ ...o, modo: 'revisao', mae: 'm', fase: 'f1', hub: '/h', repo: '/p' })];
  for (const p of pedidos) assert.match(p, /não são de dev e não contam como arquivo fora do pedido: `specs\/`.*suíte de aceite \(papel qualidade\)/);
  assert.doesNotMatch(promptGerente({ ...o, modo: 'vigia', mae: 'm', fase: 'f1', hub: '/h', repo: '/p' }), /fora do pedido/);
});

// Visto no projeto de teste: o orquestrador explicou o engano do gerente na orientação da demanda-mãe, e nenhuma fase a leu.
test('orientação: a fase lê a da mãe e a dela, e o gerente também a recebe', () => {
  const repo = repoVazio();
  const gravar = (slug, t) => { mkdirSync(join(repo, 'specs', slug), { recursive: true }); writeFileSync(join(repo, 'specs', slug, 'orientacao.md'), t); };
  const fase = { slug: 'x--f1', fase_de: 'x' };
  assert.equal(lerOrientacao(repo, fase), '');
  gravar('x', 'da mãe\n'); assert.equal(lerOrientacao(repo, fase), 'da mãe');
  gravar('x--f1', 'da fase\n'); assert.equal(lerOrientacao(repo, fase), 'da mãe\n\nda fase');
  assert.equal(lerOrientacao(repo, { slug: 'x' }), 'da mãe');
  const g = { mae: 'x', fase: 'f1', slug: 'x--f1', wt: '/w', spec: '/s', base: 'b', tarefas: [], resultado: '/r', hub: '/h', repo: '/p', orientacao: 'da mãe' };
  for (const modo of ['revisao', 'conflito', 'correcao', 'destravar']) assert.match(promptGerente({ ...g, modo }), /## Orientação do orquestrador\nda mãe/, modo);
});

// ---------------------------------------------------------------- de ponta a ponta, com agentes falsos
const LEI = (modulos) => `${JSON.stringify({ schema: 1, projeto: 'x', linguagem: 'js', modulos: modulos.map((id) => ({ id, caminhos: [`src/${id}/**`] })), permite: [], ignorar: [] }, null, 2)}\n`;
function comArquitetura(cenario) {
  const t = projetoHub({ iniciar: false, cenario });
  git(t.repo, 'checkout', '-q', 'dev');
  mkdirSync(join(t.repo, 'docs', 'arquitetura'), { recursive: true });
  writeFileSync(join(t.repo, ARQ), LEI(['lib', 'media']));
  git(t.repo, 'add', ARQ); git(t.repo, 'commit', '-q', '-m', 'lei');
  git(t.repo, 'checkout', '-q', 'main');
  assert.equal(t.hub('init', 'todo', '--adw', 'hotfix').ok, true);
  return t;
}
const itensOk = { checklist: [{ id: 'K1', status: 'feito', evidencia: `${ARQ}:3` }], gaps: [], veredito: 'aprovado' };

const ADR = 'docs/adr/0002-sem-media.md';
const dosDois = [{ arquivo: ARQ, conteudo: LEI(['lib']) }, { arquivo: ADR, conteudo: '# Sem media\n' }];

test('hub: a revisão reprova a arquitetura, o arquiteto corrige, ninguém acorda o dev, a revisão aprova', { timeout: 300000 }, () => {
  const t = comArquitetura({ entrega: 'canal', escrever: { arquiteto: dosDois }, rodadas_reviewer: [{ veredito: 'reprovado', gaps: [{ dono: 'dev-1', descricao: 'media está fora do pedido', evidencia: `${ARQ}:9-13` }] }, itensOk] });
  const passo = () => t.hub('stage', 'todo');
  assert.equal(passo().resultado, 'pass'); // build 1
  assert.equal(passo().resultado, 'fail'); // review 1
  assert.equal(t.p().estagio, 'arquitetura');
  const semAdr = passo(); // mudou o JSON e esqueceu a ADR: o hub vê aqui, não no build
  assert.equal(semAdr.resultado, 'fail');
  assert.match(semAdr.motivo, /mudou sem ADR/);
  assert.equal(t.p().estagio, 'arquitetura');
  assert.equal(t.p().tentativa_build, 2, 'a rodada do arquiteto não gasta tentativa do dev');
  const pedido = readFileSync(t.run('arquitetura-2', 'arquiteto', 'prompt.md'), 'utf8');
  assert.match(pedido, /- K1 \(docs\/arquitetura\/arquitetura\.json:9-13\): media está fora do pedido/);
  assert.doesNotMatch(pedido, /declara uma ADR/, 'correção não é a tarefa inteira');
  const a = passo();
  assert.equal(a.resultado, 'pass', JSON.stringify(a));
  assert.match(readFileSync(t.run('arquitetura-2b', 'arquiteto', 'prompt.md'), 'utf8'), /mudou sem ADR[\s\S]*- K1 \(/, 'o que faltou e o item da revisão');
  assert.equal(t.p().so_conferir, true);
  const b = passo(); // build 2: só o hub
  assert.equal(b.resultado, 'pass', JSON.stringify(b));
  assert.ok(!existsSync(t.run('build-2', 'dev-1')) && !existsSync(t.run('build-2', 'dev-2')), 'nenhum dev rodou');
  assert.equal(t.fake()['dev-1'], 1);
  const r = passo(); // review 2
  assert.equal(r.resultado, 'pass', JSON.stringify(r));
  assert.match(readFileSync(t.run('review-2', 'reviewer', 'prompt.md'), 'utf8'), /- arquiteto K1: diz que fez, em docs\/adr\/0002-sem-media\.md \(fake arquiteto\)/);
  assert.equal(readFileSync(join(t.repo, '.agy-sdlc', 'wt', 'todo', 'integracao', ARQ), 'utf8'), LEI(['lib']));
});

test('hub: reprovação do arquiteto e de um dev: cada um corrige o seu, e o outro dev não roda', { timeout: 300000 }, () => {
  const gaps = [{ dono: 'dev-1', descricao: 'media está fora do pedido', evidencia: `${ARQ}:9-13` }, { dono: 'dev-2', descricao: 'título errado', evidencia: 'arquivo-dev-2.txt:1' }];
  const t = comArquitetura({ entrega: 'canal', escrever: { arquiteto: dosDois }, rodadas_reviewer: [{ veredito: 'reprovado', gaps }] });
  for (const [i, esperado] of ['pass', 'fail', 'fail', 'pass', 'pass'].entries()) { const r = t.hub('stage', 'todo'); assert.equal(r.resultado, esperado, `${i}: ${JSON.stringify(r)}`); }
  assert.ok(!existsSync(t.run('build-2', 'dev-1')));
  const dev2 = readFileSync(t.run('build-2', 'dev-2', 'prompt.md'), 'utf8');
  assert.match(dev2, /título errado/);
  assert.doesNotMatch(dev2, /fora do pedido/, 'o item do arquiteto não vai ao dev');
  assert.equal(t.p().estagio, 'review');
});

test('hub: o arquiteto que nunca fecha para na 3ª rodada, com o motivo de cada uma', { timeout: 300000 }, () => {
  const t = comArquitetura({ entrega: 'canal', escrever: { arquiteto: [{ arquivo: ARQ, conteudo: '{ quebrado' }] }, rodadas_reviewer: [{ veredito: 'reprovado', gaps: [{ dono: 'dev-1', descricao: 'media está fora do pedido', evidencia: `${ARQ}:9-13` }] }] });
  for (const esperado of ['pass', 'fail', 'fail', 'fail', 'erro']) assert.equal(t.hub('stage', 'todo').resultado, esperado);
  assert.equal(t.p().estado, 'bloqueado');
  assert.match(t.p().motivo, /não fechou em 3 rodadas: 1\) .*inválido.*2\) .*3\) /);
});

test('build: JSON da arquitetura inválido vai ao arquiteto; teste de aceite que falha continua do dev', () => {
  const repo = repoVazio();
  const build = (gaps) => transicionar(repo, { ...noReview(), estagio: 'build' }, TEAM, { resultado: 'fail', motivo: 'x', inicio: 'a', gaps });
  assert.equal(build([{ dono: '*', descricao: 'JSON mudou sem ADR', evidencia: ARQ }]).estagio, 'arquitetura');
  const p = build([{ dono: 'dev-1', descricao: 'teste vermelho', evidencia: 'tests/aceite/soma.aceite.test.mjs:9' }]);
  assert.equal(p.estagio, 'build');
  assert.equal(p.gaps_pendentes.length, 1);
});
