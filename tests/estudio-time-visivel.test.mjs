// E6-5: time visível no Estúdio. Um card permanente por papel desde a abertura do projeto (estado, identidade, última
// entrega) e a conversa sob demanda com produto e arquiteto (a TUI do papel pela ponte, que fecha quando o dono encerra).
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { grafoDemanda, grafoVazio, linhasDeEventos } from '../plugin/estudio/modelo.mjs';
import { CONVERSAVEIS, cardsDoTime, fiosDoTime, papelDoAgente, varrerEntregas } from '../plugin/estudio/time.mjs';
import { idDaConversa, prepararConversa } from '../plugin/estudio/conversa.mjs';
import { PAPEIS } from '../plugin/hub/lib/papeis.mjs';

function repoCom(team = {}) {
  const repo = mkdtempSync(join(tmpdir(), 'agy-time-vis-'));
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ pr_base: 'main', ...team }));
  return repo;
}
const gravar = (arq, obj) => { mkdirSync(join(arq, '..'), { recursive: true }); writeFileSync(arq, typeof obj === 'string' ? obj : JSON.stringify(obj)); };

test('modelo: sem nenhum run, há um card de papel para cada papel do time, parado e com a identidade', () => {
  const repo = repoCom({ motores: { padrao: 'agy', produto: 'claude', arquiteto: 'codex' }, modelos: { claude: { padrao: 'sonnet', produto: 'opus', esforcos: { produto: 'high' } } } });
  const g = grafoVazio(repo);
  assert.deepEqual(g.nos.map((n) => n.id), ['orq'], 'os nós de sessão não mudam: só o orquestrador');
  assert.deepEqual(g.time.map((n) => n.papel), PAPEIS, 'um card por papel, na ordem do painel Time');
  for (const n of g.time) {
    assert.equal(n.tipo, 'papel');
    assert.equal(n.id, `time-${n.papel}`);
    assert.equal(n.estado, 'fila');
    assert.equal(n.statusChave, 'parado');
    assert.equal(n.ultimaEntrega, null, 'sem run, sem entrega');
  }
  const produto = g.time.find((n) => n.papel === 'produto');
  assert.deepEqual([produto.motor, produto.modelo, produto.esforco], ['Claude', 'opus', 'high'], 'identidade: motor, modelo e esforço do team.json');
  assert.ok(produto.identidade.escreve.includes('docs/produto/**'), 'escreve da persona');
  assert.ok(produto.identidade.nunca.includes('src/**'), 'nunca da persona');
  assert.equal(g.time.find((n) => n.papel === 'dev').conversa, null, 'dev não tem conversa');
});

test('modelo: o orquestrador (nó orq) segue como estava', () => {
  const repo = repoCom();
  const orq = grafoVazio(repo).nos[0];
  assert.deepEqual([orq.id, orq.sub, orq.motor, orq.persona], ['orq', 'Claude Code', 'Claude', 'orquestrador']);
});

test('modelo: a última entrega vem dos resultado.json dos runs; o estado, dos cards de run', () => {
  const repo = repoCom();
  const slug = 'demo';
  gravar(join(repo, 'specs', slug, 'pipeline.json'), { slug, estado: 'rodando', estagio: 'review', estagios: ['build', 'review'], historico: [], branch: 'b', base: 'main', tentativa_build: 1, atualizado: '2026-01-01T00:00:00Z' });
  gravar(join(repo, 'specs', slug, 'tarefas', 'dev-1.md'), '# dev-1\nArquivos seus (só estes): a.txt\n');
  gravar(join(repo, 'specs', slug, 'runs', 'build-1', 'dev-1', 'resultado.json'), { status: 'ok', resumo: 'feito' });
  gravar(join(repo, 'specs', slug, 'runs', 'review-1', 'reviewer', 'resultado.json'), { status: 'ok', veredito: 'reprovado' });
  gravar(join(repo, 'specs', slug, 'runs', 'stories-1', 'produto', 'resultado.json'), { status: 'ok' });
  gravar(join(repo, '.agy-sdlc', 'fundacao', 'runs', '001-debate-arquiteto', 'resultado.json'), { status: 'bloqueado' });
  const g = grafoDemanda(repo, slug);
  const por = Object.fromEntries(g.time.map((n) => [n.papel, n]));
  assert.equal(por.dev.ultimaEntrega.demanda, slug);
  assert.equal(por.dev.ultimaEntrega.run, 'build-1');
  assert.equal(por.dev.ultimaEntrega.resultado, 'ok');
  assert.equal(por.reviewer.ultimaEntrega.resultado, 'reprovado', 'o veredito vale mais que o status');
  assert.match(por.reviewer.ultimaEntrega.quando, /^\d{4}-\d\d-\d\dT/);
  assert.equal(por.produto.ultimaEntrega.run, 'stories-1');
  assert.deepEqual([por.arquiteto.ultimaEntrega.demanda, por.arquiteto.ultimaEntrega.resultado], ['fundação', 'bloqueado'], 'a fundação também conta');
  assert.equal(por.tester.ultimaEntrega, null);
  // Cards de run continuam em nos; o permanente liga a eles por um fio e não duplica o nó.
  assert.ok(g.nos.some((n) => n.id === 'dev-1'), 'card de run do dev continua');
  assert.ok(!g.nos.some((n) => n.tipo === 'papel'), 'o card permanente não entra em nos');
  assert.ok(g.fiosTime.some((f) => f.de === 'time-dev' && f.para === 'dev-1'));
  assert.ok(g.fiosTime.some((f) => f.de === 'time-reviewer' && f.para === 'reviewer') || !g.nos.some((n) => n.id === 'reviewer'));
});

test('modelo: papel com run ativo fica trabalhando; erro e bloqueio aparecem; sem run, parado', () => {
  const repo = repoCom();
  const nos = [{ tipo: 'agente', papel: 'dev', id: 'dev-1', estado: 'ativo' }, { tipo: 'agente', papel: 'reviewer', id: 'reviewer', estado: 'bloqueado' }, { tipo: 'agente', papel: 'tester', id: 'tester', estado: 'erro' }, { tipo: 'agente', papel: 'document', id: 'document', estado: 'ok' }];
  const por = Object.fromEntries(cardsDoTime(repo, {}, nos, { cache: false }).map((n) => [n.papel, n]));
  assert.deepEqual([por.dev.estado, por.dev.status], ['ativo', 'trabalhando']);
  assert.equal(por.reviewer.status, 'bloqueado');
  assert.equal(por.tester.status, 'erro');
  assert.equal(por.document.status, 'parado', 'entregou: o papel volta a parado');
  assert.equal(por.produto.status, 'parado');
  assert.equal(fiosDoTime(nos).length, 4);
});

test('modelo: papelDoAgente e varrerEntregas reconhecem dev-N, lentes e papéis', () => {
  assert.deepEqual(['dev-3', 'reviewer', 'reviewer-seguranca', 'tester', 'xyz', 'hub'].map(papelDoAgente), ['dev', 'reviewer', 'reviewer', 'tester', null, null]);
  assert.deepEqual(varrerEntregas(repoCom()), {});
});

test('modelo: conversa possível só para produto e arquiteto, e o motivo quando o motor é agy', () => {
  assert.deepEqual(CONVERSAVEIS, ['produto', 'arquiteto']);
  const por = Object.fromEntries(cardsDoTime(repoCom(), { motores: { padrao: 'agy', arquiteto: 'codex' } }, [], { cache: false }).map((n) => [n.papel, n]));
  assert.deepEqual(por.produto.conversa, { possivel: false, motivo: 'agy' });
  assert.deepEqual(por.arquiteto.conversa, { possivel: true, motivo: null });
  assert.equal(por.qualidade.conversa, null, 'qualidade não conversa');
});

test('conversa: produto no Claude monta o comando pela ponte, com o resumo do projeto e a identidade', () => {
  const repo = repoCom({ motores: { padrao: 'agy', produto: 'claude' }, modelos: { claude: { padrao: 'sonnet', produto: 'opus', esforcos: { produto: 'high' } } } });
  writeFileSync(join(repo, '.ai-memory.toml'), 'project = "meu-proj"\nworkspace = "default"\n');
  gravar(join(repo, 'docs', 'progress.md'), '# progresso\n');
  gravar(join(repo, '.agy-sdlc', 'resumos', '2026-03-01.md'), 'velho');
  gravar(join(repo, '.agy-sdlc', 'resumos', '2026-03-02.md'), 'entregou X');
  const r = prepararConversa(repo, JSON.parse(readFileSync(join(repo, '.agy-sdlc', 'team.json'), 'utf8')), 'produto');
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.id, idDaConversa('produto'));
  assert.equal(r.motor, 'claude');
  assert.equal(r.cwd, repo);
  const a = r.args;
  assert.match(a[0], /contexto\.md/, 'o texto de abertura vem antes das opções');
  assert.equal(a[a.indexOf('--model') + 1], 'opus');
  assert.equal(a[a.indexOf('--effort') + 1], 'high');
  assert.equal(a[a.indexOf('--permission-mode') + 1], 'dontAsk', 'sempre sob a política da ponte');
  assert.ok(a.includes('--session-id') && a.includes('--strict-mcp-config'));
  assert.ok(!a.some((x) => /dangerously|bypass/i.test(x)));
  assert.match(r.env.BATUTA_PONTE, /ponte\.json$/);
  const ponte = JSON.parse(readFileSync(r.env.BATUTA_PONTE, 'utf8'));
  assert.equal(ponte.ctx.papel, 'produto', 'a política é a do papel produto');
  const ctx = readFileSync(r.contexto, 'utf8');
  assert.match(ctx, /project "meu-proj"/, 'a memória entra só como informação');
  assert.doesNotMatch(ctx, /memory_query/, 'a sessão não tem ferramenta de memória: nada de mandar chamá-la');
  assert.match(ctx, /<batuta_estado>[\s\S]*Demandas:/, 'estado real do projeto (resumoEstado)');
  assert.match(ctx, /- docs\/progress\.md/, 'documentos que existem');
  assert.doesNotMatch(ctx, /- docs\/decisions\.md/, 'documento que não existe fica de fora');
  assert.match(ctx, /Resumo do dia mais recente[\s\S]*2026-03-02[\s\S]*entregou X/, 'resumo do dia mais recente');
  assert.doesNotMatch(ctx, /2026-03-01/, 'só o mais recente');
  assert.match(ctx, /docs\/produto\/\*\*/, 'escreve do papel');
  assert.match(ctx, /sdlc-produto|Profissão e finalidade/, 'persona do papel');
  assert.ok(existsSync(r.runDir));
});

test('conversa: arquiteto no Codex monta o comando do Codex com modelo e esforço do papel', () => {
  const repo = repoCom({ motores: { padrao: 'agy', arquiteto: 'codex' }, modelos: { codex: { padrao: 'gpt-6-luna', esforcos: { arquiteto: 'high' } } } });
  const r = prepararConversa(repo, JSON.parse(readFileSync(join(repo, '.agy-sdlc', 'team.json'), 'utf8')), 'arquiteto');
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.motor, 'codex');
  assert.equal(r.args[r.args.indexOf('-m') + 1], 'gpt-6-luna');
  assert.ok(r.args.includes('model_reasoning_effort="high"'));
  assert.ok(r.args.includes('approval_policy="never"'));
  assert.ok(!r.args.some((x) => /danger-full-access|bypass-approvals/.test(x)));
});

test('conversa: recusa qualidade, papéis sem conversa, agy e motor sem ponte', () => {
  const repo = repoCom({ motores: { padrao: 'agy', arquiteto: 'opencode' } });
  const team = JSON.parse(readFileSync(join(repo, '.agy-sdlc', 'team.json'), 'utf8'));
  const q = prepararConversa(repo, team, 'qualidade');
  assert.deepEqual([q.ok, q.codigo], [false, 'qualidade']);
  assert.match(q.erro, /sem história/);
  assert.equal(prepararConversa(repo, team, 'dev').codigo, 'papel');
  assert.equal(prepararConversa(repo, team, '../x').codigo, 'papel');
  const agy = prepararConversa(repo, team, 'produto');
  assert.deepEqual([agy.ok, agy.codigo], [false, 'agy']);
  assert.match(agy.erro, /agy.*sem TUI|não tem TUI/);
  assert.equal(prepararConversa(repo, team, 'arquiteto').codigo, 'motor');
  assert.ok(!existsSync(join(repo, '.agy-sdlc', 'conversas')), 'recusada não cria sessão nem arquivo');
});

// ---- Estúdio real: abrir e fechar ----
const FAKE = `
const fs = require('node:fs'); const path = require('node:path');
fs.writeFileSync(path.join(process.cwd(), 'conversa-fake.json'), JSON.stringify({ pid: process.pid, args: process.argv.slice(2) }));
setInterval(() => {}, 1000);
`;
const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const esperar = async (cond, ms = 15000) => { const f = Date.now() + ms; while (Date.now() < f) { if (await cond()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };

test('Estúdio: Conversar abre a TUI do papel, recusa qualidade e agy, e Fechar encerra o processo [estúdio real]', { timeout: 90000 }, async () => {
  const repo = repoCom({ motores: { padrao: 'agy', produto: 'claude', arquiteto: 'agy' } });
  const fake = join(repo, 'fake-claude.cjs');
  writeFileSync(fake, FAKE);
  gravar(join(repo, 'specs', 'demo', 'pipeline.json'), { slug: 'demo', estado: 'concluido', estagio: 'document', estagios: ['build', 'review'], historico: [], branch: 'b', base: 'main', tentativa_build: 1, atualizado: '2026-01-01T00:00:00Z' });
  process.env.AGY_SDLC_CLAUDE_BIN = `${process.execPath}|${fake}`;
  const { iniciarEstudio } = await import('../plugin/estudio/server.mjs');
  const e = await iniciarEstudio(repo, 0);
  try {
    const base = `http://127.0.0.1:${e.porta}`;
    const H = { 'x-estudio-token': e.token, 'content-type': 'application/json' };
    const post = (p, b) => fetch(`${base}${p}`, { method: 'POST', headers: H, body: JSON.stringify(b) });
    assert.equal((await post('/api/papel/conversar', { papel: 'qualidade' })).status, 400, 'qualidade não conversa');
    assert.equal((await post('/api/papel/conversar', { papel: 'dev' })).status, 400, 'dev não tem conversa');
    const agy = await post('/api/papel/conversar', { papel: 'arquiteto' });
    assert.equal(agy.status, 409, 'motor agy: não abre');
    assert.match((await agy.json()).erro, /agy/);
    assert.equal((await fetch(`${base}/api/papel/conversar`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"papel":"produto"}' })).status, 403, 'exige o token');
    assert.equal((await post('/api/papel/conversar/fechar', { papel: 'produto' })).status, 404, 'sem conversa aberta');

    const ab = await post('/api/papel/conversar', { papel: 'produto' });
    assert.equal(ab.status, 200, await ab.text());
    const arq = join(repo, 'conversa-fake.json');
    assert.ok(await esperar(() => existsSync(arq)), 'o harness subiu');
    const { pid, args } = JSON.parse(readFileSync(arq, 'utf8'));
    assert.match(args[0], /contexto\.md/);
    assert.ok(args.includes('--session-id') && args.includes('dontAsk'));
    const lista = await (await fetch(`${base}/api/pty`, { headers: H })).json();
    assert.ok(lista.terminais.some((x) => x.id === 'conversa-produto' && x.vivo));
    const dois = await post('/api/papel/conversar', { papel: 'produto' });
    assert.equal((await dois.json()).jaAberta, true, 'não abre duas');
    // O card permanente mostra o terminal enquanto a conversa vive.
    const g = await (await fetch(`${base}/api/grafo?slug=demo&t=${e.token}`)).json();
    const card = g.time.find((n) => n.papel === 'produto');
    assert.equal(card.pty, 'conversa-produto');
    assert.equal(card.status, 'conversando');
    assert.equal(g.time.find((n) => n.papel === 'arquiteto').pty, null);

    assert.equal((await post('/api/papel/conversar/fechar', { papel: 'produto' })).status, 200);
    assert.ok(await esperar(() => !vivo(pid), 15000), 'fechar encerra o processo da TUI');
    assert.ok(await esperar(async () => !(await (await fetch(`${base}/api/pty`, { headers: H })).json()).terminais.some((x) => x.id === 'conversa-produto' && x.vivo)), 'o terminal sai da lista de vivos');
    const g2 = await (await fetch(`${base}/api/grafo?slug=demo&t=${e.token}`)).json();
    assert.equal(g2.time.find((n) => n.papel === 'produto').pty, null, 'depois de fechar, o card volta ao resumo');
  } finally {
    e.fechar();
    delete process.env.AGY_SDLC_CLAUDE_BIN;
  }
});

// Visto em uso: a qualidade escrevia os testes de aceite e a lista de sessões mostrava só o orquestrador; por OpenCode, até o card dizia "parado".
test('modelo: papel sem card de run aparece trabalhando no estágio da demanda, sem depender de terminal', () => {
  const repo = repoCom(); const slug = 'demo'; const agora = Date.now(); const iso = (ms) => new Date(ms).toISOString();
  gravar(join(repo, 'specs', slug, 'pipeline.json'), { slug, estado: 'rodando', estagio: 'aceite', estagios: ['aceite', 'build', 'review'], historico: [], branch: 'b', base: 'main', tentativa_build: 1 });
  const lock = join(repo, 'specs', slug, '.lock'); const sessao = (run, papel, x) => gravar(join(repo, 'specs', slug, 'runs', run, papel, 'sessao.json'), x);
  const estados = () => Object.fromEntries(grafoDemanda(repo, slug).time.map((n) => [n.papel, n.statusChave]));
  sessao('aceite-1', 'qualidade', { inicio: iso(agora - 60000) }); sessao('aceite-0', 'produto', { inicio: iso(agora - 3600000) });
  assert.equal(estados().qualidade, 'parado', 'sem estágio rodando, sessão sem fim é sobra');
  gravar(lock, { pid: process.pid, inicio: agora - 120000, batida: agora });
  assert.equal(estados().qualidade, 'ativo');
  assert.equal(estados().produto, 'parado', 'sessão de antes deste estágio');
  sessao('aceite-1', 'qualidade', { inicio: iso(agora - 60000), fim: iso(agora) });
  assert.equal(estados().qualidade, 'parado', 'terminou');
});

test('horas dos cards saem no relógio da máquina, não em UTC', () => {
  assert.match(linhasDeEventos([{ t: new Date(2026, 11, 29, 16, 0, 7).toISOString(), tipo: 'erro', fase: 'x', erro: 'y' }])[0].t, /^16:00:07 /);
  assert.match(linhasDeEventos([{ tipo: 'erro', fase: 'x', erro: 'y' }])[0].t, /^\s+✗/, 'evento sem hora não mostra data inválida');
});
