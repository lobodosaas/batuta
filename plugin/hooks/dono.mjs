// "Só o dono", aplicado pelo código (freios, F7). Os hooks do orquestrador usam estas regras:
// - Edit/Write: .agy-sdlc/pausa.json e parada.json nunca; no team.json, as chaves do dono (protegidos, limites, fuso,
//   autonomia; da F8: batedor, amostragem, resumo_diario) não mudam pela mão do orquestrador. VISION.md e
//   .agy-sdlc/batedor/ também não (o dono edita a visão pelo Estúdio; o batedor é do hub). O resto do team.json continua dele.
// - Bash/PowerShell: o orquestrador não roda os comandos do dono no hub: `retomar` sem slug (tira pausa e parada),
//   `retomar <slug> --dono` (teto de rodadas de revisão), `retomar <slug> --refazer-revisao`, `freios --limites/--protegidos`, `autonomia --modo`, `descartar <slug>` e `entregar ... --confirmado` (em qualquer modo: o dono entrega
//   pelo botão do Estúdio ou pelo terminal dele). Também não mexe em pausa.json, parada.json e ausente.json nem grava no
//   team.json ou na pasta .agy-sdlc pelo shell.
// - Bash/PowerShell: nada de chamar /api/freios/ nem ler estudio-servidor.json ou portal.json (os tokens).
// - Bash/PowerShell: comando que cita a .agy-sdlc fora dos worktrees (ou entra nela) só passa com leitores, navegação
//   e o hub em posição de comando (lista de permitidos), sem envelope (-c, iex, crase, $(...), [Tipo]::...).
// O dono usa o Estúdio (painel Freios) e o portal, por HTTP, ou o próprio terminal: hook só vale dentro da sessão do Claude.
// Não é sandbox: barra o caminho óbvio, e o que escapar (um script que grava o arquivo) fica no registro de eventos.
import { emPartes, neutralizar } from './partes.mjs';
import { leituraAmplaDoHub } from '../hub/lib/pasta-do-hub.mjs';
import { normalizarShell } from '../hub/lib/shell-literal.mjs';
import { donoNoHub, indirecaoNoHub } from './indirecao.mjs';
export const CHAVES_DO_DONO = ['protegidos', 'limites', 'fuso', 'autonomia', 'batedor', 'amostragem', 'resumo_diario', 'e2e.conta', 'e2e.origens', 'enxame', 'orquestrador', 'mcp.orquestrador'];
// Chave com ponto = caminho dentro do team.json (e2e.conta: nomes de variável e o seed, que o hub roda; e2e.origens: endereços de fora que o navegador do tester alcança).
// mcp.orquestrador: os servidores que o próprio orquestrador recebe; se ele pudesse mudar a lista, se daria acesso.
const valorDe = (obj, chave) => chave.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), obj);
// O nome solto basta: `cd .agy-sdlc && rm pausa.json` não cita a pasta no mesmo trecho.
const ARQ_FREIOS = /\b(pausa|parada|ausente)\.json\b/i;
// Registro da origem das mudanças do team.json (D4): pelo nome também, com leitores liberados.
const ARQ_ORIGEM = /team-origem/i;
// Estado do hub na pasta da demanda (pipeline, checklist e teto da revisão, rubrica): pelo shell, só se lê.
// Onde os motores guardam os servidores MCP (mesma lista de mcps.mjs → arquivosDoCadastro), pelo nome no comando.
// Os arquivos e as pastas que os guardam: quem entra na pasta (`cd ~/.codex && cp x config.toml`) não cita o arquivo inteiro.
const ARQ_CADASTRO_MCP = /\.claude\.json\b|\bmcp_config\.json\b|\.config[\\/]+opencode\b|\.codex\b|\.gemini[\\/]+config\b/i;
const MOTOR_COM_MCP = new Set(['claude', 'agy', 'opencode', 'codex', 'gemini']);
const MCP_SO_LEITURA = new Set(['list', 'ls', 'get']);
const MSG_CADASTRO_MCP = 'o cadastro de servidores MCP é do dono (Estúdio → Apps, ou o terminal dele): o orquestrador não cadastra, troca nem tira servidor, pelo CLI do motor, pela rota do Estúdio ou pelo arquivo. Veja com `HUB mcp --listar` e `HUB mcp --saude`; libere para os papéis com `HUB mcp --papeis`.';
const MOTOR_MCP_NO_TEXTO = /(?:^|[\s;&|(){}/\\=])(?:claude(?:-code)?|agy|opencode(?:-ai)?|codex|gemini(?:-cli)?)(?:\.exe|\.cmd)?\s[^;&|\n]*?(?<=\s)mcp\s+(?:-\S+\s+)*(?!(?:list|ls|get)\b)\w/i;
/** `claude|agy|opencode|codex mcp <algo>` que não seja só leitura (list, ls, get). */
function mexeNoCadastroMcp(cmd) {
  const porComando = comandosEmPosicao(cmd).some((c) => {
    if (!MOTOR_COM_MCP.has(c.nome)) return false;
    const i = c.t.findIndex((x, k) => k > 0 && x.toLowerCase() === 'mcp');
    if (i < 0) return false;
    const sub = c.t.slice(i + 1).find((x) => !x.startsWith('-'));
    return Boolean(sub) && !MCP_SO_LEITURA.has(sub.toLowerCase());
  });
  // Atrás de envelope (`timeout 5 sh -c "claude mcp add …"`), com opções no meio (`claude --debug mcp add`) ou pelo
  // pacote (`npx @anthropic-ai/claude-code mcp add`): no mesmo trecho, o nome do motor em posição de palavra, depois
  // `mcp`, depois uma palavra que não é de leitura. Na dúvida, nega.
  return porComando || [cmd, normalizarShell(cmd)].some((s) => MOTOR_MCP_NO_TEXTO.test(s));
}
const ARQ_HUB_SPECS = /\b(pipeline|revisao)\.json\b|\brubrica-revisao\.md\b/i;
// Na pasta .agy-sdlc, nada destrutivo pelo shell (com ou sem glob): o hub e o dono mexem lá.
// Verbos que apagam, movem, copiam ou gravam: os do shell e os do PowerShell 5.1, com os aliases (sc = Set-Content,
// ac = Add-Content, ni = New-Item, rni = Rename-Item, mi = Move-Item, cpi = Copy-Item, rd/ri = Remove-Item,
// clc = Clear-Content, ii = Invoke-Item).
const VERBOS = 'rm|rmdir|rd|del|erase|unlink|mv|move|mi|ren|rename|rni|cp|copy|cpi|xcopy|robocopy|ln|tee|truncate|ri|sc|ac|ni|clc|ii|Remove-Item|Move-Item|Copy-Item|Rename-Item|New-Item|Set-Content|Add-Content|Out-File|Clear-Content|Invoke-Item';
const DESTRUTIVO = new Set(VERBOS.toLowerCase().split('|'));
// Prefixos que só passam o comando adiante: o verbo é o que vem depois deles.
const PREFIXOS = new Set(['sudo', 'nohup', 'time', 'env', 'command', 'exec', 'nice', '&', '.', 'call', 'start']);

/**
 * Trechos do comando (depois de ; & | && || ( ) { } e quebra de linha). O `&` de redirecionamento (`2>&1`, `>&2`, `&>`)
 * não corta: duplicar descritor some, `&>` vira `>`.
 */
const trechos = (comando) => String(comando || '').replace(/\d*>>?\s*&\d+/g, ' ').replace(/&>/g, '>').split(/&&|\|\||[;&|(){}\n]/);

/**
 * Verbos em posição de comando: o começo de cada trecho (depois de ; & | && || ( e quebra de linha), passando por
 * prefixos (sudo, env, VAR=x), por `xargs` e entrando em `cmd /c ...` e `powershell -c "..."`. Palavra no meio de
 * argumento (`grep del`, `src/copy.ts`) não conta.
 */
export function verbosEmComando(comando, fundo = 0) {
  return comandosEmPosicao(comando, fundo).filter((c) => DESTRUTIVO.has(c.nome) || (c.nome === 'sed' && c.t.some((x) => /^-i/.test(x) || /^--in-place/.test(x)))).map((c) => c.nome);
}

/**
 * Todo comando em posição de comando: { nome, t } (nome sem caminho nem .exe, minúsculo; t = as palavras desde ele).
 * Mesmo corte de verbosEmComando: depois de ; & | && || ( ) { } e quebra de linha, passando por prefixos e xargs, e
 * entrando em `cmd /c` e `powershell -c`.
 */
export function comandosEmPosicao(comando, fundo = 0) {
  const out = [];
  for (const trecho of trechos(comando)) {
    let t = palavras(trecho.trim()); let xargs = false;
    for (;;) {
      if (!t.length) break;
      const p = t[0].toLowerCase();
      if (PREFIXOS.has(p) || /^[A-Za-z_]\w*=/.test(t[0])) { t = t.slice(1); continue; }
      if (p === 'xargs') {
        // `-I cat node …`: o valor da opção parece o comando. Com opção fora das sem valor solto, o próprio xargs entra na lista (e não é leitor).
        const opcoes = t.slice(1, 1 + Math.max(0, t.slice(1).findIndex((x) => !x.startsWith('-'))));
        if (opcoes.some((x) => !/^-(0|r|t|[nLPs]\d+)$/.test(x))) out.push({ nome: 'xargs', t });
        xargs = true; t = t.slice(1); while (t.length && t[0].startsWith('-')) t = t.slice(1); continue;
      }
      break;
    }
    if (!t.length && xargs) out.push({ nome: 'xargs', t: ['xargs'], xargs }); // `xargs env`: o programa vem de fora do comando
    if (!t.length) continue;
    const nome = t[0].replace(/^.*[\\/]/, '').replace(/\.(exe|cmd|bat)$/i, '').toLowerCase();
    out.push({ nome, t, xargs });
    if (fundo < 3 && nome === 'cmd') { const i = t.findIndex((x) => /^\/[ck]$/i.test(x)); if (i > 0) out.push(...comandosEmPosicao(t.slice(i + 1).join(' '), fundo + 1)); continue; }
    if (fundo < 3 && ['powershell', 'pwsh'].includes(nome)) { const i = t.findIndex((x) => /^-(c|command)$/i.test(x)); if (i > 0) out.push(...comandosEmPosicao(t.slice(i + 1).join(' '), fundo + 1)); continue; }
  }
  return out;
}

// Na .agy-sdlc fora dos worktrees vale uma lista de permitidos: só leitores, navegação e o próprio hub.
// Sem less e more (abrem shell e editor por dentro). rg só sem --pre/--pre-glob (rodam um programa em cada arquivo).
const LEITORES = new Set('cat type get-content gc ls dir get-childitem gci grep rg findstr select-string sls head tail jq wc cut echo printf pwd stat diff nl egrep fgrep test convertfrom-json true :'.split(' '));
// true e : são inofensivos só como comando simples, sem argumento nem redirecionamento.
const INERTES = new Set(['true', ':']);
// A palavra como o programa a recebe: `--p"re"` e `--p\re` chegam como `--pre`.
const semAspas = (x) => x.replace(/["'\\]/g, '');
// `sed -n '10,14p' arquivo` só mostra linhas. Qualquer outro script do sed pode gravar (w) ou executar (e).
const sedMostra = (c) => c.nome === 'sed' && c.t[1] === '-n' && /^\d+(,(\d+|\$))?p$/.test(c.t[2] || '') && !c.t.slice(3).some((x) => semAspas(x).startsWith('-'));
// `docs/cat` tem nome de leitor e é outro programa: com caminho, só o do sistema.
const doSistema = (c) => /^([^\\/]+|(\/usr)?\/bin\/[^\\/]+|[a-z]:[\\/]windows[\\/](system32[\\/])?[^\\/]+)$/i.test(c.t[0] || '');
// Pelo xargs, as opções vêm de fora do comando: só o leitor em que nenhuma opção grava nem executa.
const semOpcaoPerigosa = new Set(['cat', 'ls', 'head', 'tail', 'wc', 'cut', 'echo', 'grep', 'jq']);
// find só lista, sem as ações que executam, apagam ou gravam.
const findLista = (c) => c.nome === 'find' && !c.t.some((x) => /^-(exec|ok|delete|fprint|fls)/.test(semAspas(x)));
const leitor = (c) => doSistema(c) && (!c.xargs || semOpcaoPerigosa.has(c.nome)) && (sedMostra(c) || findLista(c) || (LEITORES.has(c.nome) && !(INERTES.has(c.nome) && c.t.length > 1) && !(c.nome === 'rg' && c.t.some((x) => /^--(pre(-glob)?|hostname-bin)(=|$)/i.test(semAspas(x))))));
/**
 * git que só lê (diff, log, show, status, grep), sem opção que grava (--output) ou executa (-c, --config-env,
 * --exec-path, --ext-diff, --textconv; no grep, -O/--open-files-in-pager abre um programa). Os que reescrevem
 * (checkout, restore, rm...) os ENVELOPES negam.
 */
const GIT_LE = new Set(['diff', 'log', 'show', 'status', 'grep', 'ls-files', 'check-ignore', 'blame']);
function gitLeitor(c) {
  if (c.nome !== 'git' || c.xargs || !doSistema(c)) return false;
  const t = c.t.map(semAspas);
  if (t.some((x) => /^-c/.test(x) || /^--(conf|exec|out|ext|textc|op)/i.test(x) || /^-[^-]*O/.test(x))) return false;
  for (let i = 1; i < t.length; i++) {
    const x = t[i];
    if (x === '-C' || x === '--git-dir' || x === '--work-tree') { i++; continue; }
    if (x.startsWith('-')) continue;
    return GIT_LE.has(x.toLowerCase());
  }
  return false;
}
const NAVEGA = new Set(['cd', 'pushd', 'popd', 'set-location', 'sl', 'chdir']);
const navega = (c) => NAVEGA.has(String(c.t[0]).toLowerCase()); // `x/cd` é um programa, não o cd do shell
/**
 * O hub: `node <caminho>/agy-hub.mjs <sub>` (o caminho logo depois do node, sem opção do node nem outro script antes)
 * ou `agy-hub <sub>`. O atalho HUB das instruções é o caminho do hub escrito por
 * extenso: `$HUB` não conta (uma variável pode valer `rm`), e atribuir HUB nega sempre (ATRIBUI_HUB).
 */
const ehHub = (c) => (c.nome === 'node' && /(^|[\\/])agy-hub\.mjs$/i.test(c.t[1] || '')) ||/^agy-hub$/i.test(c.t[0] || '');
const ATRIBUI_HUB = /(^|[\s;&|(){}])\$?HUB\s*=|\b(Set-Variable|sv|New-Variable|nv)\s+(-Name\s+)?["']?HUB\b/i;
/** Execução indireta ou gravação disfarçada: no mesmo comando que cita a .agy-sdlc, nega. */
const ENVELOPES = [
  [/\b(bash|sh|zsh|dash|ksh|fish|cmd|powershell|pwsh)(\.exe)?\b[^;&|\n]*\s(-c|-command|-encodedcommand|-e|\/c|\/k)\b/i, 'execução por envelope (-c, /c, -Command)'],
  [/\b(iex|invoke-expression|start-process|saps|invoke-command|icm)\b/i, 'execução indireta (iex, Start-Process)'],
  [/\\["']/, 'barra invertida antes de aspas'], // cada shell fecha a aspa num lugar
  [/`/, 'crase'], [/\$\(/, 'substituição $(...)'], [/\[[\w.]+\]::/, 'chamada .NET [Tipo]::'],
  [/\bfind\b[^;&|\n]*\s-(delete|exec|execdir|ok|okdir|fprint\w*)\b/i, 'find com -delete/-exec'],
  [/\b(perl|sed|ruby)\b[^;&|\n]*\s-[a-z]*i/i, 'edição no lugar (-i)'],
  [/\bgit\b[^;&|\n]*\b(checkout|restore|rm|mv|clean|reset|stash)\b/i, 'git que reescreve arquivos'],
];

/** A parte (partes.mjs) só lê: leitores conhecidos e `cd`, sem gravar, sem envelope. Vale também para os agentes (policy.mjs). */
export function soLe(parte) {
  const limpo = neutralizar(parte)?.replace(/\d*>&\d+(?=[ \t\n;&|]|$)/g, ' ').replace(/(?:\d*|&)>>?\s*\/dev\/null(?=[ \t\n;&|]|$)/g, ' ');
  if (!limpo || /[<>]/.test(limpo) || comVariavel(limpo) || ENVELOPES.some(([re]) => re.test(limpo))) return false;
  const cs = comandosEmPosicao(limpo);
  return cs.length > 0 && cs.every((c) => leitor(c) || gitLeitor(c) || navega(c));
}

/** Segmento com curinga do shell (`*`, `?`, `[..]`, `{a,b}`) como regex do nome inteiro; sem curinga, null. */
function globDoSegmento(seg) {
  if (!/[*?[{]/.test(seg)) return null;
  let re = '';
  for (let i = 0; i < seg.length; i++) {
    const c = seg[i];
    if (c === '*') re += '.*';
    else if (c === '?') re += '.';
    else if (c === '[') { const f = seg.indexOf(']', i + 2); if (f < 0) { re += '\\['; continue; } re += `[${seg.slice(i + 1, f).replace(/^!/, '^').replace(/\\/g, '\\\\')}]`; i = f; }
    else if (c === '{') { const f = seg.indexOf('}', i); if (f < 0) { re += '\\{'; continue; } re += `(?:${seg.slice(i + 1, f).split(',').map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`; i = f; }
    else re += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  try { return new RegExp(`^${re}$`, 'i'); } catch { return null; }
}
/**
 * O texto cita a pasta .agy-sdlc? Pelo nome, com aspas vazias ou barra invertida no meio (`.agy-sd""lc`, `.agy-sd\lc`),
 * ou por curinga num segmento (`.ag?-sdlc`, `.a*`, `.[a]gy-sdlc`, `.agy-sd{l,x}c`, `.*`). Como no shell, o curinga só
 * pega a pasta oculta se o segmento começa por `.`, `[` ou `{` (`*` sozinho, `dist/*`, não).
 */
export function citaAgy(texto) {
  const s = String(texto || '').replace(/""|''/g, '');
  if (/\.agy-sdlc/i.test(s) || /\.agy-sdlc/i.test(s.replace(/\\/g, ''))) return true;
  // Curinga entre aspas o shell não expande (`".*"`, `--exclude=".[^.]*"`): as aspas saem e o curinga de dentro vira
  // caractere comum. O que está fora delas segue valendo (`".ag"?-sdlc` ainda é a pasta).
  const foraDasAspas = s.replace(/"([^"]*)"|'([^']*)'/g, (m, a, b) => (a ?? b).replace(/[*?[\]{}]/g, '#'));
  for (const tok of foraDasAspas.split(/[\s;&|<>()="'`]+/)) {
    for (const v of new Set([tok, tok.replace(/\\(?![\\/])/g, '')])) {
      for (const seg of v.split(/[\\/]+/)) {
        if (!/^[.[{]/.test(seg)) continue;
        const re = globDoSegmento(seg);
        if (re && re.test('.agy-sdlc')) return true;
      }
    }
  }
  return false;
}
const AGY = { test: citaAgy };

/**
 * F8: o texto cita o VISION.md? Pelo nome (também com aspas vazias ou barra invertida no meio) ou por curinga num
 * segmento que casa com ele (`VIS*`, `V?SION.md`, `*.md`, `{VISION,x}.md`), com as mesmas regras de citaAgy.
 */
export function citaVisao(texto) {
  const s = String(texto || '').replace(/""|''/g, '');
  // O nome conta em qualquer lugar do texto (dentro de -c "...", require('...')), na raiz: `./`, `../` e `.\` sim;
  // numa subpasta (`docs/VISION.md`), não.
  const NOME = /(?<![\w.-])(?<![\w-][\\/])vision\.md\b/i;
  if (NOME.test(s) || NOME.test(s.replace(/\\(?![\\/])/g, ''))) return true;
  const foraDasAspas = s.replace(/"([^"]*)"|'([^']*)'/g, (m, a, b) => (a ?? b).replace(/[*?[\]{}]/g, '#'));
  for (const tok of foraDasAspas.split(/[\s;&|<>()="'`]+/)) {
    for (const v of new Set([tok, tok.replace(/\\(?![\\/])/g, '')])) {
      const segs = v.split(/[\\/]+/);
      // Curinga só na raiz do caminho (`VIS*`, `./*.md`, `../V?SION.md`): `dist/*` não chega ao VISION.md da raiz.
      if (segs.slice(0, -1).some((x) => x && x !== '.' && x !== '..')) continue;
      const re = globDoSegmento(segs[segs.length - 1]);
      if (re && re.test('VISION.md')) return true;
    }
  }
  return false;
}

/** Sobe pasta: `..` seguido de separador, aspas, espaço, ; & | ) ou fim (`main...HEAD` não conta). */
const SOBE = /\.\.([\\/"'\s;&|)]|$)/;

/** Caminho relativo normalizado com / (`.` some, `..` volta; acima da raiz fica `..`). */
function normalizar(p) {
  const out = [];
  for (const parte of String(p).split(/[\\/]+/)) {
    if (!parte || parte === '.') continue;
    if (parte === '..' && out.length && out[out.length - 1] !== '..') out.pop(); else out.push(parte);
  }
  return out.join('/');
}

/**
 * Segue os `cd` do comando a partir do cwd do hook (relativo à raiz do projeto) e resolve todo caminho com `..`.
 * true: o comando trabalha na .agy-sdlc fora dos worktrees (o cwd está lá, um cd leva lá, ou um `..` aponta para lá).
 * 'talvez': há `..` depois de um cd que não dá para seguir (variável, ~, caminho absoluto fora do projeto).
 */
export function tocaPorCaminho(comando, cwdRel = '', pastasWt = []) {
  const wts = ['.agy-sdlc/wt', ...pastasWt.filter((p) => typeof p === 'string' && p && !/^([a-z]:)?[\\/]/i.test(p)).map(normalizar)].map((w) => w.toLowerCase());
  const ehWt = (r) => wts.some((w) => r === w || r.startsWith(`${w}/`));
  const naAgy = (r) => { const x = r.toLowerCase(); return /^\.agy-sdlc(\/|$)/.test(x) && !ehWt(x); };
  const resolver = (base, p) => {
    if (/[$%~`]/.test(p)) return null;
    if (/^([a-z]:)?[\\/]/i.test(p)) { const i = p.toLowerCase().search(/[\\/]\.agy-sdlc([\\/]|$)/); return i < 0 ? null : normalizar(p.slice(i + 1)); }
    return base === null ? null : normalizar(`${base}/${p}`);
  };
  let dir = normalizar(cwdRel || '');
  if (naAgy(dir)) return true;
  let talvez = false;
  for (const trecho of trechos(comando)) {
    let t = palavras(trecho.trim());
    while (t.length && (PREFIXOS.has(t[0].toLowerCase()) || /^[A-Za-z_]\w*=/.test(t[0]))) t = t.slice(1);
    if (!t.length) continue;
    if (NAVEGA.has(t[0].toLowerCase())) {
      const alvo = t.slice(1).find((x) => !x.startsWith('-'));
      dir = alvo ? resolver(dir, alvo) : null;
      if (dir !== null && naAgy(dir)) return true;
      continue;
    }
    for (const tok of t.map((x) => x.replace(/^\d?>>?/, '')).filter((x) => SOBE.test(x))) {
      const r = resolver(dir, tok);
      if (r === null) talvez = true; else if (naAgy(r)) return true;
    }
  }
  return talvez ? 'talvez' : false;
}
const escaparRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * Tira do comando os caminhos dos worktrees do time (`.agy-sdlc/wt/...` e `team.wt_dir`): ali trabalha a skill aprovar
 * (build, diff, testes). Quem segue os `..` e os cd (para não escapar do worktree) é tocaPorCaminho.
 */
export function semWorktrees(comando, pastasWt = []) {
  const cmd = String(comando || '');
  const fim = '(?:[\\\\/][^\\s;&|"\'<>]*)?';
  const pastas = [...new Set(['.agy-sdlc/wt', ...pastasWt.filter((p) => typeof p === 'string' && p.trim())])];
  // Cada parte escapada à parte; separador vira [\\/]+ (barra ou barra invertida).
  const re = (p) => p.replace(/^\.[\\/]/, '').replace(/[\\/]+$/, '').split(/[\\/]+/).map(escaparRe).join('[\\\\/]+');
  return pastas.reduce((c, p) => c.replace(new RegExp(`${re(p)}${fim}`, 'gi'), ' '), cmd);
}
/**
 * Alvos de redirecionamento (`>`, `>>`, `>|`, com ou sem descritor: `1>`, `2>>`, `&>`). Descarta só o que não grava
 * arquivo: duplicar descritor (`2>&1`, `>&2`), /dev/null, $null e NUL.
 */
export const redirecionaPara = (cmd) => [...cmd.matchAll(/\d*(?:>>?|>\|)\s*(&\d+|["']?[^\s;&|"']+)/g)].map((m) => m[1].replace(/^["']/, ''))
  .filter((a) => !/^&\d+$/.test(a) && !/^(\/dev\/null|\$null|nul)$/i.test(a));

/** Conteúdo do arquivo depois da ferramenta (Write, Edit, MultiEdit). null: não dá para saber. */
export function conteudoDepois(atual, ferramenta, entrada) {
  if (typeof entrada?.content === 'string' && (ferramenta === 'Write' || !entrada.old_string)) return entrada.content;
  const aplicar = (txt, e) => {
    if (typeof e?.old_string !== 'string' || typeof e?.new_string !== 'string') return null;
    return e.replace_all ? txt.split(e.old_string).join(e.new_string) : txt.replace(e.old_string, () => e.new_string);
  };
  if (Array.isArray(entrada?.edits)) return entrada.edits.reduce((t, e) => (t === null ? null : aplicar(t, e)), atual);
  return aplicar(atual, entrada);
}

/** Chaves do dono que mudam de `antes` para `depois` (texto do team.json). JSON ilegível depois = ['team.json ilegível']. */
export function chavesDoDonoMudadas(antes, depois) {
  const ler = (t) => { try { return JSON.parse(String(t).replace(/^﻿/, '')); } catch { return undefined; } };
  const a = ler(antes) || {};
  const d = depois === null ? undefined : ler(depois);
  if (!d || typeof d !== 'object') return ['team.json ilegível'];
  return CHAVES_DO_DONO.filter((k) => JSON.stringify(valorDe(a, k) ?? null) !== JSON.stringify(valorDe(d, k) ?? null));
}

/** Palavras de um trecho de comando (aspas juntas). */
/**
 * A pasta da demanda (specs/<slug>) guarda o estado do hub (pipeline, revisao.json, rubrica). Verbo destrutivo sobre a
 * pasta inteira, sobre specs/ ou com glob lá dentro, e `git clean` na raiz ou em specs/, apagariam esse estado: nega.
 * Arquivo nomeado (rm specs/x/rascunho.md) passa; os do hub o ARQ_HUB_SPECS já barra pelo nome.
 */
function pastaDaDemanda(cmd) {
  const norm = (a) => normalizar(String(a).replace(/["']/g, '')).replace(/\\/g, '/');
  const naPasta = (a) => { const p = norm(a); return /^specs(\/[^/]+)?$/i.test(p) || (/^specs(\/|$)/i.test(p) && /[*?[]/.test(p)); };
  const sobSpecs = (a) => /^specs(\/|$)/i.test(norm(a));
  for (const c of comandosEmPosicao(cmd)) {
    if (c.nome === 'git') {
      const i = c.t.findIndex((x) => x.toLowerCase() === 'clean');
      if (i < 0) continue;
      const caminhos = c.t.slice(i + 1).filter((x) => !x.startsWith('-'));
      if (!caminhos.length || caminhos.some(sobSpecs)) return '`git clean` na raiz ou em specs/ apaga o estado do hub (pipeline.json, revisao.json, rubrica-revisao.md): não passa. Apague arquivo por arquivo, pelo nome.';
      continue;
    }
    if (!DESTRUTIVO.has(c.nome)) continue;
    if (c.t.slice(1).filter((x) => !/^-/.test(x)).some(naPasta)) return 'a pasta da demanda (specs/<slug>) guarda o estado do hub: apagar, mover ou copiar a pasta inteira ou com glob não passa. Mexa arquivo por arquivo, pelo nome (pipeline, revisao.json e a rubrica só o hub grava).';
  }
  return null;
}

// As palavras como o shell as entrega: pedaços colados são uma só (`--p"re"` é `--pre`, `'1p'';w x'` é `1p;w x`). Aspas sem par ficam no texto.
const palavras = (s) => (s.match(/(?:"[^"]*"|'[^']*'|[^\s"']|["'])+/g) || []).map((p) => p.replace(/"([^"]*)"|'([^']*)'/g, (_, a, b) => a ?? b));

// Variável que o shell ou os programas leem sozinhos: atribuir já muda o que roda depois, mesmo sem `export`.
const MUDA_EXECUCAO = /^(?:(?:cd|f|man|mail|module_|\w+_)?path|pathext|comspec|ifs|env|home|shell\w*|zdotdir|globignore|posixly_correct|s?random|seconds|optind|histcmd|ps\d|prompt\w*|\w*nullcmd|visual|browser|\w*(?:pager|editor)|\w*_proxy|(?:bash|less|lang|python|perl|ruby|claude|opencode)\w*|(?:git|ld|dyld|lc|node|npm|java|ssh|xdg|grep|ripgrep|agy|batuta|codex)_\w*|hub)$/i;
/**
 * O trecho só guarda valores (`z=caminho;`), sem comando na frente do qual a variável valha, e nada mais no comando os usa? Fora: variável que
 * muda a execução, a que o shell já recebeu exportada (chega aos programas seguintes) e a citada em `$z` (o valor pode esconder um caminho ou uma opção).
 */
const soGuardaValor = (t, comando) => t.every((x) => {
  // Só valor literal: variável numérica do shell calcula o que recebe, e `RANDOM='a[$(cmd)]'` roda o cmd mesmo entre aspas simples.
  const nome = /^([A-Za-z_]\w*)=[\p{L}\p{N}_ .,:@%+=/~-]*$/u.exec(x)?.[1];
  return Boolean(nome) && !MUDA_EXECUCAO.test(nome) && process.env[nome] === undefined && !new RegExp(`\\$\\{?${nome}\\b`).test(comando);
});

/**
 * Algum trecho põe variável de ambiente antes do comando (`VAR=x cmd`, `env VAR=x cmd`) ou atribui `$env:X`? A atribuição sozinha que só guarda
 * um valor não conta, desde que dê para saber onde cada trecho termina (`neutralizar`): em `z=$(id) cmd` o corte por parênteses separaria os dois.
 */
function comVariavel(comando) {
  if (/\$env:\w+\s*=/i.test(comando)) return true;
  const legivel = neutralizar(comando) !== null;
  for (const trecho of trechos(comando)) {
    let t = palavras(trecho.trim());
    if (legivel && t.length && soGuardaValor(t, comando)) continue;
    while (t.length) {
      if (/^[A-Za-z_]\w*=/.test(t[0])) return true;
      if (PREFIXOS.has(t[0].toLowerCase())) { t = t.slice(1); continue; }
      break;
    }
  }
  return false;
}

/**
 * O comando com as URLs como o servidor as vê, para as regras das rotas do dono (/api/batedor, /api/caixa,
 * /api/freios, /api/visao, /api/intent): junta literais concatenados ('cai'+'xa', "fr" + "eios"), decodifica %XX
 * (até 3 vezes) e resolve /./, // e segmento/.. ; aspas misturadas e ${'...'} também. Não é sandbox: URL montada por variável, base64 ou arquivo de
 * script escapa (resíduo aceito; a rota do dono grava evento e o que escapar fica no registro).
 */
export function normalizarRota(comando) {
  // Literais concatenados com qualquer aspa ('a'+"b", 'a'+`b`) e template com literal dentro (${'caixa'}, ${"fre" + 'ios'}).
  let s = String(comando || '').replace(/\\?['"`]\s*\+\s*\\?['"`]/g, '').replace(/\$\{\s*\\?['"`]([^'"`{}]*)\\?['"`]\s*\}/g, '$1');
  for (let k = 0; k < 3 && /%[0-9a-f]{2}/i.test(s); k++) s = s.replace(/%([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
  for (let k = 0; k < 20; k++) {
    const n = s.replace(/\/\.(?=\/)/g, '').replace(/\/{2,}/g, '/').replace(/\/(?!\.\.\/)[^/\s'"`]+\/\.\.(?=[/\s'"`]|$)/g, '');
    if (n === s) break;
    s = n;
  }
  return s;
}

/** Motivo para negar o comando ao orquestrador, ou null. Cada parte que roda por si é julgada sozinha (partes.mjs); o que mexe no hub, no comando inteiro. */
export function comandoDoDono(comando, opcoes = {}) {
  const partes = emPartes(comando);
  if (partes.length < 2) return regrasDoDono(comando, opcoes);
  const noHub = indirecaoNoHub(comando) || (ATRIBUI_HUB.test(comando) ? MSG_ATRIBUI_HUB : null) || donoNoHub(comando);
  if (noHub) return noHub;
  for (const p of partes) { const m = regrasDoDono(p, opcoes); if (m) return m; }
  return null;
}
const MSG_ATRIBUI_HUB = 'HUB é o caminho do hub das instruções: não se redefine no shell. Escreva o comando do hub por extenso (node …/agy-hub.mjs).';
function regrasDoDono(comando, { pastasWt = [], cwdRel = '' } = {}) {
  const cmd = String(comando || '');
  const fora = semWorktrees(cmd, pastasWt); // o comando sem os worktrees do time
  const lido = neutralizar(cmd) ?? cmd; // o que está entre aspas não separa, não redireciona e não executa: `jq '{a,b}'` e `grep 'a|b'` são um comando só
  const verbos = verbosEmComando(lido);
  const alvos = redirecionaPara(lido);
  const entraNaPasta = trechos(fora).some((tr) => { const t = palavras(tr.trim()); return t.length > 1 && NAVEGA.has(t[0].toLowerCase()) && t.slice(1).some((x) => !x.startsWith('-') && citaAgy(x)); });
  const indireto = indirecaoNoHub(cmd);
  if (indireto) return indireto;
  if (ATRIBUI_HUB.test(cmd)) return MSG_ATRIBUI_HUB;
  if (ARQ_FREIOS.test(cmd)) {
    // Leitura simples de ausente.json (só leitores/inertes/hub, sem gravação nem redirecionamento) segue para a lista da pasta.
    const ms = [...cmd.matchAll(/\b(pausa|parada|ausente)\.json\b/gi)];
    const soLeAusente = ms.length > 0 && ms.every((m) => m[1].toLowerCase() === 'ausente')
      && !verbosEmComando(cmd).length && !redirecionaPara(cmd).length
      && !ENVELOPES.some(([re]) => re.test(lido)) && !comVariavel(lido)
      && comandosEmPosicao(lido).every((c) => leitor(c) || gitLeitor(c) || navega(c) || ehHub(c));
    if (!soLeAusente) return 'pausa.json, parada.json e ausente.json são do hub e do dono: leia com `HUB freios` ou `HUB ausente --status`; só o dono retoma (Estúdio → Freios).';
  }
  // team-origem.json (D4) pelo nome, sem precisar citar a pasta (`find . -name ... -delete`, `gci -r ... | ri`,
  // '.agy'+'-sdlc' montado no node -e): só leitores, sem envelope nem redirecionamento.
  if (ARQ_ORIGEM.test(cmd) || ARQ_ORIGEM.test(cmd.replace(/["'`+\s]/g, ''))) {
    const envelope = ENVELOPES.find(([re]) => re.test(lido));
    const estranho = comandosEmPosicao(lido).find((c) => !leitor(c) && !gitLeitor(c) && !ehHub(c));
    if (envelope || estranho || alvos.some((a) => ARQ_ORIGEM.test(a)) || comVariavel(lido)) return 'team-origem.json é o registro do painel e do hub (de onde veio cada mudança de motor e modelo): pelo shell, só se lê (cat, type, Get-Content).';
  }
  if (ARQ_HUB_SPECS.test(cmd) || ARQ_HUB_SPECS.test(cmd.replace(/["'`+\s]/g, ''))) {
    const envelope = ENVELOPES.find(([re]) => re.test(lido));
    const estranho = comandosEmPosicao(lido).find((c) => !leitor(c) && !gitLeitor(c) && !navega(c) && !ehHub(c));
    if (envelope || estranho || alvos.some((a) => ARQ_HUB_SPECS.test(a)) || comVariavel(lido)) return 'pipeline.json, revisao.json e rubrica-revisao.md são do hub (estado da demanda, checklist e teto da revisão): pelo shell, só se leem (cat, type, Get-Content, jq).';
  }
  const pastaSpecs = pastaDaDemanda(cmd);
  if (pastaSpecs) return pastaSpecs;
  // As rotas do dono no Estúdio e no portal, e os arquivos com os tokens deles. A URL como o servidor a vê.
  const rota0 = normalizarRota(cmd);
  // Aspas no meio da URL (`/api/au'tonomia'`) o shell tira: a regra olha o texto cru e o sem aspas.
  const rota = `${rota0}\n${normalizarShell(rota0)}`;
  if (/\/api\/freios\//i.test(rota) || /\b(estudio-servidor|portal)\.json\b/i.test(cmd)) return 'as rotas de freios e o token do Estúdio/portal são do dono (ele usa o painel Freios ou o portal no navegador).';
  if (/\/api\/time\b/i.test(rota)) return 'a rota /api/time é o painel Time do dono no Estúdio: mude motor, modelo e esforço no team.json (o hub avisa o dono) ou peça a ele.';
  if (/\/api\/(autonomia|conta|e2e|token)\b/i.test(rota)) return 'as rotas de autonomia, da conta de teste e a troca do token do Estúdio são do dono (botões do painel ou o terminal dele). Leia com `HUB autonomia --status` e `HUB conta-e2e --status`.';
  if (/\/api\/(batedor|visao|intent|fundacao)\b/i.test(rota)) return 'as rotas do batedor, da visão, da fundação e dos intents no Estúdio são do dono (botões Batedor, Visão e Fundação). Leia com `HUB batedor --status`, `HUB visao` e `HUB fundacao --status`.';
  // Cadastro de servidores MCP: a rota do Estúdio (o GET com `saude` roda o comando de cada servidor), o CLI de cada
  // motor e os arquivos onde eles guardam os servidores. Pelo shell, os arquivos só se leem.
  if (/\/api\/mcps\b/i.test(rota) || mexeNoCadastroMcp(cmd)) return MSG_CADASTRO_MCP;
  if (ARQ_CADASTRO_MCP.test(cmd) || ARQ_CADASTRO_MCP.test(normalizarShell(cmd)) || ARQ_CADASTRO_MCP.test(cmd.replace(/["'`+\s]/g, ''))) {
    const envelope = ENVELOPES.find(([re]) => re.test(lido));
    const estranho = comandosEmPosicao(lido).find((c) => !leitor(c) && !gitLeitor(c) && !navega(c) && !ehHub(c));
    if (envelope || estranho || alvos.length || comVariavel(lido)) return MSG_CADASTRO_MCP;
  }
  // Caixa de entrada: Visto, Retomar e Descartar são botões do dono. O orquestrador retoma com `HUB retomar <slug>`.
  if (/\/api\/caixa\/(visto|retomar|descartar|team\/commitar)\b/i.test(rota)) return 'as ações da caixa de entrada (Visto, Retomar, Descartar, commitar a configuração do time) são do dono, pelo Estúdio. Para retomar uma demanda use `HUB retomar <slug>`.';
  // Cita a pasta fora dos worktrees, ou chega nela pelo cwd, por cd ou por `..`. Com `..` que não dá para seguir
  // (variável, ~), conta se o comando cita a .agy-sdlc, inclusive o worktree: não se sabe onde o `..` termina.
  const porCaminho = tocaPorCaminho(cmd, cwdRel, pastasWt);
  const naPasta = AGY.test(fora) || porCaminho === true || (porCaminho === 'talvez' && AGY.test(cmd));
  const ampla = leituraAmplaDoHub(cmd);
  if (ampla) return ampla;
  // Lista de MCPs do Batuta: guarda chaves de serviço (env e cabeçalhos). O orquestrador vê os nomes com `mcp --listar`.
  if ((naPasta || /\.agy-sdlc/i.test(cmd)) && /\bmcps(?:\.json|[^\s;&|"'<>]*[*?[])/i.test(cmd)) return 'mcps.json da pasta do hub guarda chaves de serviço do dono: não se lê pelo shell. Veja os servidores com `HUB mcp --listar`.';
  // O token também sai por glob (`estudio-*`, `portal*`, `estudio?servidor.json`) ou -Filter na pasta .agy-sdlc.
  if (naPasta && (/\b(estudio|portal)[^\s;&|"'<>]*[*?[]/i.test(fora) || /-Filter\s+["']?(estudio|portal)/i.test(fora))) return 'os arquivos estudio-*/portal* da .agy-sdlc guardam os tokens do dono: não se leem pelo shell.';
  // Lista de permitidos: comando que cita a .agy-sdlc fora dos worktrees (ou entra nela) só passa se cada trecho em
  // posição de comando for um leitor conhecido, navegação ou o hub, sem envelope nem gravação por redirecionamento.
  if (naPasta || entraNaPasta) {
    const envelope = ENVELOPES.find(([re]) => re.test(lido));
    if (envelope) return `a pasta .agy-sdlc é do hub e do dono: ${envelope[1]} não passa num comando que a cita. Leia com cat, ls, grep, tail ou o HUB.`;
    // Variável na frente do comando (PAGER=, GIT_EXTERNAL_DIFF=, GIT_CONFIG_*...) ou $env:X = muda o que ele executa.
    if (comVariavel(lido)) return 'a pasta .agy-sdlc é do hub e do dono: variável de ambiente na frente do comando (VAR=..., $env:X=) não passa num comando que a cita.';
    const estranho = comandosEmPosicao(lido).find((c) => !leitor(c) && !gitLeitor(c) && !navega(c) && !ehHub(c));
    if (estranho) return `a pasta .agy-sdlc é do hub e do dono: lá só leitores (cat, type, Get-Content, ls, grep, rg, head, tail, jq, wc...) e o HUB; \`${estranho.nome}\` não está na lista.`;
    if (alvos.some((a) => AGY.test(semWorktrees(a, pastasWt)) || ((entraNaPasta || porCaminho === true) && !/^([a-z]:)?[\\/]/i.test(a)) || (SOBE.test(a) && porCaminho !== false))) return 'a pasta .agy-sdlc é do hub e do dono: nada se grava nela por redirecionamento.';
  }
  // F8: VISION.md é do dono (Estúdio → Visão). Comando que o cita (pelo nome ou por glob que casa com ele), fora dos
  // worktrees do time, segue a regra da .agy-sdlc: só leitores, git que lê e o HUB, sem envelope nem redirecionamento.
  if (citaVisao(fora)) {
    const envelope = ENVELOPES.find(([re]) => re.test(lido));
    if (envelope) return `VISION.md é do dono: ${envelope[1]} não passa num comando que o cita. Leia com cat, grep ou \`HUB visao\`; ele edita pelo Estúdio (botão Visão).`;
    const estranho = comandosEmPosicao(lido).find((c) => !leitor(c) && !gitLeitor(c) && !navega(c) && !ehHub(c));
    if (estranho) return `VISION.md é do dono: num comando que o cita só passam leitores (cat, type, Get-Content, grep, head...), git que lê e o HUB; \`${estranho.nome}\` não está na lista.`;
    if (alvos.some((a) => citaVisao(a))) return 'VISION.md é do dono: nada se grava nele por redirecionamento. Ele edita pelo Estúdio (botão Visão).';
  }
  // F8: nome de alvo montado na hora (`VIS$X.md`, `VIS%A%.md`, `"VIS"ION.md`) esconde o VISION.md do citaVisao. Comando
  // que cita um .md não redireciona para alvo com $, %, crase ou aspas no meio do nome.
  if (/\.md\b/i.test(cmd)) {
    const montados = [...lido.matchAll(/\d*>>?\s*([^\s;&|]+)/g)].map((m) => m[1]).filter((a) => !/^&\d+$/.test(a) && !/^(\/dev\/null|\$null|nul)$/i.test(a));
    if (montados.some((a) => /[$%`]/.test(a) || /["']/.test(a.replace(/^(["'])([^"']*)\1$/, '$2')))) return 'redirecionamento para um nome montado na hora ($, %, crase ou aspas no meio) não passa num comando que cita .md: escreva o nome do arquivo por extenso (o VISION.md é do dono).';
  }
  // F8: intent se escreve com Edit/Write (o hook confere a linha Status dos que vieram de fora do dono), nunca pelo shell.
  const INTENT = /(^|[\s"'=/\\])intent[\\/]/i;
  // Também os caminhos que escrevem sem verbo de shell: código inline (node/python/deno/bun -e/-c/eval), chamada .NET
  // [Tipo]::, git apply/am/merge (aplicam patch nos arquivos) e entrar na pasta (cd intent; depois o nome sai solto).
  // `run` (bun/deno run arquivo.ts) executa um arquivo, não código inline: fica de fora.
  const INLINE = /\b(node|nodejs|python[\d.]*|py|deno|bun)(\.exe)?\b[^;&|\n]*?\s(-e|-c|-p|--eval|--print|eval)\b/i;
  // Entrar na pasta: o destino do cd, com os `..` resolvidos, é intent/ ou algo abaixo dela (`cd intent/..` volta à raiz).
  const ENTRA = [...cmd.matchAll(/(?:^|[;&|(\s])(?:cd|pushd|set-location|sl|chdir)\s+["']?([^\s;&|"')]+)/gi)].some((m) => /^intent(\/|$)/i.test(normalizar(m[1])));
  if (ENTRA) return 'intent/ não se edita pelo shell (nem entrando na pasta): use Edit/Write. Intent com Origem/Sugestão só o dono aprova (Estúdio → Batedor → Aprovar).';
  if (INTENT.test(fora) && (INLINE.test(cmd) || /\[[\w.]+\]::/.test(cmd) || /\bgit\b[^;&|\n]*\b(apply|am|merge)\b/i.test(cmd))) {
    return 'intent/ não se grava pelo shell (código inline, [Tipo]::, git apply/am/merge): use Edit/Write. Intent com Origem/Sugestão só o dono aprova (Estúdio → Batedor → Aprovar).';
  }
  if (INTENT.test(fora) && (verbos.length || alvos.some((a) => INTENT.test(` ${a}`)) || ENVELOPES.some(([re, nome]) => /-i|reescreve/.test(nome) && re.test(lido)))) {
    return 'intent/ não se grava pelo shell: use Edit/Write. Intent com Origem/Sugestão só o dono aprova (Estúdio → Batedor → Aprovar).';
  }
  if (/team\.json/i.test(cmd) && (verbos.length || alvos.some((a) => /team\.json$/i.test(a)))) {
    return 'o team.json não se grava pelo shell: protegidos, limites, fuso, autonomia e e2e.conta são do dono (Estúdio → Freios); o resto, edite com Edit.';
  }
  return donoNoHub(cmd);
}

// As regras do dono casam também o texto como o shell o leria (`--se""ed`, `--con'f'irmado`, `--s\eed`): ver shell-literal.mjs
// e indirecao.mjs (leitura por trechos: aspas, $(...), here-doc; a indireção e as operações do dono no hub).
export { normalizarShell, indirecaoNoHub, donoNoHub };
