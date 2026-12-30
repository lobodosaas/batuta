import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { git } from './git.mjs';
import { mascarar } from './mascarar.mjs';
import { evidenciaDe } from './rodadas.mjs';
import { errosDoEnxame, fasesDoPlano, secaoFases, TAREFA_DA_MAE } from './plano-enxame.mjs';
import { errosDeStories, secaoStories } from './stories.mjs';
import { anexarJsonl, gravarJson, lerJson } from './util.mjs';
import { raizWorktrees } from './worktrees.mjs';

const escaparRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const semTags = (s) => decodificar(String(s).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim());
const decodificar = (s) => String(s).replace(/&nbsp;/gi, '\u00a0').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
const normalizarId = (s) => String(s).trim().toUpperCase();
export { normalizarId };

function atributos(tag) {
  const out = {};
  const texto = tag.replace(/^<\/?[a-z][\w:-]*/i, '').replace(/\/?\s*>$/, '');
  const re = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  let m;
  while ((m = re.exec(texto))) out[m[1].toLowerCase()] = decodificar(m[2] ?? m[3] ?? m[4]);
  return out;
}

function textoDoCodeStatus(tag) {
  const re = /<code\b([^>]*)>([\s\S]*?)<\/code\s*>/gi;
  let m;
  while ((m = re.exec(tag))) {
    if ((atributos(`<code${m[1]}>`).class || '').split(/\s+/).includes('status')) return m[2];
  }
  return '';
}

function itensDaFase(conteudo, erros) {
  const itens = [];
  const liRe = /<li\b([^>]*)>([\s\S]*?)<\/li\s*>/gi;
  let m;
  while ((m = liRe.exec(conteudo))) {
    const at = atributos(`<li${m[1]}>`);
    if (!at['data-id']) erros.push('item sem data-id');
    const id = at['data-id'] ? normalizarId(at['data-id']) : '';
    const tipo = at['data-tipo'] || '';
    const dono = at['data-dono'] || '';
    // Caminhos separados por espaço, quebra de linha, vírgula ou ponto e vírgula, sem vazio nem repetido.
    const arquivos = [...new Set(String(at['data-arquivos'] || '').split(/[\s,;]+/).filter(Boolean))];
    // E5/T8: tarefa sem teste, com motivo (`data-sem-teste="motivo"`). Marca vazia ou sem valor é recusada.
    const semTeste = String(at['data-sem-teste'] || '').trim();
    if (tipo === 'tarefa' && !semTeste && /\bdata-sem-teste\b/i.test(m[1])) erros.push(`tarefa ${id || '(sem id)'} com data-sem-teste sem motivo`);
    if (tipo === 'tarefa' && !dono) erros.push(`tarefa ${id || '(sem id)'} sem data-dono`);
    if (tipo === 'tarefa' && !arquivos.length) erros.push(`tarefa ${id || '(sem id)'} sem data-arquivos`);
    const corpo = m[2];
    const statusRaw = textoDoCodeStatus(corpo);
    const evRe = /<span\b([^>]*)>([\s\S]*?)<\/span\s*>/gi;
    const evid = [];
    let ev;
    while ((ev = evRe.exec(corpo))) {
      const tag = `<span${ev[1]}>`;
      if ((atributos(tag).class || '').split(/\s+/).includes('evid')) evid.push({ run: atributos(tag)['data-run'] || '', texto: semTags(ev[2]) });
    }
    // Só a caixa de status e a evidência saem do texto; os outros <code> viram `crase` (nomes de arquivo, rota, script).
    const texto = semTags(corpo
      .replace(/<code\b([^>]*)>([\s\S]*?)<\/code\s*>/gi, (_, a, dentro) => ((atributos(`<code${a}>`).class || '').split(/\s+/).includes('status') ? '' : `\`${dentro.trim()}\``))
      .replace(/<span\b([^>]*)>[\s\S]*?<\/span\s*>/gi, (todo, a) => ((atributos(`<span${a}>`).class || '').split(/\s+/).includes('evid') ? '' : todo)));
    itens.push({ id, tipo, dono, arquivos, ...(semTeste && tipo === 'tarefa' ? { semTeste } : {}), por: at['data-por'] || '', ...(at['data-prova'] ? { prova: at['data-prova'] } : {}), status: semTags(statusRaw), texto, evid });
  }
  return itens;
}

function secao(html, id) {
  const re = new RegExp(`<section\\b(?=[^>]*\\bid\\s*=\\s*["']${escaparRegExp(id)}["'])[^>]*>([\\s\\S]*?)<\\/section\\s*>`, 'i');
  return comQuebras(re.exec(html)?.[1] || '');
}

/**
 * F37: HTML de uma seção em texto com quebra de linha onde o bloco acaba (título, parágrafo, item, <br>); sem isso
 * "<h2>Objetivo</h2><p>Permitir…</p>" saía "ObjetivoPermitir…" na SPEC. Dentro da linha, espaços se juntam como em semTags.
 */
function comQuebras(html) {
  const marcado = String(html)
    .replace(/<br\s*\/?>/gi, '\u0001')
    .replace(/<\/(?:h[1-6]|p|li|ul|ol|div|section|tr|blockquote|pre|table)\s*>/gi, '\u0001');
  return marcado.replace(/<[^>]*>/g, '').split('\u0001').map((l) => decodificar(l.replace(/\s+/g, ' ').trim())).filter(Boolean).join('\n');
}

/** Lê somente os elementos estruturais do contrato do plano, sem interpretar atributos de outros elementos. */
export function lerPlano(html) {
  const fonte = String(html || '');
  const body = /<body\b([^>]*)>/i.exec(fonte);
  const bodyAttrs = body ? atributos(`<body${body[1]}>`) : {};
  const erros = [];
  const fases = [];
  const faseRe = /<div\b([^>]*)>([\s\S]*?)<\/div\s*>/gi;
  let m;
  const ids = new Set();
  while ((m = faseRe.exec(fonte))) {
    const tag = `<div${m[1]}>`;
    const at = atributos(tag);
    if (!(at.class || '').split(/\s+/).includes('phase')) continue;
    const itens = itensDaFase(m[2], erros);
    for (const item of itens) {
      if (item.id && ids.has(item.id)) erros.push(`data-id repetido: ${item.id}`);
      if (item.id) ids.add(item.id);
    }
    const h2 = /<h2\b[^>]*>([\s\S]*?)<\/h2\s*>/i.exec(m[2])?.[1] || '';
    const depende = [...new Set(String(at['data-depende'] || '').split(/[\s,;]+/).filter(Boolean).map(Number))];
    if (depende.some((d) => !Number.isInteger(d))) erros.push(`fase ${at['data-fase'] || '?'} com data-depende que não é número de fase`);
    fases.push({ n: Number(at['data-fase']) || at['data-fase'] || '', ...(depende.length ? { depende } : {}), status: at['data-status'] || '', story: at['data-story'] || '', titulo: semTags(h2), itens });
  }
  if (!fases.length) erros.push('plano sem fases');
  else if (!fases.some((fase) => fase.itens.length)) erros.push('plano sem itens');
  const titulo = /<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/i.exec(fonte)?.[1] || '';
  return {
    tipoDemanda: /data-tipo-demanda\s*=\s*["']([^"']*)["']/i.exec(fonte)?.[1]?.trim().toLowerCase() || '',
    slug: bodyAttrs['data-slug'] || '', intent: bodyAttrs['data-intent'] || '',
    status: fases.length && fases.every((f) => f.status === 'approved') ? 'approved' : 'draft',
    fases, contrato: secao(fonte, 'contrato'), naoFazer: secao(fonte, 'nao-fazer'),
    objetivo: secao(fonte, 'objetivo'), comportamento: secao(fonte, 'comportamento'), titulo: semTags(titulo), erros,
  };
}

/** Gera hash estável com as caixas e evidências removidas do HTML. */
export function hashDoPlano(html) {
  const neutro = String(html || '')
    .replace(/(<code\b(?=[^>]*\bclass\s*=\s*(?:"[^"]*\bstatus\b[^"]*"|'[^']*\bstatus\b[^']*'))[^>]*>)[\s\S]*?(<\/code\s*>)/gi, '$1$2')
    .replace(/(<span\b(?=[^>]*\bclass\s*=\s*(?:"[^"]*\bevid\b[^"]*"|'[^']*\bevid\b[^']*'))[^>]*>)[\s\S]*?(<\/span\s*>)/gi, '$1$2');
  return createHash('sha256').update(neutro, 'utf8').digest('hex').slice(0, 12);
}

/**
 * Hash do que o arquiteto julga: o do plano sem a marca de aprovação das fases (`data-status`), que o procedimento põe depois da conferência, e com
 * as caixas do contrato no lugar (o `plano gerar` as completa: caixa que faltava não é plano mudado).
 */
// Só os valores conhecidos: outro texto ali fica no hash (o leitor do plano leria uma tarefa escondida entre as aspas).
export const hashDoConteudo = (html) => hashDoPlano(completarCaixas(html).html.replace(/(\bdata-status\s*=\s*)(?:"(?:draft|approved)?"|'(?:draft|approved)?')/gi, '$1""'));

const todosItens = (plano) => (plano?.fases || []).flatMap((f) => f.itens || []);
export function pendenciasDoPlano(plano) {
  return todosItens(plano).filter((i) => i.status !== '[x]' || !i.evid?.length).map((i) => i.id).filter(Boolean);
}

const markdown = (s) => String(s || '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
const itensPorTipo = (p, tipo) => todosItens(p).filter((i) => i.tipo === tipo);
const bloco = (s) => s ? `${s}\n` : '';
// Título da seção sem acento, caixa ou pontuação, para comparar com o que o hub escreve na SPEC.
const normalizarTitulo = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, ' ').replace(/\s+/g, ' ').trim();
// Tira só a primeira linha quando ela repete o título da seção; subtítulo diferente fica.
const semTituloRepetido = (texto, titulo) => {
  const s = String(texto || '');
  const i = s.indexOf('\n');
  const primeira = i < 0 ? s : s.slice(0, i);
  return normalizarTitulo(primeira) === normalizarTitulo(titulo) ? (i < 0 ? '' : s.slice(i + 1)) : s;
};

/** Converte os dados lidos para o formato atual das SPECs e tarefas do hub. */
export function gerarDoPlano(plano, hash) {
  if (plano.erros?.length) throw new Error(`plano inválido: ${plano.erros.join('; ')}`);
  const errosStories = errosDeStories(plano);
  if (errosStories.length) throw new Error(`plano inválido: ${errosStories.join('; ')}`);
  const enxame = plano.tipoDemanda === 'enxame';
  const errosEnxame = enxame ? errosDoEnxame(plano) : [];
  if (errosEnxame.length) throw new Error(`plano inválido: ${errosEnxame.join('; ')}`);
  const tarefasPlano = itensPorTipo(plano, 'tarefa');
  const donos = [...new Set(tarefasPlano.map((t) => t.dono).filter((d) => /^dev-\d+$/.test(d)))].sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)));
  const linha = `<!-- gerado de docs/planos/${plano.slug}/plano.html em ${hash}; não edite -->`;
  // A tarefa do arquiteto entra na tabela: sem ela a revisão lia a mudança na arquitetura como fora do pedido e reprovava.
  const naTabela = [...donos, ...(tarefasPlano.some((t) => t.dono === 'arquiteto') ? ['arquiteto'] : [])];
  const arquivos = naTabela.flatMap((dono) => tarefasPlano.filter((t) => t.dono === dono).flatMap((t) => t.arquivos.map((arquivo) => ({ arquivo, dono, texto: t.texto }))));
  const objetivo = semTituloRepetido(plano.objetivo, 'Objetivo');
  const contrato = semTituloRepetido(plano.contrato, 'Contrato');
  const comportamento = semTituloRepetido(plano.comportamento, 'Comportamento');
  const naoFazer = semTituloRepetido(plano.naoFazer, 'Não fazer');
  const spec = [
    linha, `# SPEC — ${plano.titulo || plano.slug}`, `Status: ${plano.status}`, `Intent: ${plano.intent}`,
    '', '## Objetivo', bloco(objetivo) || plano.titulo || plano.slug, '',
    '## Arquivos e donos', '| Arquivo | Dono | Conteúdo |', '|---|---|---|',
    ...arquivos.map((a) => `| ${a.arquivo} | ${a.dono} | ${markdown(a.texto)} |`), '',
    '## Contrato', bloco(contrato) || 'Conforme descrito no plano.', '',
    '## Comportamento', bloco(comportamento) || 'Conforme descrito no plano.', '',
    '## Não fazer', bloco(naoFazer) || '- Nenhum item especificado.', '',
    '## Critérios de aceite', ...itensPorTipo(plano, 'aceite').map((i) => `- ${i.id} ${i.texto}`), '',
    ...secaoStories(plano),
    ...(enxame ? secaoFases(plano) : []),
    '## Verify', ...itensPorTipo(plano, 'validacao').map((i) => `- ${i.id} (${i.por || 'verify'}): ${i.texto}`), '',
  ].join('\n');
  const tarefasDe = (lista) => Object.fromEntries(donos.filter((dono) => lista.some((t) => t.dono === dono)).map((dono) => {
    const itens = lista.filter((t) => t.dono === dono);
    const listaArquivos = [...new Set(itens.flatMap((t) => t.arquivos))];
    return [dono, [
      linha,
      `# ${dono}: ${itens.map((t) => t.texto).join('; ')}`,
      '', `Arquivos seus (só estes): ${listaArquivos.join(', ')}`,
      '', `Seções da SPEC que você implementa: tarefas ${itens.map((t) => t.id).join(', ')}`,
      '', 'Pronto quando: os itens atribuídos estão implementados e o verify passa.', '',
    ].join('\n')];
  }));
  if (!enxame) return { spec, tarefas: tarefasDe(tarefasPlano) };
  // Enxame: a tarefa de cada dev é da fase dele; a da mãe é só a correção final.
  return { spec, tarefas: { 'dev-1': `${linha}\n${TAREFA_DA_MAE}` }, fases: Object.fromEntries(fasesDoPlano(plano).map((f) => [f.id, tarefasDe(f.tarefas)])) };
}

// ---------------------------------------------------------------- marcas do hub (F5b)
const STATUS_MARCA = ['[]', '[x]', '[f]', '[wip]'];
const escaparHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// Evidência vem de agente (reviewer, tester): texto puro, uma linha, sem segredo, escapado antes de entrar no HTML.
const textoDeEvidencia = (s) => escaparHtml([...mascarar(String(s ?? '').replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replace(/\s+/g, ' ').trim())].slice(0, 400).join(''));

export const arquivoDoPlano = (repo, slug) => join(repo, 'docs', 'planos', slug, 'plano.html');

// O hub guarda o hash do arquivo inteiro a cada marca (e no init e no `plano gerar`). Plano mexido por fora (agente com um
// shell, edição manual depois do init) tem outro hash: nem `marcar`, nem o approve, nem a abertura da próxima fase o aceitam.
const arqHashes = (repo) => join(repo, '.agy-sdlc', 'plano-hash.json');
const hashDoArquivo = (arq) => createHash('sha256').update(readFileSync(arq)).digest('hex');
const arqPipelineDe = (repo, slug) => join(repo, 'specs', slug, 'pipeline.json');
/** Grava o hash em dois lugares (.agy-sdlc/plano-hash.json e p.plano_hash do pipeline.json): apagar ou reescrever um só não desliga a checagem. */
export function registrarHashDoPlano(repo, slug) {
  const arq = arquivoDoPlano(repo, slug);
  if (!existsSync(arq)) return null;
  const hash = hashDoArquivo(arq);
  gravarJson(arqHashes(repo), { ...lerJson(arqHashes(repo), {}), [slug]: hash });
  const pj = lerJson(arqPipelineDe(repo, slug), null);
  if (pj && typeof pj === 'object') gravarJson(arqPipelineDe(repo, slug), { ...pj, plano_hash: hash });
  return hash;
}
/**
 * O plano.html ou o hash dele mudou fora do hub? Com p.plano_hash no pipeline.json (demanda iniciada pelo hub), o arquivo de
 * hash tem de existir e valer o mesmo, e o plano.html tem de bater: ausência ou divergência é alteração. Sem p.plano_hash
 * (demanda antiga), só vale o arquivo de hash, quando existe.
 */
export function planoAlteradoForaDoHub(repo, slug) {
  const arq = arquivoDoPlano(repo, slug);
  if (!existsSync(arq)) return false;
  const doPipeline = lerJson(arqPipelineDe(repo, slug), {})?.plano_hash;
  const doArquivo = lerJson(arqHashes(repo), {})?.[slug];
  const real = hashDoArquivo(arq);
  if (doPipeline) return !doArquivo || doArquivo !== doPipeline || real !== doPipeline;
  return !!doArquivo && real !== doArquivo;
}
/**
 * F27: o plano aprovado conta como autorização da entrega? Só se o plano.html existe, todas as fases estão com
 * data-status="approved", o hash do hub está registrado (init, marca ou `plano gerar`) e o arquivo não mudou depois.
 */
export function planoAprovadoComHash(repo, slug) {
  const arq = arquivoDoPlano(repo, slug);
  if (!existsSync(arq)) return false;
  try {
    if (lerPlano(readFileSync(arq, 'utf8')).status !== 'approved') return false;
    const doArquivo = lerJson(arqHashes(repo), {})?.[slug];
    return !!doArquivo && !planoAlteradoForaDoHub(repo, slug);
  } catch { return false; }
}
export const MSG_PLANO_ALTERADO = 'plano.html ou hash alterado fora do hub: confira o arquivo e rode "agy-hub plano gerar <slug>" para aceitar o conteúdo atual';
const integracaoDe = (repo, slug) => join(raizWorktrees(repo), slug, 'integracao');

function gravarAtomico(arq, texto) {
  mkdirSync(dirname(arq), { recursive: true });
  const tmp = `${arq}.tmp-${process.pid}`;
  writeFileSync(tmp, texto, 'utf8');
  for (let i = 0; ; i++) {
    try { renameSync(tmp, arq); return; } catch (e) {
      if (i >= 20 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) { try { unlinkSync(tmp); } catch { /* já saiu */ } throw e; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
}

/** Troca o texto do primeiro <tag class="classe"> do trecho; null se não houver. O resto do trecho fica byte a byte. */
function trocarTexto(trecho, tag, classe, novo) {
  let achou = false;
  const re = new RegExp(`(<${tag}\\b([^>]*)>)([\\s\\S]*?)(<\\/${tag}\\s*>)`, 'gi');
  const saida = trecho.replace(re, (todo, abre, attrs, _texto, fecha) => {
    if (achou || !(atributos(`<${tag}${attrs}>`).class || '').split(/\s+/).includes(classe)) return todo;
    achou = true;
    return `${abre}${novo}${fecha}`;
  });
  return achou ? saida : null;
}

/**
 * Põe em cada item (`li[data-id]`) a caixa de status e a evidência do contrato, se faltarem. Sem elas o hub não marca nada, e isso só aparecia
 * na aprovação, com a demanda pronta. Devolve { html, ids }: os itens completados; o resto fica byte a byte.
 */
export function completarCaixas(html) {
  const ids = [];
  const novo = String(html || '').replace(/(<li\b([^>]*)>)([\s\S]*?)(<\/li\s*>)/gi, (todo, abre, attrs, corpo, fecha) => {
    const id = atributos(`<li${attrs}>`)['data-id'];
    const semStatus = trocarTexto(corpo, 'code', 'status', '') === null;
    const semEvid = trocarTexto(corpo, 'span', 'evid', '') === null;
    if (!id || (!semStatus && !semEvid)) return todo;
    ids.push(normalizarId(id));
    let c = semStatus ? `<code class="status">[]</code> ${corpo}` : corpo;
    if (semEvid) {
      let posta = false;
      c = c.replace(/<code\b([^>]*)>[\s\S]*?<\/code\s*>/gi, (t, at) => {
        if (posta || !(atributos(`<code${at}>`).class || '').split(/\s+/).includes('status')) return t;
        posta = true;
        return `${t}<span class="evid"></span>`;
      });
    }
    return `${abre}${c}${fecha}`;
  });
  return { html: novo, ids };
}

/**
 * Único escritor das caixas do plano. Troca só o texto de `code.status` e de `span.evid` do `li[data-id=id]`, grava em
 * docs/planos/<slug>/plano.html do repo e, se ele existir lá, da integração (mesmo conteúdo, arquivo temporário + rename)
 * e anexa o evento `marca`. Recusa quando `por` é o dono do item. → { ok, mudou } ou { ok: false, erro }.
 */
export function marcar(repo, slug, id, { status, evidencia = '', run = '', commit = '', por } = {}) {
  if (!STATUS_MARCA.includes(status)) return { ok: false, erro: `status de marca inválido: ${status}` };
  if (!por || typeof por !== 'string') return { ok: false, erro: 'marca sem "por": quem marca precisa ser identificado' };
  const arq = arquivoDoPlano(repo, slug);
  if (!existsSync(arq)) return { ok: false, erro: `falta o plano: ${arq}` };
  if (planoAlteradoForaDoHub(repo, slug)) return { ok: false, erro: MSG_PLANO_ALTERADO };
  const html = readFileSync(arq, 'utf8');
  const alvo = normalizarId(id);
  const liRe = /<li\b([^>]*)>([\s\S]*?)<\/li\s*>/gi;
  let m; let achado = null;
  while ((m = liRe.exec(html))) {
    const at = atributos(`<li${m[1]}>`);
    if (at['data-id'] && normalizarId(at['data-id']) === alvo) { achado = { m, at }; break; }
  }
  if (!achado) return { ok: false, erro: `item ${alvo} não existe no plano` };
  const dono = String(achado.at['data-dono'] || '').trim().toLowerCase();
  if (dono && dono === por.trim().toLowerCase()) return { ok: false, erro: `${por} é o dono do item ${alvo} e não pode marcá-lo` };
  const corpo = achado.m[2];
  const comStatus = trocarTexto(corpo, 'code', 'status', status);
  if (comStatus === null) return { ok: false, erro: `item ${alvo} sem code.status: rode "agy-hub plano gerar ${slug}", que completa as caixas` };
  const novoCorpo = trocarTexto(comStatus, 'span', 'evid', textoDeEvidencia(evidencia));
  if (novoCorpo === null) return { ok: false, erro: `item ${alvo} sem span.evid: rode "agy-hub plano gerar ${slug}", que completa as caixas` };
  const ini = achado.m.index + achado.m[0].indexOf('>') + 1;
  const novo = html.slice(0, ini) + novoCorpo + html.slice(ini + corpo.length);
  const mudou = novo !== html;
  const destinos = [arq, join(integracaoDe(repo, slug), 'docs', 'planos', slug, 'plano.html')].filter((a, i) => i === 0 || existsSync(a));
  for (const d of destinos) {
    if (d === arq && !mudou) continue;
    if (d !== arq && existsSync(d) && readFileSync(d, 'utf8') === novo) continue;
    gravarAtomico(d, novo);
  }
  if (mudou) registrarHashDoPlano(repo, slug);
  if (mudou) anexarJsonl(join(repo, '.agy-sdlc', 'eventos.jsonl'), { slug, tipo: 'marca', id: alvo, status, por, run: run || null, ...(commit ? { commit } : {}) });
  return { ok: true, mudou };
}

const curtoMarca = (s, n = 160) => [...String(s ?? '').replace(/\s+/g, ' ').trim()].slice(0, n).join('');
const itensDa = (plano, fase) => (plano?.fases || []).filter((f) => fase == null || f.n === fase).flatMap((f) => f.itens);
const doTipo = (plano, fase, tipo) => itensDa(plano, fase).filter((i) => i.tipo === tipo);
const deTela = (i) => i.por === 'e2e';
const estaOk = (i) => i.status === '[x]' && i.evid?.length > 0 && i.evid.some((e) => e.texto);

/** Aplica uma lista de marcas, sem nunca derrubar o estágio: erro vira evento `marca_erro`. */
function aplicar(repo, p, marcas) {
  const feitas = [];
  for (const [id, dados] of marcas) {
    try {
      const r = marcar(repo, p.slug, id, dados);
      if (r.ok) feitas.push(id);
      else anexarJsonl(join(repo, '.agy-sdlc', 'eventos.jsonl'), { slug: p.slug, tipo: 'marca_erro', id, motivo: r.erro });
    } catch (e) { anexarJsonl(join(repo, '.agy-sdlc', 'eventos.jsonl'), { slug: p.slug, tipo: 'marca_erro', id, motivo: e.message }); }
  }
  return feitas;
}

const mesmoDev = (g, dono) => g.dono === '*' || g.dono === dono;

/** Commit(s) do dono que tocaram os arquivos da tarefa: { hash, arquivos } ou null. */
function commitDoDono(repo, p, dono, arquivos) {
  const wt = integracaoDe(repo, p.slug);
  const arquiteto = dono === 'arquiteto';
  // Arquiteto: commit do estágio arquitetura (antes do build), buscado desde a base da demanda (o commit_inicial pode ser posterior, gravado por reproduzir).
  const desde = arquiteto ? (p.base || p.commit_inicial) : (p.commit_fase || p.commit_inicial || p.base);
  if (!desde || !arquivos.length) return null;
  const busca = arquiteto ? `docs(${p.slug}): ADR e arquitetura` : `: ${dono} tentativa`;
  const saida = git(wt, ['--literal-pathspecs', 'log', '--no-merges', '--fixed-strings', `--grep=${busca}`, '--name-only', '--format=%x01%h', `${desde}..HEAD`, '--', ...arquivos], { permitirFalha: true });
  if (!saida) return null;
  const blocos = saida.split('\x01').map((b) => b.trim()).filter(Boolean);
  if (!blocos.length) return null;
  const tocados = [...new Set(blocos.flatMap((b) => b.split(/\r?\n/).slice(1).map((l) => l.trim()).filter(Boolean)))];
  return tocados.length ? { hash: blocos[0].split(/\r?\n/)[0].trim(), arquivos: tocados } : null;
}

/** Fim do build: as T dos devs que construíram ficam `[wip]` (em revisão), com o commit do dono. */
export function marcasDoBuild(repo, p, { plano, fase = null, detalhes = [], run = '' } = {}) {
  if (!plano) return [];
  const porDev = new Map((detalhes || []).filter((d) => d.commit).map((d) => [d.dev, d]));
  const marcas = doTipo(plano, fase, 'tarefa').filter((t) => porDev.has(t.dono) && t.status !== '[x]').map((t) => {
    const d = porDev.get(t.dono);
    return [t.id, { status: '[wip]', por: 'hub', evidencia: `${String(d.commit).slice(0, 8)} · ${(d.arquivos || []).slice(0, 6).join(', ') || t.arquivos.join(', ')} · aguardando revisão`, run, commit: d.commit }];
  });
  return aplicar(repo, p, marcas);
}

/** V de verify: o hub rodou o verify da integração e ele passou. */
export function marcasDoVerify(repo, p, { plano, fase = null, cmd = '', log = '', run = '' } = {}) {
  if (!plano || !cmd) return [];
  const marcas = doTipo(plano, fase, 'validacao').filter((v) => v.por === 'verify' && !(v.status === '[x]' && v.evid?.length)).map((v) => [v.id, { status: '[x]', por: 'hub', evidencia: `${curtoMarca(cmd, 120)} · exit 0 · ${log}`, run }]);
  return aplicar(repo, p, marcas);
}

/**
 * Review: o item `ok` do reviewer com arquivo:linha marca o A (não o de tela: esse é do e2e); falha marca `[f]`.
 * Com `pass`, a T de cada dono vira `[x]` se um commit dele tocou os arquivos da tarefa e o verify da integração passou.
 */
export function marcasDoReview(repo, p, { plano, fase = null, resultado, itens = [], run = '', verifyPassou = false } = {}) {
  if (!plano) return [];
  const porId = new Map((itens || []).filter((i) => i && i.id).map((i) => [normalizarId(i.id), i]));
  const marcas = [];
  for (const a of doTipo(plano, fase, 'aceite')) {
    const it = porId.get(a.id);
    if (!it) continue;
    const ev = evidenciaDe(it.evidencia);
    if (it.status === 'ok' && !deTela(a) && ev.arquivo && ev.linha) marcas.push([a.id, { status: '[x]', por: 'reviewer', evidencia: `${ev.arquivo}:${ev.linha} · ${run}`, run }]);
    else if (it.status === 'falha') marcas.push([a.id, { status: '[f]', por: 'reviewer', evidencia: `${curtoMarca(it.evidencia || it.descricao || 'reprovado')} · ${run}`, run }]);
  }
  if (resultado === 'pass' && verifyPassou) {
    for (const t of doTipo(plano, fase, 'tarefa')) {
      if (estaOk(t)) continue;
      const c = commitDoDono(repo, p, t.dono, t.arquivos);
      if (c) marcas.push([t.id, { status: '[x]', por: 'hub', evidencia: `${c.hash} · ${c.arquivos.slice(0, 6).join(', ')} · verify ok`, run, commit: c.hash }]);
      else anexarJsonl(join(repo, '.agy-sdlc', 'eventos.jsonl'), { slug: p.slug, tipo: 'marca_erro', id: t.id, motivo: `nenhum commit de ${t.dono} tocou ${t.arquivos.join(', ')}: confira data-arquivos no plano` });
    }
  }
  return aplicar(repo, p, marcas);
}

/** E2E: o tester confirma o A de tela (`ok`) ou o devolve `[f]` com o que viu; o V `e2e` fecha quando o e2e passa. */
export function marcasDoE2e(repo, p, { plano, fase = null, resultado, criterios = [], run = '' } = {}) {
  if (!plano) return [];
  const porId = new Map((criterios || []).filter((c) => c && c.id).map((c) => [normalizarId(c.id), c]));
  const marcas = [];
  for (const a of doTipo(plano, fase, 'aceite')) {
    const c = porId.get(a.id);
    if (!c) continue;
    if (c.status === 'ok' && deTela(a)) marcas.push([a.id, { status: '[x]', por: 'tester', evidencia: `${curtoMarca(c.observado || 'confirmado na tela')} · ${run}`, run }]);
    else if (c.status === 'falha') marcas.push([a.id, { status: '[f]', por: 'tester', evidencia: `${curtoMarca(c.observado || 'falhou')} · ${run}`, run }]);
  }
  if (resultado === 'pass') {
    for (const v of doTipo(plano, fase, 'validacao').filter((x) => x.por === 'e2e' && !(x.status === '[x]' && x.evid?.length))) marcas.push([v.id, { status: '[x]', por: 'hub', evidencia: `e2e · exit 0 · specs/${p.slug}/runs/${run}`, run }]);
  }
  return aplicar(repo, p, marcas);
}

/** Reprovação: os A ligados aos gaps viram `[f]` (por quem reprovou) e as T dos devs que voltam viram `[wip]` (pelo hub). */
export function devolverReprovados(repo, p, { plano, fase = null, gaps = [], run = '', por = 'reviewer' } = {}) {
  if (!plano) return [];
  const lista = Array.isArray(gaps) ? gaps : [];
  const marcas = [];
  for (const a of doTipo(plano, fase, 'aceite')) {
    const g = lista.find((x) => x.criterio && normalizarId(x.criterio) === a.id);
    if (g) marcas.push([a.id, { status: '[f]', por, evidencia: `${curtoMarca(g.evidencia || g.descricao || 'reprovado')} · ${run}`, run }]);
  }
  for (const t of doTipo(plano, fase, 'tarefa')) {
    const g = lista.find((x) => mesmoDev(x, t.dono));
    if (g) marcas.push([t.id, { status: '[wip]', por: 'hub', evidencia: `volta ao build · ${curtoMarca(g.descricao || 'reprovado', 120)} · ${run}`, run }]);
  }
  return aplicar(repo, p, marcas);
}
