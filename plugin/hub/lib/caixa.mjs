// Caixa de entrada: tudo o que espera o dono num projeto. Não guarda estado próprio: cada item é derivado dos
// arquivos do projeto e some quando a condição some. Item: { id, tipo, gravidade, slug, titulo, detalhe, desde, link },
// id estável `${tipo}:${slug || ''}:${marca}`. Título, motivo e fala de agente são dado: mascarados, cortados e
// exibidos como texto puro. Fases seguintes somam tipos com registrarFonte(fn) (F7 pausa, F8 batedor).
// O "visto" do dono fica em ~/.agy-sdlc/caixa-vistos.json: sai do contador, continua na lista até a condição sumir.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { suaVez } from '../../estudio/painel-orq.mjs';
import { lerRascunhos } from './batedor.mjs';
import { exigeDono } from './aprovacao.mjs';
import { esperaDoDono } from './fundacao.mjs';
import { revisarTeam } from './team-commit.mjs';
import { FONTES_CAIXA, textoCaixa } from './batedor-caixa.mjs';
import { lerBloqueiosAviso, lerPausa } from './freios.mjs';
import { mascarar } from './mascarar.mjs';
import { lerTeam } from './pipeline.mjs';
import { lerPedido } from './navegador.mjs';
import { homeAgy, listarProjetos, nomeDoProjeto } from './projetos.mjs';
import { listarSugestoes } from './revisao.mjs';
import { lerRevisao } from './rodadas.mjs';
import { SERIE_ALERTA, textoSerie } from './serie.mjs';
import { gravarJson, lerJson, lerJsonl, pipelineDoHub } from './util.mjs';
import { traduzir } from './vigia-textos.mjs';
import { textoTroca, textoVolta } from './troca-motor.mjs';
import { textoConfig } from './config-origem.mjs';

export const GRAVIDADES = ['alta', 'media', 'baixa'];
export const LIMITES = { titulo: 200, detalhe: 400, itens: 200 };
const MIN = 60000;
export const CARENCIA_VISTO = 15 * MIN; // visto de item que sumiu: se ele voltar logo (vigia lento, leitura no meio da gravação), volta visto
export const TTL_AVISADO = 24 * 60 * MIN; // avisado de item que sumiu fica 24 h: leitura que falhou não faz avisar de novo

// ---------- normalização (pura) ----------
const limpo = (s, n) => mascarar(String(s ?? '').slice(0, 4000)).replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().slice(0, n);
// Marca vai no id (e no arquivo de vistos): id curto e sem segredo passa como veio; o resto vira hash.
const marcaLimpa = (m) => {
  const s = String(m ?? '');
  return /^[\w.:@/+-]{0,120}$/.test(s) && mascarar(s) === s ? s : `h${createHash('sha256').update(s).digest('hex').slice(0, 16)}`;
};
const quando = (d) => { const t = typeof d === 'number' ? d : Date.parse(d); return Number.isFinite(t) ? new Date(t).toISOString() : null; };

/** Item no formato da caixa, ou null se não serve (tipo inválido). Fonte que devolve lixo não vira item. */
export function normalizar(x) {
  if (!x || typeof x.tipo !== 'string' || !/^[a-z][a-z_]{0,40}$/.test(x.tipo)) return null;
  const slug = typeof x.slug === 'string' && /^[\w.-]{1,80}$/.test(x.slug) ? x.slug : null;
  const link = typeof x.link === 'string' && /^\?[\w=&%.-]{0,200}$/.test(x.link) ? x.link : slug ? `?slug=${encodeURIComponent(slug)}` : '';
  return {
    id: `${x.tipo}:${slug || ''}:${marcaLimpa(x.marca)}`, tipo: x.tipo, gravidade: GRAVIDADES.includes(x.gravidade) ? x.gravidade : 'media',
    slug, titulo: limpo(x.titulo, LIMITES.titulo), detalhe: limpo(x.detalhe, LIMITES.detalhe), desde: quando(x.desde), link,
  };
}

/** Gravidade (alta primeiro) e depois idade (o que espera há mais tempo primeiro; sem data, no fim). */
export function ordenar(itens) {
  const idade = (i) => { const t = Date.parse(i.desde); return Number.isFinite(t) ? t : Infinity; };
  return [...itens].sort((a, b) => GRAVIDADES.indexOf(a.gravidade) - GRAVIDADES.indexOf(b.gravidade) || idade(a) - idade(b) || String(a.id).localeCompare(String(b.id)));
}

// Push: o que o V4 do vigia já cobre (pedido do navegador, bloqueada, esgotada, SPEC, intent, entrega protegida) e o
// achado do vigia ficam com o push do vigia. A caixa só manda o resto (pergunta de agente, cota sem reserva, tipos de
// fases seguintes), com a mesma espera do V4 e nunca com o orquestrador ocupado.
export const COBERTOS_PELO_VIGIA = new Set(['pedido_navegador', 'bloqueada', 'revisao_teto', 'esgotada', 'spec_por_aprovar', 'intent_rascunho', 'entrega_protegida', 'vigia']);

/** Itens que o dono ainda não viu. */
/** O número da caixa: só o que espera o dono. Sugestão, amostra de entrega e resumo (gravidade baixa) ficam na lista, sem acender nada. */
export const contar = (itens) => itens.filter((i) => !i.visto && i.gravidade !== 'baixa').length;

/** Itens de gravidade alta, fora do que o vigia avisa, ainda não avisados (`avisados` = { id: quando }). */
export const paraAvisar = (itens, avisados = {}) => itens.filter((i) => i.gravidade === 'alta' && !COBERTOS_PELO_VIGIA.has(i.tipo) && !avisados[i.id]);

/**
 * Já é hora do push? Mesma regra do V4: esperando há `esperaMin` e orquestrador não ocupado. Sem `desde`, conta de
 * `primeiro` (a primeira vez que a caixa viu o item).
 */
export const horaDeAvisar = (i, agora, esperaMin, ocupado = false, primeiro = null) => !ocupado && agora - (Date.parse(i.desde) || primeiro || agora) >= esperaMin * MIN;

// ---------- fontes ----------
const mtime = (arq) => { try { return statSync(arq).mtimeMs; } catch { return null; } };

// Valor derivado de um arquivo, refeito só quando a data ou o tamanho mudam: o portal lê todos os projetos a cada
// consulta. Arquivo que não existe dá `padrao`; erro de leitura sobe (a fonte conta como falha).
const caches = new Map();
// Data de arquivo tem resolução grossa (no Linux, o tique do relógio do kernel, alguns ms): duas gravações do mesmo
// tamanho no mesmo tique ficam com a mesma chave. Como no "racy git", só confia no cache se o arquivo já era velho
// (RECENTE ms) quando foi lido; mudado há pouco, lê de novo.
const RECENTE = 2000;
// `id` separa dois valores derivados do mesmo arquivo (o alertas.jsonl serve a duas fontes).
export function cacheado(arq, fazer, padrao, id = '') {
  const ch = id ? `${arq}#${id}` : arq;
  let s;
  try { s = statSync(arq); } catch { caches.delete(ch); return padrao; }
  // ino e ctime pegam o arquivo trocado (gravação atômica por rename) com o mesmo tamanho e a mesma data.
  const chave = `${s.ino}|${s.ctimeMs}|${s.mtimeMs}|${s.size}`;
  const c = caches.get(ch);
  if (c?.chave === chave && Math.max(s.mtimeMs, s.ctimeMs) < c.lido - RECENTE) return c.valor;
  const lido = Date.now();
  const valor = fazer(arq);
  caches.delete(ch); caches.set(ch, { chave, valor, lido });
  if (caches.size > 2000) caches.delete(caches.keys().next().value);
  return valor;
}

function pedidoNavegador(repo) {
  const p = lerPedido(repo);
  return p?.id ? [{ tipo: 'pedido_navegador', gravidade: 'alta', marca: p.id, titulo: p.motivo, desde: p.desde, link: '' }] : [];
}

function paradas(repo, agora, ctx) {
  return ctx.demandas().filter((d) => (d.estado === 'bloqueado' && !d.revisao_teto && !/^infra esgotada:/.test(d.motivo || '')) || d.estado === 'esgotado')
    .map((d) => ({ tipo: d.estado === 'bloqueado' ? 'bloqueada' : 'esgotada', gravidade: 'alta', slug: d.slug, marca: d.atualizado || '', titulo: d.motivo || '', desde: d.atualizado }));
}

function infraEsgotada(repo, agora, ctx) {
  const demandas = new Map(ctx.demandas().filter((d) => d.estado === 'bloqueado' && /^infra esgotada:/.test(d.motivo || '')).map((d) => [d.slug, d]));
  if (!demandas.size) return [];
  return cacheado(join(repo, '.agy-sdlc', 'alertas.jsonl'), (f) => lerJsonl(f).filter((a) => a.codigo === 'infra_esgotada'), []).filter((a) => demandas.has(a.slug)).map((a) => ({
    tipo: 'vigia', gravidade: 'alta', slug: a.slug, marca: a.t || demandas.get(a.slug).atualizado || '', titulo: 'infra_esgotada', detalhe: a.detalhe || demandas.get(a.slug).motivo, desde: a.t || demandas.get(a.slug).atualizado, link: '',
  }));
}

// Teto de rodadas de revisão: a demanda parou com a checklist aberta; o detalhe lista os itens para o dono decidir.
function tetoRevisao(repo, agora, ctx) {
  return ctx.demandas().filter((d) => d.estado === 'bloqueado' && d.revisao_teto).map((d) => {
    let abertos = [];
    try { abertos = lerRevisao(repo, d.slug).checklist.filter((k) => k.estado !== 'feito'); } catch { /* revisao.json ilegível: o motivo basta */ }
    return { tipo: 'revisao_teto', gravidade: 'alta', slug: d.slug, marca: d.atualizado || '', titulo: d.motivo || 'teto de rodadas de revisão', detalhe: abertos.map((k) => `${k.id} [${k.dono}] ${k.descricao}`).join('; '), desde: d.atualizado };
  });
}

// Rodadas de ajustes em série (serie.mjs): enquanto a demanda não conclui, e por 24 h depois de criada.
function rodadasEmSerie(repo, agora, ctx) {
  return ctx.demandas().filter((d) => Number.isInteger(d.serie) && d.serie >= SERIE_ALERTA && (d.estado !== 'concluido' || agora - (Date.parse(d.criado) || 0) < 24 * 60 * MIN))
    .map((d) => ({ tipo: 'rodadas_serie', gravidade: 'alta', slug: d.slug, marca: String(d.serie), titulo: textoSerie(d.serie), detalhe: `segue ${d.seguimento_de || '?'}`, desde: d.criado }));
}

// Alerta em aberto: é o último daquele código e agente na demanda, a demanda segue rodando, nenhum estágio terminou
// depois dele e o agente não seguiu (evento depois do alerta, que não seja cutucada nem alerta, em qualquer run da
// demanda: sessão relançada ou com motor trocado conta). Cota também fecha com o motor reserva configurado.
const TIPO_ALERTA = { pergunta: 'pergunta_agente', cota: 'cota_sem_reserva' };
const NOME_SEGURO = /^(?!\.{1,2}$)[\w.-]{1,80}$/;
function seguiu(repo, a) {
  const dir = join(repo, 'specs', a.slug, 'runs');
  const t = Date.parse(a.t);
  if (!existsSync(dir)) return false;
  for (const run of readdirSync(dir)) {
    // Do arquivo fica só a hora do último evento que conta como progresso.
    const ultimo = cacheado(join(dir, run, a.agente, 'eventos.jsonl'), (f) => Math.max(0, ...lerJsonl(f).filter((e) => !['cutucada', 'alerta'].includes(e.tipo)).map((e) => Date.parse(e.t) || 0)), 0);
    if (ultimo > t) return true;
  }
  return false;
}
const temReserva = (team) => !!team?.motores?.reserva && team.motores.reserva !== (team.motores.padrao || 'agy');
function alertasAbertos(repo, agora, ctx) {
  const porSlug = new Map(ctx.demandas().map((d) => [d.slug, d]));
  // Do alertas.jsonl (que cresce sem parar) fica só o último de cada demanda, agente e código.
  const ultimos = cacheado(join(repo, '.agy-sdlc', 'alertas.jsonl'), (f) => {
    const m = new Map();
    for (const a of lerJsonl(f)) if (TIPO_ALERTA[a.codigo]) m.set(`${a.slug}|${a.agente}|${a.codigo}`, a);
    return [...m.values()];
  }, []);
  const out = [];
  for (const a of ultimos) {
    const tipo = TIPO_ALERTA[a.codigo]; const d = porSlug.get(a.slug);
    if (!tipo || d?.estado !== 'rodando') continue;
    const fim = Math.max(0, ...(Array.isArray(d.historico) ? d.historico : []).map((h) => Date.parse(h?.fim) || 0));
    if (!(Date.parse(a.t) > fim)) continue;
    if (a.codigo === 'cota' && temReserva(ctx.team())) continue;
    if (NOME_SEGURO.test(a.slug) && NOME_SEGURO.test(a.agente) && seguiu(repo, a)) continue;
    out.push({ tipo, gravidade: 'alta', slug: a.slug, marca: `${a.run || ''}/${a.agente || ''}/${a.t}`, titulo: a.agente, detalhe: a.detalhe, desde: a.t });
  }
  return out;
}

// Troca para o motor reserva, volta ao principal e mudança do team.json fora do painel: aviso do último dia, no idioma
// de quem lê (o alerta guarda os dados; o texto sai daqui). Sem push: o reserva funciona, o dono só fica sabendo.
const AVISOS_MOTOR = { reserva: ['troca_motor', 'media'], motor_volta: ['motor_volta', 'baixa'], config_fora: ['config_fora', 'media'] };
/**
 * Várias edições do team.json fora do painel viram um item só, com o saldo do dia: o primeiro "antes" e o último "depois" de
 * cada campo. Campo que voltou ao que era sai; sem saldo, o item some (cada edição continua no eventos.jsonl). A marca é a da
 * última edição: item já visto volta se o arquivo mudar de novo. Registro do painel estragado (origemInvalida) fica à parte.
 */
function juntarMudancasDoTime(avisos) {
  const doTime = avisos.filter((a) => a.codigo === 'config_fora' && !a.dados.origemInvalida && Array.isArray(a.dados.mudancas)).sort((x, y) => (Date.parse(x.t) || 0) - (Date.parse(y.t) || 0));
  if (doTime.length < 2) return avisos;
  const campos = new Map();
  for (const m of doTime.flatMap((a) => a.dados.mudancas)) {
    // "Antes" diferente do último "depois": o painel gravou no meio. O saldo recomeça dali, senão a mudança nova poderia sumir na conta.
    const c = campos.get(m.campo);
    campos.set(m.campo, { campo: m.campo, antes: c && JSON.stringify(c.depois) === JSON.stringify(m.antes) ? c.antes : m.antes, depois: m.depois });
  }
  const mudancas = [...campos.values()].filter((m) => JSON.stringify(m.antes) !== JSON.stringify(m.depois));
  const outros = avisos.filter((a) => !doTime.includes(a));
  return mudancas.length ? [...outros, { ...doTime.at(-1), dados: { mudancas, vezes: doTime.length } }] : outros;
}
function avisosDeMotor(repo, agora, ctx) {
  const lista = cacheado(join(repo, '.agy-sdlc', 'alertas.jsonl'), (f) => lerJsonl(f).filter((a) => AVISOS_MOTOR[a.codigo] && a.dados && typeof a.dados === 'object'), [], 'motor');
  return juntarMudancasDoTime(lista.filter((a) => agora - (Date.parse(a.t) || 0) <= 24 * 60 * MIN)).map((a) => {
    const [tipo, gravidade] = AVISOS_MOTOR[a.codigo];
    const d = a.dados;
    const detalhe = a.codigo === 'config_fora' ? textoConfig(d, ctx.idioma) : a.codigo === 'reserva' ? textoTroca(d, ctx.idioma) : textoVolta(d, ctx.idioma);
    return { tipo, gravidade, slug: a.codigo === 'config_fora' ? null : d.slug, marca: d.origemInvalida ? `${a.t}/registro` : a.t, titulo: a.codigo === 'config_fora' ? 'team.json' : `${d.agente} · ${d.estagio}`, detalhe, desde: a.t, link: a.codigo === 'config_fora' ? '' : undefined };
  });
}

function doDono(repo, agora, ctx) {
  const porSlug = new Map(ctx.demandas().map((d) => [d.slug, d]));
  // F8: o rascunho do batedor já aparece como rascunho_batedor (fonte de batedor-caixa.mjs), não também como intent_rascunho.
  let doBatedor = new Set();
  try { doBatedor = new Set(lerRascunhos(repo).map((r) => r.slug)); } catch { /* sem rascunhos.json */ }
  return suaVez(repo, ctx.demandas()).filter((i) => !(i.tipo === 'intent' && doBatedor.has(i.slug))).map((i) => {
    // Intent de fora do dono (Origem/Sugestão): o link abre o Aprovar do Estúdio (o orquestrador não aprova esses).
    if (i.tipo === 'intent') return { tipo: 'intent_rascunho', gravidade: 'media', slug: i.slug, marca: '', titulo: i.titulo, detalhe: i.foraDoEstudio ? textoCaixa('foraDoEstudio', {}, ctx.idioma) : i.origem || '', desde: mtime(join(repo, 'intent', `${i.slug}.md`)), ...(exigeDono(repo, i.slug) ? { link: `?slug=${i.slug}&aprovar=1` } : {}) };
    if (i.tipo === 'spec') return { tipo: 'spec_por_aprovar', gravidade: 'media', slug: i.slug, marca: '', titulo: i.titulo, desde: mtime(join(repo, 'specs', i.slug, 'SPEC.md')) };
    const d = porSlug.get(i.slug);
    return { tipo: 'entrega_protegida', gravidade: 'media', slug: i.slug, marca: d?.atualizado || '', detalhe: i.base, desde: d?.atualizado };
  });
}

// Registro do vigia: lido uma vez por mudança do arquivo (o portal consulta todos os projetos de uma vez).
const achadosRegistrados = () => cacheado(join(homeAgy(), 'vigia.jsonl'), (f) => lerJsonl(f).filter((r) => r.tipo === 'achado'), []);

// Achado do vigia sem solução: ele já avisou o dono e ainda vê o problema (visto na última volta registrada; vigia lento
// não some com o item, porque a marca da volta também não avança).
// V4 não entra (vem das fontes acima, com o detalhe certo); V6 é passageiro.
function vigia(repo, agora, ctx) {
  if (!ctx.projeto) return [];
  const mem = cacheado(join(homeAgy(), 'vigia-memoria.json'), (f) => lerJson(f, {}) || {}, {})[ctx.projeto];
  const regs = achadosRegistrados().filter((r) => r.projeto === ctx.projeto);
  const out = [];
  for (const [chave, m] of Object.entries(mem?.itens || {})) {
    const codigo = chave.split(':')[0];
    // Marca da volta recente (até 10 min): visto nela = de pé. Sem marca, ou vigia parado há mais tempo: regra dos 5 min.
    const voltaRecente = Number.isFinite(mem.volta) && agora - mem.volta <= 10 * MIN;
    const atual = voltaRecente ? (m?.visto || 0) >= mem.volta : agora - (m?.visto || 0) <= 5 * MIN;
    if (!['V1', 'V2', 'V3', 'V5'].includes(codigo) || !m?.avisado || !atual) continue;
    const r = regs.filter((x) => x.codigo === codigo).pop();
    const erro = codigo === 'V5' || chave.endsWith(':travado') || (m.tentativas || 0) >= 3;
    out.push({ tipo: 'vigia', gravidade: erro ? 'alta' : 'media', marca: `${chave}@${quando(m.desde) || ''}`, titulo: codigo, detalhe: r ? (r.motivoT ? traduzir(r.motivoT, ctx.idioma) : r.motivo) : '', desde: m.desde, link: '' });
  }
  return out;
}

// Demandas do projeto (como ausente.mjs → demandas), com cada pipeline.json em cache. Pipeline ilegível fica de fora.
function demandasCacheadas(repo) {
  const dir = join(repo, 'specs');
  if (!existsSync(dir)) return [];
  const lista = [];
  for (const slug of readdirSync(dir)) {
    try { const d = cacheado(join(dir, slug, 'pipeline.json'), (f) => ({ slug, ...JSON.parse(readFileSync(f, 'utf8')) }), null); if (d && pipelineDoHub(d)) lista.push(d); } catch { /* corrompido */ }
  }
  return lista;
}

const BASE = [pedidoNavegador, paradas, infraEsgotada, tetoRevisao, rodadasEmSerie, alertasAbertos, avisosDeMotor, doDono, vigia];
const fontes = [];

/** Soma uma fonte: fn(repo, agora, ctx) => [{ tipo, gravidade, slug?, marca, titulo, detalhe?, desde?, link? }]. Devolve quem tira. */
export function registrarFonte(fn) {
  fontes.push(fn);
  return () => { const i = fontes.indexOf(fn); if (i >= 0) fontes.splice(i, 1); };
}

// F5: sugestões da revisão que ainda não viraram intent.
registrarFonte((repo) => {
  const dir = join(repo, 'specs');
  if (!existsSync(dir)) return [];
  const out = [];
  for (const slug of readdirSync(dir)) {
    if (!existsSync(join(dir, slug, 'sugestoes.json'))) continue;
    for (const s of listarSugestoes(repo, slug)) if (!s.intent && !s.descartada) out.push({ tipo: 'sugestao', gravidade: 'baixa', slug, marca: s.id, titulo: s.texto, detalhe: s.lente, desde: s.criada });
  }
  return out;
});

// W4: a fundação espera o dono (pergunta fechada sem resposta ou aprovação). Só ele resolve; o orquestrador não decide e o
// laço do ausente não o cobra. Alta, sem cobertura do vigia: vai no push da caixa. Some quando o dono responde e aprova.
registrarFonte(function fundacaoDoDono(repo) {
  const e = esperaDoDono(repo);
  return e ? [{ tipo: e.tipo, gravidade: 'alta', marca: e.desde || e.tipo, titulo: e.situacao, desde: e.desde, link: '' }] : [];
});

// F8: rascunhos do batedor, entregas para conferir (o link abre o diálogo do batedor, com "Tudo certo" e "Achei um
// problema") e o resumo do dia.
for (const f of FONTES_CAIXA) registrarFonte(f);

// W4b: configuração do time (team.json) com mudança por commitar. Só o dono commita `.agy-sdlc/`; sem o commit a entrega é
// barrada (config_base). O item abre o diff na caixa, com o botão que commita. Some quando não há mais diff.
registrarFonte(function teamPorCommitar(repo) {
  const r = revisarTeam(repo);
  if (!r.pendente) return [];
  const marca = createHash('sha256').update(r.diff).digest('hex').slice(0, 12);
  return [{ tipo: 'team_por_commitar', gravidade: 'media', marca, titulo: 'team.json', detalhe: r.valido ? (r.chavesDono.length ? `muda chaves do dono: ${r.chavesDono.join(', ')}` : '') : `inválido: ${r.erros.join('; ')}`, link: '' }];
});

// F7: pausa dos freios em vigor, um item por motivo (limite do dia, bloqueios seguidos, verify da base). Média e sem
// push: o V7 do vigia já avisa. lerPausa só lê (item vencido não entra; quem limpa o arquivo é o hub).
registrarFonte(function pausa(repo, agora) {
  return (lerPausa(repo, agora)?.itens || []).map((i) => ({
    tipo: 'pausa', gravidade: 'media', marca: `${i.tipo}${i.limite ? `.${i.limite}` : ''}@${i.desde || ''}`, titulo: i.motivo, detalhe: i.escopo === 'entregas' ? 'entregas automáticas' : 'tudo', desde: i.desde, link: '',
  }));
});

// E1: o freio de bloqueios seguidos avisa em vez de pausar. Alta e sem cobertura do vigia: vai no push da caixa.
registrarFonte(function bloqueiosAviso(repo, agora) {
  const a = lerBloqueiosAviso(repo);
  if (!a?.desde || agora - Date.parse(a.desde) > 24 * 60 * MIN) return [];
  return [{ tipo: 'bloqueios_aviso', gravidade: 'alta', marca: a.assinatura || a.desde, titulo: `${a.n} demandas seguidas bloqueadas ou esgotadas`, detalhe: (a.slugs || []).join(', '), desde: a.desde, link: '' }];
});

// realpath custa uma ida ao disco por projeto e por consulta: guardado por caminho (pasta que sumiu não entra).
const canonicos = new Map();
const canonico = (p) => {
  const r = resolve(p);
  if (canonicos.has(r)) return canonicos.get(r);
  let c = r; let achou = false;
  try { c = realpathSync.native(r); achou = true; } catch { /* sumiu */ }
  if (process.platform === 'win32') c = c.toLowerCase();
  if (achou) { canonicos.set(r, c); if (canonicos.size > 1000) canonicos.delete(canonicos.keys().next().value); }
  return c;
};
/** Nome do projeto no portal (a memória do vigia é por nome). */
export const nomeDe = (repo) => Object.entries(listarProjetos()).find(([, r]) => canonico(r) === canonico(repo))?.[0] || nomeDoProjeto(repo);

/**
 * Itens do projeto, ordenados. Cada fonte falha sozinha: um arquivo ilegível não esconde o resto.
 * `op.projeto` (nome no portal) e `op.idioma` (texto do vigia) são opcionais; `op.falhas` (lista) recebe o nome da
 * fonte que falhou: com falha, quem chama não poda vistos nem avisados (o item pode ter sumido só da leitura).
 */
export function itensDoProjeto(repo, agora = Date.now(), op = {}) {
  let lista = null; let team;
  const ctx = { projeto: op.projeto ?? nomeDe(repo), idioma: op.idioma, team: () => (team ??= (() => { try { return lerTeam(repo); } catch { op.falhas?.push('team'); return {}; } })()), demandas: () => (lista ??= (() => { try { return demandasCacheadas(repo); } catch { op.falhas?.push('demandas'); return []; } })()) };
  const porId = new Map();
  for (const fn of [...BASE, ...fontes]) {
    let brutos = [];
    try { brutos = fn(repo, agora, ctx) || []; } catch { op.falhas?.push(fn.name || 'fonte'); continue; }
    for (const b of Array.isArray(brutos) ? brutos : []) { const i = normalizar(b); if (i && !porId.has(i.id)) porId.set(i.id, i); }
  }
  return ordenar([...porId.values()]).slice(0, LIMITES.itens);
}

// ---------- vistos e avisados (casca: ~/.agy-sdlc) ----------
const arq = (nome) => join(homeAgy(), nome);
const ler = (nome) => { try { const j = lerJson(arq(nome), {}); return j && typeof j === 'object' ? j : {}; } catch { return {}; } };
const gravar = (nome, j) => { try { gravarJson(arq(nome), j); } catch { /* disco cheio: tenta na próxima */ } };
export const chaveRepo = (repo) => canonico(repo);

/**
 * Mapa { id: quando } do projeto. Id que sumiu é podado (e o arquivo gravado), salvo: `podar: false` (a leitura
 * falhou) ou `ttlMs` (fica até tanto tempo depois da última vez visto; o presente renova a data a cada hora).
 */
export function mapaDoRepo(nome, repo, itens, op = {}) {
  const tudo = ler(nome);
  const fica = podarNoMapa(tudo, chaveRepo(repo), itens, op);
  if (fica.mudou) gravar(nome, tudo);
  return fica.mapa;
}
/** Poda o mapa do projeto `k` dentro de `tudo` (muda `tudo`). Devolve { mapa, mudou }. */
function podarNoMapa(tudo, k, itens, { podar = true, ttlMs = 0, agora = Date.now() } = {}) {
  const atual = tudo[k] || {};
  const ids = new Set(itens.map((i) => i.id));
  const idade = (v) => agora - (Date.parse(v) || 0);
  const renovar = Math.min(60 * MIN, ttlMs / 3); // a data do presente se renova bem antes de o prazo vencer
  const mapa = {}; let mudou = false;
  for (const [id, v] of Object.entries(atual)) {
    if (ids.has(id)) { if (ttlMs && idade(v) > renovar) { mapa[id] = new Date(agora).toISOString(); mudou = true; } else mapa[id] = v; }
    else if (!podar || (ttlMs && idade(v) < ttlMs)) mapa[id] = v;
    else mudou = true;
  }
  if (mudou) { if (Object.keys(mapa).length) tudo[k] = mapa; else delete tudo[k]; }
  return { mapa, mudou };
}
export const existeMapa = (nome) => existsSync(arq(nome));
/** Tira do arquivo os projetos que saíram do registro (`repos` = pastas registradas). */
export function podarRepos(nome, repos) {
  if (!existeMapa(nome)) return;
  const tudo = ler(nome); const fica = new Set(repos.map(chaveRepo));
  const sai = Object.keys(tudo).filter((k) => !fica.has(k));
  if (!sai.length) return;
  for (const k of sai) delete tudo[k];
  gravar(nome, tudo);
}
export function anotarNoRepo(nome, repo, ids, agora = Date.now()) {
  if (!ids.length) return;
  const tudo = ler(nome); const k = chaveRepo(repo);
  tudo[k] = { ...(tudo[k] || {}), ...Object.fromEntries(ids.map((id) => [id, new Date(agora).toISOString()])) };
  gravar(nome, tudo);
}

/** Itens com o campo `visto`. Visto de item que sumiu é esquecido depois da carência (`podar: false` quando a leitura falhou). */
export const comVistos = (repo, itens, { podar = true, agora = Date.now() } = {}) => comVistosDeTodos([{ repo, itens, falhou: !podar }], agora)[0];

/** O mesmo para vários projetos [{ repo, itens, falhou }], lendo e gravando caixa-vistos.json uma vez só. */
export function comVistosDeTodos(lista, agora = Date.now()) {
  const tudo = ler('caixa-vistos.json'); let mudou = false;
  const out = lista.map(({ repo, itens, falhou }) => {
    const r = podarNoMapa(tudo, chaveRepo(repo), itens, { podar: !falhou, ttlMs: CARENCIA_VISTO, agora });
    mudou ||= r.mudou;
    return itens.map((i) => ({ ...i, visto: !!r.mapa[i.id] }));
  });
  if (mudou) gravar('caixa-vistos.json', tudo);
  return out;
}

/** Marca um item como visto. false = o item não existe (ou já sumiu). */
export function marcarVistoNoRepo(repo, id, itens = itensDoProjeto(repo)) {
  if (typeof id !== 'string' || !itens.some((i) => i.id === id)) return false;
  anotarNoRepo('caixa-vistos.json', repo, [id]);
  return true;
}
