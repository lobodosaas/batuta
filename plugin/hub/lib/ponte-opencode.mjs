// Ponte do OpenCode 2.x como orquestrador (W10). O OpenCode não chama hook antes da ferramenta, mas o servidor dele pede
// permissão antes de cada ação (evento `permission.asked`) e só segue com a resposta `once` ou `reject`. Aqui cada pedido
// vira a MESMA entrada de hook de Claude e Codex (ponte-tui.mjs → executarPonte → política do papel), e os outros eventos
// viram os passos que o Estúdio já acompanha (início, pedido do dono, ferramenta, fim de turno).
//
// SEM SHELL. A trava do OpenCode é a API do servidor dele, protegida por uma senha que fica no ambiente inicial dos
// processos do OpenCode (/proc/<pid>/environ, medido no 2.4.5): um comando de shell do mesmo usuário a lê e responde aos
// próprios pedidos de permissão. Filtro de texto no comando não segura isso. Por isso o orquestrador OpenCode não roda
// comando: opera pelo canal MCP do hub, como o Antigravity (orquestrador-agy.mjs), mais leitura, busca e escrita de
// arquivo, que rodam dentro do servidor e passam pela política com o caminho conferido.
// Sem E/S de rede: quem escuta o servidor e manda a resposta é hub/ponte-opencode.mjs. Formatos medidos no OpenCode 2.4.5.
import { realpathSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { executarPonte } from './ponte-tui.mjs';

/** Regra da sessão do orquestrador: tudo pede permissão. Vale por cima das regras liberadas do agente do dono. */
export const REGRAS_DA_SESSAO = [{ action: '*', resource: '*', effect: 'ask' }];

const BUSCAS = { glob: 'Glob', grep: 'Grep', list: 'LS' };
/** Ações internas do OpenCode que não leem arquivo, não escrevem nem rodam comando (como as INTERNAS da ponte-tui). */
const INTERNAS_OC = new Set(['question', 'todowrite', 'todoread']);
/** Ferramentas do OpenCode que só rodam depois de um pedido de permissão liberado pela ponte (nome no evento da chamada). */
const COM_PEDIDO = new Set(['shell', 'bash', 'write', 'edit', 'patch', 'apply_patch', 'multiedit', 'read', 'grep', 'glob', 'list', 'webfetch', 'websearch', 'execute', 'subagent', 'task']);
const SEM_SHELL = 'o orquestrador OpenCode não roda comando de shell (a senha do servidor do OpenCode ficaria ao alcance do comando). Use as ferramentas do canal batuta (MCP) para o hub e as de leitura, busca e escrita de arquivo.';
const NAO_CONFERE = 'o arquivo da chamada não confere com o arquivo do pedido de permissão.';
const NEGA_PROCESSO = 'alcança /proc ou a raiz do sistema (o ambiente dos processos guarda a senha do servidor do OpenCode): negado.';

const noCwd = (p, cwd) => (typeof p === 'string' && p && !isAbsolute(p) && cwd ? join(cwd, p) : p);
const normal = (p, cwd) => resolve(String(noCwd(p, cwd)));
const pre = (cwd, tool_name, tool_input) => ({ hook_event_name: 'PreToolUse', tool_name, tool_input, cwd });
const emProc = (p) => p === '/proc' || p.startsWith('/proc/');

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
 * O caminho cai em /proc? Vale o caminho escrito E o caminho real (link seguido): /proc/self/root é a raiz do sistema, e
 * um link do projeto pode apontar para /proc. `raiz: true` (pasta de busca, que desce nas subpastas) nega também a raiz
 * do sistema, que contém /proc.
 */
function caminhoDoProcesso(p, cwd, { raiz = false } = {}) {
  if (typeof p !== 'string' || !p) return false;
  const escrito = normal(p, cwd);
  let real = escrito;
  try { real = realpathSync(escrito); } catch { /* não existe: vale o caminho escrito */ }
  return emProc(escrito) || emProc(real) || (raiz && (escrito === '/' || real === '/'));
}

/** Padrão de busca que sai da pasta da busca: absoluto, ou com `..` em algum pedaço. A pasta é o que a política confere. */
const padraoSai = (padrao) => typeof padrao === 'string' && (isAbsolute(padrao) || /(^|[\\/])\.\.([\\/]|$)/.test(padrao));

/** URL que alcança o servidor do OpenCode: máquina local na porta dele, ou as rotas de sessão, permissão e eventos. */
function urlDoServidor(url, porta) {
  const u = String(url || '');
  if (/\/api\/(session|permission|event)\b/.test(u)) return true;
  let h = null; try { h = new URL(u); } catch { return false; }
  const local = /^(localhost|127(\.\d+){3}|\[?::1\]?|0\.0\.0\.0|\[?::\]?)$/i.test(h.hostname);
  return local && !!porta && String(h.port || (h.protocol === 'https:' ? 443 : 80)) === String(porta);
}

/**
 * Pedido de permissão do OpenCode → entradas de PreToolUse, ou `{ negar }` para o que não passa. `chamada` é a ferramenta
 * que originou o pedido (`{ nome, input }`), quando conhecida: a política precisa do caminho e do conteúdo da chamada.
 * Falha fechada: o que não se reconhece ou não se consegue conferir é negado.
 * @param {{action:string, resources?:string[], metadata?:object}} pedido
 * @param {{nome?:string, input?:object}|null} chamada
 * @param {{cwd:string, mcps?:string[], porta?:number}} o
 */
export function entradasDoPedido(pedido, chamada, o) {
  const cwd = o?.cwd;
  const acao = String(pedido?.action || '');
  const input = chamada?.input && typeof chamada.input === 'object' ? chamada.input : null;
  if (acao === 'subagent') return { negar: 'o orquestrador não abre subagente no OpenCode: delegue ao time pelo hub.' };
  if (acao === 'shell') return { negar: SEM_SHELL };
  if (INTERNAS_OC.has(acao)) return [pre(cwd, 'TodoWrite', {})];
  if (acao === 'edit') {
    // A política confere o conteúdo novo (scripts, intent, chaves do dono): só passa a escrita do arquivo inteiro.
    if (chamada?.nome !== 'write' || typeof input?.path !== 'string' || typeof input?.content !== 'string') return { negar: 'no OpenCode o orquestrador grava arquivo só pela ferramenta write, com o conteúdo inteiro (a política confere o texto novo).' };
    const decl = declarados(pedido, cwd);
    if (decl.length && (decl.length !== 1 || decl[0] !== normal(input.path, cwd))) return { negar: NAO_CONFERE };
    if (caminhoDoProcesso(input.path, cwd)) return { negar: `a escrita ${NEGA_PROCESSO}` };
    return [pre(cwd, 'Write', { file_path: noCwd(input.path, cwd), content: input.content })];
  }
  if (acao === 'read') {
    const decl = declarados(pedido, cwd);
    if ([input?.path, ...decl].some((f) => caminhoDoProcesso(f, cwd))) return { negar: `a leitura ${NEGA_PROCESSO}` };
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
    if (caminhoDoProcesso(onde, cwd, { raiz: true })) return { negar: `a busca ${NEGA_PROCESSO}` };
    // No grep o `pattern` é a expressão procurada; o filtro de arquivos vem em include/glob. No glob o `pattern` é o caminho.
    const filtros = BUSCAS[acao] === 'Grep' ? [input.include, input.glob] : [input.pattern];
    if (filtros.some(padraoSai)) return { negar: 'o padrão da busca sai da pasta da busca (caminho absoluto ou ..): passe a pasta no campo de pasta e o padrão dentro dela.' };
    return [pre(cwd, BUSCAS[acao], BUSCAS[acao] === 'LS' ? { file_path: onde } : { path: onde, pattern: input.pattern })];
  }
  if (acao === 'webfetch') {
    const url = input?.url ?? pedido?.resources?.[0];
    if (urlDoServidor(url, o?.porta)) return { negar: 'o endereço alcança o servidor do OpenCode do orquestrador: negado.' };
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
 * Tradutor dos eventos do servidor OpenCode do orquestrador. `evento(e)` devolve `{ sessionID, requestID, corpo }` quando
 * há resposta a mandar ao servidor, `{ violacao }` quando algo rodou ou foi liberado por fora da ponte (permissão
 * respondida por outro, ferramenta que rodou sem pedido liberado, atividade em outra sessão do mesmo servidor), senão null.
 * @param {{sessao:string, cwd:string, arqPonte:string, mcps?:string[], porta?:number, executar?:Function, aoNegar?:Function}} o
 */
export function criarTradutor(o) {
  const executar = o.executar || executarPonte;
  const hook = (entrada) => executar(JSON.stringify({ session_id: o.sessao, ...entrada }), o.arqPonte);
  const chamadas = new Map(); // id da chamada → { nome, input }
  const liberados = new Set(); // pedidos que a ponte liberou e cuja confirmação ainda não chegou
  const comLiberacao = new Set(); // chamadas com pedido liberado pela ponte
  let ultimaFala = '';
  const esquecer = () => {
    if (chamadas.size > 400) for (const k of [...chamadas.keys()].slice(0, 200)) chamadas.delete(k);
    if (comLiberacao.size > 400) for (const k of [...comLiberacao].slice(0, 200)) comLiberacao.delete(k);
  };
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
      if (!d) return null;
      if (d.sessionID !== o.sessao) {
        // O servidor é só do orquestrador: outra sessão nele (aberta pela tela ou pela API) não tem a regra nem a ponte.
        if (typeof d.sessionID === 'string' && /^(permission\.asked|session\.tool\.|session\.inbox\.enqueued)/.test(String(e.type))) return { violacao: `atividade em outra sessão do servidor do orquestrador (${String(e.type).slice(0, 40)}): o orquestrador usa uma sessão só; para conversa nova, use o Estúdio` };
        return null;
      }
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
          if (corpo.decision === 'once') { liberados.add(d.id); if (d.source?.id) comLiberacao.add(d.source.id); }
          return { sessionID: d.sessionID, requestID: d.id, corpo };
        }
        case 'permission.replied':
          // Liberação que a ponte não deu (alguém respondeu pela tela ou pela API do servidor): a política foi contornada.
          if (d.reply === 'reject' || liberados.delete(d.requestID)) return null;
          return { violacao: `permissão liberada por fora da ponte do hub (${String(d.reply).slice(0, 20)}, pedido ${String(d.requestID).slice(0, 60)})` };
        case 'session.tool.succeeded': {
          const c = chamadas.get(d.id); chamadas.delete(d.id);
          const nome = String(c?.nome || '').toLowerCase();
          // Ferramenta que só roda com pedido e rodou sem a ponte ter liberado: a regra da sessão foi contornada.
          if (COM_PEDIDO.has(nome) && !comLiberacao.delete(d.id)) return { violacao: `a ferramenta ${nome} rodou sem pedido de permissão liberado pela ponte do hub` };
          if (c) posFerramenta(c, false, '');
          return null;
        }
        case 'session.tool.failed': {
          const c = chamadas.get(d.id); chamadas.delete(d.id); comLiberacao.delete(d.id);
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
