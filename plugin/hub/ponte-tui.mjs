// Hook da TUI de Claude Code e Codex (E4/E6): lê o evento no stdin e responde pela política do hub. A configuração do run
// vem de BATUTA_PONTE (ou do 1º argumento). Sem ela, PreToolUse nega (código 2): hook sem política nunca libera nada.
import { sessaoDoEstudio } from '../hooks/comum.mjs';
import { executarPonte } from './lib/ponte-tui.mjs';

const partes = [];
process.stdin.on('data', (d) => partes.push(d));
process.stdin.on('end', () => {
  // BATUTA_PONTE só existe no ambiente que o hub ou o Estúdio montou; sem ela, a conversa pode ter sido reaberta à mão com o mesmo --settings.
  const foraDoEstudio = !process.env.BATUTA_PONTE && !sessaoDoEstudio();
  const r = executarPonte(Buffer.concat(partes).toString('utf8'), process.env.BATUTA_PONTE || process.argv[2] || '', { foraDoEstudio });
  if (r.saida) process.stdout.write(r.saida);
  if (r.erro) process.stderr.write(r.erro);
  process.exitCode = r.codigo;
});
