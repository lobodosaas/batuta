// Freios: limites que o código aplica, não o agente. Área protegida só o dono entrega, o dia tem teto, o hub pausa
// sozinho e a parada pode esperar o trabalho em andamento terminar.
//   team.json → "protegidos": ["**/auth/**", ...]   somam aos SEMPRE_PROTEGIDOS (sem como desligar)
//   team.json → "limites": { demandas_dia, entregas_auto_dia, sessoes_dia, horas_agente_dia }   0 = sem limite
//   team.json → "fuso": "America/Sao_Paulo"   opcional; sem ele, o dia é o local da máquina
//   .agy-sdlc/pausa.json   { itens: [{ tipo, motivo, desde, escopo: 'tudo'|'entregas', dia?, ate? }] }   pausa do hub
//   .agy-sdlc/parada.json  { desde, modo: 'dreno'|'imediata'|'parado', motivo, limite_em?, ficou? }    parada geral
// O vigia (F2) lê parada.json: paradaBloqueiaReligar diz quando não religar (no dreno, religa).
import { casaGlob } from './limite-papel.mjs';
import { existsSync, readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { demandas, estagioRodando, lerTrava } from './ausente.mjs';
import { git } from './git.mjs';
import { exigirDono } from './dono-sessao.mjs';
import { alertarRepo } from './alertas.mjs';
import { criarIntentRascunho } from './gatilhos.mjs';
import { limparWorktrees, prepararWorktreeSync, raizWorktrees } from './worktrees.mjs';
import { evento, lerTeam } from './pipeline.mjs';
import { extrairFalhas, falhaDeCarga } from './verify-falhas.mjs';
import { TRAVA_PRESA_MS, comTrava, gravarJson, lerJson, lerJsonl } from './util.mjs';
import { lerVisao } from './visao.mjs';

/** Sempre protegidos: a configuração do time, as regras dos agentes (em qualquer pasta: subprojeto também tem) e a licença. */
export const SEMPRE_PROTEGIDOS = ['.agy-sdlc/**', '**/.claude/**', '**/CLAUDE.md', '**/AGENTS.md', 'LICENSE*', 'COPYING*', 'NOTICE*', 'VISION.md', 'docs/planos/**/plano.html', 'docs/arquitetura/**'];
export const LIMITES = ['demandas_dia', 'entregas_auto_dia', 'sessoes_dia', 'horas_agente_dia'];
export const LIMITES_PADRAO = Object.fromEntries(LIMITES.map((k) => [k, 0]));
/** Demandas seguidas bloqueadas ou esgotadas que pausam o hub. */
export const BLOQUEIOS_PAUSA = 3;

// ---------------------------------------------------------------- áreas protegidas
/** Trecho de glob → trecho de RegExp (sem âncoras). `{a,b}` vira alternativa (sem aninhar). */
function traduzirGlob(g) {
  let r = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*' && g[i + 1] === '*') {
      const antes = i === 0 || g[i - 1] === '/';
      const depois = g[i + 2] === '/';
      if (antes && depois) { r += '(?:.*/)?'; i += 2; continue; }
      r += '.*'; i += 1; continue;
    }
    if (c === '{') {
      const fim = g.indexOf('}', i);
      if (fim > i) { r += `(?:${g.slice(i + 1, fim).split(',').map(traduzirGlob).join('|')})`; i = fim; continue; }
    }
    if (c === '*') r += '[^/]*';
    else if (c === '?') r += '[^/]';
    else r += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return r;
}

/**
 * Glob → RegExp sem diferenciar maiúsculas, ancorada na raiz do repo. `**\/` é zero ou mais pastas, `/**` no fim é
 * tudo abaixo, `*` não passa de `/`, `?` é um caractere, `{a,b}` é um ou outro. Barra invertida vira barra.
 * Padrão sem curinga (`src/auth`, `db/`) vale para o arquivo e para tudo abaixo dele, como pasta.
 */
export function globParaRegex(glob) {
  const g = String(glob).trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
  const comoPasta = !/[*?{]/.test(g) || g.endsWith('/');
  return new RegExp(`^${traduzirGlob(g.replace(/\/+$/, ''))}${comoPasta ? '(?:/.*)?' : ''}$`, 'i');
}

/** Problema de sintaxe num padrão protegido (chave aberta, fechada sobrando ou aninhada), ou null. */
export function erroDoGlob(glob) {
  let aberta = false;
  for (const c of String(glob)) {
    if (c === '{') { if (aberta) return 'chaves aninhadas não são suportadas'; aberta = true; }
    if (c === '}') { if (!aberta) return 'chave fechada sem abrir'; aberta = false; }
  }
  return aberta ? 'chave aberta sem fechar' : null;
}

const lerTexto = (arq) => readFileSync(arq, 'utf8');
/** JSON ilegível conta como ausente: um arquivo estragado não pode travar o hub. */
const lerSeguro = (arq) => { try { return lerJson(arq, null); } catch { return null; } };
const normCaminho = (p) => String(p).replace(/\\/g, '/').replace(/^\.\//, '');

/** Temas da seção "Áreas protegidas" da visão (VISION.md) e os globs de cada um. */
export const TEMAS = {
  auth: ['**/auth/**', '**/*auth*.*', '**/login/**', '**/session*/**'],
  pagamentos: ['**/payment*/**', '**/*payment*.*', '**/billing/**', '**/checkout/**', '**/pagamento*/**', '**/stripe/**'],
  migracoes: ['**/migrations/**', '**/migration/**', '**/migrate/**', '**/*.sql', '**/prisma/schema.prisma'],
  infraestrutura: ['.github/**', '.gitlab-ci.yml', '**/Dockerfile*', '**/docker-compose*', '**/compose.y*ml', '**/*.tf', '**/terraform/**', '**/k8s/**', '**/helm/**', '**/infra/**'],
  licenca: ['**/LICENSE*', '**/COPYING*', '**/NOTICE*'],
};
const APELIDOS = {
  auth: ['auth', 'autenticacao', 'authentication', 'autenticacion', 'login'],
  pagamentos: ['pagamentos', 'pagamento', 'payments', 'payment', 'pagos', 'billing', 'cobranca'],
  migracoes: ['migracoes', 'migracao', 'migrations', 'migration', 'migraciones', 'banco de dados'],
  infraestrutura: ['infraestrutura', 'infra', 'infrastructure', 'infraestructura', 'ci', 'deploy'],
  licenca: ['licenca', 'license', 'licencia', 'licencas', 'licenses'],
};
const temaDe = (t) => {
  const n = t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[.:;,]+$/, '').trim();
  return Object.keys(APELIDOS).find((k) => APELIDOS[k].includes(n)) || null;
};

const MOTIVO_NAO_CAMINHO = 'não é caminho de arquivo; vale como regra da arquitetura, conferida na revisão';
const pareceCaminho = (g) => /[/*{]|\.[A-Za-z_]/.test(g) && !/^[\d.]+(?::\d+)?$/.test(g) && !/\s/.test(g) && g.length <= 300;

const RAIZ_DO_CODIGO = /^(?:\.\/)?(?:\*\*|(?:src|app|lib|source|packages|pages|components|server|client|tests?|spec|__tests__)\/\*\*)(?:\/\*)?$/i;
/**
 * Áreas que cobrem o código todo: cada entrega que toca área protegida espera o dono, então proteger `src/**` para a fábrica.
 * Ampla = raiz de código ou de teste inteira, ou glob que pega metade ou mais dos arquivos versionados do projeto (`arquivos`).
 */
export function areasAmplas(areas, arquivos = []) {
  const codigo = arquivos.filter((a) => !/^(?:docs|intent|specs|\.agy-sdlc|\.github)\/|\.md$/i.test(a));
  return areas.filter((g) => RAIZ_DO_CODIGO.test(g) || (codigo.length >= 6 && codigo.filter((a) => casaGlob(g, a)).length * 2 >= codigo.length));
}

/** Cada linha da seção vira globs (tema conhecido, caminho entre crases, ou o primeiro token antes da explicação) ou sai como ignorada, com o motivo. */
function analisarAreas(visao) {
  const areas = [];
  const ignoradas = [];
  for (const bruta of String(visao?.secoes?.protegidas || '').split('\n')) {
    const linha = bruta.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').trim();
    if (!linha || /^nenhuma(?:\s+(?:por\s+(?:enquanto|ora)|no\s+momento|ainda))?\s*[.;]?$/i.test(linha)) continue; // a linha inteira: o projeto não protege nada
    const tema = temaDe(linha.replace(/`/g, ''));
    if (tema) { areas.push(...TEMAS[tema]); continue; }
    const crases = [...linha.matchAll(/`([^`]+)`/g)].map((m) => m[1].trim());
    // Sem crase, o primeiro token antes da explicação (" — ", " - ", ":", " #", " (").
    const cands = crases.length ? crases : [linha.split(/\s+[—–-]\s+|\s+#|:(?:\s|$)|\s+\(/)[0].trim()];
    let achou = false;
    let motivo = MOTIVO_NAO_CAMINHO;
    for (const c of cands) {
      const t = temaDe(c);
      if (t) { areas.push(...TEMAS[t]); achou = true; continue; }
      if (!pareceCaminho(c)) continue;
      const erro = erroDoGlob(c);
      if (erro) { motivo = `glob inválido (${c}): ${erro}`; continue; }
      areas.push(c); achou = true;
    }
    if (!achou) ignoradas.push({ linha: linha.slice(0, 200), motivo });
  }
  return { areas: [...new Set(areas)], ignoradas };
}

/**
 * Globs das "Áreas protegidas" da visão. Por linha: tema conhecido vira os globs dele; caminhos entre crases (vários por
 * linha) valem como glob; sem crase, vale o primeiro token antes da explicação. O que não vira glob nem tema fica de fora
 * (veja `areasIgnoradasDaVisao`).
 */
export const areasDaVisao = (visao) => analisarAreas(visao).areas;

/** Linhas da seção Áreas protegidas que não viraram glob nem tema, com o motivo: o dono precisa saber que não protegem nada. */
export const areasIgnoradasDaVisao = (visao) => analisarAreas(visao).ignoradas;

/** Aviso em texto para o dono quando há linhas ignoradas; null quando todas valem. */
export function avisoAreasIgnoradas(ignoradas) {
  if (!ignoradas?.length) return null;
  return `${ignoradas.length} linha(s) de Áreas protegidas não protegem nada (não viraram caminho): ${ignoradas.map((i) => `"${i.linha}" (${i.motivo})`).join('; ')}`;
}

/** Padrões que valem no projeto: os sempre protegidos, os do team.json (texto não vazio) e, com `repo`, os da visão. */
export function protegidosDe(team, repo = null) {
  const doTime = Array.isArray(team?.protegidos) ? team.protegidos.filter((x) => typeof x === 'string' && x.trim()) : [];
  const daVisao = repo ? areasDaVisao(lerVisao(repo)) : [];
  return [...new Set([...SEMPRE_PROTEGIDOS, ...doTime, ...daVisao])];
}

/**
 * Arquivos que a branch muda em relação à base (desde o ponto em comum). Renomeado conta no caminho antigo e no novo:
 * tirar um arquivo da pasta protegida também mexe nela. `branch` pode ser qualquer ref (HEAD na integração).
 */
export function tocados(repo, base, branch) {
  const saida = git(repo, ['-c', 'core.quotePath=false', 'diff', '--name-status', '-M', '-z', '--no-ext-diff', `${base}...${branch}`], { permitirFalha: true });
  if (saida === null) return null;
  const partes = saida.split('\0').filter((x) => x !== '');
  const arquivos = [];
  for (let i = 0; i < partes.length; i++) {
    const st = partes[i];
    if (/^[RC]\d*$/.test(st)) { arquivos.push(partes[i + 1], partes[i + 2]); i += 2; } else { arquivos.push(partes[i + 1]); i += 1; }
  }
  return [...new Set(arquivos.filter(Boolean).map(normCaminho))];
}

/** Arquivos que caem em algum padrão protegido. */
export function protegidosTocados(arquivos, padroes) {
  const res = (padroes || []).map(globParaRegex);
  return (arquivos || []).map(normCaminho).filter((a) => res.some((r) => r.test(a)));
}

/**
 * Atalho: arquivos protegidos que a branch toca. Sem como comparar (ref sumiu) → null. As áreas da visão vêm do
 * checkout principal (`raiz`; o padrão é o próprio `repo`), não da branch: a demanda não afrouxa a própria regra.
 */
export function protegidosDaBranch(repo, base, branch, team, raiz = repo) {
  const t = tocados(repo, base, branch);
  return t === null ? null : protegidosTocados(t, protegidosDe(team, raiz));
}

/**
 * Itens de uma célula "Arquivo" da SPEC: tira as crases e a anotação entre parênteses depois de espaço ("x.mjs (novo)"),
 * separa por vírgula fora de chaves e normaliza. Parêntese colado no nome (src/app/(auth)/page.tsx) é parte do caminho.
 */
export function itensDaCelula(celula) {
  const bruto = String(celula || '').replace(/`/g, '');
  let linha = '';
  for (let i = 0; i < bruto.length; i++) {
    if (bruto[i] === '(' && i > 0 && /\s/.test(bruto[i - 1])) {
      let fundo = 0; let j = i;
      for (; j < bruto.length; j++) { if (bruto[j] === '(') fundo++; else if (bruto[j] === ')' && --fundo === 0) break; }
      if (j < bruto.length) { linha = linha.trimEnd(); i = j; continue; }
    }
    linha += bruto[i];
  }
  const itens = []; let atual = ''; let chaves = 0;
  for (const c of linha) {
    if (c === '{') chaves++; else if (c === '}') chaves = Math.max(0, chaves - 1);
    if (c === ',' && !chaves) { itens.push(atual); atual = ''; } else atual += c;
  }
  itens.push(atual);
  return itens.map((x) => normCaminho(x.trim())).filter(Boolean);
}

/** Arquivos da tabela "Arquivos e donos" da SPEC (primeira coluna; uma célula pode listar vários, separados por vírgula). */
export function arquivosDaSpec(texto) {
  const linhas = String(texto || '').split(/\r?\n/);
  const ini = linhas.findIndex((l) => /^##\s+Arquivos e donos/i.test(l));
  if (ini < 0) return [];
  const out = [];
  for (const l of linhas.slice(ini + 1)) {
    if (/^##\s/.test(l)) break;
    const m = /^\|\s*([^|]+?)\s*\|/.exec(l);
    if (!m || /^-+$|^:?-+:?$/.test(m[1].replace(/\s/g, '')) || /^arquivo$/i.test(m[1])) continue;
    out.push(...itensDaCelula(m[1]));
  }
  return [...new Set(out)];
}

const temCuringa = (p) => /[*?{[]/.test(p);
const prefixoFixo = (p) => { const i = p.search(/[*?{[]/); return i < 0 ? p : p.slice(0, i); };
/**
 * Dois caminhos da SPEC ou do git se cruzam? Iguais; pasta (com ou sem "/" no fim) e o que há dentro dela; glob (passa pelo
 * globParaRegex) e o caminho que ele pega. Dois globs, ou glob que não dá para avaliar (colchetes): na dúvida, cruzam.
 */
export function cruzam(a, b) {
  const x = normCaminho(a).replace(/\/+$/, '').toLowerCase(); const y = normCaminho(b).replace(/\/+$/, '').toLowerCase();
  if (!x || !y) return true;
  const gx = temCuringa(x); const gy = temCuringa(y);
  if (gx && gy) { const px = prefixoFixo(x); const py = prefixoFixo(y); return px.startsWith(py) || py.startsWith(px); }
  if (gx || gy) {
    const [glob, caminho] = gx ? [x, y] : [y, x];
    if (glob.includes('[')) return true;
    try { return globParaRegex(glob).test(caminho); } catch { return true; }
  }
  return x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`);
}

/** Sobreposição: arquivos desta SPEC que outra demanda aberta (não entregue) também lista. */
export function sobreposicao(repo, slug, texto) {
  const meus = arquivosDaSpec(texto);
  if (!meus.length) return [];
  const out = [];
  for (const d of demandas(repo)) {
    if (d.slug === slug || d.entrega) continue;
    let outra = '';
    try { outra = lerTexto(join(repo, 'specs', d.slug, 'SPEC.md')); } catch { continue; }
    const comuns = arquivosDaSpec(outra).filter((a) => meus.some((m) => cruzam(a, m)));
    if (comuns.length) out.push({ slug: d.slug, estado: d.estado, arquivos: comuns });
  }
  return out;
}

// ---------------------------------------------------------------- dia e uso
// O dia é o local da máquina, ou o de team.json → "fuso" (IANA, ex.: "America/Sao_Paulo"), que vale igual em todo
// processo (hub, Estúdio, unidade systemd com outro TZ). A pausa guarda o instante da virada (`ate`), não o dia.
/** O fuso é um nome IANA que esta máquina conhece? */
export function fusoValido(fuso) {
  if (typeof fuso !== 'string' || !fuso) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: fuso }); return true; } catch { return false; }
}
export const fusoDe = (team) => (fusoValido(team?.fuso) ? team.fuso : null);
function partesEm(ms, fuso) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: fuso, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const o = {};
  for (const p of f.formatToParts(new Date(ms))) if (p.type !== 'literal') o[p.type] = Number(p.value);
  return o;
}
/** Diferença (ms) entre a hora de parede no fuso e o UTC, no instante `ms`. */
const desvio = (ms, fuso) => { const o = partesEm(ms, fuso); return Date.UTC(o.year, o.month - 1, o.day, o.hour, o.minute, o.second) - Math.floor(ms / 1000) * 1000; };
/** Instante (ms) da meia-noite `dias` dias depois do dia de `agora` no fuso (duas passadas: horário de verão). */
function meiaNoite(agora, fuso, dias) {
  if (!fuso) { const d = new Date(agora); d.setHours(24 * dias, 0, 0, 0); return d.getTime(); }
  const o = partesEm(agora, fuso);
  const parede = Date.UTC(o.year, o.month - 1, o.day + dias);
  const t = parede - desvio(agora, fuso);
  return parede - desvio(t, fuso);
}
/** Início do dia de `agora` (ms), no fuso do time ou no local. */
export const inicioDoDia = (agora = Date.now(), fuso = null) => meiaNoite(agora, fuso, 0);
/** Próxima virada do dia depois de `agora` (ms). */
export const proximaMeiaNoite = (agora = Date.now(), fuso = null) => meiaNoite(agora, fuso, 1);
/** Dia "AAAA-MM-DD", no fuso do time ou no local. */
export function diaDe(agora = Date.now(), fuso = null) {
  if (fuso) { const o = partesEm(agora, fuso); return `${o.year}-${String(o.month).padStart(2, '0')}-${String(o.day).padStart(2, '0')}`; }
  const d = new Date(agora);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const ls = (d) => { try { return readdirSync(d); } catch { return []; } };
const mtime = (arq) => { try { return statSync(arq).mtimeMs; } catch { return 0; } };

/** Pastas das sessões de agente: specs/<slug>/runs/<run>/<agente> com sessao.json. */
function pastasDeSessao(repo, so = null) {
  const out = [];
  const specs = join(repo, 'specs');
  for (const slug of so ? [so] : ls(specs)) {
    const runs = join(specs, slug, 'runs');
    for (const run of ls(runs)) for (const ag of ls(join(runs, run))) if (existsSync(join(runs, run, ag, 'sessao.json'))) out.push({ slug, dir: join(runs, run, ag) });
  }
  // F8: as sessões do batedor (.agy-sdlc/batedor/runs/<rodada>/<area>) também contam nos limites do dia.
  if (!so) {
    const runs = join(repo, '.agy-sdlc', 'batedor', 'runs');
    for (const run of ls(runs)) for (const ag of ls(join(runs, run))) if (existsSync(join(runs, run, ag, 'sessao.json'))) out.push({ slug: null, batedor: true, dir: join(runs, run, ag) });
  }
  return out;
}

/**
 * Sessões de agente: { inicio, fim }. Sem `fim`, só conta como aberta (fim = null) se o estágio da demanda está vivo
 * (trava com pid vivo). Senão é órfã (o hub caiu, a máquina desligou): termina no último sinal de vida, o mtime do
 * sessao.json ou do eventos.jsonl da sessão. Assim uma sessão esquecida não infla as horas de agente.
 */
function sessoes(repo) {
  const out = [];
  const vivo = new Map();
  for (const { slug, dir, batedor } of pastasDeSessao(repo)) {
    const s = lerSeguro(join(dir, 'sessao.json'));
    if (!s?.inicio) continue;
    let fim = s.fim ? Date.parse(s.fim) : null;
    if (fim === null) {
      // Sessão do batedor viva = a rodada (rodada.lock) está viva.
      if (batedor && !vivo.has(':batedor')) vivo.set(':batedor', !!lerTrava(join(repo, '.agy-sdlc', 'batedor', 'rodada.lock'))?.vivo);
      const chave = batedor ? ':batedor' : slug;
      if (!vivo.has(chave)) vivo.set(chave, estagioRodando(repo, slug));
      if (!vivo.get(chave)) fim = Math.max(mtime(join(dir, 'sessao.json')), mtime(join(dir, 'eventos.jsonl')));
    }
    out.push({ inicio: Date.parse(s.inicio), fim });
  }
  return out;
}

/** `parar <slug>`: grava `fim` nas sessões ainda abertas da demanda. Devolve quantas fechou. */
export function fecharSessoes(repo, slug, agora = Date.now()) {
  let n = 0;
  for (const { dir } of pastasDeSessao(repo, slug)) {
    const arq = join(dir, 'sessao.json');
    const s = lerSeguro(arq);
    if (!s || s.fim) continue;
    gravarJson(arq, { ...s, fim: new Date(agora).toISOString(), erro: s.erro || 'parado' });
    n++;
  }
  return n;
}

/**
 * Uso no dia local de `agora`: demandas iniciadas, entregas sem --confirmado, sessões de agente abertas e horas de
 * sessão (a parte de cada sessão que caiu no dia; a que não terminou conta até agora).
 */
export function usoDoDia(repo, agora = Date.now(), fuso = null) {
  const ini = inicioDoDia(agora, fuso);
  const noDia = (t) => { const x = Date.parse(t || ''); return Number.isFinite(x) && x >= ini && x <= agora; };
  const ev = lerJsonl(join(repo, '.agy-sdlc', 'eventos.jsonl'));
  const demandasDia = ev.filter((e) => e.tipo === 'init' && noDia(e.t)).length;
  const entregas = ev.filter((e) => e.tipo === 'entregue' && e.por !== 'dono' && noDia(e.t)).length;
  let n = 0; let ms = 0;
  for (const s of sessoes(repo)) {
    if (!Number.isFinite(s.inicio)) continue;
    if (s.inicio >= ini && s.inicio <= agora) n++;
    const fim = Math.min(Number.isFinite(s.fim) ? s.fim : agora, agora);
    ms += Math.max(0, fim - Math.max(s.inicio, ini));
  }
  return { dia: diaDe(agora, fuso), demandas_dia: demandasDia, entregas_auto_dia: entregas, sessoes_dia: n, horas_agente_dia: Math.round((ms / 3600000) * 100) / 100 };
}

/** Limites do team.json, inteiros ≥ 0 (o que não for número vira 0 = sem limite). */
export function limitesDe(team) {
  const l = team?.limites || {};
  return Object.fromEntries(LIMITES.map((k) => [k, Number.isFinite(Number(l[k])) && Number(l[k]) > 0 ? Number(l[k]) : 0]));
}

const NOMES = { demandas_dia: 'demandas iniciadas', entregas_auto_dia: 'entregas automáticas', sessoes_dia: 'sessões de agente', horas_agente_dia: 'horas de agente' };

/** Limites já atingidos (uso ≥ teto). `quais`: só estes. */
export function limitesAtingidos(team, uso, quais = LIMITES) {
  const lim = limitesDe(team);
  return quais.filter((k) => lim[k] > 0 && uso[k] >= lim[k]).map((k) => ({ limite: k, uso: uso[k], teto: lim[k], motivo: `limite do dia atingido: ${NOMES[k]} ${uso[k]}/${lim[k]}` }));
}

// ---------------------------------------------------------------- pausa
export const arqPausa = (repo) => join(repo, '.agy-sdlc', 'pausa.json');
export const arqParada = (repo) => join(repo, '.agy-sdlc', 'parada.json');
const apagar = (arq) => { try { unlinkSync(arq); } catch { /* já não existia */ } };

/**
 * Pausa em vigor, ou null. Pausa por limite some sozinha na virada do dia (o arquivo é regravado sem ela).
 * Devolve { itens, tudo, entregas, motivo }: `tudo` barra estágio e init; `entregas` barra só a entrega automática.
 */
// Pausa por limite vale até `ate` (instante da virada gravado ao pausar); a antiga, sem `ate`, até mudar o dia.
const venceu = (i, agora) => i.tipo === 'limite' && (i.ate ? !(Date.parse(i.ate) > agora) : i.dia !== diaDe(agora));
const itensDaPausa = (repo) => { const p = lerSeguro(arqPausa(repo)); return Array.isArray(p?.itens) ? p.itens.filter((i) => i && typeof i === 'object') : []; };

/**
 * Muda pausa.json com um processo por vez: trava `pausa.json.trava` criada com wx (quem não pega desiste: o outro
 * já está fazendo a mesma limpeza); quem grava (`esperar`) espera a vez. Trava com mais de TRAVA_PRESA_MS (processo
 * morto no meio) é presa: sai, para todos. Devolve o que `fn` devolveu, ou false.
 */
export { TRAVA_PRESA_MS };
const comTravaDaPausa = (repo, fn, op) => comTrava(arqPausa(repo), fn, op);

/** Itens vencidos saem (sem trava: quem chama já a tem). true se tirou. */
function tirarVencidos(repo, agora) {
  const itens = itensDaPausa(repo); // relido com a trava: o outro processo pode já ter limpado
  const valem = itens.filter((i) => !venceu(i, agora));
  if (valem.length === itens.length) return false;
  if (valem.length) gravarJson(arqPausa(repo), { itens: valem }); else apagar(arqPausa(repo));
  evento(repo, { tipo: 'pausa_fim', motivo: 'virada do dia' });
  return true;
}

/**
 * Tira de pausa.json os itens por limite que venceram (virada do dia): grava e emite um `pausa_fim`. Roda no hub
 * (barrarInicio, pausar), com a trava: dois processos ao mesmo tempo não gravam nem emitem em dobro. true se tirou.
 */
export function limparPausaVencida(repo, agora = Date.now()) {
  return comTravaDaPausa(repo, () => tirarVencidos(repo, agora));
}

/**
 * Pausa em vigor (itens vencidos não contam), ou null. Só lê: o vigia do portal, o painel e as pendências chamam
 * sem gravar nada; quem limpa o arquivo é limparPausaVencida.
 */
export function lerPausa(repo, agora = Date.now()) {
  const valem = itensDaPausa(repo).filter((i) => !venceu(i, agora));
  if (!valem.length) return null;
  return { itens: valem, tudo: valem.some((i) => i.escopo !== 'entregas'), entregas: true, motivo: valem.map((i) => i.motivo).join('; ') };
}

/**
 * Pausa o hub. Um item por tipo; no tipo 'limite', um por limite (`limite`: o nome), então os motivos se somam.
 * Gera evento e alerta ao orquestrador. Devolve true se é nova.
 */
export function pausar(repo, { tipo, motivo, escopo = 'tudo', fuso = null, limite = null }, agora = Date.now()) {
  // Ler, somar e gravar com a trava (esperando): dois processos pausando juntos não perdem um motivo.
  const nova = comTravaDaPausa(repo, () => {
    tirarVencidos(repo, agora);
    const atual = lerPausa(repo, agora)?.itens || [];
    if (atual.some((i) => i.tipo === tipo && (tipo !== 'limite' || (i.limite || null) === limite))) return false;
    const item = { tipo, ...(limite ? { limite } : {}), motivo, escopo, desde: new Date(agora).toISOString(), ...(tipo === 'limite' ? { dia: diaDe(agora, fuso), ate: new Date(proximaMeiaNoite(agora, fuso)).toISOString() } : {}) };
    gravarJson(arqPausa(repo), { itens: [...atual, item] });
    return true;
  }, { esperar: true });
  if (!nova) return false;
  evento(repo, { tipo: 'pausa', pausa: tipo, escopo, motivo });
  alertarRepo(repo, 'pausa', `${motivo}${tipo === 'limite' ? ' (some sozinha na virada do dia)' : ''}`);
  return true;
}

/**
 * Pausa por limite que não vale mais (o dono subiu ou zerou o teto no meio do dia): sai. As outras ficam.
 * Devolve true se tirou alguma.
 */
export function revisarLimites(repo, team, agora = Date.now()) {
  if (!existsSync(arqPausa(repo))) return false; // sem pausa: nada a revisar (e sem trava à toa)
  return comTravaDaPausa(repo, () => revisarSemTrava(repo, team, agora), { esperar: true });
}
function revisarSemTrava(repo, team, agora) {
  const p = lerSeguro(arqPausa(repo));
  const itens = Array.isArray(p?.itens) ? p.itens : [];
  const lim = limitesDe(team);
  let uso = null;
  const vale = (i) => {
    if (i?.tipo !== 'limite' || !LIMITES.includes(i.limite)) return true;
    if (!lim[i.limite]) return false;
    uso ||= usoDoDia(repo, agora, fusoDe(team));
    return uso[i.limite] >= lim[i.limite];
  };
  const ficam = itens.filter(vale);
  if (ficam.length === itens.length) return false;
  if (ficam.length) gravarJson(arqPausa(repo), { itens: ficam }); else apagar(arqPausa(repo));
  evento(repo, { tipo: 'pausa_fim', motivo: 'limite alterado pelo dono' });
  return true;
}

/** O dono retoma: tira a pausa e a parada. Conta de bloqueios seguidos recomeça daqui. */
export function retomarFreios(repo, quem = 'dono') {
  exigirDono('retomar os freios (tirar a pausa e a parada)');
  const tinha = { pausa: existsSync(arqPausa(repo)), parada: existsSync(arqParada(repo)) };
  comTravaDaPausa(repo, () => apagar(arqPausa(repo)), { esperar: true });
  apagar(arqParada(repo));
  apagar(arqBloqueiosAviso(repo));
  evento(repo, { tipo: 'freios_retomado', por: quem, ...tinha });
  return tinha;
}

/**
 * Demandas distintas que terminaram bloqueadas ou esgotadas em sequência, sem entrega ou conclusão no meio, desde a
 * última retomada do dono. A última situação de cada demanda é a que conta.
 */
export function bloqueiosSeguidos(repo) { return slugsBloqueados(repo).length; }

/** Último aviso de "N demandas bloqueadas" (E1: o freio avisa em vez de pausar). A caixa o mostra por 24 h; o retomar do dono o apaga. */
export const arqBloqueiosAviso = (repo) => join(repo, '.agy-sdlc', 'bloqueios-aviso.json');
export const lerBloqueiosAviso = (repo) => { try { return lerJson(arqBloqueiosAviso(repo), null); } catch { return null; } };

/**
 * M2: bloqueio que não é da demanda (cota do motor, infraestrutura, ambiente, agente que caiu sem resultado). Não entra no
 * freio: a cota volta e a infra se recupera sem o código da demanda mudar.
 */
export function bloqueioDeInfra(e) {
  if (e?.infra === true) return true;
  const m = String(e?.motivo || '');
  return /^(erro de infraestrutura|infra esgotada|ambiente:)/i.test(m) || /\b(cota|quota|infra_esgotad[ao]|nao_retomou|sem_resultado)\b/i.test(m);
}

/**
 * W3: bloqueio que veio de negação da política (o motivo cita a última negação, ou `negacao: true` no evento). É limite de
 * escrita do papel, não defeito da demanda: não entra no freio; a repetição vira pendência do dono (negacoes.mjs).
 */
export function bloqueioDeNegacao(e) {
  return e?.negacao === true || /\(última negação: /i.test(String(e?.motivo || ''));
}

/** Quantas demandas seguidas bloqueadas disparam o freio: team.json → freios.bloqueios_seguidos (padrão BLOQUEIOS_PAUSA). */
export function limiteBloqueios(team) {
  const n = Number(team?.freios?.bloqueios_seguidos);
  return Number.isInteger(n) && n >= 1 ? n : BLOQUEIOS_PAUSA;
}

/**
 * As demandas da sequência de bloqueios seguidos (mais antiga primeiro). Pedido de conta de teste (E1) e bloqueio de
 * infra ou cota (M2) não contam. Demanda retomada, ou que começou um estágio de novo, sai da sequência (M2).
 */
export function slugsBloqueados(repo) {
  const ev = lerJsonl(join(repo, '.agy-sdlc', 'eventos.jsonl'));
  const desde = ev.map((e) => e.tipo).lastIndexOf('freios_retomado') + 1;
  const ultimo = new Map(); // slug → ruim?
  for (const e of ev.slice(desde)) {
    if (!e.slug) continue;
    if (e.tipo === 'estado' && ['bloqueado', 'esgotado'].includes(e.estado)) { ultimo.delete(e.slug); if (!bloqueioDeInfra(e) && !bloqueioDeNegacao(e)) ultimo.set(e.slug, !e.pedido_conta); } else if (e.tipo === 'retomado' || e.tipo === 'estagio_inicio') { ultimo.delete(e.slug); } else if (e.tipo === 'entregue' || (e.tipo === 'estado' && e.estado === 'concluido') || (e.tipo === 'estagio' && e.estagio === 'aprovar' && e.resultado === 'pass')) { ultimo.delete(e.slug); ultimo.set(e.slug, false); }
  }
  const lista = [];
  for (const [slug, ruim] of [...ultimo.entries()].reverse()) { if (!ruim) break; lista.unshift(slug); }
  return lista;
}

/**
 * Depois de uma demanda bloquear ou esgotar: com BLOQUEIOS_PAUSA seguidas, avisa (padrão: push e caixa, a fábrica segue) ou
 * pausa até o dono retomar (team.json → freios.bloqueios: "pausa"). O aviso não repete para a mesma sequência.
 * Devolve true só quando pausou agora.
 */
export function conferirBloqueios(repo, agora = Date.now()) {
  const slugs = slugsBloqueados(repo);
  const n = slugs.length;
  let team = null;
  try { team = lerTeam(repo); } catch { /* team.json ilegível: o padrão */ }
  if (n < limiteBloqueios(team)) return false;
  const modo = team?.freios?.bloqueios === 'pausa' ? 'pausa' : 'aviso';
  if (modo === 'pausa') return pausar(repo, { tipo: 'bloqueios', motivo: `${n} demandas seguidas bloqueadas ou esgotadas: só o dono retoma (agy-hub retomar)` }, agora);
  const assinatura = slugs.join(',');
  if (lerBloqueiosAviso(repo)?.assinatura === assinatura) return false;
  gravarJson(arqBloqueiosAviso(repo), { n, slugs, assinatura, desde: new Date(agora).toISOString() });
  evento(repo, { tipo: 'bloqueios_aviso', n, slugs, assinatura });
  alertarRepo(repo, 'bloqueios', `${n} demandas seguidas bloqueadas ou esgotadas (${slugs.join(', ')}); a fábrica segue andando, mas vale olhar o que trava`);
  return false;
}

// ---------------------------------------------------------------- parada
/** Parada geral em vigor, ou null. */
/**
 * Parada geral, ou null sem arquivo. Arquivo que existe mas não se lê como objeto (JSON quebrado, vazio, lista, texto)
 * vira `{ modo: 'ilegivel' }`: falha fechada. O hub trata como parada (nada novo começa, a entrega automática para) e o
 * vigia não religa; o Estúdio não para nem conclui sozinho por isso (passoDaParada). Só o dono limpa (retomar).
 */
export const lerParada = (repo) => {
  const arq = arqParada(repo);
  if (!existsSync(arq)) return null;
  let p;
  try { p = JSON.parse(readFileSync(arq, 'utf8').replace(/^﻿/, '')); } catch { p = null; }
  return p && typeof p === 'object' && !Array.isArray(p) ? p : { modo: 'ilegivel', motivo: 'parada.json ilegível: retome (agy-hub retomar) para limpar' };
};

/**
 * Para o vigia (F2): a parada impede religar o Estúdio e silencia os avisos de esteira parada? No dreno, não: quem
 * termina o trabalho em andamento e para na hora certa é o Estúdio, então ele precisa estar no ar. Imediata, parado
 * ou formato desconhecido (falha fechada): sim.
 */
export const paradaBloqueiaReligar = (p) => !!p && typeof p === 'object' && p.modo !== 'dreno';

/** "60m", "+90m", "2h" → ms; inválido → null. */
export function duracao(v) {
  const m = /^\+?(\d+)\s*(m|min|h)?$/i.exec(String(v ?? '').trim());
  return m ? Number(m[1]) * (/^h$/i.test(m[2] || '') ? 3600000 : 60000) : null;
}

/** Grava a parada geral. modo 'dreno' (termina o que está em andamento) ou 'imediata'. */
export function gravarParada(repo, { modo, motivo = '', limiteMs = null, quem = 'dono' }, agora = Date.now()) {
  const atual = lerParada(repo);
  const p = {
    desde: atual?.desde || new Date(agora).toISOString(), modo, motivo: String(motivo || (modo === 'dreno' ? 'terminar o que está em andamento e parar' : 'parar agora')).slice(0, 300), por: quem,
    ...(modo === 'dreno' && limiteMs ? { limite_em: new Date(agora + limiteMs).toISOString() } : {}),
  };
  gravarJson(arqParada(repo), p);
  evento(repo, { tipo: 'parada', modo, motivo: p.motivo, ...(p.limite_em ? { limite_em: p.limite_em } : {}) });
  return p;
}

/** Demandas ainda em andamento: rodando, esperando a aprovação do orquestrador, o ambiente voltar (retomar-infra) ou com estágio vivo. */
export function emAndamento(repo) {
  return demandas(repo).filter((d) => estagioRodando(repo, d.slug) || ['rodando', 'aguardando_aprovacao', 'aguardando_infra'].includes(d.estado))
    .map((d) => ({ slug: d.slug, estado: d.estado, estagio: d.estagio, rodando: estagioRodando(repo, d.slug) }));
}

/**
 * O que a parada pede agora: null (sem parada ou já parado), 'esperar' (dreno com trabalho em andamento),
 * 'parar' (dreno terminou: só parar o Estúdio) ou 'vencida' (limite de tempo passou: parar o que ficou no meio).
 */
export function passoDaParada(repo, agora = Date.now()) {
  const p = lerParada(repo);
  if (!p || p.modo === 'parado' || !['dreno', 'imediata'].includes(p.modo)) return null;
  const restam = emAndamento(repo);
  if (p.modo === 'imediata') return { acao: 'vencida', restam, parada: p };
  if (!restam.length) return { acao: 'parar', restam, parada: p };
  if (p.limite_em && Date.parse(p.limite_em) <= agora) return { acao: 'vencida', restam, parada: p };
  return { acao: 'esperar', restam, parada: p };
}

/** O Estúdio do projeto está no ar? (pid vivo e página respondendo; ocupado conta como no ar) */
export async function estudioNoAr(repo) {
  const r = lerSeguro(join(repo, '.agy-sdlc', 'estudio-servidor.json'));
  if (!r?.pid || !r?.porta) return false;
  try { process.kill(r.pid, 0); } catch { return false; }
  try { return (await fetch(`http://127.0.0.1:${r.porta}/`, { signal: AbortSignal.timeout(1500) })).status === 200; } catch (e) { return e?.name === 'TimeoutError' || e?.name === 'AbortError'; }
}

/** Marca a parada como feita (o Estúdio parou). O arquivo fica: o vigia não religa e nada novo começa até retomar. */
export function concluirParada(repo, ficou = [], agora = Date.now()) {
  const p = lerParada(repo) || { desde: new Date(agora).toISOString(), modo: 'imediata' };
  const novo = { ...p, modo: 'parado', de: p.modo, concluida: new Date(agora).toISOString(), ficou: ficou.map((d) => d.slug) };
  gravarJson(arqParada(repo), novo);
  evento(repo, { tipo: 'parada_concluida', de: p.modo, ficou: novo.ficou });
  if (ficou.length) alertarRepo(repo, 'parada', `a parada venceu antes do fim: ficaram no meio ${ficou.map((d) => `${d.slug} (${d.estagio})`).join(', ')}; retome com agy-hub retomar`);
  return novo;
}

// ---------------------------------------------------------------- depois da entrega
/**
 * Depois do merge: roda o verify na base, num worktree temporário (preparado como os do time e apagado no fim).
 * Falhou: alerta, pausa das entregas automáticas e intent de correção em rascunho. Reverter fica com o dono.
 * A regra de carga do build (falhaDeCarga) vale aqui: sinais de carga só em testes fora de `tocados` (o que a demanda mudou)
 * rodam de novo, sozinhos (o rodarVerify pega a trava). Passou: verify_instavel infra. Carga de novo: infra, só aviso.
 * Sem `tocados` (não deu para saber o que a demanda mudou), toda falha é regressão.
 * `verificar(wt, { reexecucao? })` devolve { status: 'pass'|'fail'|'timeout'|'sem_verify', saida?, completa? } (rodarVerify).
 * Devolve { status: 'pass'|'fail'|'timeout'|'erro'|'infra'|'sem_verify', instavel?, intent?, saida?, motivo? }.
 */
export function verificarBase(repo, { slug, base, team, verificar, verifyOk = null, tocados = null }, agora = Date.now()) {
  if (!team?.verify?.cmd || team.verificar_base_depois === false) return { status: 'sem_verify' };
  const nome = `_verify-base-${slug}`;
  const wt = join(raizWorktrees(repo, team), nome, 'base');
  let v; let carga = null;
  const deCarga = (x) => x.status === 'fail' && Array.isArray(tocados) && falhaDeCarga(x.completa || x.saida, tocados, wt);
  try {
    limparWorktrees(repo, nome, team);
    const temRemote = (git(repo, ['remote'], { permitirFalha: true }) || '').split(/\r?\n/).includes('origin');
    if (temRemote) git(repo, ['fetch', '-q', 'origin', base], { permitirFalha: true });
    const ref = temRemote && git(repo, ['rev-parse', '--verify', '-q', `origin/${base}`], { permitirFalha: true }) ? `origin/${base}` : base;
    // Base com a mesma árvore do verify completo que já passou (merge fast-forward, nada entrou no meio): mesmo código.
    if (verifyOk?.arvore && git(repo, ['rev-parse', '--verify', '-q', `${ref}^{tree}`], { permitirFalha: true }) === verifyOk.arvore) {
      v = { status: 'pass', reaproveitado: true };
      evento(repo, { slug, tipo: 'verify', estagio: 'base', duracao_s: 0, reaproveitado: true, status: 'pass', commit: verifyOk.commit });
    } else {
      git(repo, ['worktree', 'add', '-q', '--detach', wt, ref]);
      const prep = prepararWorktreeSync(repo, wt, team);
      v = prep.ok ? verificar(wt) : { status: 'erro', saida: prep.erro };
      if (deCarga(v)) {
        v = verificar(wt, { reexecucao: true });
        carga = v.status === 'pass' ? 'instavel' : deCarga(v) ? 'infra' : null;
      }
    }
  } catch (e) {
    v = { status: 'erro', saida: String(e.message).slice(0, 600) };
  } finally {
    try { limparWorktrees(repo, nome, team); } catch { /* fica para a próxima */ }
  }
  if (carga === 'instavel') {
    evento(repo, { slug, tipo: 'verify_instavel', estagio: 'base', falhas: ['carga reexecutada'], classe: 'infra', motivo: 'timeout ou carga; a suíte passou rodando sozinha' });
  } else if (carga === 'infra') {
    const arquivos = extrairFalhas(v.completa || v.saida).arquivos.slice(0, 20);
    const motivo = `infra: o verify em ${base} depois do merge de ${slug} falhou duas vezes com sinais de carga (timeout de worker) só em testes que a demanda não tocou (${arquivos.slice(0, 5).join(', ')})`;
    evento(repo, { slug, tipo: 'verify_infra', estagio: 'base', falhas: ['carga reexecutada'], arquivos, motivo: 'sinais de carga duas vezes' });
    evento(repo, { slug, tipo: 'verify_base', base, status: 'infra' });
    alertarRepo(repo, 'verify_base_infra', `${motivo}${v.log ? `; log: ${v.log}` : ''}`, slug);
    return { status: 'infra', motivo, arquivos };
  }
  evento(repo, { slug, tipo: 'verify_base', base, status: v.status });
  if (v.status === 'pass' || v.status === 'sem_verify') return { status: v.status, ...(v.reaproveitado ? { reaproveitado: true } : {}), ...(carga ? { instavel: true } : {}) };
  // Sem conseguir rodar (worktree, preparo) não é prova de base quebrada: avisa, sem pausar nem abrir intent.
  if (v.status === 'erro') { alertarRepo(repo, 'verify_base', `não consegui rodar o verify em ${base} depois de entregar ${slug}: ${v.saida}`, slug); return { status: 'erro', motivo: v.saida }; }
  const motivo = `o verify falhou em ${base} depois do merge de ${slug}${v.status === 'timeout' ? ' (estourou o tempo)' : ''}`;
  const i = criarIntentRascunho(repo, {
    titulo: `Corrigir ${base} depois de ${slug}`, origem: 'freios', ref: `verify-base:${slug}`, interna: true,
    texto: `${motivo}. Reverter o merge é decisão do dono.
${String(v.saida || '').slice(-3000)}`,
  });
  pausar(repo, { tipo: 'verify_base', motivo: `${motivo}: entregas automáticas pausadas`, escopo: 'entregas' }, agora);
  alertarRepo(repo, 'verify_base', `${motivo}. Intent de correção em rascunho: intent/${i.slug}.md`, slug);
  return { status: v.status, intent: i.slug, saida: v.saida };
}

// ---------------------------------------------------------------- portas do hub
/**
 * Pode começar algo novo? `acao`: 'init' (demanda nova) ou 'stage' (próximo estágio de uma em andamento).
 * Confere parada, pausa e os limites do dia; limite atingido grava a pausa. Devolve null (pode) ou o motivo.
 */
export function barrarInicio(repo, team, acao, agora = Date.now()) {
  const parada = lerParada(repo);
  if (parada && (acao === 'init' || parada.modo !== 'dreno')) return `parada geral (${parada.modo}): ${acao === 'init' ? 'nenhuma demanda nova começa' : 'nenhum estágio novo começa'} até o dono retomar (agy-hub retomar)`;
  if (parada && parada.limite_em && Date.parse(parada.limite_em) <= agora) return 'parada geral: o prazo do dreno venceu; nenhum estágio novo começa até o dono retomar (agy-hub retomar)';
  const fuso = fusoDe(team);
  revisarLimites(repo, team, agora);
  const uso = usoDoDia(repo, agora, fuso);
  const quais = acao === 'init' ? ['demandas_dia', 'sessoes_dia', 'horas_agente_dia'] : ['sessoes_dia', 'horas_agente_dia'];
  for (const a of limitesAtingidos(team, uso, quais)) pausar(repo, { tipo: 'limite', limite: a.limite, motivo: a.motivo, fuso }, agora);
  conferirBloqueios(repo, agora); // bloqueio que veio por outro caminho (entrega, parar) também conta
  limparPausaVencida(repo, agora);
  const pausa = lerPausa(repo, agora);
  if (pausa?.tudo) return `hub pausado: ${pausa.motivo}. O que já roda termina; nada novo começa${pausa.itens.every((i) => i.tipo === 'limite') ? ' até a virada do dia ou até o dono retomar (agy-hub retomar)' : ' até o dono retomar (agy-hub retomar)'}`;
  return null;
}

/** Estado dos freios para o painel e o vigia. */
export function estadoFreios(repo, team, agora = Date.now()) {
  revisarLimites(repo, team, agora);
  const uso = usoDoDia(repo, agora, fusoDe(team));
  return {
    protegidos: { sempre: SEMPRE_PROTEGIDOS, projeto: protegidosDe(team).filter((x) => !SEMPRE_PROTEGIDOS.includes(x)), visao: areasDaVisao(lerVisao(repo)), visao_ignoradas: areasIgnoradasDaVisao(lerVisao(repo)) },
    limites: limitesDe(team), uso, pausa: lerPausa(repo, agora), parada: lerParada(repo), andamento: emAndamento(repo),
  };
}

/**
 * O dono edita os freios (painel ou CLI): limites inteiros de 0 a 100000 (0 = sem limite) e padrões protegidos do
 * projeto (os sempre protegidos não entram nem saem). Só a parte passada muda; o resto do team.json fica.
 */
/** Erro com código (a tela traduz `freios.erro.<codigo>`) e dados para o texto. */
const erroFreios = (codigo, msg, dados = {}) => Object.assign(new Error(msg), { codigo, dados });

export function salvarFreios(repo, { limites, protegidos } = {}, agora = Date.now()) {
  exigirDono('gravar limites e áreas protegidas');
  const arq = join(repo, '.agy-sdlc', 'team.json');
  const t = lerJson(arq, {});
  if (limites !== undefined) {
    if (!limites || typeof limites !== 'object' || Array.isArray(limites)) throw erroFreios('limites', 'limites inválidos');
    const novo = { ...LIMITES_PADRAO, ...(t.limites || {}) };
    for (const [k, v] of Object.entries(limites)) {
      if (!LIMITES.includes(k)) throw erroFreios('limite_desconhecido', `limite desconhecido: ${k}`, { limite: k });
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0 || n > 100000 || (k !== 'horas_agente_dia' && !Number.isInteger(n))) throw erroFreios('limite', `limite inválido: ${k}`, { limite: k });
      novo[k] = n;
    }
    t.limites = novo;
  }
  if (protegidos !== undefined) {
    if (!Array.isArray(protegidos) || protegidos.length > 200 || protegidos.some((x) => typeof x !== 'string' || !x.trim() || x.length > 300 || /[\0\r\n]/.test(x))) throw erroFreios('protegidos', 'protegidos inválidos');
    const ruim = protegidos.map((x) => [x, erroDoGlob(x)]).find(([, e]) => e);
    if (ruim) throw erroFreios('glob', `protegidos inválidos: "${ruim[0]}" (${ruim[1]})`, { padrao: ruim[0] });
    t.protegidos = [...new Set(protegidos.map((x) => x.trim()).filter((x) => !SEMPRE_PROTEGIDOS.includes(x)))];
  }
  gravarJson(arq, t);
  evento(repo, { tipo: 'freios_config', limites: t.limites, protegidos: t.protegidos });
  revisarLimites(repo, { ...t, limites: { ...LIMITES_PADRAO, ...(t.limites || {}) } }, agora);
  return { limites: limitesDe(t), protegidos: protegidosDe(t) };
}
