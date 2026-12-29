// Destinos de gravação de um comando de shell, para a regra que protege a pasta da suíte de aceite. Antes a regra negava todo
// comando que citasse a pasta e gravasse em qualquer lugar: rodar a suíte e guardar o log fora dela era barrado.
// Aqui o comando é lido palavra por palavra e só passa o que foi entendido por inteiro: comandos de uma lista, destino em
// caminho absoluto, variável literal definida uma vez. Qualquer outra forma responde "grava na pasta" (nega, como antes).
// É a primeira barreira, não a garantia: quem garante o teste intacto é o hub, pelo hash (aceite.mjs, barraDoAceite).
import { posix } from 'node:path';

// Comandos que não gravam em arquivo pelos argumentos.
const SO_LEEM = new Set(['cd', 'echo', 'printf', 'cat', 'head', 'tail', 'grep', 'ls', 'wc', 'pwd', 'true', 'false', 'cut', 'tr', 'stat', 'basename', 'dirname', 'sleep', 'exit']);
// Comandos em que todo argumento que não é opção é um destino.
const ESCREVEM = new Set(['tee', 'mkdir', 'touch']);
const OPCAO_NODE = /^--(?:test|test-only|no-warnings|experimental-strip-types|test-(?:name-pattern|reporter|timeout|concurrency|isolation)(?:=.*)?)$/;
const OPCAO_NPM = /^(?:--|-s|--silent|--run)$/;
const EXECUTORES = new Set(['vitest', 'jest', 'mocha', 'ava']);
// Do Jest e do Vitest, só as que não gravam nem carregam arquivo: fora `-u`, `--outputFile`, `--coverage`, `--config`, `--reporters`.
const OPCAO_EXECUTOR = /^(?:-i|--runInBand|--json|--verbose|--silent|--ci|--bail|--no-cache|--no-coverage|--forceExit|--detectOpenHandles|--runTestsByPath|--passWithNoTests|-t|--(?:testNamePattern|maxWorkers|testTimeout|bail)=[^$`]*)$/;
const OPCAO_SET = /^[-+][eux]*o?$/;
// Nomes que mudam como o shell acha arquivo ou comando, ou que ele mesmo preenche (o valor lido não seria o atribuído).
export const NOME_ESPECIAL = /^(?:_.*|BASH.*|ZSH.*|zsh.*|NODE.*|npm_.*|PATH|path|fpath|FPATH|HOME|IFS|CDPATH|cdpath|PWD|OLDPWD|ENV|ZDOTDIR|SHELLOPTS|GLOBIGNORE|LD_.*|RANDOM|SRANDOM|SECONDS|EPOCH.*|LINENO|REPLY|reply|OPTARG|OPTIND|MATCH|match|argv|ARGC|ARGV0|status|options|prompt|FUNCNAME|DIRSTACK|dirstack|GROUPS|E?UID|E?GID|USERNAME|PPID|TTYIDLE|TRY_BLOCK.*|SHLVL|HIST.*|COLUMNS|LINES|pipestatus|PIPESTATUS)$/;
const ABSOLUTO = /^(?:\/|[A-Za-z]:\/)/;

class Duvida extends Error {}
const duvida = () => { throw new Duvida(); };

/**
 * Lê o comando em ordem e chama `aoFechar(segmento)` a cada separador. Segmento: { palavras, destinos, antes, depois }.
 * Palavra: { texto, incerta (o valor final não é conhecido), curinga, atribuicao (nome, se é `NOME=valor`) }.
 */
function ler(cmd, vars, aoFechar) {
  let i = 0;
  let antes = '';
  let seg = { palavras: [], destinos: [] };
  let espera = null; // redirecionamento à espera do arquivo: 'leitura' ou 'gravacao'
  const fechar = (depois) => {
    if (espera) duvida();
    aoFechar({ ...seg, antes, depois });
    antes = depois;
    seg = { palavras: [], destinos: [] };
  };

  /** `$...` a partir de i: devolve { texto, incerta } e avança. */
  const expansao = (entreAspas) => {
    const resto = cmd.slice(i);
    let m = /^\$\?/.exec(resto) || /^\$\{(?:pipestatus|PIPESTATUS)\[\d+\]\}/.exec(resto);
    if (m) { i += m[0].length; return { texto: '0', incerta: false }; }
    m = /^\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/.exec(resto);
    if (!m) duvida(); // $(...), $'...', ${x:-y}, $1, $$
    i += m[0].length;
    if (cmd[i] === '[' || cmd[i] === ':') duvida(); // zsh: índice e modificador valem aqui
    const nome = m[1] || m[2];
    if (!vars.has(nome)) return { texto: '', incerta: true };
    const valor = vars.get(nome);
    // Sem aspas o bash divide o valor em palavras e expande curinga.
    return { texto: valor, incerta: !entreAspas && /[\s*?[\]{}~]/.test(valor) };
  };

  const palavra = () => {
    const inicio = i;
    const p = { texto: '', incerta: false, curinga: false, atribuicao: /^([A-Za-z_]\w*)=/.exec(cmd.slice(inicio))?.[1] || null };
    const soma = (e) => { p.texto += e.texto; p.incerta ||= e.incerta; };
    while (i < cmd.length) {
      const c = cmd[i];
      if (/[\s;|&<>]/.test(c)) break;
      if (/[`(){}]/.test(c) || (c === '#' && i === inicio)) duvida(); // substituição, bloco, comentário
      if (c === '\\') { if (cmd[i + 1] !== '\n') duvida(); i += 2; continue; }
      if (c === "'") {
        const f = cmd.indexOf("'", i + 1);
        if (f < 0) duvida();
        p.texto += cmd.slice(i + 1, f); i = f + 1; continue;
      }
      if (c === '"') {
        i++;
        while (cmd[i] !== '"') {
          if (i >= cmd.length || cmd[i] === '`') duvida();
          if (cmd[i] === '$') { soma(expansao(true)); continue; }
          if (cmd[i] === '\\') { p.texto += cmd.slice(i, i + 2); p.incerta = true; i += 2; continue; }
          p.texto += cmd[i++];
        }
        i++; continue;
      }
      if (c === '$') { soma(expansao(false)); continue; }
      if (/[*?[\]~%^]/.test(c) || (c === '=' && i === inicio)) p.curinga = true;
      p.texto += c; i++;
    }
    return p;
  };

  while (i < cmd.length) {
    const c = cmd[i];
    if (c === '\\' && cmd[i + 1] === '\n') { i += 2; continue; }
    if (c === '\n') { i++; fechar('\n'); continue; }
    if (/\s/.test(c)) { i++; continue; }
    const resto = cmd.slice(i);
    const red = /^(?:\d*(>>|>\||>&|>|<)|(&>>|&>))/.exec(resto);
    if (red) {
      if (espera) duvida();
      const op = red[1] || red[2];
      i += red[0].length;
      if (/[!|&(<>]/.test(cmd[i] || '')) duvida(); // `<<`, `<>`, `<(`, `>!`: outro sentido
      if (op === '>&') {
        const d = /^(?:\d+|-)(?=[\s;|&]|$)/.exec(cmd.slice(i)); // 2>&1: só duplica o descritor
        if (d) { i += d[0].length; continue; }
      }
      espera = op === '<' ? 'leitura' : 'gravacao';
      continue;
    }
    const sep = /^(?:&&|\|\||[;|&])/.exec(resto);
    if (sep) { i += sep[0].length; fechar(sep[0]); continue; }
    const p = palavra();
    if (espera === 'gravacao') seg.destinos.push(p);
    else if (!espera) seg.palavras.push(p);
    espera = null;
  }
  fechar('');
}

/**
 * O comando grava dentro da pasta protegida, ou pode gravar? `naPasta(caminho)` diz se um caminho (com `/`) está na pasta.
 * Devolve true na dúvida: só responde false quando todo destino foi lido e fica fora dela.
 */
export function gravaNaPastaPorShell(cmd, naPasta) {
  const vars = new Map();

  const conferirDestino = (p) => {
    const t = p.texto;
    // Relativo também é dúvida: a pasta atual do shell pode ter mudado num comando anterior da mesma sessão.
    if (p.incerta || p.curinga || !ABSOLUTO.test(t) || /[\\$`*?[\]{}~]/.test(t) || /(^|\/)\.\.(\/|$)/.test(t)) duvida();
    if (naPasta(posix.normalize(t))) duvida();
  };

  const atribuir = (p, { palavras, destinos, antes, depois }) => {
    // Só `NOME=valor` sozinho, fora de && || | &, e uma vez por nome: senão o valor na hora do uso não é certo.
    if (palavras.length > 1 || destinos.length || !['', ';', '\n'].includes(antes) || !['', ';', '\n', '&&'].includes(depois)) duvida();
    if (p.incerta || p.curinga || vars.has(p.atribuicao) || NOME_ESPECIAL.test(p.atribuicao)) duvida();
    vars.set(p.atribuicao, p.texto.slice(p.atribuicao.length + 1));
  };

  const conferir = (seg) => {
    seg.destinos.forEach(conferirDestino);
    // `timeout 500 npx jest ...`: o prazo só envolve o comando, que é conferido como se viesse sozinho.
    if (/^(?:\/usr)?(?:\/bin\/)?timeout$/.test(seg.palavras[0]?.texto || '') && /^\d+[smh]?$/.test(seg.palavras[1]?.texto || '') && seg.palavras[2] && !seg.palavras[2].atribuicao) seg = { ...seg, palavras: seg.palavras.slice(2), destinos: [] };
    const [bin, ...args] = seg.palavras;
    if (!bin) return;
    if (bin.atribuicao) { atribuir(bin, seg); return; }
    if (bin.incerta || bin.curinga) duvida();
    // Mesmo entre aspas simples: comando que avalia o argumento como conta (`exit 'a[$(x)]'` no zsh) rodaria a substituição.
    if (args.some((a) => /\$\(|`/.test(a.texto))) duvida();
    const nome = bin.texto.replace(/^\/(?:usr\/(?:local\/)?)?bin\//, '');
    const opcoes = args.filter((a) => a.texto.startsWith('-')).map((a) => a.texto);
    const outros = args.filter((a) => !a.texto.startsWith('-'));
    if (SO_LEEM.has(nome)) {
      if (nome === 'printf' && (opcoes.length || args[0]?.incerta)) duvida(); // printf -v muda variável
      return;
    }
    if (args.some((a) => a.incerta)) duvida();
    if (nome === 'set') { if (!args.every((a) => OPCAO_SET.test(a.texto) || a.texto === 'pipefail')) duvida(); return; }
    if (ESCREVEM.has(nome)) {
      if (!outros.length || opcoes.some((o) => o.includes('/'))) duvida();
      outros.forEach(conferirDestino);
      return;
    }
    if (nome === 'node') {
      const cita = outros.some((a) => naPasta(a.texto));
      if (!opcoes.every((o) => OPCAO_NODE.test(o)) || (cita && !opcoes.includes('--test'))) duvida();
      return;
    }
    if (['npm', 'pnpm', 'yarn'].includes(nome)) {
      const script = outros[0]?.texto === 'run' ? outros[1]?.texto : outros[0]?.texto;
      if (!/^test(?::[\w:-]+)?$/.test(script || '') || !opcoes.every((o) => OPCAO_NPM.test(o))) duvida();
      return;
    }
    if (nome === 'npx' && EXECUTORES.has(args[0]?.texto) && opcoes.every((o) => OPCAO_NPM.test(o) || (/^(?:jest|vitest)$/.test(args[0].texto) && OPCAO_EXECUTOR.test(o)))) return;
    duvida(); // comando fora da lista
  };

  try {
    ler(String(cmd || ''), vars, conferir);
    return false;
  } catch (e) {
    if (e instanceof Duvida) return true;
    throw e;
  }
}
