// PreToolUse (Edit/Write): o orquestrador não escreve código do produto, nem o que é do hub e do dono.
// As regras vivem em hub/lib/politica-orq.mjs (a mesma função que a política do hub usa para o papel orquestrador em
// qualquer harness); este hook só lê a entrada do Claude Code e devolve a negação no formato dele. Defesa em profundidade.
// Só age na sessão do Estúdio: fora dela quem pede é o dono.
import { isAbsolute, resolve } from 'node:path';
import { lerEntrada, raizAdotada, sessaoDoEstudio } from './comum.mjs';
import { escritaDoOrquestrador } from '../hub/lib/politica-orq.mjs';

if (!sessaoDoEstudio()) process.exit(0);
const ent = lerEntrada();
const alvo = ent.tool_input?.file_path || ent.tool_input?.notebook_path;
const raiz = raizAdotada(ent.cwd);
if (!alvo || !raiz) process.exit(0);

const motivo = escritaDoOrquestrador({ abs: resolve(ent.cwd || raiz, alvo), cru: isAbsolute(alvo) ? alvo : `${ent.cwd || raiz}/${alvo}`, raiz, ferramenta: ent.tool_name, entrada: ent.tool_input || {} });
if (motivo) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: `[agy-sdlc] ${motivo}` } }));
process.exit(0);
