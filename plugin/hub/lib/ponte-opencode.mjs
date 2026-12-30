// Ponte do OpenCode 2.x como orquestrador (W10). O OpenCode não chama hook antes da ferramenta, mas o servidor dele pede
// permissão antes de cada ação (evento `permission.asked`) e só segue com a resposta `once` ou `reject`. Aqui cada pedido
// vira a MESMA entrada de hook de Claude e Codex (ponte-tui.mjs → executarPonte → política do papel), e os outros eventos
// viram os passos que o Estúdio já acompanha (início, pedido do dono, ferramenta, fim de turno).
//
// SEM SHELL. A trava do OpenCode é a API do servidor dele, protegida por uma senha que fica no ambiente inicial dos
// processos do OpenCode (/proc/<pid>/environ, medido no 2.4.5): um comando de shell do mesmo usuário a lê e responde aos
// próprios pedidos de permissão. Filtro de texto no comando não segura isso. Por isso o orquestrador OpenCode não roda
// comando: opera pelo canal MCP do hub, como o Antigravity (orquestrador-agy.mjs), mais leitura, busca e escrita de
// arquivo, que rodam dentro do servidor e passam pela política com o caminho conferido.
// No Linux a ponte tira a senha do ambiente (lib/sem-despejo.mjs). O shell segue fechado: fora do Linux a senha continua
// lá, e no Linux falta medir o que um comando alcança.
// Sem E/S de rede: quem escuta o servidor e manda a resposta é hub/ponte-opencode.mjs. Formatos medidos no OpenCode 2.4.5.
import { readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { SEGREDO } from './canal-orquestrador.mjs';
import { executarPonte } from './ponte-tui.mjs';

/** Regra da sessão do orquestrador: tudo pede permissão. Vale por cima das regras liberadas do agente do dono. */
export const REGRAS_DA_SESSAO = [{ action: '*', resource: '*', effect: 'ask' }];

const BUSCAS = { glob: 'Glob', grep: 'Grep', list: 'LS' };
/** Ações internas do OpenCode que não leem arquivo, não escrevem nem rodam comando (como as INTERNAS da ponte-tui). */
const INTERNAS_OC = new Set(['question', 'todowrite', 'todoread']);
/** Ferramentas do OpenCode que só rodam depois de um pedido de permissão liberado pela ponte (nome no evento da chamada). */
// `execute` (o código que chama as ferramentas MCP) fica de fora: sem chamada de ferramenta dentro ele não pede nada, e cada
// ferramenta chamada por ele pede a sua permissão.
const COM_PEDIDO = new Set(['shell', 'bash', 'write', 'edit', 'patch', 'apply_patch', 'multiedit', 'read', 'grep', 'glob', 'list', 'webfetch', 'subagent', 'task']);
const SEM_SHELL = 'o orquestrador OpenCode não roda comando de shell. Use as ferramentas do canal batuta (MCP) para o hub e as de leitura, busca e escrita de arquivo.';
const NAO_CONFERE = 'o arquivo da chamada não confere com o arquivo do pedido de permissão.';
const FORA = 'fica fora das pastas do orquestrador (o projeto e os procedimentos do plugin). A política do papel não limita a pasta: sem shell, quem limita é a ponte.';
const NEGA_SEGREDO = 'arquivo de segredo, token, chave ou do git: o orquestrador não lê.';
const NEGA_PROCESSO = 'alcança /proc ou a raiz do sistema (o ambiente dos processos guarda a senha do servidor do OpenCode): negado.';

const noCwd = (p, cwd) => (typeof p === 'string' && p && !isAbsolute(p) && cwd ? join(cwd, p) : p);
const normal = (p, cwd) => resolve(String(noCwd(p, cwd)));
const pre = (cwd, tool_name, tool_input) => ({ hook_event_name: 'PreToolUse', tool_name, tool_input, cwd });
const emProc = (p) => p === '/proc' || p.startsWith('/proc/');

/** Nome da ferramenta MCP no formato da política (`mcp__servidor__ferramenta`), ou null se o servidor não é um dos conhecidos. */
function nomeMcp(acao, mcps = []) {
  const servidor = [...mcps].sort((a, b) => b.length - a.length).find((s) => acao.startsWith(`${s}_`) && acao.length > s.length + 1);
  return servidor ? `mcp__${servidor}__${acao.slice(servidor.length + 1)}` : null;
}

/** Arquivos que o pedido declara (resources e metadata.files), resolvidos na pasta da sessão, sem repetição. */
function declarados(pedido, cwd) {
  const recursos = Array.isArray(pedido?.resources) ? pedido.resources : [];
  const arquivos = Array.isArray(pedido?.metadata?.files) ? pedido.metadata.files.map((f) => f?.file) : [];
  return [...new Set([...recursos, ...arquivos].filter((f) => typeof f === 'string' && f && f !== '*').map((f) => normal(f, cwd)))];
}

/**
 * O caminho cai em /proc? Vale o caminho escrito E o caminho real (link seguido): /proc/self/root é a raiz do sistema, e
 * um link do projeto pode apontar para /proc. `raiz: true` (pasta de busca, que desce nas subpastas) nega também a raiz
 * do sistema, que contém /proc.
 */
function caminhoDoProcesso(p, cwd, { raiz = false } = {}) {
  if (typeof p !== 'string' || !p) return false;
  const escrito = normal(p, cwd);
  let real = escrito;
  try { real = realpathSync(escrito); } catch { /* não existe: vale o caminho escrito */ }
  return emProc(escrito) || emProc(real) || (raiz && (escrito === '/' || real === '/'));
}

/**
 * Caminho real: segue os links do trecho que existe e mantém o resto (arquivo novo numa pasta que existe). É este o
 * caminho que vai à política: um link dentro de docs/ apontando para .git/hooks ou para fora do projeto não a engana.
 */
function caminhoReal(p, cwd) {
  const escrito = normal(p, cwd);
  const resto = [];
  for (let base = escrito; ;) {
    try { return join(realpathSync(base), ...resto); } catch { /* ainda não existe: sobe uma pasta */ }
    const pai = dirname(base);
    if (pai === base) return escrito;
    resto.unshift(basename(base));
    base = pai;
  }
}
/** O caminho real `p` fica dentro de alguma das pastas (também pelo caminho real delas)? Sem lista, vale a pasta da sessão. */
function dentroDe(p, raizes, cwd) {
  const lista = Array.isArray(raizes) && raizes.length ? raizes : [cwd];
  return lista.some((r) => { const rr = caminhoReal(r, cwd); return p === rr || p.startsWith(rr.endsWith(sep) ? rr : rr + sep); });
}

/**
 * Caminho real reescrito sobre a pasta da sessão como a política a conhece. Se o projeto chega por um link, o caminho real
 * cairia "fora do projeto" aos olhos da política e escaparia do limite do papel: aqui ele volta para baixo da pasta da sessão.
 */
function naPastaDaSessao(real, cwd) {
  if (!cwd) return real;
  const raizReal = caminhoReal(cwd, cwd), raiz = normal(cwd, cwd);
  if (raizReal === raiz) return real;
  return real === raizReal ? raiz : real.startsWith(raizReal + sep) ? join(raiz, real.slice(raizReal.length + 1)) : real;
}

/**
 * Arquivos que o orquestrador não lê nem busca: a lista da leitura pelo canal (segredo, token, chave, .git, registros de
 * servidor do hub em qualquer pasta, portal e avisos). O caminho conferido é o relativo ao projeto (um `.env` no nome de
 * uma pasta acima do projeto não conta).
 */
function ehSegredo(real, cwd) {
  const raizReal = cwd ? caminhoReal(cwd, cwd) : null;
  const rel = (raizReal && real.startsWith(raizReal + sep) ? real.slice(raizReal.length + 1) : real).split(sep).join('/');
  return SEGREDO.some((re) => re.test(rel));
}

const NEGA_PASTA_DO_HUB = 'a pasta do hub (.agy-sdlc) não se grava pelo orquestrador OpenCode: o team.json guarda comandos que o hub roda (verify, run, preparo do worktree) e ele trabalha sem shell. Use as ferramentas do canal batuta (MCP); o que é do dono ele muda no Estúdio.';
/** O caminho real cai na pasta do hub do projeto (`.agy-sdlc/`)? A caixa não conta (Windows e macOS não a distinguem). */
function naPastaDoHub(real, cwd) {
  const raizReal = cwd ? caminhoReal(cwd, cwd) : null;
  if (!raizReal || !real.startsWith(raizReal + sep)) return false;
  return real.slice(raizReal.length + 1).split(sep)[0].toLowerCase() === '.agy-sdlc';
}

const LIMITE_DA_VARREDURA = 20000;
/**
 * A pasta (ou o arquivo) de uma busca de TEXTO guarda arquivo de segredo? O grep do OpenCode entra em pasta oculta e só pula
 * o .git (`rg --hidden`, com a pasta .git excluída por glob; medido no 2.4.5), e a resposta ao pedido não troca a pasta nem tira arquivo: ou
 * a busca roda inteira, ou não roda. Link não é seguido (o rg também não segue). 'grande': passou do limite sem conferir tudo.
 * @returns {'sim'|'nao'|'grande'}
 */
function segredoNaBusca(real, cwd) {
  if (ehSegredo(real, cwd)) return 'sim';
  let st; try { st = statSync(real); } catch { return 'nao'; }
  if (!st.isDirectory()) return 'nao';
  let vistos = 0;
  for (const pilha = [real]; pilha.length;) {
    const pasta = pilha.pop();
    let itens; try { itens = readdirSync(pasta, { withFileTypes: true }); } catch { continue; }
    for (const it of itens) {
      if (it.name === '.git') continue;
      if (++vistos > LIMITE_DA_VARREDURA) return 'grande';
      const p = join(pasta, it.name);
      if (ehSegredo(p, cwd)) return 'sim';
      if (it.isDirectory()) pilha.push(p);
    }
  }
  return 'nao';
}

/** Padrão de busca que sai da pasta da busca: absoluto, ou com `..` em algum pedaço. A pasta é o que a política confere. */
const padraoSai = (padrao) => typeof padrao === 'string' && (isAbsolute(padrao) || /(^|[\\/])\.\.([\\/]|$)/.test(padrao));

/**
 * Pedido de permissão do OpenCode → entradas de PreToolUse, ou `{ negar }` para o que não passa. `chamada` é a ferramenta
 * que originou o pedido (`{ nome, input }`), quando conhecida: a política precisa do caminho e do conteúdo da chamada.
 * Falha fechada: o que não se reconhece ou não se consegue conferir é negado.
 * @param {{action:string, resources?:string[], metadata?:object}} pedido
 * @param {{nome?:string, input?:object}|null} chamada
 * @param {{cwd:string, mcps?:string[], leitura?:string[], escrita?:string[]}} o `leitura` e `escrita`: pastas onde o
 *   orquestrador lê e grava (sem a lista, a pasta da sessão); o caminho conferido é o real, com os links seguidos.
 */
export function entradasDoPedido(pedido, chamada, o) {
  const cwd = o?.cwd;
  const acao = String(pedido?.action || '');
  const input = chamada?.input && typeof chamada.input === 'object' ? chamada.input : null;
  if (acao === 'subagent') return { negar: 'o orquestrador não abre subagente no OpenCode: delegue ao time pelo hub.' };
  if (acao === 'shell') return { negar: SEM_SHELL };
  if (INTERNAS_OC.has(acao)) return [pre(cwd, 'TodoWrite', {})];
  if (acao === 'edit') {
    // A política confere o conteúdo novo (scripts, intent, chaves do dono): só passa a escrita do arquivo inteiro.
    if (chamada?.nome !== 'write' || typeof input?.path !== 'string' || typeof input?.content !== 'string') return { negar: 'no OpenCode o orquestrador grava arquivo só pela ferramenta write, com o conteúdo inteiro (a política confere o texto novo).' };
    const decl = declarados(pedido, cwd);
    if (decl.length && (decl.length !== 1 || decl[0] !== normal(input.path, cwd))) return { negar: NAO_CONFERE };
    if (caminhoDoProcesso(input.path, cwd)) return { negar: `a escrita ${NEGA_PROCESSO}` };
    const real = caminhoReal(input.path, cwd);
    if (!dentroDe(real, o?.escrita, cwd)) return { negar: `o arquivo ${FORA}` };
    // Sem shell, gravar um comando no team.json e deixar o hub rodá-lo (verify, run, preparo) devolveria o shell por outra
    // porta. A política do papel deixa o orquestrador mudar essas chaves (no Claude Code e no Codex ele já tem shell).
    if (naPastaDoHub(real, cwd)) return { negar: NEGA_PASTA_DO_HUB };
    return [pre(cwd, 'Write',{ file_path: naPastaDaSessao(real, cwd), content: input.content })];
  }
  if (acao === 'read') {
    const decl = declarados(pedido, cwd);
    if ([input?.path, ...decl].some((f) => caminhoDoProcesso(f, cwd))) return { negar: `a leitura ${NEGA_PROCESSO}` };
    if (typeof input?.path === 'string') {
      if (decl.length && (decl.length !== 1 || decl[0] !== normal(input.path, cwd))) return { negar: NAO_CONFERE };
      const real = caminhoReal(input.path, cwd);
      if (!dentroDe(real, o?.leitura, cwd)) return { negar: `o arquivo ${FORA}` };
      if (ehSegredo(real, cwd)) return { negar: NEGA_SEGREDO };
      return [pre(cwd, 'Read', { file_path: naPastaDaSessao(real, cwd) })];
    }
    if (!decl.length) return { negar: 'leitura sem arquivo declarado.' };
    const reais = decl.map((f) => caminhoReal(f, cwd));
    if (reais.some((f) => !dentroDe(f, o?.leitura, cwd))) return { negar: `o arquivo ${FORA}` };
    if (reais.some((f) => ehSegredo(f, cwd))) return { negar: NEGA_SEGREDO };
    return reais.map((f) => pre(cwd, 'Read', { file_path: naPastaDaSessao(f, cwd) }));
  }
  if (BUSCAS[acao]) {
    // A raiz da busca vem da chamada (o pedido traz o padrão, não a pasta); sem pasta, a ferramenta busca na do projeto.
    if (!input) return { negar: 'busca sem a chamada de origem: a pasta não pode ser conferida. Repita a busca.' };
    const onde = typeof input.path === 'string' && input.path ? noCwd(input.path, cwd) : cwd;
    if (caminhoDoProcesso(onde, cwd, { raiz: true })) return { negar: `a busca ${NEGA_PROCESSO}` };
    // No grep o `pattern` é a expressão procurada; o filtro de arquivos vem em include/glob. No glob o `pattern` é o caminho.
    const filtros = BUSCAS[acao] === 'Grep' ? [input.include, input.glob] : [input.pattern];
    if (filtros.some(padraoSai)) return { negar: 'o padrão da busca sai da pasta da busca (caminho absoluto ou ..): passe a pasta no campo de pasta e o padrão dentro dela.' };
    const real = caminhoReal(onde, cwd);
    if (!dentroDe(real, o?.leitura, cwd)) return { negar: `a pasta da busca ${FORA}` };
    if (BUSCAS[acao] === 'Grep') {
      // Busca de texto devolve o conteúdo: não roda em pasta que guarda segredo (glob e list devolvem só nomes).
      const s = segredoNaBusca(real, cwd);
      if (s === 'sim') return { negar: 'a pasta da busca guarda arquivo de segredo, token ou chave (a busca de texto do OpenCode entra em pasta oculta). Busque numa subpasta sem segredo, como src/, docs/ ou specs/.' };
      if (s === 'grande') return { negar: `a pasta da busca tem mais de ${LIMITE_DA_VARREDURA} arquivos: não dá para conferir se guarda segredo. Busque numa subpasta, como src/, docs/ ou specs/.` };
    }
    const naSessao = naPastaDaSessao(real, cwd);
    return [pre(cwd, BUSCAS[acao], BUSCAS[acao] === 'LS' ? { file_path: naSessao } : { path: naSessao, pattern: input.pattern })];
  }
  if (acao === 'webfetch') {
    // Conferir o endereço não basta: um nome público pode apontar para a máquina local, e a página pode redirecionar para
    // lá (o servidor do OpenCode do orquestrador e o Estúdio escutam aí). A política libera qualquer endereço ao
    // orquestrador. Como no Antigravity, o orquestrador OpenCode não busca página.
    return { negar: 'o orquestrador OpenCode não busca página na web (o endereço pode levar à máquina local, onde ficam o servidor do OpenCode e o Estúdio). Use a pesquisa na web, peça ao dono ou delegue ao time pelo hub.' };
  }
  if (acao === 'websearch') return [pre(cwd, 'WebSearch', {})];
  if (acao === 'external_directory') {
    // Caminho fora do projeto: o OpenCode pede a pasta e, depois, a própria leitura. Sem conhecer este pedido, a ponte barrava os
    // procedimentos do plugin, que estão na lista de leitura, e o orquestrador trabalhava sem o manual. Só leitura e busca, com a
    // mesma conferência delas, e só quando a pasta declarada também está na lista.
    const nome = String(chamada?.nome || '').toLowerCase();
    const pastas = (Array.isArray(pedido?.resources) ? pedido.resources : []).map((r) => (/^(.+)[\\/]\*$/.exec(String(r)) || [])[1]);
    if ((nome !== 'read' && !BUSCAS[nome]) || !pastas.length || pastas.some((p) => !p || !isAbsolute(p) || !dentroDe(caminhoReal(p, cwd), o?.leitura, cwd))) return { negar: `a pasta ${FORA}` };
    return entradasDoPedido({ action: nome, resources: [] }, chamada, o);
  }
  // MCP só de servidor conhecido (a política ainda decide pela lista do papel); qualquer outra ação é negada aqui.
  const mcp = nomeMcp(acao, o?.mcps);
  if (mcp) return [pre(cwd, mcp, input || {})];
  return { negar: `ferramenta ou servidor MCP não reconhecido pelo hub: ${acao.slice(0, 80)}.` };
}

/**
 * Respostas da ponte (uma por entrada) → corpo da resposta ao OpenCode. Só libera com `allow` explícito em TODAS; nunca
 * `always` (o OpenCode guardaria o padrão do comando e deixaria de perguntar). O motivo da negação chega ao agente.
 */
export function respostaDaPonte(resultados) {
  if (!Array.isArray(resultados) || !resultados.length) return { decision: 'reject', message: 'agy-sdlc: pedido sem ação reconhecida; negado (política do hub).' };
  for (const r of resultados) {
    if (r?.codigo !== 0) return { decision: 'reject', message: r?.erro || 'agy-sdlc: ponte da política indisponível; ferramenta negada' };
    let h = null;
    try { h = JSON.parse(r.saida).hookSpecificOutput; } catch { h = null; }
    if (h?.permissionDecision !== 'allow') return { decision: 'reject', message: h?.permissionDecisionReason || 'agy-sdlc: negado (política do hub).' };
  }
  return { decision: 'once' };
}

/**
 * Tradutor dos eventos do servidor OpenCode do orquestrador. `evento(e)` devolve `{ sessionID, requestID, corpo }` quando
 * há resposta a mandar ao servidor, `{ violacao }` quando algo rodou ou foi liberado por fora da ponte (permissão
 * respondida por outro, ferramenta que rodou sem pedido liberado, atividade em outra sessão do mesmo servidor), senão null.
 * @param {{sessao:string, cwd:string, arqPonte:string, mcps?:string[], porta?:number, executar?:Function, aoNegar?:Function}} o
 */
export function criarTradutor(o) {
  const executar = o.executar || executarPonte;
  const hook = (entrada) => executar(JSON.stringify({ session_id: o.sessao, ...entrada }), o.arqPonte);
  const chamadas = new Map(); // id da chamada → { nome, input }
  const liberados = new Set(); // pedidos que a ponte liberou e cuja confirmação ainda não chegou
  const comLiberacao = new Set(); // chamadas com pedido liberado pela ponte
  let ultimaFala = '';
  const esquecer = () => {
    if (chamadas.size > 400) for (const k of [...chamadas.keys()].slice(0, 200)) chamadas.delete(k);
    if (comLiberacao.size > 400) for (const k of [...comLiberacao].slice(0, 200)) comLiberacao.delete(k);
  };
  const posFerramenta = (c, falhou, saida) => {
    const p = entradasDoPedido({ action: acaoDaFerramenta(c.nome), resources: [] }, c, o);
    const base = Array.isArray(p) && p[0] ? p[0] : { tool_name: String(c.nome || ''), tool_input: {} };
    hook({ hook_event_name: 'PostToolUse', tool_name: base.tool_name, tool_input: base.tool_input, cwd: o.cwd, tool_response: falhou ? { is_error: true, saida } : {} });
  };
  return {
    /** Registra o início da sessão na ponte (o id que o Estúdio guarda para retomar). */
    iniciar(fonte = 'startup') { hook({ hook_event_name: 'SessionStart', source: fonte, cwd: o.cwd }); },
    evento(e) {
      const d = e?.data;
      if (!d) return null;
      if (d.sessionID !== o.sessao) {
        // O servidor é só do orquestrador: outra sessão nele (aberta pela tela ou pela API) não tem a regra nem a ponte.
        if (typeof d.sessionID === 'string' && /^(permission\.asked|session\.tool\.|session\.inbox\.enqueued)/.test(String(e.type))) return { violacao: `atividade em outra sessão do servidor do orquestrador (${String(e.type).slice(0, 40)}): o orquestrador usa uma sessão só; para conversa nova, use o Estúdio` };
        return null;
      }
      switch (e.type) {
        case 'session.tool.input.started': chamadas.set(d.id, { nome: d.name, input: null }); esquecer(); return null;
        case 'session.tool.called': chamadas.set(d.id, { nome: chamadas.get(d.id)?.nome, input: d.input }); return null;
        case 'permission.asked': {
          const entradas = entradasDoPedido(d, chamadas.get(d.source?.id) || null, o);
          const corpo = Array.isArray(entradas) ? respostaDaPonte(entradas.map(hook)) : { decision: 'reject', message: `agy-sdlc: ${entradas.negar}` };
          if (!Array.isArray(entradas)) {
            // Negado aqui, sem passar pela política: quem chamou registra (a política só registra o que ela decide).
            const c = chamadas.get(d.source?.id)?.input;
            const alvo = String(c?.command ?? c?.path ?? c?.url ?? (Array.isArray(d.resources) ? d.resources.join(' ') : '')).slice(0, 300);
            try { o.aoNegar?.({ ferramenta: String(d.action || '').slice(0, 80), alvo, motivo: entradas.negar }); } catch { /* o registro não muda a resposta */ }
          }
          // A pasta de fora liberada não conta como a leitura liberada: o `read` ainda pede a dele.
          if (corpo.decision === 'once') { liberados.add(d.id); if (d.source?.id && d.action !== 'external_directory') comLiberacao.add(d.source.id); }
          return { sessionID: d.sessionID, requestID: d.id, corpo };
        }
        case 'permission.replied':
          // Liberação que a ponte não deu (alguém respondeu pela tela ou pela API do servidor): a política foi contornada.
          if (d.reply === 'reject' || liberados.delete(d.requestID)) return null;
          return { violacao: `permissão liberada por fora da ponte do hub (${String(d.reply).slice(0, 20)}, pedido ${String(d.requestID).slice(0, 60)})` };
        case 'session.tool.succeeded': {
          const c = chamadas.get(d.id); chamadas.delete(d.id);
          const nome = String(c?.nome || '').toLowerCase();
          // Ferramenta que só roda com pedido (ou chamada que a ponte nem viu começar) e rodou sem a ponte ter liberado: a regra da sessão foi contornada.
          if (!comLiberacao.delete(d.id) && (!c || COM_PEDIDO.has(nome))) return { violacao: `a ferramenta ${nome || '(desconhecida)'} rodou sem pedido de permissão liberado pela ponte do hub` };
          if (c) posFerramenta(c, false, '');
          return null;
        }
        case 'session.tool.failed': {
          const c = chamadas.get(d.id); chamadas.delete(d.id);
          const nome = String(c?.nome || '').toLowerCase();
          // Falhou DEPOIS de rodar: vale a mesma régua da que deu certo.
          if (!comLiberacao.delete(d.id) && d.executed === true && d.error?.type !== 'permission.rejected' && (!c || COM_PEDIDO.has(nome))) return { violacao: `a ferramenta ${nome || '(desconhecida)'} rodou sem pedido de permissão liberado pela ponte do hub` };
          if (c && d.error?.type !== 'permission.rejected') posFerramenta(c, true, String(d.error?.message || '').slice(0, 600)); // a negação já foi registrada no pedido
          return null;
        }
        case 'session.inbox.enqueued': if (d.item?.type === 'user') hook({ hook_event_name: 'UserPromptSubmit', prompt: String(d.item.payload?.text || ''), cwd: o.cwd }); return null;
        case 'session.text.ended': ultimaFala = String(d.text || ''); return null;
        case 'session.execution.succeeded': hook({ hook_event_name: 'Stop', last_assistant_message: ultimaFala, cwd: o.cwd }); ultimaFala = ''; return null;
        default: return null;
      }
    },
  };
}

/** Nome da ferramenta do OpenCode → ação do pedido de permissão correspondente (para o registro do passo). */
function acaoDaFerramenta(nome) {
  const n = String(nome || '').toLowerCase();
  return n === 'write' ? 'edit' : n;
}
