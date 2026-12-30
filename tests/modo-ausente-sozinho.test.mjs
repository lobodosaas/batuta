// Medido em 2026-12-30, com dois projetos de teste no modo ausente (Claude Code e OpenCode como orquestrador): de quatro
// pedidos aprovados, só um chegou à entrega. Cada teste aqui é uma das causas.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarTradutor, entradasDoPedido } from '../plugin/hub/lib/ponte-opencode.mjs';
import { decidirHook } from '../plugin/hub/lib/ponte-tui.mjs';
import { escritaDoOrquestrador } from '../plugin/hub/lib/politica-orq.mjs';
import { completarCaixas, hashDoConteudo, lerPlano, marcar, registrarHashDoPlano } from '../plugin/hub/lib/plano.mjs';
import { rodarStoriesProduto } from '../plugin/hub/lib/plano-papeis.mjs';
import { anexarGaps, conferirRodada, itemAberto, novoEstado, rubricaDe, textoRubrica } from '../plugin/hub/lib/rodadas.mjs';
import { promptReviewer, promptTester } from '../plugin/hub/lib/prompts.mjs';
import { comEstado, comOrdemAusente } from '../plugin/hub/lib/resumo-estado.mjs';
import { instrucoesOpencodeOrq } from '../plugin/estudio/orq-comando.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const HOOK = join(AQUI, '..', 'plugin', 'hooks', 'continuar-ausente.mjs');
const HUB = join(AQUI, '..', 'plugin', 'hub', 'agy-hub.mjs');
const temp = (n) => mkdtempSync(join(tmpdir(), `agy-soz-${n}-`));
const gravar = (repo, rel, txt) => { const f = join(repo, ...rel.split('/')); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, typeof txt === 'string' ? txt : JSON.stringify(txt)); return f; };
const AUSENTE = { desde: '2026-12-30T00:00:00Z', merge: true, permitir_main: false, limite_voltas: 3, voltas: 0, assinatura: '', parado: null };
function projeto(ausente = AUSENTE) {
  const repo = temp('p');
  gravar(repo, '.agy-sdlc/team.json', '{}');
  if (ausente) gravar(repo, '.agy-sdlc/ausente.json', ausente);
  return repo;
}
const lerAus = (repo) => JSON.parse(readFileSync(join(repo, '.agy-sdlc', 'ausente.json'), 'utf8'));
const parar = (repo) => execFileSync(process.execPath, [HOOK], { windowsHide: true, input: JSON.stringify({ cwd: repo }), encoding: 'utf8', env: { ...process.env, AGY_SDLC_DENTRO_ESTUDIO: '1' } });

// ---------------------------------------------------------------- 1. o OpenCode não conseguia ler o manual
const CWD = temp('oc');
const MANUAL = temp('manual');
const FORA = temp('fora');
const O = { cwd: CWD, leitura: [CWD, MANUAL], escrita: [CWD] };
const externo = (recurso, chamada, o = O) => entradasDoPedido({ action: 'external_directory', resources: [recurso] }, chamada, o);

test('OpenCode: ler o manual do plugin pede external_directory antes do read, e a ponte libera só a leitura dentro das pastas dele', () => {
  writeFileSync(join(MANUAL, 'plan.md'), '# plan');
  const r = externo(`${MANUAL}/*`, { nome: 'read', input: { path: join(MANUAL, 'plan.md') } });
  assert.equal(r[0]?.tool_name, 'Read', JSON.stringify(r));
  assert.equal(externo(`${MANUAL}/*`, { nome: 'list', input: { path: MANUAL } })[0].tool_name, 'LS');
  assert.equal(externo(`${MANUAL}/*`, { nome: 'glob', input: { path: MANUAL, pattern: '*.md' } })[0].tool_name, 'Glob');
});

test('OpenCode: external_directory segue negado fora das pastas, para escrita, shell, segredo, link e sem a chamada de origem', () => {
  assert.ok(externo(`${FORA}/*`, { nome: 'read', input: { path: join(FORA, 'x') } }).negar, 'pasta de fora');
  assert.ok(externo(`${FORA}/*`, { nome: 'read', input: { path: join(MANUAL, 'plan.md') } }).negar, 'o pedido declara outra pasta');
  assert.ok(externo('*', { nome: 'read', input: { path: join(MANUAL, 'plan.md') } }).negar, 'tudo');
  assert.ok(externo('/*', { nome: 'read', input: { path: join(MANUAL, 'plan.md') } }).negar, 'a raiz do sistema');
  assert.ok(entradasDoPedido({ action: 'external_directory', resources: [] }, { nome: 'read', input: { path: join(MANUAL, 'plan.md') } }, O).negar, 'sem pasta declarada');
  assert.ok(externo(`${MANUAL}/*`, { nome: 'write', input: { path: join(MANUAL, 'plan.md'), content: 'x' } }).negar, 'escrita');
  assert.ok(externo(`${MANUAL}/*`, { nome: 'shell', input: { command: 'ls' } }).negar, 'shell');
  assert.ok(externo(`${MANUAL}/*`, { nome: 'patch', input: { patch: '...' } }).negar, 'patch');
  assert.ok(externo(`${MANUAL}/*`, null).negar, 'sem a chamada de origem');
  assert.ok(externo(`${MANUAL}/*`, { nome: 'read', input: { path: join(MANUAL, '.env') } }).negar, 'segredo');
  symlinkSync(FORA, join(MANUAL, 'link'));
  assert.ok(externo(`${MANUAL}/link/*`, { nome: 'read', input: { path: join(MANUAL, 'link', 'x') } }).negar, 'link para fora');
});

test('OpenCode: liberar a pasta não vale como liberar a leitura (o read ainda pede a dele)', () => {
  const permite = () => ({ codigo: 0, saida: JSON.stringify({ hookSpecificOutput: { permissionDecision: 'allow' } }), erro: '' });
  const t = criarTradutor({ sessao: 's', arqPonte: 'x', executar: permite, ...O });
  const abrir = (id) => { t.evento({ type: 'session.tool.input.started', data: { sessionID: 's', id, name: 'read' } }); t.evento({ type: 'session.tool.called', data: { sessionID: 's', id, input: { path: join(MANUAL, 'plan.md') } } }); };
  const pedir = (id, action, resources) => t.evento({ type: 'permission.asked', data: { id: `per_${action}_${id}`, sessionID: 's', action, resources, source: { type: 'tool', id } } });
  abrir('c1');
  assert.equal(pedir('c1', 'external_directory', [`${MANUAL}/*`]).corpo.decision, 'once');
  assert.match(t.evento({ type: 'session.tool.succeeded', data: { sessionID: 's', id: 'c1' } })?.violacao || '', /sem pedido de permissão/);
  abrir('c2');
  pedir('c2', 'external_directory', [`${MANUAL}/*`]);
  assert.equal(pedir('c2', 'read', [join(MANUAL, 'plan.md')]).corpo.decision, 'once');
  assert.equal(t.evento({ type: 'session.tool.succeeded', data: { sessionID: 's', id: 'c2' } }), null);
});

test('OpenCode: a política do orquestrador também aceita a leitura do manual', () => {
  const repo = projeto(null);
  const e = externo(`${MANUAL}/*`, { nome: 'read', input: { path: join(MANUAL, 'plan.md') } }, { cwd: repo, leitura: [repo, MANUAL], escrita: [repo] });
  assert.equal(decidirHook(e[0], { papel: 'orquestrador', cwd: repo, raiz: repo, leitura: [repo, MANUAL], escrita: [repo], mcp: [], rede: [] }).decisao, 'permitir');
});

// ---------------------------------------------------------------- 2. o dono saiu e a dúvida ficou esperando por ele
test('instruções do OpenCode: com o dono fora não espera resposta, decide e registra; aponta o manual do plano', () => {
  const txt = instrucoesOpencodeOrq({ repo: '/p/x' });
  assert.match(txt, /Modo ausente/);
  assert.match(txt, /só com o dono presente/i, 'a regra de perguntar e esperar tem a exceção');
  assert.match(txt, /orientacao\.md/);
  assert.match(txt, /skills\/planf3/);
});

test('toda mensagem automática com o dono fora leva a ordem de decidir sozinho; presente ou parado, não', () => {
  const fora = projeto();
  for (const m of [comEstado(fora, 'fim do estágio'), comOrdemAusente(fora, 'alerta')]) {
    assert.match(m, /não pergunte/i);
    assert.match(m, /docs\/decisions\.md/);
    assert.match(m, /perigo, segredo, cota, falta de acesso/, 'o que continua sendo do dono');
  }
  assert.doesNotMatch(comEstado(projeto(null), 'x'), /não pergunte/i);
  assert.equal(comOrdemAusente(projeto(null), 'x'), 'x');
  assert.equal(comOrdemAusente(projeto({ ...AUSENTE, parado: { quando: 'x', motivo: 'y' } }), 'x'), 'x');
});

const bloqueado = async () => ({ ok: true, resultado: { status: 'bloqueado', bloqueio: 'o dono não decidiu o que fazer com lista vazia' } });
test('stories: produto parado numa dúvida, com o dono fora, devolve como seguir; com ele presente, ou por falha de infra, não', async () => {
  const r = await rodarStoriesProduto(projeto(), {}, 'cad', { executar: bloqueado });
  assert.equal(r.ok, false);
  assert.match(r.como_seguir, /specs\/cad\/orientacao\.md/);
  assert.match(r.como_seguir, /docs\/decisions\.md/);
  assert.equal((await rodarStoriesProduto(projeto(null), {}, 'cad', { executar: bloqueado })).como_seguir, undefined);
  assert.equal((await rodarStoriesProduto(projeto(), {}, 'cad', { executar: async () => ({ ok: false, erro: 'caiu' }) })).como_seguir, undefined);
});

test('stories: fábrica escura também decide sozinha', async () => {
  const repo = projeto(null);
  gravar(repo, '.agy-sdlc/team.json', { autonomia: 'escura' });
  assert.match((await rodarStoriesProduto(repo, { autonomia: 'escura' }, 'cad', { executar: bloqueado })).como_seguir, /orientacao\.md/);
});

test('stories: a decisão gravada na orientação chega ao produto', async () => {
  const repo = projeto();
  let pedido = '';
  const executar = async (o) => { pedido = o.prompt; return bloqueado(); };
  await rodarStoriesProduto(repo, {}, 'cad', { executar });
  assert.doesNotMatch(pedido, /Orientação do orquestrador/);
  gravar(repo, 'specs/cad/orientacao.md', 'Lista vazia: lança RangeError (decisão provisória).');
  await rodarStoriesProduto(repo, {}, 'cad', { executar });
  assert.match(pedido, /Lista vazia: lança RangeError/);
  assert.match(pedido, /em aberto/, 'diz o que fazer com ela');
});

// ---------------------------------------------------------------- 3. desistia enquanto o time trabalhava
test('hook Stop: com um estágio rodando, cobra o outro pedido uma vez e deixa esperar, sem dar por desistido', () => {
  const repo = projeto();
  gravar(repo, 'specs/a/pipeline.json', { estado: 'rodando', estagio: 'build', tentativa_build: 1 });
  const trava = gravar(repo, 'specs/a/.lock', { pid: process.pid, inicio: Date.now() });
  gravar(repo, 'intent/b.md', '# b\nStatus: approved\n');
  assert.match(JSON.parse(parar(repo)).reason, /b: intent aprovado/);
  for (let i = 0; i < 6; i++) assert.equal(parar(repo), '', `parada ${i + 2}: o fim do estágio acorda`);
  assert.equal(lerAus(repo).parado, null, 'esperar o time não é desistir');
  // O estágio acabou: volta a cobrar, e girar em falso ainda conta desde o começo.
  writeFileSync(trava, '{}');
  assert.match(JSON.parse(parar(repo)).reason, /stage a/);
  let voltas = 1;
  while (JSON.parse(parar(repo)).decision === 'block') voltas++;
  assert.ok(voltas <= AUSENTE.limite_voltas, `voltas ${voltas}`);
  assert.ok(lerAus(repo).parado);
});

test('com demanda rodando, o plano do próximo pedido e docs/decisions.md se gravam; o plano em obra, código e arquitetura não', () => {
  const repo = projeto();
  gravar(repo, 'specs/a/pipeline.json', { estado: 'rodando', estagio: 'build', tentativa_build: 1, slug: 'a' });
  const nega = (rel) => escritaDoOrquestrador({ abs: join(repo, ...rel.split('/')), raiz: repo, entrada: { content: 'x' }, sempre: true });
  assert.equal(nega('docs/planos/b/plano.html'), null);
  assert.equal(nega('docs/decisions.md'), null);
  for (const rel of ['src/a.mjs', 'README.md', 'docs/outro.md', 'docs/planos/a/plano.html', 'docs/planos/solto.html', 'docs/planos/b/x/y.html', 'docs/adr/0001-x.md', 'docs/arquitetura/arquitetura.json', 'specs/a/pipeline.json', 'VISION.md']) assert.ok(nega(rel), rel);
});

// ---------------------------------------------------------------- 4. plano sem as caixas do contrato
const PLANO = `<!doctype html><html><body data-slug="cad" data-intent="intent/cad.md"><h1>Cad</h1><p data-tipo-demanda="feature">feature</p>
<section id="objetivo"><p>Cadastrar</p></section>
<div class="phase" data-fase="1" data-status="draft"><h2>S1</h2><ul>
<li data-id="T1" data-tipo="tarefa" data-dono="dev-1" data-arquivos="src/a.mjs">Criar <code>src/a.mjs</code></li>
<li data-id="A1" data-tipo="aceite" data-prova="teste"><code class="status">[]</code> enviar nome → criada</li>
<li data-id="V1" data-tipo="validacao" data-por="verify"><span class="evid" data-run=""></span> verify</li>
<li>nota sem id</li></ul></div></body></html>`;

test('completarCaixas: põe só a caixa e a evidência que faltam, uma vez, sem mexer no resto', () => {
  const { html, ids } = completarCaixas(PLANO);
  assert.deepEqual(ids, ['T1', 'A1', 'V1']);
  assert.equal((html.match(/class="status"/g) || []).length, 3);
  assert.equal((html.match(/class="evid"/g) || []).length, 3);
  assert.equal(html.replace(/<code class="status">\[\]<\/code> ?/g, '').replace(/<span class="evid"[^>]*><\/span> ?/g, ''), PLANO.replace(/<code class="status">\[\]<\/code> ?/g, '').replace(/<span class="evid"[^>]*><\/span> ?/g, ''));
  assert.deepEqual(completarCaixas(html), { html, ids: [] }, 'idempotente');
  assert.deepEqual(lerPlano(html).fases[0].itens.map((i) => [i.id, i.texto]), lerPlano(PLANO).fases[0].itens.map((i) => [i.id, i.texto]));
  // Nem completar as caixas nem aprovar reescrevendo o plano inteiro sem elas pede outra conferência do arquiteto; mudar o texto, sim.
  assert.equal(hashDoConteudo(PLANO), hashDoConteudo(html));
  assert.notEqual(hashDoConteudo(PLANO.replace('src/a.mjs">', 'src/b.mjs">')), hashDoConteudo(html));
  assert.equal(hashDoConteudo(completarCaixas(PLANO.replace('data-status="draft"', 'data-status="approved"')).html), hashDoConteudo(html));
});

test('plano gerar: completa as caixas que faltam, avisa e a marca do hub passa a funcionar', () => {
  const repo = projeto(null);
  execFileSync('git', ['init', '-q', '-b', 'dev'], { cwd: repo, windowsHide: true });
  gravar(repo, 'intent/cad.md', '# cad\nTipo: feature\nStatus: approved\n');
  const arq = gravar(repo, 'docs/planos/cad/plano.html', PLANO.replace('<li>nota sem id</li>', ''));
  const r = JSON.parse(execFileSync(process.execPath, [HUB, 'plano', 'gerar', 'cad'], { cwd: repo, windowsHide: true, encoding: 'utf8' }).trim().split('\n').pop());
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.caixas_completadas, ['T1', 'A1', 'V1']);
  assert.deepEqual(marcar(repo, 'cad', 'T1', { status: '[x]', evidencia: 'verify pass', por: 'hub' }), { ok: true, mudou: true });
  assert.match(readFileSync(arq, 'utf8'), /verify pass/);
});

test('marcar: item sem caixa diz como consertar', () => {
  const repo = projeto(null);
  gravar(repo, 'docs/planos/cad/plano.html', PLANO);
  registrarHashDoPlano(repo, 'cad');
  assert.match(marcar(repo, 'cad', 'T1', { status: '[x]', evidencia: 'x', por: 'hub' }).erro, /plano gerar cad/);
});

// ---------------------------------------------------------------- 5. reprovado por README que ninguém pediu
test('tester sem app: README sem exemplo não é falha, a não ser que um critério peça', () => {
  const t = promptTester({ slug: 's', wt: '/w', spec: 'SPEC.md', criterios: 'A1', tarefas: [], resultado: 'r.json', tmp: '/t', semApp: true, comandos: {} });
  assert.match(t, /exemplo de uso do README, se ele traz um/);
  assert.match(t, /não é gap/);
});

const estadoCom = (g, origem) => { const e = novoEstado('s'); anexarGaps(e, [g], { origem, rodada: 1 }); e.rodada = 1; return e; };
const README = { dono: 'dev-1', descricao: 'README sem exemplo de uso', evidencia: 'README.md:1' };
const conferir = (e, status, extra = {}) => conferirRodada(e, { status: 'ok', veredito: 'aprovado', itens: [{ id: 'A1', status: 'ok' }], checklist: [{ id: 'K1', status, evidencia: 'README.md:1' }], gaps: [], ...extra }, { delta: {}, rodada: 2 });

test('re-review: o revisor pode dizer que o achado do tester está fora da SPEC; vira sugestão e não volta ao dev', () => {
  const e = estadoCom(README, 'e2e');
  const r = conferir(e, 'fora_da_spec');
  assert.deepEqual(r.gaps, []);
  assert.deepEqual(r.rebaixados.map((x) => x.texto), [README.descricao]);
  assert.match(r.rebaixados[0].motivo, /fora da SPEC/);
  assert.equal(e.checklist[0].estado, 'fora_da_spec');
  assert.equal(itemAberto(e.checklist[0]), false);
  assert.match(textoRubrica(rubricaDe(e, {}), 's'), /K1 · fora_da_spec/, 'o dono vê na rubrica');
});

test('re-review: fora_da_spec não vale para achado do próprio revisor, da aprovação, ligado a critério ou repetido em gaps', () => {
  for (const [e, extra] of [
    [estadoCom(README, 'review'), {}],
    [estadoCom(README, 'aprovar'), {}],
    [estadoCom({ ...README, criterio: 'A1' }, 'e2e'), {}],
    [estadoCom(README, 'e2e'), { gaps: [{ ...README, item: 'K1' }], veredito: 'reprovado' }],
  ]) {
    const r = conferir(e, 'fora_da_spec', extra);
    assert.equal(r.gaps.length, 1, JSON.stringify(e.checklist));
    assert.equal(itemAberto(e.checklist[0]), true);
  }
  assert.equal(conferir(estadoCom(README, 'e2e'), 'nao_feito').gaps.length, 1, 'não feito segue voltando ao dev');
});

test('re-review: o pedido mostra quais itens são do tester e quando usar fora_da_spec', () => {
  const e = estadoCom(README, 'e2e');
  const p = promptReviewer({ slug: 's', wt: '/w', spec: 'SPEC.md', base: 'b', tarefas: [], resultado: 'r.json', rodada: 2, desde: 'abc', checklist: e.checklist });
  assert.match(p, /K1 \[dev-1\].*tester/);
  assert.match(p, /fora_da_spec/);
});
