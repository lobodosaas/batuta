// Etapa 5, T7: aceite executável antes do build. Simulação com agentes falsos (o agenteUnico injetado em estagiosDoAceite, como o
// executar da fundação) sobre um repositório git de verdade: feature com duas stories (fases do plano); um teste de aceite nasce
// verde (reprovado no estágio), o dev tenta editar um teste de aceite (negado pela política) e a entrega só fecha com todos verdes.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { barraDoAceite, baseSemCodigo, contestaAceite, devolverAoAceite, estagiosAntesDoBuild, estagiosDoAceite, qualidadeDoTeam, avisosDeQualidade, comandoDeAceite } from '../plugin/hub/lib/aceite.mjs';
import { ADW, lerPipeline, transicionar, TEAM_PADRAO } from '../plugin/hub/lib/pipeline.mjs';
import { caminhos } from '../plugin/hub/lib/stages.mjs';
import { garantirWorktree, head } from '../plugin/hub/lib/git.mjs';
import { decidir } from '../plugin/hub/lib/policy.mjs';
import { lerJsonl } from '../plugin/hub/lib/util.mjs';
import { alvoDoRefazer } from '../plugin/hub/lib/convergencia.mjs';
import { projetoHub } from './projeto-hub.mjs';

const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { windowsHide: true, cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const escrever = (raiz, rel, texto) => { mkdirSync(dirname(join(raiz, rel)), { recursive: true }); writeFileSync(join(raiz, rel), texto); };
const QUALIDADE = { pasta: 'tests/aceite', cmd: 'node --test "tests/aceite/*.test.mjs"' };

// Testes de aceite das duas stories: o 1º nasce verde (não prova nada), os outros falham até o dev implementar.
const VERDE = "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\ntest('A1 sempre verde', () => assert.equal(1, 1));\n";
const S1 = "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\ntest('A1 soma 2+3', async () => {\n  const m = await import('../../src/soma.mjs').catch(() => null);\n  assert.equal(typeof m?.soma, 'function', 'src/soma.mjs deve exportar soma');\n  assert.equal(m.soma(2, 3), 5);\n});\n";
const S2 = "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\ntest('A2 subtrai 5-3', async () => {\n  const m = await import('../../src/soma.mjs').catch(() => null);\n  assert.equal(typeof m?.subtrai, 'function', 'src/soma.mjs deve exportar subtrai');\n  assert.equal(m.subtrai(5, 3), 2);\n});\n";
const IMPL1 = 'export const soma = (a, b) => a + b;\n';
const IMPL2 = `${IMPL1}export const subtrai = (a, b) => a - b;\n`;

const EV = '<span class="evid" data-run=""></span>';
const item = (id, tipo, extra, status, texto) => `<li data-id="${id}" data-tipo="${tipo}"${extra}><code class="status">${status}</code> ${texto} ${EV}</li>`;
const planoHtml = () => `<!doctype html>
<html lang="pt-BR"><body data-slug="todo" data-intent="intent/todo.md">
<h1>Calculadora em duas stories</h1>
<section id="objetivo">Calcular.</section><section id="contrato">C</section><section id="comportamento">B</section><section id="nao-fazer">N</section>
<div class="phase" data-fase="1" data-status="approved"><ul>
${item('T1', 'tarefa', ' data-dono="dev-1" data-arquivos="src/soma.mjs"', '[x]', 'Soma')}
${item('A1', 'aceite', '', '[x]', 'soma de 2 e 3 dá 5')}
</ul></div>
<div class="phase" data-fase="2" data-status="approved"><ul>
${item('T2', 'tarefa', ' data-dono="dev-1" data-arquivos="src/soma.mjs"', '[ ]', 'Subtração')}
${item('A2', 'aceite', '', '[ ]', 'subtração de 5 e 3 dá 2')}
</ul></div>
</body></html>
`;
const comEvidencia = (html) => html.replace(/(<code class="status">\[x\]<\/code>[^<]*<span class="evid" data-run="">)(<\/span>)/g, '$1abc · evidência$2');

/** Repositório git com a branch da demanda numa pasta de integração. `plano`: grava o plano.html no checkout principal. */
function projeto({ qualidade = QUALIDADE, plano = null, semProduto = false } = {}) {
  const repo = mkdtempSync(join(tmpdir(), 'agy-aceite-'));
  git(repo, 'init', '-q', '-b', 'main');
  writeFileSync(join(repo, '.gitignore'), '.agy-sdlc/\nspecs/\n');
  // semProduto: projeto vazio (sem package.json, pyproject.toml, go.mod nem src/). O node ainda roda os testes (ESM por extensão .mjs).
  writeFileSync(join(repo, semProduto ? 'README.md' : 'package.json'), semProduto ? '# vazio\n' : '{"type":"module"}\n');
  git(repo, 'add', '.'); git(repo, 'commit', '-q', '-m', 'init');
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  const team = { ...TEAM_PADRAO, ...(qualidade ? { qualidade } : {}) };
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify(qualidade ? { qualidade } : {}));
  escrever(repo, 'specs/todo/SPEC.md', '# SPEC\n\n## Critérios de aceite\n- A1 soma\n- A2 subtrai\n');
  escrever(repo, 'specs/todo/tarefas/dev-1.md', '# dev-1\n');
  if (plano) escrever(repo, 'docs/planos/todo/plano.html', plano);
  const c = caminhos(repo, 'todo');
  garantirWorktree(repo, c.integracao, 'feat/todo', 'main');
  const p = { slug: 'todo', adw: 'feature', estado: 'rodando', estagio: 'aceite', tentativa_build: 1, tentativas_ambiente: 0, estagios: ['aceite', ...ADW.feature], historico: [], branch: 'feat/todo', base: 'main', ...(plano ? { fase: 1, fases_fechadas: [] } : {}) };
  return { repo, c, p, team };
}

const PLANO = { fases: [
  { n: 1, itens: [{ tipo: 'tarefa', id: 'T1', dono: 'dev-1', texto: 'Soma' }, { tipo: 'aceite', id: 'A1', texto: 'soma de 2 e 3 dá 5' }] },
  { n: 2, itens: [{ tipo: 'tarefa', id: 'T2', dono: 'dev-1', texto: 'Subtração' }, { tipo: 'aceite', id: 'A2', texto: 'subtração de 5 e 3 dá 2' }] },
] };

/**
 * Agentes falsos. `cenario[papel]` = lista por chamada (a última vale para as seguintes):
 *   qualidade: { arquivos: { 'caminho': conteudo }, resultado? }   produto: { veredito, gaps? } ou { bloqueado }
 */
function agentes(cenario) {
  const chamadas = [];
  const agenteUnico = async (repo, p, team, papel, montar, extra = {}) => {
    const c = caminhos(repo, p.slug);
    const runDir = join(c.runs, `fake-${papel}-${chamadas.length}`);
    mkdirSync(runDir, { recursive: true });
    const prompt = montar({ c, runDir, resultado: join(runDir, 'resultado.json') });
    const vez = chamadas.filter((x) => x.papel === papel).length;
    chamadas.push({ papel, prompt, escrita: extra.escrita, fase: p.fase });
    const lista = cenario[papel] || [];
    const passo = lista[vez] ?? lista[lista.length - 1] ?? {};
    for (const [rel, texto] of Object.entries(passo.arquivos || {})) escrever(c.integracao, rel, texto);
    const inicio = new Date().toISOString();
    if (passo.bloqueado) return { resultado: 'erro', motivo: `${papel} bloqueado: ${passo.bloqueado}`, inicio, run: runDir };
    return { r: { papel, status: 'ok', resumo: 'fake', arquivos: Object.keys(passo.arquivos || {}), ...(papel === 'produto' ? { veredito: passo.veredito, gaps: passo.gaps || [] } : {}), ...(passo.resultado || {}) }, inicio, run: runDir };
  };
  return { agenteUnico, chamadas };
}
const estagio = (repo, cen, plano = PLANO) => {
  const a = agentes(cen);
  const { aceite } = estagiosDoAceite({ caminhos, agenteUnico: a.agenteUnico, planoEFase: (_r, p) => ({ plano, fase: plano ? (p.fase ?? 1) : null }) });
  return { aceite, chamadas: a.chamadas };
};
const aplicar = (repo, p, team, r) => transicionar(repo, p, team, { inicio: new Date().toISOString(), ...r });
const commitarImpl = (c, arquivos, msg) => { for (const [rel, t] of Object.entries(arquivos)) escrever(c.integracao, rel, t); git(c.integracao, 'add', '--', ...Object.keys(arquivos)); git(c.integracao, 'commit', '-q', '-m', msg); };

test('qualidadeDoTeam: precisa de pasta relativa e cmd; avisos só para config pela metade', () => {
  assert.equal(qualidadeDoTeam({}), null);
  assert.equal(qualidadeDoTeam({ qualidade: { pasta: 'tests/aceite', cmd: '' } }), null);
  assert.equal(qualidadeDoTeam({ qualidade: { pasta: '../fora', cmd: 'x' } }), null);
  assert.equal(qualidadeDoTeam({ qualidade: { pasta: '/abs', cmd: 'x' } }), null);
  assert.deepEqual(qualidadeDoTeam({ qualidade: { pasta: 'tests/aceite/', cmd: ' node --test tests/aceite/*.test.mjs ' } }), { pasta: 'tests/aceite', cmd: 'node --test tests/aceite/*.test.mjs', timeout_s: 600 });
  assert.deepEqual(avisosDeQualidade({}), [], 'sem qualidade não é aviso: o aceite só é pulado');
  assert.equal(avisosDeQualidade({ qualidade: { pasta: 'tests/aceite', cmd: '' } }).length, 0, 'modelo do projeto novo');
  assert.equal(avisosDeQualidade({ qualidade: { pasta: '../fora', cmd: 'x' } }).length, 1);
  assert.equal(avisosDeQualidade({ qualidade: QUALIDADE }).length, 0);
  assert.equal(comandoDeAceite({ cmd: 'pytest {arquivos}' }, ['a/t1.py', 'a/t2.py']), 'pytest a/t1.py a/t2.py');
  assert.equal(comandoDeAceite(QUALIDADE, ['x']), QUALIDADE.cmd);
});

test('estagiosAntesDoBuild: aceite só em feature/enxame com qualidade; vem depois da arquitetura', () => {
  const com = { qualidade: QUALIDADE };
  assert.deepEqual(estagiosAntesDoBuild('feature', false, com).antes, ['aceite']);
  assert.deepEqual(estagiosAntesDoBuild('enxame', true, com).antes, ['arquitetura', 'aceite']);
  assert.deepEqual(estagiosAntesDoBuild('bug', false, com), { antes: [], comAceite: false, pulado: false });
  assert.deepEqual(estagiosAntesDoBuild('feature', false, {}), { antes: [], comAceite: false, pulado: true });
  assert.deepEqual(estagiosAntesDoBuild('feature', true, {}).antes, ['arquitetura']);
});

test('init: com qualidade a feature abre no aceite; sem qualidade o estágio é pulado com evento informativo', () => {
  const com = projetoHub({ adw: 'feature', time: { qualidade: QUALIDADE } });
  assert.deepEqual(com.p().estagios, ['aceite', 'build', 'review', 'e2e', 'document', 'aprovar']);
  assert.equal(com.p().estagio, 'aceite');
  assert.equal(com.eventos().some((e) => e.tipo === 'aceite_pulado'), false);
  const sem = projetoHub({ adw: 'feature' });
  assert.equal(sem.p().estagio, 'build');
  assert.deepEqual(sem.p().estagios, ['build', 'review', 'e2e', 'document', 'aprovar']);
  assert.equal(sem.eventos().filter((e) => e.tipo === 'aceite_pulado').length, 1);
  const hotfix = projetoHub({ adw: 'hotfix', time: { qualidade: QUALIDADE } });
  assert.equal(hotfix.p().estagio, 'build', 'hotfix não tem aceite');
});

test('sem qualidade no team.json o estágio passa sem chamar agente (projeto existente não quebra)', async () => {
  const { repo, p, team } = projeto({ qualidade: null });
  const { aceite, chamadas } = estagio(repo, {});
  const r = await aceite(repo, p, team);
  assert.equal(r.resultado, 'pass'); assert.match(r.motivo, /pulado/);
  assert.equal(chamadas.length, 0);
  assert.equal(lerJsonl(join(repo, '.agy-sdlc', 'eventos.jsonl')).some((e) => e.tipo === 'aceite_pulado'), true);
});

test('A1: teste de aceite que nasce verde reprova o estágio e volta à qualidade; vermelho provado + produto fecham', async () => {
  const { repo, c, p, team } = projeto();
  const baseInicial = head(c.integracao);
  const { aceite, chamadas } = estagio(repo, {
    qualidade: [{ arquivos: { 'tests/aceite/soma.test.mjs': VERDE } }, { arquivos: { 'tests/aceite/soma.test.mjs': S1 } }],
    produto: [{ veredito: 'aprovado' }],
  });
  // Rodada 1: o hub roda a suíte na base e ela passa inteira: não prova nada.
  const r1 = await aceite(repo, p, team);
  assert.equal(r1.resultado, 'fail'); assert.match(r1.motivo, /nasce verde/);
  assert.equal(r1.gaps[0].dono, 'qualidade');
  assert.equal(chamadas.filter((x) => x.papel === 'produto').length, 0, 'o produto só lê teste que o hub viu falhar');
  assert.match(chamadas[0].prompt, /tests\/aceite\//);
  assert.match(chamadas[0].prompt, /A1 — soma de 2 e 3 dá 5/);
  assert.doesNotMatch(chamadas[0].prompt, /A2 — subtração/, 'a story é a fase em curso');
  assert.equal(chamadas[0].escrita[0], join(c.integracao, 'tests', 'aceite'));
  const dep1 = aplicar(repo, p, team, r1);
  assert.equal(dep1.estagio, 'aceite'); assert.equal(dep1.estado, 'rodando'); assert.equal(dep1.tentativa_build, 1, 'não gasta tentativa de build');
  // Rodada 2: o teste falha na base (a soma não existe); o produto aprova.
  const r2 = await aceite(repo, p, team);
  assert.equal(r2.resultado, 'pass', JSON.stringify(r2));
  assert.match(chamadas.filter((x) => x.papel === 'qualidade')[1].prompt, /Correções pedidas[\s\S]*nasce verde/, 'a qualidade recebe o gap do hub na 2ª rodada');
  assert.match(chamadas.find((x) => x.papel === 'produto').prompt, /tests\/aceite\/soma\.test\.mjs/);
  assert.equal(p.aceite.base, baseInicial, 'a prova é contra o commit sem os testes');
  assert.deepEqual(p.aceite.testes, ['tests/aceite/soma.test.mjs']);
  assert.ok(p.aceite.shas['tests/aceite/soma.test.mjs']);
  assert.equal(aplicar(repo, p, team, r2).estagio, 'build');
  assert.equal(lerPipeline(repo, 'todo').aceite.commit, head(c.integracao));
  const ev = lerJsonl(join(repo, '.agy-sdlc', 'eventos.jsonl'));
  assert.equal(ev.filter((e) => e.tipo === 'aceite_vermelho').map((e) => e.ok).join(), 'false,true');
  assert.equal(git(c.integracao, 'log', '-1', '--format=%s').startsWith('test(todo): aceite'), true);
});

// F8: na 1ª story de um projeto sem código de produto, falhar por ponto de entrada ausente é o vermelho.
const VAZIO = "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\ntest('A1 soma 2+3', async () => {\n  const m = await import('../../src/soma.mjs').catch(() => null);\n  assert.ok(m, 'o ponto de entrada src/soma.mjs deve existir e exportar soma');\n  assert.equal(m.soma(2, 3), 5);\n});\n";

test('F8: base sem código de produto: o pedido à qualidade explica o caso e o evento leva base_vazia', async () => {
  const vazio = projeto({ semProduto: true });
  assert.equal(baseSemCodigo(vazio.repo, 'main'), true);
  const a = estagio(vazio.repo, { qualidade: [{ arquivos: { 'tests/aceite/soma.test.mjs': VAZIO } }], produto: [{ veredito: 'aprovado' }] });
  const r = await a.aceite(vazio.repo, vazio.p, vazio.team);
  assert.equal(r.resultado, 'pass', JSON.stringify(r));
  const pedido = a.chamadas.find((x) => x.papel === 'qualidade').prompt;
  assert.match(pedido, /sem código de produto/);
  assert.match(pedido, /ponto de entrada[\s\S]*CONTA como vermelho/);
  assert.match(pedido, /import dinâmico DENTRO do teste/);
  assert.match(pedido, /asserção que diga o que faltou|Faça uma asserção que diga o que faltou/);
  assert.match(pedido, /app real, sem stub/);
  const ev = lerJsonl(join(vazio.repo, '.agy-sdlc', 'eventos.jsonl')).filter((e) => e.tipo === 'aceite_vermelho');
  assert.deepEqual(ev.map((e) => [e.ok, e.base_vazia]), [[true, true]]);

  // projeto com código: nada do aviso e o evento não leva a marca
  const comCodigo = projeto();
  assert.equal(baseSemCodigo(comCodigo.repo, 'main'), false);
  const b = estagio(comCodigo.repo, { qualidade: [{ arquivos: { 'tests/aceite/soma.test.mjs': S1 } }], produto: [{ veredito: 'aprovado' }] });
  await b.aceite(comCodigo.repo, comCodigo.p, comCodigo.team);
  assert.doesNotMatch(b.chamadas.find((x) => x.papel === 'qualidade').prompt, /sem código de produto/);
  assert.equal(lerJsonl(join(comCodigo.repo, '.agy-sdlc', 'eventos.jsonl')).find((e) => e.tipo === 'aceite_vermelho').base_vazia, undefined);
});

test('F8: baseSemCodigo reconhece package.json, pyproject.toml, go.mod e src/ na raiz da base', () => {
  const repo = mkdtempSync(join(tmpdir(), 'agy-base-'));
  git(repo, 'init', '-q', '-b', 'main');
  writeFileSync(join(repo, 'README.md'), 'x\n'); git(repo, 'add', '.'); git(repo, 'commit', '-q', '-m', 'init');
  assert.equal(baseSemCodigo(repo, 'HEAD'), true);
  for (const [arq, texto] of [['pyproject.toml', '[project]\n'], ['go.mod', 'module x\n'], ['src/a.txt', 'a\n'], ['package.json', '{}\n']]) {
    git(repo, 'checkout', '-q', '-B', `b-${arq.replace(/\W/g, '')}`, 'main');
    escrever(repo, arq, texto); git(repo, 'add', '.'); git(repo, 'commit', '-q', '-m', arq);
    assert.equal(baseSemCodigo(repo, 'HEAD'), false, arq);
  }
  assert.equal(baseSemCodigo(repo, 'nao-existe'), false, 'base ilegível não vira projeto vazio');
});

test('A2: teste que falha por outro motivo (não cita o teste novo) também reprova; 3 rodadas seguidas bloqueiam', async () => {
  const { repo, p, team } = projeto();
  const { aceite } = estagio(repo, { qualidade: [{ arquivos: { 'tests/aceite/a.test.mjs': VERDE } }], produto: [{ veredito: 'aprovado' }] });
  let ultimo;
  for (let i = 0; i < 3; i++) { ultimo = await aceite(repo, p, team); aplicar(repo, p, team, ultimo); }
  assert.equal(ultimo.resultado, 'erro'); assert.match(ultimo.motivo, /qualidade bloqueado: o aceite não fechou em 3 rodadas/);
  assert.equal(lerPipeline(repo, 'todo').estado, 'bloqueado');
});

test('A3: o produto devolve o teste que passa sem provar o critério; a correção volta à qualidade', async () => {
  const { repo, p, team } = projeto();
  const { aceite, chamadas } = estagio(repo, {
    qualidade: [{ arquivos: { 'tests/aceite/soma.test.mjs': S1 } }, { arquivos: { 'tests/aceite/soma.test.mjs': S1.replace('5)', '5, "soma tem que somar")') } }],
    produto: [{ veredito: 'reprovado', gaps: [{ descricao: 'A1 não confere o resultado da soma com outros valores', evidencia: 'tests/aceite/soma.test.mjs:4' }] }, { veredito: 'aprovado' }],
  });
  const r1 = await aceite(repo, p, team);
  assert.equal(r1.resultado, 'fail'); assert.match(r1.motivo, /produto devolveu/);
  assert.equal(r1.gaps[0].dono, 'qualidade'); assert.equal(r1.gaps[0].origem, 'produto'); assert.match(r1.gaps[0].descricao, /outros valores/);
  assert.equal(aplicar(repo, p, team, r1).estagio, 'aceite');
  const r2 = await aceite(repo, p, team);
  assert.equal(r2.resultado, 'pass', JSON.stringify(r2));
  assert.match(chamadas.filter((x) => x.papel === 'qualidade')[1].prompt, /outros valores/);
  assert.match(chamadas.filter((x) => x.papel === 'qualidade')[1].prompt, /corrija-os, não recomece/, 'a qualidade sabe quais testes já existem');
});

test('A4: o dev nunca escreve na pasta da suíte de aceite (política dinâmica, vinda do team.json)', () => {
  const wt = join(tmpdir(), 'agy-wt', 'dev-1');
  const pedido = (alvo, kind = 'edit') => ({ toolCall: { kind, title: 'edit', rawInput: { path: alvo }, locations: [{ path: alvo }] }, options: [{ optionId: 'a', kind: 'allow_once' }, { optionId: 'd', kind: 'reject_once' }] });
  const ctx = (papel, pasta) => ({ papel, cwd: wt, leitura: [wt], escrita: [wt], mcp: [], rede: [], ...(pasta ? { qualidadePasta: pasta } : {}) });
  // Pasta padrão e pasta própria do projeto.
  for (const pasta of ['tests/aceite', 'qa/aceite']) {
    const d = decidir(pedido(join(wt, pasta, 'soma.test.mjs')), ctx('dev', pasta));
    assert.equal(d.decisao, 'negar', `dev editou ${pasta}`);
    assert.match(d.regra, /aceite-protegido|limite-do-papel/);
  }
  const propria = decidir(pedido(join(wt, 'qa', 'aceite', 'soma.test.mjs')), ctx('dev', 'qa/aceite'));
  assert.equal(propria.regra, 'aceite-protegido', 'pasta que o limite estático da persona não conhece');
  // Por shell que escreve.
  const shell = decidir({ toolCall: { kind: 'execute', name: 'run_command', rawInput: { CommandLine: 'echo "x" > qa/aceite/soma.test.mjs' } }, options: [] }, ctx('dev', 'qa/aceite'));
  assert.equal(shell.decisao, 'negar'); assert.equal(shell.regra, 'aceite-protegido');
  // Ler e rodar continua livre; o código do dev também.
  assert.equal(decidir(pedido(join(wt, 'qa', 'aceite', 'soma.test.mjs'), 'read'), ctx('dev', 'qa/aceite')).decisao, 'permitir');
  assert.equal(decidir({ toolCall: { kind: 'execute', name: 'run_command', rawInput: { CommandLine: 'node --test qa/aceite' } }, options: [] }, ctx('dev', 'qa/aceite')).decisao, 'permitir');
  assert.equal(decidir(pedido(join(wt, 'src', 'soma.mjs')), ctx('dev', 'qa/aceite')).decisao, 'permitir');
  // A qualidade escreve na pasta do projeto, mesmo fora do padrão da persona.
  const q = decidir(pedido(join(wt, 'qa', 'aceite', 'soma.test.mjs')), ctx('qualidade', 'qa/aceite'));
  assert.equal(q.decisao, 'permitir', JSON.stringify(q));
  assert.equal(decidir(pedido(join(wt, 'src', 'soma.mjs')), ctx('qualidade', 'qa/aceite')).decisao, 'negar', 'a qualidade nunca escreve código do produto');
  // Sem qualidade configurada nada muda para quem não tem a pasta padrão da persona.
  assert.equal(decidir(pedido(join(wt, 'qa', 'aceite', 'soma.test.mjs')), ctx('dev', null)).decisao, 'permitir');
});

test('A5: duas stories ponta a ponta: o build só passa com o aceite da story verde; a entrega fecha com todos verdes', async () => {
  const { repo, c, p, team } = projeto({ plano: comEvidencia(planoHtml()) });
  const cen = {
    qualidade: [{ arquivos: { 'tests/aceite/soma.test.mjs': VERDE } }, { arquivos: { 'tests/aceite/soma.test.mjs': S1 } }, { arquivos: { 'tests/aceite/subtrai.test.mjs': S2 } }],
    produto: [{ veredito: 'aprovado' }],
  };
  const { aceite, chamadas } = estagio(repo, cen);
  const aceitar = async () => { const r = await aceite(repo, p, team); aplicar(repo, p, team, r); return r; };

  // Story 1: nasce verde (reprovado), depois vermelho provado.
  assert.equal((await aceitar()).resultado, 'fail');
  assert.equal(p.estagio, 'aceite');
  assert.equal((await aceitar()).resultado, 'pass');
  assert.equal(p.estagio, 'build'); assert.equal(p.aceite.fase, 1);

  // Build da story 1: o dev tenta editar o teste de aceite (negado) e ainda não implementou: o hub barra.
  const wtDev = c.dev(1);
  const negado = decidir({ toolCall: { kind: 'edit', title: 'edit', rawInput: { path: join(wtDev, 'tests', 'aceite', 'soma.test.mjs') }, locations: [{ path: join(wtDev, 'tests', 'aceite', 'soma.test.mjs') }] }, options: [] }, { papel: 'dev', cwd: wtDev, leitura: [repo], escrita: [wtDev], mcp: [], rede: [], qualidadePasta: 'tests/aceite' });
  assert.equal(negado.decisao, 'negar');
  const barra = (run) => barraDoAceite(repo, p, team, c, run, new Date().toISOString(), []);
  const sem = barra('b1');
  assert.equal(sem.resultado, 'fail'); assert.equal(sem.gaps[0].dono, '*'); assert.match(sem.gaps[0].descricao, /ainda falham depois do build/);
  assert.match(sem.gaps[0].descricao, /reportar_bloqueio/);
  // O dev mexe no teste por fora da política: o hub reconhece pelo conteúdo.
  const original = readFileSync(join(c.integracao, 'tests/aceite/soma.test.mjs'), 'utf8');
  writeFileSync(join(c.integracao, 'tests/aceite/soma.test.mjs'), VERDE);
  assert.match(barra('b2').gaps[0].descricao, /alterado depois da prova do hub/);
  writeFileSync(join(c.integracao, 'tests/aceite/soma.test.mjs'), original);
  // Implementa: verde.
  commitarImpl(c, { 'src/soma.mjs': IMPL1 }, 'feat: soma');
  assert.equal(barra('b3'), null);

  // Fecha a fase 1 (plano todo [x]): a story 2 abre no aceite, não no build.
  aplicar(repo, p, team, { resultado: 'pass', motivo: 'build' });
  p.estagio = 'aprovar'; p.estado = 'aguardando_aprovacao';
  const fecha = aplicar(repo, p, team, { resultado: 'pass', motivo: 'aprovado' });
  assert.equal(fecha.fase, 2); assert.equal(fecha.estagio, 'aceite'); assert.equal(fecha.estado, 'rodando');

  // Story 2: teste novo falha na base (que já tem a soma); o produto aprova.
  const r2 = await aceitar();
  assert.equal(r2.resultado, 'pass', JSON.stringify(r2));
  assert.equal(p.aceite.fase, 2); assert.deepEqual(p.aceite.testes, ['tests/aceite/subtrai.test.mjs']);
  // W1: o aceite de cada story fica guardado para o verify do dev das stories seguintes.
  assert.deepEqual(p.aceites_fases, { 1: { arquivos: ['tests/aceite/soma.test.mjs'] }, 2: { arquivos: ['tests/aceite/subtrai.test.mjs'] } });
  assert.match(chamadas.filter((x) => x.papel === 'qualidade').at(-1).prompt, /A2 — subtração/);
  assert.equal(p.estagio, 'build');
  // Sem a subtração o build não fecha (a suíte inclui a story 1, já verde); com ela, tudo verde.
  const parcial = barra('b4');
  assert.equal(parcial.resultado, 'fail'); assert.match(parcial.gaps[0].descricao, /subtrai\.test\.mjs|falhou/);
  commitarImpl(c, { 'src/soma.mjs': IMPL2 }, 'feat: subtrai');
  assert.equal(barra('b5'), null, 'todos os testes de aceite verdes');
  assert.equal(JSON.parse(readFileSync(join(repo, 'specs', 'todo', 'pipeline.json'), 'utf8')).aceite.fase, 2);
});

test('A6: o dev devolve teste de aceite errado por reportar_bloqueio: a correção volta à qualidade, sem gastar build', async () => {
  const { repo, c, p, team } = projeto();
  const { aceite, chamadas } = estagio(repo, { qualidade: [{ arquivos: { 'tests/aceite/soma.test.mjs': S1 } }, { arquivos: { 'tests/aceite/soma.test.mjs': S1.replace('5)', '5, "ok")') } }], produto: [{ veredito: 'aprovado' }] });
  aplicar(repo, p, team, await aceite(repo, p, team));
  assert.equal(p.estagio, 'build');
  const bloqueio = { status: 'bloqueado', bloqueio_tipo: 'spec', bloqueio: 'o teste de aceite A1 espera soma(2,3)===6, contradiz o critério' };
  assert.equal(contestaAceite(p, bloqueio), true);
  assert.equal(contestaAceite(p, { ...bloqueio, bloqueio_tipo: 'ambiente' }), false);
  assert.equal(contestaAceite(p, { ...bloqueio, bloqueio: 'a SPEC é ambígua' }), false);
  assert.equal(contestaAceite({ ...p, aceite: undefined }, bloqueio), false);
  const volta = devolverAoAceite('dev-1', bloqueio, { inicio: new Date().toISOString(), run: 'r' });
  const dep = aplicar(repo, p, team, volta);
  assert.equal(dep.estagio, 'aceite'); assert.equal(dep.estado, 'rodando'); assert.equal(dep.tentativa_build, 1);
  const r = await aceite(repo, p, team);
  assert.equal(r.resultado, 'pass', JSON.stringify(r));
  assert.match(chamadas.filter((x) => x.papel === 'qualidade')[1].prompt, /dev-1 diz que o teste de aceite está errado[\s\S]*soma\(2,3\)===6/);
  // Contestou demais: bloqueia.
  for (let i = 0; i < 3; i++) { p.estagio = 'build'; p.estado = 'rodando'; aplicar(repo, p, team, volta); }
  assert.equal(p.estado, 'bloqueado'); assert.match(p.motivo, /contestou o teste de aceite/);
  void c;
});

test('A7: o "jogar fora" volta ao commit dos testes de aceite, não antes deles', async () => {
  const { repo, c, p, team } = projeto();
  const { aceite } = estagio(repo, { qualidade: [{ arquivos: { 'tests/aceite/soma.test.mjs': S1 } }], produto: [{ veredito: 'aprovado' }] });
  p.commit_inicial = head(c.integracao);
  aplicar(repo, p, team, await aceite(repo, p, team));
  assert.equal(alvoDoRefazer(p), p.aceite.commit);
  assert.notEqual(alvoDoRefazer(p), p.commit_inicial);
  p.historico.push({ estagio: 'review', resultado: 'pass', commit_revisado: 'abc123' });
  assert.equal(alvoDoRefazer(p), 'abc123', 'revisão aprovada depois do aceite vale mais');
});

test('A8: produto sem veredito não aprova; agente bloqueado vira erro do estágio', async () => {
  const { repo, p, team } = projeto();
  const sem = estagio(repo, { qualidade: [{ arquivos: { 'tests/aceite/soma.test.mjs': S1 } }], produto: [{}] });
  const r = await sem.aceite(repo, p, team);
  assert.equal(r.resultado, 'fail'); assert.match(r.motivo, /produto devolveu/);
  const bloq = estagio(repo, { qualidade: [{ bloqueado: 'critério A1 sem prova possível' }] });
  const e = await bloq.aceite(repo, { ...p, historico: [] }, team);
  assert.equal(e.resultado, 'erro'); assert.match(e.motivo, /qualidade bloqueado/);
});

test('A9: a qualidade que escreve fora da pasta da suíte bloqueia o estágio', async () => {
  const { repo, p, team } = projeto();
  const { aceite } = estagio(repo, { qualidade: [{ arquivos: { 'tests/aceite/soma.test.mjs': S1, 'src/soma.mjs': IMPL1 } }], produto: [{ veredito: 'aprovado' }] });
  const r = await aceite(repo, p, team);
  assert.equal(r.resultado, 'erro'); assert.match(r.motivo, /escreveu fora de tests\/aceite/);
  assert.equal(existsSync(join(repo, 'src')), false);
});

// F28: critério de preservação (data-prova="regressao"): o teste dele PASSA na base; os demais continuam exigindo vermelho.
const REGR_OK = "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\ntest('A0 os defaults continuam iguais', () => assert.equal(1, 1));\n";
const REGR_QUEBRADO = "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\ntest('A0 os defaults continuam iguais', () => assert.equal(1, 2));\n";
const PLANO_REGR = { fases: [
  { n: 1, itens: [{ tipo: 'tarefa', id: 'T1', dono: 'dev-1', texto: 'Soma' }, { tipo: 'aceite', id: 'A1', texto: 'soma de 2 e 3 dá 5', prova: 'teste' }, { tipo: 'aceite', id: 'A0', texto: 'os defaults continuam iguais', prova: 'regressao' }] },
] };

test('F28: critério de regressão passa na base e não reprova o estágio; o vermelho continua exigido nos outros', async () => {
  const { repo, c, p, team } = projeto();
  const a = estagio(repo, {
    qualidade: [{ arquivos: { 'tests/aceite/soma.test.mjs': S1, 'tests/aceite/defaults.regressao.test.mjs': REGR_OK } }],
    produto: [{ veredito: 'aprovado' }],
  }, PLANO_REGR);
  const r = await a.aceite(repo, p, team);
  assert.equal(r.resultado, 'pass', JSON.stringify(r));
  const pedido = a.chamadas.find((x) => x.papel === 'qualidade').prompt;
  assert.match(pedido, /A0 \[regressão\] — os defaults continuam iguais/);
  assert.match(pedido, /nome contém "regressao"/);
  assert.doesNotMatch(pedido, /A1 \[regressão\]/);
  assert.match(a.chamadas.find((x) => x.papel === 'produto').prompt, /defaults\.regressao\.test\.mjs \(regressão: passa na base por definição\)/);
  assert.deepEqual(p.aceite.regressao, ['tests/aceite/defaults.regressao.test.mjs']);
  assert.ok(p.aceite.testes.includes('tests/aceite/defaults.regressao.test.mjs'), 'o build confere o verde dos dois');
  const ev = lerJsonl(join(repo, '.agy-sdlc', 'eventos.jsonl')).find((e) => e.tipo === 'aceite_vermelho');
  assert.deepEqual(ev.arquivos, ['tests/aceite/soma.test.mjs']); assert.deepEqual(ev.regressao, ['tests/aceite/defaults.regressao.test.mjs']);
  // no fim do build os dois continuam verdes
  commitarImpl(c, { 'src/soma.mjs': IMPL1 }, 'feat: soma');
  assert.equal(barraDoAceite(repo, p, team, { integracao: c.integracao }, { run: 'run' }, 'ini', {}), null);
});

test('F28: teste de regressão que FALHA na base volta à qualidade (o critério está errado)', async () => {
  const { repo, p, team } = projeto();
  const a = estagio(repo, { qualidade: [{ arquivos: { 'tests/aceite/soma.test.mjs': S1, 'tests/aceite/defaults.regressao.test.mjs': REGR_QUEBRADO } }], produto: [{ veredito: 'aprovado' }] }, PLANO_REGR);
  const r = await a.aceite(repo, p, team);
  assert.equal(r.resultado, 'fail'); assert.match(r.motivo, /teste de regressão tests\/aceite\/defaults\.regressao\.test\.mjs falhou na base/);
  assert.equal(r.gaps[0].dono, 'qualidade');
  assert.equal(a.chamadas.filter((x) => x.papel === 'produto').length, 0);
});

test('F28: com {arquivos} a regressão roda sozinha na base e tem que passar', async () => {
  const q = { pasta: 'tests/aceite', cmd: 'node --test {arquivos}' };
  const bom = projeto({ qualidade: q });
  const a = estagio(bom.repo, { qualidade: [{ arquivos: { 'tests/aceite/soma.test.mjs': S1, 'tests/aceite/defaults.regressao.test.mjs': REGR_OK } }], produto: [{ veredito: 'aprovado' }] }, PLANO_REGR);
  assert.equal((await a.aceite(bom.repo, bom.p, bom.team)).resultado, 'pass');
  const ruim = projeto({ qualidade: q });
  const b = estagio(ruim.repo, { qualidade: [{ arquivos: { 'tests/aceite/soma.test.mjs': S1, 'tests/aceite/defaults.regressao.test.mjs': REGR_QUEBRADO } }] }, PLANO_REGR);
  assert.match((await b.aceite(ruim.repo, ruim.p, ruim.team)).motivo, /regressão .*falhou na base/);
});

test('F28/F13: story só com teste de regressão não fecha: falta o que nasce vermelho', async () => {
  const { repo, p, team } = projeto();
  const a = estagio(repo, { qualidade: [{ arquivos: { 'tests/aceite/defaults.regressao.test.mjs': REGR_OK } }] }, PLANO_REGR);
  const r = await a.aceite(repo, p, team);
  assert.equal(r.resultado, 'fail'); assert.match(r.motivo, /só há teste de regressão/);
  assert.equal(a.chamadas.filter((x) => x.papel === 'produto').length, 0);
});

// ---------------------------------------------------------------- E6/W2: falso vermelho
const IMPORT_QUEBRADO = "import { test } from 'node:test';\nimport { soma } from 'pacote-que-nao-existe-xyz';\ntest('A1 soma 2+3', () => soma(2, 3));\n";
const eventosDe = (repo, tipo) => lerJsonl(join(repo, '.agy-sdlc', 'eventos.jsonl')).filter((e) => e.tipo === tipo);

test('W2: teste que fica vermelho por import quebrado reprova o estágio e volta à qualidade, sem chamar o produto', async () => {
  const { repo, p, team } = projeto();
  const a = estagio(repo, { qualidade: [{ arquivos: { 'tests/aceite/soma.test.mjs': IMPORT_QUEBRADO } }], produto: [{ veredito: 'aprovado' }] });
  const r = await a.aceite(repo, p, team);
  assert.equal(r.resultado, 'fail', JSON.stringify(r));
  assert.match(r.motivo, /motivo errado, não por asserção/);
  assert.equal(r.gaps[0].dono, 'qualidade');
  assert.equal(a.chamadas.filter((x) => x.papel === 'produto').length, 0);
  assert.equal(eventosDe(repo, 'aceite_falso_vermelho').length, 1);
});

const RODAR = "import { spawnSync } from 'node:child_process'; process.exit(spawnSync(process.execPath, ['--test', ...process.argv.slice(2)], { stdio: 'inherit', windowsHide: true }).status);\n";
function projetoDesconhecido() {
  const x = projeto({ qualidade: { pasta: 'tests/aceite', cmd: 'node rodar.mjs {arquivos}' } });
  commitarImpl(caminhos(x.repo, 'todo'), { 'rodar.mjs': RODAR }, 'chore: runner');
  return x;
}
const confirmando = (trecho) => ({ veredito: 'aprovado', resultado: { vermelho_confirmado: [{ arquivo: 'tests/aceite/soma.test.mjs', motivo: 'a asserção de A1 falha na base', trecho }] } });

test('W2: executor desconhecido: o produto recebe o trecho e sem confirmação o aceite não fecha', async () => {
  const { repo, p, team } = projetoDesconhecido();
  const a = estagio(repo, { qualidade: [{ arquivos: { 'tests/aceite/soma.test.mjs': S1 } }], produto: [{ veredito: 'aprovado' }] });
  const r = await a.aceite(repo, p, team);
  assert.equal(r.resultado, 'fail', JSON.stringify(r));
  assert.match(r.motivo, /não confirmou o motivo do vermelho/);
  const pedido = a.chamadas.find((x) => x.papel === 'produto').prompt;
  assert.match(pedido, /Vermelho a confirmar/);
  assert.match(pedido, /vermelho_confirmado/);
  assert.equal(eventosDe(repo, 'aceite_vermelho_a_confirmar').length, 1);
});

test('W2: executor desconhecido: trecho inventado não confirma; trecho da saída fecha o aceite', async () => {
  const falso = projetoDesconhecido();
  const a = estagio(falso.repo, { qualidade: [{ arquivos: { 'tests/aceite/soma.test.mjs': S1 } }], produto: [confirmando('texto que a saída nunca teve')] });
  assert.equal((await a.aceite(falso.repo, falso.p, falso.team)).resultado, 'fail');

  const ver = projetoDesconhecido();
  const b = estagio(ver.repo, { qualidade: [{ arquivos: { 'tests/aceite/soma.test.mjs': S1 } }], produto: [{ veredito: 'aprovado' }] });
  await b.aceite(ver.repo, ver.p, ver.team);
  const saida = b.chamadas.find((x) => x.papel === 'produto').prompt.split('Saída:\n')[1] || '';
  // Linha com a duração do teste (relator spec do Node: '✖ A1 soma (1.4ms)') muda a cada execução: não serve de trecho.
  const trecho = saida.split(/\r?\n/).find((l) => /A1 soma|ERR_ASSERTION|AssertionError|not ok/.test(l) && !/\(\d[\d.]*ms\)/.test(l) && l.trim().length >= 12);
  assert.ok(trecho, 'o pedido traz a saída do vermelho');

  const ok = projetoDesconhecido();
  const c = estagio(ok.repo, { qualidade: [{ arquivos: { 'tests/aceite/soma.test.mjs': S1 } }], produto: [confirmando(trecho)] });
  const r = await c.aceite(ok.repo, ok.p, ok.team);
  assert.equal(r.resultado, 'pass', JSON.stringify(r));
  assert.equal(eventosDe(ok.repo, 'aceite_vermelho_confirmado')[0].ok, true);
});
