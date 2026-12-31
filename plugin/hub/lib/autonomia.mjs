// E1: configuração de autonomia do team.json. `autonomia` é string ("manual" | "plano" | "escura") ou objeto
// { modo, retomadas_max, externos }. Só o objeto vale (é chave do dono); não há alias solto no topo do team.json. Fora da `escura` a retomada automática só liga com `retomadas_max` explícito.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { exigirDono } from './dono-sessao.mjs';
import { registrarOrigem } from './config-origem.mjs';
export const RETOMADAS_PADRAO = 3;
/** Modos que o hub aceita (o CLI `autonomia --modo` e o painel Time do Estúdio validam por aqui). */
export const MODOS_AUTONOMIA = ['manual', 'plano', 'escura'];
const RETOMADAS_TETO = 20;

/**
 * Valida o que o dono pediu: { modo, retomadas_max? } → o mesmo, normalizado. retomadas_max: inteiro de 0 a 20; ausente
 * = não mexe no valor gravado. Erro com a regra que falhou.
 */
export function validarAutonomia(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('autonomia inválida: use { modo, retomadas_max }');
  if (!MODOS_AUTONOMIA.includes(v.modo)) throw new Error(`use: autonomia --modo ${MODOS_AUTONOMIA.join('|')}`);
  const out = { modo: v.modo };
  if (v.retomadas_max !== undefined && v.retomadas_max !== null && v.retomadas_max !== '') {
    const n = typeof v.retomadas_max === 'string' ? Number(v.retomadas_max) : v.retomadas_max;
    if (!Number.isInteger(n) || n < 0 || n > RETOMADAS_TETO) throw new Error(`retomadas_max: inteiro de 0 a ${RETOMADAS_TETO}`);
    out.retomadas_max = n;
  }
  if (v.livre !== undefined) {
    if (typeof v.livre !== 'boolean') throw new Error('livre: true ou false');
    out.livre = v.livre;
  }
  return out;
}

const objeto = (t) => (t?.autonomia && typeof t.autonomia === 'object' ? t.autonomia : {});

export function modoAutonomia(team) {
  const m = typeof team?.autonomia === 'string' ? team.autonomia : objeto(team).modo;
  return m === 'manual' ? 'manual' : m === 'escura' ? 'escura' : 'plano';
}
export const ehEscura = (team) => modoAutonomia(team) === 'escura';
/** Branches em que só o dono entrega, salvo quando ele libera (`autonomia.main: true`). */
export const PROTEGIDAS = ['main', 'master'];
/** A entrega nesta base é só do dono? */
export const soDoDono = (team, base) => PROTEGIDAS.includes(base) && objeto(team).main !== true;
/** Modo livre: o dono deixou o orquestrador escrever no código, nos testes e nos worktrees do time (politica-orq.mjs). */
export const orquestradorLivre = (team) => objeto(team).livre === true;
/** O orquestrador conduz o plano sem pedir licença (plano ou escura). */
export const autonomiaAtiva = (team) => modoAutonomia(team) !== 'manual';

export function configAutonomia(team) {
  const o = objeto(team);
  const escura = ehEscura(team);
  const explicito = Number.isInteger(o.retomadas_max) ? o.retomadas_max : null;
  return {
    modo: modoAutonomia(team),
    retomadas_max: explicito !== null ? Math.max(0, explicito) : escura ? RETOMADAS_PADRAO : 0,
    externos: escura && (o.externos === true),
  };
}

/** O dono troca o modo de autonomia (grava no team.json) e, com `main` true ou false, libera ou volta a barrar a entrega em main/master. Recusa dentro da sessão do orquestrador. */
export function gravarModoAutonomia(repo, modo, team, { main = null } = {}) {
  exigirDono('`autonomia --modo`');
  validarAutonomia({ modo });
  const anterior = JSON.parse(JSON.stringify(team));
  // Forma objeto ({ modo, retomadas_max, externos }) mantém os outros campos; só o modo muda.
  team.autonomia = team.autonomia && typeof team.autonomia === 'object' ? { ...team.autonomia, modo } : modo;
  if (main !== null) team.autonomia = { ...(typeof team.autonomia === 'object' ? team.autonomia : { modo }), main };
  gravarTeam(repo, team, anterior);
  return modo;
}

/** O dono liga ou desliga o modo livre (grava no team.json, sem mexer no modo). Recusa dentro da sessão do orquestrador. */
export function gravarLivre(repo, livre, team) {
  exigirDono('`autonomia --livre`');
  const anterior = JSON.parse(JSON.stringify(team));
  team.autonomia = { ...objeto(team), modo: modoAutonomia(team), livre };
  if (!livre) delete team.autonomia.livre;
  gravarTeam(repo, team, anterior);
  return livre;
}

function gravarTeam(repo, team, anterior) {
  registrarOrigem(repo, team, anterior); // o dono mudou pelo CLI: mesmo registro do painel, sem config_fora
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify(team, null, 2) + '\n');
}
