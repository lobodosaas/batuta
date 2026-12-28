// E1: trava de verify por máquina. Suítes de demandas diferentes não disputam CPU (36 falhas de timeout de 5 s em testes
// alheios com 3 suítes juntas). Síncrono de propósito: rodarVerify é síncrono.
import { closeSync, linkSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export const ESPERA_PADRAO_S = 900;
export const arqTrava = (dir) => join(dir || process.env.AGY_SDLC_VERIFY_TRAVA_DIR || tmpdir(), 'agy-sdlc-verify.lock');
const dormir = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const lerBruto = (arq) => { try { return readFileSync(arq, 'utf8'); } catch { return null; } };

// O teto vale o maior entre o de quem espera e o que o dono gravou (teto_s): um verify de 1800 s não vira "trava presa"
// para quem tem timeout de 600 s.
const tetoDe = (t, tetoMs) => Math.max(tetoMs, Number(t.teto_s) > 0 ? Number(t.teto_s) * 1000 : 0);

/** Texto de uma trava (ou da que estava sendo gravada) que vale: pid vivo e mais nova que o teto. */
function viveTexto(txt, mtimeMs, tetoMs) {
  let t; try { t = JSON.parse(txt); } catch { return Date.now() - mtimeMs < 5000; }
  return Number.isInteger(t.pid) && vivo(t.pid) && Date.now() - Number(t.inicio || 0) < tetoDe(t, tetoMs);
}

/** Trava de outro processo que ainda vale: pid vivo e mais nova que o teto. */
function viva(arq, tetoMs) {
  const txt = lerBruto(arq);
  if (txt === null) return false;
  return viveTexto(txt, statSync(arq, { throwIfNoEntry: false })?.mtimeMs || 0, tetoMs);
}

/** Há um verify rodando nesta máquina agora (trava viva). A repetição por falha de ambiente espera por ela. */
export const travaOcupada = (dir) => viva(arqTrava(dir), (660 + 60) * 1000);

/**
 * Espera máxima por dono da trava, em ms. Sem `esperaMaxS` declarado (team.verify.espera_s), cobre o verify mais longo
 * (timeout + 60 s): ninguém roda junto de um verify pesado só porque ele passou de 900 s.
 */
export function esperaMaxMs(opts = {}) {
  if (Number.isFinite(Number(opts.esperaMaxS)) && opts.esperaMaxS !== null && opts.esperaMaxS !== '') return Number(opts.esperaMaxS) * 1000;
  const teto = opts.tetoS ? Number(opts.tetoS) + 60 : 0;
  return Math.max(ESPERA_PADRAO_S, teto) * 1000;
}

/**
 * Tira a trava velha sem corrida: renomeia para um nome só nosso (só um dos que esperam consegue) e confere o que
 * pegou. Se pegou uma trava nova que outro acabou de criar (a velha já tinha sido tirada), devolve-a ao lugar.
 */
function tirarVelha(arq, tetoMs) {
  const meu = `${arq}.velha.${process.pid}.${Math.random().toString(36).slice(2)}`;
  try { renameSync(arq, meu); } catch { return; } // outro já tirou
  try {
    const txt = lerBruto(meu);
    const mtime = statSync(meu, { throwIfNoEntry: false })?.mtimeMs || 0;
    if (txt !== null && viveTexto(txt, mtime, tetoMs)) { try { linkSync(meu, arq); } catch { /* alguém já criou outra: a nossa fica descartada */ } }
  } finally { try { unlinkSync(meu); } catch { /* já saiu */ } }
}

/**
 * Roda `fn` com a trava. opts: { dir, esperaMaxS, tetoS, log(texto), desligada }. Devolve { valor, esperouMs, semTrava? }.
 * Esperou o mesmo dono mais que a espera máxima (esperaMaxMs): roda mesmo assim (semTrava: 'espera'); a espera vai para `log`.
 */
export function comTravaDeVerify(fn, opts = {}) {
  if (opts.desligada || process.env.AGY_SDLC_VERIFY_COM_TRAVA === '1') return { valor: fn(), esperouMs: 0, semTrava: 'desligada' };
  const e = abrirEspera(opts);
  while (tentarPegar(e) === 'esperar') dormir(250);
  const f = fecharEspera(e, opts);
  try { return { valor: fn(), esperouMs: f.esperouMs, ...(e.semTrava ? { semTrava: e.semTrava } : {}) }; } finally { f.soltar(); }
}

/**
 * Igual à comTravaDeVerify, sem prender o event loop: espera a trava com setTimeout e fn é assíncrona. Quem tem batida
 * (o estágio do enxame) segue batendo durante a espera e durante o verify.
 */
export async function comTravaDeVerifyAsync(fn, opts = {}) {
  if (opts.desligada || process.env.AGY_SDLC_VERIFY_COM_TRAVA === '1') return { valor: await fn(), esperouMs: 0, semTrava: 'desligada' };
  const e = abrirEspera(opts);
  while (tentarPegar(e) === 'esperar') await new Promise((r) => setTimeout(r, 250));
  const f = fecharEspera(e, opts);
  try { return { valor: await fn(), esperouMs: f.esperouMs, ...(e.semTrava ? { semTrava: e.semTrava } : {}) }; } finally { f.soltar(); }
}

function abrirEspera(opts) {
  const arq = arqTrava(opts.dir);
  const ini = Date.now();
  const tetoS = (Number(opts.tetoS) || 660) + 60;
  // dono/desde: a espera conta por dono da trava (fila de verifies pesados: cada um espera a vez, um por vez).
  const e = { arq, opts, ini, tetoMs: tetoS * 1000, maxMs: esperaMaxMs(opts), meu: JSON.stringify({ pid: process.pid, inicio: ini, teto_s: tetoS }), tenho: false, semTrava: null, avisou: false, dono: null, desde: ini };
  try { mkdirSync(dirname(arq), { recursive: true }); } catch { /* sem pasta: roda sem trava */ }
  return e;
}

/** Uma tentativa de pegar a trava: 'pegou', 'seguir' (roda sem ela) ou 'esperar'. */
function tentarPegar(e) {
  for (;;) {
    try { const fd = openSync(e.arq, 'wx'); writeFileSync(fd, e.meu); closeSync(fd); e.tenho = true; return 'pegou'; } catch (err) {
      if (err.code !== 'EEXIST') { e.semTrava = `erro: ${err.code || err.message}`; return 'seguir'; }
    }
    if (!viva(e.arq, e.tetoMs)) { tirarVelha(e.arq, e.tetoMs); continue; }
    const dono = lerBruto(e.arq);
    if (dono !== e.dono) { e.dono = dono; e.desde = Date.now(); }
    if (Date.now() - e.desde >= e.maxMs) { e.semTrava = 'espera'; return 'seguir'; }
    if (!e.avisou) { e.avisou = true; e.opts.log?.(`verify: outra suíte está rodando nesta máquina; esperando a trava (até ${Math.round(e.maxMs / 1000)} s por dono)`); }
    return 'esperar';
  }
}

/** Fim da espera: registra o tempo e devolve { esperouMs, soltar }. */
function fecharEspera(e, opts) {
  const esperouMs = Date.now() - e.ini;
  if (esperouMs > 1000 || e.semTrava) opts.log?.(`verify: esperou ${Math.round(esperouMs / 1000)} s pela trava${e.semTrava ? ` e rodou sem ela (${e.semTrava})` : ''}`);
  const soltar = () => { if (e.tenho) { try { if (lerBruto(e.arq) === e.meu) unlinkSync(e.arq); } catch { /* já saiu */ } } };
  return { esperouMs, soltar };
}
