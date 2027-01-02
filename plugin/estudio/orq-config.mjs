// Configuração do orquestrador (W9): harness, modelo e esforço, como os outros papéis do painel Time.
//   team.json → "orquestrador": { "motor": "claude" | "codex" | "agy" | "opencode", "modelo": "...", "esforco": "..." }
// Sem a chave o orquestrador é o Claude Code de sempre: modelo de estudio.modelo_claude e esforço de estudio.esforco_orq
// (projeto antigo continua igual). O Antigravity sobe como orquestrador só com o canal MCP (persona sem shell nem escrita; E6-7).
// O OpenCode 2.x também sobe sem shell, pelo canal MCP, com a política respondendo aos pedidos de permissão do servidor dele (W10).
import { NIVEIS, NIVEIS_ORQ } from '../hub/lib/motores.mjs';
import { NIVEIS_HARNESS } from '../hub/lib/harness-tui.mjs';
import { orquestradorDoTeam } from '../hub/lib/capacidades.mjs';

export const MOTORES_ORQ = ['claude', 'codex', 'agy', 'opencode'];
/** Harness que o Estúdio já sabe subir como orquestrador. */
export const MOTORES_ORQ_SUPORTADOS = ['claude', 'codex', 'agy', 'opencode'];
export const NOME_HARNESS = { claude: 'Claude Code', codex: 'Codex', agy: 'Antigravity', opencode: 'OpenCode' };
export const MARCA_HARNESS = { claude: 'Claude', codex: 'Codex', agy: 'agy', opencode: 'OpenCode' }; // o que o card usa para a marca
const MODELO = /^[A-Za-z0-9][\w.[\]/:-]{0,119}$/;

/** Níveis de esforço que o harness aceita para o orquestrador. No OpenCode o conjunto é de cada modelo: aqui vão todos, e o painel mostra só os do modelo. */
export const niveisDoOrq = (motor) => (motor === 'claude' ? NIVEIS_ORQ : motor === 'codex' ? NIVEIS_HARNESS.codex : motor === 'opencode' ? NIVEIS : []);

/**
 * `{ motor, modelo, esforco, legado }` do orquestrador. `motor` fora de MOTORES_ORQ fica como está (o comando recusa).
 * `legado`: a chave `orquestrador` não existe e valem as chaves antigas do Claude.
 */
export function configOrq(team) {
  const o = team?.orquestrador && typeof team.orquestrador === 'object' && !Array.isArray(team.orquestrador) ? team.orquestrador : null;
  const texto = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const motor = texto(o?.motor) || texto(o?.harness) || 'claude';
  const modeloProprio = typeof o?.modelo === 'string' && MODELO.test(o.modelo) ? o.modelo : null;
  const modeloLegado = motor === 'claude' && typeof team?.estudio?.modelo_claude === 'string' && MODELO.test(team.estudio.modelo_claude) ? team.estudio.modelo_claude : null;
  const niveis = niveisDoOrq(motor);
  const esforcoProprio = typeof o?.esforco === 'string' && niveis.includes(o.esforco) ? o.esforco : null;
  const esforcoLegado = motor === 'claude' && NIVEIS_ORQ.includes(team?.estudio?.esforco_orq) ? team.estudio.esforco_orq : null;
  return { motor, modelo: modeloProprio || modeloLegado, esforco: esforcoProprio || esforcoLegado, legado: !o };
}

/** `emReserva` do registro ainda vale para o team.json atual? (o dono não mudou principal nem reserva; sem comando legado) */
export function emReservaVale(team, reg) {
  const em = reg?.emReserva;
  if (!em || typeof em !== 'object') return false;
  if (team?.estudio?.orquestrador_cmd) return false;
  if (!MOTORES_ORQ_SUPORTADOS.includes(em.motor)) return false;
  const o = orquestradorDoTeam(team);
  if (o.harness !== em.principal) return false;
  if (!o.reserva || o.reserva.harness !== em.motor) return false;
  return (o.reserva.modelo || null) === (em.modelo || null);
}

/**
 * O `team` com o orquestrador efetivo: com `emReserva` válido, a reserva ocupa o lugar do principal (sem alterar o team.json).
 * Tudo que lê o orquestrador passa por aqui; o `team` original nunca é mudado.
 */
export function equipeComOrquestradorEfetivo(team, reg) {
  if (!emReservaVale(team, reg)) return team;
  const em = reg.emReserva;
  const o = team?.orquestrador && typeof team.orquestrador === 'object' && !Array.isArray(team.orquestrador) ? team.orquestrador : {};
  return {
    ...team,
    orquestrador: {
      motor: em.motor,
      ...(em.modelo ? { modelo: em.modelo } : {}),
      ...(o.reserva !== undefined ? { reserva: o.reserva } : {}),
      reservaAtiva: true,
    },
  };
}

/** Rótulos do card: `sub` (o harness) e `motor` (a marca). */
export function rotulosDoOrq(team) {
  const { motor } = configOrq(team);
  const nome = NOME_HARNESS[motor] || String(motor);
  return { sub: team?.orquestrador?.reservaAtiva ? `${nome} · reserva` : nome, motor: MARCA_HARNESS[motor] || String(motor) };
}
