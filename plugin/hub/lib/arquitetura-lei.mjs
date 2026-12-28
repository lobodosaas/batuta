// Arquitetura como lei (etapa 5, T5): o hub confere as dependências entre módulos do diff contra `docs/arquitetura/arquitetura.json`.
// Schema (docs/adr/0001-arquitetura-archify.md): { schema, projeto, linguagem, modulos: [{ id, caminhos: [glob] }],
//   permite: [{ de, para: [id] }], ignorar: [glob] }. Default-deny: dependência entre módulos que não está em `permite` é
// proibida; dentro do mesmo módulo é sempre permitida; arquivo em dois módulos vale o primeiro da lista.
// Arquivo fora de todo módulo (e dependência para ele) não é julgado. A primeira entrega cobre JS/TS (import estático,
// `export ... from`, `import()` e `require()` com texto literal), só caminho relativo; pacote externo fica fora.
// As funções daqui são puras; só `checarDiff` lê o git e o disco. A validação completa do schema é da T4
// (arquitetura-schema.mjs), aplicada em checarDiff antes da checagem.
import { existsSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { git } from './git.mjs';
import { casaGlob } from './limite-papel.mjs';
import { validarArquitetura } from './arquitetura-schema.mjs';

export const ARQUIVO_ARQUITETURA = 'docs/arquitetura/arquitetura.json';
const EXT_CODIGO = /\.(?:[cm]?[jt]s|[jt]sx)$/i;
const TENTAR = ['', '.js', '.mjs', '.cjs', '.ts', '.mts', '.cts', '.tsx', '.jsx', '.json'];
const MAX_ARQUIVO = 1_000_000; // arquivo maior que isso (bundle, mapa) não é lido

const texto = (v) => typeof v === 'string' && v.trim() !== '';
const lista = (v) => (Array.isArray(v) ? v : []);
const norm = (p) => posix.normalize(String(p).split('\\').join('/'));

// ---------------------------------------------------------------- leitura
/** Lê o JSON da arquitetura. `{ ok: true, arq }` ou `{ ok: false, erro }` (JSON inválido ou fora do mínimo que a checagem usa). */
export function lerArquitetura(conteudo) {
  let arq;
  try { arq = JSON.parse(String(conteudo).replace(/^\uFEFF/, '')); } catch (e) { return { ok: false, erro: `não é JSON (${e.message})` }; }
  if (!arq || typeof arq !== 'object' || Array.isArray(arq)) return { ok: false, erro: 'o JSON não é um objeto' };
  if (!Array.isArray(arq.modulos) || !arq.modulos.length) return { ok: false, erro: 'modulos ausente ou vazio' };
  const ids = new Set();
  for (const [i, m] of arq.modulos.entries()) {
    if (!m || typeof m !== 'object' || !texto(m.id)) return { ok: false, erro: `modulos[${i}] sem id` };
    if (ids.has(m.id)) return { ok: false, erro: `módulo repetido: ${m.id}` };
    ids.add(m.id);
    if (!Array.isArray(m.caminhos) || !m.caminhos.length || m.caminhos.some((g) => !texto(g))) return { ok: false, erro: `módulo ${m.id} sem caminhos` };
  }
  if (arq.permite !== undefined && !Array.isArray(arq.permite)) return { ok: false, erro: 'permite deve ser uma lista' };
  for (const [i, r] of lista(arq.permite).entries()) {
    if (!r || typeof r !== 'object' || !ids.has(r.de) || !Array.isArray(r.para)) return { ok: false, erro: `permite[${i}] inválido (de deve ser um módulo e para, uma lista)` };
    const desconhecido = r.para.find((x) => !ids.has(x));
    if (desconhecido !== undefined) return { ok: false, erro: `permite[${i}] cita módulo que não existe: ${desconhecido}` };
  }
  if (arq.ignorar !== undefined && (!Array.isArray(arq.ignorar) || arq.ignorar.some((g) => !texto(g)))) return { ok: false, erro: 'ignorar deve ser uma lista de globs' };
  return { ok: true, arq };
}

/** Linguagem coberta pela checagem: `js` (também `ts`) ou ausente (vale js). */
export const linguagemCoberta = (arq) => !arq.linguagem || /^(js|javascript|ts|typescript|js\/ts|js-ts)$/i.test(String(arq.linguagem));

/** Módulo do arquivo (o primeiro da lista que o cobre), ou null. Arquivo em `ignorar` não tem módulo. */
export function moduloDe(arq, caminho) {
  const c = norm(caminho);
  if (lista(arq.ignorar).some((g) => casaGlob(g, c))) return null;
  return arq.modulos.find((m) => m.caminhos.some((g) => casaGlob(g, c)))?.id ?? null;
}

/** A dependência de `de` para `para` é permitida? Mesmo módulo sempre; senão só o que está em `permite`. */
export function permitida(arq, de, para) {
  if (de === para) return true;
  return lista(arq.permite).some((r) => r.de === de && r.para.includes(para));
}

// ---------------------------------------------------------------- imports
/** Troca comentários e o conteúdo de strings de template por espaços, mantendo as quebras de linha (a linha do import não muda). */
function semComentarios(src) {
  let out = '';
  let i = 0;
  let aspa = '';
  while (i < src.length) {
    const c = src[i];
    const d = src[i + 1];
    if (aspa) {
      out += c;
      if (c === '\\') { out += src[i + 1] ?? ''; i += 2; continue; }
      if (c === aspa || (aspa !== '`' && c === '\n')) aspa = '';
      i++; continue;
    }
    if (c === '/' && d === '/') { while (i < src.length && src[i] !== '\n') { out += ' '; i++; } continue; }
    if (c === '/' && d === '*') {
      out += '  '; i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) { out += src[i] === '\n' ? '\n' : ' '; i++; }
      out += '  '; i += 2; continue;
    }
    if (c === '"' || c === "'" || c === '`') aspa = c;
    out += c; i++;
  }
  return out;
}

// import x from 'a' · import 'a' · import {a} from 'a' · export * from 'a' · export {a} from 'a' · import('a') · require('a')
const RE_FROM = /(?:^|[\s;}])(?:import|export)\b[^'"`;]*?\bfrom\s*(['"])([^'"\n]+)\1/g;
const RE_IMPORT_PURO = /(?:^|[\s;}])import\s*(['"])([^'"\n]+)\1/g;
const RE_CHAMADA = /(?<![\w$.])(?:import|require)\s*\(\s*(['"])([^'"\n]+)\1\s*\)/g;

/** Imports do texto JS/TS: `[{ spec, linha }]` (linha começa em 1; a do `from` quando o import quebra linhas). */
export function extrairImports(conteudo) {
  const src = semComentarios(String(conteudo));
  const out = [];
  const linhaDe = (idx) => { let n = 1; for (let i = 0; i < idx; i++) if (src.charCodeAt(i) === 10) n++; return n; };
  const vistos = new Set();
  for (const re of [RE_FROM, RE_IMPORT_PURO, RE_CHAMADA]) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(src))) {
      const idx = m.index + m[0].lastIndexOf(m[2]);
      const k = `${idx}`;
      if (vistos.has(k)) continue;
      vistos.add(k);
      out.push({ spec: m[2], linha: linhaDe(idx) });
    }
  }
  return out.sort((a, b) => a.linha - b.linha);
}

/**
 * Caminho do repo a que um import relativo aponta, ou null (pacote externo, `node:`, URL). `existe(caminho)` diz se o arquivo
 * existe no repo; sem ele (ou sem arquivo encontrado) vale o caminho tal como escrito. `./x.js` vale também `./x.ts`.
 */
export function resolverImport(deArquivo, spec, existe = null) {
  if (!/^\.{1,2}(?:[\\/]|$)/.test(spec)) return null;
  const base = norm(posix.join(posix.dirname(norm(deArquivo)), spec.split('\\').join('/')));
  if (base.startsWith('../') || base === '..') return null; // sai do repo
  const sem = base.replace(/\.[cm]?jsx?$/i, '');
  const candidatos = [...TENTAR.map((e) => base + e), ...TENTAR.slice(1).map((e) => sem + e), ...TENTAR.slice(1).map((e) => `${base}/index${e}`)];
  if (existe) { const achou = candidatos.find((c) => existe(c)); if (achou) return achou; }
  return base;
}

// ---------------------------------------------------------------- checagem
/**
 * Violações nos arquivos dados.
 * @param {object} arq arquitetura lida
 * @param {{ caminho: string, texto: string, linhas?: Set<number>|null }[]} arquivos `linhas`: só estas linhas contam (as do diff); null = todas
 * @param {(caminho: string) => boolean} [existe]
 * @returns {{ arquivo: string, linha: number, de: string, para: string, destino: string, spec: string }[]}
 */
export function checarArquivos(arq, arquivos, existe = null) {
  const out = [];
  for (const a of arquivos) {
    const de = moduloDe(arq, a.caminho);
    if (!de || !EXT_CODIGO.test(a.caminho)) continue;
    for (const imp of extrairImports(a.texto)) {
      if (a.linhas && !a.linhas.has(imp.linha)) continue;
      const destino = resolverImport(a.caminho, imp.spec, existe);
      if (!destino) continue;
      const para = moduloDe(arq, destino);
      if (!para || permitida(arq, de, para)) continue;
      out.push({ arquivo: norm(a.caminho), linha: imp.linha, de, para, destino, spec: imp.spec });
    }
  }
  return out;
}

/** Texto do gap devolvido ao dev: arquivo:linha, módulo de origem e de destino, e a saída certa. */
export function descreverViolacao(v) {
  return `dependência proibida pela arquitetura: ${v.arquivo}:${v.linha} (módulo "${v.de}") importa "${v.spec}" (${v.destino}, módulo "${v.para}"), e "${v.de}" não pode depender de "${v.para}" em ${ARQUIVO_ARQUITETURA}. Tire a dependência (use o que "${v.de}" já pode usar) ou, se a estrutura precisa mudar, peça ao orquestrador uma ADR: só o arquiteto altera a arquitetura.`;
}

// ---------------------------------------------------------------- diff
/** Linhas adicionadas ou alteradas (numeração do arquivo novo) de um diff `-U0` de um arquivo. */
export function linhasDoDiff(diff) {
  const set = new Set();
  const re = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm;
  let m;
  while ((m = re.exec(String(diff)))) {
    const ini = Number(m[1]);
    const qtd = m[2] === undefined ? 1 : Number(m[2]);
    for (let i = 0; i < qtd; i++) set.add(ini + i);
  }
  return set;
}

const linhasDeSaida = (s) => String(s || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

/**
 * Confere o diff `base...HEAD` de `wt` contra a arquitetura do próprio `wt` (HEAD). Resultado:
 *   { estado: 'pulado', motivo }                  sem arquitetura.json (ou linguagem fora da primeira entrega): não reprova
 *   { estado: 'invalido', erro, gaps }            arquitetura.json ilegível: um gap claro
 *   { estado: 'ok'|'violacoes', violacoes, gaps, arquivos }
 * O JSON só pode mudar junto de uma ADR (docs/adr/**) no mesmo diff; sem ela, a mudança vira gap.
 */
export function checarDiff(wt, base) {
  const arqPath = `${wt}/${ARQUIVO_ARQUITETURA}`;
  if (!existsSync(arqPath)) return { estado: 'pulado', motivo: `sem ${ARQUIVO_ARQUITETURA} no projeto` };
  const gap = (descricao, extra = {}) => ({ dono: '*', descricao, ...extra });
  let conteudo;
  try { conteudo = readFileSync(arqPath, 'utf8'); } catch (e) { return { estado: 'invalido', erro: e.message, gaps: [gap(`${ARQUIVO_ARQUITETURA} inválido: não consegui ler (${e.message})`)] }; }
  const lido = lerArquitetura(conteudo);
  if (!lido.ok) return { estado: 'invalido', erro: lido.erro, gaps: [gap(`${ARQUIVO_ARQUITETURA} inválido: ${lido.erro}. Só o arquiteto corrige este arquivo (com ADR).`, { evidencia: ARQUIVO_ARQUITETURA })] };
  const { arq } = lido;
  const valido = validarArquitetura(arq);
  if (!valido.ok) return { estado: 'invalido', erro: valido.erros.join('; '), gaps: [gap(`${ARQUIVO_ARQUITETURA} inválido: ${valido.erros.join('; ')}. Só o arquiteto corrige este arquivo (com ADR).`, { evidencia: ARQUIVO_ARQUITETURA })] };
  // F29: pulada por linguagem não é silêncio: `porLinguagem` faz o build gravar um evento visível (o dono precisa saber que a lei não rodou).
  if (!linguagemCoberta(arq)) return { estado: 'pulado', porLinguagem: true, linguagem: String(arq.linguagem), motivo: `linguagem "${arq.linguagem}" fora da checagem (só JS/TS); vale a lente do arquiteto` };

  const mudados = linhasDeSaida(git(wt, ['diff', '--name-only', '--no-renames', '--diff-filter=AM', `${base}...HEAD`], { permitirFalha: true }));
  const gaps = [];
  // Mudança na arquitetura só com decisão: o JSON mudou, então tem de haver ADR no mesmo diff.
  if (mudados.includes(ARQUIVO_ARQUITETURA) && !mudados.some((f) => /^docs\/adr\/.+\.md$/i.test(f))) {
    gaps.push(gap(`${ARQUIVO_ARQUITETURA} mudou sem ADR no diff (docs/adr/*.md). A arquitetura só muda por decisão: o arquiteto escreve a ADR e o JSON juntos.`, { evidencia: ARQUIVO_ARQUITETURA }));
  }
  const existe = (c) => existsSync(`${wt}/${c}`);
  const arquivos = [];
  for (const f of mudados) {
    if (!EXT_CODIGO.test(f) || !moduloDe(arq, f)) continue;
    let t;
    try { t = readFileSync(`${wt}/${f}`); } catch { continue; }
    if (t.length > MAX_ARQUIVO) continue;
    const diff = git(wt, ['diff', '-U0', '--no-color', '--no-renames', `${base}...HEAD`, '--', f], { permitirFalha: true });
    arquivos.push({ caminho: f, texto: t.toString('utf8'), linhas: linhasDoDiff(diff) });
  }
  const violacoes = checarArquivos(arq, arquivos, existe);
  for (const v of violacoes) gaps.push(gap(descreverViolacao(v), { evidencia: `${v.arquivo}:${v.linha}`, arquivo: v.arquivo, origem_modulo: v.de, destino_modulo: v.para }));
  return { estado: gaps.length ? 'violacoes' : 'ok', violacoes, gaps, arquivos: arquivos.length };
}

/** F29: evento visível quando a checagem foi pulada por linguagem (null nos demais casos). */
export function eventoLeiPulada(lei, { slug, run = '' } = {}) {
  if (!lei?.porLinguagem) return null;
  return { slug, tipo: 'arquitetura_pulada', nivel: 'aviso', estagio: 'build', linguagem: lei.linguagem, motivo: `a checagem da lei de dependências foi PULADA: ${lei.motivo}. Nada confere os imports deste projeto; só a lente do arquiteto na revisão.`, run };
}

/** Dono (dev-N) de cada gap pelo arquivo que o dev commitou (`detalhes` do build: `[{ dev, arquivos }]`); sem dono claro, `*`. */
export function atribuirDonos(gaps, detalhes = []) {
  return gaps.map((g) => {
    if (!g.arquivo) return g;
    const donos = detalhes.filter((d) => Array.isArray(d.arquivos) && d.arquivos.map(norm).includes(g.arquivo)).map((d) => d.dev);
    return donos.length === 1 ? { ...g, dono: donos[0] } : g;
  });
}

// ---------------------------------------------------------------- plano
const ehDaLei = (f) => /^docs\/arquitetura(\/|$)/i.test(norm(f));
const ehAdr = (f) => /^docs\/adr\/.+/i.test(norm(f));

/**
 * Conferência determinística do plano (lerPlano) contra a regra "arquitetura só muda por decisão". Devolve
 * `{ ok, declaraAdr, conflitos: [{ item, regra, descricao }] }`. A conferência de estrutura (módulo, camada) é do arquiteto.
 * Declarar ADR: tarefa com `data-dono="arquiteto"` que lista a ADR (docs/adr/...) e o JSON novo (docs/arquitetura/...).
 */
export function conferirPlano(plano) {
  const tarefas = (plano?.fases || []).flatMap((f) => f.itens || []).filter((i) => i.tipo === 'tarefa');
  const doArq = tarefas.filter((t) => t.dono === 'arquiteto');
  const declaraAdr = doArq.some((t) => t.arquivos.some(ehAdr));
  const conflitos = [];
  for (const t of tarefas.filter((x) => x.dono !== 'arquiteto')) {
    const tocados = t.arquivos.filter((f) => ehDaLei(f) || ehAdr(f));
    if (tocados.length) conflitos.push({ item: t.id, regra: 'o dev nunca altera a arquitetura nem as ADRs (docs/arquitetura/**, docs/adr/**)', descricao: `a tarefa ${t.id} (${t.dono}) lista ${tocados.join(', ')}. Mudança de estrutura é tarefa do arquiteto: declare uma ADR (tarefa com dono arquiteto) e tire estes arquivos do dev.` });
  }
  for (const t of doArq) {
    if (t.arquivos.some(ehDaLei) && !declaraAdr) conflitos.push({ item: t.id, regra: 'a arquitetura só muda por decisão (ADR)', descricao: `a tarefa ${t.id} muda docs/arquitetura/** sem declarar a ADR: na tarefa do arquiteto, o data-arquivos traz o arquivo dela por extenso (docs/adr/NNNN-<tema>.md), não só a pasta.` });
  }
  return { ok: !conflitos.length, declaraAdr, conflitos };
}

// ---------------------------------------------------------------- contexto do arquiteto
/** Texto do arquitetura.json e as ADRs (docs/adr/*.md) de uma pasta, para a lente de arquitetura e a conferência do plano. */
export function contextoDoArquiteto(wt, { maxAdrs = 30, maxTrecho = 600 } = {}) {
  let json = '';
  try { json = readFileSync(`${wt}/${ARQUIVO_ARQUITETURA}`, 'utf8'); } catch { json = ''; }
  const adrs = [];
  const nomes = linhasDeSaida(git(wt, ['ls-files', 'docs/adr'], { permitirFalha: true })).filter((f) => /\.md$/i.test(f)).sort();
  for (const f of nomes.slice(-maxAdrs)) {
    let t = '';
    try { t = readFileSync(`${wt}/${f}`, 'utf8'); } catch { continue; }
    adrs.push({ caminho: f, titulo: /^#\s+(.+)$/m.exec(t)?.[1]?.trim() || f, trecho: t.slice(0, maxTrecho) });
  }
  return { json, adrs };
}
