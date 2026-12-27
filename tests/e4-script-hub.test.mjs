// B3: com a marca do orquestrador, rodar o hub instalado (e a árvore do plugin) não pode ser negado pela regra de script.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const GUARD = join(RAIZ, 'plugin', 'hooks', 'guard-bash.mjs');
const HUB = join(RAIZ, 'plugin', 'hub', 'agy-hub.mjs').replace(/\\/g, '/');
const negou = (cmd, dir, env) => {
  const e = { ...process.env, AGY_SDLC_DENTRO_ESTUDIO: '1', ...env };
  if (!env.AGY_SDLC_ORQ) delete e.AGY_SDLC_ORQ;
  return /"permissionDecision":"deny"/.test(execFileSync(process.execPath, [GUARD], { input: JSON.stringify({ cwd: dir, tool_name: 'Bash', tool_input: { command: cmd } }), env: e, encoding: 'utf8', windowsHide: true, timeout: 15000 }));
};
const ORQ = { AGY_SDLC_ORQ: '1' };
const repo = () => { const d = mkdtempSync(join(tmpdir(), 'agy-hubscr-')); mkdirSync(join(d, '.agy-sdlc'), { recursive: true }); writeFileSync(join(d, '.agy-sdlc', 'team.json'), '{}'); return d; };

test('guard Bash com a marca: o hub instalado roda no fluxo normal; --confirmado do dono segue negado', () => {
  const d = repo();
  for (const sub of ['status', 'init x', 'stage x build', 'approve x', 'reject x --gaps "a"', 'retomar x', 'entregar x', 'parar x', 'ausente --status']) assert.equal(negou(`node "${HUB}" ${sub} --repo ${d.replace(/\\/g, '/')}`, d, ORQ), false, sub);
  assert.equal(negou(`node "${HUB}" entregar x --confirmado`, d, ORQ), true);
  assert.equal(negou(`node "${HUB}" retomar x --dono`, d, ORQ), true);
});

test('guard Bash com a marca: script próprio e cópia editada do hub fora da árvore do plugin seguem negados; hooks e tests do plugin passam', () => {
  const d = repo(); const tmp = mkdtempSync(join(tmpdir(), 'agy-hubcopia-'));
  writeFileSync(join(tmp, 'meu.mjs'), "delete process.env.AGY_SDLC_ORQ;\n");
  assert.equal(negou(`node "${join(tmp, 'meu.mjs').replace(/\\/g, '/')}"`, d, ORQ), true);
  mkdirSync(join(tmp, 'hub'), { recursive: true });
  cpSync(join(RAIZ, 'plugin', 'hub', 'agy-hub.mjs'), join(tmp, 'hub', 'agy-hub.mjs'));
  assert.equal(negou(`node "${join(tmp, 'hub', 'agy-hub.mjs').replace(/\\/g, '/')}" status`, d, ORQ), true, 'cópia fora da árvore do plugin');
  assert.equal(negou(`node "${RAIZ.replace(/\\/g, '/')}/plugin/hooks/dono.mjs"`, d, ORQ), false, 'plugin/hooks');
  assert.equal(negou(`node --test "${RAIZ.replace(/\\/g, '/')}/tests/e4-hub-dono.test.mjs"`, d, ORQ), false, 'tests/ do repo do agy-sdlc');
});
