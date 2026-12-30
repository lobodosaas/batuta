// Ponte de hooks da TUI de Claude Code e Codex (E4/E6): o hook PreToolUse de cada harness chama a MESMA política do ACP
// (policy.mjs → decidir), e os outros hooks viram os passos que o laço da TUI acompanha (pedido, ferramenta, fim de turno).
// Os dois harnesses mandam o mesmo formato no stdin: { hook_event_name, session_id, transcript_path, cwd, tool_name, tool_input, ... }.
import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { decidir } from './policy.mjs';
import { explicarNegacao } from './aviso-negacao.mjs';
import { anexarJsonl, lerJson, lerJsonl } from './util.mjs';
import { mascarar } from './mascarar.mjs';
import { registrarNegacao } from './negacoes.mjs';

/** Ferramentas internas do harness que não leem arquivo, não escrevem nem rodam comando: passam sem a política. */
export const INTERNAS = new Set([
  'TodoWrite', 'TodoRead', 'Task', 'Agent', 'ToolSearch', 'ExitPlanMode', 'EnterPlanMode', 'TaskOutput', 'TaskStop', 'KillShell', 'BashOutput',
  'update_plan', 'spawn_agent', 'wait', 'send_input', 'close_agent',
]);
const SHELL = /^(Bash|PowerShell|shell|exec_command|local_shell|container\.exec|unified_exec)$/i;
const LEITURA = /^(Read|NotebookRead|LS|view_image)$/;
const BUSCA = /^(Glob|Grep)$/;
const ESCRITA = /^(Write|Edit|MultiEdit|NotebookEdit)$/;
const PATCH = /^(apply_patch|Edit|Write)$/;

/** Caminhos de um patch do Codex: "*** Add File: x", "*** Update File: x", "*** Delete File: x", "*** Move to: y". */
export function caminhosDoPatch(texto) {
  const out = [];
  for (const l of String(texto || '').split(/\r?\n/)) {
    const m = /^\*\*\*\s+(Add|Update|Delete) File:\s*(.+?)\s*$/.exec(l) || /^\*\*\*\s+(Move) to:\s*(.+?)\s*$/.exec(l);
    if (m) out.push({ op: m[1].toLowerCase(), caminho: m[2] });
  }
  return out;
}

/** Texto do patch no tool_input do Codex (o nome do campo varia entre versões). */
const textoDoPatch = (i) => (typeof i === 'string' ? i : [i?.patch, i?.input, i?.command, i?.content].find((x) => typeof x === 'string' && /\*\*\*\s+(Begin Patch|Add File|Update File|Delete File)/.test(x)) || '');
/** Prefixo sem curinga de um padrão de glob ("C:/x/**\/*.js" → "C:/x"). */
const semCuringa = (p) => String(p).split(/[*?[{]/)[0].replace(/[\\/][^\\/]*$/, '') || String(p);

/**
 * Pedido do hook → pedido no formato do session/request_permission (o que `decidir` entende), ou { interna } para as
 * ferramentas internas. Ferramenta que não se reconhece vai como está: a política nega (padrao-negar).
 */
export function pedidoDoHook(entrada) {
  const nome = String(entrada?.tool_name || '');
  const i = entrada?.tool_input && typeof entrada.tool_input === 'object' ? entrada.tool_input : (typeof entrada?.tool_input === 'string' ? { command: entrada.tool_input } : {});
  if (INTERNAS.has(nome)) return { interna: true, nome };
  if (/^mcp__/i.test(nome)) return { req: { toolCall: { name: nome, title: nome, rawInput: i } } };
  // Write/Edit com file_path gravam NESSE arquivo: o conteúdo é dado, não patch. Só o apply_patch, ou Edit/Write sem caminho
  // (o Codex), leva os caminhos no texto. Sem isto, um "*** Add File: docs/x" no conteúdo trocava o arquivo conferido.
  const temCaminho = typeof (i.file_path ?? i.notebook_path) === 'string';
  const patch = PATCH.test(nome) && !(temCaminho && ESCRITA.test(nome)) ? textoDoPatch(entrada?.tool_input) : '';
  if (patch) {
    const ps = caminhosDoPatch(patch);
    const apaga = ps.some((p) => p.op === 'delete');
    return { req: { toolCall: { name: nome, kind: apaga ? 'delete' : 'edit', title: nome, locations: ps.map((p) => ({ path: p.caminho })) } } };
  }
  if (SHELL.test(nome)) return { req: { toolCall: { name: nome, kind: 'execute', title: nome, rawInput: { command: i.command ?? i.cmd ?? i.argv ?? '' } } } };
  if (LEITURA.test(nome)) return { req: { toolCall: { name: nome, kind: 'read', title: nome, rawInput: { file_path: i.file_path ?? i.notebook_path ?? i.path } } } };
  if (BUSCA.test(nome)) {
    const p = i.path ?? (/^([a-zA-Z]:)?[\\/]/.test(String(i.pattern || '')) ? semCuringa(i.pattern) : undefined);
    return { req: { toolCall: { name: nome, kind: 'search', title: nome, rawInput: p ? { path: p } : {} } } };
  }
  if (ESCRITA.test(nome)) return { req: { toolCall: { name: nome, kind: 'edit', title: nome, rawInput: { file_path: i.file_path ?? i.notebook_path, content: i.content, old_string: i.old_string, new_string: i.new_string, replace_all: i.replace_all, edits: i.edits } } } }; // o texto novo vai junto: o papel orquestrador confere o intent e o team.json por ele
  if (nome === 'WebFetch') return { req: { toolCall: { name: nome, kind: 'fetch', title: nome, rawInput: { url: i.url } } } };
  if (nome === 'WebSearch' || nome === 'web_search') return { req: { toolCall: { name: 'search_web', kind: 'fetch', title: nome, rawInput: {} } } };
  return { req: { toolCall: { name: nome, kind: 'other', title: nome, rawInput: i } } };
}

/** Decisão da política para um PreToolUse. `ctx` = { papel, cwd, leitura, escrita, mcp, rede, ... } (o mesmo do ACP). */
export function decidirHook(entrada, ctx) {
  const p = pedidoDoHook(entrada);
  if (p.interna) return { decisao: 'permitir', regra: 'ferramenta-interna', ferramenta: p.nome, alvo: '' };
  const d = decidir(p.req, { ...ctx, cwd: ctx.cwd || entrada?.cwd });
  return { decisao: d.decisao, regra: d.regra, ferramenta: String(entrada?.tool_name || d.ferramenta), alvo: d.alvo, ...(d.motivo ? { motivo: d.motivo } : {}) };
}

/** Saída do hook para a decisão: JSON no stdout (os dois harnesses leem hookSpecificOutput). O Codex só precisa da negação. */
export function saidaDoHook(harness, d, ctx) {
  const motivo = `agy-sdlc: ${d.regra}`;
  // O motivo da negação chega ao agente: regra, por quê e o que o papel pode fazer (derivado do ctx da política).
  if (d.decisao !== 'permitir') return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: `${motivo} (política do hub). ${explicarNegacao(d, ctx)}` } });
  if (harness === 'codex') return '';
  return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow', permissionDecisionReason: motivo } });
}

/**
 * Fora do Estúdio a ponte não opina. No Claude em `dontAsk` (modo que a linha de comando do Estúdio impôs e a conversa reaberta repete) o silêncio
 * viraria recusa de tudo o que o dono não listou, sem perguntar: ali ela libera. As regras `deny` do dono seguem valendo por cima.
 */
const saidaForaDoEstudio = (harness, entrada) => (harness !== 'codex' && entrada.permission_mode === 'dontAsk'
  ? JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow', permissionDecisionReason: 'agy-sdlc: conversa fora do Estúdio' } }) : '');

/** Sem a configuração do run toda ferramenta é negada; quem lê (agente e dono) precisa saber a causa e a saída. */
const SAIDA_SEM_PONTE = 'Esta conversa foi aberta com os hooks do Estúdio (--settings em ~/.agy-sdlc/tui), mas a configuração da sessão (ponte.json) não foi achada. Repetir a ferramenta não adianta. Peça ao dono: reabrir pelo card do Estúdio, ou sair e retomar a conversa sem o --settings do Estúdio (claude --resume <id>)';

/**
 * O hook inteiro, sem E/S de processo: { codigo, saida, erro }. Falha fechada: no PreToolUse, qualquer erro (ponte.json
 * ausente, entrada ilegível) nega com código 2. Os outros eventos nunca travam o harness.
 * `foraDoEstudio`: a conversa do orquestrador foi reaberta em outro terminal com o mesmo --settings. Ali quem fala é o dono: nada é negado nem
 * registrado (os eventos entrariam nos passos do card). O papel de agente do time segue com a política.
 */
export function executarPonte(textoEntrada, arqPonte, { foraDoEstudio = false } = {}) {
  let entrada = null;
  try { entrada = JSON.parse(textoEntrada || '{}'); } catch { entrada = null; }
  const evento = entrada?.hook_event_name || '';
  let ponte = null;
  try { ponte = arqPonte ? lerJson(arqPonte, null) : null; } catch { ponte = null; }
  if (foraDoEstudio && entrada && ponte?.ctx?.papel === 'orquestrador') return { codigo: 0, saida: evento === 'PreToolUse' ? saidaForaDoEstudio(ponte.harness, entrada) : '', erro: '' };
  if (evento === 'PreToolUse' || !entrada) {
    if (!ponte?.ctx || !entrada) return { codigo: 2, saida: '', erro: `agy-sdlc: ponte da política indisponível; ferramenta negada${entrada ? `. ${SAIDA_SEM_PONTE}` : ''}` };
    try {
      const d = decidirHook(entrada, ponte.ctx);
      anexarJsonl(ponte.eventosRun, { tipo: 'permissao', ferramenta: d.ferramenta, alvo: d.alvo, decisao: d.decisao, regra: d.regra, via: 'hook', ...(d.decisao !== 'permitir' && d.motivo ? { motivo: mascarar(d.motivo).slice(0, 300) } : {}) });
      if (d.decisao !== 'permitir' && ponte.runDir) registrarNegacao(ponte.runDir, { papel: ponte.ctx.papel, regra: d.regra, alvo: d.alvo }); // W3
      if (d.decisao !== 'permitir') anexarJsonl(ponte.eventos,{ t: Date.now(), ev: 'negado', ferramenta: d.ferramenta, regra: d.regra });
      return { codigo: 0, saida: saidaDoHook(ponte.harness, d, ponte.ctx), erro: '' };
    } catch (e) { return { codigo: 2, saida: '', erro: `agy-sdlc: erro na política (${e.message}); ferramenta negada` }; }
  }
  if (!ponte?.eventos) return { codigo: 0, saida: '', erro: '' };
  try {
    const t = Date.now();
    if (evento === 'SessionStart') anexarJsonl(ponte.eventos, { t, ev: 'inicio', session_id: entrada.session_id || null, fonte: entrada.source || null, transcript: entrada.transcript_path || null });
    else if (evento === 'UserPromptSubmit') anexarJsonl(ponte.eventos, { t, ev: 'prompt', texto: String(entrada.prompt || '').slice(0, 300) });
    else if (evento === 'PostToolUse' || evento === 'PostToolUseFailure') {
      if (entrada.is_interrupt) return { codigo: 0, saida: '', erro: '' }; // o dono ou o hub interrompeu: não é falha da ferramenta
      const r = entrada.tool_response;
      const falhou = evento === 'PostToolUseFailure' || !!(r && typeof r === 'object' && (r.is_error || r.isError || (Number.isInteger(r.exit_code) && r.exit_code !== 0) || r.success === false));
      const passo = { ferramenta: String(entrada.tool_name || ''), titulo: mascarar(tituloDaFerramenta(entrada)).slice(0, 140) };
      const motivo = falhou ? mascarar(motivoDaFalha(entrada)).slice(0, 600) : '';
      anexarJsonl(ponte.eventos, { t, ev: 'ferramenta', ...passo, falhou, saida: motivo });
      // O agente do time tem o worker, que passa os passos para o eventos.jsonl. O orquestrador não tem, e a ponte.jsonl dele zera a cada abertura.
      if (falhou && ponte.ctx?.papel === 'orquestrador' && ponte.eventosRun) anexarJsonl(ponte.eventosRun, { tipo: 'passo', motor: ponte.harness, ...passo, status: 'failed', erro: motivo });
    } else if (evento === 'Stop') anexarJsonl(ponte.eventos, { t, ev: 'fim_turno', texto: typeof entrada.last_assistant_message === 'string' ? entrada.last_assistant_message.slice(-20000) : null, transcript: entrada.transcript_path || null });
  } catch { /* registro falhou: o harness segue */ }
  return { codigo: 0, saida: '', erro: '' };
}

/** Por que a ferramenta falhou, em texto: `error` (Claude Code) ou o que a resposta trouxer (Codex, OpenCode). */
function motivoDaFalha(e) {
  if (typeof e.error === 'string') return e.error;
  const r = e.tool_response || {};
  const texto = [r.saida, r.error, r.stderr, r.output, r.message, r.stdout].find((x) => typeof x === 'string' && x.trim());
  const codigo = Number.isInteger(r.exit_code) && r.exit_code !== 0 ? `Exit code ${r.exit_code}` : '';
  return [codigo, texto].filter(Boolean).join('\n') || JSON.stringify(r);
}

function tituloDaFerramenta(e) {
  const i = e.tool_input && typeof e.tool_input === 'object' ? e.tool_input : {};
  const det = i.description || i.command || i.file_path || i.path || i.pattern || i.url || '';
  return `${e.tool_name || ''}${det ? `: ${String(Array.isArray(det) ? det.join(' ') : det).replace(/\s+/g, ' ')}` : ''}`;
}

/**
 * Eventos da ponte → passos no formato que o laço da TUI já entende (o do transcript do agy):
 * prompt → USER_INPUT; ferramenta → passo; fim_turno → PLANNER_RESPONSE (DONE) com a última resposta.
 * `resposta(transcript)` completa a resposta quando o hook não a trouxe.
 */
export function passosDaPonte(linhas, resposta = () => '') {
  const out = [];
  for (const e of linhas) {
    if (e.ev === 'prompt') out.push({ type: 'USER_INPUT', content: e.texto || '' });
    else if (e.ev === 'ferramenta') out.push({ type: e.ferramenta || 'ferramenta', status: e.falhou ? 'ERROR' : 'DONE', content: e.falhou ? `${e.titulo}\n${e.saida}` : e.titulo, ...(e.falhou ? { erro: e.saida } : {}) });
    else if (e.ev === 'negado') out.push({ type: 'PERMISSAO', status: 'DONE', content: `negado pela política: ${e.ferramenta} (${e.regra})` });
    else if (e.ev === 'fim_turno') out.push({ type: 'PLANNER_RESPONSE', status: 'DONE', content: e.texto ?? resposta(e.transcript) ?? '' });
  }
  return out;
}

export const lerPonte = (arq) => lerJsonl(arq);

/** Última resposta do agente no transcript do Claude Code (assistant/text) ou no rollout do Codex (mensagem do assistant). */
export function ultimaResposta(arq) {
  if (!arq) return '';
  let txt = '';
  try {
    const fd = openSync(arq, 'r');
    try { const tam = fstatSync(fd).size; const n = Math.min(tam, 2_000_000); const b = Buffer.alloc(n); readSync(fd, b, 0, n, tam - n); txt = b.toString('utf8'); } finally { closeSync(fd); }
  } catch { return ''; }
  for (const l of txt.split('\n').reverse()) {
    let e; try { e = JSON.parse(l); } catch { continue; }
    if (e.type === 'assistant' && Array.isArray(e.message?.content)) {
      const t = e.message.content.filter((p) => p.type === 'text').map((p) => p.text).join('\n');
      if (t.trim()) return t;
    }
    const p = e.payload;
    if (e.type === 'response_item' && p?.type === 'message' && p.role === 'assistant') {
      const t = (p.content || []).map((c) => c.text || '').join('\n');
      if (t.trim()) return t;
    }
    if (e.type === 'event_msg' && p?.type === 'agent_message' && p.message) return String(p.message);
  }
  return '';
}
