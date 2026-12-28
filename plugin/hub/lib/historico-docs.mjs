// Os documentos de histórico da base (progresso, decisões, erros, cronograma) recebem texto de mais de uma mão ao mesmo tempo: o documentador
// de cada demanda e o orquestrador. Sem isto a fila parava de duas formas, vistas no projeto de teste: duas demandas paralelas davam conflito
// na entrega (as duas escrevem no topo), e a decisão que o orquestrador anotava na base ficava sem commit e barrava a entrega seguinte.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { branchAtual, commitar, git } from './git.mjs';
import { soDoDono } from './autonomia.mjs';

const DECISOES = 'docs/decisions.md';
export const HISTORICO = ['docs/progress.md', DECISOES, 'docs/bugs.md', 'docs/cronograma.md'];

/** O git junta os dois lados nesses arquivos. Fica no `info/attributes` do repositório (vale em todos os worktrees), sem mexer nos arquivos do projeto. */
export function unirHistorico(repo) {
  const comum = git(repo, ['rev-parse', '--git-common-dir'], { permitirFalha: true });
  if (!comum) return false;
  const arq = resolve(repo, comum, 'info', 'attributes');
  const atual = existsSync(arq) ? readFileSync(arq, 'utf8') : '';
  const faltam = HISTORICO.filter((f) => !atual.split(/\r?\n/).some((l) => l.trim().startsWith(`${f} `)));
  if (!faltam.length) return false;
  mkdirSync(dirname(arq), { recursive: true });
  appendFileSync(arq, `${atual && !atual.endsWith('\n') ? '\n' : ''}${faltam.map((f) => `${f} merge=union\n`).join('')}`);
  return true;
}

/**
 * Commita na base o que o orquestrador anotou em docs/decisions.md. `wt`: a pasta em que a base está aberta. Só esse arquivo, nunca em
 * main/master que o dono não liberou nem em outra branch. Devolve o commit, ou null quando não havia o que fazer.
 */
export function commitarDecisoes(wt, base, team = null) {
  if (soDoDono(team, base) || branchAtual(wt) !== base) return null;
  return commitar(wt, 'docs: decisões do orquestrador', { so: (f) => String(f).replace(/\\/g, '/') === DECISOES }).hash;
}
