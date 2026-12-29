// Confere (e com --fix, instala) o que o agy-sdlc precisa na máquina.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { agyBin, argsNavegador } from './acp.mjs';
import { conferirVersaoDoSmoke } from './orquestrador-agy.mjs';
import { gravarJson, lerJson } from './util.mjs';
import { lerTeam } from './pipeline.mjs';
import { INFO_MOTORES, MOTORES, MOTORES_ADAPTADOR, PAPEIS, execucaoDe, modeloDe, motorDe, motorReserva, opencodeBin } from './motores.mjs';
import { binDoHarness } from './harness-tui.mjs';
import { avisosDeQualidade } from './aceite.mjs';

/** Flags que a TUI do hub usa em cada CLI (E4/E6): sem elas a sessão não fica presa à política do hub. */
const FLAGS_TUI = { claude: ['--setting-sources', 'dontAsk', '--effort', '--settings'], codex: ['--dangerously-bypass-hook-trust', '--sandbox', '--ask-for-approval'] };
import { ADAPTADORES, authDoCodex, codexHomeDoTime, pacoteInstalado, pastaAdaptadores, prepararCodexHome, versaoInstalada } from './adaptadores.mjs';
import { raizRepo } from './git.mjs';
import { conferirSkills } from './skills.mjs';
import { areasIgnoradasDaVisao, avisoAreasIgnoradas } from './freios.mjs';
import { lerVisao } from './visao.mjs';
import { conferirReason } from './reason-network.mjs';
import { NOME_HARNESS, avaliarOrquestrador, orquestradorDoTeam } from './capacidades.mjs';
import { caminhoNativoCodex, instrucaoAppArmorCodex, sondarSandboxCodex } from './sandbox-codex.mjs';
import { lerSmoke, versaoDoHarness } from './smoke-registro.mjs';
import { conferirPersonasInstaladas, personasQueFaltam } from './persona-yaml.mjs';

const raizOuPasta = (p) => { try { return raizRepo(p); } catch { return p; } };

const AQUI = dirname(fileURLToPath(import.meta.url));
export const AGY_PLUGIN_ORIGEM = join(AQUI, '..', '..', 'agy-plugin');
export const AGY_PLUGIN_DESTINO = join(homedir(), '.gemini', 'config', 'plugins', 'agy-sdlc');

const roda = (cmd, args, timeout = 60000) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout, shell: process.platform === 'win32', windowsHide: true });
  return { ok: r.status === 0, saida: `${r.stdout || ''}${r.stderr || ''}`.trim() };
};

/**
 * N1: quem constrói (dev) e quem julga (arquiteto, qualidade e o reviewer que o dono fixou) no mesmo motor e modelo. Só informa
 * (item não obrigatório, sem ação): o dono decide se isso lhe serve; o doctor não recomenda trocar nem unificar.
 */
export function avisosDeModelo(team) {
  const dev = modeloDe(team, 'dev');
  const reviewerFixo = ['arquiteto', 'qualidade', 'reviewer'].filter((p) => p !== 'reviewer' || MOTORES.includes(team?.motores?.reviewer));
  return reviewerFixo.filter((p) => { const m = modeloDe(team, p); return m.motor === dev.motor && m.modelo === dev.modelo; }).map((p) => ({
    nome: `${p}: mesmo modelo do dev`, ok: false, obrigatorio: false,
    detalhe: `${p} e dev usam ${dev.motor} (${dev.modelo}). Informativo: não bloqueia.`,
    acao: null,
  }));
}

/**
 * A5: o harness do orquestrador (team.json → orquestrador) tem o que o papel exige? Claude e Codex servem pela ponte; o agy só
 * pelo MCP sem shell (E6-7); o OpenCode não. A reserva é conferida com a mesma régua e precisa ser outro harness (a cota é por conta).
 */
export function avisosDeOrquestrador(team) {
  const o = orquestradorDoTeam(team);
  const itens = [];
  const a = avaliarOrquestrador(o.harness);
  if (!a.serve || a.via !== 'ponte') {
    itens.push({ nome: `orquestrador: harness ${o.harness}`, ok: false, obrigatorio: !a.serve, detalhe: a.motivo, acao: a.serve ? null : 'team.json → orquestrador.motor: claude, codex, agy ou opencode (painel Time)' });
  }
  if (o.reserva) {
    const r = avaliarOrquestrador(o.reserva.harness);
    if (!r.serve) itens.push({ nome: `orquestrador: reserva ${o.reserva.harness}`, ok: false, obrigatorio: false, detalhe: `a reserva não serve: ${r.motivo}`, acao: 'team.json → orquestrador.reserva.motor: claude, codex, agy ou opencode' });
    else if (o.reserva.harness === o.harness) itens.push({ nome: `orquestrador: reserva ${o.reserva.harness} igual ao principal`, ok: false, obrigatorio: false, detalhe: `a cota do ${NOME_HARNESS[o.harness]} acaba junto nos dois: a reserva só ajuda em outro harness`, acao: 'team.json → orquestrador.reserva.motor: outro harness (claude, codex ou agy)' });
  }
  return itens;
}

/**
 * A6: o smoke de segurança real (scripts/smoke-orquestrador.mjs) passou por último com que versão? Avisa se nunca rodou ou se a
 * versão instalada mudou. Só vale para Claude e Codex (os que seguram a política pela ponte). `versaoDe` e `registro` entram nos testes.
 */
export function avisosDeSmoke(team, { versaoDe = versaoDoHarness, registro = lerSmoke() } = {}) {
  const o = orquestradorDoTeam(team);
  const harnesses = [...new Set([o.harness, o.reserva?.harness].filter((h) => h && avaliarOrquestrador(h).via === 'ponte'))];
  const itens = [];
  for (const h of harnesses) {
    const reg = registro[h];
    if (!reg?.ok && !(h === o.reserva?.harness || (h === o.harness && o.explicito))) continue; // padrão sem registro: o doctor não chama o CLI à toa
    const atual = versaoDe(h);
    const nome = `smoke do orquestrador (${NOME_HARNESS[h]})`;
    const acao = `node scripts/smoke-orquestrador.mjs --harness ${h} (gasta cota; roda à mão)`;
    if (!reg?.ok) itens.push({ nome, ok: false, obrigatorio: false, detalhe: `nunca passou nesta máquina (versão instalada: ${atual || 'desconhecida'})`, acao });
    else if (atual && atual !== reg.versao) itens.push({ nome, ok: false, obrigatorio: false, detalhe: `a versão instalada mudou: o smoke passou em ${reg.versao} (${reg.quando}) e agora é ${atual}`, acao });
    else itens.push({ nome, ok: true, obrigatorio: false, detalhe: `passou em ${reg.versao} (${reg.quando})`, acao: null });
  }
  return itens;
}

/**
 * O auth.json do time é link simbólico para o do usuário (ou cópia de reserva)? Quando é cópia, a renovação de um derruba o
 * outro; o item (não obrigatório) diz o que fazer em cada sistema. Exportada para teste sem rodar o doctor inteiro.
 */
export function avisoLoginCompartilhado({ arquivo = join(codexHomeDoTime(), 'auth.json'), plataforma = process.platform } = {}) {
  const nome = 'login do Codex compartilhado';
  let link = false; let existe = false;
  try { const st = lstatSync(arquivo); existe = true; link = st.isSymbolicLink(); } catch { /* sem auth do time */ }
  if (link) return { nome, ok: true, obrigatorio: false, detalhe: 'o auth.json do time é link simbólico para o do usuário: a renovação de um vale para os três', acao: null };
  const como = plataforma === 'win32'
    ? 'ligue o Modo de Desenvolvedor do Windows para permitir o link, rode `codex login` e depois o doctor'
    : 'rode `codex login` e depois o doctor';
  return {
    nome, ok: false, obrigatorio: false,
    detalhe: existe
      ? `o auth.json do time é uma cópia do ~/.codex: quando o Codex renova um, o outro deixa de valer e derruba o login; ${como}`
      : `sem auth.json do time: ${como}`,
    acao: como,
  };
}

/** O agy guarda o liga/desliga dos plugins em ~/.gemini/config/config.json → plugins.<nome>.enabled. Sem a chave, vale ligado. */
export const pluginAgyDesligado = (cfg) => cfg?.plugins?.['agy-sdlc']?.enabled === false;

export function doctor({ fix = false, repo = process.cwd() } = {}) {
  const itens = [];
  const add = (nome, ok, detalhe, obrigatorio = true, acao = null) => itens.push({ nome, ok, detalhe, obrigatorio, acao });

  const [agy] = agyBin();
  const temAgy = existsSync(agy) || process.env.AGY_SDLC_AGY_BIN;
  add('agy (Antigravity CLI)', !!temAgy, temAgy ? agy : `não encontrado em ${agy}`, true,
    temAgy ? null : 'instale: curl -fsSL https://antigravity.google/cli/install.cmd -o install.cmd, leia o arquivo e rode (Windows); depois `agy` uma vez para logar');
  if (temAgy && !process.env.AGY_SDLC_AGY_BIN) {
    const v = spawnSync(agy, ['--version'], { encoding: 'utf8', timeout: 30000, windowsHide: true });
    add('agy versão', v.status === 0, (v.stdout || '').trim() || 'sem resposta');
    // E6-7: a trava do orquestrador no Antigravity é a lista de ferramentas do agy; versão nova pede o smoke de novo.
    if (v.status === 0) {
      const conf = conferirVersaoDoSmoke(/\d+\.\d+\.\d+(?:[-.\w]*)?/.exec(v.stdout || '')?.[0] || '');
      add('agy como orquestrador (versão do smoke)', conf.ok, conf.detalhe, false, conf.ok ? null : 'node scripts/smoke-orquestrador-agy.mjs (um prompt real, consome cota)');
    }
  }

  const nodeMaj = Number(process.versions.node.split('.')[0]);
  add('node >= 20', nodeMaj >= 20, process.versions.node);
  add('npx', roda('npx', ['--version']).ok, 'necessário para o MCP playwright do tester');
  add('git', roda('git', ['--version']).ok, 'worktrees e commits do hub');

  let ad = roda('agent-desktop', ['version']);
  if (!ad.ok && fix) { roda('npm', ['install', '-g', 'agent-desktop'], 300000); ad = roda('agent-desktop', ['version']); }
  add('agent-desktop (computer use)', ad.ok, ad.ok ? ad.saida.slice(0, 120) : 'ausente', false, ad.ok ? null : 'npm install -g agent-desktop (ou doctor --fix)');
  // Navegador do projeto (só Linux sem tela, ex.: VPS): Xvfb + openbox + x11vnc + xauth. Instalar é como root.
  if (process.platform === 'linux') {
    const faltam = ['Xvfb', 'openbox', 'x11vnc', 'xauth'].filter((b) => !roda('which', [b]).ok);
    add('navegador do projeto (Xvfb, openbox, x11vnc, xauth)', !faltam.length, faltam.length ? `faltam: ${faltam.join(', ')}` : 'ok', false,
      faltam.length ? 'sudo apt-get install -y xvfb openbox x11vnc xauth (e o Google Chrome oficial: docs/instalacao-vps.md, seção 1b)' : null);
    const oficial = ['/usr/bin/google-chrome-stable', '/opt/google/chrome/chrome', '/usr/bin/google-chrome'].some((c) => existsSync(c));
    add('Google Chrome oficial (navegador do projeto)', oficial, oficial ? 'instalado' : 'ausente: usa o Chromium do Playwright ("Chrome for Testing")', false,
      oficial ? null : 'instale o pacote google-chrome-stable: docs/instalacao-vps.md, seção 1b');
  }

  const estudio = join(AQUI, '..', '..', 'estudio');
  const temEstudio = () => ['@lydell/node-pty', 'ws', 'three'].every((d) => existsSync(join(estudio, 'node_modules', ...d.split('/'))));
  if (!temEstudio() && fix) spawnSync('npm', ['install', '--no-audit', '--no-fund'], { cwd: estudio, encoding: 'utf8', timeout: 300000, shell: process.platform === 'win32', windowsHide: true });
  add('Estúdio (node-pty, ws, xterm, three)', temEstudio(), temEstudio() ? 'dependências instaladas' : 'ausentes', false, temEstudio() ? null : `npm install em ${estudio} (ou doctor --fix)`);

  // Modo tui do Estúdio: o tester usa o MCP playwright registrado no próprio agy.
  if (temAgy && !process.env.AGY_SDLC_AGY_BIN) {
    let lista = spawnSync(agy, ['mcp', 'list'], { encoding: 'utf8', timeout: 30000, windowsHide: true }).stdout || '';
    // --caps devtools: vídeo e trace do e2e (browser_start_video / browser_start_tracing). Versão fixada é mantida.
    const linhaPw = () => (lista.match(/^\s*playwright\s.*$/m) || [''])[0];
    const versaoPw = () => (linhaPw().match(/@playwright\/mcp@([\w.-]+)/) || [])[1] || 'latest';
    // Sem Google Chrome (VPS), o registro leva --browser chromium; sem isso o tester falha na primeira ação.
    const nav = argsNavegador();
    const navOk = () => !nav.length || /--browser[ =]chromium/.test(linhaPw());
    const pwOk = () => !!linhaPw() && /--caps[ =]\S*devtools/.test(linhaPw()) && navOk();
    if (!pwOk() && fix) {
      spawnSync(agy, ['mcp', 'add', 'playwright', 'npx', '-y', `@playwright/mcp@${versaoPw()}`, '--isolated', '--caps', 'devtools', ...nav], { encoding: 'utf8', timeout: 60000, windowsHide: true });
      lista = spawnSync(agy, ['mcp', 'list'], { encoding: 'utf8', timeout: 30000, windowsHide: true }).stdout || '';
    }
    const okPw = pwOk();
    const detPw = okPw ? `registrado, com vídeo e trace${nav.length ? ', no Chromium' : ''}` : !linhaPw() ? 'ausente' : !navOk() ? 'sem Google Chrome e registrado sem --browser chromium' : 'registrado sem --caps devtools (sem vídeo/trace)';
    add('MCP playwright no agy (tester no modo tui)', okPw, detPw, false, ['agy mcp add playwright npx -y @playwright/mcp@latest --isolated --caps devtools', ...nav, '(ou doctor --fix)'].join(' '));
  }

  // Sem Google Chrome, o tester usa o Chromium do Playwright: precisa estar baixado.
  if (argsNavegador().length) {
    const cache = process.env.PLAYWRIGHT_BROWSERS_PATH || (process.platform === 'win32' ? join(process.env.LOCALAPPDATA || '', 'ms-playwright') : process.platform === 'darwin' ? join(homedir(), 'Library', 'Caches', 'ms-playwright') : join(homedir(), '.cache', 'ms-playwright'));
    const temChromium = () => existsSync(cache) && readdirSync(cache).some((d) => /^chromium-\d+$/.test(d));
    if (!temChromium() && fix) roda('npx', ['-y', 'playwright', 'install', 'chromium'], 600000);
    add('Chromium do Playwright (máquina sem Google Chrome)', temChromium(), temChromium() ? 'baixado' : 'ausente', false, temChromium() ? null : 'npx playwright install chromium (ou doctor --fix)');
  }

  // Claude Code sem linha de coautor nos commits do orquestrador (padrão do Claude Code é incluir).
  {
    const arq = join(homedir(), '.claude', 'settings.json');
    const semAtrib = () => lerJson(arq, {})?.attribution?.commit === '';
    if (!semAtrib() && fix) { const s = lerJson(arq, {}) || {}; s.attribution = { ...(s.attribution || {}), commit: '', pr: '' }; mkdirSync(dirname(arq), { recursive: true }); gravarJson(arq, s); }
    add('Claude Code sem coautor nos commits', semAtrib(), semAtrib() ? 'attribution desligada' : 'o Claude Code acrescenta Co-Authored-By em todo commit', false, semAtrib() ? null : 'attribution.commit = "" em ~/.claude/settings.json (ou doctor --fix)');
  }

  const vOrigem = lerJson(join(AGY_PLUGIN_ORIGEM, 'plugin.json'), {}).version;
  let vDestino = lerJson(join(AGY_PLUGIN_DESTINO, 'plugin.json'), {}).version;
  // Mesma versão não basta: cópia velha ou com YAML inválido (o agy responde "unknown agent") também re-sincroniza.
  const personasAgy = () => conferirPersonasInstaladas({ origem: AGY_PLUGIN_ORIGEM, destino: AGY_PLUGIN_DESTINO });
  if ((vDestino !== vOrigem || !existsSync(join(AGY_PLUGIN_DESTINO, 'statusline.mjs')) || !personasAgy().ok) && fix) {
    // `agy plugin install` falha no Windows (rename: Acesso negado); copiar a pasta funciona.
    mkdirSync(dirname(AGY_PLUGIN_DESTINO), { recursive: true });
    rmSync(AGY_PLUGIN_DESTINO, { recursive: true, force: true });
    cpSync(AGY_PLUGIN_ORIGEM, AGY_PLUGIN_DESTINO, { recursive: true });
    vDestino = lerJson(join(AGY_PLUGIN_DESTINO, 'plugin.json'), {}).version;
  }
  add('plugin agy-sdlc no agy (personas)', vDestino === vOrigem, `instalado: ${vDestino || 'nenhum'} · esperado: ${vOrigem}`, true, vDestino === vOrigem ? null : 'doctor --fix');
  const pAgy = personasAgy();
  add('personas do agy: YAML válido e igual ao plugin', pAgy.ok, pAgy.ok ? 'ok' : pAgy.problemas.join(' · '), true, pAgy.ok ? null : 're-sincronize a cópia: doctor --fix (o agy descarta persona com YAML inválido: "unknown agent")');
  // Instalado mas desligado (`agy plugin disable`): o agy responde "unknown agent", abre o agente padrão e o time roda sem persona.
  {
    const cfgPlugins = join(homedir(), '.gemini', 'config', 'config.json');
    const desligado = () => pluginAgyDesligado(lerJson(cfgPlugins, {}));
    if (desligado() && fix) { const c = lerJson(cfgPlugins, {}) || {}; c.plugins = { ...(c.plugins || {}), 'agy-sdlc': { ...(c.plugins?.['agy-sdlc'] || {}), enabled: true } }; gravarJson(cfgPlugins, c); }
    add('plugin agy-sdlc ligado no agy', !desligado(), desligado() ? 'desligado: o agy responde "unknown agent" e o time abre sem persona' : 'ligado', true, desligado() ? 'agy plugin enable agy-sdlc (ou doctor --fix)' : null);
  }

  // Arquivo certo no disco não basta: com o plugin desligado o agy não vê as personas e nenhum agente abre. Pergunta ao próprio agy.
  if (temAgy && !process.env.AGY_SDLC_AGY_BIN) {
    const veAgy = () => { const r = spawnSync(agy, ['agents'], { encoding: 'utf8', timeout: 30000, windowsHide: true }); return r.status === 0 ? personasQueFaltam(r.stdout) : null; };
    let faltam = veAgy();
    if (faltam?.length && fix) { spawnSync(agy, ['plugin', 'enable', 'agy-sdlc'], { encoding: 'utf8', timeout: 30000, windowsHide: true }); faltam = veAgy(); }
    // Versão do agy sem o comando "agents": não dá para conferir, e isso não reprova.
    if (faltam) add('personas visíveis no agy', !faltam.length, faltam.length ? `o agy não enxerga: ${faltam.join(', ')}` : 'todas', true, faltam.length ? 'agy plugin enable agy-sdlc (ou doctor --fix)' : null);
  }

  // Status line das sessões do agy (contexto, modelo · esforço, cota, modo). O agy roda o comando sem shell,
  // então o caminho vai sem aspas e não pode ter espaço. Nunca troca uma status line que o usuário já tenha.
  const cfgAgy = join(homedir(), '.gemini', 'antigravity-cli', 'settings.json');
  const script = join(AGY_PLUGIN_DESTINO, 'statusline.mjs').replace(/\\/g, '/');
  const cmdStatus = `node ${script}`;
  const cfg = lerJson(cfgAgy, {});
  const nossa = (c) => /agy-sdlc[\\/]statusline\.mjs/.test(c?.command || '');
  let temStatus = cfg.statusLine?.command === cmdStatus;
  if (!temStatus && fix && !/\s/.test(script) && existsSync(script) && (!cfg.statusLine || nossa(cfg.statusLine))) {
    cfg.statusLine = { type: 'command', command: cmdStatus };
    gravarJson(cfgAgy, cfg);
    temStatus = true;
  }
  add('status line nas sessões do agy', temStatus, temStatus ? 'contexto · modelo · esforço · cota · modo' : (cfg.statusLine && !nossa(cfg.statusLine) ? 'você já tem uma status line própria no agy (mantida)' : /\s/.test(script) ? `caminho com espaço (${script}): configure à mão` : 'ausente'), false, temStatus ? null : 'doctor --fix');

  // OpenCode: obrigatório só quando o team.json do projeto põe algum papel nele.
  const team = lerTeam(raizOuPasta(repo));

  // Áreas protegidas da visão que não viraram caminho: a trava não vale para elas e o dono precisa saber.
  {
    const ign = areasIgnoradasDaVisao(lerVisao(raizOuPasta(repo)));
    if (ign.length) add('Áreas protegidas da visão sem efeito', false, avisoAreasIgnoradas(ign), false, 'escreva cada item como caminho ou glob entre crases (ex.: `src/storage/**`); regra que não é caminho vai na seção Arquitetura');
  }
  // Papel no OpenCode ou OpenCode como motor reserva: aí ele é obrigatório.
  const ehReserva = motorReserva(team) === 'opencode';
  const usaOpencode = ehReserva || PAPEIS.some((p) => motorDe(team, p) === 'opencode');
  const [oc, ...ocPre] = opencodeBin();
  const versaoOc = (env = process.env) => spawnSync(oc, [...ocPre, '--version'], { encoding: 'utf8', timeout: 30000, windowsHide: true, env, shell: oc === 'opencode' && process.platform === 'win32' });
  let ocV = versaoOc();
  // Existe e não respondeu. O OpenCode abre o log na pasta de dados antes de tudo: na sandbox do Codex, que não grava ali, até o --version falha.
  const falhouOc = ocV.status !== 0 && ocV.error?.code !== 'ENOENT' && process.platform !== 'win32' ? ocV : null;
  let semDados = false;
  if (falhouOc) {
    const outra = mkdtempSync(join(tmpdir(), 'agy-doctor-oc-'));
    try { const r = versaoOc({ ...process.env, XDG_DATA_HOME: outra }); if (r.status === 0) { ocV = r; semDados = true; } } finally { try { rmSync(outra, { recursive: true, force: true }); } catch { /* pasta temporária */ } }
  }
  const temOc = ocV.status === 0;
  const erroOc = falhouOc && `instalado, mas \`opencode --version\` falhou (${falhouOc.status === null ? falhouOc.error?.code || 'interrompido' : `código ${falhouOc.status}`}): ${`${falhouOc.stderr || ''}${falhouOc.stdout || ''}`.trim().split('\n')[0].slice(0, 200) || 'sem saída'}`;
  add('OpenCode (motor opcional)', temOc, temOc ? `versão ${(ocV.stdout || '').trim()}${semDados ? '; este terminal não grava na pasta de dados do OpenCode (é assim na sandbox do Codex; o Estúdio abre os agentes fora dela)' : ''}` : erroOc || 'não encontrado', usaOpencode,
    temOc ? null : erroOc ? 'rode `opencode --version` no seu terminal e corrija o que ele disser' : 'npm install -g opencode-ai; depois `opencode providers login`');
  if (semDados && usaOpencode) add('modelos do OpenCode disponíveis', false, 'não conferido: este terminal não abre o OpenCode do usuário', false, 'rode o doctor no seu terminal, fora da sandbox');
  if (temOc && !semDados && usaOpencode && !process.env.AGY_SDLC_OPENCODE_BIN) {
    // Os modelos que os papéis usam precisam aparecer em `opencode models` (provedor logado).
    const lista = spawnSync(oc, [...ocPre, 'models'], { encoding: 'utf8', timeout: 60000, windowsHide: true }).stdout || '';
    const faltam = [...new Set(PAPEIS.filter((p) => ehReserva || motorDe(team, p) === 'opencode').map((p) => modeloDe({ ...team, motores: { ...(team.motores || {}), [p]: 'opencode' } }, p).modelo))].filter((m) => !lista.split(/\r?\n/).some((l) => l.trim() === m));
    add('modelos do OpenCode disponíveis', !faltam.length, faltam.length ? `não aparecem em \`opencode models\`: ${faltam.join(', ')}` : 'ok', true, faltam.length ? 'opencode providers login (ou escolha outro modelo no painel Time)' : null);
  }

  // Claude Code e Codex (E2): adaptador ACP na versão fixada, login do CLI e CODEX_HOME do time. Obrigatórios só quando o
  // team.json põe algum papel (ou a reserva) no motor; --fix instala o adaptador na pasta do time (não toca o npm global).
  for (const motor of MOTORES_ADAPTADOR) {
    const a = ADAPTADORES[motor];
    const nome = INFO_MOTORES[motor].nome;
    const usa = motorReserva(team) === motor || PAPEIS.some((p) => motorDe(team, p) === motor);
    // E4/E6: em TUI o CLI precisa das flags que prendem a sessão à política do hub. O adaptador ACP só é obrigatório
    // quando o motor pode cair no ACP (execucao auto sem o Estúdio, ou acp).
    const ex = execucaoDe(team, motor);
    const binTeste = !!process.env[motor === 'claude' ? 'AGY_SDLC_CLAUDE_BIN' : 'AGY_SDLC_CODEX_BIN'];
    if (usa && ex !== 'acp') {
      const [bin, ...pre] = binDoHarness(motor);
      const h = spawnSync(bin, [...pre, '--help'], { encoding: 'utf8', timeout: 30000, windowsHide: true });
      const ajuda = `${h.stdout || ''}${h.stderr || ''}`;
      const faltam = FLAGS_TUI[motor].filter((f) => !ajuda.includes(f));
      add(`${nome}: TUI no card (flags do CLI)`, h.status === 0 && !faltam.length, h.status !== 0 ? `não rodou ${bin} --help` : faltam.length ? `faltam no CLI: ${faltam.join(', ')}` : 'ok', true,
        faltam.length || h.status !== 0 ? `atualize o CLI (${motor === 'claude' ? 'claude update' : 'npm install -g @openai/codex'}) ou use execucao.${motor} = "acp" no painel Time` : null);
    }
    const usaAcp = usa && ex !== 'tui';
    if (process.env[a.env]) { add(`${nome} (motor opcional)`, true, `adaptador de teste (${a.env})`, false); continue; }
    let instalado = pacoteInstalado(motor);
    let versao = instalado ? versaoInstalada(motor) : null;
    if ((!instalado || versao !== a.versao) && fix && (usaAcp || instalado)) {
      mkdirSync(pastaAdaptadores(), { recursive: true });
      const r = roda('npm', ['install', '--prefix', pastaAdaptadores(), '--no-audit', '--no-fund', `${a.pacote}@${a.versao}`], 300000);
      if (r.ok) { instalado = pacoteInstalado(motor); versao = instalado ? versaoInstalada(motor) : null; }
    }
    add(`${nome}: adaptador ACP (motor opcional)`, !!instalado && versao === a.versao, instalado ? `${a.pacote} ${versao || '?'} (esperada ${a.versao})` : `${a.pacote} não instalado`, usaAcp, instalado && versao === a.versao ? null : 'doctor --fix');
    if (!usa || binTeste) continue; // CLI de teste: não consulta versão nem login de verdade
    if (motor === 'claude') {
      const c = roda('claude', ['--version'], 30000);
      add('claude (CLI do Claude Code)', c.ok, c.ok ? c.saida.split(/\r?\n/)[0] : 'não encontrado no PATH', true, c.ok ? null : 'instale o Claude Code e rode `claude` uma vez para logar');
      if (c.ok) { const l = roda('claude', ['auth', 'status'], 30000); add('login do Claude Code', l.ok && !/not logged in|"loggedIn":\s*false/i.test(l.saida), l.ok ? 'logado' : 'sem login', true, l.ok ? null : 'rode `claude` e faça o login'); }
    } else {
      const c = roda('codex', ['--version'], 30000);
      add('codex (CLI do Codex)', c.ok, c.ok ? c.saida.split(/\r?\n/)[0] : 'não encontrado no PATH', true, c.ok ? null : 'npm install -g @openai/codex; depois `codex login`');
      if (c.ok) { const l = roda('codex', ['login', 'status'], 30000); add('login do Codex', l.ok, l.ok ? 'logado' : 'sem login', true, l.ok ? null : 'rode `codex login`'); }
      const h = prepararCodexHome();
      add('CODEX_HOME do time (só o auth.json)', h.ok, h.ok ? h.pasta : (h.motivo || 'sem auth.json'), true, h.ok ? null : `rode \`codex login\` (copia ${authDoCodex()})`);
      const login = avisoLoginCompartilhado();
      add(login.nome, login.ok, login.detalhe, login.obrigatorio, login.acao);
      // Linux (W9b): o bubblewrap do Codex precisa do namespace sem privilégio, que o Ubuntu 24.04 bloqueia por padrão. Não é obrigatório: sem
      // sandbox o orquestrador abre em danger-full-access e a trava é a política do hub. Aqui só se informa o que o dono pode fazer.
      if (c.ok && process.platform === 'linux') {
        const sb = sondarSandboxCodex({ semCache: true }); // o doctor confere agora: o dono pode ter aplicado o perfil
        add('Codex: sandbox do sistema (Linux)', sb.ok, sb.ok ? `funciona${sb.via ? ` (${sb.via})` : ''}` : `não funciona: ${sb.motivo}. O orquestrador Codex abre sem sandbox do sistema (a trava é a política do hub)`, false, sb.ok ? null : instrucaoAppArmorCodex(caminhoNativoCodex()));
      }
    }
  }

  // Reason Network (app padrão): daemon e MCP. Com a rede ausente só orienta; o login é do dono.
  itens.push(...conferirReason({ fix, team }));
  itens.push(...conferirSkills({ team }));
  itens.push(...avisosDeModelo(team));
  itens.push(...avisosDeOrquestrador(team));
  itens.push(...avisosDeSmoke(team));
  itens.push(...avisosDeQualidade(team));
  const ok = itens.filter((i) => i.obrigatorio).every((i) => i.ok);
  return { ok, itens };
}
