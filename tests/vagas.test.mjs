// F9: vagas do projeto (vagas.mjs) e o passo do laço com max_agentes/max_demandas. A1–A5 da SPEC.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { agentesEmUso, categoriaDe, PRIORIDADE, proximaVaga } from '../plugin/hub/lib/vagas.mjs';
import { abrirDemanda, abrirNoFilho, executar, hashDoPlano, lerLaco, marcarNaoAbre, passo, statusDoWorktree } from '../plugin/hub/lib/laco.mjs';
import { arquivosDaSpec, cruzam, itensDaCelula, pausar, sobreposicao } from '../plugin/hub/lib/freios.mjs';
import { projetoHub } from './projeto-hub.mjs';
import { hashDoConteudo } from '../plugin/hub/lib/plano.mjs';
import { lerTeam, TEAM_PADRAO } from '../plugin/hub/lib/pipeline.mjs';

process.env.AGY_SDLC_TESTE = '1'; // libera AGY_SDLC_HUB_BIN (hub falso) neste processo e nos filhos
const AGORA = new Date(2026, 11, 8, 12, 0, 0).getTime();
const repoNovo = (team = {}) => {
  const repo = mkdtempSync(join(tmpdir(), 'agy-vagas-'));
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify(team));
  return repo;
};
const demanda = (repo, slug, p = {}, tarefas = 0) => {
  mkdirSync(join(repo, 'specs', slug, 'tarefas'), { recursive: true });
  writeFileSync(join(repo, 'specs', slug, 'pipeline.json'), JSON.stringify({ slug, estado: 'rodando', estagio: 'build', tentativa_build: 1, atualizado: '2026-12-08T10:00:00.000Z', base: 'main', ...p }));
  for (let i = 1; i <= tarefas; i++) writeFileSync(join(repo, 'specs', slug, 'tarefas', `dev-${i}.md`), `# dev-${i}\n`);
};
const spec = (repo, slug, arquivos, status = 'approved') => {
  mkdirSync(join(repo, 'specs', slug), { recursive: true });
  writeFileSync(join(repo, 'specs', slug, 'SPEC.md'), `# SPEC\nStatus: ${status}\n\n## Arquivos e donos\n| Arquivo | Dono |\n|---|---|\n${arquivos.map((a) => `| ${a} | dev-1 |`).join('\n')}\n\n## Contrato\n`);
};
const intent = (repo, slug) => {
  mkdirSync(join(repo, 'intent'), { recursive: true });
  writeFileSync(join(repo, 'intent', `${slug}.md`), `# Intent\nStatus: approved\nSlug: ${slug}\n`);
};
const livre = () => null;
const semTrava = () => null;
const vivo = () => ({ pid: process.pid, vivo: true });
const acoesDe = (repo, opts = {}) => passo(repo, AGORA, { freios: livre, lerTrava: semTrava, ...opts });

test('C1: PRIORIDADE e padrões do time', () => {
  assert.deepEqual(PRIORIDADE, ['aprovar', 'review', 'correcao', 'e2e', 'document', 'enxame', 'build', 'batedor']);
  assert.equal(TEAM_PADRAO.max_agentes, 3);
  assert.equal(TEAM_PADRAO.max_demandas, 1);
  assert.equal(lerTeam(repoNovo()).max_agentes, 3);
  assert.equal(lerTeam(repoNovo({ max_demandas: 2 })).max_demandas, 2);
});

test('categoriaDe: build com gaps pendentes é correcao', () => {
  assert.equal(categoriaDe({ estagio: 'build' }), 'build');
  assert.equal(categoriaDe({ estagio: 'build', gaps_pendentes: [{ dono: 'dev-1' }] }), 'correcao');
  assert.equal(categoriaDe({ estagio: 'review' }), 'review');
  assert.equal(categoriaDe({ estagio: 'aprovar' }), 'aprovar');
  assert.equal(categoriaDe({ estado: 'aguardando_aprovacao', estagio: 'aprovar' }), 'aprovar');
});

test('A2: com max_agentes 3 e 4 agentes pedidos, proximaVaga não passa de 3', () => {
  const pedidos = ['a', 'b', 'c', 'd'].map((slug) => ({ slug, estagio: 'build', agentes: 1 }));
  const r = proximaVaga(pedidos, 0, { max_agentes: 3 });
  assert.equal(r.reduce((s, x) => s + x.agentes, 0), 3);
  assert.deepEqual(r.map((x) => x.slug), ['a', 'b', 'c']);
  assert.deepEqual(proximaVaga(pedidos, 2, { max_agentes: 3 }).map((x) => x.slug), ['a']);
  assert.deepEqual(proximaVaga(pedidos, 3, { max_agentes: 3 }), []);
  assert.deepEqual(proximaVaga([{ slug: 'g', estagio: 'build', agentes: 4 }], 0, { max_agentes: 3 }), [], 'demanda nunca é dividida');
});

test('A3: review de A e build novo de B com 1 vaga: o review vai primeiro', () => {
  const r = proximaVaga([{ slug: 'B', estagio: 'build', agentes: 1 }, { slug: 'A', estagio: 'review', agentes: 1 }], 2, { max_agentes: 3 });
  assert.deepEqual(r.map((x) => x.slug), ['A']);
  const r2 = proximaVaga([{ slug: 'b', estagio: 'build', agentes: 1 }, { slug: 'c', estagio: 'build', agentes: 1, gaps_pendentes: [{}] }, { slug: 'e', estagio: 'e2e', agentes: 1 }], 0, { max_agentes: 3 });
  assert.deepEqual(r2.map((x) => x.slug), ['c', 'e', 'b'], 'correcao > e2e > build');
});

test('prioridade maior que não cabe segura as menores (não fura a fila)', () => {
  const r = proximaVaga([{ slug: 'rev', estagio: 'review', agentes: 2 }, { slug: 'b', estagio: 'build', agentes: 1 }], 2, { max_agentes: 3 });
  assert.deepEqual(r, []);
});

test('agentesEmUso: trava viva × agentes do estágio; trava morta não conta', () => {
  const repo = repoNovo({ max_paralelo: 3 });
  demanda(repo, 'a', { estagio: 'build' }, 2); demanda(repo, 'b', { estagio: 'review' }, 2); demanda(repo, 'c', { estagio: 'build' }, 3);
  const travas = { a: { vivo: true }, b: { vivo: true }, c: { vivo: false } };
  const lerTrava = (arq) => travas[arq.replace(/\\/g, '/').split('/').slice(-2)[0]] || null;
  assert.equal(agentesEmUso(repo, { lerTrava }), 3, 'a=2 devs, b=1 reviewer, c morta');
  assert.equal(agentesEmUso(repo, { lerTrava: semTrava }), 0);
});

test('passo: com 3 agentes em uso, demanda nova do mesmo estágio espera; review passa na frente', () => {
  const repo = repoNovo({ max_agentes: 3 });
  demanda(repo, 'a', { estagio: 'build' }, 3);
  demanda(repo, 'b', { estagio: 'build' }, 1);
  demanda(repo, 'r', { estagio: 'review' }, 1);
  const lerTrava = (arq) => (/[\\/]a[\\/]\.lock$/.test(arq) ? { vivo: true } : null);
  assert.deepEqual(acoesDe(repo, { lerTrava }).map((x) => x.acao), ['nada', 'nada', 'nada'], 'a ocupa as 3 vagas');
  const repo2 = repoNovo({ max_agentes: 3 });
  demanda(repo2, 'a', { estagio: 'build' }, 2);
  demanda(repo2, 'b', { estagio: 'build' }, 1);
  demanda(repo2, 'r', { estagio: 'review' }, 1);
  const lt = (arq) => (/[\\/]a[\\/]\.lock$/.test(arq) ? { vivo: true } : null);
  const por = Object.fromEntries(acoesDe(repo2, { lerTrava: lt }).map((x) => [x.slug, x.acao]));
  assert.deepEqual(por, { a: 'nada', b: 'nada', r: 'stage' }, '1 vaga: o review de r vence o build de b');
});

test('A4: max_demandas 2 abre a seguinte só com sobreposição vazia', () => {
  const repo = repoNovo({ max_demandas: 2 });
  demanda(repo, 'a', {}, 1); spec(repo, 'a', ['plugin/x.mjs']);
  const lt = (arq) => (/[\\/]a[\\/]\.lock$/.test(arq) ? { vivo: true } : null);
  intent(repo, 'b'); spec(repo, 'b', ['plugin/x.mjs'], 'approved'); writeFileSync(join(repo, 'specs', 'b', 'tarefas.md'), '');
  mkdirSync(join(repo, 'specs', 'b', 'tarefas'), { recursive: true }); writeFileSync(join(repo, 'specs', 'b', 'tarefas', 'dev-1.md'), '# dev-1\n');
  const acoes = () => acoesDe(repo, { lerTrava: lt, arquivosTocados: () => [] });
  assert.deepEqual(acoes().filter((x) => x.acao === 'abrir'), [], 'arquivo em comum: não abre');
  spec(repo, 'b', ['plugin/y.mjs'], 'approved');
  assert.deepEqual(acoes().filter((x) => x.acao === 'abrir').map((x) => x.slug), ['b'], 'disjuntos: abre');
});

test('A4: arquivo já mudado na integração da demanda em voo também barra; dúvida não abre', () => {
  const repo = repoNovo({ max_demandas: 2 });
  demanda(repo, 'a', {}); spec(repo, 'a', ['plugin/x.mjs']);
  intent(repo, 'b'); spec(repo, 'b', ['plugin/y.mjs']);
  mkdirSync(join(repo, 'specs', 'b', 'tarefas'), { recursive: true }); writeFileSync(join(repo, 'specs', 'b', 'tarefas', 'dev-1.md'), '# dev-1\n');
  const lt = (arq) => (/[\\/]a[\\/]\.lock$/.test(arq) ? { vivo: true } : null);
  const abre = (arquivosTocados) => acoesDe(repo, { lerTrava: lt, arquivosTocados }).filter((x) => x.acao === 'abrir').length;
  assert.equal(abre(() => ['plugin/y.mjs']), 0, 'a já mexeu em y');
  assert.equal(abre(() => null), 0, 'sem como comparar: não abre');
  assert.equal(abre(() => ['plugin/z.mjs']), 1);
});

test('A4: SPEC nova sem arquivos declarados não abre ao lado de outra demanda', () => {
  const repo = repoNovo({ max_demandas: 2 });
  demanda(repo, 'a', {}); spec(repo, 'a', ['plugin/x.mjs']);
  intent(repo, 'b'); spec(repo, 'b', []);
  mkdirSync(join(repo, 'specs', 'b', 'tarefas'), { recursive: true }); writeFileSync(join(repo, 'specs', 'b', 'tarefas', 'dev-1.md'), '# dev-1\n');
  assert.equal(acoesDe(repo, { lerTrava: vivo, arquivosTocados: () => [] }).filter((x) => x.acao === 'abrir').length, 0);
});

test('A5: max_demandas 1 não abre demanda nova com outra aberta', () => {
  const repo = repoNovo({ max_demandas: 1 });
  demanda(repo, 'a', {}); spec(repo, 'a', ['plugin/x.mjs']);
  intent(repo, 'b'); spec(repo, 'b', ['plugin/y.mjs']);
  mkdirSync(join(repo, 'specs', 'b', 'tarefas'), { recursive: true }); writeFileSync(join(repo, 'specs', 'b', 'tarefas', 'dev-1.md'), '# dev-1\n');
  assert.equal(acoesDe(repo, { arquivosTocados: () => [] }).filter((x) => x.acao === 'abrir').length, 0);
});

test('abrir respeita os freios e a vaga de agente', () => {
  const repo = repoNovo({ max_demandas: 2, max_agentes: 3 });
  demanda(repo, 'a', {}, 3); spec(repo, 'a', ['plugin/x.mjs']);
  intent(repo, 'b'); spec(repo, 'b', ['plugin/y.mjs']);
  mkdirSync(join(repo, 'specs', 'b', 'tarefas'), { recursive: true }); writeFileSync(join(repo, 'specs', 'b', 'tarefas', 'dev-1.md'), '# dev-1\n');
  const lt = (arq) => (/[\\/]a[\\/]\.lock$/.test(arq) ? { vivo: true } : null);
  assert.equal(acoesDe(repo, { lerTrava: lt, arquivosTocados: () => [] }).filter((x) => x.acao === 'abrir').length, 0, 'a ocupa as 3 vagas');
  const repo2 = repoNovo({ max_demandas: 2 });
  demanda(repo2, 'a', {}); spec(repo2, 'a', ['plugin/x.mjs']);
  intent(repo2, 'b'); spec(repo2, 'b', ['plugin/y.mjs']);
  mkdirSync(join(repo2, 'specs', 'b', 'tarefas'), { recursive: true }); writeFileSync(join(repo2, 'specs', 'b', 'tarefas', 'dev-1.md'), '# dev-1\n');
  assert.equal(acoesDe(repo2, { lerTrava: vivo, freios: () => 'pausa: x', arquivosTocados: () => [] }).filter((x) => x.acao === 'abrir').length, 0, 'freio vence');
});

test('executar abrir: chama init e depois o stage', async () => {
  const repo = repoNovo();
  const chamadas = [];
  const saida = await executar(repo, [{ slug: 'b', acao: 'abrir', motivo: 'nova', atualizado: null }], { abrir: (r, s) => { chamadas.push(s); return { ok: true }; } });
  assert.deepEqual(chamadas, ['b']);
  assert.equal(saida[0].executado, true);
  const falha = await executar(repo, [{ slug: 'b', acao: 'abrir' }], { abrir: () => ({ ok: false, motivo: 'init recusou' }) });
  assert.equal(falha[0].executado, false);
  assert.equal(falha[0].detalhe, 'init recusou');
});

// ---------------------------------------------------------------- G1: arquivosDaSpec com SPEC real
test('G1: a célula da tabela vira itens limpos (vírgula, anotação, crase)', () => {
  assert.deepEqual(itensDaCelula('`x.mjs (novo)`'), ['x.mjs']);
  assert.deepEqual(itensDaCelula('a.js, b.js, c.mjs'), ['a.js', 'b.js', 'c.mjs']);
  assert.deepEqual(itensDaCelula('a.mjs (novo, D-28), `b.mjs`'), ['a.mjs', 'b.mjs']);
  assert.deepEqual(itensDaCelula('src/app/(auth)/page.tsx'), ['src/app/(auth)/page.tsx'], 'parêntese colado é do caminho');
  assert.deepEqual(itensDaCelula('src/{a,b}/c.js, d.js'), ['src/{a,b}/c.js', 'd.js'], 'vírgula dentro de chaves não separa');
  assert.deepEqual(itensDaCelula('.\\win\\x.js'), ['win/x.js']);
});

test('G1: SPECs reais do repo não deixam anotação nem lista crua nos arquivos, e a sobreposição enxerga o que cruza', () => {
  const raiz = import.meta.dirname;
  const lerSpec = (slug) => readFileSync(join(raiz, 'fixtures', 'specs-reais', slug, 'SPEC.md'), 'utf8');
  for (const slug of ['etapa3-f9-vagas', 'etapa3-f8-laco']) {
    const arqs = arquivosDaSpec(lerSpec(slug));
    assert.ok(arqs.length > 0, slug);
    for (const a of arqs) assert.doesNotMatch(a, /\s\(|,\s|`/, `${slug}: ${a}`);
  }
  assert.ok(arquivosDaSpec(lerSpec('etapa3-f9-vagas')).includes('plugin/hub/lib/vagas.mjs'), '"(novo)" saiu');
  // As duas SPECs listam plugin/hub/lib/laco.mjs: copiadas para um projeto, a segunda enxerga a primeira.
  const repo = repoNovo();
  demanda(repo, 'f8', {}); mkdirSync(join(repo, 'specs', 'f8'), { recursive: true }); writeFileSync(join(repo, 'specs', 'f8', 'SPEC.md'), lerSpec('etapa3-f8-laco'));
  const sobre = sobreposicao(repo, 'f9', lerSpec('etapa3-f9-vagas'));
  assert.ok(sobre.some((x) => x.slug === 'f8' && x.arquivos.includes('plugin/hub/lib/laco.mjs')), JSON.stringify(sobre));
});

// ---------------------------------------------------------------- G2: pasta, glob e dúvida
test('G2: cruzam trata pasta sem barra, glob e glob que não dá para avaliar', () => {
  assert.equal(cruzam('plugin/hub/lib', 'plugin/hub/lib/a.mjs'), true, 'pasta sem barra final');
  assert.equal(cruzam('plugin/hub/lib/', 'plugin/hub/lib/a.mjs'), true);
  assert.equal(cruzam('plugin/hub/lib/a.mjs', 'plugin/hub/lib'), true);
  assert.equal(cruzam('plugin/hub/lib', 'plugin/hub/librario/a.mjs'), false, 'só pasta inteira, não prefixo de nome');
  assert.equal(cruzam('plugin/**/*.mjs', 'plugin/hub/lib/a.mjs'), true);
  assert.equal(cruzam('plugin/**/*.mjs', 'docs/a.md'), false);
  assert.equal(cruzam('src/*.js', 'src/sub/a.js'), false, '* não atravessa pasta');
  assert.equal(cruzam('src/{a,b}.js', 'src/b.js'), true);
  assert.equal(cruzam('src/[ab].js', 'docs/x.md'), true, 'colchetes: não dá para avaliar, na dúvida cruza');
  assert.equal(cruzam('plugin/**', 'plugin/**/x'), true, 'dois globs: na dúvida cruzam');
});

const comTarefa = (repo, slug) => { mkdirSync(join(repo, 'specs', slug, 'tarefas'), { recursive: true }); writeFileSync(join(repo, 'specs', slug, 'tarefas', 'dev-1.md'), '# dev-1\n'); };
const abrem = (repo, opts = {}) => acoesDe(repo, { lerTrava: (arq) => (/[\\/]a[\\/]\.lock$/.test(arq) ? { vivo: true } : null), arquivosTocados: () => [], statusWorktree: () => [], ...opts }).filter((x) => x.acao === 'abrir').map((x) => x.slug);
const par = (arqA, arqB) => {
  const repo = repoNovo({ max_demandas: 2 });
  demanda(repo, 'a', {}); spec(repo, 'a', arqA);
  intent(repo, 'b'); spec(repo, 'b', arqB); comTarefa(repo, 'b');
  return repo;
};

test('G2: passo não abre com pasta sem barra, com glob que pega o arquivo e com glob não avaliável; abre com disjuntos', () => {
  assert.deepEqual(abrem(par(['plugin/hub/lib'], ['plugin/hub/lib/x.mjs'])), [], 'pasta sem barra');
  assert.deepEqual(abrem(par(['plugin/hub/lib/x.mjs'], ['plugin/hub/lib'])), [], 'pasta do outro lado');
  assert.deepEqual(abrem(par(['plugin/**/*.mjs'], ['plugin/hub/x.mjs'])), [], 'glob');
  assert.deepEqual(abrem(par(['src/[ab].js'], ['docs/x.md'])), [], 'glob que não dá para avaliar');
  assert.deepEqual(abrem(par(['a/x.js, a/y.js (novo)'], ['a/y.js'])), [], 'célula com lista e anotação (G1/G4)');
  assert.deepEqual(abrem(par(['a/x.js, a/y.js (novo)'], ['b/z.js, b/w.js (novo)'])), ['b'], 'disjuntos com listas');
});

// ---------------------------------------------------------------- G3: worktrees dos devs
test('G3: arquivo mudado no branch do dev ou não commitado no worktree dele barra; leitura que falha também', () => {
  const repo = par(['a/x.js'], ['b/z.js']);
  const raiz = join(repo, '.agy-sdlc', 'wt', 'a', 'dev-1'); mkdirSync(raiz, { recursive: true });
  assert.deepEqual(abrem(repo), ['b'], 'nada mudado: abre');
  assert.deepEqual(abrem(repo, { statusWorktree: () => ['b/z.js'] }), [], 'não commitado no worktree do dev');
  assert.deepEqual(abrem(repo, { arquivosTocados: (_r, _b, ramo) => (ramo.endsWith('--dev-1') ? ['b/z.js'] : []) }), [], 'commitado no branch do dev');
  assert.deepEqual(abrem(repo, { statusWorktree: () => null }), [], 'worktree ilegível: não abre');
  assert.deepEqual(abrem(repo, { arquivosTocados: (_r, _b, ramo) => (ramo.endsWith('--dev-1') ? null : []) }), [], 'branch do dev ilegível: não abre');
});

test('G3: statusDoWorktree lê arquivos novos, alterados e renomeados de um worktree real', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-st-'));
  const g = (...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: dir, windowsHide: true, stdio: 'ignore' });
  g('init', '-q'); writeFileSync(join(dir, 'a.txt'), '1'); writeFileSync(join(dir, 'b.txt'), '2'); g('add', '.'); g('commit', '-q', '-m', 'i');
  writeFileSync(join(dir, 'a.txt'), 'mudou'); writeFileSync(join(dir, 'novo.txt'), 'n'); g('mv', 'b.txt', 'c.txt');
  assert.deepEqual(statusDoWorktree(dir).sort(), ['a.txt', 'b.txt', 'c.txt', 'novo.txt']);
  assert.equal(statusDoWorktree(join(dir, 'nao-existe')), null);
});

// ---------------------------------------------------------------- G5/G6: abrir sem travar o laço
const hubFalso = (dir, { initMs = 0, initCodigo = 0, initErro = '' } = {}) => {
  const arq = join(dir, 'hub-falso.mjs');
  writeFileSync(arq, `import { appendFileSync } from 'node:fs';
const [cmd, slug] = process.argv.slice(2);
appendFileSync(${JSON.stringify(join(dir, 'chamadas.txt'))}, cmd + ' ' + slug + ' ' + (process.env.AGY_SDLC_ABRIR_TOKEN ? 'token' : '-') + '\\n');
if (cmd === 'init') { await new Promise((r) => setTimeout(r, ${initMs})); console.log(JSON.stringify(${initCodigo} ? { ok: false, erro: ${JSON.stringify(initErro)} } : { ok: true })); process.exit(${initCodigo}); }
setTimeout(() => process.exit(0), 200);
`);
  return arq;
};
const chamadasDe = (tmp) => { try { return readFileSync(join(tmp, 'chamadas.txt'), 'utf8'); } catch { return ''; } };
const esperarAte = async (cond, ms = 15000) => { const fim = Date.now() + ms; while (Date.now() < fim) { if (cond()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };

test('G5: o abrir não segura o laço durante um init lento; o init e o stage rodam no filho destacado', async () => {
  const repo = repoNovo(); const tmp = mkdtempSync(join(tmpdir(), 'agy-hf-'));
  mkdirSync(join(repo, 'specs', 'b'), { recursive: true });
  process.env.AGY_SDLC_HUB_BIN = hubFalso(tmp, { initMs: 2500 });
  try {
    const iniciados = [];
    const t0 = Date.now();
    const saida = await executar(repo, [{ slug: 'b', acao: 'abrir', atualizado: null }, { slug: 'a', acao: 'stage', atualizado: null }], { iniciar: (_r, s) => { iniciados.push(s); return { ok: true }; } });
    assert.ok(Date.now() - t0 < 1500, `o laço esperou o init (${Date.now() - t0} ms)`);
    assert.deepEqual(saida.map((x) => [x.slug, x.executado]), [['b', true], ['a', true]], 'a outra demanda avançou');
    assert.deepEqual(iniciados, ['a']);
    const lock = join(repo, 'specs', 'b', '.lock');
    const t = JSON.parse(readFileSync(lock, 'utf8'));
    assert.equal(t.abrindo, true); assert.notEqual(t.pid, process.pid, 'a trava é do filho');
    assert.ok(await esperarAte(() => /stage b/.test(chamadasDe(tmp))), 'o filho roda o stage depois do init');
    assert.match(chamadasDe(tmp), /^init b token/m);
  } finally { delete process.env.AGY_SDLC_HUB_BIN; }
});

test('G6: a reserva renova a batida enquanto o init roda; trava viva barra outro abrir', async () => {
  const repo = repoNovo(); const tmp = mkdtempSync(join(tmpdir(), 'agy-hf-'));
  mkdirSync(join(repo, 'specs', 'b'), { recursive: true });
  process.env.AGY_SDLC_HUB_BIN = hubFalso(tmp, { initMs: 3000 }); process.env.AGY_SDLC_ABRIR_BATIDA_MS = '150';
  try {
    assert.equal(abrirDemanda(repo, 'b').ok, true);
    const lock = join(repo, 'specs', 'b', '.lock');
    assert.ok(await esperarAte(() => { try { return JSON.parse(readFileSync(lock, 'utf8')).batida > JSON.parse(readFileSync(lock, 'utf8')).inicio + 100; } catch { return false; } }), 'batida renovada');
    assert.deepEqual([abrirDemanda(repo, 'b').ok, abrirDemanda(repo, 'b').motivo], [false, 'trava viva']);
    assert.ok(await esperarAte(() => /stage b/.test(chamadasDe(tmp)), 10000), 'o filho chegou ao stage');
  } finally { delete process.env.AGY_SDLC_HUB_BIN; delete process.env.AGY_SDLC_ABRIR_BATIDA_MS; }
});

test('G6: recusa permanente do init marca "não abre" até o intent ou a SPEC mudar; freio passageiro não marca', async () => {
  const repo = par(['a/x.js'], ['b/z.js']);
  const tmp = mkdtempSync(join(tmpdir(), 'agy-hf-'));
  const roda = async (hub) => { process.env.AGY_SDLC_HUB_BIN = hub; try { return await abrirNoFilho(repo, 'b', 'T'); } finally { delete process.env.AGY_SDLC_HUB_BIN; } };
  const r = await roda(hubFalso(tmp, { initCodigo: 1, initErro: 'falta ao menos uma tarefa' }));
  assert.equal(r.ok, false);
  assert.equal(lerLaco(repo).naoAbre.b.hash, hashDoPlano(repo, 'b'));
  assert.deepEqual(abrem(repo), [], 'o candidato recusado fica de fora');
  intent(repo, 'c'); spec(repo, 'c', ['c/w.js']); comTarefa(repo, 'c');
  assert.deepEqual(abrem(repo), ['c'], 'o próximo candidato pode abrir');
  spec(repo, 'b', ['b/z.js', 'b/novo.js']);
  assert.notEqual(lerLaco(repo).naoAbre.b.hash, hashDoPlano(repo, 'b'));
  assert.ok(abrem(repo).includes('b'), 'SPEC mudou: tenta de novo');
  const repo2 = par(['a/x.js'], ['b/z.js']);
  process.env.AGY_SDLC_HUB_BIN = hubFalso(tmp, { initCodigo: 1, initErro: 'hub pausado: dono' });
  try { await abrirNoFilho(repo2, 'b', 'T'); } finally { delete process.env.AGY_SDLC_HUB_BIN; }
  assert.deepEqual(lerLaco(repo2).naoAbre, {}, 'pausa passa');
  marcarNaoAbre(repo2, 'b', 'x'); assert.ok(lerLaco(repo2).naoAbre.b);
});

test('G6: o init manual recusa enquanto existe reserva abrindo viva de outro', () => {
  const x = projetoHub({ iniciar: false });
  writeFileSync(join(x.repo, 'specs', 'todo', '.lock'), JSON.stringify({ pid: process.pid, inicio: Date.now(), batida: Date.now(), laco: true, abrindo: true, token: 'OUTRO' }));
  const r = x.hub('init', 'todo');
  assert.equal(r.ok, false);
  assert.match(r.erro, /abrindo/);
  assert.equal(existsSync(join(x.repo, 'specs', 'todo', 'pipeline.json')), false);
});

// ---------------------------------------------------------------- G8: demanda em abertura é visível
const abrindoViva = (repo, slug, arquivos) => {
  spec(repo, slug, arquivos); intent(repo, slug); comTarefa(repo, slug);
  writeFileSync(join(repo, 'specs', slug, '.lock'), JSON.stringify({ pid: process.pid, inicio: Date.now(), batida: Date.now(), laco: true, abrindo: true, token: 'T' }));
};

test('G8: com z em abertura (reserva viva), c que cruza com z não abre; c disjunto abre se couber', () => {
  const repo = repoNovo({ max_demandas: 3 });
  demanda(repo, 'a', {}); spec(repo, 'a', ['a/x.js']);
  abrindoViva(repo, 'z', ['plugin/y.mjs']);
  intent(repo, 'c'); spec(repo, 'c', ['plugin/y.mjs']); comTarefa(repo, 'c');
  assert.deepEqual(abrem(repo, { lerTrava: undefined }), [], 'c cruza com z');
  spec(repo, 'c', ['plugin/outro.mjs']);
  assert.deepEqual(abrem(repo, { lerTrava: undefined }), ['c'], 'disjunto: abre');
});

test('G8: a abertura conta no max_demandas e não se escolhe a si mesma', () => {
  const repo = repoNovo({ max_demandas: 2 });
  demanda(repo, 'a', {}); spec(repo, 'a', ['a/x.js']);
  abrindoViva(repo, 'z', ['z/y.mjs']);
  intent(repo, 'c'); spec(repo, 'c', ['c/w.mjs']); comTarefa(repo, 'c');
  assert.deepEqual(abrem(repo, { lerTrava: undefined }), [], 'a + z já são 2 abertas');
  const solo = repoNovo({ max_demandas: 2 });
  abrindoViva(solo, 'z', ['z/y.mjs']);
  assert.deepEqual(abrem(solo, { lerTrava: undefined }), [], 'z em abertura não é candidata de novo');
});

test('G8: agentesEmUso soma a reserva da abertura (devs do primeiro estágio) sem contar duas vezes', () => {
  const repo = repoNovo({ max_paralelo: 3 });
  abrindoViva(repo, 'z', ['z/y.mjs']); writeFileSync(join(repo, 'specs', 'z', 'tarefas', 'dev-2.md'), '# 2\n');
  assert.equal(agentesEmUso(repo), 2, 'sem pipeline: 2 devs reservados');
  demanda(repo, 'z', { estagio: 'build' }, 2);
  assert.equal(agentesEmUso(repo), 2, 'com pipeline rodando e a mesma trava: uma vez só');
});

test('G8: sem vaga ou com freio no momento do stage, o filho solta a reserva e não inicia', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'agy-hf-'));
  process.env.AGY_SDLC_HUB_BIN = hubFalso(tmp, {});
  try {
    const repo = repoNovo({ max_agentes: 1 });
    demanda(repo, 'a', { estagio: 'review' }); const lockA = join(repo, 'specs', 'a', '.lock');
    writeFileSync(lockA, JSON.stringify({ pid: process.pid, inicio: Date.now(), batida: Date.now() }));
    mkdirSync(join(repo, 'specs', 'b'), { recursive: true }); comTarefa(repo, 'b');
    const lockB = join(repo, 'specs', 'b', '.lock');
    writeFileSync(lockB, JSON.stringify({ pid: process.pid, inicio: Date.now(), batida: Date.now(), abrindo: true, token: 'T' }));
    const r = await abrirNoFilho(repo, 'b', 'T');
    assert.equal(r.ok, false); assert.match(r.motivo, /sem vaga/);
    assert.equal(existsSync(lockB), false, 'reserva solta');
    assert.doesNotMatch(chamadasDe(tmp), /stage b/);
    unlinkSync(lockA);
    pausar(repo, { tipo: 'manual', motivo: 'dono pausou' }, Date.now());
    writeFileSync(lockB, JSON.stringify({ pid: process.pid, inicio: Date.now(), batida: Date.now(), abrindo: true, token: 'T' }));
    const r2 = await abrirNoFilho(repo, 'b', 'T');
    assert.equal(r2.ok, false); assert.match(r2.motivo, /pausa/);
  } finally { delete process.env.AGY_SDLC_HUB_BIN; }
});

test('AGY_SDLC_HUB_BIN só vale em teste (AGY_SDLC_TESTE=1 ou NODE_ENV=test)', async () => {
  const repo = repoNovo(); const tmp = mkdtempSync(join(tmpdir(), 'agy-hf-'));
  mkdirSync(join(repo, 'specs', 'b'), { recursive: true });
  process.env.AGY_SDLC_HUB_BIN = hubFalso(tmp, {}); const antes = process.env.AGY_SDLC_TESTE; delete process.env.AGY_SDLC_TESTE;
  try { await abrirNoFilho(repo, 'b', 'T'); } finally { delete process.env.AGY_SDLC_HUB_BIN; process.env.AGY_SDLC_TESTE = antes; }
  assert.equal(existsSync(join(tmp, 'chamadas.txt')), false, 'o hub falso foi ignorado');
});

// O init de função nova exige a conferência do arquiteto. Recusado uma vez, o laço marcava "não abre" até o plano mudar, e a
// conferência não muda o plano: a demanda nunca abriria.
test('laço: função nova espera a conferência do arquiteto e abre assim que ela é feita', async () => {
  const repo = par(['a/x.js'], ['b/z.js']);
  mkdirSync(join(repo, 'docs', 'arquitetura'), { recursive: true });
  writeFileSync(join(repo, 'docs', 'arquitetura', 'arquitetura.json'), JSON.stringify({ schema: 1, modulos: [{ id: 'b', caminhos: ['b/**'] }], permite: [] }));
  mkdirSync(join(repo, 'docs', 'planos', 'b'), { recursive: true });
  const html = '<div class="phase" data-status="approved">plano</div>';
  writeFileSync(join(repo, 'docs', 'planos', 'b', 'plano.html'), html);
  assert.deepEqual(abrem(repo), [], 'sem conferência o laço nem tenta');
  const tmp = mkdtempSync(join(tmpdir(), 'agy-hf-'));
  process.env.AGY_SDLC_HUB_BIN = hubFalso(tmp, { initCodigo: 1, initErro: 'o arquiteto ainda não conferiu este plano contra a arquitetura do projeto' });
  try { await abrirNoFilho(repo, 'b', 'T'); } finally { delete process.env.AGY_SDLC_HUB_BIN; }
  assert.deepEqual(lerLaco(repo).naoAbre, {}, 'a recusa passa sem o plano mudar');
  appendFileSync(join(repo, '.agy-sdlc', 'eventos.jsonl'), `${JSON.stringify({ tipo: 'plano_conferido', slug: 'b', ok: true, plano: hashDoConteudo(html) })}\n`);
  assert.deepEqual(abrem(repo), ['b']);
});
