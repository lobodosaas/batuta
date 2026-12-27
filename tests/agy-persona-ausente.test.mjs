// Plugin desligado no agy (medido em acertos-abas-perfil, reproduzir-1 a 1e): o log dizia `Agent "sdlc-dev" not found, falling back
// to default`, nenhuma conversa nascia e o hub esperava 90 s por tentativa, repetindo com "a TUI não ficou pronta".
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { appendFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rodarAgenteTui, semPersona } from '../plugin/hub/lib/worker-tui.mjs';
import { naoRepete } from '../plugin/hub/lib/stages.mjs';
import { personasQueFaltam } from '../plugin/hub/lib/persona-yaml.mjs';
import { PERSONA } from '../plugin/hub/lib/papeis.mjs';
import { lerJsonl } from '../plugin/hub/lib/util.mjs';

const temp = () => mkdtempSync(join(tmpdir(), 'agy-persona-'));
const LINHA = 'W1226 23:53:08.446908       1 agents_manager.go:83] Agent "sdlc-reviewer" not found, falling back to default\n';

test('persona que o agy não acha: falha na hora, com a causa e o conserto, e não repete', { timeout: 60000 }, async () => {
  const srv = createServer((req, res) => {
    let corpo = ''; req.on('data', (d) => { corpo += d; });
    req.on('end', () => {
      const b = corpo ? JSON.parse(corpo) : {};
      if (req.url === '/api/pty') appendFileSync(b.args[b.args.indexOf('--log-file') + 1], LINHA);
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(req.url.startsWith('/api/pty/tela') ? { vivo: true, tela: '? for shortcuts' } : { ok: true }));
    });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const runDir = temp(); const t0 = Date.now();
  try {
    const r = await rodarAgenteTui({ papel: 'reviewer', nome: 'reviewer', cwd: temp(), runDir, prompt: 'P', canal: false, ptyId: 'x.review-1.reviewer', permissoes: {} }, { base: `http://127.0.0.1:${srv.address().port}`, token: 't' });
    assert.equal(r.ok, false);
    assert.equal(r.fase, 'persona');
    assert.match(r.erro, /sdlc-reviewer/);
    assert.match(r.erro, /agy plugin enable agy-sdlc/);
    assert.equal(naoRepete(r), true);
    assert.ok(Date.now() - t0 < 30000, 'não espera os 90 s');
    assert.ok(lerJsonl(join(runDir, 'eventos.jsonl')).some((e) => e.tipo === 'erro' && /não achou a persona/.test(e.erro)));
  } finally { srv.close(); }
});

test('semPersona só vale para a persona pedida; queda comum segue repetindo', () => {
  assert.equal(semPersona(LINHA, 'sdlc-reviewer'), true);
  assert.equal(semPersona(LINHA, 'sdlc-dev'), false);
  assert.equal(semPersona('', 'sdlc-dev'), false);
  assert.equal(naoRepete({ erro: 'nao abriu sessao: x' }), false);
  assert.equal(naoRepete({ fase: 'auth' }), true);
});

test('doctor: compara as personas do time com o que o agy lista', () => {
  const todas = Object.values(PERSONA);
  assert.deepEqual(personasQueFaltam([...todas, 'sdlc-orquestrador'].join('\n')), []);
  assert.deepEqual(personasQueFaltam(todas.filter((p) => p !== 'sdlc-dev').join('\r\n')), ['sdlc-dev']);
  assert.deepEqual(personasQueFaltam(''), todas);
});
