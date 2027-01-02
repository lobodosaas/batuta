// Servidor do Estúdio: página + API + SSE + terminal real do orquestrador (node-pty) por WebSocket.
// Só escuta em 127.0.0.1 e exige token em tudo (o terminal é um shell: nenhuma página de fora pode usá-lo).
import { lerCatalogoOpencode, modelosDoClaude, nomesDoAgy, nomesDoCodex, nomesDosApelidos, validadeDoCatalogo } from './catalogo-modelos.mjs';
import { motoresDeInicio, nomeDoModelo, orquestradorCom, teamDoDono } from './inicio-motores.mjs';
import { avisosDoCodexAbertos, esperarTerminal } from './espera-envio.mjs';
import { ultimoTurnoDaPonte } from './turno-ponte.mjs';
import { createServer } from 'node:http';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createReadStream, appendFileSync, closeSync, copyFileSync, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { createRequire } from 'node:module';
import { demandas, detalheAgente, freiosDaTela, grafoDemanda, grafoVazio } from './modelo.mjs';
import { listarEvidencias } from '../hub/lib/evidencias.mjs';
import { homeAgy, registrarProjeto } from '../hub/lib/projetos.mjs';
import { sistema } from '../hub/lib/sistema.mjs';
import { painelOrquestrador, suaVez } from './painel-orq.mjs';
import { esperaDoDono } from '../hub/lib/fundacao.mjs';
import { versionado } from '../hub/lib/confiados.mjs';
import { envDoPerfil, listarPerfis, rotuloDe, semProvedor } from './perfis.mjs';
import { dentro, gravarJson, lerJson, urlDoPedido } from '../hub/lib/util.mjs';
import { criarConexoes, criarLimiteTroca, gerarToken, regravarToken } from '../hub/lib/token-acesso.mjs';
import { configReason, estadoReason, instrucoes as instrucoesReason } from '../hub/lib/reason-network.mjs';
import { agyBin } from '../hub/lib/acp.mjs';
import { evento, lerTeam } from '../hub/lib/pipeline.mjs';
import { CONVERSAVEIS, terminalDoPapel } from './time.mjs';
import { idDaConversa, prepararConversa } from './conversa.mjs';
import { retomarInfra } from '../hub/lib/retomar-infra.mjs';
import { registrarJaNaBase } from '../hub/lib/entregue-fora.mjs';
import { criarLaco } from './laco-casca.mjs';
import { garantirAdb } from '../hub/lib/celular.mjs';
import { criarFimEstagio } from './fim-estagio.mjs';
import { metricas } from '../hub/lib/metricas.mjs';
import { criarIntentRascunho } from '../hub/lib/gatilhos.mjs';
import { ARQ_SERVIDOR_OC, INFO_MOTORES, MODELOS_CONHECIDOS, MOTORES, MOTORES_ADAPTADOR, modelosDoCodex, NIVEIS, NIVEIS_ORQ, PAPEIS, ajustarEsforco, envOpencodeTime, motorDe, niveisAgy, normalizarModelos, opencodeBin, separarSufixoAgy, tetoDoMotor } from '../hub/lib/motores.mjs';
import { PAPEIS_MCP } from '../hub/lib/papeis.mjs';
import { configEnxame } from '../hub/lib/enxame.mjs';
import { maxAgentes } from '../hub/lib/vagas.mjs';
import { TEXTO_LIVRE, modoLivre } from '../hub/lib/politica-orq.mjs';
import { daPagina } from './rotas/freios.mjs';
import { configAutonomia, gravarLivre, MODOS_AUTONOMIA, orquestradorLivre, validarAutonomia } from '../hub/lib/autonomia.mjs';
import { exigirDono } from '../hub/lib/dono-sessao.mjs';
import { conferirOrigem, registrarOrigem } from '../hub/lib/config-origem.mjs';
import { deveAcordar, estagioRodando, lerAusente, pendencias, retomarAusente } from '../hub/lib/ausente.mjs';
import { alertarDono, textoAlerta } from '../hub/lib/alertas.mjs';
import { decidirCotaOrquestrador, registrarCotaOrquestrador } from '../hub/lib/cota-orquestrador.mjs';
import { orquestradorDoTeam } from '../hub/lib/capacidades.mjs';
import { comEstado, comOrdemAusente } from '../hub/lib/resumo-estado.mjs';
import * as despertador from '../hub/lib/despertador.mjs';
import { criarOrqEstado, loginNaTela, naCaixa as estaNaCaixa } from './orq-estado.mjs';
import { arquivoDaSessao, criarFonteErroApi, criarRetomadaApi, erroDeApiNoFim, erroDeApiNaTela, fimDoArquivo, pedidoNaConversa } from './orq-api-erro.mjs';
import { raizWorktrees } from '../hub/lib/worktrees.mjs';
import { confiarPasta } from '../hub/lib/worker-tui.mjs';
import { HARNESS_TUI, argsSeguros, binDoHarness, envDoHarness, lerReabrir, ponteValida, raizTui } from '../hub/lib/harness-tui.mjs';
import { rascunhoValido } from '../hub/lib/rascunho.mjs';
import { EXECUCOES, MOTORES_TUI, execucaoDe } from '../hub/lib/motores.mjs';
import * as navegador from '../hub/lib/navegador.mjs';
import { nomeDoProjeto } from '../hub/lib/projetos.mjs';
import { emitirTokenOrquestrador, gravarMcpDoCanal, gravarMcpsDoDono, lerMcpsAprovados } from '../hub/lib/canal-orquestrador.mjs';
import { mcpsDoOrquestrador } from '../hub/lib/mcps.mjs';
import { arquivoModulo, carregarRotas, paginaComModulos } from './modulos.mjs';
import { MOTORES_ORQ, MOTORES_ORQ_SUPORTADOS, NOME_HARNESS, configOrq, equipeComOrquestradorEfetivo, niveisDoOrq } from './orq-config.mjs';
import { criarTrocaCota, cotaNaTela, rateLimitsDoRollout, rolloutDoCodex } from './orq-cota.mjs';
import { homeCodexOrq, marcarOrqAberto, montarComandoOrq, orqEstavaAberto, sessaoDaPonte } from './orq-comando.mjs';
import { ultimaConversaAgyOrq } from '../hub/lib/orquestrador-agy.mjs';
import { vigiarParada } from './parada.mjs';
import { lerParada } from '../hub/lib/freios.mjs';
import { anotarTamanho, lerTamanhos, relativos, trechos } from './gravacao.mjs';
import { connect as conectarSocket } from 'node:net';
import { execFile, execFileSync } from 'node:child_process';

const AQUI = dirname(fileURLToPath(import.meta.url));
delete process.env.AGY_SDLC_ORQ; // o Estúdio é do dono: a marca do orquestrador (D-36) só vale no card Orquestrador (ENV_ORQ)
const exigir = createRequire(import.meta.url);
// A página aberta compara com esta versão e se recarrega quando o Estúdio volta numa versão nova.
const VERSAO_ESTUDIO = (() => { try { return JSON.parse(readFileSync(join(AQUI, 'package.json'), 'utf8')).version; } catch { return null; } })();
const TIPOS = { '.svg': 'image/svg+xml', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.map': 'application/json' };
const LOGIN_CODEX_VENCIDO = 'o login do Codex venceu nesta máquina: rode `codex login` nela (sem navegador: `codex login --device-auth`), pare e inicie o orquestrador e envie de novo';
// Só o que a sessão atual escreveu, sem códigos ANSI: o buffer de tela guarda sessões anteriores.
const saidaDaSessaoAtual = (orq) => String(typeof orq.saidaRecente === 'function' ? orq.saidaRecente() : orq.tela(3000))
  .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '').replace(/\x1b\[[0-9;?<>=]*[ -\/]*[@-~]/g, '');
const ESTATICOS = {
  '/': join(AQUI, 'public', 'index.html'),
  '/estudio.js': join(AQUI, 'public', 'estudio.js'),
  '/estudio.css': join(AQUI, 'public', 'estudio.css'),
  '/i18n.js': join(AQUI, 'public', 'i18n.js'),
  '/monitor.js': join(AQUI, 'public', 'monitor.js'),
  '/area-transferencia.js': join(AQUI, 'public', 'area-transferencia.js'),
  '/gravacao.js': join(AQUI, 'public', 'gravacao.js'),
  '/modal.js': join(AQUI, 'public', 'modal.js'),
  '/caixa-rotas.js': join(AQUI, 'public', 'caixa-rotas.js'),
  '/inicio-orq.js': join(AQUI, 'public', 'inicio-orq.js'),
  '/marcas/batuta.svg': join(AQUI, 'public', 'marcas', 'batuta.svg'),
  '/marcas/claude.svg': join(AQUI, 'public', 'marcas', 'claude.svg'),
  '/marcas/antigravity.svg': join(AQUI, 'public', 'marcas', 'antigravity.svg'),
  '/marcas/opencode.svg': join(AQUI, 'public', 'marcas', 'opencode.svg'),
  '/marcas/codex.svg': join(AQUI, 'public', 'marcas', 'codex.svg'),
  '/vendor/xterm.js': join(AQUI, 'node_modules', '@xterm', 'xterm', 'lib', 'xterm.js'),
  '/vendor/xterm.css': join(AQUI, 'node_modules', '@xterm', 'xterm', 'css', 'xterm.css'),
  '/vendor/addon-fit.js': join(AQUI, 'node_modules', '@xterm', 'addon-fit', 'lib', 'addon-fit.js'),
};
const CSP = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self' ws://127.0.0.1:* ws://localhost:*; frame-ancestors 'none'";
// Módulos ES do noVNC (card Navegador): só core/ e vendor/ do pacote, só .js.
const NOVNC = join(AQUI, 'node_modules', '@novnc', 'novnc');
export function arquivoNovnc(caminho) {
  const rel = caminho.slice('/vendor/novnc/'.length);
  if (!/^(core|vendor)\/[\w./-]+\.js$/.test(rel) || rel.split('/').includes('..')) return null;
  return join(NOVNC, rel);
}
// Módulo three da Fábrica 3D: só os dois arquivos que a página importa.
export function arquivoThree(caminho) {
  const m = /^\/vendor\/three\/(three\.(?:module|core)\.js)$/.exec(caminho);
  return m ? join(AQUI, 'node_modules', 'three', 'build', m[1]) : null;
}
// 2,1 MB sem compressão levavam mais de 40 s num túnel lento: vai em gzip e, nas próximas vezes, só confirma a versão (304).
const threeGz = new Map();
function servirThree(req, res, arq) {
  const etag = `"three-${createHash('sha256').update(`${arq}|${statSync(arq).size}|${statSync(arq).mtimeMs}`).digest('hex').slice(0, 16)}"`;
  const cab = { 'content-type': TIPOS['.js'], 'cache-control': 'private, no-cache', etag, vary: 'accept-encoding', 'x-content-type-options': 'nosniff', 'content-security-policy': CSP };
  if (String(req.headers['if-none-match'] || '').split(/\s*,\s*/).some((e) => e.replace(/^W\//, '') === etag)) { res.writeHead(304, cab); return res.end(); }
  if (!/\bgzip\b/.test(req.headers['accept-encoding'] || '')) { res.writeHead(200, cab); return res.end(readFileSync(arq)); }
  if (threeGz.get(arq)?.etag !== etag) threeGz.set(arq, { etag, corpo: gzipSync(readFileSync(arq)) });
  res.writeHead(200, { ...cab, 'content-encoding': 'gzip' });
  return res.end(threeGz.get(arq).corpo);
}
/** Roda `agy-hub mcp ...` em outro processo (o `agy mcp list` demora e não pode travar os terminais). */
function hubMcp(repo, args) {
  return new Promise((ok) => execFile(process.execPath, [join(AQUI, '..', 'hub', 'agy-hub.mjs'), 'mcp', ...args], { cwd: repo, encoding: 'utf8', windowsHide: true, timeout: 180000, maxBuffer: 8 * 1024 * 1024 }, (erro, stdout, stderr) => {
    try { ok(JSON.parse(String(stdout).trim().split(/\r?\n/).pop())); } catch { ok({ ok: false, erro: String(stderr || erro?.message || 'falhou').trim().split(/\r?\n/).pop().slice(-300) }); }
  }));
}
// Menu Apps (MCPs do próprio dono): só os apps que têm CLI de MCP tratada em hub/lib/mcps.mjs. Não é a lista de motores do time.
const MOTORES_APPS = ['batuta', 'claude', 'agy', 'opencode'];
const motoresDe = (lista) => (Array.isArray(lista) ? lista : MOTORES_APPS).filter((m) => MOTORES_APPS.includes(m));
/** Navegador visível só no Linux (VPS); team.json → estudio.navegador: false desliga. */
export const navegadorDisponivel = (team) => process.platform === 'linux' && team?.estudio?.navegador !== false;
const NOME = /^[A-Za-z0-9][\w.-]{0,80}$/;
const ID_PTY = /^[A-Za-z0-9][\w.:-]{0,120}$/;

function iguais(a, b) {
  const x = Buffer.from(String(a || '')); const y = Buffer.from(String(b || ''));
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Corpo binário (imagem colada no terminal), com limite. */
function lerBinario(req, limite) {
  return new Promise((ok, falha) => {
    let tam = 0; const partes = [];
    req.on('data', (c) => { tam += c.length; if (tam > limite) { falha(new Error(`arquivo grande demais (limite ${Math.round(limite / 1048576)} MB)`)); req.destroy(); } else partes.push(c); });
    req.on('end', () => ok(Buffer.concat(partes)));
    req.on('error', falha);
  });
}

export const LIMITE_ANEXO = 25 * 1024 * 1024;
/** Nome de anexo seguro para caminho e prompt: sem pasta, sem acento, só [A-Za-z0-9._-], até 80 caracteres. */
export function nomeAnexo(bruto) {
  const base = String(bruto || '').split(/[\\/]/).pop().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const limpo = base.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[.-]+/, '').replace(/-+/g, '-');
  if (!limpo) return 'arquivo';
  const ext = extname(limpo).slice(0, 12);
  return limpo.length <= 80 ? limpo : limpo.slice(0, 80 - ext.length) + ext;
}

// Modelos que cada motor oferece, em cache de 10 min: só aparece o que a conta tem.
// Devolve { agy: [base...], opencode: [id...], niveis: { agy: { base: [nível...] }, opencode: { id: [nível...] } } }.
// agy: o esforço vem no fim do id ("gemini-4-hydrogen-high"), então a lista junta os ids por modelo base.
// OpenCode: os níveis são as "variants" da API dele (2.x) ou de `opencode models --verbose` (antes).
// `nomes`: { motor: { id: nome que a ferramenta mostra } }; `provedores`: { id: nome } do OpenCode; `agyCompletos`: ids do agy com o nível.
// Assíncrono: `agy models` e `opencode models` levam segundos (dezenas na primeira vez). Síncrono, travava o servidor
// inteiro (SSE, terminal, painel Time preso em "carregando"). O Estúdio esquenta o cache ao subir.
const cacheModelos = { em: 0, validade: 0, lista: null, pendente: null };
function modelosDisponiveis() {
  if (cacheModelos.lista && Date.now() - cacheModelos.em < cacheModelos.validade) return Promise.resolve(cacheModelos.lista);
  if (cacheModelos.pendente) return cacheModelos.pendente;
  const rodar = (cmd, args = ['models']) => new Promise((ok) => {
    const [bin, ...pre] = cmd;
    execFile(bin, [...pre, ...args], { encoding: 'utf8', windowsHide: true, timeout: 60000, maxBuffer: 64 * 1024 * 1024 }, (e, out) => ok(String(out || '')));
  });
  let temOpencode = true;
  const rodarOc = (args) => new Promise((ok) => {
    const [bin, ...pre] = opencodeBin();
    execFile(bin, [...pre, ...args], { encoding: 'utf8', windowsHide: true, timeout: 60000, maxBuffer: 64 * 1024 * 1024 }, (e, out) => { if (e?.code === 'ENOENT') temOpencode = false; ok(e?.code === 'ENOENT' ? null : String(out || '')); });
  });
  const ids = (out) => [...new Set(out.split(/\r?\n/).map((l) => l.trim().split(/\s+/)[0]).filter((m) => MODELO.test(m) && !/^fetching/i.test(m)))];
  cacheModelos.pendente = (async () => {
    const [outAgy, oc] = await Promise.all([rodar(agyBin()), lerCatalogoOpencode(rodarOc)]);
    const idsAgy = ids(outAgy);
    const basesAgy = [...new Set(idsAgy.map((id) => separarSufixoAgy(id).base))];
    const niveisAgyPorBase = Object.fromEntries(basesAgy.map((b) => [b, niveisAgy(b, idsAgy)]));
    const niveisOc = oc.ids.length ? oc.niveis : lerVariantesOpencode(await rodar(opencodeBin(), ['models', '--verbose']));
    const idsOc = Object.keys(niveisOc).length ? Object.keys(niveisOc) : ids(await rodar(opencodeBin()));
    // Claude Code: os modelos que ele conhece e os apelidos (que ele resolve para o mais novo). Codex: os modelos que o Codex
    // desta máquina lista para a conta (o cache dele); sem esse arquivo, vale a lista conhecida.
    const idsCodex = modelosDoCodex(); const claude = modelosDoClaude();
    cacheModelos.lista = {
      agy: basesAgy, agyCompletos: idsAgy, opencode: idsOc, ...MODELOS_CONHECIDOS, claude: [...claude.map((m) => m.id), ...MODELOS_CONHECIDOS.claude], ...(idsCodex.length ? { codex: idsCodex } : {}), niveis: { agy: niveisAgyPorBase, opencode: niveisOc },
      nomes: { agy: nomesDoAgy(outAgy), opencode: oc.nomes, codex: nomesDoCodex(), claude: { ...nomesDosApelidos(), ...Object.fromEntries(claude.map((m) => [m.id, m.nome])) } }, provedores: oc.provedores,
    };
    cacheModelos.em = Date.now();
    cacheModelos.validade = validadeDoCatalogo(cacheModelos.lista, { temOpencode });
    return cacheModelos.lista;
  })().finally(() => { cacheModelos.pendente = null; });
  return cacheModelos.pendente;
}
/** Saída de `opencode models --verbose` (linha com o id, depois o JSON do modelo) → { id: [níveis] }. */
export function lerVariantesOpencode(out) {
  const res = {};
  const linhas = String(out || '').split(/\r?\n/);
  for (let i = 0; i < linhas.length; i++) {
    const id = linhas[i].trim();
    if (!MODELO.test(id) || linhas[i + 1]?.trim() !== '{') continue;
    let fim = i + 1;
    while (fim < linhas.length && linhas[fim] !== '}') fim++;
    try {
      const m = JSON.parse(linhas.slice(i + 1, fim + 1).join('\n'));
      res[id] = NIVEIS.filter((n) => Object.keys(m.variants || {}).includes(n));
    } catch { res[id] = []; }
    i = fim;
  }
  return res;
}
const MODELO = /^[A-Za-z0-9][\w.\/:-]{0,119}$/;

/** Motor, modelo e esforço de cada papel, como o hub vai usar na próxima sessão. No agy o modelo vem sem o sufixo de esforço. */
export function configTime(repo) {
  const team = lerTeam(repo);
  const modelos = normalizarModelos(team.modelos);
  const esf = team.esforco || {};
  // agy: "gemini-4-hydrogen-medium" aparece como "gemini-4-hydrogen"; sem esforço gravado, o sufixo vira o esforço.
  const ver = (motor, id, esforco) => {
    if (motor !== 'agy' || !id) return { modelo: id || null, esforco: NIVEIS.includes(esforco) ? esforco : null };
    const x = separarSufixoAgy(id);
    return { modelo: x.base, esforco: NIVEIS.includes(esforco) ? esforco : x.esforco };
  };
  const motorPadrao = team.motores?.padrao || 'agy';
  return {
    papeis: PAPEIS, motores: MOTORES, infoMotores: INFO_MOTORES, tetos: team.limites?.agentes_por_motor && typeof team.limites.agentes_por_motor === 'object' ? team.limites.agentes_por_motor : {}, niveis: NIVEIS, niveisOrq: NIVEIS_ORQ,
    reserva: MOTORES.includes(team.motores?.reserva) ? team.motores.reserva : '',
    // E4/E6: executor por motor com TUI (auto = TUI com o Estúdio no ar; acp = adaptador sem terminal no card).
    execucao: Object.fromEntries(MOTORES_TUI.map((m) => [m, execucaoDe(team, m)])), execucoes: EXECUCOES,
    navegadorVisivel: team.e2e?.navegador_visivel === true,
    padrao: {
      motor: motorPadrao,
      modelos: Object.fromEntries(MOTORES.map((m) => [m, ver(m, modelos[m].padrao).modelo])),
      esforco: ver(motorPadrao, modelos[motorPadrao].padrao, esf.padrao).esforco,
    },
    porPapel: Object.fromEntries(PAPEIS.map((p) => {
      const motor = motorDe(team, p);
      const proprio = modelos[motor][p] || null;
      const v = ver(motor, proprio, esf[p]);
      // Reviewer automático: o motor muda a cada revisão, então o esforço não sai do sufixo do modelo de um deles.
      if (p === 'reviewer' && !MOTORES.includes(team.motores?.reviewer)) {
        return [p, { motor, auto: true, modelo: null, esforco: NIVEIS.includes(esf[p]) ? esf[p] : null, efetivo: proprio || modelos[motor].padrao, porMotor: Object.fromEntries(MOTORES.map((m) => [m, modelos[m][p] || modelos[m].padrao])) }];
      }
      return [p, { motor, auto: false, modelo: v.modelo, esforco: NIVEIS.includes(esf[p]) ? esf[p] : (proprio ? v.esforco : null), efetivo: proprio || modelos[motor].padrao }];
    })),
    esforcoOrq: NIVEIS_ORQ.includes(team.estudio?.esforco_orq) ? team.estudio.esforco_orq : null,
    // W9: o orquestrador como linha do painel (harness, modelo e esforço) e a reserva em outro harness.
    orquestrador: (() => {
      const o = configOrq(team);
      const r = orquestradorDoTeam(team).reserva;
      return {
        motor: o.motor, modelo: o.modelo, esforco: o.esforco,
        reserva: r ? { motor: r.harness, modelo: r.modelo } : null,
        motores: MOTORES_ORQ, suportados: MOTORES_ORQ_SUPORTADOS,
        niveis: Object.fromEntries(MOTORES_ORQ.map((m) => [m, niveisDoOrq(m)])),
      };
    })(),
    enxame: enxameDoTime(team),
    autonomia: { ...configAutonomia(team), livre: orquestradorLivre(team), modos: MODOS_AUTONOMIA },
  };
}

// Seção Enxame do painel: cada fase usa 1 gerente + até devs_por_fase devs; o total do projeto é max_agentes.
const FAIXA_ENXAME = { max_fases: [1, 10], devs_por_fase: [1, 20], max_agentes: [2, 100] };
/** Os valores que o hub usa (configEnxame, maxAgentes) e os avisos do que não cabe: [{ codigo, ... }]. */
function enxameDoTime(team) {
  const { max_fases, devs_por_fase } = configEnxame(team);
  const max_agentes = maxAgentes(team);
  const avisos = [];
  // Gerente e devs no mesmo motor dividem o teto do motor (como em custoDaFase).
  const mDev = motorDe(team, 'dev');
  const teto = tetoDoMotor(team, mDev) - (mDev === motorDe(team, 'gerente') ? 1 : 0);
  if (teto < devs_por_fase) avisos.push({ codigo: 'tetoDev', motor: mDev, teto: Math.max(0, teto), devs: devs_por_fase });
  const cabem = Math.floor(max_agentes / (devs_por_fase + 1));
  if (cabem < max_fases) avisos.push({ codigo: 'fasesEsperam', cabem, max_fases });
  return { max_fases, devs_por_fase, max_agentes, avisos };
}
/** Valida o que o painel mandou; null se não veio. Erro com a regra que falhou. */
function validarEnxame(b) {
  if (b === undefined) return null;
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Error('enxame inválido');
  const nomes = { max_fases: 'fases em paralelo', devs_por_fase: 'devs por fase', max_agentes: 'total de agentes' };
  const v = {};
  for (const [k, [min, max]] of Object.entries(FAIXA_ENXAME)) {
    const n = typeof b[k] === 'string' && b[k].trim() !== '' ? Number(b[k]) : b[k];
    if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${nomes[k]}: inteiro de ${min} a ${max}`);
    v[k] = n;
  }
  if (v.devs_por_fase + 1 > v.max_agentes) throw new Error(`devs por fase + 1 gerente (${v.devs_por_fase + 1}) passa do total de agentes (${v.max_agentes})`);
  return v;
}

/**
 * Grava motor, modelo e esforço por papel no team.json, sem tocar no resto (vale da próxima sessão em diante).
 * agy: o modelo chega sem sufixo e é gravado com o nível no fim ("gemini-4-hydrogen" + high → "gemini-4-hydrogen-high"),
 * ajustado aos níveis que o modelo tem; sem esforço, medium (ou o mais próximo).
 */
export function salvarTime(repo, b, catalogo = null) {
  const arq = join(repo, '.agy-sdlc', 'team.json');
  const t = lerJson(arq, {});
  const modelos = (() => { const m = t.modelos || {}; return m && !MOTORES.some((x) => m[x] && typeof m[x] === 'object') ? (Object.keys(m).length ? { agy: m } : {}) : { ...m }; })();
  const motores = { ...(t.motores || {}) };
  const esforco = { ...(t.esforco || {}) };
  const nivel = (v) => { if (v === undefined) return undefined; if (v === null || v === '') return null; if (!NIVEIS.includes(v)) throw new Error('esforço inválido'); return v; };
  const idAgy = (base, esf) => {
    const niveis = catalogo?.niveis?.agy?.[base];
    if (!niveis?.length) return base; // fora do catálogo (ou modelo fixo): grava como veio
    return `${base}-${ajustarEsforco(esf || 'medium', niveis)}`;
  };
  const enxame = validarEnxame(b.enxame); // antes de mexer em qualquer coisa: inválido não grava nada
  // Autonomia (chave do dono): a validação é a do hub; dentro da sessão do orquestrador, recusa.
  const autonomia = b.autonomia === undefined ? null : validarAutonomia(b.autonomia);
  if (autonomia) exigirDono('o modo de autonomia');
  const guardarEsforco = (chave, v) => { const n = nivel(v); if (n === undefined) return; if (n) esforco[chave] = n; else delete esforco[chave]; };
  if (b.reserva !== undefined) {
    if (b.reserva !== '' && !MOTORES.includes(b.reserva)) throw new Error('motor reserva inválido');
    if (b.reserva) motores.reserva = b.reserva; else delete motores.reserva;
  }
  // Teto de agentes por motor (cota): { claude: 2 }; 0 ou vazio tira o teto.
  let tetos;
  if (b.tetos !== undefined) {
    if (!b.tetos || typeof b.tetos !== 'object' || Array.isArray(b.tetos)) throw new Error('tetos inválidos');
    tetos = { ...(t.limites?.agentes_por_motor || {}) };
    for (const [m, v] of Object.entries(b.tetos)) {
      if (!MOTORES.includes(m)) throw new Error('motor inválido');
      const n = Number(v);
      if (v === '' || v === null || n === 0) { delete tetos[m]; continue; }
      if (!Number.isInteger(n) || n < 1 || n > 50) throw new Error(`teto inválido: ${m}`);
      tetos[m] = n;
    }
  }
  if (b.padrao?.motor !== undefined) { if (!MOTORES.includes(b.padrao.motor)) throw new Error('motor inválido'); motores.padrao = b.padrao.motor; }
  guardarEsforco('padrao', b.padrao?.esforco);
  for (const [motor, mod] of Object.entries(b.padrao?.modelos || {})) {
    if (!MOTORES.includes(motor) || !MODELO.test(mod || '')) throw new Error('modelo inválido');
    modelos[motor] = { ...(modelos[motor] || {}), padrao: motor === 'agy' ? idAgy(mod, esforco.padrao) : mod };
  }
  for (const [papel, v] of Object.entries(b.porPapel || {})) {
    // Reviewer automático: sem motor fixo, vale a revisão cruzada (revisao.mjs); o modelo é o de cada motor.
    if (papel === 'reviewer' && v?.motor === 'auto') { delete motores.reviewer; guardarEsforco(papel, v.esforco); continue; }
    if (!PAPEIS.includes(papel) || !MOTORES.includes(v?.motor)) throw new Error('papel ou motor inválido');
    motores[papel] = v.motor;
    guardarEsforco(papel, v.esforco);
    // Modelo vazio = usa o padrão do motor; nos outros motores o papel não guarda modelo velho.
    for (const m of MOTORES) if (modelos[m]) delete modelos[m][papel];
    if (v.modelo) {
      if (!MODELO.test(v.modelo)) throw new Error('modelo inválido');
      modelos[v.motor] = { ...(modelos[v.motor] || {}), [papel]: v.motor === 'agy' ? idAgy(v.modelo, esforco[papel] || esforco.padrao) : v.modelo };
    }
  }
  // E4/E6: execucao por motor. Texto antigo (vale para todos) vira objeto por motor só quando o painel muda algum.
  let execucao;
  if (b.execucao !== undefined) {
    if (!b.execucao || typeof b.execucao !== 'object' || Array.isArray(b.execucao)) throw new Error('execução inválida');
    execucao = Object.fromEntries(MOTORES_TUI.filter((m) => typeof t.execucao === 'string' || t.execucao?.[m]).map((m) => [m, execucaoDe(t, m)]).filter(([, v]) => v !== 'auto'));
    for (const [m, v] of Object.entries(b.execucao)) {
      if (!MOTORES_TUI.includes(m) || !EXECUCOES.includes(v)) throw new Error('execução inválida');
      if (v === 'auto') delete execucao[m]; else execucao[m] = v;
    }
  }
  const estudio = { ...(t.estudio || {}) };
  let orquestrador;
  if (b.esforcoOrq !== undefined) {
    if (b.esforcoOrq && !NIVEIS_ORQ.includes(b.esforcoOrq)) throw new Error('esforço do orquestrador inválido');
    if (b.esforcoOrq) estudio.esforco_orq = b.esforcoOrq; else delete estudio.esforco_orq;
  }
  // W9: harness, modelo e esforço do orquestrador (team.json → orquestrador) e a reserva em outro harness.
  if (b.orquestrador !== undefined) {
    const o = b.orquestrador;
    if (!o || typeof o !== 'object' || Array.isArray(o) || !MOTORES_ORQ.includes(o.motor)) throw new Error('motor do orquestrador inválido');
    if (o.modelo && !MODELO.test(o.modelo)) throw new Error('modelo do orquestrador inválido');
    if (o.esforco && !niveisDoOrq(o.motor).includes(o.esforco)) throw new Error('esforço do orquestrador inválido');
    let reserva;
    if (o.reserva === null) reserva = null;
    else if (o.reserva !== undefined) {
      const r = o.reserva;
      if (!r || typeof r !== 'object' || Array.isArray(r)) throw new Error('motor reserva do orquestrador inválido');
      if (!MOTORES_ORQ_SUPORTADOS.includes(r.motor)) throw new Error('motor reserva do orquestrador inválido');
      if (r.motor === o.motor) throw new Error('a reserva do orquestrador precisa ser outro harness');
      if (r.modelo && !MODELO.test(r.modelo)) throw new Error('modelo da reserva do orquestrador inválido');
      reserva = { motor: r.motor, ...(r.modelo ? { modelo: r.modelo } : {}) };
    } else {
      const atual = orquestradorDoTeam(t).reserva;
      reserva = atual && atual.harness !== o.motor ? { motor: atual.harness, ...(atual.modelo ? { modelo: atual.modelo } : {}) } : null;
    }
    // OpenCode: cada modelo tem os seus níveis; fica o mais próximo que ele aceita (sem modelo ou sem níveis, nenhum).
    const niveisOc = o.motor === 'opencode' ? (o.modelo ? catalogo?.niveis?.opencode?.[o.modelo] : []) : null;
    const esf = Array.isArray(niveisOc) ? ajustarEsforco(o.esforco, niveisOc) : o.esforco;
    orquestrador = { motor: o.motor, ...(o.modelo ? { modelo: o.modelo } : {}), ...(esf ? { esforco: esf } : {}), ...(reserva ? { reserva } : {}) };
    delete estudio.esforco_orq;
  }
  const novo = { ...t, motores, modelos, estudio, ...(orquestrador ? { orquestrador } : {}) };
  if (tetos !== undefined) { novo.limites = { ...(t.limites || {}), agentes_por_motor: tetos }; if (!Object.keys(tetos).length) delete novo.limites.agentes_por_motor; if (!Object.keys(novo.limites).length) delete novo.limites; }
  // F7: navegador visível do tester no desktop (team.json → e2e.navegador_visivel). Continua --isolated; na VPS é ignorado.
  if (b.navegadorVisivel !== undefined) novo.e2e = { ...(t.e2e || {}), navegador_visivel: b.navegadorVisivel === true };
  // Enxame: só as três chaves do painel; o resto (vigia_espera_s, espera_vaga_s...) fica como está.
  if (enxame) { novo.enxame = { ...(t.enxame && typeof t.enxame === 'object' ? t.enxame : {}), max_fases: enxame.max_fases, devs_por_fase: enxame.devs_por_fase }; novo.max_agentes = enxame.max_agentes; }
  // Autonomia vira objeto (o texto antigo "escura" é o modo); externos e uma retomada explícita já gravada ficam.
  if (autonomia) novo.autonomia = { ...(t.autonomia && typeof t.autonomia === 'object' ? t.autonomia : {}), ...autonomia };
  if (execucao !== undefined) { if (Object.keys(execucao).length) novo.execucao = execucao; else delete novo.execucao; }
  if (Object.keys(esforco).length) novo.esforco = esforco; else delete novo.esforco;
  if (!Object.keys(estudio).length) delete novo.estudio;
  conferirOrigem(repo); // o que mudou fora do painel antes deste salvar alerta agora, não some no registro do painel
  registrarOrigem(repo, novo, t); // antes do team.json: o hub sabe que esta mudança veio do painel (D4)
  gravarJson(arq, novo);
}

function lerCorpo(req, limite = 256 * 1024) {
  return new Promise((ok, falha) => {
    let tam = 0; const partes = [];
    req.on('data', (c) => { tam += c.length; if (tam > limite) { falha(new Error('corpo grande demais')); req.destroy(); } else partes.push(c); });
    req.on('end', () => { try { ok(JSON.parse(Buffer.concat(partes).toString('utf8') || '{}')); } catch (e) { falha(e); } });
    req.on('error', falha);
  });
}

/**
 * G5/N1: o hub sobe o Estúdio como app do e2e com AGY_ESTUDIO_MODO_TESTE=1. O token vai ao tester, então essa instância é
 * SÓ LEITURA: lista branca num ponto único (o topo do roteamento). Só GET e HEAD passam; qualquer POST, PUT, PATCH, DELETE
 * (ou método desconhecido) recebe 403, e rota nova já nasce bloqueada. Dos GET, os que abrem terminal ou falam com o
 * orquestrador também ficam de fora. Sem a variável, nada muda.
 */
export const modoTeste = () => process.env.AGY_ESTUDIO_MODO_TESTE === '1';
const LEITURA = new Set(['GET', 'HEAD']);
const GET_DE_SHELL = /^[/]api[/](?:pty|terminal|orq[/]enviar|orq[/]parar|tui|controle|gatilho)(?:[/]|$)/;
/**
 * O modo de teste recusa este pedido (403)? Lista branca: só leitura, e nunca terminal. `busca` (a query) existe porque um
 * GET pode executar: /api/mcps?saude=1 roda o comando de cada MCP (P2).
 */
export const recusadaNoModoTeste = (caminho, metodo = 'GET', busca = '') => modoTeste()
  && (!LEITURA.has(String(metodo).toUpperCase()) || GET_DE_SHELL.test(caminho) || (caminho === '/api/mcps' && new URLSearchParams(busca).has('saude')));
/** Upgrade de WebSocket no modo de teste: nenhum. Nem o do navegador: a ponte do noVNC repassa teclado e mouse (P1). */
export const upgradeRecusadoNoModoTeste = () => modoTeste();

/** O processo ainda existe? (sinal 0 só confere; EPERM quer dizer que existe, de outro dono). */
export function pidVivo(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e?.code === 'EPERM'; }
}

/**
 * M1: fim de pty que não é fim. No Windows, com várias TUIs, o node-pty anuncia a saída sem código (falha no
 * AttachConsole do agente de console do ConPTY) enquanto o processo segue vivo. Só vale no Windows, sem código e com PID vivo.
 */
export function saidaFalsa({ exitCode, pid, plataforma = process.platform, vivo = pidVivo } = {}) {
  return plataforma === 'win32' && (exitCode === undefined || exitCode === null) && vivo(pid);
}

const arqTamanhos = (tela) => join(dirname(tela), 'tela-tamanhos.json');
/** Um terminal (pty) com replay do que já saiu. Continua guardando o buffer depois de encerrado. */
class Terminal {
  constructor(id, { rotulo, cmd, args, cwd, env, sobDemanda }) {
    Object.assign(this, { id, rotulo, cmd, args, cwd, env, sobDemanda });
    this.proc = null; this.buffer = ''; this.clientes = new Set(); this.cols = 120; this.rows = 32;
    this.tamanhos = []; // em que largura cada trecho do buffer foi desenhado (gravacao.mjs)
    this.inicio = null; this.fim = null; this.codigo = null; this.ultimaSaida = 0;
    this.totalSaida = 0; // total de caracteres já emitidos: só cresce, mesmo com o buffer cortado
    this.ultimoEnter = null; // totalSaida no último Enter escrito nesta sessão (null: ainda não houve turno)
    this.trocando = false; // troca do orquestrador por cota em curso
  }
  get vivo() { return !!this.proc; }
  iniciar() {
    if (this.proc || this.encerrado || modoTeste()) return; // Estúdio fechando (ou em modo de teste: sem terminal): uma acordada em curso não abre terminal novo
    if (this.antesDeIniciar) { try { if (this.antesDeIniciar() === false) return; } catch { /* segue mesmo assim */ } }
    const pty = exigir('@lydell/node-pty');
    this.proc = pty.spawn(this.cmd, this.args, { name: 'xterm-256color', cols: this.cols, rows: this.rows, cwd: this.cwd, env: this.env, useConptyDll: false });
    this.anotarTamanho();
    this.inicio = new Date().toISOString(); this.fim = null; this.codigo = null; this.desdeInicio = '';
    this.ultimoEnter = null;
    this.proc.onData((d) => {
      this.ultimaSaida = Date.now();
      this.totalSaida += d.length;
      this.buffer = (this.buffer + d).slice(-600000);
      this.desdeInicio = (this.desdeInicio + d).slice(-60000);
      this.agendarGravacao();
      for (const c of this.clientes) c.send(JSON.stringify({ tipo: 'saida', dados: d }));
    });
    this.parando = false;
    const proc = this.proc;
    proc.onExit(({ exitCode }) => {
      if (this.proc !== proc) return;
      // M1: no Windows o ConPTY às vezes anuncia o fim sem código (o "AttachConsole failed" do node-pty com várias TUIs)
      // com o processo ainda vivo. Fim sem código e PID vivo não é fim: o terminal segue vivo até o PID sair de verdade.
      if (!this.parando && saidaFalsa({ exitCode, pid: proc.pid })) { this.vigiarPid(proc); return; }
      this.encerrar(proc, exitCode);
    });
    for (const c of this.clientes) c.send(JSON.stringify({ tipo: 'vivo', rotulo: this.rotulo }));
  }
  encerrar(proc, codigo) {
    if (this.proc !== proc) return;
    if (this.vigiaPid) { clearInterval(this.vigiaPid); this.vigiaPid = null; }
    this.proc = null; this.fim = new Date().toISOString(); this.codigo = codigo;
    this.gravar();
    for (const c of this.clientes) c.send(JSON.stringify({ tipo: 'fim', codigo }));
  }
  /** M1: depois de um fim falso, confere o PID a cada 2 s e encerra quando ele sair (ou quando pedirem para parar). */
  vigiarPid(proc) {
    if (this.vigiaPid) return;
    this.vigiaPid = setInterval(() => { if (this.parando || !pidVivo(proc.pid)) this.encerrar(proc, null); }, 2000);
    this.vigiaPid.unref?.();
  }
  escrever(d) {
    if (!this.proc) return;
    try { this.proc.write(d); } catch { return; /* console fechado: o vigia do PID encerra */ }
    if (String(d).includes('\r')) this.ultimoEnter = this.totalSaida;
  }
  totalEmitido() { return this.totalSaida; }
  marcaDoTurno() { return this.ultimoEnter; }
  agendarGravacao() {
    if (!this.arquivo || this.timerGravar) return;
    this.timerGravar = setTimeout(() => { this.timerGravar = null; this.gravar(); }, 2000);
  }
  gravar() {
    if (!this.arquivo) return;
    try { mkdirSync(dirname(this.arquivo), { recursive: true }); writeFileSync(this.arquivo, this.buffer); writeFileSync(arqTamanhos(this.arquivo), JSON.stringify(this.tamanhosDoBuffer())); } catch { /* disco */ }
  }
  redimensionar(cols, rows) {
    this.cols = Math.min(Math.max(cols, 20), 400); this.rows = Math.min(Math.max(rows, 5), 200);
    if (this.proc) try { this.proc.resize(this.cols, this.rows); this.anotarTamanho(); } catch { /* saindo */ }
  }
  anotarTamanho() { this.tamanhos = anotarTamanho(this.tamanhos, { em: this.totalSaida, cols: this.cols, rows: this.rows }); }
  tamanhosDoBuffer() { return relativos(this.tamanhos, this.totalSaida - this.buffer.length); }
  /**
   * Continua a gravação do terminal anterior deste card, com os tamanhos dela. Quem olhava o anterior é desligado: a página
   * reconecta sozinha e cai neste. Presa ao que acabou, ela mostrava "sessão encerrada" com o agente vivo, à espera do dono.
   */
  herdar(anterior, separador) {
    for (const c of anterior.clientes) c.close();
    this.buffer = anterior.buffer + separador;
    this.tamanhos = anterior.tamanhosDoBuffer().map((x) => ({ ...x, em: x.em - this.buffer.length + this.totalSaida }));
  }
  /** Tela salva em disco (Estúdio reiniciado). */
  restaurar(arquivo) {
    this.buffer = readFileSync(arquivo, 'utf8'); this.totalSaida = this.buffer.length; this.arquivo = arquivo; this.fim = new Date().toISOString();
    try { this.tamanhos = lerTamanhos(readFileSync(arqTamanhos(arquivo), 'utf8')); } catch { /* gravação antiga: vale o tamanho padrão */ }
  }
  /** O que saiu desde que este processo abriu (o buffer guarda também as sessões anteriores). */
  saidaRecente() { return this.desdeInicio || ''; }
  /** Texto visível recente, sem códigos ANSI (para o hub detectar prontidão, perguntas e erros). */
  tela(n = 8000) {
    return this.buffer.slice(-n * 3).replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\x1b\][^\x07]*\x07/g, '').replace(/\x1b[()][A-Za-z0-9]/g, '').slice(-n);
  }
  /** Últimos n caracteres visíveis emitidos depois da marca absoluta `marca` (totalEmitido). */
  textoDesde(marca, n = 1200) {
    const inicioBuffer = this.totalSaida - this.buffer.length;
    const de = Math.max(Number.isFinite(marca) ? marca : 0, inicioBuffer);
    if (de >= this.totalSaida) return '';
    return this.buffer.slice(Math.max(0, de - inicioBuffer))
      .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\x1b\][^\x07]*\x07/g, '').replace(/\x1b[()][A-Za-z0-9]/g, '')
      .slice(-n);
  }
  anexar(ws) {
    this.clientes.add(ws);
    if (this.buffer) ws.send(JSON.stringify({ tipo: 'gravacao', trechos: trechos(this.buffer, this.tamanhosDoBuffer(), { encerrado: !this.proc }) }));
    ws.send(JSON.stringify({ tipo: this.proc ? 'vivo' : (this.fim ? 'encerrado' : 'parado'), rotulo: this.rotulo, sobDemanda: this.sobDemanda, codigo: this.codigo }));
    ws.on('message', (raw) => {
      let m; try { m = JSON.parse(String(raw)); } catch { return; }
      if (m.tipo === 'iniciar' && this.sobDemanda) {
        if (this.aoPedirInicio) { try { this.aoPedirInicio(m); } catch (e) { ws.send(JSON.stringify({ tipo: 'erro', texto: e.message })); } } else this.iniciar();
      }
      else if (m.tipo === 'entrada' && typeof m.dados === 'string') { this.aoDigitar?.(m.dados); this.escrever(m.dados); }
      else if (m.tipo === 'tamanho' && Number.isInteger(m.cols) && Number.isInteger(m.rows)) this.redimensionar(m.cols, m.rows);
    });
    ws.on('close', () => this.clientes.delete(ws));
  }
  parar() {
    const p = this.proc;
    this.parando = true;
    try { p?.kill(); } catch { /* já saiu */ }
    // No Linux o kill do pty manda SIGHUP, que um programa travado (o agy esperando login, por exemplo) ignora.
    if (p && process.platform !== 'win32') setTimeout(() => { try { p.kill('SIGKILL'); } catch { /* já saiu */ } }, 2000).unref();
    // No Windows o kill do ConPTY fecha o console, mas o agy (e os MCPs filhos dele) podem seguir vivos, sem tela:
    // foi assim que sessões trocadas por cota ficavam rodando. Encerra a árvore inteira se o processo não saiu.
    if (p?.pid && process.platform === 'win32') setTimeout(() => { if (this.proc === p) { try { execFileSync('taskkill', ['/T', '/F', '/PID', String(p.pid)], { stdio: 'ignore', windowsHide: true }); } catch { /* já saiu */ } } }, 1500).unref();
  }
  resumo() { return { id: this.id, rotulo: this.rotulo, vivo: this.vivo, inicio: this.inicio, fim: this.fim, codigo: this.codigo }; }
}

/** O plugin agy-sdlc já está instalado no Claude Code do usuário? (senão o orquestrador carrega por --plugin-dir) */
function pluginInstalado() {
  try {
    const j = JSON.parse(readFileSync(join(homedir(), '.claude', 'plugins', 'installed_plugins.json'), 'utf8'));
    return Object.keys(j.plugins || j).some((k) => /^agy-sdlc@/.test(k));
  } catch { return false; }
}

/** Marca a pasta do projeto como confiável no Claude Code (o mesmo que responder "Yes, I trust this folder"). */
function confiarNoClaude(repo) {
  const arq = join(homedir(), '.claude.json');
  if (!existsSync(arq)) return;
  const j = JSON.parse(readFileSync(arq, 'utf8'));
  const chave = repo.replace(/\\/g, '/');
  j.projects = j.projects || {};
  const atual = Object.keys(j.projects).find((k) => k.toLowerCase() === chave.toLowerCase());
  if (atual && j.projects[atual].hasTrustDialogAccepted) return;
  copyFileSync(arq, `${arq}.bak-agy-sdlc`);
  j.projects[atual || chave] = { ...(j.projects[atual || chave] || {}), hasTrustDialogAccepted: true };
  writeFileSync(arq, JSON.stringify(j, null, 2));
}

/** Última ação do Claude na sessão (ferramenta + descrição, ou o começo do texto). Lê só o fim do arquivo. */
const cacheAtividade = new Map();
export function atividadeClaude(sessionId) {
  if (!/^[0-9a-f-]{36}$/i.test(sessionId || '')) return null;
  const raiz = join(homedir(), '.claude', 'projects');
  let arq = null;
  try { for (const d of readdirSync(raiz)) { const f = join(raiz, d, `${sessionId}.jsonl`); if (existsSync(f)) { arq = f; break; } } } catch { return null; }
  if (!arq) return null;
  // Cache pela data do arquivo: a tela atualiza a cada segundo e o arquivo só muda quando o Claude age.
  let mtime = 0;
  try { mtime = statSync(arq).mtimeMs; } catch { return null; }
  const cache = cacheAtividade.get(sessionId);
  if (cache && cache.mtime === mtime) return cache.res;
  let txt = '';
  try { const fd = openSync(arq, 'r'); try { const tam = fstatSync(fd).size; const n = Math.min(tam, 400000); const b = Buffer.alloc(n); readSync(fd, b, 0, n, tam - n); txt = b.toString('utf8'); } finally { closeSync(fd); } } catch { return null; }
  let res = null;
  for (const l of txt.split('\n').filter(Boolean).reverse()) {
    let e; try { e = JSON.parse(l); } catch { continue; }
    if (e.type !== 'assistant') continue;
    const partes = Array.isArray(e.message?.content) ? e.message.content : [];
    const ferramenta = [...partes].reverse().find((p) => p.type === 'tool_use');
    if (ferramenta) {
      const i = ferramenta.input || {};
      const desc = i.description || i.prompt?.slice(0, 80) || i.command?.slice(0, 80) || i.file_path || i.url || i.action || '';
      res = { texto: `${ferramenta.name.replace(/^mcp__[^_]+__/, '')}: ${String(desc).replace(/\s+/g, ' ').slice(0, 110)}`, t: e.timestamp };
      break;
    }
    const texto = partes.find((p) => p.type === 'text')?.text;
    if (texto) { res = { texto: texto.replace(/\s+/g, ' ').slice(0, 120), t: e.timestamp }; break; }
  }
  cacheAtividade.set(sessionId, { mtime, res });
  return res;
}

/** Ações do orquestrador no navegador do projeto (histórico + "agindo agora"), do fim da conversa. Cache pela data. */
const cacheAcoesNav = new Map();
export function acoesNavegador(sessionId) {
  const vazio = { agindo: false, acoes: [] };
  if (!/^[0-9a-f-]{36}$/i.test(sessionId || '')) return vazio;
  const raiz = join(homedir(), '.claude', 'projects');
  let arq = null;
  try { for (const d of readdirSync(raiz)) { const f = join(raiz, d, `${sessionId}.jsonl`); if (existsSync(f)) { arq = f; break; } } } catch { return vazio; }
  if (!arq) return vazio;
  let mtime = 0; try { mtime = statSync(arq).mtimeMs; } catch { return vazio; }
  const c = cacheAcoesNav.get(sessionId);
  // "agindo" depende da hora: o cache vale por arquivo igual e no máximo 2 s.
  if (c && c.mtime === mtime && Date.now() - c.em < 2000) return c.res;
  let txt = '';
  try { const fd = openSync(arq, 'r'); try { const tam = fstatSync(fd).size; const n = Math.min(tam, 1500000); const b = Buffer.alloc(n); readSync(fd, b, 0, n, tam - n); txt = b.toString('utf8'); } finally { closeSync(fd); } } catch { return vazio; }
  const res = navegador.acoesNavegadorDe(txt);
  cacheAcoesNav.set(sessionId, { mtime, em: Date.now(), res });
  return res;
}

function envLimpo(extra = {}) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^CLAUDE_?CODE|^CLAUDECODE$/.test(k)) delete env[k]; // sessão nova, não "aninhada"
  // Os terminais do Estúdio são um xterm de verdade: cores sempre. Quem abriu o Estúdio pode ter NO_COLOR/FORCE_COLOR=0
  // (shells de agentes, CI) e o Claude Code e o agy obedecem, saindo em preto e branco.
  for (const k of ['NO_COLOR', 'FORCE_COLOR', 'NODE_DISABLE_COLORS']) delete env[k];
  return { ...env, TERM: 'xterm-256color', COLORTERM: 'truecolor', ...extra };
}

export function envPty(extra = {}) {
  const permitidas = ['CI', 'npm_config_yes'];
  const env = extra && typeof extra === 'object' ? extra : {};
  // O agy do time não se atualiza sozinho (o pty de Claude Code/Codex tira esta chave em envPtyHarness).
  return { ...envLimpo(Object.fromEntries(permitidas.filter((k) => Object.hasOwn(env, k)).map((k) => [k, env[k]]))), AGY_CLI_DISABLE_AUTO_UPDATE: '1' };
}

/**
 * Env do pty de Claude Code / Codex (E4/E6): o do agy (CI, npm_config_yes) + BATUTA_PONTE (já conferido) + o env do motor
 * decidido aqui (harness-tui → envDoHarness: CODEX_HOME do time, sem CLAUDE.md, sem chaves de API). null remove.
 */
export function envPtyHarness(motor, extra = {}) {
  const env = envPty(extra);
  delete env.AGY_CLI_DISABLE_AUTO_UPDATE;
  if (typeof extra?.BATUTA_PONTE === 'string') env.BATUTA_PONTE = extra.BATUTA_PONTE;
  // O rascunho do agente vem do ponte.json do hub, nunca do pedido. O Claude Code põe nele a pasta que manda o modelo usar e a saída dos comandos longos.
  if (motor === 'claude' && ponteValida(env.BATUTA_PONTE)) { const p = lerJson(env.BATUTA_PONTE, null)?.ctx?.rascunho; if (rascunhoValido(p)) env.CLAUDE_CODE_TMPDIR = p; }
  for (const [k, v] of Object.entries(envDoHarness(motor))) { if (v === null || v === undefined) delete env[k]; else env[k] = v; }
  return env;
}

export async function iniciarEstudio(repo, porta = 4710, { novoToken = false, pastaRotas = join(AQUI, 'rotas'), aoEncerrar = () => process.exit(0) } = {}) {
  // Mesmo link depois de reiniciar: reaproveita o token anterior (a aba aberta reconecta sozinha).
  // --novo-token troca (por exemplo, se o link vazou).
  let token = null;
  if (!novoToken) {
    // Token gravado num registro versionado no git veio de outro lugar pelo repositório: não é reaproveitado.
    if (!versionado(repo, '.agy-sdlc/estudio-servidor.json')) {
      try { const t = new URL(lerJson(join(repo, '.agy-sdlc', 'estudio-servidor.json'), {}).url || '').searchParams.get('t'); if (/^[0-9a-f]{48}$/.test(t || '')) token = t; } catch { /* sem registro */ }
    }
  }
  token = token || gerarToken();
  const team = lerTeam(repo);
  const terminais = new Map();
  const nomeProj = repo.split(/[\\/]/).pop().replace(/[^\w.-]/g, '-');
  const pluginDir = join(AQUI, '..');
  // Sessão do orquestrador com id fixo por projeto: a 1ª vez cria (--session-id), as próximas retomam (-r),
  // então depois de uma queda o card volta à mesma conversa. O nome aparece no /resume do Claude Code.
  const regOrq = join(repo, '.agy-sdlc', 'orquestrador.json');
  // W8: o canal MCP do orquestrador. O Estúdio emite o token uma vez (no disco só o hash) e o grava SÓ na config do servidor MCP, fora do
  // repo: nunca no ambiente da sessão, que o shell, o hub e os agentes herdariam.
  let tokenCanal = '';
  const tokenDoCanal = () => { try { tokenCanal ||= emitirTokenOrquestrador({ repo }); } catch { /* sem canal */ } return tokenCanal; };
  // Configs MCP do orquestrador: o navegador do projeto (VPS) e o canal batuta. O token do canal só existe nesses arquivos.
  const mcpArquivos = (t) => {
    const l = [];
    if (navegadorDisponivel(t)) l.push(navegador.gravarMcpOrquestrador(repo));
    try { l.push(gravarMcpDoCanal({ repo, token: tokenDoCanal() })); } catch { /* sem canal, o orquestrador segue só com a CLI */ }
    // MCPs que o dono liberou ao orquestrador (team.json → mcp.orquestrador): arquivo privado, fora do projeto.
    try {
      const { servidores, fora } = mcpsDoOrquestrador(t, { aprovados: lerMcpsAprovados({ repo }) });
      for (const f of fora) console.log(`orquestrador: o MCP "${f.nome}" do team.json não entra (${f.motivo})`);
      const a = gravarMcpsDoDono({ repo, servidores }); if (a) l.push(a);
    } catch { /* sem eles, o orquestrador segue com o canal */ }
    return l;
  };
  /** Por que o orquestrador não abre com a config do painel Time (motor que não é de orquestrador), ou null. */
  const recusaOrq = () => {
    const t = equipeComOrquestradorEfetivo(lerTeam(repo), lerJson(regOrq, {}));
    const c = configOrq(t);
    return !MOTORES_ORQ_SUPORTADOS.includes(c.motor) ? montarComandoOrq({ repo, team: t }).erro : null;
  };
  /** Comando do orquestrador pelo harness do painel Time. `orquestrador_cmd` do team.json (legado) manda no comando inteiro. */
  const prepararOrq = ({ gravar = true, nova = false, perfil = null } = {}) => {
    const regAtual = lerJson(regOrq, {});
    const t = equipeComOrquestradorEfetivo(lerTeam(repo), regAtual);
    if (t.estudio?.orquestrador_cmd) return { ok: true, legado: true, cmd: t.estudio.orquestrador_cmd };
    const r = montarComandoOrq({ repo, team: t, reg: regAtual, nova, nomeProj, pluginInstalado: pluginInstalado(), pluginDir, mcpArquivos: mcpArquivos(t), mcpDoDono: Object.keys(mcpsDoOrquestrador(t, { aprovados: lerMcpsAprovados({ repo }) }).servidores), tokenCanal: configOrq(t).motor === 'agy' ? tokenDoCanal() : '', modeloPadrao: modeloClaude(), semModelo: !!perfil, home: homedir() });
    if (r.ok && gravar) gravarJson(regOrq, { ...regAtual, ...r.reg });
    return r;
  };
  // Perfil de LLM do orquestrador (claude-kit). null = Claude original (a conta logada).
  const lerRegOrq = () => lerJson(regOrq, {});
  const gravarRegOrq = (extra) => gravarJson(regOrq, { ...lerRegOrq(), ...extra });
  // O Claude Code encerra shells em segundo plano quando a RAM aperta. O estágio do hub roda num desses e pode levar
  // uma hora: morto no meio, o build se perde e o modo ausente para. O orquestrador nasce com o reap desligado.
  const ENV_ORQ = { AGY_SDLC_DENTRO_ESTUDIO: '1', AGY_SDLC_ORQ: '1', CLAUDE_CODE_DISABLE_BG_SHELL_PRESSURE_REAP: '1' };
  const envOrq = (perfil) => ({ ...semProvedor(envLimpo()), ...ENV_ORQ, ...envDoPerfil(perfil) });
  // Modelo do Claude original: team.json → estudio.modelo_claude, senão o "model" do ~/.claude/settings.json, senão opus.
  const modeloClaude = () => {
    const m = team.estudio?.modelo_claude || lerJson(join(homedir(), '.claude', 'settings.json'), {}).model || 'opus';
    return /^[\w.[\]-]{1,80}$/.test(m) ? m : 'opus';
  };
  const argsOrq = (c) => (process.platform === 'win32' ? ['-NoLogo', '-NoExit', '-Command', c] : ['-lc', `${c}; exec ${process.env.SHELL || 'bash'}`]);
  const harnessInicial = configOrq(equipeComOrquestradorEfetivo(team, lerJson(regOrq, {}))).motor; // só o rótulo: o comando de verdade é montado ao iniciar (antesDeIniciar)
  const cmdOrq = NOME_HARNESS[harnessInicial] || String(harnessInicial);
  let controleCota = null;
  const orq = new Terminal('orq', {
    rotulo: cmdOrq, sobDemanda: true, cwd: repo,
    env: envLimpo(ENV_ORQ), // o hook de início de sessão sabe que este Claude já está no Estúdio
    cmd: binDoHarness(harnessInicial)[0], args: [], // trocados em antesDeIniciar (o harness e o modelo vêm do painel Time)
  });
  // Alertas do time: o hub manda para cá; vão juntos para o terminal do orquestrador (acorda ele se estiver parado).
  const alertasRecentes = [];
  let filaAlertas = [];
  let timerAlertas = null;
  const hubArq = join(AQUI, '..', 'hub', 'agy-hub.mjs');
  const TROCA_COTA_MS = 'o Estúdio está trocando o orquestrador por causa da cota: tente de novo em um minuto';
  const adiarAlertas = () => { clearTimeout(timerAlertas); timerAlertas = setTimeout(entregarAlertas, 3000); };
  async function entregarAlertas() {
    timerAlertas = null;
    if (!filaAlertas.length) return;
    if (orq.trocando) { adiarAlertas(); return; } // devolve o lote à fila: nada se perde e nada é colado no terminal que vai fechar
    const lote = filaAlertas; filaAlertas = [];
    if (!lote.length) return;
    const texto = lote.map((a) => textoAlerta(a, hubArq)).join('\n\n');
    if (!orq.vivo) { if (lerAusente(repo) && !orq.trocando) orq.iniciar(); else return; } // sem orquestrador aberto e dono presente: fica no registro e na tela
    if (orq.trocando) { filaAlertas = [...lote, ...filaAlertas]; adiarAlertas(); return; }
    await enviarAoOrq(comOrdemAusente(repo, texto), false, { soClaude: true }).catch(() => {}); // sem o Claude pronto, o alerta fica no registro e na tela
  }
  /** Mensagem para o orquestrador OpenCode: um arquivo por mensagem, gravado inteiro antes de aparecer com o nome final. */
  let seqEntradaOc = 0;
  function entregarNaEntradaOc(pasta, texto) {
    mkdirSync(pasta, { recursive: true, mode: 0o700 });
    const nome = `${String(Date.now()).padStart(15, '0')}-${String(++seqEntradaOc).padStart(6, '0')}`;
    const tmp = join(pasta, `${nome}.tmp`);
    writeFileSync(tmp, JSON.stringify({ texto }), { mode: 0o600 });
    renameSync(tmp, join(pasta, `${nome}.json`));
  }
  /** Espera a TUI do Claude ficar quieta (pronta para digitar) e cola o texto com Enter. */
  async function enviarAoOrq(texto, novo, { soClaude = false } = {}) {
    const porArquivo = () => orq.direto && orq.harness === 'opencode' && !!orq.entradaOc;
    await esperarTerminal({ tamanho: () => orq.buffer.length, vivo: () => orqEstado.vivo(), pronto: () => orqEstado.pronto(), porArquivo, novo, soClaude });
    // Texto de agente ou de alerta pode trazer ESC e outros controles; um ESC[201~ no meio encerraria a colagem e
    // o resto viraria tecla digitada. Dentro da colagem só passam texto, tab e quebra de linha.
    texto = String(texto).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '');
    // OpenCode: a mensagem entra pela API da sessão (a ponte lê a pasta de entrada), não pela tela.
    if (porArquivo()) {
      if (!orqEstado.vivo()) throw new Error('o orquestrador fechou antes de receber a mensagem');
      entregarNaEntradaOc(orq.entradaOc, texto);
      return;
    }
    // Sem a tela do Claude pronta (saiu e sobrou o shell, ainda abrindo, pergunta aberta), colar rodaria o texto como comando
    // ou escolheria pelo dono.
    if (soClaude && !orqEstado.pronto()) throw new Error(loginNaTela(saidaDaSessaoAtual(orq), orq.harness) ? LOGIN_CODEX_VENCIDO : 'o orquestrador não está pronto no terminal (pergunta aberta ou ainda abrindo)');
    if (orq.harness === 'codex' && avisosDoCodexAbertos(orq.tela())) { orq.escrever('\x1b'); await new Promise((r) => setTimeout(r, 600)); }
    orq.escrever(`\x1b[200~${texto}\x1b[201~`);
    // Texto longo demora a entrar na caixa: Enter cedo demais fica perdido e a mensagem não sai.
    // Envia o Enter e confere; se o começo do texto continua na caixa de digitação, envia de novo.
    const inicio = texto.replace(/\s+/g, '').slice(0, 24);
    const naCaixa = () => estaNaCaixa(orq.tela().replace(/\x1b\][\s\S]*?(?:\x07|\x1b\\)/g, '').replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, ''), inicio);
    for (let tentativa = 0; tentativa < 4; tentativa++) {
      await new Promise((r) => setTimeout(r, 900 + tentativa * 600));
      if (soClaude && !orqEstado.vivo()) throw new Error('o orquestrador fechou antes de receber a mensagem');
      orq.escrever('\r');
      await new Promise((r) => setTimeout(r, 1500));
      if (!naCaixa()) break;
    }
  }
  // Modo ausente: se o orquestrador (re)abre com trabalho pendente — por exemplo depois de uma queda —,
  // o Estúdio manda ele continuar sozinho. Sem isso a sessão retomada ficaria esperando alguém digitar.
  function continuarSeAusente() {
    const a = lerAusente(repo);
    if (!a || a.parado || orq.envioManual || orq.trocando) return;
    const itens = pendencias(repo, a);
    if (!itens.length) return;
    const texto = `[agy-sdlc · modo ausente] O Estúdio reabriu o orquestrador e ainda há trabalho: ${itens.map((i) => `${i.slug} (${i.situacao})`).join('; ')}. Continue de onde parou com /agy-sdlc:run ${itens[0].slug}, sem perguntar.`;
    setTimeout(() => { if (!orq.envioManual && !orq.trocando) enviarAoOrq(comEstado(repo, texto), true, { soClaude: true }).catch(() => {}); }, 500);
  }
  orq.antesDeIniciar = () => {
    setTimeout(continuarSeAusente, 0);
    const nova = !!orq.novaConversa; orq.novaConversa = false;
    const reg = lerRegOrq();
    const t = equipeComOrquestradorEfetivo(lerTeam(repo), reg);
    const cfgO = configOrq(t);
    const recusa = recusaOrq();
    if (recusa) { avisarOrq(recusa, 'erro'); return false; } // motor que não é de orquestrador: o terminal não abre
    if (cfgO.motor === 'claude') confiarNoClaude(repo);
    // Ambiente do perfil gravado; se a chave sumiu, volta ao Claude original e avisa (nunca herda provedor). Perfil só vale no Claude.
    if (reg.paradoPeloDono) gravarRegOrq({ paradoPeloDono: null });
    if (reg.perfil && cfgO.motor !== 'claude') { gravarRegOrq({ perfil: null }); avisarOrq(`o perfil ${reg.perfil} só vale no Claude Code; o orquestrador abre com ${NOME_HARNESS[cfgO.motor]}`); reg.perfil = null; }
    try { orq.env = envOrq(reg.perfil || null); orq.perfil = reg.perfil || null; }
    catch (e) { orq.env = envOrq(null); orq.perfil = null; gravarRegOrq({ perfil: null }); avisarOrq(`perfil ${reg.perfil} indisponível (${e.message}); iniciado com o Claude original`); }
    // Esforço do orquestrador (painel Time → team.json orquestrador; sem ele vale o do settings ou do perfil).
    orq.esforco = cfgO.esforco;
    const c = prepararOrq({ nova, perfil: orq.perfil });
    if (!c.ok) { avisarOrq(c.erro, 'erro'); return false; }
    if (c.legado) {
      // orquestrador_cmd do team.json: o dono manda no comando inteiro, num shell, como sempre foi.
      orq.direto = false; orq.harness = 'claude'; orq.eventosPonte = null;
      orq.cmd = process.platform === 'win32' ? 'powershell.exe' : (process.env.SHELL || 'bash'); orq.rotulo = c.cmd; orq.args = argsOrq(c.cmd);
    } else {
      // Pela ponte de hooks (política do papel orquestrador), direto no binário do harness: o terminal é o próprio Claude ou Codex.
      orq.direto = true; orq.harness = c.motor; orq.eventosPonte = c.eventos;
      orq.cmd = c.cmd; orq.args = c.args; orq.rotulo = c.rotulo; orq.env = { ...orq.env, ...c.env };
      orq.registroOc = c.registroOc || null; orq.entradaOc = c.entrada || null; // OpenCode: id da sessão e a pasta por onde as mensagens entram
      if (c.aviso) avisarOrq(c.aviso);
      if (c.semSandbox) { // o Codex sem sandbox do sistema: a trava é a política do hub; o dono vê no card e no registro
        avisarOrq(c.avisoSandbox);
        try { evento(repo, { tipo: 'orquestrador_sem_sandbox', harness: c.motor, sandbox: c.sandbox, motivo: c.avisoSandbox }); } catch { /* registro: melhor esforço */ }
      }
    }
    orq.limiteVisto = orq.totalEmitido(); // a detecção de cota só olha o que vier depois deste início
    controleCota?.reiniciar?.();
    // O Estúdio que voltar (atualização, PC reiniciado) reabre este orquestrador. Não vale para o `orquestrador_cmd`: é um comando do team.json, que muda num pull.
    marcarOrqAberto(repo, !c.legado);
  };
  /** O orquestrador estava aberto quando o Estúdio caiu, e não foi o dono que o fechou: volta na mesma conversa, sem mandar mensagem. */
  const reabrirOrq = () => {
    if (!orqEstavaAberto(repo) || lerTeam(repo).estudio?.orquestrador_cmd || lerRegOrq().paradoPeloDono || orq.vivo || orq.trocando || lerParada(repo)) return false;
    orq.iniciar();
    return true;
  };
  /** Pedido de início pela tela: grava perfil e "conversa nova" e inicia. Erro (perfil sem chave) volta ao navegador. */
  orq.aoPedirInicio = (m) => {
    if (orq.trocando) throw new Error(TROCA_COTA_MS);
    // Começar com outra IA: vira a principal (a mesma linha Orquestrador do painel Time), e a reserva em curso acaba.
    if (m.motor) {
      const escolha = orquestradorCom(teamDoDono(repo), String(m.motor));
      if (escolha) salvarTime(repo, { orquestrador: escolha });
      gravarRegOrq({ emReserva: null });
    }
    const recusa = recusaOrq();
    if (recusa) throw new Error(recusa); // volta ao navegador: motor que não é de orquestrador
    const perfil = m.perfil && configOrq(lerTeam(repo)).motor === 'claude' ? String(m.perfil) : null;
    envDoPerfil(perfil); // valida antes de iniciar
    gravarRegOrq({ perfil });
    orq.novaConversa = m.nova === true;
    orq.iniciar();
  };
  /** Encerra o orquestrador (árvore inteira: o PowerShell e o Claude dentro dele). */
  const pararOrq = () => {
    const pid = orq.proc?.pid;
    if (pid && process.platform === 'win32') { try { execFileSync('taskkill', ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true }); } catch { /* já saiu */ } }
    orq.parar();
  };
  // Aviso do Estúdio sobre o orquestrador: vai para a lista de alertas (aparece como notificação na tela).
  function avisarOrq(detalhe, nivel = 'atencao') {
    alertasRecentes.push({ slug: '-', run: '-', agente: 'orquestrador', codigo: 'orquestrador_perfil', nivel, detalhe, t: new Date().toISOString() });
    if (alertasRecentes.length > 50) alertasRecentes.shift();
  }

  // Codex não aceita id de sessão fixo e o agy também não: o id nasce com a conversa. Copia o id para o registro
  // (o `resume`/`--conversation` usa) e a troca de cota chama antes de montar emReserva.
  function anotarSessaoOrq() {
    // Codex: a ponte vê o id no SessionStart.
    if (orq.vivo && orq.harness === 'codex' && orq.eventosPonte) {
      const id = sessaoDaPonte(orq.eventosPonte);
      const reg = lerRegOrq();
      if (id && reg.harness === 'codex' && reg.sessionId !== id) gravarRegOrq({ sessionId: id });
      return;
    }
    // OpenCode: o id nasce no servidor do orquestrador e a ponte o grava no registro dela.
    if (orq.vivo && orq.harness === 'opencode' && orq.registroOc) {
      const id = lerJson(orq.registroOc, {}).sessao;
      const reg = lerRegOrq();
      if (/^ses_[A-Za-z0-9]{6,80}$/.test(String(id || '')) && reg.harness === 'opencode' && reg.sessionId !== id) gravarRegOrq({ sessionId: id });
      return;
    }
    // Antigravity: pasta no brain do HOME do orquestrador.
    if (orq.vivo && orq.harness === 'agy') {
      const id = ultimaConversaAgyOrq(repo);
      const reg = lerRegOrq();
      if (id && reg.harness === 'agy' && reg.sessionId !== id) gravarRegOrq({ sessionId: id });
    }
  }
  // Codex não aceita id de sessão fixo: o id nasce com a conversa. A ponte o vê no SessionStart e o registro guarda para o `resume`.
  setInterval(anotarSessaoOrq, 5000).unref();
  // Antigravity: o id da conversa nasce com a sessão (pasta no brain do HOME do orquestrador); o registro o guarda para o --conversation.
  setInterval(anotarSessaoOrq, 5000).unref();
  // Mensagem automática que acorda o orquestrador (vigia, despertador): só entra se o terminal estiver livre, no máximo 6 em 10 min.
  const orqEstado = criarOrqEstado({ orq, ocupado: (t) => ocupado(t), lerReg: lerRegOrq, gravarReg: gravarRegOrq });
  // Rollout do Codex desta conversa (quando o harness é codex), lido do fim do arquivo: cota, retomada por API e fim de estágio.
  const lerRolloutCodexOrq = () => {
    if ((orq.harness || 'claude') !== 'codex') return null;
    const arq = rolloutDoCodex(homeCodexOrq(repo), lerRegOrq().sessionId);
    return arq ? fimDoArquivo(arq) : null;
  };
  // Cota do orquestrador (orq-cota.mjs): no Claude com perfil reserva vale a troca de perfil; nos outros casos decide
  // reserva de harness ou espera; passada a voltaEm, volta ao principal. A máquina fica no módulo; aqui só a ligação.
  controleCota = criarTrocaCota({
    relogio: Date.now,
    tela: (n) => orq.tela(n),
    textoDesde: (marca, n) => orq.textoDesde(marca, n),
    marcaTurno: () => orq.marcaDoTurno(),
    bufferLength: () => orq.totalEmitido(),
    lerVisto: () => orq.limiteVisto || 0,
    marcarVisto: (n) => { orq.limiteVisto = n; },
    lerReg: lerRegOrq,
    gravarReg: gravarRegOrq,
    anotarSessao: anotarSessaoOrq,
    lerTeam: () => lerTeam(repo),
    harnessAtual: () => orq.harness,
    vivo: () => orq.vivo,
    ocupado: () => orqEstado.estado().ocupado,
    digitando: () => orqEstado.digitando(),
    pergunta: () => orqEstado.estado().pergunta,
    estagioVivo: () => {
      if (lerTeam(repo)?.laco === 'hub') return false; // estágio do hub é processo destacado do Estúdio, não depende deste terminal
      try { return demandas(repo).some((d) => estagioRodando(repo, d.slug)); } catch { return false; }
    },
    lerEnvioManual: () => !!orq.envioManual,
    marcarEnvioManual: (v) => { orq.envioManual = !!v; },
    marcarTrocando: (v) => { orq.trocando = !!v; },
    escrever: (d) => orq.escrever(d),
    parar: async () => {
      pararOrq();
      for (let i = 0; i < 50 && orq.vivo; i++) await new Promise((r) => setTimeout(r, 100));
    },
    iniciar: () => orq.iniciar(),
    enviar: (texto, novo) => enviarAoOrq(texto, novo, { soClaude: true }),
    comEstado: (texto) => comEstado(repo, texto),
    avisar: (texto, nivel) => avisarOrq(texto, nivel),
    alertarDono: (a) => alertarDono(repo, a),
    alertarReserva: (decisao) => alertarDono(repo, { tipo: decisao.alerta.tipo, texto: decisao.alerta.texto }),
    registrarEspera: (decisao) => registrarCotaOrquestrador(repo, decisao, { agora: Date.now() }),
    decidir: decidirCotaOrquestrador,
    lerRateLimitsCodex: () => rateLimitsDoRollout({ codexHome: homeCodexOrq(repo), sessionId: lerRegOrq().sessionId }),
    lerRolloutCodex: lerRolloutCodexOrq,
    inicio: () => orq.inicio,
    evento: (obj) => evento(repo, obj),
    validarPerfil: (id) => { try { envDoPerfil(id); return null; } catch (e) { return e.message; } },
    perfilRotulo: rotuloDe,
  });
  if (!modoTeste()) setInterval(() => { controleCota.tocar().catch(() => {}); }, Number(process.env.AGY_SDLC_COTA_ORQ_MS) || 5000).unref();
  let acordadasEm = [];
  /** Por que não dá para acordar agora (código de vigia-textos.mjs, rec.<código>), ou null. `ignorarOcupado` (fim de estágio no Codex) só pula o ocupado. */
  function recusaAcordar() {
    const { ignorarOcupado = false, semTeto = false } = arguments[0] || {}; // fora da assinatura: tests/retomada-api-harness.test.mjs:17 lê a função pelo texto `recusaAcordar()`
    if (orq.trocando) return 'troca';
    if (orq.envioManual) return 'envio';
    const e = orqEstado.estado();
    if (e.digitando) return 'digitando';
    if (e.ocupado && !ignorarOcupado) return 'ocupado';
    if (e.pergunta) return 'pergunta';
    acordadasEm = acordadasEm.filter((x) => Date.now() - x < 10 * 60000);
    return acordadasEm.length >= 6 && !semTeto ? 'teto' : null;
  }
  /** Inicia o orquestrador se preciso e manda o texto com o resumo de estado. Quem chama confere recusaAcordar antes. */
  async function acordarOrq(texto, { semTeto = false } = {}) {
    orq.envioManual = true; // a mensagem já leva a instrução: o "continuar" automático não entra
    if (!semTeto) acordadasEm.push(Date.now());
    try {
      const novo = !orqEstado.vivo();
      if (novo && orq.vivo) { pararOrq(); for (let i = 0; i < 25 && orq.vivo; i++) await new Promise((r) => setTimeout(r, 200)); } // só sobrou o shell
      orq.iniciar();
      await enviarAoOrq(comEstado(repo, texto), novo, { soClaude: true });
    } finally { if (!orq.trocando) orq.envioManual = false; }
  }
  // Despertador (agy-hub despertar): vencido, acorda o orquestrador com a nota. Terminal ocupado: tenta de novo no próximo minuto.
  // Orquestrador que o dono fechou não reabre por causa dele: a nota espera. Três envios sem sucesso: sai da lista e vira alerta na tela.
  const falhasDespertador = new Map();
  function tocarDespertador() {
    const v = despertador.vencidos(repo);
    if (!v.length || recusaAcordar() || orqEstado.estado().paradoPeloDono) return;
    const tirar = (l) => { if (l.length) try { despertador.remover(repo, l.map((d) => d.id)); } catch { /* arquivo em uso: no próximo minuto */ } };
    acordarOrq(despertador.textoDespertador(v)).then(() => tirar(v), (e) => {
      const desistir = v.filter((d) => { const n = (falhasDespertador.get(d.id) || 0) + 1; falhasDespertador.set(d.id, n); return n >= 3; });
      tirar(desistir);
      for (const d of desistir) avisarOrq(`o despertador não conseguiu acordar o orquestrador (${e.message}): ${d.nota}`, 'erro');
    });
  }
  // F22: turno que morreu por erro de API deixa a conversa parada e nada a acordava: uma retomada por erro, com teto
  // por hora (orq-api-erro.mjs). Claude lê a transcrição; no Codex vale o rollout (com a tela de reserva); agy lê só
  // o que saiu depois do último Enter.
  let retomandoApi = false;
  const esperaApiBruta = process.env.AGY_SDLC_RETOMADA_API_ESPERA_MS;
  const esperaApi = esperaApiBruta !== undefined && esperaApiBruta !== '' && Number.isFinite(Number(esperaApiBruta)) ? Number(esperaApiBruta) : undefined;
  const fonteErroTela = criarFonteErroApi({
    harness: () => orq.harness || 'claude',
    marca: () => orq.marcaDoTurno(),
    lerRollout: lerRolloutCodexOrq,
    lerTela: () => {
      const marca = orq.marcaDoTurno();
      return marca == null ? '' : orq.textoDesde(marca, 2000);
    },
    inicio: () => orq.inicio,
  });
  const fonteErroApi = () => {
    if (!orqEstado.vivo()) return null;
    const harness = orq.harness || 'claude';
    if (harness === 'claude') {
      const arq = arquivoDaSessao(lerRegOrq().sessionId);
      return arq ? erroDeApiNoFim(fimDoArquivo(arq)) : null;
    }
    if (harness !== 'codex' && harness !== 'agy') return null;
    return fonteErroTela();
  };
  // Na tela com erro de API, "esc to interrupt" antes do erro é resto do turno e não segura a retomada.
  const telaEmErroApi = () => {
    const h = orq.harness || 'claude';
    if (h !== 'codex' && h !== 'agy') return false;
    const m = orq.marcaDoTurno();
    return m != null && !!erroDeApiNaTela(orq.textoDesde(m, 2000), h);
  };
  const retomadaApi = criarRetomadaApi({
    fonte: fonteErroApi,
    harness: () => orq.harness || 'claude',
    espera: esperaApi,
    enviar: (texto) => acordarOrq(texto),
    recusa: () => {
      const r = recusaAcordar();
      if (r === 'ocupado' && telaEmErroApi()) return orqEstado.estado().paradoPeloDono ? 'dono' : null;
      return r || (orqEstado.estado().paradoPeloDono ? 'dono' : null);
    },
    registrar: (o) => { try { appendFileSync(join(repo, '.agy-sdlc', 'eventos.jsonl'), JSON.stringify({ t: new Date().toISOString(), ...o }) + '\n'); } catch { /* sem eventos */ } },
    avisar: (texto) => avisarOrq(texto, 'erro'),
  });
  // Modo ausente parado: o Estúdio acorda o orquestrador (ele não tem relógio). Ver deveAcordar em ausente.mjs:
  // hora marcada (--retomar-em), projeto que andou, ou nova tentativa a cada 30 min enquanto houver pendência.
  let retomandoInfra = false;
  // Celular Android: o servidor do adb fica aberto fora das sandboxes (celular.mjs) e reabre se alguém o derrubar.
  const cuidarDoAdb = () => { garantirAdb(repo).catch(() => {}); };
  if (!modoTeste()) setTimeout(cuidarDoAdb, 500).unref();
  if (!modoTeste()) setInterval(() => { // modo de teste (G5/N1) só lê: sem despertador, retomada de infra nem de modo ausente
    try { tocarDespertador(); } catch { /* arquivo em uso: no próximo minuto */ }
    cuidarDoAdb();
    if (!retomandoApi) { retomandoApi = true; retomadaApi.tocar().catch(() => {}).finally(() => { retomandoApi = false; }); }
    // Demanda concluída cujo código já entrou na base por fora: o hub registra (ja_na_base) e ela sai das listas.
    try { registrarJaNaBase(repo); } catch { /* git ocupado: no próximo minuto */ }
    try {
      if (!retomandoInfra && lerTeam(repo).laco !== 'hub' && demandas(repo).some((d) => d.estado === 'aguardando_infra')) {
        retomandoInfra = true;
        retomarInfra(repo).catch(() => {}).finally(() => { retomandoInfra = false; });
      }
    } catch { retomandoInfra = false; }
    let a; let w;
    // ausente.json versionado veio pelo repositório: não é autorização do dono desta máquina.
    try { a = versionado(repo, '.agy-sdlc/ausente.json') ? null : lerAusente(repo); w = a?.parado ? deveAcordar(repo, a) : null; } catch { return; }
    if (!w || ocupado(orq) || orq.envioManual || orqEstado.digitando()) return;
    retomarAusente(repo, a, w);
    try { appendFileSync(join(repo, '.agy-sdlc', 'eventos.jsonl'), JSON.stringify({ t: new Date().toISOString(), tipo: 'ausente_retomado', motivo: w.motivo }) + '\n'); } catch { /* sem eventos */ }
    acordarOrq(`[agy-sdlc · modo ausente] Retomando sozinho: ${w.motivo}. Rode agy-hub ausente --status e siga as pendências sem perguntar. Se ainda não der (cota, bloqueio), pare de novo com ausente --parar --motivo "..." --retomar-em <hora>.`).catch(() => {});
  }, Number(process.env.AGY_SDLC_ACORDAR_MS) || 60000).unref();
  // F8: com team.laco === 'hub' o hub roda os estágios e só acorda o orquestrador para decidir (laco-casca.mjs).
  const laco = criarLaco({ repo, lerTeam, acordar: acordarOrq, recusa: () => recusaAcordar() || (orqEstado.estado().paradoPeloDono ? 'dono' : null), intervaloMs: Number(process.env.AGY_SDLC_LACO_MS) || Number(process.env.AGY_SDLC_ACORDAR_MS) || undefined });
  if (!modoTeste()) laco.iniciar(); // modo de teste (G5/N1) só lê: o laço roda estágios e acorda o orquestrador
  // Sem aviso de fim de segundo plano no harness (Codex/agy): o Estúdio acorda o orquestrador quando o estágio termina.
  const fimEstagio = criarFimEstagio({
    repo,
    relogio: Date.now,
    // Sem o teto de 6 em 10 min, que é contra aviso em círculo: cada fim de estágio é trabalho feito, e o hub já limita as tentativas. Com duas
    // demandas em paralelo o teto deixava as duas paradas por minutos.
    acordar: (texto) => acordarOrq(texto, { semTeto: true }),
    recusa: (opcoes) => recusaAcordar({ ...opcoes, semTeto: true }) || (orqEstado.estado().paradoPeloDono ? 'dono' : null),
    harness: () => orq.harness || 'claude',
    lerRollout: lerRolloutCodexOrq,
    team: () => lerTeam(repo),
    estagioVivo: (slug) => estagioRodando(repo, slug),
    vivo: () => orqEstado.vivo(),
    paradoPeloDono: () => !!orqEstado.estado().paradoPeloDono,
    registrar: (o) => { try { appendFileSync(join(repo, '.agy-sdlc', 'eventos.jsonl'), JSON.stringify(o) + '\n'); } catch { /* sem eventos */ } },
    intervaloMs: Number(process.env.AGY_SDLC_FIM_ESTAGIO_MS) || undefined,
  });
  if (!modoTeste()) fimEstagio.iniciar(); // modo de teste (G5/N1) só lê
  terminais.set('orq', orq);
  const [agyExe, ...agyPre] = agyBin();
  // Origens aceitas: o próprio Estúdio e as publicadas por túnel (VPS atrás do Cloudflare Access), declaradas em
  // AGY_SDLC_ESTUDIO_ORIGENS (separadas por vírgula) ou em team.json → estudio.origens. Só https, origem exata.
  const extras = [...String(process.env.AGY_SDLC_ESTUDIO_ORIGENS || '').split(','), ...(Array.isArray(team.estudio?.origens) ? team.estudio.origens : [])]
    .map((o) => String(o).trim().replace(/\/+$/, '')).filter((o) => /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(o));
  // Portal (agy-hub portal): a página do Estúdio chega por ele em /<projeto>/, com a origem do portal.
  const portaPortal = Number(lerJson(join(homeAgy(), 'portal.json'), null)?.porta) || Number(process.env.AGY_SDLC_PORTAL_PORTA) || 4700;
  const origens = new Set([`http://127.0.0.1:${porta}`, `http://localhost:${porta}`, `http://127.0.0.1:${portaPortal}`, `http://localhost:${portaPortal}`, ...extras]);
  const conexoes = criarConexoes();
  const podeTrocar = criarLimiteTroca();
  const autorizado = (req, url) => {
    const o = req.headers.origin;
    if (o && !origens.has(o)) return false;
    return iguais(req.headers['x-estudio-token'] || url.searchParams.get('t'), token);
  };
  const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)); };
  // Card só mostra terminal se o pty existe neste servidor (depois de reiniciar, volta ao resumo de eventos).
  const telaDe = (id) => {
    const m = /^([A-Za-z0-9][\w-]*)\.([\w-]+)\.([\w-]+)$/.exec(id || '');
    return m ? join(repo, 'specs', m[1], 'runs', m[2], m[3], 'tela.ansi') : null;
  };
  /** Terminal de um id: o vivo/em memória, ou reconstruído da tela salva (depois de reiniciar o Estúdio). */
  const terminalDe = (id) => {
    if (terminais.has(id)) return terminais.get(id);
    const arq = telaDe(id);
    if (!arq || !existsSync(arq)) return null;
    const term = new Terminal(id, { rotulo: id, cmd: agyExe, args: [], cwd: repo, env: envLimpo(), sobDemanda: false });
    term.restaurar(arq);
    terminais.set(id, term);
    return term;
  };
  // Card mostra terminal se há um vivo, um em memória ou uma tela salva; senão, o resumo de eventos.
  // O terminal diz o que está acontecendo de fato: Claude Code mostra "esc to interrupt" enquanto trabalha,
  // e o agy mostra "esc to cancel".
  const ocupado = (term) => {
    if (!term?.vivo) return false;
    if (term === orq && orq.harness === 'opencode' && orq.eventosPonte && ultimoTurnoDaPonte(orq.eventosPonte) === 'fim_turno') return false;
    const t = term.tela(3000).replace(/\x1b\][\s\S]*?(?:\x07|\x1b\\)/g, '').replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, '');
    const trecho = t.slice(-1500);
    if (/esc (?:to )?interrupt|Working \(/i.test(trecho)) return true; // OpenCode: `esc interrupt`
    if (/esc to cancel/i.test(trecho)) {
      // O menu de limite do Claude traz "Esc to cancel" no rodapé: com a mensagem de cota na tela, não é trabalho em curso.
      return !(term.harness === 'claude' && cotaNaTela(t, 'claude'));
    }
    return false;
  };
  const orqOcupado = () => orq.vivo && Date.now() - (orq.ultimaSaida || 0) < 4000;
  // OpenCode: o hub sobe o ACP com servidor HTTP (porta + senha em <run>/opencode-servidor.json, que o navegador
  // nunca recebe). O card abre "opencode attach" na mesma sessão: TUI real, enquanto o hub segue decidindo as permissões.
  const [ocExe, ...ocPre] = opencodeBin();
  const anexados = new Set();
  const anexarOpencode = (slug, n, id) => {
    if (terminais.get(id)?.vivo || !/^ses_[A-Za-z0-9]+$/.test(n.sessionId || '')) return;
    const base = pastaRun(slug, n.run, n.id);
    const srv = base ? lerJson(join(base, ARQ_SERVIDOR_OC), null) : null;
    if (!srv?.url || !/^http:\/\/127\.0\.0\.1:\d+$/.test(srv.url)) return;
    const chave = `${id}|${srv.url}|${n.sessionId}`;
    if (anexados.has(chave)) return; // uma tentativa por servidor: se o attach cair, não fica relançando a cada tique
    anexados.add(chave);
    const cwd = srv.cwd && existsSync(srv.cwd) && (dentro(srv.cwd, repo) || dentro(srv.cwd, raizWorktrees(repo))) ? srv.cwd : repo;
    const atual = terminais.get(id);
    const term = new Terminal(id, { rotulo: `${n.id} · OpenCode`, cmd: ocExe, args: [...ocPre, 'attach', srv.url, '--session', n.sessionId, '--dir', cwd], cwd, env: envLimpo({ OPENCODE_SERVER_PASSWORD: srv.senha }), sobDemanda: false });
    term.arquivo = telaDe(id);
    if (atual && atual.rotulo === term.rotulo) term.herdar(atual, '\r\n\x1b[33m─── reconectado ───\x1b[0m\r\n');
    terminais.set(id, term);
    term.iniciar();
  };
  // E6-5: a conversa aberta com produto/arquiteto aparece como terminal no card permanente do papel (com ou sem demanda).
  const comConversas = (g) => {
    for (const n of g.time || []) {
      const conv = CONVERSAVEIS.includes(n.papel) ? terminais.get(idDaConversa(n.papel)) : null;
      if (conv?.vivo) Object.assign(n, { pty: conv.id, conversando: true, estado: 'ativo', status: 'conversando', statusChave: 'conversando' });
      else {
        // Fundação e plano: o papel trabalha sem card de run, e o terminal dele aparece aqui.
        const t = terminalDoPapel([...terminais.values()].map((x) => x.resumo()), n.papel);
        n.pty = t?.id || null;
        if (t?.vivo) Object.assign(n, { estado: 'ativo', status: 'trabalhando', statusChave: 'ativo' });
      }
    }
    return g;
  };
  // Sem demanda o card do orquestrador é fixo ("pronto para planejar"); pergunta aberta na TUI (Trust this folder?, sandbox, permissão) vale mais.
  const comPerguntaDoOrq = (g) => {
    const o = g.nos.find((x) => x.id === 'orq');
    if (o && orq.vivo && orqEstado.estado().precisaDoDono) { o.estado = 'atencao'; o.statusChave = 'atencao'; o.status = 'precisa de você'; }
    return g;
  };
  const comTerminais = (g) => {
    const o = g.nos.find((x) => x.id === 'orq');
    if (o) {
      if (orq.vivo) o.atividade = atividadeClaude(lerJson(regOrq, {}).sessionId)?.texto || null;
      o.perfil = orq.vivo ? (orq.perfil || null) : (lerRegOrq().perfil || null);
      o.perfilRotulo = o.perfil ? rotuloDe(o.perfil) : null;
      if (!orq.vivo) { o.estado = 'fila'; o.statusChave = 'parado'; o.status = 'parado'; }
      else if (orqEstado.estado().precisaDoDono) { o.estado = 'atencao'; o.statusChave = 'atencao'; o.status = 'precisa de você'; } // pergunta aberta na TUI (confiança da pasta, permissão): espera o dono
      else if (orqOcupado() || ocupado(orq)) { o.estado = 'ativo'; o.statusChave = 'ativo'; o.status = 'trabalhando'; }
      else if (o.statusChave === 'ok') { o.estado = 'monitorando'; o.statusChave = 'monitorando'; o.status = 'monitorando'; } // terminal aberto e quieto: esperando
    }
    comConversas(g);
    for (const n of g.nos) {
      if (n.tipo !== 'agente' || !n.run) continue;
      const id = `${g.slug}.${n.run}.${n.id}`;
      if (n.motor === 'OpenCode' && n.estado === 'ativo') anexarOpencode(g.slug, n, id);
      // OpenCode encerrado: a tela salva do attach é uma TUI de tela cheia e reaparece embaralhada; o card volta aos
      // eventos, com o botão de reabrir a conversa.
      const ocEncerrado = n.motor === 'OpenCode' && n.estado !== 'ativo' && !terminais.get(id)?.vivo;
      n.pty = !ocEncerrado && (terminais.has(id) || existsSync(telaDe(id) || '')) ? id : null;
      if (n.estado !== 'ativo' && ocupado(terminais.get(id))) { n.estado = 'ativo'; n.statusChave = n.assumido ? 'assumido' : 'ativo'; n.status = 'trabalhando'; }
      // Claude Code / Codex: só a sessão que rodou na TUI (E4/E6) tem conversa para reabrir no card.
      const tuiHarness = ['Claude', 'Codex'].includes(n.motor) && !n.pty && !!n.sessionId && (() => { const b = pastaRun(g.slug, n.run, n.id); try { return !!b && lerJson(join(b, 'sessao.json'), {}).modo === 'tui'; } catch { return false; } })();
      n.podeAbrirTui = (['agy', 'OpenCode'].includes(n.motor) || tuiHarness) && !n.pty && !!n.sessionId && n.estado !== 'ativo';
    }
    return g;
  };
  // De quem é a vez (F3). "aguardando aprovação" no pipeline é o gate do orquestrador, não do dono; o dono só
  // entra quando o orquestrador termina o turno e fica parado no prompt (pergunta, pedido de OK de push/PR, plano).
  //   agentes: um estágio roda · orquestrador: o Claude do card está trabalhando · voce: ele parou e espera resposta
  //   (ou está fechado com demanda em aberto) · null: nada em andamento.
  const vezAgora = () => {
    const lista = demandas(repo);
    if (lista.some((d) => estagioRodando(repo, d.slug))) return { vez: 'agentes' };
    if (orq.vivo && (orqOcupado() || ocupado(orq))) return { vez: 'orquestrador' };
    const aus = lerAusente(repo);
    const emAberto = lista.find((d) => d.estado !== 'concluido' || !d.entregue);
    if (orq.vivo && Date.now() - (orq.ultimaSaida || 0) > 8000 && (!aus || aus.parado)) {
      if (emAberto) return { vez: 'voce', motivo: `${emAberto.slug} · ${emAberto.estado}`, slug: emAberto.slug };
      // Nada em aberto: orquestrador quieto não é pedido. Só é a vez do dono com algo dele parado ou uma pergunta na última fala.
      const fund = esperaDoDono(repo);
      const dele = fund ? { motivo: fund.situacao } : suaVez(repo, lista)[0];
      if (dele) return { vez: 'voce', motivo: dele.motivo || `${dele.slug} · ${dele.tipo}`, slug: dele.slug || null };
      const reg = lerJson(regOrq, {});
      const claude = !reg.harness || reg.harness === 'claude';
      const pediu = orqEstado.estado().precisaDoDono || (claude ? pedidoNaConversa(arquivoDaSessao(reg.sessionId)) : null);
      return pediu === false ? { vez: 'livre' } : { vez: 'voce', motivo: pediu ? 'o orquestrador perguntou algo' : 'o orquestrador espera a próxima instrução', slug: null };
    }
    if (!orq.vivo && emAberto && emAberto.estado !== 'concluido' && !aus) return { vez: 'voce', motivo: 'orquestrador fechado com demanda em aberto', slug: emAberto.slug };
    return { vez: null };
  };

  // Ociosidade (o portal para Estúdios ociosos): ativo = página aberta (SSE), demanda rodando ou aguardando aprovação,
  // modo ausente, ou saída em algum terminal nos últimos 2 min. Senão, conta desde o último uso da API.
  let ultimoUso = Date.now();
  let clientesSse = 0;
  const ociosidade = () => {
    const motivo = clientesSse > 0 ? 'página aberta'
      : demandas(repo).some((d) => ['rodando', 'aguardando_aprovacao', 'aguardando_infra'].includes(d.estado)) ? 'demanda em andamento'
        : lerAusente(repo) ? 'modo ausente'
          : despertador.listar(repo).length && !orqEstado.estado().paradoPeloDono ? 'despertador marcado'
          : [...terminais.values()].some((x) => x.vivo && Date.now() - (x.ultimaSaida || 0) < 120000) ? 'terminal em uso' : null;
    if (motivo) ultimoUso = Date.now();
    return { ocioso: !motivo, motivo, min: Math.round((Date.now() - ultimoUso) / 600) / 100 };
  };
  const pastaRun = (slug, run, agente) => (NOME.test(slug) && NOME.test(run) && NOME.test(agente) ? join(repo, 'specs', slug, 'runs', run, agente) : null);

  // Parada geral (freios): o vigia nasce depois do servidor; a rota "parar agora" chama a volta dele na hora.
  let parada = null;
  const passoParada = () => parada?.passo() ?? Promise.resolve(null);
  const modulos = await carregarRotas(pastaRotas, { repo, porta, json, lerCorpo, lerTeam: () => lerTeam(repo), orq, enviarAoOrq, terminais, alertasRecentes, vezAgora, orqEstado, recusaAcordar, acordarOrq, passoParada });
  const srv = createServer(async (req, res) => {
    // Alvo inválido ("//", "\\") faz new URL lançar; sem isto a exceção derruba o processo inteiro.
    const url = urlDoPedido(req, porta);
    if (!url) { res.writeHead(400); return res.end(); }
    // N1: modo de teste = só leitura, decidido aqui, antes de qualquer rota.
    if (recusadaNoModoTeste(url.pathname, req.method, url.search)) return json(res, 403, { erro: 'modo de teste: esta instância é só de leitura (sem terminal, sem orquestrador, sem alterar nada)' });
    try {
      if (req.method === 'GET' && ESTATICOS[url.pathname]) {
        const arq = ESTATICOS[url.pathname];
        if (!existsSync(arq)) return json(res, 500, { erro: `falta ${url.pathname} (rode npm install em plugin/estudio)` });
        res.writeHead(200, { 'content-type': TIPOS[extname(arq)] || 'application/octet-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self' ws://127.0.0.1:* ws://localhost:*; frame-ancestors 'none'" });
        return res.end(url.pathname === '/' ? paginaComModulos(arq, join(AQUI, 'public'), 'mod') : readFileSync(arq));
      }
      const modulo = req.method === 'GET' ? arquivoModulo(join(AQUI, 'public'), url.pathname, ['mod', 'fabrica']) : null;
      if (modulo) {
        res.writeHead(200, { 'content-type': TIPOS[extname(modulo)], 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': CSP });
        return res.end(readFileSync(modulo));
      }
      if (req.method === 'GET' && url.pathname.startsWith('/vendor/novnc/')) {
        const arq = arquivoNovnc(url.pathname);
        if (!arq || !existsSync(arq)) return json(res, 404, { erro: 'nao encontrado' });
        res.writeHead(200, { 'content-type': TIPOS['.js'], 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': CSP });
        return res.end(readFileSync(arq));
      }
      if (req.method === 'GET' && url.pathname.startsWith('/vendor/three/')) {
        const arq = arquivoThree(url.pathname);
        if (!arq || !existsSync(arq)) return json(res, 404, { erro: 'nao encontrado' });
        return servirThree(req, res, arq);
      }
      if (!url.pathname.startsWith('/api/')) return json(res, 404, { erro: 'nao encontrado' });
      if (!autorizado(req, url)) return json(res, 403, { erro: 'token ou origem inválidos' });
      // Trocar o token do Estúdio: o antigo é recusado já na próxima chamada; o registro (que o portal e o hub leem a cada
      // uso) é regravado antes da resposta. Esta aba recebe o novo token na resposta; as outras perdem o acesso.
      if (url.pathname === '/api/token/trocar' && req.method === 'POST') {
        if (!podeTrocar()) return json(res, 429, { erro: 'troca recente: espere um segundo' });
        const novo = gerarToken();
        const url2 = `http://127.0.0.1:${porta}/?t=${novo}`;
        try { if (process.env.AGY_SDLC_ESTUDIO_REGISTRAR !== '0') regravarToken(join(repo, '.agy-sdlc', 'estudio-servidor.json'), novo, { url: url2, porta, pid: process.pid, inicio: new Date().toISOString(), versao: VERSAO_ESTUDIO }); }
        catch (e) { return json(res, 500, { erro: e.message }); }
        token = novo;
        conexoes.fecharTodas(); // SSE, terminal e VNC abertos com o token antigo caem; esta requisição (POST) fica de fora
        return json(res, 200, { ok: true, token: novo, url: url2 });
      }
      if (url.pathname === '/api/ocioso') return json(res, 200, ociosidade());
      if (url.pathname === '/api/vez') return json(res, 200, vezAgora());
      if (url.pathname === '/api/sistema') return json(res, 200, await sistema({ raiz: repo }));
      if (url.pathname === '/api/navegador' && req.method === 'GET') {
        return json(res, 200, { disponivel: navegadorDisponivel(lerTeam(repo)), ...(await navegador.estado(repo)) });
      }
      if (url.pathname === '/api/navegador/subir' && req.method === 'POST') {
        if (!navegadorDisponivel(lerTeam(repo))) return json(res, 400, { erro: 'navegador do projeto só no Linux (VPS)' });
        try { return json(res, 200, await navegador.subir(repo, nomeDoProjeto(repo), { sandbox: lerTeam(repo).estudio?.navegador?.sandbox !== false, ...navegador.localDoNavegador(lerTeam(repo).estudio?.navegador) })); }
        catch (e) { return json(res, 500, { erro: e.message }); }
      }
      if (url.pathname === '/api/navegador/parar' && req.method === 'POST') return json(res, 200, await navegador.parar(repo));
      if (url.pathname === '/api/navegador/atividade' && req.method === 'GET') {
        return json(res, 200, { ...acoesNavegador(lerJson(regOrq, {}).sessionId), pedido: navegador.lerPedido(repo) });
      }
      // Devolver depois de um pedido do orquestrador: libera o `agy-hub navegador --pedir` que está esperando.
      if (url.pathname === '/api/navegador/devolver' && req.method === 'POST') {
        const b = await lerCorpo(req);
        return json(res, 200, navegador.atenderPedido(repo, typeof b.id === 'string' ? b.id : undefined));
      }
      // Menu Apps: MCPs dos três motores. Valores de env/header entram aqui e nunca voltam.
      if (url.pathname === '/api/mcps' && req.method === 'GET') {
        const r = await hubMcp(repo, ['--listar']);
        if (!r.ok) return json(res, 500, r);
        const saude = url.searchParams.get('saude') === '1' ? (await hubMcp(repo, ['--saude'])).saude || null : null;
        // Apps padrão (Reason Network): ausente → o diálogo mostra as instruções; o Estúdio nunca instala nem faz login.
        const cfgReason = configReason({ team: lerTeam(repo) });
        const er = estadoReason({ config: cfgReason });
        const padrao = [{ nome: 'reason-network', titulo: 'Reason Network', instalado: er.mcp, daemon: er.daemon, ...(er.mcp && er.daemon ? {} : { instrucoes: instrucoesReason(cfgReason) }) }];
        return json(res, 200, { ...r, papeis: lerTeam(repo).mcp || {}, papeisMcp: PAPEIS_MCP, saude, padrao });
      }
      if (url.pathname === '/api/mcps/papeis' && req.method === 'POST') {
        const b = await lerCorpo(req);
        if (!/^[a-z0-9][a-z0-9_-]{0,40}$/.test(String(b.nome || '')) || !Array.isArray(b.papeis)) return json(res, 400, { erro: 'pedido inválido' });
        const r = await hubMcp(repo, ['--papeis', String(b.nome), '--lista', b.papeis.join(',') || '']);
        return json(res, r.ok ? 200 : 400, r);
      }
      if (url.pathname === '/api/mcps' && req.method === 'POST') {
        const b = await lerCorpo(req);
        const r = await hubMcp(repo, ['--adicionar', JSON.stringify(b.def || {}), '--motores', motoresDe(Array.isArray(b.motores) && b.motores.length ? b.motores : ['batuta']).join(',')]);
        return json(res, r.ok ? 200 : 400, r);
      }
      if (url.pathname === '/api/mcps/remover' && req.method === 'POST') {
        const b = await lerCorpo(req);
        if (!/^[a-z0-9][a-z0-9_-]{0,40}$/.test(String(b.nome || ''))) return json(res, 400, { erro: 'nome inválido' });
        const r = await hubMcp(repo, ['--remover', String(b.nome), '--motores', motoresDe(b.motores).join(',')]);
        return json(res, r.ok ? 200 : 400, r);
      }
      if (await modulos.atender(req, res, url, true)) return;
      ultimoUso = Date.now();

      if (url.pathname === '/api/demandas') return json(res, 200, { repo, demandas: demandas(repo) });
      if (url.pathname === '/api/grafo') {
        const slug = url.searchParams.get('slug');
        if (!NOME.test(slug || '')) return json(res, 400, { erro: 'slug inválido' });
        return json(res, 200, comTerminais(grafoDemanda(repo, slug)));
      }
      if (url.pathname === '/api/orq/painel' && req.method === 'GET') return json(res, 200, painelOrquestrador(repo));
      if (url.pathname === '/api/agente') {
        const d = detalheAgente(repo, url.searchParams.get('slug'), url.searchParams.get('run'), url.searchParams.get('agente'));
        return d ? json(res, 200, d) : json(res, 404, { erro: 'sessão não encontrada' });
      }
      if (url.pathname === '/api/evidencia' && req.method === 'GET') {
        // Vídeo (.webm) e trace (trace.zip) do tester. Só arquivos que listarEvidencias devolve (sem caminho livre).
        const base = pastaRun(url.searchParams.get('slug') || '', url.searchParams.get('run') || '', url.searchParams.get('agente') || '');
        const ev = base ? listarEvidencias(base).find((e) => e.arquivo === url.searchParams.get('arquivo')) : null;
        if (!ev) return json(res, 404, { erro: 'evidência não encontrada' });
        const arq = join(base, ev.arquivo);
        const total = statSync(arq).size;
        const cab = { 'content-type': ev.tipo === 'video' ? 'video/webm' : 'application/zip', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'accept-ranges': 'bytes' };
        if (ev.tipo === 'trace') cab['content-disposition'] = `attachment; filename="trace-${url.searchParams.get('run')}.zip"`;
        const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
        if (m && total) {
          const ini = m[1] ? Number(m[1]) : Math.max(0, total - Number(m[2]));
          const fim = m[1] && m[2] ? Math.min(Number(m[2]), total - 1) : total - 1;
          if (ini > fim || ini >= total) { res.writeHead(416, { 'content-range': `bytes */${total}` }); return res.end(); }
          res.writeHead(206, { ...cab, 'content-range': `bytes ${ini}-${fim}/${total}`, 'content-length': fim - ini + 1 });
          return createReadStream(arq, { start: ini, end: fim }).on('error', () => res.destroy()).pipe(res);
        }
        res.writeHead(200, { ...cab, 'content-length': total });
        // A pasta de evidências é gravável pelo agente: erro de leitura (ex.: uma pasta com nome .webm) fecha só este pedido.
        return createReadStream(arq).on('error', () => res.destroy()).pipe(res);
      }
      if (url.pathname === '/api/sse') {
        const slugSse = url.searchParams.get('slug');
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        conexoes.adicionar(res);
        let ultimo = '';
        // Navegador (só Linux): pedido de controle aberto e se o orquestrador está agindo nele agora.
        const comNav = navegadorDisponivel(lerTeam(repo));
        const navSse = () => (comNav ? { pedido: navegador.lerPedido(repo), agindo: orq.vivo ? acoesNavegador(lerJson(regOrq, {}).sessionId).agindo : false } : null);
        const tick = () => {
          let s;
          try {
            const lista = demandas(repo);
            // Slug pedido que não existe neste projeto (ex.: lembrado de outro) → a demanda mais recente, ou nenhuma.
            const slug = lista.some((d) => d.slug === slugSse) ? slugSse : lista[0]?.slug;
            s = JSON.stringify({ versao: VERSAO_ESTUDIO, repo, demandas: lista, ausente: lerAusente(repo), livre: modoLivre(repo), vez: vezAgora(), alertas: alertasRecentes.slice(-10), orq: { vivo: orq.vivo, ocupado: orqOcupado(), atividade: orq.vivo ? (atividadeClaude(lerJson(regOrq, {}).sessionId)?.texto || null) : null }, nav: navSse(), freios: freiosDaTela(repo, lista), grafo: slug ? comTerminais(grafoDemanda(repo, slug)) : comPerguntaDoOrq(comConversas(grafoVazio(repo))) });
          } catch (e) { s = JSON.stringify({ erro: e.message }); }
          if (s !== ultimo) { ultimo = s; res.write(`data: ${s}\n\n`); }
        };
        tick();
        const iv = setInterval(tick, 1200);
        const ping = setInterval(() => res.write(': ping\n\n'), 20000);
        clientesSse++;
        req.on('close', () => { clearInterval(iv); clearInterval(ping); clientesSse--; ultimoUso = Date.now(); });
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/ausente') {
        // Liga/desliga o modo ausente pelo hub (mesmo arquivo e mesmos eventos do comando /agy-sdlc:ausente).
        const b = await lerCorpo(req);
        const args = b.ligar ? ['ausente', ...(b.merge === false ? ['--sem-merge'] : [])] : ['presente'];
        try {
          const out = execFileSync(process.execPath, [join(AQUI, '..', 'hub', 'agy-hub.mjs'), ...args], { cwd: repo, encoding: 'utf8', windowsHide: true, timeout: 20000 });
          return json(res, 200, JSON.parse(out.trim().split('\n').pop()));
        } catch (e) { return json(res, 500, { erro: String(e.stdout || e.message).slice(-300) }); }
      }
      if (req.method === 'POST' && url.pathname === '/api/autonomia/livre') {
        // Só o dono, como os freios: a página manda Origin; um curl com o token lido do disco, não.
        if (!daPagina(req)) return json(res, 403, { erro: 'modo livre só pela página do Estúdio', codigo: 'origem' });
        const { ligar } = await lerCorpo(req);
        if (typeof ligar !== 'boolean') return json(res, 400, { erro: 'ligar: true ou false' });
        gravarLivre(repo, ligar, lerJson(join(repo, '.agy-sdlc', 'team.json'), {}));
        // Quem está com a conversa aberta não relê as regras: avisa. Falhou o aviso, a chave vale do mesmo jeito.
        if (orqEstado.vivo()) acordarOrq(ligar ? `[agy-sdlc · dono] ${TEXTO_LIVRE}` : '[agy-sdlc · dono] MODO LIVRE DESLIGADO pelo dono: código, testes e pastas do time voltam a ser só dos agentes.', { semTeto: true }).catch(() => {});
        return json(res, 200, { ok: true, livre: ligar });
      }
      if (url.pathname === '/api/orq/perfis' && req.method === 'GET') {
        const reg = lerRegOrq();
        const cfgO = configOrq(equipeComOrquestradorEfetivo(lerTeam(repo), reg));
        return json(res, 200, { motores: motoresDeInicio(repo, cacheModelos.lista?.nomes), nomeModelo: nomeDoModelo(cacheModelos.lista?.nomes, cfgO.motor, cfgO.modelo), perfis: listarPerfis(), atual: orq.vivo ? (orq.perfil || null) : (reg.perfil || null), reserva: reg.reserva || null, vivo: orq.vivo, esforco: cfgO.esforco, motor: cfgO.motor });
      }
      if (req.method === 'POST' && url.pathname === '/api/orq/reserva') {
        const b = await lerCorpo(req);
        const perfil = b.perfil ? String(b.perfil) : null;
        if (perfil && !listarPerfis().some((p) => p.id === perfil)) return json(res, 400, { erro: 'perfil desconhecido' });
        gravarRegOrq({ reserva: perfil });
        return json(res, 200, { ok: true, reserva: perfil });
      }
      if (req.method === 'POST' && url.pathname === '/api/orq/parar') {
        orqEstado.marcarParadoPeloDono(); // o vigia não reabre o que o dono fechou
        marcarOrqAberto(repo, false);
        pararOrq();
        return json(res, 200, { ok: true });
      }
      if (url.pathname === '/api/metricas' && req.method === 'GET') return json(res, 200, metricas(repo, lerTeam(repo)));
      // Webhook/cron: um pedido vira intent em rascunho (o dono aprova antes de qualquer coisa rodar).
      if (req.method === 'POST' && url.pathname === '/api/gatilho') {
        const b = await lerCorpo(req);
        if (!String(b.titulo || '').trim()) return json(res, 400, { erro: 'falta o título' });
        const r = criarIntentRascunho(repo, { titulo: b.titulo, texto: b.texto, origem: b.origem || 'webhook', ref: b.ref || `${b.origem || 'webhook'}:${new Date().toISOString()}` });
        if (r.criado) { try { appendFileSync(join(repo, '.agy-sdlc', 'eventos.jsonl'), JSON.stringify({ t: new Date().toISOString(), tipo: 'gatilho', slug: r.slug, origem: b.origem || 'webhook' }) + '\n'); } catch { /* sem eventos */ } }
        return json(res, r.criado ? 201 : 200, { ok: true, criado: r.criado, slug: r.slug });
      }
      if (url.pathname === '/api/time' && req.method === 'GET') {
        return json(res, 200, { ...configTime(repo), disponiveis: url.searchParams.get('modelos') === '1' ? await modelosDisponiveis() : null });
      }
      if (req.method === 'POST' && url.pathname === '/api/time') {
        try { salvarTime(repo, await lerCorpo(req), cacheModelos.lista); } catch (e) { return json(res, 400, { erro: e.message }); }
        return json(res, 200, { ok: true, ...configTime(repo) });
      }
      if (req.method === 'POST' && url.pathname === '/api/layout') {
        const b = await lerCorpo(req);
        if ((b.slug !== '*' && !NOME.test(b.slug || '')) || typeof b.pos !== 'object') return json(res, 400, { erro: 'layout inválido' });
        const arq = join(repo, '.agy-sdlc', 'estudio.json');
        const atual = lerJson(arq, {});
        const limpo = {};
        const lim = (v, a, b) => Math.round(Math.max(a, Math.min(b, v)));
        for (const [id, p] of Object.entries(b.pos)) {
          if (!NOME.test(id) || !Number.isFinite(p?.x) || !Number.isFinite(p?.y)) continue;
          limpo[id] = { x: lim(p.x, 0, 5000), y: lim(p.y, 0, 5000) };
          if (Number.isFinite(p.w) && Number.isFinite(p.h)) Object.assign(limpo[id], { w: lim(p.w, 240, 2400), h: lim(p.h, 120, 1600) });
          if (p.fixo === true) limpo[id].fixo = true;
        }
        // Reorganizar mantém os cards fixados onde estão.
        const soFixos = (o) => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v?.fixo));
        atual[b.slug] = b.reset ? soFixos(atual[b.slug]) : { ...(atual[b.slug] || {}), ...limpo };
        // '*' = arranjo padrão do projeto: a próxima demanda nasce onde o dono deixou os cards.
        if (b.reset) { if (b.slug === '*') atual['*'] = {}; } else atual['*'] = { ...(atual['*'] || {}), ...limpo };
        gravarJson(arq, atual);
        return json(res, 200, { ok: true });
      }
      if (req.method === 'POST' && url.pathname === '/api/controle') {
        const b = await lerCorpo(req);
        const base = pastaRun(b.slug, b.run, b.agente);
        if (!base || !existsSync(base)) return json(res, 404, { erro: 'sessão não encontrada' });
        if (b.acao === 'relancar') {
          const s = lerJson(join(base, 'sessao.json'), {});
          if (s.modo === 'tui' && s.pty) {
            const term = terminais.get(s.pty);
            if (!term?.vivo || s.fim) return json(res, 409, { erro: 'sessão não está rodando' });
            term.parar(); // o hub percebe o terminal encerrado e retoma com --conversation
            return json(res, 200, { ok: true, acao: 'relancar', pty: s.pty });
          }
          const pid = (s.pids || []).slice(-1)[0];
          if (!pid || s.fim) return json(res, 409, { erro: 'sessão não está rodando' });
          try { process.kill(pid); } catch (e) { return json(res, 409, { erro: `não consegui encerrar o pid ${pid}: ${e.message}` }); }
          return json(res, 200, { ok: true, acao: 'relancar', pid });
        }
        if (b.acao === 'assumir' || b.acao === 'devolver') {
          const s = lerJson(join(base, 'sessao.json'), {});
          if (s.fim) return json(res, 409, { erro: 'sessão não está rodando' });
          appendFileSync(join(base, 'controle.jsonl'), JSON.stringify({ t: new Date().toISOString(), acao: b.acao }) + '\n');
          return json(res, 200, { ok: true, acao: b.acao });
        }
        if (b.acao === 'trocar') {
          const s = lerJson(join(base, 'sessao.json'), {});
          if (s.fim) return json(res, 409, { erro: 'sessão não está rodando' });
          if (!MOTORES.includes(b.motor)) return json(res, 400, { erro: 'motor inválido' });
          const modelo = b.modelo ? String(b.modelo).trim().slice(0, 120) : null;
          if (modelo && !/^[\w./:@-]+$/.test(modelo)) return json(res, 400, { erro: 'modelo inválido' });
          appendFileSync(join(base, 'controle.jsonl'), JSON.stringify({ t: new Date().toISOString(), acao: 'trocar', motor: b.motor, modelo }) + '\n');
          return json(res, 200, { ok: true, acao: 'trocar', motor: b.motor, modelo });
        }
        if (!['mensagem', 'cutucar'].includes(b.acao)) return json(res, 400, { erro: 'ação inválida' });
        const texto = String(b.texto || '').slice(0, 4000);
        if (b.acao === 'mensagem' && !texto.trim()) return json(res, 400, { erro: 'mensagem vazia' });
        appendFileSync(join(base, 'controle.jsonl'), JSON.stringify({ t: new Date().toISOString(), acao: b.acao, texto }) + '\n');
        return json(res, 200, { ok: true, acao: b.acao });
      }
      if (req.method === 'POST' && url.pathname === '/api/orq/alerta') {
        const a = await lerCorpo(req);
        if (!a?.codigo || !NOME.test(a.slug || '') || !NOME.test(a.agente || '')) return json(res, 400, { erro: 'alerta inválido' });
        alertasRecentes.push({ ...a, t: new Date().toISOString() });
        while (alertasRecentes.length > 30) alertasRecentes.shift();
        filaAlertas.push(a);
        clearTimeout(timerAlertas);
        timerAlertas = setTimeout(entregarAlertas, 3000);
        return json(res, 200, { ok: true });
      }
      if (req.method === 'POST' && url.pathname === '/api/orq/enviar') {
        const b = await lerCorpo(req);
        const texto = String(b.texto || '').trim();
        if (!texto || texto.length > 8000) return json(res, 400, { erro: 'texto inválido' });
        if (orq.trocando) return json(res, 409, { erro: TROCA_COTA_MS });
        const novo = !orq.vivo;
        // Login vencido na TUI do Codex: o erro diz para refazer o login, não "pergunta aberta".
        if (!novo && loginNaTela(saidaDaSessaoAtual(orq), orq.harness)) return json(res, 409, { erro: LOGIN_CODEX_VENCIDO });
        // Pergunta aberta na TUI (Trust this folder?, permissão): o texto colado escolheria pelo dono ou se perderia. Não cola.
        if (!novo && orqEstado.estado().pergunta) return json(res, 409, { erro: 'o orquestrador está esperando uma resposta sua no terminal (pergunta aberta): responda lá e envie de novo' });
        orq.envioManual = true; // este pedido já leva a instrução: o "continuar" automático não entra
        const recente = novo || orq.harness === 'codex' || orq.harness === 'agy' || Date.now() - (Date.parse(orq.inicio) || 0) < 120000; // acabou de abrir: pode ainda não ser a TUI (o Codex e o agy conferem sempre)
        try { orq.iniciar(); await enviarAoOrq(texto, novo, { soClaude: recente }); } finally { if (!orq.trocando) orq.envioManual = false; }
        return json(res, 200, { ok: true, iniciado: novo });
      }
      if (req.method === 'POST' && url.pathname === '/api/tui/reabrir') {
        const b = await lerCorpo(req);
        const base = pastaRun(b.slug, b.run, b.agente);
        if (!base || !existsSync(base)) return json(res, 404, { erro: 'sessão não encontrada' });
        const s = lerJson(join(base, 'sessao.json'), {});
        const ehOc = s.motor === 'opencode' && /^ses_[A-Za-z0-9]+$/.test(s.sessionId || '');
        if (MOTORES_ADAPTADOR.includes(s.motor)) {
          // E4/E6: sessão da TUI do Claude Code/Codex reabre com a mesma ponte (a política do hub vale no histórico). O pedido
          // vem da pasta do run em ~/.agy-sdlc/tui (fora do alcance do agente) e passa pela mesma conferência do /api/pty.
          if (s.modo !== 'tui') return json(res, 409, { erro: 'sessão de adaptador ACP (Claude Code ou Codex): não há terminal para reabrir; o histórico está em eventos.jsonl' });
          const cfgOk = typeof s.tuiCfg === 'string' && dentro(s.tuiCfg, raizTui());
          const pedido = cfgOk ? lerReabrir(s.tuiCfg) : null;
          if (!pedido?.args || pedido.motor !== s.motor || !argsSeguros(s.motor, pedido.args) || (pedido.env?.BATUTA_PONTE !== undefined && !ponteValida(pedido.env.BATUTA_PONTE))) return json(res, 409, { erro: 'sessão sem conversa para reabrir' });
          const cwdH = s.cwd && existsSync(s.cwd) && (dentro(s.cwd, repo) || dentro(s.cwd, raizWorktrees(repo))) ? s.cwd : repo;
          const idH = `${b.slug}.${b.run}.${b.agente}`;
          if (terminais.get(idH)?.vivo) return json(res, 200, { ok: true, id: idH, jaAberto: true });
          const [hExe, ...hPre] = binDoHarness(s.motor);
          const termH = new Terminal(idH, { rotulo: `${b.agente} · histórico`, cmd: hExe, args: [...hPre, ...pedido.args], cwd: cwdH, env: envPtyHarness(s.motor, pedido.env || {}), sobDemanda: false });
          termH.arquivo = telaDe(idH);
          terminais.set(idH, termH);
          termH.iniciar();
          return json(res, 200, { ok: true, id: idH });
        }
        if (!ehOc && !/^[0-9a-f-]{36}$/.test(s.sessionId || '')) return json(res, 409, { erro: 'sessão sem conversa para reabrir' });
        const cwd = s.cwd && existsSync(s.cwd) && (dentro(s.cwd, repo) || dentro(s.cwd, raizWorktrees(repo))) ? s.cwd : repo;
        const id = `${b.slug}.${b.run}.${b.agente}`;
        if (terminais.get(id)?.vivo) return json(res, 200, { ok: true, id, jaAberto: true });
        confiarPasta(cwd); // senão o agy para na pergunta "Do you trust this folder?"
        const term = ehOc
          ? new Terminal(id, { rotulo: `${b.agente} · histórico`, cmd: ocExe, args: [...ocPre, cwd, '--session', s.sessionId], cwd, env: envLimpo(envOpencodeTime()), sobDemanda: false })
          : new Terminal(id, { rotulo: `${b.agente} · histórico`, cmd: agyExe, args: [...agyPre, '--agent', s.persona || 'sdlc-dev', '--conversation', s.sessionId], cwd, env: envPty(), sobDemanda: false });
        term.arquivo = telaDe(id);
        terminais.set(id, term);
        term.iniciar();
        return json(res, 200, { ok: true, id });
      }
      // ---- terminais (pty) ----
      if (url.pathname === '/api/pty' && req.method === 'GET') return json(res, 200, { terminais: [...terminais.values()].map((x) => x.resumo()) });
      if (url.pathname === '/api/pty/tela') {
        const term = terminais.get(url.searchParams.get('id'));
        return term ? json(res, 200, { ...term.resumo(), tela: term.tela(Number(url.searchParams.get('n') || 8000)) }) : json(res, 404, { erro: 'terminal não existe' });
      }
      if (req.method === 'POST' && url.pathname === '/api/pty') {
        // Só o binário do motor (agy, Claude Code, Codex), numa pasta dentro do projeto: é assim que o hub abre a TUI de cada agente.
        const b = await lerCorpo(req);
        if (!ID_PTY.test(b.id || '') || b.id === 'orq') return json(res, 400, { erro: 'id inválido' });
        if (!Array.isArray(b.args) || b.args.length > 40 || b.args.some((a) => typeof a !== 'string' || a.length > 2000)) return json(res, 400, { erro: 'args inválidos' });
        if (typeof b.cwd !== 'string' || !(dentro(b.cwd, repo) || dentro(b.cwd, raizWorktrees(repo)))) return json(res, 400, { erro: 'cwd fora do projeto' });
        // E4/E6: Claude Code e Codex também. O binário e o env do motor são decididos aqui, nunca pelo pedido; args que
        // abririam o harness sem a política do hub são recusados, e a ponte tem de estar em ~/.agy-sdlc/tui.
        const motor = b.motor === undefined ? 'agy' : b.motor;
        if (!MOTORES_TUI.includes(motor)) return json(res, 400, { erro: 'motor inválido' });
        const harness = HARNESS_TUI.includes(motor);
        if (harness && !argsSeguros(motor, b.args)) return json(res, 400, { erro: 'args recusados: abririam o harness sem a política do hub' });
        if (harness && b.env?.BATUTA_PONTE !== undefined && !ponteValida(b.env.BATUTA_PONTE)) return json(res, 400, { erro: 'ponte fora da pasta do hub' });
        const atual = terminais.get(b.id);
        if (atual?.vivo) return json(res, 409, { erro: 'terminal já está rodando', ...atual.resumo() });
        const [hExe, ...hPre] = harness ? binDoHarness(motor) : [agyExe, ...agyPre];
        const term = harness
          ? new Terminal(b.id, { rotulo: b.rotulo || b.id, cmd: hExe, args: [...hPre, ...b.args], cwd: b.cwd, env: envPtyHarness(motor, b.env), sobDemanda: false })
          : new Terminal(b.id, { rotulo: b.rotulo || b.id, cmd: agyExe, args: [...agyPre, ...b.args], cwd: b.cwd, env: envPty(b.env), sobDemanda: false });
        if (Number.isInteger(b.cols) && Number.isInteger(b.rows)) { term.cols = b.cols; term.rows = b.rows; }
        term.arquivo = telaDe(b.id);
        if (atual) term.herdar(atual, '\r\n\x1b[33m─── relançado ───\x1b[0m\r\n');
        terminais.set(b.id, term);
        term.iniciar();
        return json(res, 200, { ok: true, ...term.resumo() });
      }
      if (req.method === 'POST' && url.pathname === '/api/terminal/imagem') {
        // O navegador não repassa imagem ao terminal: o Estúdio salva em .agy-sdlc/imagens/ e cola o caminho
        // (o Claude Code e o agy leem a imagem pelo caminho).
        const id = url.searchParams.get('id') || '';
        const term = terminais.get(id);
        if (!term) return json(res, 404, { erro: 'terminal não existe' });
        if (!term.vivo) return json(res, 409, { erro: 'terminal encerrado' });
        const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }[String(req.headers['content-type'] || '').split(';')[0].trim()];
        if (!ext) return json(res, 415, { erro: 'tipo de imagem não aceito (png, jpg, gif, webp)' });
        const dados = await lerBinario(req, 15 * 1024 * 1024);
        if (!dados.length) return json(res, 400, { erro: 'imagem vazia' });
        const pasta = join(repo, '.agy-sdlc', 'imagens');
        mkdirSync(pasta, { recursive: true });
        const arq = join(pasta, `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomBytes(3).toString('hex')}.${ext}`);
        writeFileSync(arq, dados);
        term.escrever(`\x1b[200~"${arq}" \x1b[201~`);
        return json(res, 200, { ok: true, arquivo: arq });
      }
      if (req.method === 'POST' && url.pathname === '/api/terminal/anexo') {
        // Anexo da caixa de mensagem (imagem ou qualquer arquivo): grava em .agy-sdlc/anexos/ e devolve o caminho. Não
        // escreve no terminal: a caixa manda os caminhos junto com o texto, no Enter.
        // Do terminal do card (id) ou de um agente sem terminal (ACP: slug, run, agente).
        const id = url.searchParams.get('id') || '';
        const runAnexo = id ? null : pastaRun(url.searchParams.get('slug'), url.searchParams.get('run'), url.searchParams.get('agente'));
        if (id ? !terminais.has(id) : !(runAnexo && existsSync(runAnexo))) return json(res, 404, { erro: 'terminal não existe' });
        const nome = nomeAnexo(url.searchParams.get('nome'));
        const dados = await lerBinario(req, LIMITE_ANEXO);
        if (!dados.length) return json(res, 400, { erro: 'arquivo vazio' });
        const pasta = join(repo, '.agy-sdlc', 'anexos');
        mkdirSync(pasta, { recursive: true });
        // A pasta se ignora sozinha: vale também para projetos adotados antes desta versão.
        if (!existsSync(join(pasta, '.gitignore'))) writeFileSync(join(pasta, '.gitignore'), '*\n');
        const arq = join(pasta, `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomBytes(2).toString('hex')}-${nome}`);
        writeFileSync(arq, dados);
        return json(res, 200, { ok: true, arquivo: arq, nome, bytes: dados.length });
      }
      if (req.method === 'POST' && url.pathname === '/api/pty/escrever') {
        const b = await lerCorpo(req);
        const term = terminais.get(b.id);
        if (!term || b.id === 'orq') return json(res, 404, { erro: 'terminal não existe' });
        if (typeof b.dados !== 'string' || b.dados.length > 64000) return json(res, 400, { erro: 'dados inválidos' });
        if (!term.vivo) return json(res, 409, { erro: 'terminal encerrado' });
        term.escrever(b.dados);
        return json(res, 200, { ok: true });
      }
      if (req.method === 'POST' && url.pathname === '/api/pty/encerrar') {
        const b = await lerCorpo(req);
        const term = terminais.get(b.id);
        if (!term || b.id === 'orq') return json(res, 404, { erro: 'terminal não existe' });
        term.parar();
        return json(res, 200, { ok: true });
      }
      // ---- conversa sob demanda com produto e arquiteto (E6-5) ----
      if (req.method === 'POST' && url.pathname === '/api/papel/conversar') {
        const b = await lerCorpo(req);
        const papel = String(b.papel || '');
        const id = idDaConversa(papel);
        const atual = terminais.get(id);
        if (CONVERSAVEIS.includes(papel) && atual?.vivo) return json(res, 200, { ok: true, id, jaAberta: true });
        const r = prepararConversa(repo, lerTeam(repo), papel);
        if (!r.ok) return json(res, r.codigo === 'agy' || r.codigo === 'motor' ? 409 : 400, { erro: r.erro, codigo: r.codigo });
        if (!argsSeguros(r.motor, r.args)) return json(res, 400, { erro: 'args recusados: abririam o harness sem a política do hub', codigo: 'args' });
        const [hExe, ...hPre] = binDoHarness(r.motor);
        const term = new Terminal(id, { rotulo: r.rotulo, cmd: hExe, args: [...hPre, ...r.args], cwd: r.cwd, env: envPtyHarness(r.motor, r.env), sobDemanda: false });
        if (atual) term.herdar(atual, '\r\n\x1b[33m─── nova conversa ───\x1b[0m\r\n');
        terminais.set(id, term);
        term.iniciar();
        return json(res, 200, { ok: true, id, motor: r.motor });
      }
      if (req.method === 'POST' && url.pathname === '/api/papel/conversar/fechar') {
        const b = await lerCorpo(req);
        const term = CONVERSAVEIS.includes(String(b.papel || '')) ? terminais.get(idDaConversa(b.papel)) : null;
        if (!term) return json(res, 404, { erro: 'não há conversa aberta com este papel' });
        term.parar();
        return json(res, 200, { ok: true });
      }
      if (await modulos.atender(req, res, url, false)) return;
      return json(res, 404, { erro: 'rota desconhecida' });
    } catch (e) {
      return json(res, 500, { erro: e.message });
    }
  });

  // WebSocket do terminal (ws é dependência só do Estúdio).
  const { WebSocketServer } = exigir('ws');
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });
  srv.on('upgrade', (req, socket, head) => {
    const url = urlDoPedido(req, porta);
    if (!url) { socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'); return; }
    if (upgradeRecusadoNoModoTeste(url.pathname)) { socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy(); return; }
    if (url.pathname === '/api/navegador') {
      // Ponte noVNC → socket unix do x11vnc (nenhuma porta de rede; mesmo token e origem do terminal).
      const reg = lerJson(navegador.arqEstado(repo), null);
      if (!autorizado(req, url) || !reg?.vnc) { socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy(); return; }
      conexoes.adicionar(socket);
      wss.handleUpgrade(req, socket, head, (ws) => {
        const vnc = conectarSocket(reg.vnc);
        conexoes.adicionar(vnc);
        vnc.on('data', (d) => { if (ws.readyState === 1) ws.send(d); });
        ws.on('message', (d) => vnc.write(d));
        const fechar = () => { vnc.destroy(); try { ws.close(); } catch { /* já fechou */ } };
        vnc.on('error', fechar); vnc.on('close', fechar); ws.on('close', fechar); ws.on('error', fechar);
      });
      return;
    }
    const term = modoTeste() ? null : terminalDe(url.searchParams.get('id') || 'orq');
    if (url.pathname !== '/api/terminal' || !autorizado(req, url) || !term) { socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy(); return; }
    conexoes.adicionar(socket);
    wss.handleUpgrade(req, socket, head, (ws) => term.anexar(ws));
  });

  await new Promise((ok, falha) => { srv.once('error', falha); srv.listen(porta, '127.0.0.1', ok); });
  porta = srv.address().port;
  origens.add(`http://127.0.0.1:${porta}`);
  origens.add(`http://localhost:${porta}`);
  const url = `http://127.0.0.1:${porta}/?t=${token}`;
  // Registro do servidor do projeto: o hook de início de sessão reaproveita em vez de subir outro.
  const registro = join(repo, '.agy-sdlc', 'estudio-servidor.json');
  if (process.env.AGY_SDLC_ESTUDIO_REGISTRAR !== '0') {
    // Sem registro ninguém acha este servidor (nem o token): fica de pé à toa e segura a pasta. Fecha e falha.
    try { gravarJson(registro, { url, porta, pid: process.pid, inicio: new Date().toISOString(), versao: VERSAO_ESTUDIO, ...(process.env.AGY_SDLC_UNIT ? { unit: process.env.AGY_SDLC_UNIT } : {}) }, { privado: true }); }
    catch (e) { for (const x of terminais.values()) x.parar(); srv.closeAllConnections?.(); await new Promise((ok) => srv.close(ok)); throw e; }
    if (!modoTeste()) { try { registrarProjeto(repo); } catch { /* sem portal: segue */ } } // P5: o app do e2e não entra na lista do portal
    if (!modoTeste()) setTimeout(reabrirOrq, Number(process.env.AGY_SDLC_REABRIR_ORQ_MS) || 1500).unref();
    // Esquenta a lista de modelos do painel Time (em segundo plano; fora dos testes).
    if (!process.env.NODE_TEST_CONTEXT) modelosDisponiveis().catch(() => {});
  }
  const fechar = () => {
    for (const x of terminais.values()) { x.encerrado = true; x.parar(); }
    srv.close();
    // O registro fica (guarda o token para o próximo início usar o mesmo link); "no ar" é decidido pelo pid vivo.
  };
  // Parada geral: com dreno espera o trabalho em andamento; terminou ou venceu, encerra o orquestrador e o Estúdio.
  parada = vigiarParada({ repo, hubArq, pararOrq, encerrar: () => { parada?.parar(); fechar(); aoEncerrar(); } });
  process.once('SIGINT', () => { fechar(); process.exit(0); });
  process.once('SIGTERM', () => { fechar(); process.exit(0); });
  return { url, token, porta, fechar: () => { laco.parar(); fimEstagio.parar(); parada?.parar(); fechar(); }, srv, orq };
}

/** Primeira porta livre a partir de `inicio`. */
export async function portaLivre(inicio = 4710, quantas = 30) {
  const { createServer: cs } = await import('node:net');
  for (let p = inicio; p < inicio + quantas; p++) {
    const livre = await new Promise((ok) => { const s = cs(); s.once('error', () => ok(false)); s.listen(p, '127.0.0.1', () => s.close(() => ok(true))); });
    if (livre) return p;
  }
  throw new Error(`nenhuma porta livre entre ${inicio} e ${inicio + quantas - 1}`);
}

/** Estúdio já rodando para este projeto? Confere o pid e se a página responde. */
export async function estudioAtivo(repo) {
  let r;
  try { r = lerJson(join(repo, '.agy-sdlc', 'estudio-servidor.json'), null); } catch { return null; }
  if (!r?.pid || !r?.porta) return null;
  try { process.kill(r.pid, 0); } catch { return null; }
  try { const resp = await fetch(`http://127.0.0.1:${r.porta}/`, { signal: AbortSignal.timeout(1500) }); if (resp.status !== 200) return null; } catch (e) {
    // Processo vivo que só demorou a responder está ocupado, não parado. Tratar como parado fazia o portal responder 503
    // a um Estúdio vivo e a varredura de órfãos matar os agentes dele. Parado é conexão recusada ou processo morto.
    if (e?.name === 'TimeoutError' || e?.name === 'AbortError') return { ...r, ocupado: true };
    return null;
  }
  return r;
}
