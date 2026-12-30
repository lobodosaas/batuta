import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encerrarDemanda, encerrarProcessosEm, filtrarProcessos, processosEm } from '../plugin/hub/lib/processos.mjs';

const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const esperar = async (cond, ms = 15000) => { const fim = Date.now() + ms; while (Date.now() < fim) { if (cond()) return true; await new Promise((r) => setTimeout(r, 200)); } return false; };

test('regra: processo do time (via hub ou agy) sai; ferramenta do próprio orquestrador fica', () => {
  const wt = 'C:\\proj\\wt agy\\dev-2';
  const lista = [
    { ProcessId: 1, ParentProcessId: 0, Name: 'claude.exe', CommandLine: 'claude --session-id x' },
    // orquestrador -> bash -> next start no worktree (ele mesmo conferindo): fica
    { ProcessId: 2, ParentProcessId: 1, Name: 'bash.exe', CommandLine: 'bash -c cd "C:\\proj\\wt agy\\dev-2"' },
    { ProcessId: 3, ParentProcessId: 2, Name: 'node.exe', CommandLine: 'node C:\\proj\\wt agy\\dev-2\\node_modules\\next\\dist\\bin\\next start' },
    // orquestrador -> bash -> agy-hub stage -> agy acp -> npm run smoke no worktree (agente, modo ACP): sai
    { ProcessId: 10, ParentProcessId: 1, Name: 'bash.exe', CommandLine: 'bash -c node agy-hub.mjs stage x' },
    { ProcessId: 11, ParentProcessId: 10, Name: 'node.exe', CommandLine: 'node C:\\plugin\\hub\\agy-hub.mjs stage x' },
    { ProcessId: 12, ParentProcessId: 11, Name: 'agy.exe', CommandLine: '"C:\\agy\\agy.exe" acp --agent sdlc-dev' },
    { ProcessId: 13, ParentProcessId: 12, Name: 'node.exe', CommandLine: 'node C:\\proj\\wt agy\\dev-2\\scripts\\smoke.mjs' },
    // Estúdio -> agy (TUI) -> servidor no worktree: sai
    { ProcessId: 20, ParentProcessId: 0, Name: 'node.exe', CommandLine: 'node agy-hub.mjs estudio --repo x' },
    { ProcessId: 21, ParentProcessId: 20, Name: 'agy.exe', CommandLine: 'C:\\agy\\agy.exe --agent sdlc-dev' },
    { ProcessId: 22, ParentProcessId: 21, Name: 'node.exe', CommandLine: 'node "C:/proj/wt agy/dev-2/node_modules/.bin/vite"' },
    // fora do worktree: fica
    { ProcessId: 30, ParentProcessId: 21, Name: 'node.exe', CommandLine: 'node C:\\outro\\servidor.js' },
  ];
  assert.deepEqual(filtrarProcessos(lista, wt).map((p) => p.pid).sort((a, b) => a - b), [13, 22]);
});

test('parar: no Linux o agente é achado pelo cwd (a linha de comando não cita o worktree); o orquestrador fica', () => {
  // Caminho do Windows fica como está também no Linux (ver filtrarProcessos): o teste vale nos dois.
  const wt = 'C:\\proj\\.agy-sdlc\\wt\\x';
  const lista = [
    { ProcessId: 1, ParentProcessId: 0, Name: 'node', CommandLine: 'node agy-hub.mjs stage x', Cwd: 'C:\\proj' },
    { ProcessId: 2, ParentProcessId: 1, Name: 'agy', CommandLine: '/home/agy/.local/bin/agy acp --agent sdlc-dev', Cwd: `${wt}\\dev-1` },
    { ProcessId: 3, ParentProcessId: 0, Name: 'node', CommandLine: 'node server.js', Cwd: 'C:\\proj\\.agy-sdlc\\wt\\xy\\dev-1' },
    { ProcessId: 4, ParentProcessId: 0, Name: 'claude', CommandLine: 'claude', Cwd: 'C:\\proj' },
    { ProcessId: 5, ParentProcessId: 4, Name: 'bash', CommandLine: 'bash -c npm test', Cwd: `${wt}\\integracao` },
  ];
  assert.deepEqual(filtrarProcessos(lista, wt).map((p) => p.pid), [], 'sem porCwd: como antes');
  assert.deepEqual(filtrarProcessos(lista, wt, { porCwd: true }).map((p) => p.pid), [2], 'o agente sai; a pasta vizinha (xy) e o orquestrador ficam');
});

// Igual ao dev-2 do Prumo: um "servidor" subido pelo time de dentro do worktree e esquecido, segurando um arquivo.
test('processos esquecidos no worktree são encerrados; os de fora ficam', { timeout: 60000 }, async () => {
  const base = mkdtempSync(join(tmpdir(), 'agy proc-'));
  const wt = join(base, 'wt agy', 'dev-2');
  const fora = join(base, 'outra');
  mkdirSync(wt, { recursive: true }); mkdirSync(fora, { recursive: true });
  const servidor = 'const fs=require("fs");const fd=fs.openSync(process.argv[2],"a");setInterval(()=>fs.writeSync(fd,"."),500);';
  writeFileSync(join(wt, 'servidor.js'), servidor);
  writeFileSync(join(fora, 'servidor.js'), servidor);
  // Lançado por um processo "agy-hub.mjs", como na vida real (o hub abre os agentes, que abrem os servidores).
  const hubFalso = join(base, 'agy-hub.mjs');
  writeFileSync(hubFalso, 'import { spawn } from "node:child_process"; spawn(process.execPath, process.argv.slice(2), { windowsHide: true, stdio: "ignore" }); setInterval(() => {}, 1000);');
  const time = spawn(process.execPath, [hubFalso, join(wt, 'servidor.js'), join(wt, 'smoke.log')], { windowsHide: true, stdio: 'ignore', detached: true });
  const outro = spawn(process.execPath, [hubFalso, join(fora, 'servidor.js'), join(fora, 'x.log')], { windowsHide: true, stdio: 'ignore', detached: true });
  try {
    let esquecido = null;
    assert.ok(await esperar(() => { esquecido = processosEm(wt).find((p) => /servidor\.js/.test(p.cmd) && !/agy-hub\.mjs/.test(p.cmd)); /* o hub falso que o lançou é poupado pela limpeza */ return !!esquecido; }), 'acha o processo pela pasta (caminho com espaço)');
    const encerrados = encerrarProcessosEm(wt);
    assert.ok(encerrados.some((p) => p.pid === esquecido.pid));
    assert.ok(await esperar(() => !vivo(esquecido.pid)), 'o esquecido foi encerrado');
    assert.equal(processosEm(fora).length >= 1, true, 'processo de outra pasta continua');
    assert.equal(encerrarProcessosEm(wt).length, 0, 'nada mais na pasta');
  } finally {
    for (const p of processosEm(fora)) try { process.kill(p.pid); } catch { /* ok */ }
    for (const pr of [time, outro]) try { process.kill(pr.pid); } catch { /* ok */ }
  }
});

// A2: a trava guarda o pid do hub; se o pid foi reaproveitado por outro processo, parar não pode matá-lo.
test('parar: pid da trava que não é o hub (pid reaproveitado) não é encerrado e vira aviso; o hub é', { timeout: 90000 }, async () => {
  const base = mkdtempSync(join(tmpdir(), 'agy-trava-'));
  const wt = join(base, 'wt'); mkdirSync(wt, { recursive: true });
  const hubFalso = join(base, 'agy-hub.mjs');
  writeFileSync(hubFalso, 'setInterval(() => {}, 1000);');
  const estranho = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { windowsHide: true, stdio: 'ignore' });
  const hub = spawn(process.execPath, [hubFalso, 'stage', 'x'], { windowsHide: true, stdio: 'ignore' });
  try {
    await esperar(() => vivo(estranho.pid) && vivo(hub.pid));
    const r = encerrarDemanda(estranho.pid, wt);
    assert.equal(r.hub, false);
    assert.ok(r.avisos.some((a) => a.pid === estranho.pid && /não é o hub/.test(a.motivo)), 'avisa');
    await new Promise((ok) => setTimeout(ok, 1000));
    assert.equal(vivo(estranho.pid), true, 'o processo estranho continua');
    const r2 = encerrarDemanda(hub.pid, wt);
    assert.equal(r2.hub, true);
    assert.ok(await esperar(() => !vivo(hub.pid)), 'o hub de verdade é encerrado');
  } finally {
    for (const pr of [estranho, hub]) try { process.kill(pr.pid); } catch { /* ok */ }
  }
});

// Kill por cwd: só o que é da demanda (descende do hub ou é do time). Shell, npm run dev do dono, VS Code: aviso.
test('parar, por cwd: mata o que descende do hub ou é do time; o resto com cwd no worktree só vira aviso', async () => {
  const { daDemanda } = await import('../plugin/hub/lib/processos.mjs');
  const wt = 'C:\\proj\\.agy-sdlc\\wt\\x';
  const lista = [
    { ProcessId: 1, ParentProcessId: 0, Name: 'systemd', CommandLine: '/sbin/init', Cwd: '/' },
    { ProcessId: 10, ParentProcessId: 1, Name: 'node', CommandLine: 'node C:\\p\\hub\\agy-hub.mjs stage x', Cwd: 'C:\\proj' },
    { ProcessId: 11, ParentProcessId: 10, Name: 'node', CommandLine: 'node fake.mjs', Cwd: `${wt}\\dev-1` },
    { ProcessId: 12, ParentProcessId: 11, Name: 'node', CommandLine: 'node server.js', Cwd: `${wt}\\dev-1` },
    { ProcessId: 20, ParentProcessId: 1, Name: 'agy', CommandLine: '/home/agy/.local/bin/agy acp --agent sdlc-dev', Cwd: `${wt}\\dev-2` },
    { ProcessId: 30, ParentProcessId: 1, Name: 'sshd', CommandLine: 'sshd: agy', Cwd: '/' },
    { ProcessId: 31, ParentProcessId: 30, Name: 'bash', CommandLine: '-bash', Cwd: `${wt}\\integracao` },
    { ProcessId: 40, ParentProcessId: 1, Name: 'Code', CommandLine: 'code', Cwd: 'C:\\proj' },
    { ProcessId: 41, ParentProcessId: 40, Name: 'node', CommandLine: 'npm run dev', Cwd: `${wt}\\integracao` },
  ];
  const r = daDemanda(lista, wt, 10);
  assert.deepEqual(r.matar.map((p) => p.pid).sort((a, b) => a - b), [11, 12, 20], 'filhos do hub e o agente órfão');
  assert.deepEqual(r.avisar.map((p) => p.pid).sort((a, b) => a - b), [31, 41], 'shell e npm run dev do dono');
  assert.deepEqual(daDemanda(lista, wt, null).matar.map((p) => p.pid), [20], 'sem hub vivo: só o que é do time');
});

test('encerrar por pasta: o app do e2e, que é do hub, fica com os filhos dele; o que o agente deixou sai', { timeout: 60000 }, async () => {
  const base = mkdtempSync(join(tmpdir(), 'agy-poupar-')); const wt = join(base, 'integracao'); mkdirSync(wt);
  const parado = 'setInterval(() => {}, 1000);\n';
  const lanca = (...nomes) => `import { spawn } from 'node:child_process';\nimport { appendFileSync } from 'node:fs';\nfor (const n of ${JSON.stringify(nomes)}) { const f = spawn(process.execPath, [${JSON.stringify(wt)} + '/' + n + '.mjs'], { stdio: 'ignore', windowsHide: true }); appendFileSync(${JSON.stringify(join(base, 'pids'))}, n + ' ' + f.pid + '\\n'); }\n${parado}`;
  writeFileSync(join(wt, 'filho.mjs'), parado); writeFileSync(join(wt, 'sobra.mjs'), parado); writeFileSync(join(wt, 'app.mjs'), lanca('filho'));
  writeFileSync(join(base, 'agy-hub.mjs'), lanca('app', 'sobra')); // por um "hub", como na vida real: o que nasce do orquestrador é poupado
  const time = spawn(process.execPath, [join(base, 'agy-hub.mjs')], { windowsHide: true, stdio: 'ignore', detached: true });
  let pid = {};
  try {
    assert.ok(await esperar(() => { try { pid = Object.fromEntries(readFileSync(join(base, 'pids'), 'utf8').trim().split('\n').map((l) => l.split(' ')).map(([n, x]) => [n, Number(x)])); } catch { pid = {}; } return pid.app && pid.filho && pid.sobra && processosEm(wt).length === 3; }), 'app, filho e sobra no ar');
    assert.deepEqual(encerrarProcessosEm(wt, { poupar: [pid.app] }).map((p) => p.pid), [pid.sobra]);
    assert.ok(await esperar(() => !vivo(pid.sobra)), 'a sobra saiu');
    assert.ok(vivo(pid.app) && vivo(pid.filho), 'o app e o filho dele seguem no ar');
    encerrarProcessosEm(wt);
    assert.ok(await esperar(() => !vivo(pid.app) && !vivo(pid.filho)), 'sem poupar, sai tudo');
  } finally { for (const x of [time.pid, ...Object.values(pid)]) try { process.kill(x, 'SIGKILL'); } catch { /* já saiu */ } }
});
