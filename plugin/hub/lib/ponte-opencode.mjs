// Ponte do OpenCode 2.x como orquestrador (W10). O OpenCode não chama hook antes da ferramenta, mas o servidor dele pede
// permissão antes de cada ação (evento `permission.asked`) e só segue com a resposta `once` ou `reject`. Aqui cada pedido
// vira a MESMA entrada de hook de Claude e Codex (ponte-tui.mjs → executarPonte → política do papel), e os outros eventos
// viram os passos que o Estúdio já acompanha (início, pedido do dono, ferramenta, fim de turno).
// Sem E/S de rede: quem escuta o servidor e manda a resposta é hub/ponte-opencode.mjs. Formatos medidos no OpenCode 2.4.5.
import { realpathSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { executarPonte } from './ponte-tui.mjs';

/** Regra da sessão do orquestrador: tudo pede permissão. Vale por cima das regras liberadas do agente do dono. */
export const REGRAS_DA_SESSAO = [{ action: '*', resource: '*', effect: 'ask' }];

const BUSCAS = { glob: 'Glob', grep: 'Grep', list: 'LS' };
/** Ações internas do OpenCode que não leem arquivo, não escrevem nem rodam comando (como as INTERNAS da ponte-tui). */
const INTERNAS_OC = new Set(['question', 'todowrite', 'todoread']);
const noCwd = (p, cwd) => (typeof p === 'string' && p && !isAbsolute(p) && cwd ? join(cwd, p) : p);
const normal = (p, cwd) => resolve(String(noCwd(p, cwd)));
const pre = (cwd, tool_name, tool_input) => ({ hook_event_name: 'PreToolUse', tool_name, tool_input, cwd });

/** Nome da ferramenta MCP no formato da política (`mcp__servidor__ferramenta`), ou null se o servidor não é um dos conhecidos. */
function nomeMcp(acao, mcps = []) {
  const servidor = [...mcps].sort((a, b) => b.length - a.length).find((s) => acao.startsWith(`${s}_`) && acao.length > s.length + 1);
  return servidor ? `mcp__${servidor}__${acao.slice(servidor.length + 1)}` : null;
}

/** Arquivos que o pedido declara (resources e metadata.files), resolvidos na pasta da sessão, sem repetição. */
function declarados(pedido, cwd) {
  const recursos = Array.isArray(pedido?.resources) ? pedido.resources : [];
  const arquivos = Array.isArray(pedido?.metadata?.files) ? pedido.metadata.files.map((f) => f?.file) : [];
  return [...new Set([...recursos, ...arquivos].filter((f) => typeof f === 'string' && f && f !== '*').map((f) => normal(f, cwd)))];
}
/**
 * O comando alcança o servidor do OpenCode do orquestrador? Com a senha dele o agente responderia aos próprios pedidos de
 * permissão ou trocaria a regra da sessão. O servidor roda em `--stdio`, que tira a senha do ambiente do shell; ela fica
 * no ambiente inicial dos processos do OpenCode (/proc/<pid>/environ). Negado por texto, antes da política: /proc, o nome
 * da senha, a listagem do ambiente, as rotas de sessão e permissão e a porta do servidor. É filtro de texto (aspas e
 * barras invertidas são tiradas antes), não garantia: quem fecha o que escapar é a vigia de hub/ponte-opencode.mjs.
 */
export function alcancaOServidor(comando, porta) {
  const bruto = String(comando || '');
  const c = `${bruto}\n${bruto.replace(/['"\\]|\$\{?IFS\}?/g, '')}`;
  const INICIO = '(^|[;&|(\\n`]|\\$\\()\\s*';
  if (/OPENCODE_(SERVER_)?PASSWORD/i.test(c)) return true;
  if (/\benviron\b/.test(c)) return true;
  if (/(^|[\s=<>(:,;|&`])\/proc(\/|\s|$)/.test(c) || /(^|[\s=<>(:,;|&`])proc\/[^\s/]+\//.test(c)) return true;
  // Primeiro pedaço de um caminho absoluto com curinga que casa com "proc" (/pr?c, /p*, /*).
  for (const m of c.matchAll(/(?:^|[\s=<>(:,;|&`])\/([^/\s]*[*?[][^/\s]*)/g)) {
    try { if (new RegExp(`^${m[1].replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`).test('proc')) return true; } catch { return true; }
  }
  if (new RegExp(`${INICIO}(printenv|export\\s+-p|declare\\s+-[xp]|set)\\b`).test(c)) return true;
  if (new RegExp(`${INICIO}env\\s*($|[;&|)>\\n])`).test(c)) return true; // `env` puro lista o ambiente; `env A=1 cmd` roda um comando
  if (/process\.env\b(?!\.[A-Za-z_])|\bENV\.to_h\b|getenv\(\)/.test(c)) return true;
  if (/\/api\/(session|permission|event)\b/.test(c)) return true;
  if (porta && new RegExp(`(^|[^0-9])${Number(porta)}([^0-9]|$)`).test(c) && /(127\.0\.0\.1|localhost|\[?::1\]?|0\.0\.0\.0)/i.test(c)) return true;
  return false;
}

const NEGA_SERVIDOR = 'alcança o processo ou o servidor do OpenCode do orquestrador (senha, ambiente do processo, rotas ou porta dele): negado.';
/** Caminho dentro de /proc (o ambiente inicial dos processos guarda a senha do servidor), seguindo link quando existe. */
function caminhoDoProcesso(p, cwd) {
  if (typeof p !== 'string' || !p) return false;
  let real = normal(p, cwd);
  try { real = realpathSync(real); } catch { /* não existe: vale o caminho resolvido */ }
  return real === '/proc' || real.startsWith('/proc/');
}
/** URL que alcança o servidor do OpenCode: máquina local na porta dele, ou as rotas de sessão, permissão e eventos. */
function urlDoServidor(url, porta) {
  const u = String(url || '');
  if (/\/api\/(session|permission|event)\b/.test(u)) return true;
  let h = null; try { h = new URL(u); } catch { return false; }
  const local = /^(localhost|127(\.\d+){3}|\[?::1\]?|0\.0\.0\.0|\[?::\]?)$/i.test(h.hostname);
  return local && !!porta && String(h.port || (h.protocol === 'https:' ? 443 : 80)) === String(porta);
}

const NAO_CONFERE ='o arquivo da chamada não confere com o arquivo do pedido de permissão.';

/**
 * Pedido de permissão do OpenCode → entradas de PreToolUse, ou `{ negar }` para o que não passa. `chamada` é a ferramenta
 * que originou o pedido (`{ nome, input }`), quando conhecida: o pedido traz o comando em pedaços e sem a pasta, e a
 * política precisa do comando inteiro e da pasta. Falha fechada: o que não se reconhece ou não se consegue conferir é negado.
 * @param {{action:string, resources?:string[], metadata?:object}} pedido
 * @param {{nome?:string, input?:object}|null} chamada
 * @param {{cwd:string, mcps?:string[], porta?:number}} o
 */
export function entradasDoPedido(pedido, chamada, o) {
  const cwd = o?.cwd;
  const acao = String(pedido?.action || '');
  const input = chamada?.input && typeof chamada.input === 'object' ? chamada.input : null;
  if (acao === 'subagent') return { negar: 'o orquestrador não abre subagente no OpenCode: delegue ao time pelo hub.' };
  if (INTERNAS_OC.has(acao)) return [pre(cwd, 'TodoWrite', {})];
  if (acao === 'shell') {
    // A política lê os caminhos do comando a partir da pasta da sessão: comando em outra pasta escaparia dela.
    if (!input || typeof input.command !== 'string' || !input.command) return { negar: 'comando sem a chamada de origem: a pasta e o texto inteiro não podem ser conferidos. Repita o comando.' };
    if (input.workdir != null && (!isAbsolute(String(input.workdir)) || normal(input.workdir, cwd) !== normal(cwd, cwd))) return { negar: 'o orquestrador só roda comando na pasta do projeto: use o caminho dentro do comando, sem trocar de pasta.' };
    if (alcancaOServidor(input.command, o?.porta)) return { negar: `o comando ${NEGA_SERVIDOR}` };
    return [pre(cwd, 'Bash', { command: input.command })];
  }
  if (acao === 'edit') {
    // A política confere o conteúdo novo (scripts, intent, chaves do dono): só passa a escrita do arquivo inteiro.
    if (chamada?.nome !== 'write' || typeof input?.path !== 'string' || typeof input?.content !== 'string') return { negar: 'no OpenCode o orquestrador grava arquivo só pela ferramenta write, com o conteúdo inteiro (a política confere o texto novo).' };
    const decl = declarados(pedido, cwd);
    if (decl.length && (decl.length !== 1 || decl[0] !== normal(input.path, cwd))) return { negar: NAO_CONFERE };
    return [pre(cwd, 'Write', { file_path: noCwd(input.path, cwd), content: input.content })];
  }
  if (acao === 'read') {
    const decl = declarados(pedido, cwd);
    if ([input?.path, ...decl].some((f) => caminhoDoProcesso(f, cwd))) return { negar: `a leitura ${NEGA_SERVIDOR}` };
    if (typeof input?.path === 'string') {
      if (decl.length && (decl.length !== 1 || decl[0] !== normal(input.path, cwd))) return { negar: NAO_CONFERE };
      return [pre(cwd, 'Read', { file_path: noCwd(input.path, cwd) })];
    }
    if (!decl.length) return { negar: 'leitura sem arquivo declarado.' };
    return decl.map((f) => pre(cwd, 'Read', { file_path: f }));
  }
  if (BUSCAS[acao]) {
    // A raiz da busca vem da chamada (o pedido traz o padrão, não a pasta); sem pasta, a ferramenta busca na do projeto.
    if (!input) return { negar: 'busca sem a chamada de origem: a pasta não pode ser conferida. Repita a busca.' };
    const onde = typeof input.path === 'string' && input.path ? noCwd(input.path, cwd) : cwd;
    // Raiz que é, ou contém, /proc (a busca desce nela), ou padrão absoluto que aponta para lá.
    const padrao = String(input.pattern || '');
    if (caminhoDoProcesso(onde, cwd) || normal(onde, cwd) === '/' || (isAbsolute(padrao) && alcancaOServidor(`ls ${padrao}`, null))) return { negar: `a busca ${NEGA_SERVIDOR}` };
    return [pre(cwd, BUSCAS[acao], BUSCAS[acao] === 'LS' ? { file_path: onde } : { path: onde, pattern: input.pattern })];
  }
  if (acao === 'webfetch') {
    const url = input?.url ?? pedido?.resources?.[0];
    if (urlDoServidor(url, o?.porta)) return { negar: `o endereço ${NEGA_SERVIDOR}` };
    return [pre(cwd, 'WebFetch', { url })];
  }
  if (acao === 'websearch') return [pre(cwd, 'WebSearch', {})];
  // MCP só de servidor conhecido (a política ainda decide pela lista do papel); qualquer outra ação é negada aqui.
  const mcp = nomeMcp(acao, o?.mcps);
  if (mcp) return [pre(cwd, mcp, input || {})];
  return { negar: `ferramenta ou servidor MCP não reconhecido pelo hub: ${acao.slice(0, 80)}.` };
}

/**
 * Respostas da ponte (uma por entrada) → corpo da resposta ao OpenCode. Só libera com `allow` explícito em TODAS; nunca
 * `always` (o OpenCode guardaria o padrão do comando e deixaria de perguntar). O motivo da negação chega ao agente.
 */
export function respostaDaPonte(resultados) {
  if (!Array.isArray(resultados) || !resultados.length) return { decision: 'reject', message: 'agy-sdlc: pedido sem ação reconhecida; negado (política do hub).' };
  for (const r of resultados) {
    if (r?.codigo !== 0) return { decision: 'reject', message: r?.erro || 'agy-sdlc: ponte da política indisponível; ferramenta negada' };
    let h = null;
    try { h = JSON.parse(r.saida).hookSpecificOutput; } catch { h = null; }
    if (h?.permissionDecision !== 'allow') return { decision: 'reject', message: h?.permissionDecisionReason || 'agy-sdlc: negado (política do hub).' };
  }
  return { decision: 'once' };
}

/**
 * Tradutor dos eventos de UMA sessão do OpenCode. `evento(e)` devolve `{ sessionID, requestID, corpo }` quando há resposta a
 * mandar ao servidor, `{ violacao }` quando uma permissão foi liberada por fora da ponte, senão null. Eventos de outras sessões do mesmo servidor não são tocados.
 * @param {{sessao:string, cwd:string, arqPonte:string, mcps?:string[], porta?:number, executar?:Function, aoNegar?:Function}} o
 */
export function criarTradutor(o) {
  const executar = o.executar || executarPonte;
  const hook = (entrada) => executar(JSON.stringify({ session_id: o.sessao, ...entrada }), o.arqPonte);
  const chamadas = new Map(); // id da chamada → { nome, input }
  let ultimaFala = '';
  const liberados = new Set(); // pedidos que a ponte liberou e cuja confirmação ainda não chegou
  const esquecer = () => { if (chamadas.size > 400) for (const k of [...chamadas.keys()].slice(0, 200)) chamadas.delete(k); };
  const posFerramenta = (c, falhou, saida) => {
    const p = entradasDoPedido({ action: acaoDaFerramenta(c.nome), resources: [] }, c, o);
    const base = Array.isArray(p) && p[0] ? p[0] : { tool_name: String(c.nome || ''), tool_input: {} };
    hook({ hook_event_name: 'PostToolUse', tool_name: base.tool_name, tool_input: base.tool_input, cwd: o.cwd, tool_response: falhou ? { is_error: true, saida } : {} });
  };
  return {
    /** Registra o início da sessão na ponte (o id que o Estúdio guarda para retomar). */
    iniciar(fonte = 'startup') { hook({ hook_event_name: 'SessionStart', source: fonte, cwd: o.cwd }); },
    evento(e) {
      const d = e?.data;
      if (!d || d.sessionID !== o.sessao) return null;
      switch (e.type) {
        case 'session.tool.input.started': chamadas.set(d.id, { nome: d.name, input: null }); esquecer(); return null;
        case 'session.tool.called': chamadas.set(d.id, { nome: chamadas.get(d.id)?.nome, input: d.input }); return null;
        case 'permission.asked': {
          const entradas = entradasDoPedido(d, chamadas.get(d.source?.id) || null, o);
          const corpo = Array.isArray(entradas) ? respostaDaPonte(entradas.map(hook)) : { decision: 'reject', message: `agy-sdlc: ${entradas.negar}` };
          if (!Array.isArray(entradas)) {
            // Negado aqui, sem passar pela política: quem chamou registra (a política só registra o que ela decide).
            const c = chamadas.get(d.source?.id)?.input;
            const alvo = String(c?.command ?? c?.path ?? c?.url ?? (Array.isArray(d.resources) ? d.resources.join(' ') : '')).slice(0, 300);
            try { o.aoNegar?.({ ferramenta: String(d.action || '').slice(0, 80), alvo, motivo: entradas.negar }); } catch { /* o registro não muda a resposta */ }
          }
          if (corpo.decision === 'once') liberados.add(d.id);
          return { sessionID: d.sessionID, requestID: d.id, corpo };
        }
        case 'permission.replied':
          // Liberação que a ponte não deu (alguém respondeu pela tela ou pela API do servidor): a política foi contornada.
          if (d.reply === 'reject' || liberados.delete(d.requestID)) return null;
          return { violacao: `permissão liberada por fora da ponte do hub (${String(d.reply).slice(0, 20)}, pedido ${String(d.requestID).slice(0, 60)})` };
        case 'session.tool.succeeded': { const c = chamadas.get(d.id); if (c) posFerramenta(c, false, ''); chamadas.delete(d.id); return null; }
        case 'session.tool.failed': {
          const c = chamadas.get(d.id); chamadas.delete(d.id);
          if (c && d.error?.type !== 'permission.rejected') posFerramenta(c, true, String(d.error?.message || '').slice(0, 600)); // a negação já foi registrada no pedido
          return null;
        }
        case 'session.inbox.enqueued': if (d.item?.type === 'user') hook({ hook_event_name: 'UserPromptSubmit', prompt: String(d.item.payload?.text || ''), cwd: o.cwd }); return null;
        case 'session.text.ended': ultimaFala = String(d.text || ''); return null;
        case 'session.execution.succeeded': hook({ hook_event_name: 'Stop', last_assistant_message: ultimaFala, cwd: o.cwd }); ultimaFala = ''; return null;
        default: return null;
      }
    },
  };
}

/** Nome da ferramenta do OpenCode → ação do pedido de permissão correspondente (para o registro do passo). */
function acaoDaFerramenta(nome) {
  const n = String(nome || '').toLowerCase();
  return n === 'write' ? 'edit' : n;
}
