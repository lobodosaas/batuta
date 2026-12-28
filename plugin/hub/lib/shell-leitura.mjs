// Leitura de arquivo pelo shell (`cat`, `grep`...) fora do projeto. A ferramenta de leitura já passa pela área do papel; o Codex lê
// quase tudo pelo shell, onde só o nome do comando era conferido: `cat ~/outro-projeto/.env` passava.
// Barreira sobre o texto, não sandbox: script e código inline (`node -e`, `python -c`) seguem podendo ler.
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { dentro } from './util.mjs';

const LEITORES = new Set(['cat', 'head', 'tail', 'less', 'more', 'nl', 'tac', 'sed', 'awk', 'grep', 'egrep', 'fgrep', 'rg', 'jq', 'cut', 'sort', 'diff', 'xxd', 'od', 'strings', 'base64', 'cp', 'tar', 'zip', 'rsync', 'bat',
  'type', 'get-content', 'gc', 'select-string', 'sls', 'find', 'ls', 'dir', 'tree', 'stat',
  'cd', 'pushd', 'chdir', 'set-location']); // sair para fora da área e ler por caminho curto dá no mesmo
const COM_PADRAO = new Set(['grep', 'egrep', 'fgrep', 'rg', 'sed', 'awk', 'jq']); // o primeiro argumento é padrão ou programa, não arquivo
const PASSAM = new Set(['sudo', 'command', 'nohup', 'time', 'timeout', 'nice', 'env', 'xargs']);

/** Primeiro caminho que o comando lê fora de `areas`, ou null. Só olha a casa do usuário e a pasta temporária: `/usr`, `/etc` seguem livres. */
export function leituraFora(cmd, { areas = [], cwd = process.cwd(), casa = homedir(), temp = tmpdir() } = {}) {
  const livres = [...areas, cwd, join(casa, '.npm', '_logs')].filter(Boolean);
  const fora = (palavra) => {
    const p = palavra.replace(/^(?:~|\$HOME|\$\{HOME\})(?=\/|$)/, casa);
    if (!/[\\/]|^\.\.$/.test(p) || /^[a-z][\w+.-]*:\/\//i.test(p) || /[$`]/.test(p)) return null;
    const abs = resolve(cwd, p);
    if (livres.some((r) => dentro(abs, r))) return null;
    if (dentro(abs, temp)) return abs.slice(resolve(temp).length + 1).includes('/') ? abs : null; // arquivo solto na pasta temporária (log do próprio agente) passa
    return dentro(abs, casa) ? abs : null;
  };
  const texto = String(cmd || '');
  for (const m of texto.matchAll(/(?<!<)<\s*(["']?)([^\s"'<>|;&()]+)\1/g)) { const f = fora(m[2]); if (f) return f; }
  for (const seg of texto.replace(/(["'])(?:(?!\1).)*[\s;&|()]+(?:(?!\1).)*\1/gs, (s) => s.replace(/[\s;&|()]/g, '\u0001')).split(/[;&|\n()]+/)) {
    const palavras = seg.trim().split(/\s+/).map((w) => w.replace(/["']/g, '')).filter(Boolean);
    let i = 0;
    while (i < palavras.length && (/^\w+=/.test(palavras[i]) || PASSAM.has(palavras[i]) || (i > 0 && /^(?:-|\d+[smh]?$)/.test(palavras[i])))) i++;
    const nome = (palavras[i] || '').split(/[\\/]/).pop().toLowerCase().replace(/\.exe$/, '');
    if (!LEITORES.has(nome)) continue;
    // `rg --files` e `-e padrão` não têm o padrão solto: todo argumento é caminho.
    let pulou = !COM_PADRAO.has(nome) || palavras.some((w) => w === '--files' || /^-[a-zA-Z]*[ef]$/.test(w) || /^--(?:regexp|file|expression)\b/.test(w));
    for (const w of palavras.slice(i + 1)) {
      if (w.startsWith('-')) { const v = /^--[\w-]+=(.+)$/.exec(w)?.[1]; const f = v && fora(v); if (f) return f; continue; }
      if (!pulou) { pulou = true; continue; }
      const f = fora(w.replace(/\u0001/g, ' '));
      if (f) return f;
    }
  }
  return null;
}
