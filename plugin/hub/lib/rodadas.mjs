// Revisão em rodadas com checklist (specs/<slug>/revisao.json, gitignored; o hub é o único escritor).
// Rodada 1: revisão completa; os gaps viram a checklist K1..Kn (dono, arquivo:linha, esperado) e voltam aos donos.
// Rodada ≥ 2 (re-review): o reviewer confere cada K (feito / não feito, com evidência) e procura regressão só no delta
// desde a última rodada. Gap novo fora do delta e sem critério da SPEC em falha vira sugestão (o hub rebaixa).
// Gaps do e2e e da aprovação também entram na checklist. Teto: team.json → revisao.max_rodadas.
//   { slug, rodada, commit_revisado, checklist:[{ id, dono, descricao, arquivo, linha, evidencia, esperado, origem,
//     estado: aberto|feito|nao_feito, evidencia_final, rodada_aberta, rodada_fechada }], rebaixados:[...], rubrica }
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, extname, join, relative, resolve } from 'node:path';
import { git } from './git.mjs';
import { mascarar } from './mascarar.mjs';
import { agora, gravarJson, gravarTexto, lerJson } from './util.mjs';

export const arqRevisao = (repo, slug) => join(repo, 'specs', slug, 'revisao.json');
export const arqRubrica = (repo, slug) => join(repo, 'specs', slug, 'rubrica-revisao.md');
const MAX_ITENS = 60;
const TOLERANCIA = 3;

const curto = (t, n) => [...mascarar(String(t ?? '').replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replace(/\s+/g, ' ').trim())].slice(0, n).join('');
const normal = (t) => String(t ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim().replace(/[\s.;,!]+$/, '');
const lista = (v) => (Array.isArray(v) ? v : []);

export const novoEstado = (slug) => ({ slug, rodada: 0, commit_revisado: null, checklist: [], rebaixados: [], rubrica: null });

export function lerRevisao(repo, slug) {
  try {
    const e = lerJson(arqRevisao(repo, slug), null);
    if (!e || typeof e !== 'object') return novoEstado(slug);
    return { ...novoEstado(slug), ...e, checklist: lista(e.checklist).filter((k) => k && typeof k.id === 'string'), rebaixados: lista(e.rebaixados) };
  } catch { return novoEstado(slug); }
}
export const gravarRevisao = (repo, slug, e) => gravarJson(arqRevisao(repo, slug), { ...e, atualizado: agora() });

/**
 * "src/a.js:10", "a.js:L10-12", "a.js#L3", "`a.js:10`", "em a.js:10 (função x)", "a.js linha 7" → { arquivo, linha }.
 * Só o primeiro trecho de uma evidência composta. Crase e aspas saem; o arquivo é o primeiro "nome.ext" do texto.
 */
export function evidenciaDe(ev) {
  const t = String(ev ?? '').split(/;\s*/)[0].replace(/[`"'“”‘’]/g, ' ').replace(/\\/g, '/').trim();
  const comLinha = t.match(/([\w./-]+\.\w+)[:#]L?(\d+)/);
  if (comLinha) return { arquivo: comLinha[1].replace(/^\.\//, ''), linha: Number(comLinha[2]) };
  const arq = t.match(/([\w./-]+\.\w+)/);
  if (!arq) {
    // Segunda tentativa: arquivo sem extensão (Makefile:10, README:3, docker/Dockerfile:7).
    const sem = t.match(/([\w./-]*[A-Za-z][\w./-]*)[:#]L?(\d+)/);
    return sem ? { arquivo: sem[1].replace(/^\.\//, ''), linha: Number(sem[2]) } : { arquivo: t, linha: null };
  }
  const linha = t.slice(arq.index + arq[0].length).match(/^[\s,:(-]*(?:linha|line|l[ií]nea)\s+(\d+)/i);
  return { arquivo: arq[1].replace(/^\.\//, ''), linha: linha ? Number(linha[1]) : null };
}

const MAX_LER = 512 * 1024;
/**
 * O arquivo (relativo à pasta `wt`) importa algum arquivo do delta? (import/require/from com o nome dele, sem extensão).
 * Arquivo fora da pasta, ausente ou grande demais: false.
 */
export function importaDoDelta(wt, arquivo, delta) {
  if (!wt || !arquivo || !delta) return false;
  const alvo = resolve(wt, arquivo);
  const rel = relative(resolve(wt), alvo);
  if (!rel || rel.startsWith('..') || /^[a-z]:/i.test(rel)) return false;
  let txt;
  try { if (statSync(alvo).size > MAX_LER) return false; txt = readFileSync(alvo, 'utf8'); } catch { return false; }
  const nomes = Object.keys(delta).map((d) => basename(d, extname(d))).filter((n) => n && n !== 'index');
  const refs = [...txt.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*|@import\s+(?:url\()?\s*)['"]([^'"]+)['"]/g)].map((m) => basename(m[1], extname(m[1])));
  return refs.some((r) => nomes.includes(r));
}

/** Gap de quem reprovou critério da SPEC sem gap detalhado: os itens em falha com a evidência (texto estável). */
export function gapGenerico(r) {
  const falhas = lista(r?.itens).filter((i) => i && !/^\s*ok\b/i.test(String(i.status ?? '')));
  const lista2 = falhas.map((i) => `${curto(i.id, 40) || '?'}${i.evidencia ? ` (${curto(i.evidencia, 120)})` : ''}`).join('; ');
  return { dono: '*', descricao: falhas.length ? `critério(s) da SPEC em falha sem gap detalhado: ${lista2}` : 'revisão reprovou sem gap detalhado' };
}

/** Faixas de linha (lado novo) que mudaram de `de` até `ate`: { arquivo: [[ini, fim]] }. Remoção pura = a linha onde estava. */
export function deltaDe(wt, de, ate = 'HEAD') {
  const saida = git(wt, ['diff', '-U0', '--no-color', '--no-ext-diff', `${de}..${ate}`], { permitirFalha: true });
  if (saida == null) return null;
  const d = {};
  let arq = null;
  for (const l of String(saida).split('\n')) {
    if (l.startsWith('+++ ')) { arq = l.slice(4).trim() === '/dev/null' ? null : l.slice(4).trim().replace(/^b\//, ''); continue; }
    const h = arq && l.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
    if (!h) continue;
    const ini = Number(h[1]); const n = h[2] === undefined ? 1 : Number(h[2]);
    (d[arq] ||= []).push([Math.max(1, ini), Math.max(1, ini + Math.max(n, 1) - 1)]);
  }
  return d;
}

/** A evidência cai no delta (± tolerância)? Só o arquivo: basta ele ter mudado. */
export function noDelta(delta, ev, tol = TOLERANCIA) {
  if (!delta) return false;
  const { arquivo, linha } = evidenciaDe(ev);
  if (!arquivo) return false;
  const faixas = delta[arquivo] || Object.entries(delta).find(([k]) => k.endsWith(`/${arquivo}`) || arquivo.endsWith(`/${k}`))?.[1];
  if (!faixas) return false;
  if (linha == null) return true;
  return faixas.some(([a, b]) => linha >= a - tol && linha <= b + tol);
}

/** Soma gaps à checklist como K novos (mesmo dono e mesma descrição não duplica). Devolve os itens criados. */
export function anexarGaps(estado, gaps, { origem = 'review', rodada = estado.rodada || 1 } = {}) {
  const novos = [];
  for (const g of lista(gaps)) {
    if (estado.checklist.length >= MAX_ITENS) break;
    const descricao = curto(typeof g === 'string' ? g : g?.descricao, 1500) || 'gap sem descrição';
    const dono = typeof g?.dono === 'string' ? g.dono : '*';
    if (estado.checklist.some((k) => k.dono === dono && normal(k.descricao) === normal(descricao))) continue;
    const evidencia = curto(g?.evidencia, 300);
    const { arquivo, linha } = evidenciaDe(evidencia);
    const criterio = curto(g?.criterio, 40).toUpperCase();
    const k = { id: `K${estado.checklist.length + 1}`, dono, descricao, arquivo, linha, evidencia, esperado: curto(g?.esperado, 600), ...(criterio ? { criterio } : {}), origem, estado: 'aberto', rodada_aberta: rodada, rodada_fechada: null };
    estado.checklist.push(k);
    novos.push(k);
  }
  return novos;
}

/** Id do item da checklist que corresponde ao gap (mesmo dono e mesma descrição), ou undefined. */
export const itemDoGap = (estado, g) => estado.checklist.find((k) => k.dono === g?.dono && normal(k.descricao) === normal(curto(g?.descricao, 1500)))?.id;

/** Item que ainda pede trabalho. `fora_da_spec`: achado do tester que o reviewer conferiu e a SPEC não pede. */
export const itemAberto = (k) => !['feito', 'fora_da_spec'].includes(k.estado);
const abertos = (estado) => estado.checklist.filter(itemAberto);
const gapDoItem = (k, ev) => ({ dono: k.dono, descricao: k.descricao, evidencia: ev || k.evidencia, ...(k.esperado ? { esperado: k.esperado } : {}), ...(k.criterio ? { criterio: k.criterio } : {}), item: k.id });
// Status da conferência: feito/done/ok e não feito/not done; o resto (vazio, desconhecido) = não conferido.
const statusDe = (v) => {
  const s = String(v ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/[\s-]+/g, '_');
  if (['feito', 'done', 'ok', 'sim', 'yes'].includes(s)) return 'feito';
  if (['fora_da_spec', 'out_of_spec'].includes(s)) return 'fora_da_spec';
  if (['nao_feito', 'not_done', 'falha', 'pendente', 'no', 'nao'].includes(s)) return 'nao_feito';
  return null;
};

/**
 * Re-review: aplica a conferência do reviewer à checklist (muda `estado`) e filtra os gaps novos.
 * Devolve { gaps (itens não feitos + regressões no delta + critério da SPEC em falha), rebaixados [{ texto, evidencia, motivo, dono }] }.
 * Gap novo fica se: cai no delta, cita arquivo que importa um do delta (`wt`), é de critério em falha (campo `criterio`,
 * id citado na descrição ou mesma evidência do item em falha) ou há critério em falha e o gap não tem critério.
 * `completa`: a rodada foi revisão completa (sem delta legível): confere a checklist e não rebaixa nada.
 */
export function conferirRodada(estado, r, { delta, rodada, wt = null, completa = false }) {
  const conf = new Map(lista(r?.checklist).filter((c) => c && typeof c.id === 'string').map((c) => [c.id.trim().toUpperCase(), c]));
  const brutos = lista(r?.gaps).filter((g) => g && typeof g === 'object');
  const semAchado = r?.veredito === 'aprovado' && !brutos.length;
  const gaps = [];
  const rebaixados = [];
  // Só o achado do tester, e só se nenhum critério o pede: a SPEC, o reviewer e a aprovação não se dispensam por aqui.
  const idsDaSpec = new Set(lista(r?.itens).map((i) => String(i?.id || '').trim().toUpperCase()).filter(Boolean));
  const dispensavel = (k) => k.origem === 'e2e' && !k.criterio && ![...String(k.descricao).toUpperCase().matchAll(/\b(?:S\d+-)?[A-Z]{1,3}\d{1,3}\b/g)].some((m) => idsDaSpec.has(m[0]));
  for (const k of abertos(estado)) {
    const c = conf.get(k.id);
    const doItem = brutos.find((g) => String(g.item || '').trim().toUpperCase() === k.id);
    const status = statusDe(c?.status);
    if (!doItem && status === 'fora_da_spec' && dispensavel(k)) {
      k.estado = 'fora_da_spec'; k.rodada_fechada = rodada; k.evidencia_final = curto(c?.evidencia, 300) || null;
      rebaixados.push({ texto: curto(k.descricao, 600), evidencia: k.evidencia_final || k.evidencia, dono: k.dono, rodada, motivo: 'achado do tester fora da SPEC, conferido pelo reviewer' });
      continue;
    }
    if (!doItem && (status === 'feito' || (!status && semAchado))) {
      k.estado = 'feito'; k.rodada_fechada = rodada; k.evidencia_final = curto(c?.evidencia, 300) || null;
      continue;
    }
    if (status === 'nao_feito' || doItem) { k.estado = 'nao_feito'; k.evidencia_final = curto(c?.evidencia || doItem?.evidencia, 300) || null; }
    gaps.push(gapDoItem(k, k.evidencia_final));
  }
  const falhas = lista(r?.itens).filter((i) => i && !/^\s*ok\b/i.test(String(i.status ?? '')));
  const emFalha = new Set(falhas.map((i) => String(i.id || '').trim().toUpperCase()));
  const evDaFalha = (ev) => { const a = evidenciaDe(ev); return a.arquivo ? falhas.find((i) => { const b = evidenciaDe(i.evidencia); return b.arquivo === a.arquivo && b.linha === a.linha; }) : null; };
  const novos = [];
  for (const g0 of brutos) {
    if (g0.item && estado.checklist.some((k) => k.id === String(g0.item).trim().toUpperCase())) continue;
    let criterio = String(g0.criterio || '').trim().toUpperCase();
    // Sem o campo, liga ao critério em falha pelo id citado na descrição ou pela mesma evidência.
    if (!criterio) criterio = [...String(g0.descricao || '').toUpperCase().matchAll(/\b([A-Z]{1,3}\d{1,3})\b/g)].map((m) => m[1]).find((id) => emFalha.has(id)) || String(evDaFalha(g0.evidencia)?.id || '').trim().toUpperCase();
    const g = criterio && emFalha.has(criterio) ? { ...g0, criterio } : g0;
    const { arquivo } = evidenciaDe(g.evidencia);
    if (completa || (criterio && emFalha.has(criterio)) || (!criterio && emFalha.size > 0) || noDelta(delta, g.evidencia) || importaDoDelta(wt, arquivo, delta)) { novos.push(g); continue; }
    rebaixados.push({ texto: curto(g.descricao, 600), evidencia: curto(g.evidencia, 300), dono: typeof g.dono === 'string' ? g.dono : '*', rodada, motivo: criterio ? `critério ${criterio} não está em falha e a evidência está fora do delta da rodada` : 'fora do delta da rodada e sem critério da SPEC em falha' });
  }
  anexarGaps(estado, novos, { origem: 'review', rodada });
  // Gap novo que repete um item (mesmo dono e descrição) reabre o item em vez de sumir.
  for (const g of novos) {
    const k = estado.checklist.find((x) => x.id === itemDoGap(estado, g));
    if (!k || gaps.some((x) => x.item === k.id)) continue;
    if (!itemAberto(k)) { k.estado = 'nao_feito'; k.rodada_fechada = null; }
    gaps.push(gapDoItem(k, curto(g.evidencia, 300) || null));
  }
  estado.rebaixados = [...lista(estado.rebaixados), ...rebaixados].slice(-100);
  return { gaps, rebaixados };
}

/** Rubrica de entrega da revisão: critérios da SPEC, checklist com o estado final e sugestões. */
export function rubricaDe(estado, r, sugestoes = []) {
  return {
    rodada: estado.rodada, resumo: curto(r?.rubrica?.resumo || r?.resumo, 600),
    criterios: lista(r?.itens).filter((i) => i && typeof i === 'object').map((i) => ({ id: curto(i.id, 40), status: curto(i.status, 20), evidencia: curto(i.evidencia, 300) })),
    checklist: estado.checklist.map((k) => ({ id: k.id, dono: k.dono, estado: k.estado, descricao: k.descricao, evidencia: k.evidencia_final || k.evidencia, origem: k.origem })),
    sugestoes: lista(sugestoes).map((s) => ({ texto: curto(s.texto, 600), evidencia: curto(s.evidencia, 300), lente: s.lente || 'conformidade' })),
  };
}

export function textoRubrica(rb, slug) {
  const linha = (s) => String(s ?? '').replace(/[\r\n]+/g, ' ');
  return [
    `# Rubrica da revisão — ${slug} (rodada ${rb.rodada ?? '?'})`, '',
    rb.resumo ? `${linha(rb.resumo)}\n` : '',
    '## Critérios da SPEC', ...(rb.criterios.length ? rb.criterios.map((c) => `- ${linha(c.id)} · ${linha(c.status)} · ${linha(c.evidencia) || 'sem evidência'}`) : ['- (o reviewer não listou critérios)']), '',
    '## Checklist', ...(rb.checklist.length ? rb.checklist.map((k) => `- ${k.id} · ${k.estado} · [${k.dono}] ${linha(k.descricao)}${k.evidencia ? ` (${linha(k.evidencia)})` : ''}${k.origem !== 'review' ? ` · origem: ${k.origem}` : ''}`) : ['- nenhum item']), '',
    '## Sugestões (não bloqueiam)', ...(rb.sugestoes.length ? rb.sugestoes.map((s) => `- ${linha(s.texto)}${s.evidencia ? ` (${linha(s.evidencia)})` : ''}`) : ['- nenhuma']), '',
  ].join('\n');
}

export function gravarRubrica(repo, slug, rb) { gravarTexto(arqRubrica(repo, slug), textoRubrica(rb, slug)); }

/** Gaps do e2e e da aprovação entram na checklist da demanda (só depois da 1ª rodada de revisão). */
export function anexarAChecklist(repo, slug, gaps, origem) {
  if (!existsSync(arqRevisao(repo, slug))) return [];
  const e = lerRevisao(repo, slug);
  const novos = anexarGaps(e, gaps, { origem, rodada: e.rodada });
  if (novos.length) gravarRevisao(repo, slug, e);
  return novos;
}
