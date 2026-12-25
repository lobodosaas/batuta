// Fonte única do que cada harness (motor) sabe fazer (etapa 6, A5). Folha: não importa nada do hub, para qualquer módulo poder
// ler daqui. As listas MOTORES, HARNESS_TUI, MOTORES_ADAPTADOR e os níveis de esforço derivam desta tabela; o doctor confere
// com ela o harness que o dono escolheu para o orquestrador (orquestradorDoTeam).
//
// Campos (todos obrigatórios em cada harness):
//   hook_pre_ferramenta     o harness chama um hook antes de cada ferramenta (a ponte aplica a política do hub por chamada)
//   evento_stop             tem evento de fim de turno (a ponte acompanha o progresso)
//   tui_ponte               abre como TUI real no card, com a política pela ponte de hooks
//   acp                     o hub fala com ele por ACP (ele mesmo ou um adaptador)
//   adaptador_acp           o ACP vem de um adaptador npm de versão fixada (adaptadores.mjs)
//   mcp                     aceita servidores MCP (o canal batuta, o MCP do orquestrador)
//   aviso_fim_segundo_plano avisa a sessão quando um processo em segundo plano termina (sem isso, o orquestrador agenda despertar)
//   sandbox_so              sandbox do sistema operacional para os comandos da sessão (true, false ou 'condicional': o Codex depende do
//                           sistema: no Linux o bubblewrap precisa do namespace sem privilégio, que o Ubuntu 24.04 bloqueia por padrão;
//                           no Windows a sandbox sem administrador não deixa criar processo filho; sondagem em sandbox-codex.mjs)
//   orquestrador            'ponte' (política por chamada, como Claude e Codex), 'mcp' (só ferramentas MCP, sem shell: agy,
//                           E6-7), 'permissao' (OpenCode 2.x, W10: sem shell, pelo canal MCP; leitura, busca e escrita passam pela
//                           política a cada pedido de permissão do servidor dele) ou null (não serve de orquestrador)
//   niveis_esforco          níveis aceitos pelo harness (null: o esforço vai no id do modelo ou não existe)
export const CAPACIDADES = {
  agy: { hook_pre_ferramenta: false, evento_stop: false, tui_ponte: false, acp: true, adaptador_acp: false, mcp: true, aviso_fim_segundo_plano: false, sandbox_so: false, orquestrador: 'mcp', niveis_esforco: null },
  opencode: { hook_pre_ferramenta: false, evento_stop: false, tui_ponte: false, acp: true, adaptador_acp: false, mcp: true, aviso_fim_segundo_plano: false, sandbox_so: false, orquestrador: 'permissao', niveis_esforco: null },
  claude: { hook_pre_ferramenta: true, evento_stop: true, tui_ponte: true, acp: true, adaptador_acp: true, mcp: true, aviso_fim_segundo_plano: true, sandbox_so: false, orquestrador: 'ponte', niveis_esforco: ['low', 'medium', 'high', 'xhigh', 'max'] },
  codex: { hook_pre_ferramenta: true, evento_stop: true, tui_ponte: true, acp: true, adaptador_acp: true, mcp: true, aviso_fim_segundo_plano: false, sandbox_so: 'condicional', orquestrador: 'ponte', niveis_esforco: ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'] },
};

export const HARNESSES = Object.keys(CAPACIDADES);
export const CAMPOS_CAPACIDADE = Object.keys(CAPACIDADES.claude);

/** Capacidade `campo` do harness; harness desconhecido não tem nenhuma (false/null). */
export const capacidade = (harness, campo) => CAPACIDADES[harness]?.[campo] ?? null;
/** Harnesses (na ordem da tabela) que têm a capacidade booleana `campo`. */
export const harnessesCom = (campo) => HARNESSES.filter((h) => CAPACIDADES[h][campo] === true);

export const NOME_HARNESS = { agy: 'Antigravity (agy)', opencode: 'OpenCode', claude: 'Claude Code', codex: 'Codex' };
export const ORQUESTRADOR_PADRAO = 'claude';

/**
 * `team.json → orquestrador`: { motor, modelo, esforco, reserva: { motor, modelo } } (harness = nome antigo de motor;
 * com os dois, vale motor). Sem a chave (ou com valor inválido) vale o Claude, como sempre foi. `reserva` é o harness
 * que assume quando a cota do principal acaba.
 */
export function orquestradorDoTeam(team) {
  const o = team?.orquestrador && typeof team.orquestrador === 'object' && !Array.isArray(team.orquestrador) ? team.orquestrador : {};
  const texto = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const motor = texto(o.motor) || texto(o.harness);
  const r = o.reserva && typeof o.reserva === 'object' && !Array.isArray(o.reserva) ? o.reserva : (typeof o.reserva === 'string' ? { harness: o.reserva } : null);
  const motorReserva = r ? (texto(r.motor) || texto(r.harness)) : null;
  const reserva = r && motorReserva ? { harness: motorReserva, modelo: texto(r.modelo) } : null;
  return { harness: motor || ORQUESTRADOR_PADRAO, modelo: texto(o.modelo), esforco: texto(o.esforco), reserva, explicito: !!motor };
}

/**
 * O harness serve de orquestrador? → { serve, via, motivo }. via: 'ponte' (Claude e Codex), 'mcp' (agy, só pelo caminho
 * MCP sem shell da E6-7) ou 'permissao' (OpenCode 2.x, sem shell, W10). Harness desconhecido não serve.
 */
export function avaliarOrquestrador(harness) {
  const c = CAPACIDADES[harness];
  if (!c) return { serve: false, via: null, motivo: `harness desconhecido: ${harness} (use ${HARNESSES.filter((h) => CAPACIDADES[h].orquestrador).join(', ')})` };
  if (c.orquestrador === 'ponte') return { serve: true, via: 'ponte', motivo: 'política por chamada pela ponte de hooks' };
  if (c.orquestrador === 'mcp') return { serve: true, via: 'mcp', motivo: 'só pelo caminho MCP sem shell (E6-7): a trava é a lista estática de ferramentas do agy, não a política por chamada' };
  if (c.orquestrador === 'permissao') return { serve: true, via: 'permissao', motivo: 'sem shell (W10): opera pelo canal MCP do hub; leitura, busca e escrita de arquivo passam pela política a cada pedido de permissão do servidor OpenCode, que só o Estúdio responde' };
  return { serve: false, via: null, motivo: `${NOME_HARNESS[harness] || harness} não tem hook de pré-ferramenta nem caminho MCP sem shell: não segura a política do orquestrador` };
}
