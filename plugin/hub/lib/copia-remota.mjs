// `agy-hub guardar`: cópia de segurança, no GitHub do dono, do que ainda está em andamento.
// O orquestrador não roda `git push` (politica-orq.mjs). Este é o único jeito de ele enviar algo antes da entrega, e só cabe aqui:
//   - destino: o `origin`, conferido pelo gh como do dono (conferirRemoto) e privado, e só branches `copia/...`;
//   - nunca força nem apaga: parte refeita do zero vai para `copia/<parte>-<commit>`, e a cópia antiga fica;
//   - `feat/<parte>` não é usada de propósito: a entrega envia essa branch sem forçar, e uma cópia velha nela a travaria.
import { execFileSync } from 'node:child_process';
import { conferirRemoto, ehPrivado, repoDoRemoto } from './entrega.mjs';
import { demandas } from './ausente.mjs';
import { traduzirErroGit } from './erros-git.mjs';
import { git } from './git.mjs';
import { mascarar } from './mascarar.mjs';
import { evento } from './pipeline.mjs';
import { slugValido } from './util.mjs';

const TEMPO_DA_REDE_MS = 90000;
/** git que fala com o servidor: sem pergunta de senha no terminal e com teto de tempo. */
const gitRede = (repo, args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, timeout: TEMPO_DA_REDE_MS, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).trim();
const motivoDoErro = (e) => {
  if (e.code === 'ETIMEDOUT') return `o GitHub não respondeu em ${TEMPO_DA_REDE_MS / 1000} s`;
  const texto = String(e.stderr || e.message).trim();
  return traduzirErroGit(texto) || mascarar(texto).replace(/\s*\r?\n\s*/g, ' · ').slice(0, 400);
};

// Chave que ninguém publica nem em rascunho (regex estendida do git). Só formato inconfundível: chave pública de app e texto de teste passam.
const CHAVE_SECRETA = '-----BEGIN [A-Z ]*PRIVATE KEY-----|(sk|rk)_live_[A-Za-z0-9]{16}|sk-(ant|proj)-[A-Za-z0-9_-]{20}|gh[pousr]_[A-Za-z0-9]{30}|github_pat_[A-Za-z0-9_]{30}|AKIA[A-Z0-9]{16}|sb_secret_[A-Za-z0-9_-]{16}';
/** Arquivos com chave secreta em algum commit de `sha` que o GitHub ainda não tem, mesmo que apagada depois; null se não deu para conferir. */
function arquivosComChave(repo, sha) {
  // -m: o que entrou só na junção; --text: arquivo que o git (ou o .gitattributes do projeto) trata como binário.
  const out = git(repo, ['log', '-m', '--root', '--text', '--no-textconv', '--no-ext-diff', '-G', CHAVE_SECRETA, '--format=', '--name-only', sha, '--not', '--remotes=origin', '--'], { permitirFalha: true });
  return out === null ? null : [...new Set(out.split(/\r?\n/).filter(Boolean))];
}

const commitDe = (repo, ref) => git(repo, ['rev-parse', '--verify', '-q', `${ref}^{commit}`], { permitirFalha: true });
const temNovidade = (repo, desde, sha) => git(repo, ['rev-list', '-n', '1', `${desde}..${sha}`], { permitirFalha: true }) !== '';

/** O que guardar: { parte, sha }. Demanda em andamento com commit próprio e, no pedido geral, a base com commit que o GitHub não tem. */
function partesEmAndamento(repo, team, slug) {
  const partes = [];
  for (const d of demandas(repo)) {
    if (d.entrega || (slug && d.slug !== slug) || !slugValido(d.slug) || d.branch !== `feat/${d.slug}`) continue;
    const sha = commitDe(repo, `refs/heads/${d.branch}`); const desde = commitDe(repo, `refs/heads/${d.base}`);
    if (sha && (!desde || temNovidade(repo, desde, sha))) partes.push({ parte: d.slug, sha });
  }
  if (slug) return partes;
  const base = team?.pr_base || 'main';
  const sha = commitDe(repo, `refs/heads/${base}`); const publicado = commitDe(repo, `refs/remotes/origin/${base}`);
  if (sha && publicado && temNovidade(repo, publicado, sha)) partes.push({ parte: base, sha });
  return partes;
}

/** Endereço para onde o git enviaria é outro repositório (pushurl, pushInsteadOf) ou mais de um? */
function envioDesviado(repo, conferido) {
  const enderecos = (git(repo, ['remote', 'get-url', '--push', '--all', 'origin'], { permitirFalha: true }) || '').split(/\r?\n/).filter(Boolean);
  return enderecos.length !== 1 || repoDoRemoto(enderecos[0])?.toLowerCase() !== conferido.toLowerCase();
}

/** Nome da cópia: a que está lá e é anterior a este commit; sem nenhuma assim, `copia/<parte>` ou, se já ocupado, um nome novo. */
function nomeDaCopia(repo, parte, sha, noGithub) {
  const nome = `copia/${parte}`; const daParte = new RegExp(`^${nome}(?:-[0-9a-f]{8})?$`);
  const anterior = [...noGithub].find(([b, la]) => daParte.test(b) && (la === sha || git(repo, ['merge-base', '--is-ancestor', la, sha], { permitirFalha: true }) !== null));
  return anterior ? anterior[0] : noGithub.has(nome) ? `${nome}-${sha.slice(0, 8)}` : nome;
}

/**
 * Guarda no GitHub do dono o que está em andamento (`slug`: só essa demanda).
 * @returns {{ ok: boolean, repo?: string, guardadas?: object[], iguais?: string[], falhas?: object[], erro?: string }}
 */
export function guardarCopia(repo, team = null, { slug = null } = {}) {
  const barrado = (erro) => ({ ok: false, erro: `nada foi enviado: ${mascarar(erro)}` });
  // Sem o team: `entrega.remoto_permitido` libera repositório de terceiros, e o orquestrador consegue escrever essa chave.
  const remoto = conferirRemoto(repo);
  if (!remoto.ok) return barrado(remoto.motivo.split('; para liberar')[0]);
  if (envioDesviado(repo, remoto.repo)) return barrado(`o endereço de envio do origin não é só ${remoto.repo} (git remote get-url --push --all origin)`);
  const privado = ehPrivado(repo, remoto.repo);
  if (privado === null) return barrado(`não consegui conferir se ${remoto.repo} é privado`);
  if (!privado) return barrado(`${remoto.repo} é público, e trabalho sem revisão ficaria à vista de todos: quem envia é o dono`);
  const partes = partesEmAndamento(repo, team, slug);
  if (slug && !partes.length) return barrado(`"${slug}" não é demanda em andamento com commit para guardar`);
  const r = { ok: true, repo: remoto.repo, guardadas: [], iguais: [], falhas: [] };
  if (!partes.length) return r;
  let noGithub;
  try { noGithub = new Map(gitRede(repo, ['ls-remote', '--heads', 'origin', 'refs/heads/copia/*']).split(/\r?\n/).filter(Boolean).map((l) => l.split('\t')).map(([sha, ref]) => [ref.replace('refs/heads/', ''), sha])); } catch (e) { return barrado(motivoDoErro(e)); }
  for (const { parte, sha } of partes) {
    const branch = nomeDaCopia(repo, parte, sha, noGithub);
    if (noGithub.get(branch) === sha) { r.iguais.push(parte); continue; }
    const comChave = arquivosComChave(repo, sha);
    if (comChave === null) { r.falhas.push({ parte, motivo: 'não consegui conferir se há chave secreta nos commits' }); continue; }
    if (comChave.length) { r.falhas.push({ parte, motivo: `há chave secreta nos commits (${comChave.slice(0, 5).join(', ')}): avise o dono` }); continue; }
    try { gitRede(repo, ['push', '-q', 'origin', `${sha}:refs/heads/${branch}`]); r.guardadas.push({ parte, branch, commit: sha }); } catch (e) { r.falhas.push({ parte, motivo: motivoDoErro(e) }); }
  }
  r.ok = !r.falhas.length;
  if (r.guardadas.length || r.falhas.length) evento(repo, { tipo: 'copia_no_github', repo: r.repo, guardadas: r.guardadas, falhas: r.falhas });
  return r;
}
