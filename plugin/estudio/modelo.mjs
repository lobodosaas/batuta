// Monta o grafo do Estúdio a partir dos arquivos do projeto (só leitura): nós, fios, estados e linhas de terminal.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { lerJson, lerJsonl, pipelineDoHub } from '../hub/lib/util.mjs';
import { lerTeam } from '../hub/lib/pipeline.mjs';
import { INFO_MOTORES, MOTORES, motorDe } from '../hub/lib/motores.mjs';
import { listarEvidencias } from '../hub/lib/evidencias.mjs';
import { LENTES } from '../hub/lib/revisao.mjs';
import { acaoDaAtividade, acaoDoEvento, GENERICAS } from '../hub/lib/acao.mjs';
import { lerParada, lerPausa } from '../hub/lib/freios.mjs';
import { agentesDoEstagio, categoriaDe } from '../hub/lib/vagas.mjs';
import { estadoDaFase, fasesDe } from '../hub/lib/enxame.mjs';
import { cardsDoTime, fiosDoTime, trabalhandoNosRuns } from './time.mjs';
import { lerTrava } from '../hub/lib/ausente.mjs';
import { equipeComOrquestradorEfetivo, rotulosDoOrq } from './orq-config.mjs';

/** E4: as fases da demanda-mãe como grupos (gerente + devs) para o fluxo: [{ id, estado, estagio, dependeDe, devs, gerente, integrada }]. */
export function fasesDoEnxame(repo, mae) {
  return fasesDe(repo, mae).map((f) => ({
    id: f.id, estado: estadoDaFase(f), estagio: f.estagio, tentativa: f.tentativa_build, dependeDe: f.depende_de || [], integrada: !!f.integrada_em,
    devs: Object.entries(f.tarefas || {}).map(([nome, t]) => ({ nome, estado: t.estado })),
    gerente: { nome: 'gerente', ativo: f.estado === 'rodando' },
  })).sort((a, b) => a.id.localeCompare(b.id));
}

const NOME_MOTOR = Object.fromEntries(MOTORES.map((m) => [m, INFO_MOTORES[m].rotulo]));

const devsDaPasta = (d) => (existsSync(d) ? readdirSync(d).filter((f) => /^dev-\d+\.md$/.test(f)).map((f) => f.replace('.md', '')) : []);
// Entrada que não dá para ler (ex.: link simbólico quebrado dentro de specs/) não é subpasta e não derruba a tela.
const ehPasta = (c) => { try { return statSync(c).isDirectory(); } catch { return false; } };
const subdirs = (d) => (existsSync(d) ? readdirSync(d).filter((f) => ehPasta(join(d, f))) : []);
// pipeline.json ilegível ou de outra ferramenta: null (a demanda fica fora da lista).
const pipelineDe = (arq) => { try { const p = lerJson(arq, null); return pipelineDoHub(p) ? p : null; } catch { return null; } };
const PAPEL_ESTAGIO = { reviewer: 'review', tester: 'e2e', document: 'document' };

// Layout padrão (o usuário arrasta e o Estúdio salva em .agy-sdlc/estudio.json).
// Modelo do card com o esforço: no agy o nível já vem no id ("gemini-4-hydrogen-high"); no OpenCode vai depois ("glm-5.3-flash · max").
const comEsforco = (modelo, esforco) => (!modelo ? null : esforco && !String(modelo).endsWith(`-${esforco}`) ? `${modelo} · ${esforco}` : modelo);

export function layoutPadrao(devs, comE2e, comDoc, lentes = []) {
  // Colunas: orquestrador (760) | devs + hub (460) | reviewer, tester, document (460), com corredor de 80 px para os fios.
  const colDev = 860, colRev = 1400, passo = 320;
  const pos = { orq: { x: 20, y: 20 }, hub: { x: colDev, y: 20 + devs.length * passo } };
  devs.forEach((d, i) => { pos[d] = { x: colDev, y: 20 + i * passo }; });
  pos.reviewer = { x: colRev, y: 20 };
  // Enxame: as lentes empilham na coluna do reviewer, e o que vem depois passa para a coluna seguinte.
  lentes.forEach((l, i) => { pos[l] = { x: colRev, y: 20 + (i + 1) * passo }; });
  const colFim = lentes.length ? colRev + 540 : colRev, antes = lentes.length ? 0 : 1;
  if (comE2e) pos.tester = { x: colFim, y: 20 + antes * passo };
  if (comDoc) pos.document = { x: colFim, y: 20 + (comE2e ? antes + 1 : antes) * passo };
  return pos;
}

const FOLGA = 20;
const seTocam = (a, b) => a.x < b.x + b.w + FOLGA && b.x < a.x + a.w + FOLGA && a.y < b.y + b.h + FOLGA && b.y < a.y + a.h + FOLGA;
/**
 * Tira um card de cima do outro. Fica onde está o que o dono pôs nesta demanda (`presos`), o orquestrador e o time. O resto volta ao lugar padrão se
 * bater em alguém (o lugar herdado do projeto era de outra demanda) e, se ainda bater, desce até caber. Mexe nos próprios nós.
 */
export function semSobrepor(nos, { padrao = {}, presos = {}, time = [] } = {}) {
  const firme = (n) => n.id === 'orq' || !!presos[n.id];
  const postos = [...time, ...nos.filter(firme)];
  for (const n of nos) {
    if (firme(n)) continue;
    const bate = () => postos.find((o) => seTocam(n, o));
    if (bate() && padrao[n.id]) Object.assign(n, padrao[n.id]);
    for (let o = bate(); o; o = bate()) n.y = o.y + o.h + FOLGA;
    postos.push(n);
  }
  return nos;
}

/** Lentes da revisão mais recente (agentes reviewer-<lente> com run nessa tentativa). */
function lentesDaRevisao(runsDir) {
  const tentativa = (run) => Number(/^review-(\d+)/.exec(run || '')?.[1] || 0);
  const ids = LENTES.map((l) => `reviewer-${l}`);
  const runs = Object.fromEntries(ids.map((id) => [id, tentativa(ultimoRun(runsDir, 'review', id))]));
  const atual = Math.max(tentativa(ultimoRun(runsDir, 'review', 'reviewer')), ...Object.values(runs));
  return ids.filter((id) => runs[id] && runs[id] === atual);
}

/** Último run (por mtime) do agente; `estagio` pode ser uma lista: o gerente do enxame tem um run por modo. */
function ultimoRun(runsDir, estagio, agente) {
  const prefixos = [].concat(estagio);
  const runs = subdirs(runsDir).filter((r) => prefixos.some((e) => r === e || r.startsWith(`${e}-`))).filter((r) => existsSync(join(runsDir, r, agente)));
  runs.sort((a, b) => statSync(join(runsDir, a, agente)).mtimeMs - statSync(join(runsDir, b, agente)).mtimeMs);
  return runs.pop() || null;
}

/** HH:MM:SS no relógio da máquina: os eventos são gravados em UTC e a tela mostrava três horas a mais. */
const horaDe = (t) => { const d = new Date(t || NaN); return Number.isNaN(d.getTime()) ? '' : [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':'); };

/** Formata eventos do hub como linhas de terminal ({ t, tipo }). */
export function linhasDeEventos(ev) {
  const out = [];
  for (const e of ev) {
    const hora = horaDe(e.t);
    if (e.tipo === 'inicio') out.push({ t: `${hora}  sessão aberta · ${e.persona || ''}`, tipo: 'meta' });
    else if (e.tipo === 'modelo') out.push({ t: `${hora}  modelo ${e.modelo}`, tipo: 'meta' });
    else if (e.tipo === 'esforco' && e.aplicado) out.push({ t: `${hora}  esforço ${e.aplicado}${e.pedido && e.pedido !== e.aplicado ? ` (pedido ${e.pedido}, o modelo não tem)` : ''}`, tipo: 'meta' });
    else if (e.tipo === 'passo' && e.status !== 'pending') out.push({ t: `${hora}  ${e.status === 'failed' ? '✗' : '▸'} ${e.titulo || e.ferramenta}`, tipo: e.status === 'failed' ? 'erro' : 'passo' });
    else if (e.tipo === 'passo') out.push({ t: `${hora}  ▸ ${e.titulo || e.ferramenta}`, tipo: 'passo' });
    else if (e.tipo === 'permissao') out.push({ t: `${hora}  ${e.decisao === 'negar' ? 'negado' : 'permitido'}  ${e.regra} · ${String(e.alvo || '').slice(0, 90)}`, tipo: e.decisao === 'negar' ? 'negado' : 'permitido' });
    else if (e.tipo === 'texto') { for (const l of String(e.trecho || '').trim().split('\n').slice(-4)) if (l.trim()) out.push({ t: `${hora}  ${l.slice(0, 160)}`, tipo: 'fala' }); }
    else if (e.tipo === 'cutucada') out.push({ t: `${hora}  ⟳ ${e.motivo}`, tipo: 'aviso' });
    else if (e.tipo === 'passagem') out.push({ t: `${hora}  ⇄ passagem ${e.de} → ${e.para} · ${e.erro ? `sem resumo: ${e.erro}` : `${e.arquivos} arquivo(s), ${e.passos} passo(s)`}`, tipo: 'aviso' });
    else if (e.tipo === 'relancado') out.push({ t: `${hora}  ⟳ relançado (${e.motivo})`, tipo: 'aviso' });
    else if (e.tipo === 'licoes') out.push({ t: `${hora}  ${e.motivo ? `lições não registradas: ${e.motivo}` : `lições registradas: ${e.registradas}`}`, tipo: e.motivo ? 'aviso' : 'meta' });
    else if (e.tipo === 'revisao_mesmo_motor') out.push({ t: `${hora}  revisão no mesmo motor de quem construiu (${e.motor})`, tipo: 'aviso' });
    else if (e.tipo === 'controle') out.push({ t: `${hora}  ✉ orquestrador: ${String(e.texto || e.acao).slice(0, 140)}`, tipo: 'aviso' });
    else if (e.tipo === 'fim') out.push({ t: `${hora}  ✓ resultado: ${e.status}`, tipo: e.status === 'ok' ? 'ok' : 'aviso' });
    else if (e.tipo === 'erro') out.push({ t: `${hora}  ✗ ${e.fase}: ${e.erro}`, tipo: 'erro' });
  }
  return out;
}

export function estadoAgente(base, estagioAtual, estagioDoNo, rodando) {
  const ev = lerJsonl(join(base, 'eventos.jsonl'));
  let resultado = null;
  try { resultado = lerJson(join(base, 'resultado.json'), null); } catch { resultado = null; }
  let sessao = {};
  try { sessao = lerJson(join(base, 'sessao.json'), {}); } catch { sessao = {}; }
  // Só a sessão atual: depois de cota/troca, o mesmo run abre uma sessão nova no outro motor, e o erro da anterior
  // não pode deixar o card em "erro" enquanto a nova trabalha.
  const desde = ev.map((e) => e.tipo).lastIndexOf('inicio');
  const fim = [...ev.slice(Math.max(desde, 0))].reverse().find((e) => e.tipo === 'fim' || e.tipo === 'erro');
  let estado;
  if (!fim && !sessao.fim && rodando && estagioAtual === estagioDoNo) estado = 'ativo';
  else if (fim?.tipo === 'erro') estado = 'erro';
  else if (resultado?.status === 'bloqueado') estado = 'bloqueado';
  else if (resultado?.veredito === 'reprovado') estado = 'reprovado';
  else if (resultado?.status === 'ok') estado = 'ok';
  else estado = 'fila';
  return { ev, resultado, sessao, estado };
}

// O OpenCode diz a ferramenta só ao abrir o passo; a conclusão vem sem nome. Com toolCallId, é o passo do mesmo id. Sem ele,
// só vale se havia um único passo aberto: com dois, não dá para saber de qual é (e o título de um comando viraria caminho).
function ferramentaDoPasso(ev, i, desde) {
  const antes = ev.slice(desde + 1, i).filter((x) => x.tipo === 'passo');
  const id = ev[i].toolCallId;
  if (id) return antes.find((x) => x.toolCallId === id && x.ferramenta)?.ferramenta || '';
  const abertos = [];
  for (const x of antes) {
    const fim = x.status === 'completed' || x.status === 'failed';
    if (x.ferramenta && !fim) abertos.push(x.ferramenta);
    else if (fim) { const k = x.ferramenta ? abertos.indexOf(x.ferramenta) : abertos.length === 1 ? 0 : -1; if (k >= 0) abertos.splice(k, 1); else if (!x.ferramenta) return ''; }
  }
  return abertos.length === 1 ? abertos[0] : '';
}

const ACAO_MS = 20000;
/** Ação atual para a fábrica: o último passo ou fala da sessão com menos de 20 s, ou null (aí o agente está pensando). */
export function acaoAtual(ev, agora = Date.now()) {
  const desde = ev.map((e) => e.tipo).lastIndexOf('inicio');
  const raiz = ev[desde]?.cwd || '';
  for (let i = ev.length - 1; i > desde; i--) {
    const e = ev[i];
    if (e.tipo === 'fim' || !(agora - Date.parse(e.t) < ACAO_MS)) return null;
    const a = acaoDoEvento(e.tipo === 'passo' && !e.ferramenta ? { ...e, ferramenta: ferramentaDoPasso(ev, i, desde) } : e, raiz);
    if (a) return a;
  }
  return null;
}

const FASES = new Set(['cota', 'permissao', 'pergunta', 'processo', 'resultado', 'sandbox', 'infra']);
/**
 * Tela do monitor da fábrica: os últimos passos da sessão atual, com a mesma ação segura do balão (nunca o título cru).
 * Cada linha: { h: 'HH:MM:SS', tipo, texto?, falhou? }. tipo: editar|rodar|ler|buscar|web|ferramenta|negado|cutucada|relancado|erro|fim.
 */
export function telaDoAgente(ev, n = 6) {
  const desde = ev.map((e) => e.tipo).lastIndexOf('inicio');
  const raiz = ev[desde]?.cwd || '';
  const out = [];
  const por = (e, l) => { const h = horaDe(e.t); const ult = out[out.length - 1]; if (ult && ult.tipo === l.tipo && ult.texto === l.texto && !!ult.falhou === !!l.falhou) ult.h = h; else out.push({ h, ...l }); };
  for (let i = Math.max(desde, 0); i < ev.length; i++) {
    const e = ev[i];
    if (e.tipo === 'passo' && e.status !== 'pending') {
      const a = acaoDoEvento(!e.ferramenta ? { ...e, ferramenta: ferramentaDoPasso(ev, i, desde) } : e, raiz);
      if (a && a.tipo !== 'pensar') por(e, { tipo: a.texto === GENERICAS.ferramenta ? 'ferramenta' : a.tipo, texto: a.texto, ...(e.status === 'failed' ? { falhou: true } : {}) });
    } else if (e.tipo === 'permissao' && e.decisao === 'negar') por(e, { tipo: 'negado' });
    else if (e.tipo === 'cutucada' || e.tipo === 'relancado') por(e, { tipo: e.tipo });
    else if (e.tipo === 'erro') por(e, { tipo: 'erro', texto: FASES.has(e.fase) ? e.fase : 'infra' });
    else if (e.tipo === 'fim') por(e, { tipo: 'fim', texto: e.status === 'ok' ? 'ok' : 'outro' });
  }
  return out.slice(-n);
}

/** Por que o agente parou: cota | permissao | pergunta | infra, ou null se não parou. */
export function bloqueioDe(ev, estado) {
  if (estado !== 'erro' && estado !== 'bloqueado') return null;
  const sessao = ev.slice(Math.max(ev.map((e) => e.tipo).lastIndexOf('inicio'), 0)).filter((e) => e.tipo === 'erro' || e.tipo === 'alerta');
  const teve = (...chaves) => sessao.some((e) => chaves.includes(e.fase || e.codigo));
  if (teve('cota')) return 'cota';
  if (teve('permissao', 'sandbox')) return 'permissao';
  return estado === 'bloqueado' || teve('pergunta') ? 'pergunta' : 'infra';
}

// Gerente do enxame: o hub grava runs/<modo>-N/gerente (vigia junto do build, gerente-N na revisão, conflito e correção na
// entrada da fase na mãe). O card mostra o mais recente; o modo do run diz quando ele pode estar vivo.
const RUNS_GERENTE = ['vigia', 'gerente', 'conflito', 'correcao'];
const modoDoRun = (run) => RUNS_GERENTE.find((m) => run === m || String(run).startsWith(`${m}-`)) || null;
/** Estágio da fase em que o gerente do modo do run trabalha (o "agora" que o estadoAgente compara), ou null. */
const estagioDoGerente = (pf, run) => {
  const modo = modoDoRun(run);
  if (modo === 'vigia') return pf.estado === 'rodando' && pf.estagio === 'build' ? modo : null;
  if (modo === 'gerente') return pf.estado === 'rodando' && pf.estagio === 'gerente' ? modo : null;
  return pf.estado === 'concluido' && !pf.integrada_em ? modo : null; // conflito/correção: a fase pronta entrando na mãe
};

const STATUS = { preparando: 'preparando', ativo: 'trabalhando', ok: 'entregou', erro: 'erro', bloqueado: 'bloqueado', reprovado: 'reprovou', fila: 'na fila', aprovando: 'aprovando', atencao: 'precisa de você', monitorando: 'monitorando', integrando: 'integrando' };

/** Estado completo de uma demanda para o Estúdio. */
export function grafoDemanda(repo, slug, agora = Date.now()) {
  const p = lerJson(join(repo, 'specs', slug, 'pipeline.json'));
  const runsDir = join(repo, 'specs', slug, 'runs');
  const tarefasDir = join(repo, 'specs', slug, 'tarefas');
  const devs = existsSync(tarefasDir) ? readdirSync(tarefasDir).filter((f) => /^dev-\d+\.md$/.test(f)).map((f) => f.replace('.md', '')).sort((a, b) => Number(a.slice(4)) - Number(b.slice(4))) : [];
  const comE2e = p.estagios.includes('e2e');
  const comDoc = p.estagios.includes('document');
  const rodando = existsSync(join(repo, 'specs', slug, '.lock'));
  const nos = [];

  // Orquestrador (terminal real do Claude Code).
  const precisa = ['bloqueado', 'esgotado'].includes(p.estado);
  const orqEstado = p.estado === 'aguardando_aprovacao' ? 'aprovando' : p.estado === 'aguardando_infra' ? 'monitorando' : precisa ? 'atencao' : p.estado === 'concluido' ? 'ok' : 'monitorando';
  nos.push(comAcaoDoOrq(repo, { id: 'orq', tipo: 'terminal', titulo: 'Orquestrador', ...rotulosOrq(repo), persona: 'orquestrador', estado: orqEstado, status: STATUS[orqEstado], statusChave: orqEstado, w: 560, h: 420, linhas: [] }));

  const team = lerTeam(repo);
  // `alvo`: de onde vêm os runs (padrão a própria demanda; a fase do enxame tem a sua pasta). `pasta`: o nome do agente nos runs.
  const agente = (id, papel, estagio, sub, extra = {}, alvo = { runsDir, p }, pasta = id) => {
    const run = ultimoRun(alvo.runsDir, estagio, pasta);
    const base = run ? join(alvo.runsDir, run, pasta) : null;
    // Lista de estágios (gerente): o estágio do nó é o modo do run, e o "agora" vem da fase.
    const [atual, doNo] = Array.isArray(estagio) ? [run ? estagioDoGerente(alvo.p, run) : null, modoDoRun(run)] : [alvo.p.estagio, estagio];
    const { semSessao, ...resto } = extra; // semSessao: estado do card antes de a sessão existir (padrão: na fila)
    const st = base ? estadoAgente(base, atual, doNo, rodando) : { ev: [], resultado: null, sessao: {}, estado: semSessao || 'fila' };
    const linhas = linhasDeEventos(st.ev);
    nos.push({
      ...resto, ...(st.ev.some((e) => e.tipo === 'revisao_mesmo_motor') ? { mesmoMotor: true } : {}),
      id, tipo: 'agente', papel, titulo: id, sub, motor: NOME_MOTOR[st.sessao.motor || motorDe(team, papel)] || 'agy', persona: `sdlc-${papel}`, estado: st.estado, status: STATUS[st.estado], statusChave: st.estado === 'ativo' && st.sessao.assumido ? 'assumido' : st.estado, assumido: st.estado === 'ativo' && !!st.sessao.assumido,
      run, w: 460, h: 290, modelo: comEsforco(st.sessao.modelo, st.sessao.esforco), pids: st.sessao.pids || [], pty: st.sessao.pty || null, sessionId: st.sessao.sessionId || null, modo: st.sessao.modo || (run ? 'acp' : null),
      linhas: linhas.slice(-6), passos: st.ev.filter((e) => e.tipo === 'passo').length,
      acao: acaoAtual(st.ev, agora), bloqueadoPor: bloqueioDe(st.ev, st.estado), desde: st.sessao.inicio || null, ate: st.sessao.fim || null,
      negadas: st.ev.filter((e) => e.tipo === 'permissao' && e.decisao === 'negar').length,
      tela: telaDoAgente(st.ev), cutucadas: st.ev.filter((e) => e.tipo === 'cutucada').length, relancados: st.ev.filter((e) => e.tipo === 'relancado').length,
      resumo: st.resultado ? { status: st.resultado.status, veredito: st.resultado.veredito || null, placar: st.resultado.placar || null, gaps: (st.resultado.gaps || []).length, texto: String(st.resultado.resumo || '').slice(0, 300) } : null,
    });
  };
  for (const d of devs) {
    const tarefa = readFileSync(join(tarefasDir, `${d}.md`), 'utf8');
    const m = tarefa.match(/Arquivos seus[^:]*:\s*([^\n]+)/i);
    agente(d, 'dev', p.estagio === 'reproduzir' ? 'reproduzir' : 'build', (m ? m[1] : '').trim().slice(0, 40)); // F7: o dev do reproduzir aparece no card
  }
  const devsAtivos = nos.filter((n) => n.papel === 'dev' && n.estado === 'ativo').length;
  const hubEstado = rodando && p.estagio === 'build' && !devsAtivos ? 'integrando' : rodando && p.estagio === 'e2e' ? 'ativo' : p.historico.some((h) => h.estagio === 'build' && h.resultado === 'pass') ? 'ok' : 'fila';
  nos.push({ id: 'hub', tipo: 'hub', titulo: 'Hub', sub: `integração · ${p.branch}`, motor: 'node', persona: 'hub do agy-sdlc', estado: hubEstado === 'integrando' ? 'ativo' : hubEstado, status: STATUS[hubEstado], statusChave: hubEstado, w: 460, h: 150,
    linhas: p.historico.slice(-3).map((h) => ({ t: `${h.estagio} ${h.tentativa} · ${h.resultado} · ${String(h.motivo).slice(0, 60)}`, tipo: h.resultado === 'pass' ? 'ok' : h.resultado === 'fail' ? 'aviso' : 'erro' })) });
  agente('reviewer', 'reviewer', 'review', 'conformidade');
  const lentes = lentesDaRevisao(runsDir);
  for (const l of lentes) agente(l, 'reviewer', 'review', l.slice('reviewer-'.length), { lente: l.slice('reviewer-'.length) });
  if (comE2e) agente('tester', 'tester', 'e2e', 'playwright');
  if (comDoc) agente('document', 'document', 'document', 'histórico');
  // E4 enxame: cada fase é um grupo (o gerente e os devs dela), com os runs da sub-demanda.
  const fios0 = [];
  const grupos = p.adw === 'enxame' ? fasesDoEnxame(repo, slug) : [];
  grupos.forEach((g, gi) => {
    const dirF = join(repo, 'specs', `${slug}--${g.id}`);
    const pf = lerJson(join(dirF, 'pipeline.json'), null);
    if (!pf) return;
    const alvo = { runsDir: join(dirF, 'runs'), p: pf };
    // Moldura da fase: o gerente (líder) em cima, os devs em linhas de 3 embaixo. 1000 px entre fases cabe a moldura.
    // Começa abaixo do hub da mãe (que desce uma linha por tarefa dev-N.md da própria mãe).
    const x0 = 36 + (gi % 3) * 1000; const y0 = Math.max(1620, 20 + devs.length * 320 + 150 + 110) + Math.floor(gi / 3) * 920;
    // Os devs da fase: os que o hub já marcou no pipeline e os das tarefas da fase (antes de o build começar).
    const nomes = [...new Set([...g.devs.map((d) => d.nome), ...devsDaPasta(join(dirF, 'tarefas'))])].sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)));
    // Sem sessão ainda: com a fase aberta, o card fica na tela. No build com a mãe rodando, o dev está preparando o
    // worktree (dependências, .env) antes de a sessão abrir; fora disso, na fila.
    const preparando = rodando && pf.estado === 'rodando' && pf.estagio === 'build';
    // O teste de aceite da fase é escrito e conferido antes do build dela.
    const doAceite = (pf.estagios || []).includes('aceite') ? ['qualidade', 'produto'].map((x) => [x, x, 'aceite', {}]) : [];
    const membros = [['gerente', 'gerente', RUNS_GERENTE, { lider: true }], ...doAceite, ...nomes.map((d) => [d, 'dev', 'build', preparando && pf.tarefas?.[d]?.estado !== 'aprovada' ? { semSessao: 'preparando' } : {}])];
    membros.forEach(([nome, papel, estagio, mais], i) => {
      const id = `${g.id}/${nome}`;
      agente(id, papel, estagio, `fase ${g.id}`, { grupo: g.id, faseAberta: !g.integrada, ...mais }, alvo, nome);
      const no = nos[nos.length - 1];
      const k = i - 1;
      Object.assign(no, { w: 300, h: 190 }, i ? { x: x0 + (k % 3) * 310, y: y0 + 230 + Math.floor(k / 3) * 210 } : { x: x0 + 310, y: y0 });
      if (i) fios0.push({ de: `${g.id}/gerente`, para: id, ativo: no.estado === 'ativo', rotulo: '', enxame: true });
    });
    fios0.push({ de: 'hub', para: `${g.id}/gerente`, ativo: false, rotulo: '' });
  });

  // Fios: caminho do pipeline; "ativo" = mensagem em trânsito agora.
  const ativo = (id) => nos.find((n) => n.id === id)?.estado === 'ativo';
  const t = p.tentativa_build;
  const fios = [];
  for (const d of devs) {
    fios.push({ de: 'orq', para: d, ativo: ativo(d), rotulo: ativo(d) ? (t > 1 ? `gaps → ${d}` : 'tarefa') : '' });
    fios.push({ de: d, para: 'hub', ativo: rodando && p.estagio === 'build' && nos.find((n) => n.id === d)?.estado === 'ok' && hubEstado === 'integrando', rotulo: '' });
  }
  fios.push(...fios0);
  fios.push({ de: 'hub', para: 'reviewer', ativo: ativo('reviewer'), rotulo: ativo('reviewer') ? 'diff' : '' });
  for (const l of lentes) fios.push({ de: 'hub', para: l, ativo: ativo(l), rotulo: ativo(l) ? 'diff' : '' });
  if (comE2e) fios.push({ de: 'reviewer', para: 'tester', ativo: ativo('tester'), rotulo: ativo('tester') ? 'app no ar' : '' });
  const ultimo = comDoc ? 'document' : comE2e ? 'tester' : 'reviewer';
  if (comDoc) fios.push({ de: comE2e ? 'tester' : 'reviewer', para: 'document', ativo: ativo('document'), rotulo: ativo('document') ? 'relatórios' : '' });
  fios.push({ de: ultimo, para: 'orq', ativo: p.estado === 'aguardando_aprovacao', rotulo: p.estado === 'aguardando_aprovacao' ? 'aprovação' : '' });
  // Reprovação volta ao dev dono (gaps pendentes).
  for (const g of p.gaps_pendentes || []) if (devs.includes(g.dono) && !fios.some((f) => f.de === 'hub' && f.para === g.dono)) fios.push({ de: 'hub', para: g.dono, ativo: p.estagio === 'build', rotulo: p.estagio === 'build' ? 'correção' : '', retorno: true });

  let layout = {};
  let geral = {};
  try { const todos = lerJson(join(repo, '.agy-sdlc', 'estudio.json'), {}); layout = todos[slug] || {}; geral = todos['*'] || {}; } catch { layout = {}; }
  const padrao = layoutPadrao(devs, comE2e, comDoc, lentes);
  // Ordem: padrão → arranjo do projeto ('*') → o que foi salvo nesta demanda.
  for (const n of nos) Object.assign(n, padrao[n.id] || (n.grupo ? { x: n.x, y: n.y } : { x: 20, y: 20 }), geral[n.id] || {}, layout[n.id] || {});
  // Com todos os nós, inclusive os que ainda não apareceram: o card que nasce depois não empurra os outros. A moldura do enxame já tem o seu lugar.
  semSobrepor(nos.filter((n) => !n.grupo), { padrao, presos: layout, time: timeComLayout(repo, team, nos, geral, layout) });

  // Cards nascem com as sessões: o orquestrador sempre; cada agente só quando a sessão dele foi criada;
  // o hub quando o build começou (alguma sessão de dev existe ou já há estágio no histórico).
  // Enxame: membro de fase aberta fica na tela mesmo sem sessão (preparando ou na fila).
  const temSessao = (n) => n.tipo !== 'agente' || !!n.run || (!!n.grupo && n.faseAberta);
  const hubVisivel = p.historico.length > 0 || nos.some((n) => n.papel === 'dev' && n.run);
  const visiveis = nos.filter((n) => n.id === 'orq' || (n.id === 'hub' ? hubVisivel : temSessao(n)));
  const ids = new Set(visiveis.map((n) => n.id));
  const trava = rodando ? lerTrava(join(repo, 'specs', slug, '.lock')) : null;
  const time = timeComLayout(repo, team, visiveis, geral, layout, trava?.inicio ? trabalhandoNosRuns(runsDir, trava.inicio) : []);

  return {
    slug, estado: p.estado, estagio: p.estagio, estagios: p.estagios, tentativa: p.tentativa_build, motivo: p.motivo || null,
    branch: p.branch, base: p.base, rodando, historico: p.historico, atualizado: p.atualizado, entrega: p.entrega || null, donosGaps: donosDosGaps(p, devs),
    // Plano da demanda (docs/planos/<slug>/plano.html): o botão "Plano" só aparece com ele; `fase` só em demanda por fases.
    temPlano: existsSync(join(repo, 'docs', 'planos', slug, 'plano.html')), ...(p.fase ? { fase: p.fase, fasesFechadas: p.fases_fechadas || [] } : {}),
    ...(grupos.length ? { fases: grupos } : {}),
    nos: visiveis, fios: fios.filter((f) => ids.has(f.de) && ids.has(f.para)),
    // E6-5: o time sempre visível. Os cards de papel não entram em `nos` (a fábrica e as contagens seguem as sessões).
    time, fiosTime: fiosDoTime(visiveis),
  };
}

/** Cards permanentes do time com o arranjo salvo do projeto ('*') e da demanda por cima do padrão. */
function timeComLayout(repo, team, nos, geral = {}, layout = {}, trabalhando = []) {
  return cardsDoTime(repo, team, nos, { trabalhando }).map((n) => Object.assign(n, geral[n.id] || {}, layout[n.id] || {}));
}

/** Devs que recebem correção agora ("*" = todos). */
const donosDosGaps = (p, devs) => {
  const donos = new Set((p.estado === 'rodando' && p.estagio === 'build' && p.gaps_pendentes || []).map((g) => g.dono));
  return devs.filter((d) => donos.has('*') || donos.has(d));
};

/** `sub` (harness) e `motor` (marca) do card do orquestrador, pelo painel Time (team.json → orquestrador); sem a chave, Claude Code. */
function rotulosOrq(repo) {
  try {
    const reg = lerJson(join(repo, '.agy-sdlc', 'orquestrador.json'), {});
    return rotulosDoOrq(equipeComOrquestradorEfetivo(lerTeam(repo), reg));
  } catch { return { sub: 'Claude Code', motor: 'Claude' }; }
}

// O servidor preenche `atividade` e `estado` do orquestrador depois de montar o grafo: a ação é lida na hora de enviar.
const comAcaoDoOrq = (repo, n) => Object.defineProperty(n, 'acao', { enumerable: true, get() { return this.estado === 'ativo' ? acaoDaAtividade(this.atividade, repo) : null; } });

/** Grafo sem demanda: só o orquestrador, pronto para planejar a primeira. */
export function grafoVazio(repo) {
  let layout = {};
  try { layout = lerJson(join(repo, '.agy-sdlc', 'estudio.json'), {})['*'] || {}; } catch { layout = {}; }
  let team = {};
  try { team = lerTeam(repo); } catch { team = {}; }
  return {
    slug: null, estado: 'sem_demanda', estagio: null, estagios: [], tentativa: 0, motivo: null, branch: '—', base: null, rodando: false, historico: [], atualizado: null,
    nos: [comAcaoDoOrq(repo, { id: 'orq', tipo: 'terminal', titulo: 'Orquestrador', ...rotulosOrq(repo), persona: 'orquestrador', estado: 'monitorando', status: 'pronto para planejar', statusChave: 'pronto', w: 760, h: 520, x: 20, y: 20, linhas: [], ...(layout.orq || {}) })],
    fios: [],
    time: timeComLayout(repo, team, [], layout), fiosTime: [],
  };
}

export const ESTADOS_EM_VOO = ['rodando', 'aguardando_aprovacao', 'aguardando_infra'];

/**
 * Lista de demandas do projeto (resumo). F9: cada uma diz se está em voo (`emVoo`: rodando, aguardando aprovação ou
 * infra) e quantos agentes usa agora (`agentes`: trava do slug viva × agentes do estágio; 0 sem estágio vivo).
 */
export function demandas(repo) {
  const dir = join(repo, 'specs');
  let team = {};
  try { team = lerTeam(repo); } catch { team = {}; }
  return subdirs(dir).map((s) => ({ s, p: pipelineDe(join(dir, s, 'pipeline.json')) })).filter(({ p }) => p && !p.fase_de).map(({ s, p }) => {
    const vivo = p.estado === 'rodando' && !!lerTrava(join(dir, s, '.lock'))?.vivo;
    return { slug: s, estado: p.estado, estagio: p.estagio, tentativa: p.tentativa_build, atualizado: p.atualizado, entregue: !!p.entrega, ...(p.espera_dono ? { esperaDono: true } : {}), ...(p.fase ? { fase: p.fase } : {}), emVoo: ESTADOS_EM_VOO.includes(p.estado), categoria: categoriaDe({ ...p, slug: s }), agentes: vivo ? agentesDoEstagio(repo, { ...p, slug: s }, team) : 0, ...(p.adw === 'enxame' ? { fases: fasesDoEnxame(repo, s) } : {}) };
  }).sort((a, b) => String(b.atualizado).localeCompare(String(a.atualizado)));
}

/** As demandas em voo, lado a lado: [{ slug, estado, estagio, agentes }], da mais recente para a mais antiga. */
export const demandasEmVoo = (repo, lista = demandas(repo)) => lista.filter((d) => d.emVoo).map((d) => ({ slug: d.slug, estado: d.estado, estagio: d.estagio, agentes: d.agentes }));

/** Detalhe de uma sessão agy para o inspetor. */
export function detalheAgente(repo, slug, run, agente) {
  const base = join(repo, 'specs', slug, 'runs', run, agente);
  if (!/^[\w.-]+$/.test(run) || !/^[\w.-]+$/.test(agente) || !existsSync(base)) return null;
  const ev = lerJsonl(join(base, 'eventos.jsonl'));
  const ler = (f) => (existsSync(join(base, f)) ? readFileSync(join(base, f), 'utf8') : null);
  return {
    linhas: linhasDeEventos(ev),
    permissoes: ev.filter((e) => e.tipo === 'permissao').map((e) => ({ t: horaDe(e.t), decisao: e.decisao, regra: e.regra, alvo: String(e.alvo || '').slice(0, 200) })),
    resultado: ler('resultado.json'),
    prompt: ler('prompt.md'),
    evidencias: listarEvidencias(base),
    sessao: (() => { try { return JSON.parse(ler('sessao.json') || '{}'); } catch { return {}; } })(),
  };
}

/**
 * Freios para a tela (SSE): parada geral ou dreno, pausa do hub e demandas paradas por área protegida. Só lê; o motivo é
 * texto do dono ou do hub, nunca de agente. null quando nada está freado.
 */
export function freiosDaTela(repo, lista = demandas(repo), agora = Date.now()) {
  const parada = lerParada(repo); const pausa = lerPausa(repo, agora);
  const protegidas = lista.filter((d) => d.esperaDono && !d.entregue).map((d) => d.slug);
  if (!parada && !pausa && !protegidas.length) return null;
  return {
    parada: parada ? { modo: ['dreno', 'imediata', 'parado'].includes(parada.modo) ? parada.modo : 'parado' } : null,
    pausa: pausa ? { tudo: !!pausa.tudo, tipos: [...new Set(pausa.itens.map((i) => i.tipo))] } : null,
    protegidas,
  };
}
