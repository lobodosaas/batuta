// Orientação do orquestrador (`specs/<slug>/orientacao.md`) que entra no pedido de cada agente.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Texto para os agentes desta demanda ('' sem nenhuma). Numa fase do enxame vale a da demanda-mãe e, depois, a da própria fase: é na mãe
 * que o orquestrador escreve quando uma fase para, e ela não chegava a ninguém.
 */
export function lerOrientacao(repo, p) {
  const de = (slug) => { try { return readFileSync(join(repo, 'specs', slug, 'orientacao.md'), 'utf8').trim(); } catch { return ''; } };
  return [...(p.fase_de ? [de(p.fase_de)] : []), de(p.slug)].filter(Boolean).join('\n\n');
}
