// Demanda com gerente: o aceite é escrito e provado em cada fase, e a mãe não tinha nenhum. Problema que a revisão final apontava num teste
// de aceite caía no dev, que não pode tocar nele, e a demanda parava. Visto na demanda contas-lista do projeto de teste.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { git, head } from './git.mjs';
import { lerJson } from './util.mjs';
import { raizWorktrees } from './worktrees.mjs';

/**
 * Junta o aceite das fases em `p.aceite`, provado contra o commit de antes de todas elas (`commit_inicial`): o build da mãe confere que ele
 * está intacto e verde, e o estágio aceite pode corrigi-lo. Roda uma vez, no fim do enxame, antes de qualquer dev da mãe. Vale o conteúdo que
 * o hub provou na fase; arquivo que sumiu continua na lista, para o build acusar.
 */
export function aceiteDaMae(repo, p) {
  const dir = join(repo, 'specs'); const wt = join(raizWorktrees(repo), p.slug, 'integracao');
  if (!p.commit_inicial || !existsSync(dir) || !existsSync(wt)) return;
  const fases = readdirSync(dir).filter((n) => n.startsWith(`${p.slug}--`)).map((n) => { try { return lerJson(join(dir, n, 'pipeline.json'), null); } catch { return null; } })
    .filter((f) => f?.fase_de === p.slug && f.aceite?.arquivos?.length);
  if (!fases.length) return;
  const junta = (k) => [...new Set(fases.flatMap((f) => f.aceite[k] || []))];
  // Se duas fases mudaram o mesmo teste, vale a versão que ficou na junção, desde que seja uma das provadas; senão o build acusa.
  const provado = (a) => { const s = fases.map((f) => f.aceite.shas?.[a]).filter(Boolean); const atual = git(wt, ['hash-object', a], { permitirFalha: true }); return s.includes(atual) ? atual : s.at(-1); };
  const arquivos = junta('arquivos'); const regressao = junta('regressao');
  p.aceite = {
    chave: 'unica', fase: null, base: p.commit_inicial, pasta: fases[0].aceite.pasta, arquivos, testes: junta('testes'), ...(regressao.length ? { regressao } : {}),
    comando: fases[0].aceite.comando, shas: Object.fromEntries(arquivos.map((a) => [a, provado(a)])), commit: head(wt),
  };
}
