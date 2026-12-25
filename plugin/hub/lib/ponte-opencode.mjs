// Ponte do OpenCode 2.x como orquestrador (W10). O OpenCode não chama hook antes da ferramenta, mas o servidor dele pede
// permissão antes de cada ação (evento `permission.asked`) e só segue com a resposta `once` ou `reject`. Aqui cada pedido
// vira a MESMA entrada de hook de Claude e Codex (ponte-tui.mjs → executarPonte → política do papel), e os outros eventos
// viram os passos que o Estúdio já acompanha (início, pedido do dono, ferramenta, fim de turno).
// Sem E/S de rede: quem escuta o servidor e manda a resposta é hub/ponte-opencode.mjs. Formatos medidos no OpenCode 2.4.5.
import { isAbsolute, join } from 'node:path';
import { executarPonte } from './ponte-tui.mjs';

/** Regra da sessão do orquestrador: tudo pede permissão. Vale por cima das regras liberadas do agente do dono. */
export const REGRAS_DA_SESSAO = [{ action: '*', resource: '*', effect: 'ask' }];

const BUSCAS = { glob: 'Glob', grep: 'Grep', list: 'LS' };
const noCwd = (p, cwd) => (typeof p === 'string' && p && !isAbsolute(p) && cwd ? join(cwd, p) : p);
const pre = (cwd, tool_name, tool_input) => ({ hook_event_name: 'PreToolUse', tool_name, tool_input, cwd });

/** Nome da ferramenta MCP no formato da política (`mcp__servidor__ferramenta`), ou null se o servidor não é um dos conhecidos. */
function nomeMcp(acao, mcps = []) {
  const servidor = [...mcps].sort((a, b) => b.length - a.length).find((s) => acao.startsWith(`${s}_`) && acao.length > s.length + 1);
  return servidor ? `mcp__${servidor}__${acao.slice(servidor.length + 1)}` : null;
}

/**
 * Pedido de permissão do OpenCode → entradas de PreToolUse (uma por arquivo, numa edição de vários), ou `{ negar }` para
 * o que nunca passa. `chamada` é a ferramenta que originou o pedido (`{ nome, input }`), quando conhecida: o pedido traz o
 * comando em pedaços, e a política precisa do comando inteiro.
 * @param {{action:string, resources?:string[], metadata?:object}} pedido
 * @param {{nome?:string, input?:object}|null} chamada
 * @param {{cwd:string, mcps?:string[]}} o
 */
export function entradasDoPedido(pedido, chamada, o) {
  const cwd = o?.cwd;
  const acao = String(pedido?.action || '');
  const recursos = Array.isArray(pedido?.resources) ? pedido.resources.map(String) : [];
  const input = chamada?.input && typeof chamada.input === 'object' ? chamada.input : {};
  if (acao === 'subagent') return { negar: 'o orquestrador não abre subagente no OpenCode: delegue ao time pelo hub (HUB stage, HUB orquestrar).' };
  if (acao === 'shell') return [pre(cwd, 'Bash', { command: typeof input.command === 'string' && input.command ? input.command : recursos.join(' && ') })];
  if (acao === 'edit') {
    if (typeof input.path === 'string' && typeof input.content === 'string') return [pre(cwd, 'Write', { file_path: noCwd(input.path, cwd), content: input.content })];
    const arquivos = (Array.isArray(pedido?.metadata?.files) ? pedido.metadata.files.map((f) => f?.file) : []).filter((f) => typeof f === 'string' && f);
    return (arquivos.length ? arquivos : recursos).map((f) => pre(cwd, 'Edit', { file_path: noCwd(f, cwd) }));
  }
  if (acao === 'read') return (typeof input.path === 'string' ? [input.path] : recursos).map((f) => pre(cwd, 'Read', { file_path: noCwd(f, cwd) }));
  if (BUSCAS[acao]) return [pre(cwd, BUSCAS[acao], BUSCAS[acao] === 'LS' ? { file_path: noCwd(input.path ?? recursos[0], cwd) } : { path: noCwd(input.path ?? recursos[0], cwd), pattern: input.pattern })];
  if (acao === 'webfetch') return [pre(cwd, 'WebFetch', { url: input.url ?? recursos[0] })];
  if (acao === 'websearch') return [pre(cwd, 'WebSearch', {})];
  // MCP de servidor conhecido leva o nome da política; o resto vai como está (a política nega o que não reconhece).
  return [pre(cwd, nomeMcp(acao, o?.mcps) || acao, input)];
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
 * mandar ao servidor, senão null. Eventos de outras sessões do mesmo servidor não são tocados.
 * @param {{sessao:string, cwd:string, arqPonte:string, mcps?:string[], executar?:Function}} o
 */
export function criarTradutor(o) {
  const executar = o.executar || executarPonte;
  const hook = (entrada) => executar(JSON.stringify({ session_id: o.sessao, ...entrada }), o.arqPonte);
  const chamadas = new Map(); // id da chamada → { nome, input }
  let ultimaFala = '';
  const esquecer = () => { if (chamadas.size > 400) for (const k of [...chamadas.keys()].slice(0, 200)) chamadas.delete(k); };
  const posFerramenta = (c, falhou, saida) => {
    const p = entradasDoPedido({ action: acaoDaFerramenta(c.nome), resources: [] }, c, o);
    const base = Array.isArray(p) && p[0] ? p[0] : { tool_name: c.nome || '', tool_input: c.input || {} };
    hook({ hook_event_name: 'PostToolUse', tool_name: base.tool_name, tool_input: base.tool_input, cwd: o.cwd, tool_response: falhou ? { is_error: true, saida } : {} });
  };
  return {
    /** Registra o início da sessão na ponte (o id que o Estúdio guarda para retomar). */
    iniciar(fonte = 'startup') { hook({ hook_event_name: 'SessionStart', source: fonte, cwd: o.cwd }); },
    evento(e) {
      const d = e?.data;
      if (!d || d.sessionID !== o.sessao) return null;
      switch (e.type) {
        case 'session.tool.input.started': chamadas.set(d.id, { nome: d.name, input: {} }); esquecer(); return null;
        case 'session.tool.called': chamadas.set(d.id, { nome: chamadas.get(d.id)?.nome, input: d.input }); return null;
        case 'permission.asked': {
          const entradas = entradasDoPedido(d, chamadas.get(d.source?.id) || null, o);
          const corpo = Array.isArray(entradas) ? respostaDaPonte(entradas.map(hook)) : { decision: 'reject', message: `agy-sdlc: ${entradas.negar}` };
          return { sessionID: d.sessionID, requestID: d.id, corpo };
        }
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
  if (n === 'write' || n === 'edit' || n === 'patch') return 'edit';
  return n;
}
