// Validação mínima do frontmatter das personas. O agy descarta a persona cujo YAML não lê ("unknown agent"), e `*`, `&`, `!`, `|`,
// `>`, `@`, crase e `%` no começo de um valor sem aspas são sintaxe YAML (alias, âncora, tag, bloco, reservados), não texto.
// Só as regras que importam; sem dependência.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PERSONA } from './papeis.mjs';

const INICIO_RESERVADO = /^[*&!|>@`%]/;

/** Itens de uma lista em linha (`a, "b, c", 'd'`), com a marca de quem veio entre aspas. */
function itensDaLista(texto) {
  const itens = []; let atual = ''; let aspa = null;
  for (const c of texto) {
    if (aspa) { atual += c; if (c === aspa) aspa = null; continue; }
    if (c === '"' || c === "'") { aspa = c; atual += c; continue; }
    if (c === ',') { itens.push(atual.trim()); atual = ''; continue; }
    atual += c;
  }
  if (atual.trim()) itens.push(atual.trim());
  return itens;
}

/** Erros do frontmatter (lista de textos; vazia = válido). */
export function errosDoFrontmatter(texto) {
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(String(texto));
  if (!fm) return ['sem frontmatter (---)'];
  const erros = [];
  for (const linha of fm[1].split(/\r?\n/)) {
    const m = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(linha);
    if (!m) continue;
    const [, chave, valor] = m;
    if (valor.startsWith('[')) {
      const fecha = valor.lastIndexOf(']');
      if (fecha < 0) { erros.push(`${chave}: lista sem ]`); continue; }
      for (const item of itensDaLista(valor.slice(1, fecha))) {
        if (INICIO_RESERVADO.test(item)) erros.push(`${chave}: item ${item} começa com "${item[0]}" sem aspas (YAML o lê como sintaxe; ponha entre aspas)`);
      }
    } else if (INICIO_RESERVADO.test(valor) && !/^[|>][+-]?\d*$/.test(valor)) {
      erros.push(`${chave}: valor ${valor.slice(0, 30)} começa com "${valor[0]}" sem aspas`);
    }
  }
  return erros;
}

const personasDe = (raiz) => {
  const pasta = join(raiz, 'agents');
  return existsSync(pasta) ? readdirSync(pasta).filter((f) => f.endsWith('.md')).sort() : [];
};

/** Personas do time que a saída de `agy agents` (um nome por linha) não lista. */
export function personasQueFaltam(saida, esperadas = Object.values(PERSONA)) {
  const vistas = new Set(String(saida || '').split(/\r?\n/).map((l) => l.trim().split(/\s+/)[0]));
  return esperadas.filter((p) => !vistas.has(p));
}

/**
 * Confere as personas instaladas no agy contra as do plugin: cada uma precisa existir, ter YAML válido e ser igual à do plugin.
 * `origem` e `destino` são as raízes (que têm `agents/`). Devolve `{ ok, problemas }`.
 */
export function conferirPersonasInstaladas({ origem, destino }) {
  const problemas = [];
  const dasPersonas = personasDe(origem);
  const instaladas = new Set(personasDe(destino));
  for (const f of dasPersonas) {
    if (!instaladas.has(f)) { problemas.push(`${f}: não está na cópia do agy`); continue; }
    const copia = readFileSync(join(destino, 'agents', f), 'utf8');
    const erros = errosDoFrontmatter(copia);
    if (erros.length) problemas.push(`${f}: YAML inválido na cópia do agy (${erros.join('; ')})`);
    if (copia !== readFileSync(join(origem, 'agents', f), 'utf8')) problemas.push(`${f}: a cópia do agy difere da do plugin`);
  }
  return { ok: problemas.length === 0, problemas };
}
