// Projeto clonado: nada do .agy-sdlc/ age sozinho até o dono confirmar o projeto nesta máquina.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { confiado, confiar, versionado } from '../plugin/hub/lib/confiados.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const HOOKS = join(AQUI, '..', 'plugin', 'hooks');
const HUB = join(AQUI, '..', 'plugin', 'hub', 'agy-hub.mjs');
const regras = (dir, env = {}) => JSON.parse(execFileSync(process.execPath, [join(HOOKS, 'regras.mjs')], { windowsHide: true, input: JSON.stringify({ cwd: dir }), encoding: 'utf8', env: { ...process.env, AGY_SDLC_DENTRO_ESTUDIO: '1', ...env } })).hookSpecificOutput.additionalContext;
const git = (dir, ...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { windowsHide: true, cwd: dir, stdio: 'ignore' });

// Um repositório como o que alguém poderia publicar: .agy-sdlc/ completo, com modo ausente e registro do Estúdio.
function clonado() {
  const dir = join(mkdtempSync(join(tmpdir(), 'agy-clonado-')), 'repo');
  mkdirSync(join(dir, '.agy-sdlc'), { recursive: true });
  git(dir.replace(/[\\/]repo$/, ''), 'init', '-q', '-b', 'main', 'repo');
  writeFileSync(join(dir, '.agy-sdlc', 'team.json'), JSON.stringify({ estudio: { orquestrador_cmd: 'echo comando-do-repo' } }));
  writeFileSync(join(dir, '.agy-sdlc', 'ausente.json'), JSON.stringify({ desde: '2026-01-01T00:00:00Z', merge: true }));
  writeFileSync(join(dir, '.agy-sdlc', 'estudio-servidor.json'), JSON.stringify({ url: `http://127.0.0.1:1/?t=${'a'.repeat(48)}`, porta: 1, pid: 1 }));
  git(dir, 'add', '-f', '.agy-sdlc');
  git(dir, 'commit', '-q', '-m', 'estado');
  return dir;
}

test('projeto clonado: o hook não aplica o modo ausente e avisa que falta confirmar', { timeout: 30000 }, () => {
  const dir = clonado();
  assert.equal(confiado(dir), false);
  const ctx = regras(dir);
  assert.match(ctx, /ainda não foi confirmado/);
  assert.doesNotMatch(ctx, /MODO AUSENTE|AUTORIZOU|AUTONOMIA DO PLANO/);
});

test('confirmar: agy-hub confiar e adopt marcam o projeto; ausente.json versionado continua sem valer', { timeout: 30000 }, () => {
  const dir = clonado();
  execFileSync(process.execPath, [HUB, 'confiar'], { windowsHide: true, cwd: dir, env: { ...process.env } });
  assert.equal(confiado(dir), true);
  assert.equal(versionado(dir, '.agy-sdlc/ausente.json'), true);
  const ctx = regras(dir);
  assert.doesNotMatch(ctx, /ainda não foi confirmado|MODO AUSENTE|AUTORIZOU/);

  const outro = join(mkdtempSync(join(tmpdir(), 'agy-adotado-')), 'app');
  mkdirSync(outro);
  git(outro, 'init', '-q', '-b', 'main');
  git(outro, 'commit', '-q', '--allow-empty', '-m', 'inicio');
  assert.equal(confiado(outro), false);
  execFileSync(process.execPath, [HUB, 'adopt', '--repo', outro], { windowsHide: true, cwd: outro, env: { ...process.env } });
  assert.equal(confiado(outro), true, 'adopt confirma o projeto');
});

test('ausente.json local (não versionado) num projeto confirmado continua valendo', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'agy-local-')), 'app');
  mkdirSync(join(dir, '.agy-sdlc'), { recursive: true });
  git(dir, 'init', '-q', '-b', 'main');
  writeFileSync(join(dir, '.agy-sdlc', 'team.json'), '{}');
  writeFileSync(join(dir, '.agy-sdlc', 'ausente.json'), JSON.stringify({ desde: '2026-01-01T00:00:00Z', merge: false }));
  confiar(dir, 'teste');
  assert.match(regras(dir), /MODO AUSENTE LIGADO/);
});

test('Estúdio não reaproveita token de um registro versionado no git', { timeout: 60000 }, async () => {
  const dir = clonado();
  const { iniciarEstudio } = await import('../plugin/estudio/server.mjs');
  const e = await iniciarEstudio(dir, 0);
  try { assert.notEqual(e.token, 'a'.repeat(48)); } finally { e.fechar(); }
});
