// Visto na demanda painel do projeto de teste: a porta do app estava com o servidor de outro agente, a saúde deu ok, e ele saiu no meio do teste.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { portaDaDemanda, reservarPortaDoApp } from '../plugin/hub/lib/porta-app.mjs';
import { origensDoE2e } from '../plugin/hub/lib/e2e-conta.mjs';
import { saudeDe } from '../plugin/hub/lib/retomar-infra.mjs';
import { CHAVES_DO_DONO } from '../plugin/hooks/dono.mjs';

const home = () => { process.env.AGY_SDLC_HOME = mkdtempSync(join(tmpdir(), 'porta-home-')); return process.env.AGY_SDLC_HOME; };
const ocupar = (porta) => new Promise((ok) => { const s = createServer((_q, r) => r.end('outro')); s.listen(porta, '127.0.0.1', () => ok(s)); });
const RUN = (port) => ({ cmd: 'app --port {port}', health: 'http://127.0.0.1:{port}/', port });

test('cada demanda tem a sua porta, e a ocupada por outro programa é pulada', async () => {
  home();
  const outro = await ocupar(0); const base = outro.address().port;
  try {
    const [a, b] = await Promise.all([reservarPortaDoApp('/r', 'a', RUN(base)), reservarPortaDoApp('/outro-projeto', 'b', RUN(base))]);
    assert.ok(a.porta > base && b.porta > base && a.porta !== b.porta, `${base} ${a.porta} ${b.porta}`);
    assert.equal(portaDaDemanda('/r', 'a'), a.porta);
    a.soltar();
    assert.equal(portaDaDemanda('/r', 'a'), null);
    const c = await reservarPortaDoApp('/r', 'c', RUN(base));
    assert.equal(c.porta, a.porta, 'solta, volta a valer');
    b.soltar(); c.soltar();
  } finally { outro.close(); }
});

test('comando com porta fixa espera ela vagar; se não vaga, erro de ambiente que diz o que fazer', async () => {
  home();
  const outro = await ocupar(0); const porta = outro.address().port;
  await assert.rejects(reservarPortaDoApp('/r', 'a', { cmd: 'app', port: porta }, { esperaMs: 0 }), /EADDRINUSE.*\{port\}/);
  setTimeout(() => outro.close(), 300);
  const r = await reservarPortaDoApp('/r', 'a', { cmd: 'app', port: porta }, { esperaMs: 8000 });
  assert.equal(r.porta, porta); r.soltar();
});

test('reserva de um hub que morreu não prende a porta', async () => {
  const h = home(); const livre = await ocupar(0); const porta = livre.address().port; await new Promise((ok) => livre.close(ok));
  mkdirSync(join(h, 'portas-app')); writeFileSync(join(h, 'portas-app', `${porta}.json`), JSON.stringify({ pid: 2 ** 22 + 7, repo: '/r', slug: 'morta' }));
  assert.equal(portaDaDemanda('/r', 'morta'), null);
  const r = await reservarPortaDoApp('/r', 'a', RUN(porta)); assert.equal(r.porta, porta); r.soltar();
});

test('a saúde que o tester consulta é a do app da demanda dele', async () => {
  home();
  const repo = mkdtempSync(join(tmpdir(), 'porta-repo-')); mkdirSync(join(repo, '.agy-sdlc')); writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ run: RUN(8765) }));
  const r = await reservarPortaDoApp(repo, 'a', RUN(18765));
  let url; await saudeDe(repo, 'a', { buscar: async (u) => { url = String(u); return { ok: true, status: 200 }; } });
  assert.equal(url, `http://127.0.0.1:${r.porta}/`); r.soltar();
});

test('e2e.origens: só origem https exata, e só o dono grava', () => {
  const de = (origens) => origensDoE2e({ e2e: { origens } });
  assert.deepEqual(de(['https://api.exemplo.com', 'https://x.exemplo.com:8443']), ['https://api.exemplo.com', 'https://x.exemplo.com:8443']);
  assert.deepEqual(de(['http://api.exemplo.com', 'https://api.exemplo.com/rota', 'https://*', '*', 'https://a.com;https://b.com', 7]), []);
  assert.deepEqual(origensDoE2e({}), []);
  assert.ok(CHAVES_DO_DONO.includes('e2e.origens'));
});
