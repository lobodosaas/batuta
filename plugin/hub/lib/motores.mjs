// Motores dos agentes do time: agy (Antigravity CLI, Gemini), OpenCode, Claude Code e Codex. Cada papel escolhe motor e modelo.
// MOTORES é a única lista: servidor, Estúdio, doctor e revisão leem daqui (o Estúdio recebe do servidor, não tem cópia).
//
// team.json:
//   "motores": { "padrao": "agy", "reviewer": "opencode" }
//   "modelos": {
//     "agy":      { "padrao": "gemini-4-hydrogen-medium", "reservas": ["gemini-4-hydrogen-high"] },
//     "opencode": { "padrao": "opencode-go/glm-5.3-flash", "reviewer": null },
//     "claude":   { "padrao": "sonnet", "reviewer": "opus", "esforcos": { "padrao": "medium", "reviewer": "high" } },
//     "codex":    { "padrao": "gpt-6-luna", "esforcos": { "padrao": "medium" } }
//   }
// Teto de agentes por motor (cota): "limites": { "agentes_por_motor": { "claude": 2 } } (vagas.mjs).
// O formato antigo ("modelos": { "padrao": "...", "dev": "..." }) continua valendo: é lido como modelos do agy.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { agyBin } from './acp.mjs';
import { comandoDoAdaptador, envDoAdaptador, envRemovidoDoAdaptador } from './adaptadores.mjs';
import { lerJsonc } from './detectar.mjs';
import { comTrava, gravarJson } from './util.mjs';
import { PAPEIS } from './papeis.mjs';
import { HARNESSES, harnessesCom } from './capacidades.mjs';

export const MOTORES = HARNESSES; // capacidades.mjs: a lista de harnesses é a tabela de capacidades
/** Nome na tela e marca (arquivo em estudio/public/marcas) de cada motor. O Estúdio recebe isto do servidor. */
export const INFO_MOTORES = {
  agy: { nome: 'Antigravity (agy)', rotulo: 'agy', marca: 'antigravity' },
  opencode: { nome: 'OpenCode', rotulo: 'OpenCode', marca: 'opencode' },
  claude: { nome: 'Claude Code', rotulo: 'Claude', marca: 'claude' },
  codex: { nome: 'Codex (OpenAI)', rotulo: 'Codex', marca: 'codex' },
};
export { PAPEIS };
export const MODELOS_PADRAO = {
  agy: { padrao: 'gemini-4-hydrogen-medium', reservas: ['gemini-4-hydrogen-high', 'gemini-3.8-flash-high'] },
  opencode: { padrao: 'opencode-go/glm-5.3-flash', reservas: [] },
  claude: { padrao: 'sonnet', reservas: [] },
  codex: { padrao: 'gpt-6-luna', reservas: [] },
};
/** Esforço de quem não pediu nenhum (cota: o meio-termo, não o máximo do adaptador). */
export const ESFORCO_PADRAO = { claude: 'medium', codex: 'medium' };
/** Motores que falam com um adaptador ACP e precisam de modo seguro, modelo e esforço por set_config_option. */
export const MOTORES_ADAPTADOR = harnessesCom('adaptador_acp');

/** Modelos conhecidos dos adaptadores (spike E2); o Estúdio oferece estes e aceita qualquer id digitado. */
export const MODELOS_CONHECIDOS = {
  claude: ['sonnet', 'opus', 'haiku', 'fable'],
  codex: ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.1-terra', 'gpt-6.1-sol', 'gpt-6-astra', 'gpt-6-sol', 'gpt-6-luna', 'gpt-5.6-luna'],
};

/**
 * Modelos que o Codex desta máquina lista para a conta, na ordem dele. O próprio Codex os guarda em
 * `<CODEX_HOME>/models_cache.json` (`models[].slug`, só os de `visibility: "list"`; medido no codex-cli 0.179.0).
 * Sem o arquivo, ou ilegível, devolve [] e vale a lista conhecida (MODELOS_CONHECIDOS.codex).
 * No Claude Code não há o que ler: `sonnet`, `opus`, `haiku` e `fable` são apelidos que ele resolve para o modelo mais novo.
 */
export function modelosDoCodex(home = process.env.CODEX_HOME || join(homedir(), '.codex')) {
  try {
    const d = JSON.parse(readFileSync(join(home, 'models_cache.json'), 'utf8'));
    const lista = Array.isArray(d?.models) ? d.models : [];
    return [...new Set(lista.filter((m) => m?.visibility === 'list' && typeof m.slug === 'string' && /^[A-Za-z0-9][\w.:-]{0,119}$/.test(m.slug)).map((m) => m.slug))];
  } catch { return []; }
}

/** Teto de agentes vivos do motor ao mesmo tempo (limites.agentes_por_motor), ou Infinity. */
export function tetoDoMotor(team, motor) {
  const n = Math.floor(Number(team?.limites?.agentes_por_motor?.[motor]));
  return Number.isFinite(n) && n >= 1 ? n : Infinity;
}

/** Modelos por motor, aceitando o formato antigo (plano = agy). */
export function normalizarModelos(m) {
  const antigoPlano = m && !MOTORES.some((x) => m[x] && typeof m[x] === 'object');
  const porMotor = antigoPlano ? { agy: m } : (m || {});
  return Object.fromEntries(MOTORES.map((x) => [x, { ...MODELOS_PADRAO[x], ...(porMotor[x] || {}) }]));
}

export const motorDe = (team, papel) => {
  const m = team.motores?.[papel] || team.motores?.padrao || 'agy';
  return MOTORES.includes(m) ? m : 'agy';
};

/** Executores válidos por motor. auto = TUI se o Estúdio está no ar, senão ACP. */
export const EXECUCOES = ['auto', 'tui', 'acp'];
/** Motores que têm TUI do hub no card (o OpenCode aparece no card pelo attach, mas roda por ACP). */
export const MOTORES_TUI = ['agy', 'claude', 'codex'];
/**
 * Executor do motor (team.json → execucao): texto vale para todos; objeto { padrao?, agy?, claude?, codex? } por motor.
 * Sem nada, auto. OpenCode é sempre acp.
 */
export function execucaoDe(team, motor) {
  if (!MOTORES_TUI.includes(motor || 'agy')) return 'acp';
  const e = team?.execucao;
  const v = e && typeof e === 'object' ? (EXECUCOES.includes(e[motor || 'agy']) ? e[motor || 'agy'] : e.padrao) : e;
  return EXECUCOES.includes(v) ? v : 'auto';
}

// Marca de "fora do ar" (cota esgotada ou API caindo), por motor e família de modelo, em .agy-sdlc/motor-fora-do-ar.json:
//   { "agy:terceiros": { desde, ate, motivo, motor, familia, modelo, impressao } }
// A cota é do modelo, não do motor: no agy, "Third-party quota reached" barra Claude, GPT... e o Gemini segue no ar.
// A marca vence no reset da cota (ou em PAUSA_MOTOR_MIN), some com uma sessão bem-sucedida no motor e família e deixa
// de valer quando um modelo daquela família muda no team.json (painel ou à mão): a "impressao" não bate mais.
// Formato antigo (chave = motor) vale para o motor inteiro (família "*") até vencer.
const arqForaDoAr = (repo) => join(repo, '.agy-sdlc', 'motor-fora-do-ar.json');
export const PAUSA_MOTOR_MIN = 30;
const TERCEIROS = /third[- ]party quota/i;

/** Família do modelo: o nome antes do primeiro "-", sem o provedor ("opencode-go/kimi-k3.1-pro" → "kimi"). */
export function familiaModelo(id) {
  const nome = String(id || '').split('/').pop().trim().toLowerCase();
  return nome ? nome.split('-')[0] : '*';
}

/** Família barrada por uma falha: no agy, a cota de terceiros vale para tudo que não é Gemini. */
export function familiaDaFalha(motor, modelo, motivo) {
  if (motor === 'agy' && TERCEIROS.test(String(motivo || ''))) return 'terceiros';
  if (MOTORES_ADAPTADOR.includes(motor)) return '*'; // a cota da assinatura é da conta, não do modelo
  return familiaModelo(modelo);
}

/** Família Gemini: o nome começa com "gemini" (gemini-4-hydrogen, gemini_flash, "Gemini 3 Pro"). */
const ehGemini = (fam) => /^gemini/.test(fam);
/** A marca da família `marca` alcança o modelo da família `fam`? */
export const alcanca = (marca, fam) => marca === '*' || fam === '*' || marca === fam || (marca === 'terceiros' && !ehGemini(fam));

/** Modelos do motor no team.json que a família alcança, em ordem: muda quando o dono troca um deles. */
function impressao(team, motor, familia) {
  if (!team) return null;
  const cfg = normalizarModelos(team.modelos)[motor] || {};
  const ids = Object.entries(cfg).flatMap(([k, v]) => (k === 'reservas' ? (Array.isArray(v) ? v : []) : [v])).filter((v) => typeof v === 'string' && v);
  return [...new Set(ids.filter((id) => alcanca(familia, familiaModelo(id))))].sort().join('|');
}

const lerMarcas = (repo) => { try { const j = JSON.parse(readFileSync(arqForaDoAr(repo), 'utf8')); return j && typeof j === 'object' ? j : {}; } catch { return {}; } };
const gravarMarcas = (repo, j) => gravarJson(arqForaDoAr(repo), j);
/** Ler-mudar-gravar das marcas, um processo por vez (os devs em paralelo, o hub e o Estúdio). */
const mudarMarcas = (repo, fn) => comTrava(arqForaDoAr(repo), () => fn(lerMarcas(repo)), { esperar: true });
const chaveDe = (k, m) => { const [motor, familia] = k.includes(':') ? k.split(':') : [k, '*']; return { motor: m?.motor || motor, familia: m?.familia || familia }; };

/**
 * Marca do motor que alcança o modelo, em vigor agora: { motor, familia, ate, motivo, ... } ou null.
 * Sem modelo, qualquer marca do motor. Com o team, a marca de um modelo que mudou no team.json não vale.
 */
export function motorForaDoAr(repo, motor, modelo = null, team = null) {
  const fam = modelo ? familiaModelo(modelo) : '*';
  for (const [k, m] of Object.entries(lerMarcas(repo))) {
    const c = chaveDe(k, m);
    if (c.motor !== motor || !m || !(Date.parse(m.ate) > Date.now()) || !alcanca(c.familia, fam)) continue;
    if (team && typeof m.impressao === 'string' && m.impressao !== impressao(team, motor, c.familia)) continue;
    return { ...m, motor, familia: c.familia };
  }
  return null;
}
// Cota esgotada: o agy mostra "Individual quota reached ... Resets in 1h17m43s" e para; o OpenCode/Gemini usam
// RESOURCE_EXHAUSTED / "exceeded your current quota". Repetir não adianta até o reset: é trocar de motor ou esperar.
// Claude Code: "You've hit your limit", "You've reached your ...", "You're out of usage credits", "Your org is out of usage",
// "Your usage allocation has been disabled". Codex: usageLimitExceeded (JSON-RPC -32603) e HTTP 429. Os dois ainda mandam
// session_info_update com limit quota_exhausted | rate_limited (limiteDoUpdate).
export const COTA = /quota reached|RESOURCE_EXHAUSTED|exceeded your (?:current )?quota|usage limit reached|resets? in \d+\s*h\s*\d+\s*m|You['’]ve (?:hit|reached) your|You['’]re out of usage credits|Your org is out of usage|Your usage allocation has been disabled|usageLimitExceeded|usage_limit_exceeded|(?:http|status)\W{0,3}429\b|too many requests/i;

// Credencial vencida/ausente: relançar não adianta, o dono precisa refazer o login do motor certo.
export const AUTH = /authentication token has expired|token (?:has )?expired|expired token|unauthori[sz]ed|(?:http|status|code|error)\W{0,3}401\b|invalid api[ _-]?key|not logged in|login required|please (?:log ?in|sign in)/i;
export const ehErroAuth = (texto) => AUTH.test(String(texto || ''));

/** Nome do motor (e modelo) para mensagens: "opencode (openai/gpt-6-sol)". */
export const rotuloMotor = (motor, modelo) => `${motor || 'agy'}${modelo ? ` (${modelo})` : ''}`;

/** Mensagem da queda de infra: nomeia o motor real; erro de auth diz qual login refazer. */
export function mensagemQueda(motor, modelo, erro, teto = true) {
  const m = rotuloMotor(motor, modelo);
  if (ehErroAuth(erro)) {
    const provedor = String(modelo || '').split('/')[0];
    const login = { opencode: `rode \`opencode auth login\`${provedor && String(modelo).includes('/') ? ` (provedor ${provedor})` : ''}`, claude: 'rode `claude /login`', codex: 'rode `codex login`' }[motor] || 'refaça o login do agy';
    return `${m}: falha de autenticação (${erro}). ${login[0].toUpperCase()}${login.slice(1)}.`;
  }
  return `${m} caiu${teto ? ' e passou do teto de relancamentos' : ''}: ${erro}`;
}

/** `session_info_update` com limite (Claude e Codex): { categoria: 'quota_exhausted'|'rate_limited' } ou null. */
export function limiteDoUpdate(u) {
  if (u?.sessionUpdate !== 'session_info_update') return null;
  // Só campos estruturados: o texto do update (título, conteúdo) pode citar a palavra sem ser um limite.
  const cat = u._meta?.limit?.category ?? (typeof u.limit === 'string' ? u.limit : u.limit?.category) ?? u.sessionInfo?.limit?.category ?? u._meta?.category ?? u.category;
  return cat === 'quota_exhausted' || cat === 'rate_limited' ? { categoria: cat } : null;
}

/** "Resets in 1h17m43s" → milissegundos até o reset (null se o texto não diz). */
export function resetDaCota(texto) {
  const m = String(texto || '').match(/resets? in\s*(?:(\d+)\s*h)?\s*(?:(\d+)\s*m(?!s))?\s*(?:(\d+)\s*s)?/i);
  if (!m || !(m[1] || m[2] || m[3])) return null;
  return ((+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0)) * 1000;
}

/** Linha do aviso de cota na tela (para o alerta), ou null. */
export function avisoDeCota(texto) {
  const linha = String(texto || '').split('\n').reverse().find((l) => COTA.test(l));
  return linha ? linha.replace(/\s+/g, ' ').trim().slice(0, 240) : null;
}

/** A marca daquele motor e família ainda vale (não venceu, não foi limpa, o modelo não mudou)? */
export function marcaEmVigor(repo, motor, familia, team = null) {
  for (const [k, m] of Object.entries(lerMarcas(repo))) {
    const c = chaveDe(k, m);
    if (c.motor !== motor || c.familia !== familia || !m || !(Date.parse(m.ate) > Date.now())) continue;
    if (team && typeof m.impressao === 'string' && m.impressao !== impressao(team, motor, c.familia)) continue;
    return true;
  }
  return false;
}

/**
 * Marca o motor e a família do modelo como fora do ar: as próximas sessões nessa família vão direto ao reserva.
 * `ms`: quanto tempo (o reset da cota, quando o motor diz); sem ele, PAUSA_MOTOR_MIN. Teto de 24 h.
 * `modelo` e `team`: o modelo que falhou e o team.json da hora (sem modelo, a marca vale para o motor inteiro).
 */
export function marcarForaDoAr(repo, motor, motivo, ms = null, { modelo = null, team = null } = {}) {
  const familia = familiaDaFalha(motor, modelo, motivo);
  const dur = Math.min(Number(ms) > 0 ? Number(ms) + 60000 : PAUSA_MOTOR_MIN * 60000, 24 * 3600000);
  const marca = {
    desde: new Date().toISOString(), ate: new Date(Date.now() + dur).toISOString(), motivo: String(motivo).slice(0, 300),
    motor, familia, modelo: modelo || null, impressao: impressao(team, motor, familia),
  };
  return mudarMarcas(repo, (atual) => {
    delete atual[motor]; // formato antigo
    atual[`${motor}:${familia}`] = marca;
    gravarMarcas(repo, atual);
    return marca;
  });
}

/** Sessão bem-sucedida no motor com o modelo: tira as marcas do motor que alcançam a família dele (terceiros fica no Gemini). */
export function limparForaDoAr(repo, motor, modelo) {
  const fam = familiaModelo(modelo);
  const tira = (c) => c.motor === motor && (c.familia === '*' || c.familia === fam || (c.familia === 'terceiros' && !ehGemini(fam) && fam !== '*'));
  if (!Object.entries(lerMarcas(repo)).some(([k, m]) => tira(chaveDe(k, m)))) return false; // nada a limpar: sem trava
  return mudarMarcas(repo, (atual) => {
    let mudou = false;
    for (const [k, m] of Object.entries(atual)) if (tira(chaveDe(k, m))) { delete atual[k]; mudou = true; }
    if (mudou) gravarMarcas(repo, atual);
    return mudou;
  });
}

/** Tamanho do lote paralelo de um papel: max_paralelo, limitado pelo teto de agentes do motor dele (limites.agentes_por_motor). */
export function loteDoPapel(team, papel) {
  const teto = tetoDoMotor(team, motorDe(team, papel));
  return teto === Infinity ? team.max_paralelo : Math.max(1, Math.min(Number(team.max_paralelo) || teto, teto));
}

/** Motor reserva do time (team.json → motores.reserva), ou null. */
export const motorReserva = (team) => (MOTORES.includes(team.motores?.reserva) ? team.motores.reserva : null);

/** Níveis de esforço de raciocínio, do menor para o maior. */
export const NIVEIS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
/** Níveis do orquestrador (claude --effort). */
export const NIVEIS_ORQ = ['low', 'medium', 'high', 'xhigh', 'max'];

/**
 * Nível que o modelo aceita mais próximo do pedido; no empate, o menor (não gasta cota a mais sem pedir).
 * Sem pedido ou sem lista de níveis: null.
 */
export function ajustarEsforco(pedido, suportados) {
  const ok = (suportados || []).filter((n) => NIVEIS.includes(n));
  if (!pedido || !NIVEIS.includes(pedido) || !ok.length) return null;
  if (ok.includes(pedido)) return pedido;
  const i = NIVEIS.indexOf(pedido);
  return [...ok].sort((a, b) => Math.abs(NIVEIS.indexOf(a) - i) - Math.abs(NIVEIS.indexOf(b) - i) || NIVEIS.indexOf(a) - NIVEIS.indexOf(b))[0];
}

/** Id de modelo do agy com o esforço no fim ("gemini-4-hydrogen-medium") → { base, esforco }. */
export function separarSufixoAgy(id) {
  const m = String(id || '').match(new RegExp(`^(.+)-(${NIVEIS.join('|')})$`));
  return m ? { base: m[1], esforco: m[2] } : { base: String(id || ''), esforco: null };
}

/** Níveis de um modelo base do agy, pelos ids disponíveis ("gemini-4-hydrogen-low", ...-high → ["low","high"]). */
export function niveisAgy(base, ids) {
  return NIVEIS.filter((n) => (ids || []).includes(`${base}-${n}`));
}

/** Motor, modelo, reservas e esforço pedido do papel (team.json → esforco.<papel> ou esforco.padrao). */
export function modeloDe(team, papel) {
  const motor = motorDe(team, papel);
  const cfg = normalizarModelos(team.modelos)[motor];
  const modelo = cfg[papel] || cfg.padrao;
  // Esforço do motor (modelos.<motor>.esforcos) vale mais que o global do time; sem nenhum, o padrão do motor (claude/codex: medium).
  const porMotor = cfg.esforcos && typeof cfg.esforcos === 'object' ? cfg.esforcos : {};
  const pedido = porMotor[papel] || team.esforco?.[papel] || porMotor.padrao || team.esforco?.padrao || ESFORCO_PADRAO[motor] || null;
  // Sem esforço explícito, cada id vale como está: no agy o formato antigo já traz o nível no fim ("...-medium").
  return { motor, modelo, reservas: cfg.reservas || [], esforco: NIVEIS.includes(pedido) ? pedido : null };
}

/** Binário do OpenCode: AGY_SDLC_OPENCODE_BIN (testes), o .exe do npm global no Windows, ou "opencode" no PATH. */
export function opencodeBin() {
  if (process.env.AGY_SDLC_OPENCODE_BIN) return process.env.AGY_SDLC_OPENCODE_BIN.split('|');
  if (process.platform === 'win32') {
    const exe = join(process.env.APPDATA || '', 'npm', 'node_modules', 'opencode-ai', 'bin', 'opencode.exe');
    if (existsSync(exe)) return [exe];
  }
  return ['opencode'];
}

/**
 * Como abrir o motor em modo ACP: comando, argumentos e ambiente.
 * OpenCode: sem --agent no ACP (a persona vai no prompt) e com permissões em "perguntar", para a política do hub decidir.
 */
export function acpDe(motor, persona, servidor = null, { chavesApi = false } = {}) {
  const envAgente = { CI: 'true', npm_config_yes: 'true' };
  // Claude Code e Codex: o adaptador ACP oficial, aberto por `node <pacote>/dist/index.js` (adaptadores.mjs). A persona vai no prompt.
  if (MOTORES_ADAPTADOR.includes(motor)) return { cmd: comandoDoAdaptador(motor), args: [], env: { ...envAgente, ...envDoAdaptador(motor), ...envRemovidoDoAdaptador(chavesApi) } };
  if (motor === 'opencode') {
    // A SPEC e o resultado.json ficam no repo principal, fora do worktree: a política do hub libera só o que é do papel.
    const env = { ...envOpencodeTime(), ...envAgente };
    const args = [];
    // Com servidor: a mesma sessão fica exposta em 127.0.0.1, com senha (sem ela o servidor responde 401).
    if (servidor) { args.push('--port', String(servidor.porta), '--hostname', '127.0.0.1'); env.OPENCODE_SERVER_PASSWORD = servidor.senha; }
    return { cmd: [...opencodeBin(), 'acp'], args, env };
  }
  return { cmd: [...agyBin(), 'acp'], args: ['--agent', persona], env: envAgente };
}

/**
 * Ambiente do OpenCode como agente do time (ACP do hub e a conversa reaberta no Estúdio):
 * - comando, edição, rede e pasta externa em "perguntar" (no ACP quem responde é a política do hub);
 * - MCPs da config global do usuário desligados (o papel recebe só os dele, pela sessão);
 * - sem as instruções e skills pessoais do usuário (~/.claude/CLAUDE.md, skills externas); o AGENTS.md do projeto vale;
 * - sem compartilhar sessão nem se atualizar sozinho.
 */
export function envOpencodeTime() {
  const config = {
    permission: { bash: 'ask', edit: 'ask', webfetch: 'ask', websearch: 'ask', external_directory: 'ask' },
    mcp: mcpsGlobaisDesligados(),
  };
  return { OPENCODE_CONFIG_CONTENT: JSON.stringify(config), OPENCODE_DISABLE_CLAUDE_CODE: '1', OPENCODE_DISABLE_EXTERNAL_SKILLS: '1', OPENCODE_DISABLE_SHARE: '1', OPENCODE_DISABLE_AUTOUPDATE: '1' };
}

/** Arquivo (na pasta do run, fora do que o navegador recebe) com o endereço e a senha do servidor do OpenCode. */
export const ARQ_SERVIDOR_OC = 'opencode-servidor.json';

/**
 * Os MCPs da config global do OpenCode do usuário (~/.config/opencode/opencode.json[c]), desligados. O 2.x os guarda em `mcp.servers` (com `disabled`) e
 * ainda lê os do formato antigo, soltos em `mcp` (com `enabled`). Ele só respeita entrada completa: `{ enabled: false }` sozinho era ignorado, e cada
 * agente subia todos. O comando `true` nunca roda, e nada da entrada do usuário (chaves, cabeçalhos) vai para o ambiente do agente.
 */
export function mcpsGlobaisDesligados() {
  const dir = process.env.AGY_SDLC_OPENCODE_CONFIG_DIR || join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'opencode');
  const soltos = {}; const servers = {};
  for (const arq of ['opencode.json', 'opencode.jsonc', 'config.json']) {
    const mcp = lerJsonc(join(dir, arq))?.mcp; // o OpenCode aceita comentário e vírgula sobrando
    const novo = !!mcp?.servers && typeof mcp.servers === 'object' && !mcp.servers.type; // no formato antigo, `servers` podia ser o nome de um MCP
    for (const [n, v] of Object.entries(mcp || {})) if (v && typeof v === 'object' && !(novo && (n === 'servers' || n === 'timeout'))) soltos[n] = { type: 'local', command: ['true'], enabled: false };
    if (novo) for (const n of Object.keys(mcp.servers)) servers[n] = { type: 'local', command: ['true'], disabled: true };
  }
  return { ...soltos, ...(Object.keys(servers).length ? { servers } : {}) };
}

/** Ferramentas MCP chamadas por um código do `execute` do OpenCode 2.x ("tools.batuta.entregar_resultado(...)" → "tools.batuta.entregar_resultado"): só os nomes, até 3. */
export function chamadasDoCodigo(codigo) {
  const nomes = [...new Set([...String(codigo).matchAll(/\btools\.([A-Za-z_][\w.]*)\s*\(/g)].map((m) => `tools.${m[1]}`))];
  return nomes.slice(0, 3).join(', ').slice(0, 120);
}

/** Texto da persona (sem o cabeçalho YAML), para o motor que não carrega personas por nome. */
export function textoPersona(persona) {
  const arq = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'agy-plugin', 'agents', `${persona}.md`);
  try {
    const texto = readFileSync(arq, 'utf8').replace(/^---[\s\S]*?---\s*/, '').trim();
    // As skills são do plugin do agy. O Codex saía procurando o arquivo pelo disco e batia na política.
    return /\bskill\b/i.test(texto) ? `${texto}\n\nAs skills citadas acima só existem no agy. Nesta sessão vale o que está escrito aqui: não procure os arquivos delas.` : texto;
  } catch { return ''; }
}
