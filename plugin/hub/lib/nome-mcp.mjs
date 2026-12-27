// Um lugar só para o nome de ferramenta MCP que chega ao hub.
// O agy grava a descrição das ferramentas em ~/.gemini; quando não consegue gravar (por exemplo, dentro da sandbox do Codex),
// oferece cada ferramenta pelo nome direto do agy `mcp_<servidor>_<8 hex minúsculo>_<ferramenta>` (título com `Run ` na frente) em vez de `call_mcp_tool`/`MCP Tool`.
// Outros formatos reconhecidos: Claude Code/Codex `mcp__<servidor>__<ferramenta>`, agy por descrição `MCP Tool <ferramenta>` (título), `batuta__<ferramenta>` e `batuta_<ferramenta>`.
// Nada genérico: `foo_bar`, `playwright_browser_navigate` (sem prefixo) e `mcp_foo` não são MCP aqui.

export const FERRAMENTAS_CANAL = ['entregar_resultado', 'reportar_bloqueio', 'remover_arquivos', 'reportar_reproducao'];
const CANAL = new Set(FERRAMENTAS_CANAL);
const NOME_DIRETO = /^mcp_([A-Za-z0-9._-]+?)_([0-9a-f]{8})_([A-Za-z0-9._-]+)$/;
const semPrefixoRun = (texto) => { const s = String(texto ?? ''); return s.startsWith('Run ') ? s.slice(4) : s; };

/** Nome direto do agy, com ou sem `Run ` na frente. Token inteiro; null fora do formato. */
export function analisarNomeDiretoAgy(texto) {
  const s = semPrefixoRun(texto);
  if (!s || /\s/.test(s)) return null;
  const m = NOME_DIRETO.exec(s);
  if (!m) return null;
  return { servidor: m[1], ferramenta: m[3], formato: 'agy-direto' };
}

/** Formatos explícitos antigos (Claude/Codex, por descrição, batuta) e o nome direto do agy. */
export function analisarNomeMcp(texto) {
  const bruto = String(texto ?? '');
  const direto = analisarNomeDiretoAgy(bruto);
  if (direto) return direto;
  let s = bruto.trim();
  if (!s) return null;

  let m = /^mcp__((?:[^_]|_(?!_))+)__(.+)$/i.exec(s);
  if (m) return { servidor: m[1], ferramenta: m[2], formato: 'mcp__' };

  if (/^MCP Tool\s+/i.test(s)) {
    const corpo = s.replace(/^MCP Tool\s+/i, '').trim();
    m = /^batuta(?:__|[_/:.])(.+)$/i.exec(corpo);
    if (m) return { servidor: 'batuta', ferramenta: m[1], formato: 'legado' };
    m = /^([A-Za-z0-9-]+)__(.+)$/.exec(corpo);
    if (m) return { servidor: m[1], ferramenta: m[2], formato: 'legado' };
    return { servidor: null, ferramenta: corpo, formato: 'agy-antigo' };
  }
  if (/^Run\s+/i.test(s)) return null;

  m = /^batuta(?:__|[_/:.])(.+)$/i.exec(s);
  if (m) return { servidor: 'batuta', ferramenta: m[1], formato: 'legado' };
  if (CANAL.has(s.toLowerCase())) return { servidor: null, ferramenta: s, formato: 'simples' };
  return null;
}

/** O texto é canal do batuta no formato antigo, como a política já reconhecia. */
const CANAL_ANTIGO = /^(?:mcp__)?(?:batuta(?:__|[_/:.]))?(entregar_resultado|reportar_bloqueio|remover_arquivos|reportar_reproducao)$/i;
export function ehCanalBatutaAntigo(texto) {
  return CANAL_ANTIGO.test(String(texto ?? '').trim());
}

/** O texto é canal do batuta no nome direto do agy (servidor `batuta` exato, em minúsculas). */
export function ehCanalBatutaDireto(texto) {
  const a = analisarNomeDiretoAgy(texto);
  return !!a && a.servidor === 'batuta' && CANAL.has(String(a.ferramenta).toLowerCase());
}

/** Canal do batuta em qualquer formato reconhecido (antigo ou nome direto do agy). */
export function ehCanalBatuta(texto) {
  return ehCanalBatutaAntigo(String(texto ?? '').trim().replace(/^MCP Tool\s*/i, '')) || ehCanalBatutaDireto(texto);
}

/**
 * Pedido de permissão sem nome nem comando (adaptador do Codex 2.13): a ferramenta MCP só aparece no passo já aberto, com o mesmo
 * toolCallId e o título `servidor: ferramenta`. Sem juntar os dois, a política via um comando vazio e negava até o canal do hub.
 * Só vale para o pedido que o adaptador marca como de ferramenta MCP; qualquer outro segue como veio.
 * Os argumentos (`{ server, tool, arguments }` do passo) vão juntos, porque a política confere o endereço por eles. Servidor que não é
 * o canal do hub, sem argumentos legíveis, fica como veio e é negado.
 */
export function completarPedido(req, passo) {
  const tc = req?.toolCall || {};
  if (req?._meta?.is_mcp_tool_approval !== true || tc.name || tc.title || tc.rawInput?.command) return req;
  const m = /^([\w.-]+): ([\w.-]+)$/.exec(String(passo?.base || ''));
  const entrada = passo?.entrada;
  if (!m || (entrada?.server && entrada.server !== m[1])) return req;
  let args = entrada?.arguments;
  if (typeof args === 'string') { try { args = JSON.parse(args); } catch { args = null; } }
  const legivel = !!args && typeof args === 'object' && !Array.isArray(args);
  if (!legivel && m[1] !== 'batuta') return req;
  return { ...req, toolCall: { ...tc, kind: 'other', title: `mcp__${m[1]}__${m[2]}`, rawInput: legivel ? args : {} } };
}

/**
 * Nome direto do pedido: o `name` precisa ser vazio, genérico (`other`, `call_mcp_tool`) ou um nome direto.
 * Com `name` de ferramenta conhecida, o título não conta; dois nomes diretos diferentes negam o pedido.
 */
export function nomeDiretoDoPedido(nome, titulo) {
  const n = String(nome ?? '');
  const dNome = analisarNomeDiretoAgy(n);
  const dTitulo = analisarNomeDiretoAgy(titulo);
  const elegivel = !n || /^(?:other|call_mcp_tool)$/i.test(n) || !!dNome;
  if (!elegivel) return { nome: null, conflito: false };
  if (dNome && dTitulo && semPrefixoRun(n) !== semPrefixoRun(titulo)) return { nome: null, conflito: true };
  return { nome: dNome || dTitulo || null, conflito: false };
}
