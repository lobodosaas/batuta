// Gravação de um terminal com os tamanhos por que ele passou.
// O programa desenha por posição de coluna: a mesma saída lida numa tela mais estreita sai cortada e embaralhada. O hub abre
// os agentes em 120 colunas e o card costuma ser bem menor, então a gravação guarda em que largura cada trecho foi feito.

/** Tamanho em que o hub abre os agentes: vale para gravação antiga, sem os tamanhos anotados. */
export const TAMANHO_PADRAO = { cols: 120, rows: 34 };
const MAX_TAMANHOS = 60; // arrastar a borda do card gera muitos; passou disso, os mais antigos saem

/** Anota que, a partir de `em` (total de caracteres já emitidos), o terminal tem este tamanho. Devolve a lista nova. */
export function anotarTamanho(lista, { em, cols, rows }) {
  const antes = lista.filter((x) => x.em < em);
  const ultimo = antes.at(-1);
  if (ultimo && ultimo.cols === cols && ultimo.rows === rows) return antes;
  return [...antes, { em, cols, rows }].slice(-MAX_TAMANHOS);
}

/** Os tamanhos com a posição contada do começo do buffer guardado (que pode ter perdido o início). */
export function relativos(lista, inicioBuffer) {
  const r = [];
  for (const x of lista) {
    const em = Math.max(0, x.em - inicioBuffer);
    if (r.at(-1)?.em === em) r.pop();
    r.push({ em, cols: x.cols, rows: x.rows });
  }
  return r;
}

// Na tela alternativa o xterm não requebra linhas: num card estreito a ponta direita ficaria escondida.
const TELA_ALTERNATIVA = /\x1b\[\?(?:1049|1047|47)[hl]/g;

/**
 * A gravação cortada onde o tamanho mudou: [{ cols, rows, dados }], na ordem. `tamanhos` vem de `relativos`.
 * `encerrado`: ninguém mais vai redesenhar a tela, então ela sai na tela normal, que se ajusta a qualquer largura.
 */
export function trechos(buffer, tamanhos, { encerrado = false } = {}) {
  if (!buffer) return [];
  const lista = tamanhos?.length ? tamanhos : [{ em: 0, ...TAMANHO_PADRAO }];
  return lista
    .map((x, i) => ({ cols: x.cols, rows: x.rows, dados: buffer.slice(i ? x.em : 0, lista[i + 1]?.em ?? buffer.length) }))
    .map((x) => (encerrado ? { ...x, dados: x.dados.replace(TELA_ALTERNATIVA, '') } : x))
    .filter((x) => x.dados);
}

/** Tamanhos lidos do disco; qualquer coisa fora do formato vira lista vazia (e vale o padrão). */
export function lerTamanhos(texto) {
  try {
    const l = JSON.parse(texto);
    const inteiro = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
    return Array.isArray(l) && l.every((x) => inteiro(x?.em, 0, Infinity) && inteiro(x.cols, 20, 400) && inteiro(x.rows, 5, 200)) ? l.slice(-MAX_TAMANHOS) : [];
  } catch { return []; }
}
