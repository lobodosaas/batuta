// Navegador visível do projeto (Linux sem tela, ex.: VPS): Xvfb + openbox + Chrome com perfil persistente + x11vnc.
// O orquestrador opera pelo CDP (Playwright MCP --cdp-endpoint); o dono assiste e assume pelo card "Navegador" do
// Estúdio, que liga o noVNC ao socket unix do x11vnc. Nada abre porta de rede além do CDP em 127.0.0.1.
// Plano: specs/navegador-vps/PLANO.md.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { gravarJson, lerJson } from './util.mjs';

const RES = '1440x900';
export const arqEstado = (repo) => join(repo, '.agy-sdlc', 'navegador.json');
/** Perfil do Chrome (contas logadas): fora do repo, só do usuário. */
export const pastaPerfil = (nome) => join(process.env.AGY_SDLC_NAVEGADORES || join(homedir(), '.agy-sdlc', 'navegadores'), nome);
const sockVnc = (nome) => join(pastaPerfil(nome) + '.run', 'vnc.sock');

/** Primeiro display livre a partir de `inicio` (sem lock do X nem socket). */
export function displayLivre(inicio = 90, { tmp = '/tmp' } = {}) {
  for (let n = inicio; n < inicio + 200; n++) {
    if (!existsSync(join(tmp, `.X${n}-lock`)) && !existsSync(join(tmp, '.X11-unix', `X${n}`))) return n;
  }
  throw new Error('nenhum display livre');
}

export async function portaLivre(inicio, quantas = 200) {
  for (let p = inicio; p < inicio + quantas; p++) {
    const livre = await new Promise((ok) => { const s = createServer(); s.once('error', () => ok(false)); s.listen(p, '127.0.0.1', () => s.close(() => ok(true))); });
    if (livre) return p;
  }
  throw new Error(`nenhuma porta livre entre ${inicio} e ${inicio + quantas - 1}`);
}

const arqPorta = (repo) => join(repo, '.agy-sdlc', 'navegador-porta.json');
/**
 * Porta CDP fixa do projeto (síncrona): o orquestrador nasce com o MCP apontando para ela, antes de o navegador
 * subir. Fica em .agy-sdlc/navegador-porta.json; a primeira vem de um hash do caminho (9300–9699).
 */
export function portaFixa(repo) {
  const r = lerJson(arqPorta(repo), null);
  if (r?.cdp) return r.cdp;
  let h = 0; for (const c of String(repo)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const cdp = 9300 + (h % 400);
  gravarJson(arqPorta(repo), { cdp });
  return cdp;
}
/** Porta para subir: a fixa se estiver livre; senão outra, gravada (o orquestrador precisa reiniciar para vê-la). */
export async function portaCdp(repo) {
  const fixa = portaFixa(repo);
  if (await portaLivre(fixa, 1).then(() => true, () => false)) return fixa;
  const cdp = await portaLivre(9300 + Math.floor(Math.random() * 400));
  gravarJson(arqPorta(repo), { cdp });
  return cdp;
}

/** Grava o --mcp-config do orquestrador (servidor "navegador" no CDP do projeto) e devolve o caminho. */
export function gravarMcpOrquestrador(repo) {
  const arq = join(repo, '.agy-sdlc', 'navegador-mcp.json');
  gravarJson(arq, mcpConfig(`http://127.0.0.1:${portaFixa(repo)}`));
  return arq;
}

/** Binário do Chrome: AGY_SDLC_CHROME, o Chromium do Playwright mais novo, ou chromium/google-chrome do PATH. */
/** Google Chrome oficial (pacote google-chrome-stable): sem a faixa "Chrome for Testing" e mais aceito por login de Google e sites. */
export const CHROME_OFICIAL = ['/usr/bin/google-chrome-stable', '/opt/google/chrome/chrome', '/usr/bin/google-chrome'];

/** Ordem: AGY_SDLC_CHROME, Chrome oficial, Chromium do Playwright, Chromium do sistema. */
export function acharChrome({ env = process.env, home = homedir(), oficiais = CHROME_OFICIAL } = {}) {
  if (env.AGY_SDLC_CHROME) return env.AGY_SDLC_CHROME;
  for (const c of oficiais) if (existsSync(c)) return c;
  const cache = join(home, '.cache', 'ms-playwright');
  if (existsSync(cache)) {
    const versoes = readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
    for (const v of versoes) for (const sub of ['chrome-linux64', 'chrome-linux']) { const c = join(cache, v, sub, 'chrome'); if (existsSync(c)) return c; }
  }
  for (const c of ['chromium', 'chromium-browser']) if (spawnSync('which', [c], { windowsHide: true }).status === 0) return c;
  return null;
}

/** Argumentos de cada processo (puros, testáveis). */
export function argsXvfb(display, auth) { return [`:${display}`, '-screen', '0', `${RES}x24`, '-nolisten', 'tcp', '-auth', auth]; }
/** Idioma e fuso do navegador (team.json → estudio.navegador.idioma/fuso). A VPS fica fora do Brasil: sem isso, os sites respondem no idioma do país do IP. */
export function localDoNavegador(cfg = {}) {
  const idioma = /^[a-z]{2,3}(-[A-Z]{2})?$/.test(cfg.idioma || '') ? cfg.idioma : 'pt-BR';
  const fuso = /^[A-Za-z_]+(\/[A-Za-z_+-]+){1,2}$/.test(cfg.fuso || '') ? cfg.fuso : 'America/Sao_Paulo';
  return { idioma, fuso };
}
export function argsChrome({ perfil, cdp, sandbox = true, idioma = 'pt-BR' }) {
  const [w, h] = RES.split('x');
  const base = idioma.split('-')[0];
  const linguas = [...new Set([idioma, base, 'en-US', 'en'])].join(',');
  return [`--user-data-dir=${perfil}`, '--remote-debugging-address=127.0.0.1', `--remote-debugging-port=${cdp}`,
    '--no-first-run', '--no-default-browser-check', '--disable-dev-shm-usage', '--password-store=basic',
    `--lang=${idioma}`, `--accept-lang=${linguas}`,
    `--window-size=${w},${h}`, '--window-position=0,0', '--start-maximized', ...(sandbox ? [] : ['--no-sandbox']), 'about:blank'];
}
/**
 * Ambiente dos processos da tela virtual. Num desktop com Wayland o hub herda WAYLAND_DISPLAY: com ela o x11vnc 0.9.17
 * sai na hora ("Wayland sessions are as of now only supported via -rawfb") e o navegador nunca sobe. A tela é o Xvfb.
 */
export function envDaTela(base, display, auth) {
  const { WAYLAND_DISPLAY: _fora, ...resto } = base;
  return { ...resto, DISPLAY: `:${display}`, XAUTHORITY: auth };
}
export function argsVnc(display, sock) { return ['-display', `:${display}`, '-rfbport', '0', '-unixsock', sock, '-forever', '-shared', '-nopw', '-quiet', '-noxdamage']; }

const vivo = (pid) => { if (!pid) return false; try { process.kill(pid, 0); return true; } catch { return false; } };
const matarGrupo = (pid) => { if (!pid) return; try { process.kill(-pid, 'SIGTERM'); } catch { try { process.kill(pid, 'SIGTERM'); } catch { /* já saiu */ } } };

/** Estado do navegador do projeto: o registro, e se os processos e o CDP estão de pé. */
export async function estado(repo) {
  const r = lerJson(arqEstado(repo), null);
  if (!r) return { ligado: false };
  const procs = Object.fromEntries(Object.entries(r.pids || {}).map(([k, pid]) => [k, vivo(pid)]));
  let cdp = false;
  try { cdp = (await fetch(`http://127.0.0.1:${r.cdp}/json/version`, { signal: AbortSignal.timeout(2000) })).ok; } catch { /* fora */ }
  return { ligado: Object.values(procs).every(Boolean) && cdp, cdp: r.cdp, cdpUrl: `http://127.0.0.1:${r.cdp}`, display: r.display, vnc: r.vnc, desde: r.desde, procs };
}

/**
 * Sobe o navegador do projeto (idempotente: se já está de pé, devolve o estado).
 * `nome`: nome do projeto (pasta do perfil). `sandbox`: false só onde o AppArmor bloqueia o sandbox do Chrome.
 */
export async function subir(repo, nome, { sandbox = true, bins = {}, esperarMs = 15000, idioma = 'pt-BR', fuso = 'America/Sao_Paulo' } = {}) {
  if (process.platform === 'win32') throw new Error('o navegador do projeto é para Linux sem tela (VPS); no desktop use o seu Chrome');
  const atual = await estado(repo);
  if (atual.ligado) return atual;
  await parar(repo);
  const chrome = bins.chrome || acharChrome();
  if (!chrome) throw new Error('Chrome não encontrado: rode npx playwright install chromium ou defina AGY_SDLC_CHROME');
  const perfil = pastaPerfil(nome);
  const run = perfil + '.run';
  for (const d of [join(perfil, '..'), perfil, run]) { mkdirSync(d, { recursive: true }); chmodSync(d, 0o700); }
  const display = displayLivre();
  const cdp = await portaCdp(repo);
  // Cookie do X só deste display: outro usuário da máquina não enxerga a tela.
  const auth = join(run, 'Xauthority');
  writeFileSync(auth, '', { mode: 0o600 });
  spawnSync(bins.xauth || 'xauth', ['-f', auth, 'add', `:${display}`, '.', randomBytes(16).toString('hex')], { windowsHide: true });
  const sock = sockVnc(nome);
  rmSync(sock, { force: true });
  const env = envDaTela(process.env, display, auth);
  const sub = (cmd, args) => { const p = spawn(cmd, args, { env, detached: true, stdio: 'ignore', windowsHide: true }); p.unref(); return p.pid; };
  const pids = {};
  pids.xvfb = sub(bins.xvfb || 'Xvfb', argsXvfb(display, auth));
  const t0 = Date.now();
  while (!existsSync(`/tmp/.X11-unix/X${display}`) && Date.now() - t0 < 5000 && !bins.semEspera) await new Promise((ok) => setTimeout(ok, 100));
  pids.openbox = sub(bins.openbox || 'openbox', []);
  // Fuso e idioma só no Chrome: relógio de Brasília e páginas em português por padrão.
  const envChrome = { ...env, TZ: fuso, LANGUAGE: idioma.replace('-', '_') };
  { const p = spawn(chrome, argsChrome({ perfil, cdp, sandbox, idioma }), { env: envChrome, detached: true, stdio: 'ignore', windowsHide: true }); p.unref(); pids.chrome = p.pid; }
  pids.vnc = sub(bins.x11vnc || 'x11vnc', argsVnc(display, sock));
  gravarJson(arqEstado(repo), { nome, display, cdp, vnc: sock, sandbox, pids, desde: new Date().toISOString() });
  const limite = Date.now() + esperarMs;
  for (;;) {
    const e = await estado(repo);
    if (e.ligado) return e;
    if (Date.now() > limite) {
      const morto = Object.entries(e.procs || {}).filter(([, v]) => !v).map(([k]) => k);
      await parar(repo);
      throw new Error(`o navegador não subiu${morto.length ? ` (${morto.join(', ')} caiu)` : ' (CDP não respondeu)'}${morto.includes('chrome') && sandbox ? '; no Ubuntu 23.10+ o AppArmor pode bloquear o sandbox do Chrome (veja o doctor)' : ''}`);
    }
    await new Promise((ok) => setTimeout(ok, 300));
  }
}

/** Para todos os processos do navegador do projeto. O perfil (contas logadas) fica. */
export async function parar(repo) {
  const r = lerJson(arqEstado(repo), null);
  if (!r) return { parado: false };
  for (const k of ['vnc', 'chrome', 'openbox', 'xvfb']) matarGrupo(r.pids?.[k]);
  rmSync(arqEstado(repo), { force: true });
  return { parado: true };
}

/** Configuração do Playwright MCP do orquestrador ligada ao CDP do navegador do projeto. */
export function mcpConfig(cdpUrl, { versao = 'latest' } = {}) {
  return { mcpServers: { navegador: { command: 'npx', args: ['-y', `@playwright/mcp@${versao}`, '--cdp-endpoint', cdpUrl] } } };
}

// ---------- Pedido de controle: o orquestrador chama o dono (senha, 2FA, captcha) e espera o Devolver ----------
export const arqPedido = (repo) => join(repo, '.agy-sdlc', 'navegador-pedido.json');
export const lerPedido = (repo) => lerJson(arqPedido(repo), null);

/** Grava o pedido (um por vez; um novo substitui o anterior). O Estúdio avisa e abre o Navegador em Assumir. */
export function pedirControle(repo, motivo) {
  const texto = String(motivo || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!texto) throw new Error('diga o motivo: navegador --pedir "<o que o dono precisa fazer>"');
  const pedido = { id: randomBytes(6).toString('hex'), motivo: texto, desde: new Date().toISOString() };
  gravarJson(arqPedido(repo), pedido);
  return pedido;
}

/** O dono devolveu o controle (ou cancelou). Com id, só apaga se ainda for aquele pedido. */
export function atenderPedido(repo, id) {
  const p = lerPedido(repo);
  if (!p || (id && p.id !== id)) return { atendido: false };
  rmSync(arqPedido(repo), { force: true });
  return { atendido: true, id: p.id };
}

/** Espera o Devolver até `ms`. Sem resposta, o pedido continua de pé (o orquestrador chama --aguardar de novo). */
export async function esperarDevolucao(repo, id, { ms = 540000, intervaloMs = 1000 } = {}) {
  const limite = Date.now() + ms;
  for (;;) {
    const p = lerPedido(repo);
    if (!p || p.id !== id) return { devolvido: true };
    if (Date.now() >= limite) return { devolvido: false, pendente: true, motivo: p.motivo };
    await new Promise((ok) => setTimeout(ok, intervaloMs));
  }
}

// ---------- Histórico das ações do orquestrador no navegador (lido da conversa do Claude Code) ----------
const PREFIXO_MCP = 'mcp__navegador__';
/** URL sem query nem fragmento: link de login e reset costuma levar token ali. */
const semSegredoUrl = (u) => { try { const x = new URL(String(u)); return `${x.origin}${x.pathname}`; } catch { return String(u).split(/[?#]/)[0]; } };
const curto = (s, n = 80) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Alvo legível de uma ação, sem segredo: texto digitado, valores de formulário e scripts nunca aparecem. */
export function alvoDaAcao(acao, i = {}) {
  if (i.url) return semSegredoUrl(i.url);
  if (/type|fill|press_sequentially/.test(acao)) {
    const campos = Array.isArray(i.fields) ? i.fields.map((f) => f?.name || f?.element).filter(Boolean).join(', ') : '';
    return curto(`${i.element || campos || ''} (texto oculto)`);
  }
  if (/evaluate|run_code/.test(acao)) return '(script)';
  if (i.key) return curto(i.key);
  if (i.element) return curto(i.element);
  if (Array.isArray(i.values)) return '(opção)';
  if (i.text) return curto(i.text, 60);
  if (i.action) return curto(i.action);
  return '';
}

/**
 * Lê as linhas JSONL da conversa e devolve as ações no navegador (mais nova primeiro) e se o agente está agindo:
 * uma ferramenta do navegador sem resposta ainda, ou a última há menos de `janelaMs`.
 */
export function acoesNavegadorDe(texto, { agora = Date.now(), limite = 30, janelaMs = 8000 } = {}) {
  const acoes = []; const respondidas = new Set();
  for (const l of String(texto || '').split('\n')) {
    if (!l.includes('tool_')) continue;
    let e; try { e = JSON.parse(l); } catch { continue; }
    const partes = Array.isArray(e.message?.content) ? e.message.content : [];
    for (const p of partes) {
      if (p.type === 'tool_result' && p.tool_use_id) respondidas.add(p.tool_use_id);
      if (p.type === 'tool_use' && String(p.name || '').startsWith(PREFIXO_MCP)) {
        const acao = p.name.slice(PREFIXO_MCP.length).replace(/^browser_/, '');
        acoes.push({ id: p.id, t: e.timestamp || null, acao, alvo: alvoDaAcao(acao, p.input || {}) });
      }
    }
  }
  const ultima = acoes.at(-1);
  const idade = ultima?.t ? agora - Date.parse(ultima.t) : Infinity;
  // Sem resposta conta por até 5 min: uma ferramenta interrompida (Esc) nunca recebe resultado.
  const agindo = !!ultima && (idade < janelaMs || (!respondidas.has(ultima.id) && idade < 300000));
  return { agindo, acoes: acoes.slice(-limite).reverse().map(({ id, ...a }) => a) };
}
