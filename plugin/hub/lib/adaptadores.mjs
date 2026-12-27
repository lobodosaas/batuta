// Adaptadores ACP dos motores Claude Code e Codex (E2): onde estão instalados, como abrir, o CODEX_HOME isolado do time,
// as versões fixadas e a conferência de login. Nada aqui lê ou grava ~/.claude ou ~/.codex, exceto ligar/copiar o auth.json do Codex.
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, delimiter, dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';

/** Pacotes npm dos adaptadores e a versão fixada (o setup instala exatamente esta). */
export const ADAPTADORES = {
  claude: { pacote: '@agentclientprotocol/claude-agent-acp', versao: '0.115.1', env: 'AGY_SDLC_CLAUDE_ACP_BIN' },
  codex: { pacote: '@agentclientprotocol/codex-acp', versao: '2.13.0', env: 'AGY_SDLC_CODEX_ACP_BIN' },
};

const homeAgy = () => process.env.AGY_SDLC_HOME || join(homedir(), '.agy-sdlc');
/** Instalação própria do time (npm install --prefix): não mexe no npm global do usuário. */
export const pastaAdaptadores = () => join(homeAgy(), 'adaptadores');
/** CODEX_HOME do time: só o auth.json copiado (o ~/.codex/AGENTS.md, skills e config do usuário ficam de fora). */
export const codexHomeDoTime = () => join(homeAgy(), 'codex-home');

function raizesNpm() {
  const r = [join(pastaAdaptadores(), 'node_modules')];
  if (process.env.APPDATA) r.push(join(process.env.APPDATA, 'npm', 'node_modules'));
  const bin = dirname(process.execPath);
  r.push(join(bin, 'node_modules'), join(bin, '..', 'lib', 'node_modules'), '/usr/local/lib/node_modules', '/usr/lib/node_modules');
  if (process.env.npm_config_prefix) r.push(join(process.env.npm_config_prefix, 'lib', 'node_modules'), join(process.env.npm_config_prefix, 'node_modules'));
  return r;
}

let raizGlobalCache;
/** `npm root -g`, uma vez por processo (lento). */
function raizGlobalNpm() {
  if (raizGlobalCache !== undefined) return raizGlobalCache;
  try {
    const r = spawnSync('npm', ['root', '-g'], { encoding: 'utf8', timeout: 20000, windowsHide: true, shell: process.platform === 'win32' });
    raizGlobalCache = r.status === 0 ? String(r.stdout).trim().split(/\r?\n/).pop() : null;
  } catch { raizGlobalCache = null; }
  return raizGlobalCache;
}

/** Caminho do dist/index.js do adaptador instalado (instalação do time, depois npm global), ou null. */
export function pacoteInstalado(motor) {
  const a = ADAPTADORES[motor];
  if (!a) return null;
  const acha = (raiz) => { const arq = join(raiz, ...a.pacote.split('/'), 'dist', 'index.js'); return existsSync(arq) ? arq : null; };
  for (const r of raizesNpm()) { const x = acha(r); if (x) return x; }
  const g = raizGlobalNpm();
  return g ? acha(g) : null;
}

/** Versão do adaptador instalado (package.json ao lado do dist), ou null. */
export function versaoInstalada(motor) {
  const arq = pacoteInstalado(motor);
  if (!arq) return null;
  try { return JSON.parse(readFileSync(join(dirname(arq), '..', 'package.json'), 'utf8')).version || null; } catch { return null; }
}

/**
 * Comando para abrir o adaptador: AGY_SDLC_CLAUDE_ACP_BIN / AGY_SDLC_CODEX_ACP_BIN (testes; "cmd|arg|arg"), senão
 * `node <pacote>/dist/index.js` (nunca o .cmd: no Windows ele não abre sem shell). Sem instalação, um comando que falha
 * dizendo o que fazer: o worker trata como "não abriu a sessão" e alerta.
 */
export function comandoDoAdaptador(motor) {
  const a = ADAPTADORES[motor];
  if (process.env[a.env]) return process.env[a.env].split('|');
  const arq = pacoteInstalado(motor);
  if (arq) return [process.execPath, arq];
  return [process.execPath, '-e', `console.error(${JSON.stringify(`adaptador ${a.pacote} não instalado: rode agy-hub doctor --fix`)});process.exit(2)`];
}

/** Origem do auth.json do Codex (AGY_SDLC_CODEX_AUTH só nos testes). */
export const authDoCodex = () => process.env.AGY_SDLC_CODEX_AUTH || join(homedir(), '.codex', 'auth.json');

/**
 * Liga `destino` ao caminho REAL de `origem` por link simbólico: o Codex resolve o link e troca o arquivo por rename, e o
 * token renovado vale para os três. Troca de forma atômica: cria o link com nome temporário na mesma pasta e renomeia por
 * cima. Já é link para o mesmo arquivo: não faz nada. Destino comum mais novo que a origem fica como está (pode ter o único
 * token válido); mais velho ou mesma data vira link. Se criar o link falhar (Windows sem permissão, EPERM...), vale a cópia
 * de hoje (0600 quando falta ou quando a origem é mais nova), sem sobra de temporário. Nunca apaga nem reescreve a origem.
 * @returns {boolean} true se o link está no destino; false quando ficou a cópia/arquivo comum.
 */
export function ligarAuth(origem, destino, { ligar = symlinkSync } = {}) {
  const real = realpathSync(origem);
  let st = null;
  try { st = lstatSync(destino); } catch (e) { if (e?.code !== 'ENOENT') throw e; }
  // Destino já resolve para o mesmo arquivo real (link ou comum, inclusive o próprio caminho): não cria link para si mesmo.
  try { if (realpathSync(destino) === real) return true; } catch { /* falta ou link quebrado */ }
  const mtimeOrigem = statSync(origem).mtimeMs;
  if (st && !st.isSymbolicLink() && st.mtimeMs > mtimeOrigem) {
    // Cópia de versões anteriores é mais nova e tem o mesmo conteúdo: vira link. Só fica se o conteúdo for diferente.
    let igual = false;
    try { igual = readFileSync(origem).equals(readFileSync(destino)); } catch { /* sem leitura: mantém */ }
    if (!igual) return false;
  }
  const tmp = join(dirname(destino), `.${basename(destino)}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`);
  try {
    ligar(real, tmp, 'file');
    renameSync(tmp, destino);
    return true;
  } catch {
    try { unlinkSync(tmp); } catch { /* não chegou a criar */ }
  }
  // Reserva: cópia de hoje. Um link quebrado/antigo sem permissão de refazer link sai do caminho (sem tocar no alvo).
  let stDest = null;
  try { stDest = lstatSync(destino); } catch { /* falta */ }
  if (stDest?.isSymbolicLink()) {
    try { unlinkSync(destino); stDest = null; } catch { /* tenta de novo abaixo */ }
    if (stDest !== null) {
      try { stDest = lstatSync(destino); } catch { stDest = null; }
      // Ainda é link: não escreve através dele (o alvo não pode ser sobrescrito).
      if (stDest?.isSymbolicLink()) return false;
    }
  }
  if (!stDest || mtimeOrigem > stDest.mtimeMs) {
    writeFileSync(destino, readFileSync(origem), { mode: 0o600 });
    try { chmodSync(destino, 0o600); } catch { /* Windows */ }
  }
  return false;
}

/**
 * Windows: sem `windows.sandbox` no config, a primeira abertura do Codex para num menu ("Couldn't set up your sandbox with
 * Administrator permissions"). `unelevated` é a sandbox de token restrito, sem administrador: continua sendo sandbox.
 * Devolve o texto do config.toml com a seção `[windows]`, sem mexer no que o arquivo já define (`sandbox` existente vale).
 * Só o CODEX_HOME do orquestrador usa (o do time guarda só o auth.json); os agentes em TUI recebem `-c windows.sandbox` (argsCodex).
 */
export function comSandboxWindows(texto) {
  const t = String(texto || '');
  const i = t.search(/^\s*\[windows\]/m);
  if (i >= 0) {
    if (/^\s*sandbox\s*=/m.test(t.slice(i).split(/\n\s*\[/)[0])) return t;
    return t.replace(/^(\s*\[windows\][^\n]*\n)/m, '$1sandbox = "unelevated"\n');
  }
  return `${t}${t && !t.endsWith('\n') ? '\n' : ''}${t ? '\n' : ''}[windows]\nsandbox = "unelevated"\n`;
}
/**
 * Prepara o CODEX_HOME do time: pasta com SÓ o auth.json (0600), por link simbólico para o auth.json real do usuário; se o
 * link não for permitido, cópia 0600 quando falta ou quando o do usuário é mais novo. O login renovado por um vale para os
 * três. Nunca no repo, nunca em log.
 * @returns {{ pasta: string, ok: boolean, motivo?: string }}
 */
export function prepararCodexHome() {
  const pasta = codexHomeDoTime();
  mkdirSync(pasta, { recursive: true, mode: 0o700 });
  const origem = authDoCodex();
  const destino = join(pasta, 'auth.json');
  if (!existsSync(origem)) return { pasta, ok: existsSync(destino), ...(existsSync(destino) ? {} : { motivo: 'sem ~/.codex/auth.json: rode `codex login`' }) };
  ligarAuth(origem, destino);
  try { chmodSync(pasta, 0o700); chmodSync(destino, 0o600); } catch { /* Windows, ou sem auth ainda */ }
  return { pasta, ok: existsSync(destino) };
}

/** O CODEX_HOME do time só tem o auth.json (e o que o próprio Codex cria ao rodar)? Usado pelo doctor. */
export const conteudoDoCodexHome = () => { try { return readdirSync(codexHomeDoTime()); } catch { return []; } };

/**
 * Variáveis que o adaptador NÃO herda do hub (valor null = removida do ambiente do processo): a pasta de config pessoal do
 * Claude, as chaves de API (quem autentica é o login do usuário; a chave só com opt-in explícito do time: `chavesApi`) e os
 * segredos do próprio hub (AGY_SDLC_*, como o token do laço). O isolamento do ~/.claude em si depende do
 * `settingSources: []` no _meta do session/new (SESSAO_ACP), não do ambiente.
 */
export function envRemovidoDoAdaptador(chavesApi = false, base = process.env) {
  const fora = ['CLAUDE_CONFIG_DIR', ...(chavesApi ? [] : ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'OPENAI_API_KEY', 'CODEX_API_KEY'])];
  for (const k of Object.keys(base)) if (k.startsWith('AGY_SDLC_')) fora.push(k);
  return Object.fromEntries(fora.map((k) => [k, null]));
}

/** Ambiente do adaptador do motor (Codex: o CODEX_HOME do time). */
export function envDoAdaptador(motor) {
  if (motor !== 'codex') return {};
  return { CODEX_HOME: prepararCodexHome().pasta };
}

/**
 * Como o hub abre e prende a sessão de cada motor ACP novo:
 * - `meta`: o _meta do session/new (Claude: não carrega ~/.claude: CLAUDE.md, plugins e hooks do usuário);
 * - `modo`: o `mode` que obriga o adaptador a pedir permissão ao hub (o padrão dos dois escreve sem perguntar);
 * - `esforco`: o id da opção de esforço; `modelo`: o id da opção de modelo (session/set_model não existe nos dois).
 */
export const SESSAO_ACP = {
  claude: { meta: { claudeCode: { options: { settingSources: [] } } }, modo: 'default', esforco: 'effort', modelo: 'model' },
  codex: { meta: null, modo: 'read-only', esforco: 'reasoning_effort', modelo: 'model' },
};

/**
 * O modo read-only faz o Codex pedir ao hub cada gravação. Sem saber disso, ele tentava gravar pelo shell, lia "Read-only file
 * system" e entregava a tarefa como bloqueada por ambiente.
 */
export const NOTA_SANDBOX_CODEX = `## Como gravar nesta sessão
A pasta abre só para leitura de propósito: cada gravação passa pela aprovação automática do hub, que libera na hora o que é da sua tarefa.
- Para criar ou alterar arquivo, use a ferramenta de edição (apply_patch). Não grave pelo shell (cat >, tee, sed -i).
- Comando que precisa gravar ou usar a rede: peça para rodar fora da sandbox, com a justificativa.
- "Read-only file system" não é bloqueio de ambiente: refaça a gravação por um desses caminhos. Só reporte bloqueio se o hub negar.`;
/** O Codex em ACP via a saída alternativa (bloco json) no fim do prompt e pulava a ferramenta, que estava disponível. */
export const NOTA_CANAL_CODEX = `## Como entregar nesta sessão
A ferramenta entregar_resultado, do servidor MCP batuta, existe nesta sessão: entregue por ela. O bloco json na resposta é só para sessão sem a ferramenta.`;

/** O adaptador do motor pode abrir? Com a variável de teste, o comando dela existe (o programa e o script, se for caminho). */
export function adaptadorInstalado(motor) {
  const a = ADAPTADORES[motor];
  if (!a) return false;
  if (process.env[a.env]) {
    const [cmd, script] = process.env[a.env].split('|');
    const existe = (x) => !/[\\/]/.test(x) || existsSync(x);
    return existe(cmd) && (script === undefined || existsSync(script));
  }
  return pacoteInstalado(motor) !== null;
}

/** O programa existe no PATH (para `claude`/`codex`)? */
export function noPath(nome) {
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  return String(process.env.PATH || '').split(delimiter).filter(Boolean).some((d) => exts.some((e) => { try { return statSync(join(d, nome + e)).isFile(); } catch { return false; } }));
}
