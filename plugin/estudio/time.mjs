// Time visível (E6-5): um card permanente por papel do team.json desde a abertura do projeto, com estado, identidade
// (motor, modelo, esforço e o limite escreve/nunca da persona) e a última entrega. Só leitura dos arquivos do projeto.
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { lerJson } from '../hub/lib/util.mjs';
import { PAPEIS, PERSONA } from '../hub/lib/papeis.mjs';
import { INFO_MOTORES, modeloDe } from '../hub/lib/motores.mjs';
import { HARNESS_TUI } from '../hub/lib/harness-tui.mjs';
import { limiteDoPapel } from '../hub/lib/limite-papel.mjs';

/** Papéis que o dono chama sob demanda. A qualidade fica de fora: quem julga chega sem história. */
export const CONVERSAVEIS = ['produto', 'arquiteto'];

const subdirs = (d) => { try { return readdirSync(d).filter((f) => statSync(join(d, f)).isDirectory()); } catch { return []; } };

/** Papel dono de uma pasta de agente dentro de um run (dev-N, reviewer, reviewer-<lente>, tester...), ou null. */
export function papelDoAgente(nome) {
  if (/^dev-\d+$/.test(nome)) return 'dev';
  if (/^reviewer-[a-z]+$/.test(nome)) return 'reviewer';
  return PAPEIS.includes(nome) ? nome : null;
}

const resultadoDe = (r) => String(r?.veredito || r?.status || '').slice(0, 40) || null;

/**
 * Última entrega de cada papel, lida dos resultado.json dos runs (specs/<demanda>/runs/<run>/<agente> e fundação).
 * → { <papel>: { demanda, run, quando (ISO), resultado } }. Sem cache aqui; `ultimasEntregas` cuida disso.
 */
export function varrerEntregas(repo) {
  const out = {};
  const ms = {};
  const ver = (papel, arq, demanda, run) => {
    let st; try { st = statSync(arq); } catch { return; }
    if (ms[papel] >= st.mtimeMs) return;
    const r = lerJson(arq, null);
    ms[papel] = st.mtimeMs;
    // Motor de quem entregou, do registro da própria sessão: o card mostra o motor configurado agora, que pode já ser outro.
    let s = null; try { s = lerJson(join(dirname(arq), 'sessao.json'), null); } catch { /* sem registro da sessão */ }
    const motor = INFO_MOTORES[s?.motor]?.rotulo || null;
    out[papel] = { demanda, run, quando: new Date(st.mtimeMs).toISOString(), resultado: resultadoDe(r), motor };
  };
  const specs = join(repo, 'specs');
  for (const slug of subdirs(specs)) {
    const runs = join(specs, slug, 'runs');
    for (const run of subdirs(runs)) {
      for (const ag of subdirs(join(runs, run))) { const p = papelDoAgente(ag); if (p) ver(p, join(runs, run, ag, 'resultado.json'), slug, run); }
    }
  }
  // Fundação: .agy-sdlc/fundacao/runs/<NNN>-<etapa>-<papel>/resultado.json
  const fund = join(repo, '.agy-sdlc', 'fundacao', 'runs');
  for (const run of subdirs(fund)) { const p = PAPEIS.find((x) => run.endsWith(`-${x}`)); if (p) ver(p, join(fund, run, 'resultado.json'), 'fundação', run); }
  return out;
}

const cache = new Map();
/** `varrerEntregas` com cache curto: o grafo é montado a cada tique do SSE e a varredura anda por todos os runs. */
export function ultimasEntregas(repo, { cache: usar = true, agora = Date.now() } = {}) {
  if (!usar) return varrerEntregas(repo);
  const c = cache.get(repo);
  if (c && agora - c.em < 4000) return c.dados;
  const dados = varrerEntregas(repo);
  cache.set(repo, { em: agora, dados });
  return dados;
}

/** Resumo do limite da persona: { escreve: [globs], nunca: [globs] } (listas vazias sem persona). */
export function identidadeDoPapel(papel) {
  const l = limiteDoPapel(papel);
  return { escreve: l?.escreve || [], nunca: l?.nunca || [] };
}

/** Por que a conversa não abre agora (motor sem TUI pela ponte), ou null quando abre. */
export function motivoSemConversa(motor) {
  if (motor === 'agy') return 'agy';
  return HARNESS_TUI.includes(motor) ? null : 'motor';
}

/** Papéis que trabalham fora dos estágios da demanda (fundação e plano): não têm card de run, então o terminal deles abre no card do papel. */
export const PAPEIS_SEM_RUN = ['produto', 'arquiteto', 'qualidade'];
const MOSTRAR_ENCERRADO_MS = 30 * 60000;

/**
 * Terminal de trabalho do papel: o vivo ou, sem nenhum, o último que terminou há pouco (o dono ainda lê o que ele fez).
 * `resumos`: [{ id, vivo, inicio, fim }]. Ids: `fundacao.<NNN>-<etapa>-<papel>` e `<slug>.<run>.<papel>`.
 */
export function terminalDoPapel(resumos, papel, agora = Date.now()) {
  if (!PAPEIS_SEM_RUN.includes(papel)) return null;
  const dele = resumos.filter((r) => new RegExp(`^(?:fundacao\\.\\d+-[\\w-]+-|[\\w-]+\\.[\\w-]+\\.)${papel}$`).test(r.id))
    .filter((r) => r.vivo || (r.fim && agora - Date.parse(r.fim) < MOSTRAR_ENCERRADO_MS));
  return dele.sort((a, b) => Number(b.vivo) - Number(a.vivo) || String(b.inicio || '').localeCompare(String(a.inicio || '')))[0] || null;
}

/** Papéis com sessão aberta na fundação agora (também os sem terminal: agy e OpenCode). */
export function trabalhandoNaFundacao(repo) {
  const dir = join(repo, '.agy-sdlc', 'fundacao');
  const f = lerJson(join(dir, '..', 'fundacao.json'), null);
  if (!f?.em_execucao?.pid) return [];
  try { process.kill(f.em_execucao.pid, 0); } catch { return []; } // o hub caiu no meio
  const desde = f.em_execucao.inicio || '';
  return PAPEIS_SEM_RUN.filter((papel) => subdirs(join(dir, 'runs')).some((run) => {
    if (!run.endsWith(`-${papel}`)) return false;
    let s = null; try { s = lerJson(join(dir, 'runs', run, 'sessao.json'), null); } catch { /* sessão sendo gravada */ }
    return !!s && !s.fim && String(s.inicio || '') >= desde;
  }));
}

/**
 * Papéis sem card de run com sessão aberta num estágio da demanda agora. Quem roda em terminal o Estúdio já vê pelo terminal; por OpenCode e agy não há
 * terminal, e o card dizia "parado" durante o aceite inteiro. `desde`: início do estágio (ms); sessão mais velha sem fim é sobra de uma queda.
 */
export function trabalhandoNosRuns(runsDir, desde = 0) {
  return PAPEIS_SEM_RUN.filter((papel) => subdirs(runsDir).some((run) => {
    let s = null; try { s = lerJson(join(runsDir, run, papel, 'sessao.json'), null); } catch { /* sessão sendo gravada */ }
    return !!s?.inicio && !s.fim && Date.parse(s.inicio) >= desde;
  }));
}

const ESTADO_DO_PAPEL = { ativo: 'ativo', preparando: 'ativo', erro: 'erro', bloqueado: 'bloqueado' };
const STATUS = { ativo: 'trabalhando', erro: 'erro', bloqueado: 'bloqueado', fila: 'parado' };

/** Estado do papel pelos cards de run dele: trabalhando > erro > bloqueado > parado. */
function estadoDoPapel(nos, papel) {
  const estados = nos.filter((n) => n.tipo === 'agente' && n.papel === papel).map((n) => ESTADO_DO_PAPEL[n.estado] || null).filter(Boolean);
  return ['ativo', 'erro', 'bloqueado'].find((e) => estados.includes(e)) || 'fila';
}

/** Posição padrão: duas colunas embaixo do orquestrador (o dono arrasta e o Estúdio guarda em estudio.json). */
export const posicaoDoTime = (i) => ({ x: 20 + (i % 2) * 290, y: 560 + Math.floor(i / 2) * 250 });
export const TIME_W = 270;
export const TIME_H = 230;

/**
 * Cards permanentes do time: um por papel de PAPEIS. `nos`: os cards de run da demanda (para o estado do papel).
 * Cada um: { id: 'time-<papel>', tipo: 'papel', papel, estado, motor, modelo, esforco, identidade, ultimaEntrega, conversa }.
 * `trabalhando`: papéis com sessão aberta fora dos cards de run (trabalhandoNosRuns).
 * `conversa`: null (papel sem conversa) | { possivel, motivo: null|'agy'|'motor' }.
 */
export function cardsDoTime(repo, team, nos = [], { cache: usarCache = true, trabalhando = [] } = {}) {
  const entregas = existsSync(repo) ? ultimasEntregas(repo, { cache: usarCache }) : {};
  const agora = [...trabalhando, ...(existsSync(repo) ? trabalhandoNaFundacao(repo) : [])];
  return PAPEIS.map((papel, i) => {
    const m = modeloDe(team, papel);
    const estado = agora.includes(papel) ? 'ativo' : estadoDoPapel(nos, papel);
    const motivo = CONVERSAVEIS.includes(papel) ? motivoSemConversa(m.motor) : undefined;
    return {
      id: `time-${papel}`, tipo: 'papel', papel, titulo: papel, sub: '', persona: PERSONA[papel],
      motor: INFO_MOTORES[m.motor].rotulo, modelo: m.modelo || null, esforco: m.esforco,
      estado, status: STATUS[estado], statusChave: estado === 'fila' ? 'parado' : estado,
      identidade: identidadeDoPapel(papel), ultimaEntrega: entregas[papel] || null,
      conversa: motivo === undefined ? null : { possivel: motivo === null, motivo },
      w: TIME_W, h: TIME_H, ...posicaoDoTime(i), linhas: [],
    };
  });
}

/** Fios do card permanente de cada papel até os cards de run dele (sem duplicar: o run continua sendo o card de trabalho). */
export const fiosDoTime = (nos) => nos.filter((n) => n.tipo === 'agente' && n.papel).map((n) => ({ de: `time-${n.papel}`, para: n.id, ativo: false, rotulo: '', papel: true }));
