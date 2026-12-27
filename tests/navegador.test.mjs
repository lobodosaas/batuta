import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { acharChrome, argsChrome, argsVnc, argsXvfb, displayLivre, envDaTela, estado, mcpConfig, parar, portaCdp, subir } from '../plugin/hub/lib/navegador.mjs';

const repoTemp = () => { const r = mkdtempSync(join(tmpdir(), 'agy-nav-')); mkdirSync(join(r, '.agy-sdlc')); return r; };

test('navegador: argumentos só em 127.0.0.1, VNC por socket unix, X sem tcp e com cookie', () => {
  const c = argsChrome({ perfil: '/p', cdp: 9333 });
  assert.ok(c.includes('--remote-debugging-address=127.0.0.1') && c.includes('--remote-debugging-port=9333') && c.includes('--user-data-dir=/p'));
  assert.ok(!c.includes('--no-sandbox'), 'sandbox ligado por padrão');
  assert.ok(argsChrome({ perfil: '/p', cdp: 1, sandbox: false }).includes('--no-sandbox'));
  const v = argsVnc(91, '/r/vnc.sock');
  assert.deepEqual(v.slice(0, 6), ['-display', ':91', '-rfbport', '0', '-unixsock', '/r/vnc.sock']);
  const x = argsXvfb(91, '/r/Xauthority');
  assert.ok(x.includes('-nolisten') && x[x.indexOf('-nolisten') + 1] === 'tcp' && x.includes('-auth'));
});

test('navegador: display livre pula lock e socket existentes', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'agy-x-'));
  mkdirSync(join(tmp, '.X11-unix'));
  writeFileSync(join(tmp, '.X90-lock'), ''); writeFileSync(join(tmp, '.X11-unix', 'X91'), '');
  assert.equal(displayLivre(90, { tmp }), 92);
});

test('navegador: Chrome oficial primeiro, depois o do Playwright mais novo, ou o do ambiente', () => {
  const home = mkdtempSync(join(tmpdir(), 'agy-h-'));
  for (const v of ['chromium-1200', 'chromium-1255']) { const d = join(home, '.cache', 'ms-playwright', v, 'chrome-linux64'); mkdirSync(d, { recursive: true }); writeFileSync(join(d, 'chrome'), ''); }
  assert.match(acharChrome({ env: {}, home, oficiais: [] }), /chromium-1255/);
  const oficial = join(home, 'google-chrome-stable'); writeFileSync(oficial, '');
  assert.equal(acharChrome({ env: {}, home, oficiais: ['/nao/existe', oficial] }), oficial, 'Chrome oficial antes do Playwright');
  assert.equal(acharChrome({ env: { AGY_SDLC_CHROME: '/x/chrome' }, home }), '/x/chrome');
});

test('navegador: porta CDP fixa por projeto e estado sem registro', async () => {
  const repo = repoTemp();
  const a = await portaCdp(repo); const b = await portaCdp(repo);
  assert.equal(a, b, 'a mesma porta entre chamadas');
  assert.deepEqual(await estado(repo), { ligado: false });
  assert.deepEqual(await parar(repo), { parado: false });
});

test('navegador: MCP do orquestrador aponta para o CDP do projeto', () => {
  const m = mcpConfig('http://127.0.0.1:9333');
  assert.deepEqual(m.mcpServers.navegador.args.slice(-2), ['--cdp-endpoint', 'http://127.0.0.1:9333']);
});

test('navegador: no Windows recusa com mensagem clara; binários falsos que caem não deixam registro', { skip: process.platform !== 'win32' && 'só Windows' }, async () => {
  await assert.rejects(subir(repoTemp(), 'x'), /Linux sem tela/);
});

test('navegador: processo que cai dá erro claro e limpa o registro', { skip: process.platform === 'win32' && 'só Linux' }, async () => {
  const repo = repoTemp();
  const bin = mkdtempSync(join(tmpdir(), 'agy-bin-'));
  const falso = join(bin, 'falso'); writeFileSync(falso, '#!/bin/sh\nexit 1\n'); chmodSync(falso, 0o755);
  process.env.AGY_SDLC_NAVEGADORES = mkdtempSync(join(tmpdir(), 'agy-perfis-'));
  await assert.rejects(subir(repo, 'teste', { bins: { chrome: falso, xvfb: falso, openbox: falso, x11vnc: falso, xauth: falso, semEspera: true }, esperarMs: 1500 }), /não subiu/);
  assert.deepEqual(await estado(repo), { ligado: false });
});

test('Estúdio: só serve módulos .js do core/vendor do noVNC; navegador só no Linux e desligável', async () => {
  const { arquivoNovnc, navegadorDisponivel } = await import('../plugin/estudio/server.mjs');
  assert.match(arquivoNovnc('/vendor/novnc/core/rfb.js'), /novnc.core.rfb\.js$/);
  assert.equal(arquivoNovnc('/vendor/novnc/core/../package.json'), null);
  assert.equal(arquivoNovnc('/vendor/novnc/docs/API.md'), null);
  assert.equal(arquivoNovnc('/vendor/novnc/core/../../server.mjs'), null);
  assert.equal(navegadorDisponivel({ estudio: { navegador: false } }), false);
  assert.equal(navegadorDisponivel({}), process.platform === 'linux');
});

test('navegador: porta fixa síncrona e o MCP do orquestrador gravado no projeto', async () => {
  const { portaFixa, gravarMcpOrquestrador } = await import('../plugin/hub/lib/navegador.mjs');
  const { readFileSync } = await import('node:fs');
  const repo = repoTemp();
  const p = portaFixa(repo);
  assert.ok(p >= 9300 && p < 9700); assert.equal(portaFixa(repo), p);
  const m = JSON.parse(readFileSync(gravarMcpOrquestrador(repo), 'utf8'));
  assert.ok(m.mcpServers.navegador.args.includes(`http://127.0.0.1:${p}`));
});

test('navegador: histórico das ações sem segredo e "agindo" pela ferramenta sem resposta', async () => {
  const { acoesNavegadorDe } = await import('../plugin/hub/lib/navegador.mjs');
  const uso = (id, name, input, t) => JSON.stringify({ type: 'assistant', timestamp: t, message: { content: [{ type: 'tool_use', id, name, input }] } });
  const res = (id) => JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id }] } });
  const agora = Date.parse('2026-12-02T12:00:00Z');
  const linhas = [
    uso('a', 'mcp__navegador__browser_navigate', { url: 'https://app.exemplo.com/reset?token=SEGREDO#x' }, '2026-12-02T11:58:00Z'), res('a'),
    uso('b', 'mcp__navegador__browser_type', { element: 'Senha', ref: 'e3', text: 'minhaSenha123' }, '2026-12-02T11:58:10Z'), res('b'),
    uso('c', 'Bash', { command: 'ls' }, '2026-12-02T11:58:20Z'), res('c'),
    uso('d', 'mcp__navegador__browser_click', { element: 'Entrar', ref: 'e4' }, '2026-12-02T11:59:58Z'),
  ];
  const r = acoesNavegadorDe(linhas.join('\n'), { agora });
  assert.deepEqual(r.acoes.map((a) => a.acao), ['click', 'type', 'navigate']);
  assert.equal(r.acoes[2].alvo, 'https://app.exemplo.com/reset');
  assert.match(r.acoes[1].alvo, /Senha \(texto oculto\)/);
  assert.ok(!JSON.stringify(r).includes('SEGREDO') && !JSON.stringify(r).includes('minhaSenha123'), 'nada de segredo');
  assert.equal(r.agindo, true, 'clique sem resposta = agindo');
  const parado = acoesNavegadorDe([...linhas, res('d')].join('\n'), { agora: agora + 60000 });
  assert.equal(parado.agindo, false, 'respondida e antiga = parado');
  assert.equal(acoesNavegadorDe('', { agora }).agindo, false);
});

test('navegador: pedido de controle espera o Devolver e não vale para outro pedido', async () => {
  const { pedirControle, lerPedido, atenderPedido, esperarDevolucao } = await import('../plugin/hub/lib/navegador.mjs');
  const repo = repoTemp();
  assert.throws(() => pedirControle(repo, '  '), /motivo/);
  const p = pedirControle(repo, 'Digite o código 2FA do banco');
  assert.equal(lerPedido(repo).motivo, 'Digite o código 2FA do banco');
  assert.deepEqual(await esperarDevolucao(repo, p.id, { ms: 50, intervaloMs: 10 }), { devolvido: false, pendente: true, motivo: 'Digite o código 2FA do banco' });
  assert.equal(atenderPedido(repo, 'outro').atendido, false, 'id errado não apaga');
  setTimeout(() => atenderPedido(repo, p.id), 30);
  assert.deepEqual(await esperarDevolucao(repo, p.id, { ms: 2000, intervaloMs: 10 }), { devolvido: true });
  assert.equal(lerPedido(repo), null);
});

test('navegador: português e fuso de Brasília por padrão; team.json troca; valor estranho volta ao padrão', async () => {
  const { localDoNavegador, argsChrome } = await import('../plugin/hub/lib/navegador.mjs');
  assert.deepEqual(localDoNavegador(), { idioma: 'pt-BR', fuso: 'America/Sao_Paulo' });
  assert.deepEqual(localDoNavegador({ idioma: 'en-US', fuso: 'America/New_York' }), { idioma: 'en-US', fuso: 'America/New_York' });
  assert.deepEqual(localDoNavegador({ idioma: 'x; rm', fuso: '../../etc' }), { idioma: 'pt-BR', fuso: 'America/Sao_Paulo' });
  const a = argsChrome({ perfil: '/p', cdp: 1 });
  assert.ok(a.includes('--lang=pt-BR') && a.includes('--accept-lang=pt-BR,pt,en-US,en'));
});

test('navegador: a tela virtual não herda o Wayland do desktop (o x11vnc 0.9.17 sai ao ver WAYLAND_DISPLAY)', () => {
  const base = { PATH: '/usr/bin', DISPLAY: ':0', WAYLAND_DISPLAY: 'wayland-0', XAUTHORITY: '/home/dono/.Xauthority' };
  const env = envDaTela(base, 7, '/run/perfil/Xauthority');
  assert.equal('WAYLAND_DISPLAY' in env, false);
  assert.equal(env.DISPLAY, ':7');
  assert.equal(env.XAUTHORITY, '/run/perfil/Xauthority');
  assert.equal(env.PATH, '/usr/bin');
  assert.equal(base.WAYLAND_DISPLAY, 'wayland-0', 'não altera o ambiente de quem chamou');
});
