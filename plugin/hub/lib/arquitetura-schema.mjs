// Arquivo de arquitetura do projeto: docs/arquitetura/arquitetura.json (formato da ADR 0001, JSON próprio mínimo).
// Default-deny: dependência entre módulos que não está em `permite` é proibida; dentro do mesmo módulo é sempre livre.
//   { "schema": 1, "projeto": "x", "linguagem": "js",  // linguagem: js, ts, py, go, rb, java, rust ou outra (F29)
//     "modulos": [{ "id": "lib", "nome": "...", "papel": "...", "caminhos": ["lib/**"] }],
//     "permite": [{ "de": "entrada", "para": ["lib"] }],
//     "ignorar": ["**/*.test.*"] }
// Quem escreve é o arquiteto; o hub só valida (fundação) e a checagem do diff lê (T5): `validarArquitetura(obj)`.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const SCHEMA_ARQUITETURA = 1;
export const arqArquitetura = (repo) => join(repo, 'docs', 'arquitetura', 'arquitetura.json');

/** F29: `linguagem` é um código curto (js, ts, py, go, rb, java, rust, outra), nunca texto descritivo ("JavaScript ESM (Node.js >=22)"). */
export const LINGUAGENS = ['js', 'ts', 'py', 'go', 'rb', 'java', 'rust', 'outra'];
// Apelidos que a lei já reconhece (javascript, typescript, js/ts) e os nomes por extenso mais comuns: valem, sem texto extra.
const APELIDOS_LINGUAGEM = ['javascript', 'typescript', 'js/ts', 'js-ts', 'python', 'ruby', 'golang'];
export const linguagemValida = (v) => texto(v) && (LINGUAGENS.includes(v.trim().toLowerCase()) || APELIDOS_LINGUAGEM.includes(v.trim().toLowerCase()));

const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const objeto = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const texto = (v) => typeof v === 'string' && v.trim() !== '';
/** Glob relativo à raiz do projeto: sem caminho absoluto, sem `..`, sem NUL. */
const globValido = (g) => texto(g) && !/\0/.test(g) && !/^([a-zA-Z]:)?[\\/]/.test(g) && !g.split(/[\\/]/).includes('..');

/**
 * Confere o objeto lido de arquitetura.json. Devolve { ok, erros[] } (todos os erros, não só o primeiro).
 * Regras: schema 1; `modulos` não vazio, id único (a-z0-9_-) e `caminhos` com globs relativos; `permite` só com ids
 * que existem, uma entrada por `de`; `ignorar` (opcional) lista de globs.
 */
export function validarArquitetura(obj) {
  const erros = [];
  if (!objeto(obj)) return { ok: false, erros: ['arquitetura.json deve ser um objeto'] };
  if (obj.schema !== SCHEMA_ARQUITETURA) erros.push(`schema deve ser ${SCHEMA_ARQUITETURA}`);
  if (obj.projeto !== undefined && !texto(obj.projeto)) erros.push('projeto deve ser um texto');
  if (obj.linguagem !== undefined && !linguagemValida(obj.linguagem)) erros.push(`linguagem ${JSON.stringify(obj.linguagem)} não é um código de linguagem: use só um destes valores: ${LINGUAGENS.join(', ')} (a descrição da versão e do runtime vai em "projeto" ou numa ADR, não aqui)`);
  const ids = new Set();
  if (!Array.isArray(obj.modulos) || !obj.modulos.length) erros.push('modulos deve ser uma lista com ao menos um módulo');
  else {
    obj.modulos.forEach((m, i) => {
      const onde = `modulos[${i}]`;
      if (!objeto(m)) { erros.push(`${onde} deve ser um objeto`); return; }
      if (typeof m.id !== 'string' || !ID.test(m.id)) erros.push(`${onde}.id inválido (a-z, 0-9, - e _; até 64 caracteres)`);
      else if (ids.has(m.id)) erros.push(`${onde}.id "${m.id}" repetido`);
      else ids.add(m.id);
      for (const k of ['nome', 'papel']) if (m[k] !== undefined && !texto(m[k])) erros.push(`${onde}.${k} deve ser um texto`);
      if (!Array.isArray(m.caminhos) || !m.caminhos.length) erros.push(`${onde}.caminhos deve ser uma lista com ao menos um glob`);
      else for (const g of m.caminhos) if (!globValido(g)) erros.push(`${onde}.caminhos tem glob inválido: ${JSON.stringify(g)} (relativo à raiz, sem ..)`);
    });
  }
  if (!Array.isArray(obj.permite)) erros.push('permite deve ser uma lista (pode ser vazia: tudo proibido entre módulos)');
  else {
    const vistos = new Set();
    obj.permite.forEach((p, i) => {
      const onde = `permite[${i}]`;
      if (!objeto(p)) { erros.push(`${onde} deve ser um objeto`); return; }
      if (!texto(p.de) || !ids.has(p.de)) erros.push(`${onde}.de "${p.de ?? ''}" não é um módulo`);
      else if (vistos.has(p.de)) erros.push(`${onde}.de "${p.de}" repetido (junte numa entrada só)`);
      else vistos.add(p.de);
      if (!Array.isArray(p.para)) erros.push(`${onde}.para deve ser uma lista de módulos`);
      else for (const d of p.para) if (!texto(d) || !ids.has(d)) erros.push(`${onde}.para cita "${d}", que não é um módulo`);
    });
  }
  if (obj.ignorar !== undefined) {
    if (!Array.isArray(obj.ignorar)) erros.push('ignorar deve ser uma lista de globs');
    else for (const g of obj.ignorar) if (!globValido(g)) erros.push(`ignorar tem glob inválido: ${JSON.stringify(g)}`);
  }
  return { ok: erros.length === 0, erros };
}

/**
 * Módulos presos a arquivos (nenhum caminho com curinga), quando são a maioria. Mudar este JSON pede ADR e o OK do dono: com um módulo
 * por arquivo, toda função ou tela nova vira mudança de arquitetura e a fábrica para nela. Só a fundação cobra; arquivo antigo segue valendo.
 */
export function modulosPorArquivo(arquitetura) {
  const modulos = Array.isArray(arquitetura?.modulos) ? arquitetura.modulos : [];
  const presos = modulos.filter((m) => (m.caminhos || []).every((g) => !/[*?{[]/.test(g))).map((m) => m.id);
  return presos.length >= 3 && presos.length * 2 > modulos.length ? presos : [];
}

/** Lê e valida o arquivo do projeto: { ok, erros, arquitetura?, existe }. */
export function lerArquitetura(repo) {
  const arq = arqArquitetura(repo);
  if (!existsSync(arq)) return { ok: false, existe: false, erros: ['docs/arquitetura/arquitetura.json não existe'] };
  let obj;
  try { obj = JSON.parse(readFileSync(arq, 'utf8').replace(/^﻿/, '')); } catch (e) { return { ok: false, existe: true, erros: [`arquitetura.json não é JSON válido: ${e.message}`] }; }
  const v = validarArquitetura(obj);
  return { ...v, existe: true, ...(v.ok ? { arquitetura: obj } : {}) };
}
