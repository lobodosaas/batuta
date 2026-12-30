// Executa UM agente agy por ACP até ele gravar o resultado: política, eventos, watchdog, retomada.
import { existsSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { AcpClient, mcpCanal, mcpServer } from './acp.mjs';
import { decidir } from './policy.mjs';
import { criarAvisosDeNegacao, explicarNegacao } from './aviso-negacao.mjs';
import { agora, anexarJsonl, gravarJson, gravarTexto, lerJson, lerJsonl } from './util.mjs';
import { alertar } from './alertas.mjs';
import { registrarNegacao } from './negacoes.mjs';
import { ARQ_SERVIDOR_OC, COTA, MOTORES_ADAPTADOR, ehErroAuth, mensagemQueda, acpDe, avisoDeCota, limiteDoUpdate, resetDaCota, chamadasDoCodigo, ajustarEsforco, niveisAgy, separarSufixoAgy, textoPersona } from './motores.mjs';
import { NOTA_CANAL_CODEX, NOTA_SANDBOX_CODEX, SESSAO_ACP } from './adaptadores.mjs';
import { completarPedido } from './nome-mcp.mjs';
import { randomBytes } from 'node:crypto';
import { mascarar } from './mascarar.mjs';
import { semSegredos as ocultar } from './segredos.mjs';
import { encerrarProcessosEm } from './processos.mjs';
import { entregaDoRun, recusaNoTexto, validarResultado } from './resultado.mjs';
import { cobrancaEntrega, LEMBRETE_ENTREGA } from './canal.mjs';
import { PERSONA } from './papeis.mjs';



/**
 * @param {object} o
 * @param {'dev'|'reviewer'|'tester'|'document'} o.papel
 * @param {string} o.nome  ex.: dev-1
 * @param {string} o.cwd   pasta de trabalho do agente
 * @param {string} o.prompt texto da tarefa
 * @param {string} o.runDir pasta do run (prompt.md, eventos.jsonl, sessao.json, resultado.json)
 * @param {object} o.permissoes { leitura[], escrita[], mcp[], rede[] }
 * @param {object} o.watchdog { sem_evento_min, cutucadas, relancamentos, max_min }
 * @param {{ sessionId: string }} [o.retomar] reabre essa conversa e manda `o.prompt` (a correção) em vez da tarefa;
 *   se não abrir: evento `sessao_nao_retomada` e sessão nova com `o.promptNovo` (a tarefa + passagem)
 * @param {string} [o.promptNovo]
 * @returns {Promise<{ ok: boolean, resultado?: object, erro?: string, sessionId?: string, retomada: boolean }>}
 */
// Agentes em andamento por pasta: vários no mesmo cwd (debate da fundação, lentes da revisão) não podem limpar os processos
// uns dos outros. A limpeza do fim da sessão (encerrarProcessosEm) casa a linha de comando com a pasta, e o canal MCP
// (`--sessao <cwd>`) de quem ainda trabalha casava: o primeiro a terminar derrubava a entrega dos outros.
const ativosPorCwd = new Map();
const chaveCwd = (cwd) => resolve(String(cwd)).toLowerCase();
const outrosNaPasta = (cwd) => (ativosPorCwd.get(chaveCwd(cwd)) || 0) > 1;

/**
 * Por que a ferramenta falhou e em quê, do update do ACP: { erro?, alvo? }. O texto vem em `content` ou em `rawOutput`, conforme a IA; o alvo
 * (arquivo, comando, endereço), do pedido, porque o título costuma ser só o nome da ferramenta.
 */
export function falhaDoUpdate(u, reg = {}) {
  const doConteudo = (Array.isArray(u.content) ? u.content : []).map((c) => c?.content?.text ?? c?.text).filter((x) => typeof x === 'string' && x.trim()).join('\n');
  const cru = typeof u.rawOutput === 'string' ? u.rawOutput : u.rawOutput?.error;
  const erro = doConteudo || (typeof cru === 'string' ? cru : cru?.message) || '';
  const i = reg.entrada && typeof reg.entrada === 'object' ? reg.entrada : {};
  const alvo = [i.path, i.filePath, i.file_path, i.command, i.url, i.pattern].find((x) => typeof x === 'string' && x.trim()) || '';
  return { ...(erro ? { erro: mascarar(erro).trim().slice(0, 600) } : {}), ...(alvo ? { alvo: mascarar(alvo).slice(0, 200) } : {}) };
}

export async function rodarAgente(o) {
  const abertos = [];
  const info = { retomada: false };
  const chave = chaveCwd(o.cwd);
  ativosPorCwd.set(chave, (ativosPorCwd.get(chave) || 0) + 1);
  try { return { ...(await rodarSessao(o, abertos, info)), retomada: info.retomada }; } finally {
    const n = (ativosPorCwd.get(chave) || 1) - 1;
    if (n > 0) ativosPorCwd.set(chave, n); else ativosPorCwd.delete(chave);
    await Promise.all(abertos.map((c) => c.encerrar()));
  } // erro no meio (disco cheio, EPERM) não deixa o processo do agente vivo; e quando o estágio segue, ele já saiu de fato
}

async function rodarSessao(o, abertos, info) {
  const { papel, nome, cwd, runDir } = o;
  const wd = { sem_evento_min: 8, cutucadas: 2, relancamentos: 2, max_min: 90, ...(o.watchdog || {}) };
  const eventos = join(runDir, 'eventos.jsonl');
  const resultadoArq = join(runDir, 'resultado.json');
  const persona = o.persona || PERSONA[papel];
  const motor = o.motor || 'agy';
  // OpenCode, Claude Code e Codex não carregam personas por nome no ACP: a persona do time vai no começo da tarefa. A
  // conversa reaberta já a tem no histórico: só o prompt de sessão nova leva a persona.
  const ehAdaptador = MOTORES_ADAPTADOR.includes(motor);
  const comPersona = (t) => (motor !== 'agy' ? `${textoPersona(persona)}\n\n---\n\n${motor === 'codex' ? `${NOTA_SANDBOX_CODEX}\n\n---\n\n` : ''}${t}${motor === 'codex' && o.canal !== false ? `\n\n${NOTA_CANAL_CODEX}` : ''}` : t);
  // D-10: segredos que o agente precisa ver (token do Estúdio na URL do tester) não ficam no prompt.md gravado.
  const semSegredos = (t) => ocultar(t, o.segredos);
  const retomar = o.retomar?.sessionId ? o.retomar : null;
  o = { ...o, prompt: retomar ? o.prompt : comPersona(o.prompt), promptNovo: o.promptNovo ? comPersona(o.promptNovo) : o.promptNovo };
  const token = o.canal === false ? null : randomBytes(16).toString('hex');
  if (token) { try { unlinkSync(join(runDir, 'entrega-canal.json')); } catch { /* sem entrega anterior */ } }
  const mcp = [...(o.permissoes?.mcp || []).map((n) => mcpServer(n, { saida: join(runDir, n), origens: o.permissoes?.origens, visivel: o.permissoes?.navegador_visivel === true })), ...(token ? [mcpCanal({ runDir, papel, cwd, token })] : [])];
  const ctx = { papel, cwd, ...o.permissoes, runDir }; // cwd: o pedido de permissão pode trazer caminho relativo à pasta da sessão; runDir: o resultado do próprio run
  let carregando = false; // o session/load repete a conversa antiga em session/update: não é desta sessão
  const sessao = { papel, nome, persona, motor, cwd, commitInicio: o.commitInicio || null, inicio: agora(), fim: null, sessionId: null, pids: [], cutucadas: 0, relancamentos: 0, permissoes: { permitir: 0, negar: 0 } };
  // Pedidos do controle.jsonl já atendidos: os que a sessão anterior deste run leu (troca, mensagem). Run novo começa
  // do zero: o que o dono gravou enquanto a sessão abria vale para ela.
  const controleArq = join(runDir, 'controle.jsonl');
  let anterior = null;
  try { anterior = lerJson(join(runDir, 'sessao.json'), null); } catch { anterior = {}; }
  sessao.controleLidos = !anterior ? 0 : Number.isInteger(anterior.controleLidos) ? anterior.controleLidos : lerJsonl(controleArq).length;
  gravarTexto(join(runDir, 'prompt.md'), semSegredos(o.prompt));
  anexarJsonl(eventos, { tipo: 'inicio', papel, nome, persona, motor, cwd });

  let ultimoEvento = Date.now();
  let opcoesConfig = []; // configOptions do ACP (o OpenCode mostra "effort" depois que o modelo é escolhido)
  let idsModelos = []; // ids de modelo que a sessão aceita (no agy, o esforço vem no fim do id)
  const passosAbertos = new Map(); // toolCallId → nome, título e chamadas do passo (os updates seguintes vêm incompletos)
  let textoAtual = '';
  let textoTurno = '';
  let textoAnterior = ''; // o turno antes deste: a recusa conta só nele e no turno da cobrança
  let textoFinal = ''; // o texto depois da última ferramenta do turno: só ele vale como resposta final
  let limiteAcp = null; // limite avisado pelo adaptador neste turno (quota_exhausted | rate_limited)
  // Mascara antes de cortar (um segredo partido escapa da máscara). Cota e erro de API leem o textoTurno, cru.
  const flushTexto = () => { if (textoAtual.trim()) anexarJsonl(eventos, { tipo: 'texto', mascarado: true, trecho: mascarar(textoAtual).slice(-2000) }); textoAtual = ''; };
  // Erro do backend do modelo (ex.: "⚠ NOT_FOUND (code 404)", cota, 5xx): infra, não culpa do agente.
  const ERRO_API = /⚠\s*([A-Z_]+)\s*\(code (\d{3})\)[^\n]*/;
  const ESPERA_API = (process.env.AGY_SDLC_ESPERA_API || '10,30,60').split(',').map(Number);
  let tentativasApi = 0;

  let semServidor = false; // o `opencode acp` recusou --port/--hostname (OpenCode 2.x): abre sem servidor
  const avisosNegacao = []; // explicações de negação do turno, ainda não entregues ao agente
  const avisoDeNegacao = criarAvisosDeNegacao(); // uma explicação por regra por execução
  // F31: negações do turno em curso (com a explicação, mesmo a repetida) e quando a última aconteceu: se o motor encerra a sessão
  // logo depois de uma negação, o hub registra a causa (sessao_encerrada_por_negacao) e retoma a sessão com a explicação.
  let negadosTurno = [];
  let negadoEm = 0;
  const JANELA_NEGACAO_MS = 30000;
  const abrir = () => {
    let servidor = null;
    if (motor === 'opencode' && !semServidor && process.env.AGY_SDLC_OC_SERVIDOR !== '0') {
      servidor = { porta: 47100 + Math.floor(Math.random() * 1800), senha: randomBytes(18).toString('hex') };
      gravarJson(join(runDir, ARQ_SERVIDOR_OC), { url: `http://127.0.0.1:${servidor.porta}`, senha: servidor.senha, cwd, criado: agora() });
    }
    const acp = acpDe(motor, persona, servidor, { chavesApi: o.chavesApi === true });
    const env = { ...acp.env, ...(motor === 'agy' ? { AGY_CLI_DISABLE_AUTO_UPDATE: '1' } : {}), ...(motor === 'claude' && o.permissoes?.rascunho ? { CLAUDE_CODE_TMPDIR: o.permissoes.rascunho } : {}) };
    const c = new AcpClient({
      comando: acp.cmd, args: acp.args, env,
      cwd,
      onPermission: (pedido) => {
        const req = completarPedido(pedido, passosAbertos.get(pedido?.toolCall?.toolCallId));
        const d = decidir(req, ctx);
        sessao.permissoes[d.decisao]++;
        anexarJsonl(eventos, { tipo: 'permissao', ferramenta: d.ferramenta, alvo: d.alvo, decisao: d.decisao, regra: d.regra });
        if (d.decisao === 'negar') registrarNegacao(runDir, { papel, regra: d.regra, alvo: d.alvo }); // W3: a terceira igual vira pendência do dono
        if (d.decisao === 'negar' && sessao.permissoes.negar === 3) alertar(runDir, 'permissao', `3 pedidos negados; o último: ${d.ferramenta} ${String(d.alvo).slice(0, 200)} (${d.regra})`);
        if (d.decisao === 'negar') {
          // A recusa do ACP não leva texto: a explicação chega como orientação no próximo turno (mesma fila das mensagens do orquestrador).
          const aviso = avisoDeNegacao(d, ctx, { resultado: resultadoArq });
          if (aviso) { avisosNegacao.push(aviso); anexarJsonl(eventos, { tipo: 'negacao_explicada', regra: d.regra }); }
          negadosTurno.push({ regra: d.regra, ferramenta: d.ferramenta, alvo: String(d.alvo || '').replace(/\s+/g, ' ').slice(0, 160), explicacao: aviso || explicarNegacao(d, ctx, { resultado: resultadoArq }) });
          negadoEm = Date.now();
        }
        ultimoEvento = Date.now();
        return d.optionId ? { optionId: d.optionId } : null;
      },
    });
    c.on('update', (u) => {
      if (carregando) return;
      ultimoEvento = Date.now();
      const tipo = u.sessionUpdate;
      if (tipo === 'config_option_update') { if (Array.isArray(u.configOptions)) opcoesConfig = u.configOptions; return; }
      const lim = limiteDoUpdate(u); // Claude e Codex avisam a cota também por session_info_update
      if (lim) { limiteAcp = lim; anexarJsonl(eventos, { tipo: 'limite', categoria: lim.categoria }); return; }
      if (tipo === 'agent_message_chunk') { const t = u.content?.text || ''; textoAtual += t; textoTurno += t; textoFinal += t; return; }
      if (tipo === 'tool_call' || tipo === 'tool_call_update') {
        textoFinal = '';
        flushTexto();
        // OpenCode 2.x: o update final não repete nome nem título, e o `execute` (code mode) leva o código só no rawInput do update em andamento.
        const ant = passosAbertos.get(u.toolCallId) || {};
        const reg = { ferramenta: u.name || ant.ferramenta || u.kind || '', base: u.title || ant.base || '', chamadas: (typeof u.rawInput?.code === 'string' && chamadasDoCodigo(u.rawInput.code)) || ant.chamadas || '', entrada: u.rawInput ?? ant.entrada ?? null };
        if (u.toolCallId) passosAbertos.set(u.toolCallId, reg);
        if (tipo === 'tool_call' || u.status === 'completed' || u.status === 'failed') {
          anexarJsonl(eventos, { tipo: 'passo', ferramenta: reg.ferramenta, titulo: mascarar(reg.chamadas ? `${reg.base || 'execute'}: ${reg.chamadas}` : reg.base), status: u.status || 'pending', toolCallId: u.toolCallId, ...(u.status === 'failed' ? falhaDoUpdate(u, reg) : {}) });
          if (u.status === 'failed') { const saida = JSON.stringify(u.content || u.rawOutput || ''); if (/EPERM|operation not permitted|UnauthorizedAccess|Access is denied|EACCES/i.test(saida)) alertar(runDir, 'sandbox', mascarar(`${u.title || ''}: ${saida}`).slice(0, 600)); }
        }
      }
    });
    sessao.pids.push(c.proc.pid);
    abertos.push(c);
    return c;
  };

  let inicioTotal = Date.now(); // anda para frente o tempo em que o dono assumiu (não conta no max_min)
  let cliente = abrir();
  const fechar = (extra) => {
    flushTexto();
    sessao.fim = agora();
    Object.assign(sessao, extra);
    gravarJson(join(runDir, 'sessao.json'), sessao);
    cliente.kill();
    const sobra = o.pastaDividida || outrosNaPasta(cwd) ? [] : encerrarProcessosEm(cwd, { poupar: o.poupar?.() }); // processos que o agente deixou rodando no worktree (dividida: o estágio limpa no fim)
    if (sobra.length) anexarJsonl(eventos, { tipo: 'limpeza', encerrados: sobra.length, exemplos: sobra.slice(0, 3).map((p) => p.cmd) });
  };

  // Modelo fixo por papel + reservas: o padrão do ACP muda sozinho e às vezes responde 404.
  const modelos = [o.modelo, ...(o.reservas || [])].filter(Boolean);
  let iModelo = 0;
  // Esforço pedido (team.json → esforco), ajustado ao que o modelo aceita (nível mais próximo; empate, o menor).
  const registrarEsforco = (aplicado, suportados) => {
    sessao.esforco = aplicado;
    anexarJsonl(eventos, { tipo: 'esforco', pedido: o.esforco, aplicado, niveis: suportados });
    if (aplicado && aplicado !== o.esforco) anexarJsonl(eventos, { tipo: 'esforco-ajustado', pedido: o.esforco, aplicado, niveis: suportados });
  };
  // agy: o esforço faz parte do id ("gemini-4-hydrogen" + "high" → "gemini-4-hydrogen-high").
  const idDoAgy = (id) => {
    if (motor !== 'agy' || !o.esforco) return { id };
    const { base } = separarSufixoAgy(id);
    const niveis = niveisAgy(base, idsModelos);
    if (!niveis.length) return { id };
    const nivel = ajustarEsforco(o.esforco, niveis);
    return { id: `${base}-${nivel}`, nivel, niveis };
  };
  const aplicarEsforcoOpencode = async () => {
    if (motor !== 'opencode' || !o.esforco) return;
    await new Promise((r) => setTimeout(r, 300)); // o config_option_update do modelo chega logo depois do set_model
    const opcao = opcoesConfig.find((x) => x.id === 'effort');
    const niveis = (opcao?.options || []).map((x) => x.value).filter((v) => v !== 'default');
    if (!opcao) { registrarEsforco(null, []); return; } // modelo sem níveis
    const nivel = ajustarEsforco(o.esforco, niveis);
    if (!nivel) { registrarEsforco(null, niveis); return; }
    try { await cliente.call('session/set_config_option', { sessionId: sessao.sessionId, configId: 'effort', value: nivel }, 30000); registrarEsforco(nivel, niveis); }
    catch (e) { anexarJsonl(eventos, { tipo: 'erro', fase: 'esforco', erro: `effort ${nivel}: ${e.message}` }); }
  };
  // Claude Code e Codex: o adaptador começa em modo que escreve sem perguntar ao hub. Antes de qualquer prompt o modo vai
  // para o que pede permissão (a política do hub decide). Se o adaptador recusar, a sessão não abre: nunca roda solta.
  const prenderModo = async () => {
    const cfg = SESSAO_ACP[motor];
    const r = await cliente.setConfig(sessao.sessionId, 'mode', cfg.modo);
    const atual = (r?.configOptions || []).find((x) => x.id === 'mode')?.currentValue;
    // Falha fechada: sem a confirmação explícita do modo seguro a sessão não abre (nenhum prompt sai).
    if (atual !== cfg.modo) throw new Error(atual ? `o adaptador ficou em modo ${atual}, não em ${cfg.modo}` : `o adaptador não confirmou o modo ${cfg.modo} (resposta sem configOptions): sessão não aberta por segurança`);
    anexarJsonl(eventos, { tipo: 'modo', modo: cfg.modo });
  };
  // set_model não existe nos adaptadores: modelo e esforço são opções da sessão (set_config_option), reaplicados a cada
  // abertura (session/load não guarda o esforço). Id "modelo[esforco]" (formato do Codex) separa os dois.
  const aplicarAdaptador = async (estrito) => {
    const cfg = SESSAO_ACP[motor];
    const m = /^(.+)\[(\w+)\]$/.exec(modelos[iModelo] || '');
    const modelo = m ? m[1] : modelos[iModelo];
    const pedido = o.esforco || (m ? m[2] : null);
    let opcoes = opcoesConfig;
    try {
      if (modelo) {
        const r = await cliente.setConfig(sessao.sessionId, cfg.modelo, modelo);
        if (Array.isArray(r?.configOptions)) opcoes = r.configOptions;
        sessao.modelo = modelo;
        anexarJsonl(eventos, { tipo: 'modelo', modelo });
      }
      const opcao = opcoes.find((x) => x.id === cfg.esforco);
      const niveis = (opcao?.options || []).map((x) => x.value).filter((v) => v !== 'default');
      const nivel = opcao ? ajustarEsforco(pedido, niveis) : null;
      if (nivel) { await cliente.setConfig(sessao.sessionId, cfg.esforco, nivel); registrarEsforco(nivel, niveis); }
      else if (pedido) registrarEsforco(null, niveis);
    } catch (e) {
      anexarJsonl(eventos, { tipo: 'erro', fase: 'modelo', erro: `${cfg.modelo} ${modelo || ''}: ${e.message}` });
      if (estrito) throw e; // modelo errado no Claude cai no Opus: melhor não abrir do que gastar a cota sem querer
    }
  };
  const aplicarModelo = async (estrito = false) => {
    if (ehAdaptador) return aplicarAdaptador(estrito);
    if (!modelos[iModelo]) return;
    const alvo = idDoAgy(modelos[iModelo]);
    try {
      // OpenCode 2.x: sem session/set_model; o modelo é a opção "model" da sessão (anunciada no session/new). Versão antiga: set_model.
      if (motor === 'opencode' && opcoesConfig.some((x) => x.id === 'model')) {
        const r = await cliente.setConfig(sessao.sessionId, 'model', alvo.id);
        if (Array.isArray(r?.configOptions)) opcoesConfig = r.configOptions;
        const atual = opcoesConfig.find((x) => x.id === 'model')?.currentValue;
        if (atual && atual !== alvo.id) throw new Error(`o motor ficou em ${atual}`);
      } else await cliente.call('session/set_model', { sessionId: sessao.sessionId, modelId: alvo.id }, 30000);
      sessao.modelo = alvo.id;
      anexarJsonl(eventos, { tipo: 'modelo', modelo: alvo.id });
      if (alvo.nivel) registrarEsforco(alvo.nivel, alvo.niveis);
      else if (motor === 'agy' && o.esforco) registrarEsforco(null, []);
      await aplicarEsforcoOpencode();
    } catch (e) { anexarJsonl(eventos, { tipo: 'erro', fase: 'modelo', erro: `${motor === 'opencode' && opcoesConfig.some((x) => x.id === 'model') ? 'set_config_option model' : 'set_model'} ${alvo.id}: ${e.message}` }); }
  };

  let proximoPrompt = o.prompt;
  const metaDaSessao = ehAdaptador ? SESSAO_ACP[motor].meta : null; // Claude: sem a config pessoal do usuário (settingSources vazio)
  // Vários OpenCode abrindo juntos disputam o SQLite dele: "database is locked" na abertura passa sozinho. Até 3 tentativas.
  const ESPERA_LOCK = (process.env.AGY_SDLC_OC_ESPERA_LOCK || '1500,4000').split(',').map(Number);
  let tentativasLock = 0;
  while (true) try {
    try { await cliente.initialize(); } catch (e) {
      // OpenCode 2.x: `acp` não aceita --port/--hostname e sai antes do initialize. Reabre uma vez sem servidor (o card perde o "attach").
      await new Promise((r) => setTimeout(r, 150)); // o stderr pode chegar depois do exit
      const motivo = /Unrecognized flag: --(?:port|hostname)[^\n]*/.exec(cliente.stderr)?.[0];
      if (motor !== 'opencode' || semServidor || !motivo) throw e;
      anexarJsonl(eventos, { tipo: 'servidor_indisponivel', motivo });
      semServidor = true;
      cliente.kill();
      try { unlinkSync(join(runDir, ARQ_SERVIDOR_OC)); } catch { /* sem arquivo */ }
      cliente = abrir();
      await cliente.initialize();
    }
    let s = null;
    if (retomar) {
      try {
        // O OpenCode só reabre sessão se anunciar loadSession; o agy reabre sempre.
        if (motor === 'opencode' && !cliente.capacidades?.loadSession) throw new Error('o motor não anuncia loadSession');
        carregando = true;
        const l = await cliente.loadSession(retomar.sessionId, cwd, mcp, metaDaSessao);
        await new Promise((r) => setTimeout(r, 50)); // o replay da conversa pode chegar logo depois da resposta
        carregando = false;
        s = { sessionId: retomar.sessionId, models: l?.models, configOptions: l?.configOptions };
        info.retomada = true;
        sessao.retomada = true;
        anexarJsonl(eventos, { tipo: 'sessao_retomada', sessionId: retomar.sessionId });
      } catch (e) {
        carregando = false;
        anexarJsonl(eventos, { tipo: 'sessao_nao_retomada', motivo: e.message });
        if (!cliente.vivo) { cliente.kill(); cliente = abrir(); await cliente.initialize(); } // o motor caiu junto: processo novo
        proximoPrompt = o.promptNovo || o.prompt;
        gravarTexto(join(runDir, 'prompt.md'), semSegredos(proximoPrompt));
      }
    }
    if (!s) s = await cliente.newSession(cwd, mcp, metaDaSessao);
    sessao.sessionId = s.sessionId;
    sessao.modelo_padrao_acp = s.models?.currentModelId || (s.configOptions || []).find((x) => x.id === 'model')?.currentValue || null; // OpenCode 2.x: o padrão vem na opção "model"
    idsModelos = (s.models?.availableModels || []).map((m) => m.modelId).filter(Boolean);
    if (Array.isArray(s.configOptions)) opcoesConfig = s.configOptions;
    if (ehAdaptador) { await prenderModo(); await aplicarModelo(true); } // sempre: o load não guarda modo, modelo nem esforço
    // Conversa reaberta sem a lista de modelos: segue no modelo em que estava (o id do agy leva o esforço no fim).
    else if (!info.retomada || idsModelos.length) await aplicarModelo(); else sessao.modelo = o.modelo || null;
    gravarJson(join(runDir, 'sessao.json'), sessao);
    break;
  } catch (e) {
    if (motor === 'opencode' && !cliente.vivo) await new Promise((r) => setTimeout(r, 100)); // o stderr final chega logo depois do exit
    if (motor === 'opencode' && tentativasLock < ESPERA_LOCK.length && /database is locked/i.test(`${e.message}\n${cliente.stderr}`)) {
      const ms = ESPERA_LOCK[tentativasLock++] + Math.floor(Math.random() * 500);
      anexarJsonl(eventos, { tipo: 'nova_tentativa', motivo: 'database is locked na abertura', n: tentativasLock, espera_ms: ms });
      carregando = false;
      await cliente.encerrar(2000);
      await new Promise((r) => setTimeout(r, ms));
      cliente = abrir();
      continue;
    }
    anexarJsonl(eventos, { tipo: 'erro', fase: 'abrir', erro: e.message, stderr: cliente.stderr.slice(-800) });
    await alertar(runDir, 'nao_abriu', e.message);
    fechar({ erro: e.message });
    return { ok: false, erro: `nao abriu sessao: ${e.message}` };
  }

  // Canal de controle do Estúdio: runDir/controle.jsonl com { acao: 'mensagem'|'cutucar', texto }.
  const fila = [];
  let interrompidoPorControle = false;
  let trocar = null; // o dono pediu outro motor/modelo para esta tarefa (cota, modelo ruim)
  // Assumir: o dono controla o agente pelo terminal do card (Esc, outro modelo, conversa). O hub não cutuca, não
  // cobra e não conta tempo; segue sozinho quando o resultado.json aparecer, ou volta a vigiar no "Devolver".
  let assumido = false;
  let assumidoDesde = 0;
  const marcarAssumido = (v) => {
    if (v === assumido) return;
    assumido = v;
    if (v) assumidoDesde = Date.now(); else { inicioTotal += Date.now() - assumidoDesde; ultimoEvento = Date.now(); interrompidoPorControle = true; }
    sessao.assumido = v;
    gravarJson(join(runDir, 'sessao.json'), sessao);
    anexarJsonl(eventos, { tipo: v ? 'assumido' : 'devolvido' });
  };
  const lerControle = () => {
    const l = lerJsonl(controleArq);
    const novos = l.slice(sessao.controleLidos);
    sessao.controleLidos = l.length;
    for (const c of novos) {
      anexarJsonl(eventos, { tipo: 'controle', acao: c.acao, texto: c.texto || '' });
      if (c.acao === 'mensagem' && c.texto) fila.push(String(c.texto).slice(0, 4000));
      if (c.acao === 'mensagem' || c.acao === 'cutucar') { interrompidoPorControle = true; cliente.cancel(sessao.sessionId); }
      if (c.acao === 'assumir') marcarAssumido(true);
      if (c.acao === 'devolver') marcarAssumido(false);
      if (c.acao === 'trocar' && c.motor) { trocar = { motor: c.motor, modelo: c.modelo || null }; interrompidoPorControle = true; cliente.cancel(sessao.sessionId); }
    }
  };

  let cobrouResultado = false;
  let parado = false;
  let paradoEm = 0; let encerrando = false;
  while (true) {
    if (!assumido && Date.now() - inicioTotal > wd.max_min * 60000) {
      anexarJsonl(eventos, { tipo: 'erro', fase: 'tempo', erro: `passou de ${wd.max_min} min` });
      await alertar(runDir, 'tempo', `passou de ${wd.max_min} min`);
      fechar({ erro: 'tempo_maximo' });
      return { ok: false, erro: 'tempo_maximo', sessionId: sessao.sessionId };
    }

    ultimoEvento = Date.now();
    textoAnterior = textoTurno.slice(-20000);
    textoTurno = '';
    textoFinal = '';
    limiteAcp = null;
    negadosTurno = [];
    let travou = false;
    interrompidoPorControle = false;
    const vigia = setInterval(() => {
      lerControle();
      // E4: o hub encerra a sessão (a vigia do gerente acaba quando o build acaba): cancela o turno e fecha sem cobrar resultado.
      if (!parado && o.parar?.()) { parado = true; paradoEm = Date.now(); cliente.cancel(sessao.sessionId); }
      // A sessão ignorou o cancelamento: o processo do agente é encerrado (o prompt cai e o ramo `parado` fecha a sessão).
      else if (parado && !encerrando && Date.now() - paradoEm > (Number(o.parar_forcado_ms) || 15000)) { encerrando = true; cliente.encerrar?.(2000).catch(() => {}); }
      if (!assumido && Date.now() - ultimoEvento > wd.sem_evento_min * 60000 && !travou) {
        travou = true;
        anexarJsonl(eventos, { tipo: 'cutucada', motivo: `sem evento ha ${wd.sem_evento_min} min` });
        cliente.cancel(sessao.sessionId);
      }
    }, 5000);

    let stop = null;
    let morreu = null;
    try {
      const r = await cliente.prompt(sessao.sessionId, proximoPrompt);
      stop = r?.stopReason;
    } catch (e) {
      morreu = e.message;
    } finally {
      clearInterval(vigia);
      flushTexto();
    }

    if (parado) {
      anexarJsonl(eventos, { tipo: 'parado', motivo: 'encerrado pelo hub' });
      fechar({});
      return { ok: true, parado: true, resultado: { papel, status: 'ok', vigia: true, resumo: 'encerrado pelo hub' }, sessionId: sessao.sessionId };
    }
    // Cota que o adaptador devolve como erro do prompt (Codex: -32603 usageLimitExceeded; 429): é cota, não queda do processo.
    if (morreu && cliente.vivo && COTA.test(morreu)) { textoTurno += `\n${morreu}`; morreu = null; }

    // F31: a sessão acabou (processo saiu ou o turno foi cancelado sem o hub pedir) logo depois de uma permissão negada. O motor
    // tratou a negação como fatal: fica registrado com a regra e a sessão é retomada com a explicação, em vez de passar por "queda".
    const ultimoNegado = negadosTurno[negadosTurno.length - 1] || null;
    const sessaoCaiu = !!(morreu || !cliente.vivo);
    const encerradaPorNegacao = !!ultimoNegado && Date.now() - negadoEm < JANELA_NEGACAO_MS && (sessaoCaiu || (stop === 'cancelled' && !travou));
    if (encerradaPorNegacao) anexarJsonl(eventos, { tipo: 'sessao_encerrada_por_negacao', regra: ultimoNegado.regra, ferramenta: ultimoNegado.ferramenta, alvo: ultimoNegado.alvo, como: sessaoCaiu ? 'processo_saiu' : 'turno_cancelado', detalhe: String(morreu || stop || '').slice(0, 200) });
    const promptDeNegacao = () => {
      const msgs = [...new Set(negadosTurno.map((n) => n.explicacao))];
      avisosNegacao.splice(0);
      return `Pedido negado pela política do hub (a sua sessão acabou logo depois da negação):\n${msgs.map((m) => `- ${m}`).join('\n')}\n\nContinue a MESMA tarefa por um caminho permitido, sem refazer o que já está pronto. ${LEMBRETE_ENTREGA}`;
    };

    if (morreu || !cliente.vivo) {
      // Token vencido / sem login: relançar não resolve; o dono refaz o login do motor deste papel.
      if (morreu && ehErroAuth(morreu)) {
        anexarJsonl(eventos, { tipo: 'erro', fase: 'auth', motor, modelo: o.modelo || null, erro: morreu });
        await alertar(runDir, 'auth', mensagemQueda(motor, o.modelo, morreu));
        fechar({ erro: 'auth' });
        return { ok: false, fase: 'auth', erro: mensagemQueda(motor, o.modelo, morreu), sessionId: sessao.sessionId };
      }
      if (sessao.relancamentos >= wd.relancamentos) {
        anexarJsonl(eventos, { tipo: 'erro', fase: 'processo', erro: morreu || 'processo morreu', stderr: cliente.stderr.slice(-800), ...(encerradaPorNegacao ? { causa: 'negacao', regra: ultimoNegado.regra } : {}) });
        await alertar(runDir, 'caiu_teto', `${morreu || 'processo morreu'}; já relançado ${sessao.relancamentos} vez(es)`);
        fechar({ erro: 'processo_morreu' });
        return { ok: false, erro: mensagemQueda(motor, o.modelo, morreu), sessionId: sessao.sessionId };
      }
      sessao.relancamentos++;
      anexarJsonl(eventos, { tipo: 'relancado', motivo: morreu || 'processo morreu', n: sessao.relancamentos });
      await alertar(runDir, 'caiu', `${morreu || 'processo morreu'}; relançado (${sessao.relancamentos})`);
      cliente.kill();
      cliente = abrir();
      try {
        await cliente.initialize();
        await cliente.loadSession(sessao.sessionId, cwd, mcp, metaDaSessao);
        if (ehAdaptador) await prenderModo();
        await aplicarModelo(ehAdaptador);
      } catch (e) {
        anexarJsonl(eventos, { tipo: 'erro', fase: 'retomar', erro: e.message });
        fechar({ erro: 'nao_retomou' });
        return { ok: false, erro: `nao retomou sessao: ${e.message}`, sessionId: sessao.sessionId };
      }
      proximoPrompt = encerradaPorNegacao ? promptDeNegacao() : `Você foi interrompido por uma queda técnica. Continue a MESMA tarefa de onde parou, sem refazer o que já está pronto. ${LEMBRETE_ENTREGA}`;
      continue;
    }

    lerControle();
    // Assumido: espera o dono (resultado gravado, Devolver, troca de motor ou queda), sem mandar nada ao agente.
    while (assumido && !trocar && cliente.vivo && !validarResultado(resultadoArq, papel).ok) {
      await new Promise((r) => setTimeout(r, 3000));
      lerControle();
    }
    if (trocar) {
      anexarJsonl(eventos, { tipo: 'trocado', para: trocar });
      fechar({ erro: 'trocado' });
      return { ok: false, erro: `trocado para ${trocar.motor}${trocar.modelo ? ` (${trocar.modelo})` : ''}`, trocar, sessionId: sessao.sessionId };
    }
    if (fila.length || interrompidoPorControle) {
      const msgs = fila.splice(0);
      proximoPrompt = msgs.length
        ? `Orientação do orquestrador (prioridade sobre o que você estava fazendo):\n${msgs.map((m) => `- ${m}`).join('\n')}\n\nContinue a MESMA tarefa considerando isso, sem refazer o que já está pronto. ${LEMBRETE_ENTREGA}`
        : `Continue a tarefa agora, sem refazer o que já fez. ${LEMBRETE_ENTREGA}`;
      continue;
    }

    // Negação explicada: só vale se o agente terminou sem entregar (quem já entregou não precisa de outro turno).
    if (avisosNegacao.length) {
      const msgs = avisosNegacao.splice(0);
      if (!entregaDoRun({ runDir, papel, token, texto: textoFinal }).ok) {
        proximoPrompt = `Pedido negado pela política do hub:\n${msgs.map((m) => `- ${m}`).join('\n')}\n\nContinue a MESMA tarefa por um caminho permitido, sem refazer o que já está pronto. ${LEMBRETE_ENTREGA}`;
        continue;
      }
    }

    if (travou || stop === 'cancelled') {
      if (sessao.cutucadas >= wd.cutucadas) {
        fechar({ erro: 'travado' });
        return { ok: false, erro: 'agente travado (passou do teto de cutucadas)', sessionId: sessao.sessionId };
      }
      sessao.cutucadas++;
      proximoPrompt = encerradaPorNegacao ? promptDeNegacao() : `Você ficou parado. Continue a tarefa agora, sem refazer o que já fez. ${LEMBRETE_ENTREGA}`;
      continue;
    }

    let entrega = entregaDoRun({ runDir, papel, token, texto: textoFinal });
    let v = entrega.ok ? { ok: true, resultado: entrega.resultado, pelaResposta: entrega.via === 'resposta' } : { ok: false, motivo: entrega.motivo };
    // Cota esgotada: repetir ou trocar de modelo no mesmo motor não adianta; o hub vai ao motor reserva.
    if (!v.ok && (COTA.test(textoTurno.slice(-3000)) || limiteAcp)) {
      const aviso = avisoDeCota(textoTurno) || (limiteAcp ? `limite do motor (${limiteAcp.categoria})` : 'cota esgotada');
      anexarJsonl(eventos, { tipo: 'erro', fase: 'cota', erro: aviso, reset_ms: resetDaCota(textoTurno) });
      fechar({ erro: 'cota' });
      return { ok: false, erro: `api do modelo falhou: cota esgotada (${aviso})`, cota: { reset_ms: resetDaCota(textoTurno) }, sessionId: sessao.sessionId };
    }
    const api = !v.ok && textoTurno.match(ERRO_API);
    if (api) {
      if (iModelo + 1 < modelos.length) {
        iModelo++;
        anexarJsonl(eventos, { tipo: 'cutucada', motivo: `erro da api (${api[1]} ${api[2]}) em ${modelos[iModelo - 1]}; trocando para ${modelos[iModelo]}` });
        await aplicarModelo();
        continue;
      }
      if (tentativasApi >= ESPERA_API.length) {
        anexarJsonl(eventos, { tipo: 'erro', fase: 'api', erro: api[0] });
        await alertar(runDir, 'api', api[0]);
        fechar({ erro: 'api' });
        return { ok: false, erro: `api do modelo falhou ${tentativasApi + 1}x: ${api[0]}`, sessionId: sessao.sessionId };
      }
      const s = ESPERA_API[tentativasApi++];
      anexarJsonl(eventos, { tipo: 'cutucada', motivo: `erro da api (${api[1]} ${api[2]}); nova tentativa em ${s}s` });
      await new Promise((r) => setTimeout(r, s * 1000));
      continue; // mesmo prompt
    }
    // O agente não gravou (regra do projeto, sandbox), mas entregou o JSON na resposta: o hub grava e segue.
    if (v.ok) {
      if (entrega.via === 'resposta') gravarJson(resultadoArq, v.resultado);
      anexarJsonl(eventos, { tipo: 'entrega', via: entrega.via, motor });
      if (entrega.via === 'resposta') anexarJsonl(eventos, { tipo: 'resultado_pela_resposta', motivo: 'resultado.json ausente ou inválido' });
      anexarJsonl(eventos, { tipo: 'fim', status: v.resultado.status, stop });
      if (v.resultado.status === 'bloqueado') await alertar(runDir, 'bloqueado', v.resultado.bloqueio || v.resultado.resumo || 'sem motivo');
      fechar({});
      return { ok: true, resultado: v.resultado, sessionId: sessao.sessionId, via: entrega.via, ...(v.pelaResposta ? { pelaResposta: true } : {}) };
    }
    // Recusa explícita de gravar (regra do projeto) não é infra: repetir dá o mesmo. Vira agente bloqueado.
    const recusa = cobrouResultado && recusaNoTexto(`${textoAnterior}\n${textoTurno}`);
    if (recusa) {
      anexarJsonl(eventos, { tipo: 'erro', fase: 'recusa', erro: recusa });
      await alertar(runDir, 'bloqueado', `recusou gravar o resultado: ${recusa}`);
      fechar({ erro: 'recusa' });
      return { ok: false, erro: `bloqueado: recusou gravar o resultado e não entregou o bloco json (${recusa})`, fase: 'recusa', sessionId: sessao.sessionId };
    }
    if (cobrouResultado) {
      anexarJsonl(eventos, { tipo: 'erro', fase: 'resultado', erro: v.motivo });
      await alertar(runDir, 'sem_resultado', v.motivo);
      fechar({ erro: 'sem_resultado' });
      return { ok: false, erro: `agente terminou sem resultado valido: ${v.motivo}`, fase: 'sem_resultado', sessionId: sessao.sessionId };
    }
    cobrouResultado = true;
    anexarJsonl(eventos, { tipo: 'cutucada', motivo: `resultado: ${v.motivo}` });
    proximoPrompt = cobrancaEntrega(v.motivo, resultadoArq);
  }
}
