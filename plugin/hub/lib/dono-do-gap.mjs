// Quem conserta o que a revisão apontou. O dev não escreve a arquitetura (é do arquiteto) nem a suíte de aceite (é da qualidade): gap
// ali mandado ao dev só podia virar bloqueio, e a demanda parava. Visto na demanda maximo-lista do projeto de teste.
const DO_ARQUITETO = /^docs\/(?:arquitetura|adr)\//i;
export const PAPEIS_COM_ARQUIVO = ['arquiteto', 'qualidade'];

const COM_LINHA = /[:#]L?\d[\dL:-]*\.?$/i;
/** Arquivos que o gap aponta (`a/b.mjs:3-9,12; c/d.json:1` → [a/b.mjs, c/d.json]). Havendo `arquivo:linha`, só esses: `Object.is` no texto não é arquivo. */
export function arquivosDoGap(gap) {
  const texto = [gap?.arquivo, gap?.evidencia].filter((x) => typeof x === 'string').join(' ');
  const pedacos = texto.split(/[\s;,]+/).map((t) => t.replace(/[`'"()<>]/g, '').replace(/\\/g, '/').replace(/^\.\//, ''))
    .map((t) => ({ arquivo: t.replace(COM_LINHA, ''), linha: COM_LINHA.test(t) }))
    .filter(({ arquivo }) => !/^\w+:\/\//.test(arquivo) && /^[\w@.+/-]*[\w-]\.[A-Za-z]\w{0,9}$/.test(arquivo));
  const certos = pedacos.filter((x) => x.linha);
  return [...new Set((certos.length ? certos : pedacos).map((x) => x.arquivo))];
}

/** 'arquiteto', 'qualidade' ou 'dev'. Gap que também aponta código fica com o dev: o conserto costuma ser lá. */
export function donoDoGap(gap, pastaAceite = null) {
  if (PAPEIS_COM_ARQUIVO.includes(gap?.dono)) return gap.dono;
  const arquivos = arquivosDoGap(gap);
  if (!arquivos.length) return 'dev';
  if (arquivos.every((a) => DO_ARQUITETO.test(a))) return 'arquiteto';
  const pasta = pastaAceite ? `${String(pastaAceite).replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')}/` : null;
  return pasta && arquivos.every((a) => a.startsWith(pasta)) ? 'qualidade' : 'dev';
}

/**
 * A reprovação foi ao build: o que é do arquiteto e da qualidade vai ao estágio deles antes. Muda `p`: `estagio`, `gaps_arquitetura` ou
 * `gaps_aceite`, `gaps_pendentes` (só o que é do dev) e `volta_dono` (o que falta na volta). Devolve o estágio do desvio, ou null.
 */
export function desviarAoDono(p, pastaAceite = null) {
  const por = { arquiteto: [], qualidade: [], dev: [] };
  for (const g of p.gaps_pendentes || []) { const d = donoDoGap(g, pastaAceite); por[d === 'qualidade' && !temAceite(p) ? 'dev' : d].push(g); }
  if (!por.arquiteto.length && !por.qualidade.length) return null;
  p.gaps_pendentes = por.dev.map((g) => (PAPEIS_COM_ARQUIVO.includes(g.dono) ? { ...g, dono: '*' } : g));
  p.volta_dono = { aceite: por.qualidade.map((g) => ({ ...g, dono: 'qualidade' })) };
  if (por.arquiteto.length) {
    if (!p.estagios.includes('arquitetura')) p.estagios = ['arquitetura', ...p.estagios];
    p.gaps_arquitetura = por.arquiteto.map((g) => ({ ...g, dono: 'arquiteto' }));
    p.estagio = 'arquitetura';
    return p.estagio;
  }
  return proximoDaVolta(p);
}

/** Tem aceite para a qualidade corrigir? A mãe do enxame nasce sem o estágio: o aceite dela vem das fases (aceite-da-mae.mjs). */
export const temAceite = (p) => (p.estagios || []).includes('aceite') || (p.adw === 'enxame' && !!p.aceite);

/** Manda a demanda ao estágio `aceite`. Se ele não está na lista, entra logo antes do build: depois da qualidade o build sempre confere. */
export function irAoAceite(p) {
  if (!p.estagios.includes('aceite')) { const i = p.estagios.indexOf('build'); p.estagios = [...p.estagios.slice(0, i), 'aceite', ...p.estagios.slice(i)]; }
  p.estagio = 'aceite';
}

/**
 * Próximo estágio da volta, depois que o anterior passou: a qualidade (se falta), senão o build. Sem nada para o dev, o build só
 * confere (`so_conferir`): integra, roda aceite, lei de arquitetura e verify, e não acorda dev nenhum.
 */
export function proximoDaVolta(p) {
  delete p.gaps_arquitetura;
  if (p.volta_dono?.aceite?.length) { p.gaps_aceite = p.volta_dono.aceite; p.volta_dono = { aceite: [] }; irAoAceite(p); return p.estagio; }
  delete p.volta_dono;
  if (!p.gaps_pendentes?.length) p.so_conferir = true;
  p.estagio = 'build';
  return p.estagio;
}

/** O arquiteto ou a qualidade responde a cada item da revisão, como o dev: a próxima rodada lê o que mudou, ou por que não mudou. */
export function responderItens(p, papel, gaps, { arquivos = [], resumo = '' } = {}) {
  const itens = (gaps || []).filter((g) => g?.item).map((g) => ({ id: g.item, feito: arquivos.length > 0, ...(arquivos.length ? { onde: arquivos.join(', ') } : {}), ...(resumo ? { motivo: String(resumo) } : {}) }));
  if (!itens.length) return;
  const mesma = p.respostas_papeis?.tentativa === p.tentativa_build ? p.respostas_papeis.itens : {};
  p.respostas_papeis = { tentativa: p.tentativa_build, itens: { ...mesma, [papel]: itens } };
}

/** Respostas de quem não é dev para a revisão desta tentativa. */
export const respostasDosPapeis = (p) => (p.respostas_papeis?.tentativa === p.tentativa_build ? p.respostas_papeis.itens : {});

/** Esquece o desvio em curso (a revisão que o pediu foi descartada). */
export function limparDesvio(p) {
  for (const k of ['gaps_arquitetura', 'volta_dono', 'so_conferir', 'respostas_papeis']) delete p[k];
  delete p.gaps_aceite;
}
