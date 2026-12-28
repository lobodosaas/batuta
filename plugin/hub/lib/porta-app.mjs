// Porta do app no e2e. Todas as demandas usavam a mesma (`run.port`): com ela ocupada, o app da demanda não subia, a conferência de saúde
// era respondida por quem estava lá, e o tester abria o app errado ou um que sumia no meio. Visto na demanda painel do projeto de teste.
import { mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { portaLivre } from './navegador.mjs';
import { lerJson } from './util.mjs';

const PORTAS = 100;
// Fora do projeto: dois projetos com a mesma porta padrão também não podem se cruzar.
const pasta = () => join(process.env.AGY_SDLC_HOME || join(homedir(), '.agy-sdlc'), 'portas-app');
const arquivo = (porta) => join(pasta(), `${porta}.json`);
const ler = (arq) => { try { return lerJson(arq, null); } catch { return null; } };
const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
/** Vale enquanto o processo do hub que reservou existe; sem pid legível, só nos primeiros segundos (ainda sendo gravada). */
const vale = (arq) => { const r = ler(arq); if (Number.isInteger(r?.pid)) return vivo(r.pid); try { return Date.now() - statSync(arq).mtimeMs < 5000; } catch { return false; } };
const apagar = (arq) => { try { unlinkSync(arq); } catch { /* já saiu */ } };

/** Reserva exclusiva entre processos: criar o arquivo só funciona para um. */
function reservar(porta, dono) {
  const arq = arquivo(porta);
  for (let i = 0; i < 2; i++) {
    try { writeFileSync(arq, JSON.stringify(dono), { flag: 'wx' }); return true; } catch (e) { if (e.code !== 'EEXIST') throw e; }
    if (vale(arq)) return false;
    apagar(arq);
  }
  return false;
}

/**
 * Porta só desta demanda, reservada até `soltar()`: a do team.json ou a próxima livre. Comando ou health sem `{port}` não muda de porta:
 * espera ela vagar e, se não vagar, lança.
 * @returns {Promise<{ porta: number, soltar: () => void }>}
 */
export async function reservarPortaDoApp(repo, slug, run, { esperaMs = 30000 } = {}) {
  const inicio = run.port || 8765;
  const movel = run.cmd.includes('{port}') && (!run.health || run.health.includes('{port}'));
  const fim = Date.now() + esperaMs;
  mkdirSync(pasta(), { recursive: true });
  for (;;) {
    for (let porta = inicio; porta < inicio + (movel ? PORTAS : 1); porta++) {
      if (!reservar(porta, { pid: process.pid, repo, slug })) continue;
      if (await portaLivre(porta, 1).then(() => true, () => false)) return { porta, soltar: () => { if (ler(arquivo(porta))?.pid === process.pid) apagar(arquivo(porta)); } };
      apagar(arquivo(porta));
    }
    if (movel) throw new Error(`EADDRINUSE: nenhuma porta livre para o app entre ${inicio} e ${inicio + PORTAS - 1}`);
    if (Date.now() >= fim) throw new Error(`EADDRINUSE: a porta ${inicio} do app está ocupada por outro programa. Encerre-o, ou use {port} em run.cmd e run.health do team.json para o hub escolher uma livre`);
    await new Promise((r) => setTimeout(r, 1000));
  }
}

/** Porta em que o app desta demanda está agora, ou null. */
export function portaDaDemanda(repo, slug) {
  let nomes = [];
  try { nomes = readdirSync(pasta()); } catch { return null; }
  for (const n of nomes) { const r = ler(join(pasta(), n)); if (r?.repo === repo && r.slug === slug && vivo(r.pid)) return Number.parseInt(n, 10); }
  return null;
}
