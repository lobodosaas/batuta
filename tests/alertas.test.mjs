import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listarAlertas, textoAlerta } from '../plugin/hub/lib/alertas.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const HUB = join(AQUI, '..', 'plugin', 'hub', 'agy-hub.mjs');
const FAKE = join(AQUI, 'fake-agy.mjs');
process.env.AGY_SDLC_AGY_BIN ||= `${process.execPath}|${FAKE}`; // Estúdio neste processo: nunca o agy real

function projeto(cenario) {
  const repo = mkdtempSync(join(tmpdir(), 'agy-alerta-'));
  const g = (...a) => execFileSync('git', a, { windowsHide: true, cwd: repo, stdio: 'ignore' });
  g('init', '-q', '-b', 'main');
  writeFileSync(join(repo, '.gitignore'), '.agy-sdlc/\nspecs/*/runs/\nspecs/*/.lock\ncenario.json\nfake-estado.json\n');
  g('add', '.'); g('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init');
  g('branch', 'dev');
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ pr_base: 'dev', execucao: 'acp', verify: { cmd: '' }, run: { cmd: 'node -e "require(\'http\').createServer((q,s)=>s.end(\'ok\')).listen({port})"', health: 'http://127.0.0.1:{port}/', port: 18769, timeout_s: 20 } }));
  mkdirSync(join(repo, 'specs', 'x', 'tarefas'), { recursive: true });
  writeFileSync(join(repo, 'specs', 'x', 'SPEC.md'), '# SPEC\n');
  writeFileSync(join(repo, 'specs', 'x', 'tarefas', 'dev-1.md'), '# dev-1\n');
  writeFileSync(join(repo, 'specs', 'x', 'tarefas', 'dev-2.md'), '# dev-2\n');
  writeFileSync(join(repo, 'cenario.json'), JSON.stringify(cenario));
  const env = { ...process.env, AGY_SDLC_AGY_BIN: `${process.execPath}|${FAKE}`, FAKE_AGY_CENARIO: join(repo, 'cenario.json'), FAKE_AGY_ESTADO: join(repo, 'fake-estado.json'), AGY_SDLC_ESTUDIO_AUTO: '0' };
  const hub = (...a) => { try { return JSON.parse(execFileSync(process.execPath, [HUB, ...a], { windowsHide: true, cwd: repo, env, encoding: 'utf8' }).trim().split('\n').pop()); } catch (e) { return JSON.parse(String(e.stdout).trim().split('\n').pop()); } };
  return { repo, hub, env };
}

test('alertas: dev bloqueado vira alerta com a ação; controle mostra o agente', { timeout: 120000 }, () => {
  const { repo, hub } = projeto({ bloquear_dev2_vezes: 1 });
  hub('init', 'x');
  hub('stage', 'x');
  const lista = listarAlertas(repo, { slug: 'x' });
  const a = lista.find((x) => x.codigo === 'bloqueado');
  assert.ok(a, `alerta de bloqueio: ${JSON.stringify(lista)}`);
  assert.equal(a.agente, 'dev-2');
  assert.match(a.detalhe, /contradiz/);
  assert.match(textoAlerta(a), /controle x dev-2 tela/);
  const ev = readFileSync(join(repo, 'specs', 'x', 'runs', 'build-1', 'dev-2', 'eventos.jsonl'), 'utf8');
  assert.match(ev, /"tipo":"alerta","codigo":"bloqueado"/);
  assert.equal(hub('alertas', 'x').total >= 1, true);
  const c = hub('controle', 'x', 'dev-2', 'tela');
  assert.equal(c.ok, true, JSON.stringify(c));
  assert.equal(c.ativo, false);
  assert.ok(c.eventos.some((l) => /alerta/.test(l)));
  const m = hub('controle', 'x', 'dev-2', 'mensagem', '--texto', 'oi');
  assert.equal(m.ok, false, 'sessão encerrada não recebe mensagem');
});

test('controle: com uma pergunta aberta no terminal do agy, a mensagem diz que fica esperando; a troca não', { timeout: 60000 }, () => {
  const { repo, hub } = projeto({});
  const dir = join(repo, 'specs', 'x', 'runs', 'e2e-1', 'tester');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'sessao.json'), JSON.stringify({ papel: 'tester', modo: 'tui', fim: null }));
  const log = 'x common.go:169] Launching CLI mode\nx tool_confirmation_manager.go:300] Surfacing tool confirmation: "McpTool" at step 12\n';
  writeFileSync(join(dir, 'agy-tui.log'), log);
  assert.match(hub('controle', 'x', 'tester', 'mensagem', '--texto', '2').espera, /pergunta aberta/);
  assert.equal(hub('controle', 'x', 'tester', 'trocar', '--motor', 'opencode').espera, undefined);
  writeFileSync(join(dir, 'agy-tui.log'), `${log}x input_loop.go:1493] Responding to tool confirmation: convID=1, stepIdx=12, approved=true\n`);
  assert.equal(hub('controle', 'x', 'tester', 'mensagem', '--texto', 'oi').espera, undefined);
});

test('parar: encerra o estágio em andamento e a demanda fica pronta para retomar', { timeout: 120000 }, async () => {
  const { repo, hub, env } = projeto({ demora_dev_ms: 60000 });
  hub('init', 'x');
  const proc = spawn(process.execPath, [HUB, 'stage', 'x'], { windowsHide: true, cwd: repo, env, stdio: 'ignore' });
  const lock = join(repo, 'specs', 'x', '.lock');
  for (let i = 0; i < 100 && !existsSync(lock); i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(existsSync(lock), 'estágio rodando');
  const p = hub('parar', 'x', '--motivo', 'teste');
  assert.equal(p.ok, true, JSON.stringify(p));
  assert.equal(p.estado, 'bloqueado');
  await new Promise((r) => { proc.on('exit', r); setTimeout(r, 5000); });
  assert.ok(!existsSync(lock), 'trava removida');
  const r = hub('retomar', 'x', '--motivo', 'corrigido');
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.estado, 'rodando');
});

test('parar: demanda em aguardando_infra vira bloqueado e a retomada de infra não a religa', { timeout: 60000 }, async () => {
  const { repo, hub } = projeto({});
  hub('init', 'x');
  const arq = join(repo, 'specs', 'x', 'pipeline.json');
  const p0 = JSON.parse(readFileSync(arq, 'utf8'));
  p0.estado = 'aguardando_infra';
  p0.infra = { tipo: 'infra', motivo: 'motor fora', estagio: 'build', tentativas: 0, proxima: new Date(0).toISOString() };
  writeFileSync(arq, JSON.stringify(p0));
  const r = hub('parar', 'x', '--motivo', 'ordem do dono');
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.estado, 'bloqueado');
  const { retomarInfra } = await import('../plugin/hub/lib/retomar-infra.mjs');
  const chamadas = [];
  const res = await retomarInfra(repo, 'x', { agora: Date.now(), stage: (...a) => chamadas.push(a) });
  assert.deepEqual(res.retomadas, []);
  assert.equal(chamadas.length, 0);
  assert.equal(JSON.parse(readFileSync(arq, 'utf8')).estado, 'bloqueado');
});

test('Estúdio: recebe o alerta e mostra na tela (SSE)', { timeout: 60000 }, async () => {
  const { repo, hub } = projeto({});
  hub('init', 'x');
  const { iniciarEstudio } = await import('../plugin/estudio/server.mjs');
  const e = await iniciarEstudio(repo, 0);
  try {
    const base = `http://127.0.0.1:${e.porta}`;
    const H = { 'x-estudio-token': e.token, 'content-type': 'application/json' };
    assert.equal((await fetch(`${base}/api/orq/alerta`, { method: 'POST', headers: H, body: JSON.stringify({ slug: 'x', agente: '../x', codigo: 'bloqueado' }) })).status, 400, 'agente inválido recusado');
    assert.equal((await fetch(`${base}/api/orq/alerta`, { method: 'POST', body: '{}' })).status, 403, 'sem token recusado');
    const ok = await fetch(`${base}/api/orq/alerta`, { method: 'POST', headers: H, body: JSON.stringify({ slug: 'x', run: 'build-1', agente: 'dev-2', codigo: 'sandbox', nivel: 'atencao', detalhe: 'EPERM ao gravar', acao: 'corrija' }) });
    assert.equal(ok.status, 200);
    const ctl = new AbortController();
    const r = await fetch(`${base}/api/sse?t=${e.token}&slug=x`, { signal: ctl.signal });
    const leitor = r.body.getReader();
    const { value } = await leitor.read();
    ctl.abort();
    const msg = JSON.parse(new TextDecoder().decode(value).replace(/^data: /, '').trim());
    assert.ok(msg.alertas.some((a) => a.codigo === 'sandbox' && a.agente === 'dev-2'));
  } finally { e.fechar(); }
});
