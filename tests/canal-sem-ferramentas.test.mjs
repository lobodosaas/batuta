// Agente sem as ferramentas do hub (medido em acertos-abas-perfil, reproduzir-1f): o hub de uma tentativa anterior morreu sem
// tirar o registro da sessão, a pasta ficou com dois e o canal passou a oferecer zero ferramentas, sem dizer o motivo.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sessaoDoCanal } from '../plugin/hub/lib/canal.mjs';
import { registrarSessaoCanal } from '../plugin/hub/lib/canal-sessao.mjs';

const MCP = fileURLToPath(new URL('../plugin/hub/mcp-batuta.mjs', import.meta.url));
const temp = () => mkdtempSync(join(tmpdir(), 'agy-canal-sf-'));
const pidMorto = () => spawnSync(process.execPath, ['-e', ''], { windowsHide: true }).pid;
const ambiente = (home) => {
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  for (const k of ['BATUTA_RUN_DIR', 'BATUTA_PAPEL', 'BATUTA_CWD', 'BATUTA_TOKEN', 'AGY_SDLC_ORQ_TOKEN']) delete env[k];
  return env;
};

test('registro de hub morto na mesma pasta não tira as ferramentas da sessão nova', () => {
  const home = temp(); const cwd = temp();
  registrarSessaoCanal({ cwd, runDir: temp(), papel: 'dev', token: 'da-que-morreu', home, pid: pidMorto() });
  registrarSessaoCanal({ cwd, runDir: temp(), papel: 'dev', token: 'nova', home });
  const s = sessaoDoCanal({ env: {}, cwd, home });
  assert.equal(s.ok, true, s.erro);
  assert.equal(s.ctx.token, 'nova');
});

test('duas sessões vivas na mesma pasta continuam ambíguas: o canal não adivinha de quem é a entrega', () => {
  const home = temp(); const cwd = temp();
  registrarSessaoCanal({ cwd, runDir: temp(), papel: 'dev', token: 'a', home });
  registrarSessaoCanal({ cwd, runDir: temp(), papel: 'dev', token: 'b', home });
  assert.match(sessaoDoCanal({ env: {}, cwd, home }).erro, /mais de uma sessão/);
});

test('lista vazia vem com o motivo: nas instruções do servidor e no stderr', () => {
  const home = temp(); const cwd = temp();
  const input = [{ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, { jsonrpc: '2.0', id: 2, method: 'tools/list' }].map((x) => JSON.stringify(x)).join('\n');
  const r = spawnSync(process.execPath, [MCP], { cwd, input: `${input}\n`, encoding: 'utf8', env: ambiente(home), windowsHide: true, timeout: 20000 });
  const [ini, lista] = r.stdout.trim().split(/\r?\n/).map(JSON.parse);
  assert.match(ini.result.instructions, /sem sessão do hub nesta pasta/);
  assert.equal(ini.result.capabilities.tools.listChanged, true);
  assert.deepEqual(lista.result.tools, []);
  assert.match(r.stderr, /sem sessão do hub nesta pasta/);
});

test('sessão registrada depois da primeira lista: o servidor avisa e a lista nova traz as ferramentas', { timeout: 30000 }, async () => {
  const home = temp(); const cwd = temp();
  const p = spawn(process.execPath, [MCP], { cwd, env: ambiente(home), stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  const msgs = []; let resto = ''; const esperando = [];
  p.stdout.on('data', (d) => {
    resto += d; const ls = resto.split('\n'); resto = ls.pop();
    for (const l of ls) { const m = JSON.parse(l); msgs.push(m); for (const e of esperando) if (e.quer(m)) e.ok(m); }
  });
  const ate = (quer) => msgs.find(quer) || new Promise((ok) => esperando.push({ quer, ok }));
  const pedir = (id, method) => p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method })}\n`);
  try {
    pedir(1, 'tools/list');
    assert.deepEqual((await ate((m) => m.id === 1)).result.tools, []);
    registrarSessaoCanal({ cwd, runDir: temp(), papel: 'dev', token: 't', home });
    await ate((m) => m.method === 'notifications/tools/list_changed');
    pedir(2, 'tools/list');
    assert.ok((await ate((m) => m.id === 2)).result.tools.some((f) => f.name === 'entregar_resultado'));
  } finally { p.stdin.end(); p.kill(); }
});
