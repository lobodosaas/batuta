// F5: o e2e só vale se o tester executou o app. A evidência é o que o hub já registra no run do tester
// (eventos.jsonl): pedido de permissão liberado de uma ferramenta MCP do papel (playwright/navegador) ou de um comando de
// teste, e, para motores que nem pedem permissão, o passo da ferramenta MCP. Ler arquivo, gravar o resultado e chamar o
// canal do hub (entregar_resultado, reportar_bloqueio) não contam.
import { join } from 'node:path';
import { lerJsonl } from './util.mjs';
import { nomeDiretoDoPedido, ehCanalBatuta } from './nome-mcp.mjs';

export const MOTIVO_SEM_EXECUCAO = 'e2e sem execução: o tester não rodou nenhuma ferramenta de teste';

const CANAL = /(?:^|[_/:.\s])(entregar_resultado|reportar_bloqueio|remover_arquivos|reportar_reproducao)$/i;
const COMANDO_DE_TESTE = /\b(npm\s+(run\s+)?test|pnpm\s+(run\s+)?test|yarn\s+test|node\s+--test|npx|playwright|vitest|jest|mocha|pytest|go\s+test|cargo\s+test|curl|adb\s+(?:-s\s+\S+\s+)?(?:shell|exec-out|install))\b/i;
// F21: passo de shell (motores que não pedem permissão). O redirecionamento (> arquivo, 2>&1) e o pipe (| tee) não mudam
// o que foi executado; só o comando de leitura puro (cat, grep...) não conta.
const FERRAMENTA_SHELL = /(run_command|execute|shell|bash|terminal|powershell)/i;
const SO_LEITURA = /^\s*(?:(?:bash|run|shell|execute|powershell)\s+)?(cat|type|head|tail|less|more|grep|rg|ls|dir|get-content|findstr|echo)\b/i;
const MCP_TITULO = /^MCP Tool\s+(\S+)/i;

// F21b: o opencode grava o comando no `alvo` da permissão (ferramenta "Bash", regra qualquer) e, no passo, o comando no título com
// `ferramenta` vazia. `semApp` (F38, projeto sem run.cmd): a execução é a suíte e o exemplo de uso, então qualquer comando que
// não seja só de leitura conta (node exemplos/uso.mjs), não só os de teste.
const ehComando = (texto, semApp) => !SO_LEITURA.test(texto) && (semApp ? /\S/.test(texto) : COMANDO_DE_TESTE.test(texto));

/** O passo/permissão é uma chamada real de ferramenta de teste? */
export function eEvidenciaDeExecucao(e, { semApp = false } = {}) {
  if (e?.tipo === 'permissao') {
    if (e.decisao !== 'permitir') return false;
    if (e.regra === 'mcp-do-papel') return !CANAL.test(String(e.alvo || e.ferramenta || ''));
    const nome = String(e.ferramenta || '');
    if (/^mcp__/i.test(nome)) return false;
    if (e.regra === 'comando-liberado' || e.regra === 'rede-local' || String(e.regra).startsWith('tester-shell')) return ehComando(String(e.alvo || ''), semApp);
    // Qualquer outra regra que liberou um shell (Bash, run_command...): vale o comando em `alvo`.
    return FERRAMENTA_SHELL.test(nome) && ehComando(String(e.alvo || ''), semApp);
  }
  if (e?.tipo === 'passo' && e.status !== 'failed') {
    const nome = String(e.ferramenta || '');
    const titulo = String(e.titulo || '');
    const direto = nomeDiretoDoPedido(nome, titulo).nome;
    if ((FERRAMENTA_SHELL.test(nome) || nome === '') && !/^mcp__/i.test(nome) && !MCP_TITULO.test(titulo) && !/^mcp__/i.test(titulo) && !direto && (nome !== '' || COMANDO_DE_TESTE.test(titulo) || semApp)) return ehComando(titulo, semApp);
    if (direto) return !ehCanalBatuta(titulo) && !ehCanalBatuta(nome) && !CANAL.test(titulo) && !CANAL.test(nome);
    const mcp = MCP_TITULO.exec(titulo)?.[1] || (/^mcp__/i.test(nome) ? nome : /^mcp__/i.test(titulo) ? titulo : '');
    if (!mcp) return false;
    return !CANAL.test(mcp) && !/^mcp__batuta__/i.test(mcp);
  }
  return false;
}

/** Quantas chamadas de ferramenta de teste o run do tester registrou. */
export function execucoesDoTester(runDirTester, opcoes = {}) {
  return lerJsonl(join(runDirTester, 'eventos.jsonl')).filter((e) => eEvidenciaDeExecucao(e, opcoes)).length;
}
