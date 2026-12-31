// E6/W8: o orquestrador trabalha SÓ por ferramentas MCP do hub, sem shell e sem escrita direta em arquivo (é o caso do
// Antigravity, que não tem hook; Claude e Codex também podem). Cada ferramenta chama a CLI do hub (mesmo código, nenhuma
// lógica duplicada) com a marca do orquestrador (AGY_SDLC_ORQ=1): o que é do dono (exigirDono) continua negado. A CLI roda
// por argumentos tipados (nunca uma linha de shell) e só os parâmetros listados passam: `--dono`, `--confirmado` e afins
// não têm como entrar. Nada bloqueia: o estágio longo sai destacado e o fim chega por despertar ou evento.
// O token do orquestrador é emitido só pelo Estúdio e fica no disco como hash (nunca em claro, nunca em log); o token de um
// agente (dev etc.) nunca confere aqui.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { closeSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { comTrava, gravarJson, lerJson, lerJsonl, slugValido } from './util.mjs';
import { exigirDono } from './dono-sessao.mjs';
import { mascarar } from './mascarar.mjs';
import { violaLimite } from './limite-papel.mjs';
import { git } from './git.mjs';
import { lerTrava } from './ausente.mjs';
import { resultadoDoPlano } from './plano-papeis.mjs';
import { linhaDeOrigem, linhaDeStatus } from './aprovacao.mjs';
import { lerDeFora } from './gatilhos.mjs';

const HUB = fileURLToPath(new URL('../agy-hub.mjs', import.meta.url));
const MAX_TEXTO = 524288; // escrita de planejamento
const MAX_LEITURA = 200000; // ler_arquivo, diff, log
const TIMEOUT_CLI_MS = 120000;
const norm = (p) => { let r = resolve(String(p)).replace(/[\\/]+$/, ''); if (process.platform === 'win32') r = r.toLowerCase(); return r.replace(/\\/g, '/'); };

// ---------------------------------------------------------------- token (emitido só pelo Estúdio)
// Pasta do hub onde o Estúdio guarda o hash: `dirHub` explícito, ou `home/.agy-sdlc` (testes), ou AGY_SDLC_HOME, ou ~/.agy-sdlc.
// O servidor MCP do orquestrador no agy roda com outro HOME e recebe AGY_SDLC_HOME no env para achar o mesmo registro.
const arqTokens = ({ home, dirHub } = {}) => join(dirHub || (home ? join(home, '.agy-sdlc') : (process.env.AGY_SDLC_HOME || join(homedir(), '.agy-sdlc'))), 'orquestrador-tokens.json');
const hashDe = (token) => createHash('sha256').update(String(token)).digest('hex');

/** O Estúdio chama ao subir: gera o token do orquestrador deste projeto e guarda só o hash (fora do repo, arquivo privado). */
export function emitirTokenOrquestrador({ repo, home, dirHub }) {
  const token = `orq_${randomBytes(32).toString('hex')}`;
  const arq = arqTokens({ home, dirHub });
  mkdirSync(dirname(arq), { recursive: true });
  comTrava(arq, () => {
    const atual = lerJson(arq, { tokens: [] });
    const outros = (atual.tokens || []).filter((t) => t.repo !== norm(repo));
    gravarJson(arq, { tokens: [...outros, { repo: norm(repo), hash: hashDe(token), emitido: new Date().toISOString() }] }, { privado: true });
  }, { esperar: true });
  return token;
}

/**
 * Config do servidor MCP "batuta" do orquestrador (--mcp-config do Claude, config do Codex/agy): o token vai SÓ no env do servidor,
 * num arquivo privado fora do repo. Nunca no ambiente da sessão (o shell, o hub e os agentes herdariam e escalariam). → caminho do arquivo.
 */
export function gravarMcpDoCanal({ repo, token, home = homedir(), dirHub = process.env.AGY_SDLC_HOME || '', script = fileURLToPath(new URL('../mcp-batuta.mjs', import.meta.url)) }) {
  const arq = join(home, '.agy-sdlc', 'orquestrador-mcp', `${createHash('sha256').update(norm(repo)).digest('hex').slice(0, 16)}.json`);
  mkdirSync(dirname(arq), { recursive: true });
  gravarJson(arq, { mcpServers: { batuta: { command: process.execPath, args: [script], env: { BATUTA_PAPEL: 'orquestrador', BATUTA_CWD: repo, BATUTA_TOKEN: token, ...(dirHub ? { AGY_SDLC_HOME: dirHub } : {}) } } } }, { privado: true });
  return arq;
}

const arqDoDono = (repo, home, sufixo) => join(home, '.agy-sdlc', 'orquestrador-mcp', `${createHash('sha256').update(norm(repo)).digest('hex').slice(0, 16)}-${sufixo}.json`);

/** Definições que o dono aprovou para o orquestrador deste projeto: { nome: marca }. Fora do projeto: só o dono grava. */
export const lerMcpsAprovados = ({ repo, home = homedir() }) => lerJson(arqDoDono(repo, home, 'aprovado'), {});

/** Grava a aprovação do dono (substitui a anterior). Só o dono: recusa dentro da sessão do orquestrador. */
export function aprovarMcpsDoDono({ repo, marcas = {}, home = homedir() }) {
  exigirDono('aprovar servidor MCP para o orquestrador');
  const arq = arqDoDono(repo, home, 'aprovado');
  mkdirSync(dirname(arq), { recursive: true });
  gravarJson(arq, marcas, { privado: true });
  return arq;
}

/**
 * Config MCP (formato do Claude) com os servidores que o dono liberou ao orquestrador. Fica ao lado do arquivo do canal, fora
 * do projeto e privado: a URL ou um header pode levar credencial. Sem servidor nenhum, apaga o arquivo antigo e devolve null.
 */
export function gravarMcpsDoDono({ repo, servidores = {}, home = homedir() }) {
  const arq = arqDoDono(repo, home, 'dono');
  if (!Object.keys(servidores).length) { try { unlinkSync(arq); } catch { /* não havia */ } return null; }
  mkdirSync(dirname(arq), { recursive: true });
  gravarJson(arq, { mcpServers: servidores }, { privado: true });
  return arq;
}

/** Variáveis do canal que um processo de agente nunca herda (o canal do agente vem pela config do servidor MCP, com o token dele). */
export function envSemCanal(env) {
  const r = { ...env };
  for (const k of Object.keys(r)) if (/^BATUTA_/.test(k) || k === 'AGY_SDLC_ORQ_TOKEN') delete r[k];
  return r;
}

/** Revoga o token do projeto (o Estúdio ao fechar, ou o dono). */
export function revogarTokenOrquestrador({ repo, home, dirHub }) {
  const arq = arqTokens({ home, dirHub });
  comTrava(arq, () => {
    const atual = lerJson(arq, { tokens: [] });
    gravarJson(arq, { tokens: (atual.tokens || []).filter((t) => t.repo !== norm(repo)) }, { privado: true });
  }, { esperar: true });
}

/** O token confere com o que o Estúdio emitiu para este projeto? Token de agente nunca confere. */
export function tokenOrquestradorValido({ repo, token, home, dirHub }) {
  if (!repo || !token || typeof token !== 'string') return false;
  let tokens = [];
  try { tokens = lerJson(arqTokens({ home, dirHub }), { tokens: [] }).tokens || []; } catch { return false; }
  const reg = tokens.find((t) => t.repo === norm(repo));
  if (!reg || typeof reg.hash !== 'string') return false;
  const a = Buffer.from(hashDe(token), 'hex'); const b = Buffer.from(reg.hash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

// ---------------------------------------------------------------- definição das ferramentas
const str = (extra = {}) => ({ type: 'string', maxLength: 4000, ...extra });
const SLUG = { type: 'string', pattern: '^[a-z0-9][a-z0-9-]{0,40}$' };
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });

export const FERRAMENTAS_ORQUESTRADOR = [
  { name: 'hub_status', description: 'Estado do projeto (sem slug) ou da demanda (com slug).', inputSchema: obj({ slug: SLUG }) },
  { name: 'hub_init', description: 'Abre a demanda a partir da SPEC e das tarefas já escritas (agy-hub init).', inputSchema: obj({ slug: SLUG, adw: str({ maxLength: 40 }), base: str({ maxLength: 200 }) }, ['slug']) },
  { name: 'hub_stage', description: 'Inicia o estágio atual da demanda em segundo plano e volta na hora. O fim chega por hub_despertar ou evento; consulte hub_status.', inputSchema: obj({ slug: SLUG }, ['slug']) },
  { name: 'hub_approve', description: 'Aprova a demanda no estágio aprovar. Sem plano em HTML, grave a rubrica com escrever_aprovacao e passe rubrica=true.', inputSchema: obj({ slug: SLUG, rubrica: { type: 'boolean' } }, ['slug']) },
  { name: 'hub_reject', description: 'Reprova a demanda no estágio aprovar, com os gaps (e lições gerais opcionais).', inputSchema: obj({ slug: SLUG, gaps: { type: 'array', items: { type: 'object' }, minItems: 1, maxItems: 100 }, licoes: { type: 'array', items: str({ maxLength: 300 }), maxItems: 3 } }, ['slug', 'gaps']) },
  { name: 'hub_retomar', description: 'Retoma uma demanda bloqueada ou esgotada (as formas do dono não existem aqui).', inputSchema: obj({ slug: SLUG, motivo: str({ maxLength: 500 }), mais_tentativas: { type: 'integer', minimum: 1, maximum: 10 } }, ['slug']) },
  { name: 'hub_entregar', description: 'Entrega (merge/PR) a demanda concluída. A confirmação do dono não passa por aqui.', inputSchema: obj({ slug: SLUG }, ['slug']) },
  { name: 'hub_guardar', description: 'Guarda no GitHub privado do dono uma cópia do que está em andamento (branches copia/...). Sem slug: tudo. Nunca mexe na base nem sobrescreve.', inputSchema: obj({ slug: SLUG }) },
  { name: 'hub_despertar', description: 'Agenda um despertar (em), lista (listar) ou cancela (cancelar: id).', inputSchema: obj({ em: str({ maxLength: 40 }), nota: str({ maxLength: 500 }), listar: { type: 'boolean' }, cancelar: str({ maxLength: 80 }) }) },
  { name: 'hub_alerta', description: 'Avisa o dono (escala, pendência ou aviso).', inputSchema: obj({ tipo: str({ maxLength: 40 }), texto: str({ maxLength: 1000 }), slug: SLUG }, ['tipo', 'texto']) },
  { name: 'hub_alertas', description: 'Alertas recentes do time.', inputSchema: obj({ slug: SLUG, n: { type: 'integer', minimum: 1, maximum: 200 } }) },
  { name: 'hub_ausente', description: 'Modo ausente: acao "status" ou "parar" (ligar e desligar são do dono).', inputSchema: obj({ acao: { type: 'string', enum: ['status', 'parar'] }, motivo: str({ maxLength: 500 }), retomar_em: str({ maxLength: 40 }) }, ['acao']) },
  { name: 'hub_autonomia', description: 'Autonomia do plano: acao "status" ou "parar".', inputSchema: obj({ acao: { type: 'string', enum: ['status', 'parar'] }, motivo: str({ maxLength: 500 }) }, ['acao']) },
  { name: 'hub_freios', description: 'Lê pausa, parada, limites e áreas protegidas (só leitura).', inputSchema: obj({}) },
  { name: 'hub_visao', description: 'Lê a visão do projeto (só leitura).', inputSchema: obj({}) },
  { name: 'hub_memoria', description: 'Projeto e caminho da nota de entrega no ai-memory.', inputSchema: obj({ slug: SLUG }) },
  { name: 'hub_plano', description: 'Fase de plano de uma função nova. "stories": o produto escreve os critérios; "gerar": SPEC e tarefas a partir do plano.html; "conferir": o arquiteto confere o plano (o hub_init de feature exige); "resultado": a resposta do último stories ou conferir. stories e conferir rodam em segundo plano e voltam na hora.',
    inputSchema: obj({ slug: SLUG, acao: { type: 'string', enum: ['stories', 'gerar', 'conferir', 'resultado'] } }, ['slug', 'acao']) },
  { name: 'hub_cronograma', description: 'Gera docs/cronograma do projeto.', inputSchema: obj({}) },
  { name: 'hub_controle', description: 'Olha ou cutuca um agente da demanda: tela, mensagem, cutucar ou relancar.', inputSchema: obj({ slug: SLUG, agente: str({ maxLength: 60, pattern: '^[\\w.-]+$' }), acao: { type: 'string', enum: ['tela', 'mensagem', 'cutucar', 'relancar'] }, texto: str({ maxLength: 1000 }) }, ['slug', 'agente', 'acao']) },
  { name: 'escrever_intent', description: 'Grava intent/<slug>.md.', inputSchema: obj({ slug: SLUG, texto: { type: 'string', maxLength: MAX_TEXTO } }, ['slug', 'texto']) },
  { name: 'escrever_spec', description: 'Grava specs/<slug>/SPEC.md.', inputSchema: obj({ slug: SLUG, texto: { type: 'string', maxLength: MAX_TEXTO } }, ['slug', 'texto']) },
  { name: 'escrever_tarefa', description: 'Grava specs/<slug>/tarefas/dev-<n>.md.', inputSchema: obj({ slug: SLUG, n: { type: 'integer', minimum: 1, maximum: 20 }, texto: { type: 'string', maxLength: MAX_TEXTO } }, ['slug', 'n', 'texto']) },
  { name: 'escrever_orientacao', description: 'Grava specs/<slug>/orientacao.md.', inputSchema: obj({ slug: SLUG, texto: { type: 'string', maxLength: MAX_TEXTO } }, ['slug', 'texto']) },
  { name: 'escrever_aprovacao', description: 'Grava specs/<slug>/aprovacao.md (a rubrica da aprovação, até 16 KB).', inputSchema: obj({ slug: SLUG, texto: { type: 'string', maxLength: 16384 } }, ['slug', 'texto']) },
  { name: 'escrever_plano', description: 'Grava docs/planos/<slug>/plano.html.', inputSchema: obj({ slug: SLUG, html: { type: 'string', maxLength: 1048576 } }, ['slug', 'html']) },
  { name: 'ler_arquivo', description: 'Lê um arquivo de texto do projeto (até 200 KB; nunca segredos, token nem .git).', inputSchema: obj({ caminho: str({ maxLength: 400 }), a_partir_da_linha: { type: 'integer', minimum: 1 }, linhas: { type: 'integer', minimum: 1, maximum: 2000 } }, ['caminho']) },
  { name: 'diff_demanda', description: 'Diff da demanda (base...branch); estatistica=true devolve só o resumo.', inputSchema: obj({ slug: SLUG, estatistica: { type: 'boolean' }, caminho: str({ maxLength: 300 }) }, ['slug']) },
  { name: 'log_demanda', description: 'Últimos eventos da demanda.', inputSchema: obj({ slug: SLUG, n: { type: 'integer', minimum: 1, maximum: 200 } }, ['slug']) },
  { name: 'ler_verify', description: 'Resultado do verify que o hub guardou para a demanda (eventos e final do log).', inputSchema: obj({ slug: SLUG }, ['slug']) },
];
export const NOMES_ORQUESTRADOR = new Set(FERRAMENTAS_ORQUESTRADOR.map((f) => f.name));

// ---------------------------------------------------------------- execução
const ok = (texto) => ({ ok: true, texto: mascarar(typeof texto === 'string' ? texto : JSON.stringify(texto)) });
const erro = (texto) => ({ ok: false, texto: mascarar(String(texto)) });

/** Roda um comando da CLI do hub com a marca do orquestrador. Sem shell, sem o token no ambiente do filho. */
function rodarCli(repo, args) {
  const env = { ...envSemCanal(process.env), AGY_SDLC_ORQ: '1' };
  const r = spawnSync(process.execPath, [HUB, ...args, '--repo', repo], { cwd: repo, env, encoding: 'utf8', timeout: TIMEOUT_CLI_MS, windowsHide: true, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  if (r.error?.code === 'ETIMEDOUT') return erro(`o comando "${args[0]}" passou de ${TIMEOUT_CLI_MS / 1000}s e foi cortado. Para estágio longo use hub_stage.`);
  const linhas = String(r.stdout || '').trim().split('\n').filter(Boolean);
  const ultima = linhas[linhas.length - 1] || '';
  let json = null;
  try { json = JSON.parse(ultima); } catch { /* saída que não é JSON */ }
  const texto = json ? ultima : (ultima || String(r.stderr || '').trim().slice(-1500) || `sem saída (código ${r.status})`);
  return { ok: r.status === 0 && json?.ok !== false, texto: mascarar(texto) };
}

const dormir = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

export const AVISO_ESTAGIO_INICIADO = 'só este estágio foi iniciado; o seguinte precisa de outro hub_stage. O hub te acorda quando ele terminar: encerre o turno. Marque hub_despertar (nota "ver stage <slug>") só como rede de segurança, e confira hub_status ao acordar.';

/** Estágio destacado: o filho segue sozinho, a chamada volta em ~1,5 s. Falha de partida (plano alterado, freio, trava) aparece no retorno. */
function iniciarEstagio(repo, slug) {
  const arqPipeline = join(repo, 'specs', slug, 'pipeline.json');
  const p = lerJson(arqPipeline, null);
  if (!p) return erro(`demanda "${slug}" não existe (rode hub_init)`);
  if (p.estado !== 'rodando') return ok({ ok: true, slug, estado: p.estado, estagio: p.estagio, aviso: 'nada a rodar neste estado' });
  const t = lerTrava(join(repo, 'specs', slug, '.lock'));
  if (t?.vivo) return erro(`já existe um estágio rodando para "${slug}" (pid ${t.pid})`);
  const pasta = join(repo, '.agy-sdlc', 'mcp'); mkdirSync(pasta, { recursive: true });
  const log = join(pasta, `stage-${slug}.log`);
  const fd = openSync(log, 'w');
  const env = { ...envSemCanal(process.env), AGY_SDLC_ORQ: '1' };
  let filho;
  try { filho = spawn(process.execPath, [HUB, 'stage', slug, '--repo', repo], { cwd: repo, env, detached: true, stdio: ['ignore', fd, fd], windowsHide: true }); filho.unref(); } finally { closeSync(fd); }
  let saiu = false; filho.on('exit', () => { saiu = true; });
  dormir(1500);
  const texto = existsSync(log) ? readFileSync(log, 'utf8').trim() : '';
  if (!vivo(filho.pid) || saiu) {
    const ultima = texto.split('\n').filter(Boolean).pop() || '';
    let json = null; try { json = JSON.parse(ultima); } catch { /* texto solto */ }
    return { ok: json ? json.ok !== false : false, texto: mascarar(ultima || 'o estágio terminou sem saída') };
  }
  return ok({ ok: true, slug, iniciado: true, em_segundo_plano: true, pid: filho.pid, estagio: p.estagio, aviso: AVISO_ESTAGIO_INICIADO });
}

/** `plano stories|conferir --rodar` destacado: o agente leva minutos. O log guarda a resposta, que `acao: "resultado"` devolve. */
function planoPeloCanal(repo, slug, acao) {
  if (!['stories', 'gerar', 'conferir', 'resultado'].includes(acao)) return erro('acao deve ser stories, gerar, conferir ou resultado');
  if (acao === 'gerar') return rodarCli(repo, ['plano', 'gerar', slug]);
  const pasta = join(repo, '.agy-sdlc', 'mcp'); mkdirSync(pasta, { recursive: true });
  const log = join(pasta, `plano-${slug}.log`); const reg = join(pasta, `plano-${slug}.json`);
  const atual = lerJson(reg, null);
  const rodando = !!atual?.pid && vivo(atual.pid);
  if (acao === 'resultado') {
    const feito = rodando ? null : resultadoDoPlano(repo, slug, atual?.inicio);
    if (feito) return { ok: feito.resultado.ok !== false, texto: mascarar(JSON.stringify(feito.resultado)) };
    if (!atual) return erro(`nenhum "stories" ou "conferir" rodou para "${slug}"`);
    if (rodando) return ok({ ok: true, slug, acao: atual.acao, rodando: true, desde: atual.inicio });
    const ultima = (existsSync(log) ? readFileSync(log, 'utf8') : '').trim().split('\n').pop() || '';
    let json = null; try { json = JSON.parse(ultima); } catch { /* o processo caiu sem responder */ }
    return { ok: !!json && json.ok !== false, texto: mascarar(json ? ultima : `"${atual.acao}" terminou sem resposta: ${ultima.slice(-600) || 'sem saída'}`) };
  }
  if (rodando) return erro(`"${atual.acao}" ainda roda para "${slug}" (pid ${atual.pid}): espere e use acao "resultado"`);
  const fd = openSync(log, 'w');
  let filho;
  try { filho = spawn(process.execPath, [HUB, 'plano', acao, slug, '--rodar', '--repo', repo], { cwd: repo, env: { ...envSemCanal(process.env), AGY_SDLC_ORQ: '1' }, detached: true, stdio: ['ignore', fd, fd], windowsHide: true }); filho.unref(); } finally { closeSync(fd); }
  gravarJson(reg, { pid: filho.pid, acao, inicio: new Date().toISOString() });
  return ok({ ok: true, slug, acao, iniciado: true, em_segundo_plano: true, aviso: `o hub te acorda quando terminar: encerre o turno e depois leia com acao "resultado". Como rede de segurança, hub_despertar para +10m com a nota "ver plano ${slug}"` });
}

const ligar = (args, flag, valor) => { if (valor !== undefined && valor !== null && valor !== '') args.push(`--${flag}`, String(valor)); };
const apenas = (args, permitidos) => { const extra = Object.keys(args).filter((k) => !permitidos.includes(k)); return extra.length ? `parâmetro não permitido: ${extra.join(', ')} (o que é do dono não passa pelo MCP)` : null; };

// Intent que não nasceu do dono (Origem:/Sugestão:, ou no registro do hub): só o dono aprova, pelo Estúdio. A linha Status e a de origem não
// mudam pela mão do orquestrador (mesma regra do guard-orquestrador); o resto do intent ele refina. null = pode gravar.
function recusaDeIntentDeFora(repo, slug, novo) {
  const arq = join(repo, 'intent', `${slug}.md`);
  const atual = existsSync(arq) ? readFileSync(arq, 'utf8') : '';
  const registrado = Object.keys(lerDeFora(repo)).some((s) => s.toLowerCase() === slug);
  if (registrado && linhaDeStatus(atual) !== linhaDeStatus(novo)) return 'este intent veio de fora do dono (registro do hub): só ele aprova, no Estúdio (Batedor → Aprovar). A linha Status não muda à mão.';
  const origemAntes = linhaDeOrigem(atual);
  if (origemAntes || linhaDeOrigem(novo)) {
    const novoRascunho = !atual && /^Status:\s*draft\b/i.test(linhaDeStatus(novo) || '');
    if (!novoRascunho && (linhaDeStatus(atual) !== linhaDeStatus(novo) || origemAntes !== linhaDeOrigem(novo))) return 'este intent veio de fora do dono (Origem/Sugestão): só ele aprova, no Estúdio (Batedor → Aprovar). A linha Status e a de origem não mudam à mão; o resto do intent você pode refinar.';
  }
  return null;
}

// ---------------------------------------------------------------- escrita de planejamento (o hub confere o caminho)
const EXTRA_ESCREVE = ['docs/planos/*/plano.html'];
/** SPEC gerada do plano.html e demanda ainda não aberta: o plano é a fonte. Depois do init as caixas do plano são do hub, e aí a SPEC aceita ajuste. */
const specDoPlano = (repo, slug) => {
  const spec = join(repo, 'specs', slug, 'SPEC.md');
  return !existsSync(join(repo, 'specs', slug, 'pipeline.json')) && existsSync(spec) && readFileSync(spec, 'utf8').startsWith('<!-- gerado de docs/planos/');
};

export function escreverPlanejamento(repo, rel, texto, maximo = MAX_TEXTO) {
  if (typeof texto !== 'string') return erro('o conteúdo deve ser texto');
  if (Buffer.byteLength(texto) > maximo) return erro(`conteúdo acima de ${maximo} bytes`);
  const alvo = join(repo, ...rel.split('/'));
  const v = violaLimite('orquestrador', alvo, repo, EXTRA_ESCREVE);
  if (v) return erro(`o orquestrador não escreve em ${v.rel} (${v.motivo})`);
  // Defesa em profundidade: só os 5 caminhos de planejamento, e nunca por link simbólico para fora do projeto.
  if (!/^(intent\/[a-z0-9-]+\.md|specs\/[a-z0-9-]+\/(SPEC\.md|orientacao\.md|aprovacao\.md|tarefas\/dev-\d+\.md)|docs\/planos\/[a-z0-9-]+\/plano\.html)$/.test(rel)) return erro(`caminho fora do planejamento: ${rel}`);
  mkdirSync(dirname(alvo), { recursive: true });
  const raiz = realpathSync(repo);
  const pai = realpathSync(dirname(alvo));
  if (pai !== raiz && !pai.startsWith(raiz + sep)) return erro('a pasta de destino sai do projeto');
  if (existsSync(alvo) && lstatSync(alvo).isSymbolicLink()) return erro('o destino é um link simbólico');
  writeFileSync(alvo, texto);
  return ok({ ok: true, caminho: rel, bytes: Buffer.byteLength(texto) });
}

// ---------------------------------------------------------------- leituras
// Exportada: a ponte do OpenCode (ponte-opencode.mjs) usa a mesma lista na leitura e na busca de arquivo.
export const SEGREDO = [
  /(^|\/)\.git(\/|$)/, /(^|\/)\.env(\.|$)/i, /\.(pem|key|p12|pfx|jks|keystore)$/i, /(^|\/)(id_rsa|id_ed25519|id_ecdsa)(\.pub)?$/i, /(^|\/)(\.npmrc|\.netrc|\.pgpass|credentials(\.json)?)$/i,
  /(^|\/)\.agy-sdlc\/(segredos|tokens?|canal|conta-e2e|orquestrador-tokens)/i, /(^|\/)\.agy-sdlc\/[^/]*(token|segred|senha|secret|credential)/i,
  // Registros de servidor do hub (Estúdio, OpenCode do time), em qualquer pasta (o do OpenCode fica na pasta do run), e os
  // arquivos do portal e dos avisos: guardam endereço com token de acesso ou senha. Os mesmos nomes de policy.mjs.
  /(^|\/)(estudio-servidor|opencode-servidor)\.json$/i, /(^|\/)\.agy-sdlc\/(portal|avisos|mcps)\.json$/i,
];
function lerArquivo(repo, args) {
  const bruto = String(args.caminho || '').replace(/\\/g, '/');
  if (!bruto || /\0/.test(bruto)) return erro('caminho inválido');
  const alvo = resolve(repo, bruto);
  let real;
  try { real = realpathSync(alvo); } catch { return erro(`arquivo não existe: ${bruto}`); }
  const raiz = realpathSync(repo);
  if (real !== raiz && !real.startsWith(raiz + sep)) return erro('o arquivo está fora do projeto');
  const rel = real.slice(raiz.length + 1).replace(/\\/g, '/');
  if (SEGREDO.some((re) => re.test(rel)) || SEGREDO.some((re) => re.test(bruto.replace(/^\.\//, '')))) return erro(`${rel}: arquivo de segredo, token ou do git; o orquestrador não lê`);
  const st = statSync(real);
  if (!st.isFile()) return erro(`${rel} não é arquivo`);
  const buf = readFileSync(real);
  if (buf.subarray(0, 8000).includes(0)) return erro(`${rel} é binário`);
  let texto = buf.toString('utf8');
  const de = Number(args.a_partir_da_linha) || 1;
  if (de > 1 || args.linhas) texto = texto.split('\n').slice(de - 1, args.linhas ? de - 1 + Number(args.linhas) : undefined).join('\n');
  let cortado = false;
  if (texto.length > MAX_LEITURA) { texto = texto.slice(0, MAX_LEITURA); cortado = true; }
  return ok(`${texto}${cortado ? `\n[... cortado em ${MAX_LEITURA} caracteres: use a_partir_da_linha e linhas]` : ''}`);
}

function diffDaDemanda(repo, args) {
  const p = lerJson(join(repo, 'specs', args.slug, 'pipeline.json'), null);
  if (!p) return erro(`demanda "${args.slug}" não existe`);
  if (!p.base || !p.branch) return erro('a demanda não tem base e branch registradas');
  const saida = ['diff', ...(args.estatistica ? ['--stat'] : []), `${p.base}...${p.branch}`];
  if (args.caminho) {
    if (String(args.caminho).startsWith('-') || /\0/.test(args.caminho)) return erro('caminho inválido');
    saida.push('--', String(args.caminho));
  }
  let out;
  try { out = git(repo, saida); } catch (e) { return erro(e.message); }
  return ok(out.length > MAX_LEITURA ? `${out.slice(0, MAX_LEITURA)}\n[... diff cortado em ${MAX_LEITURA} caracteres: use estatistica ou caminho]` : (out || '(sem diferença)'));
}

const eventosDe = (repo, slug) => { try { return lerJsonl(join(repo, '.agy-sdlc', 'eventos.jsonl')).filter((e) => e.slug === slug); } catch { return []; } };
function logDaDemanda(repo, args) {
  const n = Number(args.n) || 50;
  const linhas = eventosDe(repo, args.slug).slice(-n).map((e) => JSON.stringify(e).slice(0, 600));
  return ok(linhas.length ? linhas.join('\n') : '(sem eventos desta demanda)');
}

function verifyDaDemanda(repo, args) {
  const evs = eventosDe(repo, args.slug).filter((e) => /^verify/.test(e.tipo || '')).slice(-10).map((e) => JSON.stringify(e).slice(0, 500));
  const runs = join(repo, 'specs', args.slug, 'runs');
  const logs = [join(runs, 'verify-aprovar.log')];
  if (existsSync(runs)) for (const r of readdirSync(runs)) logs.push(join(runs, r, 'integracao', 'verify.log'));
  const existentes = logs.filter((f) => existsSync(f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  const cauda = existentes[0] ? readFileSync(existentes[0], 'utf8').slice(-4000) : '';
  return ok(`${evs.length ? evs.join('\n') : '(sem eventos de verify)'}${cauda ? `\n--- final de ${existentes[0].replace(/\\/g, '/').split('/specs/')[1] || existentes[0]} ---\n${cauda}` : ''}`);
}

// ---------------------------------------------------------------- despacho
export function chamarFerramentaOrquestrador(ctx, nome, args = {}) {
  if (!NOMES_ORQUESTRADOR.has(nome)) return erro(`ferramenta desconhecida: ${nome}`);
  const repo = ctx.cwd;
  if (!repo || !existsSync(join(repo, '.agy-sdlc', 'team.json'))) return erro('projeto não adotado nesta pasta');
  const a = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
  const def = FERRAMENTAS_ORQUESTRADOR.find((f) => f.name === nome);
  const recusa = apenas(a, Object.keys(def.inputSchema.properties));
  if (recusa) return erro(recusa);
  for (const k of def.inputSchema.required) if (a[k] === undefined || a[k] === null || a[k] === '') return erro(`falta o parâmetro ${k}`);
  if (a.slug !== undefined && !slugValido(a.slug)) return erro('slug inválido');
  try {
    switch (nome) {
      case 'hub_status': return rodarCli(repo, ['status', ...(a.slug ? [a.slug] : [])]);
      case 'hub_init': { const x = ['init', a.slug]; ligar(x, 'adw', a.adw); ligar(x, 'base', a.base); return rodarCli(repo, x); }
      case 'hub_stage': return iniciarEstagio(repo, a.slug);
      case 'hub_approve': return rodarCli(repo, ['approve', a.slug, ...(a.rubrica ? ['--rubrica', `specs/${a.slug}/aprovacao.md`] : [])]);
      case 'hub_reject': {
        if (!Array.isArray(a.gaps) || !a.gaps.length) return erro('gaps deve ser uma lista não vazia');
        const dir = mkdtempSync(join(tmpdir(), 'agy-orq-reject-'));
        try {
          const arq = join(dir, 'gaps.json');
          writeFileSync(arq, JSON.stringify(a.licoes?.length ? { gaps: a.gaps, licoes: a.licoes } : a.gaps));
          return rodarCli(repo, ['reject', a.slug, '--gaps', arq]);
        } finally { rmSync(dir, { recursive: true, force: true }); }
      }
      case 'hub_retomar': { const x = ['retomar', a.slug]; ligar(x, 'motivo', a.motivo); ligar(x, 'mais-tentativas', a.mais_tentativas); return rodarCli(repo, x); }
      case 'hub_entregar': return rodarCli(repo, ['entregar', a.slug]);
      case 'hub_guardar': return rodarCli(repo, ['guardar', ...(a.slug ? [a.slug] : [])]);
      case 'hub_despertar': {
        if (a.listar) return rodarCli(repo, ['despertar', '--listar']);
        if (a.cancelar) return rodarCli(repo, ['despertar', '--cancelar', a.cancelar]);
        if (!a.em) return erro('use em (+20m ou 17:15) e nota, listar ou cancelar');
        const x = ['despertar', '--em', a.em]; ligar(x, 'nota', a.nota); return rodarCli(repo, x);
      }
      case 'hub_alerta': { const x = ['alerta', '--tipo', a.tipo, '--texto', a.texto]; ligar(x, 'slug', a.slug); return rodarCli(repo, x); }
      case 'hub_alertas': { const x = ['alertas', ...(a.slug ? [a.slug] : [])]; ligar(x, 'n', a.n); return rodarCli(repo, x); }
      case 'hub_ausente': return rodarCli(repo, a.acao === 'status' ? ['ausente', '--status'] : ['ausente', '--parar', ...(a.motivo ? ['--motivo', a.motivo] : []), ...(a.retomar_em ? ['--retomar-em', a.retomar_em] : [])]);
      case 'hub_autonomia': return rodarCli(repo, a.acao === 'status' ? ['autonomia', '--status'] : ['autonomia', '--parar', ...(a.motivo ? ['--motivo', a.motivo] : [])]);
      case 'hub_freios': return rodarCli(repo, ['freios']);
      case 'hub_visao': return rodarCli(repo, ['visao']);
      case 'hub_memoria': return rodarCli(repo, ['memoria', ...(a.slug ? [a.slug] : [])]);
      case 'hub_plano': return planoPeloCanal(repo, a.slug, a.acao);
      case 'hub_cronograma': return rodarCli(repo, ['cronograma']);
      case 'hub_controle': { const x = ['controle', a.slug, a.agente, a.acao]; ligar(x, 'texto', a.texto); return rodarCli(repo, x); }
      case 'escrever_intent': { const nega = typeof a.texto === 'string' ? recusaDeIntentDeFora(repo, a.slug, a.texto) : null; return nega ? erro(nega) : escreverPlanejamento(repo, `intent/${a.slug}.md`, a.texto); }
      case 'escrever_spec': return specDoPlano(repo, a.slug) ? erro(`a SPEC de "${a.slug}" é gerada do plano: mude docs/planos/${a.slug}/plano.html (escrever_plano) e rode hub_plano com acao "gerar". Para aprovar, ponha data-status="approved" em todas as fases do plano; isso não pede outra conferência do arquiteto`) : escreverPlanejamento(repo, `specs/${a.slug}/SPEC.md`, a.texto);
      case 'escrever_tarefa': return Number.isInteger(a.n) && a.n >= 1 ? escreverPlanejamento(repo, `specs/${a.slug}/tarefas/dev-${a.n}.md`, a.texto) : erro('n deve ser inteiro >= 1');
      case 'escrever_orientacao': return escreverPlanejamento(repo, `specs/${a.slug}/orientacao.md`, a.texto);
      case 'escrever_aprovacao': return escreverPlanejamento(repo, `specs/${a.slug}/aprovacao.md`, a.texto, 16384);
      case 'escrever_plano': return escreverPlanejamento(repo, `docs/planos/${a.slug}/plano.html`, a.html, 1048576);
      case 'ler_arquivo': return lerArquivo(repo, a);
      case 'diff_demanda': return diffDaDemanda(repo, a);
      case 'log_demanda': return logDaDemanda(repo, a);
      case 'ler_verify': return verifyDaDemanda(repo, a);
      default: return erro(`ferramenta desconhecida: ${nome}`);
    }
  } catch (e) { return erro(e.message); }
}
