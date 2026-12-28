// O gerente só trabalha em demanda dividida em fases paralelas, e a SPEC dessas fases só existia escrita à mão, o que o procedimento
// proíbe: nenhum orquestrador chegava nele. Aqui o plano marcado como enxame vira a demanda com gerente, do `plano gerar` à entrega.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { lerFases, validarFases } from '../plugin/hub/lib/enxame.mjs';
import { faseAtual } from '../plugin/hub/lib/fases.mjs';
import { contestaAceite, estagiosAntesDoBuild, tarefaDeQualidade } from '../plugin/hub/lib/aceite.mjs';
import { aceiteDaMae } from '../plugin/hub/lib/aceite-da-mae.mjs';
import { raizWorktrees } from '../plugin/hub/lib/worktrees.mjs';
import { provarVermelhoFora } from '../plugin/hub/lib/aceite-prova.mjs';
import { TEAM_PADRAO, transicionar } from '../plugin/hub/lib/pipeline.mjs';
import { gerarDoPlano, hashDoConteudo, lerPlano, pendenciasDoPlano } from '../plugin/hub/lib/plano.mjs';
import { errosDoEnxame, fasesDoPlano, numeroDaFase, sugestaoDeEnxame } from '../plugin/hub/lib/plano-enxame.mjs';
import { git, projetoHub } from './projeto-hub.mjs';

const EV = '<code class="status">[]</code><span class="evid" data-run=""></span>';
const tarefa = (id, dono, arquivos) => `<li data-id="${id}" data-tipo="tarefa" data-dono="${dono}" data-arquivos="${arquivos}">${EV} Fazer ${id}</li>`;
const aceite = (id, texto) => `<li data-id="${id}" data-tipo="aceite" data-prova="teste">${EV} ${texto}</li>`;
const verify = (id) => `<li data-id="${id}" data-tipo="validacao" data-por="verify">${EV} <code>node --test</code> passa</li>`;
const fase = (n, itens, extra = '') => `<div class="phase" data-fase="${n}" data-status="approved"${extra}><h2>Fase ${n} — F${n}</h2><ul>\n${itens.join('\n')}\n</ul></div>`;
const plano = (tipo, ...fases) => `<!doctype html><html><body data-slug="grande" data-intent="intent/grande.md"><h1>Grande</h1><p data-tipo-demanda="${tipo}">Tipo</p>
<section id="objetivo"><p>Contas</p></section>\n${fases.join('\n')}</body></html>`;
const TRES = (tipo = 'enxame') => plano(tipo,
  fase(1, [tarefa('T1.1', 'dev-1', 'src/soma.mjs, tests/soma.test.mjs'), aceite('A1', 'soma 2+3 → 5'), verify('V1')]),
  fase(2, [tarefa('T2.1', 'dev-1', 'src/dobro.mjs, tests/dobro.test.mjs'), aceite('A2', 'dobro 4 → 8'), verify('V2')]),
  fase(3, [tarefa('T3.1', 'dev-1', 'src/media.mjs, tests/media.test.mjs'), aceite('A3', 'media 2 e 4 → 3'), verify('V3')], ' data-depende="1, 2"'));

test('plano enxame: a SPEC ganha as fases que o hub lê, e cada fase tem as tarefas dela', () => {
  const g = gerarDoPlano(lerPlano(TRES()), 'abc');
  const { declarada, fases } = lerFases(g.spec);
  assert.equal(declarada, true);
  assert.deepEqual(fases.map((f) => [f.id, f.depende_de, f.arquivos]), [['f1', [], ['src/soma.mjs', 'tests/soma.test.mjs']], ['f2', [], ['src/dobro.mjs', 'tests/dobro.test.mjs']], ['f3', ['f1', 'f2'], ['src/media.mjs', 'tests/media.test.mjs']]]);
  assert.deepEqual(validarFases('grande', fases, { tarefas: (id) => Object.keys(g.fases[id]).length }), []);
  assert.match(g.fases.f2['dev-1'], /Arquivos seus \(só estes\): src\/dobro\.mjs, tests\/dobro\.test\.mjs/);
  assert.doesNotMatch(g.fases.f2['dev-1'], /soma/, 'o dev-1 da fase 2 não recebe a tarefa do dev-1 da fase 1');
  assert.match(g.tarefas['dev-1'], /correção final da demanda-mãe/);
  assert.equal(gerarDoPlano(lerPlano(TRES('feature')), 'abc').fases, undefined);
  assert.doesNotMatch(gerarDoPlano(lerPlano(TRES('feature')), 'abc').spec, /## Fases/);
});

test('arquivo que duas fases listam é compartilhado; fase sem arquivo próprio, sem time ou com dependência errada é recusada', () => {
  const p = lerPlano(plano('enxame', fase(1, [tarefa('T1', 'dev-1', 'src/a.mjs src/rotas.mjs'), aceite('A1', 'x → y')]), fase(2, [tarefa('T2', 'dev-1', 'src/b.mjs src/rotas.mjs'), aceite('A2', 'x → y')])));
  assert.deepEqual(fasesDoPlano(p).map((f) => [f.arquivos, f.compartilhados]), [[['src/a.mjs'], ['src/rotas.mjs']], [['src/b.mjs'], ['src/rotas.mjs']]]);
  assert.deepEqual(errosDoEnxame(p), []);
  assert.match(errosDoEnxame(lerPlano(plano('enxame', fase(1, [tarefa('T1', 'dev-1', 'src/a.mjs')]))))[0], /2 ou mais fases/);
  const ruim = lerPlano(plano('enxame', fase(1, [tarefa('T1', 'dev-1', 'src/a.mjs src/b.mjs')]), fase(2, [tarefa('T2', 'dev-1', 'src/a.mjs')], ' data-depende="7"'), fase(3, [aceite('A3', 'x → y')])));
  const erros = errosDoEnxame(ruim).join('\n');
  assert.match(erros, /fase 2 não tem arquivo só dela/);
  assert.match(erros, /fase 2 tem data-depende em fase que não existe/);
  assert.match(erros, /fase 3 não tem tarefa de dev/);
  assert.match(lerPlano(plano('enxame', fase(1, [tarefa('T1', 'dev-1', 'a')], ' data-depende="um"'))).erros.join(), /não é número de fase/);
});

test('plano gerar avisa quem conduz quando as fases poderiam andar juntas, e só quando compensa', () => {
  const dupla = (n, a, b) => fase(n, [tarefa(`T${n}.1`, 'dev-1', a), tarefa(`T${n}.2`, 'dev-2', b), aceite(`A${n}`, 'x → y')]);
  const doisTimes = lerPlano(plano('feature', dupla(1, 'a1', 'a2'), dupla(2, 'b1', 'b2')));
  assert.match(sugestaoDeEnxame(doisTimes, 6), /fases 1, 2 .*gerente.*data-tipo-demanda="enxame"/);
  assert.match(sugestaoDeEnxame(doisTimes, 3), /max_agentes 3 só cabe uma fase por vez/);
  assert.equal(sugestaoDeEnxame(lerPlano(TRES('feature')), 6), null, 'a fase 3 espera as outras: sobram duas de um dev só');
  assert.equal(sugestaoDeEnxame(lerPlano(TRES('enxame')), 6), null, 'já é');
  assert.equal(sugestaoDeEnxame(lerPlano(plano('bug', dupla(1, 'a1', 'a2'), dupla(2, 'b1', 'b2'))), 6), null);
});

test('enxame não anda fase a fase, e com plano o aceite sai da mãe', () => {
  const p = lerPlano(TRES());
  assert.equal(faseAtual({ adw: 'enxame' }, p), null);
  assert.equal(faseAtual({ adw: 'feature' }, p), 1);
  assert.equal(numeroDaFase(p, 'f3'), 3);
  assert.equal(numeroDaFase(p, 'f9'), null);
  assert.equal(numeroDaFase(p, 'login'), null, 'fase escrita à mão');
  const time = { qualidade: { pasta: 'tests/aceite', cmd: 'node --test' } };
  assert.deepEqual(estagiosAntesDoBuild('enxame', true, time, { porFase: true }), { antes: ['arquitetura'], comAceite: true, pulado: false });
});

test('mãe: o dev contesta o teste de aceite, a qualidade corrige e o build confere; não volta ao enxame nem pula para a revisão', () => {
  const repo = projetoHub({ iniciar: false }).repo;
  mkdirSync(join(repo, 'specs', 'grande'), { recursive: true });
  const time = { ...TEAM_PADRAO, qualidade: { pasta: 'tests/aceite', cmd: 'x' } };
  const p = { slug: 'grande', adw: 'enxame', estado: 'rodando', estagio: 'build', estagios: ['enxame', 'build', 'review', 'e2e', 'document', 'aprovar'], tentativa_build: 2, historico: [], aceite: { arquivos: ['tests/aceite/a.test.mjs'] }, gaps_pendentes: [{ dono: 'dev-1', descricao: 'corrigir soma', item: 'K1' }] };
  assert.equal(contestaAceite(p, { bloqueio_tipo: 'spec', bloqueio: 'o teste de aceite A1 está errado' }), true);
  const q = transicionar(repo, p, time, { resultado: 'fail', voltar_aceite: true, estagio: 'build', motivo: 'm', inicio: 'a', gaps: [{ dono: 'qualidade', descricao: 'teste errado' }] });
  assert.equal(q.estagio, 'aceite');
  assert.equal(q.tentativa_build, 2, 'não gasta tentativa');
  const r = transicionar(repo, q, time, { resultado: 'pass', estagio: 'aceite', inicio: 'a' });
  assert.equal(r.estagio, 'build');
  assert.equal(r.gaps_pendentes.length, 1, 'o que era do dev continua com ele');
});

test('mãe: vale o teste de aceite que o hub provou na fase; trocado ou apagado depois, o build acusa', () => {
  const repo = projetoHub({ iniciar: false }).repo;
  const wt = join(raizWorktrees(repo), 'grande', 'integracao');
  mkdirSync(join(wt, 'tests', 'aceite'), { recursive: true });
  git(wt, 'init', '-q'); git(wt, 'config', 'user.email', 't@t'); git(wt, 'config', 'user.name', 't');
  writeFileSync(join(wt, 'tests', 'aceite', 'a.test.mjs'), 'trocado\n'); writeFileSync(join(wt, 'tests', 'aceite', 'junto.test.mjs'), 'das duas\n');
  git(wt, 'add', '.'); git(wt, 'commit', '-q', '-m', 'x');
  const faseCom = (n, shas) => { mkdirSync(join(repo, 'specs', `grande--f${n}`), { recursive: true }); writeFileSync(join(repo, 'specs', `grande--f${n}`, 'pipeline.json'), JSON.stringify({ fase_de: 'grande', aceite: { pasta: 'tests/aceite', comando: 'x', arquivos: Object.keys(shas), testes: Object.keys(shas), shas } })); };
  faseCom(1, { 'tests/aceite/a.test.mjs': 'provado-a', 'tests/aceite/junto.test.mjs': 'j1' });
  faseCom(2, { 'tests/aceite/sumiu.test.mjs': 'provado-s', 'tests/aceite/junto.test.mjs': 'j2' });
  const p = { slug: 'grande', adw: 'enxame', commit_inicial: 'abc' };
  aceiteDaMae(repo, p);
  assert.equal(p.aceite.shas['tests/aceite/a.test.mjs'], 'provado-a', 'não é o conteúdo de agora');
  assert.equal(p.aceite.shas['tests/aceite/sumiu.test.mjs'], 'provado-s', 'o que sumiu continua na lista');
  assert.equal(p.aceite.shas['tests/aceite/junto.test.mjs'], 'j2', 'nenhuma fase provou o que está ali: o build acusa');
  const junto = git(wt, 'hash-object', 'tests/aceite/junto.test.mjs').trim();
  faseCom(1, { 'tests/aceite/junto.test.mjs': junto });
  aceiteDaMae(repo, p);
  assert.equal(p.aceite.shas['tests/aceite/junto.test.mjs'], junto, 'das versões provadas, vale a que ficou na junção');
});

test('fase: o gerente devolve o teste de aceite à qualidade da própria fase, não ao dev', () => {
  const repo = projetoHub({ iniciar: false }).repo;
  mkdirSync(join(repo, 'specs', 'grande--f1'), { recursive: true });
  const p = { slug: 'grande--f1', adw: 'fase', estado: 'rodando', estagio: 'gerente', estagios: ['aceite', 'build', 'gerente'], tentativa_build: 1, historico: [] };
  const q = transicionar(repo, p, { ...TEAM_PADRAO, qualidade: { pasta: 'tests/aceite', cmd: 'x' } }, { resultado: 'fail', motivo: 'm', inicio: 'a', gaps: [{ dono: 'dev-1', descricao: 'asserção fraca', evidencia: 'tests/aceite/a.test.mjs:3' }] });
  assert.equal(q.estagio, 'aceite');
});

test('hash da conferência: só a marca de aprovação conhecida fica de fora', () => {
  const base = TRES();
  assert.equal(hashDoConteudo(base), hashDoConteudo(base.replaceAll('data-status="approved"', 'data-status="draft"')));
  const escondida = base.replace('data-status="approved"', `data-status="approved><ul>${tarefa('T9', 'dev-9', 'src/fora.mjs')}</ul>"`);
  assert.notEqual(hashDoConteudo(base), hashDoConteudo(escondida), 'tarefa escondida dentro das aspas muda o hash');
});

test('a prova do teste vermelho não congela o hub: os agentes das outras fases seguem atendidos', async () => {
  const { repo } = projetoHub({ iniciar: false });
  mkdirSync(join(repo, 'tests', 'aceite'), { recursive: true });
  writeFileSync(join(repo, 'tests', 'aceite', 'a.test.mjs'), "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\ntest('A1 x', async () => { await new Promise((r) => setTimeout(r, 300)); assert.equal(1, 2); });\n");
  let batidas = 0;
  const relogio = setInterval(() => { batidas++; }, 50);
  const r = await provarVermelhoFora({ repo, base: 'main', wt: repo, arquivos: ['tests/aceite/a.test.mjs'], q: { pasta: 'tests/aceite', cmd: 'node --test {arquivos}', timeout_s: 30 }, team: {} });
  clearInterval(relogio);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.ok(batidas >= 6, `o processo respondeu ${batidas} vez(es) durante a prova`);
  assert.match((await provarVermelhoFora({ repo, base: 'nao-existe', wt: repo, arquivos: [], q: { pasta: 'x', cmd: 'y', timeout_s: 5 }, team: {} })).motivo, /^infra: /);
});

test('o pedido à qualidade traz a pasta por extenso', () => {
  const q = { pasta: 'tests/aceite', cmd: 'node --test' };
  assert.match(tarefaDeQualidade({ slug: 'x', q, story: { fase: 1, criterios: [] }, spec: 's', wt: '/p/.agy-sdlc/wt/x/integracao' }), /só em \/p\/\.agy-sdlc\/wt\/x\/integracao\/tests\/aceite\//);
});

// ---------------------------------------------------------------- de ponta a ponta, com agentes falsos e testes de verdade
const TESTE = (id, arq, fn, chamada, esperado) => `import { test } from 'node:test';\nimport assert from 'node:assert/strict';\ntest('${id} ${fn}', async () => {\n  const m = await import('../../src/${arq}.mjs').catch(() => null);\n  assert.equal(typeof m?.${fn}, 'function', 'src/${arq}.mjs deve exportar ${fn}');\n  assert.equal(${chamada}, ${esperado});\n});\n`;
const UNIT = (arq, fn, chamada, esperado) => `import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { ${fn} } from '../src/${arq}.mjs';\ntest('${fn}', () => assert.equal(${chamada}, ${esperado}));\n`;
const obra = (n, arq, codigo, chamada, esperado) => ({
  [`grande--f${n}/qualidade`]: [{ arquivo: `tests/aceite/${arq}.aceite.test.mjs`, conteudo: TESTE(`A${n}`, arq, arq, `m.${chamada}`, esperado) }],
  [`grande--f${n}/dev-1`]: [[{ arquivo: `src/${arq}.mjs`, conteudo: codigo }, { arquivo: `tests/${arq}.test.mjs`, conteudo: UNIT(arq, arq, chamada, esperado) }]],
});
const RUN = { cmd: 'node -e "require(\'http\').createServer((q,s)=>s.end(\'ok\')).listen({port})"', health: 'http://127.0.0.1:{port}/', port: 18797, timeout_s: 20 };

test('hub: do plano enxame à entrega, com gerente, aceite por fase e todas as caixas fechadas', { timeout: 600000 }, () => {
  const ids = ['A1', 'A2', 'A3'];
  const t = projetoHub({
    iniciar: false, slug: 'grande',
    time: { run: RUN, verify: { cmd: 'node --test', timeout_s: 60, trava: false, afetados: false }, qualidade: { pasta: 'tests/aceite', cmd: 'node --test "tests/aceite/*.test.mjs"' }, max_agentes: 10, enxame: { vigia_espera_s: 5 } },
    cenario: {
      dev_so_escreve: true, criterios_e2e: ids, tecnico: { produto: { veredito: 'aprovado' } }, gerente: { cutucar_apos_s: 60 },
      // A revisão final reprova o teste de aceite de uma fase, e depois aprova.
      rodadas_reviewer: [
        { veredito: 'reprovado', itens: ids.map((id) => ({ id, status: 'ok', evidencia: 'src/soma.mjs:1' })), gaps: [{ dono: 'dev-1', descricao: 'falta o caso negativo', evidencia: 'tests/aceite/soma.aceite.test.mjs:5' }] },
        { veredito: 'aprovado', itens: ids.map((id) => ({ id, status: 'ok', evidencia: 'src/soma.mjs:1' })), checklist: [{ id: 'K1', status: 'feito', evidencia: 'tests/aceite/soma.aceite.test.mjs:5' }], gaps: [] },
      ],
      escrever: { 'grande/qualidade': [{ arquivo: 'tests/aceite/soma.aceite.test.mjs', conteudo: TESTE('A1', 'soma', 'soma', 'm.soma(-2, 3)', 1) }], ...obra(1, 'soma', 'export const soma = (a, b) => a + b;\n', 'soma(2, 3)', 5), ...obra(2, 'dobro', 'export const dobro = (a) => a * 2;\n', 'dobro(4)', 8), ...obra(3, 'media', "import { soma } from './soma.mjs';\nexport const media = (a, b) => soma(a, b) / 2;\n", 'media(2, 4)', 3) },
    },
  });
  git(t.repo, 'checkout', '-q', 'dev'); writeFileSync(join(t.repo, 'package.json'), '{"type":"module"}\n'); git(t.repo, 'add', 'package.json'); git(t.repo, 'commit', '-q', '-m', 'pacote'); git(t.repo, 'checkout', '-q', 'main');
  const arq = join(t.repo, 'docs', 'planos', 'grande', 'plano.html');
  mkdirSync(join(t.repo, 'docs', 'planos', 'grande'), { recursive: true });
  writeFileSync(arq, TRES());
  const g = t.hub('plano', 'gerar', 'grande');
  assert.equal(g.ok, true, JSON.stringify(g));
  assert.ok(g.arquivos.includes('specs/grande/fases/f3/tarefas/dev-1.md'));
  const i = t.hub('init', 'grande');
  assert.equal(i.ok, true, JSON.stringify(i));
  assert.equal(t.p('grande').adw, 'enxame');
  assert.deepEqual(t.p('grande').estagios, ['enxame', 'build', 'review', 'e2e', 'document', 'aprovar']);
  const e = t.hub('stage', 'grande');
  assert.equal(e.resultado, 'pass', JSON.stringify(e));
  for (const n of [1, 2, 3]) {
    const f = t.p(`grande--f${n}`);
    assert.ok(f.integrada_em, `fase ${n} entrou na mãe`);
    assert.deepEqual(f.estagios, ['aceite', 'build', 'gerente']);
    assert.deepEqual(f.aceite.testes, [`tests/aceite/${['soma', 'dobro', 'media'][n - 1]}.aceite.test.mjs`], 'só os testes da story da fase');
    const pedido = readFileSync(join(t.repo, 'specs', `grande--f${n}`, 'runs', 'aceite-1', 'qualidade', 'prompt.md'), 'utf8');
    assert.match(pedido, new RegExp(`- A${n} — `));
    assert.doesNotMatch(pedido, new RegExp(`- A${n === 1 ? 2 : 1} — `), 'o critério de outra fase não vai junto');
    assert.match(readFileSync(join(t.repo, 'specs', `grande--f${n}`, 'SPEC.md'), 'utf8'), new RegExp(`Critérios da fase: A${n}`));
  }
  assert.ok(Object.keys(t.fake()).some((k) => k.startsWith('gerente_revisao:')), 'o gerente revisou');
  assert.deepEqual(t.p('grande').aceite.shas, Object.assign({}, ...[1, 2, 3].map((n) => t.p(`grande--f${n}`).aceite.shas)), 'a mãe guarda o aceite como o hub o provou em cada fase');
  assert.equal(t.hub('stage', 'grande').resultado, 'fail', 'a revisão final reprova o teste');
  assert.equal(t.p('grande').estagio, 'aceite', 'vai à qualidade, na própria mãe');
  assert.deepEqual(t.p('grande').estagios.slice(0, 3), ['enxame', 'aceite', 'build'], 'depois da qualidade o build sempre confere');
  const corrigido = t.hub('stage', 'grande');
  assert.equal(corrigido.resultado, 'pass', JSON.stringify(corrigido));
  assert.equal(t.p('grande').so_conferir, true, 'o dev não é acordado');
  assert.match(readFileSync(join(t.repo, 'specs', 'grande', 'runs', 'aceite-2', 'qualidade', 'prompt.md'), 'utf8'), /media\.aceite\.test\.mjs[\s\S]*falta o caso negativo/, 'os testes de todas as fases e o que corrigir');
  for (const estagio of ['build', 'review', 'e2e', 'document']) { const r = t.hub('stage', 'grande'); assert.equal(r.resultado, 'pass', `${estagio}: ${JSON.stringify(r)}`); }
  assert.deepEqual(pendenciasDoPlano(lerPlano(readFileSync(arq, 'utf8'))), [], 'tarefas, critérios e verify fechados pelo hub');
  const doc = readFileSync(join(t.repo, 'specs', 'grande', 'runs', 'document-2', 'document', 'prompt.md'), 'utf8');
  for (const n of [1, 2, 3]) assert.match(doc, new RegExp(`- f${n}: .*specs/grande--f${n}/runs`), 'o build está nos runs da fase');
  const a = t.hub('approve', 'grande');
  assert.equal(a.ok, true, JSON.stringify(a));
  assert.equal(t.p('grande').estado, 'concluido');
  // Visto no projeto de teste: a SPEC e as tarefas das fases ficavam soltas na base, e a entrega acusava um conflito que não existia.
  git(t.repo, 'checkout', '-q', 'dev');
  assert.match(git(t.repo, 'ls-files', '--others', '--exclude-standard'), /specs\/grande--f1\/SPEC\.md/);
  const d = t.hub('entregar', 'grande');
  assert.equal(d.ok, true, JSON.stringify(d));
  assert.match(git(t.repo, 'ls-tree', '-r', '--name-only', 'dev'), /src\/media\.mjs[\s\S]*tests\/aceite\/soma\.aceite\.test\.mjs/);
});

test('plano que deixa de ser enxame não deixa tarefa de fase para trás', () => {
  const t = projetoHub({ iniciar: false, slug: 'grande' });
  const arq = join(t.repo, 'docs', 'planos', 'grande', 'plano.html');
  mkdirSync(join(t.repo, 'docs', 'planos', 'grande'), { recursive: true });
  writeFileSync(arq, TRES()); assert.equal(t.hub('plano', 'gerar', 'grande').ok, true);
  const f2 = join(t.repo, 'specs', 'grande', 'fases', 'f2', 'tarefas', 'dev-1.md');
  assert.ok(existsSync(f2));
  writeFileSync(arq, TRES('feature')); assert.equal(t.hub('plano', 'gerar', 'grande').ok, true);
  assert.ok(!existsSync(f2));
  assert.match(readFileSync(join(t.repo, 'specs', 'grande', 'tarefas', 'dev-1.md'), 'utf8'), /T1\.1, T2\.1, T3\.1/);
});
