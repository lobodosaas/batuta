// F23: intent, SPEC, tarefas e orientação da demanda nascem não rastreados na base (dev). A branch da demanda leva a cópia
// deles, e o merge da entrega falhava ("untracked working tree files would be overwritten"). O init commita esses arquivos
// de planejamento na base antes de criar a branch, com o mesmo helper de commit do hub (commitar) e SÓ esses caminhos.
// O que não for planejamento (código, outras demandas, pipeline.json) nunca entra.
import { branchAtual, commitar } from './git.mjs';
import { PROTEGIDAS } from './ausente.mjs';

/** O caminho (relativo, com /) é planejamento desta demanda? A SPEC e as tarefas que o hub grava em cada fase (`specs/<slug>--<fase>/`) também são. */
export function ehPlanejamentoDaDemanda(slug, f) {
  const n = String(f).replace(/\\/g, '/');
  if (n === `intent/${slug}.md`) return true;
  const [, pasta, resto] = /^specs\/([^/]+)\/(.+)$/.exec(n) || [];
  if (pasta !== slug && !pasta?.startsWith(`${slug}--`)) return false;
  if (resto === 'SPEC.md' || resto === 'orientacao.md') return true;
  if (/^tarefas\/[^/]+\.md$/.test(resto)) return true;
  if (/^stories\/[^/]+\.md$/.test(resto)) return true;
  return /^fases\/[^/]+\/tarefas\/[^/]+\.md$/.test(resto); // enxame: tarefas de cada fase
}

/**
 * Commita o planejamento da demanda na base. Só age se a base é a branch em que o repositório está (o commit vai para onde o
 * dono está olhando); em outra branch não mexe e devolve o aviso. Nunca lança: falha vira { status: 'falhou', motivo } e o
 * init devolve o aviso (aviso_planejamento) em vez de deixar a entrega falhar sem explicação.
 * @returns {{ status: 'commitado'|'nada'|'outra_branch'|'falhou', hash?: string, arquivos?: string[], motivo?: string }}
 */
export function commitarPlanejamentoNaBase(repo, slug, base) {
  try {
    const atual = branchAtual(repo);
    if (atual !== base) return { status: 'outra_branch', motivo: `o repositório está em "${atual || 'HEAD solto'}" e a base é "${base}": o planejamento de ${slug} segue não rastreado em ${base}` };
    const r = commitar(repo, `docs(${slug}): planejamento da demanda na base`, { so: (f) => ehPlanejamentoDaDemanda(slug, f) }); // `so`: não mexe no que o dono deixou no índice
    return r.hash ? { status: 'commitado', hash: r.hash, arquivos: r.arquivos } : { status: 'nada' };
  } catch (e) {
    return { status: 'falhou', motivo: e.message };
  }
}

/**
 * Commita o plano.html da demanda na base depois da entrega local. O plano é marcado pelo hub durante a demanda inteira;
 * fica fora da branch (área protegida) e entra na base quando a demanda termina. Só age na branch base e fora das
 * protegidas. Nunca lança: falha vira { status: 'falhou', motivo } e não muda o resultado da entrega.
 * @returns {{ status: 'commitado'|'nada'|'protegida'|'outra_branch'|'falhou', hash?: string, arquivos?: string[], motivo?: string }}
 */
export function commitarPlanoNaBase(repo, slug, base) {
  try {
    if (PROTEGIDAS.includes(base)) return { status: 'protegida', motivo: `a base "${base}" é protegida: o hub não commita direto nela` };
    const atual = branchAtual(repo);
    if (atual !== base) return { status: 'outra_branch', motivo: `o repositório está em "${atual || 'HEAD solto'}" e a base é "${base}": o plano de ${slug} segue sem commit em ${base}` };
    const alvo = `docs/planos/${slug}/plano.html`;
    const r = commitar(repo, `docs(${slug}): plano executado`, { so: (f) => String(f).replace(/\\/g, '/') === alvo });
    return r.hash ? { status: 'commitado', hash: r.hash, arquivos: r.arquivos } : { status: 'nada' };
  } catch (e) {
    return { status: 'falhou', motivo: e.message };
  }
}
