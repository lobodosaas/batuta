// Retomar uma demanda bloqueada ou esgotada: a mesma regra para o `agy-hub retomar <slug>` (orquestrador e dono no
// terminal) e para o botão Retomar da caixa de entrada no Estúdio (só o dono).
import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { lerTrava } from './ausente.mjs';
import { fecharSessoes } from './freios.mjs';
import { arqPipeline, evento, lerPipeline } from './pipeline.mjs';
import { agora, lerJson } from './util.mjs';
import { exigirDono } from './dono-sessao.mjs';
import { foraDaBranch, git, head } from './git.mjs';
import { raizWorktrees } from './worktrees.mjs';
import { fasesDe } from './enxame.mjs';
import { limparNegacoes } from './negacoes.mjs';
import { gravarRevisao, lerRevisao } from './rodadas.mjs';
import { desviarAoDono, limparDesvio } from './dono-do-gap.mjs';
import { aceiteDaMae } from './aceite-da-mae.mjs';

const erro = (codigo, msg, extra = {}) => Object.assign(new Error(msg), { codigo, ...extra });

// Depois da revisão o commit está conferido (commit_revisado/commit_aprovado): juntar a base aqui faria a entrega devolver a
// demanda ao review. Nesses estágios quem junta a base é o `entregar` (atualizarComBase), que também roda o verify.
const POS_REVISAO = new Set(['e2e', 'document', 'aprovar', 'fim']);

/**
 * Merge de `ref` na branch de `wt`, como o `integrar`. Recusa (conflito ou arquivo solto no caminho): aborta, a pasta volta
 * ao commit de antes, e devolve os arquivos. { ok: true } | { ok: false, conflitos }.
 */
function juntar(wt, ref, mensagem) {
  let recusa = null;
  try { execFileSync('git', ['-c', 'user.name=agy-sdlc', '-c', 'user.email=agy-sdlc@local', 'merge', '--no-ff', '--no-edit', '-q', '-m', mensagem, ref], { cwd: wt, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); } catch (e) { recusa = String(e.stderr || e.message); }
  if (recusa === null) return { ok: true };
  const conflitos = (git(wt, ['diff', '--name-only', '--diff-filter=U'], { permitirFalha: true }) || '').split(/\r?\n/).filter(Boolean);
  if (!conflitos.length) conflitos.push(...recusa.split(/\r?\n/).filter((l) => /^\t/.test(l)).map((l) => `${l.trim()} (mudança não commitada no caminho)`));
  if (!conflitos.length) conflitos.push(`o git recusou o merge: ${recusa.trim().split(/\r?\n/)[0].slice(0, 200)}`);
  git(wt, ['merge', '--abort'], { permitirFalha: true });
  return { ok: false, conflitos };
}

/** Integração pronta para receber merge: existe, está na branch dela e sem merge parado no meio. */
function integracaoPronta(wt, branch) {
  return existsSync(wt) && !foraDaBranch(wt, branch) && git(wt, ['rev-parse', '-q', '--verify', 'MERGE_HEAD'], { permitirFalha: true }) === null;
}

const contem = (wt, commit) => git(wt, ['merge-base', '--is-ancestor', commit, 'HEAD'], { permitirFalha: true }) !== null;

/**
 * A base de entrega andou depois que a demanda começou (outra demanda entrou, um teste instável foi corrigido nela): junta a
 * ponta da base local na integração antes de o estágio rodar de novo; senão o verify repete no commit antigo e bloqueia igual.
 * O cache do verify é por commit (verify_ok.commit): o merge muda o HEAD e o verify roda de novo.
 * Mãe de enxame: as fases ainda não integradas absorvem a mãe atualizada (conflito numa fase fica para o gerente, na
 * integração dela, como em integrarNaMae). Devolve { base, de, para } | null (nada a fazer) | { base, conflitos }.
 */
function absorverBase(repo, p) {
  if (POS_REVISAO.has(p.estagio)) return null;
  const base = p.base || lerJson(join(repo, '.agy-sdlc', 'team.json'), {}).pr_base;
  const raiz = raizWorktrees(repo);
  const wt = join(raiz, p.slug, 'integracao');
  if (!base || !p.branch || !integracaoPronta(wt, p.branch)) return null;
  const ponta = git(repo, ['rev-parse', '--verify', '-q', `refs/heads/${base}^{commit}`], { permitirFalha: true });
  if (!ponta || contem(wt, ponta)) return null;
  const de = head(wt);
  const m = juntar(wt, ponta, `merge ${base} na integração (retomar)`);
  if (!m.ok) return { base, conflitos: m.conflitos };
  const para = head(wt);
  evento(repo, { slug: p.slug, tipo: 'base_absorvida', base, de, para });
  if (p.adw === 'enxame') for (const f of fasesDe(repo, p.slug)) absorverNaFase(repo, raiz, p, f, para);
  return { base, de, para };
}

/** A fase em curso parte da mãe atualizada. Conflito: aborta e registra; integrarNaMae junta de novo com o gerente. */
function absorverNaFase(repo, raiz, mae, f, pontaMae) {
  const wt = join(raiz, f.slug, 'integracao');
  if (f.integrada_em || !f.branch || !integracaoPronta(wt, f.branch) || contem(wt, pontaMae)) return;
  const de = head(wt);
  const m = juntar(wt, pontaMae, `merge ${mae.branch} em ${f.branch} (retomar)`);
  if (m.ok) evento(repo, { slug: f.slug, tipo: 'base_absorvida', base: mae.branch, de, para: head(wt) });
  else evento(repo, { slug: f.slug, tipo: 'base_conflito', base: mae.branch, conflitos: m.conflitos.slice(0, 20) });
}

/**
 * Bloqueada (ou esgotada com `maisTentativas`) volta a andar. Devolve { slug, estado, estagio }.
 * Erro com `codigo`: 'estado' (não está parada), 'tentativas' (esgotada sem mais tentativas) ou 'teto' (teto de
 * rodadas de revisão sem `dono`: só o dono libera, pela caixa do Estúdio ou por "retomar <slug> --dono" no terminal dele) ou
 * 'conflito_base' (a base andou e não junta na integração: continua parada, com os arquivos no motivo e em `conflitos`).
 * Antes de voltar a andar, a integração absorve a base que andou (absorverBase); `base_absorvida` no retorno quando juntou.
 */
export function retomarDemanda(repo, slug, { maisTentativas = 0, motivo = '', dono = false, auto = false } = {}) {
  if (dono) exigirDono('liberar o teto de rodadas de revisão (retomar --dono)');
  const p = lerPipeline(repo, slug);
  if (!['bloqueado', 'esgotado'].includes(p.estado)) throw erro('estado', `"${slug}" está ${p.estado}, não precisa retomar`);
  const tetoDe = p.revisao_teto?.config ? 'falhas de configuração' : 'rodadas de revisão';
  if (p.revisao_teto && auto) throw erro('teto', `"${slug}" parou no teto de ${tetoDe}: a retomada automática não libera (é do dono)`);
  if (p.revisao_teto && !dono) throw erro('teto', `"${slug}" parou no teto de ${tetoDe}: liberar é do dono (caixa de entrada do Estúdio → Retomar, ou "retomar ${slug} --dono" no terminal dele)`);
  if (p.estado === 'esgotado' && !maisTentativas) throw erro('tentativas', 'demanda esgotada: passe --mais-tentativas N para liberar mais tentativas');
  const anterior = p.estado;
  if (anterior === 'esgotado') { p.estagio = 'build'; p.tentativa_build++; }
  // Teto de rodadas de revisão: o OK do dono libera mais uma rodada; os devs corrigem a checklist aberta antes.
  // Teto de falhas de configuração (W4c): o dono corrigiu a config; zera o contador e a demanda repete o estágio, sem mexer nas tentativas do dev.
  if (p.revisao_teto?.config) { p.falhas_config = 0; delete p.gaps_config; delete p.revisao_teto; }
  if (p.revisao_teto) {
    p.rodadas_extra = (p.rodadas_extra || 0) + 1;
    p.estagio = 'build'; p.tentativa_build++; p.tentativa_extra = (p.tentativa_extra || 0) + 1;
    delete p.revisao_teto;
  }
  // Entrega bloqueada (conflito ou verify com a base): os estágios já passaram, só falta entregar de novo.
  p.estado = p.estagio === 'fim' ? 'concluido' : p.estagio === 'aprovar' ? 'aguardando_aprovacao' : 'rodando';
  if (maisTentativas) p.tentativa_extra = (p.tentativa_extra || 0) + Number(maisTentativas);
  // O que ficou para corrigir pode não ser do dev (arquitetura, teste de aceite): vai a quem escreve o arquivo.
  if (p.estado === 'rodando' && p.estagio === 'build') aceiteDaMae(repo, p);
  if (p.estado === 'rodando' && p.estagio === 'build') desviarAoDono(p, lerJson(join(repo, '.agy-sdlc', 'team.json'), {}).qualidade?.pasta || null);
  if (auto) { p.retomadas_auto = (p.retomadas_auto || 0) + 1; delete p.infra; } // E1: a retomada automática do laço tem teto por demanda
  // Com a trava viva há processo do hub na integração (stage, entrega, verify): não mexe nela agora.
  const vivo = !!lerTrava(join(repo, 'specs', slug, '.lock'))?.vivo;
  const absorvida = vivo ? null : absorverBase(repo, p);
  if (absorvida?.conflitos) {
    const parada = lerPipeline(repo, slug); // a retomada não vale: nada do que mudou acima é gravado
    const lista = absorvida.conflitos.slice(0, 10).join(', ') + (absorvida.conflitos.length > 10 ? ` e mais ${absorvida.conflitos.length - 10}` : '');
    parada.motivo = `retomar: conflito ao juntar ${absorvida.base} atualizada na integração (${lista}); merge desfeito. Resolva o conflito na branch ${p.branch} (merge de ${absorvida.base}) e retome`;
    parada.atualizado = agora();
    writeFileSync(arqPipeline(repo, slug), JSON.stringify(parada, null, 2) + '\n');
    evento(repo, { slug, tipo: 'estado', estado: parada.estado, motivo: parada.motivo });
    throw erro('conflito_base', parada.motivo, { conflitos: absorvida.conflitos });
  }
  p.ultimos_gaps = null;
  delete p.motivo;
  p.atualizado = agora();
  writeFileSync(arqPipeline(repo, slug), JSON.stringify(p, null, 2) + '\n');
  if (!vivo) fecharSessoes(repo, slug); // órfãs não contam horas
  limparNegacoes(repo, slug); // W3: retomar fecha a pendência de negação repetida e zera a contagem
  evento(repo, { slug, tipo: 'retomado', de: anterior, estagio: p.estagio, motivo: motivo || '', ...(auto ? { auto: true, retomadas_auto: p.retomadas_auto } : {}) });
  return { slug, estado: p.estado, estagio: p.estagio, ...(absorvida ? { base_absorvida: absorvida } : {}) };
}

/**
 * F17: `retomar <slug> --refazer-revisao`, só o dono. A revisão reprovou por defeito do hub (não do código) e a demanda ficou
 * em `build` com os gaps dela pendentes. Em vez de mandar os gaps aos devs, descarta os gaps daquela revisão (evento
 * `gaps_descartados`, com o motivo) e devolve a demanda ao `review`, sem gastar tentativa de build.
 * Só vale logo depois da reprovação (nenhum estágio andou desde ela) e com o commit da integração igual ao que foi revisado.
 * Erro com `codigo`: 'estado', 'ocupada' (há processo do hub na demanda) ou 'commit' (a integração mudou desde a revisão).
 */
export function refazerRevisao(repo, slug, { motivo = '' } = {}) {
  exigirDono('`retomar --refazer-revisao` (descartar os gaps da revisão e repeti-la)');
  const p = lerPipeline(repo, slug);
  const r = p.revisao_reprovada;
  if (!['build', 'arquitetura', 'aceite'].includes(p.estagio) || p.estado !== 'rodando' || !r) throw erro('estado', `"${slug}" não está em build logo depois de uma reprovação de review (estágio ${p.estagio}, ${p.estado}): só esta situação aceita --refazer-revisao`);
  if (lerTrava(join(repo, 'specs', slug, '.lock'))?.vivo) throw erro('ocupada', `"${slug}" tem um processo do hub rodando agora: espere ou use "parar"`);
  const wt = join(raizWorktrees(repo), slug, 'integracao');
  const agoraHead = existsSync(wt) ? head(wt) : null;
  if (!agoraHead || agoraHead !== r.commit) throw erro('commit', `o commit da integração mudou desde a revisão (revisado ${String(r.commit).slice(0, 10)}, agora ${agoraHead ? agoraHead.slice(0, 10) : 'sem integração'}): os gaps valem, deixe os devs corrigirem`);
  const descartados = (p.gaps_pendentes || []).filter((g) => g.origem === 'review');
  // A tentativa de build que a reprovação gastou volta.
  p.tentativa_build = r.tentativa_build;
  if (r.tentativa_extra) p.tentativa_extra = r.tentativa_extra; else delete p.tentativa_extra;
  if (r.revisao_ao_dev) p.revisao_ao_dev = true; else delete p.revisao_ao_dev;
  p.ultimos_gaps = r.ultimos_gaps ?? null;
  // A checklist volta ao que era antes daquela rodada; a próxima revisão é completa (sem delta), conferindo o que já estava aberto.
  const rev = lerRevisao(repo, slug);
  if (rev.rodada > 0) {
    rev.checklist = rev.checklist.filter((k) => k.rodada_aberta !== rev.rodada).map((k) => (k.rodada_fechada === rev.rodada ? { ...k, estado: 'aberto', rodada_fechada: null } : k));
    rev.rodada -= 1; rev.commit_revisado = null; rev.rubrica = null;
    gravarRevisao(repo, slug, rev);
  }
  descartados.push(...(p.gaps_arquitetura || []), ...(p.gaps_aceite || []), ...(p.volta_dono?.aceite || []));
  p.gaps_pendentes = (p.gaps_pendentes || []).filter((g) => g.origem !== 'review');
  limparDesvio(p);
  p.estagio = 'review'; p.estado = 'rodando';
  delete p.revisao_reprovada; delete p.motivo;
  p.atualizado = agora();
  writeFileSync(arqPipeline(repo, slug), JSON.stringify(p, null, 2) + '\n');
  evento(repo, { slug, tipo: 'gaps_descartados', estagio: 'review', motivo: motivo || '', commit: r.commit, run: r.run, n: descartados.length, gaps: descartados.slice(0, 20).map((g) => ({ dono: g.dono, descricao: String(g.descricao || '').slice(0, 300) })) });
  evento(repo, { slug, tipo: 'retomado', de: 'build', estagio: 'review', motivo: motivo || '', refazer_revisao: true });
  return { slug, estado: p.estado, estagio: p.estagio, gaps_descartados: descartados.length, tentativa_build: p.tentativa_build };
}
