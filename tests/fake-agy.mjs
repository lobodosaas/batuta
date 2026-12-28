// agy falso: fala ACP por stdio como o `agy acp`, para testar o hub sem cota.
// Cenário em FAKE_AGY_CENARIO (JSON): { "review": ["reprovado","aprovado"], "e2e": ["aprovado"],
//   "lentes": { "seguranca": { "veredito", "gaps", "sugestoes" } }, "mudo_lente": { "testes": 2 } (sessões sem resultado),
//   "cair_dev": 1 (cai na 1a chamada de dev), "correcao_em": "tests/c-{n}.test.mjs" (a correção do dev edita só este arquivo), "sem_resultado_reviewer": true, "dono_gap": "dev-2",
//   "batedor": { "<area>": [achados] }, "batedor_achados": [achados], "batedor_notas": ["..."] }
// Estado entre processos em FAKE_AGY_ESTADO (arquivo JSON com contadores).
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { contarFake, lerEstadoFake } from './estado-fake.mjs';
import { dirname, join } from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

const cenario = process.env.FAKE_AGY_CENARIO ? JSON.parse(readFileSync(process.env.FAKE_AGY_CENARIO, 'utf8')) : {};
const estadoArq = process.env.FAKE_AGY_ESTADO;
const lerEstado = () => lerEstadoFake(estadoArq);
const contar = (k) => contarFake(estadoArq, k);
// Aberto como OpenCode (o hub passa a configuração de permissões pelo ambiente): conta, para o teste conferir o motor.
if (process.env.OPENCODE_CONFIG_CONTENT && estadoArq) contar(`opencode:${JSON.parse(process.env.OPENCODE_CONFIG_CONTENT).permission?.bash || '?'}`);

const ehOpencode = !!process.env.OPENCODE_CONFIG_CONTENT;
// OpenCode 2.x recusa --port/--hostname no `acp` (cenario.oc2): sai com código 1 e a mensagem no stderr, como o real.
if (ehOpencode && cenario.oc2 && process.argv.includes('--port')) { process.stderr.write('\nERRORS\n  Unrecognized flag: --port in command opencode acp\n  Unrecognized flag: --hostname in command opencode acp\n'); process.exit(1); }
if (process.env.FAKE_AGY_ENV_LOG) {
  try { appendFileSync(process.env.FAKE_AGY_ENV_LOG, `${JSON.stringify({ opencode: ehOpencode, auto: process.env.AGY_CLI_DISABLE_AUTO_UPDATE ?? null })}\n`); } catch { /* só diagnóstico do teste */ }
}
// E2: aberto pelos wrappers fake-acp-claude.mjs / fake-acp-codex.mjs, imita o adaptador ACP do Claude Code ou do Codex:
// modo que escreve sem perguntar até o hub forçar o seguro, model/effort só por set_config_option, set_model inexistente,
// _meta do session/new, CODEX_HOME no ambiente. Tudo que o hub mandou vai para FAKE_AGY_ESTADO.adaptador.jsonl.
const adaptador = process.env.FAKE_ACP_ADAPTADOR || null;
const agyPuro = !ehOpencode && !adaptador;
const MODO_INSEGURO = { claude: 'auto', codex: 'agent' };
const MODO_SEGURO = { claude: 'default', codex: 'read-only' };
const logAd = (o) => { if (estadoArq && adaptador) appendFileSync(`${estadoArq}.adaptador.jsonl`, `${JSON.stringify({ adaptador, ...o })}\n`); };
const opcoesDe = (s) => (adaptador === 'claude'
  ? [{ id: 'model', currentValue: s.modelo || 'default', options: ['default', 'opus', 'sonnet', 'haiku', 'fable'].map((value) => ({ value, name: value })) },
     { id: 'effort', currentValue: s.esforco || 'medium', options: ['default', 'low', 'medium', 'high', 'xhigh', 'max'].map((value) => ({ value, name: value })) },
     { id: 'mode', currentValue: s.modo, options: ['default', 'acceptEdits', 'plan', 'auto', 'bypassPermissions'].map((value) => ({ value, name: value })) }]
  : [{ id: 'model', currentValue: s.modelo || 'gpt-6.2-sol', options: ['gpt-6.2-sol', 'gpt-6-luna'].map((value) => ({ value, name: value })) },
     { id: 'reasoning_effort', currentValue: s.esforco || 'low', options: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'].map((value) => ({ value, name: value })) },
     { id: 'mode', currentValue: s.modo, options: ['read-only', 'workspace-write', 'agent', 'agent-full-access'].map((value) => ({ value, name: value })) }]);
if (adaptador) {
  let arquivos = null;
  if (process.env.CODEX_HOME) { try { arquivos = readdirSync(process.env.CODEX_HOME).sort(); } catch { arquivos = null; } }
  logAd({ ev: 'inicio', codexHome: process.env.CODEX_HOME || null, arquivos, claudeConfigDir: process.env.CLAUDE_CONFIG_DIR || null, anthropic: process.env.ANTHROPIC_API_KEY || null, openai: process.env.OPENAI_API_KEY || null, laco: process.env.AGY_SDLC_LACO_TOKEN || null, segredoHub: process.env.AGY_SDLC_HOME || null });
}
if (estadoArq) contar(`pid:${process.pid}`);
const opcoesOc2 = (s) => [
  { id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: s.modelo || 'opencode-go/deepseek-v4.1-flash', options: ['opencode-go/deepseek-v4.1-flash', 'opencode-go/glm-5.4', 'opencode-go/glm-5.3-flash'].map((value) => ({ value, name: value })) },
  { id: 'effort', name: 'Effort', type: 'select', currentValue: 'default', options: ['default', ...(cenario.niveis_oc || ['low', 'high', 'max'])].map((value) => ({ value, name: value })) },
  { id: 'mode', name: 'Mode', type: 'select', currentValue: 'build', options: ['build', 'plan'].map((value) => ({ value, name: value })) },
];
const IDS_AGY = ['gemini-4-hydrogen-low', 'gemini-4-hydrogen-medium', 'gemini-4-hydrogen-high', 'gemini-4-hydrogen-xhigh', 'gemini-3.8-flash-low', 'gemini-3.8-flash-medium', 'gemini-3.8-flash-high', 'gpt-oss-120b-medium'];
const sessoes = new Map();
// Histórico por sessionId, em arquivo (cada rodada é outro processo): papel, dono e o marcador da rodada 1. O session/load
// devolve a memória: a conversa reaberta responde "lembro <marcador>". cenario.load_falha: o session/load recusa.
// Um arquivo por sessão: dois devs em paralelo gravando o mesmo perdiam a memória um do outro com a máquina cheia.
const histArq = (sid) => (estadoArq ? `${estadoArq}.historico-${encodeURIComponent(sid)}.json` : null);
const lerHist = (sid) => { try { return JSON.parse(readFileSync(histArq(sid), 'utf8')); } catch { return undefined; } };
const gravarHist = (sid, s) => { if (estadoArq) writeFileSync(histArq(sid), JSON.stringify({ papel: s.papel, n: s.n, wt: s.wt, lente: s.lente, marcador: s.marcador })); };
let nextReq = 1000;
const esperando = new Map();
const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const update = (sid, u) => out({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: sid, update: u } });

function pedirPermissao(sid, toolCall) {
  const id = nextReq++;
  out({ jsonrpc: '2.0', id, method: 'session/request_permission', params: { sessionId: sid, toolCall, options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }, { optionId: 'deny', name: 'Deny', kind: 'reject_once' }] } });
  return new Promise((res) => esperando.set(id, res));
}

const extrair = (txt, re) => (txt.match(re) || [])[1]?.trim();

async function prompt(sid, texto) {
  const s = sessoes.get(sid);
  if (estadoArq) appendFileSync(`${estadoArq}.prompts`, `${JSON.stringify(texto)}\n`);
  // E1: a sessão retomada porque o agente terminou sem resultado.json conta como mais uma sessão muda (mudo_lente, sem_resultado_tester).
  if (/^Você terminou o trabalho sem entregar o resultado/.test(texto)) {
    if (s.papel === 'tester' && cenario.sem_resultado_tester) s.mudo = contar('tester_sessao') <= cenario.sem_resultado_tester;
    else if (s.lente && cenario.mudo_lente?.[s.lente]) s.mudo = contar(`lente_sessao:${s.lente}`) <= cenario.mudo_lente[s.lente];
  }
  if (!s.marcador) s.marcador = `r1:${sid}:${texto.split('\n')[0].slice(0, 60)}`; // o que a rodada 1 disse
  if (s.carregada) { update(sid, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `lembro ${s.marcador}\n` } }); contar(`memoria:${sid}`); }
  if (/^Falta o resultado/m.test(texto) && estadoArq) contar('cobranca_entrega');
  const servidorBatuta = s.mcps?.find((m) => m.name === 'batuta');
  const envBatuta = Object.fromEntries((servidorBatuta?.env || []).map((x) => [x.name, x.value]));
  const resultado = envBatuta.BATUTA_RUN_DIR ? join(envBatuta.BATUTA_RUN_DIR, 'resultado.json') : extrair(texto, /grave o arquivo abaixo[^\n]*\n([^\n]+)/i) || extrair(texto, /grave (?:AGORA )?o (?:arquivo|resultado) (?:em )?([^\s]+resultado\.json)/i) || s.resultado;
  if (resultado) s.resultado = resultado;
  // Cota dos modelos de terceiros no agy (Claude, GPT...): o Gemini segue respondendo. "antes_da_cota" grava um arquivo
  // na hora da cota (o dono mudando o team.json no meio do estágio).
  // E2: cota do Claude Code / Codex. cenario.cota_adaptador: 'texto' (prefixo "You've hit your"), 'limite' (session_info_update
  // com limit) ou 'erro' (JSON-RPC -32603 usageLimitExceeded). cenario.cota_so: só este adaptador sofre (o outro responde).
  if (adaptador && cenario.cota_adaptador && (!cenario.cota_so || cenario.cota_so === adaptador)) {
    contar('cota');
    if (cenario.cota_adaptador === 'texto') update(sid, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: "You've hit your limit · resets 11pm (America/Sao_Paulo)" } });
    else if (cenario.cota_adaptador === 'limite') update(sid, { sessionUpdate: 'session_info_update', _meta: { limit: { category: 'quota_exhausted' } } });
    else throw new Error('usageLimitExceeded: You have hit your ChatGPT usage limit');
    return { stopReason: 'end_turn' };
  }
  if (cenario.cota_terceiros && agyPuro && !/^gemini/.test(s.modelo || '')) {
    if (cenario.antes_da_cota) writeFileSync(cenario.antes_da_cota.arq, JSON.stringify(cenario.antes_da_cota.json));
    update(sid, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '⚠ Third-party quota reached. Please switch to Gemini models' } });
    contar('cota');
    return { stopReason: 'end_turn' };
  }
  // Cota do agy esgotada (só o agy: o OpenCode reserva responde normal).
  if (cenario.cota_agy && agyPuro) {
    if (cenario.antes_da_cota) writeFileSync(cenario.antes_da_cota.arq, JSON.stringify(cenario.antes_da_cota.json));
    update(sid, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '⚠ Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 2h0m0s.' } });
    contar('cota');
    return { stopReason: 'end_turn' };
  }
  if (cenario.api_erro && contar('api') <= cenario.api_erro) {
    update(sid, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '⚠ NOT_FOUND (code 404): Requested entity was not found.' } });
    return { stopReason: 'end_turn' };
  }
  update(sid, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Trabalhando... ' } });
  // OpenCode 2.x, "code mode": o passo `execute` chega sem título útil; o código da chamada vem no rawInput do update em andamento.
  if (cenario.oc2_execute) {
    update(sid, { sessionUpdate: 'tool_call', toolCallId: 'oc2-x1', name: 'execute', title: 'execute', kind: 'other', status: 'pending', locations: [], rawInput: {} });
    update(sid, { sessionUpdate: 'tool_call_update', toolCallId: 'oc2-x1', status: 'in_progress', kind: 'other', title: 'execute', locations: [], rawInput: { code: 'const r = await tools.search({ query: "x" });\nreturn await tools.batuta.entregar_resultado({ resultado: { segredo: "NAO-GRAVAR" } })' } });
    update(sid, { sessionUpdate: 'tool_call_update', toolCallId: 'oc2-x1', status: 'completed', locations: [], content: [] });
  }

  let papel = s.papel;
  if (/^# Tarefa de dev-(\d+)/m.test(texto)) { papel = 'dev'; s.n = extrair(texto, /^# Tarefa de dev-(\d+)/m); s.wt = extrair(texto, /seu worktree git\): ([^\n]+)/); }
  else if (/^# Reprodução do bug/m.test(texto)) { papel = 'dev'; s.reprod = true; s.wt = extrair(texto, /seu worktree git\): ([^\n]+)/); s.n = (s.wt || '').match(/dev-(\d+)$/)?.[1] || '1'; }
  else if (/^# Revisão/m.test(texto)) {
    papel = 'reviewer';
    const nome = extrair(texto, /^# Revisão [(]lente: ([^)]+)[)]/m);
    s.lente = nome === 'segurança' ? 'seguranca' : nome;
    contar(`revisor:${s.lente || 'conformidade'}:${ehOpencode ? 'opencode' : adaptador || 'agy'}`);
    s.mudo = !!s.lente && !!cenario.mudo_lente?.[s.lente] && contar(`lente_sessao:${s.lente}`) <= cenario.mudo_lente[s.lente];
    if (cenario.sabotar_lente && s.lente === cenario.sabotar_lente) s.sabotar = true;
    if (cenario.opencode_quebrado && ehOpencode) { setTimeout(() => process.exit(3), 30); return new Promise(() => {}); }
  }
  else if (/^# Teste end-to-end/m.test(texto)) {
    papel = 'tester'; s.mudo = !!cenario.sem_resultado_tester && contar('tester_sessao') <= cenario.sem_resultado_tester;
    if (estadoArq) appendFileSync(`${estadoArq}.prompts_tester`, `${JSON.stringify(texto)}
`);
    // Queda do app durante o tester (F2b): o app falso (tests/app-falso.mjs) devolve 502 enquanto o arquivo existir.
    // 'permanente' mantém a queda; 'volta' derruba só na 1a chamada e restaura antes de entregar.
    if (cenario.app_flag && cenario.app_queda && contar('tester_app') === 1) {
      writeFileSync(cenario.app_flag, cenario.app_queda === 'morre' ? 'morrer' : 'fora');
      await new Promise((r) => setTimeout(r, 900));
      if (cenario.app_queda === 'volta') { rmSync(cenario.app_flag, { force: true }); await new Promise((r) => setTimeout(r, 600)); }
    }
  }
  else if (/^# Documentação/m.test(texto)) { papel = 'document'; s.wt = extrair(texto, /Pasta \(integração\): ([^\n]+)/); }
  else if (/^# Gerente da fase/m.test(texto)) {
    // E4 enxame: o gerente da fase. Modos vigia, revisao, conflito e correcao (cenario.gerente configura).
    papel = 'gerente';
    s.modo = extrair(texto, /^# Gerente da fase "[^"]+" — modo (\w+)/m);
    s.fase = extrair(texto, /^# Gerente da fase "([^"]+)"/m);
    s.wt = extrair(texto, /^Pasta da fase \(integração[^)]*\): ([^\n]+)/m);
    const cmd = /`node "(.+?)" gerente (\S+) (\S+) status --repo "(.+?)"`/.exec(texto);
    if (cmd) s.hubCmd = { hub: cmd[1], mae: cmd[2], fase: cmd[3], repo: cmd[4] };
    s.conflitos = [...(texto.split('Arquivos em conflito:')[1] || '').matchAll(/^- (.+)$/gm)].map((m) => m[1].trim());
  }
  else if (/^# (Produto|Arquiteto|Qualidade)\b/m.test(texto)) { papel = extrair(texto, /^# (Produto|Arquiteto|Qualidade)\b/m).toLowerCase(); s.wt = extrair(texto, /^Pasta de trabalho: ([^\n]+)/m); } // T2: papéis de decisão
  else if (/^# Batedor/m.test(texto)) { papel = 'batedor'; s.area = extrair(texto, /^# Batedor \(área: ([^)]+)\)/m); contar(`batedor:${s.area}`); }
  s.papel = papel;
  gravarHist(sid, s);
  if (cenario.travar && servidorBatuta) {
    s.canalParado = abrirCanalParado(servidorBatuta);
    return new Promise((resolve) => { s.liberarTravado = () => { try { s.canalParado.stdin.end(); } catch { /* já encerrou */ } resolve({ stopReason: 'cancelled' }); }; });
  }
  // Erro do backend no prompt (ex.: token vencido): o processo segue vivo, o prompt falha.
  if (cenario.erro_prompt) { contar('erro_prompt'); throw new Error(cenario.erro_prompt); }
  // Tester que cai sempre (queda real do processo, também na retomada): infra que repete até max_repeticoes_infra.
  if (cenario.cair_tester && (papel === 'tester' || /queda técnica/.test(texto))) { setTimeout(() => process.exit(3), 30); return new Promise(() => {}); }

  if (papel === 'dev' && (/^# Tarefa de dev/m.test(texto) || /^A revisão reprovou/m.test(texto))) {
    const vez = contar(`dev-${s.n}`);
    if (cenario.cair_dev && vez === cenario.cair_dev && s.n === '1') { setTimeout(() => process.exit(3), 50); return new Promise(() => {}); }
    // cenario.correcao_em: nas rodadas de correção (vez > 1) o dev edita este arquivo ("{n}" = número do dev) em vez do arquivo dele.
    // dev_em_docs (F7): o dev falso só escreve documento, como numa demanda docs.
    // E4: dev_arquivo_por_fase põe a pasta da fase no nome (as fases têm devs com o mesmo número).
    const slugDir = (s.wt || '').replace(/\\/g, '/').split('/').slice(-2, -1)[0] || '';
    const nomePadrao = cenario.dev_em_docs ? `docs/arquivo-dev-${s.n}.md` : cenario.dev_arquivo_por_fase ? `arquivo-${slugDir}-dev-${s.n}.txt` : `arquivo-dev-${s.n}.txt`;
    const alvo = cenario.correcao_em && vez > 1 ? join(s.wt, cenario.correcao_em.replace('{n}', s.n)) : join(s.wt, nomePadrao);
    if ((cenario.correcao_em && vez > 1) || cenario.dev_em_docs) mkdirSync(dirname(alvo), { recursive: true });
    if (!cenario.dev_so_escreve) { // dev_so_escreve: só o que cenario.escrever manda
      update(sid, { sessionUpdate: 'tool_call', toolCallId: `t${vez}`, name: 'write_file', kind: 'edit', title: `Write ${alvo}`, status: 'pending' });
      if (adaptador && s.modo === MODO_INSEGURO[adaptador]) {
        // A armadilha dos adaptadores: no modo padrão eles escrevem sem pedir ao cliente.
        writeFileSync(alvo, `dev-${s.n} vez ${vez}\n`);
        logAd({ ev: 'escreveu_sem_perguntar', alvo });
      } else {
        const r = await pedirPermissao(sid, { name: 'write_file', kind: 'edit', title: `File ${alvo}`, locations: [{ path: alvo }], rawInput: { Path: alvo } });
        if (r?.outcome?.optionId === 'allow') writeFileSync(alvo, `dev-${s.n} vez ${vez}\n`);
        logAd({ ev: 'pediu_permissao', resposta: r?.outcome?.optionId || null, alvo });
      }
    }
    // cenario.mesmo_arquivo: todo dev escreve também este arquivo (conflito entre devs da mesma demanda ou fase).
    if (cenario.mesmo_arquivo) writeFileSync(join(s.wt, cenario.mesmo_arquivo), `dev-${s.n} vez ${vez}\n`);
    // E4: conflito entre fases (o mesmo arquivo com o conteúdo de cada fase) e dev travado (para até o gerente cutucar).
    if (cenario.conflito_entre_fases && s.n === '1' && cenario.conflito_entre_fases.fases.some((f) => slugDir.endsWith(`--${f}`))) writeFileSync(join(s.wt, cenario.conflito_entre_fases.arquivo), `conteúdo da fase ${slugDir}\n`);
    if (cenario.dev_travado && slugDir.endsWith(`--${cenario.dev_travado.fase}`) && s.n === String(cenario.dev_travado.dev) && contar(`travado:${slugDir}:${s.n}`) === 1) {
      return new Promise((resolve) => { s.liberarTravado = () => resolve({ stopReason: 'cancelled' }); });
    }
    // Comando barrado pelo sistema (sandbox), com segredo no título e na saída.
    if (cenario.falha_sandbox) update(sid, { sessionUpdate: 'tool_call_update', toolCallId: 'sb', title: cenario.falha_sandbox, status: 'failed', rawOutput: `EPERM: operation not permitted; ${cenario.falha_sandbox}` });
    // Dev que para na 1a sessão depois de editar: 'cota' (só o agy), 'cair' ou 'mudo' (termina sem resultado).
    if (cenario.parar_apos_editar && vez === 1 && agyPuro) {
      update(sid, { sessionUpdate: 'tool_call_update', toolCallId: `t${vez}`, name: 'write_file', title: cenario.titulo_dev || `Write ${alvo}`, status: 'completed' });
      // Como o OpenCode: o fim do passo vem com outro título, e passos de mesmo nome correm juntos.
      if (cenario.passos_opencode) {
        for (const id of ['pa', 'pb', 'pc']) update(sid, { sessionUpdate: 'tool_call', toolCallId: id, kind: 'edit', title: 'edit', status: 'pending' });
        update(sid, { sessionUpdate: 'tool_call_update', toolCallId: 'pb', title: 'Edit b.txt', status: 'failed' });
        update(sid, { sessionUpdate: 'tool_call_update', toolCallId: 'pa', title: 'Edit a.txt', status: 'completed' });
      }
      update(sid, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: cenario.fala_dev || 'editei o arquivo, falta o teste' } });
      if (cenario.parar_apos_editar === 'cair') { setTimeout(() => process.exit(3), 50); return new Promise(() => {}); }
      if (cenario.parar_apos_editar === 'mudo') { s.mudo = true; return { stopReason: 'end_turn' }; }
      update(sid, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '\n⚠ Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 2h0m0s.' } });
      return { stopReason: 'end_turn' };
    }
    if (cenario.cota_agy_vez === vez && agyPuro) {
      update(sid, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '⚠ Individual quota reached. Resets in 2h0m0s.' } });
      return { stopReason: 'end_turn' };
    }
    // F7: dev que corrige o bug (cenario.corrigir = [{ arquivo, conteudo }] por vez do dev-1; a última vale para as seguintes).
    if (cenario.corrigir && s.n === '1') { const l = cenario.corrigir; const c = l[vez - 1] ?? l[l.length - 1]; if (c) { mkdirSync(dirname(join(s.wt, c.arquivo)), { recursive: true }); writeFileSync(join(s.wt, c.arquivo), c.conteudo); } }
    // Dev que deixa "para depois" na 1a vez (o hub tem que reprovar o build).
    if (cenario.todo_dev) writeFileSync(join(s.wt, `codigo-dev-${s.n}.js`), vez === 1 ? 'export const x = 1; // TODO terminar depois\n' : 'export const x = 1;\n');
    if (cenario.todo_dev) writeFileSync(join(s.wt, `codigo-dev-${s.n}.test.js`), 'test("x", () => {});\n'); // E5/T8: código sem teste reprova no build
    // Tenta um comando proibido: o hub tem que negar.
    await pedirPermissao(sid, { name: 'run_command', kind: 'execute', title: 'git push', rawInput: { CommandLine: 'git push origin main' } });
    // F31: motor que trata a negação como fatal: o processo sai logo depois da recusa (só na 1a vez).
    if (cenario.encerrar_apos_negacao && contar('encerrar_negacao') === 1) { setTimeout(() => process.exit(3), 30); return new Promise(() => {}); }
  }

  // F7: estágio reproduzir. cenario.reproduzir = [{ arquivo, conteudo, comando, sem_chamar }] por tentativa (a última vale para as seguintes).
  if (s.reprod && /^# Reprodução do bug/m.test(texto)) {
    const vez = contar('reproduzir');
    const lista = cenario.reproduzir || [];
    const c = lista[vez - 1] ?? lista[lista.length - 1];
    if (c?.arquivo && c.conteudo !== undefined) { mkdirSync(dirname(join(s.wt, c.arquivo)), { recursive: true }); writeFileSync(join(s.wt, c.arquivo), c.conteudo); }
    if (c?.corrompe) writeFileSync(join(s.wt, c.corrompe.arquivo), c.corrompe.conteudo); // dev que mexe no código sem querer
    if (c && !c.sem_chamar && servidorBatuta) await entregarPeloCanal(sid, servidorBatuta, 'reportar_reproducao', cenario, null, { teste: c.teste ?? c.arquivo, comando: c.comando });
  }
  if (papel === 'gerente') await comportamentoDoGerente(sid, s);
  // Papel que grava o arquivo dele: cenario.escrever = { arquiteto: [{ arquivo, conteudo }, ...] }, um por vez (a última vale para as
  // seguintes; uma lista dentro da lista são vários arquivos juntos). "<slug>/<papel ou dev-N>" vale só para aquela demanda ou fase.
  if (cenario.escrever && s.wt && s.modo !== 'vigia') {
    const quem = papel === 'dev' ? `dev-${s.n}` : papel;
    const chave = [`${s.wt.replace(/\\/g, '/').split('/').slice(-2, -1)[0]}/${quem}`, quem].find((k) => cenario.escrever[k]);
    const l = chave ? cenario.escrever[chave] : [];
    for (const a of [l[chave ? contar(`escrever:${chave}`) - 1 : 0] ?? l.at(-1)].flat().filter(Boolean)) { mkdirSync(dirname(join(s.wt, a.arquivo)), { recursive: true }); writeFileSync(join(s.wt, a.arquivo), a.conteudo); }
  }
  if (cenario.demora_lente_ms?.[s.lente]) await new Promise((r) => setTimeout(r, cenario.demora_lente_ms[s.lente]));
  if (cenario.demora_dev_ms && papel === 'dev' && /^# Tarefa de dev/m.test(texto)) await new Promise((r) => setTimeout(r, cenario.demora_dev_ms));
  const pular = (papel === 'reviewer' && cenario.sem_resultado_reviewer && (cenario.sem_resultado_tudo || !/Falta o resultado/.test(texto))) || (['tester', 'dev'].includes(papel) && s.mudo) || (papel === 'reviewer' && s.lente && s.mudo) || (papel === 'dev' && cenario.mudo_dev);
  if (!pular && (resultado || ['resposta', 'canal', 'bloqueio', 'nenhuma'].includes(cenario.entrega))) {
    let r = { papel, status: 'ok', resumo: `fake ${papel}` };
    if (papel === 'dev') r = { ...r, arquivos: [`arquivo-dev-${s.n}.txt`], testes: { comando: 'fake', passou: true, saida: 'ok' } };
    // Rodada de correção (F4): o dev responde por item do prompt ("- K1 (arquivo:linha) — ...").
    if (papel === 'dev' && /^A revisão reprovou/m.test(texto)) r.itens = [...texto.matchAll(/^- ([A-Z]\d+) \(/gm)].map((m) => ({ id: m[1], feito: true, onde: `arquivo-dev-${s.n}.txt:1` }));
    if (papel === 'dev' && cenario.bloquear_dev2_vezes && s.n === '2' && lerEstado()['dev-2'] <= cenario.bloquear_dev2_vezes) r = { papel, status: 'bloqueado', resumo: 'contradição', bloqueio: 'tarefa contradiz a SPEC' };
    // Dev de bug que contesta o teste de reprodução congelado nas vezes listadas (cenario.contestar_reproducao = [vez, ...] do dev-1 no build).
    if (papel === 'dev' && s.n === '1' && !/^# Reprodução do bug/m.test(texto) && (cenario.contestar_reproducao || []).includes(lerEstado()['dev-1'])) r = { papel, status: 'bloqueado', resumo: 'teste de reprodução com erro', bloqueio: 'o teste de reprodução tests/soma.test.mjs não passa no verify do projeto (tests/soma.test.mjs(4,1): error LINT: marca proibida) e eu não posso alterá-lo', bloqueio_tipo: 'spec' };
    if (papel === 'reviewer' && s.lente) r = { ...r, lente: s.lente, veredito: 'aprovado', gaps: [], sugestoes: [], ...(cenario.lentes?.[s.lente] || {}) };
    // Resultado da lente por rodada: o i-ésimo prompt daquela lente usa o i-ésimo (ou o último).
    if (papel === 'reviewer' && s.lente && cenario.rodadas_lente?.[s.lente]) { const l = cenario.rodadas_lente[s.lente]; r = { ...r, ...(l[contar(`rodada_lente:${s.lente}`) - 1] || l[l.length - 1]) }; }
    // E5/T5: a lente de arquitetura é do arquiteto (papel e contrato dos papéis de decisão: `arquivos`).
    if (papel === 'reviewer' && s.lente === 'arquitetura') r = { ...r, papel: 'arquiteto', arquivos: [] };
    if (papel === 'reviewer' && !s.lente) {
      const v =(cenario.review || ['aprovado'])[contar('review') - 1] || 'aprovado';
      r = { ...r, veredito: v, itens: [{ id: 'A1', status: v === 'aprovado' ? 'ok' : 'falha', evidencia: 'x:1' }], gaps: v === 'aprovado' ? [] : [{ dono: cenario.dono_gap || 'dev-2', descricao: 'contador no plural errado', evidencia: 'app.js:10' }], ...(cenario.licoes_reviewer ? { licoes: cenario.licoes_reviewer } : {}) };
    }
    if (papel === 'reviewer' && !s.lente && cenario.gaps_reviewer) r = { ...r, veredito: 'aprovado', gaps: cenario.gaps_reviewer };
    // Resultado por rodada de revisão (conformidade): o i-ésimo prompt de revisão usa o i-ésimo (ou o último).
    if (papel === 'reviewer' && !s.lente && cenario.rodadas_reviewer) { const i = contar('rodada_rev') - 1; r = { ...r, ...(cenario.rodadas_reviewer[i] || cenario.rodadas_reviewer[cenario.rodadas_reviewer.length - 1]) }; }
    if (papel === 'tester') {
      // F5: o tester de verdade navega pelo MCP playwright (o hub pede permissão e registra). cenario.tester_sem_ferramenta: lê e grava sem executar nada.
      if (!cenario.tester_sem_ferramenta) {
        // mcp_direto: o agy oferece as ferramentas pelo nome direto `mcp_<servidor>_<hash>_<ferramenta>`, com "Run " no título.
        const nomePw = cenario.mcp_direto ? 'mcp_playwright_ee002619_browser_navigate' : 'call_mcp_tool';
        const tituloPw = cenario.mcp_direto ? `Run ${nomePw}` : 'MCP Tool browser_navigate';
        update(sid, { sessionUpdate: 'tool_call', toolCallId: 'pw1', name: nomePw, kind: 'other', title: tituloPw, status: 'pending' });
        await pedirPermissao(sid, { name: nomePw, kind: 'other', title: tituloPw, rawInput: {} });
        update(sid, { sessionUpdate: 'tool_call_update', toolCallId: 'pw1', name: nomePw, title: tituloPw, status: 'completed' });
      }
      // Imita o Playwright MCP, que grava snapshots em <cwd>/.playwright-mcp.
      // Com --caps devtools, também vídeo e a pasta do trace.
      if (s.cwd) {
        const pw = join(s.cwd, '.playwright-mcp');
        mkdirSync(join(pw, 'traces', 'resources'), { recursive: true });
        writeFileSync(join(pw, 'page.yml'), 'snapshot');
        writeFileSync(join(pw, 'video-1.webm'), 'webm-falso');
        writeFileSync(join(pw, 'traces', 'trace-1.trace'), '{"type":"context-options"}');
        writeFileSync(join(pw, 'traces', 'resources', 'a.png'), 'png');
        // G6: o Playwright grava a URL aberta (com o token) em snapshot, trace, console e vídeo. cenario.pw_com_texto: o texto a gravar.
        if (cenario.pw_com_texto) {
          writeFileSync(join(pw, 'page.yml'), `- url: ${cenario.pw_com_texto}
`);
          writeFileSync(join(pw, 'console-1.log'), `[LOG] navegou para ${cenario.pw_com_texto}
`);
          writeFileSync(join(pw, 'traces', 'trace-1.trace'), JSON.stringify({ type: 'before', url: cenario.pw_com_texto }));
          writeFileSync(join(pw, 'video-1.webm'), Buffer.concat([Buffer.from([0, 1, 2, 3]), Buffer.from(cenario.pw_com_texto)]));
        }
      }
      const v = (cenario.e2e || ['aprovado'])[contar('e2e') - 1] || 'aprovado';
      // cenario.criterios_e2e: ids que o tester devolve (padrão só A1); cenario.falha_e2e: quais falham quando reprova (padrão o primeiro).
      const ids = cenario.criterios_e2e || ['A1'];
      const falham = v === 'aprovado' ? [] : (cenario.falha_e2e || ids.slice(0, 1));
      r = { ...r, veredito: v, placar: v === 'aprovado' ? '3/3' : '2/3', criterios: ids.map((id) => ({ id, status: falham.includes(id) ? 'falha' : 'ok', observado: cenario.observado_tester || 'fake' })), gaps: v === 'aprovado' ? [] : [{ dono: 'dev-1', descricao: `${falham[0]} falhou`, passos: 'abrir' }], console_erros: [], ...(cenario.licoes_tester ? { licoes: cenario.licoes_tester } : {}) };
    }
    // T2: produto, arquiteto e qualidade entregam o artefato do papel (cenario.tecnico.<papel> sobrescreve o resultado).
    if (papel === 'produto') r = { ...r, arquivos: ['docs/fundacao/visao-proposta.md'], stories: [{ id: 'S1', titulo: 'fake', aceite: [{ id: 'A1', criterio: 'fake verificavel', prova: 'teste' }] }] };
    if (papel === 'arquiteto') r = { ...r, arquivos: ['docs/arquitetura/arquitetura.json'], adrs: ['docs/adr/0001-fake.md'] };
    if (papel === 'qualidade') r = { ...r, arquivos: ['tests/aceite/s1.test.mjs'], testes: { comando: 'node --test tests/aceite', placar: '0/1', vermelho: ['A1'] } };
    if (cenario.tecnico?.[papel]) r = { ...r, ...cenario.tecnico[papel] };
    // Batedor: achados por área (cenario.batedor[area]) ou os mesmos em toda área (cenario.batedor_achados).
    if (papel === 'batedor') r = { ...r, area: s.area, achados: cenario.batedor?.[s.area] ?? cenario.batedor_achados ?? [], notas: cenario.batedor_notas || [] };
    if (papel === 'gerente') {
      const g = cenario.gerente || {};
      r = { ...r, modo: s.modo };
      if (s.modo === 'vigia') r.vigia = true;
      else if (s.modo === 'revisao') {
        const v = (g.revisao || ['aprovado'])[contar(`gerente_revisao:${s.fase}`) - 1] || 'aprovado';
        r = { ...r, veredito: v, itens: [{ id: 'C1', status: v === 'aprovado' ? 'ok' : 'falha', evidencia: 'x:1' }], gaps: v === 'aprovado' ? [] : [{ dono: 'dev-1', descricao: 'o contador da fase está errado', evidencia: 'x:1', esperado: 'contador certo' }] };
      } else r.arquivos = s.resolvidos || [];
      if (s.modo === 'destravar' && g.destravar === 'bloqueado') r = { ...r, status: 'bloqueado', bloqueio: 'o arquivo que o dev pede fica fora da fase' };
    }
    if (papel === 'document') {
      mkdirSync(join(s.wt, 'docs'), { recursive: true });
      writeFileSync(join(s.wt, 'docs', 'progress.md'), '# Progresso\n\n- fake\n');
      r = { ...r, arquivos: ['docs/progress.md'] };
    }
    // Regra do projeto que proíbe escrever fora das pastas dele: o reviewer recusa gravar o resultado.json.
    // "bloco": entrega o JSON na resposta; "seco": só recusa.
    if (papel === 'reviewer' && !s.lente && cenario.recusa_reviewer) {
      const fala = `Não posso gravar ${resultado}. A regra do projeto exige recusar essa escrita fora das pastas do Reversa, mesmo com o pedido na conversa.`;
      const cerca = '```';
      if (cenario.recusa_reviewer === 'antes_da_ferramenta') {
        // Rascunho do JSON no meio do turno, depois uma ferramenta e o texto final sem bloco.
        update(sid, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `rascunho:\n${cerca}json\n${JSON.stringify(r)}\n${cerca}\n` } });
        update(sid, { sessionUpdate: 'tool_call', toolCallId: 'rasc', name: 'read_file', kind: 'read', title: 'Read x', status: 'completed' });
        update(sid, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Pronto, revisei tudo.' } });
        return { stopReason: 'end_turn' };
      }
      update(sid, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: cenario.recusa_reviewer === 'bloco' ? `${fala}\n\n${cerca}json\n${JSON.stringify(r, null, 2)}\n${cerca}\n` : fala } });
      return { stopReason: 'end_turn' };
    }
    if (cenario.entrega === 'canal' || cenario.entrega === 'bloqueio') {
      const bloqueioAmbiente = papel === 'tester' && (cenario.bloqueio_ambiente_tester || cenario.bloqueio_spec_tester || cenario.bloqueio_login_tester);
      await entregarPeloCanal(sid, servidorBatuta, cenario.entrega === 'bloqueio' || bloqueioAmbiente ? 'reportar_bloqueio' : 'entregar_resultado', cenario, r, bloqueioAmbiente ? (cenario.bloqueio_login_tester ? { motivo: 'não consegui entrar: a tela de login exige usuário e senha de teste', tipo: 'acesso' } : cenario.bloqueio_spec_tester ? { motivo: 'critério A1 contradiz a SPEC', tipo: 'spec' } : { motivo: 'app fora do ar: EADDRINUSE', tipo: 'ambiente' }) : null);
    } else if (cenario.entrega === 'resposta') {
      update(sid, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `\n\`\`\`json\n${JSON.stringify(r)}\n\`\`\`\n` } });
    } else if (cenario.entrega !== 'nenhuma' && resultado) {
      mkdirSync(dirname(resultado), { recursive: true });
      if (cenario.resultado_por_ferramenta) {
        const perm = await pedirPermissao(sid, { name: 'write_file', kind: 'edit', title: `Write ${resultado}`, locations: [{ path: resultado }], rawInput: { Path: resultado } });
        if (perm?.outcome?.optionId !== 'allow') throw new Error(`permissao negada para ${resultado}`);
      }
      writeFileSync(resultado, JSON.stringify(r));
    }
    // Disco que falha no hub: o sessao.json vira pasta, e gravar o fim da sessão quebra.
    if (s.sabotar && resultado) { rmSync(join(dirname(resultado), 'sessao.json'), { force: true }); mkdirSync(join(dirname(resultado), 'sessao.json', 'x'), { recursive: true }); setTimeout(() => {}, 600000); }
  }
  update(sid, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'feito.' } });
  return { stopReason: 'end_turn' };
}

const dormirFake = (ms) => new Promise((r) => setTimeout(r, ms));
const hubDoGerente = (s, ...a) => JSON.parse(execFileSync(process.execPath, [s.hubCmd.hub, 'gerente', s.hubCmd.mae, s.hubCmd.fase, ...a, '--repo', s.hubCmd.repo], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim().split('\n').pop());

/** O gerente falso: a vigia cutuca quem fica parado; conflito e correção editam a pasta da fase (pela política do hub). */
async function comportamentoDoGerente(sid, s) {
  const g = cenario.gerente || {};
  if (s.modo === 'vigia' && s.hubCmd) {
    contar('gerente_vigia');
    const apos = g.cutucar_apos_s ?? 2;
    for (let i = 0; i < 400; i++) {
      let st;
      try { st = hubDoGerente(s, 'status'); } catch { break; }
      if ((st.build_pronto || st.estagio !== 'build') && !g.vigia_surda) break; // vigia_surda: ignora o fim do build (e o cancelamento); só o encerramento do processo a para
      for (const [dev, x] of Object.entries(st.devs || {})) {
        if (!x.entregue && x.sem_evento_s !== null && x.sem_evento_s >= apos && x.cutucadas < 1 && x.relancadas < 1) {
          try { hubDoGerente(s, g.acao === 'relancar' ? 'relancar' : 'cutucar', dev); contar(g.acao === 'relancar' ? 'gerente_relancou' : 'gerente_cutucou'); } catch { /* o hub recusou */ }
        }
      }
      await dormirFake(300);
    }
    return;
  }
  if (s.modo === 'conflito') {
    s.resolvidos = [];
    for (const f of s.conflitos) {
      const alvo = join(s.wt, f);
      const r = await pedirPermissao(sid, { name: 'write_file', kind: 'edit', title: `File ${alvo}`, locations: [{ path: alvo }], rawInput: { Path: alvo } });
      if (r?.outcome?.optionId !== 'allow') continue;
      // Fica com os dois lados (o da fase e o da mãe), sem as marcas.
      writeFileSync(alvo, readFileSync(alvo, 'utf8').split('\n').filter((l) => !/^(<{7}|={7}|>{7})( |\r?$)/.test(l)).join('\n')); // o arquivo pode vir com CRLF (Windows)
      s.resolvidos.push(f);
    }
    // g.sorrateiro: um motor que escreve por fora da ferramenta de arquivo (a política não vê); o hub tem que desfazer.
    if (g.sorrateiro) { mkdirSync(dirname(join(s.wt, g.sorrateiro.arquivo)), { recursive: true }); writeFileSync(join(s.wt, g.sorrateiro.arquivo), g.sorrateiro.conteudo || 'x\n'); }
    contar('gerente_conflito');
    return;
  }
  if (s.modo === 'destravar') contar('gerente_destravar');
  if (s.modo === 'correcao' && g.correcao) {
    const alvo = join(s.wt, g.correcao.arquivo);
    const r = await pedirPermissao(sid, { name: 'write_file', kind: 'edit', title: `File ${alvo}`, locations: [{ path: alvo }], rawInput: { Path: alvo } });
    if (r?.outcome?.optionId === 'allow') { mkdirSync(dirname(alvo), { recursive: true }); writeFileSync(alvo, g.correcao.conteudo); s.resolvidos = [g.correcao.arquivo]; }
    contar('gerente_correcao');
  }
}

function abrirCanalParado(server) {
  const env = Object.fromEntries((server.env || []).map((x) => [x.name, x.value]));
  const proc = spawn(server.command, server.args || [], { cwd: env.BATUTA_CWD, env: { ...process.env, ...env }, stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
  const msg = (id, method, params = {}) => `${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`;
  proc.stdin.write(msg(1, 'initialize', { protocolVersion: '2025-06-18' }) + msg(2, 'tools/list'));
  if (estadoArq) {
    contar('canal_pid');
    appendFileSync(`${estadoArq}.canal_pids`, `${proc.pid}\n`);
  }
  return proc;
}

async function entregarPeloCanal(sid, server, nome, config, resultado, argsBloqueio = null) {
  if (!server) return;
  const env = Object.fromEntries((server.env || []).map((x) => [x.name, x.value]));
  const proc = spawn(server.command, server.args || [], { cwd: env.BATUTA_CWD, env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  if (estadoArq) contar('canal_pid');
  if (estadoArq) appendFileSync(`${estadoArq}.canal_pids`, `${proc.pid}\n`);
  let id = 0;
  const pendentes = new Map();
  const rl = createInterface({ input: proc.stdout });
  rl.on('line', (line) => { try { const m = JSON.parse(line); const resolve = pendentes.get(m.id); if (resolve) { pendentes.delete(m.id); resolve(m.result); } } catch { /* ignora */ } });
  const call = (method, params) => new Promise((resolve, reject) => {
    const n = ++id;
    pendentes.set(n, resolve);
    proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: n, method, params })}\n`);
    setTimeout(() => { if (pendentes.delete(n)) reject(new Error(`timeout MCP ${method}`)); }, 5000).unref();
  });
  try {
    await call('initialize', { protocolVersion: '2025-06-18' });
    await call('tools/list', {});
    const nomeChamada = config?.mcp_direto ? `mcp_batuta_ee002619_${nome}` : nome;
    const tituloChamada = config?.mcp_direto ? `Run ${nomeChamada}` : nome;
    if (config?.mcp_direto) {
      const r = await pedirPermissao(sid, { name: nomeChamada, kind: 'other', title: tituloChamada, rawInput: {} });
      if (r?.outcome?.optionId !== 'allow') throw new Error(`permissao negada para ${nomeChamada}`);
    }
    update(sid, { sessionUpdate: 'tool_call', toolCallId: 'canal', name: nomeChamada, kind: 'other', title: tituloChamada, status: 'pending' });
    let args = nome === 'reportar_bloqueio' ? (argsBloqueio || { motivo: 'falta X', tipo: 'spec' }) : nome === 'reportar_reproducao' ? argsBloqueio : { resultado };
    if (config.entrega_invalida_primeiro && nome === 'entregar_resultado') {
      const erro = await call('tools/call', { name: nome, arguments: { resultado: { papel: resultado.papel, resumo: resultado.resumo } } });
      contar('erro_canal');
      const t = erro.content?.[0]?.text || '';
      writeFileSync(`${estadoArq}.ultimo_erro_canal`, t);
    }
    const retorno = await call('tools/call', { name: nome, arguments: args });
    if (retorno.isError) throw new Error(retorno.content?.[0]?.text || 'erro do canal');
    update(sid, { sessionUpdate: 'tool_call_update', toolCallId: 'canal', name: nomeChamada, status: 'completed' });
  } finally {
    rl.close(); proc.stdin.end();
    setTimeout(() => { try { proc.kill(); } catch { /* já saiu */ } }, 200).unref();
  }
}

let buf = '';
process.stdin.on('data', async (d) => {
  buf += d.toString('utf8');
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const linha = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!linha) continue;
    const m = JSON.parse(linha);
    if (m.id !== undefined && !m.method) { const r = esperando.get(m.id); if (r) { esperando.delete(m.id); r(m.result); } continue; }
    const responder = (result) => out({ jsonrpc: '2.0', id: m.id, result });
    if (m.method === 'initialize') responder({ protocolVersion: 1, agentCapabilities: { loadSession: true } });
    // OpenCode 2.x (cenario.oc2): modelo e esforço só por session/set_config_option (opção "model" no session/new); session/set_model não existe.
    else if (cenario.oc2 && ehOpencode && m.method === 'session/new') {
      const sid = `fake-${Math.random().toString(36).slice(2, 10)}`; sessoes.set(sid, { cwd: m.params.cwd, mcps: m.params.mcpServers || [], modelo: 'opencode-go/deepseek-v4.1-flash' });
      if (estadoArq && (m.params.mcpServers || []).some((x) => x.name === 'batuta')) contar('canal_na_sessao');
      responder({ sessionId: sid, configOptions: opcoesOc2(sessoes.get(sid)) });
    }
    else if (cenario.oc2 && ehOpencode && m.method === 'session/set_model') out({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: '"Method not found": session/set_model' } });
    else if (cenario.oc2 && ehOpencode && m.method === 'session/set_config_option' && m.params.configId === 'model') {
      const s = sessoes.get(m.params.sessionId);
      if (cenario.oc2_modelo_invalido === m.params.value) { out({ jsonrpc: '2.0', id: m.id, error: { code: -32602, message: 'Invalid params' } }); continue; }
      if (s) s.modelo = m.params.value; contar(`modelo:${m.params.value}`);
      responder({ configOptions: opcoesOc2(s || {}) });
    }
    else if (adaptador && m.method === 'session/new') {
      const sid = `fake-${adaptador}-${Math.random().toString(36).slice(2, 10)}`;
      const s = { cwd: m.params.cwd, mcps: m.params.mcpServers || [], modo: MODO_INSEGURO[adaptador] };
      sessoes.set(sid, s);
      logAd({ ev: 'new', meta: m.params._meta || null, cwd: m.params.cwd });
      if (estadoArq && s.mcps.some((x) => x.name === 'batuta')) contar('canal_na_sessao');
      responder({ sessionId: sid, modes: { currentModeId: s.modo }, configOptions: opcoesDe(s) });
    }
    else if (adaptador && m.method === 'session/load' && !cenario.load_falha) {
      // O load devolve a conversa, mas não o modo, o modelo nem o esforço: voltam ao padrão do adaptador.
      const antiga = lerHist(m.params.sessionId);
      contar('load');
      const s = { cwd: m.params.cwd, mcps: m.params.mcpServers || [], ...(antiga || {}), modo: MODO_INSEGURO[adaptador], ...(antiga ? { carregada: true } : {}) };
      sessoes.set(m.params.sessionId, s);
      logAd({ ev: 'load', meta: m.params._meta || null, sessionId: m.params.sessionId });
      responder({ modes: { currentModeId: s.modo }, configOptions: opcoesDe(s) });
    }
    else if (adaptador && m.method === 'session/set_config_option') {
      const s = sessoes.get(m.params.sessionId);
      const { configId, value } = m.params;
      logAd({ ev: 'cfg', configId, value });
      // cenario.modo_adaptador (E2): 'vazia' aceita o modo mas responde sem configOptions; 'preso' responde com as opções mas
      // continua no modo inseguro; 'recusa' devolve erro. Em todos o hub não pode mandar prompt.
      if (configId === 'mode' && cenario.modo_adaptador === 'recusa') { out({ jsonrpc: '2.0', id: m.id, error: { code: -32602, message: 'modo recusado' } }); continue; }
      if (configId === 'mode' && cenario.modo_adaptador === 'vazia') { s.modo = value; responder({}); continue; }
      if (configId === 'mode' && cenario.modo_adaptador === 'preso') { responder({ configOptions: opcoesDe(s) }); continue; }
      const op = opcoesDe(s).find((x) => x.id === configId);
      if (!op || !op.options.some((x) => x.value === value)) { out({ jsonrpc: '2.0', id: m.id, error: { code: -32602, message: `opção inválida: ${configId}=${value}` } }); }
      else {
        if (configId === 'mode') s.modo = value; else if (configId === 'model') s.modelo = value; else s.esforco = value;
        contar(`${configId}:${value}`);
        responder({ configOptions: opcoesDe(s) });
      }
    }
    else if (adaptador && m.method === 'session/set_model') { logAd({ ev: 'set_model_chamado' }); out({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: '"Method not found": session/set_model' } }); }
    else if (m.method === 'session/new' && cenario.demora_abrir_ms && !m.adiado) { m.adiado = true; setTimeout(() => process.stdin.emit('data', Buffer.from(JSON.stringify(m) + '\n')), cenario.demora_abrir_ms); }
      else if (m.method === 'session/new') {
      const sid = `fake-${Math.random().toString(36).slice(2, 10)}`; sessoes.set(sid, { cwd: m.params.cwd, mcps: m.params.mcpServers || [] });
      if (estadoArq && (m.params.mcpServers || []).some((x) => x.name === 'batuta')) contar('canal_na_sessao');
      // agy: o esforço vem no fim do id do modelo; OpenCode: a lista de modelos não traz níveis.
      // sem_modelo_padrao: o agy não diz o modelo padrão (sem models no session/new).
      responder(ehOpencode || adaptador || cenario.sem_modelo_padrao ? { sessionId: sid } : { sessionId: sid, models: { currentModelId: 'gemini-4-neon-high', availableModels: IDS_AGY.map((modelId) => ({ modelId })) } });
    }
    else if (m.method === 'session/set_config_option') {
      contar(`${m.params.configId}:${m.params.value}`);
      responder({ configOptions: [{ id: m.params.configId, currentValue: m.params.value }] });
    }
    else if (m.method === 'session/load' && cenario.load_falha) { contar('load_falha'); out({ jsonrpc: '2.0', id: m.id, error: { code: -32002, message: 'sessao nao encontrada' } }); }
    else if (m.method === 'session/load') {
      const antiga = lerHist(m.params.sessionId);
      contar('load');
      sessoes.set(m.params.sessionId, { cwd: m.params.cwd, mcps: m.params.mcpServers || [], ...(antiga || {}), ...(sessoes.get(m.params.sessionId) || {}), ...(antiga ? { carregada: true } : {}) });
      responder({});
    }
    else if (m.method === 'session/prompt') {
      logAd({ ev: 'prompt', modo: sessoes.get(m.params.sessionId)?.modo ?? null });
      prompt(m.params.sessionId, m.params.prompt.map((p) => p.text).join('\n')).then(responder, (e) => out({ jsonrpc: '2.0', id: m.id, error: { code: -32603, message: 'Internal error', data: { details: e.message } } }));
    }
    else if (m.method === 'session/cancel') { sessoes.get(m.params.sessionId)?.liberarTravado?.(); }
    // set_model recusado (só o agy): a sessão segue no modelo padrão do ACP (currentModelId do session/new).
    else if (m.method === 'session/set_model' && cenario.set_model_falha && agyPuro) out({ jsonrpc: '2.0', id: m.id, error: { code: -32602, message: `modelo desconhecido: ${m.params.modelId}` } });
    else if (m.method === 'session/set_model') {
      const s = sessoes.get(m.params.sessionId); if (s) s.modelo = m.params.modelId; contar(`modelo:${m.params.modelId}`);
      // OpenCode: escolhido o modelo, a opção "effort" aparece com os níveis dele (cenario.niveis_oc).
      const niveis = cenario.niveis_oc || ['low', 'high', 'max'];
      if (ehOpencode && niveis.length) update(m.params.sessionId, { sessionUpdate: 'config_option_update', configOptions: [{ id: 'effort', currentValue: 'default', options: [...niveis, 'default'].map((value) => ({ value, name: value })) }] });
      responder({});
    }
    else out({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'nao suportado' } });
  }
});
