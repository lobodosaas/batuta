// E4 enxame: os estágios `enxame` (da mãe) e `gerente` (da fase). stages.mjs injeta o que é dele (build, agenteUnico, executar...)
// em `estagiosDoEnxame(d)`: este arquivo não importa stages.mjs (sem ciclo).
//
// O estágio `enxame` roda num processo só, com a trava da mãe: abre as fases que podem abrir (enxame.mjs), roda cada uma
// (vigia do gerente em paralelo ao build, revisão do gerente, merge na mãe) e devolve `pass` quando todas entraram na mãe.
// Idempotente: fase integrada não repete; fase que já estava em curso (processo reiniciado) é retomada.
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { agora, gravarJson, lerJson } from './util.mjs';
import { ADW, arqPipeline, criarPipeline, evento, lerPipeline, transicionar } from './pipeline.mjs';
import { qualidadeDoTeam, storyDaFase } from './aceite.mjs';
import { planoDaDemanda } from './fases.mjs';
import { marcasDoVerify } from './plano.mjs';
import { numeroDaFase } from './plano-enxame.mjs';
import { lerOrientacao } from './orientacao.mjs';
import { commitar, garantirWorktree, git, head, integrar } from './git.mjs';
import { prepararWorktree, sujosDoPreparo } from './worktrees.mjs';
import { modeloDe } from './motores.mjs';
import { promptGerente } from './prompts.mjs';
import { falhasDe, mascararGap } from './revisao.mjs';
import { gapGenerico } from './rodadas.mjs';
import { maxAgentes, usoDoProjeto } from './vagas.mjs';
import { descricaoGapVerify, extrairFalhas, falhasDoLog } from './verify-falhas.mjs';
import { abortarMerge, absorver, antesDoMerge, concluirMerge, conferirEdicaoDoGerente, configEnxame, custoDaFase, estadoDaFase, fasesDe, fasesProntasParaAbrir, lerFases, pastaDaFase, slugDaFase, tarefasDaFase, validarFases } from './enxame.mjs';

const HUB = fileURLToPath(new URL('../agy-hub.mjs', import.meta.url));
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const lerTexto = (arq) => { try { return readFileSync(arq, 'utf8'); } catch { return ''; } };

/** Muda campos do pipeline da fase direto no disco (o estágio da fase não está rodando por este caminho). */
function marcarFase(repo, slug, patch) {
  const p = lerJson(arqPipeline(repo, slug), null);
  if (!p) return null;
  const novo = { ...p, ...patch, atualizado: agora() };
  gravarJson(arqPipeline(repo, slug), novo);
  return novo;
}

/** Uso de agentes do enxame no pipeline da mãe (vagas.mjs soma). Só os campos de uso: o resto fica como está. */
function gravarUso(repo, mae, custos) {
  const total = [...custos.values()].reduce((s, c) => s + c.total, 0);
  const porMotor = {};
  for (const c of custos.values()) for (const [m, n] of Object.entries(c.porMotor)) porMotor[m] = (porMotor[m] || 0) + n;
  try {
    const disco = lerJson(arqPipeline(repo, mae), null);
    if (disco) gravarJson(arqPipeline(repo, mae), { ...disco, enxame_uso: { total, porMotor, fases: custos.size } });
  } catch { /* sem pipeline legível: o estágio grava no fim */ }
  return { total, porMotor };
}

export function estagiosDoEnxame(d) {
  const { caminhos } = d;

  // ------------------------------------------------------------ abrir a fase
  /** Cria a sub-demanda da fase (SPEC, tarefas, branch, worktree, pipeline). Idempotente. */
  async function abrirFase(repo, team, mae, f, custo) {
    const slug = slugDaFase(mae, f.id);
    if (existsSync(arqPipeline(repo, slug))) return lerPipeline(repo, slug);
    const cF = caminhos(repo, slug);
    const cM = caminhos(repo, mae);
    const tarefas = tarefasDaFase(repo, mae, f.id);
    // Fase que veio do plano da mãe: a story dela tem critérios próprios, e o aceite é escrito e provado aqui, antes do build da fase.
    const plano = planoDaDemanda(repo, mae);
    const nPlano = numeroDaFase(plano, f.id);
    const criterios = nPlano === null ? [] : storyDaFase(plano, nPlano).criterios;
    const comAceite = criterios.length > 0 && !!qualidadeDoTeam(team);
    mkdirSync(cF.tarefasDir, { recursive: true });
    const escopo = `\n\n## Escopo desta fase\nFase \`${f.id}\` da demanda-mãe \`${mae}\` (SPEC acima). Só vale para esta fase o que está nos arquivos abaixo; o resto da SPEC é contexto.\n- Arquivos da fase: ${f.arquivos.join(', ')}\n${criterios.length ? `- Critérios da fase: ${criterios.map((k) => k.id).join(', ')}\n` : ''}${f.compartilhados.length ? `- Compartilhados com outras fases (conflito possível; o gerente resolve): ${f.compartilhados.join(', ')}\n` : ''}${f.depende_de.length ? `- Depende de (já integradas em feat/${mae}): ${f.depende_de.join(', ')}\n` : ''}- Devs: ${tarefas.map((t) => `dev-${t.n}`).join(', ')}\n`;
    writeFileSync(cF.spec, lerTexto(cM.spec) + escopo);
    for (const t of tarefas) writeFileSync(join(cF.tarefasDir, `dev-${t.n}.md`), t.texto);
    garantirWorktree(repo, cF.integracao, `feat/${slug}`, `feat/${mae}`);
    const prep = await prepararWorktree(repo, cF.integracao, team);
    if (!prep.ok) throw new Error(`infra: ${prep.erro}`);
    const dest = join(cF.integracao, 'specs', slug);
    mkdirSync(dest, { recursive: true });
    cpSync(cF.spec, join(dest, 'SPEC.md'));
    cpSync(cF.tarefasDir, join(dest, 'tarefas'), { recursive: true });
    // Só a SPEC e as tarefas: o preparo pode ter mexido em arquivo rastreado (config de ferramenta, lock) e isso não é da fase.
    commitar(cF.integracao, `docs(${slug}): SPEC e tarefas da fase`, { permitidos: (f) => f.replace(/\\/g, '/').startsWith(`specs/${slug}/`) });
    const p = criarPipeline(repo, slug, 'fase', `feat/${mae}`, { fase_de: mae, fase_id: f.id, depende_de: f.depende_de, commit_inicial: head(cF.integracao), enxame_lote: custo?.lote || 1, ...(nPlano !== null ? { fase_plano: nPlano } : {}), ...(comAceite ? { estagios: ['aceite', ...ADW.fase], estagio: 'aceite' } : {}) });
    evento(repo, { slug: mae, tipo: 'fase_enxame', fase_id: f.id, estado: 'aberta', devs: tarefas.length });
    return p;
  }

  /** Fase bloqueada ou esgotada volta a andar com uma tentativa a mais (a mãe foi retomada). */
  function reabrirFase(repo, ps) {
    return marcarFase(repo, ps.slug, { estado: 'rodando', tentativa_extra: (ps.tentativa_extra || 0) + 1, tentativas_ambiente: 0, motivo: undefined, infra: undefined });
  }

  // ------------------------------------------------------------ sessões do gerente
  /** Opções do `executar`/`rodarAgente` do gerente num modo. `escrita`: pastas, além do run, em que ele pode editar. */
  function montarGerente(ctx, f, ps, modo, runDir, { escrita = [], extra = '', tarefas, conflitos }) {
    const { repo, team, mae } = ctx;
    const c = caminhos(repo, ps.slug);
    return {
      papel: 'gerente', nome: 'gerente', cwd: c.integracao, runDir, ptyId: `${ps.slug}.${basename(dirname(runDir))}.gerente`, exigePolitica: true, // id do card (slug.run.agente); a regra do gerente só vale pela política do hub (ACP ou ponte de hooks)
      prompt: promptGerente({ modo, mae, fase: f.id, slug: ps.slug, wt: c.integracao, spec: c.spec, base: ps.base, tarefas, resultado: join(runDir, 'resultado.json'), hub: HUB, repo, extra, orientacao: lerOrientacao(repo, ps) }),
      permissoes: { ...d.permBase(repo, team), escrita: [runDir, ...escrita], mcp: team.mcp?.gerente || [], gerente: { mae, fase: f.id, repo, raiz: c.integracao, modo, arquivos: f.arquivos, compartilhados: f.compartilhados, ...(conflitos ? { conflitos } : {}) } },
      watchdog: { ...team.watchdog, max_min: Math.max(Number(team.watchdog?.max_min) || 90, ctx.cfg.gerente_max_min) },
      ...modeloDe(team, 'gerente'),
    };
  }

  /** Vigia: roda junto do build; acaba quando o hub manda parar. Falha da vigia nunca derruba o build (o watchdog segue valendo). */
  async function vigia(ctx, f, ps, parar) {
    const { repo, team } = ctx;
    try {
      const c = caminhos(repo, ps.slug);
      const run = d.novoRun(c, 'vigia', ps.tentativa_build);
      const runDir = join(c.runs, run, 'gerente');
      mkdirSync(runDir, { recursive: true });
      const o = montarGerente(ctx, f, ps, 'vigia', runDir, { tarefas: d.lerTarefas(repo, ps.slug) });
      const r = await d.executar(repo, team, { ...o, parar: () => parar.v });
      evento(repo, { slug: ps.slug, tipo: 'gerente', modo: 'vigia', ok: !!r.ok, run, ...(r.ok ? {} : { motivo: r.erro }) });
    } catch (e) { evento(repo, { slug: ps.slug, tipo: 'gerente', modo: 'vigia', ok: false, motivo: e.message }); }
  }

  /** Sessão do gerente que mexe na integração da fase (conflito ou correção). { ok, erro? }. */
  async function sessaoDeEdicao(ctx, f, ps, modo, extra, conflitos) {
    const { repo, team } = ctx;
    const c = caminhos(repo, ps.slug);
    const run = d.novoRun(c, modo, ps.tentativa_build);
    const runDir = join(c.runs, run, 'gerente');
    mkdirSync(runDir, { recursive: true });
    const o = montarGerente(ctx, f, ps, modo, runDir, { escrita: [c.integracao], extra, tarefas: d.lerTarefas(repo, ps.slug), conflitos });
    const r = await d.executar(repo, team, o);
    evento(repo, { slug: ps.slug, tipo: 'gerente', modo, ok: !!r.ok, run, ...(r.ok ? {} : { motivo: r.erro }) });
    if (!r.ok) return { ok: false, erro: r.erro };
    if (r.resultado?.status === 'bloqueado') return { ok: false, erro: `gerente bloqueado: ${r.resultado.bloqueio || r.resultado.resumo}` };
    // A política já barra o pedido; aqui o hub confere o que de fato mudou (um motor pode escrever por fora da ferramenta de arquivo).
    const conf = conferirEdicaoDoGerente(c.integracao, { modo, conflitos, arquivos: f.arquivos, compartilhados: f.compartilhados });
    if (!conf.ok) {
      evento(repo, { slug: ps.slug, tipo: 'gerente', modo, ok: false, motivo: 'arquivo fora da regra do gerente', arquivos: conf.violacoes.map((v) => v.arquivo).slice(0, 20) });
      return { ok: false, erro: `o gerente mexeu fora da regra (desfeito): ${conf.violacoes.slice(0, 5).map((v) => `${v.arquivo} (${v.motivo})`).join('; ')}` };
    }
    return { ok: true, resumo: r.resultado?.resumo || '' };
  }

  /**
   * Dev da fase que terminou bloqueado (o build integrou o que os outros entregaram): o gerente tenta destravar na integração,
   * dentro da regra dele (gerente-escrita.mjs). Destravou: o hub commita e o bloqueio volta ao dev como gap ("continue a partir
   * da integração"). Não destravou, ou já destravou MAX_DESTRAVAS vezes nesta fase: a fase para pedindo ao orquestrador que
   * replaneje. Devolve o resultado do build reescrito para o transicionar.
   */
  const MAX_DESTRAVAS = 2;
  async function destravar(ctx, f, ps, r) {
    const { repo } = ctx;
    const c = caminhos(repo, ps.slug);
    const bloq = r.dev_bloqueado;
    const replanejar = (porque) => ({ ...r, resultado: 'erro', gaps: undefined, dev_bloqueado: undefined, motivo: `${bloq.map((b) => b.descricao).join('; ')}; ${porque}: replaneje (a tarefa em specs/${ps.slug}/tarefas/ ou a SPEC da mãe) e retome a demanda-mãe` });
    const feitas = ps.destravas || 0;
    if (feitas >= MAX_DESTRAVAS) return replanejar(`o gerente já destravou ${feitas} vez(es) nesta fase`);
    ps.destravas = feitas + 1; // o transicionar grava o ps
    const g = await sessaoDeEdicao(ctx, f, ps, 'destravar', `\nDevs bloqueados:\n${bloq.map((b) => `- ${b.dono}: ${b.descricao}`).join('\n')}`);
    if (!g.ok) return replanejar(`o gerente não destravou (${g.erro})`);
    const cm = commitar(c.integracao, `fix(${ps.slug}): destrave do gerente (${bloq.map((b) => b.dono).join(', ')})`, { ignorar: sujosDoPreparo(repo, c.integracao) });
    evento(repo, { slug: ps.slug, tipo: 'gerente_destravou', devs: bloq.map((b) => b.dono), commit: cm.hash || null });
    const nota = `o gerente da fase tratou o seu bloqueio na integração${cm.hash ? ` (commit ${cm.hash})` : ''}: ${g.resumo || 'veja a SPEC da fase'}. Continue a sua tarefa a partir da integração atual, sem refazer o que ele fez.`;
    return { ...r, dev_bloqueado: undefined, gaps: r.gaps.map((x) => (x.bloqueio ? { dono: x.dono, descricao: `${nota} (seu bloqueio: ${x.descricao})` } : x)) };
  }

  // ------------------------------------------------------------ estágio gerente (revisão da fase)
  /** Estágio `gerente` da fase: revisa o diff do time contra a SPEC da fase. Mesmo contrato do review. */
  async function gerente(repo, p, team) {
    const mae = p.fase_de;
    const c = caminhos(repo, p.slug);
    const inicio = agora();
    const tarefas = d.lerTarefas(repo, p.slug);
    const devs = tarefas.map((t) => `dev-${t.n}`);
    const commit_revisado = head(c.integracao);
    const a = await d.agenteUnico(repo, p, team, 'gerente', ({ c: cc, runDir, resultado }) => promptGerente({ modo: 'revisao', mae, fase: p.fase_id, slug: p.slug, wt: cc.integracao, spec: cc.spec, base: p.base, tarefas, resultado, hub: HUB, repo, orientacao: lerOrientacao(repo, p) }), { permissoes: { gerente: { mae, fase: p.fase_id, repo } } });
    if (!a.r) return { resultado: a.resultado, motivo: a.motivo, gaps: a.gaps, inicio: a.inicio || inicio, run: a.run };
    const r = a.r;
    const meus = (Array.isArray(r.gaps) ? r.gaps : []).map((g) => mascararGap(g, devs));
    const fecho = { inicio: a.inicio, run: a.run, commit_revisado };
    if (r.veredito === 'aprovado' && !meus.length && !falhasDe(r)) return { ...fecho, resultado: 'pass', motivo: `fase ${p.fase_id} aprovada pelo gerente (${(r.itens || []).length} itens)` };
    const gaps = meus.length ? meus : [gapGenerico(r)];
    return { ...fecho, resultado: 'fail', gaps, motivo: `gerente reprovou a fase ${p.fase_id}: ${gaps.length} gap(s)` };
  }

  // ------------------------------------------------------------ merge da fase na mãe
  /** Uma fase por vez entra na mãe (as outras esperam na fila). */
  const naFila = (ctx, fn) => { const p = ctx.fila.then(fn); ctx.fila = p.then(() => {}, () => {}); return p; };

  async function integrarNaMae(ctx, f, ps) {
    const { repo, team, mae, cfg } = ctx;
    const cF = caminhos(repo, ps.slug);
    const cM = caminhos(repo, mae);
    let ultimo = '';
    for (let volta = 0; volta <= cfg.voltas_integracao; volta++) {
      // 1. A fase absorve a mãe. Conflito fica no disco da fase, onde o gerente pode escrever.
      const r = absorver(cF.integracao, `feat/${mae}`, `merge feat/${mae} em ${ps.branch}`);
      if (!r.ok && r.erro) return { ok: false, motivo: r.erro };
      if (!r.ok) {
        evento(repo, { slug: mae, tipo: 'fase_enxame', fase_id: f.id, estado: 'conflito', arquivos: r.conflitos.slice(0, 20) });
        const g = await sessaoDeEdicao(ctx, f, ps, 'conflito', `\nArquivos em conflito:\n${r.conflitos.map((x) => `- ${x}`).join('\n')}`, r.conflitos);
        if (!g.ok) { abortarMerge(cF.integracao); return { ok: false, motivo: `o gerente não resolveu o conflito com a mãe: ${g.erro}` }; }
        const k = concluirMerge(cF.integracao, r.conflitos, `merge feat/${mae} em ${ps.branch} (conflito resolvido pelo gerente)`);
        if (!k.ok) { ultimo = k.motivo; abortarMerge(cF.integracao); continue; }
        evento(repo, { slug: mae, tipo: 'fase_enxame', fase_id: f.id, estado: 'conflito_resolvido', arquivos: r.conflitos.slice(0, 20) });
      }
      // 2. A fase entra na mãe e o verify da mãe confere.
      // O ponto de volta fica no pipeline da fase ANTES do merge: se o processo cair entre o merge e o verify, a retomada ainda sabe
      // desfazer (o HEAD da mãe já teria a fase dentro).
      const antes = antesDoMerge(cM.integracao, ps.branch, lerPipeline(repo, ps.slug)?.merge_antes);
      marcarFase(repo, ps.slug, { merge_antes: antes });
      const m = integrar(cM.integracao, ps.branch, `merge fase ${f.id} (${mae})`);
      if (!m.ok) { ultimo = `conflito ao entrar na mãe: ${(m.conflitos || []).join(', ')}`; continue; }
      if (team.verify?.cmd) {
        const log = join(cM.runs, `integracao-fase-${f.id}-${volta + 1}`, 'verify.log');
        let v = await d.rodarVerify(cM.integracao, team.verify, log); // assíncrono: as outras fases e a batida da trava da mãe seguem rodando
        d.eventoVerify(repo, mae, 'enxame', v, { onde: `fase-${f.id}`, commit: head(cM.integracao) });
        // E1: sinais de carga só em testes que nenhuma fase tocou: roda de novo, sozinha (trava). De novo assim: infra, sem gerente.
        const tocados = d.arquivosMudados(cM.integracao, lerPipeline(repo, mae)?.base || ps.base);
        if (v.status === 'fail' && d.falhaDeCarga(v.completa || v.saida, tocados, cM.integracao)) {
          v = await d.rodarVerify(cM.integracao, team.verify, join(dirname(log), 'verify-reexec.log'));
          d.eventoVerify(repo, mae, 'enxame', v, { onde: `fase-${f.id}`, commit: head(cM.integracao), reexecucao: true });
          if (v.status === 'pass') evento(repo, { slug: mae, tipo: 'verify_instavel', estagio: 'enxame', falhas: ['carga reexecutada'], classe: 'infra', fase_id: f.id });
          else if (d.falhaDeCarga(v.completa || v.saida, tocados, cM.integracao)) {
            if (antes) git(cM.integracao, ['reset', '--hard', '-q', antes]);
            evento(repo, { slug: mae, tipo: 'verify_infra', estagio: 'enxame', fase_id: f.id, arquivos: extrairFalhas(v.completa || v.saida).arquivos.slice(0, 20) });
            return { ok: false, motivo: `infra: verify da mãe com a fase ${f.id} falhou duas vezes com sinais de carga só em testes que nenhuma fase tocou; log: ${v.log || log}` };
          }
        }
        if (v.status === 'pass') ctx.verificado = { duracao_s: v.duracao_s ?? 0 };
        if (v.status !== 'pass') {
          if (antes) git(cM.integracao, ['reset', '--hard', '-q', antes]);
          else return { ok: false, motivo: `verify da mãe ${v.status} com a fase ${f.id} e não há ponto seguro para desfazer o merge (outra fase entrou depois): confira feat/${mae}` };
          ultimo = `verify da mãe ${v.status} com a fase ${f.id}`;
          evento(repo, { slug: mae, tipo: 'fase_enxame', fase_id: f.id, estado: 'verify_falhou', status: v.status });
          if (volta >= cfg.voltas_integracao) break;
          // O que falhou vai na frente (log, arquivos, linhas de falha); o resumo da saída vem depois, cortado.
          const gap = descricaoGapVerify(falhasDoLog(v.completa || v.saida, 5, cM.integracao), team.verify.cmd, String(v.saida || '').slice(-3000), { log: v.log || log, completa: v.completa });
          const g = await sessaoDeEdicao(ctx, f, ps, 'correcao', `\nSaída do verify da mãe (${v.status}):\n${gap.descricao}`);
          if (!g.ok) return { ok: false, motivo: `o gerente não corrigiu o verify da mãe: ${g.erro}` };
          commitar(cF.integracao, `fix(${ps.slug}): correção do verify da mãe (gerente)`, { ignorar: sujosDoPreparo(repo, cF.integracao) });
          continue;
        }
      }
      marcarFase(repo, ps.slug, { integrada_em: agora(), commit_integrado: head(cM.integracao), merge_antes: undefined });
      if (ctx.verificado) ctx.verificado.commit = head(cM.integracao);
      evento(repo, { slug: mae, tipo: 'fase_enxame', fase_id: f.id, estado: 'integrada' });
      return { ok: true };
    }
    return { ok: false, motivo: `a fase ${f.id} não entrou na mãe depois de ${cfg.voltas_integracao + 1} tentativa(s): ${ultimo}` };
  }

  /**
   * Espera a vigia sair de fato (o worker encerra o processo dela se ela ignorar o pedido): o gerente da revisão e a vigia não vivem
   * juntos, e o orçamento de agentes da fase conta um gerente só. Depois do teto (vigia_espera_s mais a folga do encerramento) segue
   * com um evento, para não prender a fase numa sessão que não sai.
   */
  async function pararVigia(ctx, f, slug, vig) {
    const teto = ctx.cfg.vigia_espera_s * 1000 + 30000;
    const r = await Promise.race([vig.then(() => 'saiu'), dormir(teto).then(() => 'presa')]);
    if (r === 'presa') evento(ctx.repo, { slug, tipo: 'gerente', modo: 'vigia', ok: false, motivo: `a vigia não saiu em ${Math.round(teto / 1000)}s` });
  }

  // ------------------------------------------------------------ uma fase, de ponta a ponta
  async function rodarFase(ctx, f) {
    const { repo, team, mae, cfg } = ctx;
    const slug = slugDaFase(mae, f.id);
    let ps = lerPipeline(repo, slug);
    if (ps.integrada_em) return { ok: true };
    if (['bloqueado', 'esgotado', 'aguardando_infra'].includes(ps.estado)) ps = reabrirFase(repo, ps);
    const teamFase = { ...team, max_paralelo: ps.enxame_lote || cfg.devs_por_fase };
    const execs = { arquitetura: d.arquitetura, aceite: d.aceite, build: d.build, gerente }; // os dois primeiros também recebem o que o gerente devolve a eles (dono-do-gap.mjs)
    while (true) {
      ps = lerPipeline(repo, slug);
      if (ps.estado === 'concluido') {
        evento(repo, { slug: mae, tipo: 'fase_enxame', fase_id: f.id, estado: 'pronta' });
        return naFila(ctx, () => integrarNaMae(ctx, f, ps));
      }
      if (ps.estado !== 'rodando') return { ok: false, motivo: `fase ${f.id} ${ps.estado}: ${ps.motivo || 'sem motivo'}` };
      const exec = execs[ps.estagio];
      if (!exec) return { ok: false, motivo: `fase ${f.id}: estágio ${ps.estagio} sem executor` };
      evento(repo, { slug, tipo: 'estagio_inicio', estagio: ps.estagio, tentativa: ps.tentativa_build });
      const parar = { v: false };
      const vig = ps.estagio === 'build' ? vigia(ctx, f, ps, parar) : null;
      let r;
      try { r = await exec(repo, ps, teamFase); } catch (e) { r = { resultado: 'erro', motivo: e.message, inicio: agora() }; }
      if (r.dev_bloqueado?.length) {
        if (vig) { parar.v = true; await pararVigia(ctx, f, slug, vig); } // um gerente por vez na fase
        r = await destravar(ctx, f, ps, r);
      }
      ps = transicionar(repo, ps, team, r);
      if (vig) { parar.v = true; await pararVigia(ctx, f, slug, vig); }
    }
  }

  /**
   * O verify da mãe com todas as fases dentro: fecha as caixas de verify do plano e, com a árvore limpa, vale para a revisão e a entrega
   * (`verify_ok`, como no build). Processo que reiniciou com as fases já dentro não o tem na memória: com plano, roda de novo.
   */
  async function fecharVerify(ctx, p, c) {
    const { repo, team, mae } = ctx;
    const plano = planoDaDemanda(repo, mae);
    if (!team.verify?.cmd) return {};
    const commit = head(c.integracao);
    let v = ctx.verificado?.commit === commit ? ctx.verificado : null;
    if (!v && !plano) return {};
    if (!v) {
      const log = join(c.runs, 'integracao-fases', 'verify.log');
      v = await d.rodarVerify(c.integracao, team.verify, log);
      d.eventoVerify(repo, mae, 'enxame', v, { onde: 'mae', commit });
      if (v.status !== 'pass') return { erro: `bloqueado: verify da mãe ${v.status} com todas as fases dentro; log: ${v.log || log}` };
    }
    if (plano) marcasDoVerify(repo, p, { plano, fase: null, cmd: team.verify.cmd, log: `specs/${mae}/runs`, run: 'enxame' });
    const sujo = (git(c.integracao, ['status', '--porcelain'], { permitirFalha: true }) ?? 'x').split(/\r?\n/).some((l) => l.trim() && !/docs\/planos\/[^/]+\/plano\.html$/.test(l));
    return sujo ? {} : { verify_ok: { commit, arvore: git(c.integracao, ['rev-parse', 'HEAD^{tree}']), quando: agora(), duracao_s: v.duracao_s ?? 0, estagio: 'enxame' } };
  }

  // ------------------------------------------------------------ estágio enxame (a mãe)
  async function enxame(repo, p, team) {
    const inicio = agora();
    const mae = p.slug;
    delete p.enxame_uso; gravarUso(repo, mae, new Map()); // o uso de uma execução que caiu não vale: começa zerado (o p é o que o hub grava no fim)
    const cfg = configEnxame(team);
    const c = caminhos(repo, mae);
    const { declarada, fases } = lerFases(lerTexto(c.spec));
    const erros = declarada ? validarFases(mae, fases, { tarefas: (id) => tarefasDaFase(repo, mae, id).length }) : ['a SPEC não declara "## Fases"'];
    if (erros.length) return { resultado: 'erro', motivo: `bloqueado: fases inválidas: ${erros.join('; ')}`, inicio };
    const ctx = { repo, team, mae, cfg, fila: Promise.resolve() };
    const custos = new Map(); // fases em curso neste processo → vagas que ocupam
    const rodando = new Map();
    const falhas = [];
    const devsDe = Object.fromEntries(fases.map((f) => [f.id, tarefasDaFase(repo, mae, f.id).length]));

    const estados = () => {
      const porId = new Map(fasesDe(repo, mae).map((x) => [x.id, x]));
      return Object.fromEntries(fases.map((f) => [f.id, estadoDaFase(porId.get(f.id) || null)]));
    };
    const lancar = (f, custo) => {
      custos.set(f.id, custo);
      gravarUso(repo, mae, custos);
      const pr = rodarFase(ctx, f).then((r) => { if (!r.ok) falhas.push({ id: f.id, motivo: r.motivo }); }, (e) => { falhas.push({ id: f.id, motivo: e.message }); })
        .finally(() => { rodando.delete(f.id); custos.delete(f.id); gravarUso(repo, mae, custos); });
      rodando.set(f.id, pr);
    };

    let semVagaDesde = null;
    while (true) {
      const est = estados();
      if (fases.every((f) => est[f.id] === 'integrada')) break;
      // Fase que já estava em curso (o processo reiniciou) ou voltou de um bloqueio: retomada sem custo novo de abertura.
      for (const f of fases) {
        if (rodando.has(f.id) || falhas.length) continue;
        if (['rodando', 'pronta', 'bloqueada'].includes(est[f.id])) {
          const ps = lerPipeline(repo, slugDaFase(mae, f.id));
          lancar(f, custoDaFase(team, ps.enxame_lote || 1, Infinity));
        }
      }
      if (!falhas.length) {
        const outros = usoDoProjeto(repo, { team, exceto: mae });
        const proprio = gravarUso(repo, mae, custos);
        const orcamento = { livre: maxAgentes(team) - outros.total - proprio.total, porMotor: Object.fromEntries([...new Set([...Object.keys(outros.porMotor), ...Object.keys(proprio.porMotor)])].map((m) => [m, (outros.porMotor[m] || 0) + (proprio.porMotor[m] || 0)])) };
        const abrir = fasesProntasParaAbrir({ fases, estados: estados(), devs: devsDe, team, orcamento });
        for (const { id, custo } of abrir) {
          const f = fases.find((x) => x.id === id);
          try { await abrirFase(repo, team, mae, f, custo); } catch (e) { falhas.push({ id, motivo: e.message }); break; }
          lancar(f, custo);
        }
        if (abrir.length) semVagaDesde = null;
      }
      if (rodando.size) { semVagaDesde = null; await Promise.race([...rodando.values(), dormir(400)]); continue; }
      if (falhas.length) break;
      // Nada rodando e nada abriu: as vagas estão com outras demandas (ou há fase pendente que nenhuma regra libera).
      semVagaDesde ??= Date.now();
      if (Date.now() - semVagaDesde > cfg.espera_vaga_s * 1000) return { resultado: 'erro', motivo: `sem vaga de agente para abrir fase em ${cfg.espera_vaga_s}s (max_agentes ${maxAgentes(team)}; fases pendentes: ${fases.filter((f) => est[f.id] === 'pendente').map((f) => f.id).join(', ')})`, inicio };
      await dormir(Math.min(2000, cfg.espera_vaga_s * 1000));
    }
    await Promise.allSettled([...rodando.values()]);
    if (falhas.length) return { resultado: 'erro', motivo: `bloqueado: fase(s) parada(s) no enxame: ${falhas.map((x) => `${x.id} (${x.motivo})`).join('; ')}`, inicio };
    const fim = await fecharVerify(ctx, p, c);
    if (fim.erro) return { resultado: 'erro', motivo: fim.erro, inicio };
    return { resultado: 'pass', motivo: `${fases.length} fases integradas em feat/${mae}: ${fases.map((f) => f.id).join(', ')}`, ...(fim.verify_ok ? { verify_ok: fim.verify_ok } : {}), inicio };
  }

  return { enxame, gerente, abrirFase };
}
