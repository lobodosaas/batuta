// Painel lateral do orquestrador no Estúdio: o que falta ele fazer, o que espera o dono, os alertas que os
// agentes mandaram e as decisões registradas. Só lê arquivos do projeto; nada aqui muda estado.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { demandas, lerAusente, modoAutonomia, pendencias } from '../hub/lib/ausente.mjs';
import { soDoDono } from '../hub/lib/autonomia.mjs';
import { listarAlertas } from '../hub/lib/alertas.mjs';
import { lerTeam } from '../hub/lib/pipeline.mjs';
import { protegidosDaBranch } from '../hub/lib/freios.mjs';
import { aprovadoPeloDono, exigeDono, pedidoEncerrado } from '../hub/lib/aprovacao.mjs';

const ler = (arq) => { try { return readFileSync(arq, 'utf8'); } catch { return ''; } };
// Mesma regra do hub: vale a primeira linha que começa com "Status:".
const status = (txt) => {
  const l = String(txt || '').split('\n').find((x) => /^Status:/i.test(x));
  return l ? (/^Status:\s*approved\b/i.test(l) ? 'approved' : 'draft') : 'sem-status';
};
const linha = (txt, rotulo) => (String(txt || '').split('\n').find((x) => x.startsWith(`${rotulo}:`)) || '').slice(rotulo.length + 1).trim();
const titulo = (txt) => (String(txt || '').split('\n').find((x) => /^#\s/.test(x)) || '').replace(/^#\s+(Intent(?:\s*\([^)]*\))?:\s*)?/i, '').trim();

/** O que depende do dono: intent em rascunho, SPEC por aprovar, entrega em branch protegida ou que toca área protegida. `lista`: demandas já lidas. */
export function suaVez(repo, lista = demandas(repo)) {
  const itens = [];
  const dir = join(repo, 'intent');
  const comPipeline = new Set(lista.map((d) => d.slug));
  if (existsSync(dir)) {
    for (const nome of readdirSync(dir).sort()) {
      if (!nome.endsWith('.md') || /^template/i.test(nome)) continue;
      const slug = nome.slice(0, -3);
      if (comPipeline.has(slug)) continue;
      const txt = ler(join(dir, nome));
      if (pedidoEncerrado(txt)) continue;
      if (status(txt) !== 'approved') {
        itens.push({ slug, tipo: 'intent', titulo: titulo(txt), origem: linha(txt, 'Origem') || null, arquivo: `intent/${nome}` });
        continue;
      }
      // F8: de fora do dono e aprovado sem o Estúdio: o dono confirma (Aprovar); o orquestrador não planeja.
      if (exigeDono(repo, slug) && !aprovadoPeloDono(repo, slug)) {
        itens.push({ slug, tipo: 'intent', titulo: titulo(txt), origem: linha(txt, 'Origem') || null, arquivo: `intent/${nome}`, foraDoEstudio: true });
        continue;
      }
      const spec = join(repo, 'specs', slug, 'SPEC.md');
      if (existsSync(spec) && status(ler(spec)) !== 'approved') itens.push({ slug, tipo: 'spec', titulo: titulo(txt), arquivo: `specs/${slug}/SPEC.md` });
    }
  }
  for (const d of lista) {
    if (d.estado !== 'concluido' || d.entrega) continue;
    if (soDoDono(lerTeam(repo), d.base)) { itens.push({ slug: d.slug, tipo: 'entrega-protegida', base: d.base }); continue; }
    // Área protegida (freios): a entrega também é do dono.
    let area = null;
    try { area = protegidosDaBranch(repo, d.base, d.branch || `feat/${d.slug}`, lerTeam(repo)); } catch { area = null; }
    // null: o git não deixou conferir; o hub barra a entrega automática, então ela também é do dono.
    if (area === null || area.length) itens.push({ slug: d.slug, tipo: 'entrega-protegida', base: d.base, area: area ? area.slice(0, 10) : null });
  }
  return itens;
}

/** Entradas de docs/decisions.md (seções ## ou ###), as mais novas primeiro. */
export function decisoes(repo, max = 12) {
  const txt = ler(join(repo, 'docs', 'decisions.md'));
  if (!txt) return [];
  const out = [];
  let atual = null;
  for (const l of txt.split(/\r?\n/)) {
    const m = /^#{2,3}\s+(.+)/.exec(l);
    if (m) { atual = { titulo: m[1].trim(), texto: '' }; out.push(atual); continue; }
    if (atual && l.trim() && atual.texto.length < 400) atual.texto = `${atual.texto} ${l.trim()}`.trim().slice(0, 400);
  }
  return out.slice(-max).reverse();
}

export function painelOrquestrador(repo) {
  const ausente = lerAusente(repo);
  // Com o dono presente vale a autonomia do plano: o que precisa da aprovação dele vai para "sua vez".
  const modoAut = modoAutonomia(lerTeam(repo));
  const plano = !ausente && modoAut !== 'manual';
  let pend = [];
  try { pend = pendencias(repo, ausente || {}, { plano: !ausente }); } catch { pend = []; }
  return {
    modo: ausente ? (ausente.parado ? 'ausente-parado' : 'ausente') : plano ? 'plano' : 'manual', autonomia: modoAut,
    pendencias: pend.map(({ slug, situacao, instrucao }) => ({ slug, situacao, instrucao })),
    suaVez: suaVez(repo),
    alertas: listarAlertas(repo).slice(-30).reverse().map(({ t, slug, run, agente, codigo, nivel, detalhe, acao }) => ({ t: t || null, slug, run, agente, codigo, nivel, detalhe: String(detalhe || '').slice(0, 400), acao: acao || '' })),
    decisoes: decisoes(repo),
  };
}
