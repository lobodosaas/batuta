// Plano em fases paralelas (`data-tipo-demanda="enxame"`): cada fase do plano vira uma fase do enxame, com o time e o gerente dela. A
// SPEC com "## Fases" e as tarefas por fase só existiam escritas à mão, e o procedimento proíbe isso: o gerente nunca era chamado.
import { cruzam } from './caminhos-spec.mjs';

const daObra = (f) => (f.itens || []).filter((i) => i.tipo === 'tarefa' && /^dev-\d+$/.test(i.dono));
const unicos = (l) => [...new Set(l)];

/** Id da fase no enxame (`f2`) e o número dela no plano; `numeroDaFase` devolve null para fase que não veio do plano. */
export const idDaFase = (n) => `f${n}`;
export function numeroDaFase(plano, id) {
  const n = Number(/^f(\d+)$/.exec(String(id))?.[1]);
  return (plano?.fases || []).some((f) => f.n === n) ? n : null;
}

/**
 * Fases do plano no formato do enxame: { id, n, depende_de, arquivos, compartilhados, tarefas }. Arquivo que outra fase também lista vai
 * em `compartilhados`: o conflito, se houver, é do gerente na hora de juntar.
 */
export function fasesDoPlano(plano) {
  const fases = (plano?.fases || []).map((f) => ({ id: idDaFase(f.n), n: f.n, depende_de: (f.depende || []).map(idDaFase), tarefas: daObra(f), todos: unicos(daObra(f).flatMap((t) => t.arquivos)) }));
  return fases.map(({ todos, ...f }) => {
    const divide = (a) => fases.some((o) => o.id !== f.id && o.todos.some((b) => cruzam(a, b)));
    return { ...f, arquivos: todos.filter((a) => !divide(a)), compartilhados: todos.filter(divide) };
  });
}

/** O que impede este plano de virar enxame, dito para quem escreve o plano. Lista vazia: pode. */
export function errosDoEnxame(plano) {
  const fases = fasesDoPlano(plano);
  if (fases.length < 2) return ['plano do tipo enxame pede 2 ou mais fases: com uma só, use feature'];
  const erros = [];
  const ids = new Set(fases.map((f) => f.id));
  for (const f of fases) {
    if (!f.tarefas.length) erros.push(`a fase ${f.n} não tem tarefa de dev: no enxame cada fase é um time`);
    else if (!f.arquivos.length) erros.push(`a fase ${f.n} não tem arquivo só dela (divide ${f.compartilhados.slice(0, 4).join(', ')} com outra fase): junte as duas ou use feature`);
    for (const d of f.depende_de) if (!ids.has(d) || d === f.id) erros.push(`a fase ${f.n} tem data-depende em fase que não existe ou nela mesma (${d.slice(1)})`);
  }
  return erros;
}

/** Tarefa da própria mãe: só a correção pedida pela revisão final, depois de todas as fases entrarem. */
export const TAREFA_DA_MAE = '# dev-1: correção final da demanda-mãe\n\nO hub chama este dev só quando a revisão final da demanda-mãe (depois de todas as fases entrarem) reprova. Corrija o que os gaps apontam, no código que as fases entregaram.\n';

/** Seção "## Fases" da SPEC (lida por enxame.mjs lerFases). */
export function secaoFases(plano) {
  const celula = (l) => (l.length ? l.join(', ') : '-');
  return ['## Fases', '| Fase | Depende de | Arquivos | Compartilhados |', '|---|---|---|---|',
    ...fasesDoPlano(plano).map((f) => `| ${f.id} | ${celula(f.depende_de)} | ${celula(f.arquivos)} | ${celula(f.compartilhados)} |`), ''];
}

/**
 * Plano `feature` cujas fases andariam ao mesmo tempo: o aviso que o `plano gerar` devolve a quem conduz, ou null. Vale com 3 fases
 * independentes, ou 2 com mais de um dev em cada: abaixo disso o gerente custa mais do que adianta. `vagas`: maxAgentes(team).
 */
export function sugestaoDeEnxame(plano, vagas) {
  if (plano?.tipoDemanda !== 'feature') return null;
  const livres = fasesDoPlano(plano).filter((f) => f.arquivos.length && !f.compartilhados.length && !f.depende_de.length);
  const times = livres.filter((f) => new Set(f.tarefas.map((t) => t.dono)).size > 1);
  if (livres.length < 3 && times.length < 2) return null;
  return `as fases ${livres.map((f) => f.n).join(', ')} não dividem arquivo: podem andar ao mesmo tempo, cada uma com um gerente. Se nenhuma usa o que a outra entrega, troque o tipo do plano para data-tipo-demanda="enxame" (fase que usa código de outra leva data-depende="N"; a ADR não conta), rode plano gerar e confira de novo com o arquiteto${vagas < 4 ? `. Com max_agentes ${vagas} só cabe uma fase por vez: o dono aumenta em Time, no Estúdio` : ''}`;
}
