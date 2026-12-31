// Camada 1 do "só o dono" (D-36), por trechos do comando. Lê o comando como o shell o lê (aspas, barra, $(...), crase,
// here-doc, comentário) e olha só os trechos que importam: quem chama o hub e quem pode montar uma chamada ao hub.
// - Literal entre aspas (`--motivo "teto=3 e node -e"`, mensagem de commit, corpo de here-doc de um `cat`) é dado: não é
//   indireção. Um trecho `git commit` que cita `hub/lib` ou `agy-hub` na mensagem passa.
// - Trecho que chama o hub com subcomando do dono (retomar, entregar, freios, autonomia, batedor, intent, conta-e2e, fundacao, descartar) não
//   leva expansão que o hook não resolve ($VAR, $(...), crase, curinga, chave). Trecho do hub sem subcomando do dono
//   (status, stage, approve...) aceita `$s`, `"$PWD"`, `$(pwd)`.
// - Mexer na marca AGY_SDLC_ORQ, montar o nome do comando por variável junto de palavra do dono, shell -c / eval / pipe em
//   shell / código inline que cita o hub: negado.
// Não é sandbox: o que o hook não vê (script em arquivo) a camada 2 (marca nas libs) e o guard de Write/Bash cobrem em parte.
import { normalizarShell } from '../hub/lib/shell-literal.mjs';

export const SUBS_DO_DONO = ['retomar', 'entregar', 'freios', 'autonomia', 'batedor', 'intent', 'conta-e2e', 'fundacao', 'descartar', 'team', 'mcp'];

const CITA = /agy-hub|\bHUB\b|AGY_SDLC_ORQ|retomar\.mjs/;
const CITA_LIB = /hub[\\/]+lib\b/;
const OWNER = /\b(entregar|retomar|autonomia|conta-e2e|freios|intent|batedor|fundacao|descartar|team)\b|--(confirmado|dono|modo|livre|seed|aprovar|responder|commitar|limites|protegidos|usuario-env|senha-env|remover|refazer-revisao)\b/;
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh', 'fish', 'cmd', 'powershell', 'pwsh']);
const INTERP = new Set(['node', 'nodejs', 'python', 'py', 'deno', 'bun', 'perl', 'ruby', 'php']);
const INDIR = new Set(['eval', 'source', '.', 'exec', 'alias', 'function', 'iex', 'invoke-expression', 'start-process', 'saps', 'invoke-command', 'icm', 'xargs', 'env', 'base64', 'certutil', 'openssl', 'command', 'builtin']);
const PREFIXOS = new Set(['sudo', 'nohup', 'time', 'nice', 'call', 'start', '!', '{', '}', 'do', 'then', 'else', 'elif', 'if', 'while', 'until', 'done', 'fi']);
// Quem pode citar a marca AGY_SDLC_ORQ sem mexer nela (leitura e texto).
const LE_MARCA = new Set(['git', 'echo', 'printf', 'cat', 'grep', 'rg', 'findstr', 'select-string', 'sls', 'gh', 'write-output', 'write-host', 'type', 'get-content', 'gc', 'head', 'tail']);
const WEB = new Set(['curl', 'wget', 'irm', 'iwr', 'invoke-webrequest', 'invoke-restmethod', 'http', 'https', 'xh']);
const LOCAL = /127\.0\.0\.1|localhost|\[::1\]|0\.0\.0\.0/i;
const FLAG_SHELL_C = /^(-\w*c\w*|-command|-encodedcommand|-e|\/c|\/k)$/i;
const FLAG_INLINE = /^(-e|-c|-p|--eval|--print)$/;

const nomeDe = (w) => (w ? w.litN.replace(/^.*[\\/]/, '').replace(/\.(exe|cmd|bat|ps1)$/i, '').toLowerCase() : '');
const interp = (n) => INTERP.has(n.replace(/[\d.]+$/, ''));
const ehPalavraHub = (w) => /^[^\s]*agy-hub(\.mjs)?$/i.test(w.litN) || /^[^\s]*agy-hub(\.mjs)?$/i.test(w.lit) || w.litN === 'HUB';
// Caminho com espaço (pasta "Área de trabalho", "Program Files", usuário "Nome Sobrenome"): a palavra inteira é o caminho do hub.
// Falha fechada: vale em qualquer posição e com qualquer comando (timeout 5 node "…", node -r x "…", git bisect run node "…").
// Texto que termina no caminho do hub (mensagem de commit) também casa; sem subcomando do dono depois dele, passa.
const ehCaminhoHub = (w) => !!w && (ehPalavraHub(w) || /[\\/]agy-hub(\.mjs)?$/i.test(w.litN) || /[\\/]agy-hub(\.mjs)?$/i.test(w.lit));

function globCasa(palavra, alvo) {
  const seg = palavra.split(/[\\/]+/).pop();
  let re = '';
  for (let i = 0; i < seg.length; i++) {
    const c = seg[i];
    if (c === '*') re += '.*'; else if (c === '?') re += '.';
    else if (c === '[') { const f = seg.indexOf(']', i + 2); if (f < 0) re += '\\['; else { re += `[${seg.slice(i + 1, f).replace(/^!/, '^').replace(/\\/g, '\\\\')}]`; i = f; } }
    else if (c === '{') { const f = seg.indexOf('}', i); if (f < 0) re += '\\{'; else { re += `(?:${seg.slice(i + 1, f).split(',').map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`; i = f; } }
    else re += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  try { return new RegExp(`^${re}$`, 'i').test(alvo); } catch { return false; }
}

// ---------- leitura do comando ----------
const novoSeg = (prev = null) => ({ words: [], prev, comentario: '', heredocs: [], herestring: false, funcDef: false, aninhado: false });
const novaPalavra = () => ({ lit: '', litN: '', din: false, qdin: false, glob: false });

/** Lê o comando em trechos. Devolve a lista plana (os de dentro de $(...), crase e <(...) entram também). */
function ler(texto) {
  const s = String(texto).replace(/\\\r?\n/g, '');
  const segs = [];
  function lerLista(i, term, aninhado) {
    let seg = novoSeg();
    let w = null;
    let prof = 0;
    const pend = [];
    const fimPalavra = () => { if (w) { seg.words.push(w); w = null; } };
    const fimSeg = (pipe) => {
      fimPalavra();
      if (seg.words.length || seg.heredocs.length || seg.comentario) { seg.aninhado = aninhado; segs.push(seg); }
      seg = novoSeg(pipe ? seg : null);
    };
    const add = (ch, norm = ch) => { w ||= novaPalavra(); w.lit += ch; w.litN += norm; };
    const sub = (ini, fim, ehTexto) => { w ||= novaPalavra(); w.lit += ehTexto ?? s.slice(ini, fim); w.litN += ehTexto ?? s.slice(ini, fim); };
    while (i < s.length) {
      const c = s[i];
      const resto = s.slice(i);
      if (c === '\n') {
        fimSeg(false);
        for (const h of pend.splice(0)) {
          const linhas = [];
          i++;
          while (i < s.length) {
            let f = s.indexOf('\n', i); if (f < 0) f = s.length;
            const linha = s.slice(i, f);
            i = f;
            if ((h.traco ? linha.replace(/^\t+/, '') : linha).trimEnd() === h.delim) break;
            linhas.push(linha);
            i++;
          }
          h.seg.heredocs.push({ corpo: linhas.join('\n'), literal: h.literal });
        }
        i++;
        continue;
      }
      if (c === ' ' || c === '\t' || c === '\r') { fimPalavra(); i++; continue; }
      if (c === '#' && !w) { let f = s.indexOf('\n', i); if (f < 0) f = s.length; seg.comentario += ` ${s.slice(i, f)}`; i = f; continue; }
      if (c === '\\') {
        const n = s[i + 1];
        if (n === undefined) { i++; continue; }
        add(`\\${n}`, /[\s\\/:.]/.test(n) ? `\\${n}` : n);
        i += 2; continue;
      }
      if (c === "'") {
        const f = s.indexOf("'", i + 1);
        const fim = f < 0 ? s.length : f;
        sub(0, 0, s.slice(i + 1, fim)); i = fim + 1; continue;
      }
      if (c === '"') {
        i++;
        w ||= novaPalavra();
        while (i < s.length && s[i] !== '"') {
          if (s[i] === '\\' && '"\\$`'.includes(s[i + 1] || '')) { w.lit += s[i + 1]; w.litN += s[i + 1]; i += 2; continue; }
          if (s[i] === '$' && s[i + 1] === '(') {
            const ini = i; const r = lerLista(i + 2, ')', true); i = r; w.qdin = true; w.lit += s.slice(ini, i); w.litN += s.slice(ini, i); continue;
          }
          if (s[i] === '`') {
            const ini = i; const f = s.indexOf('`', i + 1); const fim = f < 0 ? s.length : f;
            lerLista2(s.slice(i + 1, fim)); i = fim + 1; w.qdin = true; w.lit += s.slice(ini, i); w.litN += s.slice(ini, i); continue;
          }
          if (s[i] === '$' && /[A-Za-z_{?$#!@*0-9]/.test(s[i + 1] || '')) {
            w.qdin = true;
            const m = /^\$(\{[^}]*\}|[A-Za-z_]\w*|[?$#!@*0-9])/.exec(s.slice(i));
            const t = m ? m[0] : '$'; w.lit += t; w.litN += t; i += t.length; continue;
          }
          w.lit += s[i]; w.litN += s[i]; i++;
        }
        i++; continue;
      }
      if (c === '$') {
        if (s[i + 1] === '(') { const ini = i; i = lerLista(i + 2, ')', true); w ||= novaPalavra(); w.din = true; w.lit += s.slice(ini, i); w.litN += s.slice(ini, i); continue; }
        if (s[i + 1] === "'") { const f = s.indexOf("'", i + 2); const fim = f < 0 ? s.length : f; w ||= novaPalavra(); w.din = true; w.lit += s.slice(i + 2, fim); w.litN += s.slice(i + 2, fim); i = fim + 1; continue; }
        const m = /^\$(\{[^}]*\}|[A-Za-z_]\w*|[?$#!@*0-9])/.exec(resto);
        w ||= novaPalavra();
        if (m) { w.din = true; w.lit += m[0]; w.litN += m[0]; i += m[0].length; continue; }
        add('$'); i++; continue;
      }
      if (c === '`') {
        const f = s.indexOf('`', i + 1); const fim = f < 0 ? s.length : f;
        lerLista2(s.slice(i + 1, fim)); w ||= novaPalavra(); w.din = true; w.lit += s.slice(i, fim + 1); w.litN += s.slice(i, fim + 1); i = fim + 1; continue;
      }
      if (c === '<' && s[i + 1] === '(') { const ini = i; i = lerLista(i + 2, ')', true); w ||= novaPalavra(); w.din = true; w.lit += s.slice(ini, i); w.litN += s.slice(ini, i); continue; }
      if (c === '<' && s[i + 1] === '<' && s[i + 2] === '<') { fimPalavra(); seg.herestring = true; i += 3; continue; }
      if (c === '<' && s[i + 1] === '<') {
        fimPalavra();
        const m = /^<<(-?)\s*(?:'([^'\n]*)'|"([^"\n]*)"|\\?([^\s;&|()<>]+))/.exec(resto);
        if (m) { pend.push({ seg, delim: m[2] ?? m[3] ?? m[4], literal: m[2] !== undefined || m[3] !== undefined || m[0].includes('\\'), traco: m[1] === '-' }); i += m[0].length; continue; }
        i += 2; continue;
      }
      if ((c === '>' || c === '<')) {
        const m = /^[<>]{1,2}&?\d*-?/.exec(resto);
        add(m[0]); i += m[0].length; continue;
      }
      if (c === '&' && s[i + 1] === '>') { add('&>'); i += 2; continue; }
      if (c === '&' && s[i + 1] === '&') { fimSeg(false); i += 2; continue; }
      if (c === '|' && s[i + 1] === '|') { fimSeg(false); i += 2; continue; }
      if (c === '|') { fimSeg(true); if (s[i + 1] === '&') i++; i++; continue; }
      if (c === ';' || c === '&') { fimSeg(false); i++; continue; }
      if (c === '(') {
        let j = i + 1; while (s[j] === ' ' || s[j] === '\t') j++;
        if (w && s[j] === ')') { seg.funcDef = true; i = j + 1; continue; }
        fimSeg(false); prof++; i++; continue;
      }
      if (c === ')') { if (prof > 0) { prof--; fimSeg(false); i++; continue; } if (term === ')') { fimSeg(false); return i + 1; } fimSeg(false); i++; continue; }
      if (c === '*' || c === '?') { w ||= novaPalavra(); w.glob = true; add(c); i++; continue; }
      if (c === '[') { w ||= novaPalavra(); if (/^\[[^\]\s]*\]/.test(resto) && !/^\[[\w.]+\]::/.test(resto)) w.glob = true; add(c); i++; continue; }
      if (c === '{') { w ||= novaPalavra(); if (/^\{[^{}\s]*(,|\.\.)[^{}\s]*\}/.test(resto)) w.glob = true; add(c); i++; continue; }
      add(c); i++;
    }
    fimSeg(false);
    return i;
  }
  const lerLista2 = (t) => { const r = ler(t); for (const x of r) { x.aninhado = true; segs.push(x); } };
  lerLista(0, null, false);
  return segs;
}

// ---------- análise ----------
const citaTexto = (t) => CITA.test(t || '');
const textoDe = (seg) => `${seg.words.map((w) => w.lit).join(' ')} ${seg.comentario} ${seg.heredocs.map((h) => h.corpo).join('\n')}`;

function prepararSeg(seg) {
  let k = 0;
  const atribs = [];
  while (k < seg.words.length) {
    const w = seg.words[k];
    if (!w.din && !w.qdin && PREFIXOS.has(w.litN.toLowerCase())) { k++; continue; }
    if (/^[A-Za-z_]\w*\+?=/.test(w.litN) && !/\s/.test(w.litN.split('=')[0])) { atribs.push(w); k++; continue; }
    break;
  }
  return { head: seg.words[k] || null, resto: seg.words.slice(k + 1), atribs, ini: k };
}

function citaGrupo(segs, seg) {
  let a = seg;
  while (a.prev) a = a.prev;
  const grupo = [];
  for (const s of segs) { let x = s; while (x.prev) x = x.prev; if (x === a) grupo.push(s); }
  return grupo.some((s) => citaTexto(textoDe(s)));
}

/** Regras do dono num trecho que chama o hub: tokens depois do hub. */
function regrasDoDono(args) {
  const t = args.map((w) => w.litN);
  for (let i = 0; i < t.length; i++) {
    if (!SUBS_DO_DONO.includes(t[i])) continue;
    const resto = t.slice(i + 1);
    const tem = (re) => resto.some((p) => re.test(p));
    // F8: rodada à mão dispensa ativo, fila e intervalo: é do dono (botão Rodar batedor). A agendada confere tudo.
    if (t[i] === 'intent' && tem(/^--aprovar(=|$)/)) return '`intent --aprovar` é do dono: intent de fora dele (gatilho, revisão, batedor) só ele aprova, no Estúdio (Batedor → Aprovar) ou no terminal dele.';
    if (t[i] === 'fundacao' && tem(/^--(aprovar|responder|time-decide)(=|$)/)) return '`fundacao --aprovar`, `--responder` e `--time-decide` são do dono: só ele grava a visão e decide as divergências do debate (Estúdio → Fundação, ou o terminal dele). Você inicia (`--iniciar`), roda (`--rodar`) e leva as perguntas ao dono.';
    if (t[i] === 'descartar') return '`descartar` é do dono: jogar fora o run de uma demanda (worktrees, branches e estado) só ele decide, no terminal dele. Se a demanda travou, use `parar` e `retomar`, ou avise o dono e deixe a pendência.';
    if (t[i] === 'batedor' && tem(/^--rodar(=|$)/) && !tem(/^--agendado(=|$)/)) return '`batedor --rodar` à mão é do dono (Estúdio → Batedor → Rodar batedor). Você pode ver o estado com `batedor --status`; a rodada agendada (`--rodar --agendado`) só roda se o dono ligou o batedor.';
    if (t[i] === 'retomar' && tem(/^--dono(=|$)/)) return '"retomar --dono" libera o teto de rodadas de revisão: é do dono (caixa de entrada do Estúdio → Retomar, ou o terminal dele). Mande a ele a checklist aberta e pare.';
    if (t[i] === 'retomar' && tem(/^--refazer-revisao(=|$)/)) return '"retomar --refazer-revisao" descarta os gaps de uma revisão e a repete: é do dono (terminal dele). Se achar que a revisão reprovou por defeito do hub, descreva o caso ao dono e pare.';
    if (t[i] === 'retomar' && posicionais(resto) === 0) return '`retomar` sem demanda tira a pausa e a parada geral: só o dono faz (Estúdio → Freios → Retomar, ou o terminal dele). Avise-o com o motivo.';
    if (t[i] === 'mcp' && tem(/^--aprovar-orquestrador(=|$)/)) return '`mcp --aprovar-orquestrador` é do dono: só ele libera servidor ao orquestrador (terminal dele). Avise-o de qual servidor falta e siga sem ele.';
    if (t[i] === 'mcp' && tem(/^--(adicionar|remover)(=|$)/)) return '`mcp --adicionar` e `mcp --remover` são do dono: o cadastro de servidores ele faz no Estúdio (Apps) ou no terminal dele. Você pode ver com `mcp --listar` e liberar para os papéis com `mcp --papeis`.';
    if (t[i] === 'freios' && tem(/^--(limites|protegidos)(=|$)/)) return 'limites e áreas protegidas são do dono: ele edita no Estúdio (Freios) ou no terminal dele.';
    if (t[i] === 'conta-e2e' && tem(/^--(usuario-env|senha-env|seed|url-login|env-arquivo|remover)(=|$)/)) return '`conta-e2e` é do dono: a conta de teste (e o seed que o hub roda) ele configura no terminal dele. Você pode ver com `conta-e2e --status`.';
    if (t[i] === 'team' && tem(/^--commitar(=|$)/)) return '`team --commitar` é do dono: só ele commita a configuração do time (caixa de entrada do Estúdio, ou o terminal dele). Você pode ver o diff com `team`; deixe a pendência.';
    if (t[i] === 'autonomia' && tem(/^--(modo|livre)(=|$)/)) return 'trocar o modo de autonomia e ligar o modo livre é do dono: ele usa o painel Time do Estúdio ou o terminal dele.';
    if (t[i] === 'entregar' && tem(/^--confirmado(=|$)/)) return '`entregar --confirmado` é do dono, em qualquer modo: peça a ele para usar Estúdio → Freios → Entregar como dono (ou o terminal dele) e deixe a pendência.';
  }
  return null;
}

/** Quantos argumentos posicionais seguem o subcomando, com a regra do hub: `--x valor` consome o valor. */
function posicionais(tokens) {
  let n = 0;
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].startsWith('--')) { if (tokens[i + 1] && !tokens[i + 1].startsWith('--')) i++; } else n++;
  }
  return n;
}

const msg = (c) => `comando do hub com ${c} não passa: o hook não sabe o que ele vira. Escreva o comando do hub na forma simples (node …/agy-hub.mjs <comando> <flags>), sem variável no subcomando, eval nem envelope.`;

// O processo nasce fora da árvore do Estúdio: nem o ambiente nem os pais dizem de onde ele veio.
const AGENDADORES = new Set(['systemd-run', 'at', 'batch', 'crontab']);
const ENVOLVE = new Set(['sudo', 'env', 'nohup', 'setsid', 'timeout', 'nice', 'exec', 'command', 'xargs', 'time']);
// O mesmo dentro do texto que um shell -c ou um eval vai rodar.
const ZERA_EM_TEXTO = /(?:^|[\s;&|(\/])(?:env\s+(?:-\S*\s+)*(?:-(?=\s)|-[a-zA-Z]*i|--i)|exec\s+-[a-z]*c|(?:systemd-run|crontab|batch|at)(?=\s|$))/;
/** `env -i cmd`, `env - cmd`, `env --ignore-environment cmd` e `exec -c cmd`: o filho nasce sem as marcas do Estúdio, e fora dele os hooks não agem. */
function zeraAmbiente(palavras) {
  const nomes = palavras.map((w) => nomeDe(w));
  const env = nomes.indexOf('env'), exec = nomes.indexOf('exec');
  const flags = (de) => {
    const r = [];
    for (let i = de + 1; i < palavras.length; i++) {
      const w = palavras[i].litN;
      if (!w.startsWith('-') && !/^\w+=/.test(w)) break;
      r.push(w);
      if (/^-S/.test(w) || /^--split-string/.test(w)) r.push(...`${w.replace(/^-S|^--split-string=?/, '')} ${palavras[i + 1]?.litN ?? ''}`.trim().split(/\s+/));
      if (/^-[uCSa]$/.test(w) || /^--(unset|chdir|split-string|argv0)$/.test(w)) i++; // o valor vem na palavra seguinte
    }
    return r;
  };
  if (env >= 0 && flags(env).some((f) => f === '-' || /^-[a-zA-Z]*i/.test(f) || '--ignore-environment'.startsWith(f) && f.length > 3)) return true;
  return exec === 0 && flags(exec).some((f) => /^-[a-z]*c/.test(f));
}

/** Primeiro problema de indireção (texto) ou de operação do dono (campo `dono`). */
function analisar(comando) {
  const cru = String(comando || '').replace(/\$\{?CLAUDE_PLUGIN_ROOT\}?/g, 'RAIZ');
  const segs = ler(cru);
  let dono = null;
  for (const seg of segs) {
    const { head, resto, atribs } = prepararSeg(seg);
    const todos = seg.words;
    const nome = nomeDe(head);
    const citaSeg = citaTexto(textoDe(seg)) || citaTexto(todos.map((w) => w.litN).join(' '));
    const grupoCita = citaSeg || citaGrupo(segs, seg);

    for (const a of atribs) {
      if (/^AGY_SDLC/i.test(a.litN)) return { indirecao: 'mexe na marca AGY_SDLC_ORQ (variável de ambiente da sessão do orquestrador)' };
      if (citaTexto(a.litN) || citaTexto(a.lit)) return { indirecao: msg('atribuição de variável que guarda o hub') };
      if (/^[^=]*=-/.test(a.litN) && grupoCita) return { indirecao: msg('flag guardada em variável') };
    }
    // A marca: citar em texto (commit, echo) é livre; mexer nela por unset, export, env, $env:, Remove-Item, node -e não.
    if (/AGY_SDLC_ORQ/i.test(textoDe(seg)) && !LE_MARCA.has(nome)) return { indirecao: 'mexe na marca AGY_SDLC_ORQ (variável de ambiente da sessão do orquestrador)' };

    if (!LE_MARCA.has(nome) && todos.some((w, i) => AGENDADORES.has(nomeDe(w)) && (i === 0 || w === head || ENVOLVE.has(nomeDe(todos[0]))))) return { indirecao: 'entrega o comando a outro gerente de processos (systemd-run, at, batch, crontab), onde ele roda sem as marcas da sessão. Rode direto; para esperar, use `despertar` do hub' };
    const interno = INDIR.has(nome) || (SHELLS.has(nome) && resto.some((w) => FLAG_SHELL_C.test(w.litN)));
    if ((!LE_MARCA.has(nome) && zeraAmbiente(todos)) || (interno && todos.some((w) => ZERA_EM_TEXTO.test(w.litN)))) return { indirecao: 'zera o ambiente do comando (env -i, exec -c), e a marca do orquestrador vai junto' };

    // Nome do comando montado por variável, substituição ou curinga, junto do hub ou de palavra do dono.
    if (head && (head.din || head.qdin || head.glob) && (grupoCita || OWNER.test(todos.map((w) => w.litN).join(' ')))) return { indirecao: msg('variável ou substituição no nome do comando') };
    if (head && INDIR.has(nome) && grupoCita) return { indirecao: msg('eval, source, alias, env, xargs, base64 ou similar') };
    if (SHELLS.has(nome) && resto.some((w) => FLAG_SHELL_C.test(w.litN)) && citaSeg) return { indirecao: msg('shell -c / -Command') };
    if (interp(nome) && resto.some((w) => FLAG_INLINE.test(w.litN)) && citaSeg) return { indirecao: msg('código inline') };
    if ((SHELLS.has(nome) || interp(nome)) && (seg.heredocs.length || seg.herestring) && citaSeg) return { indirecao: msg('here-doc ou here-string para um shell ou interpretador') };
    if ((SHELLS.has(nome) || interp(nome)) && seg.prev && grupoCita) {
      const ant = seg.prev; const antH = prepararSeg(ant);
      const hubLeve = ehCaminhoHub(antH.head) || (nomeDe(antH.head) === 'node' && ehCaminhoHub(antH.resto[0]));
      const donoAnt = hubLeve && !todos.some((w) => citaTexto(w.lit)) && !citaTexto(seg.comentario);
      if (!(donoAnt && !antH.resto.some((w) => SUBS_DO_DONO.includes(w.litN)))) return { indirecao: msg('pipe para um shell ou interpretador') };
    }
    if (interp(nome) && todos.some((w) => CITA_LIB.test(w.lit) || /retomar\.mjs/.test(w.lit))) return { indirecao: 'script ou código que usa as libs do hub (hub/lib) não passa: use o hub pela linha de comando (node …/agy-hub.mjs <cmd>). O que é do dono ele faz no Estúdio ou no terminal dele.' };
    if (seg.funcDef && citaSeg) return { indirecao: msg('definição de função') };
    if (grupoCita && todos.some((w) => /^%\w+%$/.test(w.litN) || /^\[char\]/i.test(w.litN) || /^-join$/i.test(w.litN))) return { indirecao: msg('expansão do cmd ou PowerShell') };
    if (head && /^\$?env:/i.test(head.litN) && /AGY_SDLC/i.test(head.litN)) return { indirecao: 'mexe na marca AGY_SDLC_ORQ' };

    // Rotas do Estúdio por URL montada: o hook lê a rota no texto; variável esconde o caminho.
    if (WEB.has(nome) && todos.some((w) => LOCAL.test(w.lit)) && todos.some((w) => (w.din || w.qdin) && /(\/\/|:\d{2,5}|\/api)/.test(w.lit))) return { indirecao: 'URL do Estúdio montada por variável: o hook não lê a rota (as rotas do dono não passam). Escreva a URL por extenso' };

    // O hub: a palavra que é o hub (agy-hub, node …/agy-hub.mjs, HUB) e o que vem depois dela.
    // Cada palavra que casa com o hub é conferida com o que vem depois dela: uma isca antes do caminho de verdade não esconde o subcomando.
    if (head && !ehPalavraHub(head) && nome !== 'node' && (head.din || head.glob) && globCasa(head.litN, 'agy-hub')) return { indirecao: msg('curinga no caminho do hub') };
    if (nome === 'node' && resto[0] && (resto[0].din || resto[0].glob) && globCasa(resto[0].litN, 'agy-hub.mjs')) return { indirecao: msg('curinga no caminho do hub') };
    for (let idxHub = 0; idxHub < todos.length; idxHub++) {
      if (!ehCaminhoHub(todos[idxHub])) continue;
      const hubArgs = todos.slice(idxHub + 1);
      const ehDono = hubArgs.some((w) => SUBS_DO_DONO.includes(w.litN));
      const primeiro = hubArgs[0];
      if (primeiro && (primeiro.din || primeiro.qdin)) return { indirecao: msg('variável ou substituição no subcomando') };
      if (hubArgs.some((w) => /^--/.test(w.litN) && (w.din || w.qdin) && /[$`*?[{]/.test(w.litN.split('=')[0]))) return { indirecao: msg('flag montada por variável ou chave') };
      if (ehDono) {
        for (let j = 0; j < hubArgs.length; j++) {
          const w = hubArgs[j];
          if (w.din || w.glob) return { indirecao: msg(`expansão ($VAR, $(...), crase, curinga ou chave) num subcomando do dono (${w.litN.slice(0, 30)})`) };
          if (w.qdin) {
            const ant = hubArgs[j - 1];
            if (!(ant && /^--[\w-]+$/.test(ant.litN))) return { indirecao: msg('variável entre aspas fora de uma flag') };
          }
        }
      }
      dono ||= regrasDoDono(hubArgs);
    }
  }
  return { indirecao: null, dono };
}

const cache = new Map();
function dado(c) {
  const k = String(c || '');
  if (!cache.has(k)) { if (cache.size > 200) cache.clear(); cache.set(k, analisar(k)); }
  return cache.get(k);
}

/** Motivo (texto) se o comando monta, por indireção, uma chamada ao hub que o hook não resolve; senão null. */
export const indirecaoNoHub = (comando) => dado(comando).indirecao;
/** Motivo se o comando chama o hub com uma operação do dono; senão null. */
export const donoNoHub = (comando) => dado(comando).dono || null;
export { normalizarShell };
