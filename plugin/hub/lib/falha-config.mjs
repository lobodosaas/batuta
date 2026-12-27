// Falha de configuração do orquestrador: não é do dev e não gasta tentativa de build (mesmo princípio do M2: só conta o que
// é da demanda). Dois casos:
//   - o comando de aceite (team.json → qualidade.cmd) não roda: comando não encontrado, script que não existe, runner ausente;
//   - arquivo "de outro dono" que a SPEC ou o plano da demanda prevê para o dev, mas falta na lista da tarefa dele.
// O gap vai ao dono "orquestrador" e a demanda fica `bloqueado` (o orquestrador corrige e roda `retomar`). Depois de
// `max_falhas_config` por demanda, vira pendência do dono (revisao_teto.config), para não virar laço.
export const MAX_FALHAS_CONFIG = 3;
export const DONO_CONFIG = 'orquestrador';

// Frases do shell, do Windows e dos gerenciadores quando o comando em si não existe ou não roda. De propósito estreito:
// "Cannot find module" e semelhantes aparecem em teste que quebra por culpa do código, e isso é do dev.
const NAO_RODA = [
  /(^|\n)[^\n]*\bcommand not found\b/i,
  /(^|\n)[^\n]*:\s*[^\n:]+:\s*not found\s*(\n|$)/i,
  /n.{1,3}o .{1,3}reconhecido como (um )?comando/i, // "não é reconhecido como um comando..." (o cmd.exe do Windows grava em cp850: "nÆo \x82 reconhecido")
  /is not recognized as an internal or external command/i,
  /(^|\n)\s*npm (ERR!|error) Missing script:/i,
  /(^|\n)\s*(error:\s*)?(script|task) ["'`]?[\w:.-]+["'`]? not found/i,
  /\bspawn [^\n]+ ENOENT\b/i,
  /(^|\n)\s*error: unknown command\b/i,
  /could not determine executable to run/i,
  /(^|\n)\s*(no test files found|no tests found, exiting|no test files were found)/i,
  // `node --test <caminho>` com caminho que não existe (ou a palavra {arquivos} que ninguém trocou): a linha inteira, na
  // coluna zero, é do node e não de um teste (a saída de teste vem recuada ou com prefixo).
  /(^|\n)Could not find '[^'\n]+'[ \t]*(\r?\n|$)/,
];

/**
 * O comando de aceite nem chegou a rodar teste? `codigo` é o código de saída (126 = não executável, 127 = não achado) e
 * `saida` o texto. Devolve o motivo curto, ou null (falha de teste de verdade, que é do dev).
 */
export function comandoQueNaoRoda(codigo, saida) {
  if (codigo === 127) return 'comando não encontrado (código 127)';
  if (codigo === 126) return 'comando sem permissão de execução (código 126)';
  const texto = String(saida || '');
  const hit = NAO_RODA.find((re) => re.test(texto));
  if (!hit) return null;
  const linha = texto.split(/\r?\n/).find((l) => hit.test(l)) || texto.trim().split(/\r?\n/)[0] || '';
  return `o comando não rodou: ${linha.trim().slice(0, 200)}`;
}

/** Resultado de estágio que devolve a demanda ao orquestrador por erro de configuração (transicionar trata `falha_config`). */
export function resultadoDeConfig({ motivo, gaps, inicio, run, detalhes }) {
  const lista = (gaps || []).map((g) => ({ ...g, dono: DONO_CONFIG, origem: 'config' }));
  return { resultado: 'fail', falha_config: true, motivo: `config: ${String(motivo).slice(0, 400)}`, gaps: lista, inicio, run, detalhes };
}

/** Teto de falhas de configuração por demanda (team.json → max_falhas_config; padrão 3). */
export const maxFalhasConfig = (team) => (Number.isInteger(team?.max_falhas_config) && team.max_falhas_config > 0 ? team.max_falhas_config : MAX_FALHAS_CONFIG);
