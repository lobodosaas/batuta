// PreToolUse (Bash/PowerShell): o orquestrador não roda os comandos do dono no hub (regras em dono.mjs e script-dono.mjs).
// A decisão vive em hub/lib/politica-orq.mjs (a mesma que a política do hub usa para o papel orquestrador); aqui só a entrada e a saída do Claude Code.
// Só age na sessão do Estúdio: fora dela quem pede é o dono.
import { lerEntrada, raizAdotada, sessaoDoEstudio } from './comum.mjs';
import { shellDoOrquestrador } from '../hub/lib/politica-orq.mjs';

if (!sessaoDoEstudio()) process.exit(0);
const ent = lerEntrada();
const raiz = raizAdotada(ent.cwd);
const cmd = ent.tool_input?.command;
if (!raiz || typeof cmd !== 'string') process.exit(0);
const motivo = shellDoOrquestrador({ cmd, raiz, cwd: ent.cwd });
if (motivo) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: `[agy-sdlc] ${motivo}` } }));
process.exit(0);
