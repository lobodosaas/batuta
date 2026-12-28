// Caminhos da SPEC e globs, sem importar outro módulo do hub: o plano lê por aqui. Pelos freios ele fecharia um ciclo (freios → pipeline →
// fases → plano).

/** Trecho de glob → trecho de RegExp (sem âncoras). `{a,b}` vira alternativa (sem aninhar). */
function traduzirGlob(g) {
  let r = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*' && g[i + 1] === '*') {
      const antes = i === 0 || g[i - 1] === '/';
      const depois = g[i + 2] === '/';
      if (antes && depois) { r += '(?:.*/)?'; i += 2; continue; }
      r += '.*'; i += 1; continue;
    }
    if (c === '{') {
      const fim = g.indexOf('}', i);
      if (fim > i) { r += `(?:${g.slice(i + 1, fim).split(',').map(traduzirGlob).join('|')})`; i = fim; continue; }
    }
    if (c === '*') r += '[^/]*';
    else if (c === '?') r += '[^/]';
    else r += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return r;
}

/**
 * Glob → RegExp sem diferenciar maiúsculas, ancorada na raiz do repo. `**\/` é zero ou mais pastas, `/**` no fim é
 * tudo abaixo, `*` não passa de `/`, `?` é um caractere, `{a,b}` é um ou outro. Barra invertida vira barra.
 * Padrão sem curinga (`src/auth`, `db/`) vale para o arquivo e para tudo abaixo dele, como pasta.
 */
export function globParaRegex(glob) {
  const g = String(glob).trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
  const comoPasta = !/[*?{]/.test(g) || g.endsWith('/');
  return new RegExp(`^${traduzirGlob(g.replace(/\/+$/, ''))}${comoPasta ? '(?:/.*)?' : ''}$`, 'i');
}

export const normCaminho = (p) => String(p).replace(/\\/g, '/').replace(/^\.\//, '');

const temCuringa = (p) => /[*?{[]/.test(p);
const prefixoFixo = (p) => { const i = p.search(/[*?{[]/); return i < 0 ? p : p.slice(0, i); };
/**
 * Dois caminhos da SPEC ou do git se cruzam? Iguais; pasta (com ou sem "/" no fim) e o que há dentro dela; glob (passa pelo
 * globParaRegex) e o caminho que ele pega. Dois globs, ou glob que não dá para avaliar (colchetes): na dúvida, cruzam.
 */
export function cruzam(a, b) {
  const x = normCaminho(a).replace(/\/+$/, '').toLowerCase(); const y = normCaminho(b).replace(/\/+$/, '').toLowerCase();
  if (!x || !y) return true;
  const gx = temCuringa(x); const gy = temCuringa(y);
  if (gx && gy) { const px = prefixoFixo(x); const py = prefixoFixo(y); return px.startsWith(py) || py.startsWith(px); }
  if (gx || gy) {
    const [glob, caminho] = gx ? [x, y] : [y, x];
    if (glob.includes('[')) return true;
    try { return globParaRegex(glob).test(caminho); } catch { return true; }
  }
  return x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`);
}
