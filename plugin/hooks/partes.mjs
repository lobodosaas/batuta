// Divide um comando de shell nas partes que rodam uma depois da outra (`;`, `&&`, `||`, `&`, quebra de linha), para as regras julgarem cada uma.
// Cada chamada da ferramenta abre um shell novo: duas partes que, soltas, já passariam em duas chamadas passam também numa só, desde que nada do
// shell (variável, pasta, alias, função) vá de uma para a outra. Quando pode ir, ou não dá para saber onde a parte termina, não há divisão.

const WIN = process.platform === 'win32';
/** Variável que vem de fora do comando. `$_`, `$x` e as do próprio bash (BASH_EXECUTION_STRING...) podem carregar texto de outra parte. */
const DE_FORA = /^\$(?:\{([A-Z][A-Z0-9_]+)\}|([A-Z][A-Z0-9_]+)|\?)/;
const DO_SHELL = /^(?:BASH|ZSH|OLDPWD|REPLY|OPTARG|OPTIND|MAPFILE|COPROC|PIPESTATUS|HISTCMD|DIRSTACK|FUNCNAME|IFS$)/;

/** No lugar da chave de uma expansão `{a,b}`: quem confere opções não sabe em que ela vira (`-{delete,print}`). */
export const CHAVE = '¤';

/**
 * O comando com o que está entre aspas neutralizado: separador, redirecionamento e escape viram espaço ou `·`. As aspas ficam. null = não dá para
 * saber onde as aspas ou as partes terminam (aspas abertas, comentário, subshell, substituição, here-doc e, no Windows, barra invertida ou aspas curvas,
 * que cada shell lê de um jeito).
 */
export function neutralizar(comando, { win = WIN } = {}) {
  const s = String(comando || ''); let saida = ''; let aspa = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (win && /[\u2018-\u201f]/.test(c)) return null;
    if (aspa === "'") { if (c === "'") aspa = ''; saida += /[;&|(){}<>\n`]/.test(c) ? ' ' : c; continue; }
    if (c === '`') return null;
    if (c === '$') {
      const m = DE_FORA.exec(s.slice(i, i + 80));
      if (win || !m || DO_SHELL.test(m[1] || m[2] || '')) return null;
      saida += m[0].replace(/[{}]/g, ''); i += m[0].length - 1; continue;
    }
    if (c === '\\') {
      const p = s[i + 1];
      if (win ? !aspa || p === '"' : p === undefined || p === '\n') return null;
      if (win) { saida += c; continue; }
      if (aspa && !/["\\$`]/.test(p)) { saida += c; continue; } // entre aspas duplas, a barra só escapa estes
      saida += /[\w./-]/.test(p) ? p : '·'; i++; continue;
    }
    if (aspa) { if (c === '"') aspa = ''; saida += /[;&|(){}<>\n]/.test(c) ? ' ' : c; continue; }
    if (/[#()]/.test(c) || (win && /[@{}]/.test(c)) || (c === '<' && /[<(]/.test(s[i + 1] || '')) || (/[{}]/.test(c) && !/[^\s;&|]/.test(c === '{' ? s[i + 1] || '' : s[i - 1] || ''))) return null;
    if (c === '"' || c === "'") aspa = c;
    saida += /[{}]/.test(c) ? CHAVE : c; // `{a,b}` dentro da palavra é expansão, não grupo
  }
  return aspa ? null : saida;
}

// O que muda o shell para as partes seguintes. Programa de fora não consegue; a lista é a dos comandos internos do bash, do zsh e do PowerShell.
const DE_ESTADO = new Set(('export declare typeset local readonly integer float set setopt unsetopt unset alias unalias source . eval exec builtin command enable hash rehash shopt trap read mapfile readarray '
  + 'getopts let function coproc for foreach select case repeat ulimit umask emulate autoload zmodload zle bindkey disable fc history pushd popd dirs return exit logout wait jobs fg bg disown noglob nocorrect '
  + 'sv set-variable new-variable nv sal set-alias new-alias nal ipmo import-module iex invoke-expression param if( { }').split(' '));
const CD = new Set(['cd', 'chdir', 'sl', 'set-location']);
const ABRE = new Set(['if', 'then', 'elif', 'else', 'while', 'until', 'do', '!', 'time']);
const FECHA = new Set(['fi', 'done']);
const palavra = (x) => String(x || '').replace(/["']/g, '');

/**
 * As partes de `comando`, cada uma com os `cd` que vieram antes dela, ou `[comando]` quando não se divide.
 * O cano fica dentro da parte: o que ele leva de um comando ao outro é julgado junto.
 */
export function emPartes(comando, opcoes = {}) {
  const cru = String(comando || ''); const inteiro = [cru];
  const limpo = neutralizar(cru, opcoes);
  // `echo x | if true; then bash; fi`: o laço ou a condição inteira recebe o cano.
  const cortes = limpo === null || /(?<!\|)\|&?\s*(?:if|while|until|for|foreach|repeat|case|select|time|coproc|function|!)(?=\s|$)/.test(limpo) ? [] : cortesDe(cru);
  if (!cortes.length) return inteiro;
  const partes = []; let ini = 0;
  for (const [a, b] of [...cortes, [cru.length, cru.length]]) { partes.push(cru.slice(ini, a)); ini = b; }
  const saida = []; let pastas = '';
  for (const parte of partes) {
    let w = parte.trim().match(/(?:"(?:\\.|[^"\\])*"|'[^']*'|\\.|[^\s"'])+/g) || [];
    let texto = parte.trim();
    while (w.length && ABRE.has(w[0])) { texto = texto.slice(w[0].length).trim(); w = w.slice(1); }
    if (!w.length) continue;
    if (FECHA.has(w[0])) { if (w.length > 1) return inteiro; continue; } // `done | x`, `done < x`: a saída do laço inteiro vai junto
    const nome = palavra(w[0]).toLowerCase();
    if (/^printf?$/.test(nome) && /^-v/.test(palavra(w[1]))) return inteiro;
    if (!/^\[\[?$/.test(w[0]) && /[\\*?[\]{}~=]/.test(w[0]) && !/^[^=]*\//.test(w[0])) return inteiro; // atribuição, curinga ou escape no lugar do comando
    if (/^\$/.test(nome) && !nome.includes('/')) return inteiro;
    if (DE_ESTADO.has(nome)) return inteiro;
    if (nome === 'git' && w.slice(1).some((x) => /^(config|-c|--config-env)/.test(palavra(x)))) return inteiro;
    if (CD.has(nome)) { if (w.length !== 2 || /^-/.test(palavra(w[1])) || /[<>|]/.test(texto)) return inteiro; pastas += `${texto} && `; saida.push(pastas.slice(0, -4)); continue; }
    saida.push(pastas + texto);
  }
  return saida.length ? saida : inteiro;
}

/** Onde cortar o texto cru: [começo, fim] de cada separador fora das aspas. Só depois de `neutralizar` aceitar o comando. */
function cortesDe(s) {
  const cortes = []; let aspa = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (aspa === "'") { if (c === "'") aspa = ''; continue; }
    if (c === '\\') { i++; continue; }
    if (aspa) { if (c === '"') aspa = ''; continue; }
    if (c === '"' || c === "'") { aspa = c; continue; }
    if (c === ';') { cortes.push([i, i + 1]); continue; }
    if (c === '|' && s[i + 1] === '|') { cortes.push([i, i + 2]); i++; continue; }
    if (c === '&') {
      if (s[i + 1] === '&') { cortes.push([i, i + 2]); i++; continue; }
      if (!/[<>|]/.test(s[i - 1] || '') && s[i + 1] !== '>') cortes.push([i, i + 1]); // `2>&1`, `&>` e `|&` não separam
      continue;
    }
    if (c === '\n' && !/\|&?\s*$/.test(s.slice(cortes.at(-1)?.[1] ?? 0, i))) cortes.push([i, i + 1]); // cano no fim da linha continua na de baixo
  }
  return cortes;
}
