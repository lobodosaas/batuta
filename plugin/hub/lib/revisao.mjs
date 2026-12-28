// Revisão cruzada e enxame: quem revisa roda em motor diferente de quem construiu e, em demanda grande ou sensível,
// vários revisores rodam em paralelo, cada um com uma lente. Aqui ficam as regras; quem executa é stages.mjs (review).
//   team.json → revisao: { cruzada, enxame: auto|sempre|nunca, lentes, limite_linhas, limite_arquivos }
// Sugestões (não bloqueiam): specs/<slug>/sugestoes.json, fora de commit automático.
//   { slug, run, atualizado, itens: [{ id, lente, texto, evidencia, criada, intent }] }   intent = slug do rascunho, ou null
// Gap e sugestão são texto de agente: limpos e mascarados antes de gravar.
import { createHash } from 'node:crypto';
import { accessSync, constants, existsSync, readdirSync, statSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { agyBin } from './acp.mjs';
import { versionado } from './confiados.mjs';
import { criarIntentRascunho } from './gatilhos.mjs';
import { git } from './git.mjs';
import { origemExterna } from './licoes.mjs';
import { mascarar } from './mascarar.mjs';
import { arquivosDoGap } from './dono-do-gap.mjs';
import { MOTORES, MOTORES_ADAPTADOR, modeloDe, motorDe, motorForaDoAr, motorReserva, opencodeBin } from './motores.mjs';
import { adaptadorInstalado } from './adaptadores.mjs';
import { evento } from './pipeline.mjs';
import { agora, gravarJson, lerJson } from './util.mjs';

/** Lentes do enxame. "conformidade" é a revisão de sempre (agente `reviewer`) e roda em toda demanda. */
export const LENTES = ['arquitetura', 'testes', 'seguranca', 'desempenho'];
export const ENXAMES = ['auto', 'sempre', 'nunca'];
export const MAX_SUGESTOES = 5; // por lente
const MAX_GAPS = 40;

// ---------------------------------------------------------------- motores
const executavel = (arq) => {
  try { if (!statSync(arq).isFile()) return false; accessSync(arq, constants.X_OK); return true; } catch { return false; }
};

/** O binário do motor existe nesta máquina? (no Windows, sem shell, só o .exe abre) */
export function motorInstalado(motor, plataforma = process.platform) {
  if (MOTORES_ADAPTADOR.includes(motor)) return adaptadorInstalado(motor); // claude e codex: o adaptador ACP (node + dist/index.js)
  const [cmd] = motor === 'opencode' ? opencodeBin() : agyBin();
  if (/[\\/]/.test(cmd)) return executavel(cmd);
  const nome = plataforma === 'win32' && !/\.exe$/i.test(cmd) ? `${cmd}.exe` : cmd;
  return String(process.env.PATH || '').split(delimiter).filter(Boolean).some((d) => executavel(join(d, nome)));
}

/** Motores instalados e fora da pausa de cota (com o team, a pausa da família do modelo do reviewer naquele motor). */
const modeloDoReviewer = (team, m) => (team ? modeloDe({ ...team, motores: { ...(team.motores || {}), reviewer: m } }, 'reviewer').modelo : null);
// Claude e Codex gastam a assinatura do dono: só entram na escolha automática do reviewer quando o team.json os usa
// (motor padrão, de algum papel ou reserva). agy e OpenCode seguem como antes.
const optouPeloMotor = (team, m) => !MOTORES_ADAPTADOR.includes(m) || (!!team && (motorReserva(team) === m || Object.values(team.motores || {}).includes(m)));
export const motoresDisponiveis = (repo, team = null) => MOTORES.filter((m) => optouPeloMotor(team, m) && motorInstalado(m) && !motorForaDoAr(repo, m, modeloDoReviewer(team, m), team));

/** Motor que de fato rodou a sessão (reserva e troca pelo dono regravam o sessao.json), ou null. A TUI é sempre agy. */
export function motorUsado(runDir) {
  try { const s = lerJson(join(runDir, 'sessao.json')); return MOTORES.includes(s.motor) ? s.motor : s.modo === 'tui' ? 'agy' : null; } catch { return null; }
}

/** Motores que construíram o código atual: a última sessão de build de cada dev. */
export function motoresDoBuild(runsDir, devs, team) {
  const runs = existsSync(runsDir) ? readdirSync(runsDir).filter((r) => r.startsWith('build-')) : [];
  const usados = devs.map((d) => {
    const sessoes = runs.map((r) => join(runsDir, r, d)).filter((dir) => existsSync(join(dir, 'sessao.json')));
    sessoes.sort((a, b) => statSync(join(a, 'sessao.json')).mtimeMs - statSync(join(b, 'sessao.json')).mtimeMs);
    return (sessoes.length && motorUsado(sessoes.pop())) || motorDe(team, 'dev');
  });
  return [...new Set(usados)].sort();
}

/** A escolha do motor é do hub? (o dono não fixou motores.reviewer e a revisão cruzada está ligada) */
export const escolhaAutomatica = (team) => !MOTORES.includes(team.motores?.reviewer) && team.revisao?.cruzada !== false;

/** Motor do reviewer: o configurado; senão, um disponível diferente do build; sem outro, um disponível (o de sempre primeiro). */
export function motorDoReviewer(team, doBuild, disponiveis) {
  const padrao = motorDe(team, 'reviewer');
  if (!escolhaAutomatica(team) || (disponiveis.includes(padrao) && !doBuild.includes(padrao))) return padrao;
  return disponiveis.find((m) => !doBuild.includes(m)) || (disponiveis.includes(padrao) ? padrao : disponiveis[0] || padrao);
}

/** Motor do i-ésimo revisor (0 = conformidade): alterna os disponíveis, a partir do escolhido. */
export function motorDaLente(team, i, escolhido, disponiveis) {
  if (!escolhaAutomatica(team)) return escolhido;
  const roda = [escolhido, ...disponiveis.filter((m) => m !== escolhido)];
  return roda[i % roda.length];
}

// ---------------------------------------------------------------- enxame
export const lentesDoEnxame = (team) => LENTES.filter((l) => Array.isArray(team.revisao?.lentes) && team.revisao.lentes.includes(l));

const LOCKFILE = /(^|[/}"])(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|deno\.lock|Cargo\.lock|poetry\.lock|uv\.lock|pdm\.lock|Pipfile\.lock|composer\.lock|Gemfile\.lock|go\.sum|mix\.lock|pubspec\.lock|packages\.lock\.json|Podfile\.lock|Package\.resolved|gradle\.lockfile|flake\.lock)"?$/;

/** Tamanho da mudança da demanda, sem a SPEC e o intent que o hub versiona na branch e sem os lockfiles. */
export function tamanhoDoDiff(wt, base, slug) {
  const saida = git(wt, ['diff', '--numstat', `${base}...HEAD`, '--', '.', `:(exclude)specs/${slug}`, `:(exclude,glob)specs/${slug}--*/**`, `:(exclude)intent/${slug}.md`], { permitirFalha: true }) || '';
  const linhas = saida.split('\n').filter(Boolean).map((l) => l.split('\t')).filter(([, , f]) => !LOCKFILE.test(f));
  return { arquivos: linhas.length, linhas: linhas.reduce((s, [a, r]) => s + (Number(a) || 0) + (Number(r) || 0), 0) };
}

/** Vários revisores? `tocaProtegido`: a mudança toca área protegida (freios.mjs, protegidosDaBranch). */
export function deveEnxamear(team, diffStat, tocaProtegido = false) {
  const r = team.revisao || {};
  if (r.enxame === 'nunca' || !lentesDoEnxame(team).length) return false;
  if (r.enxame === 'sempre') return true;
  return tocaProtegido || diffStat.linhas > (r.limite_linhas ?? 400) || diffStat.arquivos > (r.limite_arquivos ?? 15);
}

// ---------------------------------------------------------------- consolidação
/** Uma linha, sem controle nem invisível, segredo mascarado antes do corte. */
export function limparTexto(texto, max) {
  const linha = String(texto ?? '').slice(0, max * 4).replace(/\p{Cf}/gu, '').replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim();
  return [...mascarar(linha)].slice(0, max).join('').trim();
}
// Só acento, caixa, espaço e pontuação final: "use >= 0" e "use <= 0" são textos diferentes.
const normal = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim().replace(/[\s.;,!]+$/, '');
const lista = (v) => (Array.isArray(v) ? v : []);
// Formato errado nunca some: objeto ou texto no lugar da lista vira item.
export const itensDe = (v) => {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') return Object.keys(v).length ? [v] : [];
  return v === undefined || v === null || v === false || String(v).trim() === '' ? [] : [String(v)];
};
export const gapsDe = (r) => itensDe(r.gaps);
/** Itens da conformidade que não estão "ok" (formato errado conta como falha). */
export function falhasDe(r) {
  const v = r.itens && typeof r.itens === 'object' && !Array.isArray(r.itens) && !('status' in r.itens) ? Object.values(r.itens) : itensDe(r.itens);
  return v.filter((i) => !/^\s*ok\b/i.test(String(i?.status ?? ''))).length;
}
const donoDe = (v, validos) => (/^dev-\d{1,3}$/.test(v) && (!validos || validos.includes(v)) ? v : '*');
const arquivoDe = (evidencia) => evidencia.replace(/[:#]L?\d[\d,:L-]*$/, '').replace(/\\/g, '/');

// W4d (LB7): o texto de uma sugestão descreve crash, travamento ou DoS do processo? Sem acento e sem caixa; em português e inglês.
// De propósito estreito no objeto (servidor, processo, app): "crash report" e "derrubar o cache" não contam.
const ALVO = '(servidor|processo|app|aplicacao|programa|api|node|worker|event loop|server|process|application)';
const CRASH = [
  new RegExp(`derrub\\w*\\s+(\\w+\\s+){0,3}${ALVO}`),
  new RegExp(`(trav|bloque|congel)\\w*\\s+(\\w+\\s+){0,3}${ALVO}`),
  new RegExp(`encerr\\w*\\s+(\\w+\\s+){0,3}${ALVO}`),
  new RegExp(`(mata|matar|matam|kills?|crashes|crashed|takes? down|brings? down|hangs?|freezes?|blocks?)\\s+(\\w+\\s+){0,3}${ALVO}`),
  /\bcrash(a|am|ar|ando|ou|es|ing|ed)?\b(?!\s+report)/,
  /processo\s+(sai|morre|cai|termina|aborta)\b/,
  /\buncaught\b|\bunhandled\s+(exception|rejection|error|promise)/,
  /excecao nao tratada|erro nao tratado|exception not handled/,
  /process\.exit|\bprocess exit\b/,
  /denial of service|negacao de servico/,
];
// DoS só com a grafia da sigla: em minúsculas é o "dos" do português, e toda sugestão que o tivesse reprovava a demanda.
const SIGLA_DOS = /\bD?DoS\b/;
export function descreveCrash(texto) {
  if (SIGLA_DOS.test(String(texto ?? ''))) return true;
  const t = String(texto ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  return CRASH.some((re) => re.test(t));
}
const gapPromovido = (lente, texto, evidencia) => ({ dono: '*', lente, evidencia, descricao: `crash ou travamento por entrada externa (o hub promoveu a sugestão a gap): ${texto}`, promovido_pelo_hub: true });

/** A sugestão só aponta arquivo de teste? Teste não recebe entrada externa: fica sugestão. */
const soDeTeste = (evidencia) => {
  const arquivos = arquivosDoGap({ evidencia: typeof evidencia === 'string' ? evidencia : '' });
  return arquivos.length > 0 && arquivos.every((a) => /(^|\/)(tests?|__tests__|specs?|e2e)\//i.test(a) || /\.(test|spec)\.[^/]+$/i.test(a));
};

/** Revisor único: tira das sugestões as que descrevem crash e devolve como gaps promovidos. → { sugestoes, gaps } */
export function promoverCrashes(sugestoes, lente = 'conformidade') {
  const gaps = [];
  const resto = [];
  for (const s of itensDe(sugestoes)) {
    const texto = limparTexto(typeof s === 'string' ? s : s?.texto, 600);
    if (texto && descreveCrash(texto) && !soDeTeste(s?.evidencia)) gaps.push(gapPromovido(lente, texto, limparTexto(s?.evidencia, 300)));
    else resto.push(s);
  }
  return { sugestoes: resto, gaps };
}

/**
 * Junta os resultados das lentes. Uma lente com gap reprova tudo; "reprovado" sem gap (ou item da SPEC em falha) vira
 * gap sem dono. Duplicado (mesmo dono e mesma evidência, ou mesmo texto no mesmo arquivo) vira um só, com os textos e as
 * evidências diferentes somados; o mesmo texto em arquivos diferentes são dois gaps. `cortados`: gaps além do limite.
 * @param {{ lente: string, resultado: object }[]} resultados
 * @param {string[] | null} donos devs que existem (gap para outro vira de todos)
 */
export function consolidar(resultados, donos = null) {
  const gaps = [];
  const sugestoes = [];
  let cortados = 0;
  const vistas = new Set();
  const promovidas = [];
  const somar = (g) => {
    const igual = gaps.find((x) => x.dono === g.dono && ((g.evidencia && x.evidencia.split('; ').includes(g.evidencia))
      || (normal(x.descricao) === normal(g.descricao) && (!g.evidencia || !x.evidencia || arquivoDe(x.evidencia.split('; ')[0]) === arquivoDe(g.evidencia)))));
    if (!igual) { gaps.push(g); return; }
    if (g.evidencia && !igual.evidencia.split('; ').includes(g.evidencia)) igual.evidencia = [igual.evidencia, g.evidencia].filter(Boolean).join('; ');
    if (!normal(igual.descricao).includes(normal(g.descricao))) igual.descricao += `; também (${g.lente}): ${g.descricao}`;
    if (g.promovido_pelo_hub) igual.promovido_pelo_hub = true;
  };
  for (const { lente, resultado: r } of resultados) {
    const brutos = gapsDe(r);
    cortados += Math.max(0, brutos.length - MAX_GAPS);
    const meus = brutos.slice(0, MAX_GAPS).map((g) => ({
      dono: donoDe(g?.dono, donos), lente, evidencia: limparTexto(g?.evidencia, 300),
      descricao: limparTexto(typeof g === 'string' ? g : g?.descricao, 1500) || 'gap sem descrição',
    }));
    if (!meus.length && (r.veredito !== 'aprovado' || falhasDe(r))) meus.push({ dono: '*', lente, evidencia: '', descricao: `revisão (${lente}) reprovou sem gap detalhado: ${limparTexto(r.resumo, 600)}` });
    for (const g of meus) somar(g);
    for (const s of itensDe(r.sugestoes).slice(0, MAX_SUGESTOES)) {
      const texto = limparTexto(typeof s === 'string' ? s : s?.texto, 600);
      if (!texto || vistas.has(normal(texto))) continue;
      vistas.add(normal(texto));
      const evidencia = limparTexto(s?.evidencia, 300);
      // W4d (LB7): crash, travamento ou DoS por entrada externa nunca é só sugestão: o hub promove a gap, com a origem marcada.
      if (descreveCrash(texto) && !soDeTeste(evidencia)) { const g = gapPromovido(lente, texto, evidencia); somar(g); promovidas.push(g); continue; }
      sugestoes.push({ lente, texto, evidencia });
    }
  }
  return { aprovado: !gaps.length, gaps, sugestoes, cortados, promovidas };
}

/** Gap da revisão com um revisor só: como sempre, com o que parece segredo mascarado. */
export const mascararGap = (g, donos = null) => {
  if (!g || typeof g !== 'object') return { dono: '*', descricao: mascarar(g) };
  return { ...Object.fromEntries(Object.entries(g).map(([k, v]) => [k, typeof v === 'string' ? mascarar(v) : v])), dono: donoDe(g.dono, donos) };
};

// ---------------------------------------------------------------- sugestões
const arqSugestoes = (repo, slug) => join(repo, 'specs', slug, 'sugestoes.json');

/** Sugestões da demanda (arquivo ilegível ou ausente = nenhuma). */
export function listarSugestoes(repo, slug) {
  try {
    return lista(lerJson(arqSugestoes(repo, slug), {}).itens).filter((s) => typeof s?.id === 'string' && typeof s.texto === 'string')
      .map((s) => ({ ...s, texto: limparTexto(s.texto, 600), evidencia: limparTexto(s.evidencia, 300), lente: LENTES.includes(s.lente) ? s.lente : 'conformidade', intent: typeof s.intent === 'string' ? s.intent : null, descartada: s.descartada === true }));
  } catch { return []; }
}

/**
 * Guarda as sugestões desta revisão no lugar das anteriores; as que já viraram intent ou que o dono descartou ficam.
 * `somar` (re-review): as pendentes das rodadas anteriores também ficam.
 */
export function gravarSugestoes(repo, slug, run, sugestoes, { somar = false } = {}) {
  const usadas = listarSugestoes(repo, slug).filter((s) => somar || s.intent || s.descartada);
  const novas = sugestoes.map((s) => ({ id: createHash('sha256').update(`${s.lente}|${normal(s.texto)}`).digest('hex').slice(0, 12), ...s, criada: agora(), intent: null }))
    .filter((s) => !usadas.some((u) => u.id === s.id));
  if (!usadas.length && !novas.length && !existsSync(arqSugestoes(repo, slug))) return;
  gravarJson(arqSugestoes(repo, slug), { slug, run, atualizado: agora(), itens: [...usadas, ...novas] });
}

/**
 * Sugestão → intent em rascunho (o dono ainda aprova). É texto do time, não gatilho externo; mas se a demanda veio de
 * fora, ou o arquivo veio pelo repositório, o rascunho continua marcado como de fora (regra das lições).
 */
export function sugestaoParaIntent(repo, slug, id) {
  const itens = listarSugestoes(repo, slug);
  const s = itens.find((x) => x.id === id);
  if (!s) return null;
  if (s.intent) return { criado: false, slug: s.intent };
  const externa = origemExterna(repo, slug) || versionado(repo, `:(icase)specs/${slug}/sugestoes.json`);
  const r = criarIntentRascunho(repo, {
    titulo: limparTexto(s.texto, 80), origem: 'revisao', ref: `revisao:${slug}/${id}`, interna: !externa,
    texto: `${s.texto}${s.evidencia ? `\nEvidência: ${s.evidencia}` : ''}\nLente: ${s.lente}. Demanda revisada: ${slug}.`,
  });
  s.intent = r.slug;
  gravarJson(arqSugestoes(repo, slug), { ...lerJson(arqSugestoes(repo, slug), { slug }), itens });
  if (r.criado) evento(repo, { tipo: externa ? 'gatilho' : 'sugestao_intent', slug: r.slug, origem: 'revisao', de: slug });
  return { criado: r.criado, slug: r.slug };
}

/** O dono descartou a sugestão (caixa de entrada): sai da caixa e a próxima revisão não a traz de volta. true se marcou. */
export function descartarSugestao(repo, slug, id) {
  const itens = listarSugestoes(repo, slug);
  const s = itens.find((x) => x.id === id);
  if (!s || s.intent) return false;
  s.descartada = true;
  gravarJson(arqSugestoes(repo, slug), { ...lerJson(arqSugestoes(repo, slug), { slug }), itens });
  return true;
}

/** Marca a sugestão como usada por um intent criado por outro caminho (batedor). Devolve true se marcou. */
export function marcarSugestao(repo, slug, id, intent) {
  const itens = listarSugestoes(repo, slug);
  const s = itens.find((x) => x.id === id);
  if (!s || s.intent) return false;
  s.intent = intent;
  gravarJson(arqSugestoes(repo, slug), { ...lerJson(arqSugestoes(repo, slug), { slug }), itens });
  return true;
}

// ---------------------------------------------------------------- configuração (diálogo Time)
export const configRevisao = (team) => ({ ...team.revisao, lentes: lentesDoEnxame(team), todasLentes: LENTES, enxames: ENXAMES });

/** Grava a seção revisao do team.json, sem tocar no resto. */
export function salvarRevisao(repo, b) {
  const limite = (v) => Number.isInteger(v) && v >= 1 && v <= 100000;
  if (typeof b?.cruzada !== 'boolean' || !ENXAMES.includes(b.enxame) || !Array.isArray(b.lentes) || b.lentes.some((l) => !LENTES.includes(l)) || !limite(b.limite_linhas) || !limite(b.limite_arquivos)) throw new Error('configuração da revisão inválida');
  const arq = join(repo, '.agy-sdlc', 'team.json');
  const t = lerJson(arq, {});
  gravarJson(arq, { ...t, revisao: { ...(t.revisao || {}), cruzada: b.cruzada, enxame: b.enxame, lentes: LENTES.filter((l) => b.lentes.includes(l)), limite_linhas: b.limite_linhas, limite_arquivos: b.limite_arquivos } });
}
