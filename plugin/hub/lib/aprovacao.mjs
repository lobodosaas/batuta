// Aprovação de intent que não nasceu do dono (gatilho externo, sugestão da revisão, batedor): só o dono aprova, pelo
// Estúdio. O hook nega ao orquestrador mexer na linha "Status:" (e na de origem) desses intents, e o init recusa um
// deles sem a aprovação registrada aqui.
//   .agy-sdlc/intents-aprovados.json   { itens: { <slug>: { quando, por, status } } }
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { exigirDono } from './dono-sessao.mjs';
import { versionado } from './confiados.mjs';
import { lerDeFora } from './gatilhos.mjs';
import { evento } from './pipeline.mjs';
import { gravarJson, lerJson, slugValido } from './util.mjs';

const arqAprovados = (repo) => join(repo, '.agy-sdlc', 'intents-aprovados.json');
const arqIntent = (repo, slug) => join(repo, 'intent', `${slug}.md`);
const lerAprovados = (repo) => { try { const j = lerJson(arqAprovados(repo), {}); return j?.itens && typeof j.itens === 'object' ? j.itens : {}; } catch { return {}; } };

/** A linha de origem (Origem: ou Sugestão:) do cabeçalho, ou null: o intent não nasceu do dono. */
export function linhaDeOrigem(texto) {
  return String(texto || '').split('\n').find((l) => /^(Origem|Sugestão):\s*\S/i.test(l.replace(/\r$/, ''))) || null;
}
/** A primeira linha "Status:" (a que vale, como em ausente.mjs). */
export const linhaDeStatus = (texto) => String(texto || '').split('\n').find((l) => /^Status:/i.test(l)) || null;

/**
 * O pedido já acabou (entregue por fora, cancelado, substituído)? Não é rascunho nem trabalho a fazer. Sem isto, o que entrou na base antes da
 * fábrica aparecia como rascunho, e na fábrica escura seria refeito.
 */
export const pedidoEncerrado = (texto) => /^Status:\s*(?:delivered|done|cancell?ed|superseded|entregue|conclu[ií]d[oa]|cancelad[oa]|descartad[oa]|substitu[ií]d[oa])\s*(?:$|[(.,;:—])/i.test(linhaDeStatus(texto) || '');

/** Precisa da aprovação do dono? Está no registro do hub (intents-de-fora.json) ou tem a linha de origem. */
export function exigeDono(repo, slug) {
  if (Object.hasOwn(lerDeFora(repo), slug)) return existsSync(arqIntent(repo, slug));
  try { return !!linhaDeOrigem(readFileSync(arqIntent(repo, slug), 'utf8')); } catch { return false; }
}

/** O dono aprovou (pelo Estúdio) e o intent continua aprovado? */
export function aprovadoPeloDono(repo, slug) {
  if (!lerAprovados(repo)[slug]) return false;
  // Registro versionado veio pelo repositório: não é aprovação do dono desta máquina.
  if (versionado(repo, '.agy-sdlc/intents-aprovados.json')) return false;
  try { return /^Status:\s*approved\b/i.test(linhaDeStatus(readFileSync(arqIntent(repo, slug), 'utf8')) || ''); } catch { return false; }
}

/**
 * Intents de fora do dono que esperam a aprovação dele, para o Estúdio: [{ slug, titulo, origem, texto, foraDoEstudio }].
 * Entram os rascunhos e os que estão com Status approved sem o registro (aprovados à mão, fora do Estúdio).
 */
export function esperandoAprovacao(repo, max = 50) {
  const dir = join(repo, 'intent');
  if (!existsSync(dir)) return [];
  const deFora = lerDeFora(repo);
  return readdirSync(dir).filter((n) => n.endsWith('.md') && !/^template/i.test(n)).sort().map((n) => {
    const slug = n.slice(0, -3);
    let texto = '';
    try { texto = readFileSync(join(dir, n), 'utf8'); } catch { return null; }
    const origem = linhaDeOrigem(texto) || (Object.hasOwn(deFora, slug) ? `Origem: ${deFora[slug].origem || 'externo'} (registro do hub)` : null);
    if (!origem || existsSync(join(repo, 'specs', slug, 'pipeline.json'))) return null;
    const foraDoEstudio = /^Status:\s*approved\b/i.test(linhaDeStatus(texto) || '');
    if (foraDoEstudio && aprovadoPeloDono(repo, slug)) return null;
    const titulo = (texto.split('\n').find((l) => /^#\s/.test(l)) || '').replace(/^#\s+(Intent(?:\s*\([^)]*\))?:\s*)?/i, '').trim();
    return { slug, titulo, origem: origem.slice(0, 200), texto: texto.slice(0, 8000), foraDoEstudio };
  }).filter(Boolean).slice(0, max);
}

/** O dono aprova: a linha Status vira "approved" e a aprovação fica registrada. Devolve true se aprovou. */
export function aprovarIntent(repo, slug, quem = 'dono', agora = Date.now()) {
  if (quem === 'dono') exigirDono('aprovar intent de fora do dono'); // a fábrica escura aprova pelo laço, com a própria etiqueta
  if (!slugValido(slug) || !existsSync(arqIntent(repo, slug))) return false;
  const texto = readFileSync(arqIntent(repo, slug), 'utf8');
  const linhas = texto.split('\n');
  const i = linhas.findIndex((l) => /^Status:/i.test(l));
  if (i < 0) linhas.splice(1, 0, '', 'Status: approved'); else linhas[i] = 'Status: approved';
  writeFileSync(arqIntent(repo, slug), linhas.join('\n'));
  const itens = lerAprovados(repo);
  itens[slug] = { quando: new Date(agora).toISOString(), por: quem };
  gravarJson(arqAprovados(repo), { itens });
  evento(repo, { tipo: 'intent_aprovado', slug, por: quem });
  return true;
}
