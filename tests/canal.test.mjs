import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sessaoDoCanal, chamarFerramenta, cobrancaEntrega, FERRAMENTAS } from '../plugin/hub/lib/canal.mjs';
import { registrarSessaoCanal, removerSessaoCanal } from '../plugin/hub/lib/canal-sessao.mjs';
import { entregaDoRun } from '../plugin/hub/lib/resultado.mjs';
import { dentro, lerJson, lerJsonl } from '../plugin/hub/lib/util.mjs';
import { projetoHub } from './projeto-hub.mjs';
import { rodarAgente } from '../plugin/hub/lib/worker.mjs';

const hubRoot = fileURLToPath(new URL('../plugin/hub/mcp-batuta.mjs', import.meta.url));
const temp = () => mkdtempSync(join(tmpdir(), 'batuta-test-'));
async function assertPidEncerrou(pid, tempo = 10000) {
  const ate = Date.now() + tempo;
  while (Date.now() < ate) {
    try { process.kill(pid, 0); } catch { return; }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.throws(() => process.kill(pid, 0), undefined, `mcp-batuta pid ${pid} deve estar encerrado`);
}

test('sessaoDoCanal: env tem precedência e registro cwd identifica ausente, única ou ambígua', () => {
  const home = temp(); const cwd = temp();
  assert.deepEqual(sessaoDoCanal({ env: {}, cwd, home }), { ok: false, erro: 'sem sessão do hub nesta pasta' });
  registrarSessaoCanal({ cwd, runDir: temp(), papel: 'dev', token: 'a', home });
  assert.equal(sessaoDoCanal({ env: {}, cwd, home }).ctx.token, 'a');
  registrarSessaoCanal({ cwd, runDir: temp(), papel: 'dev', token: 'b', home });
  assert.match(sessaoDoCanal({ env: {}, cwd, home }).erro, /mais de uma sessão/);
  assert.equal(sessaoDoCanal({ env: { BATUTA_RUN_DIR: 'r', BATUTA_PAPEL: 'dev', BATUTA_CWD: 'c', BATUTA_TOKEN: 'x' }, cwd, home }).ctx.runDir, 'r');
  removerSessaoCanal({ cwd, token: 'a', home }); removerSessaoCanal({ cwd, token: 'b', home });
});

test('registro de sessão: o de um hub que morreu (parar, queda) não deixa a pasta ambígua nem sem ferramentas', () => {
  const home = temp(); const cwd = temp();
  const morto = spawnSync(process.execPath, ['-e', ''], { windowsHide: true }).pid;
  registrarSessaoCanal({ cwd, runDir: temp(), papel: 'dev', token: 'velho', home, pid: morto });
  assert.match(sessaoDoCanal({ env: {}, cwd, home }).erro, /sem sessão/);
  registrarSessaoCanal({ cwd, runDir: temp(), papel: 'dev', token: 'novo', home });
  const s = sessaoDoCanal({ env: {}, cwd, home });
  assert.equal(s.ok, true);
  assert.equal(s.ctx.token, 'novo');
  removerSessaoCanal({ cwd, token: 'novo', home });
});

test('canal valida, mascara, registra entregas sequenciais e recusa sem gravar', () => {
  const runDir = temp(); const ctx = { runDir, papel: 'dev', cwd: temp(), token: 'token-x' };
  const ruim = chamarFerramenta(ctx, 'entregar_resultado', { resultado: { papel: 'dev', resumo: 'sk-abcdef1234567890' } });
  assert.equal(ruim.ok, false); assert.equal(existsSync(join(runDir, 'resultado.json')), false);
  assert.match(cobrancaEntrega('campo status ausente ou invalido'), /^Falta o resultado/);
  const bom = { papel: 'dev', status: 'ok', resumo: 'chave sk-abcdef1234567890' };
  assert.equal(chamarFerramenta(ctx, 'entregar_resultado', { resultado: JSON.stringify(bom) }).texto, 'recebido (entrega 1). Pode encerrar.');
  assert.equal(lerJson(join(runDir, 'resultado.json')).resumo, 'chave ***');
  assert.equal(chamarFerramenta(ctx, 'entregar_resultado', { resultado: bom }).texto, 'recebido (entrega 2). Pode encerrar.');
  assert.equal(lerJson(join(runDir, 'entrega-canal.json')).n, 2);
  assert.equal(lerJsonl(join(runDir, 'eventos.jsonl')).filter((e) => e.tipo === 'entrega_canal').length, 3);
  const canalBom = lerJson(join(runDir, 'entrega-canal.json'));
  const chave = { papel: 'dev', status: 'ok', 'sk-abcdef1234567890': 'valor' };
  assert.equal(chamarFerramenta(ctx, 'entregar_resultado', { resultado: chave }).ok, true);
  assert.equal(Object.keys(lerJson(join(runDir, 'resultado.json'))).includes('sk-abcdef1234567890'), false);
  const recusado = chamarFerramenta(ctx, 'entregar_resultado', { resultado: { papel: 'sk-abcdef1234567890', status: 'ok' } });
  assert.match(recusado.texto, /\*\*\*/);
  assert.equal(JSON.stringify(lerJsonl(join(runDir, 'eventos.jsonl'))).includes('sk-abcdef1234567890'), false);
  const arquivo = join(runDir, 'resultado.json');
  writeFileSync(arquivo, JSON.stringify({ papel: 'dev', status: 'ok', resumo: 'arquivo' }));
  writeFileSync(join(runDir, 'entrega-canal.json'), JSON.stringify({ ...canalBom, token: 'token-x', resultado: { papel: 'dev', status: 'ok', resumo: 'canal' } }));
  assert.equal(entregaDoRun({ runDir, papel: 'dev', token: 'token-x', texto: '```json\n{"papel":"dev","status":"ok","resumo":"resposta"}\n```' }).resultado.resumo, 'canal');
  writeFileSync(join(runDir, 'entrega-canal.json'), JSON.stringify({ ...canalBom, token: 'token-x', resultado: null }));
  assert.equal(entregaDoRun({ runDir, papel: 'dev', token: 'token-x', texto: '```json\n{"papel":"dev","status":"ok","resumo":"resposta"}\n```' }).resultado.resumo, 'resposta');
  assert.equal(entregaDoRun({ runDir, papel: 'dev', token: 'token-x', texto: '' }).via, 'arquivo');
  assert.equal(entregaDoRun({ runDir, papel: 'dev', token: '', texto: '' }).via, 'arquivo');
  writeFileSync(join(runDir, 'entrega-canal.json'), JSON.stringify({ ...canalBom, token: 'outro', resultado: { papel: 'dev', status: 'ok', resumo: 'canal' } }));
  assert.equal(entregaDoRun({ runDir, papel: 'dev', token: 'token-x', texto: '' }).via, 'arquivo');
  assert.equal(FERRAMENTAS.length, 3);
  assert.equal(chamarFerramenta(ctx, 'missing', {}).texto, 'ferramenta desconhecida: missing');
  const grande = { papel: 'dev', status: 'ok', resumo: 'x'.repeat(262145) };
  assert.equal(chamarFerramenta(ctx, 'entregar_resultado', { resultado: grande }).ok, false);
  const bloqueio = chamarFerramenta(ctx, 'reportar_bloqueio', { motivo: 'falta X', tipo: 'spec' });
  assert.equal(bloqueio.ok, true);
  assert.deepEqual(lerJson(join(runDir, 'resultado.json')), { papel: 'dev', status: 'bloqueado', resumo: 'falta X', bloqueio: 'falta X', bloqueio_tipo: 'spec' });
  assert.equal(chamarFerramenta(ctx, 'reportar_bloqueio', { motivo: '', tipo: 'spec' }).ok, false);
});

test('servidor MCP stdio entrega resultado e ignora notificações/JSON inválido', () => {
  const runDir = temp();
  const entrada = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
    { jsonrpc: '2.0', method: 'ping' },
    { jsonrpc: '2.0', id: 6, method: 'ping' },
    { jsonrpc: '2.0', id: 4, method: 'server/discover' },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'entregar_resultado', arguments: { resultado: { papel: 'dev', status: 'ok', resumo: 'r' } } } },
    { jsonrpc: '2.0', id: 5, method: 'inexistente' },
  ].map((x) => JSON.stringify(x)).join('\n');
  const input = `isto nao e json\n${entrada}\n`;
  const r = spawnSync(process.execPath, [hubRoot], { input, encoding: 'utf8', windowsHide: true, env: { ...process.env, BATUTA_RUN_DIR: runDir, BATUTA_PAPEL: 'dev', BATUTA_CWD: runDir, BATUTA_TOKEN: 'x' } });
  assert.equal(r.status, 0, r.stderr);
  const respostas = r.stdout.trim().split(/\r?\n/).map(JSON.parse);
  // A linha JSON inválida e a notificação ping não aparecem na lista de ids: nenhuma gera resposta.
  assert.deepEqual(respostas.map((x) => x.id), [1, 6, 4, 2, 3, 5]);
  assert.deepEqual(respostas[1].result, {});
  assert.deepEqual(respostas[2].result, {});
   assert.equal(respostas[3].result.tools.length, 3);
  assert.match(respostas[4].result.content[0].text, /recebido \(entrega 1\)/);
  assert.equal(respostas[5].error.code, -32601);
  assert.equal(lerJson(join(runDir, 'resultado.json')).status, 'ok');
  assert.ok(existsSync(join(runDir, 'entrega-canal.json')));
});

test('servidor MCP recusa status ausente com motivo preciso sem criar resultado.json', () => {
  for (const [resultado, motivo] of [[{ papel: 'dev' }, 'campo status ausente ou invalido']]) {
    const runDir = temp();
    const input = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'entregar_resultado', arguments: { resultado } } });
    const r = spawnSync(process.execPath, [hubRoot], { input: `${input}\n`, encoding: 'utf8', windowsHide: true, env: { ...process.env, BATUTA_RUN_DIR: runDir, BATUTA_PAPEL: 'dev', BATUTA_CWD: runDir, BATUTA_TOKEN: 'x' } });
    const resposta = JSON.parse(r.stdout.trim());
    assert.equal(resposta.result.isError, true);
    assert.match(resposta.result.content[0].text, new RegExp(motivo));
    assert.equal(existsSync(join(runDir, 'resultado.json')), false);
  }
});

test('servidor MCP recusa papel divergente com motivo preciso sem criar resultado.json', () => {
  const runDir = temp();
  const input = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'entregar_resultado', arguments: { resultado: { papel: 'reviewer', status: 'ok' } } } });
  const r = spawnSync(process.execPath, [hubRoot], { input: `${input}\n`, encoding: 'utf8', windowsHide: true, env: { ...process.env, BATUTA_RUN_DIR: runDir, BATUTA_PAPEL: 'dev', BATUTA_CWD: runDir, BATUTA_TOKEN: 'x' } });
  const resposta = JSON.parse(r.stdout.trim());
  assert.equal(resposta.result.isError, true);
  assert.match(resposta.result.content[0].text, /papel reviewer no lugar de dev/);
  assert.equal(existsSync(join(runDir, 'resultado.json')), false);
});

test('TUI registra a sessão, entrega pelo batuta e remove o registro ao fechar; cadastro falho segue sem canal', { timeout: 120000 }, async () => {
  const { createServer } = await import('node:http');
  const { appendFileSync, writeFileSync, rmSync } = await import('node:fs');
  const { rodarAgenteTui } = await import('../plugin/hub/lib/worker-tui.mjs');
  const { lerSessaoCanal } = await import('../plugin/hub/lib/canal-sessao.mjs');
  const { spawnSync: spawnCanal } = await import('node:child_process');
  const casa = temp(); const cwd = temp(); const runDir = temp();
  const sid = '11111111-2222-3333-4444-555555555555';
  const transcript = join(casa, '.gemini', 'antigravity-cli', 'brain', sid, '.system_generated', 'logs', 'transcript.jsonl');
  mkdirSync(join(casa, '.gemini', 'antigravity-cli', 'brain', sid, '.system_generated', 'logs'), { recursive: true });
  writeFileSync(transcript, '');
  const script = fileURLToPath(new URL('../plugin/hub/mcp-batuta.mjs', import.meta.url));
  mkdirSync(join(casa, '.gemini', 'config'), { recursive: true });
  const config = join(casa, '.gemini', 'config', 'mcp_config.json');
  writeFileSync(config, '{}');
  const fakeAgy = join(casa, 'agy-falso.mjs');
  const cadastro = join(casa, 'agy-mcp-add.json');
  writeFileSync(fakeAgy, `import { readFileSync, writeFileSync } from 'node:fs';\nimport { join } from 'node:path';\nconst args = process.argv.slice(2);\nif (args.slice(0, 3).join(' ') !== 'mcp add batuta' || args[3] !== '--') process.exit(2);\nconst config = join(process.env.USERPROFILE, '.gemini', 'config', 'mcp_config.json');\nconst value = JSON.parse(readFileSync(config, 'utf8'));\nvalue.mcpServers = { ...(value.mcpServers || {}), batuta: { command: args[4], args: [args[5]] } };\nwriteFileSync(config, JSON.stringify(value));\nwriteFileSync(${JSON.stringify(cadastro)}, JSON.stringify(args));\n`);
  process.env.AGY_SDLC_AGY_BIN = `${process.execPath}|${fakeAgy}`;
  let canalChamado = false; let modoSemCanal = false; let allowCanal = null; let allowSemCanal = null;
  const srv = createServer((req, res) => {
    let corpo = ''; req.on('data', (d) => { corpo += d; });
    req.on('end', () => {
      const b = corpo ? JSON.parse(corpo) : {};
      if (req.url === '/api/pty') {
        appendFileSync(b.args[b.args.indexOf('--log-file') + 1], `Created conversation ${sid}\n`);
        const settings = JSON.parse(readFileSync(b.args[b.args.indexOf('--settings') + 1], 'utf8'));
        if (b.id === 'canal-tui-ok') allowCanal = settings.permissions.allow;
        if (b.id === 'canal-tui-fail') allowSemCanal = settings.permissions.allow;
      }
      if (req.url === '/api/pty/escrever' && b.dados !== '\r') {
        if (b.dados.includes('Sua tarefa completa')) {
          const chamada = spawnCanal(process.execPath, [script], { cwd, input: `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'entregar_resultado', arguments: { resultado: { papel: 'reviewer', status: 'ok', resumo: 'TUI', veredito: 'aprovado' } } } })}\n`, encoding: 'utf8', windowsHide: true });
          canalChamado = chamada.status === 0 && /recebido \(entrega 1\)/.test(chamada.stdout);
          const content = modoSemCanal ? '```json\n{"papel":"reviewer","status":"ok","resumo":"TUI","veredito":"aprovado"}\n```' : 'entregue';
          appendFileSync(transcript, `${JSON.stringify({ type: 'USER_INPUT', content: 'task' })}\n${JSON.stringify({ type: 'PLANNER_RESPONSE', content, status: 'DONE' })}\n`);
        }
      }
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(req.url.startsWith('/api/pty/tela') ? { vivo: true, tela: '? for shortcuts' } : { ok: true }));
    });
  });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const old = Object.fromEntries(['USERPROFILE', 'HOME', 'AGY_SDLC_AGY_BIN'].map((k) => [k, process.env[k]]));
  process.env.USERPROFILE = casa; process.env.HOME = casa;
  const estudio = { base: `http://127.0.0.1:${srv.address().port}`, token: 't' };
  try {
    const r = await rodarAgenteTui({ papel: 'reviewer', nome: 'reviewer', cwd, runDir, prompt: 'P', ptyId: 'canal-tui-ok', permissoes: {}, watchdog: { sem_evento_min: 1, max_min: 1 } }, estudio);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.via, 'canal');
    assert.equal(canalChamado, true);
    assert.ok(existsSync(cadastro), 'agy falso foi chamado para cadastrar batuta');
    assert.ok(JSON.parse(readFileSync(config, 'utf8')).mcpServers.batuta);
    assert.ok(allowCanal.includes('mcp(batuta/*)'));
    assert.ok(lerJsonl(join(runDir, 'eventos.jsonl')).some((e) => e.tipo === 'entrega' && e.via === 'canal' && e.modo === 'tui'));
    assert.equal(lerSessaoCanal({ cwd }).length, 0);

    const runSem = temp();
    writeFileSync(config, '{}');
    process.env.AGY_SDLC_AGY_BIN = join(temp(), 'agy-inexistente.exe');
    modoSemCanal = true;
    const rSem = await rodarAgenteTui({ papel: 'reviewer', nome: 'reviewer', cwd, runDir: runSem, prompt: 'P', ptyId: 'canal-tui-fail', permissoes: {}, watchdog: { sem_evento_min: 1, max_min: 1 } }, estudio);
    assert.equal(rSem.ok, true, JSON.stringify(rSem));
    assert.ok(lerJsonl(join(runSem, 'eventos.jsonl')).some((e) => e.tipo === 'erro' && e.fase === 'canal'));
    assert.equal(allowSemCanal.includes('mcp(batuta/*)'), false);
    assert.equal(lerSessaoCanal({ cwd }).length, 0);
  } finally {
    for (const [k, v] of Object.entries(old)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    srv.close();
  }
});

test('sem canal, mensagem cobradora pede entregar_resultado', () => {
  assert.match(cobrancaEntrega('ausente'), /entregar_resultado/);
});

test('e2e ACP: falsa primeira entrega é recusada e corrigida pelo canal no mesmo turno', { timeout: 180000 }, async () => {
  const t = projetoHub({ cenario: { entrega: 'canal', entrega_invalida_primeiro: true } });
  t.hub('stage', 'todo');
  t.hub('stage', 'todo');
  const run = t.run('build-1', 'dev-1');
  assert.equal(lerJson(join(run, 'resultado.json')).status, 'ok');
  assert.ok(lerJsonl(join(run, 'eventos.jsonl')).some((e) => e.tipo === 'entrega' && e.via === 'canal'));
  assert.ok(t.fake().erro_canal >= 1);
  assert.match(readFileSync(`${join(t.repo, 'fake-estado.json')}.ultimo_erro_canal`, 'utf8'), /campo status ausente ou invalido/);
  assert.equal(lerJsonl(join(run, 'eventos.jsonl')).some((e) => e.tipo === 'cutucada' && /resultado/.test(e.motivo)), false);
  const eventos = lerJsonl(join(run, 'eventos.jsonl'));
  const cwd = lerJson(join(run, 'sessao.json')).cwd;
  assert.equal(eventos.some((e) => e.tipo === 'permissao' && /write_file/i.test(e.ferramenta || '') && !dentro(e.alvo, cwd)), false);
  const pids = readFileSync(`${join(t.repo, 'fake-estado.json')}.canal_pids`, 'utf8').trim().split(/\r?\n/).map(Number);
  for (const pid of pids) await assertPidEncerrou(pid);
  if (process.platform === 'win32') {
    const { processosEm } = await import('../plugin/hub/lib/processos.mjs');
    const cwd = lerJson(t.run('build-1', 'dev-1', 'sessao.json')).cwd;
    assert.equal(processosEm(cwd).some((p) => /mcp-batuta\.mjs/i.test(p.cmd)), false);
  }
});

test('e2e ACP: bloqueio pelo canal e canal desligado com resposta', { timeout: 240000 }, () => {
  const bloqueio = projetoHub({ cenario: { entrega: 'bloqueio' } });
  bloqueio.hub('stage', 'todo');
  const bloqueado = bloqueio.hub('stage', 'todo');
  assert.match(bloqueado.motivo, /dev-1 bloqueado: falta X/);
  assert.equal(lerJson(bloqueio.run('build-1', 'dev-1', 'resultado.json')).bloqueio_tipo, 'spec');
  assert.equal(lerJsonl(bloqueio.run('build-1', 'dev-1', 'eventos.jsonl')).some((e) => e.tipo === 'cutucada' && /resultado/.test(e.motivo)), false);

  const semCanal = projetoHub({ cenario: { entrega: 'resposta' }, time: { canal: false } });
  semCanal.hub('stage', 'todo'); semCanal.hub('stage', 'todo');
  assert.equal(semCanal.fake().canal_na_sessao || 0, 0);
  const run = semCanal.run('build-1', 'dev-1');
  assert.ok(lerJsonl(join(run, 'eventos.jsonl')).some((e) => e.tipo === 'entrega' && e.via === 'resposta'));
});

test('e2e ACP: watchdog encerra agente travado e o processo batuta filho', { timeout: 180000 }, async () => {
  const t = projetoHub({ cenario: { travar: true }, time: { watchdog: { sem_evento_min: 0.05, cutucadas: 0 }, max_repeticoes_infra: 0 } });
  t.hub('stage', 'todo');
  const r = t.hub('stage', 'todo');
  assert.equal(r.estado, 'aguardando_infra');
  assert.equal(t.p().infra.tipo, 'infra');
  const pids = readFileSync(`${join(t.repo, 'fake-estado.json')}.canal_pids`, 'utf8').trim().split(/\r?\n/).map(Number);
  assert.ok(pids.length > 0);
  for (const pid of pids) await assertPidEncerrou(pid);
});

test('e2e ACP OpenCode: processo batuta termina junto com o agente', { timeout: 90000 }, async () => {
  const base = temp(); const cwd = join(base, 'cwd'); const runDir = join(base, 'run');
  mkdirSync(cwd); mkdirSync(runDir);
  const state = join(base, 'fake-state.json'); const scenario = join(base, 'scenario.json');
  const { writeFileSync } = await import('node:fs');
  writeFileSync(scenario, JSON.stringify({ entrega: 'canal' }));
  const old = Object.fromEntries(['AGY_SDLC_OPENCODE_BIN', 'FAKE_AGY_CENARIO', 'FAKE_AGY_ESTADO'].map((k) => [k, process.env[k]]));
  process.env.AGY_SDLC_OPENCODE_BIN = `${process.execPath}|${fileURLToPath(new URL('./fake-agy.mjs', import.meta.url))}`;
  process.env.FAKE_AGY_CENARIO = scenario; process.env.FAKE_AGY_ESTADO = state;
  try {
    const r = await rodarAgente({ papel: 'dev', nome: 'dev-1', cwd, runDir, prompt: `# Tarefa de dev-1\nseu worktree git): ${cwd}`, motor: 'opencode', modelo: 'opencode-go/test', permissoes: { leitura: [cwd], escrita: [cwd, runDir], mcp: [] }, watchdog: { sem_evento_min: 0.1, cutucadas: 0 } });
    assert.equal(r.ok, true, JSON.stringify(r));
  } finally { for (const [k, v] of Object.entries(old)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
  const pids = readFileSync(`${state}.canal_pids`, 'utf8').trim().split(/\r?\n/).map(Number);
  assert.ok(pids.length > 0);
  for (const pid of pids) await assertPidEncerrou(pid);
});

test('servidor MCP encerra no fechamento do stdin e quando morre o pai intermediário', { timeout: 30000 }, async () => {
  const env = { ...process.env, BATUTA_RUN_DIR: temp(), BATUTA_PAPEL: 'dev', BATUTA_CWD: temp(), BATUTA_TOKEN: 'x' };
  const fechado = spawn(process.execPath, [hubRoot], { env, stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
  fechado.stdin.end();
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('stdin fechado não encerrou o servidor em 5s')), 5000);
    fechado.once('exit', () => { clearTimeout(t); resolve(); });
  });

  const code = `const {spawn}=require('node:child_process'); const c=spawn(process.execPath,[${JSON.stringify(hubRoot)}],{env:process.env,stdio:['pipe','ignore','ignore'],windowsHide:true}); process.stdout.write(String(c.pid)+'\\n'); setInterval(()=>{},1000);`;
  const pai = spawn(process.execPath, ['-e', code], { env, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  const pid = await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('pai não iniciou servidor MCP')), 5000);
    pai.stdout.once('data', (d) => { clearTimeout(t); resolve(Number(d.toString().trim())); });
  });
  pai.kill();
  const fim = Date.now() + 10000;
  while (Date.now() < fim) {
    try { process.kill(pid, 0); } catch { return; }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  try { process.kill(pid); } catch { /* já saiu */ }
  assert.fail(`mcp-batuta pid ${pid} continuou vivo depois da morte do pai`);
});

test('e2e ACP sem entrega: uma cobrança precede sem_resultado', { timeout: 180000 }, () => {
  const t = projetoHub({ cenario: { entrega: 'nenhuma' }, time: { max_repeticoes_infra: 0 } });
  t.hub('stage', 'todo'); t.hub('stage', 'todo');
  assert.ok(t.fake().cobranca_entrega >= 1);
  const ev = lerJsonl(t.run('build-1', 'dev-1', 'eventos.jsonl'));
  assert.equal(ev.filter((e) => e.tipo === 'cutucada' && /resultado/.test(e.motivo)).length, 1);
  assert.ok(ev.some((e) => e.tipo === 'erro' && e.fase === 'resultado'));
});

test('e2e ACP com canal false: resposta JSON é a via de entrega e o canal não entra na sessão', { timeout: 180000 }, () => {
  const t = projetoHub({ cenario: { entrega: 'resposta' }, time: { canal: false } });
  t.hub('stage', 'todo'); t.hub('stage', 'todo');
  assert.equal(t.fake().canal_na_sessao || 0, 0);
  const run = t.run('build-1', 'dev-1');
  assert.ok(lerJsonl(join(run, 'eventos.jsonl')).some((e) => e.tipo === 'entrega' && e.via === 'resposta'));
  assert.ok(lerJsonl(join(run, 'eventos.jsonl')).some((e) => e.tipo === 'resultado_pela_resposta'));
});
