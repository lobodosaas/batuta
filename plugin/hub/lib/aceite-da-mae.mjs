// Demanda com gerente: o aceite é escrito e provado em cada fase, e a mãe não tinha nenhum. Problema que a revisão final apontava num teste
// de aceite caía no dev, que não pode tocar nele, e a demanda parava. Visto na demanda contas-lista do projeto de teste.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { git, head } from './git.mjs';
import { lerJson } from './util.mjs';
import { raizWorktrees } from './worktrees.mjs';

/**
 * Junta o aceite das fases em `p.aceite`, provado contra o commit de antes de todas elas (`commit_inicial`): assim o estágio aceite corrige
 * o teste na mãe, e o build dela confere que ele está intacto e verde. Sem efeito fora do enxame, sem aceite nas fases ou se já há um.
 */
export function aceiteDaMae(repo, p) {
  if (p.adw !== 'enxame' || p.aceite || !p.commit_inicial) return;
  const dir = join(repo, 'specs'); const wt = join(raizWorktrees(repo), p.slug, 'integracao');
  if (!existsSync(dir) || !existsSync(wt)) return;
  const fases = readdirSync(dir).filter((n) => n.startsWith(`${p.slug}--`)).map((n) => { try { return lerJson(join(dir, n, 'pipeline.json'), null); } catch { return null; } })
    .filter((f) => f?.fase_de === p.slug && f.aceite?.arquivos?.length);
  if (!fases.length) return;
  const junta = (k) => [...new Set(fases.flatMap((f) => f.aceite[k] || []))].filter((a) => existsSync(join(wt, a)));
  const arquivos = junta('arquivos'); const regressao = junta('regressao');
  if (!arquivos.length) return;
  p.aceite = {
    chave: 'unica', fase: null, base: p.commit_inicial, pasta: fases[0].aceite.pasta, arquivos, testes: junta('testes'), ...(regressao.length ? { regressao } : {}),
    comando: fases[0].aceite.comando, shas: Object.fromEntries(arquivos.map((a) => [a, git(wt, ['hash-object', a], { permitirFalha: true })])), commit: head(wt),
  };
}
