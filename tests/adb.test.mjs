// Celular Android com o Codex: a sandbox dele não vê o USB. O Estúdio mantém o servidor do adb aberto fora dela.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { acharAdb, garantirAdb, projetoAndroid } from '../plugin/estudio/adb.mjs';
import { prepararHomeCodexOrq } from '../plugin/estudio/orq-comando.mjs';

const temp = (p) => mkdtempSync(join(tmpdir(), `agy-adb-${p}-`));
const projeto = (arquivos) => { const d = temp('repo'); for (const [a, t] of Object.entries(arquivos)) { mkdirSync(join(d, a, '..'), { recursive: true }); writeFileSync(join(d, a), t); } return d; };
const EXPO = { 'package.json': '{ "dependencies": { "expo": "1", } }' };
const portaLivre = () => new Promise((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

test('projetoAndroid: Expo, React Native, Capacitor, Flutter e nativo; web e pasta vazia não', () => {
  for (const a of [EXPO, { 'package.json': '{"devDependencies":{"react-native":"1"}}' }, { 'package.json': '{"dependencies":{"@capacitor/android":"1"}}' }, { 'android/build.gradle': '' }, { 'pubspec.yaml': '', 'android/x': '' }, { 'settings.gradle.kts': '', 'app/src/main/AndroidManifest.xml': '' }]) assert.equal(projetoAndroid(projeto(a)), true, JSON.stringify(a));
  for (const a of [{}, { 'package.json': '{"dependencies":{"react":"1"}}' }, { 'package.json': '{quebrado' }, { 'build.gradle': '' }, { 'pubspec.yaml': '' }]) assert.equal(projetoAndroid(projeto(a)), false, JSON.stringify(a));
});

test('acharAdb: PATH primeiro, depois o SDK', () => {
  const nome = process.platform === 'win32' ? 'adb.exe' : 'adb'; const a = temp('path'); const casa = temp('casa');
  assert.equal(acharAdb({ PATH: a }, casa), null);
  mkdirSync(join(casa, 'Android', 'Sdk', 'platform-tools'), { recursive: true }); writeFileSync(join(casa, 'Android', 'Sdk', 'platform-tools', nome), '');
  assert.equal(acharAdb({ PATH: a }, casa), join(casa, 'Android', 'Sdk', 'platform-tools', nome));
  writeFileSync(join(a, nome), ''); assert.equal(acharAdb({ PATH: a }, casa), join(a, nome));
});

test('garantirAdb: abre só para quem roda em sandbox, em projeto Android e sem servidor no ar', { skip: process.platform === 'win32' && 'adb de mentira é script de shell' }, async () => {
  const d = temp('bin'); const chamado = join(d, 'chamado'); const bin = join(d, 'adb'); writeFileSync(bin, `#!/bin/sh\necho "$@" >> "${chamado}"\n`); chmodSync(bin, 0o755);
  const env = { PATH: process.env.PATH, AGY_SDLC_ADB_BIN: bin, ANDROID_ADB_SERVER_PORT: String(await portaLivre()) }; const expo = projeto(EXPO);
  assert.equal(await garantirAdb(expo, ['claude', 'opencode', 'agy'], { env }), 'nao-precisa', 'sem sandbox o adb do próprio agente vê o USB');
  assert.equal(await garantirAdb(projeto({}), ['codex'], { env }), 'nao-precisa');
  assert.equal(existsSync(chamado), false);
  assert.equal(await garantirAdb(expo, ['claude', 'codex'], { env }), 'aberto'); assert.equal(readFileSync(chamado, 'utf8'), 'start-server\n');
  const srv = createServer(); await new Promise((ok) => srv.listen(Number(env.ANDROID_ADB_SERVER_PORT), '127.0.0.1', ok));
  try { assert.equal(await garantirAdb(expo, ['codex'], { env }), 'no-ar'); assert.equal(readFileSync(chamado, 'utf8'), 'start-server\n', 'servidor que já existe não é tocado'); } finally { srv.close(); }
  assert.equal(await garantirAdb(expo, ['codex'], { env: { PATH: d + '-vazio', ANDROID_ADB_SERVER_PORT: env.ANDROID_ADB_SERVER_PORT }, casa: temp('nada') }), 'sem-adb');
  assert.equal(await garantirAdb(expo, ['codex'], { env: { ...env, AGY_SDLC_ADB_BIN: join(d, 'nao-existe') } }), 'aberto', 'adb que não abre não derruba o Estúdio');
});

test('o orquestrador Codex sabe do celular só em projeto Android', () => {
  const texto = (repo) => readFileSync(join(prepararHomeCodexOrq({ repo, mcpArquivos: [] }), 'AGENTS.md'), 'utf8');
  assert.match(texto(projeto(EXPO)), /Celular Android: esta sandbox não vê o USB[\s\S]*Não rode `adb kill-server`/); assert.doesNotMatch(texto(projeto({})), /Celular Android/);
});
