import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFile, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { retomarInfra, saudeDe } = await import('../plugin/hub/lib/retomar-infra.mjs');

function projeto(infra = { tipo: 'infra', motivo: 'motor fora', estagio: 'build', tentativas: 0, proxima: new Date(0).toISOString() }) {
  const repo = mkdtempSync(join(tmpdir(), 'agy-retomar-infra-'));
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  mkdirSync(join(repo, 'specs', 'demo'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ run: { health: 'http://127.0.0.1:{port}/health', port: 43127 }, infra: { max_retomadas: 3, esperas_min: [2, 5, 15] } }));
  writeFileSync(join(repo, 'specs', 'demo', 'pipeline.json'), JSON.stringify({ slug: 'demo', estado: 'aguardando_infra', estagio: 'build', infra }));
  return repo;
}

test('retomarInfra respeita proxima e retoma quando vence', async () => {
  const repo = projeto();
  const chamadas = [];
  const antes = Date.parse('1970-01-01T00:00:00.000Z');
  const primeiro = await retomarInfra(repo, 'demo', { agora: antes - 1, stage: (...args) => chamadas.push(args) });
  assert.deepEqual(primeiro.retomadas, []);
  assert.deepEqual(primeiro.esperando, [{ slug: 'demo', proxima: new Date(0).toISOString() }]);
  const depois = await retomarInfra(repo, 'demo', { agora: antes + 1, stage: (...args) => chamadas.push(args) });
  const p = JSON.parse(readFileSync(join(repo, 'specs', 'demo', 'pipeline.json'), 'utf8'));
  assert.deepEqual(depois.retomadas, ['demo']);
  assert.equal(p.estado, 'rodando');
  assert.equal(p.infra.tentativas, 1);
  assert.equal(chamadas.length, 1);
});

// Visto no projeto de teste (biblioteca, sem app): o documentador parou por ambiente, e o hub ficou perguntando pela saúde de um app que
// não existe. Com app é igual: ele só fica de pé no e2e.
test('ambiente repete o estágio sem perguntar pelo app, em projeto com e sem run', async () => {
  for (const run of [undefined, { health: 'http://127.0.0.1:{port}/', port: 43129 }]) for (const estagio of ['document', 'build', 'aceite', 'arquitetura', 'gerente', 'reproduzir']) {
    const repo = projeto({ tipo: 'ambiente', motivo: 'x', estagio, tentativas: 1, proxima: new Date(0).toISOString() });
    writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ run }));
    const r = await retomarInfra(repo, 'demo', { agora: 0, ocupada: () => null, stage() {} });
    assert.deepEqual(r.retomadas, ['demo'], estagio);
    assert.equal(JSON.parse(readFileSync(join(repo, 'specs', 'demo', 'pipeline.json'), 'utf8')).infra.tentativas, 2);
  }
});

test('a quarta retomada bloqueia, alerta e saude reporta o health', async () => {
  const repo = projeto({ tipo: 'infra', motivo: 'indisponível', estagio: 'build', tentativas: 0, proxima: new Date(0).toISOString() });
  for (let n = 1; n <= 3; n++) {
    const retomada = await retomarInfra(repo, 'demo', { agora: n, stage() {} });
    assert.deepEqual(retomada.retomadas, ['demo']);
    const atual = JSON.parse(readFileSync(join(repo, 'specs', 'demo', 'pipeline.json'), 'utf8'));
    atual.estado = 'aguardando_infra';
    atual.infra.proxima = new Date(0).toISOString();
    writeFileSync(join(repo, 'specs', 'demo', 'pipeline.json'), JSON.stringify(atual));
  }
  const resultado = await retomarInfra(repo, 'demo', { agora: 4, stage() {} });
  const p = JSON.parse(readFileSync(join(repo, 'specs', 'demo', 'pipeline.json'), 'utf8'));
  assert.deepEqual(resultado.esgotadas, ['demo']);
  assert.equal(p.estado, 'bloqueado');
  assert.equal(p.infra.tentativas, 4);
  assert.match(p.motivo, /infra esgotada/);
  const { itensDoProjeto } = await import('../plugin/hub/lib/caixa.mjs');
  const caixa = itensDoProjeto(repo).filter((i) => i.slug === 'demo');
  assert.ok(caixa.some((i) => i.tipo === 'vigia'));
  assert.equal(caixa.some((i) => i.tipo === 'bloqueada'), false);
  assert.deepEqual(await saudeDe(repo, 'demo', { buscar: async () => ({ status: 200 }) }), { ok: true, status: 200, url: 'http://127.0.0.1:43127/health' });
});

test('saudeDe retorna indisponível em health 502 e sem run', async () => {
  const repo = projeto();
  assert.equal((await saudeDe(repo, 'demo', { buscar: async () => ({ status: 502 }) })).ok, false);
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), '{}');
  assert.deepEqual(await saudeDe(repo, 'demo'), { ok: false, erro: 'team.json sem run' });
});

test('agy-hub saude imprime JSON conforme o status real do app', async () => {
  const repo = projeto();
  execFileSync('git', ['init', '--quiet'], { cwd: repo, windowsHide: true });
  let status = 200;
  const app = createServer((_req, res) => { res.writeHead(status); res.end(); });
  await new Promise((ok) => app.listen(0, '127.0.0.1', ok));
  const port = app.address().port;
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ run: { health: 'http://127.0.0.1:{port}/health', port } }));
  try {
    const hub = fileURLToPath(new URL('../plugin/hub/agy-hub.mjs', import.meta.url));
    const executar = () => new Promise((resolve, reject) => execFile(process.execPath, [hub, 'saude', 'demo', '--repo', repo], { encoding: 'utf8', windowsHide: true }, (erro, stdout) => erro ? reject(erro) : resolve(JSON.parse(stdout))));
    assert.deepEqual(await executar(), { ok: true, status: 200, url: `http://127.0.0.1:${port}/health` });
    status = 502;
    assert.deepEqual(await executar(), { ok: false, status: 502, url: `http://127.0.0.1:${port}/health` });
  } finally { await new Promise((ok) => app.close(ok)); }
});

test('aguardando_infra é uma pendência que não pede ação e i18n contém os três rótulos', async () => {
  const repo = projeto({ tipo: 'ambiente', motivo: 'health', estagio: 'e2e', tentativas: 0, proxima: new Date(0).toISOString() });
  const { pendencias } = await import('../plugin/hub/lib/ausente.mjs');
  const { readFileSync } = await import('node:fs');
  const itens = pendencias(repo, null);
  assert.match(itens[0].instrucao, /não aja/);
  assert.match(readFileSync(new URL('../plugin/estudio/public/i18n.js', import.meta.url), 'utf8'), /'estado\.aguardando_infra': 'waiting for environment'/);
  assert.match(readFileSync(new URL('../plugin/estudio/public/i18n.js', import.meta.url), 'utf8'), /'estado\.aguardando_infra': 'aguardando ambiente'/);
  assert.match(readFileSync(new URL('../plugin/estudio/public/i18n.js', import.meta.url), 'utf8'), /'estado\.aguardando_infra': 'esperando el entorno'/);
  const { avaliar } = await import('../plugin/hub/lib/vigia.mjs');
  const sinais = { projeto: 'teste', ligadoPedido: true, ocioso: false, estudioVivo: true, orq: { vivo: true, ocupado: true }, demandas: [{ slug: 'demo', estado: 'aguardando_infra', atualizado: new Date(0).toISOString() }], trabalho: [{ slug: 'demo', estado: 'aguardando_infra' }], estagioRodando: false, suaVez: [], autorizado: true };
  assert.equal(avaliar(sinais).some((a) => a.codigo === 'V4'), false);
  const orqMorto = { ...sinais, autorizado: false, orq: { vivo: false, paradoPeloDono: false, paradoHaMin: 30 } };
  assert.equal(avaliar(orqMorto).some((a) => ['V2', 'V3', 'V4'].includes(a.codigo)), false);
});

test('demandas aguardando_infra não contam como bloqueios seguidos', async () => {
  const repo = projeto();
  for (const slug of ['outro-a', 'outro-b']) {
    mkdirSync(join(repo, 'specs', slug), { recursive: true });
    writeFileSync(join(repo, 'specs', slug, 'pipeline.json'), JSON.stringify({ slug, estado: 'aguardando_infra', estagio: 'build' }));
  }
  const { lerPausa } = await import('../plugin/hub/lib/freios.mjs');
  assert.equal(lerPausa(repo), null);
});

test('merge=union preserva os acréscimos paralelos nos documentos append-only', () => {
  const repo = mkdtempSync(join(tmpdir(), 'agy-merge-union-'));
  mkdirSync(join(repo, 'docs'), { recursive: true });
  writeFileSync(join(repo, '.gitattributes'), 'docs/progress.md merge=union\ndocs/decisions.md merge=union\ndocs/cronograma.md merge=union\ndocs/bugs.md merge=union\n');
  for (const nome of ['progress.md', 'decisions.md', 'cronograma.md', 'bugs.md']) writeFileSync(join(repo, 'docs', nome), 'base\n');
  const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'ignore', windowsHide: true });
  git('init', '-b', 'main');
  git('add', '.'); git('-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-m', 'base');
  git('checkout', '-b', 'lado-a');
  for (const nome of ['progress.md', 'decisions.md', 'cronograma.md', 'bugs.md']) appendFileSync(join(repo, 'docs', nome), 'entrada-a\n');
  git('add', '.'); git('-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-m', 'lado-a');
  git('checkout', 'main'); git('checkout', '-b', 'lado-b');
  for (const nome of ['progress.md', 'decisions.md', 'cronograma.md', 'bugs.md']) appendFileSync(join(repo, 'docs', nome), 'entrada-b\n');
  git('add', '.'); git('-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-m', 'lado-b');
  git('checkout', 'main');
  git('-c', 'user.name=test', '-c', 'user.email=test@example.com', 'merge', '--no-ff', 'lado-a');
  git('-c', 'user.name=test', '-c', 'user.email=test@example.com', 'merge', '--no-ff', 'lado-b');
  for (const nome of ['progress.md', 'decisions.md', 'cronograma.md', 'bugs.md']) {
    const final = readFileSync(join(repo, 'docs', nome), 'utf8');
    assert.match(final, /entrada-a/);
    assert.match(final, /entrada-b/);
  }
});

test('G2: health fora de localhost é recusado sem fazer requisição, e redirect para fora é falha', async () => {
  const repo = projeto();
  const chamadas = [];
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ run: { health: 'http://169.254.169.254/latest/{port}', port: 80 } }));
  const r = await saudeDe(repo, 'demo', { buscar: async (u) => { chamadas.push(u); return { status: 200 }; } });
  assert.equal(r.ok, false); assert.match(r.erro, /recusado/); assert.equal(chamadas.length, 0);
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ run: { health: 'http://localhost:{port}/h', port: 8080 } }));
  const opts = [];
  const fora = await saudeDe(repo, 'demo', { buscar: async (u, o) => { opts.push(o); return { status: 302, headers: new Headers({ location: 'http://example.com/x' }) }; } });
  assert.equal(fora.ok, false); assert.match(fora.erro, /redirect recusado/); assert.equal(opts[0].redirect, 'manual');
  const dentro = await saudeDe(repo, 'demo', { buscar: async () => ({ status: 302, headers: new Headers({ location: '/login' }) }) });
  assert.equal(dentro.ok, true);
});

test('G1: ambiente vindo do e2e retoma o estágio e gasta retomada até esgotar', async () => {
  const repo = projeto({ tipo: 'ambiente', motivo: 'e2e: app em falha durante o tester', estagio: 'e2e', tentativas: 0, proxima: new Date(0).toISOString() });
  const lerP = () => JSON.parse(readFileSync(join(repo, 'specs', 'demo', 'pipeline.json'), 'utf8'));
  for (let n = 1; n <= 3; n++) {
    const r = await retomarInfra(repo, 'demo', { agora: n, stage() {} });
    assert.deepEqual(r.retomadas, ['demo'], `volta ${n}`);
    assert.equal(lerP().infra.tentativas, n);
    const p = lerP(); p.estado = 'aguardando_infra'; p.infra.proxima = new Date(0).toISOString(); writeFileSync(join(repo, 'specs', 'demo', 'pipeline.json'), JSON.stringify(p));
  }
  const fim = await retomarInfra(repo, 'demo', { agora: 4, stage() {} });
  assert.deepEqual(fim.esgotadas, ['demo']);
  assert.equal(lerP().estado, 'bloqueado'); assert.match(lerP().motivo, /infra esgotada/);
});

test('G1: ambiente que não passa esgota as retomadas, bloqueia e aparece na caixa', async () => {
  const repo = projeto({ tipo: 'ambiente', motivo: 'EADDRINUSE', estagio: 'build', tentativas: 3, proxima: new Date(0).toISOString() });
  const fim = await retomarInfra(repo, 'demo', { agora: 3, ocupada: () => null, stage() {} });
  assert.deepEqual(fim.esgotadas, ['demo']);
  const p = JSON.parse(readFileSync(join(repo, 'specs', 'demo', 'pipeline.json'), 'utf8'));
  assert.equal(p.estado, 'bloqueado'); assert.match(p.motivo, /infra esgotada: EADDRINUSE/);
  const { itensDoProjeto } = await import('../plugin/hub/lib/caixa.mjs');
  assert.ok(itensDoProjeto(repo).some((i) => i.slug === 'demo' && i.tipo === 'vigia'));
});
