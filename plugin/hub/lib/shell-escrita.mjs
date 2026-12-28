// Alvos de escrita de um comando de shell (bash e PowerShell), para a política do orquestrador (W9, GAP F). No Windows o Codex do
// orquestrador roda sem sandbox: a escrita por shell (`echo x > src/x.js`, `cp a src/`, `sed -i`, `Set-Content`, `node -e`) precisa
// passar pelo MESMO limite de escrita da ferramenta de arquivo. Aqui só se acham os alvos; quem julga é politica-orq.mjs.
//   alvosDeEscrita(comando, cwd) → { alvos: [caminho absoluto], inseguro: motivo | null }
// Falha fechada: comando que escreve e cujo alvo não dá para ler com segurança (variável, crase, subshell, glob, código inline que
// monta o caminho) volta `inseguro`. Comando sem escrita (leitura, git, o hub) volta sem alvos e sem motivo.
// O comando é lido sem o que vem na frente dele (VAR=valor, sudo, env, timeout, xargs, `then`); código entregue a um shell ou
// interpretador por here-doc, here-string ou pipe é lido como o código inline (`bash -c`, `node -e`).
import { homedir } from 'node:os';
import { isAbsolute, resolve } from 'node:path';
import { DESTINO_NULO, SEPARADOR, lexar } from './shell-lexar.mjs';

const nomeDe = (p) => String(p).replace(/^.*[\\/]/, '').replace(/\.(exe|cmd|bat|ps1)$/i, '').toLowerCase();
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh', 'fish', 'cmd', 'powershell', 'pwsh']);
const CD = new Set(['cd', 'pushd', 'set-location', 'sl', 'chdir']);
// Todos os argumentos que não são opção são alvo (rm a b, touch a, mkdir -p a, tee -a f).
const TODOS = new Set(['rm', 'rmdir', 'unlink', 'shred', 'del', 'erase', 'rd', 'touch', 'mkdir', 'md', 'tee', 'truncate']);
// Cmdlets do PowerShell: o alvo é -Path/-FilePath/-LiteralPath ou o primeiro argumento posicional (o resto é dado: -Value, texto).
const PS_UM = new Set(['set-content', 'sc', 'add-content', 'ac', 'out-file', 'clear-content', 'clc', 'new-item', 'ni', 'remove-item', 'ri', 'rename-item', 'rni', 'ren', 'set-item', 'si']);
const COPIA = new Set(['cp', 'install', 'ln', 'copy', 'cpi', 'copy-item', 'xcopy', 'robocopy']);
const MOVE = new Set(['mv', 'move', 'mi', 'move-item']);
const JS = new Set(['node', 'nodejs', 'deno', 'bun']);
const PYTHON = new Set(['python', 'python3', 'py']);
const OUTROS_INTERP = new Set(['perl', 'ruby', 'php']);
// Envelopes: o comando de verdade vem depois deles (com as opções do envelope no meio). VAR=valor e palavras do shell na frente também saem.
const ENVELOPES = new Set(['sudo', 'doas', 'env', 'command', 'builtin', 'exec', 'nohup', 'time', 'nice', 'ionice', 'timeout', 'setsid', 'stdbuf', 'xargs', 'start', 'call']);
const PALAVRAS_DO_SHELL = new Set(['{', '}', '!', 'if', 'then', 'else', 'elif', 'fi', 'do', 'done', 'while', 'until']);
const ATRIBUICAO = /^[A-Za-z_]\w*=/;
const semVersao = (n) => n.replace(/[\d.]+$/, ''); // python3.12, node22
const CONHECIDOS = new Set([...CD, ...SHELLS, ...JS, ...PYTHON, ...OUTROS_INTERP, ...TODOS, ...PS_UM, ...COPIA, ...MOVE, ...ENVELOPES, 'sed', 'dd', 'curl', 'wget', 'invoke-webrequest', 'iwr', 'invoke-restmethod', 'irm', 'tar', 'unzip', 'expand-archive', 'find', 'rsync', 'patch', 'git', 'eval', 'iex', 'invoke-expression', 'source']);
const conhecido = (n) => CONHECIDOS.has(n) || CONHECIDOS.has(semVersao(n));
// Com xargs o alvo vem pela entrada: comando que escreve no que recebe por argumento não dá para ler.
const ESCREVE_NO_ARGUMENTO = new Set([...TODOS, ...PS_UM, ...COPIA, ...MOVE, 'sed', 'patch', 'rsync']);

/**
 * Tira da frente VAR=valor, palavras do shell (`then`, `do`, `{`) e envelopes (sudo, env, timeout 5, nice -n 5, xargs): devolve as
 * palavras a partir do comando de verdade. [] = comando que este leitor não trata (não escreve arquivo por argumento).
 */
function desembrulhar(w, nega) {
  let i = 0;
  let viaXargs = false;
  for (;;) {
    while (i < w.length && (ATRIBUICAO.test(w[i]) || PALAVRAS_DO_SHELL.has(w[i]))) i++;
    if (i >= w.length) return [];
    const envelope = nomeDe(w[i]);
    if (!ENVELOPES.has(envelope)) {
      // xargs entrega pela entrada o alvo de quem escreve no argumento e o código de um shell ou interpretador.
      const interp = semVersao(envelope);
      if (viaXargs && (ESCREVE_NO_ARGUMENTO.has(envelope) || SHELLS.has(envelope) || JS.has(interp) || PYTHON.has(interp) || OUTROS_INTERP.has(interp))) { nega(`xargs entrega o alvo ou o código de ${envelope} pela entrada`); return []; }
      return w.slice(i);
    }
    if (envelope === 'xargs') viaXargs = true;
    // O comando é a primeira palavra conhecida depois das opções do envelope; palavra desconhecida que não é valor de opção é o comando.
    let j = i + 1;
    for (; j < w.length; j++) {
      const x = w[j];
      // env -S monta o comando a partir de um texto; env -C e sudo -D trocam a pasta: este leitor não acompanha.
      // Vale também em grupo de letras (-iS) e abreviado (--s, --c, --chd).
      if ((envelope === 'env' && /^-[A-Za-z0-9]*[SC]|^--[sc]/.test(x)) || (/^(?:sudo|doas)$/.test(envelope) && /^-[A-Za-z]*D|^--chd/.test(x))) { nega(`${envelope} ${x.split('=')[0]} troca o comando ou a pasta`); return []; }
      if (x.startsWith('-') || ATRIBUICAO.test(x) || /^\d+(?:\.\d+)?[smhd]?$/.test(x)) continue;
      if (conhecido(nomeDe(x))) break;
      if (!w[j - 1].startsWith('-')) return [];
    }
    if (j >= w.length) return [];
    i = j;
  }
}

// Escreve, ou pode escrever, no texto sem os literais entre aspas (usado quando o comando não se deixa ler).
const PODE_ESCREVER = /(^|[^\d&>])>>?\s*(?!&|\/dev\/null\b|nul\b|\$null\b)[^\s|&;]|(?<![.\w-])(?:Set-Content|Add-Content|Out-File|New-Item|Copy-Item|Move-Item|Remove-Item|Rename-Item|Clear-Content|tee|mv|cp|touch|mkdir|rm|rmdir|del|erase|install|ln|truncate|shred|robocopy|xcopy|dd|sc|ac|ni|ri|mi|cpi|ren|rni|md|rd)\b|\bsed\s+(?:-\w*i|--in-place)|\bperl\s+-\w*i|\b(?:writeFile|appendFile|createWriteStream|copyFile|rename|unlink|rmSync|mkdirSync)\w*\s*\(|(?:^|[\s;&|(`])(?:[^\s;&|()]*[\\/])?(?:rsync|patch)(?:\.exe)?\s|\bgit\b[^|;&\n]*\s(?:apply|am)\b|\bfind\b[^|;&\n]*\s(?:-(?:delete|fprint0?|fprintf|fls)\b|(?!\{\}(?:[\s;|&]|$))[^\s|;&]*\{)/i;
const semLiterais = (t) => String(t).replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, '""');

// Heredoc: o corpo é dado (texto de arquivo) e sai antes de ler o comando. Quando quem o recebe é um shell ou interpretador sem
// script, o corpo é código: fica guardado (com o que vem antes dele na linha) para ser lido por quem o consome.
const HEREDOC = /<<-?\s*(['"]?)([A-Za-z_][\w-]*)\1[^\n]*\n[\s\S]*?\n[ \t]*\2[ \t]*(?=\n|$)/g;
function tirarHeredoc(t) {
  const docs = [];
  const limpo = String(t).replace(HEREDOC, (m, _aspas, delim, pos, tudo) => {
    const fimCabeca = m.indexOf('\n');
    docs.push({ delim, corpo: m.slice(fimCabeca + 1, m.lastIndexOf('\n')), antes: tudo.slice(tudo.lastIndexOf('\n', pos) + 1, pos) });
    return m.slice(0, fimCabeca);
  });
  return { limpo, docs };
}

// Comando que não se deixa ler (variável, crase, barra): quem recebe o here-doc ou o pipe é um shell ou interpretador sem script?
const INTERPRETA = 'bash|sh|zsh|dash|ksh|fish|cmd|powershell|pwsh|node|nodejs|deno|bun|python|py|perl|ruby|php';
const NA_FRENTE = String.raw`(?:(?:[A-Za-z_]\w*=\S*|sudo|doas|env|exec|nohup|time|command|builtin|nice|ionice|timeout|setsid|stdbuf|-\S+|\d+[smhd]?)\s+)*`;
const QUEM_INTERPRETA = String.raw`["']?(?:[^\s"';&|<>]*[\\/])?(?:${INTERPRETA})[\d.]*(?:\.exe)?["']?(?:\s+-[\w-]*)*\s*`;
const CONSOME_CODIGO = new RegExp(String.raw`(?:^|[;&|(\`]|\$\()\s*${NA_FRENTE}${QUEM_INTERPRETA}$`, 'i');
const PIPE_PARA_CODIGO = new RegExp(String.raw`(?<!\|)\|(?!\|)&?\s*${NA_FRENTE}${QUEM_INTERPRETA}(?:$|[;&|)\n])`, 'im');
const CODIGO_QUE_ESCREVE = /\bopen\s*\(|\b(?:write_text|write_bytes|shutil|subprocess|child_process|spawn\w*|exec\w*|system|unlink|rename|File|IO)\b|\bos\.\w+\s*\(/;

const ESCRITAS_JS = 'writeFileSync|appendFileSync|writeFile|appendFile|createWriteStream|copyFileSync|copyFile|cpSync|cp|renameSync|rename|rmSync|rm|unlinkSync|unlink|mkdirSync|mkdir|rmdirSync|rmdir|truncateSync|truncate|symlinkSync|symlink|linkSync|link';
/** Código inline de node/deno/bun: alvos literais das escritas; escrita com alvo montado, processo filho ou eval = inseguro. */
function codigoJs(codigo, alvo) {
  const todas = [...codigo.matchAll(new RegExp(`\\b(?:${ESCRITAS_JS})\\s*\\(`, 'g'))].length;
  let lidas = 0;
  for (const m of codigo.matchAll(new RegExp(`\\b(?:${ESCRITAS_JS})\\s*\\(\\s*(['"\`])((?:(?!\\1)[^\\\\$])*)\\1`, 'g'))) { alvo(m[2]); lidas++; }
  if (todas > lidas) return 'o código escreve arquivo com o caminho montado';
  if (/\b(?:child_process|spawn|spawnSync|exec|execSync|execFile|execFileSync|fork|eval|Function)\b|\bimport\s*\((?!\s*(['"])\.{1,2}\/[\w./-]+\1\s*\))/.test(codigo)) return 'o código chama processo, eval ou import dinâmico';
  if (/\b(?:openSync|open)\s*\(/.test(codigo) && /['"`](?:w|a|wx|ax|r\+|w\+|a\+)['"`]/.test(codigo)) return 'o código abre arquivo para escrita';
  return null;
}
/** Argumentos de cada `open(...)` do código, separados no nível de cima (parênteses, colchetes, chaves e aspas). null = não fechou. */
function chamadasOpen(codigo) {
  const out = [];
  for (const m of codigo.matchAll(/\bopen\s*\(/g)) {
    const args = ['']; let prof = 0; let aspas = ''; let fechou = false;
    for (let i = m.index + m[0].length; i < codigo.length && !fechou; i++) {
      const c = codigo[i];
      if (aspas) { if (c === '\\') { args[args.length - 1] += c + (codigo[++i] ?? ''); continue; } if (c === aspas) aspas = ''; }
      else if (c === '#') break; // comentário no meio da chamada: não dá para ler
      else if (c === '"' || c === "'") aspas = c;
      else if ('([{'.includes(c)) prof++;
      else if (')]}'.includes(c)) { if (prof === 0) { fechou = true; continue; } prof--; }
      else if (c === ',' && prof === 0) { args.push(''); continue; }
      args[args.length - 1] += c;
    }
    out.push(fechou ? args.map((a) => a.trim()).filter(Boolean) : null);
  }
  return out;
}
const TEXTO_PY = /^(['"])((?:(?!\1)[^\\])*)\1$/;
/** Código inline de python: open() em modo de escrita com caminho literal vira alvo; o resto que escreve é inseguro. */
function codigoPython(codigo, alvo) {
  // Falha fechada: só é leitura o open() sem modo ou com modo literal sem w, a, x nem + (`open("x.json")`: o nome do arquivo não é modo).
  for (const a of chamadasOpen(codigo)) {
    if (!a || a.some((x) => x.startsWith('*'))) return 'o código abre arquivo de um jeito que não dá para ler';
    const nomeado = a.find((x) => /^mode\s*=/.test(x));
    const modo = nomeado ? nomeado.replace(/^mode\s*=\s*/, '') : a.slice(1).find((x) => !/^[A-Za-z_]\w*\s*=/.test(x));
    if (modo === undefined) continue;
    const m = TEXTO_PY.exec(modo);
    if (m && !/[wax+]/.test(m[2])) continue;
    const caminho = m ? TEXTO_PY.exec(a[0]) : null;
    if (!caminho) return 'o código abre arquivo para escrita com o caminho montado';
    alvo(caminho[2]);
  }
  if (/\b(?:write_text|write_bytes|shutil|subprocess|os\.system|os\.(?:remove|unlink|rename|replace|makedirs|mkdir|rmdir)|pathlib)\b/.test(codigo)) return 'o código escreve ou apaga arquivo, ou chama processo';
  return null;
}

/** Valor da opção `-Nome valor` / `--nome=valor` / `-n valor` (primeira que casar), ou null. */
function valorDa(args, re) {
  for (let i = 0; i < args.length; i++) {
    const m = /^(--?[\w-]+)=(.*)$/.exec(args[i]);
    if (m && re.test(m[1])) return m[2];
    if (re.test(args[i]) && args[i + 1] !== undefined) return args[i + 1];
  }
  return null;
}

export function alvosDeEscrita(comando, cwd = process.cwd(), { comCrus = false } = {}) {
  const alvos = [];
  // O mesmo alvo como foi escrito, sem arrumar `..` pelo texto: quem confere atalhos (symlink) anda o caminho no disco.
  const crus = [];
  const cru = (base, p) => (isAbsolute(p) || /^[a-zA-Z]:[\\/]/.test(p) ? p : `${base}/${p}`);
  // A casa do usuário como o shell a escreve: `~`, `~/x`, `$HOME`, `${HOME}`, `$env:USERPROFILE`. Sem isso `cd ~/.config`
  // seria lido como uma pasta `~` dentro do projeto. `~nome` (casa de outro usuário) não dá para ler.
  const casa = homedir();
  const til = (p) => (p === '~' ? casa : /^~[\\/]/.test(p) ? `${casa}${p.slice(1)}` : p);
  const outraCasa = (p) => /^~[^\\/]/.test(p);
  let inseguro = null;
  const nega = (m) => { inseguro ||= m; };

  const analisar = (texto, base, fundo) => {
    if (fundo > 3) return nega('comando aninhado demais');
    const { limpo, docs } = tirarHeredoc(texto);
    const toks = lexar(limpo);
    if (!toks) {
      if (PODE_ESCREVER.test(semLiterais(limpo))) nega('o comando escreve e o alvo não dá para ler (variável, crase, barra ou aspas abertas)');
      // A ação do find depois de `\;` ou entre aspas (`"-delete"`, `-del"ete"`).
      else if (/\bfind\b[\s\S]*\s-(?:delete|fprint|fls)/.test(limpo.replace(/\\[\s\S]/g, ' ').replace(/["']/g, ''))) nega('find com ação que apaga ou grava, num comando que não dá para ler');
      else if (docs.some((d) => CONSOME_CODIGO.test(d.antes) && (PODE_ESCREVER.test(d.corpo) || CODIGO_QUE_ESCREVE.test(d.corpo)))) nega('here-doc com código que escreve, para um shell ou interpretador, num comando que não dá para ler');
      else if (PIPE_PARA_CODIGO.test(semLiterais(limpo))) nega('pipe para um shell ou interpretador sem script, num comando que não dá para ler');
      else if (/(?:^|[\s;&|(`])(?:eval|iex|invoke-expression)\s/i.test(semLiterais(limpo))) nega('eval num comando que não dá para ler');
      return;
    }
    let dir = base;
    let dirCru = base;
    let seg = [];
    // Entrada do trecho em leitura: here-docs (pelo delimitador), here-strings (o texto) e se ele recebe um pipe.
    let entrada = [];
    let recebePipe = false;
    // Código pela entrada de um shell ou interpretador sem script: here-doc e here-string são lidos; o que vem por pipe não dá para ler.
    const daEntrada = (ctx, ler) => {
      for (const e of ctx.entrada) {
        if (e.ilegivel) { nega(`${e.ilegivel} para um shell ou interpretador sem script`); continue; }
        const k = e.texto === undefined ? docs.findIndex((d) => d.delim === e.doc && !d.lido) : -1;
        if (k >= 0) docs[k].lido = true;
        const corpo = e.texto ?? docs[k]?.corpo;
        if (corpo === undefined) nega('here-doc para um shell ou interpretador que não deu para ler'); else ler(corpo);
      }
      if (ctx.pipe && !ctx.entrada.length) nega('código pela entrada (pipe) para um shell ou interpretador sem script');
    };
    // Sem script: nenhum argumento posicional, ou a própria entrada. O valor de uma opção (bash -o, python -W, node -r) não é o script.
    // No shell a opção pode vir em grupo (`bash -euo pipefail`) ou com `+` (`+o`).
    const LEVA_VALOR = /^(?:[-+][A-Za-z]*[oO][A-Za-z]*|--rcfile|--init-file|-W|-X|-r|--require|--import|--loader|--experimental-loader|-C|--conditions|--env-file|--input-type|--title)$/;
    const semScript = (args) => {
      const p = args.filter((a, k) => (!/^[-+]/.test(a) || a === '-') && !(k > 0 && LEVA_VALOR.test(args[k - 1])));
      return !p.length || /^(?:-|\/dev\/stdin|\/dev\/fd\/0|\/proc\/self\/fd\/0)$/.test(p[0]);
    };
    const alvo = (p) => {
      if (outraCasa(String(p))) return nega(`alvo na casa de outro usuário (${p})`);
      const x = til(String(p));
      if (!x || DESTINO_NULO.test(x)) return;
      if (/[*?[{]/.test(x)) return nega(`alvo com glob (${x})`);
      alvos.push(isAbsolute(x) || /^[a-zA-Z]:[\\/]/.test(x) ? x : resolve(dir, x));
      crus.push(cru(dirCru, x));
    };
    const positionais = (args) => args.filter((a) => !a.startsWith('-')).flatMap((a) => a.split(','));
    const verbo = (palavras, ctx = { entrada: [], pipe: false }) => {
      const w = desembrulhar(palavras, nega);
      if (!w.length) return;
      const nome = nomeDe(w[0]);
      const interp = semVersao(nome);
      const args = w.slice(1);
      const pos = args.filter((a) => !a.startsWith('-') || a === '-');
      if (CD.has(nome)) {
        if (pos[0] && outraCasa(pos[0])) return nega(`cd para a casa de outro usuário (${pos[0]})`);
        // `cd` sem destino vai para a casa do usuário (bash, zsh, sh).
        const destino = pos[0] ? til(pos[0]) : (nome === 'cd' && process.platform !== 'win32' ? casa : null);
        if (destino) { dirCru = cru(dirCru, destino); dir = resolve(dir, destino); }
        return;
      }
      // eval roda o texto como comando: lê o texto literal; texto montado ($VAR, crase) não dá para ler.
      if (['eval', 'iex', 'invoke-expression'].includes(nome)) {
        const resto = args[0] === '--' ? args.slice(1) : args;
        const texto = resto.join(' ');
        if (!resto.length) { if (ctx.pipe) nega(`${nome} com o comando pela entrada`); return; }
        if (resto[0].startsWith('-')) return nega(`${nome} com opção`);
        if (/[$`]/.test(texto)) return nega(`${nome} com o comando montado`);
        // cd dentro do eval vale para o resto do comando, e este leitor não traz a pasta de volta.
        if (/(?:^|[\s;&|(])(?:cd|pushd|popd|chdir|set-location|sl)(?:\s|$)/i.test(texto)) return nega(`${nome} troca a pasta`);
        analisar(texto, dir, fundo + 1);
        return;
      }
      // source roda o arquivo no shell atual: vindo de outro comando (`<( cmd )`) ou da entrada, é código que não dá para ler.
      if (nome === 'source' || nome === '.') {
        if (ctx.entrada.some((e) => e.ilegivel) || /^\/dev\/(?:stdin|fd\/\d+)$|^\/proc\/self\/fd\/\d+$/.test(pos[0] || '')) nega(`${nome} com código de outro comando ou da entrada`);
        return;
      }
      if (SHELLS.has(nome)) {
        const i = args.findIndex((a) => /^(?:-\w*c\w*|\/[a-z]*c[a-z]*|-command|-encodedcommand)$/i.test(a));
        if (i >= 0 && /encodedcommand/i.test(args[i])) return nega('PowerShell -EncodedCommand');
        const inline = i >= 0 && args[i + 1] !== undefined ? args.slice(i + 1).join(' ') : null;
        if (inline !== null && inline !== '-') { analisar(inline, dir, fundo + 1); return; }
        // Sem -c e sem script (ou com -s): o código vem pela entrada.
        if (inline === '-' || semScript(args) || args.some((a) => /^-[a-z]*s[a-z]*$/.test(a))) daEntrada(ctx, (c) => analisar(c, dir, fundo + 1));
        return;
      }
      if (JS.has(interp)) {
        const i = args.findIndex((a) => /^(?:-e|-p|--eval|--print)$/.test(a));
        if (i >= 0) { const m = codigoJs(args.slice(i + 1).join(' '), alvo); if (m) nega(m); return; }
        if (semScript(args)) daEntrada(ctx, (c) => { const m = codigoJs(c, alvo); if (m) nega(m); });
        return;
      }
      if (PYTHON.has(interp)) {
        const i = args.findIndex((a) => a === '-c');
        if (i >= 0) { const m = codigoPython(args.slice(i + 1).join(' '), alvo); if (m) nega(m); return; }
        if (semScript(args)) daEntrada(ctx, (c) => { const m = codigoPython(c, alvo); if (m) nega(m); });
        return;
      }
      if (OUTROS_INTERP.has(interp)) {
        if (args.some((a) => /^-\w*i/.test(a) && interp === 'perl')) return nega('perl -i edita arquivo no lugar');
        const escreve = (c) => /\b(?:open|print\s+\{|unlink|rename|system|exec|File|IO|write|rm)\b|[>|]/.test(c);
        const i = args.findIndex((a) => /^-(?:e|r)$/.test(a));
        if (i >= 0) { if (escreve(args.slice(i + 1).join(' '))) nega(`${nome} inline que pode escrever`); return; }
        if (semScript(args)) daEntrada(ctx, (c) => { if (escreve(c)) nega(`${nome} com código pela entrada que pode escrever`); });
        return;
      }
      if (TODOS.has(nome)) { for (const a of pos) alvo(a); return; }
      if (PS_UM.has(nome)) {
        const p = valorDa(args, /^-(?:path|filepath|literalpath)$/i) ?? pos[0];
        for (const a of String(p ?? '').split(',')) if (a) alvo(a);
        const n = valorDa(args, /^-name$/i);
        if (n && p) alvo(resolve(dir, p, n));
        return;
      }
      if (COPIA.has(nome)) {
        const t = valorDa(args, /^(?:-t|--target-directory|-destination)$/i);
        if (t) { alvo(t); return; }
        if (!pos.length) return;
        if (nome === 'ln' || ['cp', 'install', 'copy'].includes(nome)) alvo(pos[pos.length - 1]); else alvo(pos[1] ?? pos[pos.length - 1]);
        return;
      }
      if (MOVE.has(nome)) {
        const t = valorDa(args, /^(?:-t|--target-directory|-destination)$/i);
        for (const a of positionais(args)) alvo(a);
        if (t) alvo(t);
        return;
      }
      if (nome === 'sed') {
        if (!args.some((a) => /^-\w*i/.test(a) || a === '--in-place' || a.startsWith('--in-place='))) return;
        const comScript = args.some((a) => /^(?:-e|-f|--expression|--file)/.test(a));
        for (const a of comScript ? pos : pos.slice(1)) alvo(a);
        return;
      }
      if (nome === 'dd') { for (const a of args) if (/^of=/.test(a)) alvo(a.slice(3)); return; }
      if (nome === 'curl') {
        const o = valorDa(args, /^(?:-o|--output)$/);
        if (o) alvo(o);
        if (args.some((a) => /^(?:-\w*O\w*|--remote-name|--remote-name-all)$/.test(a))) nega('curl -O grava com o nome remoto');
        return;
      }
      if (nome === 'wget') { const o = valorDa(args, /^(?:-O|--output-document)$/); alvo(o ?? valorDa(args, /^(?:-P|--directory-prefix)$/) ?? '.'); return; }
      if (['invoke-webrequest', 'iwr', 'invoke-restmethod', 'irm'].includes(nome)) { const o = valorDa(args, /^-outfile$/i); if (o) alvo(o); return; }
      if (nome === 'tar') { if (args.some((a) => /^-?\w*x\w*$/.test(a) || a === '--extract')) alvo(valorDa(args, /^(?:-C|--directory)$/) ?? '.'); return; }
      if (nome === 'unzip') { alvo(valorDa(args, /^-d$/) ?? '.'); return; }
      if (nome === 'expand-archive') { alvo(valorDa(args, /^-destinationpath$/i) ?? '.'); return; }
      if (nome === 'find') {
        if (args.some((x) => x !== '{}' && x.includes('{'))) return nega('chave que pode virar uma ação do find'); // `-{delete,print}`
        if (args.includes('-delete')) return nega('find -delete apaga o que casar');
        for (let k = 0; k < args.length; k++) {
          if (/^-(?:exec|execdir|ok|okdir)$/.test(args[k])) { const fim = args.findIndex((a, j) => j > k && (a === '+' || a === ';')); verbo(args.slice(k + 1, fim < 0 ? undefined : fim)); }
          else if (/^-(?:fprint0?|fprintf|fls)$/.test(args[k]) && args[k + 1] !== undefined) alvo(args[k + 1]);
        }
        return;
      }
      if (nome === 'rsync') {
        // O valor de uma opção não é origem nem destino; --log-file, --backup-dir, --temp-dir e --partial-dir gravam no valor.
        const grava = (a) => /^(?:-T|--temp-dir|--log-file|--backup-dir|--partial-dir|--write-batch|--only-write-batch)$/.test(a) || /^-[A-Za-z]+T$/.test(a);
        const valor = (a) => grava(a) || /^(?:-e|--rsh|-f|--filter|--exclude|--include|--exclude-from|--include-from|--files-from|--read-batch|--compare-dest|--copy-dest|--link-dest|--suffix|-B|--block-size|--max-size|--min-size|--timeout|--contimeout|--port|--bwlimit|--chmod|--chown|--out-format|--password-file|--info|--debug|-M|--remote-option|--rsync-path)$/.test(a) || /^-[A-Za-z]+[efBM]$/.test(a);
        const caminhos = [];
        for (let k = 0; k < args.length; k++) {
          const m = /^(--[\w-]+)=(.*)$/.exec(args[k]);
          if (m) { if (grava(m[1])) alvo(m[2]); continue; }
          if (valor(args[k])) { if (grava(args[k]) && args[k + 1] !== undefined) alvo(args[k + 1]); k++; continue; }
          if (!args[k].startsWith('-')) caminhos.push(args[k]);
        }
        const dest = caminhos[caminhos.length - 1];
        // Com --read-batch a origem vem do lote: o único caminho já é o destino.
        const lote = args.some((a) => /^--read-batch(?:=|$)/.test(a));
        if (caminhos.length > (lote ? 0 : 1) && !/^[\w.@-]{2,}:/.test(dest)) alvo(dest);
        return;
      }
      if (nome === 'patch') {
        // Só ensaia com --dry-run antes de `--` e sem opção que leve valor solto (-o, -i, -d): lista fechada.
        const flags = args.slice(0, args.includes('--') ? args.indexOf('--') : undefined).filter((a) => a.startsWith('-'));
        const soEnsaia = flags.includes('--dry-run') && flags.every((a) => /^(?:--dry-run|-p\d+|--strip=\d+|-R|--reverse|-N|--forward|-s|--silent|--quiet|-f|--force|-l|--verbose|--input=.*)$/.test(a));
        if (!soEnsaia) nega('patch altera os arquivos citados no diff');
        return;
      }
      if (nome === 'git') {
        // O resto do git fica fora (commit, merge, checkout movem o que já está versionado); apply e am gravam o que o diff trouxer.
        let k = 0;
        while (k < args.length && args[k].startsWith('-')) k += /^(?:-C|-c|--git-dir|--work-tree|--namespace|--config-env)$/.test(args[k]) ? 2 : 1;
        // -c pode criar um alias ou trocar o programa que o git chama: aí o subcomando não diz o que roda.
        if (args.slice(0, k).some((a) => /^(?:--config-env=)?(?:alias\.|pager\.|filter\.|diff\.external|core\.(?:fsmonitor|sshcommand|hookspath|pager|editor))/i.test(a))) return nega('git -c com chave que executa comando');
        // --check, --stat, --numstat e --summary só conferem, a não ser junto de --apply (ou da abreviação --ap).
        // Opção com valor separado (--directory x) pode engolir o --check como valor, e depois de `--` tudo é nome de arquivo: aí não confere.
        const opcoes = args.slice(k + 1, args.includes('--') ? args.indexOf('--') : undefined);
        // Lista fechada: só confere quando toda opção é conhecida e sem valor solto. Abreviação, --no-*, --apply e opção desconhecida negam.
        const CONFERE = /^--(?:check|stat|numstat|summary)$/;
        const INOFENSIVA = /^(?:-v|--verbose|-R|--reverse|-z|--index|--cached|-p\d+|-C\d+|--(?:exclude|include|directory|whitespace)=.*)$/;
        const flags = opcoes.filter((a) => a.startsWith('-'));
        const soConfere = flags.some((a) => CONFERE.test(a)) && flags.every((a) => CONFERE.test(a) || INOFENSIVA.test(a));
        if ((args[k] === 'apply' && !soConfere) || args[k] === 'am') nega(`git ${args[k]} altera os arquivos citados no diff`);
      }
    };
    // Grupo que recebe um pipe (`a | ( b; c )`, `a | { b; c; }`): todo comando de dentro herda a entrada.
    const grupos = [];
    let chaves = false;
    const fecha = (op) => {
      const w = seg;
      // Comando composto que recebe o pipe: daí em diante todo shell ou interpretador sem script conta como recebendo (falha fechada).
      if (recebePipe && ['{', 'if', 'while', 'until', 'for', 'case', 'select'].includes(w[0])) chaves = true;
      const ctx = { entrada, pipe: recebePipe || chaves || grupos.some(Boolean) };
      if (op === '(') grupos.push(ctx.pipe); else if (op === ')') grupos.pop();
      seg = []; entrada = [];
      // Trecho vazio (`a |& b`, `a |` e quebra de linha, `a | ( b )`) não desfaz o pipe que chega ao próximo comando.
      // O `|` vale também depois de um grupo: `( a ) | b`.
      if (op === '|') recebePipe = true; else if (w.length || (op !== '&' && op !== '\n' && op !== '(')) recebePipe = false;
      if (w.length) verbo(w, ctx);
    };
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      if (t.p !== undefined) { seg.push(t.p); continue; }
      if (SEPARADOR.has(t.op) || t.op === '(' || t.op === ')') { fecha(t.op); continue; }
      const prox = toks[i + 1];
      if (t.op === '>' || t.op === '>>' || t.op === '>|' || t.op === '&>' || t.op === '&>>') {
        if (prox?.p === undefined) return nega('redirecionamento sem alvo legível');
        alvo(prox.p); i++; continue;
      }
      if (t.op === '>&') { if (prox?.p !== undefined && !/^(?:\d|-)$/.test(prox.p)) alvo(prox.p); i++; continue; }
      if (t.op === '<') { // `<` arquivo de entrada (leitura), `<<` here-doc, `<<<` here-string
        let n = 1;
        while (toks[i + 1]?.op === '<') { n++; i++; }
        const palavra = toks[i + 1]?.p;
        if (palavra !== undefined) i++;
        // `<( cmd )`: a saída de outro comando entra como arquivo; para um shell ou interpretador sem script, é código que não dá para ler.
        if (n === 1 && palavra === undefined && toks[i + 1]?.op === '(') entrada.push({ ilegivel: 'substituição de processo' });
        if (n === 2) entrada.push({ doc: String(palavra ?? '').replace(/^-/, '') }); else if (n > 2) entrada.push({ texto: String(palavra ?? '') });
        continue;
      }
      return nega(`operador ${t.op}`);
    }
    fecha();
  };
  // Casa com espaço no caminho (Windows) quebraria as palavras do comando: aí a variável segue ilegível, como antes.
  const comCasa = /\s/.test(casa) ? String(comando || '') : String(comando || '').replace(/\$\{HOME\}|\$HOME(?!\w)|\$env:(?:USERPROFILE|HOME)(?!\w)/gi, casa);
  analisar(comCasa, cwd, 0);
  return comCrus ? { alvos, crus, inseguro } : { alvos, inseguro };
}
