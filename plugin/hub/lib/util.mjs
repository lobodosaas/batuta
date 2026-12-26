import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';

export const agora = () => new Date().toISOString();

export function lerJson(arq, padrao = undefined) {
  if (!existsSync(arq)) {
    if (padrao !== undefined) return padrao;
    throw new Error(`arquivo nao existe: ${arq}`);
  }
  const txt = readFileSync(arq, 'utf8').replace(/^﻿/, '');
  return JSON.parse(txt);
}

/**
 * O conteúdo de um specs/<slug>/pipeline.json é uma demanda deste hub? Outra ferramenta pode ter deixado na mesma pasta
 * um pipeline.json com outro formato (ex.: `stages` e `state`): quem lista demandas pula esse arquivo e não o altera.
 * A demanda do hub tem `estado` em texto desde o init; sem ele, o arquivo só é de fora quando traz os campos da outra ferramenta.
 */
export const pipelineDoHub = (p) => !!p && typeof p === 'object' && !Array.isArray(p) && (typeof p.estado === 'string' || !('state' in p || 'stages' in p));

/**
 * Escrita atômica: grava num .tmp e renomeia.
 * @param {{ privado?: boolean }} [op] privado: só o dono lê (0600), para arquivos com token ou senha.
 */
export function gravarJson(arq, obj, { privado = false } = {}) {
  mkdirSync(dirname(arq), { recursive: true });
  const tmp = `${arq}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n', { encoding: 'utf8', ...(privado ? { mode: 0o600 } : {}) });
  for (let i = 0; ; i++) {
    try { renameSync(tmp, arq); return; } catch (e) {
      if (i >= 20 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) { try { unlinkSync(tmp); } catch { /* já saiu */ } throw e; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
}

/**
 * Trava entre processos para ler-mudar-gravar um arquivo: `<arq>.trava` criado com `wx` (só um cria). Trava mais velha
 * que TRAVA_PRESA_MS é de processo que morreu e sai. Sem `esperar`, quem não pega desiste (false); com ele, espera curta
 * e tenta de novo. Devolve o que `fn` devolver.
 */
export const TRAVA_PRESA_MS = 10000;
export function comTrava(arq, fn, { esperar = false } = {}) {
  const trava = `${arq}.trava`;
  const apagar = () => { try { unlinkSync(trava); } catch { /* já saiu */ } };
  mkdirSync(dirname(trava), { recursive: true });
  let fd;
  for (;;) {
    try { if (Date.now() - statSync(trava).mtimeMs > TRAVA_PRESA_MS) apagar(); } catch { /* sem trava */ }
    try { fd = openSync(trava, 'wx'); break; } catch (e) {
      if (e.code !== 'EEXIST' && e.code !== 'EPERM') throw e;
      if (!esperar) return false;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15 + Math.floor(Math.random() * 20));
    }
  }
  try { return fn(); } finally { try { closeSync(fd); } catch { /* já fechou */ } apagar(); }
}

/** URL do pedido HTTP, ou null quando o alvo é inválido ("//", "\\"): new URL lançaria e derrubaria o servidor. */
export function urlDoPedido(req, porta) {
  try { return new URL(req.url, `http://127.0.0.1:${porta}`); } catch { return null; }
}

export function gravarTexto(arq, txt) {
  mkdirSync(dirname(arq), { recursive: true });
  writeFileSync(arq, txt, 'utf8');
}

export function anexarJsonl(arq, obj) {
  mkdirSync(dirname(arq), { recursive: true });
  appendFileSync(arq, JSON.stringify({ t: agora(), ...obj }) + '\n', 'utf8');
}

export function lerJsonl(arq) {
  if (!existsSync(arq)) return [];
  return readFileSync(arq, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}

/** Normaliza caminho para comparação (Windows: case-insensitive, barras unificadas). */
export function norm(p) {
  let r = resolve(String(p).replace(/^\/([a-zA-Z])\//, '$1:/'));
  if (process.platform === 'win32') r = r.toLowerCase();
  return r;
}

/** `filho` está dentro de `pai` (ou é o próprio)? */
export function dentro(filho, pai) {
  const rel = relative(norm(pai), norm(filho));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel) && !rel.startsWith(`..${sep}`));
}

export function slugValido(s) {
  return /^[a-z0-9][a-z0-9-]{0,40}$/.test(s || '');
}

export function saida(obj, code = 0) {
  process.stdout.write(JSON.stringify(obj) + '\n');
  process.exitCode = code;
}
