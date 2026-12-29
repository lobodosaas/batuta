// Despertador do orquestrador: em vez de ficar esperando, ele agenda uma nota e encerra o turno; o Estúdio o acorda na
// hora. Arquivo: .agy-sdlc/despertadores.json (estado local). Uso: agy-hub despertar --em +20m|17:15 --nota "..."
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { versionado } from './confiados.mjs';
import { estagioRodando, horaDeRetomar } from './ausente.mjs';
import { gravarJson, lerJson } from './util.mjs';

export const MAX_PENDENTES = 20;
export const MAX_DIAS = 7;
const REL = '.agy-sdlc/despertadores.json';
export const arqDespertadores = (repo) => join(repo, '.agy-sdlc', 'despertadores.json');

/** Projeto adotado antes desta versão não ignora o arquivo: entra em .git/info/exclude, sem mudar nada versionado. */
function ignorar(repo) {
  const git = (...a) => execFileSync('git', a, { cwd: repo, windowsHide: true, encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try { git('check-ignore', '-q', REL); return; } catch { /* não ignorado */ }
  try {
    const arq = resolve(repo, git('rev-parse', '--git-path', 'info/exclude'));
    const atual = existsSync(arq) ? readFileSync(arq, 'utf8') : '';
    mkdirSync(dirname(arq), { recursive: true });
    appendFileSync(arq, `${atual && !atual.endsWith('\n') ? '\n' : ''}${REL}\n`);
  } catch { /* sem git: nada a ignorar */ }
}

function ler(repo) {
  try {
    const l = lerJson(arqDespertadores(repo), []);
    const bons = Array.isArray(l) ? l.filter((d) => d && typeof d.id === 'string' && Number.isFinite(Date.parse(d.em))) : [];
    return bons.length && versionado(repo, REL) ? [] : bons; // versionado veio pelo repositório: não vale nesta máquina
  } catch { return []; }
}

/** Pendentes, o mais próximo primeiro. */
export const listar = (repo) => ler(repo).sort((a, b) => Date.parse(a.em) - Date.parse(b.em));

export function criar(repo, { em, nota }, agora = new Date()) {
  const quando = horaDeRetomar(em, agora);
  if (!quando) throw new Error('--em: use +20m, +2h, 17:15 ou uma data ISO');
  const ms = Date.parse(quando) - agora.getTime();
  if (ms <= 0) throw new Error('--em: a hora já passou');
  if (ms > MAX_DIAS * 86400000) throw new Error(`--em: no máximo ${MAX_DIAS} dias à frente`);
  const texto = String(nota === true ? '' : nota ?? '').replace(/\s+/g, ' ').trim().slice(0, 500);
  if (!texto) throw new Error('diga o que fazer na hora: despertar --em <hora> --nota "..."');
  if (versionado(repo, REL)) throw new Error(`${REL} está versionado no git: tire com "git rm --cached ${REL}" para usar o despertador`);
  ignorar(repo);
  const lista = ler(repo);
  if (lista.length >= MAX_PENDENTES) throw new Error(`já há ${MAX_PENDENTES} despertadores pendentes (despertar --listar, --cancelar <id>)`);
  const espera = esperaDaNota(repo, texto);
  const d = { id: randomBytes(4).toString('hex'), em: quando, nota: texto, criado: agora.toISOString(), ...(espera ? { espera } : {}) };
  gravarJson(arqDespertadores(repo), [...lista, d]);
  return d;
}

/**
 * O que a nota espera: { slug, de: 'plano' | 'estagio' } quando cita uma demanda que está rodando agora. O texto é livre ("conferir review de x e
 * seguir"), então quem diz que é uma espera é o trabalho em curso. Sem isso o aviso do fim chegava e o despertador também, minutos depois.
 */
function esperaDaNota(repo, nota) {
  const cita = (slug) => new RegExp(`(?<![\\w-])${slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'i').test(nota);
  let slugs = [];
  try { slugs = readdirSync(join(repo, 'specs')).filter(cita); } catch { return null; }
  for (const slug of slugs) {
    if (estagioRodando(repo, slug)) return { slug, de: 'estagio' };
    const p = lerJson(join(repo, '.agy-sdlc', 'mcp', `plano-${slug}.json`), null);
    if (p?.pid) try { process.kill(p.pid, 0); return { slug, de: 'plano' }; } catch { /* já terminou */ }
  }
  return null;
}

/** Tira da lista pelos ids. Devolve quantos saíram. */
export function remover(repo, ids) {
  const lista = ler(repo);
  const fica = lista.filter((d) => !ids.includes(d.id));
  if (fica.length !== lista.length) gravarJson(arqDespertadores(repo), fica);
  return lista.length - fica.length;
}

/** Os que já venceram. */
export const vencidos = (repo, agora = Date.now()) => listar(repo).filter((d) => Date.parse(d.em) <= agora);

export const textoDespertador = (lista) => `[agy-sdlc · despertador] Chegou a hora que você marcou:\n${lista.map((d) => `- ${d.nota}`).join('\n')}`;
