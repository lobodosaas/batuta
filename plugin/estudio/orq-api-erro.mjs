// F22: o turno do orquestrador morre com "API Error: Connection lost mid-response" (a conexão caiu no meio da resposta).
// A conversa fica parada na mensagem de erro do assistente e nada a acorda. Este módulo olha o fim da transcrição do Claude
// Code: se a última entrada da conversa é uma mensagem do assistente que começa por "API Error:" e nenhum turno veio depois
// em mais de 2 min, manda UMA vez "continue de onde parou". Cada erro (identificado pela entrada da transcrição) recebe uma
// retomada só; e há um teto por janela, para uma queda que se repete não virar laço. Registra `orquestrador_retomado_api`.
import { closeSync, existsSync, fstatSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { cotaNaTela } from './orq-cota.mjs';
import { loginNaTela } from './orq-estado.mjs';

export const ESPERA_MS = 2 * 60000; // o erro tem de estar parado há tanto tempo
export const TETO_RETOMADAS = 3; // por janela
export const JANELA_MS = 60 * 60000;
const LEITURA_MAX = 400000; // só o fim do arquivo

/** Caminho da transcrição da sessão (~/.claude/projects/<pasta>/<id>.jsonl), ou null. */
export function arquivoDaSessao(sessionId, raiz = join(homedir(), '.claude', 'projects')) {
  if (!/^[0-9a-f-]{36}$/i.test(sessionId || '')) return null;
  try { for (const d of readdirSync(raiz)) { const f = join(raiz, d, `${sessionId}.jsonl`); if (existsSync(f)) return f; } } catch { /* sem pasta */ }
  return null;
}

/** O fim do arquivo como texto (descarta a primeira linha, que pode vir cortada). */
export function fimDoArquivo(arq, max = LEITURA_MAX) {
  const fd = openSync(arq, 'r');
  try {
    const tam = fstatSync(fd).size; const n = Math.min(tam, max);
    const b = Buffer.alloc(n); readSync(fd, b, 0, n, tam - n);
    const t = b.toString('utf8');
    return tam > n ? t.slice(t.indexOf('\n') + 1) : t;
  } finally { closeSync(fd); }
}

const textoDe = (e) => {
  const c = e?.message?.content;
  return typeof c === 'string' ? c : Array.isArray(c) ? c.filter((p) => p?.type === 'text').map((p) => p.text).join('\n') : '';
};

const JANELA_TELA = 1500;
const CODIGO_4XX = /(?:^|[^\d])40[0134](?:[^\d]|$)/;
const ERROS_CODEX = [
  /streamdisconnectedbeforecompletion/,
  /exceededretrylimit.{0,40}laststatus:(?:5\d\d|5xx)/,
  /we'?recurrentlyexperiencinghighdemand.{0,4}whichmaycausetemporaryerrors/,
  /selectedmodelisatcapacity.{0,4}pleasetryadifferentmodel/,
];
const ERROS_AGY = [
  /agentexecutionterminatedduetoerror/,
  /ourserversareexperiencinghightrafficrightnow.{0,4}pleasetryagaininaminute/,
  /⚠️?[^()]{0,120}\(code(?:5\d\d|5xx)\)/,
];
const semAnsi = (texto) => String(texto || '')
  .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
  .replace(/\x1b\[[0-9;?<>=]*[ -/]*[@-~]/g, '');
const compacto = (texto) => semAnsi(texto).replace(/[’‘`]/g, "'").replace(/\s+/g, '').toLowerCase();

const RE_TRABALHO_TELA = /esctointerrupt|esctocancel|reconnecting/;

/** Erro de API no fim da tela do Codex ou do agy (a TUI pode desenhar espaço como movimento: compara sem espaços). */
export function erroDeApiNaTela(tela, harness) {
  if (!tela || (harness !== 'codex' && harness !== 'agy')) return null;
  if (cotaNaTela(tela, harness) || loginNaTela(tela, harness)) return null;
  const limpo = semAnsi(tela);
  const fim = limpo.slice(-JANELA_TELA);
  const c = compacto(fim);
  if (!c) return null;
  const padroes = harness === 'codex' ? ERROS_CODEX : ERROS_AGY;
  // Só o que vem depois da última mensagem de erro é trabalho; "esc to interrupt", "esc to cancel" e
  // "Reconnecting" antes dela são resto do turno.
  let fimErro = -1;
  for (const r of padroes) {
    const g = new RegExp(r.source, r.flags.includes('g') ? r.flags : `${r.flags}g`);
    for (const m of c.matchAll(g)) fimErro = Math.max(fimErro, m.index + m[0].length);
  }
  if (fimErro < 0) return null;
  if (RE_TRABALHO_TELA.test(c.slice(fimErro))) return null;
  let linhaErro = null;
  for (const linha of fim.split(/\r?\n/).reverse()) {
    if (padroes.some((r) => r.test(compacto(linha)))) { linhaErro = linha; break; }
  }
  const achado = String(linhaErro || fim).replace(/\s+/g, ' ').trim();
  if (CODIGO_4XX.test(achado) || /(?:code|status|http)\D{0,3}40[0134]/i.test(fim.replace(/\s+/g, ''))) return null;
  const texto = achado.slice(0, 200);
  return texto ? { texto } : null;
}

/**
 * A última entrada da conversa (usuário ou assistente; metadados da transcrição não contam) é um erro de API do assistente?
 * @returns {{ chave: string, t: number, texto: string } | null}
 */
export function erroDeApiNoFim(textoJsonl) {
  const linhas = String(textoJsonl || '').split('\n').filter(Boolean);
  for (let i = linhas.length - 1; i >= 0; i--) {
    let e; try { e = JSON.parse(linhas[i]); } catch { continue; }
    if (e?.type !== 'user' && e?.type !== 'assistant') continue;
    if (e.type !== 'assistant') return null; // um turno do usuário (ou resultado de ferramenta) veio depois: já há trabalho
    const texto = textoDe(e).trim();
    if (!/^API Error:/i.test(texto)) return null;
    const t = Date.parse(e.timestamp);
    if (!Number.isFinite(t)) return null;
    return { chave: String(e.uuid || e.timestamp), t, texto: texto.slice(0, 200) };
  }
  return null;
}

/**
 * A última fala do orquestrador pede algo ao dono? Olha só o fim dela (o pedido vem por último). Transcrição que não dá para
 * ler devolve null: quem chama decide.
 */
export function pedidoNoFim(textoJsonl) {
  for (const l of String(textoJsonl || '').split('\n').filter(Boolean).reverse()) {
    let e; try { e = JSON.parse(l); } catch { continue; }
    if (e?.type !== 'user' && e?.type !== 'assistant') continue;
    if (e.type !== 'assistant') return false; // o dono falou por último
    const texto = textoDe(e).trim();
    if (!texto) continue; // só ferramenta ou raciocínio
    return /\?|\b(?:decida|escolha|responda|aprove|confirme|me diga|sua vez|depende de voc[eê]|dono: voc[eê])\b/i.test(texto.slice(-1500));
  }
  return null;
}

const lidos = new Map(); // arquivo → { marca, pediu }: a tela pergunta a cada segundo, e só relê quando a conversa muda
export function pedidoNaConversa(arq) {
  if (!arq) return null;
  try {
    const s = statSync(arq); const marca = `${s.mtimeMs}:${s.size}`;
    if (lidos.get(arq)?.marca !== marca) lidos.set(arq, { marca, pediu: pedidoNoFim(fimDoArquivo(arq)) });
    return lidos.get(arq).pediu;
  } catch { return null; }
}

const msDe = (bruto) => {
  if (typeof bruto === 'number') return bruto < 1e12 ? bruto * 1000 : bruto;
  if (typeof bruto === 'string') return Date.parse(bruto);
  return NaN;
};

const msDeInicio = (bruto) => {
  if (bruto == null || bruto === '') return NaN;
  if (typeof bruto === 'number') return bruto;
  const t = Date.parse(bruto);
  return Number.isFinite(t) ? t : NaN;
};

const erroDoPayload = (p) => {
  if (p?.error == null) return { temCampoErro: false, erro: null };
  const e = p.error && typeof p.error === 'object' ? p.error : { message: String(p.error) };
  let info = null;
  let status;
  const ci = e.codex_error_info;
  if (typeof ci === 'string') info = ci;
  else if (ci && typeof ci === 'object') {
    const chave = Object.keys(ci)[0];
    if (chave) {
      info = chave;
      const v = ci[chave];
      const st = v && typeof v === 'object' ? (v.http_status_code ?? v.status ?? v.http_status) : v;
      if (typeof st === 'number') status = st;
    }
  }
  const erro = { mensagem: typeof e.message === 'string' ? e.message : '', info };
  if (status !== undefined) erro.status = status;
  return { temCampoErro: true, erro };
};

/** Último evento de turno (task_started/task_complete/turn_aborted) do rollout do Codex, ou null. */
export function ultimoTurnoCodex(textoJsonl) {
  let ultimo = null;
  for (const l of String(textoJsonl || '').split('\n')) {
    const s = l.trim();
    if (!s) continue;
    let e; try { e = JSON.parse(s); } catch { continue; }
    if (e?.type !== 'event_msg') continue;
    const p = e.payload;
    const tipo = p?.type;
    if (tipo !== 'task_started' && tipo !== 'task_complete' && tipo !== 'turn_aborted') continue;
    let t = p?.completed_at != null ? msDe(p.completed_at) : NaN;
    if (!Number.isFinite(t)) t = msDe(e.timestamp ?? p?.timestamp);
    const { temCampoErro, erro } = erroDoPayload(p);
    const lastAgentMessage = typeof p?.last_agent_message === 'string' && p.last_agent_message.trim() ? p.last_agent_message : null;
    ultimo = { tipo, turnId: p?.turn_id ?? p?.root_turn_id ?? null, t, temCampoErro, erro, lastAgentMessage };
  }
  return ultimo;
}

const INFO_RETOMAVEIS_CODEX = new Set([
  'server_overloaded',
  'internal_server_error',
  'http_connection_failed',
  'response_stream_connection_failed',
  'response_stream_disconnected',
  'response_too_many_failed_attempts',
]);

/** O erro do turno do Codex é de API e pode ser retomado (5xx, stream); cota, 4xx e pedido inválido não. */
export function erroCodexRetomavel(erro) {
  if (!erro) return false;
  const info = String(erro.info || '').toLowerCase();
  if (INFO_RETOMAVEIS_CODEX.has(info)) {
    if (erro.status == null) return true;
    const s = Number(erro.status);
    return Number.isFinite(s) && s >= 500 && s < 600;
  }
  if (info === 'other') return ERROS_CODEX.some((r) => r.test(compacto(erro.mensagem || '')));
  return false;
}

const textoErroCodex = (erro) => String(erro?.mensagem || erro?.info || 'erro de API').replace(/\s+/g, ' ').trim().slice(0, 200);

/**
 * Fonte do erro de API do Codex e do agy com os leitores injetados. `lerRollout` devolve o texto do rollout do
 * Codex (ou null); `lerTela` o texto emitido desde o último Enter; `marca` a marca do Enter atual. No Codex o
 * rollout decide primeiro e a tela só vale sem rollout ou em task_complete antigo sem error e sem last_agent_message.
 * Na tela, `t` é a primeira vez que o erro apareceu para aquela marca; zera quando o harness volta a trabalhar ou a marca muda.
 */
export function criarFonteErroApi({ harness = 'claude', marca = () => null, lerRollout = () => null, lerTela = () => '', relogio = Date.now, inicio = () => null } = {}) {
  let marcaAtual;
  let primeiraVez = null;
  const lerSeguro = (fn) => { try { return typeof fn === 'function' ? fn() : fn; } catch { return null; } };
  // `completed_at` do Codex vem em segundos inteiros: tolera 1 s antes do início desta sessão do terminal.
  const dentroDaSessao = (t) => {
    const ini = msDeInicio(lerSeguro(inicio));
    if (!Number.isFinite(ini) || ini <= 0) return true;
    return Number.isFinite(t) && t >= ini - 1000;
  };
  const daTela = (h, m) => {
    const achado = erroDeApiNaTela(lerSeguro(lerTela), h);
    if (!achado) { primeiraVez = null; return null; }
    if (primeiraVez == null) primeiraVez = relogio();
    return { chave: `${h}:${m}`, t: primeiraVez, texto: achado.texto };
  };
  return () => {
    const h = typeof harness === 'function' ? harness() : harness;
    if (h !== 'codex' && h !== 'agy') return null;
    const m = typeof marca === 'function' ? marca() : marca;
    if (m == null) { marcaAtual = undefined; primeiraVez = null; return null; }
    if (m !== marcaAtual) { marcaAtual = m; primeiraVez = null; }
    if (h === 'agy') return daTela('agy', m);
    const rollout = lerSeguro(lerRollout);
    if (rollout) {
      const te = ultimoTurnoCodex(rollout);
      if (te && te.tipo === 'task_complete') {
        if (te.temCampoErro) {
          primeiraVez = null;
          if (!dentroDaSessao(te.t)) return null;
          if (!erroCodexRetomavel(te.erro)) return null;
          return { chave: `codex:${te.turnId}`, t: te.t, texto: textoErroCodex(te.erro) };
        }
        if (te.lastAgentMessage) { primeiraVez = null; return null; }
        return daTela('codex', m);
      }
      if (te) { primeiraVez = null; return null; }
    }
    return daTela('codex', m);
  };
}

/**
 * @param {object} o { lerFim(): string|null (fim da transcrição), fonte?(): {chave,t,texto}|null (fonte injetável), harness?, enviar(texto): Promise,
 *   recusa(): string|null, registrar(obj), avisar(texto), relogio?, espera?, teto?, janela? }
 * `tocar()` devolve o que fez: 'sem_erro' | 'cedo' | 'ja_retomado' | 'recusado:<motivo>' | 'teto' | 'retomado' | 'falhou'.
 */
export function criarRetomadaApi({ lerFim, fonte, harness = 'claude', enviar, recusa = () => null, registrar = () => {}, avisar = () => {}, relogio = Date.now, espera = ESPERA_MS, teto = TETO_RETOMADAS, janela = JANELA_MS }) {
  const tratados = new Set();
  let envios = [];
  let avisouTeto = false;
  const harnessAtual = () => (typeof harness === 'function' ? harness() : harness) || 'claude';
  const acharErro = () => {
    if (typeof fonte === 'function') return fonte();
    if (typeof lerFim !== 'function') return null;
    const fim = lerFim();
    return fim ? erroDeApiNoFim(fim) : null;
  };
  return {
    async tocar() {
      let erro = null;
      try { erro = acharErro(); } catch { return 'sem_erro'; }
      if (!erro || !Number.isFinite(erro.t)) return 'sem_erro';
      if (tratados.has(erro.chave)) return 'ja_retomado';
      if (relogio() - erro.t < espera) return 'cedo';
      const r = recusa();
      if (r) return `recusado:${r}`; // terminal ocupado, dono digitando...: tenta no próximo tique
      const h = harnessAtual();
      envios = envios.filter((x) => relogio() - x < janela);
      if (envios.length >= teto) {
        tratados.add(erro.chave);
        if (!avisouTeto) { avisouTeto = true; avisar(`o orquestrador caiu ${teto} vezes por erro de API na última hora e já foi retomado ${teto} vezes: não vou insistir. Último erro: ${erro.texto}`); }
        registrar({ tipo: 'orquestrador_retomado_api', resultado: 'teto', erro: erro.texto, harness: h });
        return 'teto';
      }
      tratados.add(erro.chave); // uma vez por erro, mesmo que o envio falhe: o próximo erro (outra entrada) é outro caso
      envios.push(relogio());
      try {
        await enviar(`[agy-sdlc · retomada] Seu último turno terminou com "${erro.texto}" (a conexão com a API caiu no meio da resposta) e a conversa ficou parada. Continue de onde parou, sem perguntar.`);
        registrar({ tipo: 'orquestrador_retomado_api', resultado: 'enviado', erro: erro.texto, tentativa: envios.length, harness: h });
        return 'retomado';
      } catch (e) {
        registrar({ tipo: 'orquestrador_retomado_api', resultado: 'falhou', erro: erro.texto, motivo: e.message, harness: h });
        return 'falhou';
      }
    },
  };
}
