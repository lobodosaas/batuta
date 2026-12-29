// E6-7a: o Antigravity como orquestrador, sem shell e sem escrita direta (tudo pelas ferramentas MCP do canal batuta).
// O agy não tem hook de pré-ferramenta que o hub controle (ADR "TUI sem rede local" e o ADR do orquestrador agy em docs/decisions.md):
// a trava é a lista estática `tools:` da persona. Por isso a sessão do orquestrador roda num HOME PRÓPRIO do agy, só com o canal
// MCP do orquestrador (nenhum servidor MCP global do dono: playwright, agent-desktop e afins seriam um shell por outro caminho),
// a persona e o login copiado do dono. O token do canal vai só no `env` do servidor MCP, num arquivo privado fora do repo.
// Quem chama é o Estúdio (W9): `comandoOrquestradorAgy` devolve o que ele precisa para abrir o terminal.
import { textoDoCelular } from './celular.mjs';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { agyBin } from './acp.mjs';
import { gravarJson, lerJson } from './util.mjs';

const RAIZ_PLUGIN = fileURLToPath(new URL('../../', import.meta.url)); // .../plugin/
const hash16 = (s) => createHash('sha256').update(String(s)).digest('hex').slice(0, 16);

/** Ferramentas nativas do agy que a persona do orquestrador pode ter (leitura). O resto vem pelo canal MCP. */
export const NATIVAS_PERMITIDAS = ['read_file'];
/** Nunca na lista `tools:` do orquestrador: shell, escrita, edição, web e o gerenciador de tarefas (que abre subagentes com as ferramentas todas). */
export const NATIVAS_PROIBIDAS = ['run_command', 'write_file', 'edit_file', 'search_web', 'manage_task'];

/** Lista `tools:` do frontmatter da persona (`tools: [a, b]`); null quando não há a linha. */
export function toolsDaPersona(texto) {
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(String(texto));
  if (!fm) return null;
  const m = /^tools:\s*\[(.*)\]\s*$/m.exec(fm[1]);
  return m ? m[1].split(',').map((x) => x.trim().replace(/^(["'])(.*)\1$/, '$2')).filter(Boolean) : null;
}

/** Lint da persona do orquestrador agy: `tools:` só com leitura. → { ok, erros } */
export function lintPersonaOrquestradorAgy(texto) {
  const erros = [];
  const tools = toolsDaPersona(texto);
  if (!tools) erros.push('a persona não tem a linha `tools: [...]` no frontmatter (sem ela o agy dá um conjunto padrão de ferramentas)');
  else {
    for (const t of tools) {
      if (NATIVAS_PROIBIDAS.includes(t)) erros.push(`tools: ${t} é proibida no orquestrador (shell, escrita ou subagente com ferramentas todas)`);
      else if (!NATIVAS_PERMITIDAS.includes(t)) erros.push(`tools: ${t} não está na lista permitida (${NATIVAS_PERMITIDAS.join(', ')})`);
    }
    if (!tools.length) erros.push('tools: vazia: o agy trata como ausente; liste read_file');
  }
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(String(texto))?.[1] || '';
  if (!/^mainAgent:\s*true\s*$/m.test(fm)) erros.push('mainAgent deve ser true');
  if (!/^subagent:\s*false\s*$/m.test(fm)) erros.push('subagent deve ser false');
  return { ok: !erros.length, erros };
}

const baseHub = () => process.env.AGY_SDLC_HOME || join(homedir(), '.agy-sdlc');
/** HOME do agy só do orquestrador deste projeto (fora do repo). */
export const homeAgyOrq = (repo) => join(baseHub(), 'agy-orquestrador', hash16(repo));

const copiarSeNovo = (origem, destino) => {
  try {
    if (existsSync(origem) && (!existsSync(destino) || statSync(origem).mtimeMs > statSync(destino).mtimeMs)) { mkdirSync(join(destino, '..'), { recursive: true }); writeFileSync(destino, readFileSync(origem), { mode: 0o600 }); }
  } catch { /* sem login do dono: o agy pede no terminal */ }
};

/** Estado de primeira execução do agy (tema, tour, instalação): copiado do dono UMA vez, sem sobrescrever o que o orquestrador já gravou. */
const ESTADO_DO_AGY = ['.gemini/antigravity-cli/antigravity_state.pbtxt', '.gemini/antigravity-cli/jetski_state.pbtxt', '.gemini/antigravity-cli/installation_id', '.gemini/antigravity/antigravity_state.pbtxt', '.gemini/antigravity-cli/cache/onboarding.json', '.gemini/antigravity-cli/cache/default_project_id.txt', '.gemini/installation_id', '.gemini/state.json'];

/**
 * Prepara o HOME do agy do orquestrador: login copiado do dono, pasta confiável, o canal MCP (só ele) com o token e o plugin
 * mínimo com a persona. Devolve { home, mcpConfig, plugin }.
 */
export function prepararHomeAgyOrq({ repo, token, homeReal = homedir(), pluginDir = RAIZ_PLUGIN }) {
  if (!repo || !token) throw new Error('repo e token do canal são obrigatórios');
  const home = homeAgyOrq(repo);
  const gem = join(home, '.gemini');
  mkdirSync(join(gem, 'config', 'plugins'), { recursive: true, mode: 0o700 });
  mkdirSync(join(gem, 'antigravity-cli'), { recursive: true });
  copiarSeNovo(join(homeReal, '.gemini', 'antigravity-cli', 'antigravity-oauth-token'), join(gem, 'antigravity-cli', 'antigravity-oauth-token'));
  copiarSeNovo(join(homeReal, '.gemini', 'google_accounts.json'), join(gem, 'google_accounts.json'));
  for (const rel of ESTADO_DO_AGY) {
    const origem = join(homeReal, ...rel.split('/')); const destino = join(home, ...rel.split('/'));
    try { if (existsSync(origem) && !existsSync(destino)) { mkdirSync(join(destino, '..'), { recursive: true }); writeFileSync(destino, readFileSync(origem), { mode: 0o600 }); } } catch { /* sem estado do dono: o agy mostra a abertura */ }
  }
  // O agy confia na pasta do projeto sem perguntar (é o projeto adotado pelo dono).
  const arqSettings = join(gem, 'antigravity-cli', 'settings.json');
  gravarJson(arqSettings, { ...lerJson(arqSettings, {}), trustedWorkspaces: [repo] });
  gravarJson(join(gem, 'trustedFolders.json'), { [repo]: 'TRUST_FOLDER' });
  // O canal MCP do orquestrador: o único servidor do HOME. O token vai só aqui (0600), nunca no ambiente da sessão.
  const mcpConfig = join(gem, 'config', 'mcp_config.json');
  // HOME de verdade para o canal: é dele que saem o hub e os agentes do time. Com o HOME isolado do agy, o OpenCode, o git e o npm procuravam
  // programa, login e configuração na pasta errada.
  const script = join(pluginDir, 'hub', 'mcp-batuta.mjs');
  gravarJson(mcpConfig, { mcpServers: { batuta: { command: process.execPath, args: [script], env: { BATUTA_PAPEL: 'orquestrador', BATUTA_CWD: repo, BATUTA_TOKEN: token, AGY_SDLC_HOME: baseHub(), HOME: homeReal, USERPROFILE: homeReal } } } }, { privado: true });
  // Plugin mínimo: plugin.json e a persona (com o caminho dos procedimentos). Sem as regras nem as skills dos executores.
  const plugin = join(gem, 'config', 'plugins', 'agy-sdlc-orq');
  mkdirSync(join(plugin, 'agents'), { recursive: true });
  const versao = lerJson(join(pluginDir, 'agy-plugin', 'plugin.json'), {}).version || '0.0.0';
  gravarJson(join(plugin, 'plugin.json'), { name: 'agy-sdlc-orq', displayName: 'agy-sdlc orquestrador', version: versao, description: 'Persona do orquestrador do agy-sdlc no Antigravity (só leitura e canal MCP batuta).' });
  const persona = readFileSync(join(pluginDir, 'agy-plugin', 'agents', 'sdlc-orquestrador.md'), 'utf8').split('{{PROCEDIMENTOS}}').join(join(pluginDir, 'procedimentos').replace(/\\/g, '/'));
  const celular = textoDoCelular({ repo, papel: 'orquestrador', shell: false });
  writeFileSync(join(plugin, 'agents', 'sdlc-orquestrador.md'), celular ? `${persona}\n${celular}\n` : persona);
  try { chmodSync(home, 0o700); chmodSync(mcpConfig, 0o600); } catch { /* Windows */ }
  return { home, mcpConfig, plugin };
}

/**
 * Comando de abertura do orquestrador no Antigravity (o Estúdio/W9 chama ao abrir o card).
 * @param {object} o { repo, token (do emitirTokenOrquestrador), modelo?, esforco?, homeReal?, pluginDir?, bin? (padrão agyBin()), prompt? (modo print), autoAprovar? }
 * @returns {{ ok:true, cmd, args, env, cwd, home, mcpConfig, rotulo }}
 */
export function comandoOrquestradorAgy(o) {
  const { repo, token, modelo = null, esforco = null, homeReal = homedir(), pluginDir = RAIZ_PLUGIN, bin = agyBin(), prompt = null, autoAprovar = true, retomar = null } = o;
  const persona = readFileSync(join(pluginDir, 'agy-plugin', 'agents', 'sdlc-orquestrador.md'), 'utf8');
  const lint = lintPersonaOrquestradorAgy(persona);
  if (!lint.ok) return { ok: false, codigo: 'persona', erro: `persona do orquestrador agy recusada: ${lint.erros.join('; ')}` };
  const { home, mcpConfig } = prepararHomeAgyOrq({ repo, token, homeReal, pluginDir });
  const [exe, ...pre] = bin;
  const args = [...pre, '--agent', 'sdlc-orquestrador', ...(retomar && /^[0-9a-f-]{36}$/i.test(String(retomar)) ? ['--conversation', String(retomar)] : []), ...(modelo ? ['--model', String(modelo)] : []), ...(esforco ? ['--effort', String(esforco)] : []), ...(autoAprovar ? ['--dangerously-skip-permissions'] : []), ...(prompt ? ['--print', String(prompt)] : [])];
  // O agy acha a configuração pelo HOME do usuário: HOME e USERPROFILE próprios (o resto do ambiente segue, sem o token nem a identidade do canal).
  // Sem atualização automática: a versão do agy é a do smoke. (A abertura de tema e termos some com o onboarding.json copiado do dono.)
  const env = { HOME: home, USERPROFILE: home, AGY_SDLC_ORQ: '1', AGY_CLI_DISABLE_AUTO_UPDATE: '1' };
  return { ok: true, cmd: exe, args, env, cwd: repo, home, mcpConfig, rotulo: `Antigravity${modelo ? ` · ${modelo}` : ''}` };
}

// ---------------------------------------------------------------- conversa do orquestrador (retomar)
// O HOME é só do orquestrador: toda conversa em ~/.gemini/antigravity-cli/brain/<id> dele é dele. O agy retoma por --conversation <id>.
const brainDoOrq = (repo) => join(homeAgyOrq(repo), '.gemini', 'antigravity-cli', 'brain');
/** Id da conversa mais recente do orquestrador deste projeto (pasta do brain), ou null. */
export function ultimaConversaAgyOrq(repo) {
  const brain = brainDoOrq(repo);
  try {
    const ids = readdirSync(brain).filter((d) => /^[0-9a-f-]{36}$/i.test(d)).map((d) => ({ d, t: statSync(join(brain, d)).mtimeMs })).sort((a, b) => b.t - a.t);
    return ids[0]?.d || null;
  } catch { return null; }
}
/** A conversa existe no HOME do orquestrador? */
export const conversaAgyOrqExiste = (repo, id) => /^[0-9a-f-]{36}$/i.test(String(id || '')) && existsSync(join(brainDoOrq(repo), String(id)));

// ---------------------------------------------------------------- versão do agy que passou no smoke (o doctor compara)
export const arqSmokeVersoes = () => join(baseHub(), 'smoke-versoes.json');

/** Registro mínimo de versões que passaram no smoke real: { <ferramenta>: { versao, quando, resultado, detalhe? } }. */
export function lerSmokeVersoes() { return lerJson(arqSmokeVersoes(), {}); }
export function registrarSmoke(nome, { versao, resultado = 'passou', detalhe = null }) {
  const todos = lerSmokeVersoes();
  todos[nome] = { versao: String(versao), quando: new Date().toISOString(), resultado, ...(detalhe ? { detalhe } : {}) };
  mkdirSync(baseHub(), { recursive: true });
  gravarJson(arqSmokeVersoes(), todos);
  return todos[nome];
}

/** `agy --version` (só o número), ou null. */
export function versaoDoAgy(bin = agyBin()) {
  const [exe, ...pre] = bin;
  const r = spawnSync(exe, [...pre, '--version'], { encoding: 'utf8', timeout: 30000, windowsHide: true });
  return r.status === 0 ? (/\d+\.\d+\.\d+(?:[-.\w]*)?/.exec(r.stdout || '')?.[0] || null) : null;
}

/** A versão instalada é a do último smoke que passou? → { ok, instalada, smoke, detalhe } */
export function conferirVersaoDoSmoke(instalada, registro = lerSmokeVersoes().agy_orquestrador) {
  if (!registro || registro.resultado !== 'passou') return { ok: false, instalada, smoke: null, detalhe: `agy ${instalada || '?'}: o smoke do orquestrador agy nunca passou nesta máquina (rode scripts/smoke-orquestrador-agy.mjs)` };
  if (registro.versao !== instalada) return { ok: false, instalada, smoke: registro.versao, detalhe: `agy ${instalada || '?'} instalado, mas o último smoke que passou foi no ${registro.versao}: o agy mudou. A trava do orquestrador é a lista de ferramentas do agy; rode scripts/smoke-orquestrador-agy.mjs de novo antes de usar o Antigravity como orquestrador` };
  return { ok: true, instalada, smoke: registro.versao, detalhe: `agy ${instalada}: o smoke do orquestrador passou nesta versão (${registro.quando.slice(0, 10)})` };
}
