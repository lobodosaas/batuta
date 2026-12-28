import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decidir } from '../plugin/hub/lib/policy.mjs';
import { comandoDeRedeLocal } from '../plugin/hub/lib/rede-local.mjs';
import { acpDe } from '../plugin/hub/lib/motores.mjs';
import { promptDev } from '../plugin/hub/lib/prompts.mjs';

const opts = [{ optionId: 'allow', kind: 'allow_once' }, { optionId: 'deny', kind: 'reject_once' }];
const ctx = { papel: 'dev', cwd: 'C:/proj/.agy-sdlc/wt/x/dev-1', leitura: ['C:/proj'], escrita: ['C:/proj/.agy-sdlc/wt/x/dev-1'], rede: ['127.0.0.1', 'localhost'], mcp: [] };
const req = (toolCall) => ({ toolCall, options: opts });
const cmd = (c, extra = {}) => decidir(req({ name: 'run_command', kind: 'execute', rawInput: { CommandLine: c } }), { ...ctx, ...extra });

test('policy: rede local permite URL da allowlist; nega host remoto e saída/envio de arquivos', () => {
  assert.deepEqual(comandoDeRedeLocal('curl http://127.0.0.1:3000/health', { rede: ctx.rede, cwd: ctx.cwd }), { ok: true });
  assert.equal(cmd('curl http://127.0.0.1:3000/health').regra, 'rede-local');
  assert.equal(cmd('curl https://exemplo.com').decisao, 'negar');
  assert.equal(cmd('curl -o C:/fora/x http://127.0.0.1:3000').decisao, 'negar');
  assert.equal(cmd('curl -o /tmp/fora http://127.0.0.1:3000').decisao, 'negar');
  assert.equal(cmd('curl --output C:/fora/x http://127.0.0.1:3000').decisao, 'negar');
  assert.equal(cmd('curl --output-document C:/fora/x http://127.0.0.1:3000').decisao, 'negar');
  assert.equal(cmd('wget --output-document C:/fora/x http://127.0.0.1:3000').decisao, 'negar');
  assert.equal(cmd('curl -o $DESTINO http://127.0.0.1:3000').decisao, 'negar');
  assert.equal(cmd('curl -o %DESTINO% http://127.0.0.1:3000').decisao, 'negar');
  assert.equal(cmd('curl -o ~/fora http://127.0.0.1:3000').decisao, 'negar');
  assert.equal(cmd('curl http://127.0.0.1:3000 > C:/fora/x').decisao, 'negar');
  assert.equal(cmd('curl http://127.0.0.1:3000 > /tmp/fora').decisao, 'negar');
  assert.equal(cmd('curl http://127.0.0.1:3000 -d @segredo.txt').decisao, 'negar');
  assert.equal(cmd('curl -F arquivo=@segredo.txt http://127.0.0.1:3000').decisao, 'negar');
  assert.equal(cmd('curl http://127.0.0.1:3000; rm x').decisao, 'negar');
  assert.equal(cmd('curl http://127.0.0.1:3000; git push').decisao, 'negar');
  assert.equal(cmd('curl --output=saida.txt http://127.0.0.1:3000').regra, 'rede-local');
  assert.equal(cmd('rm x').decisao, 'negar');
});

test('policy: remover_arquivos fica no canal e docker compose exige ctx.docker', () => {
  const canal = decidir(req({ title: 'MCP Tool remover_arquivos' }), ctx);
  assert.equal(canal.decisao, 'permitir');
  assert.equal(canal.regra, 'canal-batuta');
  assert.equal(decidir(req({ name: 'delete_file', kind: 'delete' }), ctx).decisao, 'negar');
  assert.equal(cmd('docker compose up').regra, 'docker-desligado');
  assert.equal(cmd('docker compose up', { docker: true }).decisao, 'permitir');
  assert.equal(cmd('docker-compose up', { docker: true }).decisao, 'permitir');
});

test('policy: criação de link é negada para qualquer papel', () => {
  const comandos = ['mklink link alvo', 'ln -s alvo link', 'ln --symbolic alvo link',
    'New-Item -ItemType SymbolicLink -Path link -Target alvo', 'New-Item -ItemType Junction -Path link -Target alvo',
    'New-Item -ItemType HardLink -Path link -Target alvo', 'cmd /c mklink link alvo'];
  for (const papel of ['dev', 'reviewer', 'batedor', 'tester']) {
    for (const c of comandos) assert.equal(cmd(c, { papel }).regra, 'criar-link-proibido', `${papel}: ${c}`);
  }
});

test('ACP: todos motores recebem CI e instalação não interativa', () => {
  for (const motor of ['agy', 'opencode']) {
    const { env } = acpDe(motor, 'sdlc-dev');
    assert.equal(env.CI, 'true');
    assert.equal(env.npm_config_yes, 'true');
  }
});

test('worker TUI envia env aprovado e Estúdio filtra para as duas chaves', async () => {
  const { createServer } = await import('node:http');
  const { rodarAgenteTui } = await import('../plugin/hub/lib/worker-tui.mjs');
  const { envPty } = await import('../plugin/estudio/server.mjs');
  const server = readFileSync(new URL('../plugin/estudio/server.mjs', import.meta.url), 'utf8');
  const raiz = mkdtempSync(join(tmpdir(), 'agy-permissao-tui-'));
  const home = join(raiz, 'home');
  const cwd = join(raiz, 'worktree');
  const runDir = join(raiz, 'run');
  mkdirSync(join(home, '.gemini', 'antigravity-cli'), { recursive: true });
  mkdirSync(cwd, { recursive: true });
  mkdirSync(runDir, { recursive: true });
  writeFileSync(join(home, '.gemini', 'antigravity-cli', 'settings.json'), JSON.stringify({ trustedWorkspaces: [cwd] }));
  let pedido;
  const srv = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      if (req.url === '/api/pty') {
        pedido = JSON.parse(body);
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ erro: 'teste do pedido capturado' }));
      } else { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); }
    });
  });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const envAntes = Object.fromEntries(['USERPROFILE', 'HOME'].map((k) => [k, process.env[k]]));
  process.env.USERPROFILE = home;
  process.env.HOME = home;
  try {
    const r = await rodarAgenteTui({ papel: 'dev', nome: 'dev-1', cwd, runDir, prompt: 'tarefa', ptyId: 'permissao-tui', canal: false }, { base: `http://127.0.0.1:${srv.address().port}`, token: 'token' });
    assert.equal(r.ok, false);
    assert.deepEqual(pedido.env, { CI: 'true', npm_config_yes: 'true' });
  } finally {
    srv.close();
    for (const [k, v] of Object.entries(envAntes)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
  assert.match(server, /envPty\(b\.env\)/);
  assert.match(server, /const permitidas = \['CI', 'npm_config_yes'\]/);
  const ptyEnv = envPty({ CI: 'true', npm_config_yes: 'true', AGY_SDLC_ENV_TESTE: 'descartar' });
  assert.equal(ptyEnv.CI, 'true');
  assert.equal(ptyEnv.npm_config_yes, 'true');
  assert.equal(ptyEnv.AGY_SDLC_ENV_TESTE, undefined);
});

test('git log --format não é o comando format do Windows; formatar disco continua negado', () => {
  for (const c of ["git log --format='%h %s' --name-status dev..HEAD", 'node --test; git log --stat --format="== %h" dev..HEAD', 'npx prettier --format json src', 'echo date format ok']) assert.equal(cmd(c).decisao, 'permitir', `${c} → ${cmd(c).regra}`);
  for (const c of ['format c:', 'format /q /fs:ntfs D:', 'cmd /c format C:', 'C:/Windows/System32/format.com E:', 'FORMAT "c:"', 'format /q', 'cd x && format %D%', 'cmd /c "format $U"', 'format \\\\?\\Volume{1}', 'Format-Volume -DriveLetter D', 'Clear-Disk -Number 1']) assert.equal(cmd(c).decisao, 'negar', c);
});

test('gravar no worktree por heredoc: ../ no conteúdo é dado e passa; no destino, a negação diz para usar a ferramenta de arquivo', () => {
  assert.equal(cmd("cd C:/proj/.agy-sdlc/wt/x/dev-1; cat > a.test.mjs <<'EOF'\nimport { x } from '../../src/x.mjs';\nEOF").decisao, 'permitir');
  const d = cmd("cd C:/proj/.agy-sdlc/wt/x/dev-1; cat > ../dev-2/a.test.mjs <<'EOF'\nx\nEOF");
  assert.equal(d.decisao, 'negar');
  assert.match(d.motivo, /ferramenta de escrita de arquivo/);
  const plano = cmd('cd C:/proj/.agy-sdlc/wt/x/dev-1; cat > ../../../../docs/planos/x/plano.html');
  assert.equal(plano.decisao, 'negar');
  assert.equal(plano.motivo, undefined, 'mexer no plano continua com o texto da regra');
});

test('promptDev instrui ferramenta de remoção e comandos em primeiro plano', () => {
  const texto = promptDev({ slug: 'x', n: 1, tentativa: 1, wt: '/wt', spec: '/spec', tarefa: 'implemente', gaps: [] });
  assert.match(texto, /remover_arquivos/);
  assert.match(texto, /primeiro plano/);
  assert.doesNotMatch(texto, /Não apague arquivos/);
  assert.match(texto, /Não rode git \(o hub faz commit e merge\)\./);
});
