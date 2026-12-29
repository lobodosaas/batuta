// Explicação curta da negação de permissão, para o agente: qual regra negou, por quê e o que o papel pode fazer.
// Tudo vem do que a política já sabe (papel e áreas do ctx); nenhuma regra nova.

import { textoDeTestePesado } from './teste-pesado.mjs';
import { limiteDoPapel } from './limite-papel.mjs';
import { mascarar } from './mascarar.mjs';

const MOTIVOS = [
  [/^teste-pesado-trava-ocupada/, 'um verify do hub tem a trava de CPU desta máquina'],
  [/^arquitetura-protegida/, 'docs/arquitetura/** é lei do projeto: só o arquiteto altera, com ADR, no estágio dele; peça ao orquestrador'],
  [/^aceite-protegido/, 'a pasta da suíte de aceite (team.json → qualidade.pasta) é do papel qualidade: o dev não altera o teste; se ele está errado, chame reportar_bloqueio (tipo spec, citando aceite) e a correção volta à qualidade'],
  [/^controle-do-hub-protegido/, 'a pasta de controle do hub (team.json e registros) só o hub e o dono mudam; pedir mudança de configuração vai pelo orquestrador ao dono'],
  [/^orquestrador-/, 'o que é do hub e do dono (pipeline, VISION.md, freios, chaves do team.json, comandos do dono, tokens) o orquestrador não faz pela ferramenta; use o hub pela linha de comando ou deixe a pendência ao dono'],
  [/^plano-protegido/, 'o plano.html e os arquivos de controle do hub só mudam pelo hub, e nenhum papel roda os comandos dele, fora o `saude` do tester'],
  [/^(comando-proibido|comando-indireto|criar-link|docker-desligado)/, 'este comando está na lista de proibidos para os agentes'],
  [/^(tester-|comando-ilegivel)/, 'o shell do tester só aceita leitura simples e gravação na pasta tmp do run'],
  [/^reviewer-/, 'este papel só lê: não instala nem grava por shell'],
  [/^gerente-/, 'o gerente só roda os comandos do hub da própria fase e git de leitura'],
  [/^mcp-/, 'este MCP ou endereço não está liberado para o papel'],
  [/^limite-do-papel/, 'o limite de escrita da persona (escreve: e nunca:) não cobre este caminho; se o arquivo é gerado (lockfile, snapshot) e legítimo para a tarefa, chame reportar_bloqueio com o caminho: o dono o libera em team.json → limites.gerados, e o bloqueio não conta no freio'],
  [/^(escrita-fora|pasta-externa)/, 'o caminho está fora da área de escrita do papel'],
  [/^leitura-fora/, 'o caminho está fora da área de leitura do papel'],
  [/^apagar-proibido/, 'nenhum agente apaga arquivo por ferramenta (use remover_arquivos)'],
  [/^arquivo-com-segredo/, 'o arquivo guarda segredo do hub'],
  [/^rede-fora/, 'o host não está na lista de rede permitida'],
];

const lista = (a) => [...new Set((a || []).filter(Boolean))].join(', ');

/** O que o papel pode fazer, derivado do ctx da política. `shellRestrito`: o shell do tester passou pela lista de permissão (comandoDoTester). */
export function permitidoDoPapel(ctx, { shellRestrito = false } = {}) {
  const papel = ctx?.papel;
  const partes = [];
  // E2e sem app (ctx.semApp): o trabalho do tester é rodar a suíte pelo shell; dizer que shell não pode e mandar usar o navegador contradizia o pedido.
  // Com app também: dizer que o shell só lê fazia o tester desistir da suíte, que a política libera, e bloquear a demanda.
  if (papel === 'tester') partes.push(ctx?.semApp ? 'pelo shell, rode a suíte de testes e o exemplo de uso do projeto, e grave logs só na pasta tmp do run'
    : shellRestrito ? 'comandos de shell não são permitidos além de leitura simples e gravação na pasta tmp do run'
      : 'pelo shell, rode a suíte de testes do projeto e o `saude` do hub, leia arquivos e grave logs só na pasta tmp do run (a recusa vale para este comando, não para o shell todo)');
  else if (['reviewer', 'batedor', 'gerente'].includes(papel)) partes.push('este papel só lê: use as ferramentas de leitura e não grave por shell');
  if (ctx?.mcp?.length) partes.push(`use as ferramentas do MCP ${lista(ctx.mcp)}${ctx.rede?.length ? ` (hosts permitidos: ${lista(ctx.rede)})` : ''} para o que o shell faria`);
  const lim = limiteDoPapel(papel);
  if (lim) partes.push(`o limite do papel ${papel} é escreve: ${lim.escreve.join(', ') || 'nada'}; nunca: ${lim.nunca.join(', ') || 'nada'} (globs relativos à pasta de trabalho)`);
  if (ctx?.escrita?.length) partes.push(`grave só em ${lista(ctx.escrita)}`);
  if (ctx?.leitura?.length) partes.push(`leia só em ${lista(ctx.leitura)}`);
  return partes;
}

/** Texto para o agente. extra.resultado: caminho do resultado do run. */
export function explicarNegacao(d, ctx, extra = {}) {
  if (d.regra === 'teste-pesado-trava-ocupada') return mascarar(`Negado pela política do hub: regra "${d.regra}"; pedido: ${String(d.alvo || '').replace(/\s+/g, ' ').slice(0, 160)}. ${textoDeTestePesado()}`);
  const generico = (MOTIVOS.find(([re]) => re.test(d.regra)) || [])[1] || 'a política do hub não libera esta ação para o papel';
  // O motivo específico da regra (ex.: shellDoOrquestrador) vem primeiro; o texto genérico pode continuar depois.
  const especifico = d.motivo ? String(d.motivo).replace(/\s+/g, ' ').trim() : '';
  const motivo = especifico ? `${especifico} ${generico}` : generico;
  const alvo = String(d.alvo || d.ferramenta || '').replace(/\s+/g, ' ').slice(0, 160);
  const permitido = permitidoDoPapel(ctx, { shellRestrito: !!d.shellRestrito || /^tester-/.test(String(d.regra)) });
  const resultado = extra.resultado ? `Grave o resultado em ${extra.resultado} (ferramenta entregar_resultado ou o arquivo).` : 'Entregue o resultado pela ferramenta entregar_resultado.';
  return mascarar(`Negado pela política do hub: regra "${d.regra}" (${motivo})${alvo ? `; pedido: ${alvo}` : ''}. ${permitido.length ? `Permitido para ${ctx?.papel || 'o papel'}: ${permitido.join('; ')}.` : ''} Não tente contornar: siga por um caminho permitido e, se não houver nenhum, reporte o bloqueio com esta regra. ${resultado}`.replace(/\s+/g, ' ').trim());
}

/** Uma explicação por regra por execução: devolve o texto na primeira vez, null nas seguintes. */
export function criarAvisosDeNegacao() {
  const vistas = new Set();
  return (d, ctx, extra) => (vistas.has(d.regra) ? null : (vistas.add(d.regra), explicarNegacao(d, ctx, extra)));
}
