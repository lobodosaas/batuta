// Celular Android para quem roda em sandbox. A do Codex não enxerga o USB: o `adb` que ele abre lá dentro não acha aparelho nenhum. O servidor do adb
// aberto fora atende na rede local, que a sandbox alcança. Em projeto Android com o Codex, o Estúdio mantém esse servidor aberto.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { connect } from 'node:net';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { capacidade } from '../hub/lib/capacidades.mjs';
import { lerJsonc } from '../hub/lib/detectar.mjs';

/** O projeto gera app Android? Pasta nativa, Expo, React Native, Capacitor ou Flutter. */
export function projetoAndroid(repo) {
  if (['build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts'].some((f) => existsSync(join(repo, 'android', f)) || (existsSync(join(repo, f)) && existsSync(join(repo, 'app', 'src', 'main', 'AndroidManifest.xml'))))) return true;
  if (existsSync(join(repo, 'pubspec.yaml')) && existsSync(join(repo, 'android'))) return true;
  const p = lerJsonc(join(repo, 'package.json'));
  const deps = { ...(p?.dependencies || {}), ...(p?.devDependencies || {}) };
  return ['expo', 'react-native', '@capacitor/android'].some((d) => Object.hasOwn(deps, d));
}

/** O executável do adb: AGY_SDLC_ADB_BIN (testes), o PATH ou o SDK do Android. null: não instalado. */
export function acharAdb(env = process.env, casa = homedir()) {
  if (env.AGY_SDLC_ADB_BIN) return env.AGY_SDLC_ADB_BIN;
  const nome = process.platform === 'win32' ? 'adb.exe' : 'adb';
  const sdks = [env.ANDROID_HOME, env.ANDROID_SDK_ROOT, join(casa, 'Android', 'Sdk'), join(casa, 'Library', 'Android', 'sdk'), env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Android', 'Sdk')].filter(Boolean).map((d) => join(d, 'platform-tools'));
  return [...String(env.PATH || '').split(delimiter).filter(Boolean), ...sdks].map((d) => join(d, nome)).find((f) => existsSync(f)) || null;
}

const atende = (porta) => new Promise((ok) => {
  const s = connect({ host: '127.0.0.1', port: porta });
  const fim = (v) => { s.destroy(); ok(v); };
  s.setTimeout(1500, () => fim(false)); s.once('connect', () => fim(true)); s.once('error', () => fim(false));
});

/**
 * Abre o servidor do adb se algum dos `motores` roda em sandbox, o projeto é Android e ninguém atende na porta. Nunca derruba um servidor que já existe.
 * → 'aberto' | 'no-ar' | 'sem-adb' | 'nao-precisa'
 */
export async function garantirAdb(repo, motores, { env = process.env, casa } = {}) {
  if (!motores.some((m) => capacidade(m, 'sandbox_so')) || !projetoAndroid(repo)) return 'nao-precisa';
  if (await atende(Number(env.ANDROID_ADB_SERVER_PORT) || 5037)) return 'no-ar';
  const adb = acharAdb(env, casa);
  if (!adb) return 'sem-adb';
  await new Promise((ok) => {
    const p = spawn(adb, ['start-server'], { stdio: 'ignore', windowsHide: true, env });
    const prazo = setTimeout(ok, 15000); prazo.unref();
    p.once('error', ok); p.once('exit', () => { clearTimeout(prazo); ok(); });
  });
  return 'aberto';
}
