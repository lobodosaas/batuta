// Política de permissão: responde `session/request_permission` do agy sem perguntar a ninguém.
// Regra geral: libera o que o papel precisa dentro do projeto e nega o resto. Toda decisão vai para o log.
import { semCelular } from './celular.mjs';
import { realpathSync } from 'node:fs';
import { isAbsolute, posix, relative as relativo, resolve } from 'node:path';
import { dentro, norm } from './util.mjs';
import { comandoDeRedeLocal } from './rede-local.mjs';
import { motivoDeNegar } from './gerente-escrita.mjs';
import { regraDeTestePesado } from './teste-pesado.mjs';
import { casaLiteral, casaSemAspas, indirecaoDeAgente, normalizarShell } from './shell-literal.mjs';
import { DESTINO_NULO, SEPARADOR, lexar } from './shell-lexar.mjs';
import { gravaNaPastaPorShell, soLeituras } from './shell-destinos.mjs';
import { gravaSoNoRascunho, semApagarRascunho } from './rascunho.mjs';
import { violaLimite, ehNomeDoResultadoDoRun, ehResultadoDoProprioRun, temTravessia } from './limite-papel.mjs';
import { analisarNomeDiretoAgy, nomeDiretoDoPedido, ehCanalBatutaDireto } from './nome-mcp.mjs';
import { escritaDoOrquestrador, shellDoOrquestrador, modoLivre } from './politica-orq.mjs';
import { leituraAmplaDoHub } from './pasta-do-hub.mjs';
import { leituraFora } from './shell-leitura.mjs';
import { alvosDeEscrita } from './shell-escrita.mjs';
import { partesDoAgente, saidaDoHarness, semHereDoc } from './shell-texto.mjs';
import { raizAdotada } from '../../hooks/comum.mjs';
import { soLe } from '../../hooks/dono.mjs';
import { neutralizar } from '../../hooks/partes.mjs';

// Comandos que nenhum agy roda (git que muda história/remoto, apagar, rede, sistema).
// É uma lista de negação sobre o texto do comando: barra os caminhos comuns, não é uma caixa de areia.
// Opções globais do git (-C <dir>, -c <k=v>, --no-pager, --git-dir=...) podem vir antes do subcomando.
const GIT_OPCOES = String.raw`(?:\s+(?:-[Cc]\s+\S+|--(?:git-dir|work-tree|namespace|exec-path|config-env)(?:=\S+|\s+\S+)|--?[\w-]+(?:=\S+)?))*`;
const GIT_PROIBIDO = 'apply|push|pull|fetch|merge(?!-base)|rebase|reset|checkout|switch|branch\\s+-[dD]|tag|remote|clean|stash|worktree|commit|cherry-pick|revert|am|filter-branch|update-ref|rm|restore|gc|prune|reflog|config|submodule|send-email|http-push';
const BLOQUEAR_REDE = /\b(curl|wget|Invoke-WebRequest|Invoke-RestMethod|iwr|irm)\b/i;
const CRIAR_LINK = /\bmklink\b|\bln\s+(?:-[\w]*s[\w]*|--symbolic)(?:\s|$)|\bNew-Item\b(?=[\s\S]*?\s-ItemType(?:\s+|:)(?:SymbolicLink|Junction|HardLink)\b)/i;
// Segredos que nenhum papel alcança pelo shell, nem o orquestrador: os registros de servidor, o portal e os avisos (os
// mesmos arquivos do SEGREDO da leitura) e a senha do servidor do OpenCode do orquestrador. O OpenCode só aceita a senha
// por variável. No Linux a ponte a entrega por descritor e fecha o processo (lib/sem-despejo.mjs), e este filtro é a
// segunda barreira; fora do Linux a senha fica no ambiente inicial dos processos. Nega a variável, a pasta de processo em /proc
// (/proc/<pid>, self, thread-self, com variável ou curinga, e `cd /proc`) e o `ps` com o ambiente (opção `e` sem traço).
// Quem lê a senha fala com o orquestrador por fora e roda comando sem a política. É filtro de texto: não cobre script
// gravado em arquivo nem caminho montado em pedaços.
const SEGREDO_NO_COMANDO = new RegExp([
  String.raw`(estudio-servidor|opencode-servidor)\.json|\.agy-sdlc[\\/](portal|avisos|mcps)\.json`,
  String.raw`\bOPENCODE_(SERVER_)?PASSWORD\b`,
  // /proc no começo do caminho: `src/proc/1.txt`, de um projeto com pasta `proc`, não é a pasta de um processo.
  String.raw`(?<![\w.~-])[\\/]+proc[\\/]+(?:\d|self\b|thread-self\b|[$*?\[{])`,
  String.raw`[\\/]proc[\\/][^\s'"${'`'};|&<>]*[\\/]environ\b`,
  String.raw`\b(?:cd|pushd|chdir|Set-Location)\s+['"]?[\\/]+proc(?![\w.-])`,
  String.raw`\bps\s+(?:[A-Za-z]+\s+)*[A-Za-z]*e[A-Za-z]*(?=\s|$|[|;&)])`,
].join('|'), 'i');

const APAGAR = /(^|[\s;&|(`'"])(rm|rmdir|unlink|shred|rimraf|trash)(\.exe|\.cmd)?\s/i;
// `find … -delete`, lido como o programa recebe: aspas e barra saem numa passada só (`-de""lete`, `\'`), com o separador que elas protegem virando
// espaço (`-name 'a;b'`). No comando `find`, chave fora de aspas que não seja o `{}` do -exec também nega: `-{delete,print}` monta a opção na
// hora. O corpo de um arquivo gravado por here-doc é dado (`lista.find((x) => {` é código). Tem a forma de um regex para entrar na lista.
const NA_FRENTE_DO_FIND = String.raw`(?:^|[;&|\n(]|\b(?:do|then|else)\b)\s*(?:(?:nohup|time|sudo|command|env|nice(?:\s+-n\s+\d+)?|timeout\s+\S+|[A-Za-z_]\w*=\S*)\s+)*(?:\S*\/)?`;
const FIND_MONTA_OPCAO = new RegExp(String.raw`${NA_FRENTE_DO_FIND}find\s[^;&|\n]*\{(?!\})`);
const FIND_APAGA = {
  source: 'find -delete',
  test: (cmd) => {
    const t = semHereDoc(cmd).replace(/\\\r?\n/g, '')
      .replace(/\\([\s\S])|"((?:\\[\s\S]|[^"\\])*)"|'([^']*)'/g, (_m, c, d, s) => (c ?? d?.replace(/\\([\s\S])/g, '$1') ?? s).replace(/[;&|\n{]/g, ' '));
    return /\bfind\b[^;&|\n]*\s-delete\b/i.test(t) || FIND_MONTA_OPCAO.test(t);
  },
};
const NEGAR_COMANDO = [
  new RegExp(String.raw`\bgit(\.exe)?` + GIT_OPCOES + String.raw`\s+(` + GIT_PROIBIDO + String.raw`)\b`, 'i'),
  /\bgh\s+/i,
  APAGAR,
  FIND_APAGA,
  /\b(rmdir|rd)\s+\/s/i,
  /(^|[\s;&|(])(del|erase)\s/i,
  /\b(Remove-Item|Clear-Content)\b/i,
  // Código embutido em interpretador que abre rede, roda processo ou apaga arquivo.
  /\b(node|nodejs|deno|bun|python3?|py|perl|ruby|php)(\.exe)?\s+(?:-\S+\s+)*-(e|p|c|-eval|-print)\b[\s\S]*\b(fetch|https?|net|tls|dgram|WebSocket|XMLHttpRequest|socket|urllib|requests|child_process|exec(Sync|File)?|spawn(Sync)?|fork|subprocess|system|popen|rmSync|rmdirSync|unlink(Sync)?|rimraf|shutil|remove)\b/i,
  // Segredos e rotas de controle do Estúdio: nenhum agente lê o token nem fala com o orquestrador por fora.
  /(estudio-servidor|opencode-servidor)\.json|\.agy-sdlc[\\/](portal|avisos|mcps)\.json|x-(estudio|portal)-token|\/api\/(orq|pty|vigia|token[\\/]trocar)\b/i,
  SEGREDO_NO_COMANDO,
  /\b(diskpart|Format-Volume|Clear-Disk|shutdown|reg\s+(add|delete)|bcdedit|takeown|icacls|setx)\b/i,
  // `format` na posição de comando, com qualquer argumento, ou seguido de unidade em qualquer lugar: a opção `git log --format=...`
  // e a palavra num argumento de outro comando não formatam disco.
  /(?:^|[;&|(\n`{]|\bcmd(?:\.exe)?\s+\/[ck])\s*["']?(?:[^\s"';&|]*[\\/])?format(?:\.com|\.exe)?["']?(?=\s|$)/i,
  /(^|[\s;&|(`'"\\/])format(\.com|\.exe)?["']?\s+(\/\S+\s+)*["']?([a-z]:|\\\\)/i,
  BLOQUEAR_REDE,
  /\bnpm\s+(publish|login|adduser|token)\b/i,
  /\b(ssh|scp|sftp)\s/i,
];

const CHAVES_CAMINHO = ['Path', 'path', 'TargetFile', 'AbsolutePath', 'File', 'file_path', 'filePath', 'filepath', 'parentDir', 'DirectoryPath', 'SearchPath'];
function caminhosCrus(tc) {
  const out = [];
  for (const l of tc.locations || []) if (l?.path) out.push(l.path);
  const a = tc.rawInput || tc.args || {};
  for (const k of CHAVES_CAMINHO) if (typeof a[k] === 'string') out.push(a[k]);
  return out;
}

// Caminho relativo (o OpenCode manda rawInput.filePath relativo à pasta da sessão) resolve contra `cwd`, a pasta de
// trabalho do agente; sem ela fica como veio. Absoluto não muda. Repetidos (mesmo arquivo em locations e rawInput) saem.
function caminhos(tc, cwd) {
  const out = caminhosCrus(tc);
  const absoluto = (p) => isAbsolute(p) || /^[a-zA-Z]:[\\/]/.test(p);
  const vistos = new Map();
  for (const p of out) {
    const r = cwd && !absoluto(p) ? resolve(cwd, p) : p;
    const k = norm(r);
    if (!vistos.has(k)) vistos.set(k, r);
  }
  return [...vistos.values()];
}

/** A escrita é exatamente o `resultado.json` do próprio run (sem `..` no pedido)? */
function ehResultadoProprio(ctx, ps, crus) {
  if (!ctx?.runDir || !ps?.length) return false;
  const travessia = crus.some(temTravessia);
  return ps.every((p) => ehResultadoDoProprioRun(p, ctx.runDir, { travessia }));
}

// Arquivos com segredo que nenhum papel lê: token do Estúdio e do portal, chave dos avisos, senha do servidor do OpenCode
// (no registro do servidor e no ambiente inicial dos processos, /proc/<pid>/environ).
const SEGREDO = /([\\/](estudio-servidor|opencode-servidor)\.json|[\\/]\.agy-sdlc[\\/](portal|avisos|mcps)\.json|^[\\/]proc[\\/](.*[\\/])?environ)$/i;
/**
 * O caminho é de segredo? Vale como veio, normalizado (`//`, `.` e `..` resolvidos; relativo, a partir do cwd) e pelo caminho
 * real, com o link seguido, quando existe: `/proc/1/../1/environ` e um link do projeto para lá não passam.
 */
function ehSegredo(p, cwd) {
  if (typeof p !== 'string' || !p) return false;
  if (SEGREDO.test(p)) return true;
  const abs = isAbsolute(p) ? resolve(p) : typeof cwd === 'string' && cwd ? resolve(cwd, p) : null;
  if (!abs) return false;
  if (SEGREDO.test(abs)) return true;
  try { return SEGREDO.test(realpathSync(abs)); } catch { return false; }
}

// O reviewer só lê: não escreve por shell (2>&1, >/dev/null e > NUL continuam livres).
const COMANDO_QUE_GRAVA = /\b(Set-Content|Add-Content|Out-File|New-Item|Copy-Item|Move-Item|tee|mv|cp|touch|mkdir)\b|\bsed\s+-i|\bgit\b[^;&|\n]*\s--output(?:=|\s)/i;
const CODIGO_QUE_GRAVA = /\b(?:writeFile|appendFile|createWriteStream|copyFile|rename|unlink|rm|rmdir|mkdir|truncate|symlink|link|cp|write_text|write_bytes)(?:Sync)?\s*\(/;
const NOME_QUE_GRAVA = /\b(?:writeFile|appendFile|createWriteStream|copyFile|unlink|rmdir|mkdir|symlink|write_text|write_bytes|(?:rename|rm|cp|link|open|truncate)Sync)|\[\s*['"`](?:open|rm|cp|rename|link|truncate)/;
/** O código inline grava arquivo: pela chamada, por um destino escrito nele, ou por um que o leitor não conseguiu ler. */
function codigoGrava(parte) {
  if (casaLiteral(CODIGO_QUE_GRAVA, parte) || casaLiteral(NOME_QUE_GRAVA, parte)) return true;
  const { alvos, inseguro } = alvosDeEscrita(parte);
  return alvos.length > 0 || !!inseguro;
}
// Isenção só com a palavra inteira: `>&1x` e `> nul.txt` gravam arquivo.
// Separador é só o do shell: \r, \f e espaço Unicode fazem parte do nome do arquivo, embora o \s do JavaScript os aceite.
const FIM_DA_PALAVRA = String.raw`(?=[ \t\n;|&)]|$)`;
const NULOS = String.raw`\/dev\/null|nul`;
/** A palavra inteira é `alvo`? `aberta`: aspa já aberta antes do operador (`bash -c "x 2>&1"`), a única que pode fechar no fim. */
const soIsto = (alvo, aberta) => new RegExp(String.raw`^(["']?)(?:${alvo})\1${aberta ? `${aberta}?` : ''}${FIM_DA_PALAVRA}`, 'i');
/** Aspa aberta no fim do texto; '' se nenhuma, ou se há construção em que contar aspas não basta (substituição, comentário, heredoc). */
function aspaAberta(texto) {
  if (/\$[({'"]|`|#|<</.test(texto)) return '';
  let a = '';
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (c === '\\' && a !== "'") i++;
    else if (a) { if (c === a) a = ''; } else if (c === '"' || c === "'") a = c;
  }
  return a;
}
/** Algum redirecionamento de saída vai para arquivo? Vê todas as formas: >, >>, N>, &>, >&, >| e as do zsh (>!, >&|, >>&!). */
function redirecionaParaArquivo(cmd, powershell) {
  // $null só é destino nulo no PowerShell, e se o comando não fala dele em outro lugar; em bash e zsh é uma variável qualquer.
  const nulos = powershell && !/null/i.test(cmd.replace(/\/dev\/null/gi, '').replace(/>[ \t]*\$null/gi, '')) ? String.raw`${NULOS}|\$null` : NULOS;
  for (const m of cmd.matchAll(/&?>+&?[|!]?[ \t\n]*/g)) {
    const resto = cmd.slice(m.index + m[0].length);
    if (!resto || /^[|&;]/.test(resto)) continue;
    const aberta = aspaAberta(cmd.slice(0, m.index));
    if (m[0].trim() === '>&' && soIsto(String.raw`\d+|-`, aberta).test(resto)) continue;
    if (soIsto(nulos, aberta).test(resto)) continue;
    return true;
  }
  return false;
}
/**
 * O comando grava em arquivo por shell? Um detector só para todas as regras que barram a gravação. `ferramenta`: a do pedido;
 * no Windows o Bash do Claude Code é o Git Bash, e as outras ferramentas de shell são PowerShell.
 */
function escrevePorShell(comando, ferramenta = '') {
  const powershell = process.platform === 'win32' && !/bash/i.test(ferramenta);
  // Parte que só lê não grava, mesmo com `>` dentro das aspas (`grep "a >"`). Código inline: valem as escritas dele, não o `=>`.
  const partes = powershell ? [comando] : partesDoAgente(comando).filter((p) => !soLe(p) && !(/^\s*(?:node|nodejs)\s+(?:--input-type=module\s+)?(?:-e|-p|--eval|--print)\s/.test(p) && codigoSoLe(p)));
  if (!partes.length) return false;
  // `node -e` e `python3 -` que gravam num caminho escrito no código.
  if (partes.some((p) => /(?:^|[\s;&|(/])(?:node|nodejs|deno|bun|python[\d.]*)\s/.test(p) && codigoGrava(p))) return true;
  const cmd = partes.length > 1 || partes[0] !== comando ? partes.join('\n') : comando;
  return casaLiteral(COMANDO_QUE_GRAVA, cmd) || redirecionaParaArquivo(cmd, powershell) || redirecionaParaArquivo(normalizarShell(cmd), powershell);
}

// O plano.html só muda pelo hub (`marcar`): nenhum agente escreve nele, por ferramenta de arquivo ou pelo shell. O caminho é
// normalizado antes de comparar (`..`, contrabarra, espaço ou ponto no fim, fluxo ::$DATA, nome curto PLANO~1.HTM, caixa).
const caminhoDoPlano = (p) => {
  const x = String(p).split('\\').join('/').replace(/::\$data.*$/i, '');
  return posix.normalize(x).replace(/[ .]+$/, '').toLowerCase();
};
const PLANO_ARQUIVO = /(^|\/)docs\/planos\/[^/]+\/plano(~\d+)?\.html?$/;
const PLANO_PASTA = /(^|\/)docs\/planos(\/[^/]+)?$/;
// Comando que cita a pasta ou o arquivo do plano (inclui glob plano.* e plano.htm?, cd até a pasta e o nome curto).
// `.agy-sdlc/wt/` (worktrees) só vale sem travessia: `..` como segmento de caminho. Range do git (`a...b`, `a..b`) não conta.
const MENCIONA_PLANO = /\.agy-sdlc(?!(?=[\\/]+wt[\\/])(?![\s\S]*(?<![.\w])\.\.(?=[\\/\s"';&|)]|$)))|plano-hash|ids-plano|docs[\\/]+planos|planos[\\/]|\bcd\s+\S*planos|\bplano(?:\.(?:h|[*?[])|~)|\bagy-hub|\bpipeline\.json|\bsessoes\.json|\brevisao(?:-fase-\d+)?\.json|\brubrica-revisao|\baprovacao\.md/i;
// O hub é do orquestrador: nenhum agente roda gerar, init, approve, reject. A única exceção é o health do app que o tester usa.
// O caminho do hub e o do projeto podem ter espaço ("Área de trabalho", "Program Files"): entre aspas, ou com a barra antes do espaço.
const caminhoNoShell = (fim) => String.raw`(?:"[^"$;&|<>\x60\n]*${fim}"|'[^'$;&|<>\x60\n]*${fim}'|(?:\\ |[^\s"'$;&|<>\x60])*${fim})`;
const HUB_NO_SHELL = String.raw`^\s*(?:(?:node(?:\.exe)?|"node(?:\.exe)?")\s+)?${caminhoNoShell(String.raw`agy-hub(?:\.mjs)?`)}`;
const REPO_NO_SHELL = String.raw`(?:\s+--repo\s+(${caminhoNoShell(String.raw`[^\s"'$;&|<>\x60]`)}))?\s*$`;
const HUB_DO_TESTER = new RegExp(String.raw`${HUB_NO_SHELL}\s+saude\s+[a-z0-9-]+${REPO_NO_SHELL}`, 'i');
// Só passa o comando de uma leitura simples: sem separador, redirecionamento, substituição ou interpretador.
const LEITURA_UNICA = /^\s*(?:cat|type|head|tail|ls|dir|grep|rg|wc|stat|get-content|get-childitem|select-string|git\s+(?:status|diff|log|show)(?![^\n]*\s--ou))(?:\s+[^;&|<>`$(){}\n]*)?$/i;
/** `node -e` sem redirecionamento do shell e com um código que não grava arquivo nem chama processo. */
function codigoSoLe(parte) {
  const limpo = codigoGrava(parte) ? null : neutralizar(parte, { semDolar: true })?.replace(/\d*>&\d+(?=[ \t\n;&|]|$)/g, ' ').replace(/\d*>\s*\/dev\/null(?=[ \t\n]|$)/g, ' ');
  if (!limpo || /[<>$;&\n]/.test(limpo) || limpo.split('|').slice(1).some((e) => !soLe(e))) return false;
  return true;
}
const FERRAMENTA_QUE_ESCREVE = /write|edit|create|replace|patch|move|rename|delete|remove|apply/i;
/** Comando composto em que toda parte que cita o plano só lê (`cat plano.html; ls src`). O hub (`agy-hub`) não entra: quem o roda é o orquestrador. */
const leituraDoPlano = (cmd) => !casaLiteral(/\bagy-hub/i, cmd) && (partesDoAgente(cmd).every((p) => !casaSemAspas(MENCIONA_PLANO, p) || soLe(p)) || soLeituras(cmd));
const FERRAMENTA_DE_PASTA = /move|rename|delete|remove/i;

// E4: o gerente da fase roda no hub só `gerente <mae> <fase> status | cutucar dev-N | relancar dev-N` da PRÓPRIA fase
// (ctx.gerente = { mae, fase }). Qualquer outro comando do hub (approve, reject, entregar, retomar, init...) segue negado.
const escaparRe = (t) => String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function hubDoGerente(texto, ctx) {
  if (ctx?.papel !== 'gerente' || !ctx.gerente?.mae || !ctx.gerente?.fase) return false;
  // A vigia espera entre uma consulta e outra: `sleep 60 && <consulta>` numa linha só também vale.
  const m = new RegExp(String.raw`^\s*(?:sleep\s+\d{1,3}s?\s*(?:&&|;)\s*)?${HUB_NO_SHELL.slice(1)}\s+gerente\s+${escaparRe(ctx.gerente.mae)}\s+${escaparRe(ctx.gerente.fase)}\s+(?:status|(?:cutucar|relancar)\s+dev-\d+)${REPO_NO_SHELL}`, 'i').exec(String(texto || ''));
  if (!m) return false;
  // --repo, se vier, é o projeto do contexto (o gerente não aponta o hub para outro repositório).
  const repo = m[1]?.replace(/^(["'])([\s\S]*)\1$/, '$2').replace(/\\ /g, ' ');
  return !(repo && ctx.gerente.repo && norm(repo) !== norm(ctx.gerente.repo));
}
// Git do gerente: só leitura (quem muda estado é o hub: merge, add, commit).
const GIT_LEITURA_GERENTE = /\bgit(?:\.exe)?(?:\s+-C\s+\S+)?\s+(?:status|diff|log|show|ls-files|rev-parse|ls-tree|blame|branch(?:\s+(?:--show-current|--list|--all|--remotes|-[arv]|-vv))+(?=\s*(?:$|[;&|])))\b/i;

// Papéis que só leem: o batedor segue a mesma política do reviewer. O gerente também (escreve só pelas ferramentas de
// arquivo, na área que o hub deu: o run e, no conflito, a integração da fase).
const SO_LEITURA = new Set(['reviewer', 'batedor', 'gerente']);

// Shell do tester pedido fora do kind "execute" (o OpenCode manda o comando no título). Lista de permissão: só passa o que
// este analisador entende por inteiro. Escrita: `mkdir -p`, `tee [-a]` e redirecionamento `>`/`>>`, todos dentro da área de
// escrita do papel (a tmp do run). Comando fora da lista (dd, copy, move, Write, apply_patch...) é negado.
const SO_LEITURA_SHELL = new Set(['ls', 'dir', 'cat', 'head', 'tail', 'echo', 'printf', 'grep', 'wc', 'cut', 'tr', 'diff', 'pwd', 'stat', 'type', 'true', 'false', 'test', '[', 'get-content', 'get-childitem', 'select-string']);
const GIT_LEITURA = new Set(['status', 'diff', 'log', 'show', 'ls-files', 'rev-parse', 'ls-tree']);
// O git aceita abreviar opção longa (--outp= vale --output=), então só passa opção da lista, sem argumento de arquivo.
const GIT_OPCOES_OK = new Set(['--stat', '--name-only', '--name-status', '--oneline', '--no-color', '--cached', '--staged', '--shortstat', '--numstat', '--graph', '--decorate', '--short', '--branch', '--porcelain', '--abbrev-commit', '--', '-n', '-s', '-b', '-sb', '-p', '--patch']);
const gitOpcaoOk = (a) => !a.startsWith('-') || GIT_OPCOES_OK.has(a) || /^-\d+$/.test(a) || /^-n\d+$/.test(a) || /^--(format|pretty)=[^\s]*$/.test(a);
function dentroDe(p, raizes, cwd) {
  const abs = isAbsolute(p) || /^[a-zA-Z]:[\\/]/.test(p) ? p : cwd && resolve(cwd, p);
  return !!abs && raizes.some((r) => dentro(abs, r));
}

/** Pedido de shell do tester: { permitir, regra }. Sem prova de que só escreve na área de escrita, nega. */
function comandoDoTester(cmd, ps, ctx) {
  if (!cmd.trim()) return { regra: 'comando-ilegivel' };
  const negado = NEGAR_COMANDO.find((r) => casaLiteral(r, cmd));
  const indireto = indirecaoDeAgente(cmd);
  if (indireto) return { regra: `comando-indireto:${indireto}` };
  if (negado) return { regra: `comando-proibido:${negado.source.slice(0, 40)}` };
  if (casaLiteral(CRIAR_LINK, cmd)) return { regra: 'criar-link-proibido' };
  const toks = lexar(cmd);
  if (!toks) return { regra: 'tester-comando-nao-analisavel' };
  if (toks.some((t) => t.p?.startsWith('~'))) return { regra: 'tester-home-nao-permitido' }; // o shell expande ~ para o home
  const escrita = ctx.escrita || [];
  const cwd = typeof ctx.cwd === 'string' && ctx.cwd ? ctx.cwd : null;
  let gravou = false;
  let seg = [];
  const confere = () => {
    const palavrasSeg = seg.filter((t) => t.p !== undefined).map((t) => t.p);
    seg = [];
    if (!palavrasSeg.length) return null;
    const nome = palavrasSeg[0].replace(/^.*[\\/]/, '').replace(/\.exe$/i, '').toLowerCase();
    const args = palavrasSeg.slice(1);
    if (nome === 'adb') return null; // roda no aparelho
    // Argumento que parece caminho (absoluto, drive, com barra ou ponto inicial) tem de estar na área de leitura ou escrita.
    const area = [...(ctx.leitura || []), ...escrita];
    const pareceCaminho = (a) => !a.startsWith('-') && (isAbsolute(a) || /^[a-zA-Z]:/.test(a) || a.includes('/') || a.startsWith('.'));
    if (!['echo', 'printf', 'mkdir', 'tee'].includes(nome) && args.some((a) => pareceCaminho(a) && !dentroDe(a, area, cwd))) return 'tester-argumento-fora-da-area';
    if (nome === 'mkdir') {
      if (args.filter((a) => a.startsWith('-')).some((a) => a !== '-p') || args.some((a) => a.startsWith('--'))) return 'tester-mkdir-opcao';
      const alvos = args.filter((a) => !a.startsWith('-'));
      if (!alvos.length || !alvos.every((a) => dentroDe(a, escrita, cwd))) return 'tester-escreve-fora-da-tmp';
      gravou = true; return null;
    }
    if (nome === 'tee') {
      if (args.filter((a) => a.startsWith('-')).some((a) => a !== '-a')) return 'tester-tee-opcao';
      const alvos = args.filter((a) => !a.startsWith('-'));
      if (!alvos.length || !alvos.every((a) => dentroDe(a, escrita, cwd))) return 'tester-escreve-fora-da-tmp';
      gravou = true; return null;
    }
    if (nome === 'node') return args.some((a) => /^-(e|p|-eval|-print|-input-type)\b/.test(a) || a === '-') ? 'tester-node-inline' : null;
    if (nome === 'npm') return args[0] === 'test' ? null : 'tester-comando-fora-da-lista';
    if (nome === 'git') return GIT_LEITURA.has(args[0]) && args.slice(1).every(gitOpcaoOk) ? null : 'tester-comando-fora-da-lista';
    if (nome === 'find') return args.some((a) => /^-(delete|exec|execdir|ok|okdir|fprint\w*|fls)$/.test(a)) ? 'tester-find-escreve' : null;
    return SO_LEITURA_SHELL.has(nome) ? null : 'tester-comando-fora-da-lista';
  };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.p !== undefined) { seg.push(t); continue; }
    if (SEPARADOR.has(t.op) || t.op === '(' || t.op === ')') { if (t.op === '(' || t.op === ')') return { regra: 'tester-subshell' }; const r = confere(); if (r) return { regra: r }; continue; }
    const alvo = toks[i + 1];
    if (t.op === '>' || t.op === '>>') {
      if (alvo?.p === undefined) return { regra: 'tester-redirecionamento-ilegivel' };
      if (!DESTINO_NULO.test(alvo.p)) { if (!dentroDe(alvo.p, escrita, cwd)) return { regra: 'tester-escreve-fora-da-tmp' }; gravou = true; }
      i++; continue;
    }
    // 2>&1 e >&2: só duplicar descritor numérico
    if (t.op === '>&') { if (alvo?.p === undefined || !/^\d$/.test(alvo.p)) return { regra: 'tester-redirecionamento-proibido' }; i++; continue; }
    if (t.op === '<') { if (alvo?.p === undefined || !dentroDe(alvo.p, [...(ctx.leitura || []), ...escrita], cwd)) return { regra: 'tester-entrada-fora-da-area' }; i++; continue; }
    return { regra: 'tester-redirecionamento-proibido' }; // >|, &>, &>>
  }
  const r = confere();
  if (r) return { regra: r };
  const area = [...(ctx.leitura || []), ...escrita];
  if (!ps.length || !ps.every((p) => area.some((r2) => dentro(p, r2)))) return { regra: 'tester-caminho-fora-da-area' };
  return { permitir: true, regra: gravou ? 'tester-shell-na-tmp' : 'tester-shell-leitura' };
}

// Invólucros de shell: o script vem num elemento do array (bash -lc '<script>', cmd /c '<script>', powershell -Command '<script>').
const SHELL_BIN = /(?:^|[\\/])(?:bash|sh|zsh|dash|ksh|fish|cmd|powershell|pwsh)(?:\.exe)?$/i;
const SHELL_FLAG = /^(?:-\w*c\w*|\/[a-z]*c[a-z]*|-command|-encodedcommand|-c)$/i;

/** Texto do comando para a política: array vira palavras separadas por espaço; invólucro de shell soma o script. */
function textoDoComando(v) {
  if (!Array.isArray(v)) return String(v ?? '');
  const itens = v.map((x) => (Array.isArray(x) ? textoDoComando(x) : String(x ?? '')));
  const juntado = itens.join(' ');
  if (itens.length > 1 && SHELL_BIN.test(itens[0])) {
    const i = itens.findIndex((x, k) => k > 0 && SHELL_FLAG.test(x));
    // O script é tudo depois da opção de comando; nega se a forma juntada ou o script (sozinho) casar.
    if (i > 0 && i < itens.length - 1) return `${juntado}\n${itens.slice(i + 1).join(' ')}`;
  }
  return juntado;
}

function comando(tc) {
  const a = tc.rawInput || tc.args || {};
  const base = a.CommandLine ?? a.command ?? a.Command ?? a.cmd ?? a.argv;
  // { command: 'git', args: ['push'] }: o programa e os argumentos vêm separados.
  if (base !== undefined && !Array.isArray(base) && Array.isArray(a.args)) return textoDoComando([base, ...a.args]);
  return textoDoComando(base ?? a.args ?? '');
}

// Ferramentas do Claude Code e do Codex sem efeito em arquivo nem processo que o orquestrador usa (além de leitura, shell, escrita e MCP, tratados à parte).
const FERRAMENTA_CONHECIDA_ORQ = /^(Skill|SlashCommand|AskUserQuestion|Cron(Create|Delete|List)|ScheduleWakeup|Monitor|PushNotification|EnterWorktree|ExitWorktree|Task(Create|Get|List|Update|Output|Stop)?|SendMessage|ListAgents|TodoWrite|WebSearch|WebFetch|search_web|write_stdin|view_image|ToolSearch|NotebookRead|ListMcpResources|ReadMcpResource|Read|Glob|Grep|LS)$/i;
const CANAL_BATUTA = /^(?:mcp__)?(?:batuta(?:__|[_/:.]))?(entregar_resultado|reportar_bloqueio|remover_arquivos|reportar_reproducao)$/i;
// O título sozinho em nome direto do agy só vale fora de escrita/shell; `name` com prefixo mcp_/mcp: segue o caminho MCP de sempre.
const ESCRITA_OU_SHELL = new Set(['edit', 'move', 'delete', 'execute']);
const textoDoPedidoDireto = (nome, titulo) => (analisarNomeDiretoAgy(nome) ? nome : titulo);
const podeExcecaoResultado = (kind, nome) => !(kind === 'move' || kind === 'delete' || FERRAMENTA_DE_PASTA.test(nome)) && (!nome || /write|edit|create|replace|patch/i.test(nome));

/**
 * W7: o papel orquestrador tem a MESMA política dos hooks do Claude (guard-orquestrador e guard-bash), em qualquer harness. Não
 * passa pela lista de comandos dos agentes (ele roda git e o hub): vale só o que é do hub e do dono (politica-orq.mjs), o
 * segredo do Estúdio e do portal, e a escrita fora do que o papel pode. `ctx.raiz` é o projeto adotado (sem ele, sobe do cwd; fora de projeto adotado, como no hook, só vale o limite da persona).
 */
function decidirOrquestrador(req, ctx, { tc, nome, titulo, kind, ps, crus = ps }) {
  const cwd = typeof ctx.cwd === 'string' && ctx.cwd ? ctx.cwd : null;
  const raiz = ctx.raiz || (cwd ? raizAdotada(cwd) : null);
  const saida = (decisao, regra, alvo, motivo = null) => {
    const opts = req.options || [];
    const quer = decisao === 'permitir' ? /allow_once/ : /reject_once/;
    const opt = opts.find((o) => quer.test(o.kind || '')) || opts.find((o) => (decisao === 'permitir' ? /allow/ : /reject|deny/).test(`${o.kind} ${o.optionId}`));
    return { decisao, regra, ferramenta: nome || titulo || kind, alvo, optionId: opt?.optionId ?? null, ...(motivo ? { motivo } : {}) };
  };
  const pedidoDireto = nomeDiretoDoPedido(nome, titulo);
  if (pedidoDireto.conflito) return saida('negar', 'mcp-nome-conflitante', nome || titulo);
  const direto = pedidoDireto.nome;
  if (CANAL_BATUTA.test(titulo.replace(/^MCP Tool\s*/i, '')) || CANAL_BATUTA.test(nome)) return saida('permitir', 'canal-batuta', nome);
  if (direto && !ESCRITA_OU_SHELL.has(kind) && ehCanalBatutaDireto(textoDoPedidoDireto(nome, titulo))) return saida('permitir', 'canal-batuta', nome);
  if (ps.some((p) => ehSegredo(p, cwd))) return saida('negar', 'arquivo-com-segredo', ps.join(', '));
  if (kind === 'execute' || /run_command|execute|shell/i.test(nome)) {
    const cmd = comando(tc);
    // O segredo vale também fora de projeto adotado e antes das regras do dono: é o mesmo que a leitura de arquivo já nega.
    const segredo = casaLiteral(SEGREDO_NO_COMANDO, cmd) ? 'o comando alcança um segredo que nenhum papel lê (token do Estúdio ou do portal, chave dos avisos, senha do servidor do OpenCode no ambiente dos processos).' : leituraAmplaDoHub(cmd);
    const motivo = !cmd.trim() ? 'comando ilegível' : segredo || (!raiz ? null : shellDoOrquestrador({ cmd, raiz, cwd: cwd || raiz, sempre: true }));
    return saida(motivo ? 'negar' : 'permitir', motivo ? 'orquestrador-shell' : 'orquestrador-liberado', cmd.slice(0, 300), motivo);
  }
  // Ferramenta de servidor MCP (o canal batuta confere cada caminho no hub; o navegador): vale o que o config do orquestrador liberou.
  if (/^MCP Tool\b/i.test(titulo) || /^mcp[_:]/i.test(nome) || /^mcp__/i.test(titulo) || (!ESCRITA_OU_SHELL.has(kind) && !!direto)) return saida('permitir', 'orquestrador-mcp', nome || titulo);
  // Escrita: ferramenta de arquivo (kind) ou nome de ferramenta que escreve COM caminho; sem caminho (CronCreate...) não é escrita de arquivo.
  const escreve = kind === 'edit' || kind === 'move' || kind === 'delete' || (ps.length > 0 && FERRAMENTA_QUE_ESCREVE.test(nome));
  if (escreve) {
    const entrada = tc.rawInput || tc.args || {};
    if (!ps.length) return saida('negar', 'orquestrador-escrita-sem-caminho', '');
    // O limite da persona (escreve:/nunca:: nunca src/**, tests/**, ADR, arquitetura, VISION.md) vale primeiro, como para os outros papéis.
    // No modo livre, ligado pelo dono, ele não vale: ficam as regras do hub e do dono, logo abaixo.
    if (!modoLivre(raiz) && ps.some((p) => violaLimite('orquestrador', p, cwd || raiz))) return saida('negar', 'limite-do-papel', ps.join(', '));
    // Cada caminho como o pedido o escreveu (sem arrumar `..` pelo texto nem juntar repetidos): a regra de atalhos anda o caminho no disco.
    const absoluto = (p) => isAbsolute(p) || /^[a-zA-Z]:[\\/]/.test(p);
    for (const p of raiz ? crus : []) { // sem projeto adotado só vale o limite da persona (o hook também deixa passar)
      const motivo = escritaDoOrquestrador({ abs: cwd && !absoluto(p) ? resolve(cwd, p) : resolve(p), cru: cwd && !absoluto(p) ? `${cwd}/${p}` : p, raiz, ferramenta: nome, entrada, sempre: true });
      if (motivo) return saida('negar', 'orquestrador-escrita', ps.join(', '));
    }
    return saida('permitir', 'orquestrador-liberado', ps.join(', ')); // escrita dentro do que o papel pode
  }
  // Falha fechada (W9): o que não é leitura, busca, rede, MCP nem shell que a política leu só passa se for uma ferramenta conhecida e sem
  // efeito em arquivo (agendar, perguntar, tarefa, skill...). Ferramenta desconhecida é negada: sem a sandbox (Windows) a ponte é a única trava.
  if (['read', 'search', 'fetch', 'think', 'switch_mode'].includes(kind) || FERRAMENTA_CONHECIDA_ORQ.test(nome || titulo)) return saida('permitir', 'orquestrador-liberado', ps.join(', '));
  return saida('negar', 'orquestrador-ferramenta-desconhecida', nome || titulo || kind);
}

function hostDe(url) {
  try { return new URL(url).hostname; } catch { return null; }
}

/**
 * @param {object} req params do session/request_permission
 * @param {object} ctx { papel, cwd?: string, leitura: string[], escrita: string[], mcp: string[], rede: string[] }
 *   cwd: pasta de trabalho da sessão do agente; caminho relativo do pedido resolve contra ela.
 * @returns {{ decisao: 'permitir'|'negar', regra: string, ferramenta: string, alvo: string, optionId: string|null }}
 */
export function decidir(req, ctx) {
  const tc = req.toolCall || {};
  const nome = String(tc.name || '');
  const titulo = String(tc.title || '');
  const kind = String(tc.kind || '');
  const crus = caminhosCrus(tc);
  const ps = caminhos(tc, typeof ctx.cwd === 'string' && ctx.cwd ? ctx.cwd : null);
  if (ctx.papel === 'orquestrador') return decidirOrquestrador(req, ctx, { tc, nome, titulo, kind, ps, crus });
  const pedidoDireto = nomeDiretoDoPedido(nome, titulo);
  if (pedidoDireto.conflito) {
    const opcoes = req.options || [];
    const opt = opcoes.find((o) => /reject_once/.test(o.kind || '')) || opcoes.find((o) => /reject|deny/.test(`${o.kind} ${o.optionId}`));
    return { decisao: 'negar', regra: 'mcp-nome-conflitante', ferramenta: nome || titulo || kind, alvo: nome || titulo, optionId: opt?.optionId ?? null };
  }
  let decisao = 'negar';
  let regra = 'padrao-negar';
  let shellRestrito = false;
  let motivoDaRegra = ''; // o porquê específico da negação, quando o texto genérico da regra enganaria o agente
  let alvo = ps.join(', ');
  const proprioRun = podeExcecaoResultado(kind, nome) && ehResultadoProprio(ctx, ps, crus);

  const regexCanal = /^(?:mcp__)?(?:batuta(?:__|[_/:.]))?(entregar_resultado|reportar_bloqueio|remover_arquivos|reportar_reproducao)$/i;
  const tituloCanal = titulo.replace(/^MCP Tool\s*/i, '');
  const canalAntigo = regexCanal.test(tituloCanal) || regexCanal.test(nome);
  const direto = pedidoDireto.nome;
  const canalDireto = !ESCRITA_OU_SHELL.has(kind) && !!direto && ehCanalBatutaDireto(textoDoPedidoDireto(nome, titulo));
  if (canalAntigo || canalDireto) {
    decisao = 'permitir'; regra = 'canal-batuta';
    alvo = canalAntigo ? (regexCanal.test(tituloCanal) ? tituloCanal : nome) : textoDoPedidoDireto(nome, titulo);
  }

  // agy/OpenCode: título "MCP Tool ..." ou nome mcp_/mcp:. Claude Code: título "mcp__<servidor>__<ferramenta>" (sem name).
  const mcpClaude = /^mcp__((?:[^_]|_(?!_))+)__/i.exec(titulo) || /^mcp__((?:[^_]|_(?!_))+)__/i.exec(nome);
  const ehMcp = /^MCP Tool\b/i.test(titulo) || /^mcp[_:]/i.test(nome) || !!mcpClaude || (!ESCRITA_OU_SHELL.has(kind) && !!direto);
  if (regra === 'canal-batuta') {
    // As ferramentas do canal são necessárias para qualquer papel, mesmo sem MCPs configurados.
  } else if (ehMcp) {
    const ferramenta = titulo.replace(/^MCP Tool\s*/i, '') || nome;
    alvo = ferramenta;
    const norm1 = (s) => String(s).toLowerCase().replace(/[-_\s]+/g, '');
    if (!ctx.mcp?.length) { regra = 'mcp-nao-liberado-para-papel'; }
    else if (direto && !ctx.mcp.some((m) => norm1(m) === norm1(direto.servidor))) { regra = 'mcp-nao-liberado-para-papel'; }
    else if (mcpClaude && !ctx.mcp.some((m) => norm1(m) === norm1(mcpClaude[1]))) { regra = 'mcp-nao-liberado-para-papel'; }
    else {
      const a = tc.rawInput || tc.args || {};
      const url = a.url || a.URL;
      if (url && !(ctx.rede || []).includes(hostDe(url))) { regra = 'mcp-url-fora-da-rede-permitida'; alvo = url; }
      else { decisao = 'permitir'; regra = 'mcp-do-papel'; }
    }
  } else if (kind === 'execute' || /run_command|execute|shell/i.test(nome)) {
    const cmd = semCelular(comando(tc)); // o que roda no aparelho não é comando desta máquina
    alvo = comando(tc).slice(0, 300);
    // FIND_APAGA já lê as aspas: no texto sem elas, o `{2,3}` de um `grep` pareceria uma expansão.
    const correspondencias = NEGAR_COMANDO.filter((r) => (r === FIND_APAGA ? r.test(cmd) : casaLiteral(r, r === APAGAR ? semApagarRascunho(cmd, ctx) : cmd)));
    const indireto = indirecaoDeAgente(cmd);
    const unicaNegacaoRede = correspondencias.length > 0 && correspondencias.every((r) => r === BLOQUEAR_REDE);
    const dockerCompose = casaLiteral(/(?:^|[;&|()]\s*)(?:docker\s+compose|docker-compose)\b/i, cmd);
    if (!cmd.trim()) regra = 'comando-ilegivel';
    else if (indireto) regra = `comando-indireto:${indireto}`;
    else if (leituraAmplaDoHub(cmd)) regra = 'pasta-do-hub-protegida';
    else if (casaLiteral(CRIAR_LINK, cmd)) regra = 'criar-link-proibido';
    else if (dockerCompose && ctx.docker !== true) regra = 'docker-desligado';
    else if (SO_LEITURA.has(ctx.papel) && casaLiteral(/\b(npm|pnpm|yarn)\s+(i|install|add)\b/i, cmd)) regra = 'reviewer-nao-instala';
    else if (SO_LEITURA.has(ctx.papel) && escrevePorShell(cmd, nome) && !gravaSoNoRascunho(cmd, ctx, (p) => escrevePorShell(p, nome))) regra = 'reviewer-nao-escreve-por-shell';
    else if (ctx.papel === 'gerente' && casaLiteral(/\bgit(?:\.exe)?\b/i, cmd) && !GIT_LEITURA_GERENTE.test(cmd)) regra = 'gerente-git-so-leitura';
    else if (ctx.papel === 'gerente' && casaLiteral(/\bagy-hub\b/i, cmd) && !hubDoGerente(cmd, ctx)) regra = 'gerente-hub-fora-da-lista';
    else if (unicaNegacaoRede && comandoDeRedeLocal(cmd, { rede: ctx.rede, cwd: ctx.cwd }).ok) { decisao = 'permitir'; regra = 'rede-local'; }
    else if (correspondencias.length) regra = `comando-proibido:${correspondencias[0].source.slice(0, 40)}`;
    else if (regraDeTestePesado(cmd)) regra = regraDeTestePesado(cmd);
    else { decisao = 'permitir'; regra = 'comando-liberado'; }
  } else if (kind === 'other' && typeof (tc.rawInput || {}).parentDir === 'string') {
    // OpenCode: acesso a pasta fora da pasta de trabalho (ex.: SPEC e resultado.json no repo principal).
    // Libera só dentro do que o papel pode ler ou escrever; a leitura e a escrita em si são pedidas de novo depois.
    const area = [...(ctx.leitura || []), ...(ctx.escrita || [])];
    if (ps.length && ps.every((p) => area.some((r) => dentro(p, r)))) { decisao = 'permitir'; regra = 'pasta-externa-no-projeto'; }
    else regra = 'pasta-externa-fora-do-projeto';
  } else if (kind === 'delete' || /delete|remove/i.test(nome)) {
    regra = 'apagar-proibido';
  } else if (ps.some((p) => ehSegredo(p, ctx.cwd))) {
    regra = 'arquivo-com-segredo';
  } else if (kind === 'read' || kind === 'search' || /read|list|grep|find|view/i.test(nome)) {
    if (ps.length && ps.every((p) => (ctx.leitura || []).some((r) => dentro(p, r)) || saidaDoHarness(p, ctx.cwd))) { decisao = 'permitir'; regra = 'leitura-no-projeto'; }
    else if (!ps.length) { decisao = 'permitir'; regra = 'leitura-sem-caminho'; }
    else regra = 'leitura-fora-do-projeto';
  } else if (kind === 'edit' || kind === 'move' || /write|edit|create|replace/i.test(nome)) {
    // O resultado.json do próprio run passa mesmo fora do limite da persona; link simbólico ou `..` nele continua negado.
    const resultadoSuspeito = !!ctx.runDir && ps.some((p) => ehNomeDoResultadoDoRun(p, ctx.runDir)
      && (crus.some(temTravessia) || !ehResultadoDoProprioRun(p, ctx.runDir, { travessia: temTravessia(p) })));
    if (resultadoSuspeito) regra = 'escrita-fora-da-area-do-papel';
    else if (ps.length && (ps.every((p) => (ctx.escrita || []).some((r) => dentro(p, r))) || proprioRun)) { decisao = 'permitir'; regra = 'escrita-na-area-do-papel'; }
    else regra = 'escrita-fora-da-area-do-papel';
    // E4: o gerente que edita a integração da fase não toca SPEC, tarefas nem teste alheio, e no conflito só os arquivos em conflito.
    const g = ctx.papel === 'gerente' && decisao === 'permitir' ? ctx.gerente : null;
    if (g?.raiz) {
      const barrado = ps.filter((p) => dentro(p, g.raiz)).map((p) => ({ p, motivo: motivoDeNegar(relativo(g.raiz, p), g) })).find((x) => x.motivo);
      if (barrado) { decisao = 'negar'; regra = 'gerente-escrita-barrada'; }
    }
  } else if (kind === 'fetch' || /search_web|read_url|fetch/i.test(nome)) {
    const a = tc.rawInput || tc.args || {};
    const url = a.Url || a.url;
    if (/search_web/i.test(nome)) { decisao = 'permitir'; regra = 'busca-web'; }
    else if (url && (ctx.rede || []).includes(hostDe(url))) { decisao = 'permitir'; regra = 'url-na-rede-permitida'; }
    else regra = 'rede-fora-da-allowlist';
    alvo = url || alvo;
  }

  // Pedido de shell do tester que não veio como "execute" (OpenCode): o texto do comando está no título.
  if (decisao === 'negar' && regra === 'padrao-negar' && ctx.papel === 'tester' && (kind === 'other' || kind === '')) {
    const texto = [nome, titulo].sort((a, b) => b.length - a.length)[0];
    const doAparelho = semCelular(texto);
    const r = comandoDoTester(doAparelho, doAparelho === texto ? ps : [...(ctx.leitura || [])].slice(0, 1), ctx);
    shellRestrito = true; // aqui o shell é por lista de permissão, e a recusa diz isso
    regra = r.regra;
    if (r.permitir) decisao = 'permitir';
    alvo = texto.slice(0, 300);
  }

  // Leitura pelo shell vale o mesmo que pela ferramenta: dentro do que o papel pode ler. O Codex lê quase tudo com `cat`.
  if (decisao === 'permitir' && regra !== 'canal-batuta' && comando(tc) && Array.isArray(ctx.leitura) && ctx.leitura.length) {
    const lido = leituraFora(comando(tc), { areas: [...ctx.leitura, ...(ctx.escrita || []), ctx.runDir], cwd: ctx.cwd || process.cwd() });
    if (lido) { decisao = 'negar'; regra = 'leitura-fora-do-projeto'; motivoDaRegra = `o comando lê ${lido}, fora do projeto: leia só dentro de ${ctx.leitura.join(', ')}.`; }
  }

  // O canal do hub e as leituras seguem; escrever no plano.html é do hub, de qualquer papel.
  if (decisao === 'permitir' && regra !== 'canal-batuta') {
    const alvos = ps.map(caminhoDoPlano);
    const escreve = kind === 'edit' || kind === 'move' || kind === 'delete' || FERRAMENTA_QUE_ESCREVE.test(nome);
    const mexeEmPasta = kind === 'move' || kind === 'delete' || FERRAMENTA_DE_PASTA.test(nome);
    const doArquivo = escreve && alvos.some((x) => PLANO_ARQUIVO.test(x) || (mexeEmPasta && PLANO_PASTA.test(x)));
    // Shell (kind execute, ou o texto do pedido do tester/OpenCode): o que cita o plano só passa se for uma leitura simples.
    const textoDoPedido = comando(tc) || (kind === 'read' || kind === 'search' ? '' : [nome, titulo].sort((x, y) => y.length - x.length)[0]);
    const ehSaude = (x) => HUB_DO_TESTER.test(x.replace(/\s+2>&1\s*$/, ''));
    const barra = (x) => (casaSemAspas(MENCIONA_PLANO, x) || casaLiteral(/\bagy-hub/i, x)) && !LEITURA_UNICA.test(x) && !leituraDoPlano(x) && !ehSaude(x) && !hubDoGerente(x, ctx);
    // O health junto de outros comandos (`... saude x; ls tests`): cada parte que roda por si é julgada sozinha.
    const saudeComOutros = (x) => { const partes = partesDoAgente(x); return partes.length > 1 && partes.some(ehSaude) && !partes.some(barra); };
    const doShell = !!textoDoPedido && barra(textoDoPedido) && !saudeComOutros(textoDoPedido);
    if (doArquivo || doShell) {
      decisao = 'negar'; regra = 'plano-protegido';
      // Nada do plano no comando, só o próprio worktree junto de um `..` (um `cat <<EOF` com `import '../../src/x.mjs'`): o texto da regra não ajudava.
      const semWorktree = textoDoPedido.replace(/\.agy-sdlc[\\/]+wt[\\/]/gi, '');
      if (!doArquivo && semWorktree !== textoDoPedido && !casaSemAspas(MENCIONA_PLANO, semWorktree) && !casaLiteral(/\bagy-hub/i, semWorktree)) motivoDaRegra = 'o comando cita o seu worktree (.agy-sdlc/wt) e também um caminho com "..", e o hub não consegue provar que ele fica dentro do worktree. Para gravar arquivo, mesmo com "../" no conteúdo, use a ferramenta de escrita de arquivo; para rodar comando, use caminhos sem "..".';
    }
  }

  // E5/T1: o limite da persona (escreve:/nunca: do frontmatter) soma aos freios acima, que vencem na regra citada
  // (inclusive plano-protegido); vale só para escrita por ferramenta de arquivo, dentro da pasta de trabalho do agente.
  const escritaDeArquivo = kind === 'edit' || kind === 'move' || (!['read', 'search', 'execute', 'delete', 'fetch'].includes(kind) && /write|edit|create|replace/i.test(nome));
  if (decisao === 'permitir' && escritaDeArquivo && regra !== 'canal-batuta') {
    const cwdLimite = typeof ctx.cwd === 'string' && ctx.cwd ? ctx.cwd : null;
    // E5/T7: a pasta da suíte de aceite vem do team.json (ctx.qualidadePasta): o papel qualidade escreve nela mesmo que difira do padrão da persona.
    const extra = ctx.papel === 'qualidade' && ctx.qualidadePasta ? [`${String(ctx.qualidadePasta).replace(/\/+$/, '')}/**`] : [];
    if (!proprioRun && ps.some((p) => violaLimite(ctx.papel, p, cwdLimite, extra, Array.isArray(ctx.gerados) ? ctx.gerados : []))) { decisao = 'negar'; regra = 'limite-do-papel'; }
  }

  // E5/T7: a pasta da suíte de aceite (team.json → qualidade.pasta) só o papel qualidade escreve; o dev nunca (por ferramenta de arquivo ou por shell
  // que escreve). Dinâmica: o caminho vem do projeto. A leitura segue livre.
  if (decisao === 'permitir' && regra !== 'canal-batuta' && ctx.papel !== 'qualidade' && typeof ctx.qualidadePasta === 'string' && ctx.qualidadePasta) {
    const pasta = ctx.qualidadePasta.split('\\').join('/').replace(/^\.\//, '').replace(/\/+$/, '').toLowerCase();
    const esc = pasta.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(^|/)${esc}(/|$)`);
    const reShell = new RegExp(`(^|[^\\w.-])${esc}(/|[^\\w.-]|$)`); // no texto de um comando a pasta vem depois de espaço, aspas ou =
    const naPasta = (x) => re.test(String(x).split('\\').join('/').replace(/::\$data.*$/i, '').replace(/[ .]+$/, '').toLowerCase());
    const escreveAceite = (kind === 'edit' || kind === 'move' || kind === 'delete' || FERRAMENTA_QUE_ESCREVE.test(nome)) && ps.some((p) => naPasta(posix.normalize(String(p).split('\\').join('/'))));
    const textoAceite = semCelular(comando(tc)); // o que roda no aparelho não grava aqui
    // Por shell conta o destino da gravação: rodar a suíte da pasta e guardar o log fora dela passa (o tester do e2e sem app faz
    // isso). Destino que não dá para ler por inteiro nega, como antes (shell-destinos.mjs).
    const cita = (x) => reShell.test(x.split('\\').join('/').toLowerCase());
    // O executor de teste também grava sem `>`, pela opção dele.
    const saidaDoExecutor = [...String(textoAceite || '').matchAll(/--(?:outputFile|cacheDirectory)(?:=|\s+)(?:"([^"]*)"|'([^']*)'|([^\s"';&|]+))/g)].some((m) => naPasta(posix.normalize((m[1] ?? m[2] ?? m[3]).split('\\').join('/'))));
    // Parte que grava sem citar a pasta só entra se o destino estiver disfarçado (`ac\eite`, `ac*`, variável).
    const shellAceite = !!textoAceite && cita(textoAceite) && partesDoAgente(textoAceite).some((p) => (cita(p) || /[\\*?[\]{}$`]/.test(p)) && escrevePorShell(p, nome) && gravaNaPastaPorShell(p, naPasta, { codigoLe: codigoSoLe }));
    if (escreveAceite || shellAceite || saidaDoExecutor) {
      decisao = 'negar'; regra = 'aceite-protegido';
      if ((shellAceite || saidaDoExecutor) && !escreveAceite) motivoDaRegra = `o comando cita a pasta da suíte de aceite (${ctx.qualidadePasta}) e grava algo, e o hub não conseguiu confirmar que o destino da gravação fica fora dela. Rodar e ler os testes da pasta pode; gravar nela não. Use só o comando de teste e o log, com o destino por extenso em caminho absoluto fora da pasta (sem curinga, comentário, bloco nem substituição de comando), ou faça a gravação em comando separado, sem citar a pasta.`;
    }
  }

  // W7: nenhum papel de agente escreve na pasta de controle do hub (team.json, registros): uma chave do dono mudada num worktree
  // entraria na branch pelo merge. O segmento `wt` logo depois dela é só o caminho do worktree do próprio agente e não conta.
  if (decisao === 'permitir' && regra !== 'canal-batuta') {
    const naPasta = (x) => /(^|\/)\.agy-sdlc(\/(?!wt(\/|$))|$)/.test(String(x).split('\\').join('/').replace(/::\$data.*$/i, '').replace(/[ .]+$/, '').toLowerCase());
    const escreveNela = (kind === 'edit' || kind === 'move' || kind === 'delete' || FERRAMENTA_QUE_ESCREVE.test(nome)) && ps.some((p) => naPasta(posix.normalize(String(p).split('\\').join('/'))));
    if (escreveNela) { decisao = 'negar'; regra = 'controle-do-hub-protegido'; }
  }

  // E5/T5: docs/arquitetura/** só o arquiteto escreve (e só no estágio dele), por ferramenta de arquivo ou por shell que escreve.
  // Rede de segurança para o papel cuja persona não traga `nunca:`; a leitura segue livre.
  if (decisao === 'permitir' && regra !== 'canal-batuta' && ctx.papel !== 'arquiteto') {
    const noArq = (x) => /(^|\/)docs\/arquitetura(\/|$)/.test(String(x).split('\\').join('/').replace(/::\$data.*$/i, '').replace(/[ .]+$/, '').toLowerCase());
    const escreveArq = (kind === 'edit' || kind === 'move' || kind === 'delete' || FERRAMENTA_QUE_ESCREVE.test(nome)) && ps.some((p) => noArq(posix.normalize(String(p).split('\\').join('/'))));
    const textoArq = comando(tc);
    const shellArq = !!textoArq && /docs[\\/]+arquitetura/i.test(textoArq) && escrevePorShell(textoArq, nome);
    if (escreveArq || shellArq) { decisao = 'negar'; regra = 'arquitetura-protegida'; }
  }

  const opts = req.options || [];
  const quer = decisao === 'permitir' ? /allow_once/ : /reject_once/;
  const opt = opts.find((o) => quer.test(o.kind || '')) || opts.find((o) => (decisao === 'permitir' ? /allow/ : /reject|deny/).test(`${o.kind} ${o.optionId}`));
  return { decisao, regra, ferramenta: nome || titulo || kind, alvo, optionId: opt?.optionId ?? null, ...(decisao === 'negar' && shellRestrito ? { shellRestrito } : {}), ...(decisao === 'negar' && motivoDaRegra ? { motivo: motivoDaRegra } : {}) };
}
