import { spawn } from 'node:child_process';
import { cpus, loadavg } from 'node:os';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { alertarRepo } from './alertas.mjs';
import { sondarSaude } from './ambiente.mjs';
import { evento, lerTeam } from './pipeline.mjs';
import { portaDaDemanda } from './porta-app.mjs';
import { gravarJson } from './util.mjs';
import { travaOcupada } from './verify-trava.mjs';

const INFRA_PADRAO = { max_retomadas: 3, esperas_min: [2, 5, 15], sentinela_s: 10 };
const RODA_SUITE = ['build', 'aceite', 'reproduzir'];
const pipelineDe = (repo, slug) => join(repo, 'specs', slug, 'pipeline.json');
const gravarPipeline = (repo, slug, p) => gravarJson(pipelineDe(repo, slug), p);

function configInfra(team) {
  return { ...INFRA_PADRAO, ...(team.infra || {}), esperas_min: Array.isArray(team.infra?.esperas_min) ? team.infra.esperas_min : INFRA_PADRAO.esperas_min };
}

export async function saudeDe(repo, slug, { buscar = fetch } = {}) {
  const team = lerTeam(repo);
  if (!team.run) return { ok: false, erro: 'team.json sem run' };
  const port = portaDaDemanda(repo, slug) || team.run.port || 8765;
  const url = (team.run.health || `http://127.0.0.1:${port}/`).replaceAll('{port}', String(port));
  const r = await sondarSaude(url, { buscar });
  return { ok: r.ok, status: r.status, url, ...(r.erro ? { erro: r.erro } : {}) };
}

/**
 * A máquina está ocupada com verify: trava de verify viva (outra suíte rodando) ou carga de CPU acima de `carga_max` por
 * núcleo (padrão 1; loadavg, que no Windows é sempre 0). Repetir assim mede a carga, não o ambiente: espera sem contar.
 */
export function maquinaOcupada(team) {
  if (team.verify?.trava !== false && travaOcupada()) return 'trava de verify ocupada';
  const max = Number(team.infra?.carga_max) || 1;
  const carga = loadavg()[0] / Math.max(1, cpus().length);
  return carga > max ? `carga ${carga.toFixed(2)} por núcleo` : null;
}

function slugsInfra(repo) {
  const dir = join(repo, 'specs');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((slug) => existsSync(pipelineDe(repo, slug)));
}

function destacar(repo, slug) {
  const hub = fileURLToPath(new URL('../agy-hub.mjs', import.meta.url));
  const filho = spawn(process.execPath, [hub, 'stage', slug, '--repo', repo], { cwd: repo, detached: true, stdio: 'ignore', windowsHide: true });
  filho.unref();
}

export async function retomarInfra(repo, slug, opts = {}) {
  const agora = opts.agora ?? Date.now();
  const team = lerTeam(repo);
  const cfg = configInfra(team);
  const alvo = slug ? [slug] : slugsInfra(repo);
  const retomadas = [];
  const esperando = [];
  const esgotadas = [];
  for (const atual of alvo) {
    const arquivo = pipelineDe(repo, atual);
    if (!existsSync(arquivo)) continue;
    let p;
    try { p = JSON.parse(readFileSync(arquivo, 'utf8')); } catch { continue; }
    if (p.estado !== 'aguardando_infra' || !p.infra) continue;
    if (Date.parse(p.infra.proxima) > agora) {
      esperando.push({ slug: atual, proxima: p.infra.proxima });
      continue;
    }
    // Falha de ambiente repete o estágio, com o teto de retomadas. O app só existe durante o e2e (o hub o sobe e o mata): sondar o health
    // dele nos outros estágios nunca passava, em projeto com ou sem app, e a demanda esperava até bloquear. Estágio que roda suíte espera
    // a máquina livre, sem contar: com a trava de verify ocupada ou a carga alta ele falharia pelo mesmo motivo.
    if (p.infra.tipo === 'ambiente' && RODA_SUITE.includes(p.infra.estagio)) {
      const ocupada = (opts.ocupada || maquinaOcupada)(team);
      if (ocupada) {
        p.infra.proxima = new Date(agora + cfg.esperas_min[0] * 60000).toISOString();
        p.infra.espera = ocupada;
        p.atualizado = new Date(agora).toISOString();
        gravarPipeline(repo, atual, p);
        esperando.push({ slug: atual, proxima: p.infra.proxima, motivo: ocupada });
        continue;
      }
    }
    delete p.infra.espera; // a máquina desocupou: o motivo da espera anterior não vale mais
    const tentativas = (Number(p.infra.tentativas) || 0) + 1;
    p.infra.tentativas = tentativas;
    if (tentativas > cfg.max_retomadas) {
      p.estado = 'bloqueado';
      p.motivo = `infra esgotada: ${p.infra.motivo || 'falha de infraestrutura'}`;
      p.atualizado = new Date(agora).toISOString();
      gravarPipeline(repo, atual, p);
      evento(repo, { slug: atual, tipo: 'estado', estado: 'bloqueado', motivo: p.motivo, infra: true });
      await alertarRepo(repo, 'infra_esgotada', p.motivo, atual);
      esgotadas.push(atual);
      continue;
    }
    p.estado = 'rodando';
    delete p.motivo;
    p.atualizado = new Date(agora).toISOString();
    gravarPipeline(repo, atual, p);
    evento(repo, { slug: atual, tipo: 'retomado_infra', estagio: p.estagio, tentativas: p.infra.tentativas });
    retomadas.push(atual);
    if (opts.stage) await opts.stage(repo, atual);
    else destacar(repo, atual);
  }
  return { ok: true, retomadas, esperando, esgotadas };
}
