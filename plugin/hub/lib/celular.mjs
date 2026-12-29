// Celular Android para o time inteiro, em qualquer IA. Em projeto Android o hub mantém o servidor do adb aberto fora das sandboxes (a do Codex não enxerga o
// USB, mas alcança a rede local, onde o servidor atende), diz a cada papel que há um aparelho e como usá-lo, e deixa gravar o que o Gradle precisa para gerar o APK.
// O dono deu acesso total ao aparelho: aqui não há lista de comandos proibidos. O pedido diz o que é dele e não da tarefa.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { connect } from 'node:net';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { lerJsonc } from './detectar.mjs';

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

/** Abre o servidor do adb se o projeto é Android e ninguém atende na porta. Nunca derruba um que já existe. → 'aberto' | 'no-ar' | 'sem-adb' | 'nao-precisa' */
export async function garantirAdb(repo, { env = process.env, casa } = {}) {
  if (!projetoAndroid(repo)) return 'nao-precisa';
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

/** Aparelhos na lista do adb: [{ serial, modelo, pronto }]. `pronto` falso: conectado sem autorização ou fora do ar. */
export function lerAparelhos(saida) {
  return String(saida || '').split(/\r?\n/).slice(1).map((l) => /^(\S+)\s+(device|unauthorized|offline|no permissions)\b(.*)$/.exec(l.trim())).filter(Boolean)
    .map((m) => ({ serial: m[1], modelo: (/\bmodel:(\S+)/.exec(m[3])?.[1] || '').replace(/_/g, ' '), pronto: m[2] === 'device' }));
}
export function aparelhos({ env = process.env, casa } = {}) {
  const adb = acharAdb(env, casa);
  if (!adb) return [];
  const r = spawnSync(adb, ['devices', '-l'], { encoding: 'utf8', timeout: 10000, windowsHide: true, env });
  return lerAparelhos(r.stdout);
}

/** Pasta do SDK do Android nesta máquina, ou null. */
export const pastaDoSdk = (env = process.env, casa = homedir()) => [env.ANDROID_HOME, env.ANDROID_SDK_ROOT, join(casa, 'Android', 'Sdk'), join(casa, 'Library', 'Android', 'sdk'), env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Android', 'Sdk')].find((d) => d && existsSync(d)) || null;
/** O que gerar e instalar APK grava fora do projeto (cache do Gradle, chave de depuração, SDK que se completa sozinho). A sandbox do Codex precisa delas como raiz gravável. */
export function pastasDeBuild(env = process.env, casa = homedir()) {
  const fixas = [env.GRADLE_USER_HOME || join(casa, '.gradle'), join(casa, '.android'), join(casa, '.expo'), join(casa, '.npm')];
  for (const d of fixas) try { mkdirSync(d, { recursive: true }); } catch { /* sem permissão: o build diz */ }
  return [...fixas, pastaDoSdk(env, casa)].filter((d) => d && existsSync(d));
}
/** O que o agente lê fora do projeto para mexer com APK: o SDK e o que o Gradle baixou e registrou (não o gradle.properties, que guarda senha de assinatura). */
export const pastasDeLeitura = (env = process.env, casa = homedir()) => { const g = env.GRADLE_USER_HOME || join(casa, '.gradle'); return [pastaDoSdk(env, casa), join(g, 'caches'), join(g, 'daemon'), join(g, 'wrapper')].filter(Boolean); };

/**
 * O comando como as regras do shell devem ver: `$ANDROID_HOME/...` por extenso e cada chamada do adb sem os argumentos. O que vai ali roda no aparelho, não
 * nesta máquina (`adb shell rm /sdcard/a.png`), e a trava lia como se fosse aqui. Só o que o shell daqui não expande: `$(...)` e crase continuam à vista.
 */
export function semCelular(cmd, env = process.env, casa = homedir()) {
  const sdk = pastaDoSdk(env, casa);
  const s = sdk ? String(cmd).replace(/\$(?:\{ANDROID_(?:HOME|SDK_ROOT)\}|ANDROID_(?:HOME|SDK_ROOT)\b)/g, sdk) : String(cmd);
  return s.replace(/((?:^|[;&|\n(]|\b(?:do|then|else)\b)\s*(?:[A-Za-z_]\w*=[\w.:-]*\s+)*(?:timeout\s+\d+[smh]?\s+)?)((?:"[^"$`\n]*[\\/]adb(?:\.exe)?"|(?:[^\s"'$`;&|()<>]*[\\/])?adb(?:\.exe)?))((?:[ \t]+(?:"(?:[^"$`\\]|\$\{?\w+\}?)*"|'[^']*'|(?:[^\s"'$`;&|()<>\\]|\$\{?\w+\}?)+)+)*)(?=$|[\s;&|)<>])/g, (_t, antes, adb) => `${antes}${/\s/.test(adb) ? '"/adb"' : 'adb'} devices`);
}

/**
 * O que cada papel precisa saber para usar o aparelho e gerar o APK. `lista`: aparelhos(). '' em projeto que não é Android.
 * `papel`: dev, tester, qualidade, reviewer (com shell) ou orquestrador; `shell: false` para orquestrador sem terminal (OpenCode, Antigravity).
 */
export function textoDoCelular({ repo, papel, lista = [], tmp = null, url = null, shell = true }) {
  if (!projetoAndroid(repo)) return '';
  if (!shell) return '- Celular Android: você não tem terminal, mas o testador e o dev têm acesso total ao aparelho (instalar, abrir, tocar, ver a tela) e geram o APK. Peça a eles na tarefa ou em orientacao.md. Sem aparelho conectado, peça ao dono para ligar o cabo e aceitar a depuração USB.';
  const prontos = lista.filter((a) => a.pronto); const presos = lista.filter((a) => !a.pronto);
  const s = prontos[0]?.serial; const adb = s && prontos.length > 1 ? `adb -s ${s}` : 'adb'; const porta = /:(\d+)/.exec(String(url || '').replace(/^\w+:\/\//, ''))?.[1];
  const quais = prontos.length ? `Conectado e autorizado: ${prontos.map((a) => `${a.modelo || 'aparelho'} (${a.serial})`).join(', ')}.` : presos.length ? `Conectado sem autorização: ${presos.map((a) => a.serial).join(', ')}. O dono precisa aceitar a depuração USB na tela.` : papel === 'orquestrador' ? 'Confira com `adb devices -l`; lista vazia: peça ao dono para ligar o cabo e aceitar a depuração USB.' : 'Nenhum conectado agora (confira com `adb devices -l`). O que só o aparelho prova fica pendente com esse motivo.';
  return [
    '## Celular Android e APK',
    `${quais} Você tem acesso total a ele pelo \`adb\` (instalar, desinstalar, abrir, tocar, digitar, ler a tela). O servidor já está aberto pelo hub, também para quem roda em sandbox: não rode \`adb kill-server\`.`,
    `- Ver: \`${adb} exec-out screencap -p > ${tmp || '<pasta temporária>'}/tela.png\` e abra a imagem; textos e posições com \`${adb} shell uiautomator dump /sdcard/ui.xml\` e \`${adb} pull\`.`,
    `- Agir: \`${adb} shell input tap X Y\`, \`input text\`, \`input swipe\`, \`am start\`. Outra largura de tela: \`${adb} shell wm size\` e \`wm density\`; devolva com \`wm size reset\` e \`wm density reset\`.`,
    '- Gerar o APK do código desta pasta: Expo, `npx expo prebuild --platform android --no-install`; depois, em `android/`, `nice -n 19 ./gradlew assembleRelease --max-workers=4`. Um build por vez, em segundo plano com a saída num log: leva minutos. A pasta `android/` que o Expo gera não entra no commit. Instale com `adb install -r`.',
    '- O app instalado pode ser de outra versão: confira `dumpsys package <pacote> | grep lastUpdateTime` antes de provar qualquer coisa com ele.',
    ...(porta ? [`- A versão web também abre no navegador do aparelho: \`${adb} reverse tcp:${porta} tcp:${porta}\` e \`${adb} shell am start -a android.intent.action.VIEW -d http://127.0.0.1:${porta}/\`.`] : []),
    ...(papel === 'tester' ? ['- Critério de tela que o navegador não alcança (login, recurso nativo) ou que pede aparelho: prove no celular, com a captura em "observado". O celular conta como interface.'] : []),
    '- É o celular pessoal do dono. O acesso é para a tarefa: mexa no app do projeto e deixe o resto como estava.',
    '',
  ].join('\n');
}
