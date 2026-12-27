// Origem das mudanças de motor, modelo, esforço e execução no team.json (D4). O painel do Estúdio grava, junto com o
// team.json, a impressão do que gravou em .agy-sdlc/team-origem.json. O hub confere a cada estágio: impressão
// diferente da última conhecida é mudança feita fora do painel (à mão, pelo orquestrador no modo ausente...). Não é
// proibida: vira um alerta (caixa nos 3 idiomas, orquestrador) e um registro no eventos.jsonl, com o antes e o depois.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { alertarRepo } from './alertas.mjs';
import { evento } from './pipeline.mjs';
import { homeAgy } from './projetos.mjs';
import { agora, comTrava, gravarJson, lerJson } from './util.mjs';

export const CAMPOS_CONFIG = ['motores', 'modelos', 'esforco', 'execucao'];
const arqOrigem = (repo) => join(repo, '.agy-sdlc', 'team-origem.json');
const arqTeam = (repo) => join(repo, '.agy-sdlc', 'team.json');

const ordenado = (v) => (Array.isArray(v) ? v.map(ordenado) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, ordenado(v[k])])) : v);
/** Só os campos que escolhem motor, modelo, esforço e execução. */
export const configDe = (t) => Object.fromEntries(CAMPOS_CONFIG.map((k) => [k, t?.[k] ?? null]));
export const impressaoConfig = (t) => createHash('sha256').update(JSON.stringify(ordenado(configDe(t)))).digest('hex').slice(0, 16);

/** Folhas do objeto com o caminho ("modelos.opencode.padrao"); lista e valor simples são folha. */
function folhas(v, prefixo, out) {
  if (v && typeof v === 'object' && !Array.isArray(v)) { for (const [k, x] of Object.entries(v)) folhas(x, prefixo ? `${prefixo}.${k}` : k, out); return out; }
  if (prefixo && v !== null && v !== undefined) out.set(prefixo, v);
  return out;
}
/** Diferenças entre duas configurações: [{ campo, antes, depois }], em ordem de campo. */
export function diferencas(antes, depois) {
  const a = folhas(configDe(antes), '', new Map());
  const d = folhas(configDe(depois), '', new Map());
  return [...new Set([...a.keys(), ...d.keys()])].sort()
    .filter((k) => JSON.stringify(a.get(k)) !== JSON.stringify(d.get(k)))
    .map((k) => ({ campo: k, antes: a.get(k) ?? null, depois: d.get(k) ?? null }));
}

/**
 * O painel grava: a impressão do novo e a do anterior. O anterior vale só enquanto o painel grava o team.json: até o
 * hub ler o novo (aí sai) e por no máximo ANTERIOR_MS. Voltar ao anterior à mão depois disso é mudança de fora.
 */
export const ANTERIOR_MS = 10000;
export function registrarOrigem(repo, novo, anterior = null) {
  comTrava(arqOrigem(repo), () => gravarJson(arqOrigem(repo), { hash: impressaoConfig(novo), arquivo: impressaoArquivo(novo), config: configDe(novo), anterior: anterior ? impressaoConfig(anterior) : null, origem: 'painel', t: agora() }), { esperar: true });
}
/** Impressão do team.json inteiro (o painel também grava campos fora da config: estudio, limites, e2e). */
export const impressaoArquivo = (t) => createHash('sha256').update(JSON.stringify(ordenado(t))).digest('hex').slice(0, 16);

/**
 * O team.json de `dir` é exatamente o que o painel do Estúdio gravou? Registro com origem 'painel' e as duas impressões
 * (config e arquivo inteiro) batendo. Mudança fora do painel vira origem 'fora' (conferirOrigem) ou muda a impressão do
 * arquivo: aí não. Só leitura; quem decide commitar é a entrega.
 */
export function timeDoPainel(dir) {
  let t, o;
  try { t = lerJson(arqTeam(dir), null); o = lerJson(arqOrigem(dir), null); } catch { return false; }
  if (!t || typeof t !== 'object' || !o || typeof o !== 'object') return false;
  return o.origem === 'painel' && o.hash === impressaoConfig(t) && typeof o.arquivo === 'string' && o.arquivo === impressaoArquivo(t);
}

const TEXTOS = { pt: 'team.json mudou fora do painel: {lista}', en: 'team.json changed outside the panel: {lista}', es: 'team.json cambió fuera del panel: {lista}' };
const INVALIDA = {
  pt: 'team-origem.json (o registro do painel) foi apagado ou estragado fora do hub; configuração atual: {lista}',
  en: 'team-origem.json (the panel record) was erased or corrupted outside the hub; current settings: {lista}',
  es: 'team-origem.json (el registro del panel) fue borrado o dañado fuera del hub; configuración actual: {lista}',
};
const VEZES = { pt: ' ({n} edições nas últimas 24 h; aqui está o saldo)', en: ' ({n} edits in the last 24 h; this is the net change)', es: ' ({n} ediciones en las últimas 24 h; aquí está el saldo)' };
const valor = (v) => (v === null || v === undefined ? '—' : typeof v === 'string' ? v : JSON.stringify(v));
/** Texto do alerta no idioma (pt, en, es; outro cai no pt). */
export function textoConfig(d, idioma = 'pt') {
  const lista = (d?.mudancas || []).map((m) => `${m.campo}: ${valor(m.antes)} → ${valor(m.depois)}`).join('; ');
  const t = d?.origemInvalida ? INVALIDA : TEXTOS;
  const vezes = d?.vezes > 1 ? (VEZES[idioma] || VEZES.pt).replace('{n}', d.vezes) : '';
  return (t[idioma] || t.pt).replace('{lista}', () => lista) + vezes;
}

/**
 * Confere o team.json contra a última origem conhecida. Primeira vez: só guarda a base. Mudou fora do painel: guarda a
 * nova base, registra e alerta uma vez; devolve as mudanças. Sem mudança (ou do painel): null.
 */
// Marca da base fora do projeto (homeAgy()/origens/<hash do caminho do repo>.json): apagar o eventos.jsonl e o origem
// juntos não faz o hub voltar à primeira leitura. O evento config_base fica como registro.
function arqMarcaBase(repo) {
  let c = resolve(repo);
  try { c = realpathSync.native(c); } catch { /* sumiu: o caminho como veio */ }
  if (process.platform === 'win32') c = c.toLowerCase();
  return join(homeAgy(), 'origens', `${createHash('sha256').update(c).digest('hex').slice(0, 24)}.json`);
}
/** O projeto já teve a base da origem gravada (marca em homeAgy ou evento config_base no eventos.jsonl)? */
function jaTeveBase(repo) {
  if (existsSync(arqMarcaBase(repo))) return true;
  try { return readFileSync(join(repo, '.agy-sdlc', 'eventos.jsonl'), 'utf8').includes('"tipo":"config_base"'); } catch { return false; }
}

export function conferirOrigem(repo, agora_ = Date.now()) {
  return comTrava(arqOrigem(repo), () => conferirSemTrava(repo, agora_), { esperar: true });
}
function conferirSemTrava(repo, agora_) {
  let t;
  try { t = lerJson(arqTeam(repo), null); } catch { return null; } // team.json ilegível: quem lê o team reclama
  if (!t || typeof t !== 'object') return null;
  const hash = impressaoConfig(t);
  let o = null;
  try { o = lerJson(arqOrigem(repo), null); } catch { o = undefined; }
  // Registro que existe mas não é um registro (esvaziado, estragado), ou que sumiu depois da primeira base (o evento
  // config_base fica no eventos.jsonl do projeto): alguém mexeu fora do hub. Alerta, não base nova.
  const existe = existsSync(arqOrigem(repo));
  const invalida = existe ? !(o && typeof o === 'object' && !Array.isArray(o) && typeof o.hash === 'string') : jaTeveBase(repo);
  if (invalida) o = null;
  if (o && o.hash === hash) {
    if (o.anterior) gravarJson(arqOrigem(repo), { ...o, anterior: null }); // o painel terminou: o anterior não vale mais
    return null;
  }
  if (o && o.anterior === hash && agora_ - (Date.parse(o.t) || 0) <= ANTERIOR_MS) return null;
  gravarJson(arqOrigem(repo), { hash, config: configDe(t), anterior: null, origem: o || invalida ? 'fora' : 'base', t: agora() });
  if (!o && !invalida) {
    evento(repo, { tipo: 'config_base', hash });
    try { gravarJson(arqMarcaBase(repo), { repo: resolve(repo), t: agora() }); } catch { /* sem home gravável: fica o evento */ }
    return null;
  }
  if (!invalida && !o?.config) return null;
  const mudancas = diferencas(invalida ? {} : o.config, t);
  if (!mudancas.length) return null;
  const dados = invalida ? { mudancas, origemInvalida: true } : { mudancas };
  evento(repo, { tipo: 'config_fora', ...dados });
  // `em`: cada mudança é um aviso. Sem isso, trocar, voltar e trocar de novo em 10 min parecia repetição e o último não entrava.
  alertarRepo(repo, 'config_fora', textoConfig(dados, 'pt'), '-', { dados: { ...dados, em: `${agora()}#${Math.random().toString(36).slice(2, 8)}` } });
  return mudancas;
}
