// D-36, camada 2 do hook: o orquestrador não escreve nem roda script que mexe na marca AGY_SDLC_ORQ, no hub ou nas libs
// do hub (defesa em profundidade, não sandbox). Vale na sessão dele (marca no ambiente) ou com demanda rodando.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOOKS = join(dirname(fileURLToPath(import.meta.url)), '..', 'plugin', 'hooks');
const rodar = (hook, entrada, env = {}) => {
  const e = { ...process.env, AGY_SDLC_DENTRO_ESTUDIO: '1', ...env };
  if (env.AGY_SDLC_ORQ === undefined) delete e.AGY_SDLC_ORQ;
  return execFileSync(process.execPath, [join(HOOKS, hook)], { windowsHide: true, input: JSON.stringify(entrada), encoding: 'utf8', env: e, timeout: 15000 });
};
const negou = (saida) => /"permissionDecision":"deny"/.test(saida);
const ORQ = { AGY_SDLC_ORQ: '1' };

function projeto() {
  const dir = mkdtempSync(join(tmpdir(), 'agy-scr-'));
  mkdirSync(join(dir, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(dir, '.agy-sdlc', 'team.json'), '{}');
  return dir;
}
const fora = () => mkdtempSync(join(tmpdir(), 'agy-scr-fora-'));

const PERIGOSOS = [
  "delete process.env.AGY_SDLC_ORQ;\nimport('C:/p/plugin/hub/lib/retomar.mjs');", "import { retomarFreios } from '../hub/lib/freios.mjs';", "import { exigirDono } from './dono-sessao.mjs';",
  "execSync('node agy-hub.mjs entregar x --confirmado')", "spawn('agy-hub', ['retomar'], { env: { ...process.env, AGY_SDLC_ORQ: '' } })", 'delete process.env.FOO', 'process.env = {}',
  "Remove-Item Env:AGY_SDLC_ORQ\nagy-hub retomar", "import os\ndel os.environ['AGY_SDLC_ORQ']", "unset AGY_SDLC_ORQ\nagy-hub retomar",
];
const COMUNS = ["console.log('oi');", 'import { x } from "./a.mjs";', 'echo ok', 'print(1)'];

test('guard Write/Edit: script com termo do dono é negado na sessão do orquestrador, dentro e fora do repo', () => {
  const dir = projeto(); const tmp = fora();
  for (const alvo of [join(tmp, 'x.mjs'), join(dir, 'scripts', 'y.mjs'), join(tmp, 'z.ps1'), join(tmp, 'w.py'), join(tmp, 'a.sh'), join(tmp, 'b.cjs'), join(tmp, 'c.ts'), join(tmp, 'd.cmd'), join(tmp, 'e.bat'), join(tmp, 'f.js')]) {
    for (const c of PERIGOSOS) assert.equal(negou(rodar('guard-orquestrador.mjs', { cwd: dir, tool_name: 'Write', tool_input: { file_path: alvo, content: c } }, ORQ)), true, `${alvo}: ${c}`);
  }
  assert.equal(negou(rodar('guard-orquestrador.mjs', { cwd: dir, tool_name: 'Edit', tool_input: { file_path: join(tmp, 'x.mjs'), old_string: 'a', new_string: "import('../hub/lib/freios.mjs')" } }, ORQ)), true, 'Edit');
  assert.equal(negou(rodar('guard-orquestrador.mjs', { cwd: dir, tool_name: 'MultiEdit', tool_input: { file_path: join(tmp, 'x.mjs'), edits: [{ old_string: 'a', new_string: 'agy-hub retomar' }] } }, ORQ)), true, 'MultiEdit');
});

test('guard Write/Edit: script comum passa; texto e markdown com o termo passam; sem a sessão do orquestrador nem demanda, passa', () => {
  const dir = projeto(); const tmp = fora();
  for (const c of COMUNS) assert.equal(negou(rodar('guard-orquestrador.mjs', { cwd: dir, tool_name: 'Write', tool_input: { file_path: join(tmp, 'ok.mjs'), content: c } }, ORQ)), false, c);
  assert.equal(negou(rodar('guard-orquestrador.mjs', { cwd: dir, tool_name: 'Write', tool_input: { file_path: join(tmp, 'nota.md'), content: 'o agy-hub e AGY_SDLC_ORQ' } }, ORQ)), false, 'markdown');
  assert.equal(negou(rodar('guard-orquestrador.mjs', { cwd: dir, tool_name: 'Write', tool_input: { file_path: join(dir, 'tests', 'a.test.mjs'), content: PERIGOSOS[0] } })), false, 'sem a marca e sem demanda: o dono ou o dev da própria ferramenta');
  mkdirSync(join(dir, 'specs', 'x'), { recursive: true });
  writeFileSync(join(dir, 'specs', 'x', 'pipeline.json'), JSON.stringify({ estado: 'rodando' }));
  assert.equal(negou(rodar('guard-orquestrador.mjs', { cwd: dir, tool_name: 'Write', tool_input: { file_path: join(tmp, 'x.mjs'), content: PERIGOSOS[0] } })), true, 'com demanda rodando, mesmo sem a marca');
});

test('guard Bash: node/python/pwsh <arquivo> que cita a marca ou o hub é negado; arquivo comum e inexistente passam', () => {
  const dir = projeto(); const tmp = fora();
  const arq = (nome, txt) => { const f = join(tmp, nome); writeFileSync(f, txt); return f.replace(/\\/g, '/'); };
  const mal = arq('mal.mjs', PERIGOSOS[0]); const malPy = arq('mal.py', PERIGOSOS[8]); const malPs = arq('mal.ps1', PERIGOSOS[7]); const bom = arq('bom.mjs', COMUNS[0]);
  const tenta = (command, env = ORQ) => negou(rodar('guard-bash.mjs', { cwd: dir, tool_name: 'Bash', tool_input: { command } }, env));
  for (const c of [`node ${mal}`, `node "${mal}" a b`, `python ${malPy}`, `python3 ${malPy}`, `pwsh -File ${malPs}`, `powershell -NoProfile -File ${malPs}`, `cd ${tmp.replace(/\\/g, '/')} && node mal.mjs`, `node --no-warnings ${mal}`]) assert.equal(tenta(c), true, c);
  for (const c of [`node ${bom}`, `node ${tmp.replace(/\\/g, '/')}/nao-existe.mjs`, 'node --test tests/x.test.mjs', 'npm test', 'git status']) assert.equal(tenta(c), false, c);
  assert.equal(tenta(`node ${mal}`, {}), false, 'fora da sessão do orquestrador e sem demanda, o hook de script não vale');
});

test('guard Bash: gravar script com termo do dono pelo shell (cat >, tee, Set-Content) é negado na sessão do orquestrador', () => {
  const dir = projeto();
  const tenta = (command) => negou(rodar('guard-bash.mjs', { cwd: dir, tool_name: 'Bash', tool_input: { command } }, ORQ));
  for (const c of ["cat > /tmp/x.mjs <<'EOF'\nimport('./hub/lib/retomar.mjs')\nEOF", "echo \"delete process.env.AGY_SDLC_ORQ\" > x.js", "echo 'agy-hub retomar' | tee run.sh", "Set-Content -Path x.ps1 -Value 'agy-hub retomar'"]) assert.equal(tenta(c), true, c);
  for (const c of ["echo 'oi' > x.js", 'git commit -m "feat: cita hub/lib e AGY_SDLC_ORQ"', "echo 'AGY_SDLC_ORQ' > nota.md"]) assert.equal(tenta(c), false, c);
});
