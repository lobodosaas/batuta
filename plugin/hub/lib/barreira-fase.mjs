// F10b: a barreira de fase futura olha o diff da FASE INTEIRA na integração, não só o commit da tentativa atual.
// O que uma tentativa anterior já levou para a integração (ou o que ficou commitado na branch de um dev que não rodou de novo)
// continua lá; olhar só o commit da tentativa deixava passar o arquivo e, ao contrário, tratava a remoção dele como gap.
//
// Regras:
// - O diff vai do começo da fase (o commit do aceite da fase; sem aceite, o commit em que a fase abriu ou o `commit_inicial`)
//   até o HEAD da integração. Arquivo adicionado e depois apagado nem aparece nele.
// - Remoção (status D) nunca é barrada.
// - Cada arquivo é atribuído ao dev que o escreveu (commits próprios da branch dele, sem os merges da integração) e checado
//   contra as tarefas futuras DELE. Sem autor identificável, vale a tarefa futura de qualquer dev da fase: o gap vai a esse dono.
// Limite conhecido: só arquivos inteiros. Trecho de fase futura dentro de arquivo que a fase atual também pede (uma rota, uma
// função) não é visto aqui; fica com o review e o aceite da fase.
import { git } from './git.mjs';
import { arquivosDeFaseFutura } from './fases.mjs';

/** Commit em que a fase começou: o do aceite desta fase, senão o em que ela abriu, senão o inicial da demanda. */
export function inicioDaFase(p, fase) {
  if (p.aceite?.commit && String(p.aceite.chave) === String(fase ?? 'unica')) return p.aceite.piso || p.aceite.commit;
  return p.commit_fase || p.commit_inicial || null;
}

/** Arquivos que existem em `HEAD` e mudaram (A, M, T) desde `inicio`. Remoção fica de fora. */
function presentesDesde(wt, inicio) {
  const saida = git(wt, ['diff', '--name-status', '--no-renames', '-z', inicio, 'HEAD'], { permitirFalha: true });
  if (saida === null) return null;
  const partes = saida.split('\0').filter((x) => x !== '');
  const out = [];
  for (let i = 0; i + 1 < partes.length; i += 2) if (!partes[i].startsWith('D')) out.push(partes[i + 1]);
  return out;
}

/** Arquivos que os commits PRÓPRIOS do dev (primeiro pai da branch, sem merges da integração) tocaram desde `inicio`. */
function tocadosPeloDev(wt, inicio, branch) {
  const saida = git(wt, ['log', '--first-parent', '--no-merges', '--name-only', '--no-renames', '--format=', '-z', `${inicio}..${branch}`], { permitirFalha: true });
  return new Set(String(saida || '').split('\0').map((x) => x.replace(/^\n+/, '')).filter(Boolean));
}

/**
 * Gaps de arquivo de fase futura presente na integração. `devs`: [{ dono: 'dev-1', branch }]. Devolve [] sem plano, em fase única
 * ou quando o começo da fase não está no histórico; `null` quando não deu para ler o diff (quem chama decide).
 */
export function gapsDeFaseFutura({ wt, inicio, plano, fase, devs }) {
  if (fase === null || fase === undefined || !inicio) return [];
  if (git(wt, ['merge-base', '--is-ancestor', inicio, 'HEAD'], { permitirFalha: true }) === null) return null;
  const presentes = presentesDesde(wt, inicio);
  if (presentes === null) return null;
  const autores = new Map(devs.map((d) => [d.dono, tocadosPeloDev(wt, inicio, d.branch)]));
  const gaps = [];
  const visto = new Set();
  for (const arquivo of presentes) {
    const escritores = devs.filter((d) => autores.get(d.dono).has(arquivo)).map((d) => d.dono);
    for (const dono of escritores.length ? escritores : devs.map((d) => d.dono)) {
      for (const f of arquivosDeFaseFutura(plano, fase, dono, [arquivo])) {
        const chave = `${dono}|${f.arquivo}`;
        if (visto.has(chave)) continue;
        visto.add(chave);
        gaps.push({ dono, descricao: `arquivo de fase futura na integração: ${f.arquivo} (tarefa ${f.tarefa}, fase ${f.fase}). Remova-o (git rm ${f.arquivo}) e não o recrie nesta fase; remover não é barrado, e ele só entra na fase ${f.fase}` });
      }
    }
  }
  return gaps;
}
