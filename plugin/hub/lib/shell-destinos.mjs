// Destinos de gravação de um comando de shell, para a regra que protege a pasta da suíte de aceite. Antes a regra negava todo
// comando que citasse a pasta e gravasse em qualquer lugar: rodar a suíte e guardar o log fora dela era barrado.
// Aqui o comando é lido palavra por palavra e só passa o que foi entendido por inteiro: comandos de uma lista, destino em
// caminho absoluto, variável literal definida uma vez. Qualquer outra forma responde "grava na pasta" (nega, como antes).
// É a primeira barreira, não a garantia: quem garante o teste intacto é o hub, pelo hash (aceite.mjs, barraDoAceite).
// O mesmo leitor responde se um comando só lê (soLeituras, para o plano) e se só grava no rascunho do agente (rascunho.mjs).
import { accessSync, constants } from 'node:fs';
import { posix } from 'node:path';

// Comandos que não gravam em arquivo pelos argumentos.
const SO_LEEM = new Set(['cd', 'echo', 'printf', 'cat', 'head', 'tail', 'grep', 'ls', 'wc', 'pwd', 'true', 'false', 'cut', 'tr', 'stat', 'basename', 'dirname', 'sleep', 'exit', 'nl', 'diff', 'jq', 'egrep', 'fgrep', 'cmp', 'comm', 'seq', 'du', 'df', 'free', 'nproc', 'which', 'wait']);
// Variável só do comando que vem depois dela, e que não muda o que ele roda nem onde grava.
const AMBIENTE_INOFENSIVO = /^(?:LC_\w+|LANG|TZ|CI|NO_COLOR|FORCE_COLOR|EXPO_OFFLINE)$/;
// Comandos em que todo argumento que não é opção é um destino.
const ESCREVEM = new Set(['tee', 'mkdir', 'touch']);
const OPCAO_NODE = /^--(?:test|test-only|no-warnings|experimental-strip-types|test-(?:name-pattern|reporter|timeout|concurrency|isolation)(?:=.*)?)$/;
const OPCAO_NPM = /^(?:--|-s|--silent|--run)$/;
const EXECUTORES = new Set(['vitest', 'jest', 'mocha', 'ava']);
// Do Jest e do Vitest, só as que não gravam nem carregam arquivo: fora `-u`, `--outputFile`, `--coverage`, `--config`, `--reporters`.
const DESTINO_DO_EXECUTOR = /^--(?:outputFile|cacheDirectory)$/;
const OPCAO_EXECUTOR = /^(?:-i|--runInBand|--json|--verbose|--silent|--ci|--bail|--no-cache|--no-coverage|--forceExit|--detectOpenHandles|--runTestsByPath|--passWithNoTests|-t|--(?:testNamePattern|maxWorkers|testTimeout|bail)=[^$`]*)$/;
// git que só lê, sem opção que grava (--output) ou abre programa.
const GIT_LE = new Set(['diff', 'log', 'show', 'status', 'grep', 'ls-files', 'blame', 'rev-parse', 'merge-base']);
const GIT_ABRE = /^(?:--ou|--ext|--textc|--op|-O)/;
const FIND_AGE = /^-(?:delete|exec|execdir|ok|okdir|fls|fprint\w*)$/;
// sed que só mostra: endereço opcional e p, d, q, = ou s///. O comando w e as opções w e e do s gravam ou executam.
const SED_ENDERECO = String.raw`(?:\d+|\$|\/(?:[^\/\\\n]|\\.)*\/I?)`;
const SED_COMANDO = String.raw`\s*(?:${SED_ENDERECO}(?:,${SED_ENDERECO})?\s*!?\s*)?(?:[pdq=]|s([\/|#,@])(?:(?!\1)[^\\\n]|\\.)*\1(?:(?!\1)[^\\\n]|\\.)*\1[gpI\d]*)\s*`;
const SED_UM = new RegExp(`^${SED_COMANDO}(?:[;\n]|$)`);
const sedSoMostra = (script) => { let r = script; if (!r.trim()) return false; while (r.trim()) { const m = SED_UM.exec(r); if (!m) return false; r = r.slice(m[0].length); } return true; };
const OPCAO_SET = /^[-+][eux]*o?$/;
// Nomes que mudam como o shell acha arquivo ou comando, ou que ele mesmo preenche (o valor lido não seria o atribuído).
export const NOME_ESPECIAL = /^(?:_.*|BASH.*|ZSH.*|zsh.*|NODE.*|npm_.*|PATH|path|fpath|FPATH|HOME|IFS|CDPATH|cdpath|PWD|OLDPWD|ENV|ZDOTDIR|SHELLOPTS|GLOBIGNORE|LD_.*|RANDOM|SRANDOM|SECONDS|EPOCH.*|LINENO|REPLY|reply|OPTARG|OPTIND|MATCH|match|argv|ARGC|ARGV0|status|options|prompt|FUNCNAME|DIRSTACK|dirstack|GROUPS|E?UID|E?GID|USERNAME|PPID|TTYIDLE|TRY_BLOCK.*|SHLVL|HIST.*|COLUMNS|LINES|pipestatus|PIPESTATUS)$/;
const ABSOLUTO = /^(?:\/|[A-Za-z]:\/)/;

class Duvida extends Error {}
const duvida = () => { throw new Duvida(); };

/**
 * Lê o comando em ordem e chama `aoFechar(segmento)` a cada separador. Segmento: { palavras, destinos, antes, depois, grupo (dentro de parênteses), cru }.
 * Palavra: { texto, incerta (o valor final não é conhecido), curinga, atribuicao (nome, se é `NOME=valor`), vazio (o texto se a variável
 * definida depois de um `&&` não chegou a ser definida) }.
 */
function ler(cmd, vars, aoFechar) {
  let i = 0;
  let antes = '';
  let seg = { palavras: [], destinos: [] };
  let espera = null; // redirecionamento à espera do arquivo: 'leitura' ou 'gravacao'
  let grupo = 0; // parênteses abertos
  let inicio = 0;
  const fechar = (depois) => {
    if (espera) duvida();
    aoFechar({ ...seg, antes, depois, grupo, cru: cmd.slice(inicio, i) });
    antes = depois;
    inicio = i;
    seg = { palavras: [], destinos: [] };
  };

  /** `$...` a partir de i: devolve { texto, incerta } e avança. */
  const expansao = (entreAspas) => {
    const resto = cmd.slice(i);
    let m = /^\$\?/.exec(resto) || /^\$\{(?:pipestatus|PIPESTATUS)\[\d+\]\}/.exec(resto);
    if (m) { i += m[0].length; return { texto: '0', vazio: '0', incerta: false }; }
    m = /^\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/.exec(resto);
    if (!m) duvida(); // $(...), $'...', ${x:-y}, $1, $$
    i += m[0].length;
    if (cmd[i] === '[' || cmd[i] === ':') duvida(); // zsh: índice e modificador valem aqui
    const nome = m[1] || m[2];
    if (!vars.has(nome)) return { texto: '', vazio: '', incerta: true };
    const { valor, talvez } = vars.get(nome);
    // Sem aspas o bash divide o valor em palavras e expande curinga.
    return { texto: valor, vazio: talvez ? '' : valor, incerta: !entreAspas && /[\s*?[\]{}~]/.test(valor) };
  };

  const palavra = () => {
    const inicio = i;
    const p = { texto: '', vazio: '', incerta: false, curinga: false, atribuicao: /^([A-Za-z_]\w*)=/.exec(cmd.slice(inicio))?.[1] || null };
    const soma = (e) => { p.texto += e.texto; p.vazio += e.vazio; p.incerta ||= e.incerta; };
    const letra = (t) => { p.texto += t; p.vazio += t; };
    while (i < cmd.length) {
      const c = cmd[i];
      if (/[\s;|&<>]/.test(c) || (c === ')' && grupo)) break;
      const chaves = c === '{' && /^\{[\w./-]*(?:,[\w./-]*)+\}/.exec(cmd.slice(i)); // {a,b}: vira mais de uma palavra
      if (chaves) { letra(chaves[0]); p.curinga = true; p.chaves = true; i += chaves[0].length; continue; }
      if (/[`(){}]/.test(c) || (c === '#' && i === inicio)) duvida(); // substituição, bloco, comentário
      if (c === '\\') { if (/[ ()!]/.test(cmd[i + 1] || '')) letra(cmd[i + 1]); else if (cmd[i + 1] !== '\n') duvida(); i += 2; continue; }
      if (c === "'") {
        const f = cmd.indexOf("'", i + 1);
        if (f < 0) duvida();
        letra(cmd.slice(i + 1, f)); i = f + 1; continue;
      }
      if (c === '"') {
        i++;
        while (cmd[i] !== '"') {
          if (i >= cmd.length || cmd[i] === '`') duvida();
          if (cmd[i] === '$') { soma(expansao(true)); continue; }
          if (cmd[i] === '\\') { letra(cmd.slice(i, i + 2)); p.incerta = true; i += 2; continue; }
          letra(cmd[i++]);
        }
        i++; continue;
      }
      if (c === '$') { soma(expansao(false)); continue; }
      if (/[*?[\]~%^]/.test(c) || (c === '=' && i === inicio)) p.curinga = true;
      letra(c); i++;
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
    // `( a; b ) > log`: o grupo abre onde caberia um comando, e depois dele só vem redirecionamento ou separador.
    if (c === '(') { if (seg.palavras.length || seg.destinos.length || espera || antes === ')' || cmd[i + 1] === '(') duvida(); i++; fechar('('); grupo++; continue; }
    if (c === ')') { if (!grupo) duvida(); i++; fechar(')'); grupo--; continue; }
    if (antes === ')' && !espera) duvida();
    const p = palavra();
    if (espera === 'gravacao') seg.destinos.push(p);
    else if (!espera) seg.palavras.push(p);
    espera = null;
  }
  if (grupo) duvida();
  fechar('');
}

/** A pasta do arquivo existe e dá para gravar nela? Com a variável vazia, `"$T/a.log"` vira `/a.log`: na raiz ninguém grava. */
const daParaGravar = (t) => { try { accessSync(posix.dirname(t), constants.W_OK); return true; } catch { return false; } };

/** O comando inteiro só lê: leitores conhecidos, `cd` e laço `for` com eles, sem gravar em lugar nenhum. Na dúvida, false. */
export const soLeituras = (cmd) => !gravaNaPastaPorShell(cmd, () => true, { soLeitores: true });

/**
 * O comando grava dentro da pasta protegida, ou pode gravar? `naPasta(caminho)` diz se um caminho (com `/`) está na pasta.
 * Devolve true na dúvida: só responde false quando todo destino foi lido e fica fora dela.
 * `soLeitores`: só comandos que leem, nem os executores de teste. `codigoLe(parte)`: o `node -e` da parte só lê (policy.mjs).
 */
export function gravaNaPastaPorShell(cmd, naPasta, { soLeitores = false, codigoLe = null } = {}) {
  const vars = new Map(); // nome → { valor, talvez }
  const doLaco = new Set(); let lacos = 0;

  const conferirDestino = (p) => {
    const t = p.texto;
    if (t === '/dev/null' && !p.incerta) return;
    // Relativo também é dúvida: a pasta atual do shell pode ter mudado num comando anterior da mesma sessão.
    if (p.incerta || p.curinga || !ABSOLUTO.test(t) || /[\\$`*?[\]{}~]/.test(t) || /(^|\/)\.\.(\/|$)/.test(t)) duvida();
    if (naPasta(posix.normalize(t))) duvida();
    if (p.vazio !== t && p.vazio && (!ABSOLUTO.test(p.vazio) || (naPasta(posix.normalize(p.vazio)) && daParaGravar(p.vazio)))) duvida();
  };

  const atribuir = (p, { palavras, destinos, antes, depois, grupo }) => {
    // Só `NOME=valor` sozinho, fora de || | &, de grupo e de laço, e uma vez por nome: senão o valor na hora do uso não é certo. Depois de `&&`
    // (`cd x && T=/y; a > "$T/l"`) ela pode não ter sido definida: o destino tem que servir também com ela vazia.
    if (palavras.length > 1 || destinos.length || grupo || lacos || !['', ';', '\n', '&&'].includes(antes) || !['', ';', '\n', '&&'].includes(depois)) duvida();
    if (p.incerta || p.curinga || vars.has(p.atribuicao) || doLaco.has(p.atribuicao) || NOME_ESPECIAL.test(p.atribuicao)) duvida();
    vars.set(p.atribuicao, { valor: p.texto.slice(p.atribuicao.length + 1), talvez: antes === '&&' });
  };

  const conferir = (seg) => {
    seg.destinos.forEach(conferirDestino);
    // Laço: `for f in a b; do cat "$f"; done`. O nome dele vale coisa diferente a cada volta: nunca serve de destino.
    const t = (n) => seg.palavras[n]?.texto || '';
    if (t(0) === 'for') {
      if (t(2) !== 'in' || !/^[A-Za-z_]\w*$/.test(t(1)) || NOME_ESPECIAL.test(t(1)) || seg.destinos.length) duvida();
      vars.delete(t(1)); doLaco.add(t(1)); lacos++;
      return;
    }
    if (t(0) === 'do') { if (!lacos) duvida(); seg = { ...seg, palavras: seg.palavras.slice(1), destinos: [] }; if (!seg.palavras.length || t(0) === 'for') duvida(); }
    if (t(0) === 'done') { if (!lacos || seg.palavras.length > 1) duvida(); lacos--; return; }
    // `timeout 500`, `nice -n 10` e `nohup` só envolvem o comando, que é conferido como se viesse sozinho.
    for (;;) {
      const env = t(0).replace(/^(?:\/usr)?\/bin\//, '');
      const n = env === 'timeout' && /^\d+[smh]?$/.test(t(1)) ? 2 : env === 'nice' && t(1) === '-n' && /^\d+$/.test(t(2)) ? 3 : env === 'nohup' ? 1 : 0;
      if (!n || !seg.palavras[n] || seg.palavras[n].atribuicao) break;
      seg = { ...seg, palavras: seg.palavras.slice(n), destinos: [] };
    }
    while (seg.palavras.length > 1 && AMBIENTE_INOFENSIVO.test(seg.palavras[0].atribuicao || '') && !seg.palavras[0].incerta) seg = { ...seg, palavras: seg.palavras.slice(1), destinos: [] };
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
      if (nome === 'printf' && (opcoes.length || args[0]?.incerta || args[0]?.curinga)) duvida(); // printf -v muda variável
      return;
    }
    // Daqui em diante uma opção pode gravar, e o shell pode montar uma: `{-delete,src}`, ou `*` com um arquivo chamado `-delete` na pasta.
    if (args.some((a) => a.chaves || (a.curinga && !/^[\w./]/.test(a.texto)))) duvida();
    if (nome === 'git') {
      const [sub, ...resto] = t(1) === '-C' ? args.slice(2) : args;
      if (!GIT_LE.has(sub?.texto) || resto.some((a) => GIT_ABRE.test(a.texto) || (a.incerta && !/^[\w./]/.test(a.texto)))) duvida();
      return;
    }
    if (args.some((a) => a.incerta)) duvida();
    if (nome === 'adb' && t(1) === 'devices' && args.length === 1) return; // como semCelular devolve qualquer `adb`
    if (nome === 'find') { if (args.some((a) => FIND_AGE.test(a.texto))) duvida(); return; }
    if (nome === 'sort') { if (args.some((a) => /^(?:-[a-zA-Z]*[oTS]|--[otc])/.test(a.texto))) duvida(); return; }
    if (nome === 'sed') {
      if (!opcoes.every((o) => /^-[nEr]+$/.test(o)) || !sedSoMostra(outros[0]?.texto || '')) duvida();
      return;
    }
    if (soLeitores) duvida();
    if (nome === 'set') { if (!args.every((a) => OPCAO_SET.test(a.texto) || a.texto === 'pipefail')) duvida(); return; }
    if (ESCREVEM.has(nome)) {
      if (!outros.length || opcoes.some((o) => o.includes('/'))) duvida();
      outros.forEach(conferirDestino);
      return;
    }
    if (nome === 'node') {
      if (/^(?:-e|-p|--eval|--print|--input-type=module)$/.test(t(1))) { if (!codigoLe?.(seg.cru.replace(/[\s;&|)]+$/, ''))) duvida(); return; }
      const cita = outros.some((a) => naPasta(a.texto));
      if (!opcoes.every((o) => OPCAO_NODE.test(o)) || (cita && !opcoes.includes('--test'))) duvida();
      return;
    }
    if (['npm', 'pnpm', 'yarn'].includes(nome)) {
      const script = outros[0]?.texto === 'run' ? outros[1]?.texto : outros[0]?.texto;
      if (!/^test(?::[\w:-]+)?$/.test(script || '') || !opcoes.every((o) => OPCAO_NPM.test(o))) duvida();
      return;
    }
    if (nome === 'export') { const [a] = args; if (args.length !== 1 || a.atribuicao !== 'TMPDIR') duvida(); conferirDestino({ ...a, texto: a.texto.slice(7), vazio: a.vazio.slice(7) }); return; }
    if (nome === 'npx' && (t(1) === 'eslint' || (t(1) === 'expo' && t(2) === 'lint'))) { if (!opcoes.every((o) => /^--(?:quiet|max-warnings(?:=\d+)?)$/.test(o))) duvida(); return; }
    if (nome === 'npx' && t(1) === 'tsc') { if (!opcoes.includes('--noEmit') || !opcoes.every((o) => /^(?:--noEmit|-p|--project|--pretty)$/.test(o))) duvida(); return; }
    if (nome === 'npx' && EXECUTORES.has(args[0]?.texto)) {
      // `--outputFile=/x/j.json` e `--cacheDirectory /x`: o executor grava ali, e o destino é conferido como os outros.
      args.forEach((a, n) => {
        const [, op, valor] = /^(--[a-zA-Z]+)(?:=([\s\S]*))?$/.exec(a.texto) || [];
        if (!op || !DESTINO_DO_EXECUTOR.test(op)) return;
        if (valor === undefined && !args[n + 1]) duvida();
        conferirDestino(valor === undefined ? args[n + 1] : { ...a, texto: valor, vazio: a.vazio.slice(op.length + 1) });
        opcoes.splice(opcoes.indexOf(a.texto), 1);
      });
    }
    if (nome === 'npx' && EXECUTORES.has(args[0]?.texto) && opcoes.every((o) => OPCAO_NPM.test(o) || (/^(?:jest|vitest)$/.test(args[0].texto) && OPCAO_EXECUTOR.test(o)))) return;
    duvida(); // comando fora da lista
  };

  try {
    ler(String(cmd || ''), vars, conferir);
    return lacos !== 0;
  } catch (e) {
    if (e instanceof Duvida) return true;
    throw e;
  }
}
