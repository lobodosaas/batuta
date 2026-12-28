// Entrada da thread de aceite-prova.mjs. Arquivo à parte: aceite.mjs importa aceite-prova.mjs, e o ciclo travaria a thread ao carregar.
import { parentPort, workerData } from 'node:worker_threads';
import { provarVermelho } from './aceite.mjs';
import { prepararWorktreeSync } from './worktrees.mjs';

const { team, ...o } = workerData;
parentPort.postMessage(provarVermelho({ ...o, preparar: (dir) => prepararWorktreeSync(o.repo, dir, team) }));
