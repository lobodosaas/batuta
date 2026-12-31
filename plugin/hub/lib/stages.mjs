// Execução de cada estágio. Devolve { resultado: 'pass'|'fail'|'erro', motivo, gaps?, run, detalhes }.
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { rodarAgente } from './worker.mjs';
import { estudioDoProjeto, rodarAgenteTui } from './worker-tui.mjs';
import { HARNESS_TUI } from './harness-tui.mjs';
import { adiamentos, commitar, ehDocumento, foraDaBranch, garantirWorktree, git, head, integrar, recomecarDaIntegracao, sincronizar, voltarPara } from './git.mjs';
import { itensDaCorrecao, promptCorrecao, promptDev, promptDocument, promptLente, promptReproduzir, promptReviewer, promptTecnico, promptTester } from './prompts.mjs';
import { esquecer, guardar, lerSessoes, retomavel } from './sessoes.mjs';
import { pedidoDeResultado } from './canal.mjs';
import { agora, anexarJsonl, gravarJson, lerJson, lerJsonl } from './util.mjs';
import { gerarCronograma } from './cronograma.mjs';
import { prepararWorktree, prepararWorktreeSync, raizWorktrees, sujosDoPreparo } from './worktrees.mjs';
import { quedasDosAgentes } from './quedas.mjs';
import { ehArtefatoDeE2e } from './sobras.mjs';
const guardarArtefatosDeE2eLista = (wt) => naoRastreados(wt).filter(ehArtefatoDeE2e);
import { arquivosDasTarefas, criadosNaRaiz, ehSobraMovivel, guardarArtefatosDeE2e, guardarSobras, naoRastreados } from './sobras.mjs';
import { encerrarProcessosEm } from './processos.mjs';
import { lerOrientacao } from './orientacao.mjs';
import { donoDoGap, respostasDosPapeis, responderItens } from './dono-do-gap.mjs';
import { origensPermitidas } from './acp.mjs';
import { foraDoAlcanceDoAgy } from './mcps.mjs';
import { execucaoDe, familiaDaFalha, limparForaDoAr, loteDoPapel, marcarForaDoAr, modeloDe, motorDe, motorForaDoAr, motorReserva } from './motores.mjs';
import { alertar } from './alertas.mjs';
import { arqPipeline, evento, lerTeam, marcarTarefas } from './pipeline.mjs';
import { abrirTroca, avisarTroca, avisarVolta, esforcoAjustado } from './troca-motor.mjs';
import { arquivosDaSpec, cruzam, protegidosDaBranch } from './freios.mjs';
import { resultadoDeConfig } from './falha-config.mjs';
import { descricaoGapVerify, envSemEstudio, extrairFalhas, falhaDeCarga, falhasDoLog, falhouPorTimeout, reverificarIsolado } from './verify-falhas.mjs';
import { lerVisao } from './visao.mjs';
import { empacotarEvidencias } from './evidencias.mjs';
import { comandoDev, pularLentosPara, testesAfetados } from './afetados.mjs';
import { combinarVerifys, suiteDaStory } from './verify-story.mjs';
import { aplicarPassagem, marcarInicio, runsInterrompidos } from './passagem.mjs';
import { guardarLicoes, licoesDaDemanda } from './licoes.mjs';
import { consolidar, deveEnxamear, escolhaAutomatica, falhasDe, gapsDe, gravarSugestoes, itensDe, lentesDoEnxame, limparTexto, mascararGap, MAX_SUGESTOES, promoverCrashes, motorDaLente, motorDoReviewer, motoresDisponiveis, motoresDoBuild, motorUsado, tamanhoDoDiff } from './revisao.mjs';
import { anexarGaps, conferirRodada, deltaDe, gapGenerico, gravarRevisao, gravarRubrica, itemAberto, itemDoGap, lerRevisao, rubricaDe } from './rodadas.mjs';
import { reprovacoesSeguidas, refazerIntegracao } from './convergencia.mjs';
import { baseDoDiff } from './base-remota.mjs';
import { criterioDeAmbiente, sentinelaDoApp, sondarSaude } from './ambiente.mjs';
import { gapsDeFaseFutura, inicioDaFase } from './barreira-fase.mjs';
import { aparelhos, garantirAdb, pastasDeLeitura, projetoAndroid, textoDoCelular } from './celular.mjs';
import { aceitesDaFase, donosDaFase, donosDoArquivo, faseAtual, itensDaFase, planoDaDemanda, tarefaDaFase } from './fases.mjs';
import { gravarIdsPlano } from './resultado.mjs';
import { devolverReprovados, marcasDoBuild, marcasDoE2e, marcasDoReview, marcasDoVerify } from './plano.mjs';
import { comandoValido, contestaReproducao, devolverAReproducao, DICA_REPRODUCAO, marcarProva, provarCorrecao, provarReproducao, soDocs } from './reproducao.mjs';
import { objetoSemSegredos, removerArquivoDeSegredos, varrerSegredos } from './segredos.mjs';
import { comTravaDeVerify, comTravaDeVerifyAsync } from './verify-trava.mjs';
import { ehPedidoDeLogin, origensDoE2e, resolverConta } from './e2e-conta.mjs';
import { reservarPortaDoApp } from './porta-app.mjs';
import { execucoesDoTester, MOTIVO_SEM_EXECUCAO } from './evidencia-e2e.mjs';
import { ARQUIVO_ARQUITETURA, atribuirDonos, checarDiff, contextoDoArquiteto, eventoLeiPulada } from './arquitetura-lei.mjs';
import { conferirTdd, suiteDeAceite } from './tdd-build.mjs';
import { estagiosDoEnxame } from './enxame-estagios.mjs';
import { geradosDe } from './limite-papel.mjs';
import { comRascunho } from './rascunho.mjs';
import { gapsDaMae, lerFases, fasesDe } from './enxame.mjs';
import { barraDoAceite, contestaAceite, devolverAoAceite, estagiosDoAceite, qualidadeDoTeam } from './aceite.mjs';

export { reprovacoesSeguidas } from './convergencia.mjs';

export const caminhos = (repo, slug) => {
  const wtBase = join(raizWorktrees(repo), slug);
  return {
    spec: join(repo, 'specs', slug, 'SPEC.md'),
    tarefasDir: join(repo, 'specs', slug, 'tarefas'),
    orientacao: join(repo, 'specs', slug, 'orientacao.md'),
    runs: join(repo, 'specs', slug, 'runs'),
    wtBase,
    integracao: join(wtBase, 'integracao'),
    dev: (n) => join(wtBase, `dev-${n}`),
    branchDev: (n) => `feat/${slug}--dev-${n}`,
  };
};

export function lerTarefas(repo, slug) {
  const dir = caminhos(repo, slug).tarefasDir;
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => /^dev-\d+\.md$/.test(f)).map((f) => {
    const n = Number(f.match(/\d+/)[0]);
    const texto = readFileSync(join(dir, f), 'utf8');
    const resumo = (texto.split('\n').find((l) => l.trim()) || f).replace(/^#+\s*/, '').slice(0, 160);
    return { n, texto, resumo };
  }).sort((a, b) => a.n - b.n);
}

/** Ids dos A que o reviewer tem de responder neste run (resultado.mjs recusa o resultado a que faltar algum). Sem plano, nada. */
function gravarIdsDoPlano(runDir, criterios) {
  gravarIdsPlano(runDir, criterios.map((x) => x.id));
}

/** Plano da demanda (docs/planos/<slug>/plano.html) e a fase em curso; `fase` é null sem plano ou com plano de uma fase só. */
const planoEFase = (repo, p) => { const plano = planoDaDemanda(repo, p.slug); return { plano, fase: faseAtual(p, plano) }; };

/** Em demanda por fases o build roda só os devs que têm tarefa na fase; se nenhum casar, todos (plano e tarefas fora de sincronia). */
function tarefasDaFase(tarefas, plano, fase) {
  if (fase === null) return tarefas;
  const donos = donosDaFase(plano, fase);
  const daFase = tarefas.filter((t) => donos.has(`dev-${t.n}`));
  return daFase.length ? daFase : tarefas;
}

/**
 * Arquivos que a tarefa do dev dá a ele ("Arquivos seus (só estes): a, b (novo), pasta/, docs/**"): função que diz se um
 * caminho é dele. `null` quando a tarefa não traz a lista (sem restrição).
 */
export function permitidosDaTarefa(texto) {
  // Só a primeira linha "Arquivos seus" (a mesma que o modelo do Estúdio lê).
  const m = /Arquivos seus[^:\n]*:[ \t]*([^\n]+)/i.exec(String(texto || ''));
  // Anotação é parêntese depois de espaço ("a.mjs (novo, D-28)", "(só a linha de f(x))"): sai, com o que tiver dentro,
  // antes de dividir por vírgula. Parêntese colado no nome (src/app/(auth)/page.tsx) é parte do caminho.
  const bruto = m ? m[1].replace(/`/g, '') : '';
  let linha = '';
  for (let i = 0; i < bruto.length; i++) {
    if (bruto[i] === '(' && i > 0 && /\s/.test(bruto[i - 1])) {
      let fundo = 0; let j = i;
      for (; j < bruto.length; j++) { if (bruto[j] === '(') fundo++; else if (bruto[j] === ')' && --fundo === 0) break; }
      if (j < bruto.length) { linha = linha.trimEnd(); i = j; continue; }
    }
    linha += bruto[i];
  }
  const itens = linha.split(',').map((x) => x.trim().replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase()).filter(Boolean);
  if (!itens.length) return null;
  // pasta/ vale pela pasta toda; * fica no nível, ** atravessa pastas.
  const glob = (i) => new RegExp(`^${i.replace(/[.+^${}()|[\]\\?]/g, '\\$&').replace(/\*\*|\*/g, (c) => (c === '**' ? '.*' : '[^/]*'))}$`);
  const regras = itens.map((i) => {
    if (i.endsWith('/')) return (f) => f.startsWith(i);
    if (i.includes('*')) { const re = glob(i); return (f) => re.test(f); }
    return (f) => f === i;
  });
  return (f) => { const n = String(f).replace(/\\/g, '/').toLowerCase(); return regras.some((r) => r(n)); };
}

const AVISO_SEM_DONO = ' (Pode não ser seu: o hub não achou de quem é esta falha. Confira se o arquivo é seu; se não for, não mexa e diga no resumo.)';

/**
 * F18: gap de falha da integração sem dono (`*`) com arquivo na evidência vai ao dono do arquivo: quem commitou o arquivo
 * (atribuirDonos), senão a tarefa do plano ou a lista "Arquivos seus" que o lista. Sem arquivo, ou sem dono único, segue
 * para todos, e o texto diz que pode não ser deles.
 */
export function atribuirGapsSemDono(gaps, { detalhes = [], plano = null, tarefas = [] } = {}) {
  const norm = (f) => String(f).trim().replace(/\\/g, '/').replace(/^\.\//, '');
  return (gaps || []).map((g) => {
    if (!g || (g.dono && g.dono !== '*')) return g;
    const arq = g.arquivo || /^(.+?\.[A-Za-z0-9]+):\d+/.exec(String(g.evidencia || ''))?.[1] || null;
    if (arq) {
      const a = norm(arq);
      const porCommit = atribuirDonos([{ ...g, arquivo: a }], detalhes)[0];
      if (porCommit.dono && porCommit.dono !== '*') return { ...g, ...(g.arquivo ? {} : { arquivo: a }), dono: porCommit.dono };
      const porPlano = donosDoArquivo(plano, a);
      const donos = porPlano.length ? porPlano : tarefas.filter((t) => permitidosDaTarefa(t.texto)?.(a)).map((t) => `dev-${t.n}`);
      if (donos.length === 1) return { ...g, arquivo: g.arquivo || a, dono: donos[0] };
    }
    return { ...g, dono: '*', descricao: /pode não ser seu/i.test(g.descricao || '') ? g.descricao : `${g.descricao || ''}${AVISO_SEM_DONO}` };
  });
}

async function emLotes(itens, limite, fn) {
  const out = [];
  for (let i = 0; i < itens.length; i += limite) out.push(...await Promise.all(itens.slice(i, i + limite).map(fn)));
  return out;
}

// Linhas que dizem o que falhou (nome do teste, erro do compilador, assert), em qualquer ponto da saída.
const LINHA_DE_FALHA = /(^|\s)(error|erro|FAILED|FAIL|failed|panicked|assert\w*|Diff in)\b|^---- .* ----$|^failures:/i;

/** Saída do verify para o gap: as linhas de falha (até 40) + as últimas 30. A saída inteira vai para `log`. */
export function resumirSaida(texto, log) {
  const linhas = texto.trim().split('\n');
  if (log) { try { mkdirSync(dirname(log), { recursive: true }); writeFileSync(log, texto); } catch { /* sem log, segue */ } }
  const fim = linhas.slice(-30);
  const falhas = linhas.slice(0, linhas.length - fim.length).filter((l) => LINHA_DE_FALHA.test(l)).slice(0, 40);
  const partes = falhas.length ? ['[linhas de falha]', ...falhas, '[fim da saída]', ...fim] : fim;
  if (log) partes.push(`[saída completa: ${log}]`);
  return partes.join('\n');
}

export function rodarVerify(cwd, verify, log, opts) {
  if (!verify?.cmd) return { status: 'sem_verify' };
  // opts.arquivos: só esses testes (verify.isolado); opts.pularLentos: sem os testes marcados com MARCA_LENTO; opts.cmd: outro
  // comando (o verify afetado da fase); opts.aviso: linha que abre o log.
  const cmd = comandoDoVerify(cwd, verify, opts);
  const t0 = Date.now();
  // E1: uma suíte por vez na máquina (verify-trava.mjs); o verify que roda dentro dele não trava de novo.
  const avisos = opts?.aviso ? [opts.aviso] : [];
  const { valor: r, esperouMs } = comTravaDeVerify(
    () => spawnSync(cmd, { cwd, shell: true, encoding: 'utf8', timeout: (verify.timeout_s || 600) * 1000, windowsHide: true, maxBuffer: 256 * 1024 * 1024, env: { ...envSemEstudio(), AGY_SDLC_VERIFY_COM_TRAVA: '1' } }),
    { desligada: verify.trava === false, esperaMaxS: verify.espera_s, tetoS: verify.timeout_s || 600, log: (x) => avisos.push(x) },
  );
  return resultadoDoVerify(r, avisos, log, t0, esperouMs);
}

const comandoDoVerify = (cwd, verify, opts) => (opts?.cmd ? opts.cmd : opts?.arquivos ? comandoDev({ verify }, opts.arquivos, !!opts.pularLentos, cwd) : verify.cmd);

function resultadoDoVerify(r, avisos, log, t0, esperouMs) {
  const completa = [...avisos, r.stdout || '', r.stderr || ''].join('\n');
  const saida = resumirSaida(completa, log);
  const duracao_s = Math.round((Date.now() - t0 - (esperouMs || 0)) / 100) / 10; // a espera pela trava não é duração do verify
  const espera_s = Math.round((esperouMs || 0) / 100) / 10;
  const comLog = log ? { log } : {};
  if (r.error?.code === 'ETIMEDOUT' || r.signal === 'SIGTERM') return { status: 'timeout', saida, duracao_s, espera_s, ...comLog };
  return { status: r.status === 0 ? 'pass' : 'fail', codigo: r.status, saida, completa, duracao_s, espera_s, ...comLog };
}

/**
 * O mesmo verify, sem segurar o event loop do processo (spawn e espera da trava assíncronos). É o dos estágios: o processo tem
 * sessões ACP vivas (outros devs, a vigia do gerente, as outras fases do enxame) e a batida da trava da mãe. Devolve o mesmo formato do rodarVerify.
 */
export async function rodarVerifyAsync(cwd, verify, log, opts) {
  if (!verify?.cmd) return { status: 'sem_verify' };
  const cmd = comandoDoVerify(cwd, verify, opts);
  const t0 = Date.now();
  const avisos = opts?.aviso ? [opts.aviso] : [];
  const { valor: r, esperouMs } = await comTravaDeVerifyAsync(() => new Promise((resolver) => {
    const saida = []; let erro = null; let estourou = false;
    const f = spawn(cmd, { cwd, shell: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32', env: { ...envSemEstudio(), AGY_SDLC_VERIFY_COM_TRAVA: '1' } });
    const relogio = setTimeout(() => { estourou = true; matarArvore(f); }, (verify.timeout_s || 600) * 1000);
    const junta = (b) => saida.push(b);
    f.stdout.on('data', junta); f.stderr.on('data', junta);
    f.on('error', (e) => { erro = e; });
    f.on('close', (status, signal) => { clearTimeout(relogio); resolver({ status, signal: estourou ? 'SIGTERM' : signal, error: erro, stdout: Buffer.concat(saida).toString('utf8'), stderr: '' }); });
  }), { desligada: verify.trava === false, esperaMaxS: verify.espera_s, tetoS: verify.timeout_s || 600, log: (x) => avisos.push(x) });
  return resultadoDoVerify(r, avisos, log, t0, esperouMs);
}

/**
 * Verify do dev (team.verify.afetados !== false): os testes afetados pelo que ele mudou (mapa de tests/*.test.mjs) e a suíte da
 * story (o aceite dela e os das anteriores). Projeto que o mapa não entende roda a suíte da story, ou o verify.cmd completo se
 * não há aceite: nunca passa sem rodar nada. Só o repo do Batuta passa sem rodar, quando o mapa prova que nada é afetado. Suíte
 * completa quando os afetados passam de 60% ou um gatilho mudou. A suíte central inteira roda na integração, não por story.
 */
export async function verifyDoDev(wt, p, team, log) {
  if (!team.verify?.cmd || team.verify.afetados === false) return rodarVerifyAsync(wt, team.verify, log);
  let mudados;
  try { mudados = (git(wt, ['diff', '--name-only', '--no-renames', `${p.branch}...HEAD`]) || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean); } catch { return rodarVerifyAsync(wt, team.verify, log); }
  const a = testesAfetados(wt, mudados, { gatilhos: team.verify.gatilhos });
  if (a.completo) return rodarVerifyAsync(wt, team.verify, log);
  // W1: a suíte da story (aceite dela e das anteriores) roda em qualquer projeto, junto dos afetados quando o mapa os conhece.
  const story = suiteDaStory(wt, p, team);
  const logStory = a.arquivos.length ? log.replace(/\.log$/, '-story.log') : log;
  const partes = [];
  if (a.arquivos.length) partes.push(await rodarVerifyAsync(wt, team.verify, log, { arquivos: a.arquivos, pularLentos: pularLentosPara(mudados) }));
  if (story) partes.push(await rodarVerifyAsync(wt, team.verify, logStory, { cmd: story.cmd, aviso: `verify da story: ${story.arquivos.length} teste(s) de aceite (a story e as anteriores): ${story.arquivos.join(', ')}` }));
  if (partes.length) return combinarVerifys(partes);
  if (!a.entendido) return rodarVerifyAsync(wt, team.verify, log, { aviso: `verify completo: ${a.motivo}; sem aceite da story para rodar no lugar` });
  const saida = `verify afetados: ${a.motivo} (mudados: ${mudados.join(', ') || 'nenhum'}); a integração roda a suíte completa`;
  try { mkdirSync(dirname(log), { recursive: true }); writeFileSync(log, saida); } catch { /* sem log, segue */ }
  return { status: 'pass', saida, duracao_s: 0 };
}

/**
 * Verify afetado da integração de uma fase do enxame: `team.verify.pastas` ({ "prefixo/": "comando" }, declarado pelo
 * projeto) diz o verify de cada parte. Todo arquivo que a fase mudou (fora de `ignorar`: a SPEC e as tarefas dela) cai num
 * prefixo declarado: roda só o comando desses prefixos. Senão, ou sem a declaração, ou com `verify.afetados: false`,
 * `cmd: null` (a suíte inteira) e o motivo. A suíte inteira roda de todo jeito no verify da mãe, quando a fase entra nela.
 * @returns {{ cmd: string|null, pastas?: string[], motivo: string }}
 */
export function comandoAfetado(team, mudados, ignorar = []) {
  const v = team?.verify || {};
  if (v.afetados === false) return { cmd: null, motivo: 'verify afetado desligado (verify.afetados: false): suíte completa' };
  const pastas = v.pastas && typeof v.pastas === 'object' && !Array.isArray(v.pastas) ? Object.entries(v.pastas).filter(([k, c]) => k && typeof c === 'string' && c.trim()) : [];
  if (!pastas.length) return { cmd: null, motivo: 'verify afetado indisponível: o team.json não declara verify.pastas ({ "pasta/": "comando de verify dela" }); suíte completa' };
  const arquivos = (mudados || []).map((f) => String(f).replace(/\\/g, '/')).filter((f) => !ignorar.some((i) => f.startsWith(i)));
  if (!arquivos.length) return { cmd: null, motivo: 'verify afetado: nenhum arquivo mudado fora da SPEC da fase; suíte completa' };
  const usadas = [];
  for (const f of arquivos) {
    const p = pastas.find(([k]) => f.startsWith(k.replace(/\\/g, '/').replace(/^\.\//, '')));
    if (!p) return { cmd: null, motivo: `verify afetado: ${f} está fora de verify.pastas; suíte completa` };
    if (!usadas.includes(p[0])) usadas.push(p[0]);
  }
  const cmds = [...new Set(usadas.map((k) => v.pastas[k].trim()))];
  return { cmd: cmds.length === 1 ? cmds[0] : cmds.map((c) => `(${c})`).join(' && '), pastas: usadas, motivo: `verify afetado: ${usadas.join(', ')}` };
}

export { falhouPorTimeout } from './verify-falhas.mjs';
/** Há falhas lidas e todas apontam um arquivo (dá para rodar cada uma sozinha). Sem falhas lidas, não. */
const falhasIsolaveis = (falhas) => falhas.length > 0 && falhas.every((f) => f.arquivo);
/** Arquivos que a demanda mudou em relação à base (vazio se o git não responder). */
export const arquivosMudados = (wt, base) => { try { return (git(wt, ['diff', '--name-only', '--no-renames', `${base}...HEAD`]) || '').split(/\r?\n/).map((l) => l.trim().replace(/\\/g, '/')).filter(Boolean); } catch { return []; } };
/** Base de "o que os devs tocaram": na fase do enxame, a base da mãe (conta o que as outras fases já levaram para ela). */
const baseDosDevs = (repo, p) => (p.adw === 'fase' && p.fase_de ? lerJson(arqPipeline(repo, p.fase_de), null)?.base || p.base : p.base);
export { falhaDeCarga } from './verify-falhas.mjs';

/** Registra o tempo de um verify (metricas.mjs soma por estágio). */
export function eventoVerify(repo, slug, estagio, v, extra = {}) {
  evento(repo, { slug, tipo: 'verify', estagio, duracao_s: v.duracao_s ?? 0, reaproveitado: !!v.reaproveitado, status: v.status, ...extra });
}

const ERROS_INFRA = /nao abriu sessao|caiu|nao retomou|tempo_maximo|api do modelo|^infra:/;
// Cada execução de estágio tem pasta própria: build-2, build-2b, build-2c... (retomar não reaproveita resultado velho).
export function novoRun(c, estagio, tentativa) {
  const base = `${estagio}-${tentativa}`;
  if (!existsSync(join(c.runs, base))) return base;
  for (const s of 'bcdefghijklmnopqrstuvwxyz') if (!existsSync(join(c.runs, base + s))) return base + s;
  return `${base}-${Date.now()}`;
}
const runDirDe = (c, run, nome) => join(c.runs, run, nome);
// Motor, modelo, reservas e esforço do papel (team.json → motores, modelos). Ver motores.mjs.
// Executor: TUI real no Estúdio (visível) quando ele está no ar, senão ACP. team.json → execucao: auto | tui | acp.
// Motor reserva (team.json → motores.reserva): se a API do motor do papel falhar (cota esgotada, 429, 5xx) mesmo
// depois das tentativas, a mesma tarefa roda de novo no reserva, numa sessão nova, com o modelo e o esforço do papel
// nesse motor (modelos.<reserva>.<papel> ou .padrao; esforco.<papel> ou .padrao), lidos do team.json da hora. O motor e
// a família do modelo ficam "fora do ar" até o reset da cota (ou 30 min): as próximas sessões nessa família já abrem
// no reserva. A troca e a volta ao principal avisam uma vez cada (troca-motor.mjs).
const FALHA_DE_API = /api do modelo falhou/;
/** Modelos e esforço do team.json de agora (o dono pode ter mudado no meio do estágio); motores ficam os do estágio. */
function teamAtual(repo, team) {
  try { const t = lerTeam(repo); return { ...team, modelos: t.modelos, esforco: t.esforco }; } catch { return team; }
}
function noReserva(team, o, reserva) {
  const m = modeloDe({ ...team, motores: { ...(team.motores || {}), [o.papel]: reserva } }, o.papel);
  return { ...o, motor: reserva, modelo: m.modelo, reservas: m.reservas, esforco: m.esforco };
}
/**
 * Roda no reserva e, se esta troca abriu o episódio, avisa assim que a sessão disser o esforço aplicado (ou ao fim).
 */
async function rodarNoReserva(repo, team, o, alvo, motivo, familia, passagem) {
  anexarJsonl(join(o.runDir, 'eventos.jsonl'), { tipo: 'reserva', de: o.motor || 'agy', para: alvo.motor, modelo: alvo.modelo || null, motivo });
  const dados = abrirTroca(repo, o, alvo, motivo, familia);
  const sessao = executarNoMotor(repo, team, aplicarPassagem(alvo, passagem));
  if (!dados) return sessao;
  let fim = false;
  sessao.then(() => { fim = true; }, () => { fim = true; });
  let esf;
  for (let n = 0; n < 240 && !fim && (esf = esforcoAjustado(o.runDir)) === undefined; n++) await new Promise((r) => setTimeout(r, 250));
  if (esf === undefined) esf = esforcoAjustado(o.runDir);
  await avisarTroca(repo, o.runDir, dados, esf || null);
  return sessao;
}
// Passagem de bastão: toda sessão que continua a tarefa de outra recebe o resumo do que já foi feito. "o.anteriores" são
// os runs que falharam antes deste (executarComRepeticao) e "o.motivoAnterior", o porquê.
/** Sem conversa para reabrir: a sessão nova leva a tarefa inteira (promptNovo), com a passagem de bastão por cima. */
const semRetomar = (o) => (o.retomar ? { ...o, retomar: undefined, prompt: o.promptNovo || o.prompt, promptNovo: undefined } : o);

const USAM_CELULAR = new Set(['dev', 'tester', 'qualidade', 'reviewer']);
/** Projeto Android: abre o servidor do adb, deixa o agente ler o SDK e conta a quem tem shell que aparelho há e como gerar o APK. Vale para qualquer motor. */
async function comCelular(repo, o) {
  // O app que nasce na demanda ainda não está na pasta principal: vale também a pasta de trabalho do agente.
  const app = [repo, o.cwd].find((d) => d && projetoAndroid(d));
  if (!app) return o;
  await garantirAdb(app);
  const permissoes = { ...o.permissoes, leitura: [...(o.permissoes?.leitura || []), ...pastasDeLeitura()] };
  if (!USAM_CELULAR.has(o.papel)) return { ...o, permissoes };
  if (o.runDir) mkdirSync(join(o.runDir, 'tmp'), { recursive: true }); // onde o pedido manda guardar a captura
  const secao = `\n\n${textoDoCelular({ repo: app, papel: o.papel, lista: aparelhos(), tmp: o.runDir ? join(o.runDir, 'tmp') : null, url: o.urlDoApp })}`;
  return { ...o, permissoes, prompt: `${o.prompt}${secao}`, ...(o.promptNovo ? { promptNovo: `${o.promptNovo}${secao}` } : {}) };
}

export async function executar(repo, team, o) {
  o = marcarInicio(o);
  // A conversa guardada é do motor e da tentativa em que ela fechou: depois de uma queda neste estágio, a sessão nova leva a passagem.
  if (o.anteriores?.length && !o.manterSessao) o = semRetomar(o);
  // Sem queda neste estágio, valem os runs que ficaram interrompidos antes da retomada.
  const anteriores = o.anteriores?.length ? o.anteriores : runsInterrompidos(o.runDir);
  const reserva = motorReserva(team);
  const motor = o.motor || 'agy';
  let r;
  const fora = reserva && reserva !== motor ? motorForaDoAr(repo, motor, o.modelo, teamAtual(repo, team)) : null;
  if (fora) {
    const motivo = `${motor} fora do ar (${fora.motivo || 'cota/API'}); indo direto ao reserva`;
    o = semRetomar(o);
    r = await rodarNoReserva(repo, team, o, noReserva(teamAtual(repo, team), o, reserva), motivo, fora.familia, { runs: anteriores, motivo: o.motivoAnterior || `${motor} fora do ar (cota ou API)` });
  } else {
    let comPassagem = aplicarPassagem(o, { runs: o.anteriores, motivo: o.motivoAnterior });
    // Sessão retomada por falta de resultado.json: se ela não abrir, a sessão nova leva a tarefa inteira e a mesma passagem.
    if (o.manterSessao && o.promptNovo && comPassagem.prompt.startsWith(o.prompt)) comPassagem = { ...comPassagem, promptNovo: o.promptNovo + comPassagem.prompt.slice(o.prompt.length) };
    r = await executarNoMotor(repo, team, comPassagem);
    if (r.ok) {
      limparForaDoAr(repo, motor, o.modelo);
      await avisarVolta(repo, o, teamAtual(repo, team));
    } else if (!r.trocar && FALHA_DE_API.test(r.erro || '')) {
      // O modelo que falhou é o que rodou por último (o worker passa às reservas do modelo antes de desistir).
      // Sem modelo no sessao.json (o set_model foi recusado), rodou o padrão do ACP; sem nenhum dos dois, o pedido
      // (a marca nunca cai na família "*", que pararia o motor inteiro).
      let rodouModelo = o.modelo;
      try {
        const ses = lerJson(join(o.runDir, 'sessao.json'), null);
        if (ses) rodouModelo = ses.modelo || ses.modelo_padrao_acp || o.modelo;
      } catch { /* sessao.json ilegível: vale o pedido */ }
      const rodou = semRetomar({ ...o, modelo: rodouModelo });
      marcarForaDoAr(repo, motor, r.erro, r.cota?.reset_ms, { modelo: rodou.modelo, team: teamAtual(repo, team) });
      if (reserva && reserva !== motor) {
        r = await rodarNoReserva(repo, team, rodou, noReserva(teamAtual(repo, team), o, reserva), r.erro, familiaDaFalha(motor, rodou.modelo, r.erro), { runs: [...anteriores, o.runDir], motivo: `cota ou API: ${r.erro}` });
      } else if (r.cota) {
        const volta = r.cota.reset_ms ? new Date(Date.now() + r.cota.reset_ms).toISOString() : null;
        await alertar(o.runDir, 'cota', `${o.nome}: cota do ${motor} esgotada${volta ? ` (volta às ${volta})` : ''} e o time não tem motor reserva. Configure em Time → Motor reserva, ou troque o motor deste agente no painel.`);
      }
    }
  }
  // Troca pedida pelo dono no Estúdio (painel do agente → Trocar): a mesma tarefa, numa sessão nova, no motor/modelo escolhido.
  for (let n = 0; r.trocar && n < 5; n++) {
    const { motor: m, modelo } = r.trocar;
    const base = noReserva(teamAtual(repo, team), semRetomar(o), m);
    r = await executarNoMotor(repo, team, aplicarPassagem(modelo ? { ...base, modelo, reservas: [] } : base, { runs: [...anteriores, o.runDir], motivo: 'troca pedida pelo dono' }));
  }
  return r;
}
/**
 * Executor da sessão (E4/E6): 'tui' | 'acp' | 'sem_estudio' (execucao=tui sem o Estúdio no ar). team.json → execucao por
 * motor (motores.mjs → execucaoDe); auto = TUI com o Estúdio no ar. OpenCode sempre ACP. Sessão com exigePolitica (gerente
 * da fase: lista fechada do hub e regra de escrita) só vai à TUI de Claude Code/Codex, onde a ponte de hooks aplica a política
 * do hub; na TUI do agy valem só as listas do próprio agy, então ali ela fica no ACP.
 */
export function executorDe(team, motor, estudioNoAr, o = {}) {
  const ex = execucaoDe(team, motor || 'agy');
  if (ex === 'acp' || (o.exigePolitica && !HARNESS_TUI.includes(motor))) return 'acp';
  if (estudioNoAr) return 'tui';
  return ex === 'tui' ? 'sem_estudio' : 'acp';
}
export async function executarNoMotor(repo, team, o) {
  o = comRascunho(await comCelular(repo, { ...o, canal: team.canal !== false }));
  // agy, Claude Code e Codex têm TUI do hub no card (E4/E6); OpenCode roda por ACP (a TUI dele aparece pelo attach).
  // A vigia do gerente usa o `parar` (ACP e TUI têm).
  const motor = o.motor || 'agy';
  if (execucaoDe(team, motor) !== 'acp' && !(motor === 'agy' && foraDoAlcanceDoAgy(o.permissoes?.mcp))) {
    const est = await estudioDoProjeto(repo);
    const ex = executorDe(team, motor, !!est, o);
    if (ex === 'tui') return rodarAgenteTui(o, est);
    if (ex === 'sem_estudio') return { ok: false, erro: 'nao abriu sessao: execucao=tui mas o Estúdio não está no ar (agy-hub estudio --detach)' };
  }
  return rodarAgente(o);
}
// qualidadePasta (E5/T7): a política nega escrita nela a quem não é o papel qualidade; o caminho vem do team.json do projeto.
// O worktree do agente pode ficar ao lado do projeto (team.wt_dir): quem só lê, como o reviewer, também precisa abrir o código que está nele.
const permBase = (repo, team) => ({ leitura: [repo, raizWorktrees(repo)], rede: team.rede_permitida, docker: team.docker === true, gerados: geradosDe(team), ...(qualidadeDoTeam(team) ? { qualidadePasta: qualidadeDoTeam(team).pasta } : {}) });

// Falhas de infraestrutura que valem repetir o mesmo agente numa sessão nova: ele terminou sem resultado.json
// válido, caiu além do teto, travou, não retomou ou nem abriu. Fora daqui: api do modelo (já tem reserva e
// tentativas), tempo_maximo (tarefa grande demais: o orquestrador decide) e execucao=tui sem Estúdio (configuração).
const INFRA_REPETIVEL = /terminou sem resultado|caiu|nao retomou|travado|nao abriu sessao(?!: execucao=tui)/;
// Agente que terminou o turno sem resultado (fase "sem_resultado", não queda) repete no máximo isto. Recusa explícita de
// gravar (fase "recusa") não repete: é agente bloqueado, não infra.
const MAX_SEM_RESULTADO = 1;
/** Falha de infra que a repetição não conserta: login do motor vencido, persona que o agy não acha. */
export const naoRepete = (r) => ['auth', 'persona'].includes(r?.fase);
/** Última permissão negada no run, curta, para o motivo do bloqueio ("" se nenhuma). */
export function ultimaNegacao(runDir) {
  if (!runDir) return '';
  const n = lerJsonl(join(runDir, 'eventos.jsonl')).filter((e) => e.tipo === 'permissao' && e.decisao === 'negar').pop();
  if (!n) return '';
  const alvo = String(n.alvo || '').split(', ')[0];
  const curto = alvo.length > 120 ? `…${alvo.slice(-120)}` : alvo;
  return ` (última negação: ${[n.regra, curto].filter(Boolean).join(' ')})`;
}
/** Agente que terminou bloqueado ou sem resultado: o motivo cita a última permissão negada, se houve. */
const comNegacao = (motivo, r) => (r.resultado?.status === 'bloqueado' || ['recusa', 'sem_resultado'].includes(r.fase) ? motivo + ultimaNegacao(r.runDir) : motivo);
/** Falha do agente que para o estágio (erro), em vez de virar gap de código. */
const paraEstagio = (r) => ERROS_INFRA.test(r.erro || '') || r.fase === 'recusa';

/**
 * Executa o agente e, se ele falhar por infra repetível, roda de novo numa pasta de run nova (estagio-tb, -tc...),
 * até team.max_repeticoes_infra vezes. `montar(run)` devolve as opções do executar() para aquele run.
 * Esgotou → { ok:false, erro:'infra: ...' } (o estágio vira bloqueado de infraestrutura, sem gastar tentativa de build).
 */
async function executarComRepeticao(repo, team, p, c, estagio, nome, runInicial, montar) {
  const max = Number.isInteger(team.max_repeticoes_infra) ? team.max_repeticoes_infra : 2;
  let run = runInicial;
  const anteriores = [];
  let motivoAnterior = null;
  let semResultado = 0;
  let reabrir = null; // E1: sessão do agente que terminou sem resultado.json; a relançada a retoma e só pede o que falta
  for (let k = 0; ; k++) {
    let o = { ...montar(run), base: p.branch, anteriores: [...anteriores], motivoAnterior };
    if (reabrir) o = { ...o, retomar: reabrir, promptNovo: o.prompt, prompt: pedidoDeResultado(join(o.runDir, 'resultado.json')), manterSessao: true };
    reabrir = null;
    const r = await executar(repo, team, o);
    if (o.aoTerminar) o.aoTerminar(o.runDir);
    if (r.pelaResposta) evento(repo, { slug: p.slug, tipo: 'resultado_pela_resposta', estagio, agente: nome, tentativa: p.tentativa_build, run });
    // Falha de autenticação ou persona que o motor não acha: repetir não resolve; para na hora como infra, com o conserto na mensagem.
    if (naoRepete(r)) {
      evento(repo, { slug: p.slug, tipo: 'infra', estagio, agente: nome, tentativa: p.tentativa_build, repeticao: k + 1, run, motivo: r.erro, fase: r.fase });
      return { ...r, ok: false, erro: `infra: ${r.erro}`, run, runDir: o.runDir };
    }
    if (r.ok || r.fase === 'recusa' || !INFRA_REPETIVEL.test(r.erro || '')) return { ...r, run, runDir: o.runDir };
    const info = { slug: p.slug, tipo: 'infra', estagio, agente: nome, tentativa: p.tentativa_build, repeticao: k + 1, run, motivo: r.erro, ...(r.fase ? { fase: r.fase } : {}) };
    evento(repo, info);
    if (r.fase === 'sem_resultado') { semResultado++; if (r.sessionId && team.sessoes?.retomar !== false) reabrir = { sessionId: r.sessionId }; }
    if (k >= max || semResultado > MAX_SEM_RESULTADO) {
      await alertar(o.runDir, 'infra_esgotado', `${nome} falhou por infra ${k + 1}x (${r.erro}); estágio parado sem gastar tentativa de build`);
      return { ...r, ok: false, erro: `infra: ${nome} sem resultado depois de ${k + 1} execuções (${r.erro})`, run, runDir: o.runDir };
    }
    if (!anteriores.length) anteriores.push(...runsInterrompidos(o.runDir));
    anteriores.push(o.runDir);
    motivoAnterior = `queda: ${r.erro}`;
    run = novoRun(c, estagio, p.tentativa_build);
    anexarJsonl(join(o.runDir, 'eventos.jsonl'), { tipo: 'repeticao_infra', motivo: r.erro, proximo: run });
    await alertar(o.runDir, 'infra_repeticao', `${nome}: ${r.erro}; repetindo em ${run} (${k + 1}/${max})`);
  }
}

// ---------------------------------------------------------------- build
/** Sessão que o worker gravou no run (sessao.json) → o registro de sessoes.json do agente. */
function guardarSessaoDoRun(repo, slug, team, agente, r, { cwd, rodada, extra = {} }) {
  if (team.sessoes?.retomar === false || !r?.runDir) return;
  try {
    const s = lerJson(join(r.runDir, 'sessao.json'), null);
    if (!s?.sessionId) return;
    const ant = lerSessoes(repo, slug)[agente];
    guardar(repo, slug, agente, {
      motor: s.motor || 'agy', modelo: s.modelo || null, executor: s.modo === 'tui' ? 'tui' : 'acp', sessionId: s.sessionId,
      cwd, runDir: r.runDir, rodada,
      aberta_em: s.retomada && ant?.sessionId === s.sessionId && ant.aberta_em ? ant.aberta_em : s.inicio || agora(),
      fechada_em: s.fim || agora(), pode_retomar: r.resultado?.status === 'ok', ...extra,
    });
  } catch (e) { evento(repo, { slug, tipo: 'sessoes', agente, erro: e.message }); }
}

/** A sessão guardada do agente serve para esta rodada? { retomar: { sessionId } | null, anterior }. Registra por que não. */
async function executorPrevisto(repo, team, motor) {
  if (execucaoDe(team, motor || 'agy') === 'acp') return 'acp';
  const ex = executorDe(team, motor || 'agy', !!(await estudioDoProjeto(repo)));
  return ex === 'sem_estudio' ? 'tui' : ex;
}

async function decidirRetomada(repo, slug, team, agente, { motor, cwd, confere }) {
  if (team.sessoes?.retomar === false) return { retomar: null, anterior: null };
  const anterior = lerSessoes(repo, slug)[agente] || null;
  if (!anterior) return { retomar: null, anterior };
  const v = retomavel(anterior, team, Date.now(), { motor, cwd, refeito: false, executor: await executorPrevisto(repo, team, motor) });
  if (v.ok && confere && !confere(anterior)) { evento(repo, { slug, tipo: 'sessao_nao_retomavel', agente, motivo: 'sessão de outra rodada ou commit' }); return { retomar: null, anterior }; }
  if (!v.ok) evento(repo, { slug, tipo: 'sessao_nao_retomavel', agente, motivo: v.motivo });
  return { retomar: v.ok ? { sessionId: anterior.sessionId } : null, anterior };
}

/** Reprovações (review, e2e, aprovação) seguidas desde o último recomeço do zero. Build que passa não zera. */
export async function build(repo, p, team) {
  const tarefas = {}; // estado de cada dev no pipeline.json (C4); o construir preenche
  const r = await construir(repo, p, team, tarefas);
  return Object.keys(tarefas).length ? { ...r, tarefas } : r;
}

async function construir(repo, p, team, estadoTarefas) {
  const c = caminhos(repo, p.slug);
  const inicio = agora();
  const t = p.tentativa_build;
  const { plano, fase } = planoEFase(repo, p);
  const todasTarefas = lerTarefas(repo, p.slug);
  if (!todasTarefas.length) return { resultado: 'erro', motivo: 'sem tarefas em specs/<slug>/tarefas/dev-N.md', inicio };
  const tarefas = tarefasDaFase(todasTarefas, plano, fase);
  const run = novoRun(c, 'build', t);
  const orientacao = lerOrientacao(repo, p);
  const gaps = p.adw === 'enxame' ? gapsDaMae(lerFases(existsSync(c.spec) ? readFileSync(c.spec, 'utf8') : '').fases, p.gaps_pendentes || []) : (p.gaps_pendentes || []);
  const licoes = licoesDaDemanda(repo, p.slug, team);
  const comGap = new Set(gaps.map((g) => g.dono));
  // Na 1a tentativa (ou gap sem dono certo) todos rodam; depois, só os devs com correção pedida.
  // Jogar fora: reprovações seguidas desde o último recomeço → todos recomeçam do commit inicial da demanda.
  // Correção que não é do dev (arquitetura, teste de aceite) já feita: o hub confere tudo de novo sem acordar dev nenhum.
  const soConferir = !!p.so_conferir && !gaps.length;
  let refazer = !soConferir && !!p.commit_inicial && team.refazer_apos > 0 && p.adw !== 'enxame' && reprovacoesSeguidas(p) >= team.refazer_apos; // a mãe não recomeça do zero: perderia as fases
  let headRefazer;
  if (refazer) {
    const reset = refazerIntegracao(c.integracao, p, p.base);
    if (!reset.ok && !reset.conflito) return { resultado: 'erro', motivo: reset.motivo, inicio, run };
    p.refeito_em = t;
    refazer = reset.ok;
    if (refazer) {
      headRefazer = head(c.integracao);
      esquecer(repo, p.slug); // jogar fora: as conversas guardadas (devs e reviewer) levariam a abordagem descartada
      anexarJsonl(join(c.runs, 'eventos-hub.jsonl'), { t: agora(), tipo: 'refazer', tentativa: t, reprovacoes: team.refazer_apos, alvo: reset.alvo, base: reset.base });
    } else evento(repo, { slug: p.slug, tipo: 'recomeco_dispensado', tentativa: t, motivo: reset.motivo }); // recomeçar daria conflito com a base: corrige em cima do que está pronto
  }
  const rodar = soConferir ? [] : refazer || t === 1 || comGap.has('*') || !tarefas.some((x) => comGap.has(`dev-${x.n}`))
    ? tarefas : tarefas.filter((x) => comGap.has(`dev-${x.n}`));

  marcarTarefas(repo, p, Object.fromEntries(rodar.map((x) => [`dev-${x.n}`, { estado: 'trabalhando', rodada: t }])));
  const res = await emLotes(rodar, loteDoPapel(team, 'dev'), async (tar) => {
    const wt = c.dev(tar.n);
    const { criado } = garantirWorktree(repo, wt, c.branchDev(tar.n), p.branch);
    if (refazer && !criado) voltarPara(wt, headRefazer);
    const agente = `dev-${tar.n}`;
    // Conflito ao absorver a integração (outro dev já integrou o mesmo trecho): o dev recomeça da integração atual e refaz a parte
    // dele. Sem isso a tentativa falhava aqui, sem rodar agente nenhum, e repetia igual até o thrash.
    let recomeco = null;
    if (!criado && !sincronizar(wt, p.branch)) {
      const antes = recomecarDaIntegracao(wt, p.branch);
      if (!antes) return { n: tar.n, falha: `conflito ao atualizar dev-${tar.n} com ${p.branch}` };
      evento(repo, { slug: p.slug, tipo: 'dev_recomecou', agente, tentativa: t, commit_anterior: antes.commit, wip: antes.wip, base: p.branch });
      const consulta = [antes.commit, antes.wip].filter(Boolean).map((h) => `git show ${h}`).join(' e ');
      recomeco = { dono: agente, descricao: `sua entrega anterior conflitou com o que os outros devs já integraram e não entrou. A sua pasta foi reposta na integração atual (${p.branch}): refaça a sua parte em cima dela, sem desfazer o que já está lá. O trabalho anterior fica para consulta (${consulta}).` };
    }
    const prep = await prepararWorktree(repo, wt, team);
    if (!prep.ok) return { n: tar.n, ok: false, erro: `infra: ${prep.erro}` };
    encerrarProcessosEm(wt); // sobra de tentativa anterior segurando arquivos
    // Correção: a mesma conversa do dev, só com os itens dele. Sem conversa que sirva, a tarefa inteira como sempre (K3).
    const gapsDoDev = recomeco ? [...gaps, recomeco] : gaps;
    const meus = gapsDoDev.filter((g) => g.dono === agente || g.dono === '*');
    // Recomeço: a conversa guardada fala de uma pasta que não existe mais; vai a tarefa inteira.
    const dec = !refazer && !recomeco && meus.length ? await decidirRetomada(repo, p.slug, team, agente, { motor: motorDe(team, 'dev'), cwd: wt }) : { retomar: null, anterior: null };
    const delta = dec.retomar && dec.anterior?.commit ? (git(wt, ['diff', '--name-only', '--no-renames', `${dec.anterior.commit}..HEAD`], { permitirFalha: true }) || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean) : [];
    const congelado = p.reproducao?.teste ? { teste: p.reproducao.teste, dica: DICA_REPRODUCAO } : null;
    const r = await executarComRepeticao(repo, team, p, c, 'build', agente, run, (rr) => {
      const runDir = runDirDe(c, rr, agente);
      const resultadoArq = join(runDir, 'resultado.json');
      const completo = promptDev({ slug: p.slug, n: tar.n, tentativa: t, wt, spec: c.spec, tarefa: fase === null ? tar.texto : tarefaDaFase(tar.texto, plano, fase, agente), gaps: gapsDoDev, orientacao, refazer, licoes, resultado: resultadoArq, fase: fase === null ? null : { n: fase, itens: itensDaFase(plano, fase).filter((i) => i.tipo === 'tarefa' && i.dono === agente) }, reproducao: congelado });
      return {
        papel: 'dev', nome: agente, cwd: wt, runDir, ptyId: `${p.slug}.${rr}.dev-${tar.n}`,
        prompt: dec.retomar ? promptCorrecao({ itens: itensDaCorrecao(meus), delta, resultado: resultadoArq, reproducao: congelado, orientacao }) : completo,
        ...(dec.retomar ? { retomar: dec.retomar, promptNovo: completo } : {}),
        permissoes: { ...permBase(repo, team), escrita: [wt, runDir], mcp: team.mcp.dev || [] },
        watchdog: team.watchdog, ...modeloDe(team, 'dev'),
      };
    });
    return { n: tar.n, ...r };
  });

  const gapsNovos = [];
  const gapsConfig = [];
  // W4c: o dono previsto do arquivo é este dev? Vale o plano (donosDoArquivo) e a tabela "Arquivos e donos" da SPEC.
  let arquivosDaSpecDemanda = null;
  const previstoParaODev = (f, n) => {
    if (donoDoGap({ arquivo: f }, team.qualidade?.pasta) !== 'dev') return false; // a tabela da SPEC também lista o que é do arquiteto
    if (plano && donosDoArquivo(plano, f).includes(`dev-${n}`)) return true;
    if (arquivosDaSpecDemanda === null) { try { arquivosDaSpecDemanda = arquivosDaSpec(readFileSync(c.spec, 'utf8')); } catch { arquivosDaSpecDemanda = []; } }
    return arquivosDaSpecDemanda.some((a) => cruzam(f, a));
  };
  // E4: na fase, dev bloqueado não para o build: o que os outros entregaram integra, e o bloqueio vai ao gerente (destravar).
  const bloqueados = [];
  for (const r of res) {
    if (r.falha) { gapsNovos.push({ dono: `dev-${r.n}`, descricao: r.falha }); continue; }
    if (!r.ok) {
      if (paraEstagio(r)) return { resultado: 'erro', motivo: comNegacao(`dev-${r.n}: ${r.erro}`, r), inicio, run };
      gapsNovos.push({ dono: `dev-${r.n}`, descricao: `entrega incompleta: ${r.erro}` });
      continue;
    }
    if (r.resultado.status === 'bloqueado') {
      const motivo = comNegacao(`dev-${r.n} bloqueado: ${r.resultado.bloqueio || r.resultado.resumo}`, r);
      if (contestaAceite(p, r.resultado)) return devolverAoAceite(`dev-${r.n}`, r.resultado, { inicio, run }); // E5/T7: teste de aceite errado volta ao papel qualidade
      if (contestaReproducao(p, r.resultado)) return devolverAReproducao(`dev-${r.n}`, r.resultado, { inicio, run }); // teste de reprodução com erro que só o verify pega: volta ao reproduzir
      if (p.adw !== 'fase') return { resultado: 'erro', motivo, inicio, run };
      bloqueados.push({ dono: `dev-${r.n}`, descricao: motivo, bloqueio: true });
    }
  }
  const comBloqueio = (x) => (bloqueados.length ? { ...x, gaps: [...(x.gaps || []), ...bloqueados], dev_bloqueado: bloqueados } : x);

  // Commit + verify por dev, depois merge na integração.
  const detalhes = [];
  const suspeitos = [];
  // F18: gap da integração sem dono vai a quem é dono do arquivo (commit, plano ou lista da tarefa); sem arquivo, a todos, com o aviso.
  const comDonos = (x) => (x?.gaps?.length ? { ...x, gaps: atribuirGapsSemDono(x.gaps, { detalhes, plano, tarefas }) } : x);
  for (const r of res.filter((x) => x.ok && x.resultado?.status === 'ok')) {
    const wt = c.dev(r.n);
    const permitidos = team.barrar_arquivos_alheios === false ? null : permitidosDaTarefa(tarefas.find((x) => x.n === r.n)?.texto);
    const cm = commitar(wt, `feat(${p.slug}): dev-${r.n} tentativa ${t}`, { permitidos, ignorar: sujosDoPreparo(repo, wt) });
    estadoTarefas[`dev-${r.n}`] = { estado: 'aguardando_veredito', rodada: t }; // o processo já saiu; a conversa fica guardada até o veredito
    guardarSessaoDoRun(repo, p.slug, team, `dev-${r.n}`, r, { cwd: wt, rodada: t, extra: { commit: cm.hash || head(wt), itens: Array.isArray(r.resultado?.itens) ? r.resultado.itens.slice(0, 60) : [] } });
    const v = await verifyDoDev(wt, p, team, join(r.runDir || runDirDe(c, run, `dev-${r.n}`), 'verify.log'));
    eventoVerify(repo, p.slug, 'build', v, { onde: `dev-${r.n}`, commit: cm.hash });
    detalhes.push({ dev: `dev-${r.n}`, commit: cm.hash, arquivos: cm.arquivos, barrados: cm.barrados, verify: v.status });
    const adiados = team.barrar_adiamentos === false ? [] : adiamentos(wt, p.branch);
    if (adiados.length) gapsNovos.push({ dono: `dev-${r.n}`, descricao: `comentário de adiamento no código novo (faça agora o que ele adia, ou remova se não for preciso; não deixe para depois):\n${adiados.slice(0, 10).map((a) => `- ${a.arquivo}:${a.linha}  ${a.texto}`).join('\n')}` });
    if (cm.alheios?.length) {
      // W4c: o arquivo que a SPEC ou o plano da demanda dão a este dev, mas que falta na lista da tarefa, é erro de configuração
      // do orquestrador (a tarefa ficou curta): não gasta a tentativa do dev. O resto continua sendo gap do dev.
      const previstos = cm.alheios.filter((f) => previstoParaODev(f, r.n));
      const dele = cm.alheios.filter((f) => !previstos.includes(f));
      if (previstos.length) gapsConfig.push({ descricao: `a tarefa dev-${r.n} (specs/${p.slug}/tarefas/dev-${r.n}.md) não lista, em "Arquivos seus", ${previstos.slice(0, 20).join(', ')}, que a SPEC/o plano dão a ele. O dev os escreveu e o hub não os commitou. Acrescente-os à lista da tarefa e rode retomar. Não é culpa do dev.`, arquivo: previstos[0] });
      if (dele.length) gapsNovos.push({ dono: `dev-${r.n}`, descricao: `arquivo de outro dono: peça ao orquestrador. Fora da lista da sua tarefa (specs/${p.slug}/tarefas/dev-${r.n}.md), não foram commitados: ${dele.slice(0, 20).join(', ')} — remova-os da pasta` });
    }
    if (cm.barrados.length) gapsNovos.push({ dono: `dev-${r.n}`, descricao: `arquivos proibidos no commit (segredo/dependência): ${cm.barrados.join(', ')} — remova-os da pasta` });
    if (v.status === 'timeout') return { resultado: 'erro', motivo: `verify estourou ${team.verify.timeout_s}s no dev-${r.n}`, inicio, run, detalhes };
    // Verify isolado é só indício: os testes de um dev podem depender dos arquivos de outro. Quem decide é o verify da integração.
    if (v.status === 'fail') suspeitos.push(`dev-${r.n}`);
  }
  // W4c: configuração errada primeiro: volta ao orquestrador sem gastar a tentativa; os gaps de código voltam a aparecer na repetição.
  if (gapsConfig.length) return resultadoDeConfig({ motivo: `a tarefa do dev não lista arquivo que a SPEC/o plano pedem (${gapsConfig.map((g) => g.arquivo).join(', ')})`, gaps: gapsConfig, inicio, run, detalhes });
  if (gapsNovos.length) return comBloqueio({ resultado: 'fail', motivo: `${gapsNovos.length} problema(s) no build`, gaps: gapsNovos, inicio, run, detalhes });

  // Só conferência: nenhum dev entregou nada agora (e, na mãe do enxame, a branch do dev da correção pode nem existir).
  for (const tar of soConferir ? [] : tarefas) {
    const m = integrar(c.integracao, c.branchDev(tar.n), `merge dev-${tar.n} (${p.slug}, tentativa ${t})`);
    if (!m.ok) gapsNovos.push({ dono: `dev-${tar.n}`, descricao: `conflito de merge em: ${m.conflitos.join(', ')} — toque só nos seus arquivos` });
  }
  if (gapsNovos.length) return comBloqueio({ resultado: 'fail', motivo: 'conflito ao integrar', gaps: gapsNovos, inicio, run, detalhes });
  // F10/F10b: arquivo que só tarefa de fase futura do dev pede não fica na integração desta fase (o aceite da fase seguinte nasceria
  // verde). Vale o diff da fase inteira, do começo dela ao HEAD: o que uma tentativa anterior já levou continua barrado, e remover não é barrado.
  if (fase !== null) {
    const futuros = gapsDeFaseFutura({ wt: c.integracao, inicio: inicioDaFase(p, fase), plano, fase, devs: tarefas.map((x) => ({ dono: `dev-${x.n}`, branch: c.branchDev(x.n) })) });
    if (futuros?.length) {
      evento(repo, { slug: p.slug, tipo: 'fase_futura', estagio: 'build', fase, arquivos: futuros.length, run });
      return comBloqueio({ resultado: 'fail', motivo: `${futuros.length} arquivo(s) de fase futura na integração`, gaps: futuros, inicio, run, detalhes });
    }
  }
  if (bloqueados.length) return comBloqueio({ resultado: 'fail', motivo: bloqueados.map((b) => b.descricao).join('; '), inicio, run, detalhes });

  // F11: a integração pode ter ganhado package.json/lockfile agora (projeto que nasceu vazio): prepara de novo antes do verify e do aceite.
  const prepInt = await prepararWorktree(repo, c.integracao, team);
  if (!prepInt.ok) return { resultado: 'erro', motivo: `infra: ${prepInt.erro}`, inicio, run, detalhes };

  // F7: docs só muda documento; bug só passa com o mesmo teste da reprodução passando (quem roda é o hub, não o agente).
  const barra = barraDoTipo(repo, p, team, c, run, inicio, detalhes);
  if (barra) return comDonos(barra);

  // E5/T7: o teste de aceite da story, provado vermelho antes do build, tem que estar intacto e verde (quem roda é o hub).
  const aceiteBarra = barraDoAceite(repo, p, team, c, run, inicio, detalhes);
  if (aceiteBarra) return comDonos(aceiteBarra);

  // E5/T5: arquitetura como lei. Dependência entre módulos fora do permitido volta ao dev como gap (arquivo:linha, origem, destino).
  const lei = checarDiff(c.integracao, p.base);
  evento(repo, { slug: p.slug, tipo: 'arquitetura_lei', estagio: 'build', estado: lei.estado, ...(lei.motivo ? { motivo: lei.motivo } : {}), ...(lei.erro ? { erro: lei.erro } : {}), ...(lei.violacoes ? { violacoes: lei.violacoes.length } : {}), run });
  const leiPulada = eventoLeiPulada(lei, { slug: p.slug, run });
  if (leiPulada) evento(repo, leiPulada);
  if (lei.gaps?.length) return { resultado: 'fail', motivo: `arquitetura: ${lei.gaps.length} violação(ões) da lei de dependências (docs/arquitetura/arquitetura.json)`, gaps: atribuirDonos(lei.gaps, detalhes), inicio, run, detalhes };

  // E5/T8: teste junto com o código e trava contra teste enfraquecido (gap determinístico, antes do verify e da revisão).
  const tdd = conferirTdd(c.integracao, baseDosDevs(repo, p), p.slug, team, itensDaFase(plano, fase));
  evento(repo, { slug: p.slug, tipo: 'tdd_conferido', estagio: 'build', estado: tdd.estado, ...(tdd.gaps.length ? { gaps: tdd.gaps.length } : {}), ...(tdd.isentos.length ? { sem_teste: tdd.isentos } : {}), run });
  if (tdd.gaps.length) return comBloqueio({ resultado: 'fail', motivo: `teste: ${tdd.gaps.length} problema(s) de TDD (código sem teste, teste removido, skip/only ou asserção vazia)`, gaps: atribuirGapsSemDono(tdd.gaps, { detalhes, plano, tarefas }), inicio, run, detalhes });

  // Só árvore limpa vira verify_ok: o verify tem que ter visto exatamente o HEAD.
  // O plano.html (caixas marcadas pelo hub) não conta como sujeira: ele muda a cada marca e não entra no verify.
  const integracaoLimpa = (git(c.integracao, ['status', '--porcelain'], { permitirFalha: true }) ?? 'x').split(/\r?\n/).filter((l) => l.trim() && !/docs\/planos\/[^/]+\/plano\.html$/.test(l)).length === 0;
  // E4: na fase do enxame, o verify afetado (verify.pastas) quando a fase só toca parte do projeto; a mãe roda a suíte inteira.
  const af = p.adw === 'fase' ? comandoAfetado(team, arquivosMudados(c.integracao, p.base), [`specs/${p.slug}/`, `specs/${p.fase_de}/`, 'docs/planos/']) : null;
  const optsVerify = af ? { aviso: af.motivo, ...(af.cmd ? { cmd: af.cmd } : {}) } : undefined;
  const modo = af?.cmd ? { modo: 'afetado', pastas: af.pastas } : {};
  // F14: a pasta dos logs da integração (verify e suíte de aceite) existe antes de qualquer um deles rodar.
  try { mkdirSync(runDirDe(c, run, 'integracao'), { recursive: true }); } catch { /* o log é só diagnóstico */ }
  const vi = await rodarVerifyAsync(c.integracao, team.verify, join(runDirDe(c, run, 'integracao'), 'verify.log'), optsVerify);
  eventoVerify(repo, p.slug, 'build', vi, { onde: 'integracao', commit: head(c.integracao), ...modo });
  let vf = vi;
  const textoDe = (v) => v.completa || v.saida;
  const tocados = arquivosMudados(c.integracao, baseDosDevs(repo, p));
  // E5/T8: a suíte de aceite roda em todo caminho que aprova o build, inclusive o verify instável que passa mais cedo.
  const aceiteDaIntegracao = async () => {
    const r = await suiteDeAceite({ wt: c.integracao, base: baseDosDevs(repo, p), tocados, team, log: join(runDirDe(c, run, 'integracao'), 'aceite.log'), rodar: rodarVerifyAsync, evento: (x) => evento(repo, { slug: p.slug, tipo: 'suite_aceite', estagio: 'build', run, ...x }) });
    return r ? comDonos({ ...r, inicio, run, detalhes }) : null;
  };
  // E1: timeout sem arquivo isolável (a suíte inteira disputou CPU), ou falha com sinais de carga só em testes que os devs não
  // tocaram: roda de novo, inteiro e sozinho (sob a trava), uma vez.
  const deCarga = (v) => v.status === 'fail' && falhaDeCarga(textoDe(v), tocados, c.integracao);
  if (vf.status === 'fail' && ((falhouPorTimeout(textoDe(vf)) && !falhasIsolaveis(falhasDoLog(textoDe(vf), 5, c.integracao))) || deCarga(vf))) {
    const v2 = await rodarVerifyAsync(c.integracao, team.verify, join(runDirDe(c, run, 'integracao'), 'verify-reexec.log'), optsVerify);
    eventoVerify(repo, p.slug, 'build', v2, { onde: 'integracao', commit: head(c.integracao), reexecucao: true, ...modo });
    if (v2.status === 'pass') {
      evento(repo, { slug: p.slug, tipo: 'verify_instavel', estagio: 'build', falhas: ['timeout reexecutado'], run, classe: 'infra', motivo: 'timeout ou carga; a suíte passou rodando sozinha' });
      const aceInst = await aceiteDaIntegracao();
      if (aceInst) return aceInst;
      return { resultado: 'pass', motivo: 'verify instável (infra): timeout ou carga; a suíte passou rodando sozinha', inicio, run, detalhes, motores: motoresDoBuild(c.runs, tarefas.map((x) => `dev-${x.n}`), team) };
    }
    // De novo com carga e só em teste alheio: a máquina segue sem fôlego (outras suítes, devs rodando testes). Não é do dev:
    // erro de infra, o hub espera e retoma o estágio (retomar-infra), sem gap.
    if (deCarga(v2)) {
      const arqs = extrairFalhas(textoDe(v2)).arquivos.slice(0, 5).join(', ');
      evento(repo, { slug: p.slug, tipo: 'verify_infra', estagio: 'build', falhas: ['carga reexecutada'], arquivos: extrairFalhas(textoDe(v2)).arquivos.slice(0, 20), run, motivo: 'sinais de carga duas vezes' });
      return { resultado: 'erro', motivo: `infra: verify da integração falhou duas vezes com sinais de carga (timeout de worker) só em testes que os devs não tocaram (${arqs}); log: ${v2.log || ''}`, inicio, run, detalhes };
    }
    vf = v2;
  }
  if (vf.status === 'timeout') return { resultado: 'erro', ambiente: true, motivo: 'verify da integração estourou o tempo', inicio, run, detalhes };
  if (vf.status === 'fail') {
    const falhas = falhasDoLog(vf.completa || vf.saida, 5, c.integracao);
    if (falhasIsolaveis(falhas)) {
      const isolado = comTravaDeVerify(() => reverificarIsolado(c.integracao, falhas, team, join(runDirDe(c, run, 'integracao'), 'verify-isolado.log')), { desligada: team.verify?.trava === false, esperaMaxS: team.verify?.espera_s, tetoS: team.verify?.timeout_s || 600 }).valor;
      if (isolado.status === 'timeout') return { resultado: 'erro', ambiente: true, motivo: 'verify isolado estourou o tempo', inicio, run, detalhes };
      if (isolado.status === 'instavel') {
        const nomes = falhas.map((f) => f.nome);
        // E1: falha só em teste que o dev não tocou e que passa sozinho é infra, não reprovação do código.
        const classe = arquivosMudados(c.integracao, p.base).length && falhas.every((f) => !arquivosMudados(c.integracao, p.base).includes(f.arquivo)) ? 'infra' : 'instavel';
        evento(repo, { slug: p.slug, tipo: 'verify_instavel', estagio: 'build', falhas: nomes, run, classe });
        if (classe === 'infra') evento(repo, { slug: p.slug, tipo: 'verify_infra', estagio: 'build', falhas: nomes, arquivos: falhas.map((f) => f.arquivo), run });
        const aceInst = await aceiteDaIntegracao();
        if (aceInst) return aceInst;
        return { resultado: 'pass', motivo: `verify instável${classe === 'infra' ? ' (infra, teste que o dev não tocou)' : ''}: ${nomes.join('; ')}`, inicio, run, detalhes, motores: motoresDoBuild(c.runs, tarefas.map((x) => `dev-${x.n}`), team) };
      }
    }
    const donos = suspeitos.length ? suspeitos : ['*'];
    const gap = descricaoGapVerify(falhas, optsVerify?.cmd || team.verify.cmd, vf.saida, { log: vf.log, completa: vf.completa });
    const ev = gap.evidencia ? { evidencia: gap.evidencia, arquivo: gap.arquivo } : {};
    // Bug: o teste de reprodução está congelado e já passou sozinho (barraDoTipo). Verify que o cita pode estar reprovando o
    // próprio teste (tipos, lint): o dev não pode corrigi-lo aqui, então o gap diz a saída (vai na frente: o prompt corta o texto).
    const citaReproducao = ehBug(p) && p.reproducao?.teste && String(vf.completa || vf.saida || '').replace(/\\/g, '/').includes(p.reproducao.teste);
    const descricao = citaReproducao ? `O verify cita o teste de reprodução (${p.reproducao.teste}), que está congelado. ${DICA_REPRODUCAO}\n${gap.descricao}` : gap.descricao;
    return comDonos({ resultado: 'fail', motivo: gap.motivo, gaps: donos.map((dono) => ({ dono, descricao, ...ev, ...(falhas.length ? { falhas: gap.falhas } : {}) })), inicio, run, detalhes });
  }
  // E5/T8: suíte de aceite inteira na integração (team.qualidade), além do verify; regressão aponta a story dona do teste.
  const ace = await aceiteDaIntegracao();
  if (ace) return ace;
  // Suíte completa verde neste commit: aprovação e entrega reaproveitam (verify-reuso.mjs).
  if (plano) {
    // Marcas do hub (F5b): V de verify com o comando rodado e T `[wip]` dos devs que entregaram (a revisão as fecha).
    if (vi.status === 'pass' && !af?.cmd) marcasDoVerify(repo, p, { plano, fase, cmd: team.verify.cmd, log: relative(repo, join(runDirDe(c, run, 'integracao'), 'verify.log')).replaceAll('\\', '/'), run });
    marcasDoBuild(repo, p, { plano, fase, detalhes, run });
  }
  // Só a suíte completa vira verify_ok (o verify afetado da fase não prova o resto).
  const verify_ok = vi.status === 'pass' && integracaoLimpa && !af?.cmd ? { commit: head(c.integracao), arvore: git(c.integracao, ['rev-parse', 'HEAD^{tree}']), quando: agora(), duracao_s: vi.duracao_s ?? 0, estagio: 'build' } : undefined;
  return { resultado: 'pass', motivo: `${tarefas.length} dev(s) integrados; verify: ${vi.status}`, ...(verify_ok ? { verify_ok } : {}), inicio, run, detalhes, motores: motoresDoBuild(c.runs, tarefas.map((x) => `dev-${x.n}`), team) };
}

// ---------------------------------------------------------------- review / e2e / document
/** Reviewer ou tester que reprovou e apontou gaps: o resultado vale como reprovação, mesmo com status "bloqueado". */
const reprovouComGaps = (papel, r) => ['reviewer', 'tester', 'gerente', 'arquiteto'].includes(papel) && r?.veredito === 'reprovado' && Array.isArray(r.gaps) && r.gaps.length > 0;

// extra.nome: agente com id próprio no mesmo papel (lente); extra.run: run já escolhido; extra.pastaDividida: outros
// agentes usam a integração agora, e o fim desta sessão não encerra os processos deles.
export async function agenteUnico(repo, p, team, papel, montarPrompt, extra = {}) {
  const c = caminhos(repo, p.slug);
  const inicio = agora();
  const t = p.tentativa_build;
  const nome = extra.nome || papel;
  const executarPapel = (run, complemento = '') => executarComRepeticao(repo, team, p, c, p.estagio, nome, run, (rr) => {
    const runDir = runDirDe(c, rr, nome);
    const basePrompt = montarPrompt({ c, runDir, resultado: join(runDir, 'resultado.json') });
    return {
      papel, nome, cwd: c.integracao, runDir, ptyId: `${p.slug}.${rr}.${nome}`, pastaDividida: !!extra.pastaDividida,
      prompt: complemento ? `${basePrompt}\n\n${complemento}` : basePrompt,
      // Conversa reaberta: o prompt é o mesmo (a re-revisão se basta); se ela não abrir, a sessão nova o recebe igual.
      ...(extra.retomar ? { retomar: extra.retomar, promptNovo: complemento ? `${basePrompt}\n\n${complemento}` : basePrompt } : {}),
      permissoes: { ...permBase(repo, team), escrita: [runDir, ...(extra.escrita || [])], mcp: team.mcp[papel] || [], ...(extra.rede ? { rede: extra.rede } : {}), ...(extra.origens ? { origens: extra.origens } : {}), ...(extra.permissoes || {}), ...(papel === 'tester' && team.e2e?.navegador_visivel === true ? { navegador_visivel: true } : {}) },
      ...(extra.urlDoApp ? { urlDoApp: extra.urlDoApp } : {}), ...(extra.poupar ? { poupar: extra.poupar } : {}), watchdog: team.watchdog, ...modeloDe(team, papel), aoTerminar: extra.aoTerminar, ...(extra.segredos?.length ? { segredos: extra.segredos, arquivoSegredos: extra.arquivoSegredos } : {}),
    };
  });
  let r = await executarPapel(extra.run || novoRun(c, p.estagio, t));
  if (r.ok && r.resultado?.status === 'bloqueado' && r.resultado.bloqueio_tipo === 'ambiente' && ['reviewer', 'tester'].includes(papel) && !reprovouComGaps(papel, r.resultado)) {
    const verifyDir = join(c.runs, `.verify-${p.estagio}-${t}-${process.pid}`);
    let verificacao = { saida: 'team.json sem verify configurado' };
    try {
      execFileSync('git', ['worktree', 'add', '--detach', verifyDir, 'HEAD'], { cwd: c.integracao, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      verificacao = await rodarVerifyAsync(verifyDir, team.verify || {});
    } catch (e) { verificacao = { saida: String(e.stderr || e.message) }; }
    finally {
      try { execFileSync('git', ['worktree', 'remove', '--force', verifyDir], { cwd: c.integracao, windowsHide: true, stdio: 'ignore' }); } catch { /* worktree não criado ou já removido */ }
      try { rmSync(verifyDir, { recursive: true, force: true }); } catch { /* best-effort */ }
    }
    const linhas = String(verificacao.completa || verificacao.saida || '').split(/\r?\n/).slice(-60).join('\n');
    const bloco = `## Verify rodado pelo hub\n\nStatus: ${verificacao.status || 'erro'}\n\n\`\`\`\n${linhas}\n\`\`\``;
    r = await executarPapel(novoRun(c, p.estagio, t), bloco);
  }
  const run = r.run;
  if (!r.ok) return { resultado: paraEstagio(r) ? 'erro' : 'fail', motivo: comNegacao(`${nome}: ${r.erro}`, r), inicio, run, gaps: [] };
  // Reprovou com gaps: o veredito e os gaps valem, qualquer que seja o status (D-29). Sem eles, bloqueado é agente bloqueado.
  if (r.resultado.status === 'bloqueado' && !reprovouComGaps(papel, r.resultado)) return { resultado: 'erro', motivo: comNegacao(`${nome} bloqueado: ${r.resultado.bloqueio || r.resultado.resumo}`, r), resultado_agente: r.resultado, inicio, run };
  return { r: r.resultado.status === 'bloqueado' ? { ...r.resultado, status: 'ok' } : r.resultado, inicio, run };
}

/**
 * Um revisor no motor escolhido pelo hub. O motor de sempre é o reserva, se não estiver em pausa: se o escolhido falhar
 * (API, não abre, cai, estoura o tempo), a revisão é refeita nele em vez de parar a demanda por causa de um motor que o
 * dono não pediu. O que não abre ou cai entra em pausa, para as próximas revisões não pagarem de novo.
 */
async function revisor(repo, p, team, motor, montarPrompt, extra) {
  const padrao = motorDe(team, 'reviewer');
  if (motor === padrao) return agenteUnico(repo, p, team, 'reviewer', montarPrompt, extra);
  const temReserva = !motorForaDoAr(repo, padrao, modeloDe(team, 'reviewer').modelo, team);
  const cruzado = { ...team, motores: { ...team.motores, reviewer: motor, ...(temReserva ? { reserva: padrao } : {}) } };
  const a = await agenteUnico(repo, p, cruzado, 'reviewer', montarPrompt, extra);
  if (a.r || a.resultado !== 'erro' || !temReserva || /bloqueado:|api do modelo/.test(a.motivo)) return a;
  if (!/tempo_maximo/.test(a.motivo)) marcarForaDoAr(repo, motor, a.motivo, null, { modelo: modeloDe(cruzado, 'reviewer').modelo, team: cruzado });
  return agenteUnico(repo, p, team, 'reviewer', montarPrompt, { ...extra, run: null, retomar: null });
}

/**
 * Revisão: conformidade sempre (agente `reviewer`); em demanda grande ou sensível, as lentes em paralelo (`reviewer-<lente>`).
 * Em rodadas (rodadas.mjs): a 1ª é completa e os gaps viram a checklist; da 2ª em diante só a conformidade roda, conferindo
 * a checklist e o delta desde a última rodada (a lente de segurança volta só se o delta tocar área protegida). Gap novo
 * fora do delta e sem critério em falha é rebaixado a sugestão. Reprovou na última rodada do teto: bloqueado, para o dono.
 */
export async function review(repo, p, team) {
  const c = caminhos(repo, p.slug);
  const solto = foraDaBranch(c.integracao, p.branch);
  if (solto) return { resultado: 'erro', motivo: solto, inicio: agora() };
  encerrarProcessosEm(c.integracao); // sobras de estágio anterior seguram arquivos (EPERM)
  const tarefas = lerTarefas(repo, p.slug);
  const devs = tarefas.map((t) => `dev-${t.n}`);
  const licoes = licoesDaDemanda(repo, p.slug, team);
  const commit_revisado = head(c.integracao);
  // Plano.html (F5b): o reviewer responde um item por A da fase; o hub grava os ids no run para recusar o resultado a que faltar algum.
  const { plano, fase } = planoEFase(repo, p);
  const criteriosPlano = plano ? aceitesDaFase(plano, fase) : [];
  const doBuild = motoresDoBuild(c.runs, devs, team);
  const disponiveis = motoresDisponiveis(repo, team);
  const escolhido = motorDoReviewer(team, doBuild, disponiveis);
  const estadoRev = lerRevisao(repo, p.slug);
  const rodada = estadoRev.rodada + 1;
  // Re-review só com o delta legível (commit anterior ainda existe); sem ele, a rodada é completa.
  const delta = rodada > 1 && estadoRev.commit_revisado ? deltaDe(c.integracao, estadoRev.commit_revisado) : null;
  const reRevisao = !!delta;
  const desde = reRevisao ? estadoRev.commit_revisado : baseDoDiff(c.integracao, p.base);
  // Área protegida tocada (freios.mjs): enxame no automático e a lista no prompt de cada revisor.
  // Sem como comparar (git falhou), conta como tocado: o enxame roda (falha fechada).
  const doDiff = protegidosDaBranch(c.integracao, baseDoDiff(c.integracao, desde), 'HEAD', team, repo);
  const protegidos = doDiff || [];
  const tocaProtegido = doDiff === null || protegidos.length > 0;
  const lentes = reRevisao ? (tocaProtegido ? ['seguranca'] : [])
    : deveEnxamear(team, tamanhoDoDiff(c.integracao, baseDoDiff(c.integracao, p.base), p.slug), tocaProtegido) ? lentesDoEnxame(team) : [];
  const run = novoRun(c, p.estagio, p.tentativa_build);
  const dividida = lentes.length > 0;
  // Re-revisão: reabre a conversa do reviewer anterior (a conformidade; as lentes ficam como estão). Os devs respondem por
  // item em `itens`; o reviewer confere. Só vale a rodada do build que acabou de entregar.
  const motorConformidade = motorDaLente(team, 0, escolhido, disponiveis);
  const decR = reRevisao ? await decidirRetomada(repo, p.slug, team, 'reviewer', { motor: motorConformidade, cwd: c.integracao, confere: (x) => x.rodada === estadoRev.rodada && x.commit === estadoRev.commit_revisado }) : { retomar: null };
  const respostasDev = { ...(reRevisao ? respostasDosPapeis(p) : {}), ...(reRevisao && team.sessoes?.retomar !== false
    ? Object.fromEntries(Object.entries(lerSessoes(repo, p.slug)).filter(([dev, x]) => /^dev-\d+$/.test(dev) && x.rodada === p.tentativa_build && Array.isArray(x.itens) && x.itens.length).map(([dev, x]) => [dev, x.itens]))
    : {}) };
  // A lente de arquitetura recebe a seção Arquitetura da visão (VISION.md do checkout principal, escrito pelo dono).
  const arquitetura = lentes.includes('arquitetura') ? lerVisao(repo)?.secoes?.arquitetura || '' : '';
  // E5/T5: a lente de arquitetura é do papel arquiteto e recebe também o JSON da lei e as ADRs.
  const lei = lentes.includes('arquitetura') ? contextoDoArquiteto(c.integracao) : null;
  const checklist = estadoRev.checklist.filter(itemAberto);
  const orientacao = lerOrientacao(repo, p);
  // Erro numa lente (disco, EPERM) vira resultado de infra dela: as outras são aguardadas antes de o estágio soltar a trava.
  const res = await emLotes([null, ...lentes].map((lente, i) => ({ lente, i })), Math.max(1, loteDoPapel(team, 'reviewer') || 1), async ({ lente, i }) => {
    const nome = lente ? `reviewer-${lente}` : 'reviewer';
    const ficha = { nome, lente: lente || 'conformidade' };
    try {
      const montar = ({ resultado }) => {
        const o = { slug: p.slug, wt: c.integracao, spec: c.spec, base: desde, tarefas, licoes, dividida, resultado, protegidos, arquitetura, lei, orientacao, criteriosPlano, fase, plano };
        if (!lente) gravarIdsDoPlano(dirname(resultado), criteriosPlano);
        return lente ? promptLente(lente, o) : promptReviewer({ ...o, base: desde, rodada: reRevisao ? rodada : 1, desde: reRevisao ? desde : null, checklist, respostasDev, criteriosPlano, fase, bug: /^bug/.test(p.adw || '') });
      };
      const extra = { nome, run, pastaDividida: dividida, ...(!lente && decR.retomar ? { retomar: decR.retomar } : {}) };
      const a = lente === 'arquitetura' ? await agenteUnico(repo, p, team, 'arquiteto', montar, extra) : await revisor(repo, p, team, motorDaLente(team, i, escolhido, disponiveis), montar, extra);
      if (lente === 'arquitetura' && a.r) a.r = { ...a.r, gaps: gapsDe(a.r).map((g) => (g && typeof g === 'object' && g.regra ? { ...g, descricao: `${g.descricao || ''} (regra: ${g.regra})` } : g)) };
      return { ...a, ...ficha, motor: motorUsado(runDirDe(c, a.run, nome)) };
    } catch (e) { return { ...ficha, resultado: 'erro', motivo: `infra: ${nome}: ${e.message}`, inicio: agora(), run, motor: null }; }
  });
  if (dividida) encerrarProcessosEm(c.integracao); // sobras das lentes
  const a = res[0];
  // Lente que não entregou nunca aprova por omissão: a revisão inteira para (infra, ou agente bloqueado).
  const semResultado = res.find((x) => !x.r && (x.lente !== 'conformidade' || x.resultado === 'erro'));
  if (semResultado) return { resultado: 'erro', motivo: semResultado.motivo, inicio: a.inicio, run: semResultado.run };
  // E5/T9: o veredito do arquiteto (lente de arquitetura) fica no registro; a rubrica de entrega o lê, o approve não roda revisão.
  for (const x of res.filter((y) => y.lente)) evento(repo, { slug: p.slug, tipo: 'revisao_lente', lente: x.lente, fase, estagio: 'review', veredito: x.r?.veredito || null, gaps: gapsDe(x.r).length, run: x.run });
  const motores = [...new Set(res.map((x) => x.motor).filter(Boolean))].sort();
  const fecho = { inicio: a.inicio, run: a.run, commit_revisado, motores };
  if (a.r) guardarSessaoDoRun(repo, p.slug, team, 'reviewer', { runDir: runDirDe(c, a.run, 'reviewer'), resultado: a.r }, { cwd: c.integracao, rodada, extra: { commit: commit_revisado } });
  if (!a.r) return { ...fecho, resultado: a.resultado, motivo: a.motivo, gaps: a.gaps };
  if (escolhaAutomatica(team) && doBuild.includes(a.motor)) {
    anexarJsonl(join(runDirDe(c, a.run, 'reviewer'), 'eventos.jsonl'), { tipo: 'revisao_mesmo_motor', motor: a.motor });
    evento(repo, { slug: p.slug, tipo: 'revisao_mesmo_motor', estagio: 'review', tentativa: p.tentativa_build, run: a.run, motor: a.motor });
  }
  guardarLicoes(repo, team, a.r.licoes, { slug: p.slug, run: a.run, papel: 'reviewer' }, runDirDe(c, a.run, 'reviewer'));
  const itens = (a.r.itens || []).length;
  // Re-review: a checklist conferida e os gaps novos filtrados pelo delta; o rebaixado vira sugestão, com o motivo.
  // Rodada > 1 sem delta legível foi revisão completa: a checklist também é conferida, sem rebaixar nada.
  let conf = a.r;
  const completa = !reRevisao && rodada > 1 && estadoRev.checklist.length > 0;
  if (reRevisao || completa) {
    const f = conferirRodada(estadoRev, a.r, { delta, rodada, wt: c.integracao, completa });
    for (const x of f.rebaixados) evento(repo, { slug: p.slug, tipo: 'gap_rebaixado', estagio: 'review', rodada, run: a.run, dono: x.dono, texto: x.texto, evidencia: x.evidencia, motivo: x.motivo });
    conf = { ...a.r, gaps: f.gaps, veredito: f.gaps.length || falhasDe(a.r) ? 'reprovado' : 'aprovado', sugestoes: [...itensDe(a.r.sugestoes), ...f.rebaixados.map((x) => ({ texto: x.texto, evidencia: x.evidencia }))] };
  }
  let resultado; let motivo; let gaps = []; let sugestoes;
  if (lentes.length) {
    const cons = consolidar(res.map((x) => (x.lente === 'conformidade' ? { lente: x.lente, resultado: conf } : { lente: x.lente, resultado: x.r })), devs);
    const quem = res.map((x) => x.lente).join(', ');
    eventosDePromovidas(repo, p.slug, rodada, a.run, cons.promovidas);
    sugestoes = [...cons.sugestoes, ...(reRevisao ? sugestoesDe(conf).slice(MAX_SUGESTOES) : [])];
    gaps = cons.gaps;
    resultado = cons.aprovado ? 'pass' : 'fail';
    motivo = cons.aprovado ? `revisão aprovada (${itens} itens; lentes: ${quem})` : `revisão reprovada: ${gaps.length} gap(s)${cons.cortados ? ` e mais ${cons.cortados} além do limite, fora da lista` : ''} (lentes: ${quem})`;
  } else {
    // W4d (LB7): sugestão que descreve crash é promovida a gap pelo hub (o reviewer único também).
    const pr = promoverCrashes(sugestoesDe(conf));
    eventosDePromovidas(repo, p.slug, rodada, a.run, pr.gaps);
    sugestoes = pr.sugestoes;
    const falhas = falhasDe(conf);
    const meus = [...gapsDe(conf), ...pr.gaps];
    if (conf.veredito === 'aprovado' && !falhas && !meus.length) { resultado = 'pass'; motivo = `revisão aprovada (${itens} itens)`; }
    else {
      gaps = (meus.length ? meus : [gapGenerico(conf)]).map((g) => mascararGap(g, devs));
      resultado = 'fail'; motivo = `revisão reprovada: ${gaps.length} gap(s)`;
    }
  }
  try { gravarSugestoes(repo, p.slug, a.run, sugestoes, { somar: rodada > 1 }); } catch (e) { evento(repo, { slug: p.slug, tipo: 'sugestoes', erro: e.message }); }
  // Checklist: todo gap sem item (rodada 1, lente, regressão, critério em falha sem detalhe) vira K; cada gap leva o id
  // do seu item para o prompt do dev.
  const comItem = () => gaps.map((g) => (g.item ? g : { ...g, item: itemDoGap(estadoRev, g) })).map(({ item, ...g }) => (item ? { ...g, item } : g));
  gaps = comItem();
  anexarGaps(estadoRev, gaps.filter((g) => !g.item), { origem: 'review', rodada });
  gaps = comItem();
  estadoRev.rodada = rodada;
  estadoRev.commit_revisado = commit_revisado;
  estadoRev.rubrica = rubricaDe(estadoRev, conf, sugestoes);
  try { gravarRevisao(repo, p.slug, estadoRev); gravarRubrica(repo, p.slug, estadoRev.rubrica); } catch (e) { evento(repo, { slug: p.slug, tipo: 'revisao', erro: e.message }); }
  if (plano) {
    // Marcas do hub (F5b): A pelo item do reviewer; T `[x]` no pass (commit do dono + verify da integração); reprovação devolve `[f]`/`[wip]`.
    marcasDoReview(repo, p, { plano, fase, resultado, itens: conf.itens, run: a.run, verifyPassou: !!p.verify_ok?.commit && p.verify_ok.commit === commit_revisado });
    if (resultado === 'fail') devolverReprovados(repo, p, { plano, fase, gaps, run: a.run });
  }
  const rodadaTxt = rodada > 1 ? ` · rodada ${rodada}` : '';
  if (resultado === 'pass') return { ...fecho, resultado, motivo: `${motivo}${rodadaTxt}` };
  const max = (Number.isInteger(team.revisao?.max_rodadas) && team.revisao.max_rodadas > 0 ? team.revisao.max_rodadas : 3) + (p.rodadas_extra || 0);
  if (rodada >= max) {
    const abertos = estadoRev.checklist.filter(itemAberto);
    return { ...fecho, resultado: 'fail', gaps, teto: { rodada, max, abertos: abertos.length }, motivo: `teto de rodadas de revisão (${max}): ${abertos.length} item(ns) aberto(s) na checklist (${abertos.slice(0, 8).map((k) => k.id).join(', ')}); a decisão é do dono` };
  }
  return { ...fecho, resultado, motivo: `${motivo}${rodadaTxt}`, gaps };
}

/** W4d: um evento por gap que o hub promoveu de sugestão (crash por entrada externa). */
function eventosDePromovidas(repo, slug, rodada, run, promovidas) {
  for (const g of promovidas || []) evento(repo, { slug, tipo: 'gap_promovido', estagio: 'review', rodada, run, lente: g.lente, motivo: 'crash', texto: g.descricao.slice(0, 300), evidencia: g.evidencia });
}

/** Sugestões de um resultado (texto ou objeto), limpas. */
function sugestoesDe(r) {
  return itensDe(r.sugestoes).map((s) => ({ lente: 'conformidade', texto: limparTexto(typeof s === 'string' ? s : s?.texto, 600), evidencia: limparTexto(s?.evidencia, 300) })).filter((s) => s.texto);
}

function matarArvore(proc) {
  if (!proc?.pid) return;
  if (process.platform === 'win32') { try { execFileSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); } catch { /* já saiu */ } }
  else { try { process.kill(-proc.pid, 'SIGTERM'); } catch { proc.kill(); } }
}

async function esperarHealth(url, timeoutS) {
  const fim = Date.now() + timeoutS * 1000;
  while (Date.now() < fim) {
    const r = await sondarSaude(url);
    if (r.ok) return true;
    if (/recusado/.test(r.erro || '')) return false; // URL fora de localhost: não espera
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

/**
 * Modo delta do tester (F6): depois de um e2e reprovado, `refazer` são os critérios que falharam (e os `[f]` do plano) e
 * `relance` os outros. Sem critério falho gravado, ou com `volta_seletiva: false`, o e2e roda por inteiro como sempre.
 */
export function deltaDoE2e(p, team, plano, fase) {
  if (team.volta_seletiva === false || !p.ultimos_criterios_falhos?.length) return null;
  const doPlano = plano ? itensDaFase(plano, fase).filter((i) => i.tipo === 'aceite' && i.status === '[f]').map((i) => i.id) : [];
  const refazer = [...new Set([...p.ultimos_criterios_falhos, ...doPlano])];
  const todos = [...new Set([...(p.ultimos_criterios_ok || []), ...(plano ? aceitesDaFase(plano, fase).map((x) => x.id) : [])])];
  return { refazer, relance: todos.filter((id) => !refazer.includes(id)) };
}

/**
 * D-10: quando o app do e2e é o próprio Estúdio, ele só abre com o token (`?t=`). O Estúdio da integração registra o
 * endereço em .agy-sdlc/estudio-servidor.json; o hub entrega esse endereço ao tester e esconde o token do resto
 * (log, resultado). Devolve { url, token } ou null (app que não é o Estúdio, ou registro que não é desta subida).
 */
export async function urlDoEstudio(dir, porta, desdeMs) {
  const arq = join(dir, '.agy-sdlc', 'estudio-servidor.json');
  for (let i = 0; i < 10; i++) {
    try {
      if (statSync(arq).mtimeMs >= desdeMs - 2000) {
        const reg = lerJson(arq, {});
        const u = new URL(String(reg.url || ''));
        const token = u.searchParams.get('t');
        if (/^[0-9a-f]{48}$/.test(token || '') && Number(u.port) === Number(porta)) return { url: u.href, token };
      }
    } catch { /* sem registro ainda */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  return null;
}

/** Troca o token por *** no que o tester devolveu (resultado, motivo), para ele não ir a gap, log nem resultado.json. */
export function ocultarToken(a, token, arquivo = null) {
  if (!token || !a) return a;
  // run e inicio são do hub, não do agente: o caminho do run depende deles.
  const limpo = { ...objetoSemSegredos(a, [token]), ...(a.run !== undefined ? { run: a.run } : {}), ...(a.inicio !== undefined ? { inicio: a.inicio } : {}) };
  if (arquivo && a.r && existsSync(arquivo)) { try { writeFileSync(arquivo, JSON.stringify(limpo.r, null, 2) + '\n'); } catch { /* sem reescrever */ } }
  return limpo;
}

export async function e2e(repo, p, team) {
  const inicio = agora();
  // F38: sem run.cmd (biblioteca, sem app) o e2e é a conferência por execução: suíte de aceite e exemplo de uso do README, sem app nem navegador.
  if (!team.run?.cmd) return e2eSemApp(repo, p, team, inicio);
  const c = caminhos(repo, p.slug);
  const prep = await prepararWorktree(repo, c.integracao, team);
  if (!prep.ok) return { resultado: 'erro', motivo: prep.erro, inicio };
  encerrarProcessosEm(c.integracao); // app de e2e anterior ou servidor esquecido ainda de pé
  let commitTestado = null; // o commit que este e2e testa: lido antes de subir o app, é o que a aprovação grava
  try { commitTestado = head(c.integracao); } catch { /* sem commit legível: a aprovação não é gravada */ }
  // E1: conta de teste (e2e.conta, só nomes de variável). Configurada e sem valor: pedido ao orquestrador, não bloqueio do agente.
  const conta = resolverConta(repo, team);
  if (conta.configurada && !conta.ok) return { resultado: 'erro', pedido_conta: true, motivo: `e2e.conta do team.json não está pronta: ${conta.erros.concat(conta.faltando.length ? [`faltam as variáveis ${conta.faltando.join(', ')} (ambiente ou ${team.e2e?.conta?.env_arquivo || '.env'})`] : []).join('; ')}`, inicio };
  if (conta.ok && conta.seed) {
    const s = spawnSync(conta.seed, { cwd: c.integracao, shell: true, encoding: 'utf8', timeout: (team.e2e?.seed_timeout_s || 300) * 1000, windowsHide: true, env: envSemEstudio() });
    evento(repo, { slug: p.slug, tipo: 'e2e_seed', status: s.status === 0 ? 'ok' : 'falhou', codigo: s.status });
  }
  let reserva;
  try { reserva = await reservarPortaDoApp(repo, p.slug, team.run); } catch (e) { return { resultado: 'erro', motivo: e.message, inicio }; }
  const port = reserva.porta;
  const cmd = team.run.cmd.replaceAll('{port}', String(port));
  const url = (team.run.health || `http://127.0.0.1:${port}/`).replaceAll('{port}', String(port));
  const origens = origensPermitidas([url, ...origensDoE2e(team)]);
  const run = novoRun(c, 'e2e', p.tentativa_build);
  const soltosAntes = naoRastreados(c.integracao); // F32: o que já estava solto antes do e2e não é do e2e
  const appDir = runDirDe(c, run, 'app');
  mkdirSync(appDir, { recursive: true });
  const appLog = createWriteStream(join(appDir, 'app.log'), { flags: 'a' });
  const subirApp = () => {
    const proc = spawn(cmd, { cwd: c.integracao, shell: true, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32', env: { ...envSemEstudio(), AGY_ESTUDIO_MODO_TESTE: '1' } }); // G5: o Estúdio do e2e sobe sem terminal nem orquestrador
    proc.stdout?.pipe(appLog, { end: false }); proc.stderr?.pipe(appLog, { end: false });
    return proc;
  };
  const subiuEm = Date.now();
  let app = subirApp();
  const poupar = () => [app.pid]; // o app é do estágio: o fim (ou a troca) da sessão do tester não o encerra
  let sentinela;
  let estudio = null; // D-10
  /** O que o tester precisa ver e não pode ficar nos arquivos do run: uma lista só para os dois lançamentos e para a varredura. */
  const segredosDoE2e = () => [estudio?.token, conta.ok ? conta.senha : null].filter(Boolean);
  // Valor curto casaria com texto comum e estragaria o JSON do run.
  const segredosVarridos = () => segredosDoE2e().filter((s) => s.length >= 6);
  /** O resultado do tester (e o resultado.json) sem os segredos: ele vira motivo, gap e registro fora da pasta do run. */
  const ocultarSegredos = (a) => segredosVarridos().reduce((x, s) => ocultarToken(x, s, join(runDirDe(c, x.run, 'tester'), 'resultado.json')), a);
  const arquivoSegredos = join(repo, '.agy-sdlc', 'segredos', `${p.slug}-${run}-tester.txt`);
  try {
    if (!(await esperarHealth(url, team.run.timeout_s || 60))) return { resultado: 'erro', motivo: `app não respondeu em ${url} (cmd: ${cmd})`, inicio };
    // Saúde ok com o comando morto com erro: quem respondeu é outro programa. (Código 0 é de quem sobe em segundo plano, como o docker.)
    if (app.exitCode) return { resultado: 'erro', motivo: `app não respondeu em ${url}: o comando terminou com o código ${app.exitCode}, e outro programa atende nesse endereço (cmd: ${cmd})`, inicio };
    estudio = await urlDoEstudio(c.integracao, port, subiuEm); // D-10: o Estúdio como app do e2e só abre com o token
    sentinela = sentinelaDoApp({ url, intervaloS: team.infra?.sentinela_s || 10, arquivo: join(appDir, 'app.jsonl') });
    const tarefas = lerTarefas(repo, p.slug);
    const { plano, fase } = planoEFase(repo, p);
    const aceites = plano ? aceitesDaFase(plano, fase) : [];
    const comandos = { aceite: qualidadeDoTeam(team)?.cmd || null, pasta: qualidadeDoTeam(team)?.pasta || null };
    const provadosPorTeste = aceites.filter((x) => x.prova && x.prova !== 'tela').map((x) => x.id);
    const criteriosDoPrompt = textoDosCriterios(aceites, fase);
    const orientacao = lerOrientacao(repo, p);
    const tmp = join(runDirDe(c, run, 'tester'), 'tmp');
    mkdirSync(tmp, { recursive: true });
    const delta = deltaDoE2e(p, team, plano, fase);
    const montarPrompt = ({ c: cc, runDir, resultado }, notaQueda = '') => promptTester({ slug: p.slug, repo, wt: cc.integracao, spec: cc.spec, url: estudio?.url || url, criterios: criteriosDoPrompt, tarefas, licoes: licoesDaDemanda(repo, p.slug, team), resultado, orientacao, tmp: join(runDir, 'tmp'), notaQueda, delta, provadosPorTeste, comandos, conta: conta.ok ? conta : null });
    let a = await agenteUnico(repo, p, team, 'tester', (o) => montarPrompt(o),
      { run, escrita: [tmp], urlDoApp: url, poupar, origens, segredos: segredosDoE2e(), arquivoSegredos, aoTerminar: (runDir) => guardarPlaywright(c.integracao, runDir, segredosVarridos()) });
    a = ocultarSegredos(a);
    if (!a.r && a.resultado === 'erro' && a.resultado_agente?.status === 'bloqueado' && ehPedidoDeLogin(`${a.resultado_agente.bloqueio || ''} ${a.resultado_agente.resumo || ''} ${a.motivo || ''}`)) return { ...a, pedido_conta: true };
    if (!a.r) return a;
    let voltou = sentinela.quedas() > 0 && await esperarHealth(url, 1);
    // App que morreu de vez: sobe de novo uma vez antes de avisar o tester (SPEC C3).
    if (sentinela.quedas() > 0 && !voltou && app.exitCode !== null) {
      app = subirApp();
      voltou = await esperarHealth(url, team.run.timeout_s || 60);
    }
    if (voltou) {
      const hora = new Date(sentinela.primeiraQueda() || Date.now()).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
      a = await agenteUnico(repo, p, team, 'tester', (o) => montarPrompt(o, `O app caiu às ${hora} e voltou; refaça os critérios depois desse horário.`),
        { run, escrita: [tmp], urlDoApp: url, poupar, origens, segredos: segredosDoE2e(), arquivoSegredos, aoTerminar: (runDir) => guardarPlaywright(c.integracao, runDir, segredosVarridos()) });
      a = ocultarSegredos(a);
      if (!a.r) return a;
    }
    // F5: sem nenhuma chamada de ferramenta de teste no run, o e2e não exercitou o app: erro (relança), não falha de código.
    if (!execucoesDoTester(runDirDe(c, a.run, 'tester'))) {
      evento(repo, { slug: p.slug, tipo: 'e2e_sem_execucao', run: a.run });
      return { resultado: 'erro', sem_execucao: true, motivo: MOTIVO_SEM_EXECUCAO, inicio: a.inicio, run: a.run };
    }
    guardarLicoes(repo, team, a.r.licoes, { slug: p.slug, run: a.run, papel: 'tester' }, runDirDe(c, a.run, 'tester'));
    const criterios = a.r.criterios || [];
    const falhas = criterios.filter((x) => x.status === 'falha' && !criterioDeAmbiente(x, sentinela.quedas()));
    const falhasAmbiente = criterios.filter((x) => x.status === 'falha' && criterioDeAmbiente(x, sentinela.quedas()));
    if (falhasAmbiente.length && !falhas.length) return { resultado: 'erro', ambiente: true, motivo: 'e2e: app em falha durante o tester', inicio: a.inicio, run };
    const naoExecutados = (a.r.criterios || []).filter((x) => x.status === 'nao_executado');
    if (!falhas.length && naoExecutados.length) return { resultado: 'fail', ambiente: true, so_ambiente: true, motivo: `e2e não executado por ambiente: ${naoExecutados.map((x) => x.id).join(', ')}`, inicio: a.inicio, run: a.run };
    if (a.r.veredito === 'aprovado' && !falhas.length) {
      marcasDoE2e(repo, p, { plano, fase, resultado: 'pass', criterios, run: a.run });
      return { resultado: 'pass', motivo: `e2e ${a.r.placar || 'aprovado'}`, inicio: a.inicio, run: a.run, ...(commitTestado ? { commit: commitTestado } : {}) };
    }
    const gaps = (a.r.gaps || []).length ? a.r.gaps : falhas.map((f) => ({ dono: '*', criterio: String(f.id), descricao: `critério ${f.id} falhou: ${f.observado}` }));
    if (plano) { marcasDoE2e(repo, p, { plano, fase, resultado: 'fail', criterios, run: a.run }); devolverReprovados(repo, p, { plano, fase, gaps, run: a.run, por: 'tester' }); }
    return { resultado: 'fail', motivo: `e2e reprovado ${a.r.placar || ''}`.trim(), gaps, inicio: a.inicio, run: a.run, criterios_falhos: falhas.map((f) => String(f.id)), criterios_ok: criterios.filter((x) => x.status === 'ok').map((x) => String(x.id)) };
  } finally {
    await sentinela?.parar();
    appLog.end();
    matarArvore(app);
    encerrarProcessosEm(c.integracao); // filhos do app (next dev) que sobrevivem ao shell
    reserva.soltar();
    // Sobra (agente que nem rodou até o fim): vai para o último run do e2e.
    if (existsSync(join(c.integracao, '.playwright-mcp'))) {
      const ultimo = readdirSync(c.runs).filter((d) => d.startsWith(`e2e-${p.tentativa_build}`)).sort().pop();
      guardarPlaywright(c.integracao, join(c.runs, ultimo || `e2e-${p.tentativa_build}`, 'tester'), segredosVarridos());
    }
    // F19: vídeo, trace e screenshot que o Playwright (ou o comando do tester) largou na raiz da integração vão para o run do e2e.
    try {
      const ultimoE2e = readdirSync(c.runs).filter((d) => d.startsWith(`e2e-${p.tentativa_build}`)).sort().pop();
      const mv = guardarArtefatosDeE2e(c.integracao, join(c.runs, ultimoE2e || `e2e-${p.tentativa_build}`, 'tester'), { ignorar: sujosDoPreparo(repo, c.integracao) });
      if (mv.movidos.length) evento(repo, { slug: p.slug, tipo: 'sobra_guardada', estagio: 'e2e', arquivos: mv.movidos.slice(0, 50), em: mv.destino });
    } catch { /* guardar é conforto: o document e o approve ainda guardam o que sobrar */ }
    // F32: arquivo que o tester criou solto na raiz (contraste.json), que não é de tarefa nem está no .gitignore, vai para o run do tester.
    try {
      const ultimoE2e = readdirSync(c.runs).filter((d) => d.startsWith(`e2e-${p.tentativa_build}`)).sort().pop();
      const planoDonos = planoEFase(repo, p).plano;
      const donos = arquivosDasTarefas(lerTarefas(repo, p.slug).map((t) => t.texto), (planoDonos?.fases || []).flatMap((f) => f.itens || []));
      const criados = criadosNaRaiz(soltosAntes, naoRastreados(c.integracao), donos);
      const mv = guardarSobras(c.integracao, criados, join(c.runs, ultimoE2e || `e2e-${p.tentativa_build}`, 'tester'), { ignorar: sujosDoPreparo(repo, c.integracao) });
      if (mv.movidos.length) evento(repo, { slug: p.slug, tipo: 'sobra_guardada', estagio: 'e2e', origem: 'criado_no_e2e', arquivos: mv.movidos.slice(0, 50), em: mv.destino });
    } catch { /* guardar é conforto */ }
    // G6/G7: o token não fica em nada do run (traces, snapshots, console, logs do app) nem no arquivo da sessão TUI.
    // A senha da conta de teste também: antes só o token era varrido, e sem Estúdio como app nem o arquivo de segredos saía.
    if (segredosDoE2e().length) {
      for (const d of readdirSync(c.runs).filter((x) => x.startsWith(`e2e-${p.tentativa_build}`))) varrerSegredos(join(c.runs, d), segredosVarridos());
      removerArquivoDeSegredos(arquivoSegredos);
    }
  }
}

/** Os critérios da fase para o pedido do tester, com a forma de prova que o plano deu a cada um. */
const textoDosCriterios = (aceites, fase) => (aceites.length ? `critérios do plano${fase !== null ? ` (fase ${fase}; confira só estes)` : ''}: ${aceites.map((x) => `${x.id}${x.prova ? ` [prova: ${x.prova}]` : ''} — ${x.texto}`).join('; ')}` : 'seção "Critérios de aceite"');

/** F38: e2e de projeto sem app. O tester roda a suíte e o exemplo de uso; a evidência aceita qualquer comando de execução. */
async function e2eSemApp(repo, p, team, inicio) {
  const c = caminhos(repo, p.slug);
  const prep = await prepararWorktree(repo, c.integracao, team);
  if (!prep.ok) return { resultado: 'erro', motivo: prep.erro, inicio };
  encerrarProcessosEm(c.integracao);
  let commitTestado = null;
  try { commitTestado = head(c.integracao); } catch { /* sem commit legível */ }
  const run = novoRun(c, 'e2e', p.tentativa_build);
  const soltosAntes = naoRastreados(c.integracao);
  const tmp = join(runDirDe(c, run, 'tester'), 'tmp');
  mkdirSync(tmp, { recursive: true });
  const { plano, fase } = planoEFase(repo, p);
  const aceites = plano ? aceitesDaFase(plano, fase) : [];
  const criterios = textoDosCriterios(aceites, fase);
  const orientacao = lerOrientacao(repo, p);
  const delta = deltaDoE2e(p, team, plano, fase);
  const comandos = { aceite: qualidadeDoTeam(team)?.cmd || null, pasta: qualidadeDoTeam(team)?.pasta || null, verify: team.verify?.cmd || null };
  try {
    // Sem app o tester não usa navegador: sem o MCP playwright nas permissões, a política e o aviso de negação não o mandam para lá.
    const a = await agenteUnico(repo, p, team, 'tester', ({ c: cc, resultado, runDir }) => promptTester({ slug: p.slug, wt: cc.integracao, spec: cc.spec, url: '', semApp: true, comandos, criterios, tarefas: lerTarefas(repo, p.slug), licoes: licoesDaDemanda(repo, p.slug, team), resultado, orientacao, tmp: join(runDir, 'tmp'), delta, conta: null }), { run, escrita: [tmp], origens: [], permissoes: { mcp: [], semApp: true } });
    if (!a.r) return a;
    if (!execucoesDoTester(runDirDe(c, a.run, 'tester'), { semApp: true })) {
      evento(repo, { slug: p.slug, tipo: 'e2e_sem_execucao', run: a.run, sem_app: true });
      return { resultado: 'erro', sem_execucao: true, motivo: MOTIVO_SEM_EXECUCAO, inicio: a.inicio, run: a.run };
    }
    guardarLicoes(repo, team, a.r.licoes, { slug: p.slug, run: a.run, papel: 'tester' }, runDirDe(c, a.run, 'tester'));
    const crit = a.r.criterios || [];
    const falhas = crit.filter((x) => x.status === 'falha');
    if (a.r.veredito === 'aprovado' && !falhas.length) {
      marcasDoE2e(repo, p, { plano, fase, resultado: 'pass', criterios: crit, run: a.run });
      return { resultado: 'pass', motivo: `e2e por execução (sem app) ${a.r.placar || 'aprovado'}`, inicio: a.inicio, run: a.run, ...(commitTestado ? { commit: commitTestado } : {}) };
    }
    const gaps = (a.r.gaps || []).length ? a.r.gaps : falhas.map((f) => ({ dono: '*', criterio: String(f.id), descricao: `critério ${f.id} falhou: ${f.observado}` }));
    if (plano) { marcasDoE2e(repo, p, { plano, fase, resultado: 'fail', criterios: crit, run: a.run }); devolverReprovados(repo, p, { plano, fase, gaps, run: a.run, por: 'tester' }); }
    return { resultado: 'fail', motivo: `e2e reprovado ${a.r.placar || ''}`.trim(), gaps, inicio: a.inicio, run: a.run, criterios_falhos: falhas.map((f) => String(f.id)), criterios_ok: crit.filter((x) => x.status === 'ok').map((x) => String(x.id)) };
  } finally {
    encerrarProcessosEm(c.integracao);
    try {
      const ultimo = readdirSync(c.runs).filter((d) => d.startsWith(`e2e-${p.tentativa_build}`)).sort().pop();
      const mv = guardarSobras(c.integracao, [...guardarArtefatosDeE2eLista(c.integracao), ...criadosNaRaiz(soltosAntes, naoRastreados(c.integracao))], join(c.runs, ultimo || `e2e-${p.tentativa_build}`, 'tester'), { ignorar: sujosDoPreparo(repo, c.integracao) });
      if (mv.movidos.length) evento(repo, { slug: p.slug, tipo: 'sobra_guardada', estagio: 'e2e', arquivos: mv.movidos.slice(0, 50), em: mv.destino });
    } catch { /* guardar é conforto */ }
  }
}

/**
 * O Playwright MCP grava snapshots, vídeo (.webm) e trace em <cwd>/.playwright-mcp mesmo com --output-dir:
 * move para o run do tester (evidência), empacota o trace em trace.zip e deixa a integração limpa.
 */
function guardarPlaywright(cwd, runDir, segredos = []) {
  const pw = join(cwd, '.playwright-mcp');
  if (!existsSync(pw)) return;
  const destino = join(runDir, 'playwright-mcp');
  try {
    mkdirSync(runDir, { recursive: true });
    if (existsSync(destino)) rmSync(destino, { recursive: true, force: true });
    renameSync(pw, destino);
    varrerSegredos(destino, segredos); // antes de empacotar: dentro do trace.zip o segredo não se acha mais
    empacotarEvidencias(destino);
  } catch { rmSync(pw, { recursive: true, force: true }); }
}

export async function documentar(repo, p, team) {
  const c = caminhos(repo, p.slug);
  const solto = foraDaBranch(c.integracao, p.branch);
  if (solto) return { resultado: 'erro', motivo: solto, inicio: agora() };
  encerrarProcessosEm(c.integracao); // sobras de estágio anterior seguram arquivos (EPERM)
  const orientacao = lerOrientacao(repo, p);
  // Demanda com gerente: o aceite, o build e a revisão do gerente ficam nos runs de cada fase.
  const fases = p.adw === 'enxame' ? fasesDe(repo, p.slug).map((f) => ({ id: f.id, runs: caminhos(repo, f.slug).runs })) : [];
  const quedas = (cc) => [...quedasDosAgentes(cc.runs), ...fases.flatMap((f) => quedasDosAgentes(f.runs).map((q) => ({ ...q, run: `${f.id}/${q.run}` })))];
  const a = await agenteUnico(repo, p, team, 'document', ({ c: cc, resultado }) =>
    promptDocument({ slug: p.slug, lentes: lerJsonl(join(repo, '.agy-sdlc', 'eventos.jsonl')).filter((e) => e.tipo === 'revisao_lente' && e.slug === p.slug), quedas: quedas(cc), fases, wt: cc.integracao, spec: cc.spec, base: baseDoDiff(cc.integracao, p.base), runsDir: cc.runs, resultado, orientacao }), { escrita: [join(c.integracao, 'docs')] });
  if (!a.r) return a;
  gerarCronograma(repo, join(c.integracao, 'docs', 'cronograma.md'));
  // Já revisado: daqui em diante só entra texto e imagem em docs/ (a entrega barra o resto).
  const cm = commitar(c.integracao, `docs(${p.slug}): progresso, decisões e cronograma`, { so: ehDocumento(c.integracao) });
  if (cm.fora.length) {
    // F19: o solto que não é de ninguém vai para a pasta do run (nunca apagado), senão a fase seguinte bloqueia por árvore suja.
    const sb = guardarSobras(c.integracao, cm.fora.filter(ehSobraMovivel), join(c.runs, a.run || 'document'), { ignorar: sujosDoPreparo(repo, c.integracao) });
    evento(repo, { slug: p.slug, tipo: 'sobra', estagio: 'document', arquivos: cm.fora.slice(0, 50), ...(sb.movidos.length ? { guardadas: sb.movidos.slice(0, 50), em: sb.destino } : {}) });
  }
  let commitDoc = null;
  try { commitDoc = head(c.integracao); } catch { /* sem commit legível: a aprovação não é gravada */ }
  return { resultado: 'pass', ...(commitDoc ? { commit: commitDoc } : {}), motivo: `documentação: ${cm.arquivos.join(', ') || 'sem mudanças'}${cm.fora.length ? `; fora do commit (só texto e imagem em docs/ entram depois da revisão): ${cm.fora.slice(0, 10).join(', ')}` : ''}`, inicio: a.inicio, run: a.run };
}

// ---------------------------------------------------------------- arquitetura (E5/T5)
const MAX_RODADAS_ARQUITETURA = 3;
/** O que voltou para o arquiteto: `volta`, a revisão devolveu o que já estava gravado (só esses itens); senão, a entrega dele não fechou. */
export const correcaoDaArquitetura = (slug, gaps, volta) => `${volta ? `Voltou para você o que está em docs/arquitetura/ ou docs/adr/ na branch da demanda "${slug}". Só você escreve ali. Corrija só estes itens:` : '\n## Correções pedidas (resolva todas)'}
${gaps.map((g, i) => `- ${g.item || `G${i + 1}`}${g.evidencia ? ` (${limparTexto(g.evidencia, 200)})` : ''}: ${limparTexto(g.descricao, 800)}`).join('\n')}${volta ? `
Mantenha o que a SPEC desta demanda pede e tire o que é de outra. Item que não procede: não mude nada por ele e diga por quê no "resumo", a revisão vai ler. O JSON só muda junto de uma ADR (docs/adr/NNNN-<tema>.md) desta branch: se ela ainda não tem, escreva. Não mexa em código, teste nem em outro documento.` : ''}`;

/**
 * Estágio do arquiteto, antes do build, só em demanda cujo plano declara uma ADR, e de novo quando a revisão devolve o que ele escreveu
 * (dono-do-gap.mjs). Ele escreve a ADR e o JSON na integração (só docs/arquitetura/** e docs/adr/**); o hub commita só isso. O dono
 * aprovou o plano com a ADR declarada; o build seguinte confere o código contra o JSON novo.
 */
export async function arquitetura(repo, p, team) {
  const c = caminhos(repo, p.slug);
  const correcao = p.gaps_arquitetura || [];
  const volta = !!p.volta_dono;
  const solto = foraDaBranch(c.integracao, p.branch);
  if (solto) return { resultado: 'erro', motivo: solto, inicio: agora() };
  const orientacao = lerOrientacao(repo, p);
  const daSpec = `A SPEC da demanda "${p.slug}" declara uma ADR: a estrutura do projeto muda. Escreva a ADR (docs/adr/NNNN-<tema>.md: contexto, decisão, alternativa descartada e motivo, consequência) e o docs/arquitetura/arquitetura.json novo, juntos, na pasta de trabalho. Mantenha o schema (modulos, permite, ignorar): dependência fora de "permite" é proibida. Só mude os módulos e as dependências que a SPEC pede. Não escreva código nem teste. Liste a ADR em "adrs" e os arquivos em "arquivos".`;
  const a = await agenteUnico(repo, p, team, 'arquiteto', ({ c: cc, resultado }) => promptTecnico('arquiteto', {
    wt: cc.integracao, resultado, orientacao,
    contexto: [cc.spec, 'VISION.md (seção Arquitetura e Princípios)', 'docs/arquitetura/arquitetura.json', 'docs/adr/'],
    tarefa: `${volta ? '' : daSpec}${correcao.length ? correcaoDaArquitetura(p.slug, correcao, volta) : ''}`,
  }), { escrita: [join(c.integracao, 'docs', 'arquitetura'), join(c.integracao, 'docs', 'adr')] });
  if (!a.r) return a;
  const doArq = (f) => /^docs\/(arquitetura|adr)\//.test(String(f).replace(/\\/g, '/'));
  const cm = commitar(c.integracao, `docs(${p.slug}): ADR e arquitetura`, { permitidos: doArq }); // na correção também: commitDoDono (plano.mjs) acha o arquiteto por este texto
  const adrs = (Array.isArray(a.r.adrs) ? a.r.adrs : []).map((x) => String(x).replace(/\\/g, '/')).filter((x) => /^docs\/adr\/.+\.md$/.test(x) && existsSync(join(c.integracao, x)));
  const fecho = { inicio: a.inicio, run: a.run };
  const bloqueado = (m) => ({ resultado: 'erro', motivo: `arquiteto bloqueado: ${m}`, ...fecho });
  if (cm.alheios?.length) return bloqueado(`escreveu fora de docs/arquitetura e docs/adr (${cm.alheios.slice(0, 5).join(', ')}); só o arquiteto escreve ali e só ali neste estágio`);
  // O hub confere a entrega aqui: o que falta volta ao arquiteto na hora, em vez de aparecer no build, onde o dev não pode corrigir.
  const faltas = [];
  if (!volta && !adrs.length) faltas.push({ descricao: 'sem ADR: a arquitetura só muda por decisão. Escreva-a em docs/adr/*.md e liste-a em "adrs".' });
  if (!existsSync(join(c.integracao, ARQUIVO_ARQUITETURA))) faltas.push({ descricao: `${ARQUIVO_ARQUITETURA} não existe: grave-o.` });
  else faltas.push(...(checarDiff(c.integracao, p.base).gaps || []).filter((g) => donoDoGap(g) === 'arquiteto'));
  if (faltas.length) {
    const motivo = faltas.map((g) => g.descricao).join('; ');
    const antes = falhasSeguidas(p, 'arquitetura');
    if (antes.length >= MAX_RODADAS_ARQUITETURA - 1) return bloqueado(`a arquitetura não fechou em ${MAX_RODADAS_ARQUITETURA} rodadas: ${[...antes, motivo].map((m, i) => `${i + 1}) ${m}`).join('; ')}`);
    p.gaps_arquitetura = [...faltas.map((g) => ({ ...g, dono: 'arquiteto', origem: 'hub' })), ...correcao.filter((g) => g.item)];
    return { resultado: 'fail', motivo: `arquiteto: ${motivo}`, gaps: p.gaps_arquitetura, ...fecho };
  }
  if (!volta) return { resultado: 'pass', motivo: `ADR ${adrs.join(', ')} e ${ARQUIVO_ARQUITETURA} gravados${cm.hash ? '' : ' (nada novo a commitar)'}`, ...fecho };
  responderItens(p, 'arquiteto', correcao, { arquivos: cm.hash ? cm.arquivos : [], resumo: a.r.resumo });
  return { resultado: 'pass', motivo: `arquitetura corrigida (${correcao.length} item(ns))${cm.hash ? `: ${cm.arquivos.join(', ')}` : ': nada mudou nos arquivos'}`, ...fecho };
}

/** Reprovações seguidas de um estágio que repete com o mesmo papel, contadas no histórico (um erro ou um pass zera: retomar começa limpo). */
function falhasSeguidas(p, estagio) {
  const falhas = [];
  for (let i = (p.historico || []).length - 1; i >= 0; i--) {
    const h = p.historico[i];
    if (h.estagio !== estagio || h.resultado !== 'fail') break;
    falhas.unshift(h.motivo || 'sem motivo');
  }
  return falhas;
}

// ---------------------------------------------------------------- reproduzir (F7)
const ehBug = (p) => /^bug(-|$)/.test(p.adw || '');

/**
 * Estágio dos bugs: o dev escreve o teste que falha pelo motivo do bug e o reporta (reportar_reproducao); o HUB roda o
 * comando num worktree limpo na base e exige falha que cite o teste. Sem prova, volta ao dev; na 3ª, bloqueado (agente).
 * Com prova: o teste entra na integração (e no commit inicial da demanda, que o "jogar fora" preserva) e p.reproducao
 * guarda { teste, comando, sha } para o fim do build conferir o MESMO teste.
 */
export async function reproduzir(repo, p, team) {
  const inicio = agora();
  const c = caminhos(repo, p.slug);
  const tar = lerTarefas(repo, p.slug)[0];
  if (!tar) return { resultado: 'erro', motivo: 'sem tarefas em specs/<slug>/tarefas/dev-N.md', inicio };
  const solto = foraDaBranch(c.integracao, p.branch);
  if (solto) return { resultado: 'erro', motivo: solto, inicio };
  const agente = `dev-${tar.n}`;
  const wt = c.dev(tar.n);
  const { criado } = garantirWorktree(repo, wt, c.branchDev(tar.n), p.branch);
  if (!criado && !sincronizar(wt, p.branch)) return { resultado: 'erro', motivo: `conflito ao atualizar ${agente} com ${p.branch}`, inicio };
  const prep = await prepararWorktree(repo, wt, team);
  if (!prep.ok) return { resultado: 'erro', motivo: `infra: ${prep.erro}`, inicio };
  encerrarProcessosEm(wt); // sobra de tentativa anterior segurando arquivos
  const anteriores = falhasSeguidas(p, 'reproduzir');
  const gaps = p.gaps_reproducao || [];
  // Volta do build (o dev contestou o teste congelado): a prova nova roda contra a base da primeira, de antes da correção.
  // Na integração de agora, já corrigida, o teste novo passaria e não provaria nada.
  const antiga = p.reproducao?.teste ? p.reproducao : null;
  const run = novoRun(c, 'reproduzir', p.tentativa_build);
  const r = await executarComRepeticao(repo, team, p, c, 'reproduzir', agente, run, (rr) => {
    const runDir = runDirDe(c, rr, agente);
    return {
      papel: 'dev', nome: agente, cwd: wt, runDir, ptyId: `${p.slug}.${rr}.${agente}`,
      prompt: promptReproduzir({ slug: p.slug, wt, spec: c.spec, tarefa: tar.texto, resultado: join(runDir, 'resultado.json'), gaps, isolado: team.verify?.isolado || '', verify: team.verify?.cmd || '', refazer: antiga?.teste || '' }),
      permissoes: { ...permBase(repo, team), escrita: [wt, runDir], mcp: team.mcp.dev || [] },
      watchdog: team.watchdog, ...modeloDe(team, 'dev'),
    };
  });

  // Sem prova: o gap volta ao dev; na 3ª tentativa o estágio bloqueia (o dono decide, pela caixa).
  const semProva = (motivo, descricao, saida = '') => {
    const passos = [...anteriores, motivo];
    if (anteriores.length >= 2) {
      p.bloqueio_tipo = 'agente';
      return { resultado: 'erro', motivo: `${agente} bloqueado: não consegui reproduzir: ${passos.map((m, i) => `${i + 1}) ${m}`).join('; ')}`, resultado_agente: { status: 'bloqueado', bloqueio_tipo: 'agente' }, inicio, run: r.run };
    }
    p.gaps_reproducao = [{ dono: agente, descricao: `${descricao}${saida ? `\nSaída do hub:\n${saida.slice(-1500)}` : ''}`, origem: 'reproduzir' }];
    return { resultado: 'fail', motivo, gaps: p.gaps_reproducao, inicio, run: r.run };
  };
  if (!r.ok && paraEstagio(r)) return { resultado: 'erro', motivo: comNegacao(`${agente}: ${r.erro}`, r), inicio, run: r.run };
  if (!r.ok) return semProva(`entrega incompleta: ${r.erro}`, `entrega incompleta: ${r.erro}`);
  if (r.resultado.status === 'bloqueado') return { resultado: 'erro', motivo: comNegacao(`${agente} bloqueado: ${r.resultado.bloqueio || r.resultado.resumo}`, r), inicio, run: r.run };
  const rep = lerJson(join(r.runDir, 'reproducao.json'), null);
  if (!rep?.teste || !rep?.comando) return semProva('o dev não chamou reportar_reproducao', 'Você não chamou a ferramenta reportar_reproducao com { teste, comando }. Escreva o teste que falha pelo motivo do bug, reporte-o por ela e entregue o resultado.');
  if (git(wt, ['check-ignore', '-q', '--', rep.teste], { permitirFalha: true }) !== null) return semProva('o teste de reprodução está num arquivo ignorado pelo git', `O arquivo ${rep.teste} é ignorado pelo git e não iria para a branch. Use um arquivo versionável.`);
  const isolado = team.verify?.isolado || '';
  const valido = comandoValido(rep.comando, rep.teste, isolado);
  if (!valido.ok) return semProva(valido.motivo, `O hub não roda comando livre: ${valido.motivo}. Reporte de novo com reportar_reproducao.`);
  if (antiga?.sha && git(wt, ['hash-object', rep.teste], { permitirFalha: true }) === antiga.sha) return semProva('o teste de reprodução voltou igual ao que foi contestado', `O arquivo ${rep.teste} tem o mesmo conteúdo do teste de reprodução contestado. Reescreva o teste para ele continuar provando o bug e passar também nas checagens do verify do projeto.`);
  const base = antiga ? (antiga.base || git(c.integracao, ['rev-parse', '--verify', '-q', `${antiga.commit}^`], { permitirFalha: true }) || head(c.integracao)) : head(c.integracao);
  const prova = provarReproducao({ repo, base, wt, teste: rep.teste, comando: rep.comando, isolado, preparar: (dir) => prepararWorktreeSync(repo, dir, team) });
  try { const dir = join(r.runDir, 'prova'); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'reproducao-base.log'), `$ ${rep.comando}\n# base ${base}\n# ok: ${prova.ok}${prova.motivo ? ` (${prova.motivo})` : ''}\n${prova.saida}\n`); } catch { /* sem evidência em arquivo: a saída segue no gap */ }
  evento(repo, { slug: p.slug, tipo: 'reproducao', ok: prova.ok, teste: rep.teste, base, ...(prova.motivo ? { motivo: prova.motivo } : {}) });
  if (!prova.ok) {
    if (/^infra:/.test(prova.motivo || '')) return { resultado: 'erro', motivo: prova.motivo, inicio, run: r.run };
    return semProva(prova.motivo || 'o teste não falhou na base', `O hub rodou "${rep.comando}" no código SEM a correção, só com o seu arquivo ${rep.teste}: ${prova.motivo}. Escreva um teste que falhe pelo motivo do bug (a saída tem que citar ${rep.teste}), sem corrigir o código.`, prova.saida);
  }
  // Prova feita: o teste entra na branch da demanda (commit do hub) e o resto do que o dev mexeu fica fora.
  const cm = commitar(wt, `test(${p.slug}): reproduz o bug (provado pelo hub)`, { permitidos: (f) => f === rep.teste });
  const m = integrar(c.integracao, c.branchDev(tar.n), `merge ${agente} (${p.slug}, reprodução)`);
  if (!m.ok) return { resultado: 'erro', motivo: `conflito ao integrar a reprodução: ${m.conflitos.join(', ')}`, inicio, run: r.run };
  if (!existsSync(join(c.integracao, rep.teste))) return semProva('o teste de reprodução não entrou no commit', `O arquivo ${rep.teste} não foi para a branch (ignorado pelo git ou fora do projeto). Use um arquivo versionável.`);
  // O "jogar fora" volta a este commit, já com o teste. Na reprodução refeita ele leva junto o que o build já integrou: o piso
  // antigo guarda o teste contestado, e voltar a ele deixaria a demanda de novo sem saída.
  p.commit_inicial = head(c.integracao);
  p.reproducao = { teste: prova.arquivo, comando: prova.comando, sha: git(c.integracao, ['hash-object', prova.arquivo]), commit: cm.hash || p.commit_inicial, base, run: r.run };
  delete p.gaps_reproducao; delete p.bloqueio_tipo;
  // Grava já (o transicionar só salva no fim do estágio) e só então marca o V do plano: a marca nunca vai na frente do registro.
  try { const disco = lerJson(arqPipeline(repo, p.slug), null); if (disco) gravarJson(arqPipeline(repo, p.slug), { ...disco, reproducao: p.reproducao, commit_inicial: p.commit_inicial }); } catch { /* o transicionar grava no fim */ }
  marcarProva({ repo, slug: p.slug, run: r.run }, 'V-REPRODUZ', prova, `${prova.comando} · falhou 2x na base ${String(base).slice(0, 8)}`);
  return { resultado: 'pass', motivo: `reprodução provada pelo hub: ${rep.teste} falha na base`, inicio, run: r.run };
}

/**
 * Regras do tipo da demanda no fim do build, depois do merge: docs só muda documento (C6); bug só passa com o teste da
 * reprodução intacto e passando na integração (C4). Devolve o resultado do estágio quando barra, ou null.
 */
function barraDoTipo(repo, p, team, c, run, inicio, detalhes) {
  if (p.adw === 'docs') {
    const fora = soDocs(c.integracao, baseDoDiff(c.integracao, p.base));
    if (fora.length) return { resultado: 'fail', motivo: `demanda docs mudou arquivo fora de docs/: ${fora.slice(0, 5).join(', ')}`, gaps: [{ dono: '*', descricao: `demanda docs mudou arquivo fora de docs/, *.md ou imagem: ${fora.slice(0, 20).join(', ')}` }], inicio, run, detalhes };
    return null;
  }
  if (!ehBug(p)) return null;
  const rep = p.reproducao;
  if (!rep?.teste || !rep?.comando) return { resultado: 'erro', motivo: 'demanda bug sem reprodução provada (p.reproducao): rode o estágio reproduzir', inicio, run, detalhes };
  const gap = (descricao) => ({ resultado: 'fail', motivo: `teste de reprodução: ${descricao.slice(0, 120)}`, gaps: [{ dono: '*', descricao }], inicio, run, detalhes });
  const arq = join(c.integracao, rep.teste);
  if (!existsSync(arq)) return gap(`o teste de reprodução ${rep.teste} foi removido da branch: ele fica como regressão e tem que passar. Restaure-o.`);
  if (rep.sha && git(c.integracao, ['hash-object', rep.teste], { permitirFalha: true }) !== rep.sha) return gap(`o teste de reprodução ${rep.teste} foi alterado depois da prova do hub (o hub provou que a versão original falhava na base). Restaure-o e corrija o código, não o teste. ${DICA_REPRODUCAO}`);
  const res = provarCorrecao({ wt: c.integracao, teste: rep.teste, comando: rep.comando, isolado: team.verify?.isolado || '', marca: { repo, slug: p.slug, run } });
  try { const dir = runDirDe(c, run, 'integracao'); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'reproducao-corrigido.log'), `$ ${rep.comando}\n# ok: ${res.ok}\n${res.saida}\n`); } catch { /* sem evidência em arquivo */ }
  evento(repo, { slug: p.slug, tipo: 'correcao', ok: res.ok, teste: rep.teste });
  if (!res.ok) return gap(`o teste de reprodução ${rep.teste} ainda falha depois da correção (o hub rodou "${rep.comando}" na integração). A causa não foi corrigida.\nSaída:\n${res.saida.slice(-1500)}`);
  return null;
}

// E4 enxame: o estágio da mãe (`enxame`) e o da fase (`gerente`) recebem de cá o que é daqui (enxame-estagios.mjs não importa este arquivo).
// Fase do enxame: o plano é o da mãe e a story, a da fase. Só o aceite lê por aqui; no build a fase segue só com as tarefas dela.
const storyDoAceite = (repo, p) => (p.adw === 'fase' && p.fase_plano ? { plano: planoDaDemanda(repo, p.fase_de), fase: p.fase_plano } : planoEFase(repo, p));
const { aceite } = estagiosDoAceite({ caminhos, agenteUnico, planoEFase: storyDoAceite });
const { enxame, gerente } = estagiosDoEnxame({ caminhos, arquitetura, aceite, build, agenteUnico, executar, novoRun, lerTarefas, permBase, rodarVerify: rodarVerifyAsync, eventoVerify, arquivosMudados, falhaDeCarga });
export const ESTAGIOS = { reproduzir, arquitetura, aceite, build, review, e2e, document: documentar, enxame, gerente };
