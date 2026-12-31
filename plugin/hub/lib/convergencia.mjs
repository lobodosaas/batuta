import { git, head, voltarPara } from './git.mjs';
import { baseDoDiff } from './base-remota.mjs';

export function reprovacoesSeguidas(p) {
  let n = 0;
  let gapsMaisAntigos;
  for (const h of [...(p.historico || [])].reverse()) {
    if (p.refeito_em && h.estagio === 'build' && h.tentativa === p.refeito_em) break;
    if (['build', 'reproduzir', 'aceite', 'arquitetura'].includes(h.estagio)) continue; // rodada que não fechou em outro papel não é reprovação do que foi construído
    if (h.resultado === 'pass' || h.desviada) continue; // desviada: a reprovação era do arquiteto ou da qualidade (dono-do-gap.mjs)
    if (h.resultado === 'erro') break;
    if (h.resultado === 'fail' && !h.ambiente) {
      const gaps = Number.isFinite(h.gaps_n) ? h.gaps_n : 0;
      if (n && gaps > gapsMaisAntigos) break;
      n++;
      gapsMaisAntigos = gaps;
    }
  }
  return n;
}

export function alvoDoRefazer(p) {
  const h = [...(p.historico || [])];
  const revisado = h.reverse().findIndex((x) => x.estagio === 'review' && x.resultado === 'pass' && x.commit_revisado);
  // E5/T7: o aceite provado depois da última revisão aprovada é o piso: o "jogar fora" não perde os testes de aceite da story.
  const aceite = h.findIndex((x) => x.estagio === 'aceite' && x.resultado === 'pass');
  if (p.aceite?.commit && aceite !== -1 && (revisado === -1 || aceite < revisado)) return p.aceite.piso || p.aceite.commit;
  return revisado === -1 ? p.commit_inicial : h[revisado].commit_revisado;
}

/**
 * O recomeço joga fora a abordagem do dev, não a decisão do arquiteto nem o teste da qualidade: o que eles gravaram depois do alvo
 * volta como estava, cada um no commit dele (o do arquiteto com o texto que plano.mjs procura).
 */
function manterOQueNaoEDoDev(wt, p, antes) {
  const partes = [[`docs(${p.slug}): ADR e arquitetura`, ['docs/arquitetura', 'docs/adr']], ...(p.aceite?.pasta ? [[`test(${p.slug}): aceite (qualidade)`, [p.aceite.pasta]]] : [])];
  for (const [mensagem, pastas] of partes) {
    const saida = git(wt, ['diff', '--name-status', '--no-renames', '-z', 'HEAD', antes, '--', ...pastas], { permitirFalha: true });
    const nomes = String(saida || '').split('\0').filter(Boolean);
    const voltam = []; const somem = [];
    for (let i = 0; i + 1 < nomes.length; i += 2) (nomes[i].startsWith('D') ? somem : voltam).push(nomes[i + 1]);
    if (!voltam.length && !somem.length) continue;
    if (voltam.length) git(wt, ['--literal-pathspecs', 'checkout', '-q', antes, '--', ...voltam]);
    if (somem.length) git(wt, ['--literal-pathspecs', 'rm', '-q', '--', ...somem]);
    git(wt, ['-c', 'user.name=agy-sdlc', '-c', 'user.email=agy-sdlc@local', 'commit', '-q', '-m', mensagem]);
  }
}

export function refazerIntegracao(wt, p, base) {
  const alvo = alvoDoRefazer(p);
  const antes = head(wt);
  if (!alvo || !voltarPara(wt, alvo)) return { ok: false, motivo: `não foi possível voltar para ${alvo || 'o commit inicial'}` };
  manterOQueNaoEDoDev(wt, p, antes); // antes de juntar a base: o que ela trouxe de novo não é diferença desta demanda
  const ref = baseDoDiff(wt, base);
  if (git(wt, ['merge', '--no-ff', '--no-edit', '-q', ref], { permitirFalha: true }) === null) {
    git(wt, ['merge', '--abort'], { permitirFalha: true });
    voltarPara(wt, antes); // a junção com a base que já estava feita não se perde: quem chamou segue sem recomeçar
    return { ok: false, conflito: true, motivo: `conflito ao juntar ${ref} no refazer` };
  }
  return { ok: true, alvo, base: ref };
}
