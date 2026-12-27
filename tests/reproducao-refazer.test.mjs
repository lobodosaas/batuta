// Caminho bug sem saída: o hub prova o teste de reprodução só pelo executor de testes e congela o arquivo. Se o teste tem um
// erro que só o verify do projeto pega (tipos, lint), o build nunca passa e o dev não pode corrigir o teste. A saída: o dev
// contesta o teste (reportar_bloqueio tipo "spec" citando a reprodução) e a demanda volta ao estágio reproduzir, sem gastar
// tentativa de build; a prova nova roda contra a mesma base de antes da correção.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { git, projetoHub } from './projeto-hub.mjs';
import { contestaReproducao, devolverAReproducao } from '../plugin/hub/lib/reproducao.mjs';
import { lerTeam, MAX_VOLTAS_REPRODUCAO, transicionar } from '../plugin/hub/lib/pipeline.mjs';
import { promptCorrecao, promptDev, promptReproduzir } from '../plugin/hub/lib/prompts.mjs';

const BUG = 'export const soma = (a, b) => a - b;\n';
const FIX = 'export const soma = (a, b) => a + b;\n';
const CORPO = "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { soma } from '../src/soma.mjs';\n";
// O teste prova o bug, mas traz uma marca que só o verify do projeto recusa (faz o papel do erro de tipo).
const TESTE_COM_ERRO = `${CORPO}// MARCA-PROIBIDA\ntest('soma soma', () => assert.equal(soma(2, 3), 5));\n`;
const TESTE_LIMPO = `${CORPO}test('soma soma', () => assert.equal(soma(2, 3), 5));\n`;
const CMD = 'node --test tests/soma.test.mjs';
// Verify do projeto: roda o teste e uma checagem estática que o executor de testes não faz.
const VERIFY = `node --test tests/soma.test.mjs && node -e "const t=require('fs').readFileSync('tests/soma.test.mjs','utf8');if(t.includes('MARCA-PROIBIDA')){console.error('tests/soma.test.mjs(4,1): error LINT: marca proibida');process.exit(1)}"`;
const SPEC_BUG = '# SPEC\n\nBug: soma subtrai em vez de somar (src/soma.mjs).\n';

const escrever = (raiz, rel, texto) => { mkdirSync(dirname(join(raiz, rel)), { recursive: true }); writeFileSync(join(raiz, rel), texto); };
function projetoDeBug(cenario, time = {}) {
  const t = projetoHub({ cenario, time, spec: SPEC_BUG, slug: 'bug1', adw: 'bug-sem-tela', iniciar: false });
  escrever(t.repo, 'src/soma.mjs', BUG);
  git(t.repo, 'add', 'src'); git(t.repo, 'commit', '-q', '-m', 'bug na base'); git(t.repo, 'branch', '-f', 'dev', 'main');
  const i = t.hub('init', 'bug1', '--adw', 'bug-sem-tela');
  assert.equal(i.ok, true, JSON.stringify(i));
  t.integ = i.integracao;
  return t;
}

test('contestaReproducao: só o bloqueio "spec" de demanda bug que cita a reprodução', () => {
  const p = { adw: 'bug-sem-tela', estagios: ['reproduzir', 'build', 'review', 'aprovar'], reproducao: { teste: 'tests/soma.test.mjs', comando: CMD } };
  const bloqueio = { status: 'bloqueado', bloqueio_tipo: 'spec', bloqueio: 'o teste de reprodução tem erro de tipo na linha 20' };
  assert.equal(contestaReproducao(p, bloqueio), true);
  assert.equal(contestaReproducao(p, { ...bloqueio, bloqueio: 'o teste de reproducao tests/soma.test.mjs não compila' }), true, 'sem acento também');
  assert.equal(contestaReproducao(p, { ...bloqueio, bloqueio_tipo: 'ambiente' }), false);
  assert.equal(contestaReproducao(p, { ...bloqueio, bloqueio: 'a SPEC é ambígua' }), false);
  assert.equal(contestaReproducao({ ...p, reproducao: undefined }, bloqueio), false, 'sem prova registrada não há o que contestar');
  assert.equal(contestaReproducao({ ...p, adw: 'feature', estagios: ['build'] }, bloqueio), false);
});

test('a volta à reprodução não gasta tentativa de build e bloqueia quando passa do teto', { timeout: 300000 }, () => {
  const t = projetoDeBug({ reproduzir: [{ arquivo: 'tests/soma.test.mjs', conteudo: TESTE_COM_ERRO, comando: CMD }] });
  assert.equal(t.hub('stage', 'bug1').resultado, 'pass');
  const team = lerTeam(t.repo);
  const volta = devolverAReproducao('dev-1', { status: 'bloqueado', bloqueio_tipo: 'spec', bloqueio: 'o teste de reprodução tem erro de tipo' }, { inicio: new Date().toISOString(), run: null });
  let p = transicionar(t.repo, t.p(), team, volta);
  assert.equal(p.estagio, 'reproduzir');
  assert.equal(p.estado, 'rodando');
  assert.equal(p.tentativa_build, 1, 'não gasta tentativa de build');
  assert.match(p.gaps_reproducao[0].descricao, /dev-1 diz que o teste de reprodução está errado[\s\S]*erro de tipo/);
  for (let i = 0; i < MAX_VOLTAS_REPRODUCAO; i++) { p.estagio = 'build'; p.estado = 'rodando'; p = transicionar(t.repo, p, team, volta); }
  assert.equal(p.estado, 'bloqueado');
  assert.match(p.motivo, /contestou o teste de reprodução/);
});

test('na esteira: o dev contesta o teste congelado, refaz a reprodução contra a mesma base e o build passa', { timeout: 900000 }, () => {
  const t = projetoDeBug({
    reproduzir: [{ arquivo: 'tests/soma.test.mjs', conteudo: TESTE_COM_ERRO, comando: CMD }, { arquivo: 'tests/soma.test.mjs', conteudo: TESTE_LIMPO, comando: CMD }],
    corrigir: [{ arquivo: 'src/soma.mjs', conteudo: FIX }],
    contestar_reproducao: [2],
  }, { verify: { cmd: VERIFY, timeout_s: 60, trava: false } });

  assert.equal(t.hub('stage', 'bug1').resultado, 'pass', 'a reprodução com a marca prova o bug: o executor não vê a marca');
  const p1 = t.p();
  const base1 = p1.reproducao.base;
  assert.ok(base1, 'a base da prova fica registrada');

  // Build 1: a correção está certa e o teste congelado passa, mas o verify recusa o próprio teste. O gap diz a saída ao dev.
  const b1 = t.hub('stage', 'bug1');
  assert.equal(b1.resultado, 'fail', JSON.stringify(b1));
  // Medido nas demandas c2, ca2 e d1: a tarefa listava o teste como arquivo do dev e nada dizia que ele estava congelado.
  const pedido = readFileSync(t.run(b1.run, 'dev-1', 'prompt.md'), 'utf8');
  assert.match(pedido, /## O teste de reprodução já está pronto e congelado\n`tests\/soma\.test\.mjs`/);
  assert.match(pedido, /Não o edite, nem para acrescentar caso/);
  assert.match(pedido, /reportar_bloqueio/);
  assert.match(JSON.stringify(b1.gaps), /soma\.test\.mjs/);
  assert.match(JSON.stringify(b1.gaps), /reportar_bloqueio[\s\S]*reprodução/, 'o gap do verify que cita o teste congelado ensina a contestar');
  assert.equal(t.p().tentativa_build, 2);

  // Build 2: o dev contesta. A demanda volta ao reproduzir sem gastar outra tentativa.
  const b2 = t.hub('stage', 'bug1');
  assert.equal(b2.resultado, 'fail', JSON.stringify(b2));
  const p2 = t.p();
  assert.equal(p2.estagio, 'reproduzir');
  assert.equal(p2.tentativa_build, 2, 'a contestação não gasta tentativa de build');
  assert.equal(p2.voltas_reproducao, 1);

  // Reproduzir de novo: o teste limpo é provado contra a base de antes da correção (na integração, já corrigida, ele passaria).
  const r2 = t.hub('stage', 'bug1');
  assert.equal(r2.resultado, 'pass', JSON.stringify(r2));
  const p3 = t.p();
  assert.equal(p3.estagio, 'build');
  assert.equal(p3.reproducao.base, base1, 'a mesma base da primeira prova');
  assert.notEqual(p3.reproducao.sha, p1.reproducao.sha, 'o teste congelado agora é o novo');
  assert.equal(readFileSync(join(t.integ, 'tests', 'soma.test.mjs'), 'utf8'), TESTE_LIMPO);
  assert.match(readFileSync(t.run(r2.run, 'dev-1', 'prompt.md'), 'utf8'), /dev-1 diz que o teste de reprodução está errado/);

  // Build 3: com o teste limpo, o verify passa.
  const b3 = t.hub('stage', 'bug1');
  assert.equal(b3.resultado, 'pass', JSON.stringify(b3));
  assert.equal(t.p().estagio, 'review');
});

test('refazer a reprodução com o mesmo teste de antes não prova nada', { timeout: 600000 }, () => {
  const mesmo = { arquivo: 'tests/soma.test.mjs', conteudo: TESTE_COM_ERRO, comando: CMD };
  const t = projetoDeBug({ reproduzir: [mesmo, mesmo] });
  assert.equal(t.hub('stage', 'bug1').resultado, 'pass');
  const team = lerTeam(t.repo);
  const p = transicionar(t.repo, t.p(), team, devolverAReproducao('dev-1', { status: 'bloqueado', bloqueio_tipo: 'spec', bloqueio: 'o teste de reprodução tem erro de tipo' }, { inicio: new Date().toISOString(), run: null }));
  t.gravarP(p);
  const r = t.hub('stage', 'bug1');
  assert.equal(r.resultado, 'fail', JSON.stringify(r));
  assert.match(r.motivo, /igual/);
  assert.equal(t.p().estagio, 'reproduzir');
});

test('promptDev e promptCorrecao: só a demanda com teste de reprodução leva o aviso', () => {
  const base = { slug: 'b', n: 1, tentativa: 1, wt: '/x', spec: '/s', tarefa: 'corrigir', gaps: [], resultado: '/r.json' };
  assert.doesNotMatch(promptDev(base), /congelado/);
  assert.match(promptDev({ ...base, reproducao: { teste: 'tests/a.test.mjs' } }), /`tests\/a\.test\.mjs` já existe na sua pasta/);
  const itens = [{ id: 'G1', evidencia: 'x', texto: 'y' }];
  assert.doesNotMatch(promptCorrecao({ itens }), /congelado/);
  assert.match(promptCorrecao({ itens, reproducao: { teste: 'tests/a.test.mjs' } }), /`tests\/a\.test\.mjs` está congelado/);
});

test('promptReproduzir: avisa que o teste fica congelado e tem que passar nas checagens do verify', () => {
  const texto = promptReproduzir({ slug: 'b', wt: '/x', spec: 'specs/b/SPEC.md', tarefa: 't', resultado: '/r.json', verify: 'npx tsc --noEmit && npx jest' });
  assert.match(texto, /congelado/);
  assert.match(texto, /npx tsc --noEmit && npx jest/);
  const semVerify = promptReproduzir({ slug: 'b', wt: '/x', spec: 's', tarefa: 't', resultado: '/r.json' });
  assert.match(semVerify, /congelado/, 'o aviso do congelamento vale sempre');
  assert.doesNotMatch(semVerify, /verify do projeto \(/, 'sem verify.cmd não há comando a citar');
});
