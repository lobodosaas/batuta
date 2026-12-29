// F8: o laço do hub. `passo` decide, sem efeito colateral além do registro "acordado", o que fazer com cada demanda;
// `executar` faz (stage destacado com a trava, retomar-infra, acordar o orquestrador). A casca do Estúdio chama os dois.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { demandas, espacoDePids, lerTrava as lerTravaReal, semPipeline } from './ausente.mjs';
import { configAutonomia, ehEscura, soDoDono } from './autonomia.mjs';
import { esperandoAprovacao, aprovarIntent, aprovadoPeloDono } from './aprovacao.mjs';
import { causaDeRetomada, retomarAuto, temRetomada } from './retomada-auto.mjs';
import { contaPronta } from './e2e-conta.mjs';
import { retomarDemanda } from './retomar.mjs';
import { arquivosDaSpec, cruzam, fusoDe, lerParada, lerPausa, limitesAtingidos, sobreposicao, tocados, usoDoDia } from './freios.mjs';
import { adwDoIntent, lerTeam } from './pipeline.mjs';
import { conferirFundacao } from './fundacao.mjs';
import { faltaConferencia } from './plano-papeis.mjs';
import { retomarInfra } from './retomar-infra.mjs';
import { pendenciaNegacao } from './negacoes.mjs';
import { ESTAGIOS } from './stages.mjs';
import { raizWorktrees } from './worktrees.mjs';
import { gravarJson, lerJson } from './util.mjs';
import { agentesDoEstagio, agentesPorMotor, cabePorMotor, maxAgentes, maxDemandas, proximaVaga, reservasAbrindo, tarefasDe, usoDoProjeto } from './vagas.mjs';
import { motorDe, tetoDoMotor } from './motores.mjs';
import { jaNaBase, registrarJaNaBase } from './entregue-fora.mjs';

/** Depois de tantos lances do mesmo estágio sem o pipeline.json mudar, o laço desiste e chama o orquestrador. */
export const MAX_LANCES = 3;
/** Teto de idade da trava (team.laco_teto_min, padrão 240 min): passou, o stage está preso; o laço o mata e chama o orquestrador. */
export const TETO_PADRAO_MIN = 240;
/** O `estagio_inicio` mais novo que o pipeline.json vale como "resultado ainda não gravado" por até esta janela. */
export const JANELA_RESULTADO_MS = 10 * 60000;
const BLOQUEIO_DO_AGENTE = ['agente', 'spec', 'acesso']; // tipoDaFalha (ambiente.mjs) trata os três como do agente

export const arqLaco = (repo) => join(repo, '.agy-sdlc', 'laco.json');
export function lerLaco(repo) {
  let l = {};
  try { l = lerJson(arqLaco(repo), {}); } catch { l = {}; }
  return { acordados: l.acordados && typeof l.acordados === 'object' ? l.acordados : {}, lances: l.lances && typeof l.lances === 'object' ? l.lances : {}, naoAbre: l.naoAbre && typeof l.naoAbre === 'object' ? l.naoAbre : {}, ociosos: l.ociosos && typeof l.ociosos === 'object' ? l.ociosos : {}, entregas: l.entregas && typeof l.entregas === 'object' ? l.entregas : {} };
}
const gravarLaco = (repo, l) => gravarJson(arqLaco(repo), l);

/** Hash do intent + SPEC do slug: a marca "não abre" vale enquanto os dois não mudam. */
export function hashDoPlano(repo, slug) {
  const h = createHash('sha1');
  for (const arq of [join(repo, 'intent', `${slug}.md`), join(repo, 'specs', slug, 'SPEC.md')]) h.update(lerBruto(arq) ?? '\0');
  return h.digest('hex');
}
/** O init recusou de forma permanente: o laço não tenta abrir este intent de novo até o intent ou a SPEC mudar. */
export function marcarNaoAbre(repo, slug, motivo) {
  const l = lerLaco(repo);
  l.naoAbre[slug] = { hash: hashDoPlano(repo, slug), motivo: String(motivo || '').slice(0, 300) };
  gravarLaco(repo, l);
}

/** Grava que o orquestrador foi acordado por esta versão (`atualizado`) da demanda: não acorda de novo até ela mudar. */
export function marcarAcordado(repo, slug, atualizado) {
  const l = lerLaco(repo);
  l.acordados[slug] = atualizado;
  gravarLaco(repo, l);
}

/** A retomada automática dá ao estágio lances novos. */
export function zerarLances(repo, slug) {
  const l = lerLaco(repo);
  delete l.lances[slug];
  gravarLaco(repo, l);
}

/** Conta um lance do estágio sobre esta versão da demanda. Versão nova zera a conta. */
export function registrarLance(repo, slug, atualizado) {
  const l = lerLaco(repo);
  const antes = l.lances[slug];
  l.lances[slug] = { atualizado, n: antes && antes.atualizado === atualizado ? antes.n + 1 : 1 };
  gravarLaco(repo, l);
  return l.lances[slug].n;
}

/** Freios que vencem o laço: parada (inclusive dreno), pausa que barra estágio e limite de sessões/horas. null = livre. */
export function freiosDoLaco(repo, team, agora = Date.now()) {
  const parada = lerParada(repo);
  if (parada) return `parada geral (${parada.modo})`;
  const pausa = lerPausa(repo, agora);
  if (pausa?.tudo) return `pausa: ${pausa.motivo}`;
  const atingido = limitesAtingidos(team, usoDoDia(repo, agora, fusoDe(team)), ['sessoes_dia', 'horas_agente_dia'])[0];
  return atingido ? atingido.motivo : null;
}

/** Instante (ms) do `estagio_inicio` mais recente da demanda em eventos.jsonl (lê só o final do arquivo), ou 0. */
export function ultimoInicio(repo, slug) {
  const arq = join(repo, '.agy-sdlc', 'eventos.jsonl');
  let txt = '';
  try { const fd = openSync(arq, 'r'); try { const tam = statSync(arq).size; const n = Math.min(tam, 300000); const b = Buffer.alloc(n); readSync(fd, b, 0, n, tam - n); txt = b.toString('utf8'); } finally { closeSync(fd); } } catch { return 0; }
  const linhas = txt.split('\n');
  for (let i = linhas.length - 1; i >= 0; i--) {
    if (!linhas[i].includes('"estagio_inicio"')) continue;
    try { const e = JSON.parse(linhas[i]); if (e.tipo === 'estagio_inicio' && e.slug === slug) return Date.parse(e.t) || 0; } catch { /* linha cortada */ }
  }
  return 0;
}

const motivoBloqueio = (d) => {
  if (d.revisao_teto) return null; // é do dono (caixa), não do orquestrador
  if (BLOQUEIO_DO_AGENTE.includes(d.bloqueio_tipo)) return 'bloqueio_agente';
  if (/^thrash\b/i.test(d.motivo || '')) return 'thrash';
  if (/^agente bloqueado\b/i.test(d.motivo || '')) return 'bloqueio_agente';
  return null;
};

/** Decide uma demanda. `ctx`: { agora, freio, lerTrava, laco, estagiosHub, repo }. */
export function decidirDemanda(d, ctx) {
  const base = { slug: d.slug, atualizado: d.atualizado || null };
  const nada = (motivo) => ({ ...base, acao: 'nada', motivo });
  const acordar = (motivo) => (ctx.laco.acordados[d.slug] === base.atualizado ? nada('orquestrador já acordado por esta versão') : { ...base, acao: 'acordar_orq', motivo });
  const travaDe = () => ctx.lerTrava(join(ctx.repo, 'specs', d.slug, '.lock'));
  const travaViva = () => !!travaDe()?.vivo;
  // E1: retomada automática (teto por demanda); sem ela, ou com o teto gasto, quem decide é o orquestrador como sempre.
  const retomada = (causa, aoEsgotar) => {
    if (!(ctx.auto.retomadas_max > 0)) return null;
    return temRetomada(d, ctx.team) ? { ...base, acao: 'retomar_auto', causa: causa.causa, motor: causa.motor, motivo: causa.causa } : acordar(aoEsgotar);
  };
  // W3: a mesma negação de política três vezes é pendência do dono: o laço não gira a demanda até alguém retomar.
  if (['rodando', 'bloqueado', 'esgotado'].includes(d.estado)) {
    const neg = pendenciaNegacao(ctx.repo, d.slug);
    if (neg) return nada(`pendência do dono: ${neg.papel} negado 3 vezes (${neg.regra}: ${neg.alvo})`);
  }
  switch (d.estado) {
    case 'rodando': {
      // Stage preso: a trava passou do teto de idade. Vale antes dos freios (matar o que travou não começa nada novo).
      const t = travaDe();
      // E4: o estágio `enxame` segura a trava da mãe durante todas as fases (horas, de verdade); o teto dele mede a batida, não o início.
      const desde = d.estagio === 'enxame' && Number(t?.batida) > 0 ? Number(t.batida) : Number(t?.inicio);
      if (t?.vivo && !t.outroEspaco && desde > 0 && ctx.agora - desde > ctx.tetoMs) return { ...base, acao: 'matar_stage', motivo: `trava com ${Math.round((ctx.agora - desde) / 60000)} min${desde === Number(t.batida) && desde !== Number(t.inicio) ? ' sem bater' : ''} (teto ${Math.round(ctx.tetoMs / 60000)})`, pid: t.pid, inicio: t.inicio };
      if (!ctx.estagiosHub.includes(d.estagio)) return nada(`estágio ${d.estagio} é do orquestrador`);
      if (ctx.freio) return nada(`freio: ${ctx.freio}`);
      if (t?.vivo) return nada('estágio rodando (trava viva)');
      // O estágio começou depois da última gravação do pipeline.json e a trava já caiu: o resultado está sendo gravado.
      const ini = ctx.ultimoInicio(d.slug);
      if (ini && ini > (Date.parse(d.atualizado) || 0) && ctx.agora - ini < JANELA_RESULTADO_MS) return nada('estágio terminou e o resultado ainda não foi gravado');
      const lance = ctx.laco.lances[d.slug];
      if (lance && lance.atualizado === base.atualizado && lance.n >= MAX_LANCES) return retomada({ causa: 'laco_sem_progresso', motor: false }, 'laco_sem_progresso') || acordar('laco_sem_progresso');
      return { ...base, acao: 'stage', motivo: d.estagio };
    }
    case 'aguardando_aprovacao': return acordar('aguardando_aprovacao');
    case 'aguardando_infra': {
      if (!(Date.parse(d.infra?.proxima) <= ctx.agora)) return nada('infra: ainda não é a hora');
      if (ctx.freio) return nada(`freio: ${ctx.freio}`);
      if (travaViva()) return nada('estágio rodando (trava viva)');
      return { ...base, acao: 'retomar_infra', motivo: d.infra?.tipo || 'infra' };
    }
    case 'bloqueado': {
      // E1: tester sem conta de teste. Com a conta configurada o laço retoma sozinho; sem ela, pede ao orquestrador uma vez.
      if (d.pedido_conta) {
        if ((d.pedido_conta.n || 0) < 3 && ctx.contaPronta()) return { ...base, acao: 'retomar_auto', causa: 'conta_e2e', semContar: true, motivo: 'conta de teste configurada' };
        return acordar('pedido_conta');
      }
      const c = causaDeRetomada(d);
      const rt = c && retomada(c, 'bloqueio_infra'); if (rt) return rt;
      const m = motivoBloqueio(d); return m ? acordar(m) : nada('bloqueio que não é do agente');
    }
    case 'esgotado': { const c = causaDeRetomada(d); return (c && retomada(c, 'esgotado')) || acordar('esgotado'); }
    default: return nada(d.estado || 'sem estado');
  }
}

/** Ociosidade (fábrica escura): demanda aberta parada há mais de 15 min sem que o laço tenha o que fazer acorda o orquestrador. */
export const OCIOSO_MIN = 15;
export const OCIOSO_MAX = 3;
const NADA_QUE_NAO_E_OCIO = /^freio:|^pendência do dono|sem vaga|trava viva|resultado ainda não gravado|infra: ainda não é a hora/;
function ocioso(d, a, ctx) {
  if (!ehEscura(ctx.team) || d.revisao_teto || d.estado === 'aguardando_infra' || NADA_QUE_NAO_E_OCIO.test(a.motivo || '')) return null;
  if (ctx.lerTrava(join(ctx.repo, 'specs', d.slug, '.lock'))?.vivo) return null;
  const parado = ctx.agora - (Date.parse(d.atualizado) || ctx.agora);
  if (parado < OCIOSO_MIN * 60000) return null;
  const reg = ctx.laco.ociosos[d.slug];
  const n = reg && reg.atualizado === (d.atualizado || null) ? reg.n : 0;
  if (n >= OCIOSO_MAX || (n > 0 && ctx.agora - reg.t < OCIOSO_MIN * 60000)) return null;
  return { slug: d.slug, atualizado: d.atualizado || null, acao: 'acordar_orq', motivo: 'ocioso', detalhe: `${Math.round(parado / 60000)} min parada` };
}

/** Registra que o orquestrador foi acordado por ociosidade (volta a acordar só depois de 15 min, no máximo 3 vezes por versão). */
export function marcarOcioso(repo, slug, atualizado, agora = Date.now()) {
  const l = lerLaco(repo);
  const antes = l.ociosos[slug];
  l.ociosos[slug] = { atualizado, n: antes && antes.atualizado === atualizado ? antes.n + 1 : 1, t: agora };
  gravarLaco(repo, l);
}

/** Demanda concluída sem entrega: na fábrica escura o laço roda `entregar` (todos os gates do hub valem). Até 2 tentativas por versão. */
export const ENTREGAS_MAX = 2;
function decidirEntrega(d, ctx) {
  // Código que já entrou na base por fora (PR do projeto, merge à mão): o laço registra a entrega, em qualquer modo.
  if (d.estado === 'concluido' && !d.entrega && jaNaBase(ctx.repo, d, ctx.team)) return { slug: d.slug, atualizado: d.atualizado || null, acao: 'ja_na_base', motivo: `já está em ${d.base}` };
  if (!ehEscura(ctx.team) || d.estado !== 'concluido' || d.estagio !== 'fim' || d.entrega || d.espera_dono) return null;
  const base = { slug: d.slug, atualizado: d.atualizado || null };
  if (soDoDono(ctx.team, d.base)) return null;
  if (ctx.freio || lerPausa(ctx.repo, ctx.agora)) return { ...base, acao: 'nada', motivo: `freio: ${ctx.freio || 'pausa'}` };
  if (ctx.lerTrava(join(ctx.repo, 'specs', d.slug, '.lock'))?.vivo) return { ...base, acao: 'nada', motivo: 'estágio rodando (trava viva)' };
  const reg = ctx.laco.entregas[d.slug];
  if (reg && reg.atualizado === base.atualizado && reg.n >= ENTREGAS_MAX) return ctx.laco.acordados[d.slug] === base.atualizado ? { ...base, acao: 'nada', motivo: 'orquestrador já acordado por esta versão' } : { ...base, acao: 'acordar_orq', motivo: 'entrega_falhou' };
  return { ...base, acao: 'entregar', motivo: `concluída, base ${d.base}` };
}

/** Conta uma tentativa de entrega sobre esta versão da demanda. */
export function registrarEntrega(repo, slug, atualizado) {
  const l = lerLaco(repo);
  const antes = l.entregas[slug];
  l.entregas[slug] = { atualizado, n: antes && antes.atualizado === atualizado ? antes.n + 1 : 1 };
  gravarLaco(repo, l);
}

/** `agy-hub entregar` como processo destacado (a trava do slug é do próprio comando). */
export function iniciarEntrega(repo, slug) {
  try {
    const filho = spawn(process.execPath, [arqHub(), 'entregar', slug, '--repo', repo], { cwd: repo, detached: true, stdio: 'ignore', windowsHide: true });
    filho.on('error', () => {});
    filho.unref();
    if (!filho.pid) return { ok: false, motivo: 'não abriu o processo' };
    return { ok: true, pid: filho.pid };
  } catch (e) { return { ok: false, motivo: e.message }; }
}

const lerTextoSpec = (repo, slug) => { try { return readFileSync(join(repo, 'specs', slug, 'SPEC.md'), 'utf8'); } catch { return null; } };

/** Arquivos que `git status` do worktree mostra (alterados, novos, renomeados), ou null se não deu para ler. */
export function statusDoWorktree(wt) {
  let bruto;
  try { bruto = execFileSync('git', ['status', '--porcelain', '-z', '--untracked-files=all'], { cwd: wt, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }); } catch { return null; } // sem trim: o 1º caractere pode ser um espaço
  const partes = bruto.split('\0').filter(Boolean);
  const arqs = [];
  for (let i = 0; i < partes.length; i++) {
    const st = partes[i].slice(0, 2); arqs.push(partes[i].slice(3));
    if (/[RC]/.test(st)) { i++; if (partes[i]) arqs.push(partes[i]); }
  }
  return arqs.map((a) => a.replace(/\\/g, '/'));
}

/**
 * Tudo o que a demanda em voo já mexeu: a integração (commitado) e, em cada worktree de dev, o branch do dev e o que
 * ainda não foi commitado. Null se alguma leitura falhar (na dúvida não abre).
 */
function mudancasDaDemanda(repo, team, d, opts) {
  const base = d.base || team.pr_base;
  const mudados = opts.arquivosTocados || tocados;
  const status = opts.statusWorktree || statusDoWorktree;
  const out = [];
  const integrada = mudados(repo, base, `feat/${d.slug}`);
  if (integrada === null || integrada === undefined) return null;
  out.push(...integrada);
  const raiz = join(raizWorktrees(repo, team), d.slug);
  let pastas = [];
  try { pastas = readdirSync(raiz).filter((n) => /^(dev-\d+|integracao)$/.test(n)); } catch { /* sem worktrees ainda */ }
  for (const n of pastas) {
    if (n !== 'integracao') {
      const c = mudados(repo, base, `feat/${d.slug}--${n}`);
      if (c === null || c === undefined) return null;
      out.push(...c);
    }
    const st = status(join(raiz, n));
    if (st === null || st === undefined) return null;
    out.push(...st);
  }
  return out;
}

/**
 * F9: o próximo intent com SPEC aprovada que pode abrir ao lado das demandas em voo, ou null. Só com `max_demandas` >= 2
 * e menos demandas abertas que isso. Abre se a sobreposição de arquivos der vazia com todas as demandas em voo: tanto os
 * arquivos que as SPECs declaram quanto os que cada uma já mudou (integração, branches e worktrees dos devs, commitado ou
 * não). Pasta e glob cruzam com o que cobrem (`cruzam`). Na dúvida (SPEC sem arquivos declarados, SPEC ilegível, sem como
 * ler uma branch ou worktree, glob que não dá para avaliar) não abre. Intent que o init recusou de vez fica de fora até mudar.
 */
function proximaParaAbrir(repo, team, lista, laco, opts) {
  if (maxDemandas(team) < 2) return null;
  const abertas = lista.filter((d) => d.estado !== 'concluido' && d.estagio !== 'fim');
  // Demanda em abertura (reserva `abrindo` viva, init no filho, ainda sem pipeline.json) também é aberta e em voo.
  const abrindo = reservasAbrindo(repo, opts.lerTrava).filter((s) => !abertas.some((d) => d.slug === s));
  if (abertas.length + abrindo.length >= maxDemandas(team)) return null;
  const emVoo = [];
  for (const slug of abrindo) {
    const texto = lerTextoSpec(repo, slug);
    const declarados = texto === null ? [] : arquivosDaSpec(texto);
    if (!declarados.length) return null;
    emVoo.push(declarados);
  }
  for (const d of abertas) {
    const texto = lerTextoSpec(repo, d.slug);
    const declarados = texto === null ? [] : arquivosDaSpec(texto);
    if (!declarados.length) return null; // SPEC da demanda em voo sem arquivos: não dá para provar que não cruza
    const feitos = mudancasDaDemanda(repo, team, d, opts);
    if (feitos === null) return null;
    emVoo.push([...declarados, ...feitos]);
  }
  for (const i of semPipeline(repo)) {
    if (i.spec !== 'approved' || abrindo.includes(i.slug)) continue;
    if (laco.naoAbre[i.slug]?.hash === hashDoPlano(repo, i.slug)) continue;
    const adw = adwDoIntent(lerBruto(join(repo, 'intent', `${i.slug}.md`)) ?? '');
    if (!conferirFundacao(repo, team, adw).ok) continue; // W4: fundação por aprovar é do dono; o init recusaria
    if (faltaConferencia(repo, i.slug, adw)) continue; // quem pede a conferência ao arquiteto é o orquestrador; feita, o laço abre
    const texto = lerTextoSpec(repo, i.slug);
    const meus = texto === null ? [] : arquivosDaSpec(texto);
    if (!meus.length || !tarefasDe(repo, i.slug).length) continue;
    if (sobreposicao(repo, i.slug, texto).length) continue;
    if (emVoo.some((arqs) => arqs.some((a) => meus.some((m) => cruzam(a, m))))) continue;
    return i.slug;
  }
  return null;
}

/**
 * Uma ação por demanda não concluída. Lê o disco; só grava o registro "acordado" (marcar !== false), para o segundo
 * passo sem mudança devolver `nada`. A casca passa marcar:false e marca depois de acordar de verdade.
 * `opts`: { lerTrava, freios(repo, team, agora) → null|texto, team, marcar, estagiosHub, arquivosTocados, statusWorktree }.
 *
 * F9: as ações que começam estágio (`stage`, `retomar_infra`, `abrir`) passam pelas vagas do projeto (vagas.mjs): nunca
 * passam de `max_agentes` e terminar vem antes de começar. Sem vaga vira `nada`. Com `max_demandas` >= 2 e sobreposição
 * vazia, devolve também `abrir` para o próximo intent aprovado.
 */
export function passo(repo, agora = Date.now(), opts = {}) {
  const team = opts.team || lerTeam(repo);
  const freio = (opts.freios || freiosDoLaco)(repo, team, agora) || null;
  const laco = lerLaco(repo);
  const lerTrava = opts.lerTrava || lerTravaReal;
  const tetoMs = (Number(team.laco_teto_min) > 0 ? Number(team.laco_teto_min) : TETO_PADRAO_MIN) * 60000;
  const ctx = { repo, agora, freio, laco, tetoMs, team, auto: configAutonomia(team), contaPronta: () => contaPronta(repo, team), ultimoInicio: opts.ultimoInicio || ((slug) => ultimoInicio(repo, slug)), lerTrava, estagiosHub: opts.estagiosHub || Object.keys(ESTAGIOS) };
  const lista = demandas(repo);
  const acoes = [];
  for (const d of lista) {
    if (d.estado === 'concluido' || d.estagio === 'fim') {
      const e = decidirEntrega(d, ctx);
      if (e) acoes.push(e);
      continue;
    }
    let a = decidirDemanda(d, ctx);
    if (a.acao === 'nada') a = ocioso(d, a, ctx) || a;
    if (a.acao === 'acordar_orq' && a.motivo !== 'ocioso' && opts.marcar !== false) { laco.acordados[d.slug] = a.atualizado; gravarLaco(repo, laco); }
    acoes.push(a);
  }
  // Fábrica escura com `externos`: intent de fora do dono em rascunho também é aprovado pelo orquestrador (aqui, pelo hub).
  if (ctx.auto.externos) for (const i of esperandoAprovacao(repo)) acoes.push({ slug: i.slug, atualizado: null, acao: 'aprovar_intent', motivo: `intent de ${i.origem || 'fora'}` });
  const porSlug = Object.fromEntries(lista.map((d) => [d.slug, d]));
  const pedidos = acoes.filter((a) => a.acao === 'stage' || a.acao === 'retomar_infra').map((a) => {
    const d = porSlug[a.slug];
    return { slug: a.slug, estado: d.estado, estagio: d.estagio, gaps_pendentes: d.gaps_pendentes, agentes: agentesDoEstagio(repo, d, team), porMotor: agentesPorMotor(repo, d, team) };
  });
  const nova = freio ? null : proximaParaAbrir(repo, team, lista, laco, opts);
  if (nova) {
    const agentes = Math.max(1, Math.min(tarefasDe(repo, nova).length, Number(team.max_paralelo) || 3, maxAgentes(team), tetoDoMotor(team, motorDe(team, 'dev'))));
    pedidos.push({ slug: nova, estagio: 'build', agentes, porMotor: { [motorDe(team, 'dev')]: agentes } });
  }
  if (!pedidos.length) return acoes;
  const { total: emUso, porMotor: usoMotor } = usoDoProjeto(repo, { lerTrava, team });
  const cabem = new Set(proximaVaga(pedidos, emUso, team, usoMotor).map((v) => v.slug));
  const saida = acoes.map((a) => ((a.acao === 'stage' || a.acao === 'retomar_infra') && !cabem.has(a.slug) ? { slug: a.slug, atualizado: a.atualizado, acao: 'nada', motivo: `sem vaga de agente (${emUso}/${maxAgentes(team)} em uso${team.limites?.agentes_por_motor ? `; por motor ${JSON.stringify(usoMotor)} de ${JSON.stringify(team.limites.agentes_por_motor)}` : ''})` } : a));
  if (nova && cabem.has(nova)) saida.push({ slug: nova, atualizado: null, acao: 'abrir', motivo: 'intent aprovado sem sobreposição' });
  return saida;
}

const arqHubPadrao = fileURLToPath(new URL('../agy-hub.mjs', import.meta.url));
// AGY_SDLC_HUB_BIN troca o hub só em teste (NODE_ENV=test ou AGY_SDLC_TESTE=1); fora disso é ignorada.
const emTeste = () => process.env.NODE_ENV === 'test' || process.env.AGY_SDLC_TESTE === '1';
const arqHub = () => (emTeste() && process.env.AGY_SDLC_HUB_BIN) || arqHubPadrao;

/** Cria o arquivo só se não existe (wx). true = criou. */
function criarExclusivo(arq, texto) {
  try { writeFileSync(arq, texto, { flag: 'wx' }); return true; } catch (e) { if (e.code === 'EEXIST') return false; throw e; }
}
const lerBruto = (arq) => { try { return readFileSync(arq, 'utf8'); } catch { return null; } };

/**
 * Roda o stage como processo filho destacado (sobrevive a um restart do Estúdio). A trava nasce ANTES do spawn, de forma
 * atômica (wx), com o pid deste processo e um token; depois do spawn ela passa a ter o pid do filho. O filho confirma pelo
 * token (AGY_SDLC_LACO_TOKEN) ou pelo pid e passa a renovar a batida (lerTrava). Trava velha só é apagada se ainda for
 * exatamente o que foi lido; dois Estúdios no mesmo repo não iniciam o mesmo estágio duas vezes.
 */
export function iniciarStage(repo, slug) {
  const arq = join(repo, 'specs', slug, '.lock');
  const token = randomBytes(8).toString('hex');
  const reserva = JSON.stringify({ pid: process.pid, ns: espacoDePids(), inicio: Date.now(), batida: Date.now(), laco: true, token });
  if (!criarExclusivo(arq, reserva)) {
    const lido = lerBruto(arq);
    if (lerTravaReal(arq)?.vivo) return { ok: false, motivo: 'trava viva' };
    try { if (lerBruto(arq) === lido) unlinkSync(arq); } catch { /* outro já mexeu */ }
    if (!criarExclusivo(arq, reserva)) return { ok: false, motivo: 'trava viva' };
  }
  const soltar = () => { try { if (lerBruto(arq) === reserva) unlinkSync(arq); } catch { /* ok */ } };
  let filho;
  try {
    filho = spawn(process.execPath, [arqHub(), 'stage', slug, '--repo', repo], { cwd: repo, detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, AGY_SDLC_LACO_TOKEN: token } });
    filho.on('error', () => {});
    filho.unref();
  } catch (e) { soltar(); return { ok: false, motivo: e.message }; }
  if (!filho.pid) { soltar(); return { ok: false, motivo: 'não abriu o processo' }; }
  try {
    if (lerBruto(arq) === reserva) { const tmp = `${arq}.tmp-${process.pid}`; writeFileSync(tmp, JSON.stringify({ pid: filho.pid, ns: espacoDePids(), inicio: Date.now(), batida: Date.now(), laco: true, token })); renameSync(tmp, arq); }
  } catch { /* o filho já regravou a dele */ }
  try { registrarLance(repo, slug, lerJson(join(repo, 'specs', slug, 'pipeline.json'), {}).atualizado || null); } catch { /* sem laco.json */ }
  return { ok: true, pid: filho.pid };
}

/** Mata o processo e a árvore dele (o stage tem filhos: agy, app, verify). */
export function matarArvore(pid) {
  if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) return false;
  if (process.platform === 'win32') { try { spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); } catch { /* já morreu */ } return true; }
  try { process.kill(-pid, 'SIGKILL'); } catch { try { process.kill(pid, 'SIGKILL'); } catch { /* já morreu */ } }
  return true;
}

const arqAbrir = fileURLToPath(new URL('./abrir-demanda.mjs', import.meta.url));
const PASSAGEIRO = /parada|pausa|dreno|fundação não aprovada|o arquiteto|do arquiteto/i; // freio, fundação por aprovar e conferência do arquiteto passam sem mexer no plano; o resto (limite do dia, tarefa faltando, SPEC) vale até o plano mudar

/**
 * F9: abre uma demanda sem segurar o laço. Reserva a trava do slug (wx, como o iniciarStage; `abrindo: true`) e entrega o
 * resto a um processo filho destacado (abrir-demanda.mjs): `agy-hub init`, que prepara worktree e pode levar minutos, e
 * depois o primeiro estágio. A trava passa a ter o pid do filho, que renova a batida enquanto o init roda.
 */
export function abrirDemanda(repo, slug) {
  const arq = join(repo, 'specs', slug, '.lock');
  const token = randomBytes(8).toString('hex');
  const reserva = JSON.stringify({ pid: process.pid, ns: espacoDePids(), inicio: Date.now(), batida: Date.now(), laco: true, abrindo: true, token });
  try {
    if (!criarExclusivo(arq, reserva)) {
      const lido = lerBruto(arq);
      if (lerTravaReal(arq)?.vivo) return { ok: false, motivo: 'trava viva' };
      try { if (lerBruto(arq) === lido) unlinkSync(arq); } catch { /* outro já mexeu */ }
      if (!criarExclusivo(arq, reserva)) return { ok: false, motivo: 'trava viva' };
    }
  } catch (e) { return { ok: false, motivo: `sem como reservar a trava: ${e.message}` }; }
  const soltar = () => { try { if (lerBruto(arq) === reserva) unlinkSync(arq); } catch { /* ok */ } };
  let filho;
  try {
    filho = spawn(process.execPath, [arqAbrir, repo, slug, token], { cwd: repo, detached: true, stdio: 'ignore', windowsHide: true, env: process.env });
    filho.on('error', () => {});
    filho.unref();
  } catch (e) { soltar(); return { ok: false, motivo: e.message }; }
  if (!filho.pid) { soltar(); return { ok: false, motivo: 'não abriu o processo' }; }
  try {
    if (lerBruto(arq) === reserva) { const tmp = `${arq}.tmp-${process.pid}`; writeFileSync(tmp, JSON.stringify({ pid: filho.pid, ns: espacoDePids(), inicio: Date.now(), batida: Date.now(), laco: true, abrindo: true, token })); renameSync(tmp, arq); }
  } catch { /* o filho regrava a dele na primeira batida */ }
  return { ok: true, pid: filho.pid };
}

/**
 * O que o processo filho de `abrirDemanda` faz: init (com a batida da reserva em dia), solta a reserva e inicia o primeiro
 * estágio. Recusa permanente do init marca o intent como "não abre" até o plano mudar.
 */
export async function abrirNoFilho(repo, slug, token) {
  const arq = join(repo, 'specs', slug, '.lock');
  const meu = () => { try { const t = JSON.parse(lerBruto(arq)); return t?.token === token ? t : null; } catch { return null; } };
  // Assíncrono de propósito: a batida só renova com o event loop livre (um spawnSync a deixaria parada até o fim do init).
  const batida = setInterval(() => { const t = meu(); if (t) { try { writeFileSync(arq, JSON.stringify({ ...t, pid: process.pid, batida: Date.now() })); } catch { /* ok */ } } }, Number(process.env.AGY_SDLC_ABRIR_BATIDA_MS) || 10000);
  const r = await new Promise((resolve) => {
    let saida = '';
    const filho = spawn(process.execPath, [arqHub(), 'init', slug, '--repo', repo], { cwd: repo, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, env: { ...process.env, AGY_SDLC_ABRIR_TOKEN: token } });
    filho.stdout.on('data', (b) => { saida += b; });
    filho.on('error', () => resolve({ status: -1, stdout: '' }));
    filho.on('close', (status) => resolve({ status, stdout: saida }));
  });
  clearInterval(batida);
  if (meu()) { try { unlinkSync(arq); } catch { /* ok */ } }
  if (r.status !== 0) {
    let erro = ''; try { erro = JSON.parse(r.stdout.trim().split('\n').pop()).erro || ''; } catch { /* saída não é JSON */ }
    if (erro && !PASSAGEIRO.test(erro)) marcarNaoAbre(repo, slug, erro);
    return { ok: false, motivo: `init recusou: ${erro || `saiu com ${r.status}`}`.slice(0, 300) };
  }
  // O init levou tempo: outra demanda pode ter ocupado as vagas ou um freio ter ligado. Sem vaga, a demanda fica `rodando`
  // sem trava e o laço a pega no próximo passo (com a prioridade certa).
  const team = lerTeam(repo);
  const freio = freiosDoLaco(repo, team);
  if (freio) return { ok: false, motivo: `stage adiado: ${freio}` };
  const p = lerJson(join(repo, 'specs', slug, 'pipeline.json'), {});
  const precisa = agentesDoEstagio(repo, { ...p, slug }, team);
  const { total: emUso, porMotor: usoMotor } = usoDoProjeto(repo, { team });
  if (emUso + precisa > maxAgentes(team)) return { ok: false, motivo: `stage adiado: sem vaga de agente (${emUso}/${maxAgentes(team)} em uso, precisa de ${precisa})` };
  if (!cabePorMotor(agentesPorMotor(repo, { ...p, slug }, team), usoMotor, team)) return { ok: false, motivo: `stage adiado: teto de agentes do motor (${JSON.stringify(usoMotor)} em uso de ${JSON.stringify(team.limites?.agentes_por_motor || {})})` };
  return iniciarStage(repo, slug);
}

const textoAcordo = (a) => ({
  aguardando_aprovacao: `A demanda ${a.slug} terminou os estágios e espera a sua aprovação. Aplique a skill aprovar e rode agy-hub approve ${a.slug} --rubrica ... ou agy-hub reject ${a.slug} --gaps ....`,
  thrash: `A demanda ${a.slug} bloqueou por thrash (as mesmas falhas em duas reprovações). Diagnostique, corrija o que for preciso (SPEC, tarefa, orientacao.md) e rode agy-hub retomar ${a.slug}, ou pare com o motivo.`,
  bloqueio_agente: `A demanda ${a.slug} bloqueou por causa do agente (SPEC ambígua, acesso ou reprodução). Analise o motivo em agy-hub status ${a.slug}; se der, ajuste e rode agy-hub retomar ${a.slug}.`,
  esgotado: `A demanda ${a.slug} esgotou as tentativas de build. Diagnostique pela saída do verify e pelos runs/ e rode agy-hub retomar ${a.slug} --mais-tentativas 2 --motivo "...", ou pare com o motivo.`,
  stage_preso: `O estágio da demanda ${a.slug} passou do teto de tempo (${a.detalhe}); o laço matou o processo e liberou a trava. Rode agy-hub status ${a.slug}, veja por que travou (runs/) e ajuste antes de deixar rodar de novo.`,
  pedido_conta: `A demanda ${a.slug} parou no e2e: o tester não passou do login e o projeto não tem conta de teste. A conta de teste é do dono: você não configura (o comando conta-e2e e a chave e2e.conta do team.json são dele). Peça a ele numa mensagem só: rodar no terminal dele agy-hub conta-e2e --usuario-env E2E_<NOME> --senha-env E2E_<NOME> [--seed "<comando>"] (nomes de variável com prefixo E2E_ ou TEST_, nunca o valor; a variável vem do ambiente ou do .env do projeto) ou configurar pelo painel. Com a conta pronta o laço retoma sozinho.`,
  bloqueio_infra: `A demanda ${a.slug} bloqueou por infraestrutura e a retomada automática já foi usada o máximo de vezes (autonomia.retomadas_max). Veja agy-hub status ${a.slug} e os runs/, corrija a causa e rode agy-hub retomar ${a.slug}, ou pare com o motivo.`,
  ocioso: `A demanda ${a.slug} está parada há mais de 15 min sem que o laço tenha o que fazer (${a.detalhe || 'ociosa'}). Rode agy-hub status ${a.slug} e destrave: aprovar, retomar, ajustar a SPEC ou escalar pela lista fechada.`,
  entrega_falhou: `A demanda ${a.slug} está concluída, mas o laço tentou entregar duas vezes e a entrega não passou. Rode agy-hub entregar ${a.slug}, leia o motivo (gates, verify, conflito) e resolva; área protegida e main/master continuam do dono.`,
  laco_sem_progresso: `O laço do hub rodou o estágio da demanda ${a.slug} ${MAX_LANCES} vezes sem o pipeline mudar. Rode agy-hub status ${a.slug}, veja por que o stage não anda e rode-o à mão se precisar.`,
}[a.motivo] || `A demanda ${a.slug} precisa de você (${a.motivo}).`);

/**
 * Executa as ações. `deps`: { acordar(texto, acao) → Promise<bool> (false = recusou, tenta no próximo passo),
 * iniciar, retomar } (injetáveis nos testes). Erro numa ação não derruba as outras. Devolve [{ ...acao, executado, erro? }].
 */
export async function executar(repo, acoes, deps = {}) {
  const iniciar = deps.iniciar || ((r, slug) => iniciarStage(r, slug));
  const abrir = deps.abrir || ((r, slug) => abrirDemanda(r, slug));
  const retomar = deps.retomar || ((r, slug, opts) => retomarInfra(r, slug, opts));
  const saida = [];
  for (const a of acoes) {
    try {
      if (a.acao === 'stage') { const r = iniciar(repo, a.slug); saida.push({ ...a, executado: !!r?.ok, ...(r?.motivo ? { detalhe: r.motivo } : {}) }); }
      else if (a.acao === 'abrir') { const r = await abrir(repo, a.slug); saida.push({ ...a, executado: !!r?.ok, ...(r?.motivo ? { detalhe: r.motivo } : {}) }); }
      else if (a.acao === 'matar_stage') {
        const lock = join(repo, 'specs', a.slug, '.lock');
        const antes = lerBruto(lock);
        (deps.matar || matarArvore)(a.pid);
        try { if (lerBruto(lock) === antes) unlinkSync(lock); } catch { /* já soltou */ }
        const feito = deps.acordar ? await deps.acordar(textoAcordo({ ...a, motivo: 'stage_preso', detalhe: a.motivo }), a) : false;
        if (feito) marcarAcordado(repo, a.slug, a.atualizado);
        saida.push({ ...a, executado: true, acordou: !!feito });
      } else if (a.acao === 'retomar_infra') { await retomar(repo, a.slug, { stage: (r, slug) => iniciar(r, slug) }); saida.push({ ...a, executado: true }); }
      else if (a.acao === 'acordar_orq') {
        const feito = deps.acordar ? await deps.acordar(textoAcordo(a), a) : false;
        if (feito) { if (a.motivo === 'ocioso') marcarOcioso(repo, a.slug, a.atualizado); else marcarAcordado(repo, a.slug, a.atualizado); }
        saida.push({ ...a, executado: !!feito });
      } else if (a.acao === 'retomar_auto') {
        // E1: retomada automática. A da conta de teste não gasta o teto; a de laço sem progresso zera os lances do estágio.
        const d = demandas(repo).find((x) => x.slug === a.slug);
        if (!d) { saida.push({ ...a, executado: false, detalhe: 'demanda sumiu' }); continue; }
        let r;
        if (a.semContar) r = retomarDemanda(repo, a.slug, { motivo: a.motivo });
        else r = (deps.retomarAuto || retomarAuto)(repo, d, { causa: a.causa, motor: !!a.motor }, lerTeam(repo));
        if (r?.ok === false) { saida.push({ ...a, executado: false, detalhe: r.motivo }); continue; }
        if (a.causa === 'laco_sem_progresso') zerarLances(repo, a.slug);
        saida.push({ ...a, executado: true, ...(r?.troca ? { troca: r.troca } : {}) });
      } else if (a.acao === 'ja_na_base') {
        const r = registrarJaNaBase(repo, { slugs: [a.slug] });
        saida.push({ ...a, executado: r.length > 0 });
      } else if (a.acao === 'entregar') {
        registrarEntrega(repo, a.slug, a.atualizado);
        const r = await (deps.entregar || iniciarEntrega)(repo, a.slug);
        saida.push({ ...a, executado: !!r?.ok, ...(r?.motivo ? { detalhe: r.motivo } : {}) });
      } else if (a.acao === 'aprovar_intent') {
        // Idempotente: já aprovado e registrado (outra volta do laço, ou o dono entre o plano e a execução) não regrava nem repete o evento.
        if (aprovadoPeloDono(repo, a.slug)) saida.push({ ...a, executado: false, detalhe: 'já aprovado' });
        else saida.push({ ...a, executado: !!aprovarIntent(repo, a.slug, 'fábrica escura') });
      } else saida.push({ ...a, executado: false });
    } catch (e) { saida.push({ ...a, executado: false, erro: e.message }); }
  }
  return saida;
}
