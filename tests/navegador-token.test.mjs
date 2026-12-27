// D-10: quando o app do e2e é o próprio Estúdio, o hub entrega ao tester o endereço com o token de acesso e o esconde do resto.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request as httpRequest } from 'node:http';
import { projetoHub } from './projeto-hub.mjs';
import { ocultarToken, urlDoEstudio } from '../plugin/hub/lib/stages.mjs';
import { gravarArquivoDeSegredos, notaDeSegredos, semSegredos, varrerSegredos } from '../plugin/hub/lib/segredos.mjs';

// ---------------------------------------------------------------- D-10: o Estúdio como app do e2e
const TOKEN = 'ab12'.repeat(12);
const arquivosDe = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? arquivosDe(join(dir, e.name)) : [join(dir, e.name)]));

test('D-10: urlDoEstudio lê o endereço com token da subida; registro velho ou de outra porta não vale', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-url-estudio-'));
  assert.equal(await urlDoEstudio(dir, 4790, Date.now() - 1000), null, 'sem registro');
  mkdirSync(join(dir, '.agy-sdlc'), { recursive: true });
  const arq = join(dir, '.agy-sdlc', 'estudio-servidor.json');
  writeFileSync(arq, JSON.stringify({ url: `http://127.0.0.1:4790/?t=${TOKEN}` }));
  assert.deepEqual(await urlDoEstudio(dir, 4790, Date.now() - 1000), { url: `http://127.0.0.1:4790/?t=${TOKEN}`, token: TOKEN });
  assert.equal(await urlDoEstudio(dir, 4791, Date.now() - 1000), null, 'outra porta');
  assert.equal(await urlDoEstudio(dir, 4790, Date.now() + 60000), null, 'registro de antes desta subida');
  writeFileSync(arq, JSON.stringify({ url: 'http://127.0.0.1:4790/?t=curto' }));
  assert.equal(await urlDoEstudio(dir, 4790, Date.now() - 1000), null, 'token que não é do Estúdio');
});

test('D-10: ocultarToken troca o token por *** no resultado, no motivo e no resultado.json', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-oculta-'));
  const arq = join(dir, 'resultado.json');
  writeFileSync(arq, JSON.stringify({ observado: `abri http://x/?t=${TOKEN}` }));
  const a = { r: { gaps: [{ descricao: `falhou em http://x/?t=${TOKEN}` }] }, motivo: `tester: ${TOKEN}`, inicio: 'i' };
  const limpo = ocultarToken(a, TOKEN, arq);
  assert.equal(JSON.stringify(limpo).includes(TOKEN), false);
  assert.match(limpo.r.gaps[0].descricao, /\?t=\*\*\*/);
  assert.equal(readFileSync(arq, 'utf8').includes(TOKEN), false);
  assert.equal(ocultarToken(a, null), a, 'sem token, nada muda');
});

test('segredo com aspas, barra e acento sai também na forma de JSON e de URL; o veredito não muda', () => {
  const SENHA = 'a"b\\ç d/9';
  const dir = mkdtempSync(join(tmpdir(), 'agy-formas-'));
  writeFileSync(join(dir, 'a.json'), JSON.stringify({ observado: `entrei com ${SENHA}`, dentro: JSON.stringify({ x: SENHA }) }));
  writeFileSync(join(dir, 'b.log'), `GET /login?s=${encodeURIComponent(SENHA)}\ncru ${SENHA}\n`);
  assert.equal(varrerSegredos(dir, [SENHA]).trocados.length, 2);
  const lido = JSON.parse(readFileSync(join(dir, 'a.json'), 'utf8'));
  assert.equal(lido.observado, 'entrei com ***');
  assert.deepEqual(JSON.parse(lido.dentro), { x: '***' });
  assert.equal(readFileSync(join(dir, 'b.log'), 'utf8'), 'GET /login?s=***\ncru ***\n');
  const limpo = ocultarToken({ r: { veredito: 'aprovado', criterios: [{ id: 'A1', observado: 'aprovado com aprovado' }] } }, 'aprovado');
  assert.deepEqual(limpo.r, { veredito: 'aprovado', criterios: [{ id: 'A1', observado: '*** com ***' }] });
  const solto = ocultarToken({ r: { status: `ok ${SENHA}`, id: SENHA, [`campo ${SENHA}`]: 1 } }, SENHA);
  assert.deepEqual(solto.r, { status: 'ok ***', id: '***', 'campo ***': 1 }, 'campo fechado com texto livre, e nome de campo inventado');
  assert.deepEqual(ocultarToken({ run: 'e2e-1', r: { id: 'ABC123', run: 'senha-42', papel: 'segredo' } }, 'ABC123').r.id, '***', 'segredo com cara de id');
  assert.equal(ocultarToken({ run: 'e2e-1', r: { run: 'senha-42' } }, 'senha-42').r.run, '***');
  assert.equal(ocultarToken({ run: 'e2e-1', r: { papel: 'segredo' } }, 'segredo').r.papel, '***');
  assert.equal(ocultarToken({ run: 'e2e-12', r: {} }, 'e2e-12').run, 'e2e-12', 'o run do hub não muda');
});

test('D-10: o tester recebe o endereço com token; prompt.md, resultado e eventos ficam sem ele', { timeout: 300000 }, () => {
  const porta = 18781;
  const appEstudio = join(import.meta.dirname, 'app-estudio-falso.mjs').replaceAll(String.fromCharCode(92), '/');
  const t = projetoHub({
    adw: 'feature',
    cenario: { observado_tester: `abri http://127.0.0.1:${porta}/?t=${TOKEN} e vi a tela`, pw_com_texto: `http://127.0.0.1:${porta}/?t=${TOKEN}` },
    time: { run: { cmd: `node "${appEstudio}" {port} ${TOKEN}`, health: `http://127.0.0.1:${porta}/`, port: porta, timeout_s: 20 }, infra: { max_retomadas: 3, esperas_min: [2, 5, 15], sentinela_s: 0.2 } },
  });
  t.hub('stage', 'todo'); // build
  t.hub('stage', 'todo'); // review
  const r = t.hub('stage', 'todo'); // e2e
  assert.equal(r.resultado, 'pass', JSON.stringify(r));
  const prompts = readFileSync(`${join(t.repo, 'fake-estado.json')}.prompts_tester`, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(prompts.length, 1);
  assert.match(prompts[0], new RegExp(`O app está rodando em: http://127\\.0\\.0\\.1:${porta}/\\?t=${TOKEN}`), 'o agente recebe o endereço com token');
  const runDir = t.run('e2e-1', 'tester');
  assert.equal(readFileSync(join(runDir, 'prompt.md'), 'utf8').includes(TOKEN), false, 'prompt.md gravado sem o token');
  assert.match(readFileSync(join(runDir, 'prompt.md'), 'utf8'), /\?t=\*\*\*/);
  assert.equal(readFileSync(join(runDir, 'resultado.json'), 'utf8').includes(TOKEN), false, 'resultado.json sem o token');
  assert.equal(readFileSync(join(runDir, 'eventos.jsonl'), 'utf8').includes(TOKEN), false);
  assert.equal(readFileSync(join(t.repo, '.agy-sdlc', 'eventos.jsonl'), 'utf8').includes(TOKEN), false);
  assert.equal(readFileSync(join(t.repo, 'specs', 'todo', 'pipeline.json'), 'utf8').includes(TOKEN), false);
  assert.equal(existsSync(join(runDir, 'resultado.json')), true);
  // G6: nada do run guarda o token (snapshot, console, trace, texto de qualquer tipo); o vídeo com o token em claro é apagado
  const doRun = arquivosDe(t.run('e2e-1'));
  assert.ok(doRun.length > 5);
  for (const f of doRun) assert.equal(readFileSync(f).includes(TOKEN), false, f);
  assert.match(readFileSync(join(runDir, 'playwright-mcp', 'page.yml'), 'utf8'), /\?t=\*\*\*/);
  assert.equal(existsSync(join(runDir, 'playwright-mcp', 'video-1.webm')), false, 'vídeo binário com o token é apagado');
  assert.equal(existsSync(join(runDir, 'playwright-mcp', 'trace.zip')), true, 'o trace.zip sai limpo');
  assert.equal(existsSync(join(t.integ, '.playwright-mcp')), false);
  // G5: o hub subiu o app em modo de teste; G7: nenhum arquivo de segredo fica para trás
  assert.equal(JSON.parse(readFileSync(join(t.integ, '.agy-sdlc', 'estudio-servidor.json'), 'utf8')).modo_teste, '1');
  assert.deepEqual(existsSync(join(t.repo, '.agy-sdlc', 'segredos')) ? readdirSync(join(t.repo, '.agy-sdlc', 'segredos')) : [], []);
});

test('G6: varrerSegredos troca o token em texto, json e jsonl e apaga o binário que o traz', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-varre-'));
  mkdirSync(join(dir, 'sub'), { recursive: true });
  writeFileSync(join(dir, 'a.json'), JSON.stringify({ url: `http://x/?t=${TOKEN}` }));
  writeFileSync(join(dir, 'sub', 'b.jsonl'), `{"u":"${TOKEN}"}\n{"u":"${TOKEN}"}\n`);
  writeFileSync(join(dir, 'sub', 'c.trace'), `GET /?t=${TOKEN}`);
  writeFileSync(join(dir, 'limpo.txt'), 'sem segredo');
  writeFileSync(join(dir, 'v.webm'), Buffer.concat([Buffer.from([0, 0, 1]), Buffer.from(TOKEN)]));
  writeFileSync(join(dir, 'outro.bin'), Buffer.from([0, 1, 2]));
  const r = varrerSegredos(dir, [TOKEN]);
  assert.equal(r.trocados.length, 3);
  assert.equal(r.apagados.length, 1);
  assert.equal(existsSync(join(dir, 'v.webm')), false);
  assert.equal(existsSync(join(dir, 'outro.bin')), true);
  assert.equal(readFileSync(join(dir, 'a.json'), 'utf8'), JSON.stringify({ url: 'http://x/?t=***' }));
  assert.equal(readFileSync(join(dir, 'limpo.txt'), 'utf8'), 'sem segredo');
  for (const f of arquivosDe(dir)) assert.equal(readFileSync(f).includes(TOKEN), false, f);
  assert.deepEqual(varrerSegredos(join(dir, 'nao-existe'), [TOKEN]), { trocados: [], apagados: [] });
  assert.deepEqual(varrerSegredos(dir, []), { trocados: [], apagados: [] });
});

test('G7: sessão TUI recebe o prompt sem o token e um arquivo de segredo fora do runDir (função de apoio e uso no worker-tui)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-segredo-'));
  const arq = join(dir, '.agy-sdlc', 'segredos', 'x-tester.txt');
  gravarArquivoDeSegredos(arq, [TOKEN, '']);
  assert.equal(readFileSync(arq, 'utf8'), `${TOKEN}\n`);
  const prompt = semSegredos(`O app está em http://127.0.0.1:1/?t=${TOKEN}`, [TOKEN]);
  assert.equal(prompt.includes(TOKEN), false);
  assert.match(notaDeSegredos(arq), new RegExp(arq.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')));
  assert.equal(notaDeSegredos(arq).includes(TOKEN), false);
  const fonte = readFileSync(new URL('../plugin/hub/lib/worker-tui.mjs', import.meta.url), 'utf8');
  assert.match(fonte, /paraArquivo\(o\.prompt\)/);
  assert.match(fonte, /paraArquivo\(o\.promptNovo \|\| o\.prompt\)/);
  assert.doesNotMatch(fonte, /gravarTexto\(join\(runDir, 'prompt\.md'\), o\.prompt\)/);
});

test('G5: com AGY_ESTUDIO_MODO_TESTE o Estúdio recusa terminal e envio ao orquestrador; sem a variável, nada muda', { timeout: 120000 }, async () => {
  const { iniciarEstudio, modoTeste, recusadaNoModoTeste } = await import('../plugin/estudio/server.mjs');
  const repo = mkdtempSync(join(tmpdir(), 'agy-modo-teste-'));
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ pr_base: 'main', verify: { cmd: '' } }));
  const antes = process.env.AGY_ESTUDIO_MODO_TESTE;
  const antesRegistrar = process.env.AGY_SDLC_ESTUDIO_REGISTRAR;
  process.env.AGY_SDLC_ESTUDIO_REGISTRAR = '0';
  try {
    delete process.env.AGY_ESTUDIO_MODO_TESTE;
    assert.equal(modoTeste(), false);
    assert.equal(recusadaNoModoTeste('/api/pty'), false);
    process.env.AGY_ESTUDIO_MODO_TESTE = '1';
    for (const rota of ['/api/pty', '/api/pty/escrever', '/api/pty/tela', '/api/terminal/imagem', '/api/orq/enviar', '/api/tui/reabrir', '/api/controle', '/api/gatilho']) assert.equal(recusadaNoModoTeste(rota), true, rota);
    for (const rota of ['/api/demandas', '/api/grafo', '/api/sse', '/api/time']) assert.equal(recusadaNoModoTeste(rota), false, rota);

    const e = await iniciarEstudio(repo, 0);
    try {
      const base = `http://127.0.0.1:${e.porta}`;
      const H = { 'x-estudio-token': e.token, 'content-type': 'application/json' };
      assert.equal((await fetch(`${base}/api/demandas`, { headers: H })).status, 200, 'a tela e os dados seguem abrindo com o token');
      const gets = await fetch(`${base}/api/pty`, { headers: H });
      assert.equal(gets.status, 403);
      assert.match((await gets.json()).erro, /modo de teste/);
      assert.equal((await fetch(`${base}/api/pty`, { method: 'POST', headers: H, body: JSON.stringify({ id: 'x', cmd: 'cmd' }) })).status, 403, 'abrir terminal');
      assert.equal((await fetch(`${base}/api/orq/enviar`, { method: 'POST', headers: H, body: JSON.stringify({ texto: 'oi' }) })).status, 403, 'enviar ao orquestrador');
      assert.equal((await fetch(`${base}/api/controle`, { method: 'POST', headers: H, body: JSON.stringify({}) })).status, 403);
      // WebSocket do terminal: o upgrade é recusado (403) mesmo com token
      const codigo = await new Promise((ok) => {
        const req = httpRequest(`${base}/api/terminal?id=orq&t=${e.token}`, { headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==', Origin: base } });
        req.on('upgrade', (_r, socket) => { socket.destroy(); ok('abriu'); });
        req.on('response', (r) => ok(r.statusCode));
        req.on('error', () => ok('erro'));
        req.end();
        setTimeout(() => ok('timeout'), 5000);
      });
      assert.equal(codigo, 403);
    } finally { e.fechar(); }
    // sem a variável: o pedido passa do filtro (quem responde agora é a rota, não o modo de teste)
    delete process.env.AGY_ESTUDIO_MODO_TESTE;
    const e2 = await iniciarEstudio(repo, 0);
    try {
      const r = await fetch(`http://127.0.0.1:${e2.porta}/api/pty`, { headers: { 'x-estudio-token': e2.token } });
      assert.equal(r.status, 200);
      assert.ok(Array.isArray((await r.json()).terminais));
    } finally { e2.fechar(); }
  } finally {
    if (antes === undefined) delete process.env.AGY_ESTUDIO_MODO_TESTE; else process.env.AGY_ESTUDIO_MODO_TESTE = antes;
    if (antesRegistrar === undefined) delete process.env.AGY_SDLC_ESTUDIO_REGISTRAR; else process.env.AGY_SDLC_ESTUDIO_REGISTRAR = antesRegistrar;
  }
});

test('D-10: app que não é o Estúdio segue com a URL de saúde, sem token', { timeout: 300000 }, () => {
  const porta = 18782;
  const app = join(import.meta.dirname, 'app-falso.mjs').replaceAll(String.fromCharCode(92), '/');
  const t = projetoHub({ adw: 'feature', time: { run: { cmd: `node "${app}" {port}`, health: `http://127.0.0.1:${porta}/`, port: porta, timeout_s: 20 }, infra: { max_retomadas: 3, esperas_min: [2, 5, 15], sentinela_s: 0.2 } } });
  t.hub('stage', 'todo'); t.hub('stage', 'todo');
  assert.equal(t.hub('stage', 'todo').resultado, 'pass');
  const prompts = readFileSync(`${join(t.repo, 'fake-estado.json')}.prompts_tester`, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.match(prompts[0], new RegExp(`O app está rodando em: http://127\\.0\\.0\\.1:${porta}/\\n`));
});

test('N1: no modo de teste o Estúdio é só leitura (lista branca no topo): POST/PUT/PATCH/DELETE e upgrade que não seja o do navegador recebem 403', { timeout: 120000 }, async () => {
  const { iniciarEstudio, recusadaNoModoTeste, upgradeRecusadoNoModoTeste } = await import('../plugin/estudio/server.mjs');
  const repo = mkdtempSync(join(tmpdir(), 'agy-modo-teste-n1-'));
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ pr_base: 'main', verify: { cmd: '' }, e2e: { navegador_visivel: false } }));
  const antes = process.env.AGY_ESTUDIO_MODO_TESTE;
  const antesRegistrar = process.env.AGY_SDLC_ESTUDIO_REGISTRAR;
  process.env.AGY_SDLC_ESTUDIO_REGISTRAR = '0';
  try {
    process.env.AGY_ESTUDIO_MODO_TESTE = '1';
    // a regra, sem servidor: qualquer método que não seja leitura, em qualquer caminho (inclusive rota que ainda não existe)
    for (const m of ['POST', 'PUT', 'PATCH', 'DELETE', 'post', 'FOO']) for (const rota of ['/api/mcps', '/api/rota-nova-que-ninguem-escreveu', '/']) assert.equal(recusadaNoModoTeste(rota, m), true, `${m} ${rota}`);
    for (const m of ['GET', 'HEAD']) for (const rota of ['/', '/api/demandas', '/api/grafo', '/api/sse', '/api/time', '/api/rota-nova']) assert.equal(recusadaNoModoTeste(rota, m), false, `${m} ${rota}`);
    assert.equal(upgradeRecusadoNoModoTeste('/api/terminal'), true);
    assert.equal(upgradeRecusadoNoModoTeste('/api/qualquer'), true);
    delete process.env.AGY_ESTUDIO_MODO_TESTE;
    assert.equal(upgradeRecusadoNoModoTeste('/api/navegador'), false, 'sem a variável o upgrade segue valendo');
    process.env.AGY_ESTUDIO_MODO_TESTE = '1';
    assert.equal(upgradeRecusadoNoModoTeste('/api/navegador'), true, 'P1: nem a ponte do noVNC (repassa teclado e mouse)');
    assert.equal(recusadaNoModoTeste('/api/mcps', 'GET', '?saude=1'), true, 'P2: o GET que executa o comando de cada MCP');
    assert.equal(recusadaNoModoTeste('/api/mcps', 'GET', ''), false);
    assert.equal(recusadaNoModoTeste('/api/mcps', 'GET', '?outro=1'), false);

    const timeAntes = readFileSync(join(repo, '.agy-sdlc', 'team.json'), 'utf8');
    const e = await iniciarEstudio(repo, 0);
    try {
      const base = `http://127.0.0.1:${e.porta}`;
      const H = { 'x-estudio-token': e.token, 'content-type': 'application/json' };
      for (const [metodo, rota, corpo] of [['POST', '/api/mcps', { nome: 'x', cmd: 'node -e 1' }], ['POST', '/api/mcps/papeis', {}], ['POST', '/api/mcps/remover', { nome: 'x' }], ['POST', '/api/freios/entregar', { slug: 'x' }],
        ['POST', '/api/freios/retomar', {}], ['POST', '/api/freios/parar', {}], ['POST', '/api/freios/config', {}], ['POST', '/api/batedor/rodar', {}], ['POST', '/api/ausente', { ausente: true }], ['POST', '/api/time', { navegadorVisivel: true }],
        ['POST', '/api/orq/alerta', {}], ['POST', '/api/orq/reserva', {}], ['POST', '/api/navegador/subir', {}], ['POST', '/api/layout', {}], ['PUT', '/api/time', {}], ['PATCH', '/api/time', {}], ['DELETE', '/api/mcps', {}], ['POST', '/api/rota-nova', {}]]) {
        const r = await fetch(`${base}${rota}`, { method: metodo, headers: H, ...(metodo === 'DELETE' ? {} : { body: JSON.stringify(corpo) }) });
        assert.equal(r.status, 403, `${metodo} ${rota}`);
      }
      assert.equal(readFileSync(join(repo, '.agy-sdlc', 'team.json'), 'utf8'), timeAntes, 'POST /api/time não gravou o team.json');
      // leitura segue: a página e os dados
      const pagina = await fetch(`${base}/`);
      assert.equal(pagina.status, 200);
      assert.equal((await fetch(`${base}/api/demandas`, { headers: H })).status, 200);
      assert.equal((await fetch(`${base}/api/time`, { headers: H })).status, 200, 'o painel Time abre (leitura)');
      assert.equal((await fetch(`${base}/api/grafo`, { headers: H })).status < 500, true);
      // upgrade de WebSocket fora do navegador: 403
      const upgrade = (caminho) => new Promise((ok) => {
        const req = httpRequest(`${base}${caminho}t=${e.token}`, { headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==', Origin: base } });
        req.on('upgrade', (_r, socket) => { socket.destroy(); ok('abriu'); });
        req.on('response', (r) => ok(r.statusCode));
        req.on('error', () => ok('erro'));
        req.end();
        setTimeout(() => ok('timeout'), 5000);
      });
      assert.equal(await upgrade('/api/terminal?id=orq&'), 403);
      assert.equal(await upgrade('/api/ws-novo?'), 403);
      assert.equal(await upgrade('/api/navegador?'), 403, 'P1: o upgrade do navegador também');
      assert.equal((await fetch(`${base}/api/mcps?saude=1`, { headers: H })).status, 403, 'P2');
      assert.notEqual((await fetch(`${base}/api/mcps`, { headers: H })).status, 403, 'a lista de MCPs (leitura) segue');
    } finally { e.fechar(); }
    // sem a variável nada muda: a mesma rota passa do filtro (quem responde é a rota)
    delete process.env.AGY_ESTUDIO_MODO_TESTE;
    const e2 = await iniciarEstudio(repo, 0);
    try {
      const r = await fetch(`http://127.0.0.1:${e2.porta}/api/mcps/remover`, { method: 'POST', headers: { 'x-estudio-token': e2.token, 'content-type': 'application/json' }, body: JSON.stringify({ nome: '../invalido' }) });
      assert.notEqual(r.status, 403, 'fora do modo de teste a rota responde (400/404), não o filtro');
    } finally { e2.fechar(); }
  } finally {
    if (antes === undefined) delete process.env.AGY_ESTUDIO_MODO_TESTE; else process.env.AGY_ESTUDIO_MODO_TESTE = antes;
    if (antesRegistrar === undefined) delete process.env.AGY_SDLC_ESTUDIO_REGISTRAR; else process.env.AGY_SDLC_ESTUDIO_REGISTRAR = antesRegistrar;
  }
});

test('P5: o app do e2e (modo de teste) não entra na lista de projetos do portal; o Estúdio de verdade entra', { timeout: 120000 }, async () => {
  const { iniciarEstudio } = await import('../plugin/estudio/server.mjs');
  const { listarProjetos } = await import('../plugin/hub/lib/projetos.mjs');
  const novo = () => { const repo = mkdtempSync(join(tmpdir(), 'agy-p5-')); mkdirSync(join(repo, '.agy-sdlc'), { recursive: true }); writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ pr_base: 'main', verify: { cmd: '' } })); return repo; };
  const noPortal = (repo) => Object.values(listarProjetos()).some((r) => r.toLowerCase() === repo.toLowerCase());
  const antes = process.env.AGY_ESTUDIO_MODO_TESTE;
  const antesRegistrar = process.env.AGY_SDLC_ESTUDIO_REGISTRAR;
  delete process.env.AGY_SDLC_ESTUDIO_REGISTRAR; // o registro vale: é ele que decide a entrada no portal
  try {
    process.env.AGY_ESTUDIO_MODO_TESTE = '1';
    const repoTeste = novo();
    const e = await iniciarEstudio(repoTeste, 0);
    try { assert.equal(noPortal(repoTeste), false); assert.ok(existsSync(join(repoTeste, '.agy-sdlc', 'estudio-servidor.json')), 'o registro do próprio servidor segue (o hub lê o token dele)'); } finally { e.fechar(); }
    delete process.env.AGY_ESTUDIO_MODO_TESTE;
    const repoReal = novo();
    const e2 = await iniciarEstudio(repoReal, 0);
    try { assert.equal(noPortal(repoReal), true); } finally { e2.fechar(); }
  } finally {
    if (antes === undefined) delete process.env.AGY_ESTUDIO_MODO_TESTE; else process.env.AGY_ESTUDIO_MODO_TESTE = antes;
    if (antesRegistrar === undefined) delete process.env.AGY_SDLC_ESTUDIO_REGISTRAR; else process.env.AGY_SDLC_ESTUDIO_REGISTRAR = antesRegistrar;
  }
});
