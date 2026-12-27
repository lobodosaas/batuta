import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { nasceuNoEstudio } from '../plugin/hooks/comum.mjs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOOKS = join(dirname(fileURLToPath(import.meta.url)), '..', 'plugin', 'hooks');
const rodar = (hook, entrada, env = {}) => execFileSync(process.execPath, [join(HOOKS, hook)], { windowsHide: true, input: JSON.stringify(entrada), encoding: 'utf8', env: { ...process.env, AGY_SDLC_DENTRO_ESTUDIO: '1', ...env } });
const negou = (saida) => /"permissionDecision":"deny"/.test(saida);

function projeto(estado) {
  const dir = mkdtempSync(join(tmpdir(), 'agy-hook-'));
  mkdirSync(join(dir, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(dir, '.agy-sdlc', 'team.json'), '{}');
  mkdirSync(join(dir, 'specs', 'x'), { recursive: true });
  if (estado) writeFileSync(join(dir, 'specs', 'x', 'pipeline.json'), JSON.stringify({ estado }));
  return dir;
}

test('guard: com demanda ativa, só specs/ intent/ .agy-sdlc/ são editáveis', () => {
  const dir = projeto('rodando');
  const tenta = (f) => negou(rodar('guard-orquestrador.mjs', { cwd: dir, tool_input: { file_path: f } }));
  assert.equal(tenta('src/app.js'), true);
  assert.equal(tenta(join(dir, 'index.html')), true);
  assert.equal(tenta('specs/x/SPEC.md'), false);
  assert.equal(tenta('specs/x/aprovacao.md'), false);
  assert.equal(tenta('intent/x.md'), false);
  assert.equal(negou(rodar('guard-orquestrador.mjs', { cwd: dir, tool_name: 'Edit', tool_input: { file_path: '.agy-sdlc/team.json', old_string: '{}', new_string: '{"verify":{"cmd":"npm test"}}' } })), false, 'verify continua do orquestrador');
});

test('guard: sempre barra wt/ dos agy e pipeline.json; sem demanda ativa libera código', () => {
  const dir = projeto('concluido');
  const tenta = (f) => negou(rodar('guard-orquestrador.mjs', { cwd: dir, tool_input: { file_path: f } }));
  assert.equal(tenta('src/app.js'), false);
  assert.equal(tenta('.agy-sdlc/wt/x/dev-1/app.js'), true);
  assert.equal(tenta('specs/x/pipeline.json'), true);
});

test('guard: fora de projeto adotado não interfere', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-hook-livre-'));
  assert.equal(negou(rodar('guard-orquestrador.mjs', { cwd: dir, tool_input: { file_path: 'src/a.js' } })), false);
});

// O plugin é instalado para o usuário inteiro: numa conversa dele fora do Estúdio, no mesmo projeto, nada muda.
test('fora do Estúdio nenhum hook interfere; dentro, qualquer das duas marcas liga a trava', { skip: process.platform === 'linux' && nasceuNoEstudio() && 'suíte rodando dentro do Estúdio' }, () => {
  const dir = projeto('rodando');
  const push = { cwd: dir, tool_name: 'Bash', tool_input: { command: 'git push -u origin feat/x' } };
  const codigo = { cwd: dir, tool_name: 'Edit', tool_input: { file_path: 'src/app.js', old_string: 'a', new_string: 'b' } };
  const fora = { AGY_SDLC_DENTRO_ESTUDIO: '', AGY_SDLC_ORQ: '' };
  for (const [hook, ent] of [['guard-bash.mjs', push], ['guard-orquestrador.mjs', codigo]]) {
    assert.equal(rodar(hook, ent, fora), '', `${hook} fora do Estúdio`);
    assert.equal(negou(rodar(hook, ent, { ...fora, AGY_SDLC_DENTRO_ESTUDIO: '1' })), true, `${hook} no Estúdio`);
    assert.equal(negou(rodar(hook, ent, { ...fora, AGY_SDLC_ORQ: '1' })), true, `${hook} só com a marca do orquestrador`);
  }
  for (const hook of ['regras.mjs', 'pergunta-ausente.mjs', 'continuar-ausente.mjs']) assert.equal(rodar(hook, { cwd: dir }, fora), '', hook);
});

// Um script do orquestrador pode abrir o claude com o ambiente limpo sem que o texto do comando mostre: vale de quem ele nasceu.
test('Linux: filho com o ambiente limpo continua sob a trava', { skip: process.platform !== 'linux' }, () => {
  const dir = projeto('rodando');
  const hook = join(HOOKS, 'guard-bash.mjs');
  const entrada = JSON.stringify({ cwd: dir, tool_name: 'Bash', tool_input: { command: 'git push' } });
  // pai (com ou sem a marca) → intermediário de ambiente limpo → hook
  const neto = `require('child_process').execFileSync(process.execPath, [${JSON.stringify(hook)}], { input: ${JSON.stringify(entrada)}, env: { PATH: process.env.PATH }, stdio: ['pipe', 'inherit', 'inherit'] })`;
  const pai = `require('child_process').execFileSync(process.execPath, ['-e', ${JSON.stringify(neto)}], { env: { PATH: process.env.PATH }, stdio: 'inherit' })`;
  const abrir = (env) => execFileSync(process.execPath, ['-e', pai], { windowsHide: true, encoding: 'utf8', env: { PATH: process.env.PATH, ...env } });
  assert.equal(negou(abrir({ AGY_SDLC_ORQ: '1' })), true);
  // /proc de mentira: o cgroup pega quem se soltou do pai; processo do dono não é do Estúdio.
  const proc = mkdtempSync(join(tmpdir(), 'agy-proc-'));
  const por = (pid, cgroup, environ, ppid) => { mkdirSync(join(proc, String(pid))); writeFileSync(join(proc, String(pid), 'cgroup'), cgroup); writeFileSync(join(proc, String(pid), 'environ'), environ); writeFileSync(join(proc, String(pid), 'status'), `Name:\tx\nPPid:\t${ppid}\n`); };
  por(10, '0::/user.slice/app.slice/agy-projeto-loja.service\n', 'PATH=/bin\0', 1);
  por(20, '0::/user.slice/app.slice/konsole.scope\n', 'PATH=/bin\0X=AGY_SDLC_ORQ=1\0', 1);
  por(30, '0::/user.slice/app.slice/konsole.scope\n', 'PATH=/bin\0AGY_SDLC_ORQ=1\0', 20);
  por(31, '0::/user.slice/app.slice/konsole.scope\n', 'PATH=/bin\0', 30);
  assert.equal(nasceuNoEstudio({ pid: 10, proc }), true, 'unidade do Estúdio');
  assert.equal(nasceuNoEstudio({ pid: 20, proc }), false, 'terminal do dono');
  assert.equal(nasceuNoEstudio({ pid: 31, proc }), true, 'neto do orquestrador');
});

test('o orquestrador não abre outra sessão do Claude sem as marcas', () => {
  const dir = projeto(null);
  for (const command of ['env NODE_ENV=test npm test', 'echo env -i claude', 'grep -i env src/a.js', 'git commit -m "env -i"', 'env', 'exec node a.js', 'grep -rn at src', 'npm run batch', 'git log -- at', 'cat crontab', "bash -c 'npm run build'"]) {
    assert.equal(negou(rodar('guard-bash.mjs', { cwd: dir, tool_name: 'Bash', tool_input: { command } })), false, command);
  }
  for (const command of ['env -u AGY_SDLC_DENTRO_ESTUDIO -u AGY_SDLC_ORQ claude -p x', 'unset AGY_SDLC_ORQ; claude -p x', 'AGY_SDLC_DENTRO_ESTUDIO= AGY_SDLC_ORQ= claude -p x', 'env -i claude -p x', 'env -i PATH=$PATH HOME=$HOME claude -p x', '/usr/bin/env - claude -p x', 'env --ignore-environment claude', 'env -vi claude', 'env -C /tmp -i claude', 'env -S "-i claude"', 'env -u X -i claude', 'exec -c claude', 'cd /tmp && env -i claude', "bash -c 'env -i claude'", 'eval "env -i claude"', "sh -c 'cd /tmp; exec -c claude'", 'systemd-run --user claude -p x', 'echo claude | at now', 'crontab x', 'nohup systemd-run --user claude', 'sudo at now', "bash -c 'systemd-run --user claude'", 'eval "at now"']) {
    assert.equal(negou(rodar('guard-bash.mjs', { cwd: dir, tool_name: 'Bash', tool_input: { command } })), true, command);
  }
});

test('regras: injeta contexto só em projeto adotado', () => {
  const s = rodar('regras.mjs', { cwd: projeto(null) });
  assert.match(JSON.parse(s).hookSpecificOutput.additionalContext, /agy-sdlc/);
  assert.equal(rodar('regras.mjs', { cwd: mkdtempSync(join(tmpdir(), 'agy-livre-')) }), '');
});

test('A2: o orquestrador não apaga o rastro do D4 (team-origem.json e a rota /api/time do painel)', () => {
  for (const estado of ['rodando', 'concluido']) {
    const dir = projeto(estado);
    for (const tool_name of ['Write', 'Edit']) {
      const saida = rodar('guard-orquestrador.mjs', { cwd: dir, tool_name, tool_input: { file_path: '.agy-sdlc/team-origem.json', content: '{}', old_string: 'a', new_string: 'b' } });
      assert.equal(negou(saida), true, `${estado} ${tool_name}`);
    }
  }
  const dir = projeto('rodando');
  const tenta = (command) => negou(rodar('guard-bash.mjs', { cwd: dir, tool_name: 'Bash', tool_input: { command } }));
  for (const c of ['curl -s -X POST http://127.0.0.1:4710/api/time -d "{}"', 'Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:4700/api/time?t=x"', 'curl http://127.0.0.1:4710/api/time']) assert.equal(tenta(c), true, c);
  assert.equal(tenta('curl http://127.0.0.1:4710/api/timeline'), false, 'outra rota passa');
});

test('R1: comando que cita team-origem (sem citar a pasta) é negado; leitores passam', () => {
  const dir = projeto('rodando');
  const tenta = (command) => negou(rodar('guard-bash.mjs', { cwd: dir, tool_name: 'Bash', tool_input: { command } }));
  for (const c of [
    'find . -name team-origem.json -delete',
    'gci -r -fo team-origem.json | ri',
    `node -e "require('fs').rmSync('.agy'+'-sdlc/team-origem.json')"`,
    'Get-ChildItem -Recurse -Force -Filter team-origem.json | Remove-Item -Force',
    // Nome montado em pedaços: só o comando sem aspas e `+` o mostra.
    `python -c "import os; os.remove(os.path.join('.agy-sdlc','team'+'-origem.json'))"`,
    `python -c "import os,glob; [os.remove(f) for f in glob.glob('**/team'+'-origem.json', recursive=True)]"`,
  ]) assert.equal(tenta(c), true, c);
  for (const c of ['cat .agy-sdlc/team-origem.json', 'type .agy-sdlc\team-origem.json', 'Get-Content .agy-sdlc\team-origem.json']) assert.equal(tenta(c), false, c);
});

test('B-b: leitores do git e ConvertFrom-Json passam com o nome do team-origem; git que executa não', () => {
  const dir = projeto('rodando');
  const tenta = (command) => negou(rodar('guard-bash.mjs', { cwd: dir, tool_name: 'Bash', tool_input: { command } }));
  for (const c of ['git log -S team-origem', 'git grep team-origem', 'Get-Content .agy-sdlc\team-origem.json | ConvertFrom-Json', 'git grep -n "team-origem" -- plugin']) assert.equal(tenta(c), false, c);
  for (const c of ['git grep -O team-origem', 'git grep --open-files-in-pager=vim team-origem', 'git -c core.pager=sh log -S team-origem']) assert.equal(tenta(c), true, c);
});
