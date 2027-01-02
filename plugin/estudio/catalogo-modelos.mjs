// Os modelos de cada ferramenta com o nome que ela mesma mostra ("DeepSeek V4.1 Flash 1214", e não `opencode-go/deepseek-v4.1-flash`). Tudo é
// lido da ferramenta instalada: nome escrito à mão aqui ficaria velho no próximo lançamento.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { NIVEIS, separarSufixoAgy } from '../hub/lib/motores.mjs';

const MODELO = /^[A-Za-z0-9][\w.\/:-]{0,119}$/;
const texto = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 80) : null);

/** `agy models` ("id<TAB>Nome (Nível)") → { id: nome }, com o modelo base sem o nível junto. */
export function nomesDoAgy(saida) {
  const nomes = {};
  for (const linha of String(saida || '').split(/\r?\n/)) {
    const [, id, nome] = /^\s*(\S+)\s+(\S.*?)\s*$/.exec(linha) || [];
    if (!id || !MODELO.test(id) || /^fetching$/i.test(id)) continue;
    nomes[id] = nome.slice(0, 80);
    const { base, esforco } = separarSufixoAgy(id);
    if (esforco) nomes[base] ||= nome.replace(/\s*\([^()]*\)$/, '').slice(0, 80);
  }
  return nomes;
}

/** O cache de modelos do Codex (`display_name`) → { slug: nome }. */
export function nomesDoCodex(home = process.env.CODEX_HOME || join(homedir(), '.codex')) {
  try {
    const lista = JSON.parse(readFileSync(join(home, 'models_cache.json'), 'utf8'))?.models;
    return Object.fromEntries((Array.isArray(lista) ? lista : []).map((m) => [m?.slug, texto(m?.display_name)]).filter(([id, n]) => typeof id === 'string' && n));
  } catch { return {}; }
}

const FAMILIAS = ['opus', 'sonnet', 'haiku', 'fable'];
const maiuscula = (s) => s[0].toUpperCase() + s.slice(1);
/**
 * Claude Code: os modelos que esta instalação conhece (as chaves do cache de preços em `~/.claude.json`), só os da geração mais nova, do mais
 * novo para o mais velho em cada família. → [{ id, nome }]
 */
export function modelosDoClaude(arq = join(process.env.CLAUDE_CONFIG_DIR || homedir(), '.claude.json')) {
  let ids = [];
  try { ids = Object.keys(JSON.parse(readFileSync(arq, 'utf8'))?.additionalModelCostsCache || {}); } catch { return []; }
  const lidos = ids.map((id) => ({ id, m: /^claude-(opus|sonnet|haiku|fable)-(\d{1,2})(?:-(\d{1,2}))?$/.exec(id) })).filter((x) => x.m)
    .map(({ id, m }) => ({ id, familia: m[1], maior: Number(m[2]), menor: Number(m[3] || 0), nome: `Claude ${maiuscula(m[1])} ${m[2]}${m[3] ? `.${m[3]}` : ''}` }));
  const geracao = Math.max(0, ...lidos.map((x) => x.maior));
  return lidos.filter((x) => x.maior === geracao).sort((a, b) => b.menor - a.menor || FAMILIAS.indexOf(a.familia) - FAMILIAS.indexOf(b.familia)).map(({ id, nome }) => ({ id, nome }));
}
/** Apelidos do Claude Code: ele os resolve para o modelo mais novo da família. */
export const nomesDosApelidos = () => Object.fromEntries(FAMILIAS.map((f) => [f, `Claude ${maiuscula(f)}`]));

/** Ordem na lista: OpenCode, OpenCode Go e depois os outros provedores. */
const ordemDoProvedor = (id) => (id.startsWith('opencode/') ? 0 : id.startsWith('opencode-go/') ? 1 : 2);
const doJson = (saida) => { try { const j = JSON.parse(saida); return Array.isArray(j) ? j : Array.isArray(j?.data) ? j.data : []; } catch { return []; } };
/**
 * `opencode api GET /api/model` e `/api/provider` (OpenCode 2.x) → { ids, nomes, niveis, provedores }. O `models --verbose`, de onde vinham os
 * níveis de esforço, não existe mais no 2.6. Sem resposta, `ids` vem vazio e vale o caminho antigo.
 */
export function catalogoOpencode(modelos, provedores) {
  const r = { ids: [], nomes: {}, niveis: {}, provedores: {} };
  for (const m of doJson(modelos)) {
    const id = `${m?.providerID}/${m?.id}`;
    if (!texto(m?.providerID) || !texto(m?.id) || !MODELO.test(id) || m.enabled === false || r.niveis[id]) continue;
    r.ids.push(id);
    r.nomes[id] = texto(m.name) || m.id;
    r.niveis[id] = NIVEIS.filter((n) => (Array.isArray(m.variants) ? m.variants : []).some((v) => v?.id === n));
  }
  r.ids.sort((a, b) => ordemDoProvedor(a) - ordemDoProvedor(b)); // os do próprio OpenCode primeiro
  for (const p of doJson(provedores)) if (texto(p?.id) && texto(p?.name)) r.provedores[p.id] = texto(p.name);
  return r;
}

/**
 * Lê o catálogo do OpenCode. Dois Estúdios abrindo juntos (PC ligando) pegam o serviço dele ainda subindo: a resposta vem vazia, então tenta
 * de novo. `rodar(args)` devolve a saída, ou null quando o OpenCode não está instalado.
 */
export async function lerCatalogoOpencode(rodar, { tentativas = 3, esperaMs = 1500 } = {}) {
  for (let i = 1; ; i++) {
    const [modelos, provedores] = await Promise.all([rodar(['api', 'GET', '/api/model']), rodar(['api', 'GET', '/api/provider'])]);
    const c = catalogoOpencode(modelos, provedores);
    if (c.ids.length || modelos === null || i >= tentativas) return c;
    await new Promise((r) => setTimeout(r, esperaMs));
  }
}
/** Por quanto tempo a lista vale (ms). Sem os níveis do OpenCode ela saiu pela metade: 15 s, para a próxima abertura do painel ler de novo. */
export const validadeDoCatalogo = (lista, { temOpencode = true } = {}) => (temOpencode && !Object.keys(lista?.niveis?.opencode || {}).length ? 15000 : 600000);
