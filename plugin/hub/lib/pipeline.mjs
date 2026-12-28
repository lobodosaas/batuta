// Máquina de estados de uma demanda. Único escritor de specs/<slug>/pipeline.json.
import { join } from 'node:path';
import { copyFileSync, existsSync, readdirSync } from 'node:fs';
import { agora, anexarJsonl, gravarJson, lerJson, lerJsonl } from './util.mjs';
import { normalizarModelos } from './motores.mjs';
import { mcpPadrao } from './papeis.mjs';
import { anexarAChecklist, gravarRevisao, novoEstado } from './rodadas.mjs';
import { esquecer } from './sessoes.mjs';
import { head } from './git.mjs';
import { raizWorktrees } from './worktrees.mjs';
import { faseAtual, fecharFase, pendenciasDaFase, planoDaDemanda, podeAvancarFase, ultimaFase } from './fases.mjs';
import { MSG_PLANO_ALTERADO, planoAlteradoForaDoHub } from './plano.mjs';
import { ehAmbiente } from './verify-falhas.mjs';
import { maxFalhasConfig } from './falha-config.mjs';
import { alertarRepo } from './alertas.mjs';
import { tipoDaFalha } from './ambiente.mjs';
import { ehEscura } from './autonomia.mjs';
import { desviarAoDono, irAoAceite, proximoDaVolta, temAceite } from './dono-do-gap.mjs';
import { aceiteDaMae } from './aceite-da-mae.mjs';
import { limparVolta, marcarVolta, registrarResultado, seguirNaVolta, TESTE_GLOBS } from './rota.mjs';

/** Vezes que o dev pode devolver o teste de aceite ao papel qualidade (reportar_bloqueio) antes de a demanda bloquear (E5/T7). */
export const MAX_VOLTAS_ACEITE = 2;
/** Vezes que o dev de bug pode devolver o teste de reprodução ao estágio reproduzir antes de a demanda bloquear. */
export const MAX_VOLTAS_REPRODUCAO = 2;

export const ADW = {
  feature: ['build', 'review', 'e2e', 'document', 'aprovar'],
  hotfix: ['build', 'review', 'aprovar'],
  // F7: bug só sai do `reproduzir` com a prova do hub (reproducao.mjs); sem tela, sem e2e. docs não sobe app nem documenta.
  bug: ['reproduzir', 'build', 'review', 'e2e', 'aprovar'],
  'bug-sem-tela': ['reproduzir', 'build', 'review', 'aprovar'],
  docs: ['build', 'review', 'aprovar'],
  // E4 enxame: a mãe roda as fases (enxame.mjs) no lugar do build; a fase é uma sub-demanda: build dos devs e revisão do gerente.
  // O `build` da mãe só roda na volta de uma reprovação (a correção final); depois do `enxame` ele é pulado.
  enxame: ['enxame', 'build', 'review', 'e2e', 'document', 'aprovar'],
  fase: ['build', 'gerente'],
};

/**
 * ADW pelo cabeçalho do intent (antes do 1º `## `): `Tipo: feature|bug|docs|hotfix` e `Tela: sim|não`.
 * Bug com `Tela: não` → bug-sem-tela. Sem `Tipo:` (ou valor desconhecido) → feature. Linha citada (`> Tipo:`) não conta.
 */
export function adwDoIntent(texto) {
  const cab = String(texto ?? '').split(/^##\s/m)[0];
  const campo = (re) => re.exec(cab)?.[1]?.toLowerCase() ?? null;
  const tipo = campo(/^Tipo:[ \t]*(\S+)/im);
  if (!['feature', 'bug', 'docs', 'hotfix'].includes(tipo)) return 'feature';
  if (tipo === 'bug' && ['não', 'nao', 'no', 'false'].includes(campo(/^Tela:[ \t]*(\S+)/im))) return 'bug-sem-tela';
  return tipo;
}

export const TEAM_PADRAO = {
  versao: 1,
  pr_base: 'main',
  verify: { cmd: '', timeout_s: 600, afetados: true },
  run: null,
  max_paralelo: 3,
  // Vagas (vagas.mjs): agentes vivos ao mesmo tempo no projeto inteiro, e demandas abertas ao mesmo tempo (1 = uma por vez).
  max_agentes: 3,
  max_demandas: 1,
  // Com várias demandas abertas, max_agentes limita a SOMA dos agentes de todas elas (não é por demanda): é o desejado.
  max_tentativas_build: 3,
  max_tentativas_ambiente: 5,
  // Erro de configuração do orquestrador (qualidade.cmd que não roda, arquivo da SPEC fora da lista da tarefa) não gasta
  // tentativa do dev: volta ao orquestrador como falha_de_config; passou deste teto por demanda, é do dono.
  max_falhas_config: 3,
  // Agente que termina sem resultado (caiu, travou, não gravou o resultado.json) é infra, não código:
  // o hub repete o mesmo estágio até N vezes sem gastar tentativa de build; esgotou → bloqueado (infra).
  max_repeticoes_infra: 2,
  // Jogar fora sai barato: depois de N reprovações seguidas (review/e2e/aprovação), o build descarta a abordagem e
  // recomeça do commit inicial da demanda, em vez de remendar de novo. 0 desliga.
  refazer_apos: 2,
  // Comentário de adiamento (TODO/FIXME/XXX/HACK) novo no código reprova o build do dev. false desliga.
  barrar_adiamentos: true,
  // Dev só commita arquivo da lista da tarefa dele (specs/<slug>/tarefas/dev-N.md); o resto volta como gap. false desliga.
  barrar_arquivos_alheios: true,
  watchdog: { sem_evento_min: 8, cutucadas: 2, relancamentos: 2, max_min: 90 },
  mcp: mcpPadrao(),
  // e2e.navegador_visivel: o Playwright do tester abre com janela no desktop (Windows/macOS/Linux com tela); na VPS é ignorado.
  // Aceito: com um DISPLAY de Xvfb na VPS, o navegador abre na tela virtual (visível pelo noVNC). Sempre --isolated.
  e2e: { navegador_visivel: false },
  rede_permitida: ['127.0.0.1', 'localhost'],
  modelos: { padrao: 'gemini-4-hydrogen-medium', reservas: ['gemini-4-hydrogen-high', 'gemini-3.8-flash-high'] },
  motores: { padrao: 'agy' },
  // Lições da revisão (licoes.mjs): o que a revisão aprende entra no prompt das próximas demandas. ativo: false desliga.
  licoes: { ativo: true, max: 20 },
  // Revisão (revisao.mjs): motor do reviewer diferente do build e, acima dos limites, várias lentes em paralelo.
  // max_rodadas: teto de rodadas de revisão por demanda (rodadas.mjs); esgotou com gap aberto → bloqueado, para o dono.
  // janela_serie_h: demanda nova que segue uma concluída há menos disso conta como rodada de ajustes em série (serie.mjs).
  revisao: { cruzada: true, enxame: 'auto', lentes: ['arquitetura', 'testes', 'seguranca'], limite_linhas: 400, limite_arquivos: 15, max_rodadas: 3, janela_serie_h: 24 },
  // Freios (freios.mjs): área protegida só o dono entrega (soma aos sempre protegidos); limites do dia, 0 = sem limite.
  protegidos: [],
  limites: { demandas_dia: 0, entregas_auto_dia: 0, sessoes_dia: 0, horas_agente_dia: 0 },
  // Batedor (batedor.mjs): propõe trabalho como intent em rascunho, guiado pela visão. Desligado por padrão.
  batedor: { ativo: false, fila_min: 2, intervalo_h: 6, areas_por_rodada: 2, max_por_rodada: 3 },
  // Conferência humana (batedor-caixa.mjs): fração das entregas automáticas que vai à caixa para o dono conferir.
  amostragem: 0.1,
  infra: { max_retomadas: 3, esperas_min: [2, 5, 15], sentinela_s: 10 },
  // Sessões (sessoes.mjs): a correção reabre a conversa do dev e a re-revisão a do reviewer. retomar: false = sempre sessão nova.
  sessoes: { retomar: true, retomar_ate_h: 24 },
  // Volta seletiva (rota.mjs): depois de uma correção, repete só os estágios que ela pode ter mudado; os outros seguem presos ao
  // commit que aprovaram (p.aprovados). Na dúvida repete. false = a volta percorre a lista inteira. teste_globs: o que não é código do app.
  volta_seletiva: true,
  // Laço (laco.mjs): 'hub' = o Estúdio roda o próximo estágio sozinho e só acorda o orquestrador para decidir; 'orquestrador' = como sempre.
  laco: 'orquestrador',
  // Idade máxima da trava de um stage do laço, em minutos: passou, o laço mata o processo e chama o orquestrador.
  laco_teto_min: 240,
  // Freios (E1): "3 demandas bloqueadas" avisa (alerta e caixa) sem parar a fábrica; "pausa" volta ao freio de antes. A parada geral é do dono.
  freios: { bloqueios: 'aviso' },
  teste_globs: TESTE_GLOBS,
  // Enxame (E4): fases da demanda-mãe em paralelo. max_fases: fases abertas juntas; devs_por_fase: devs em paralelo numa fase
  // (a fase gasta mais 1 vaga, a do gerente). Contam contra max_agentes e limites.agentes_por_motor. Chave do dono.
  // vigia_espera_s: quanto o hub espera a vigia do gerente fechar depois do build; espera_vaga_s: quanto espera vaga de agente;
  // voltas_integracao: quantas vezes o merge na mãe volta ao gerente (conflito ou verify) antes de bloquear a fase.
  enxame: { max_fases: 3, devs_por_fase: 5, vigia_espera_s: 60, espera_vaga_s: 1800, voltas_integracao: 2, gerente_max_min: 240 },
};

export function lerTeam(repo) {
  const t = lerJson(join(repo, '.agy-sdlc', 'team.json'), {});
  return {
    ...TEAM_PADRAO, ...t,
    verify: { ...TEAM_PADRAO.verify, ...(t.verify || {}) },
    watchdog: { ...TEAM_PADRAO.watchdog, ...(t.watchdog || {}) },
    mcp: { ...TEAM_PADRAO.mcp, ...(t.mcp || {}) },
    e2e: { ...TEAM_PADRAO.e2e, ...(t.e2e && typeof t.e2e === 'object' ? t.e2e : {}) },
    modelos: normalizarModelos(t.modelos),
    motores: { padrao: 'agy', ...(t.motores || {}) },
    licoes: { ...TEAM_PADRAO.licoes, ...(t.licoes || {}) },
    revisao: { ...TEAM_PADRAO.revisao, ...(t.revisao || {}) },
    protegidos: Array.isArray(t.protegidos) ? t.protegidos : [],
    limites: { ...TEAM_PADRAO.limites, ...(t.limites || {}) },
    batedor: { ...TEAM_PADRAO.batedor, ...(t.batedor && typeof t.batedor === 'object' ? t.batedor : {}) },
    infra: { ...TEAM_PADRAO.infra, ...(t.infra || {}) },
    freios: { ...TEAM_PADRAO.freios, ...(t.freios && typeof t.freios === 'object' ? t.freios : {}) },
    sessoes: { ...TEAM_PADRAO.sessoes, ...(t.sessoes && typeof t.sessoes === 'object' ? t.sessoes : {}) },
    enxame: { ...TEAM_PADRAO.enxame, ...(t.enxame && typeof t.enxame === 'object' ? t.enxame : {}) },
  };
}

export const arqPipeline = (repo, slug) => join(repo, 'specs', slug, 'pipeline.json');
export const lerPipeline = (repo, slug) => lerJson(arqPipeline(repo, slug));

function salvar(repo, p) {
  p.atualizado = agora();
  // O hash do plano é do hub (marcar o atualiza no disco durante o estágio): o que está no disco vale sobre a cópia do estágio.
  try { const disco = lerJson(arqPipeline(repo, p.slug), null); if (disco?.plano_hash) p.plano_hash = disco.plano_hash; } catch { /* sem pipeline.json legível */ }
  gravarJson(arqPipeline(repo, p.slug), p);
}

export function criarPipeline(repo, slug, adw, base, extra = {}) {
  if (!ADW[adw]) throw new Error(`adw desconhecido: ${adw}`);
  const p = {
    slug, adw, estado: 'rodando', estagio: ADW[adw][0], tentativa_build: 1, tentativas_ambiente: 0,
    estagios: ADW[adw], historico: [], branch: `feat/${slug}`, base,
    criado: agora(), atualizado: agora(), ultimos_gaps: null, ...extra,
  };
  esquecer(repo, slug); // conversas de uma demanda antiga com o mesmo slug não valem para esta
  salvar(repo, p);
  evento(repo, { slug, tipo: 'init', adw, base });
  return p;
}

/**
 * Estado de cada dev no pipeline.json: `tarefas: { "dev-N": { estado: 'trabalhando'|'aguardando_veredito'|'aprovada', rodada } }`.
 * Muda `p` na hora e grava só o campo `tarefas` na versão do disco (o estágio em curso ainda não salvou o resto).
 */
export function marcarTarefas(repo, p, mudancas) {
  p.tarefas = { ...(p.tarefas || {}), ...mudancas };
  try {
    const disco = lerJson(arqPipeline(repo, p.slug), null);
    if (disco) { disco.tarefas = { ...(disco.tarefas || {}), ...mudancas }; gravarJson(arqPipeline(repo, p.slug), disco); }
  } catch { /* sem pipeline.json legível: o transicionar grava no fim */ }
}

export function evento(repo, obj) {
  anexarJsonl(join(repo, '.agy-sdlc', 'eventos.jsonl'), obj);
}

const assinatura = (gaps) => JSON.stringify((gaps || []).map((g) => `${g.dono}|${Array.isArray(g.falhas) ? g.falhas.map(String).sort().join(';') : String(g.descricao || '').trim().toLowerCase().slice(0, 120)}`).sort());

/**
 * Aplica o resultado de um estágio.
 * @param {object} r { resultado: 'pass'|'fail'|'erro', motivo, inicio, fim, run, gaps? }
 */
export function transicionar(repo, p, team, r) {
  const estagio = p.estagio;
  // F17: o que a reprovação da revisão gastou, para `retomar --refazer-revisao` devolver sem gastar tentativa. Vale só até a próxima transição.
  const antesRev = estagio === 'review' ? { tentativa_build: p.tentativa_build, tentativa_extra: p.tentativa_extra || 0, revisao_ao_dev: !!p.revisao_ao_dev, ultimos_gaps: p.ultimos_gaps ?? null } : null;
  delete p.revisao_reprovada;
  if (p.adw === 'enxame' && !p.estagios.includes('build')) p.estagios = ADW.enxame; // mãe aberta antes de o build entrar na lista
  if (r.negacoes === undefined && r.run) {
    try {
      r.negacoes = negacoesDoRun(join(repo, 'specs', p.slug, 'runs', r.run));
    } catch { /* run antigo ou sem log */ }
  }
  if (ehAmbiente(r)) r.ambiente = true;
  if (r.tarefas) p.tarefas = { ...(p.tarefas || {}), ...r.tarefas };
  if (r.resultado === 'pass' && estagio === 'review' && p.tarefas) p.tarefas = Object.fromEntries(Object.entries(p.tarefas).map(([dev, t]) => [dev, { ...t, estado: 'aprovada' }]));
  if (r.resultado === 'pass') { p.tentativas_ambiente = 0; delete p.infra; }
  else if (ehAmbiente(r)) { r.ambiente = true; if (r.resultado !== 'erro') p.tentativas_ambiente = (p.tentativas_ambiente || 0) + 1; } // erro de infra tem o contador próprio (p.infra.tentativas)
  p.historico.push({ estagio, tentativa: p.tentativa_build, resultado: r.resultado, motivo: r.motivo || '', inicio: r.inicio, fim: r.fim || agora(), run: r.run || null, ...(r.resultado === 'fail' ? { gaps_n: (r.gaps || []).length } : {}), ...(r.ambiente ? { ambiente: true } : {}), ...(r.falha_config ? { falha_config: true } : {}), ...(r.commit_revisado ? { commit_revisado: r.commit_revisado } : {}), ...(r.motores?.length ? { motores: r.motores } : {}) });
  evento(repo, { slug: p.slug, tipo: 'estagio', estagio, tentativa: p.tentativa_build, resultado: r.resultado, motivo: String(r.motivo || '').slice(0, 400), inicio: r.inicio, fim: r.fim || agora(), ...(r.resultado === 'fail' ? { gaps: (r.gaps || []).slice(0, 10).map((g) => ({ dono: g.dono, ...(g.arquivo ? { arquivo: g.arquivo } : {}), descricao: String(g.descricao || g.texto || '').slice(0, 300) })) } : {}) });
  registrarResultado(repo, p, team, estagio, r);

  const maxAmbiente = Number.isInteger(team.max_tentativas_ambiente) ? team.max_tentativas_ambiente : 5;
  if (r.resultado !== 'erro' && r.ambiente && p.tentativas_ambiente > maxAmbiente) {
    p.estado = 'bloqueado';
    p.motivo = `ambiente: passou de ${maxAmbiente} tentativas de ambiente: ${r.motivo || `${r.negacoes || 0} negação(ões)`}`;
    alertarRepo(repo, 'ambiente', p.motivo, p.slug);
  } else if (r.resultado === 'erro' && ['infra', 'ambiente'].includes(tipoDaFalha({ estagio, erro: r.motivo, resultado: r.resultado_agente || r.agente, health: r.health }))) {
    const tipo = tipoDaFalha({ estagio, erro: r.motivo, resultado: r.resultado_agente || r.agente, health: r.health });
    const tentativas = p.infra?.tentativas || 0;
    const esperas = team.infra?.esperas_min || TEAM_PADRAO.infra.esperas_min;
    const minutos = esperas[Math.min(tentativas, esperas.length - 1)];
    p.estado = 'aguardando_infra';
    p.motivo = `erro de infraestrutura em ${estagio}: ${r.motivo}`;
    p.infra = { tipo, motivo: r.motivo || '', estagio, tentativas, proxima: new Date(Date.now() + minutos * 60_000).toISOString() };
  } else if (r.resultado === 'erro' && r.pedido_conta) {
    // E1: tester sem conta de teste. Não é bloqueio do dono nem do freio: vira um pedido (uma vez) ao orquestrador, e o laço
    // retoma sozinho quando e2e.conta estiver configurada.
    p.estado = 'bloqueado';
    p.motivo = `conta de teste: ${r.motivo}`;
    const primeiro = !p.pedido_conta;
    p.pedido_conta = { quando: agora(), n: (p.pedido_conta?.n || 0) + 1 };
    if (primeiro) alertarRepo(repo, 'pedido_conta', p.motivo, p.slug);
  } else if (r.resultado === 'erro') {
    p.estado = 'bloqueado';
    // "erro" cobre infra (agy/API/app/verify estourando) e agente bloqueado (SPEC ambígua): o orquestrador resolve.
    p.motivo = /bloqueado:/.test(r.motivo || '') ? `agente bloqueado em ${estagio}: ${r.motivo}` : `erro de infraestrutura em ${estagio}: ${r.motivo}`;
  } else if (r.falha_config && r.resultado === 'fail') {
    // W4c (LB6): erro de configuração do orquestrador não é do dev e não gasta tentativa de build (a mesma ideia do M2: só conta
    // o que é da demanda). O gap vai ao orquestrador (dono "orquestrador", em gaps_config; o dev não o recebe) e a demanda
    // espera nele: ele corrige a config e roda `retomar`. Passou de max_falhas_config por demanda, é do dono (revisao_teto.config).
    const max = maxFalhasConfig(team);
    p.falhas_config = (p.falhas_config || 0) + 1;
    p.gaps_config = (r.gaps || []).map((g) => ({ ...g, dono: 'orquestrador', origem: 'config' }));
    p.estado = 'bloqueado';
    evento(repo, { slug: p.slug, tipo: 'falha_de_config', estagio, n: p.falhas_config, max, motivo: String(r.motivo || '').slice(0, 400), gaps: p.gaps_config.slice(0, 10).map((g) => ({ dono: g.dono, descricao: String(g.descricao || '').slice(0, 300) })) });
    if (p.falhas_config > max) {
      p.motivo = `teto de falhas de configuração (${max}) em ${estagio}: ${r.motivo}`;
      p.revisao_teto = { config: true, rodada: p.falhas_config, max, abertos: 0 };
      alertarRepo(repo, 'falha_config_teto', p.motivo, p.slug);
    } else {
      p.motivo = `falha de configuração (${p.falhas_config}/${max}) em ${estagio}: ${r.motivo}`;
      alertarRepo(repo, 'falha_config', p.motivo, p.slug);
    }
  } else if (r.so_ambiente && estagio === 'e2e') {
    p.estagio = 'e2e'; p.estado = 'rodando';
  } else if (r.resultado === 'pass') {
    const i = p.estagios.indexOf(estagio);
    // Demanda grande (F5b): o document roda só na última fase; ao aprovar a fase N com as caixas dela [x], a N+1 volta ao build.
    const plano = planoDaDemanda(repo, p.slug);
    const fase = faseAtual(p, plano);
    const ultima = ultimaFase(plano, fase);
    let prox = p.estagios[i + 1];
    if (estagio === 'enxame') prox = p.estagios[p.estagios.indexOf('build') + 1]; // as fases já fizeram o build; ele só volta depois de uma reprovação
    if (p.volta_dono && ['arquitetura', 'aceite'].includes(estagio)) prox = proximoDaVolta(p); // correção pedida pela revisão a quem escreve o arquivo
    if (fase !== null && !ultima && prox === 'document') prox = p.estagios[i + 2];
    // Volta seletiva (F6): depois de uma correção só repete o estágio que ela pode ter mudado; sem prova de que não mudou, repete.
    if (team.volta_seletiva !== false && p.origem_volta && ['review', 'e2e'].includes(estagio)) {
      prox = seguirNaVolta(repo, p, team, { apos: estagio, lista: p.estagios.filter((s) => !(fase !== null && !ultima && s === 'document')), plano, fase, commitRevisado: r.commit_revisado }) || undefined;
      if (prox) evento(repo, { slug: p.slug, tipo: 'volta_seletiva', apos: estagio, proximo: prox, pulados: Object.keys(p.pulados || {}) });
    }
    if (estagio === 'aprovar' && fase !== null && !ultima) {
      if (planoAlteradoForaDoHub(repo, p.slug)) { p.estado = 'bloqueado'; p.motivo = `fase ${fase}: ${MSG_PLANO_ALTERADO}`; }
      else if (podeAvancarFase(plano, fase)) abrirProximaFase(repo, p, team, plano, fase);
      else { p.estado = 'bloqueado'; p.motivo = `fase ${fase} não fecha: caixas abertas no plano (${pendenciasDaFase(plano, fase).join(', ') || 'nenhuma lida'}). Só o hub marca: rode o estágio que falta (review ou e2e) para ele marcar, ou devolva a demanda com HUB reject; depois rode HUB approve de novo`; }
    } else if (!prox) { p.estado = 'concluido'; p.estagio = 'fim'; }
    else { p.estagio = prox; p.estado = prox === 'aprovar' ? 'aguardando_aprovacao' : 'rodando'; }
    if (estagio !== 'build') p.ultimos_gaps = null;
    if (estagio === 'arquitetura') delete p.gaps_arquitetura;
    if (estagio === 'enxame') aceiteDaMae(repo, p);
    if (['build', 'enxame'].includes(estagio)) { p.gaps_pendentes = []; if (r.verify_ok) p.verify_ok = r.verify_ok; else delete p.verify_ok; }
    if (p.estado !== 'bloqueado') delete p.motivo;
  } else if (['reproduzir', 'aceite', 'arquitetura'].includes(estagio) && r.resultado === 'fail') {
    // F7: sem a prova do hub o dev refaz a reprodução; não gasta tentativa de build (o estágio conta as suas e bloqueia na 3ª).
    // E5/T7: o mesmo para o aceite, que volta ao papel qualidade, e para a arquitetura, que volta ao arquiteto (o estágio conta as rodadas).
    p.estagio = estagio; p.estado = 'rodando';
    delete p.motivo;
  } else if (r.voltar_aceite && temAceite(p)) {
    // E5/T7: o dev contestou o teste de aceite (reportar_bloqueio): a correção é do papel qualidade, não do dev. Não gasta tentativa de build.
    p.voltas_aceite = (p.voltas_aceite || 0) + 1;
    if (p.voltas_aceite > MAX_VOLTAS_ACEITE) { p.estado = 'bloqueado'; p.motivo = `o dev contestou o teste de aceite ${p.voltas_aceite} vezes: ${r.motivo}`; }
    else { irAoAceite(p); p.estado = 'rodando'; p.gaps_aceite = (r.gaps || []).map((g) => ({ ...g })); delete p.motivo; }
  } else if (r.voltar_reproducao && p.estagios.includes('reproduzir')) {
    // O dev de bug contestou o teste de reprodução congelado (erro que só o verify pega): volta ao reproduzir e ele reescreve
    // o teste. Não gasta tentativa de build. Passou do teto, a demanda bloqueia (o orquestrador ou o dono decide).
    p.voltas_reproducao = (p.voltas_reproducao || 0) + 1;
    if (p.voltas_reproducao > MAX_VOLTAS_REPRODUCAO) { p.estado = 'bloqueado'; p.motivo = `o dev contestou o teste de reprodução ${p.voltas_reproducao} vezes: ${r.motivo}`; }
    else { p.estagio = 'reproduzir'; p.estado = 'rodando'; p.gaps_reproducao = (r.gaps || []).map((g) => ({ ...g })); delete p.motivo; }
  } else if (r.ambiente) {
    if (r.resultado === 'fail') {
      p.estagio = 'build'; p.estado = 'rodando';
      p.gaps_pendentes = (r.gaps || []).map((g) => ({ ...g, origem: estagio }));
    } else {
      const i = p.estagios.indexOf(estagio);
      p.estagio = p.estagios[i + 1] || 'fim';
      p.estado = p.estagio === 'fim' ? 'concluido' : p.estagio === 'aprovar' ? 'aguardando_aprovacao' : 'rodando';
    }
  } else if (r.teto && ehEscura(team) && !(p.rodadas_extra >= 1)) {
    // E1, fábrica escura: o teto dá uma rodada extra sozinho, uma vez, antes de ir ao dono (a mesma liberação do retomar --dono).
    p.rodadas_extra = (p.rodadas_extra || 0) + 1;
    p.tentativa_extra = (p.tentativa_extra || 0) + 1;
    p.tentativa_build++;
    p.estagio = 'build'; p.estado = 'rodando';
    p.gaps_pendentes = (r.gaps || []).map((g) => ({ ...g, origem: estagio }));
    delete p.motivo;
    evento(repo, { slug: p.slug, tipo: 'rodada_extra_auto', rodada: r.teto.rodada, max: r.teto.max, abertos: r.teto.abertos });
  } else if (r.teto) {
    // Teto de rodadas de revisão: não gira mais; a checklist aberta vai para o dono (caixa). retomar libera uma rodada.
    p.estado = 'bloqueado';
    p.motivo = r.motivo;
    p.revisao_teto = r.teto;
    p.gaps_pendentes = (r.gaps || []).map((g) => ({ ...g, origem: estagio }));
  } else {
    // Gaps do e2e e da aprovação entram na checklist da revisão: a próxima rodada confere se foram feitos.
    if ((estagio === 'e2e' || estagio === 'aprovar') && r.gaps?.length) { try { anexarAChecklist(repo, p.slug, r.gaps, estagio); } catch { /* checklist ilegível: o gap segue para o build */ } }
    const sig = r.gaps?.length ? assinatura(r.gaps) : null;
    // Mesmas falhas duas vezes: antes de bloquear, uma chance de recomeçar do zero (jogar fora sai barato).
    const podeRecomecar = !!p.commit_inicial && team.refazer_apos > 0 && !p.refeito_em && estagio !== 'build' && p.adw !== 'enxame'; // a mãe não recomeça: jogaria fora todas as fases
    if (estagio === 'review' && !p.revisao_ao_dev) {
      const precisaExtra = p.tentativa_build + 1 > team.max_tentativas_build + (p.tentativa_extra || 0);
      if (precisaExtra) p.tentativa_extra = (p.tentativa_extra || 0) + 1;
      else p.tentativa_build++;
      p.revisao_ao_dev = true;
      p.estagio = 'build'; p.estado = 'rodando';
      p.gaps_pendentes = (r.gaps || []).map((g) => ({ ...g, origem: estagio }));
      if (sig) p.ultimos_gaps = sig;
    } else if (sig && p.ultimos_gaps && sig === p.ultimos_gaps && !podeRecomecar) {
      p.estado = 'bloqueado';
      p.motivo = `thrash: as mesmas falhas em duas reprovacoes seguidas (${estagio})`;
    } else if (p.tentativa_build + 1 > team.max_tentativas_build + (p.tentativa_extra || 0)) {
      p.estado = 'esgotado';
      p.motivo = `passou de ${team.max_tentativas_build + (p.tentativa_extra || 0)} tentativas de build (ultima falha em ${estagio}: ${r.motivo})`;
      p.gaps_pendentes = (r.gaps || []).map((g) => ({ ...g, origem: estagio }));
    } else {
      p.tentativa_build++;
      p.estagio = 'build';
      p.estado = 'rodando';
      if (sig) p.ultimos_gaps = sig;
      // Gaps completos ficam para o prompt dos devs donos na próxima tentativa.
      p.gaps_pendentes = (r.gaps || []).map((g) => ({ ...g, origem: estagio }));
      if (r.motivo && !r.gaps?.length) p.gaps_pendentes = [{ dono: '*', descricao: r.motivo, origem: estagio }];
      delete p.motivo;
    }
  }
  if (r.resultado === 'fail' && p.estagio === 'build' && estagio !== 'build') marcarVolta(p, estagio);
  if (antesRev && r.resultado === 'fail' && p.estagio === 'build' && p.estado === 'rodando' && r.commit_revisado) p.revisao_reprovada = { ...antesRev, commit: r.commit_revisado, run: r.run || null };
  if (estagio === 'build') delete p.so_conferir;
  if (r.resultado === 'fail' && ['build', 'review', 'gerente', 'e2e', 'aprovar'].includes(estagio) && p.estagio === 'build' && p.estado === 'rodando') {
    // No build, teste de aceite que falha é do código: só o que é do arquiteto (JSON inválido ou sem ADR) sai da mão do dev.
    const desvio = desviarAoDono(p, estagio === 'build' ? null : team.qualidade?.pasta || null);
    if (desvio && !p.gaps_pendentes.length) p.historico.at(-1).desviada = true;
    if (desvio) evento(repo, { slug: p.slug, tipo: 'volta_ao_dono', de: estagio, para: desvio, arquitetura: p.gaps_arquitetura?.length || 0, aceite: (p.gaps_aceite?.length || 0) + (p.volta_dono?.aceite?.length || 0), dev: p.gaps_pendentes.length });
  }
  if (p.estado !== 'rodando' && p.estado !== 'aguardando_aprovacao') evento(repo, { slug: p.slug, tipo: 'estado', estado: p.estado, motivo: p.motivo || '', ...(r.pedido_conta ? { pedido_conta: true } : {}) });
  salvar(repo, p);
  return p;
}

/** Fecha a fase N e deixa a N+1 no build, do zero: a revisão e as conversas guardadas eram da fase que acabou. */
function abrirProximaFase(repo, p, team, plano, fase) {
  const ns = plano.fases.map((f) => f.n);
  const proxima = ns[ns.indexOf(fase) + 1];
  fecharFase(p, fase, proxima);
  if (p.estagios.includes('aceite')) { p.estagio = 'aceite'; delete p.gaps_aceite; p.voltas_aceite = 0; } // E5/T7: a story nova tem o aceite dela antes do build
  limparVolta(p);
  try { p.commit_fase = head(join(raizWorktrees(repo, team), p.slug, 'integracao')); } catch { delete p.commit_fase; }
  for (const [de, para] of [[`revisao.json`, `revisao-fase-${fase}.json`], [`rubrica-revisao.md`, `rubrica-revisao-fase-${fase}.md`]]) {
    try { if (existsSync(join(repo, 'specs', p.slug, de))) copyFileSync(join(repo, 'specs', p.slug, de), join(repo, 'specs', p.slug, para)); } catch { /* sem arquivo para guardar */ }
  }
  try { gravarRevisao(repo, p.slug, novoEstado(p.slug)); } catch { /* sem revisao.json legível: a próxima revisão começa limpa */ }
  try { esquecer(repo, p.slug); } catch { /* sem sessoes.json */ }
  evento(repo, { slug: p.slug, tipo: 'fase', fechada: fase, fase: proxima });
}

function negacoesDoRun(dir) {
  if (!existsSync(dir)) return 0;
  let total = 0;
  for (const entrada of readdirSync(dir, { withFileTypes: true })) {
    const caminho = join(dir, entrada.name);
    if (entrada.isDirectory()) total += negacoesDoRun(caminho);
    else if (entrada.name === 'eventos.jsonl') total += lerJsonl(caminho).filter((e) => e.tipo === 'permissao' && e.decisao === 'negar').length;
  }
  return total;
}
