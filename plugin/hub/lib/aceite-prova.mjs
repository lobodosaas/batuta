// A prova do vermelho (aceite.mjs provarVermelho) monta um worktree, instala dependências e roda a suíte, tudo síncrono. No enxame há
// agentes de outras fases vivos no mesmo processo: aqui ela roda numa thread, e o hub continua respondendo a eles.
import { Worker } from 'node:worker_threads';

/** O mesmo resultado de `provarVermelho`, sem segurar o processo. `o`: os dados dela, com `team` no lugar de `preparar`. */
export function provarVermelhoFora(o) {
  return new Promise((resolve) => {
    let fim = null;
    const infra = (m) => ({ ok: false, saida: '', comando: '', motivo: `infra: a prova do teste vermelho não terminou: ${m}` });
    const w = new Worker(new URL('./aceite-prova-thread.mjs', import.meta.url), { workerData: JSON.parse(JSON.stringify(o)) });
    w.on('message', (r) => { fim = r; });
    w.on('error', (e) => { fim ??= infra(e.message); });
    w.on('exit', (c) => resolve(fim || infra(`a thread saiu com ${c}`)));
  });
}
