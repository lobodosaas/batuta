// A base local acompanha a do GitHub: depois da entrega por PR e antes de abrir demanda nova. Parada para trás, a demanda seguinte nascia
// de código velho, sem ninguém saber. Visto no app-no-navegador: a orientação do orquestrador estava solta na pasta e também veio na PR.
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { git } from './git.mjs';
import { HISTORICO, unirHistorico } from './historico-docs.mjs';
import { ehPlanejamentoDaDemanda } from './planejamento-base.mjs';

const DO_HUB = 'agy-sdlc@local';
const cru = (wt, args) => execFileSync('git', ['--literal-pathspecs', ...args], { cwd: wt, maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
const nomes = (buf) => buf.toString('utf8').split('\0').filter(Boolean);
/** Arquivo comum na outra ponta? Link que viesse na PR levaria a escrita do hub para fora do projeto. */
const ehComum = (wt, ref, f) => { try { return /^100(644|755) /.test(cru(wt, ['ls-tree', ref, '--', f]).toString('utf8')); } catch { return false; } };
const em = (wt, ref, f) => { try { return cru(wt, ['show', `${ref}:${f}`]); } catch { return null; } };
/** Planejamento de alguma demanda (intent, SPEC, tarefas, stories, orientação)? */
const ehPlanejamento = (f) => { const m = /^intent\/(.+)\.md$/.exec(f) || /^specs\/([^/]+)\//.exec(f); return !!m && ehPlanejamentoDaDemanda(m[1], f); };

/** Junta as duas pontas de um documento de histórico, sem perder linha de nenhuma. */
function unir(local, antes, depois) {
  const dir = mkdtempSync(join(tmpdir(), 'agy-uniao-'));
  try {
    const [l, a, d] = ['local', 'antes', 'depois'].map((n) => join(dir, n));
    writeFileSync(l, local); writeFileSync(a, antes ?? ''); writeFileSync(d, depois);
    return execFileSync('git', ['merge-file', '-p', '--union', l, a, d], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** Pasta em que a base está aberta, ou null. */
function pastaDaBase(repo, base) {
  const linhas = (git(repo, ['worktree', 'list', '--porcelain']) || '').split(/\r?\n/);
  const i = linhas.indexOf(`branch refs/heads/${base}`);
  return i < 0 ? null : linhas.slice(0, i).reverse().find((l) => l.startsWith('worktree '))?.slice(9) || null;
}

/**
 * Traz `origin/<base>` para a base local. Do que está solto ou editado na pasta, só mexe no que o hub e o orquestrador escrevem e a PR também
 * traz: cópia igual sai do caminho, planejamento mais novo fica como está, histórico junta os dois lados. Arquivo do dono que seria
 * sobrescrito, ou commit dele que o GitHub não tem, deixa tudo como estava, com o motivo.
 * @returns {{ base_local: 'atualizada' } | { base_local: 'nao_atualizada', aviso_base: string }}
 */
export function atualizarBaseLocal(repo, base) {
  const aviso = (motivo) => ({ base_local: 'nao_atualizada', aviso_base: String(motivo).trim().slice(0, 400) });
  const alvo = `origin/${base}`;
  try {
    git(repo, ['fetch', '-q', 'origin', base]);
    const wt = pastaDaBase(repo, base);
    if (!wt) { git(repo, ['fetch', '-q', 'origin', `${base}:${base}`]); return { base_local: 'atualizada' }; }
    if (git(wt, ['merge-base', '--is-ancestor', alvo, 'HEAD'], { permitirFalha: true }) !== null) return { base_local: 'atualizada' };
    // Outra demanda aberta deixa o planejamento dela na base local: aí as duas pontas andaram, e só um merge junta. Com commit do dono, não.
    const soLocais = (git(wt, ['log', '--format=%ae', `${alvo}..HEAD`]) || '').split(/\r?\n/).filter(Boolean);
    if (soLocais.some((e) => e !== DO_HUB)) return aviso(`a ${base} local tem commit seu que não está no GitHub: junte à mão`);
    unirHistorico(repo);
    const vem = new Set(nomes(cru(wt, ['diff', '--name-only', '--no-renames', '-z', `HEAD...${alvo}`])));
    const naPasta = nomes(cru(wt, ['status', '--porcelain=v1', '-z', '-uall', '--no-renames', '--ignore-submodules=all'])).map((l) => ({ f: l.slice(3), solto: l.startsWith('??') }));
    const guardados = [];
    for (const { f, solto } of naPasta) {
      if (!vem.has(f) || !(ehPlanejamento(f) || HISTORICO.includes(f))) continue;
      const abs = join(wt, f); const depois = em(wt, alvo, f);
      if (depois === null || !ehComum(wt, alvo, f) || !existsSync(abs) || !lstatSync(abs).isFile()) continue; // apagado de um dos lados: quem decide é o git
      const local = readFileSync(abs);
      guardados.push({ f, abs, solto, local, fica: local.equals(depois) ? null : HISTORICO.includes(f) ? unir(local, em(wt, 'HEAD', f), depois) : local });
    }
    // Arquivo novo e troca de nome: não segue link que tenha aparecido no caminho.
    const gravar = (abs, conteudo) => { const novo = `${abs}.${process.pid}.agy`; mkdirSync(dirname(abs), { recursive: true }); writeFileSync(novo, conteudo, { flag: 'wx' }); renameSync(novo, abs); };
    const devolver = () => { for (const g of guardados) gravar(g.abs, g.local); };
    try {
      for (const g of guardados) if (g.solto) rmSync(g.abs); else git(wt, ['checkout', '-q', 'HEAD', '--', g.f]);
      git(wt, ['-c', 'user.name=agy-sdlc', '-c', `user.email=${DO_HUB}`, 'merge', '-q', ...(soLocais.length ? ['--no-ff', '-m', `merge ${alvo} na base local (agy-sdlc)`] : ['--ff-only']), alvo]);
    } catch (e) {
      git(wt, ['merge', '--abort'], { permitirFalha: true });
      devolver();
      return aviso(e.stderr || e.message);
    }
    for (const g of guardados) if (g.fica) gravar(g.abs, g.fica);
    return { base_local: 'atualizada' };
  } catch (e) { return aviso(e.stderr || e.message || 'falha ao atualizar a base local'); }
}
