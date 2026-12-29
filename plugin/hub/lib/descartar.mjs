// `descartar <slug>` (F12): o dono joga fora o run de uma demanda e volta ao ponto antes do `init`.
// Fica: intent/<slug>.md, docs/planos/<slug>/, specs/<slug>/orientacao.md e specs/<slug>/fases/ (entrada do plano de enxame).
// Sai do caminho, sem apagar: o resto de specs/<slug>/ (pipeline, runs, stories, SPEC, tarefas, sessões, checklist) vai para
// .agy-sdlc/descartados/<slug>-<data>/, e as pastas das fases do enxame (specs/<slug>--<fase>/) para fases/ dentro dela.
// Apaga: worktrees, branches da demanda (feat/<slug>, feat/<slug>--dev-N e as das fases), a marca do hash do plano
// e as marcas de preparo dos worktrees.
import { cpSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { git } from './git.mjs';
import { gravarJson, lerJson } from './util.mjs';
import { evento, lerPipeline } from './pipeline.mjs';
import { fasesDe } from './enxame.mjs';
import { encerrarDemanda } from './processos.mjs';
import { limparWorktrees, raizWorktrees } from './worktrees.mjs';
import { fecharSessoes } from './freios.mjs';
import { lerTrava } from './ausente.mjs';

const MANTIDOS = new Set(['orientacao.md', 'fases']);

const dataDe = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');

/** rename; se o Windows segurar a pasta (EPERM/EBUSY), copia e apaga. */
function mover(origem, destino) {
  try { renameSync(origem, destino); } catch { cpSync(origem, destino, { recursive: true }); rmSync(origem, { recursive: true, force: true }); }
}

/** Branches da demanda: a dela, as dos devs e as mesmas para cada fase do enxame. */
function branchesDe(repo, slug, fases) {
  const nomes = [slug, ...fases.map((f) => f.slug)];
  const lista = [];
  for (const n of nomes) {
    const re = new RegExp(`^feat/${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(--dev-\\d+)?$`);
    const todas = (git(repo, ['for-each-ref', '--format=%(refname:short)', 'refs/heads/'], { permitirFalha: true }) || '').split('\n').filter(Boolean);
    lista.push(...todas.filter((b) => re.test(b)));
  }
  return [...new Set(lista)];
}

/**
 * Descarta o run. Recusa se a demanda já foi entregue. Síncrono: quem chama (o comando do hub) fecha antes as TUIs do Estúdio.
 * @returns {{ destino: string, branches: string[], worktrees: string[], movidos: string[], avisos: object[] }}
 */
export function descartarDemanda(repo, slug, team, { motivo = '', agora = new Date() } = {}) {
  const p = lerPipeline(repo, slug);
  if (p.entrega) throw new Error(`"${slug}" já foi entregue (${p.entrega.via || 'merge'}): não dá para descartar`);
  const fases = fasesDe(repo, slug);
  const avisos = [];
  const pastaSpec = join(repo, 'specs', slug);

  // 1. Processos: o estágio vivo (hub) e tudo que roda nos worktrees da demanda e das fases.
  const trava = lerTrava(join(pastaSpec, '.lock'));
  try { unlinkSync(join(pastaSpec, '.lock')); } catch { /* sem trava */ }
  let fim = encerrarDemanda(trava?.vivo && !trava.outroEspaco ? trava.pid : null, join(raizWorktrees(repo, team), slug));
  avisos.push(...fim.avisos);
  for (const f of fases) { fim = encerrarDemanda(null, join(raizWorktrees(repo, team), f.slug)); avisos.push(...fim.avisos); }
  for (const s of [slug, ...fases.map((f) => f.slug)]) fecharSessoes(repo, s);

  // 2. Worktrees (com os links do preparo desfeitos) e as marcas de preparo.
  const worktrees = limparWorktrees(repo, slug, team).removidos.map((n) => `${slug}/${n}`);
  for (const f of fases) worktrees.push(...limparWorktrees(repo, f.slug, team).removidos.map((n) => `${f.slug}/${n}`));
  const reg = join(repo, '.agy-sdlc', 'preparados.json');
  const feitos = lerJson(reg, {});
  const prefixos = [slug, ...fases.map((f) => f.slug)].map((s) => resolve(join(raizWorktrees(repo, team), s)).toLowerCase());
  let mudouReg = false;
  for (const k of Object.keys(feitos)) if (prefixos.some((pre) => k === pre || k.startsWith(`${pre}\\`) || k.startsWith(`${pre}/`))) { delete feitos[k]; mudouReg = true; }
  if (mudouReg) gravarJson(reg, feitos);

  // 3. Branches (agora livres dos worktrees).
  const branches = [];
  for (const b of branchesDe(repo, slug, fases)) {
    if (git(repo, ['branch', '-D', b], { permitirFalha: true }) !== null) branches.push(b);
    else avisos.push({ branch: b, motivo: 'não consegui apagar (é a branch atual do repositório ou está em uso por outro worktree)' });
  }

  // 4. Estado da demanda para .agy-sdlc/descartados/<slug>-<data>/ (nada é apagado).
  const raizDesc = join(repo, '.agy-sdlc', 'descartados');
  mkdirSync(raizDesc, { recursive: true });
  let destino = join(raizDesc, `${slug}-${dataDe(agora)}`);
  for (let n = 2; existsSync(destino); n++) destino = join(raizDesc, `${slug}-${dataDe(agora)}-${n}`);
  mkdirSync(destino, { recursive: true });
  const movidos = [];
  for (const nome of existsSync(pastaSpec) ? readdirSync(pastaSpec) : []) {
    if (MANTIDOS.has(nome)) continue;
    mover(join(pastaSpec, nome), join(destino, nome));
    movidos.push(nome);
  }
  for (const f of fases) {
    const pasta = join(repo, 'specs', f.slug);
    if (!existsSync(pasta)) continue;
    mkdirSync(join(destino, 'fases'), { recursive: true });
    mover(pasta, join(destino, 'fases', f.slug));
    movidos.push(`${f.slug}/`);
  }

  // 5. Marca do hash do plano: o plano volta a poder ser regerado (`plano gerar`) e iniciado de novo.
  const arqHash = join(repo, '.agy-sdlc', 'plano-hash.json');
  const hashes = lerJson(arqHash, {});
  if (hashes && Object.prototype.hasOwnProperty.call(hashes, slug)) { delete hashes[slug]; gravarJson(arqHash, hashes); }

  evento(repo, { slug, tipo: 'descartado', motivo: String(motivo || ''), estagio: p.estagio, estado: p.estado, destino: destino.replace(/\\/g, '/'), branches, worktrees, ...(avisos.length ? { avisos: avisos.slice(0, 20) } : {}) });
  return { destino, branches, worktrees, movidos, avisos };
}
