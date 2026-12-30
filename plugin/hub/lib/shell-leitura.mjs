// Leitura de arquivo pelo shell (`cat`, `grep`...) fora do projeto. A ferramenta de leitura já passa pela área do papel; o Codex lê
// quase tudo pelo shell, onde só o nome do comando era conferido: `cat ~/outro-projeto/.env` passava.
// Barreira sobre o texto, não sandbox: script e código inline (`node -e`, `python -c`) e valor que só o shell sabe seguem passando.
import { statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { raizRascunho } from './rascunho.mjs';
import { saidaDoHarness } from './shell-texto.mjs';
import { dentro } from './util.mjs';

const LEITORES = new Set(['cat', 'head', 'tail', 'less', 'more', 'nl', 'tac', 'sed', 'awk', 'grep', 'egrep', 'fgrep', 'rg', 'jq', 'cut', 'sort', 'diff', 'xxd', 'od', 'strings', 'base64', 'cp', 'tar', 'zip', 'rsync', 'bat',
  'type', 'get-content', 'gc', 'select-string', 'sls', 'find', 'ls', 'dir', 'tree', 'stat', 'for']);
const COM_PADRAO = new Set(['grep', 'egrep', 'fgrep', 'rg', 'sed', 'awk', 'jq']); // o primeiro argumento é padrão ou programa, não arquivo
const PASSAM = new Set(['sudo', 'command', 'nohup', 'time', 'timeout', 'nice', 'env', 'xargs', 'then', 'do', 'else', 'if', 'elif', 'while', 'until', '{', '!']);
const MUDAM_PASTA = new Set(['cd', 'pushd', 'chdir', 'set-location']);
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh']);
const VARREM = new Set(['rg', 'cp', 'tar', 'zip', 'rsync']); // levam a pasta inteira: a de cima da casa também alcança o que está nela

// Separador dentro de aspas não separa: vai para a área de uso privado e volta na hora de ler a palavra.
const guardar = (s) => s.replace(/[ \t\r\n\f\v;&|()]/g, (c) => String.fromCharCode(0xE000 + c.charCodeAt(0)));
const devolver = (s) => s.replace(/[\uE000-\uE0FF]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xE000));
/** Corpo de here-doc é texto que vai para um arquivo, não comando; só o que alimenta um shell continua valendo como comando. */
const semHeredoc = (s) => s.replace(/^([^\n]*)<<-?[ \t]*(["']?)(\w+)\2([^\n]*)\n[\s\S]*?\n[ \t]*\3(?=\n|$)/gm, (tudo, antes, _a, _m, depois) => (/(?:^|[;&|\s])(?:ba|z|da|k)?sh\b/.test(antes) ? tudo : `${antes}${depois}`));

const ehPasta = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };

function procurar(comando, ctx) {
  const { livres, casa, temp, vars } = ctx;
  let { base } = ctx; // segue os `cd` do comando
  let anterior = base;
  const livre = (abs) => livres.some((r) => dentro(abs, r));
  const expandir = (p) => devolver(p).replace(/^~(?=\/|$)/, casa)
    .replace(/\$(?:\{(\w+)\}|(\w+))/g, (t, a, b) => { const n = a || b; return n === 'HOME' ? casa : n === 'PWD' ? base : vars.get(n) ?? t; });
  /** O caminho cai fora das áreas, na casa do usuário ou na pasta temporária? Devolve o absoluto, ou null. */
  const fora = (palavra, varre = false) => {
    const p = expandir(palavra);
    if (!p || /^[a-z][\w+.-]*:\/\//i.test(p) || /[$`]/.test(p)) return null; // URL, ou valor que só o shell sabe
    if (!/[\\/]|^\.\.$/.test(p) && livre(base)) return null; // nome solto é arquivo da pasta atual
    const abs = resolve(base, p);
    if (livre(abs) || saidaDoHarness(abs, ctx.agente, casa)) return null;
    // Com TMPDIR próprio no processo do hub, a /tmp do sistema continua valendo: é lá que ficam os rascunhos dos agentes.
    const daTemp = [temp, dirname(raizRascunho())].find((t) => dentro(abs, t));
    if (daTemp) {
      // Arquivo solto na pasta temporária (log do próprio agente) passa. A pasta dos rascunhos não, nem levar uma pasta inteira (`grep -r x /tmp`).
      if (abs.slice(resolve(daTemp).length + 1).includes('/') || abs === resolve(raizRascunho())) return abs;
      return varre && (/[*?[{]/.test(p) || ehPasta(abs)) ? abs : null; // `/tmp/batuta-*`: o curinga pode ser uma pasta
    }
    return dentro(abs, casa) || (varre && dentro(casa, abs)) ? abs : null;
  };
  // `Área\ de\ trabalho`: fora das aspas a barra faz do espaço (ou do separador) uma letra do caminho; `\\\\ ` é uma barra e um espaço de verdade.
  const texto = semHeredoc(String(comando || '')).replace(/(["'])(?:(?!\1)[\s\S])*\1|\\([\s\S])/g, (t, _aspa, c) => (c === undefined ? guardar(t) : /[ \t;&|()]/.test(c) ? guardar(c) : t));
  for (const seg of texto.split(/[;&|\n()]+/)) {
    for (const m of seg.matchAll(/(?<!<)<(?!<)\s*([^\s<>]+)/g)) { const f = fora(m[1].replace(/["']/g, '')); if (f) return f; }
    const brutas = seg.trim().split(/\s+/).filter(Boolean);
    const palavras = brutas.map((w) => w.replace(/["']/g, ''));
    const anotar = (w) => { const m = /^(\w+)=([\s\S]*)$/.exec(w); if (m) vars.set(m[1], expandir(m[2])); return !!m; };
    let i = 0;
    while (i < palavras.length && (anotar(palavras[i]) || PASSAM.has(palavras[i]) || (i > 0 && /^(?:-|\d+[smh]?$)/.test(palavras[i])))) i++;
    const nome = (palavras[i] || '').split(/[\\/]/).pop().toLowerCase().replace(/\.exe$/, '');
    const resto = palavras.slice(i + 1);
    if (['export', 'local', 'declare', 'readonly'].includes(nome)) { resto.forEach(anotar); continue; }
    if (MUDAM_PASTA.has(nome)) {
      // Sair para fora da área e ler por caminho curto dá no mesmo que o caminho inteiro.
      const alvo = resto.find((w) => w === '-' || !w.startsWith('-'));
      if (alvo === '-') { [base, anterior] = [anterior, base]; continue; }
      const f = fora(alvo ?? '~'); if (f) return f;
      const p = expandir(alvo ?? '~');
      if (!/[$`]/.test(p)) { anterior = base; base = resolve(base, p); }
      continue;
    }
    if (SHELLS.has(nome) || nome === 'eval') {
      const k = nome === 'eval' ? -1 : resto.findIndex((w) => /^-[a-z]*c$/.test(w));
      const dentroDele = nome === 'eval' ? brutas.slice(i + 1).join(' ') : k >= 0 ? brutas[i + 1 + k + 1] : null;
      if (dentroDele && ctx.fundo < 3) { const f = procurar(devolver(dentroDele.replace(/^(["'])([\s\S]*)\1$/, '$2')), { ...ctx, base, fundo: ctx.fundo + 1 }); if (f) return f; }
      continue;
    }
    if (nome === 'git') {
      // `git -C ~/outro show HEAD:.env` lê de outro repositório.
      const pastas = resto.includes('--no-index') ? resto.filter((w) => !w.startsWith('-'))
        : resto.flatMap((w, k) => (['-C', '--git-dir', '--work-tree'].includes(w) ? [resto[k + 1] || ''] : /^--(?:git-dir|work-tree)=/.test(w) ? [w.slice(w.indexOf('=') + 1)] : []));
      for (const p of pastas) { const f = fora(p, true); if (f) return f; }
      continue;
    }
    if (!LEITORES.has(nome)) continue;
    const varre = VARREM.has(nome) || (nome === 'find' && resto.includes('-exec')) || (/^[ef]?grep$/.test(nome) && resto.some((w) => /^-[a-zA-Z]*[rR]/.test(w) || w === '--recursive'));
    // `rg --files` e `-e padrão` não têm o padrão solto: todo argumento é caminho.
    let pulou = !COM_PADRAO.has(nome) || resto.some((w) => w === '--files' || /^-[a-zA-Z]*[ef]$/.test(w) || /^--(?:regexp|file|expression)\b/.test(w));
    // `cd /tmp && rg senha`: sem caminho, varre a pasta atual. Qual palavra é o caminho depende das opções (`rg -g '*.log' senha`): só o
    // caminho absoluto conta.
    if (varre && !livre(base) && !resto.some((w) => isAbsolute(expandir(w)))) { const f = fora('.', true); if (f) return f; }
    for (const w of resto) {
      if (w.startsWith('-')) { const v = /^--[\w-]+=(.+)$/.exec(w)?.[1]; const f = v && fora(v, varre); if (f) return f; continue; }
      if (!pulou) { pulou = true; continue; }
      const f = fora(w, varre);
      if (f) return f;
    }
  }
  return null;
}

/** Primeiro caminho que o comando lê fora de `areas`, ou null. Só olha a casa do usuário e a pasta temporária: `/usr`, `/etc` seguem livres. */
export function leituraFora(cmd, { areas = [], cwd = process.cwd(), casa = homedir(), temp = tmpdir() } = {}) {
  return procurar(cmd, { livres: [...areas, cwd, join(casa, '.npm', '_logs')].filter(Boolean), base: cwd, agente: cwd, casa, temp, vars: new Map(), fundo: 0 });
}
