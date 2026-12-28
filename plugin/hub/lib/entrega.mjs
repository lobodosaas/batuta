// Entrega de uma demanda concluída: confere os gates e faz o merge da branch feat/<slug> na base.
// Com remote no GitHub (origin + gh): push, PR e merge da PR. Sem remote: merge local --no-ff.
// Quem pode disparar: o dono (--confirmado, depois de dizer sim no chat) ou o modo ausente com merge liberado.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ehSpecAprovada, foraDeDocs, git, head } from './git.mjs';
import { PROTEGIDAS, soDoDono } from './autonomia.mjs';
import { raizWorktrees } from './worktrees.mjs';
import { exigirDono } from './dono-sessao.mjs';
import { mascarar } from './mascarar.mjs';
import { arqRubrica } from './rodadas.mjs';
import { traduzirErroGit } from './erros-git.mjs';
import { timeDoPainel } from './config-origem.mjs';
import { evento } from './pipeline.mjs';
import { commitarDecisoes, unirHistorico } from './historico-docs.mjs';
import { ehPlanejamentoDaDemanda } from './planejamento-base.mjs';

export const SEM_REVISAO = 'há commit novo depois da revisão';
/** A falha é de código que ninguém revisou? (a demanda volta ao review em vez de ficar presa) */
export const faltaRevisar = (falha) => falha.startsWith(SEM_REVISAO);

/** Última revisão aprovada depois do último build. */
const revisaoValida = (p) => p.historico.slice(p.historico.map((h) => h.estagio).lastIndexOf('build') + 1).filter((h) => h.estagio === 'review' && h.resultado === 'pass').pop();

/** Ponta da branch da demanda, ou null. */
export const pontaDe = (repo, p) => git(repo, ['rev-parse', '--verify', '-q', `refs/heads/${p.branch}^{commit}`], { permitirFalha: true });

/**
 * Commits que o gate confere. Depois da revisão, só o pipeline avança a branch: document e cronograma (docs/ e só), e,
 * na entrega, a base atualizada (commit_entrega, gravado pelo hub depois do verify).
 * Demanda de versão anterior, sem commit_revisado ou sem commit_aprovado: confere só o que existe.
 */
export function commitsDaBranch(repo, p) {
  const ponta = pontaDe(repo, p);
  const revisado = revisaoValida(p)?.commit_revisado || null;
  const aprovado = p.commit_aprovado || null;
  const permitidaSpec = ehSpecAprovada(repo, p.slug);
  const fora = ponta && revisado ? foraDeDocs(repo, revisado, aprovado || ponta).filter((arquivo) => !permitidaSpec(arquivo)) : [];
  return { ponta, fora };
}

export const TOCA_PROTEGIDO = 'toca área protegida: só o dono entrega';

/**
 * Gates: tudo o que precisa ser verdade antes do merge. Devolve a lista do que falhou (vazia = pode).
 * `protegidos`: arquivos protegidos que a demanda toca (freios.mjs; null = não deu para conferir, barra); `pausa`: pausa do hub
 * em vigor; `parada`: parada geral (dreno, imediata ou parado). Os três só o dono passa.
 */
export function gates(p, { base, ausente, confirmado, plano = false, team = null, commits = null, protegidos = [], pausa = null, parada = null }) {
  if (confirmado) exigirDono('entregar com --confirmado');
  const falhas = [];
  if (p.estado !== 'concluido') falhas.push(`demanda não está concluída (estado: ${p.estado})`);
  if (p.entrega) falhas.push(`já entregue em ${p.entrega.quando} (${p.entrega.via})`);
  const passou = (e) => p.historico.some((h) => h.estagio === e && h.resultado === 'pass');
  // Na mãe do enxame o build das fases é o estágio `enxame`; o `build` dela só roda na volta de uma reprovação.
  for (const e of p.estagios) if (!passou(e) && !(e === 'build' && p.adw === 'enxame' && passou('enxame'))) falhas.push(`estágio ${e} sem aprovação no histórico`);
  // Depois do último build, toda revisão tem de ter passado de novo (nada mudou depois de revisado).
  if (p.estagios.includes('review') && !revisaoValida(p)) falhas.push('não há revisão aprovada depois do último build');
  // A ponta da branch tem de ser o commit revisado e aprovado.
  if (commits && !commits.ponta) falhas.push(`a branch ${p.branch} não existe`);
  else if (commits && p.commit_aprovado && ![p.commit_aprovado, p.commit_entrega].includes(commits.ponta)) falhas.push(`${SEM_REVISAO}: a ponta de ${p.branch} não é o commit aprovado`);
  else if (commits?.fora.length) falhas.push(`${SEM_REVISAO}: mudou além de texto e imagem em docs/ (${commits.fora.slice(0, 5).join(', ')})`);
  if (!confirmado && !ausente?.merge && !plano) {
    const s = p.slug || '<slug>';
    falhas.push(`sem autorização: SPEC não aprovada. A entrega passa sem o dono quando specs/${s}/SPEC.md tem a linha "Status: approved" no cabeçalho, ou quando docs/planos/${s}/plano.html tem todas as fases com data-status="approved" e o hash registrado pelo hub (init, marca ou "plano gerar") intacto, e a autonomia do time não é manual. Saídas: o dono entrega com --confirmado; ou corrija a marca que falta (sem editar o plano.html à mão) e rode entregar de novo; ou ligue o modo ausente com merge`);
  }
  if (soDoDono(team, base) && !(confirmado || ausente?.permitir_main)) falhas.push(`a base é ${base}: merge automático não vai para main/master sem o dono liberar (autonomia --modo escura --permitir-main, no terminal dele)`);
  if (protegidos === null && !confirmado) falhas.push(`${TOCA_PROTEGIDO}: não consegui conferir as áreas protegidas (git falhou ao comparar ${p.branch} com ${base})`);
  if (protegidos?.length && !confirmado) falhas.push(`${TOCA_PROTEGIDO} (${protegidos.slice(0, 8).join(', ')}${protegidos.length > 8 ? ` e mais ${protegidos.length - 8}` : ''})`);
  if (parada && !confirmado) falhas.push(`parada geral (${parada.modo}): só o dono entrega (--confirmado) ou retoma (agy-hub retomar)`);
  if (pausa && !confirmado) falhas.push(`hub pausado: ${pausa.motivo}; só o dono entrega (--confirmado) ou retoma (agy-hub retomar)`);
  return falhas;
}

// AGY_SDLC_GH_BIN troca o binário (testes).
const gh = (args, cwd) => { const [cmd, ...pre] = (process.env.AGY_SDLC_GH_BIN || 'gh').split('|'); return execFileSync(cmd, [...pre, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).trim(); };
function temGh() { try { gh(['--version']); return true; } catch { return false; } }

/** "dono/repo" do remoto no GitHub (https, ssh ou scp), ou null. */
export function repoDoRemoto(url) {
  const m = /github\.com[:/\\]+([^/\\:\s]+)[/\\]([^/\\\s]+?)(?:\.git)?[/\\]?$/i.exec(String(url || '').trim());
  return m ? `${m[1]}/${m[2]}` : null;
}
const PERMISSOES_DE_ESCRITA = ['ADMIN', 'MAINTAIN', 'WRITE'];

/**
 * F39: antes de qualquer push ou PR, o remoto precisa ser do usuário autenticado no gh (ou de uma organização em que ele
 * escreve) e ele precisa ter permissão de escrita. Clone de projeto de terceiros nunca recebe push nem PR. Sem fork.
 * `team.entrega.remoto_permitido` ("dono/repo") é o aceite explícito do dono para um remoto que não é dele (a permissão
 * de escrita continua exigida). Não deu para conferir: não é permitido.
 * @returns {{ ok: boolean, repo?: string, motivo?: string }}
 */
export function conferirRemoto(repo, team = null) {
  const remoto = git(repo, ['remote', 'get-url', 'origin'], { permitirFalha: true });
  const slug = repoDoRemoto(remoto);
  if (!slug) return { ok: false, motivo: `não reconheci dono/repo no origin (${String(remoto).slice(0, 120)})` };
  let login; let info;
  try {
    login = gh(['api', 'user', '--jq', '.login'], repo);
    info = JSON.parse(gh(['repo', 'view', slug, '--json', 'owner,viewerPermission'], repo));
  } catch (e) { return { ok: false, repo: slug, motivo: `não consegui conferir o dono do remoto ${slug} pelo gh (${String(e.stderr || e.message).trim().split(/\r?\n/)[0].slice(0, 160)})` }; }
  const dono = String(info?.owner?.login || '');
  const perm = String(info?.viewerPermission || '').toUpperCase();
  if (!PERMISSOES_DE_ESCRITA.includes(perm)) return { ok: false, repo: slug, motivo: `o remoto ${slug} não é seu: sua permissão lá é ${perm || 'desconhecida'}` };
  const aceito = String(team?.entrega?.remoto_permitido || '').toLowerCase() === slug.toLowerCase();
  const organizacao = String(info?.owner?.type || info?.owner?.__typename || '').toLowerCase() === 'organization';
  if (dono.toLowerCase() !== String(login).trim().toLowerCase() && !organizacao && !aceito) return { ok: false, repo: slug, motivo: `o remoto ${slug} é de ${dono}, e o usuário autenticado no gh é ${String(login).trim()}; para liberar, grave "entrega": { "remoto_permitido": "${slug}" } no team.json` };
  return { ok: true, repo: slug };
}
const dormir = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Corpo da PR da entrega: a demanda, os estágios e, se existir, a rubrica da revisão (critérios, checklist, sugestões). */
export function corpoDaPr(repo, p) {
  const base = `Demanda ${p.slug} entregue pelo agy-sdlc.\n\nEstágios aprovados: ${p.estagios.join(' → ')}.\nAprovação do orquestrador: specs/${p.slug}/aprovacao.md.`;
  let rubrica = '';
  try { if (existsSync(arqRubrica(repo, p.slug))) rubrica = mascarar(readFileSync(arqRubrica(repo, p.slug), 'utf8')).slice(0, 50000).trim(); } catch { /* sem rubrica legível */ }
  return rubrica ? `${base}\n\n${rubrica}\n` : base;
}

/**
 * Abre a PR da entrega. O corpo (com a rubrica, texto de agente) vai por --body-file num arquivo temporário, apagado
 * depois: nada dele passa pela linha de comando. Devolve { url, number }.
 */
export function abrirPr(repo, p, base, remotoRepo = null) {
  const dir = mkdtempSync(join(tmpdir(), 'agy-pr-'));
  try {
    const arq = join(dir, 'corpo.md');
    writeFileSync(arq, corpoDaPr(repo, p), 'utf8');
    const url = gh(['pr', 'create', ...(remotoRepo ? ['--repo', remotoRepo] : []), '--base', base, '--head', p.branch, '--title', `feat(${p.slug}): entrega do agy-sdlc`, '--body-file', arq], repo);
    return { url, number: Number(url.split('/').pop()) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** Arquivos que a entrega leva para a base (base...sha), lidos antes do merge; null se o git não responder. */
export function arquivosDaEntrega(repo, base, sha) {
  const out = git(repo, ['diff', '--name-only', '--no-renames', `${base}...${sha}`], { permitirFalha: true });
  return out === null ? null : out.split(/\r?\n/).map((l) => l.trim().replace(/\\/g, '/')).filter(Boolean);
}

/** F39: aviso do adopt quando o origin no GitHub não é do usuário (ou não dá para conferir); null se é dele, sem gh ou sem GitHub. */
export function avisoDeOrigem(repo, team = null) {
  const remoto = git(repo, ['remote', 'get-url', 'origin'], { permitirFalha: true });
  if (!remoto || !/github\.com/i.test(remoto) || !temGh()) return null;
  const r = conferirRemoto(repo, team);
  return r.ok ? null : `origin de terceiros ou não conferido: ${r.motivo}. A entrega fica no merge local, sem push nem PR; para entregar no GitHub use um remoto seu ou grave "entrega": { "remoto_permitido": "<dono/repo>" } no team.json`;
}

/** Faz o merge do commit `sha` (o conferido pelos gates). Devolve { via, pr?, commit }. Lança erro com motivo claro se não der. */
export function mergear(repo, p, base, sha, team = null, { confirmado = false } = {}) {
  const remoto = git(repo, ['remote', 'get-url', 'origin'], { permitirFalha: true });
  let avisoRemoto = null;
  let permitido = null;
  const noGithub = !!remoto && /github\.com/i.test(remoto);
  if (noGithub && temGh()) permitido = conferirRemoto(repo, team);
  // Sem o dono, main só recebe por PR: gh fora do ar ou remoto recusado não vira merge direto na cópia local.
  if (noGithub && !permitido?.ok && !confirmado && PROTEGIDAS.includes(base)) throw new Error(`a base ${base} só recebe por PR, e a PR não dá para abrir: ${permitido?.motivo || 'o gh não está instalado'}`);
  if (permitido) {
    if (!permitido.ok) {
      avisoRemoto = `entrega local, sem push nem PR: ${permitido.motivo}`;
      try { evento(repo, { slug: p.slug, tipo: 'remoto_nao_permitido', motivo: permitido.motivo, remoto: permitido.repo || null }); } catch { /* sem registro */ }
    }
  }
  if (permitido?.ok) {
    try {
      if (!gh(['pr', 'merge', '--help'], repo).includes('--match-head-commit')) throw new Error('o gh instalado não tem "pr merge --match-head-commit": atualize o gh; sem isso a PR poderia levar um commit que ninguém conferiu');
      git(repo, ['push', '-q', 'origin', `${sha}:refs/heads/${p.branch}`]);
      let pr = null;
      try { pr = JSON.parse(gh(['pr', 'view', p.branch, '--json', 'number,url,state,baseRefName'], repo)); } catch { pr = null; }
      if (pr?.state === 'OPEN' && pr.baseRefName !== base) throw new Error(`a PR aberta ${pr.url} vai para ${pr.baseRefName}, e a entrega é em ${base}: feche-a ou troque a base dela`);
      if (!pr || pr.state !== 'OPEN') pr = abrirPr(repo, p, base, permitido.repo);
      // O GitHub leva alguns segundos para mostrar o push: espera a cabeça certa, e nunca junta outra.
      let estado;
      for (let i = 0; i < 4; i++) {
        estado = JSON.parse(gh(['pr', 'view', String(pr.number), '--json', 'mergeable,headRefOid'], repo));
        if (estado.headRefOid === sha) break;
        if (i < 3) dormir(1500);
      }
      if (estado.headRefOid !== sha) throw new Error(`a cabeça da PR ${pr.url} (${String(estado.headRefOid).slice(0, 8)}) não é o commit conferido (${sha.slice(0, 8)}): não faço o merge`);
      if (estado.mergeable === 'CONFLICTING') throw new Error(`a PR ${pr.url} tem conflito com ${base}: precisa de correção antes do merge`);
      gh(['pr', 'merge', String(pr.number), '--merge', '--match-head-commit', sha], repo);
      const atualizacao = atualizarBaseLocal(repo, base);
      return { via: 'github', pr: pr.url, commit: null, ...atualizacao };
    } catch (e) {
      const traduzido = traduzirErroGit(e.stderr || e.message);
      if (traduzido) throw new Error(traduzido);
      throw e;
    }
  }

  // Sem GitHub: merge local. Se a base está aberta em algum worktree, faz lá (precisa estar limpo);
  // senão usa um worktree temporário e remove no fim.
  const linhas = (git(repo, ['worktree', 'list', '--porcelain']) || '').split(/\r?\n/);
  let onde = null;
  for (let i = 0; i < linhas.length; i++) if (linhas[i] === `branch refs/heads/${base}`) onde = linhas.slice(0, i).reverse().find((l) => l.startsWith('worktree '))?.slice(9);
  let temporario = null;
  if (!onde) {
    temporario = join(raizWorktrees(repo), `_entrega-${p.slug}`);
    if (existsSync(temporario)) { git(repo, ['worktree', 'remove', '--force', temporario], { permitirFalha: true }); rmSync(temporario, { recursive: true, force: true }); }
    git(repo, ['worktree', 'add', '-q', temporario, base]);
    onde = temporario;
  } else {
    // Planejamento editado na base não é "sujeira": o baseLimpa o ignora e o hub só o move (aplicar) depois de a base passar por
    // ele, para a recusa por outro arquivo sujo não deixar o planejamento do orquestrador mexido.
    unirHistorico(repo);
    const decisoes = commitarDecisoes(onde, base, team);
    if (decisoes) evento(repo, { slug: p.slug, tipo: 'decisoes_na_base', base, commit: decisoes });
    const plan = soltosDoPlanejamento(repo, onde, base, p.slug, sha);
    baseLimpa(repo, onde, base, p.slug, plan.tratados);
    sha = plan.aplicar().sha;
  }
  try {
    const r = git(onde, ['-c', 'user.name=agy-sdlc', '-c', 'user.email=agy-sdlc@local', 'merge', '--no-ff', '-q', '-m', `merge ${p.branch} (${p.slug}, agy-sdlc)`, sha], { permitirFalha: true });
    if (r === null) { git(onde, ['merge', '--abort'], { permitirFalha: true }); throw new Error(`conflito ao juntar ${p.branch} em ${base}`); }
    return { via: 'local', pr: null, commit: git(onde, ['rev-parse', 'HEAD']), ...(avisoRemoto ? { aviso_remoto: avisoRemoto } : {}) };
  } finally {
    if (temporario) git(repo, ['worktree', 'remove', '--force', temporario], { permitirFalha: true });
  }
}

/**
 * F40: o planejamento da demanda (SPEC, orientacao.md, tarefas) nasce não rastreado na base e a branch leva a cópia; o merge
 * recusa ("untracked working tree files would be overwritten"). O orquestrador também edita esses arquivos na base no meio da
 * demanda (tarefa que ficou curta, orientação nova). Tratamento por arquivo (só planejamento desta demanda, nunca código):
 *  - igual ao da branch (cópia solta ou edição que a branch já tem): o hub descarta a cópia da base; evento
 *    `planejamento_solto_removido`;
 *  - diferente: é o planejamento mais novo do orquestrador e não pode se perder. O hub monta um commit de planejamento em cima
 *    do commit conferido (o da branch NÃO se move: o gate do commit revisado, o cache do verify e a pasta da integração
 *    seguem como estão), tira a cópia da base e o merge leva esse commit; evento `planejamento_base_commitado`.
 * Arquivo sujo fora do planejamento segue recusando (baseLimpa). Devolve { tratados, aplicar }: `tratados` são os arquivos
 * rastreados sujos que o baseLimpa deve ignorar; `aplicar()` faz o commit, limpa a base e devolve { sha, removidos, commitados }:
 * `sha` é o que o merge deve juntar (o conferido, ou o commit de planejamento em cima dele).
 */
export function soltosDoPlanejamento(repo, onde, base, slug, sha) {
  const lista = (args) => (git(onde, args) || '').split(/\r?\n/).map((f) => f.trim()).filter((f) => f && ehPlanejamentoDaDemanda(slug, f));
  const soltos = lista(['ls-files', '--others', '--exclude-standard']);
  const editados = sujosRastreados(onde).filter((f) => ehPlanejamentoDaDemanda(slug, f));
  const removidos = []; const novos = [];
  const daBranch = (f) => { try { return execFileSync('git', ['show', `${sha}:${f}`], { cwd: onde, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, maxBuffer: 64 * 1024 * 1024 }); } catch { return null; } };
  for (const f of [...soltos.map((x) => ({ f: x, rastreado: false })), ...editados.map((x) => ({ f: x, rastreado: true }))]) {
    const ramo = daBranch(f.f);
    if (ramo === null) continue; // fora da branch: não atrapalha o merge (e arquivo rastreado sujo fica para o baseLimpa dizer)
    let atual; try { atual = readFileSync(join(onde, f.f)); } catch { continue; } // apagado na base: deixa para o baseLimpa
    (atual.equals(ramo) ? removidos : novos).push({ ...f, conteudo: atual });
  }
  const aplicar = () => {
    let novoSha = sha;
    if (novos.length) {
      novoSha = commitDePlanejamento(onde, sha, novos, slug); // antes de tocar em qualquer arquivo: se falhar, nada foi apagado
      evento(repo, { slug, tipo: 'planejamento_base_commitado', base, arquivos: novos.map((x) => x.f), commit: novoSha });
    }
    for (const x of [...removidos, ...novos]) {
      if (x.rastreado) git(onde, ['checkout', 'HEAD', '--', x.f]); else rmSync(join(onde, x.f), { force: true });
    }
    if (removidos.length) evento(repo, { slug, tipo: 'planejamento_solto_removido', base, arquivos: removidos.map((x) => x.f) });
    return { sha: novoSha, removidos: removidos.map((x) => x.f), commitados: novos.map((x) => x.f) };
  };
  return { tratados: new Set([...removidos, ...novos].filter((x) => x.rastreado).map((x) => x.f)), aplicar };
}

/**
 * Commit com os arquivos de planejamento da base em cima de `sha`, sem mexer em branch, índice nem pasta de ninguém: índice
 * temporário (GIT_INDEX_FILE), blobs gravados e git commit-tree. Devolve o hash do commit.
 */
function commitDePlanejamento(onde, sha, arquivos, slug) {
  const dir = mkdtempSync(join(tmpdir(), 'agy-plan-'));
  const env = { ...process.env, GIT_INDEX_FILE: join(dir, 'index') };
  const roda = (args, input) => execFileSync('git', ['-c', 'user.name=agy-sdlc', '-c', 'user.email=agy-sdlc@local', ...args], { cwd: onde, env, input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, maxBuffer: 64 * 1024 * 1024 }).trim();
  try {
    roda(['read-tree', sha]);
    for (const a of arquivos) {
      const modo = /^(\d{6}) /.exec(roda(['ls-tree', sha, '--', a.f]))?.[1] || '100644';
      const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: onde, input: a.conteudo, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }).trim();
      roda(['update-index', '--add', '--cacheinfo', `${modo},${blob},${a.f}`]);
    }
    const arvore = roda(['write-tree']);
    return roda(['commit-tree', arvore, '-p', sha, '-m', `docs(${slug}): planejamento editado na base durante a demanda`]);
  } catch (e) {
    throw new Error(`não consegui guardar o planejamento editado na base (${arquivos.map((a) => a.f).join(', ')}): ${String(e.stderr || e.message).slice(0, 300)}. Nada foi apagado; commite os arquivos à mão e rode entregar de novo`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

export const TEAM ='.agy-sdlc/team.json';
export const MSG_TEAM = 'chore(agy-sdlc): time salvo pelo painel do Estúdio';
/** Arquivos rastreados com mudança (index ou pasta) em `wt`. */
const sujosRastreados = (wt) => nomes(gitCru(wt, ['status', '--porcelain=v1', '-z', '-uno', '--no-renames', '--ignore-submodules=all'])).map((l) => l.slice(3));

/**
 * A base aberta em `onde` precisa estar limpa para o merge local. Única exceção: o team.json que o painel do Estúdio
 * gravou (impressão bate com team-origem.json) e mais nada sujo. O hub commita só esse arquivo, na base, com mensagem
 * fixa e sem co-autor, e registra team_commit. O orquestrador não commita na .agy-sdlc (hook); quem commita é o hub.
 * Fora disso, lança com o que está sujo e, se for o team.json, o comando exato para o dono.
 */
function baseLimpa(repo, onde, base, slug, ignorar = new Set()) {
  const sujos = sujosRastreados(onde).filter((f) => !ignorar.has(f));
  if (!sujos.length) return;
  const doPainel = sujos.includes(TEAM) && timeDoPainel(onde);
  if (sujos.length === 1 && doPainel) {
    try { git(onde, ['-c', 'user.name=agy-sdlc', '-c', 'user.email=agy-sdlc@local', 'commit', '-q', '-m', MSG_TEAM, '--', TEAM]); }
    catch (e) { throw new Error(`a base ${base} está aberta em ${onde} com o ${TEAM} salvo pelo painel sem commit, e o commit do hub falhou (${e.message.slice(0, 300)}): não faço merge por cima`); }
    evento(repo, { slug, tipo: 'team_commit', base, commit: git(onde, ['rev-parse', 'HEAD']), arquivo: TEAM });
    return;
  }
  const lista = sujos.slice(0, 8).join(', ') + (sujos.length > 8 ? ` e mais ${sujos.length - 8}` : '');
  const cmdTeam = `git -C "${onde}" commit -m "${MSG_TEAM}" -- ${TEAM}`;
  const dica = doPainel
    ? `. O ${TEAM} é o do painel, mas há outros arquivos sujos na base: o hub só commita o team.json sozinho. O dono commita ou guarda (git stash) os outros e roda entregar de novo`
    : sujos.includes(TEAM)
      ? `. O ${TEAM} não é o que o painel do Estúdio gravou (mudou à mão ou fora do painel): o dono confere e commita com ${cmdTeam} (ou salva o time de novo pelo painel)${sujos.length > 1 ? ', resolve os outros arquivos' : ''} e roda entregar de novo`
      : '. O dono commita ou guarda (git stash) e roda entregar de novo';
  throw new Error(`a base ${base} está aberta em ${onde} com alterações não commitadas (${lista}): não faço merge por cima${dica}`);
}

/** Atualiza a referência local da base depois do merge remoto, sem interferir em alterações do usuário. */
function atualizarBaseLocal(repo, base) {
  const aviso = (motivo) => ({ base_local: 'nao_atualizada', aviso_base: motivo.slice(0, 240) });
  try {
    git(repo, ['fetch', '-q', 'origin', base]);
    const linhas = (git(repo, ['worktree', 'list', '--porcelain']) || '').split(/\r?\n/);
    let wt = null;
    for (let i = 0; i < linhas.length; i++) if (linhas[i] === `branch refs/heads/${base}`) wt = linhas.slice(0, i).reverse().find((l) => l.startsWith('worktree '))?.slice(9);
    if (wt) {
      // Arquivo solto ou editado que o merge não toca fica como está. Se o merge fosse escrever por cima dele, o git recusa e nada muda.
      git(wt, ['merge', '--ff-only', '-q', `origin/${base}`]);
    } else {
      git(repo, ['fetch', '-q', 'origin', `${base}:${base}`]);
    }
    return { base_local: 'atualizada' };
  } catch (e) { return aviso(String(e.stderr || e.message || 'falha ao atualizar a base local').trim()); }
}

// Saída crua (o patch tem de voltar igual), sem depender da configuração de diff do usuário.
const DIFF_HEAD = ['diff', '--no-renames', '--no-ext-diff', '--no-textconv', '--no-color', '--ignore-submodules=all', '--diff-filter=a'];
const gitCru = (wt, args) => execFileSync('git', ['--literal-pathspecs', ...args], { cwd: wt, maxBuffer: 512 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
const nomes = (buf) => buf.toString('utf8').split('\0').filter(Boolean);
const lerPatch = (wt) => gitCru(wt, [...DIFF_HEAD, '--binary', '--src-prefix=a/', '--dst-prefix=b/', 'HEAD']);

/**
 * Sobra em arquivo rastreado (ex.: lockfile que o preparo regravou) não é da entrega e faria o merge recusar.
 * Guarda primeiro a cópia (patch em `runs`, aplicável com git apply) e registra; só então restaura esses arquivos.
 * Qualquer dúvida lança erro e nada é descartado. Arquivo não rastreado nunca é tocado; o que só está no índice sai do
 * índice e continua no disco.
 * @param {{ runs: string, registrar: (x: { patch: string, arquivos: string[] }) => void } | null} copia
 */
function guardarSobra(wt, copia) {
  const estado = nomes(gitCru(wt, ['status', '--porcelain=v1', '-z', '-uno', '--no-renames', '--ignore-submodules=all']));
  const dobrado = estado.filter((l) => /^(?:[^ ][^ ]|U.|.U)/.test(l)).map((l) => l.slice(3));
  if (dobrado.length) throw new Error(`mudança no índice e outra no disco, o patch não guardaria as duas: ${dobrado.slice(0, 5).join(', ')}`);
  const arquivos = nomes(gitCru(wt, [...DIFF_HEAD, '--name-only', '-z', 'HEAD']));
  const soNoIndice = estado.filter((l) => l.startsWith('A ')).map((l) => l.slice(3));
  if (arquivos.length) {
    if (!copia) throw new Error('sem onde guardar a cópia');
    const patch = lerPatch(wt);
    if (!patch.length) throw new Error(`o patch veio vazio com mudança em ${arquivos.slice(0, 5).join(', ')}`);
    mkdirSync(copia.runs, { recursive: true });
    const arq = join(copia.runs, `sobra-entrega-${new Date().toISOString().replace(/[:.]/g, '-')}.patch`);
    writeFileSync(arq, patch, { flag: 'wx', mode: 0o600 });
    if (!readFileSync(arq).equals(patch)) throw new Error(`a cópia em ${arq} não ficou igual`);
    copia.registrar({ patch: arq, arquivos });
    if (!lerPatch(wt).equals(patch)) throw new Error('os arquivos mudaram enquanto a cópia era feita');
    gitCru(wt, ['checkout', '-q', 'HEAD', '--', ...arquivos]);
  }
  if (soNoIndice.length) gitCru(wt, ['reset', '-q', 'HEAD', '--', ...soNoIndice]);
}

/**
 * Desfaz o merge da base que não foi verificado (a próxima entrega refaz). Arquivo que o verify mexeu e que o merge também
 * mudou faz o reset recusar: vira patch (guardarSobra) e o reset é tentado de novo. Não deu: diz por quê, nada é perdido.
 */
function desfazerMerge(wt, antes, copia) {
  const voltar = () => git(wt, ['reset', '--merge', '-q', antes], { permitirFalha: true }) !== null;
  if (voltar()) return { desfeito: true };
  try { guardarSobra(wt, copia); } catch (e) { return { desfeito: false, motivo: `o merge da base (${head(wt).slice(0, 8)}) não foi desfeito: ${String(e.message).slice(0, 300)}` }; }
  return voltar() ? { desfeito: true } : { desfeito: false, motivo: `o merge da base (${head(wt).slice(0, 8)}) não foi desfeito: o git recusou o reset para ${antes.slice(0, 8)}` };
}

/**
 * Antes do merge: junta a base atualizada na integração e roda o verify de novo. Duas demandas que passaram
 * sozinhas podem quebrar juntas (cupom em item em promoção): só a integração com a base de agora mostra isso.
 * Devolve { status: 'em_dia'|'atualizado'|'conflito'|'falhou'|'timeout'|'sobra', conflitos?, saida?, motivo? }.
 * 'sobra': há mudança não commitada que não deu para guardar; nada foi descartado nem juntado.
 * 'em_dia' traz `reaproveitado: true` quando `reaproveitavel(wt)` diz que a ponta é a que já passou no verify completo.
 * 'atualizado' traz `commit`, o merge que o hub criou (pais: a ponta conferida e a base). 'intruso': a ponta não era a
 * conferida (`esperado`) ou mudou durante o verify.
 */
export function atualizarComBase(wt, base, verificar, copia = null, esperado = null, reaproveitavel = null) {
  const antes = head(wt);
  if (esperado && antes !== esperado) return { status: 'intruso' };
  unirHistorico(wt);
  const temRemote = (git(wt, ['remote'], { permitirFalha: true }) || '').split('\n').includes('origin');
  if (temRemote) git(wt, ['fetch', '-q', 'origin', base], { permitirFalha: true });
  const ref = temRemote && git(wt, ['rev-parse', '--verify', '-q', `origin/${base}`], { permitirFalha: true }) ? `origin/${base}` : base;
  const commitBase = git(wt, ['rev-parse', '--verify', `${ref}^{commit}`]);
  if (git(wt, ['merge-base', '--is-ancestor', commitBase, 'HEAD'], { permitirFalha: true }) !== null) return reaproveitavel?.(wt) ? { status: 'em_dia', reaproveitado: true } : { status: 'em_dia' };
  try { guardarSobra(wt, copia); } catch (e) { return { status: 'sobra', motivo: String(e.stderr || e.message).trim().slice(0, 400) }; }
  let recusa = null;
  try { execFileSync('git', ['-c', 'user.name=agy-sdlc', '-c', 'user.email=agy-sdlc@local', 'merge', '--no-ff', '--no-edit', '-q', '-m', `merge ${base} na demanda (agy-sdlc)`, commitBase], { cwd: wt, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); } catch (e) { recusa = String(e.stderr || e.message); }
  if (recusa !== null) {
    const conflitos = (git(wt, ['diff', '--name-only', '--diff-filter=U'], { permitirFalha: true }) || '').split('\n').filter(Boolean);
    // Sem conflito de conteúdo, o git recusou por arquivo fora do commit (ex.: o que saiu do índice e a base também cria): nomeia.
    if (!conflitos.length) conflitos.push(...recusa.split(/\r?\n/).filter((l) => /^\t/.test(l)).map((l) => `${l.trim()} (fora do commit, e a base também tem)`));
    if (!conflitos.length) conflitos.push(`o git recusou o merge: ${recusa.trim().split(/\r?\n/)[0].slice(0, 200)}`);
    git(wt, ['merge', '--abort'], { permitirFalha: true });
    return { status: 'conflito', conflitos };
  }
  const commit = head(wt); // antes do verify: o que aparecer depois não é deste merge
  const pais = git(wt, ['--no-replace-objects', 'rev-list', '--parents', '-n', '1', commit]);
  const v = verificar(wt);
  if (head(wt) !== commit || pais !== `${commit} ${antes} ${commitBase}`) return { status: 'intruso' };
  if (v.status === 'fail') return { status: 'falhou', saida: v.saida, completa: v.completa, log: v.log };
  if (v.status === 'timeout') return { status: 'timeout', saida: v.saida, ...desfazerMerge(wt, antes, copia) };
  return { status: 'atualizado', commit };
}
