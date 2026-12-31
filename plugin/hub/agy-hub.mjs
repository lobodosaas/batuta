#!/usr/bin/env node
// CLI do hub do agy-sdlc. Toda saída é uma linha JSON (ver docs/CONTRATO.md).
import { existsSync, readFileSync, unlinkSync, writeFileSync, mkdirSync, readdirSync, copyFileSync, lstatSync } from 'node:fs';
import { join, resolve, relative, sep } from 'node:path';
import { doctor } from './lib/doctor.mjs';
import { MOTORES } from './lib/motores.mjs';
import { branchAtual, existeBranch, foraDaBranch, garantirWorktree, git, head, raizRepo, commitar, ehArquivoAprovacao } from './lib/git.mjs';
import { retomarDemanda } from './lib/retomar.mjs';
import { retomarInfra, saudeDe } from './lib/retomar-infra.mjs';
import { comTravaDeVerify } from './lib/verify-trava.mjs';
import { descricaoGapVerify, falhasDoLog, reverificarIsolado } from './lib/verify-falhas.mjs';
import { ADW, adwDoIntent, arqPipeline, criarPipeline, evento, lerPipeline, lerTeam, transicionar } from './lib/pipeline.mjs';
import { conferirOrigem } from './lib/config-origem.mjs';
import { fasesDe, lerFases, tarefasDaFase, validarFases } from './lib/enxame.mjs';
import { agirDoGerente, statusDaFase } from './lib/gerente-cmd.mjs';
import { prepararDocsAgentes } from './lib/docs-agentes.mjs';
import { caminhoPlano } from './lib/skills.mjs';
import { conferirPlano, contextoDoArquiteto } from './lib/arquitetura-lei.mjs';
import { estagiosAntesDoBuild } from './lib/aceite.mjs';
import { errosDeStories } from './lib/stories.mjs';
import { promptConferirPlano, promptStoriesProduto } from './lib/prompts.mjs';
import { sugestaoDeEnxame, TAREFA_DA_MAE } from './lib/plano-enxame.mjs';
import { maxAgentes } from './lib/vagas.mjs';
import { completarCaixas, gerarDoPlano, hashDoPlano, lerPlano, MSG_PLANO_ALTERADO, planoAlteradoForaDoHub, planoAprovadoComHash, registrarHashDoPlano } from './lib/plano.mjs';
import { faseAtual, pendenciasAteAFase, planoDaDemanda } from './lib/fases.mjs';
import { ESTAGIOS, caminhos, eventoVerify, lerTarefas, rodarVerify } from './lib/stages.mjs';
import { podeReaproveitar, verifyComReuso } from './lib/verify-reuso.mjs';
import { gerarCronograma } from './lib/cronograma.mjs';
import { ehSobraMovivel, guardarSobras } from './lib/sobras.mjs';
import { commitarPlanejamentoNaBase, commitarPlanoNaBase } from './lib/planejamento-base.mjs';
import { commitarDecisoes } from './lib/historico-docs.mjs';
import { atualizarBaseLocal } from './lib/base-local.mjs';
import { orientacaoDeMemoria, projetoDaMemoria } from './lib/memoria-projeto.mjs';
import { agora, lerJson, lerJsonl, pipelineDoHub, saida, slugValido } from './lib/util.mjs';
import { apagarAusente, assinatura, espacoDePids, gravarAusente, horaDeRetomar, gravarAutonomia, lerAusente, lerAutonomia, lerTrava, modoAutonomia, pendencias, specAprovada } from './lib/ausente.mjs';
import { arquivosDaEntrega, atualizarComBase, avisoDeOrigem, commitsDaBranch, faltaRevisar, gates, mergear, pontaDe, SEM_REVISAO, TOCA_PROTEGIDO } from './lib/entrega.mjs';
import { conferirPulados } from './lib/rota.mjs';
import { recusaDaRubrica, rubricaDaEntrega } from './lib/rubrica-entrega.mjs';
import { jaNaBase, marcarJaNaBase, registrarEntregaFora, registrarJaNaBase } from './lib/entregue-fora.mjs';
import { limparWorktrees, prepararWorktree, sujosDoPreparo } from './lib/worktrees.mjs';
import { exigirDono } from './lib/dono-sessao.mjs';
import { alertar, alertarDono, listarAlertas } from './lib/alertas.mjs';
import { detectarProjeto } from './lib/detectar.mjs';
import { confiar as confiarProjeto } from './lib/confiados.mjs';
import { guardarLicoes, origemExterna } from './lib/licoes.mjs';
import { fecharSessoes, fusoDe, revisarLimites, arquivosDaSpec, barrarInicio, conferirBloqueios, duracao, estadoFreios, gravarParada, lerParada, lerPausa, limitesAtingidos, pausar, protegidosDaBranch, protegidosDe, protegidosTocados, retomarFreios, sobreposicao, usoDoDia, verificarBase } from './lib/freios.mjs';

delete process.env.AGY_SDLC_ORQ_TOKEN; // o hub nunca carrega o token do canal do orquestrador: o que ele abre (agentes, verify) não o herda
const [cmd, ...resto] = process.argv.slice(2);
const flags = {};
const pos = [];
for (let i = 0; i < resto.length; i++) {
  if (resto[i].startsWith('--')) {
    const k = resto[i].slice(2);
    flags[k] = resto[i + 1] && !resto[i + 1].startsWith('--') ? resto[++i] : true;
  } else pos.push(resto[i]);
}

function repoAdotado() {
  const repo = raizRepo(flags.repo || process.cwd());
  if (!existsSync(join(repo, '.agy-sdlc', 'team.json'))) throw new Error(`projeto não adotado: falta ${join(repo, '.agy-sdlc', 'team.json')} (rode /agy-sdlc:adopt)`);
  return repo;
}

function exigirSlug(s) {
  if (!slugValido(s)) throw new Error(`slug inválido: "${s}" (use a-z, 0-9 e -)`);
  return s;
}

function conferirHashPlano(repo, slug, spec) {
  const caminho = join(repo, 'docs', 'planos', slug, 'plano.html');
  if (!existsSync(caminho)) return;
  const html = readFileSync(caminho, 'utf8');
  const textoSpec = existsSync(spec) ? readFileSync(spec, 'utf8') : '';
  const marca = /^<!-- gerado de docs\/planos\/[^/]+\/plano\.html em ([a-f0-9]{12}); não edite -->$/m.exec(textoSpec);
  if (!marca || marca[1] !== hashDoPlano(html)) throw new Error(`plano mudou depois da última geração: rode "agy-hub plano gerar ${slug}"`);
}

function lerRubricaPermitida(repo, slug, caminho) {
  const informado = resolve(repo, String(caminho));
  const permitidos = [resolve(repo, 'rubrica.md'), resolve(repo, 'specs', slug, 'aprovacao.md')];
  if (!permitidos.includes(informado)) throw new Error('rubrica deve ser rubrica.md ou specs/<slug>/aprovacao.md dentro do repositório');
  const esperado = informado;
  let atual = resolve(repo);
  for (const parte of relative(atual, esperado).split(sep)) {
    atual = join(atual, parte);
    const st = lstatSync(atual);
    if (st.isSymbolicLink()) throw new Error('rubrica não pode usar symlinks');
  }
  const st = lstatSync(esperado);
  if (!st.isFile() || st.size > 16384) throw new Error('rubrica deve ser um arquivo de até 16384 bytes');
  return readFileSync(esperado, 'utf8');
}

function trava(repo, slug, { doLaco = false } = {}) {
  const arq = join(repo, 'specs', slug, '.lock');
  // Trava viva = processo existe e é de depois do último boot (depois de desligar, o pid pode ter sido reusado).
  const t = lerTrava(arq);
  // Só o `stage` aceita a trava que o laço do hub (iniciarStage) criou para este mesmo filho: marca laco:true e o pid
  // dele ou o token que o laço passou em AGY_SDLC_LACO_TOKEN (o filho pode nascer antes de o laço gravar o pid).
  const doFilho = doLaco && t?.laco === true && (t.pid === process.pid || (!!process.env.AGY_SDLC_LACO_TOKEN && t.token === process.env.AGY_SDLC_LACO_TOKEN));
  if (t?.vivo && !doFilho) throw new Error(`já existe um estágio rodando para "${slug}" (pid ${t.pid})`);
  const inicio = Date.now();
  const grava = () => writeFileSync(arq, JSON.stringify({ pid: process.pid, ns: espacoDePids(), inicio, batida: Date.now(), ...(doFilho ? { laco: true, token: t.token } : {}) }));
  grava();
  // Batida: prova de vida do dono da trava (lerTrava). Só renova enquanto a trava ainda é deste processo.
  const batida = setInterval(() => { try { const atual = JSON.parse(readFileSync(arq, 'utf8')); if (atual.pid === process.pid) grava(); } catch { /* sem trava: o dono já soltou */ } }, 30000);
  batida.unref();
  return () => { clearInterval(batida); try { unlinkSync(arq); } catch { /* ok */ } };
}

/** Fecha, no Estúdio no ar, as TUIs da demanda (ids `<slug>.…`). Sem Estúdio, não faz nada. */
async function fecharTerminaisDoEstudio(repo, slug) {
  const est = lerJson(join(repo, '.agy-sdlc', 'estudio-servidor.json'), null);
  if (!est?.url) return;
  const u = new URL(est.url);
  const base = `${u.protocol}//${u.host}`;
  const h = { 'x-estudio-token': u.searchParams.get('t'), 'content-type': 'application/json' };
  const lista = await fetch(`${base}/api/pty`, { headers: h, signal: AbortSignal.timeout(8000) }).then((r) => r.json()).catch(() => ({ terminais: [] }));
  for (const tm of lista.terminais || []) if (tm.vivo && tm.id.startsWith(`${slug}.`)) await fetch(`${base}/api/pty/encerrar`, { method: 'POST', headers: h, body: JSON.stringify({ id: tm.id }), signal: AbortSignal.timeout(8000) }).catch(() => {});
}

const comandos = {
  async doctor() {
    const r = doctor({ fix: !!flags.fix, repo: typeof flags.repo === 'string' ? flags.repo : process.cwd() });
    saida(r, r.ok ? 0 : 1);
  },

  async adopt() {
    const repo = raizRepo(flags.repo || process.cwd());
    const { cpSync, readdirSync, statSync, appendFileSync } = await import('node:fs');
    const { dirname: dn, relative: rel } = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const origem = join(dn(fileURLToPath(import.meta.url)), '..', 'templates', 'project');
    const criados = [];
    const pular = [];
    const andar = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? andar(join(dir, f)) : [join(dir, f)]));
    // Detecta como o projeto funciona (verify, run, base, worktrees fora do repo, preparo). Funciona em projeto novo e em andamento.
    const det = detectarProjeto(repo);
    if (flags.base) det.sugestao.pr_base = flags.base;
    // A IA que o dono escolheu para projeto novo entra na sugestão: só o team.json criado agora a recebe.
    const { padraoDoTime } = await import('./lib/padrao-time.mjs');
    const padrao = padraoDoTime();
    Object.assign(det.sugestao, padrao.config);
    if (padrao.aviso) det.avisos.push(padrao.aviso);
    try { const ao = avisoDeOrigem(repo, lerJson(join(repo, '.agy-sdlc', 'team.json'))); if (ao) det.avisos.push(ao); } catch { /* sem gh ou sem origin: sem aviso */ }
    const local = !!flags['ignorar-local'];
    if (flags.simular) {
      // Só mostra o que faria: nada é gravado.
      const criaria = andar(origem).map((a) => rel(origem, a)).filter((r) => !existsSync(join(repo, r)) && !(flags['ignorar-local'] && /^docs[\\/]/.test(r)));
      const docs_agentes = prepararDocsAgentes(repo, { local, simular: true });
      return saida({ ok: true, simulacao: true, repo, andamento: det.andamento, team_sugerido: det.sugestao, evidencias: det.evidencias, avisos: det.avisos, lint: det.lint ?? null, criaria, docs_agentes });
    }
    // --ignorar-local (projeto em andamento): docs/*.md não são criados no worktree principal. O info/exclude vale para
    // todos os worktrees do repo; ignorá-los faria a documentação do agente document sumir do commit da demanda.
    // Quem cria e commita os docs é o document, na branch da demanda.
    const doTemplate = (r) => !(local && /^docs[\\/]/.test(r));
    for (const arq of andar(origem)) {
      const r = rel(origem, arq);
      if (!doTemplate(r)) continue;
      const dest = join(repo, r);
      if (existsSync(dest)) { pular.push(r); continue; }
      cpSync(arq, dest, { recursive: true });
      criados.push(r);
    }
    // team.json novo recebe a detecção; um que já existia não é tocado (só aparece a sugestão na saída).
    const team = lerJson(join(repo, '.agy-sdlc', 'team.json'));
    if (criados.includes(join('.agy-sdlc', 'team.json'))) {
      Object.assign(team, det.sugestao);
      // E5/T4: projeto novo exige a fundação aprovada; projeto que já tem código só avisa.
      const { projetoTemCodigo } = await import('./lib/fundacao.mjs');
      team.fundacao = det.andamento || projetoTemCodigo(repo) ? 'avisar' : 'exigir';
      writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify(team, null, 2) + '\n');
    }
    // W4f (LB10): team.json que já existia sem o bloco `qualidade` (adoção antiga ou à mão) ganha só ele; o resto não é tocado.
    let qualidadeAcrescentada = false;
    if (!criados.includes(join('.agy-sdlc', 'team.json')) && team.qualidade === undefined && det.sugestao.qualidade) {
      team.qualidade = det.sugestao.qualidade;
      writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify(team, null, 2) + '\n');
      qualidadeAcrescentada = true;
    }
    const docs_agentes = prepararDocsAgentes(repo, { local });
    // --ignorar-local: ignora pelo .git/info/exclude (sem mudar nenhum arquivo versionado do projeto).
    const { git: gitCmd } = await import('./lib/git.mjs');
    const gi = flags['ignorar-local'] ? join(gitCmd(repo, ['rev-parse', '--git-common-dir']).replace(/^(?![A-Za-z]:|\/)/, `${repo}/`), 'info', 'exclude') : join(repo, '.gitignore');
    const { acrescentarIgnorados } = await import('./lib/gitignore.mjs');
    const linhas = acrescentarIgnorados(gi, !!flags['ignorar-local']); // só o que falta: adotar de novo não duplica
    confiarProjeto(repo, 'adopt'); // adotar aqui é a decisão do dono: o hook passa a subir o Estúdio sozinho
    saida({ ok: true, repo, andamento: det.andamento, criados, ja_existiam: pular, ignorados_em: gi, gitignore: linhas, pr_base: team.pr_base, team, docs_agentes, evidencias: det.evidencias, avisos: det.avisos, lint: det.lint ?? null, sugestao_nao_aplicada: criados.includes(join('.agy-sdlc', 'team.json')) ? null : det.sugestao, falta: [!team.verify?.cmd && 'verify.cmd', !team.run?.cmd && 'run.cmd (e2e)', !String(team.qualidade?.cmd ?? '').trim() && 'qualidade.cmd (aceite executável)'].filter(Boolean), ...(qualidadeAcrescentada ? { qualidade_acrescentada: true } : {}) });
  },

  async plano() {
    const repo = repoAdotado();
    const acao = pos[0];
    if (!['caminho', 'gerar', 'conferir', 'stories'].includes(acao)) throw new Error('use: plano caminho|gerar|conferir|stories <slug>');
    const slug = exigirSlug(pos[1]);
    if (flags.rodar && (acao === 'stories' || acao === 'conferir')) {
      // O hub roda o papel (produto ou arquiteto); o orquestrador não faz o trabalho deles nem aciona o agente por fora.
      const barra = barrarInicio(repo, lerTeam(repo), 'stage'); // parada, pausa e limite do dia valem para todo agente
      if (barra) return saida({ ok: false, slug, erro: barra }, 1);
      const { rodarStoriesProduto, conferirPlanoRodando, gravarResultadoDoPlano } = await import('./lib/plano-papeis.mjs');
      const r = acao === 'stories' ? await rodarStoriesProduto(repo, lerTeam(repo), slug) : await conferirPlanoRodando(repo, lerTeam(repo), slug);
      gravarResultadoDoPlano(repo, slug, acao, r);
      return saida(r, r.ok ? 0 : 1);
    }
    if (acao === 'stories') {
      // E5/T6: o orquestrador pede ao produto as stories e os aceites (cada um com a forma de prova); o resto do plano é dele.
      return saida({ ok: true, slug, arquivo: `specs/${slug}/stories/stories.md`, prompt_produto: promptStoriesProduto({ wt: repo, slug, intent: `intent/${slug}.md` }) });
    }
    if (acao === 'conferir') {
      // E5/T5: o plano é conferido contra a arquitetura antes de o dono vê-lo. O hub faz a parte determinística e monta o
      // pedido do arquiteto; conflito volta ao orquestrador com o item e a regra descumprida.
      const caminho = join(repo, 'docs', 'planos', slug, 'plano.html');
      if (!existsSync(caminho)) throw new Error(`falta o plano: ${caminho}`);
      const plano = lerPlano(readFileSync(caminho, 'utf8'));
      if (plano.erros.length) throw new Error(`plano inválido: ${plano.erros.join('; ')}`);
      const lei = contextoDoArquiteto(repo);
      const det = conferirPlano(plano);
      if (!lei.json.trim()) return saida({ ok: true, slug, pulado: true, motivo: 'sem docs/arquitetura/arquitetura.json no projeto: a conferência do plano é só a lente do arquiteto, se houver visão', conflitos: det.conflitos, declara_adr: det.declaraAdr });
      return saida({ ok: det.ok, slug, conflitos: det.conflitos, declara_adr: det.declaraAdr, prompt_arquiteto: promptConferirPlano({ wt: repo, slug, plano: `docs/planos/${slug}/plano.html`, lei, previo: det.conflitos }) }, det.ok ? 0 : 1);
    }
    if (acao === 'gerar') {
      const caminho = join(repo, 'docs', 'planos', slug, 'plano.html');
      if (!existsSync(caminho)) throw new Error(`falta o plano: ${caminho}`);
      const { html, ids: caixas } = completarCaixas(readFileSync(caminho, 'utf8'));
      const plano = lerPlano(html);
      if (plano.erros.length) throw new Error(`plano inválido: ${plano.erros.join('; ')}`);
      if (plano.slug !== slug) throw new Error(`slug do plano (${plano.slug || 'ausente'}) não corresponde a ${slug}`);
      const hash = hashDoPlano(html);
      const gerado = gerarDoPlano(plano, hash);
      if (caixas.length) writeFileSync(caminho, html, 'utf8');
      const specDir = join(repo, 'specs', slug);
      const tarefasDir = join(specDir, 'tarefas');
      mkdirSync(tarefasDir, { recursive: true });
      writeFileSync(join(specDir, 'SPEC.md'), gerado.spec, 'utf8');
      const arquivos = [`specs/${slug}/SPEC.md`];
      const atuais = new Set(Object.keys(gerado.tarefas).map((dev) => `${dev}.md`));
      for (const nome of readdirSync(tarefasDir).filter((f) => /^dev-\d+\.md$/.test(f) && !atuais.has(f))) {
        const antigo = join(tarefasDir, nome);
        if (readFileSync(antigo, 'utf8').startsWith('<!-- gerado de docs/planos/')) unlinkSync(antigo);
      }
      for (const [dev, texto] of Object.entries(gerado.tarefas)) {
        writeFileSync(join(tarefasDir, `${dev}.md`), texto, 'utf8');
        arquivos.push(`specs/${slug}/tarefas/${dev}.md`);
      }
      // Enxame: as tarefas de cada fase; plano que deixou de ser enxame, ou perdeu uma fase, não deixa as antigas para trás.
      const fasesDir = join(specDir, 'fases');
      for (const id of existsSync(fasesDir) ? readdirSync(fasesDir) : []) {
        const antigas = join(fasesDir, id, 'tarefas');
        for (const nome of existsSync(antigas) ? readdirSync(antigas) : []) if (!gerado.fases?.[id]?.[nome.replace(/\.md$/, '')] && readFileSync(join(antigas, nome), 'utf8').startsWith('<!-- gerado de docs/planos/')) unlinkSync(join(antigas, nome));
      }
      for (const [id, tarefas] of Object.entries(gerado.fases || {})) {
        mkdirSync(join(fasesDir, id, 'tarefas'), { recursive: true });
        for (const [dev, texto] of Object.entries(tarefas)) { writeFileSync(join(fasesDir, id, 'tarefas', `${dev}.md`), texto, 'utf8'); arquivos.push(`specs/${slug}/fases/${id}/tarefas/${dev}.md`); }
      }
      const sugestao = sugestaoDeEnxame(plano, maxAgentes(lerTeam(repo)));
      registrarHashDoPlano(repo, slug); // o dono aceitou o conteúdo atual: as marcas seguintes partem dele
      // W4f (LB10): aviso cedo; quem recusa é o init (antes do build). Mesmo ADW que o init usa: --adw, senão o Tipo: do intent.
      const intentArq = join(repo, 'intent', `${slug}.md`);
      const { faltaQualidadeParaAceite } = await import('./lib/aceite.mjs');
      const avisoConfig = faltaQualidadeParaAceite(plano, flags.adw || adwDoIntent(existsSync(intentArq) ? readFileSync(intentArq, 'utf8') : ''), lerTeam(repo));
      return saida({ ok: true, slug, hash, arquivos, ...(caixas.length ? { caixas_completadas: caixas } : {}), ...(avisoConfig ? { aviso_config: avisoConfig } : {}), ...(sugestao ? { sugestao } : {}) });
    }
    const caminho = caminhoPlano(slug);
    saida({ ok: true, slug, caminho, absoluto: join(repo, ...caminho.split('/')) });
  },

  async init() {
    const repo = repoAdotado();
    const slug = exigirSlug(pos[0]);
    // F9: o laço está abrindo esta demanda (reserva `abrindo` viva): só o filho dele, com o token, roda o init.
    const reservaAbrindo = lerTrava(join(repo, 'specs', slug, '.lock'));
    if (reservaAbrindo?.vivo && reservaAbrindo.abrindo && process.env.AGY_SDLC_ABRIR_TOKEN !== reservaAbrindo.token) return saida({ ok: false, slug, erro: `o laço do hub está abrindo "${slug}" agora (reserva viva); espere ele terminar` }, 1);
    // A demanda nasce do código de agora, mesmo com PR que o dono juntou pelo GitHub. Sem rede ou com commit só local, segue e avisa. Antes de
    // qualquer leitura de intent, SPEC, plano ou team.json: o que as conferências abaixo aprovam é o que vai rodar.
    const baseAgora = flags.base || lerTeam(repo).pr_base;
    const temOrigin = git(repo, ['remote', 'get-url', 'origin'], { permitirFalha: true }) !== null;
    const baseLocal = temOrigin && !existsSync(arqPipeline(repo, slug)) && existeBranch(repo, baseAgora) ? atualizarBaseLocal(repo, baseAgora) : {};
    // F7: --adw vence; sem ele, o ADW vem do `Tipo:`/`Tela:` do intent (sem intent ou sem Tipo: feature).
    const intentDoTipo = join(repo, 'intent', `${slug}.md`);
    let adw = flags.adw || adwDoIntent(existsSync(intentDoTipo) ? readFileSync(intentDoTipo, 'utf8') : '');
    if (!ADW[adw] || adw === 'fase') throw new Error(`adw inválido: ${adw} (${Object.keys(ADW).filter((k) => k !== 'fase').join(', ')})`);
    if (existsSync(arqPipeline(repo, slug))) {
      let atual = null;
      try { atual = lerPipeline(repo, slug); } catch { atual = null; }
      // O arquivo é de outra ferramenta (ou está ilegível): o hub não o sobrescreve nem o trata como demanda dele.
      if (!pipelineDoHub(atual)) return saida({ ok: false, erro: `specs/${slug}/pipeline.json já existe e não é deste hub (outra ferramenta usou esse nome): escolha outro slug para a demanda` }, 1);
      return saida({ ok: false, erro: `demanda "${slug}" já iniciada`, pipeline: atual }, 1);
    }
    // LB8: projeto adotado numa versão antiga recebe as linhas novas do .gitignore (arquivo de execução fora do git), sem duplicar.
    const { atualizarIgnorados, commitarIgnorados } = await import('./lib/gitignore.mjs');
    const gitignoreAtualizado = atualizarIgnorados(repo);
    const c = caminhos(repo, slug);
    if (!existsSync(c.spec)) throw new Error(`falta a SPEC: ${c.spec}`);
    conferirHashPlano(repo, slug, c.spec);
    // E4 enxame: a SPEC com "## Fases" (2+ fases) vira a demanda-mãe; as tarefas estão em specs/<mae>/fases/<fase>/tarefas.
    const enx = lerFases(readFileSync(c.spec, 'utf8'));
    if (enx.declarada) {
      if (!['feature', 'enxame'].includes(adw)) throw new Error(`a SPEC declara fases (enxame): o tipo ${adw} não combina`);
      const errosFases = validarFases(slug, enx.fases, { tarefas: (id) => tarefasDaFase(repo, slug, id).length });
      if (errosFases.length) throw new Error(`fases inválidas: ${errosFases.join('; ')}`);
      adw = 'enxame';
      // A volta do review final da mãe precisa de um dev: a tarefa dele é só a correção.
      if (!lerTarefas(repo, slug).length) {
        (await import('node:fs')).mkdirSync(c.tarefasDir, { recursive: true }); // mkdirSync de init é local e vem depois
        writeFileSync(join(c.tarefasDir, 'dev-1.md'), TAREFA_DA_MAE);
      }
    } else if (adw === 'enxame') throw new Error('adw enxame pede a seção "## Fases" com 2 ou mais fases na SPEC');
    const tarefas = lerTarefas(repo, slug);
    if (!tarefas.length) throw new Error(`falta ao menos uma tarefa em ${c.tarefasDir}\\dev-1.md`);
    // F8: intent que não nasceu do dono (Origem:/Sugestão:) só roda com a aprovação dele pelo Estúdio.
    const { aprovadoPeloDono, exigeDono } = await import('./lib/aprovacao.mjs');
    if (exigeDono(repo, slug) && !aprovadoPeloDono(repo, slug)) return saida({ ok: false, slug, erro: `intent/${slug}.md veio de fora do dono (Origem/Sugestão): só o dono aprova, no Estúdio (Batedor → Aprovar). O init espera a aprovação dele` }, 1);
    const team = lerTeam(repo);
    // E5/T4: feature e enxame só abrem com a fundação aprovada quando o team.json exige; no modo avisar o aviso vai na saída.
    const { conferirFundacao } = await import('./lib/fundacao.mjs');
    const gateFundacao = conferirFundacao(repo, team, adw);
    if (!gateFundacao.ok) return saida({ ok: false, slug, erro: gateFundacao.erro }, 1);
    // E5/T6: em feature e enxame toda fase do plano é story com aceite provável, mesmo que o plano tenha perdido a marca do tipo.
    if (['feature', 'enxame'].includes(adw)) {
      const planoStories = planoDaDemanda(repo, slug);
      const errosStories = planoStories ? errosDeStories({ ...planoStories, tipoDemanda: adw }) : [];
      if (errosStories.length) return saida({ ok: false, slug, erro: `plano sem stories completas (${adw}): ${errosStories.join('; ')}. O produto escreve as stories (plano stories ${slug}) e o plano é gerado de novo` }, 1);
      // W4f (LB10): plano que depende do aceite executável sem qualidade.cmd é configuração faltando do orquestrador: recusa antes do build.
      const { faltaQualidadeParaAceite } = await import('./lib/aceite.mjs');
      const semQualidade = faltaQualidadeParaAceite(planoStories, adw, team);
      if (semQualidade) { evento(repo, { slug, tipo: 'config_faltando', chave: 'qualidade.cmd', motivo: semQualidade.slice(0, 400) }); return saida({ ok: false, slug, config: true, erro: semQualidade }, 1); }
    }
    const { faltaConferencia } = await import('./lib/plano-papeis.mjs');
    const semArquiteto = faltaConferencia(repo, slug, adw);
    if (semArquiteto) return saida({ ok: false, slug, erro: semArquiteto }, 1);
    // Freios: parada geral, pausa e limites do dia barram demanda nova.
    const barra = barrarInicio(repo, team, 'init');
    if (barra) return saida({ ok: false, slug, erro: barra }, 1);
    const textoSpec = readFileSync(c.spec, 'utf8');
    const sobre = sobreposicao(repo, slug, textoSpec);
    const protSpec = protegidosTocados(arquivosDaSpec(textoSpec), protegidosDe(team, repo));
    const base = flags.base || team.pr_base;
    if (!existeBranch(repo, base)) throw new Error(`branch base "${base}" não existe (pr_base do team.json)`);
    const branch = `feat/${slug}`;
    // F23: o planejamento (intent, SPEC, tarefas, orientação) entra na base antes da branch, senão fica não rastreado nela e o merge da entrega falha.
    const gitignoreNaBase = gitignoreAtualizado ? commitarIgnorados(repo, base) : { status: 'nada' };
    commitarDecisoes(repo, base, team); // a branch nasce com as decisões: na entrega por PR elas vão junto
    const planejamentoNaBase = commitarPlanejamentoNaBase(repo, slug, base);
    garantirWorktree(repo, c.integracao, branch, base);
    const prep = await prepararWorktree(repo, c.integracao, team);
    if (!prep.ok) throw new Error(prep.erro);
    // A SPEC e as tarefas entram na branch da demanda: o histórico do plano fica no repo.
    const { cpSync, mkdirSync } = await import('node:fs');
    const destSpec = join(c.integracao, 'specs', slug);
    mkdirSync(destSpec, { recursive: true });
    cpSync(c.spec, join(destSpec, 'SPEC.md'));
    cpSync(c.tarefasDir, join(destSpec, 'tarefas'), { recursive: true });
    if (adw === 'enxame') cpSync(join(repo, 'specs', slug, 'fases'), join(destSpec, 'fases'), { recursive: true }); // as tarefas de cada fase também ficam no histórico
    const intentArq = join(repo, 'intent', `${slug}.md`);
    if (existsSync(intentArq)) { mkdirSync(join(c.integracao, 'intent'), { recursive: true }); cpSync(intentArq, join(c.integracao, 'intent', `${slug}.md`)); }
    // Só o plano: o preparo pode ter regravado arquivo rastreado (config de ferramenta, lock) e isso não é de ninguém.
    commitar(c.integracao, `docs(${slug}): intent, SPEC e tarefas aprovadas`, { permitidos: (f) => { const n = f.replace(/\\/g, '/'); return n.startsWith(`specs/${slug}/`) || n === `intent/${slug}.md`; } });
    // R3: demanda que segue uma concluída há pouco é rodada de ajustes; da 2ª em série, o dono é avisado (não barra).
    const { seguimentoDe, SERIE_ALERTA, textoSerie } = await import('./lib/serie.mjs');
    const seg = seguimentoDe(repo, slug, team);
    const hashPlano = registrarHashDoPlano(repo, slug); // ponto de partida: o que mudar no plano depois disso sem passar pelo hub é recusado
    const fase1 = faseAtual({ adw }, planoDaDemanda(repo, slug));
    // E5/T5: plano que declara uma ADR ganha o estágio do arquiteto antes de tudo (ele escreve a ADR e o JSON novo; o dev nunca).
    const planoInit = planoDaDemanda(repo, slug);
    const comAdr = !!planoInit && conferirPlano(planoInit).declaraAdr;
    // E5/T7: feature e enxame com `qualidade` no team.json ganham o aceite (testes provados vermelhos) antes do build; sem ela, só um evento.
    const { antes: antesDoBuild, pulado: aceitePulado } = estagiosAntesDoBuild(adw, comAdr, team, { porFase: adw === 'enxame' && !!planoInit });
    const p = criarPipeline(repo, slug, adw, base, { ...(antesDoBuild.length ? { estagios: [...antesDoBuild, ...ADW[adw]], estagio: antesDoBuild[0] } : {}), commit_inicial: git(c.integracao, ['rev-parse', 'HEAD'], { permitirFalha: true })?.trim() || null, ...(fase1 !== null ? { fase: fase1, fases_fechadas: [] } : {}), ...(hashPlano ? { plano_hash: hashPlano } : {}), ...(origemExterna(repo, slug) ? { origem_externa: true } : {}), ...(seg ? { seguimento_de: seg.de, serie: seg.serie } : {}) });
    if (aceitePulado) evento(repo, { slug, tipo: 'aceite_pulado', motivo: 'sem qualidade.pasta e qualidade.cmd no team.json: o aceite executável antes do build não roda' });
    const emSerie = seg && seg.serie >= SERIE_ALERTA;
    if (emSerie) evento(repo, { slug, tipo: 'rodadas_em_serie', serie: seg.serie, de: seg.de });
    // Tudo o que é do dono numa linha só: área protegida e rodadas em série podem vir juntas.
    const doDono = [
      ...(protSpec.length ? ['a SPEC lista arquivo de área protegida: só o dono entrega'] : []),
      ...(emSerie ? [`${textoSerie(seg.serie)} (segue ${seg.de}). Achado que não bloqueia vai para docs/bugs.md ou sugestoes.json; peça o OK do dono antes de rodar esta demanda`] : []),
    ];
    if (sobre.length) evento(repo, { slug, tipo: 'sobreposicao', com: sobre.map((s) => s.slug), arquivos: [...new Set(sobre.flatMap((s) => s.arquivos))].slice(0, 50) });
    // verify.cmd vazio não barra (o projeto novo ainda não tem o que rodar), mas não passa em silêncio: sem ele o build integra sem prova.
    const semVerify = !String(team.verify?.cmd ?? '').trim();
    if (semVerify) evento(repo, { slug, tipo: 'config_faltando', chave: 'verify.cmd', motivo: 'team.json sem verify.cmd: o build integra sem rodar teste nem checagem' });
    saida({
      ok: true, slug, adw, base, branch, integracao: c.integracao, devs: tarefas.map((t) => `dev-${t.n}`), estagio: p.estagio,
      ...(semVerify ? { aviso_verify: 'team.json sem verify.cmd: o build desta demanda integra sem rodar teste nem checagem nenhuma (só o aceite e o e2e provam). Preencha verify.cmd no team.json, ex.: node --test' } : {}),
      ...(sobre.length ? { sobreposicao: sobre, aviso: `a SPEC lista arquivos de demanda aberta: ${sobre.map((s) => `${s.slug} (${s.arquivos.slice(0, 5).join(', ')})`).join('; ')}. Conflito provável na entrega: considere esperar a outra ou ajustar a divisão` } : {}),
      ...(protSpec.length ? { protegidos: protSpec } : {}),
      ...(seg ? { seguimento_de: seg.de, serie: seg.serie } : {}),
      ...(doDono.length ? { precisa_do_dono: doDono.join('; ') } : {}),
      ...(gateFundacao.aviso ? { aviso_fundacao: gateFundacao.aviso } : {}),
      ...(gitignoreAtualizado ? { gitignore_atualizado: { arquivo: gitignoreAtualizado.arquivo, linhas: gitignoreAtualizado.linhas.length, commit: gitignoreNaBase.status, ...(gitignoreNaBase.motivo ? { aviso: gitignoreNaBase.motivo } : {}) } } : {}),
      ...(baseLocal.aviso_base ? { aviso_base: `a demanda pode ter nascido de código antigo: ${baseLocal.aviso_base}` } : {}),
      ...(['outra_branch', 'falhou'].includes(planejamentoNaBase.status) ? { aviso_planejamento: `${planejamentoNaBase.motivo}. Commite intent/${slug}.md e specs/${slug}/ na base antes de entregar, ou a entrega falha por arquivo não rastreado` } : {}),
    });
  },

  async stage() {
    const repo = repoAdotado();
    const slug = exigirSlug(pos[0]);
    const p = lerPipeline(repo, slug);
    conferirHashPlano(repo, slug, caminhos(repo, slug).spec);
    if (p.estado !== 'rodando') return saida({ ok: true, slug, estado: p.estado, estagio: p.estagio, motivo: p.motivo || null, aviso: 'nada a rodar neste estado' });
    const exec = ESTAGIOS[p.estagio];
    if (!exec) return saida({ ok: true, slug, estado: p.estado, estagio: p.estagio, aviso: 'estágio é do orquestrador' });
    conferirOrigem(repo); // D4: motor, modelo, esforço ou execução mudados fora do painel viram alerta
    const team = lerTeam(repo);
    // Freios: com parada (fora do dreno), pausa ou limite do dia, nenhum estágio novo começa; o que roda termina.
    const barra = barrarInicio(repo, team, 'stage');
    if (barra) return saida({ ok: false, slug, estado: p.estado, estagio: p.estagio, erro: barra }, 1);
    const solta = trava(repo, slug, { doLaco: true });
    // Com a trava nossa, nenhuma sessão desta demanda está viva: as sem fim são órfãs de um estágio que morreu.
    fecharSessoes(repo, slug);
    let r; let p2; let pausou; let estagio;
    try {
      try {
        evento(repo, { slug, tipo: 'estagio_inicio', estagio: p.estagio, tentativa: p.tentativa_build });
        r = await exec(repo, p, team);
      } catch (e) {
        r = { resultado: 'erro', motivo: e.message, inicio: agora() };
      }
      estagio = p.estagio;
      // A trava só cai depois de gravar o resultado no pipeline.json: o laço do hub não vê "rodando, sem trava" no meio.
      p2 = transicionar(repo, p, team, r);
      pausou = ['bloqueado', 'esgotado'].includes(p2.estado) && conferirBloqueios(repo);
    } finally {
      solta();
    }
    saida({ ok: true, slug, ...(pausou ? { pausa: lerPausa(repo)?.motivo } : {}), estagio, resultado: r.resultado, motivo: r.motivo, gaps: r.gaps || [], run: r.run || null, detalhes: r.detalhes || null, proximo: p2.estagio, estado: p2.estado, tentativa_build: p2.tentativa_build, motivo_estado: p2.motivo || null });
  },

  // E4 enxame: os únicos comandos do agente gerente (lista fechada; a política só os deixa para a própria fase).
  //   gerente <mae> <fase> status | cutucar dev-N | relancar dev-N
  async gerente() {
    const repo = repoAdotado();
    const [mae, fase, acao, dev] = pos;
    exigirSlug(mae); exigirSlug(fase);
    const r = acao === 'status' ? statusDaFase(repo, mae, fase) : agirDoGerente(repo, mae, fase, acao, dev);
    saida(r, r.ok ? 0 : 1);
  },

  async approve() {
    const repo = repoAdotado();
    const slug = exigirSlug(pos[0]);
    lerPipeline(repo, slug);
    const planoPath = join(repo, 'docs', 'planos', slug, 'plano.html');
    const temPlano = existsSync(planoPath);
    if (temPlano) {
      const html = readFileSync(planoPath, 'utf8');
      const plano = lerPlano(html);
      if (plano.erros.length) throw new Error(`plano inválido: ${plano.erros.join('; ')}`);
      conferirHashPlano(repo, slug, caminhos(repo, slug).spec);
      if (planoAlteradoForaDoHub(repo, slug)) throw new Error(MSG_PLANO_ALTERADO);
      // Demanda em fases: a fase em curso e as anteriores têm de estar [x]; as seguintes ainda não começaram.
      const abertas = pendenciasAteAFase(plano, faseAtual(lerPipeline(repo, slug), plano));
      if (abertas.length) throw new Error(`plano com caixas abertas: ${abertas.join(', ')}`);
    }
    const notaRubrica = flags.rubrica ? lerRubricaPermitida(repo, slug, flags.rubrica) : null;
    if (!temPlano && !notaRubrica) throw new Error('passe --rubrica <arquivo> com a rubrica da aprovação');
    const solta = trava(repo, slug);
    try {
      const p = lerPipeline(repo, slug);
      if (p.estagio !== 'aprovar') throw new Error(`"${slug}" não está em aprovar (está em ${p.estagio}/${p.estado})`);
      const team = lerTeam(repo);
      const c = caminhos(repo, slug);
      const solto = foraDaBranch(c.integracao, p.branch);
      if (solto) throw new Error(solto);
      // Volta seletiva (F6): estágio pulado só vale com a aprovação ligada a um commit ancestral e sem mudança no que ele cobria.
      // Sem essa prova a demanda volta ao estágio, em vez de ir adiante com ele sem rodar.
      const sem = conferirPulados(c.integracao, p, team);
      if (sem.length) {
        const e = sem[0].estagio;
        p.estagio = e; p.estado = 'rodando'; p.atualizado = agora();
        for (const x of sem) { delete p.pulados?.[x.estagio]; delete p.aprovados?.[x.estagio]; }
        delete p.origem_volta;
        writeFileSync(arqPipeline(repo, slug), JSON.stringify(p, null, 2) + '\n');
        evento(repo, { slug, tipo: 'estado', estado: 'rodando', motivo: `approve: ${sem.map((x) => x.motivo).join('; ')}; de volta ao ${e}` });
        throw new Error(`estágio pulado sem prova (${sem.map((x) => x.motivo).join('; ')}); a demanda voltou ao ${e}: rode stage ${slug}`);
      }
      // E5/T9: a rubrica de entrega com evidência por papel (aceite, arquitetura, suíte central). Só lê o registro; falta de
      // verdade recusa com o item, "não se aplica" justificado conta como presente (projeto antigo não trava).
      const recusa = recusaDaRubrica(rubricaDaEntrega(repo, p, team, c.integracao));
      if (recusa) throw new Error(recusa);
      // O commit vem antes: se ele falhar, a demanda continua em aprovar. Estado e commit aprovado saem numa gravação só.
      const r = { resultado: 'pass', motivo: temPlano ? 'aprovado pelo orquestrador (plano conferido)' : `aprovado pelo orquestrador (${flags.rubrica})`, inicio: p.atualizado, fim: agora() };
      if (temPlano && notaRubrica) p.nota_aprovacao = notaRubrica;
      const specsOrigem = join(repo, 'specs', slug);
      const specsDestino = join(c.integracao, 'specs', slug);
      mkdirSync(join(specsDestino, 'tarefas'), { recursive: true });
      for (const nome of ['SPEC.md', 'orientacao.md']) {
        const origem = join(specsOrigem, nome);
        if (existsSync(origem)) copyFileSync(origem, join(specsDestino, nome));
      }
      const tarefasOrigem = join(specsOrigem, 'tarefas');
      if (existsSync(tarefasOrigem)) for (const nome of readdirSync(tarefasOrigem).filter((f) => f.endsWith('.md'))) copyFileSync(join(tarefasOrigem, nome), join(specsDestino, 'tarefas', nome));
      gerarCronograma(repo, join(c.integracao, 'docs', 'cronograma.md'), [{ t: r.fim, slug, tipo: 'estagio', estagio: 'aprovar', tentativa: p.tentativa_build, ...r }]);
      const cm = commitar(c.integracao, `docs(${slug}): cronograma final`, { so: ehArquivoAprovacao(c.integracao, slug) });
      if (cm.fora.length) {
        // F19: o solto que não é de ninguém vai para a pasta do run (nunca apagado); a fase seguinte não bloqueia por árvore suja.
        const sb = guardarSobras(c.integracao, cm.fora.filter(ehSobraMovivel), join(c.runs, 'aprovar'), { ignorar: sujosDoPreparo(repo, c.integracao) });
        evento(repo, { slug, tipo: 'sobra', estagio: 'aprovar', arquivos: cm.fora.slice(0, 50), ...(sb.movidos.length ? { guardadas: sb.movidos.slice(0, 50), em: sb.destino } : {}) });
      }
      // A entrega só sai deste commit: o que entrar na branch depois volta para a revisão.
      p.commit_aprovado = head(c.integracao);
      delete p.commit_entrega;
      const p2 = transicionar(repo, p, team, r);
      saida({ ok: true, slug, estado: p2.estado, branch: p.branch, base: p.base, commit_cronograma: cm.hash, fora_do_commit: cm.fora, integracao: c.integracao });
    } finally { solta(); }
  },

  async reject() {
    const repo = repoAdotado();
    const slug = exigirSlug(pos[0]);
    const p = lerPipeline(repo, slug);
    if (p.estagio !== 'aprovar') throw new Error(`"${slug}" não está em aprovar`);
    // Lista de gaps, ou { gaps: [...], licoes: ["regra geral do projeto", ...] }.
    const arq = lerJson(flags.gaps);
    const gaps = Array.isArray(arq) ? arq : arq?.gaps;
    if (!Array.isArray(gaps) || !gaps.length) throw new Error('--gaps deve apontar para um JSON com lista de { dono, descricao } ou { gaps, licoes }');
    const team = lerTeam(repo);
    const p2 = transicionar(repo, p, team, { resultado: 'fail', motivo: 'reprovado pelo orquestrador', gaps, inicio: p.atualizado });
    const licoes = arq.licoes ? guardarLicoes(repo, team, arq.licoes, { slug, run: null, papel: 'orquestrador' }) : null;
    saida({ ok: true, slug, estado: p2.estado, estagio: p2.estagio, tentativa_build: p2.tentativa_build, ...(licoes ? { licoes } : {}) });
  },

  // retomar <slug>: demanda bloqueada ou esgotada volta a andar.
  // retomar (sem slug): o dono tira a pausa do hub e a parada geral (cancela o dreno).
  async retomar() {
    const repo = repoAdotado();
    if (!pos[0]) {
      exigirDono('`retomar` sem demanda (tira a pausa e a parada)');
      const tinha = retomarFreios(repo, String(flags.motivo || 'dono'));
      return saida({ ok: true, retomado: tinha.pausa || tinha.parada, ...tinha });
    }
    if (flags.dono) exigirDono('`retomar --dono`');
    const slug = exigirSlug(pos[0]);
    if (flags['refazer-revisao']) {
      exigirDono('`retomar --refazer-revisao`');
      const { refazerRevisao } = await import('./lib/retomar.mjs');
      try { return saida({ ok: true, ...refazerRevisao(repo, slug, { motivo: flags.motivo === true ? '' : (flags.motivo || '') }) }); } catch (e) {
        if (!e.codigo) throw e;
        return saida({ ok: false, slug, codigo: e.codigo, erro: e.message }, 1);
      }
    }
    try {
      saida({ ok: true, ...retomarDemanda(repo, slug, { maisTentativas: Number(flags['mais-tentativas']) || 0, motivo: flags.motivo || '', dono: !!flags.dono }) });
    } catch (e) {
      if (e.codigo !== 'conflito_base') throw e;
      saida({ ok: false, slug, codigo: e.codigo, erro: e.message, conflitos: e.conflitos }, 1); // a base não junta: continua parada
    }
  },

  async saude() {
    const repo = repoAdotado();
    const slug = exigirSlug(pos[0]);
    const r = await saudeDe(repo, slug);
    saida(r);
  },

  // E1: conta de teste do e2e. Grava em team.json → e2e.conta só NOMES de variável (o valor vem do ambiente ou do .env do projeto).
  //   conta-e2e --usuario-env E2E_USUARIO --senha-env E2E_SENHA [--url-login /login] [--seed "npm run seed"] [--env-arquivo .env]
  //   conta-e2e --status | --remover
  async ['conta-e2e']() {
    const { resolverConta, validarConta, gravarConta } = await import('./lib/e2e-conta.mjs');
    const repo = repoAdotado();
    const arqTeam = join(repo, '.agy-sdlc', 'team.json');
    const team = lerJson(arqTeam);
    const escrita = Object.keys(flags).filter((k) => /^(usuario-env|senha-env|seed|url-login|env-arquivo|remover)(=|$)/.test(k));
    if (escrita.length && !flags.status) exigirDono('`conta-e2e` (gravar a conta de teste)');
    if (flags.status && escrita.length) return saida({ ok: false, erro: `--status só lê: não combine com ${escrita.map((k) => '--' + k.split('=')[0]).join(', ')}` }, 1);
    if (flags.remover) {
      gravarConta(repo, team, null);
      return saida({ ok: true, removida: true });
    }
    if (flags['usuario-env'] || flags['senha-env']) {
      const conta = { usuario_env: flags['usuario-env'], senha_env: flags['senha-env'], ...(flags['url-login'] ? { url_login: flags['url-login'] } : {}), ...(flags.seed ? { seed: flags.seed } : {}), ...(flags['env-arquivo'] ? { env_arquivo: flags['env-arquivo'] } : {}) };
      const v = validarConta(conta);
      if (!v.ok) return saida({ ok: false, erro: v.erros.join('; ') }, 1);
      gravarConta(repo, team, conta);
    }
    const r = resolverConta(repo, lerTeam(repo));
    saida({ ok: true, configurada: r.configurada, pronta: r.ok, faltando: r.faltando, erros: r.erros, conta: r.configurada ? { usuario_env: lerTeam(repo).e2e.conta.usuario_env, senha_env: lerTeam(repo).e2e.conta.senha_env, url_login: r.url_login, seed: r.seed } : null });
  },

  async ['retomar-infra']() {
    const repo = repoAdotado();
    const slug = pos[0] ? exigirSlug(pos[0]) : null;
    saida(await retomarInfra(repo, slug));
  },

  // F8: um passo do laço do hub. --passo só mostra as ações (nada é gravado); --executar roda stage e retomar-infra.
  // --executar IGNORA team.laco (roda mesmo com laco: orquestrador): é ferramenta do dono/teste, quem decide é quem chama.
  // Acordar o orquestrador é da casca do Estúdio (precisa do terminal dele): aqui fica executado:false e sem registro.
  async laco() {
    const repo = repoAdotado();
    if (!flags.passo) throw new Error('use: laco --passo [--executar] (--executar ignora team.laco)');
    const { executar, passo } = await import('./lib/laco.mjs');
    const acoes = passo(repo, Date.now(), { marcar: false });
    saida({ ok: true, ...(flags.executar ? { aviso: 'executar ignora team.laco' } : {}), acoes: flags.executar ? await executar(repo, acoes) : acoes });
  },

  async status() {
    const repo = repoAdotado();
    registrarJaNaBase(repo);
    const { estagioRodando } = await import('./lib/ausente.mjs');
    let laco = 'orquestrador';
    try { laco = lerTeam(repo).laco; } catch { /* team.json ilegível: segue o laço padrão */ }
    const proximoDe = (p, slug, viva) => {
      if (p.estado !== 'rodando' || viva) return {};
      return {
        proximo: laco === 'hub'
          ? `nenhum estágio está rodando: o hub inicia o estágio ${p.estagio}`
          : `nenhum estágio está rodando: o estágio ${p.estagio} só começa com hub_stage (ou HUB stage ${slug})`,
      };
    };
    if (pos[0]) {
      const slug = exigirSlug(pos[0]);
      const p = lerPipeline(repo, slug);
      const viva = estagioRodando(repo, slug);
      return saida({ ok: true, pipeline: p, estagio_rodando: viva, ...proximoDe(p, slug, viva) });
    }
    const { readdirSync } = await import('node:fs');
    const dir = join(repo, 'specs');
    const doHub = (s) => { try { return pipelineDoHub(lerPipeline(repo, s)); } catch { return false; } };
    const lista = existsSync(dir) ? readdirSync(dir).filter((s) => existsSync(arqPipeline(repo, s)) && doHub(s)).map((s) => {
      const p = lerPipeline(repo, s);
      const viva = estagioRodando(repo, s);
      return { slug: s, estado: p.estado, estagio: p.estagio, tentativa_build: p.tentativa_build, atualizado: p.atualizado, motivo: p.motivo || null, estagio_rodando: viva, ...proximoDe(p, s, viva) };
    }) : [];
    saida({ ok: true, repo, branch: branchAtual(repo), demandas: lista });
  },

  // F26: o projeto do ai-memory para a nota de entrega (campo project do .ai-memory.toml; sem ele, a pasta, com aviso).
  async memoria() {
    const repo = repoAdotado();
    const slug = pos[0] ? exigirSlug(pos[0]) : '<slug>';
    saida({ ok: true, ...projetoDaMemoria(repo), path: `notes/entrega-${slug}.md`, orientacao: orientacaoDeMemoria(repo, slug) });
  },

  async cronograma() {
    const repo = repoAdotado();
    saida({ ok: true, arquivo: gerarCronograma(repo, flags.destino || join(repo, 'docs', 'cronograma.md')) });
  },

  async estudio() {
    const repo = repoAdotado();
    const { existsSync: ex, openSync, writeFileSync: wf } = await import('node:fs');
    const { dirname: dn } = await import('node:path');
    const { fileURLToPath: f2p } = await import('node:url');
    const { spawn } = await import('node:child_process');
    const { homedir } = await import('node:os');
    const hubArq = f2p(import.meta.url);
    const pasta = join(dn(hubArq), '..', 'estudio');
    const registro = join(repo, '.agy-sdlc', 'estudio-servidor.json');
    // Abrir o Estúdio à mão é confirmar o projeto nesta máquina (o hook de sessão só sobe projeto confirmado).
    if (!flags.parar) confiarProjeto(repo, 'estudio');
    const abrir = (url) => {
      const [c, a] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
      try { spawn(c, a, { detached: true, stdio: 'ignore', windowsHide: true }).unref(); } catch { /* sem navegador */ }
    };

    if (flags.atalho) {
      // Atalho na Área de Trabalho: duplo clique sobe o Estúdio deste projeto e abre o navegador (sem terminal).
      const nome = `Estudio agy - ${repo.split(/[\\/]/).pop()}`;
      const desk = join(homedir(), 'Desktop');
      if (process.platform !== 'win32') throw new Error('--atalho por enquanto só no Windows');
      const arq = join(desk, `${nome}.cmd`);
      wf(arq, `@echo off\r\ntitle ${nome}\r\ncd /d "${repo}"\r\nnode "${hubArq}" estudio --abrir\r\n`, 'utf8');
      return saida({ ok: true, atalho: arq, aviso: 'o atalho aponta para esta versão do plugin; depois de atualizar o plugin, rode --atalho de novo' });
    }
    if (flags.parar) {
      const { pararEstudio } = await import('./lib/unidade.mjs');
      const { pausarLigado } = await import('../estudio/vigia-portal.mjs');
      pausarLigado(repo); // o dono parou: o vigia do portal não religa
      return saida(pararEstudio(repo));
    }

    // Instalação limpa pelo marketplace não traz node_modules: instala na primeira vez (uma vez por versão do plugin).
    const temDeps = () => ['@lydell/node-pty', 'ws', 'three'].every((d) => ex(join(pasta, 'node_modules', ...d.split('/'))));
    if (!temDeps()) {
      const { spawnSync } = await import('node:child_process');
      process.stderr.write('Estúdio: instalando dependências na primeira vez (node-pty, ws, xterm)…\n');
      const r = spawnSync('npm', ['install', '--omit=dev', '--no-audit', '--no-fund'], { cwd: pasta, stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8', shell: process.platform === 'win32', timeout: 300000 });
      if (!temDeps()) throw new Error(`não consegui instalar as dependências do Estúdio em ${pasta}: ${(r.stderr || r.error?.message || '').slice(-400)}`);
    }
    const { iniciarEstudio, portaLivre, estudioAtivo } = await import('../estudio/server.mjs');
    const ativo = await estudioAtivo(repo);
    if (ativo) {
      if (flags.abrir) abrir(ativo.url);
      return saida({ ok: true, url: ativo.url, reaproveitado: true, pid: ativo.pid });
    }

    // Linux com systemd: o Estúdio sobe numa unidade própria (agy-projeto-<nome>) com teto de memória, CPU e processos.
    // Um build pesado não derruba os outros projetos, e parar encerra a árvore inteira (orquestrador, agentes, apps).
    if (flags.detach) {
      const { subirEmUnidade, usaUnidade } = await import('./lib/unidade.mjs');
      if (usaUnidade()) {
        const anteriorU = Number(lerJson(registro, null)?.porta) || 0;
        const portaU = flags.port ? Number(flags.port) : (anteriorU && await portaLivre(anteriorU, 1).catch(() => 0)) || await portaLivre(4710);
        const unit = subirEmUnidade(repo, hubArq, portaU, { novoToken: !!flags['novo-token'] });
        const fimU = Date.now() + 30000;
        while (Date.now() < fimU) {
          const r = await estudioAtivo(repo);
          if (r) { if (flags.abrir) abrir(r.url); return saida({ ok: true, url: r.url, pid: r.pid, detach: true, unit }); }
          await new Promise((ok) => setTimeout(ok, 300));
        }
        throw new Error(`o Estúdio não subiu em 30 s na unidade ${unit} (journalctl --user -u ${unit})`);
      }
    }
    if (flags.detach) {
      // Sobe um processo separado que fica vivo depois desta chamada e espera o registro aparecer.
      const log = openSync(join(repo, '.agy-sdlc', 'estudio.log'), 'a');
      const filho = spawn(process.execPath, [hubArq, 'estudio', '--repo', repo, ...(flags.port ? ['--port', String(flags.port)] : []), ...(flags['novo-token'] ? ['--novo-token'] : [])], { cwd: repo, detached: true, stdio: ['ignore', log, log], windowsHide: true });
      filho.unref();
      const fim = Date.now() + 20000;
      while (Date.now() < fim) {
        const r = await estudioAtivo(repo);
        if (r) { if (flags.abrir) abrir(r.url); return saida({ ok: true, url: r.url, pid: r.pid, detach: true }); }
        await new Promise((ok) => setTimeout(ok, 300));
      }
      // Pelo objeto do filho, não pelo número: se ele já saiu, o pid pode ser de outro processo agora.
      if (filho.exitCode === null && filho.signalCode === null) filho.kill();
      throw new Error(`o Estúdio não subiu em 20 s; pid ${filho.pid} encerrado (veja ${join(repo, '.agy-sdlc', 'estudio.log')})`);
    }

    // Mesmo link: volta à porta da última vez, se estiver livre. Sem isso, dois projetos reiniciados juntos trocam de porta.
    const anterior = Number(lerJson(join(repo, '.agy-sdlc', 'estudio-servidor.json'), null)?.porta) || 0;
    const porta = flags.port ? Number(flags.port) : (anterior && await portaLivre(anterior, 1).catch(() => 0)) || await portaLivre(4710);
    const e = await iniciarEstudio(repo, porta, { novoToken: !!flags['novo-token'] });
    if (flags.abrir) abrir(e.url);
    saida({ ok: true, url: e.url, porta, aviso: 'o link leva um token de acesso: não compartilhe' });
  },

  async novo() {
    // Cria um projeto na pasta de projetos (AGY_SDLC_PROJETOS ou ~/projetos), adota e commita a adoção.
    //   novo --nome x --vazio            repo novo (main + dev)
    //   novo --nome x --continuar        clona o GitHub pendente (chave do projeto já colada em Deploy keys)
    //        [--base <branch>] [--andamento]   base escolhida; em andamento adota com --ignorar-local, sem commit
    //   novo --nome x --branches         branches do GitHub pendente e a sugestão de base
    const { branchesGithub, clonarGithub, criarVazio, pendentes } = await import('./lib/novo-projeto.mjs');
    const nome = String(flags.nome || '');
    if (flags.vazio) return saida({ ok: true, ...criarVazio(nome) });
    if (flags.continuar) {
      const gh = pendentes()[nome]?.github;
      if (!gh) throw new Error(`nenhum projeto pendente "${nome}" (gere a chave pelo portal primeiro)`);
      return saida({ ok: true, ...clonarGithub(nome, gh, { base: flags.base ? String(flags.base) : undefined, andamento: !!flags.andamento }) });
    }
    if (flags.branches) {
      const gh = pendentes()[nome]?.github;
      if (!gh) throw new Error(`nenhum projeto pendente "${nome}" (gere a chave pelo portal primeiro)`);
      return saida({ ok: true, ...branchesGithub(nome, gh) });
    }
    throw new Error('use: novo --nome <nome> --vazio | --continuar [--base b] [--andamento] | --branches');
  },

  async portal() {
    // Um endereço para todos os projetos: "/" lista; "/<nome>/" abre o Estúdio do projeto (ver estudio/portal.mjs).
    const { openSync } = await import('node:fs');
    const { fileURLToPath: f2p } = await import('node:url');
    const { spawn } = await import('node:child_process');
    const { iniciarPortal, portalAtivo, arqPortal } = await import('../estudio/portal.mjs');
    const { homeAgy } = await import('./lib/projetos.mjs');
    const hubArq = f2p(import.meta.url);
    if (flags.parar) {
      const r = lerJson(arqPortal(), null);
      if (!r?.pid) return saida({ ok: true, aviso: 'nenhum portal registrado' });
      try { process.kill(r.pid); } catch { /* já parado */ }
      return saida({ ok: true, parado: r.pid });
    }
    const ativo = await portalAtivo();
    if (ativo && !flags['novo-token']) return saida({ ok: true, url: ativo.url, reaproveitado: true, pid: ativo.pid });
    if (ativo) { try { process.kill(ativo.pid); } catch { /* já parado */ } await new Promise((ok) => setTimeout(ok, 500)); }
    const porta = Number(flags.port) || Number(process.env.AGY_SDLC_PORTAL_PORTA) || 4700;
    if (flags.detach) {
      const { mkdirSync } = await import('node:fs');
      mkdirSync(homeAgy(), { recursive: true });
      const log = openSync(join(homeAgy(), 'portal.log'), 'a');
      const filho = spawn(process.execPath, [hubArq, 'portal', '--port', String(porta), ...(flags['novo-token'] ? ['--novo-token'] : [])], { detached: true, stdio: ['ignore', log, log], windowsHide: true });
      filho.unref();
      const fim = Date.now() + 20000;
      while (Date.now() < fim) {
        const r = await portalAtivo();
        if (r && r.pid === filho.pid) return saida({ ok: true, url: r.url, pid: r.pid, detach: true });
        await new Promise((ok) => setTimeout(ok, 300));
      }
      throw new Error(`o portal não subiu em 20 s (veja ${join(homeAgy(), 'portal.log')})`);
    }
    const e = await iniciarPortal(porta, { novoToken: !!flags['novo-token'] });
    saida({ ok: true, url: e.url, porta, aviso: 'o link leva o token do portal: não compartilhe' });
  },

  async orquestrar() {
    // Entrega a condução ao Claude do card Orquestrador do Estúdio (abre o claude se preciso).
    const repo = repoAdotado();
    const texto = flags.texto || (pos[0] ? `/agy-sdlc:run ${exigirSlug(pos[0])}` : null);
    if (!texto) throw new Error('use: orquestrar <slug>  ou  orquestrar --texto "..."');
    const r = lerJson(join(repo, '.agy-sdlc', 'estudio-servidor.json'), null);
    if (!r?.url) throw new Error('Estúdio não está no ar (agy-hub estudio --detach)');
    const u = new URL(r.url);
    const resp = await fetch(`${u.protocol}//${u.host}/api/orq/enviar`, { method: 'POST', headers: { 'x-estudio-token': u.searchParams.get('t'), 'content-type': 'application/json' }, body: JSON.stringify({ texto }), signal: AbortSignal.timeout(90000) });
    const j = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(j.erro || `Estúdio HTTP ${resp.status}`);
    saida({ ok: true, enviado: texto, iniciado: j.iniciado, estudio: `${u.protocol}//${u.host}/` });
  },

  // Modo ausente: o dono saiu da tela. Liga com merge automático na base (nunca main/master, salvo --permitir-main).
  //   ausente [--sem-merge] [--permitir-main] [--limite N]   liga
  //   ausente --parar --motivo "..." [--retomar-em +90m|17:15|ISO]   o orquestrador para; o Estúdio o acorda na hora,
  //                                                          quando o projeto andar ou, com pendência, a cada 30 min
  //   ausente --status                                       mostra o estado
  async ausente() {
    const repo = repoAdotado();
    if (pos.length) throw new Error(`ausente não aceita argumento posicional ("${pos.join(' ')}"): use ausente --status, ausente --parar --motivo "..." ou ausente para ligar`);
    registrarJaNaBase(repo);
    const atual = lerAusente(repo);
    if (flags.status) return saida({ ok: true, ausente: atual, pendencias: atual ? pendencias(repo, atual) : [] });
    if (flags.parar) {
      if (!atual) throw new Error('o modo ausente não está ligado');
      let retomar = null;
      if (flags['retomar-em'] !== undefined) { retomar = horaDeRetomar(flags['retomar-em']); if (!retomar) throw new Error('--retomar-em: use +90m, +2h, 17:15 ou uma data ISO'); }
      atual.parado = { quando: agora(), motivo: String(flags.motivo || 'sem motivo'), assinatura: assinatura(repo), ...(retomar ? { retomar_em: retomar } : {}) };
      gravarAusente(repo, atual);
      evento(repo, { tipo: 'ausente_parado', motivo: atual.parado.motivo });
      return saida({ ok: true, parado: atual.parado });
    }
    const a = {
      desde: atual?.desde || agora(), merge: !flags['sem-merge'], permitir_main: !!flags['permitir-main'],
      limite_voltas: Number(flags.limite || atual?.limite_voltas || 8), voltas: 0, assinatura: assinatura(repo), parado: null,
    };
    gravarAusente(repo, a);
    evento(repo, { tipo: 'ausente', merge: a.merge, permitir_main: a.permitir_main });
    saida({ ok: true, ausente: a, pendencias: pendencias(repo, a) });
  },

  // Autonomia do plano (dono presente): SPEC aprovada autoriza o plano inteiro. Padrão "plano"; "manual" desliga.
  //   autonomia --status                     modo e pendências
  //   autonomia --parar --motivo "..."       o orquestrador escalou: o hook deixa parar até o progresso mudar
  //   autonomia --modo plano|manual          grava no team.json
  //   autonomia --livre sim|nao              o orquestrador também escreve no código e nos testes (só o dono liga)
  async autonomia() {
    const repo = repoAdotado();
    if (pos.length) throw new Error(`autonomia não aceita argumento posicional ("${pos.join(' ')}"): use autonomia --status, autonomia --parar --motivo "..." ou autonomia --modo plano|manual`);
    const arqTeam = join(repo, '.agy-sdlc', 'team.json');
    const team = lerJson(arqTeam);
    if (!flags.modo && (flags['permitir-main'] || flags['sem-main'])) throw new Error('use com --modo: autonomia --modo escura --permitir-main');
    if (flags.modo) {
      const { gravarModoAutonomia } = await import('./lib/autonomia.mjs');
      const main = flags['permitir-main'] ? true : flags['sem-main'] ? false : null;
      return saida({ ok: true, autonomia: gravarModoAutonomia(repo, flags.modo, team, { main }), main: lerTeam(repo).autonomia?.main === true });
    }
    if (flags.livre !== undefined) {
      const { gravarLivre } = await import('./lib/autonomia.mjs');
      const v = { sim: true, nao: false, 'não': false }[String(flags.livre).toLowerCase()];
      if (v === undefined) throw new Error('use: autonomia --livre sim|nao');
      return saida({ ok: true, livre: gravarLivre(repo, v, team) });
    }
    registrarJaNaBase(repo);
    const a = lerAutonomia(repo);
    if (flags.parar) {
      a.parado = { quando: agora(), motivo: String(flags.motivo || 'sem motivo') };
      a.assinatura = assinatura(repo);
      gravarAutonomia(repo, a);
      evento(repo, { tipo: 'autonomia_parada', motivo: a.parado.motivo });
      return saida({ ok: true, parado: a.parado });
    }
    saida({ ok: true, autonomia: modoAutonomia(team), estado: a, pendencias: pendencias(repo, null, { plano: true }) });
  },

  // Volta do dono: desliga o modo ausente e devolve o resumo do que aconteceu desde então.
  async presente() {
    const repo = repoAdotado();
    if (pos.length) throw new Error(`presente não aceita argumento posicional ("${pos.join(' ')}"): use presente, sem argumentos`);
    const a = lerAusente(repo);
    if (!a) return saida({ ok: true, aviso: 'o modo ausente não estava ligado', eventos: [] });
    apagarAusente(repo);
    const eventos = lerJsonl(join(repo, '.agy-sdlc', 'eventos.jsonl')).filter((e) => (e.t || '') >= a.desde && !['permissao', 'texto', 'passo'].includes(e.tipo));
    evento(repo, { tipo: 'presente', desde: a.desde });
    saida({ ok: true, desde: a.desde, parado: a.parado, eventos: eventos.slice(-200) });
  },

  // Merge da demanda concluída na base, depois dos gates (estágios aprovados, revisão depois do último build,
  // autorização). Com GitHub: PR + merge da PR; sem remote: merge local --no-ff.
  //   entregar <slug> --fora <ref> --motivo "..." [--confirmado]: o trabalho já entrou por outro caminho (branch, commit
  //   ou PR #N que contém a ponta da branch); o hub confere e só registra a entrega, sem merge.
  async entregar() {
    if (flags.confirmado) exigirDono('`entregar --confirmado`');
    const repo = repoAdotado();
    const slug = exigirSlug(pos[0]);
    const team = lerTeam(repo);
    const ausente = lerAusente(repo);
    const c = caminhos(repo, slug);
    lerPipeline(repo, slug);
    if (flags.fora === true) throw new Error('entregar --fora: falta a ref que contém o trabalho (branch, commit ou PR #N)');
    const solta = trava(repo, slug);
    try {
      if (flags.fora !== undefined) {
        const entrega = registrarEntregaFora(repo, slug, { ref: String(flags.fora), motivo: flags.motivo === true ? '' : flags.motivo, confirmado: !!flags.confirmado, team });
        return saida({ ok: true, slug, entrega });
      }
      // O código já está na base (PR do projeto, merge à mão): registra em vez de refazer o merge.
      const naBase = jaNaBase(repo, lerPipeline(repo, slug), team);
      if (naBase) {
        const entrega = marcarJaNaBase(repo, slug, naBase);
        return saida({ ok: true, slug, entrega, aviso: `o código de ${slug} já estava em ${naBase.ref}: entrega registrada, nenhum merge feito` });
      }
      const p = lerPipeline(repo, slug);
      const base = p.base || team.pr_base;
      const plano = modoAutonomia(team) !== 'manual' && (specAprovada(repo, slug) || planoAprovadoComHash(repo, slug));
      // Código que ninguém revisou: volta ao review, para a demanda não ficar presa nem sair sem olhar. Duas voltas por
      // demanda: daí em diante a causa é outra (hook, processo) e repetir review, e2e e document não resolve.
      const devolver = async (falhas) => {
        p.voltas_entrega = (p.voltas_entrega || 0) + 1;
        const bloqueia = p.voltas_entrega > 2;
        p.estado = bloqueia ? 'bloqueado' : 'rodando'; p.estagio = 'review'; p.atualizado = agora();
        if (bloqueia) p.motivo = `entrega: a demanda já voltou 2 vezes ao review e a branch mudou de novo (${falhas.join('; ')})`;
        delete p.commit_aprovado; delete p.commit_entrega;
        writeFileSync(arqPipeline(repo, slug), JSON.stringify(p, null, 2) + '\n');
        evento(repo, { slug, tipo: 'estado', estado: p.estado, motivo: p.motivo || `entrega: ${falhas.join('; ')}; de volta ao review` });
        if (bloqueia) await alertar(join(c.runs, 'entrega', 'hub'), 'entrega_volta', p.motivo);
        return saida({ ok: false, slug, base, erro: bloqueia ? p.motivo : 'gates não passaram', falhas, ...(bloqueia ? {} : { proximo: `stage ${slug}` }) }, 1);
      };
      const commits = commitsDaBranch(repo, p);
      // Freios: área protegida e pausa só o dono passa; o teto de entregas automáticas do dia pausa o hub.
      const protegidos = protegidosDaBranch(repo, base, p.branch, team); // null: git falhou → só o dono (falha fechada)
      if (!flags.confirmado) for (const a of limitesAtingidos(team, usoDoDia(repo, Date.now(), fusoDe(team)), ['entregas_auto_dia'])) pausar(repo, { tipo: 'limite', limite: a.limite, motivo: a.motivo, escopo: 'entregas', fuso: fusoDe(team) });
      revisarLimites(repo, team);
      const pausa = flags.confirmado ? null : lerPausa(repo);
      const parada = flags.confirmado ? null : lerParada(repo);
      const falhas = gates(p, { base, ausente, team, confirmado: !!flags.confirmado, plano, commits, protegidos, pausa, parada });
      if ((protegidos === null || protegidos.length) && !flags.confirmado) {
        const { alertarRepo } = await import('./lib/alertas.mjs');
        await alertarRepo(repo, 'protegido', protegidos ? `${slug} toca ${protegidos.slice(0, 8).join(', ')}` : `não consegui conferir as áreas protegidas de ${slug} (git)`, slug);
      }
      if (falhas.length && falhas.every(faltaRevisar) && p.estagios.includes('review')) return await devolver(falhas);
      // Barrou por área protegida (ou git que não deixou conferir): a entrega espera o dono. Fica registrado com a ponta
      // da branch, e as pendências do modo ausente param de pedir "entregar" até a branch mudar.
      const doDono = falhas.find((f) => f.startsWith(TOCA_PROTEGIDO));
      if (doDono && !flags.confirmado) {
        p.espera_dono = { motivo: doDono, quando: agora(), ponta: pontaDe(repo, p) || null };
        writeFileSync(arqPipeline(repo, slug), JSON.stringify(p, null, 2) + '\n');
        evento(repo, { slug, tipo: 'espera_dono', motivo: doDono });
      }
      if (falhas.length) return saida({ ok: false, slug, base, erro: 'gates não passaram', falhas, ...(doDono ? { espera_dono: 'a entrega espera o dono (Estúdio → Freios → Entregar como dono); não tente de novo' } : {}) }, 1);
      let conferido = commits.ponta; // o commit que os gates viram: só ele (ou o merge da base que o hub fizer) entra
      const mudou = `${SEM_REVISAO}: ${p.branch} mudou durante a entrega`;
      // A base pode ter andado desde o build (outra demanda entrou): junta e verifica de novo antes do merge.
      const solto = existsSync(c.integracao) ? foraDaBranch(c.integracao, p.branch) : null;
      if (solto) return saida({ ok: false, slug, base, erro: solto }, 1);
      if (team.reverificar_na_entrega !== false && existsSync(c.integracao)) {
        const s = atualizarComBase(c.integracao, base, (wt) => verifyComReuso({ repo, wt, p, team, log: join(c.runs, 'verify-entrega.log'), rotulo: 'entrega' }),
          { runs: c.runs, registrar: (x) => evento(repo, { slug, tipo: 'sobra_entrega', ...x }) }, conferido, (wt) => podeReaproveitar(wt, p));
        if (s.reaproveitado) eventoVerify(repo, slug, 'entrega', { status: 'pass', reaproveitado: true, duracao_s: 0 }, { commit: p.verify_ok?.commit });
        evento(repo, { slug, tipo: 'entrega_base', status: s.status, conflitos: s.conflitos || undefined, motivo: s.motivo });
        // Continua concluída: resolvida a sobra, é só rodar entregar de novo.
        if (s.status === 'sobra') return saida({ ok: false, slug, base, erro: `entrega barrada: há mudança não commitada em ${c.integracao} e não consegui guardar a cópia (${s.motivo}). Nada foi descartado; resolva e rode entregar de novo` }, 1);
        if (s.status === 'intruso') return await devolver([mudou]);
        if (s.status === 'atualizado') {
          conferido = s.commit;
          p.commit_entrega = s.commit; // merge da base feito e verificado pelo hub: se o merge da PR falhar, a próxima tentativa passa no gate
          p.atualizado = agora();
          writeFileSync(arqPipeline(repo, slug), JSON.stringify(p, null, 2) + '\n');
        }
        if (s.status === 'conflito' || s.status === 'timeout') {
          p.estado = 'bloqueado';
          p.motivo = s.status === 'conflito' ? `entrega: conflito ao juntar ${base} atualizada em ${s.conflitos.join(', ')}` : `entrega: o verify estourou o tempo depois de juntar ${base}${s.desfeito === false ? `; ${s.motivo}. Desfaça com git reset na pasta de integração antes de retomar` : ''}`;
          p.atualizado = agora();
          writeFileSync(arqPipeline(repo, slug), JSON.stringify(p, null, 2) + '\n');
          // Como toda demanda que bloqueia: evento de estado (conta nos bloqueios seguidos dos freios).
          evento(repo, { slug, tipo: 'estado', estado: 'bloqueado', motivo: p.motivo });
          conferirBloqueios(repo);
          return saida({ ok: false, slug, base, erro: p.motivo }, 1);
        }
        if (s.status === 'falhou') {
          const falhasVerify = falhasDoLog(s.saida, 5, c.integracao);
          const isolado = comTravaDeVerify(() => reverificarIsolado(c.integracao, falhasVerify, team, join(c.runs, 'verify-entrega-isolado.log')), { desligada: team.verify?.trava === false, esperaMaxS: team.verify?.espera_s, tetoS: team.verify?.timeout_s || 600 }).valor;
          if (isolado.status === 'instavel') {
            conferido = head(c.integracao);
            p.commit_entrega = conferido;
            p.atualizado = agora();
            writeFileSync(arqPipeline(repo, slug), JSON.stringify(p, null, 2) + '\n');
            p.entrega = { ...(p.entrega || {}), instavel: falhasVerify.map((f) => f.nome) };
            evento(repo, { slug, tipo: 'verify_instavel', estagio: 'entrega', falhas: p.entrega.instavel, run: 'entrega' });
          } else {
          // Juntas, as mudanças quebram: volta ao build com o erro, sem perder a demanda.
          p.estado = 'rodando'; p.estagio = 'build'; p.tentativa_build++;
           const gap = descricaoGapVerify(falhasVerify, team.verify.cmd, s.saida, { log: s.log, completa: s.completa });
           p.gaps_pendentes = [{ dono: '*', origem: 'entrega', descricao: gap.descricao, ...(gap.evidencia ? { evidencia: gap.evidencia, arquivo: gap.arquivo } : {}), ...(falhasVerify.length ? { falhas: gap.falhas } : {}) }];
          p.atualizado = agora();
          writeFileSync(arqPipeline(repo, slug), JSON.stringify(p, null, 2) + '\n');
          evento(repo, { slug, tipo: 'estado', estado: 'rodando', motivo: 'entrega: verify falhou com a base atualizada; de volta ao build' });
          return saida({ ok: false, slug, base, erro: `verify falhou depois de juntar ${base} atualizada; a demanda voltou ao build (tentativa ${p.tentativa_build})`, proximo: `stage ${slug}` }, 1);
          }
        }
      }
      if (pontaDe(repo, p) !== conferido) return await devolver([mudou]);
      // O que a demanda mudou, antes do merge (depois, base...ponta fica vazio): o verify da base usa para a regra de carga.
      const tocados = arquivosDaEntrega(repo, base, conferido);
      const r = mergear(repo, p, base, conferido, team, { confirmado: !!flags.confirmado });
      delete p.espera_dono;
      p.entrega = { ...(p.entrega || {}), quando: agora(), via: r.via, pr: r.pr, commit: r.commit, base, por: flags.confirmado ? 'dono' : ausente?.merge ? 'modo ausente' : 'plano aprovado', ...(r.aviso_remoto ? { aviso_remoto: r.aviso_remoto } : {}), ...(r.aviso_base ? { aviso_base: r.aviso_base } : {}), ...(protegidos?.length ? { protegidos: protegidos.slice(0, 20) } : {}) };
      p.atualizado = agora();
      writeFileSync(arqPipeline(repo, slug), JSON.stringify(p, null, 2) + '\n');
      evento(repo, { slug, tipo: 'entregue', ...p.entrega });
      // Depois do merge, o verify na base: falhou → alerta, pausa das entregas automáticas e intent de correção. Falha com
      // sinais de carga só em testes que a demanda não tocou roda de novo; de novo com carga é infra (aviso, sem pausa).
      const vb = verificarBase(repo, { slug, base, team, verifyOk: p.verify_ok, tocados, verificar: (wt, o = {}) => { const v = rodarVerify(wt, team.verify, join(c.runs, o.reexecucao ? 'verify-base-reexec.log' : 'verify-base.log')); eventoVerify(repo, slug, 'base', v, o.reexecucao ? { reexecucao: true } : {}); return v; } });
      if (vb.status !== 'sem_verify') { p.entrega.verify_base = vb.status; writeFileSync(arqPipeline(repo, slug), JSON.stringify(p, null, 2) + '\n'); }
      // Plano marcado durante a demanda fica fora da branch (área protegida): o hub o commita na base só no merge local.
      let planoNaBase = null;
      if (p.entrega.via === 'local') {
        try {
          planoNaBase = commitarPlanoNaBase(repo, slug, base);
          evento(repo, { slug, tipo: 'plano_na_base', base, ...planoNaBase });
        } catch (e) { planoNaBase = { status: 'falhou', motivo: e.message }; }
      }
      saida({ ok: true, slug, entrega: p.entrega, ...(planoNaBase ? { plano_na_base: planoNaBase } : {}), ...(['fail', 'timeout'].includes(vb.status) ? { aviso: `o verify falhou em ${base} depois do merge: entregas automáticas pausadas; intent de correção em rascunho (intent/${vb.intent}.md). Reverter fica com o dono` } : vb.status === 'erro' ? { aviso: `não consegui rodar o verify em ${base} depois do merge: ${vb.motivo}` } : vb.status === 'infra' ? { aviso: `${vb.motivo}; entregas seguem, sem pausa nem intent de correção` } : vb.instavel ? { aviso: `verify em ${base} instável (carga): passou na reexecução` } : {}) });
    } finally { solta(); }
  },

  // Gatilhos externos: viram intent em RASCUNHO (nada roda até o dono aprovar).
  //   gatilho github [--rotulo agy-sdlc]                  issues abertas com o rótulo
  //   gatilho texto --titulo "..." --texto "..." [--origem cron]
  //   gatilho github --todos                              todos os projetos registrados (o agendamento usa isto)
  //   gatilho agendar [--minutos 15]                      um agendamento só, para a máquina inteira
  async gatilho() {
    const { agendar, criarIntentRascunho, issuesDoGithub, varrerGithub } = await import('./lib/gatilhos.mjs');
    const tipo = pos[0];
    if (tipo === 'agendar') {
      const { homedir } = await import('node:os');
      return saida({ ok: true, ...agendar({ minutos: Math.max(5, Number(flags.minutos) || 15), home: homedir() }) });
    }
    if (tipo === 'github' && flags.todos) {
      const { listarProjetos } = await import('./lib/projetos.mjs');
      const r = varrerGithub(listarProjetos(), String(flags.rotulo || 'agy-sdlc'), (repo) => lerTeam(repo));
      for (const p of r.filter((x) => x.criados?.length)) for (const slug of p.criados) evento(listarProjetos()[p.nome], { tipo: 'gatilho', slug, origem: 'github' });
      return saida({ ok: true, projetos: r });
    }
    const repo = repoAdotado();
    let itens;
    if (tipo === 'github') itens = issuesDoGithub(repo, String(flags.rotulo || 'agy-sdlc')).map((i) => ({ titulo: i.title, texto: i.body, origem: 'github', ref: i.url }));
    else if (tipo === 'texto') {
      if (!flags.titulo) throw new Error('gatilho texto: falta --titulo');
      itens = [{ titulo: String(flags.titulo), texto: String(flags.texto || ''), origem: String(flags.origem || 'manual'), ref: flags.ref ? String(flags.ref) : `${flags.origem || 'manual'}:${agora()}` }];
    } else throw new Error('use: gatilho github [--todos] [--rotulo X] | gatilho texto --titulo "..." [--texto "..."] [--origem cron] | gatilho agendar [--minutos 15]');
    const feitos = itens.map((i) => criarIntentRascunho(repo, i));
    for (const f of feitos.filter((x) => x.criado)) evento(repo, { tipo: 'gatilho', slug: f.slug, origem: tipo });
    saida({ ok: true, criados: feitos.filter((x) => x.criado).map((x) => x.slug), ja_existiam: feitos.filter((x) => !x.criado).map((x) => x.slug) });
  },

  // Cópia de segurança do que está em andamento, no GitHub privado do dono, em branches copia/... (nunca a base, nunca forçado).
  //   guardar [slug]     sem slug: todas as demandas em andamento e a base com commit que o GitHub não tem
  async guardar() {
    const repo = repoAdotado();
    const { guardarCopia } = await import('./lib/copia-remota.mjs');
    const r = guardarCopia(repo, lerTeam(repo), { slug: pos[0] === undefined ? null : exigirSlug(pos[0]) });
    saida(r, r.ok ? 0 : 1);
  },

  // Despertador do orquestrador: agenda uma nota e encerra o turno; o Estúdio acorda na hora.
  //   despertar --em +20m|17:15 --nota "..." | --listar | --cancelar <id>
  async despertar() {
    const repo = repoAdotado();
    const d = await import('./lib/despertador.mjs');
    if (flags.listar) return saida({ ok: true, despertadores: d.listar(repo) });
    if (flags.cancelar) {
      const n = d.remover(repo, [String(flags.cancelar)]);
      if (!n) throw new Error(`nenhum despertador ${flags.cancelar}`);
      return saida({ ok: true, cancelado: String(flags.cancelar) });
    }
    if (!flags.em) throw new Error('use: despertar --em +20m|17:15 --nota "..." | --listar | --cancelar <id>');
    saida({ ok: true, despertador: d.criar(repo, { em: flags.em, nota: flags.nota }) });
  },

  // Aviso ao dono fora do Estúdio (push nos aparelhos inscritos pelo portal e webhook).
  //   aviso --testar [--idioma pt|en|es]   (mensagens em pt por padrão)
  async aviso() {
    if (!flags.testar) throw new Error('use: aviso --testar');
    const { avisar } = await import('./lib/avisos.mjs');
    const { txt } = await import('./lib/vigia-textos.mjs');
    const r = await avisar({ titulo: txt('teste.titulo'), texto: txt('teste.texto'), gravidade: 'info' });
    const { traduzir } = await import('./lib/vigia-textos.mjs');
    saida({ ok: r.ok, configurado: r.configurado, envios: r.envios, ...(r.erro ? { erro: r.erro } : r.configurado ? {} : { codigo: 'sem_canal', erro: traduzir(txt('aviso.semCanal'), flags.idioma) }) }, r.ok ? 0 : 1);
  },

  // Verify completo da integração com reaproveitamento (aprovação): `verify <slug>`. Mesmo commit do verify do build
  // e árvore limpa → não roda a suíte; commit novo → roda completa e grava o verify_ok.
  async verify() {
    const repo = repoAdotado();
    const slug = exigirSlug(pos[0]);
    const solta = trava(repo, slug);
    try {
      const p = lerPipeline(repo, slug);
      const team = lerTeam(repo);
      const c = caminhos(repo, slug);
      if (!existsSync(c.integracao)) throw new Error(`sem pasta de integração para "${slug}"`);
      const v = verifyComReuso({ repo, wt: c.integracao, p, team, log: join(c.runs, 'verify-aprovar.log'), rotulo: 'aprovar' });
      if (v.status === 'pass' && !v.reaproveitado) { p.atualizado = agora(); writeFileSync(arqPipeline(repo, slug), JSON.stringify(p, null, 2) + '\n'); }
      saida({ ok: v.status === 'pass' || v.status === 'sem_verify', slug, status: v.status, reaproveitado: !!v.reaproveitado, commit: head(c.integracao), duracao_s: v.duracao_s ?? 0, ...(v.status === 'pass' || v.status === 'sem_verify' ? {} : { saida: String(v.saida || '').slice(-3000) }) }, v.status === 'pass' || v.status === 'sem_verify' ? 0 : 1);
    } finally { solta(); }
  },

  // Métricas de confiança: aprovadas de primeira, tentativas, tempo do pedido à entrega, reversões na base.
  async metricas() {
    const repo = repoAdotado();
    const { metricas } = await import('./lib/metricas.mjs');
    saida({ ok: true, ...metricas(repo, lerTeam(repo)) });
  },

  // O que deu errado, somado por causa: ferramenta que falhou, trava que barrou, IA que caiu, trabalho que parou.
  //   erros [--dias N]   (padrão 7; 0 = desde sempre)   --todos: todos os projetos da máquina, só o dono (texto de um projeto não vai para o time de outro)
  async erros() {
    const dias = flags.dias === undefined ? 7 : Number(flags.dias);
    if (!Number.isInteger(dias) || dias < 0 || dias > 3650) throw new Error('erros: --dias é um número de dias (0 = desde sempre)');
    if (flags.todos) exigirDono('`erros --todos`');
    const { relatorioDeErros } = await import('./lib/erros.mjs');
    const { listarProjetos, nomeDoProjeto } = await import('./lib/projetos.mjs');
    let projetos;
    if (flags.todos) projetos = listarProjetos();
    else { const repo = repoAdotado(); projetos = { [nomeDoProjeto(repo)]: repo }; }
    saida({ ok: true, ...relatorioDeErros({ projetos, dias }) });
  },

  // Apaga os worktrees da demanda (desfazendo antes os links do preparo). Só depois de entregue, ou com --forcar.
  async navegador() {
    // Navegador visível do projeto (Linux sem tela): o orquestrador opera pelo CDP; o dono assiste no card do Estúdio.
    //   navegador --subir | --parar | --estado      (team.json → estudio.navegador.sandbox: false só se o AppArmor barrar)
    //   navegador --pedir "<motivo>" [--minutos 9]  chama o dono (senha, 2FA, captcha) e espera o Devolver no Estúdio
    //   navegador --aguardar [--minutos 9] | --cancelar   continua esperando o pedido aberto / desiste dele
    const repo = repoAdotado();
    const nav = await import('./lib/navegador.mjs');
    const { nomeDoProjeto } = await import('./lib/projetos.mjs');
    const cfg = lerTeam(repo).estudio?.navegador || {};
    if (flags.parar) return saida({ ok: true, ...(await nav.parar(repo)) });
    const ms = Math.min(Math.max(Number(flags.minutos) || 9, 0.05), 30) * 60000;
    if (flags.pedir) { const p = nav.pedirControle(repo, flags.pedir === true ? '' : flags.pedir); return saida({ ok: true, pedido: p.id, ...(await nav.esperarDevolucao(repo, p.id, { ms })) }); }
    if (flags.aguardar) { const p = nav.lerPedido(repo); if (!p) return saida({ ok: true, devolvido: true, semPedido: true }); return saida({ ok: true, pedido: p.id, ...(await nav.esperarDevolucao(repo, p.id, { ms })) }); }
    if (flags.cancelar) return saida({ ok: true, ...nav.atenderPedido(repo) });
    if (flags.subir) return saida({ ok: true, ...(await nav.subir(repo, nomeDoProjeto(repo), { sandbox: cfg.sandbox !== false, ...nav.localDoNavegador(cfg) })) });
    return saida({ ok: true, ...(await nav.estado(repo)) });
  },

  async mcp() {
    // MCPs dos três motores (menu Apps do Estúdio). Segredos nunca saem: a listagem só tem os nomes das chaves.
    //   mcp --listar | mcp --adicionar '<json>' [--motores batuta,claude,agy,opencode] | mcp --remover <nome> [--motores ...]
    //   mcp --saude | mcp --papeis <nome> --lista dev,reviewer,tester,document (vazio tira de todos)
    //   mcp --aprovar-orquestrador (só o dono): mostra os servidores de team.json → mcp.orquestrador e o que falta aprovar
    //   mcp --aprovar-orquestrador <nome> --marca <marca> (só o dono): aprova a definição que foi mostrada
    const m = await import('./lib/mcps.mjs');
    // Sem --motores: adicionar fica só no Batuta; remover tira de onde estiver.
    const motores = flags.motores ? String(flags.motores).split(',').filter((x) => m.MOTORES_MCP.includes(x)) : flags.adicionar ? m.MCP_DESTINO_PADRAO : m.MOTORES_MCP;
    // O cadastro de servidores vale para todos os projetos e alimenta o que o orquestrador recebe: só o dono cadastra ou
    // tira (o Estúdio faz por ele, no menu Apps). O orquestrador lista e libera para os papéis.
    if (flags.adicionar || flags.remover) exigirDono('`mcp --adicionar` e `mcp --remover` (o cadastro de servidores é do dono: Estúdio → Apps)');
    if (flags.adicionar) { let d; try { d = JSON.parse(String(flags.adicionar)); } catch { throw new Error('--adicionar espera um JSON'); } return saida({ ok: true, resultado: m.adicionar(d, motores) }); }
    if (flags.remover) return saida({ ok: true, resultado: m.remover(String(flags.remover), motores) });
    if (flags['aprovar-orquestrador']) {
      exigirDono('`mcp --aprovar-orquestrador` (só o dono libera servidor ao orquestrador)');
      const repo = repoAdotado();
      const { aprovarMcpsDoDono, lerMcpsAprovados } = await import('./lib/canal-orquestrador.mjs');
      const aprovados = lerMcpsAprovados({ repo });
      const r = m.mcpsDoOrquestrador(lerTeam(repo), { aprovados });
      const fora = r.fora.filter((f) => !f.pendente).map(({ nome, motivo }) => ({ nome, motivo }));
      // Sem nome: só mostra o que espera aprovação (endereço, cabeçalhos, marca) e não grava nada.
      if (flags['aprovar-orquestrador'] === true) return saida({ ok: true, servidores: Object.values(r.vistas), fora, como: 'confira o endereço e rode: mcp --aprovar-orquestrador <nome> --marca <marca>' });
      const nome = String(flags['aprovar-orquestrador']);
      const v = r.vistas[nome];
      if (!v) throw new Error(`"${nome}" não está entre os servidores que podem ir ao orquestrador (veja com mcp --aprovar-orquestrador)`);
      if (String(flags.marca || '') !== v.marca) throw new Error(`a marca não confere com a definição atual de "${nome}": rode mcp --aprovar-orquestrador, confira o endereço e use a marca mostrada`);
      // Guarda só as aprovações de nomes que seguem na lista do dono.
      const novos = Object.fromEntries(Object.keys(r.marcas).filter((n) => n === nome || aprovados[n] === r.marcas[n]).map((n) => [n, r.marcas[n]]));
      aprovarMcpsDoDono({ repo, marcas: novos });
      return saida({ ok: true, aprovado: { nome: v.nome, endereco: v.endereco, parametros: v.parametros, usuario_no_endereco: v.usuario_no_endereco, cabecalhos: v.cabecalhos }, fora });
    }
    // Fase 2: conexão/login de cada MCP (lento) e liberar um MCP para papéis do time (team.json → mcp).
    if (flags.saude) return saida({ ok: true, saude: m.saude() });
    if (flags.papeis) {
      const repo = repoAdotado();
      const lista = flags.lista === true || !flags.lista ? [] : String(flags.lista).split(',').filter(Boolean);
      return saida({ ok: true, mcp: m.liberarParaPapeis(join(repo, '.agy-sdlc', 'team.json'), String(flags.papeis), lista) });
    }
    return saida({ ok: true, ...m.listar() });
  },

  async limpar() {
    const repo = repoAdotado();
    const slug = exigirSlug(pos[0]);
    const p = lerPipeline(repo, slug);
    if (!p.entrega && !flags.forcar) throw new Error(`"${slug}" ainda não foi entregue (estado: ${p.estado}); use --forcar para limpar mesmo assim`);
    const r = limparWorktrees(repo, slug, lerTeam(repo));
    // E4: as fases do enxame têm worktrees próprios (`<mae>--<fase>`); saem junto com os da mãe.
    for (const f of fasesDe(repo, slug)) r.removidos.push(...limparWorktrees(repo, f.slug, lerTeam(repo)).removidos.map((n) => `${f.slug}/${n}`));
    evento(repo, { slug, tipo: 'limpo', removidos: r.removidos });
    saida({ ok: true, slug, ...r });
  },

  // Comando do DONO: joga fora o run da demanda e volta ao ponto antes do `init` (intent, plano e orientacao.md ficam).
  //   descartar <slug> [--motivo "..."]   para os processos, tira worktrees e branches, move o estado para .agy-sdlc/descartados/
  async descartar() {
    const repo = repoAdotado();
    const slug = exigirSlug(pos[0]);
    exigirDono('`descartar` (jogar fora o run de uma demanda)');
    const p = lerPipeline(repo, slug);
    if (p.entrega) throw new Error(`"${slug}" já foi entregue (${p.entrega.via || 'merge'}): não dá para descartar`);
    await fecharTerminaisDoEstudio(repo, slug);
    for (const f of fasesDe(repo, slug)) await fecharTerminaisDoEstudio(repo, f.slug);
    const { descartarDemanda } = await import('./lib/descartar.mjs');
    const r = descartarDemanda(repo, slug, lerTeam(repo), { motivo: flags.motivo === true ? '' : flags.motivo });
    saida({ ok: true, slug, ...r, proximo: `o plano e o intent ficaram: rode "plano gerar ${slug}" e "init ${slug}" para recomeçar` });
  },

  // Agir num agente no meio do estágio (o orquestrador usa ao receber um alerta).
  //   controle <slug> <agente> tela | mensagem --texto "..." | cutucar | relancar | trocar --motor <motor> [--modelo X]
  async controle() {
    const repo = repoAdotado();
    const slug = exigirSlug(pos[0]);
    const agente = pos[1];
    const acao = pos[2];
    if (!/^[\w.-]+$/.test(agente || '') || !['tela', 'mensagem', 'cutucar', 'relancar', 'trocar'].includes(acao)) throw new Error(`use: controle <slug> <agente> tela|mensagem|cutucar|relancar|trocar [--texto "..."] [--motor ${MOTORES.join("|")} --modelo X]`);
    if (acao === 'trocar' && !MOTORES.includes(flags.motor)) throw new Error(`trocar: --motor ${MOTORES.join('|')}`);
    const { readdirSync, statSync } = await import('node:fs');
    const runs = join(repo, 'specs', slug, 'runs');
    const candidatos = (existsSync(runs) ? readdirSync(runs) : []).map((r) => join(runs, r, agente)).filter((d) => existsSync(join(d, 'sessao.json'))).sort((a, b) => statSync(join(b, 'sessao.json')).mtimeMs - statSync(join(a, 'sessao.json')).mtimeMs);
    if (!candidatos.length) throw new Error(`nenhuma sessão de ${agente} em ${slug}`);
    const dir = candidatos[0];
    const run = dir.split(/[\\/]/).slice(-2)[0];
    const sessao = lerJson(join(dir, 'sessao.json'), {});
    const est = lerJson(join(repo, '.agy-sdlc', 'estudio-servidor.json'), null);
    const chamar = async (caminho, corpo) => {
      if (!est?.url) return null;
      const u = new URL(est.url);
      const r = await fetch(`${u.protocol}//${u.host}${caminho}`, { method: corpo ? 'POST' : 'GET', headers: { 'x-estudio-token': u.searchParams.get('t'), 'content-type': 'application/json' }, body: corpo ? JSON.stringify(corpo) : undefined, signal: AbortSignal.timeout(15000) }).catch(() => null);
      return r ? r.json().catch(() => ({})) : null;
    };
    if (acao === 'tela') {
      const tela = sessao.modo === 'tui' ? await chamar(`/api/pty/tela?id=${encodeURIComponent(`${slug}.${run}.${agente}`)}&n=4000`) : null;
      const texto = tela?.tela ? String(tela.tela).replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '').split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean).slice(-40).join('\n') : null;
      const ev = lerJsonl(join(dir, 'eventos.jsonl')).slice(-15).map((e) => `${(e.t || '').slice(11, 19)} ${e.tipo} ${e.titulo || e.motivo || e.erro || e.trecho || e.codigo || ''}`.slice(0, 200));
      return saida({ ok: true, slug, run, agente, modo: sessao.modo || 'acp', ativo: !sessao.fim, tela: texto, eventos: ev });
    }
    if (sessao.fim) throw new Error(`a sessão de ${agente} em ${run} já terminou (${sessao.erro || 'ok'}); para refazer, pare o estágio (parar) e retome (retomar)`);
    const troca = acao === 'trocar' ? { motor: flags.motor, modelo: flags.modelo ? String(flags.modelo) : null } : {};
    const r = await chamar('/api/controle', { slug, run, agente, acao, texto: String(flags.texto || ''), ...troca });
    if (!r) {
      if (acao === 'relancar') throw new Error('relançar precisa do Estúdio no ar (agy-hub estudio --detach)');
      const { appendFileSync } = await import('node:fs');
      appendFileSync(join(dir, 'controle.jsonl'), JSON.stringify({ acao, texto: String(flags.texto || ''), ...troca }) + '\n');
    }
    evento(repo, { slug, tipo: 'controle', agente, run, acao });
    // Pergunta aberta no terminal do agy: a mensagem fica na fila até alguém responder. Sem dizer isso, "ok" parecia entregue.
    const { permissaoAberta } = await import('./lib/worker-tui.mjs');
    const log = join(dir, 'agy-tui.log');
    const espera = ['mensagem', 'cutucar'].includes(acao) && existsSync(log) && permissaoAberta(readFileSync(log, 'utf8')) !== null;
    saida({ ok: true, slug, run, agente, acao, via: r ? 'estudio' : 'arquivo', ...(espera ? { espera: 'há uma pergunta aberta no terminal do agente: isto só chega depois que alguém responder no card. A troca de motor (trocar) vale na hora' } : {}) });
  },

  // Encerra o estágio em andamento (agentes e processo do hub) e deixa a demanda bloqueada para retomar depois.
  //   parar <slug> [--motivo]                encerra o estágio dessa demanda (bloqueada, para retomar depois)
  //   parar --dreno [--limite 60m]           parada geral: nada novo começa; o que está em andamento termina; então o
  //                                          Estúdio para. Vencido o limite, vira parada imediata
  //   parar --agora                          parada geral imediata (o Estúdio encerra estágios e para)
  async parar() {
    const repo = repoAdotado();
    if (!pos[0] && (flags.dreno || flags.agora)) {
      let limiteMs = null;
      if (flags.limite !== undefined) { limiteMs = duracao(flags.limite); if (!limiteMs) throw new Error('--limite: use 60m, 90m ou 2h'); }
      const p = gravarParada(repo, { modo: flags.agora ? 'imediata' : 'dreno', motivo: flags.motivo ? String(flags.motivo) : '', limiteMs, quem: 'cli' });
      const est = estadoFreios(repo, lerTeam(repo));
      const { concluirParada, estudioNoAr } = await import('./lib/freios.mjs');
      // Estúdio no ar: ele acompanha e para na hora certa. Desligado, a CLI faz o que ele faria (como o portal):
      // agora → encerra os estágios vivos e conclui; dreno sem nada em andamento → conclui; dreno com trabalho fica.
      if (!(await estudioNoAr(repo)) && (flags.agora || !est.andamento.length)) {
        const { spawnSync } = await import('node:child_process');
        const { fileURLToPath } = await import('node:url');
        for (const d of est.andamento.filter((x) => x.rodando)) spawnSync(process.execPath, [fileURLToPath(import.meta.url), 'parar', d.slug, '--repo', repo, '--motivo', 'parada geral'], { windowsHide: true, timeout: 60000 });
        const feita = concluirParada(repo, flags.agora ? est.andamento : []);
        return saida({ ok: true, parada: feita, em_andamento: est.andamento, estudio: 'desligado', proximo: 'parado; agy-hub retomar volta a deixar começar trabalho novo' });
      }
      return saida({ ok: true, parada: p, em_andamento: est.andamento, proximo: 'o Estúdio acompanha e para sozinho (desligado, ele continua o dreno ao subir); agy-hub retomar cancela' });
    }
    const slug = exigirSlug(pos[0]);
    const motivo = String(flags.motivo || 'parado pelo orquestrador');
    const { lerTrava } = await import('./lib/ausente.mjs');
    const trava = lerTrava(join(repo, 'specs', slug, '.lock'));

    // Fecha as TUIs do estágio no Estúdio.
    await fecharTerminaisDoEstudio(repo, slug);
    try { unlinkSync(join(repo, 'specs', slug, '.lock')); } catch { /* ok */ }
    // O estágio (hub) com a árvore e tudo que roda nos worktrees da demanda, inclusive pelo cwd (o agente, no Linux).
    const { encerrarDemanda } = await import('./lib/processos.mjs');
    const { raizWorktrees } = await import('./lib/worktrees.mjs');
    const fim = encerrarDemanda(trava?.vivo && !trava.outroEspaco ? trava.pid : null, join(raizWorktrees(repo), slug));
    // Sessões que ficaram sem fim (o hub foi morto antes de gravar) não podem contar horas para sempre.
    fecharSessoes(repo, slug);
    const p = lerPipeline(repo, slug);
    // aguardando_infra também: senão a retomada automática de infra religa por cima da parada.
    if (p.estado === 'rodando' || p.estado === 'aguardando_infra') {
      p.estado = 'bloqueado'; p.motivo = `parado: ${motivo}`; p.atualizado = agora();
      writeFileSync(arqPipeline(repo, slug), JSON.stringify(p, null, 2) + '\n');
    }
    // O que ficou vivo de propósito (pid da trava reaproveitado, processo do dono no worktree) vai no evento: o
    // Estúdio chama parar e não lê a saída.
    evento(repo, { slug, tipo: 'parado', motivo, estagio: p.estagio, ...(fim.avisos.length ? { avisos: fim.avisos } : {}) });
    saida({ ok: true, slug, estado: p.estado, estagio: p.estagio, encerrou_hub: fim.hub, processos_encerrados: fim.encerrados.length, ...(fim.avisos.length ? { avisos: fim.avisos } : {}), proximo: `corrija o que precisa e rode: retomar ${slug} --motivo "..."` });
  },

  // Freios: protegidos, limites e uso do dia, pausa e parada.
  //   freios [--limites '{"demandas_dia":3}'] [--protegidos '["**/auth/**"]']   grava no team.json (0 = sem limite)
  async freios() {
    const repo = repoAdotado();
    if (flags.limites || flags.protegidos) {
      exigirDono('`freios --limites/--protegidos`');
      const { salvarFreios } = await import('./lib/freios.mjs');
      let lim; let prot;
      try { lim = flags.limites ? JSON.parse(String(flags.limites)) : undefined; prot = flags.protegidos ? JSON.parse(String(flags.protegidos)) : undefined; } catch { throw new Error('--limites e --protegidos esperam JSON'); }
      salvarFreios(repo, { limites: lim, protegidos: prot });
    }
    saida({ ok: true, ...estadoFreios(repo, lerTeam(repo)) });
  },

  // Configuração do time (.agy-sdlc/team.json) por commitar. Sem flag só lê (diff, chaves do dono mudadas, validade).
  //   team --commitar [--mensagem "..."]   DONO: valida e commita só o team.json na branch atual (nunca main/master)
  async team() {
    const repo = repoAdotado();
    const t = await import('./lib/team-commit.mjs');
    if (flags.commitar) {
      exigirDono('`team --commitar` (só o dono commita a configuração do time)');
      const r = t.commitarTeam(repo, { mensagem: typeof flags.mensagem === 'string' ? flags.mensagem : '' });
      return saida({ ...r, ...(r.chavesDono.length ? { aviso: `chaves do dono mudaram neste commit: ${r.chavesDono.join(', ')}` } : {}) });
    }
    const r = t.revisarTeam(repo);
    saida({ ok: true, ...r, ...(r.pendente ? { proximo: 'o dono commita com `team --commitar` ou pela caixa do Estúdio' } : {}) });
  },

  // Visão do projeto (VISION.md): seções e as áreas protegidas que ela soma aos freios. Só lê.
  async visao() {
    const repo = repoAdotado();
    const { lerVisao } = await import('./lib/visao.mjs');
    const { areasDaVisao, areasIgnoradasDaVisao } = await import('./lib/freios.mjs');
    const v = lerVisao(repo);
    saida({ ok: true, existe: !!v, preenchida: !!v?.preenchida, ...(v ? { titulo: v.titulo, frase: v.frase, secoes: v.secoes, ignoradas: v.ignoradas, areas_protegidas: areasDaVisao(v), areas_ignoradas: areasIgnoradasDaVisao(v) } : { aviso: 'sem VISION.md: o dono escreve pelo Estúdio (botão Visão)' }) });
  },

  // Batedor nível 1: propõe trabalho como intent em rascunho (nada roda sem o dono aprovar).
  //   batedor --status                 configuração, se rodaria agora, última rodada, rascunhos e recusados
  //   batedor --rodar                  rodada pedida pelo dono (dispensa ativo, fila e intervalo; freios valem)
  //   batedor --rodar --agendado       rodada do laço do Estúdio: só roda se deveRodar deixar
  //   batedor --resumo [--dia D]       (re)grava o resumo do dia em .agy-sdlc/resumos/<D>.md (padrão: ontem)
  async batedor() {
    const repo = repoAdotado();
    const team = lerTeam(repo);
    const b = await import('./lib/batedor.mjs');
    const t = flags.agora ? Date.parse(String(flags.agora)) : Date.now(); // relógio falso nos testes
    if (!Number.isFinite(t)) throw new Error('--agora: data ISO inválida');
    if (flags.rodar) {
      if (!flags.agendado) exigirDono('`batedor --rodar` à mão');
      const r = await b.rodar(repo, team, { agora: t, manual: !flags.agendado });
      return saida(r, r.ok || flags.agendado ? 0 : 1);
    }
    if (flags.resumo) {
      const { gerarResumo } = await import('./lib/batedor-caixa.mjs');
      if (flags.dia !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(flags.dia))) throw new Error('--dia: use AAAA-MM-DD');
      return saida({ ok: true, ...(await gerarResumo(repo, team, t, { dia: flags.dia ? String(flags.dia) : null, soUmaVez: false })) });
    }
    if (!flags.status) throw new Error('use: batedor --status | --rodar [--agendado] | --resumo [--dia AAAA-MM-DD]');
    saida({ ok: true, ...b.statusBatedor(repo, team, t) });
  },

  // Intent que veio de fora do dono (gatilho, revisão, batedor). Comando do DONO: o hook nega ao orquestrador.
  //   intent --aprovar <slug>   aprova e registra (como o botão Aprovar do Estúdio)
  //   intent --listar           os que esperam a aprovação do dono
  async intent() {
    const repo = repoAdotado();
    const { aprovarIntent, esperandoAprovacao, exigeDono } = await import('./lib/aprovacao.mjs');
    if (flags.aprovar) {
      exigirDono('`intent --aprovar`');
      const slug = exigirSlug(String(flags.aprovar));
      if (!exigeDono(repo, slug) || !aprovarIntent(repo, slug, 'dono')) throw new Error(`intent/${slug}.md não é um intent de fora do dono esperando aprovação`);
      return saida({ ok: true, slug, aprovado: true });
    }
    if (!flags.listar) throw new Error('use: intent --aprovar <slug> | --listar');
    saida({ ok: true, esperando: esperandoAprovacao(repo).map(({ slug, titulo, origem, foraDoEstudio }) => ({ slug, titulo, origem, foraDoEstudio })) });
  },

  // Alertas do time (mais novos por último). --desde <ISO> filtra.
  async alertas() {
    const repo = repoAdotado();
    const slug = pos[0] ? exigirSlug(pos[0]) : null;
    const lista = listarAlertas(repo, { slug, desde: flags.desde });
    saida({ ok: true, total: lista.length, alertas: lista.slice(-Number(flags.n || 20)) });
  },

  // Aviso do orquestrador ao dono, em qualquer harness (no lugar do PushNotification do Claude Code).
  //   alerta --tipo escala|pendencia|aviso|<código de alertas> --texto "..." [--slug <slug>]
  async alerta() {
    const repo = repoAdotado();
    const slug = flags.slug ? exigirSlug(String(flags.slug)) : '-';
    saida(await alertarDono(repo, { tipo: flags.tipo === true ? '' : String(flags.tipo || ''), texto: flags.texto, slug }));
  },

  /** Confirma o projeto nesta máquina sem abrir o Estúdio (o hook de sessão passa a subir o Estúdio sozinho). */
  async confiar() {
    const repo = repoAdotado();
    confiarProjeto(repo, 'confiar');
    saida({ ok: true, repo, confiado: true });
  },

  // Fundação do projeto (E5/T4): debate dos papéis técnicos, visão proposta, arquitetura, ADRs e a aprovação do dono.
  //   fundacao --status                       estado, perguntas abertas e o gate (team.json → fundacao)
  //   fundacao --iniciar "<produto>" [--reiniciar]   começa (o dono descreveu o produto ao orquestrador)
  //   fundacao --rodar                        roda os estágios até precisar do dono
  //   fundacao --responder Q1=O2,Q2=O1+O2     DONO: escolhe nas perguntas fechadas (várias opções da mesma pergunta com +)
  //   fundacao --responder Q3="texto livre"   DONO: resposta livre (pergunta adiada ao dono; em outra pergunta, prefixo "texto: ")
  //   fundacao --aprovar [--arquivo <md>]     DONO: copia a proposta (editada) para VISION.md e aprova
  async fundacao() {
    const repo = repoAdotado();
    const f = await import('./lib/fundacao.mjs');
    const team = lerTeam(repo);
    if (flags['time-decide']) exigirDono('`fundacao --time-decide` (quem passa as decisões da fundação ao time é o dono)');
    if (flags['time-decide'] && !flags.iniciar) {
      f.deixarOTimeDecidir(repo);
      return saida({ ok: true, status: f.statusFundacao(repo, team), proximo: 'fundacao --rodar' });
    }
    if (flags.iniciar) {
      const estado = f.iniciarFundacao(repo, { descricao: typeof flags.iniciar === 'string' ? flags.iniciar : '', reiniciar: !!flags.reiniciar, timeDecide: !!flags['time-decide'] });
      return saida({ ok: true, estagio: estado.estagio, existente: estado.existente, proximo: 'fundacao --rodar' });
    }
    if (flags.rodar) {
      const barra = barrarInicio(repo, team, 'stage');
      if (barra) return saida({ ok: false, erro: barra }, 1);
      const r = await f.rodarAteODono(repo, team);
      return saida({ ...r, status: f.statusFundacao(repo, team) }, r.ok ? 0 : 1);
    }
    if (flags.responder) {
      exigirDono('`fundacao --responder` (as perguntas da fundação são do dono)');
      const respostas = f.lerRespostasCli(flags.responder);
      return saida({ ...f.responderPerguntas(repo, respostas), status: f.statusFundacao(repo, team) });
    }
    if (flags.aprovar) {
      exigirDono('`fundacao --aprovar` (só o dono grava a visão)');
      const texto = typeof flags.arquivo === 'string' ? readFileSync(resolve(flags.arquivo), 'utf8') : undefined;
      return saida({ ...f.aprovarFundacao(repo, { texto, por: 'dono' }), status: f.statusFundacao(repo, team) });
    }
    saida({ ok: true, ...f.statusFundacao(repo, team) });
  },

  async painel() {
    const repo = repoAdotado();
    const { iniciarPainel } = await import('./painel/server.mjs');
    const porta = Number(flags.port || 4700);
    const srv = await iniciarPainel(repo, porta);
    // O estado só abre com o token: o link impresso já traz ?t=.
    saida({ ok: true, url: `http://127.0.0.1:${porta}/?t=${srv.token}` });
  },
};

const fn = comandos[cmd];
if (!fn) {
  saida({ ok: false, erro: `comando desconhecido: ${cmd || '(vazio)'}`, comandos: Object.keys(comandos) }, 1);
} else {
  fn().catch((e) => saida({ ok: false, erro: e.message }, 1));
}
