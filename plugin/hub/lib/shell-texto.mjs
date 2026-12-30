// O comando do agente sem o que é só dado, para as regras que procuram palavra ou redirecionamento no texto: corpo de here-doc que vai para um arquivo
// e variável com valor escrito por extenso (`T=/x/tmp; npm test > $T/a.log`). Na dúvida, devolve o comando como veio: a regra vale para o texto inteiro.
import { homedir } from 'node:os';
import { emPartes, neutralizar } from '../../hooks/partes.mjs';
import { NOME_ESPECIAL } from './shell-destinos.mjs';

// Delimitador que é uma palavra inteira (`<<E-x` e `<<E"x"` têm outro nome), fechado como o bash fecha: sozinho na linha, com tab na frente só em `<<-`.
const HEREDOC = /<<(-?)[ \t]*(["']?)([A-Za-z_]\w*)\2(?=[ \t\n;&<>])([^\n]*)\n((?:[\s\S]*?\n)??)(\t*)\3(?=\n|$)/;
/** Só `cat` e `tee` recebem o corpo como dado. Um shell, `python3 -` ou `node` o rodam: nele a regra tem que olhar. */
const SO_GUARDA = /(?:^|[;&]|\b(?:then|do|else)\b)\s*(?:cat|tee)(?:\s[^|;&]*)?$/;

/** Tira o corpo dos here-docs que são dado. Corpo que alguém roda, ou com substituição (`$(…)`, crase) sem aspas no delimitador, fica. */
export function semHereDoc(comando) {
  const cru = String(comando || ''); let antes = ''; let resto = cru;
  for (;;) {
    const m = HEREDOC.exec(resto);
    if (!m) return antes + resto;
    antes += resto.slice(0, m.index);
    // `echo "<<E"` não abre here-doc: o que vem depois seria comando de verdade.
    if (neutralizar(antes) === null || !/^[\w \t./>&;~-]*$/.test(m[4]) || (m[6] && !m[1])) return cru;
    if (!SO_GUARDA.test(antes.slice(antes.lastIndexOf('\n') + 1)) || (!m[2] && /`|\$\(|\\/.test(m[5]))) return cru;
    antes += m[4]; resto = resto.slice(m.index + m[0].length);
  }
}

// Além dos nomes que o shell usa ou preenche: os que mudam como o git, o linker e os interpretadores trabalham.
const ESPECIAL = /^(?:PWD|SHELL|PS\d|PROMPT_COMMAND|DYLD_\w+|PYTHON\w*|PERL\w*|RUBY\w*|GIT_\w+|NPM_\w+)$/;
const ATRIBUI = /^\s*([A-Za-z_]\w*)=("[^"`\\]*"|'[^'$`"\\]*'|[\w./@%+:,~${}-]*)[ \t]*(?:;|&&|\n)/;

/** Troca pelas suas definições as variáveis definidas no começo do comando com valor por extenso, e tira as definições. */
export function comValores(comando) {
  const cru = String(comando || ''); let resto = cru; const vars = new Map();
  for (let m; (m = ATRIBUI.exec(resto)); resto = resto.slice(m[0].length)) {
    if (ESPECIAL.test(m[1]) || NOME_ESPECIAL.test(m[1]) || vars.has(m[1])) return cru;
    let v = m[2].replace(/^(["'])([\s\S]*)\1$/, '$2');
    v = v.replace(/\$(?:\{(\w+)\}|(\w+))/g, (t, a, b) => vars.get(a || b) ?? t);
    if (/^~(?=\/|$)/.test(m[2])) v = homedir() + v.slice(1);
    if (/[$`"\\]/.test(v)) return cru;
    vars.set(m[1], v);
  }
  if (!vars.size) return cru;
  for (const n of vars.keys()) {
    if (new RegExp(String.raw`(?:^|[\s;&|(])${n}\+?=|\b(?:read|unset|for|select|mapfile|readarray|getopts|printf\s+-v)\b[^\n;]*\b${n}\b|\$\{[!#]?${n}[^}]`).test(resto)) return cru;
  }
  let saida = ''; let aspa = '';
  for (let i = 0; i < resto.length; i++) {
    const c = resto[i];
    if (aspa === "'") { if (c === "'") aspa = ''; saida += c; continue; }
    if (c === '\\') { saida += c + (resto[++i] ?? ''); continue; }
    if (c === '"' || (c === "'" && !aspa)) { aspa = aspa ? '' : c; saida += c; continue; }
    const m = c === '$' && /^\$(?:\{(\w+)\}|(\w+))/.exec(resto.slice(i, i + 120)); const v = m && vars.get(m[1] || m[2]);
    if (v === undefined || !m) { saida += c; continue; }
    if (!aspa && /[\s*?[\]{}]/.test(v)) return cru; // fora das aspas o bash corta no espaço e expande o curinga
    saida += v; i += m[0].length - 1;
  }
  return saida;
}

/** O comando só com o que é comando, dividido nas partes que rodam por si. */
export const partesDoAgente = (comando, opcoes) => emPartes(semHereDoc(comValores(comando)), opcoes);

/**
 * Arquivo em que o próprio harness guardou a saída longa de um comando do agente e que ele manda abrir para ler o resto. O nome é sorteado pelo harness e
 * só ele o conhece; a pasta em si, que mostraria as saídas de outras sessões, continua fora.
 */
export function saidaDoHarness(caminho, cwd, casa = homedir()) {
  const p = String(caminho || '').split('\\').join('/'); const c = casa.split('\\').join('/');
  if (!p.startsWith(`${c}/`) || /(^|\/)\.\.?(\/|$)/.test(p)) return false;
  const r = p.slice(c.length + 1);
  if (/^\.local\/share\/opencode\/(?:shell\/(?:[0-9a-f]{40}|global)\/sh_[A-Za-z0-9]{20,}\.out|tool-output\/tool_[A-Za-z0-9]{20,}(?:\.\w+)?)$/.test(r)) return true;
  const m = /^\.claude\/projects\/([^/]+)\/[0-9a-f-]{36}\/tool-results\/[\w-]+\.(?:txt|json)$/.exec(r);
  return !!m && !!cwd && m[1] === String(cwd).replace(/[^A-Za-z0-9]/g, '-');
}
