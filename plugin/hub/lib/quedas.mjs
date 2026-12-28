// F34: o que o hub registrou de cada agente que caiu (sessão que acabou sem resultado, relançada, sem tempo...). O document
// escreve docs/bugs.md a partir disto: a causa é o que está registrado no run, nunca uma suposição (um tester que caiu por
// permissão negada foi anotado como "timeout").
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { lerJsonl } from './util.mjs';
import { mascarar } from './mascarar.mjs';

/** Alertas que dizem que o agente caiu ou não terminou. */
const ALERTAS_DE_QUEDA = ['caiu', 'caiu_teto', 'tempo', 'travado', 'sem_resultado', 'infra_esgotado', 'nao_abriu', 'cota', 'api', 'auth'];

const curto = (t, n = 220) => mascarar(String(t ?? '')).replace(/\s+/g, ' ').trim().slice(0, n);

/** Evento do run → { t, tipo, texto, queda } quando é relevante para a causa (erro, permissão negada, alerta, relançamento); senão null. */
export function eventoRelevante(e) {
  if (!e || typeof e !== 'object') return null;
  const base = { t: e.t || '', tipo: e.tipo };
  if (e.tipo === 'erro') return { ...base, texto: `erro${e.fase ? ` (${e.fase})` : ''}: ${curto(e.erro)}${e.causa === 'negacao' ? ` [causa: permissão negada, regra ${e.regra}]` : ''}`, queda: true };
  if (e.tipo === 'permissao' && e.decisao === 'negar') return { ...base, texto: `permissão negada: ${curto(`${e.ferramenta || ''} ${e.alvo || ''}`, 160)} (regra ${e.regra})`, queda: false };
  if (e.tipo === 'sessao_encerrada_por_negacao') return { ...base, texto: `sessão encerrada logo depois de permissão negada: ${curto(`${e.ferramenta || ''} ${e.alvo || ''}`, 160)} (regra ${e.regra})`, queda: true };
  if (e.tipo === 'alerta') return { ...base, texto: `alerta ${e.codigo}: ${curto(e.detalhe)}`, queda: ALERTAS_DE_QUEDA.includes(e.codigo) };
  if (e.tipo === 'relancado') return { ...base, texto: `sessão relançada: ${curto(e.motivo)}`, queda: true };
  return null;
}

/**
 * Agentes que caíram nesta demanda: para cada `<runsDir>/<run>/<agente>/eventos.jsonl` com sinal de queda, os últimos eventos
 * relevantes em ordem (o último é o mais recente). → [{ run, agente, eventos: [{ t, tipo, texto }], ultimo }]
 */
export function quedasDosAgentes(runsDir, { maxEventos = 4 } = {}) {
  if (!runsDir || !existsSync(runsDir)) return [];
  const saida = [];
  const subdirs = (d) => { try { return readdirSync(d, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => x.name).sort(); } catch { return []; } };
  for (const run of subdirs(runsDir)) {
    for (const agente of subdirs(join(runsDir, run))) {
      const todos = lerJsonl(join(runsDir, run, agente, 'eventos.jsonl'));
      const relevantes = todos.map(eventoRelevante).filter(Boolean);
      // Turno interrompido por uma negação e retomado na mesma conversa até a entrega não é queda: iria para docs/bugs.md como defeito.
      const entregou = todos.findLastIndex((e) => e?.tipo === 'entrega');
      const caiu = (e, i) => eventoRelevante(e)?.queda && !(e.tipo === 'sessao_encerrada_por_negacao' && i < entregou);
      if (!todos.some(caiu)) continue;
      const eventos = relevantes.slice(-maxEventos).map(({ t, tipo, texto }) => ({ t, tipo, texto }));
      saida.push({ run, agente, eventos, ultimo: eventos[eventos.length - 1] });
    }
  }
  return saida;
}
