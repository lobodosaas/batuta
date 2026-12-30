// Fonte única dos papéis do time. Motores, MCPs, worker, doctor, painel Time e Estúdio leem daqui: papel novo entra nesta tabela
// (e ganha persona em agy-plugin/agents/<persona>.md) e aparece em todos eles. O Estúdio recebe a lista do servidor.
//   persona:  nome da persona do agy (sdlc-<papel>)
//   mcp:      recebe MCPs em team.json → mcp.<papel> (o gerente usa só as ferramentas do hub)
//   mcpPadrao: MCPs de um projeto novo
//   tecnico:  papel de decisão (produto, arquitetura, qualidade): escreve artefato, nunca código do produto
export const PAPEIS_TIME = {
  dev: { persona: 'sdlc-dev', mcp: true },
  reviewer: { persona: 'sdlc-reviewer', mcp: true },
  tester: { persona: 'sdlc-tester', mcp: true, mcpPadrao: ['playwright'] },
  document: { persona: 'sdlc-document', mcp: true },
  gerente: { persona: 'sdlc-gerente', mcp: false },
  produto: { persona: 'sdlc-produto', mcp: true, tecnico: true },
  arquiteto: { persona: 'sdlc-arquiteto', mcp: true, tecnico: true },
  qualidade: { persona: 'sdlc-qualidade', mcp: true, tecnico: true },
};

/** Papéis com motor, modelo e esforço próprios no team.json (a ordem é a do painel Time). */
export const PAPEIS = Object.keys(PAPEIS_TIME);
/** Papéis que recebem MCPs (team.json → mcp). */
export const PAPEIS_MCP = PAPEIS.filter((p) => PAPEIS_TIME[p].mcp);
/** Papéis de decisão: produto, arquiteto e qualidade. */
export const PAPEIS_TECNICOS = PAPEIS.filter((p) => PAPEIS_TIME[p].tecnico);
/** Persona de cada papel; o batedor não tem motor próprio (usa o do dev) mas tem persona. */
export const PERSONA = { ...Object.fromEntries(PAPEIS.map((p) => [p, PAPEIS_TIME[p].persona])), batedor: 'sdlc-batedor' };
/**
 * Identidade do orquestrador na política (W7). Fica fora de PAPEIS: ele não tem motor, modelo nem MCP no team.json do time.
 * `nunca`: o que o orquestrador não escreve nunca (hub e dono); `escreveComDemanda`: com demanda rodando, só isto (planejamento e
 * decisões; o resto é código do produto, do time). A mesma lista vale no hook do Claude (guard-orquestrador) e na política (policy.mjs).
 */
export const ORQUESTRADOR = {
  persona: 'orquestrador',
  nunca: ['.agy-sdlc/wt/**', 'specs/*/pipeline.json', 'specs/*/revisao.json', 'specs/*/rubrica-revisao.md', '.agy-sdlc/ausente.json', 'VISION.md', '.agy-sdlc/batedor/**', '.agy-sdlc/pausa.json', '.agy-sdlc/parada.json', '.agy-sdlc/team-origem.json', '.agy-sdlc/intents-de-fora.json', '.agy-sdlc/intents-aprovados.json', 'docs/arquitetura/**', 'docs/adr/**', '.agy-sdlc/segredos/**'],
  escreveComDemanda: ['specs/**', 'intent/**', '.agy-sdlc/**', 'docs/planos/**', 'docs/decisions.md'],
};
/** team.json → mcp de um projeto novo: uma lista por papel que recebe MCP. */
export const mcpPadrao = () => Object.fromEntries(PAPEIS_MCP.map((p) => [p, [...(PAPEIS_TIME[p].mcpPadrao || [])]]));
