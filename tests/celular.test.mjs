// Celular Android para o time inteiro, em qualquer IA: servidor do adb fora das sandboxes, acesso total ao aparelho e build do APK.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { acharAdb, garantirAdb, lerAparelhos, pastasDeBuild, projetoAndroid, semCelular, textoDoCelular } from '../plugin/hub/lib/celular.mjs';
import { eEvidenciaDeExecucao } from '../plugin/hub/lib/evidencia-e2e.mjs';
import { prepararHarness } from '../plugin/hub/lib/harness-tui.mjs';
import { prepararHomeAgyOrq } from '../plugin/hub/lib/orquestrador-agy.mjs';
import { decidirHook } from '../plugin/hub/lib/ponte-tui.mjs';
import { decidir } from '../plugin/hub/lib/policy.mjs';
import { instrucoesOpencodeOrq, prepararHomeCodexOrq } from '../plugin/estudio/orq-comando.mjs';
import { projetoHub } from './projeto-hub.mjs';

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

const SEM_WIN = { skip: process.platform === 'win32' && 'adb de mentira é script de shell' };
/** adb de mentira: anota as chamadas e lista um aparelho. */
function adbFalso() { const d = temp('bin'); const chamado = join(d, 'chamado'); const bin = join(d, 'adb'); writeFileSync(bin, `#!/bin/sh\necho "$@" >> "${chamado}"\n[ "$1" = devices ] && printf 'List of devices attached\\nABC123 device usb:1 model:moto_g84 transport_id:1\\n'\nexit 0\n`); chmodSync(bin, 0o755); return { bin, chamado }; }

test('garantirAdb: abre em projeto Android sem servidor no ar, seja qual for a IA', SEM_WIN, async () => {
  const { bin, chamado } = adbFalso(); const env = { PATH: process.env.PATH, AGY_SDLC_ADB_BIN: bin, ANDROID_ADB_SERVER_PORT: String(await portaLivre()) }; const expo = projeto(EXPO);
  assert.equal(await garantirAdb(projeto({}), { env }), 'nao-precisa'); assert.equal(existsSync(chamado), false);
  assert.equal(await garantirAdb(expo, { env }), 'aberto'); assert.equal(readFileSync(chamado, 'utf8'), 'start-server\n');
  const srv = createServer(); await new Promise((ok) => srv.listen(Number(env.ANDROID_ADB_SERVER_PORT), '127.0.0.1', ok));
  try { assert.equal(await garantirAdb(expo, { env }), 'no-ar'); assert.equal(readFileSync(chamado, 'utf8'), 'start-server\n', 'servidor que já existe não é tocado'); } finally { srv.close(); }
  assert.equal(await garantirAdb(expo, { env: { PATH: `${bin}-vazio`, ANDROID_ADB_SERVER_PORT: env.ANDROID_ADB_SERVER_PORT }, casa: temp('nada') }), 'sem-adb');
  assert.equal(await garantirAdb(expo, { env: { ...env, AGY_SDLC_ADB_BIN: `${bin}-nao-existe` } }), 'aberto', 'adb que não abre não derruba quem chamou');
});

test('lerAparelhos: pronto, sem autorização e lista vazia', () => {
  assert.deepEqual(lerAparelhos('List of devices attached\nA1  device usb:3-1 product:x model:moto_g84_5G transport_id:1\nB2\tunauthorized usb:1\n\n'), [{ serial: 'A1', modelo: 'moto g84 5G', pronto: true }, { serial: 'B2', modelo: '', pronto: false }]);
  assert.deepEqual(lerAparelhos('List of devices attached\n\n'), []); assert.deepEqual(lerAparelhos(''), []);
});

const run = '/casa/app/specs/x/runs/e2e-1/tester';
const ctx = (papel) => ({ papel, cwd: '/casa/wt/integracao', leitura: ['/casa/app', '/casa/wt'], escrita: papel === 'dev' ? ['/casa/wt/integracao', run] : [run, `${run}/tmp`], mcp: [], rede: ['127.0.0.1'], runDir: run, qualidadePasta: 'tests/aceite' });
const ACESSO = ['adb devices -l', 'adb install -r a.apk', 'adb uninstall com.x', 'adb shell pm clear com.x', 'adb shell rm -rf /sdcard/Download/x.apk', 'adb shell "am force-stop com.x; rm /sdcard/a.png"', "adb -s ABC shell 'wm size 320x640; wm density 160'", `adb exec-out screencap -p > ${run}/tmp/a.png`, 'timeout 20 adb logcat -d | tail -50', '/opt/sdk/platform-tools/adb shell curl http://x', '"/opt/meu sdk/platform-tools/adb" shell rm /sdcard/a', 'for i in 1 2; do adb shell input swipe 1 2 3 4; done', 'S=ABC; adb -s "$S" shell rm /sdcard/a'];

test('acesso total ao aparelho para todo papel, em toda IA', () => {
  for (const papel of ['dev', 'tester', 'qualidade', 'reviewer', 'produto', 'arquiteto', 'document']) for (const command of ACESSO) {
    if (papel === 'reviewer' && command.includes('>')) continue; // o reviewer não grava por shell, com ou sem celular
    const d = decidirHook({ tool_name: 'Bash', tool_input: { command }, cwd: ctx(papel).cwd }, ctx(papel)); // Claude Code e Codex
    assert.equal(d.decisao, 'permitir', `${papel}: ${command} → ${d.regra}`);
    assert.equal(decidir({ toolCall: { kind: 'execute', name: 'bash', title: command, rawInput: { command } }, options: [] }, ctx(papel)).decisao, 'permitir', `acp ${papel}: ${command}`); // OpenCode e Antigravity
  }
  for (const c of ['adb devices -l', 'adb shell input tap 1 2', `adb exec-out screencap -p > ${run}/tmp/a.png`]) assert.equal(decidir({ toolCall: { kind: 'other', title: c }, options: [] }, ctx('tester')).decisao, 'permitir', `shell sem tipo: ${c}`);
  for (const c of ['npx expo prebuild --platform android --no-install', 'cd android && nice -n 19 ./gradlew assembleRelease --max-workers=4', 'npx expo run:android --variant release', 'flutter build apk']) for (const papel of ['dev', 'tester', 'qualidade']) assert.equal(decidirHook({ tool_name: 'Bash', tool_input: { command: c }, cwd: ctx(papel).cwd }, ctx(papel)).decisao, 'permitir', `${papel}: ${c}`);
});

test('o adb não serve de disfarce para o que roda nesta máquina', () => {
  for (const command of ['adb devices; rm -rf /casa/app', 'adb devices && git push', 'adb shell x | sh', 'adb shell "$(rm -rf /casa/app)"', 'adb shell `rm -rf /casa/app`', 'adb shell a\nrm -rf /casa/app', 'adb shell a & rm -rf /casa/app', 'rm -rf adb shell', 'echo adb; rm adb', 'adb shell a > /casa/app/src/x.js; rm x', 'xadb shell; rm x', "adb shell 'a' rm; rm x", 'adb shell <(curl http://x)', 'X=$(rm a) adb devices', 'adb shell "a" "$(git push)"']) {
    assert.equal(decidirHook({ tool_name: 'Bash', tool_input: { command }, cwd: ctx('dev').cwd }, ctx('dev')).decisao, 'negar', command);
  }
  assert.equal(semCelular('echo "rode adb shell rm x"', {}), 'echo "rode adb shell rm x"', 'citar o adb não é chamar');
  assert.equal(semCelular('$ANDROID_HOME/platform-tools/adb shell rm x', { ANDROID_HOME: tmpdir() }), 'adb devices');
});

test('Codex: a sandbox grava onde o Gradle precisa só em projeto Android, e isso não vira área de escrita do papel', () => {
  const monta = (cwd) => { const h = prepararHarness({ motor: 'codex', ptyId: 'd.build-1.dev-1', runDir: temp('run'), cwd, papel: 'dev', permissoes: { leitura: [cwd], escrita: [cwd], mcp: [] }, mcps: [], nome: 'dev-1', excluirTmp: true, plataforma: 'linux' }); return { args: h.args(false, null).join(' '), ctx: JSON.parse(readFileSync(h.arqPonte, 'utf8')).ctx }; };
  const a = monta(projeto(EXPO)); for (const p of pastasDeBuild()) assert.ok(a.args.includes(p), p);
  assert.ok(pastasDeBuild().some((p) => p.endsWith('.gradle'))); assert.doesNotMatch(a.args, /exclude_slash_tmp/, 'o Java grava em /tmp'); assert.equal(JSON.stringify(a.ctx.escrita).includes('.gradle'), false);
  const w = monta(projeto({ 'package.json': '{}' })); assert.doesNotMatch(w.args, /\.gradle/); assert.match(w.args, /exclude_slash_tmp/);
});

test('todo orquestrador sabe do celular em projeto Android; o sem terminal passa a tarefa ao time', () => {
  const expo = projeto(EXPO); const web = projeto({ 'package.json': '{}' });
  const codex = (repo) => readFileSync(join(prepararHomeCodexOrq({ repo, mcpArquivos: [] }), 'AGENTS.md'), 'utf8');
  assert.match(codex(expo), /## Celular Android e APK[\s\S]*acesso total[\s\S]*gradlew assembleRelease/); assert.doesNotMatch(codex(web), /Celular Android/);
  assert.match(instrucoesOpencodeOrq({ repo: expo }), /Celular Android: você não tem terminal, mas o testador e o dev têm acesso total/); assert.doesNotMatch(instrucoesOpencodeOrq({ repo: web }), /Celular Android/);
  const agy = (repo) => readFileSync(join(prepararHomeAgyOrq({ repo, token: 'x', homeReal: temp('casa') }).plugin, 'agents', 'sdlc-orquestrador.md'), 'utf8');
  assert.match(agy(expo), /Celular Android: você não tem terminal/); assert.doesNotMatch(agy(web), /Celular Android/);
  assert.equal(textoDoCelular({ repo: web, papel: 'dev' }), '');
  const t = textoDoCelular({ repo: expo, papel: 'tester', lista: [{ serial: 'A', modelo: 'moto', pronto: true }, { serial: 'B', modelo: '', pronto: true }], tmp: '/r/tmp', url: 'http://127.0.0.1:8765/' });
  assert.match(t, /moto \(A\), aparelho \(B\)/); assert.match(t, /adb -s A exec-out screencap -p > \/r\/tmp\/tela\.png/); assert.match(t, /reverse tcp:8765 tcp:8765/); assert.match(t, /O celular conta como interface/);
  assert.match(textoDoCelular({ repo: expo, papel: 'dev', lista: [] }), /Nenhum conectado agora/); assert.match(textoDoCelular({ repo: expo, papel: 'dev', lista: [{ serial: 'B', modelo: '', pronto: false }] }), /sem autorização: B/);
});

test('usar o aparelho conta como execução no e2e; só listar não', () => {
  const e = (alvo) => eEvidenciaDeExecucao({ tipo: 'permissao', ferramenta: 'Bash', alvo, decisao: 'permitir', regra: 'comando-liberado' });
  assert.equal(e('adb -s A shell input tap 1 2'), true); assert.equal(e('adb exec-out screencap -p > /t/a.png'), true); assert.equal(e('adb devices -l'), false);
});

for (const motor of ['agy', 'opencode']) test(`estágio de verdade (${motor}): o dev recebe o aparelho no pedido e o servidor do adb é aberto`, { ...SEM_WIN, timeout: 120000 }, async () => {
  const t = projetoHub({ time: { motores: { padrao: motor } } }); const { bin, chamado } = adbFalso();
  Object.assign(t.env, { AGY_SDLC_ADB_BIN: bin, ANDROID_ADB_SERVER_PORT: String(await portaLivre()), ...(motor === 'opencode' ? { AGY_SDLC_OPENCODE_BIN: t.env.AGY_SDLC_AGY_BIN } : {}) });
  writeFileSync(join(t.repo, 'package.json'), EXPO['package.json']);
  t.hub('stage', 'todo');
  const pedido = readFileSync(t.run('build-1', 'dev-1', 'prompt.md'), 'utf8');
  assert.match(pedido, /## Celular Android e APK\nConectado e autorizado: moto g84 \(ABC123\)/); assert.match(pedido, /dev-1[\/\\]tmp\/tela\.png/);
  assert.match(readFileSync(chamado, 'utf8'), /^start-server$/m); assert.ok(existsSync(t.run('build-1', 'dev-1', 'tmp')), 'a pasta da captura existe');
});
