// Claude Code e Codex como TUI real no card do Estúdio (E4/E6). Aqui fica o que é de cada harness: binário, argumentos de
// abertura e de retomada, ambiente do pty, os arquivos de configuração do run (fora do projeto) e os padrões de tela.
// O laço (watchdog, cutucada, cobrança, cota, troca) é o do worker-tui.mjs; a política é a do ACP, pela ponte de hooks.
import { pastasDeBuild, projetoAndroid } from './celular.mjs';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dentro, gravarJson, lerJson } from './util.mjs';
import { ajustarEsforco } from './motores.mjs';
import { envRemovidoDoAdaptador, prepararCodexHome } from './adaptadores.mjs';
import { CAPACIDADES, harnessesCom } from './capacidades.mjs';
import { argsDoEsforco, gravarPerfisDeEsforco, temPerfilEmArquivo } from './codex-esforco.mjs';

export const HARNESS_TUI = harnessesCom('tui_ponte');
/** Níveis do `--effort` do Claude Code e do `model_reasoning_effort` do Codex. */
export const NIVEIS_HARNESS = Object.fromEntries(HARNESS_TUI.map((h) => [h, CAPACIDADES[h].niveis_esforco]));

const homeAgy = () => process.env.AGY_SDLC_HOME || join(homedir(), '.agy-sdlc');
/** Raiz das configurações de run da TUI: fora do projeto (o agente não lê nem altera a própria política). */
export const raizTui = () => join(homeAgy(), 'tui');
/** Pasta de configuração de UM run (settings, ponte, mcp): id do pty + hash do runDir. */
export function pastaConfigTui(ptyId, runDir) {
  const nome = String(ptyId || 'agente').replace(/[^\w.-]/g, '_').slice(0, 120);
  return join(raizTui(), `${nome}-${createHash('sha256').update(resolve(String(runDir))).digest('hex').slice(0, 10)}`);
}

/** Pasta do run do orquestrador de um projeto (fora dele: eventos da ponte e config do harness). */
export const runDoOrq = (repo) => join(raizTui(), `orquestrador-${createHash('sha256').update(String(repo)).digest('hex').slice(0, 16)}`);

const SCRIPT_PONTE = fileURLToPath(new URL('../ponte-tui.mjs', import.meta.url));
const SCRIPT_CANAL = fileURLToPath(new URL('../mcp-batuta.mjs', import.meta.url));
const barras = (p) => String(p).replace(/\\/g, '/');
/**
 * Comando do hook. O harness roda o comando num shell (Git Bash, cmd ou PowerShell): node sem aspas (no PowerShell um
 * caminho entre aspas seguido de argumento não é comando) e o script entre aspas. node do hub se o caminho não tem espaço.
 * arqPonte vai como argumento: a conversa reaberta à mão com o mesmo --settings não herda BATUTA_PONTE do Estúdio, e sem
 * a configuração a ponte nega todas as ferramentas. Com o caminho no comando ela sabe o papel: a política segue valendo para o agente do time, e a
 * conversa do orquestrador fora do Estúdio fica livre (hub/ponte-tui.mjs).
 */
export const comandoPonte = (node = process.execPath, script = SCRIPT_PONTE, arqPonte = null) => `${/\s/.test(node) ? 'node' : barras(node)} "${barras(script)}"${arqPonte ? ` "${barras(arqPonte)}"` : ''}`;

/** Binário do harness: AGY_SDLC_CLAUDE_BIN / AGY_SDLC_CODEX_BIN (testes, "cmd|arg"), o exe do npm (Codex no Windows), ou o PATH. */
export function binDoHarness(motor) {
  const v = process.env[motor === 'claude' ? 'AGY_SDLC_CLAUDE_BIN' : 'AGY_SDLC_CODEX_BIN'];
  if (v) return v.split('|');
  if (motor === 'codex' && process.platform === 'win32') {
    for (const arq of ['x86_64-pc-windows-msvc', 'aarch64-pc-windows-msvc'].map((t) => join(process.env.APPDATA || '', 'npm', 'node_modules', '@openai', 'codex', 'node_modules', '@openai', `codex-win32-${t.startsWith('x86') ? 'x64' : 'arm64'}`, 'vendor', t, 'bin', 'codex.exe'))) if (existsSync(arq)) return [arq];
  }
  const exts = process.platform === 'win32' ? ['.exe', ''] : [''];
  for (const d of String(process.env.PATH || '').split(delimiter).filter(Boolean)) {
    for (const e of exts) { const f = join(d, motor + e); try { if (statSync(f).isFile()) return [f]; } catch { /* segue */ } }
  }
  return [motor];
}

/**
 * Ambiente do pty do harness (valor null = removido). O Estúdio monta isto; do pedido do hub só vêm CI, npm_config_yes e
 * BATUTA_PONTE. Claude: sem CLAUDE.md, memória automática nem atualização sozinha (o mesmo do settingSources: [] do ACP).
 */
export function envDoHarness(motor) {
  const base = { ...envRemovidoDoAdaptador(false) };
  if (motor === 'claude') return { ...base, CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_FEEDBACK_SURVEY: '1' };
  if (motor === 'codex') {
    const { pasta } = prepararCodexHome();
    gravarPerfisDeEsforco(pasta); // só a TUI usa: no ACP o esforço vai pelo protocolo
    return { ...base, CODEX_HOME: pasta };
  }
  return base;
}

/** Argumentos que o Estúdio recusa em claude/codex: abririam o harness sem a política do hub. */
const PROIBIDOS = /^(--dangerously-skip-permissions|--allow-dangerously-skip-permissions|--dangerously-bypass-approvals-and-sandbox|--add-dir|--plugin-dir|--plugin-url|--remote|--yolo)$|bypassPermissions|danger-full-access|^--permission-mode=/i;
export function argsSeguros(motor, args) {
  if (!HARNESS_TUI.includes(motor)) return true;
  if (!Array.isArray(args) || args.some((a) => typeof a !== 'string' || PROIBIDOS.test(a))) return false;
  // O modo de permissão do Claude é sempre dontAsk; o approval do Codex, sempre never.
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--permission-mode' && args[i + 1] !== 'dontAsk') return false;
    if ((args[i] === '-a' || args[i] === '--ask-for-approval') && args[i + 1] !== 'never') return false;
    if ((args[i] === '-s' || args[i] === '--sandbox') && args[i + 1] !== 'workspace-write') return false;
  }
  return true;
}

// ---------------------------------------------------------------- TOML (valores do -c do Codex)
const chaveToml = (k) => (/^[A-Za-z0-9_-]+$/.test(k) ? k : JSON.stringify(k));
/** Valor TOML em linha (string JSON é string TOML básica válida; objeto vira tabela em linha). */
export function toml(v) {
  if (Array.isArray(v)) return `[${v.map(toml).join(', ')}]`;
  if (v && typeof v === 'object') return `{ ${Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => `${chaveToml(k)} = ${toml(x)}`).join(', ')} }`;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return JSON.stringify(String(v));
}

// ---------------------------------------------------------------- hooks e MCP
const EVENTOS_PONTE = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Stop'];
// O Claude Code não manda PostToolUse quando a ferramenta falha: manda este. Sem ele, nenhuma falha ficava registrada.
const EVENTOS_SO_CLAUDE = ['PostToolUseFailure'];
/** Hooks da ponte. Matcher de ferramenta: "*" no Claude, regex ".*" no Codex. */
export function hooksDaPonte(motor, comando = comandoPonte()) {
  const todos = motor === 'claude' ? '*' : '.*';
  const eventos = motor === 'claude' ? [...EVENTOS_PONTE, ...EVENTOS_SO_CLAUDE] : EVENTOS_PONTE;
  return Object.fromEntries(eventos.map((ev) => [ev, [{ ...(/ToolUse/.test(ev) ? { matcher: todos } : {}), hooks: [{ type: 'command', command: comando, timeout: 30 }] }]]));
}

/** MCP do formato ACP ({ name, command, args, env:[{name,value}] } | { type:'http', url, headers }) → { nome: def }. */
export function mcpsDoHarness(servidores) {
  const pares = (l) => Object.fromEntries((l || []).map((x) => [x.name, String(x.value)]));
  return Object.fromEntries((servidores || []).map((s) => [s.name, s.url ? { url: s.url, ...(s.headers?.length ? { headers: pares(s.headers) } : {}) } : { command: s.command, args: s.args || [], ...(s.env?.length ? { env: pares(s.env) } : {}) }]));
}
/** Servidor do canal batuta da sessão (env com o run, o papel e o token: entrega precisa mesmo com pasta dividida). */
export const canalDoHarness = ({ runDir, papel, cwd, token }) => ({ name: 'batuta', command: process.execPath, args: [SCRIPT_CANAL, '--sessao', cwd], env: [{ name: 'BATUTA_RUN_DIR', value: runDir }, { name: 'BATUTA_PAPEL', value: papel }, { name: 'BATUTA_CWD', value: cwd }, { name: 'BATUTA_TOKEN', value: token }] });

// ---------------------------------------------------------------- argumentos
/** Claude Code: sessão nova com id fixo, ou retomada; settings do run, nenhum settings do usuário, só os MCPs do run. */
export function argsClaude({ sessionId, retomar = false, settings, mcp, modelo = null, esforco = null, nome = null, settingSources = '' }) {
  return [
    ...(retomar ? ['--resume', sessionId] : ['--session-id', sessionId]),
    '--setting-sources', settingSources, '--settings', settings, '--permission-mode', 'dontAsk', '--strict-mcp-config', '--mcp-config', mcp,
    ...(modelo ? ['--model', modelo] : []), ...(esforco ? ['--effort', esforco] : []), ...(nome ? ['-n', nome] : []),
  ];
}

/** Codex: config do run inteira por -c (nada gravado no CODEX_HOME do time); hooks da ponte; pasta do projeto untrusted. */
export function argsCodex({ perfilEsforco = false, sessionId = null, retomar = false, cwd, escrita = [], modelo = null, esforco = null, mcps = {}, hooks, semMcp = false, confianca = 'untrusted', plataforma = process.platform, projetos = null, excluirTmp = false, sandbox = 'workspace-write' }) {
  const c = (k, v) => ['-c', `${k}=${toml(v)}`];
  // O approval_policy=never do Codex recusa ferramenta MCP sem readOnlyHint quando o modo é auto (padrão); approve por servidor
  // deixa quem decide ser a política do hub (a ponte) e o próprio canal. O Claude não recebe esta chave.
  const mcpsCodex = Object.fromEntries(Object.entries(mcps || {}).map(([nome, def]) => [nome, { ...def, default_tools_approval_mode: 'approve' }]));
  return [
    ...(retomar && sessionId ? ['resume', sessionId] : []),
    '--dangerously-bypass-hook-trust',
    ...(modelo ? ['-m', modelo] : []),
    ...argsDoEsforco(esforco, perfilEsforco),
    ...c('sandbox_mode', sandbox),
    ...c('approval_policy', 'never'),
    // Sem o menu "Update available" na abertura (a TUI pararia esperando escolha e o Estúdio veria "pergunta aberta").
    ...c('check_for_update_on_startup', false),
    // excluirTmp: a pasta temporária do sistema não entra como raiz gravável. No Windows, a sandbox sem administrador aplica ACL em todas as
    // raízes antes de rodar o comando, e o %TEMP% de um usuário (milhares de arquivos) trava o shell por minutos sem erro nenhum.
    ...c('sandbox_workspace_write', { writable_roots: [...new Set(escrita.map(String))], network_access: true, ...(excluirTmp ? { exclude_tmpdir_env_var: true, exclude_slash_tmp: true } : {}) }),
    // projetos: as chaves da pasta de confiança (no Windows o Codex compara o caminho nativo, às vezes com \\?\ ou em minúsculas).
    ...c('projects', Object.fromEntries((projetos?.length ? projetos : [cwd]).map((k) => [k, { trust_level: confianca }]))),
    // Windows: sandbox de token restrito (sem administrador), senão o Codex para num menu na primeira abertura de um CODEX_HOME novo.
    ...(plataforma === 'win32' ? c('windows.sandbox', 'unelevated') : []),
    ...c('features.hooks', true),
    ...c('hooks', hooks),
    // semMcp: os servidores vêm do config.toml do CODEX_HOME (o do orquestrador, com o token fora da linha de comando).
    ...(semMcp ? [] : c('mcp_servers', mcpsCodex)),
  ];
}

/**
 * Prepara a sessão de um run: grava ponte.json, settings e mcp (Claude) na pasta do run em ~/.agy-sdlc/tui e devolve o
 * que o worker precisa: `args(retomar, sessionId)`, o env do pedido ao Estúdio e o esforço aplicado.
 * @param {object} o { motor, ptyId, runDir, cwd, papel, permissoes, mcps (formato ACP, com o canal), modelo, esforco, nome }
 *   Só o orquestrador (W9) usa as opções: `deny` (regras de recusa do Claude no lugar das padrão), `settingSources` (o Claude
 *   carrega os settings do usuário e do projeto, como sempre fez), `argsExtra` (plugin e MCPs a mais) e `semMcp` (Codex).
 */
export function prepararHarness(o) {
  const cfg = pastaConfigTui(o.ptyId, o.runDir);
  mkdirSync(cfg, { recursive: true });
  const arqPonte = join(cfg, 'ponte.json');
  const eventos = join(cfg, 'ponte.jsonl');
  writeFileSync(eventos, ''); // sessão nova do run: eventos da ponte começam do zero (a relançada continua no mesmo arquivo)
  const ctx = { papel: o.papel, cwd: o.cwd, ...(o.permissoes || {}), runDir: o.runDir };
  gravarJson(arqPonte, { harness: o.motor, runDir: o.runDir, cwd: o.cwd, ctx, eventos, eventosRun: join(o.runDir, 'eventos.jsonl') }, { privado: true });
  const esforco = o.esforco ? ajustarEsforco(o.esforco, NIVEIS_HARNESS[o.motor]) : null;
  const mcps = mcpsDoHarness(o.mcps);
  let args;
  if (o.motor === 'claude') {
    const settings = join(cfg, 'claude-settings.json');
    const mcp = join(cfg, 'claude-mcp.json');
    // permissions: o dontAsk nega o que a ponte não liberar; deny explícito para o que nunca passa (vale até sem a ponte). O `rm` não está nele:
    // o deny vence a ponte, que libera apagar o rascunho do próprio agente (rascunho.mjs).
    const deny = Array.isArray(o.deny) ? o.deny : ['Bash(git push:*)', 'Bash(git commit:*)', 'Bash(gh:*)', 'Bash(curl:*)', 'Bash(wget:*)'];
    gravarJson(settings, { permissions: { defaultMode: 'dontAsk', deny }, hooks: hooksDaPonte('claude', comandoPonte(undefined, undefined, arqPonte)), disableAllHooks: false, enableAllProjectMcpServers: false }, { privado: true });
    gravarJson(mcp, { mcpServers: mcps }, { privado: true });
    args = (retomar, sessionId) => [...argsClaude({ sessionId, retomar, settings, mcp, modelo: o.modelo, esforco, nome: o.nome, settingSources: o.settingSources ?? '' }), ...(o.argsExtra || [])];
  } else {
    // Gerar APK grava no cache do Gradle, na chave de depuração e no /tmp do Java. É raiz da sandbox, não área de escrita do papel (essa é a do ctx).
    const android = projetoAndroid(o.cwd);
    const escrita = [o.runDir, ...((o.permissoes?.escrita) || []), ...(android ? pastasDeBuild() : [])];
    if (android && (o.plataforma || process.platform) !== 'win32') o = { ...o, excluirTmp: false };
    const porPerfil = !!esforco && temPerfilEmArquivo(binDoHarness('codex'));
    args = (retomar, sessionId) => [...argsCodex({ perfilEsforco: porPerfil, sessionId, retomar, cwd: o.cwd, escrita, modelo: o.modelo, esforco, mcps, hooks: hooksDaPonte('codex', comandoPonte(undefined, undefined, arqPonte)), semMcp: o.semMcp === true, ...(o.confianca ? { confianca: o.confianca } : {}), ...(o.plataforma ? { plataforma: o.plataforma } : {}), ...(o.projetos ? { projetos: o.projetos } : {}), ...(o.excluirTmp ? { excluirTmp: true } : {}), ...(o.sandbox ? { sandbox: o.sandbox } : {}) }), ...(o.argsExtra || [])];
  }
  return { cfg, arqPonte, eventos, esforco, args, env: { npm_config_yes: 'true', BATUTA_PONTE: arqPonte } };
}

/** Padrões de tela de cada harness (só para ocupado, cota, perguntas e confiança: o progresso vem da ponte). */
export const TELA = {
  agy: {
    ocupado: /esc to cancel|Generating/i,
    confianca: /Trust this folder\?/i,
    pergunta: /Allow (?:calling this tool|access to this file)\?|Do you want to (?:proceed|allow)|Always allow/i,
  },
  claude: {
    ocupado: /esc to interrupt/i,
    livre: /\? for shortcuts/i,
    confianca: /Yes, I trust this folder|Quick safety check|Do you trust the files in this folder/i,
    pergunta: /Do you want to (proceed|make this edit|create|allow)|❯\s*1\.\s*Yes/i,
  },
  codex: {
    ocupado: /esc to interrupt|Working \(/i,
    livre: /\? for shortcuts|Worked for \S/i,
    confianca: /Trust this folder\?|Hooks need review|Do you trust the contents/i,
    pergunta: /Allow command\?|Would you like to (run|make)|Approve|Trust this folder\?|Hooks need review/i,
  },
};

/**
 * O fim da tela diz que o agente ainda trabalha? A tela é o fluxo do terminal, não o quadro final: num card pequeno a TUI
 * redesenha só pedaços, e o "esc to interrupt" antigo continua entre os últimos caracteres depois de o turno acabar. Vale o que
 * foi desenhado por último, ele ou o rodapé de quem está livre.
 */
export function telaOcupada(texto, { ocupado, livre = null }) {
  const fim = String(texto || '').slice(-500);
  const ultimo = (re) => { let i = -1; for (const m of fim.matchAll(new RegExp(re.source, 'gi'))) i = m.index; return i; };
  const o = ultimo(ocupado);
  return o >= 0 && !(livre && ultimo(livre) > o);
}

/** O Estúdio confere BATUTA_PONTE: um ponte.json dentro de ~/.agy-sdlc/tui. */
export const ponteValida = (arq) => typeof arq === 'string' && /[\\/]ponte\.json$/.test(arq) && !/(^|[\\/])\.\.([\\/]|$)/.test(arq) && dentro(resolve(arq), raizTui());

/** Pedido de reabrir (histórico) gravado pelo worker na pasta do run: { motor, cwd, args, env }. */
export const arqReabrir = (cfg) => join(cfg, 'reabrir.json');
export function lerReabrir(cfg) { try { return lerJson(arqReabrir(cfg), null); } catch { return null; } }
