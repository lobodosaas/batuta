// MCPs dos três motores (Claude Code, agy, OpenCode): ler, adicionar e remover de uma vez (menu Apps do Estúdio).
// Claude e agy pelos próprios CLIs; OpenCode editando a chave `mcp` do opencode.json. Segredos (env e headers)
// nunca saem daqui: a listagem só devolve os nomes das chaves. Plano: specs/apps-mcp/PLANO.md.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { PAPEIS_MCP, mcpPadrao } from './papeis.mjs';
import { gravarJson } from './util.mjs';

/** Onde um servidor pode ficar: na lista do Batuta (padrão, não aparece fora dele) ou na configuração geral de cada motor. */
export const MOTORES_MCP = ['batuta', 'claude', 'agy', 'opencode'];
export const MCP_DESTINO_PADRAO = ['batuta'];
/** Lista do Batuta: só ele lê, e o hub entrega cada servidor na sessão do papel liberado. Fora do projeto e só do usuário (0600). */
export const arqMcpsBatuta = (home = homedir()) => join(home === homedir() && process.env.AGY_SDLC_HOME ? process.env.AGY_SDLC_HOME : join(home, '.agy-sdlc'), 'mcps.json');
/**
 * Arquivos em que os motores guardam os servidores MCP: os que `listar` e `definicaoAcp` leem, mais o config.toml do
 * Codex (de onde uma sessão Codex carrega os dela). Uma fonte só para quem lê e para quem protege (politica-orq.mjs).
 */
export const arquivosDoCadastro = (home = homedir()) => [
  join(home, '.claude.json'),
  ...['opencode.json', 'opencode.jsonc', 'config.json'].map((n) => join(home, '.config', 'opencode', n)),
  join(home, '.gemini', 'config', 'mcp_config.json'),
  join(home, '.codex', 'config.toml'),
];
export const NOME_MCP = /^[a-z0-9][a-z0-9_-]{0,40}$/;
const CHAVE_ENV = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const CHAVE_HEADER = /^[A-Za-z0-9-]{1,64}$/;

const semComentarios = (s) => s.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
const lerJsonArq = (arq) => { try { return JSON.parse(semComentarios(readFileSync(arq, 'utf8'))); } catch { return null; } };

function padrao(o = {}) {
  const home = o.home || homedir();
  return {
    home,
    claude: o.claudeBin || 'claude',
    agy: o.agyBin || 'agy',
    rodar: o.rodar || ((cmd, args, op = {}) => {
      const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 90000, windowsHide: true, shell: process.platform === 'win32', ...(op.cwd ? { cwd: op.cwd } : {}) });
      return { ok: r.status === 0, saida: `${r.stdout || ''}${r.stderr || ''}`.trim() };
    }),
  };
}
const arqOpencode = (home) => {
  const dir = join(home, '.config', 'opencode');
  for (const n of ['opencode.json', 'opencode.jsonc']) { const j = lerJsonArq(join(dir, n)); if (j?.mcp) return join(dir, n); }
  return join(dir, existsSync(join(dir, 'opencode.json')) || !existsSync(join(dir, 'opencode.jsonc')) ? 'opencode.json' : 'opencode.jsonc');
};

/**
 * Servidores da chave `mcp` do OpenCode: { nome: { def, novo } }. O 2.x os guarda em `mcp.servers` (`novo`, desligado por `disabled`), com `timeout` ao lado, e
 * ainda lê os do formato antigo, soltos em `mcp` (desligados por `enabled: false`). Config antiga podia ter um servidor chamado `servers`.
 */
export function servidoresDoOpencode(mcp) {
  const ehObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const novo = temFormatoNovo(mcp); const out = {};
  for (const [n, v] of Object.entries(ehObj(mcp) ? mcp : {})) if (ehObj(v) && !(novo && (n === 'servers' || n === 'timeout'))) out[n] = { def: v, novo: false };
  if (novo) for (const [n, v] of Object.entries(mcp.servers)) if (ehObj(v)) out[n] = { def: v, novo: true };
  return out;
}
/** Tira o servidor dos dois formatos. Devolve se havia. */
function tirarDoOpencode(mcp, nome) {
  if (!Object.hasOwn(servidoresDoOpencode(mcp), nome)) return false;
  if (temFormatoNovo(mcp)) delete mcp.servers[nome];
  if (nome !== 'servers' && nome !== 'timeout') delete mcp[nome]; else if (!temFormatoNovo(mcp)) delete mcp[nome];
  return true;
}
const temFormatoNovo = (mcp) => !!mcp?.servers && typeof mcp.servers === 'object' && !mcp.servers.type;

/** Normaliza a definição de cada motor para { tipo, alvo, chavesEnv, chavesHeader, ativo }. Sem valores secretos. */
function deClaude(v) {
  const http = v.type === 'http' || v.type === 'sse' || !!v.url;
  return { tipo: http ? 'http' : 'stdio', alvo: http ? v.url : [v.command, ...(v.args || [])].join(' '), chavesEnv: Object.keys(v.env || {}), chavesHeader: Object.keys(v.headers || {}), ativo: true };
}
function deOpencode(v) {
  const http = v.type === 'remote';
  return { tipo: http ? 'http' : 'stdio', alvo: http ? v.url : (v.command || []).join(' '), chavesEnv: Object.keys(v.environment || {}), chavesHeader: Object.keys(v.headers || {}), ativo: v.enabled !== false && v.disabled !== true };
}
/** `agy mcp list`: tabela NAME TYPE STATUS COMMAND/URL. */
export function lerListaAgy(saida) {
  const out = {};
  for (const l of String(saida).split(/\r?\n/).slice(1)) {
    const m = /^(\S+)\s+(stdio|http)\s+(\S+)\s+(.+)$/.exec(l.trim());
    if (m) out[m[1]] = { tipo: m[2], alvo: m[4].trim(), chavesEnv: [], chavesHeader: [], ativo: m[3] === 'enabled' };
  }
  return out;
}

/** Matriz MCP × motor. `motores[m]`: { tipo, alvo, ativo, chavesEnv, chavesHeader } ou null. */
export function listar(opcoes = {}) {
  const o = padrao(opcoes);
  const porMotor = { batuta: {}, claude: {}, agy: {}, opencode: {} };
  for (const [k, v] of Object.entries(lerJsonArq(arqMcpsBatuta(o.home))?.mcpServers || {})) porMotor.batuta[k] = deClaude(v);
  const erros = {};
  const cj = lerJsonArq(join(o.home, '.claude.json'));
  for (const [k, v] of Object.entries(cj?.mcpServers || {})) porMotor.claude[k] = deClaude(v);
  const a = o.rodar(o.agy, ['mcp', 'list']);
  if (a.ok) porMotor.agy = lerListaAgy(a.saida); else erros.agy = 'agy indisponível';
  const oc = lerJsonArq(arqOpencode(o.home));
  for (const [k, v] of Object.entries(servidoresDoOpencode(oc?.mcp))) porMotor.opencode[k] = deOpencode(v.def);
  const nomes = [...new Set(MOTORES_MCP.flatMap((m) => Object.keys(porMotor[m])))].sort();
  return {
    mcps: nomes.map((nome) => {
      const motores = Object.fromEntries(MOTORES_MCP.map((m) => [m, porMotor[m][nome] || null]));
      const ref = motores.batuta || motores.claude || motores.agy || motores.opencode;
      return { nome, tipo: ref.tipo, alvo: ref.alvo, motores };
    }),
    erros,
  };
}

/** Valida a definição vinda do Estúdio. Devolve a mensagem de erro ou null. */
export function validar(d) {
  if (!NOME_MCP.test(d?.nome || '')) return 'nome inválido: minúsculas, números, hífen ou _ (até 41)';
  if (d.tipo === 'http') {
    let u; try { u = new URL(d.url); } catch { return 'URL inválida'; }
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname);
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) return 'use https (http só em 127.0.0.1)';
  } else if (d.tipo === 'stdio') {
    if (!d.comando || /\s/.test(d.comando) || String(d.comando).startsWith('-')) return 'comando inválido (só o executável; os argumentos vão em args)';
    if (!Array.isArray(d.args || []) || (d.args || []).some((x) => typeof x !== 'string')) return 'args deve ser uma lista de textos';
  } else return 'tipo deve ser stdio ou http';
  for (const k of Object.keys(d.env || {})) if (!CHAVE_ENV.test(k)) return `variável inválida: ${k}`;
  for (const k of Object.keys(d.headers || {})) if (!CHAVE_HEADER.test(k)) return `header inválido: ${k}`;
  for (const v of [...Object.values(d.env || {}), ...Object.values(d.headers || {})]) if (typeof v !== 'string' || /[\r\n]/.test(v)) return 'valores de env/header: texto de uma linha';
  return null;
}

/** Adiciona (ou substitui) o MCP nos motores pedidos. Um motor que falha não impede os outros. */
export function adicionar(d, motores = MCP_DESTINO_PADRAO, opcoes = {}) {
  const erro = validar(d);
  if (erro) throw new Error(erro);
  const o = padrao(opcoes);
  const env = Object.entries(d.env || {}); const hdr = Object.entries(d.headers || {});
  const res = {};
  for (const m of motores) {
    try {
      if (m === 'batuta') {
        const arq = arqMcpsBatuta(o.home); const j = lerJsonArq(arq) || {};
        const v = d.tipo === 'http'
          ? { type: 'http', url: d.url, ...(hdr.length ? { headers: Object.fromEntries(hdr) } : {}) }
          : { command: d.comando, args: d.args || [], ...(env.length ? { env: Object.fromEntries(env) } : {}) };
        gravarJson(arq, { ...j, mcpServers: { ...(j.mcpServers || {}), [d.nome]: v } }, { privado: true });
        res[m] = 'ok';
      } else if (m === 'claude') {
        o.rodar(o.claude, ['mcp', 'remove', '-s', 'user', d.nome]);
        const args = d.tipo === 'http'
          // -e e -H do Claude aceitam vários valores: o nome (e a URL) vêm antes, senão viram valor do flag.
          ? ['mcp', 'add', '-s', 'user', '--transport', 'http', d.nome, d.url, ...hdr.flatMap(([k, v]) => ['-H', `${k}: ${v}`])]
          : ['mcp', 'add', '-s', 'user', d.nome, ...env.flatMap(([k, v]) => ['-e', `${k}=${v}`]), '--', d.comando, ...(d.args || [])];
        const r = o.rodar(o.claude, args);
        res[m] = r.ok ? 'ok' : `erro: ${r.saida.slice(-200)}`;
      } else if (m === 'agy') {
        const args = d.tipo === 'http'
          ? ['mcp', 'add', '--type', 'http', ...hdr.flatMap(([k, v]) => ['--header', `${k}: ${v}`]), d.nome, d.url]
          : ['mcp', 'add', ...env.flatMap(([k, v]) => ['--env', `${k}=${v}`]), d.nome, '--', d.comando, ...(d.args || [])];
        const r = o.rodar(o.agy, args);
        res[m] = r.ok ? 'ok' : `erro: ${r.saida.slice(-200)}`;
      } else if (m === 'opencode') {
        const arq = arqOpencode(o.home);
        const j = lerJsonArq(arq) || { $schema: 'https://opencode.ai/config.json' };
        j.mcp = j.mcp || {};
        const novo = temFormatoNovo(j.mcp);
        const def = d.tipo === 'http'
          ? { type: 'remote', url: d.url, ...(hdr.length ? { headers: Object.fromEntries(hdr) } : {}) }
          : { type: 'local', command: [d.comando, ...(d.args || [])], ...(env.length ? { environment: Object.fromEntries(env) } : {}) };
        tirarDoOpencode(j.mcp, d.nome);
        if (novo) j.mcp.servers[d.nome] = def; else j.mcp[d.nome] = { ...def, enabled: true };
        writeFileSync(arq, `${JSON.stringify(j, null, 2)}\n`, { mode: 0o600 });
        res[m] = 'ok';
      } else res[m] = 'erro: motor desconhecido';
    } catch (e) { res[m] = `erro: ${e.message}`; }
  }
  return res;
}

/** Remove o MCP dos motores pedidos. */
export function remover(nome, motores = MOTORES_MCP, opcoes = {}) {
  if (!NOME_MCP.test(nome || '')) throw new Error('nome inválido');
  const o = padrao(opcoes);
  const res = {};
  for (const m of motores) {
    try {
      if (m === 'batuta') {
        const arq = arqMcpsBatuta(o.home); const j = lerJsonArq(arq);
        if (j?.mcpServers?.[nome]) { delete j.mcpServers[nome]; gravarJson(arq, j, { privado: true }); }
        res[m] = 'ok';
      } else if (m === 'claude') { const r = o.rodar(o.claude, ['mcp', 'remove', '-s', 'user', nome]); res[m] = r.ok || /No MCP server named/i.test(r.saida) ? 'ok' : `erro: ${r.saida.slice(-200)}`; }
      else if (m === 'agy') { const r = o.rodar(o.agy, ['mcp', 'remove', nome]); res[m] = r.ok ? 'ok' : `erro: ${r.saida.slice(-200)}`; }
      else if (m === 'opencode') {
        const arq = arqOpencode(o.home); const j = lerJsonArq(arq);
        if (tirarDoOpencode(j?.mcp, nome)) { writeFileSync(arq, `${JSON.stringify(j, null, 2)}\n`, { mode: 0o600 }); }
        res[m] = 'ok';
      }
    } catch (e) { res[m] = `erro: ${e.message}`; }
  }
  return res;
}

// ---------- fase 2: liberar para os papéis do time e conferir conexão/login ----------

/**
 * Definição completa (com valores) de um MCP para a sessão de um agente: do Batuta, do Claude, do OpenCode ou do agy, nessa
 * ordem. Só o hub usa, dentro da máquina; nunca vai para o Estúdio. null se nenhum motor conhece o nome.
 */
export function definicaoAcp(nome, opcoes = {}) {
  const home = opcoes.home || homedir();
  const pares = (o) => Object.entries(o || {}).map(([name, value]) => ({ name, value: String(value) }));
  const c = lerJsonArq(arqMcpsBatuta(home))?.mcpServers?.[nome] || lerJsonArq(join(home, '.claude.json'))?.mcpServers?.[nome];
  if (c) return c.url ? { type: 'http', name: nome, url: c.url, headers: pares(c.headers) } : { name: nome, command: c.command, args: c.args || [], env: pares(c.env) };
  const doOc = servidoresDoOpencode(lerJsonArq(arqOpencode(home))?.mcp); const oc = Object.hasOwn(doOc, nome) ? doOc[nome].def : null;
  if (oc) return oc.type === 'remote' ? { type: 'http', name: nome, url: oc.url, headers: pares(oc.headers) } : { name: nome, command: oc.command[0], args: oc.command.slice(1), env: pares(oc.environment) };
  const ag = lerJsonArq(join(home, '.gemini', 'config', 'mcp_config.json'))?.mcpServers?.[nome];
  if (ag) return ag.serverUrl || ag.url ? { type: 'http', name: nome, url: ag.serverUrl || ag.url, headers: pares(ag.headers) } : { name: nome, command: ag.command, args: ag.args || [], env: pares(ag.env) };
  return null;
}

/**
 * O agy no terminal só enxerga a lista geral dele: servidor que está só no Batuta não chega lá. Diz se algum dos `nomes` é assim
 * (e então o papel roda por ACP, onde o hub entrega o servidor na sessão).
 */
export function foraDoAlcanceDoAgy(nomes, opcoes = {}) {
  const home = opcoes.home || homedir();
  const daqui = lerJsonArq(arqMcpsBatuta(home))?.mcpServers || {};
  const doAgy = lerJsonArq(join(home, '.gemini', 'config', 'mcp_config.json'))?.mcpServers || {};
  return (nomes || []).some((n) => Object.hasOwn(daqui, n) && !Object.hasOwn(doAgy, n));
}

/** Nomes que o orquestrador já usa (o canal do hub e o navegador do projeto): a lista do dono não os troca. */
export const MCP_RESERVADOS = ['batuta', 'navegador'];
/**
 * MCPs que o dono liberou ao orquestrador (team.json → mcp.orquestrador). Só servidor remoto (URL): um servidor local é um
 * programa rodando na máquina, e daria ao orquestrador sem shell um jeito de rodar código. A definição vem de onde o dono já
 * cadastrou o servidor (Claude, OpenCode ou agy). → { servidores: { nome: { type: 'http', url, headers? } }, fora: [{ nome, motivo }] }
 */
/** Endereço desta máquina (loopback, não especificado, link-local): um servidor ali é um programa local por outra porta. */
export function enderecoLocal(host) {
  const h = String(host).toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (h === 'localhost' || h.endsWith('.localhost')) return true;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) return /^(127|0)\./.test(h) || h.startsWith('169.254.');
  if (!h.includes(':')) return false;
  if (h === '::1' || h === '::' || /^fe[89ab][0-9a-f]:/.test(h)) return true;
  const m = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(h); // IPv4 dentro de IPv6, como o URL o normaliza
  if (!m) return false;
  const [a, b] = [parseInt(m[1], 16), parseInt(m[2], 16)];
  return enderecoLocal(`${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`);
}

/** Marca da definição que o dono aprovou: muda se o endereço ou os cabeçalhos mudarem. */
const marcaDaDefinicao = (s) => createHash('sha256').update(JSON.stringify([s.url, s.headers || null])).digest('hex').slice(0, 32);

/**
 * Servidores que o orquestrador recebe: os nomes de `team.json` → `mcp.orquestrador` cuja definição o dono aprovou
 * (`opcoes.aprovados`: { nome: marca }, guardado fora do projeto). Devolve { servidores, fora, marcas }: `fora` traz o
 * motivo de cada recusa (`pendente` = só falta o dono aprovar), `marcas` a marca de cada definição válida e `vistas`
 * o que o dono confere antes de aprovar (endereço sem segredo, nomes dos cabeçalhos, marca, situação).
 */
export function mcpsDoOrquestrador(team, opcoes = {}) {
  const aprovados = opcoes.aprovados && typeof opcoes.aprovados === 'object' ? opcoes.aprovados : {};
  const nomes = Array.isArray(team?.mcp?.orquestrador) ? [...new Set(team.mcp.orquestrador)] : [];
  const servidores = {}; const fora = []; const marcas = {}; const vistas = {};
  for (const nome of nomes) {
    if (typeof nome !== 'string' || !NOME_MCP.test(nome)) { fora.push({ nome: String(nome).slice(0, 41), motivo: 'nome inválido' }); continue; }
    if (MCP_RESERVADOS.includes(nome)) { fora.push({ nome, motivo: 'nome reservado do orquestrador' }); continue; }
    const d = definicaoAcp(nome, opcoes);
    if (!d) { fora.push({ nome, motivo: 'não cadastrado em nenhum motor' }); continue; }
    if (d.type !== 'http' || !d.url) { fora.push({ nome, motivo: 'só servidor remoto (URL) vai ao orquestrador' }); continue; }
    let u = null;
    try { u = new URL(d.url); } catch { /* URL que não se lê */ }
    if (!u || !/^https?:$/.test(u.protocol)) { fora.push({ nome, motivo: 'URL inválida' }); continue; }
    if (enderecoLocal(u.hostname)) { fora.push({ nome, motivo: 'endereço desta máquina não vai ao orquestrador' }); continue; }
    const s = { type: 'http', url: d.url, ...(d.headers?.length ? { headers: Object.fromEntries(d.headers.map((h) => [h.name, h.value])) } : {}) };
    marcas[nome] = marcaDaDefinicao(s);
    // O que o dono confere antes de aprovar: para onde vai, quais parâmetros e cabeçalhos leva (só os nomes) e se há
    // usuário ou senha no endereço. Os valores não saem; a marca cobre o endereço inteiro e os cabeçalhos.
    vistas[nome] = { nome, endereco: `${u.origin}${u.pathname}`, parametros: [...new Set(u.searchParams.keys())], usuario_no_endereco: Boolean(u.username || u.password), cabecalhos: Object.keys(s.headers || {}), marca: marcas[nome], situacao: aprovados[nome] === marcas[nome] ? 'aprovado' : aprovados[nome] ? 'mudou' : 'novo' };
    // O dono aprova a definição exata. Sem aprovação, ou com endereço trocado depois dela, o servidor não entra.
    if (aprovados[nome] !== marcas[nome]) {
      fora.push({ nome, pendente: true, motivo: aprovados[nome] ? 'a definição mudou desde que o dono aprovou (`mcp --aprovar-orquestrador`)' : 'aguarda o dono aprovar (`mcp --aprovar-orquestrador`)' });
      continue;
    }
    servidores[nome] = s;
  }
  return { servidores, fora, marcas, vistas };
}

const semAnsi = (s) => String(s).replace(/\x1b\[[0-9;]*m/g, '');
/** `claude mcp list`: "nome: alvo - ✔ Connected" | "✘ Failed to connect" | "⚠ Needs authentication". */
export function lerSaudeClaude(saida) {
  const out = {};
  for (const l of semAnsi(saida).split(/\r?\n/)) {
    const m = /^([a-z0-9][\w-]*): .* - (.+)$/i.exec(l.trim());
    if (!m) continue;
    out[m[1]] = /auth/i.test(m[2]) ? 'login' : /connected|✔|✓/i.test(m[2]) && !/fail/i.test(m[2]) ? 'ok' : 'erro';
  }
  return out;
}
/** `opencode mcp list`: "● ✓ nome connected" | "needs authentication" | "failed". */
export function lerSaudeOpencode(saida) {
  const out = {};
  for (const l of semAnsi(saida).split(/\r?\n/)) {
    const m = /^●\s+\S+\s+([a-z0-9][\w-]*)\s+(.+)$/i.exec(l.trim());
    if (!m) continue;
    out[m[1]] = /auth/i.test(m[2]) ? 'login' : /^connected/i.test(m[2]) ? 'ok' : /disabled/i.test(m[2]) ? 'desligado' : 'erro';
  }
  return out;
}
/** Conexão e login de cada MCP (lento: cada motor testa os servidores). O agy não tem verificação: fica de fora. */
export function saude(opcoes = {}) {
  const o = padrao(opcoes);
  const c = o.rodar(o.claude, ['mcp', 'list'], { cwd: o.home });
  const oc = o.rodar(opcoes.opencodeBin || 'opencode', ['mcp', 'list'], { cwd: o.home });
  return { claude: c.ok ? lerSaudeClaude(c.saida) : {}, opencode: oc.ok ? lerSaudeOpencode(oc.saida) : {} };
}
/** Como autenticar um MCP com OAuth em cada motor (o dono faz; o token fica só no motor). */
export const COMO_AUTENTICAR = {
  claude: 'no terminal do orquestrador: /mcp → escolha o servidor → Authenticate',
  opencode: (nome) => `num terminal do servidor: opencode mcp auth ${nome}`,
  agy: 'abra o agy (agy) e use o servidor uma vez: ele pede o login',
};

export { PAPEIS_MCP };
/** Grava em team.json → mcp quais papéis recebem o MCP `nome` (os outros MCPs de cada papel ficam). */
export function liberarParaPapeis(teamArq, nome, papeis) {
  if (!NOME_MCP.test(nome || '')) throw new Error('nome inválido');
  if (!Array.isArray(papeis) || papeis.some((p) => !PAPEIS_MCP.includes(p))) throw new Error('papel inválido');
  const t = lerJsonArq(teamArq) || {};
  const mcp = { ...mcpPadrao(), ...(t.mcp || {}) };
  for (const p of PAPEIS_MCP) {
    const lista = (mcp[p] || []).filter((n) => n !== nome);
    if (papeis.includes(p)) lista.push(nome);
    mcp[p] = lista;
  }
  t.mcp = mcp;
  writeFileSync(teamArq, `${JSON.stringify(t, null, 2)}\n`);
  return mcp;
}
