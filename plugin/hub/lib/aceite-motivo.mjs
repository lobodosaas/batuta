// E6/W2: o vermelho do aceite só vale quando a falha é de asserção dentro do teste novo. Teste que fica vermelho por import
// quebrado, sintaxe, módulo não encontrado, erro de coleta do executor ou zero testes executados não prova o critério: o hub o
// reprova com o motivo (volta ao dono do teste, o papel qualidade, como gap). Leitores por executor (detectado pelo comando
// do aceite): node --test (TAP), jest (texto ou --json) e pytest. Executor desconhecido: o hub não aceita sozinho, devolve
// `confirmar` e o papel produto (quem lê os testes) confirma o motivo citando o trecho da saída.
import { existsSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { ehNodeTest } from './aceite-tap.mjs';
import { ehTeste } from './test-guard.mjs';

const sem = (t) => String(t ?? '').replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
const trecho = (t, n = 1200) => sem(t).replace(/\r/g, '').trim().slice(-n);

/** Executor do comando do aceite/verify: 'node' | 'jest' | 'pytest' | 'desconhecido'. */
export function detectarExecutor(cmd) {
  const c = String(cmd || '');
  if (ehNodeTest(c)) return 'node';
  if (/(^|[\s;&|(/\\])(?:npx\s+|pnpm\s+(?:exec\s+)?|yarn\s+)?jest(?:\.js)?(?=[\s"']|$)/.test(c)) return 'jest';
  if (/(^|[\s;&|(/\\])(?:py\.test|pytest)(?:\.exe)?(?=[\s"']|$)|-m\s+pytest\b/.test(c)) return 'pytest';
  return 'desconhecido';
}

const invalido = (tipo, motivo, saida) => ({ veredito: 'invalido', tipo, motivo, trecho: trecho(saida) });
const confirmar = (motivo, saida) => ({ veredito: 'confirmar', motivo, trecho: trecho(saida, 1500) });
const AMBIGUO_ALIAS = 'falta um módulo importado por alias de caminho do projeto (@/, ~/, #): o hub não resolve o alias e não sabe se é código do produto que a story cria';
const assercao = (motivo = 'falha de asserção dentro do teste novo') => ({ veredito: 'assercao', motivo });

// ---------------------------------------------------------------- módulo que falta: produto (vermelho válido) ou outro (inválido)
const norm = (t) => String(t || '').replace(/\\+/g, '/').replace(/\/{2,}/g, '/');
const ehCaminho = (e) => /^(\.{1,2}\/|\/|[a-zA-Z]:\/)/.test(e);
const dentroDe = (rel, pasta) => !!pasta && (rel === pasta || rel.startsWith(`${pasta}/`));
const semBarra = (p) => norm(p).replace(/\/$/, '');

/**
 * O que falta é código do PRODUTO: caminho relativo ou absoluto dentro do repositório que não é teste nem helper de teste?
 * `ctx`: { dir: raiz da base, pasta: qualidade.pasta, arquivo: teste que importa }. Pacote (sem ./), helper de teste e caminho fora do repo: false.
 */
export function ehModuloDoProduto(espec, ctx = {}) { return julgarEspec(espec, ctx) === 'produto'; }

/** Alias de caminho do projeto (`@/x`, `~/x`, `#interno` do package.json): o hub não resolve, o produto confirma. `@scope/pkg` é pacote. */
const ehAliasDeProjeto = (e) => /^(@\/|~\/|#)/.test(norm(e));

/** 'produto' | 'confirmar' (alias que o hub não resolve) | 'invalido' (pacote, helper de teste, fora do repo). */
export function julgarEspec(espec, ctx = {}) {
  if (ehAliasDeProjeto(espec)) return 'confirmar';
  return resolverProduto(espec, ctx) ? 'produto' : 'invalido';
}

function resolverProduto(espec, ctx = {}) {
  const e = norm(espec).replace(/^file:\/{2,3}(?=[a-zA-Z]:|\/)/, '');
  if (!e || !ehCaminho(e) || !ctx.dir) return false;
  const raiz = resolve(ctx.dir);
  const arq = ctx.arquivo ? (/^(\/|[a-zA-Z]:[\\/])/.test(ctx.arquivo) ? resolve(ctx.arquivo) : join(raiz, ctx.arquivo)) : '';
  const de = arq ? dirname(arq) : join(raiz, ctx.pasta || '');
  const abs = /^(\/|[a-zA-Z]:\/)/.test(e) ? resolve(e) : resolve(de, e);
  const rel = norm(relative(raiz, abs));
  if (!rel || rel.startsWith('..') || isAbsolute(rel) || /^[a-zA-Z]:/.test(rel)) return false;
  return !dentroDe(rel, semBarra(ctx.pasta)) && !ehTeste(rel);
}

/**
 * Módulo Python que falta (`No module named 'x.y'`): 'produto' quando o pacote ou arquivo de topo existe no repo (raiz ou src/) e não é teste;
 * 'invalido' quando o topo é pasta ou helper de teste; 'confirmar' quando o topo não existe no repo (a story pode estar criando o pacote, ou é
 * uma biblioteca que falta: o hub não roda python para saber). Projeto vazio (baseVazia): é o produto.
 */
export function julgarModuloPython(nome, ctx = {}) {
  const topo = String(nome || '').split('.')[0];
  if (!topo || !ctx.dir) return 'confirmar';
  const raiz = resolve(ctx.dir);
  let achou = false;
  for (const base of ['', 'src']) {
    for (const cand of [join(raiz, base, topo), join(raiz, base, `${topo}.py`)]) {
      if (!existsSync(cand)) continue;
      achou = true;
      const rel = norm(relative(raiz, cand));
      if (!dentroDe(rel, semBarra(ctx.pasta)) && !ehTeste(rel) && !ehTeste(`${rel}/__init__.py`)) return 'produto';
    }
  }
  if (achou) return 'invalido'; // o topo existe, mas é teste ou helper de teste
  if (ctx.baseVazia) return 'produto';
  if (['tests', 'test', 'conftest', 'fixtures'].includes(topo) || topo === semBarra(ctx.pasta).split('/')[0]) return 'invalido';
  return 'confirmar';
}

/** 'produto' quando todo especificador que falta é código do produto; 'outro' (pacote, helper, fora do repo, ou nada identificável). */
function julgarModulosJs(texto, ctx) {
  const lista = new Map(); // especificador → arquivo que importa (o jest diz "from '...'")
  for (const re of [/Cannot find module ['"]([^'"]+)['"](?: from ['"]([^'"]+)['"])?/g, /Cannot find package '([^']+)'/g, /requested module '([^']+)' does not provide an export/g]) for (const m of String(texto || '').matchAll(re)) lista.set(m[1], m[2] || '');
  if (!lista.size) return 'outro';
  const v = [...lista].map(([e, de]) => julgarEspec(e, { ...ctx, ...(de ? { arquivo: de } : {}) }));
  if (v.includes('invalido')) return 'outro';
  return v.includes('confirmar') ? 'confirmar' : 'produto';
}

// ---------------------------------------------------------------- node --test
const RE_ARQUIVO = /\.[cm]?[jt]sx?$/i;
const RE_MODULO = /ERR_MODULE_NOT_FOUND|Cannot find (?:module|package)|ERR_PACKAGE_PATH_NOT_EXPORTED|ERR_REQUIRE_ESM|ERR_UNKNOWN_FILE_EXTENSION|does not provide an export named|MODULE_NOT_FOUND/;
const RE_SINTAXE = /SyntaxError|ERR_INVALID_MODULE_SPECIFIER|Unexpected token|Unexpected identifier/;
const RE_ASSERCAO = /ERR_ASSERTION|AssertionError/;

/** Testes que falharam na saída TAP do node:test, com o que o YAML diz da falha. Pais que só falham por causa dos filhos ficam de fora. */
export function falhasDoTap(saida) {
  const linhas = sem(saida).split(/\r?\n/);
  const falhas = []; let total = 0; let atual = null;
  for (const linha of linhas) {
    const m = /^(\s*)(not )?ok \d+ - (.*)$/.exec(linha);
    if (m) {
      atual = null; total++;
      if (m[2]) { atual = { nome: m[3].replace(/\s+#\s*(SKIP|TODO)\b.*$/i, '').trim(), code: '', tipo: '', nomeErro: '', erro: '' }; falhas.push(atual); }
      continue;
    }
    if (!atual) continue;
    const y = /^\s+(failureType|code|name|error):\s*(.*)$/.exec(linha);
    if (!y) continue;
    const v = y[2].replace(/^'|'$/g, '');
    if (y[1] === 'failureType') atual.tipo = v; else if (y[1] === 'code') atual.code = v; else if (y[1] === 'name') atual.nomeErro = v; else atual.erro = v;
  }
  return { total, falhas: falhas.filter((f) => f.tipo !== 'subtestsFailed') };
}

/**
 * Texto do reporter spec sem os blocos de AssertionError: da linha do erro até o próximo teste, o resumo ou outro erro. O erro que
 * vem como causa da asserção (`[cause]: Error [ERR_...]`) fica no texto e é julgado como antes.
 */
function semBlocosDeAssercao(texto) {
  const fica = []; let dentro = false;
  for (const l of texto.split(/\r?\n/)) {
    if (/^\s*AssertionError\b/.test(l)) { dentro = true; continue; }
    if (dentro && (/^\s*(?:✖|✔|▶|ℹ|﹣|test at )/.test(l) || /^(?:node:|file:|\S*Error\b|\/|[A-Za-z]:[\\/])/.test(l) || /\[cause\]:/.test(l))) dentro = false;
    if (!dentro) fica.push(l);
  }
  return fica.join('\n');
}

/** Saída do node --test (TAP ou texto) de um arquivo ou da suíte → { veredito, tipo?, motivo, trecho? }. `ctx`: { dir (raiz da base), pasta, arquivo (o teste), baseVazia }. */
export function lerNode(saida, ctx = {}) {
  const texto = sem(saida);
  const { total, falhas } = falhasDoTap(texto);
  if (total) {
    if (!falhas.length) return invalido('sem_falha', 'nenhum teste falhou na saída TAP', texto);
    let assertou = false; let ambiguo = null;
    for (const f of falhas) {
      const arquivo = RE_ARQUIVO.test(f.nome);
      const base = `${f.code} ${f.nomeErro} ${f.erro}`;
      if (RE_ASSERCAO.test(base)) { assertou = true; continue; }
      if (RE_MODULO.test(base) || (arquivo && RE_MODULO.test(texto))) {
        const jm = julgarModulosJs(texto, ctx);
        if (jm === 'produto') { assertou = true; continue; } // módulo do produto que a story cria: o vermelho esperado de TDD
        if (jm === 'confirmar') { ambiguo = AMBIGUO_ALIAS; continue; }
        if (ctx.baseVazia && !arquivo) { assertou = true; continue; } // import dinâmico dentro do teste, projeto vazio: o ponto de entrada ainda não existe
        return invalido('import', `import quebrado: falta um pacote, um helper de teste ou um caminho fora do repositório (${f.nome})`, texto);
      }
      if (RE_SINTAXE.test(base) || (arquivo && RE_SINTAXE.test(texto))) return invalido('sintaxe', `erro de sintaxe ao carregar o teste (${f.nome})`, texto);
      if (arquivo) return invalido('coleta', `o arquivo ${f.nome} falhou ao carregar (erro de coleta, não de asserção)`, texto);
      // Erro de execução dentro do teste (ex.: função do produto ainda inexistente): vermelho válido, é o produto que falta.
    }
    if (ambiguo) return confirmar(ambiguo, texto);
    return assertou ? assercao() : assercao('falha dentro do teste novo (erro de execução, não de carga)');
  }
  // Sem TAP (reporter spec ou saída solta): lê o texto. A falha de asserção é julgada pelo tipo, não pelo que a mensagem dela cita:
  // "src/x.mjs deve existir e exportar x (ERR_MODULE_NOT_FOUND)" é a asserção certa, não um import quebrado.
  const resto = semBlocosDeAssercao(texto);
  if (resto !== texto && !RE_MODULO.test(resto) && !RE_SINTAXE.test(resto)) return assercao();
  if (RE_MODULO.test(texto)) {
    const jm = julgarModulosJs(texto, ctx);
    if (jm === 'confirmar') return confirmar(AMBIGUO_ALIAS, texto);
    if (jm === 'produto' || ctx.baseVazia) return assercao('falta código do produto que a story cria');
    return invalido('import', 'import quebrado: falta um pacote, um helper de teste ou um caminho fora do repositório', texto);
  }
  if (RE_SINTAXE.test(texto)) return invalido('sintaxe', 'erro de sintaxe no teste', texto);
  if (/^\s*(?:ℹ|#)\s*tests\s+0\s*$/m.test(texto)) return invalido('zero_testes', 'nenhum teste executado', texto);
  if (RE_ASSERCAO.test(texto)) return assercao();
  return invalido('sem_assercao', 'a saída não mostra falha de asserção em teste', texto);
}

// ---------------------------------------------------------------- jest
const RE_JEST_COLETA = /Test suite failed to run|Your test suite must contain at least one test|No tests found|Cannot find module|SyntaxError|Jest encountered an unexpected token|Failed to parse|Unexpected token/;
const RE_JEST_ASSERCAO = /expect\(.*\)\.|\bExpected\b.*:|\bReceived\b.*:|AssertionError|toBe|toEqual/;

function lerJestJson(saida) {
  const i = saida.indexOf('{'); const j = saida.lastIndexOf('}');
  if (i < 0 || j <= i) return null;
  try { const o = JSON.parse(saida.slice(i, j + 1)); return Array.isArray(o?.testResults) ? o : null; } catch { return null; }
}

/** Saída do jest (texto, ou `--json`) → veredito. */
export function lerJest(saida, ctx = {}) {
  const texto = sem(saida);
  const json = lerJestJson(texto);
  if (json) {
    if (!json.numTotalTests) return invalido('zero_testes', 'jest não executou nenhum teste', texto);
    let assertou = false;
    for (const r of json.testResults) {
      const msg = String(r.message || '');
      const falhos = (r.assertionResults || []).filter((a) => a.status === 'failed');
      if (!falhos.length && /Cannot find module/.test(msg) && !/SyntaxError|Unexpected token/.test(msg)) {
        const jm = julgarModulosJs(msg, ctx);
        if (jm === 'produto') { assertou = true; continue; } // falta o módulo do produto que a story cria
        if (jm === 'confirmar') return confirmar(AMBIGUO_ALIAS, texto);
      }
      if (r.status === 'failed' && !(r.assertionResults || []).length) return invalido('coleta', `suíte não rodou (${String(r.name || '').split(/[\\/]/).pop()}): ${msg.split('\n')[0].slice(0, 160)}`, texto);
      if (RE_JEST_COLETA.test(msg) && !falhos.length) return invalido('coleta', 'a suíte falhou ao carregar (import ou sintaxe)', texto);
      if (falhos.some((a) => (a.failureMessages || []).some((m) => RE_JEST_ASSERCAO.test(String(m))))) assertou = true;
    }
    return assertou ? assercao() : invalido('sem_assercao', 'nenhum teste falhou por asserção', texto);
  }
  if (/Cannot find module/.test(texto) && !/SyntaxError|Unexpected token|Jest encountered/.test(texto)) {
    const jm = julgarModulosJs(texto, ctx);
    if (jm === 'produto') return assercao('falta código do produto que a story cria');
    if (jm === 'confirmar') return confirmar(AMBIGUO_ALIAS, texto);
  }
  if (RE_JEST_COLETA.test(texto)) return invalido('coleta', 'jest: "Test suite failed to run" ou módulo/sintaxe quebrado (coleta, não asserção)', texto);
  if (/Tests:\s+0 total/.test(texto)) return invalido('zero_testes', 'jest não executou nenhum teste', texto);
  if (RE_JEST_ASSERCAO.test(texto)) return assercao();
  return invalido('sem_assercao', 'a saída do jest não mostra falha de asserção', texto);
}

// ---------------------------------------------------------------- pytest
const RE_PY_COLETA = /errors? during collection|ERROR collecting|ModuleNotFoundError|ImportError|SyntaxError|IndentationError|TabError|no tests ran|collected 0 items|file or directory not found|ERROR: not found/i;
const RE_PY_ASSERCAO = /^E\s+(?:assert\b|AssertionError)|\bAssertionError\b/m;

/** Saída do pytest → veredito. Coleta/import/sintaxe/zero testes vencem a asserção (um erro de coleta reprova mesmo com outro teste vermelho). */
export function lerPytest(saida, ctx = {}) {
  const texto = sem(saida);
  const modulos = [...texto.matchAll(/No module named ['"]([^'"]+)['"]/g)].map((m) => m[1]).concat([...texto.matchAll(/cannot import name ['"][^'"]+['"] from ['"]([^'"]+)['"]/g)].map((m) => m[1]));
  const soImport = /ModuleNotFoundError|ImportError/.test(texto) && !/SyntaxError|IndentationError|TabError|no tests ran|collected 0 items/i.test(texto);
  if (soImport && modulos.length) {
    const v = modulos.map((m) => julgarModuloPython(m, ctx));
    if (!v.includes('invalido')) {
      if (v.includes('confirmar')) return confirmar(`falta o módulo Python ${modulos.filter((_, k) => v[k] === 'confirmar').join(', ')}, que não existe no repositório: o hub não sabe se a story o cria ou se é uma biblioteca que falta`, texto);
      return assercao('falta código do produto que a story cria');
    }
  }
  if (RE_PY_COLETA.test(texto)) {
    const tipo = /ModuleNotFoundError|ImportError/.test(texto) ? 'import' : /SyntaxError|IndentationError|TabError/.test(texto) ? 'sintaxe' : /no tests ran|collected 0 items/i.test(texto) ? 'zero_testes' : 'coleta';
    const rot = { import: 'import quebrado (ModuleNotFoundError/ImportError)', sintaxe: 'erro de sintaxe', zero_testes: 'nenhum teste executado', coleta: 'erro de coleta do pytest' }[tipo];
    return invalido(tipo, `pytest: ${rot}`, texto);
  }
  if (RE_PY_ASSERCAO.test(texto)) return assercao();
  return invalido('sem_assercao', 'a saída do pytest não mostra falha de asserção', texto);
}

/**
 * Julga um vermelho que o hub acabou de ver. `saida`: a saída BRUTA (não a cauda).
 * → { executor, veredito: 'assercao' | 'invalido' | 'confirmar', tipo?, motivo, trecho? }
 */
export function classificarVermelho({ cmd, saida, baseVazia = false, dir = '', pasta = '', arquivo = '' }) {
  const ctx = { baseVazia, dir, pasta, arquivo };
  const executor = detectarExecutor(cmd);
  if (executor === 'node') return { executor, ...lerNode(saida, ctx) };
  if (executor === 'jest') return { executor, ...lerJest(saida, ctx) };
  if (executor === 'pytest') return { executor, ...lerPytest(saida, ctx) };
  return { executor, veredito: 'confirmar', motivo: 'executor desconhecido: o hub não sabe distinguir asserção de erro de import, sintaxe ou coleta', trecho: trecho(saida, 1500) };
}

/** O trecho que o produto citou aparece na saída guardada (espaços e quebras não contam)? */
export function trechoConfere(citado, guardado) {
  const n = (t) => sem(t).replace(/\s+/g, ' ').trim().toLowerCase();
  const c = n(citado);
  return c.length >= 12 && n(guardado).includes(c);
}
