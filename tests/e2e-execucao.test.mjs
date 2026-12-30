// F5: o e2e só passa se o tester executou o app (chamada real de ferramenta de teste no run).
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aceitesDaFase } from '../plugin/hub/lib/fases.mjs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eEvidenciaDeExecucao, MOTIVO_SEM_EXECUCAO } from '../plugin/hub/lib/evidencia-e2e.mjs';
import { promptTester } from '../plugin/hub/lib/prompts.mjs';
import { projetoHub } from './projeto-hub.mjs';
import { lerJsonl } from '../plugin/hub/lib/util.mjs';
import { processosEm } from '../plugin/hub/lib/processos.mjs';

const APP_FALSO = join(import.meta.dirname, 'app-falso.mjs').replaceAll(String.fromCharCode(92), '/');
function projetoE2e(cenario, porta, extra = '') {
  const flag = join(mkdtempSync(join(tmpdir(), 'agy-app-flag-')), 'fora').replaceAll(String.fromCharCode(92), '/');
  const t = projetoHub({
    adw: 'feature',
    cenario: { entrega: 'canal', app_flag: flag, ...cenario },
    time: {
      verify: { cmd: 'node -e "console.log(\'ok\')"', timeout_s: 60 },
      run: { cmd: `node "${APP_FALSO}" {port} "${flag}"${extra}`, health: 'http://127.0.0.1:{port}/', port: porta, timeout_s: 20 },
      infra: { max_retomadas: 3, esperas_min: [2, 5, 15], sentinela_s: 0.2 },
    },
  });
  t.hub('stage', 'todo'); // build
  t.hub('stage', 'todo'); // review
  return t;
}

test('F5: o que conta como evidência de execução', () => {
  assert.equal(eEvidenciaDeExecucao({ tipo: 'permissao', decisao: 'permitir', regra: 'mcp-do-papel', alvo: 'browser_navigate' }), true);
  assert.equal(eEvidenciaDeExecucao({ tipo: 'permissao', decisao: 'permitir', regra: 'mcp-do-papel', alvo: 'mcp__playwright__browser_click' }), true);
  assert.equal(eEvidenciaDeExecucao({ tipo: 'permissao', decisao: 'permitir', regra: 'comando-liberado', alvo: 'npm test' }), true);
  assert.equal(eEvidenciaDeExecucao({ tipo: 'passo', ferramenta: 'call_mcp_tool', titulo: 'MCP Tool browser_snapshot', status: 'completed' }), true);
  // não contam: ler arquivo, canal do hub, negado, comando de leitura
  assert.equal(eEvidenciaDeExecucao({ tipo: 'permissao', decisao: 'permitir', regra: 'leitura-no-projeto', alvo: 'gates-orquestrador.log' }), false);
  assert.equal(eEvidenciaDeExecucao({ tipo: 'permissao', decisao: 'permitir', regra: 'canal-batuta', alvo: 'entregar_resultado' }), false);
  assert.equal(eEvidenciaDeExecucao({ tipo: 'permissao', decisao: 'permitir', regra: 'mcp-do-papel', alvo: 'mcp__batuta__entregar_resultado' }), false);
  assert.equal(eEvidenciaDeExecucao({ tipo: 'permissao', decisao: 'negar', regra: 'mcp-nao-liberado-para-papel', alvo: 'browser_navigate' }), false);
  assert.equal(eEvidenciaDeExecucao({ tipo: 'permissao', decisao: 'permitir', regra: 'comando-liberado', alvo: 'cat specs/x/gates-orquestrador.log' }), false);
  assert.equal(eEvidenciaDeExecucao({ tipo: 'passo', ferramenta: 'read_file', titulo: 'Read x', status: 'completed' }), false);
});

test('F5: tester que grava pass sem nenhuma chamada de ferramenta não passa o e2e', { timeout: 180000 }, () => {
  const t = projetoE2e({ tester_sem_ferramenta: true }, 18791);
  const r = t.hub('stage', 'todo');
  assert.equal(r.resultado, 'erro', JSON.stringify(r));
  assert.match(r.motivo, new RegExp(MOTIVO_SEM_EXECUCAO));
  assert.equal(t.p().estagio, 'e2e', 'não avança');
  assert.equal(t.p().tentativa_build, 1, 'não volta ao build como falha de código');
  assert.notEqual(t.p().estado, 'concluido');
});

test('F5: tester que usa o MCP playwright passa o e2e', { timeout: 180000 }, () => {
  const t = projetoE2e({}, 18792);
  const r = t.hub('stage', 'todo');
  assert.equal(r.resultado, 'pass', JSON.stringify(r));
  assert.equal(t.p().estagio, 'document');
});

test('o fim da sessão do tester não derruba o app do e2e: quem o encerra é o estágio', { timeout: 180000 }, () => {
  // A linha de comando cita o worktree, como a do vite em node_modules/.bin: é por ela que a limpeza acha os processos.
  const t = projetoE2e({}, 18793, process.platform === 'win32' ? ' "%CD%"' : ' "$PWD"');
  const r = t.hub('stage', 'todo');
  assert.equal(r.resultado, 'pass', JSON.stringify(r));
  const eventos = lerJsonl(join(t.repo, 'specs', 'todo', 'runs', r.run, 'tester', 'eventos.jsonl'));
  assert.deepEqual(eventos.filter((e) => e.tipo === 'limpeza' && e.exemplos.some((x) => x.includes('app-falso'))), []);
  assert.equal(processosEm(join(t.repo, '.agy-sdlc', 'wt', 'todo', 'integracao')).length, 0, 'depois do estágio não sobra app');
});

test('F21b: formatos do opencode: permissão Bash com o comando no alvo e passo com ferramenta vazia e o comando no título', () => {
  const alvo = 'npx tsc --noEmit 2>&1 | tail -20; cd /x && node --test tests/aceite/x.test.mjs 2>&1 | grep -E "pass|fail"';
  assert.equal(eEvidenciaDeExecucao({ tipo: 'permissao', ferramenta: 'Bash', alvo, decisao: 'permitir', regra: 'tester-shell-liberado' }), true);
  assert.equal(eEvidenciaDeExecucao({ tipo: 'permissao', ferramenta: 'Bash', alvo, decisao: 'permitir', regra: 'qualquer-outra' }), true);
  assert.equal(eEvidenciaDeExecucao({ tipo: 'permissao', ferramenta: 'Bash', alvo, decisao: 'negar', regra: 'x' }), false);
  assert.equal(eEvidenciaDeExecucao({ tipo: 'permissao', ferramenta: 'Bash', alvo: 'cat resultado.json', decisao: 'permitir', regra: 'x' }), false);
  assert.equal(eEvidenciaDeExecucao({ tipo: 'passo', ferramenta: '', titulo: 'node --test tests/aceite/x.test.mjs', status: 'completed' }), true);
  assert.equal(eEvidenciaDeExecucao({ tipo: 'passo', ferramenta: '', titulo: 'cat README.md', status: 'completed' }), false);
  assert.equal(eEvidenciaDeExecucao({ tipo: 'passo', ferramenta: '', titulo: 'MCP Tool entregar_resultado', status: 'completed' }), false);
  assert.equal(eEvidenciaDeExecucao({ tipo: 'passo', ferramenta: '', titulo: 'node --test x', status: 'failed' }), false);
});

test('F38: sem app (semApp) qualquer comando que não seja só de leitura conta, como o exemplo do README', () => {
  const ex = { tipo: 'permissao', ferramenta: 'Bash', alvo: 'node exemplos/uso.mjs', decisao: 'permitir', regra: 'tester-shell-liberado' };
  assert.equal(eEvidenciaDeExecucao(ex), false);
  assert.equal(eEvidenciaDeExecucao(ex, { semApp: true }), true);
  assert.equal(eEvidenciaDeExecucao({ ...ex, alvo: 'ls' }, { semApp: true }), false);
});

function projetoSemApp(cenario) {
  const t = projetoHub({ adw: 'feature', cenario: { entrega: 'canal', ...cenario }, time: { verify: { cmd: 'node -e "console.log(\'ok\')"', timeout_s: 60 } } });
  t.hub('stage', 'todo'); // build
  t.hub('stage', 'todo'); // review
  return t;
}

test('F38: sem run.cmd o e2e roda por execução, sem app, e passa com evidência de execução', { timeout: 180000 }, () => {
  const t = projetoSemApp({});
  const r = t.hub('stage', 'todo');
  assert.equal(r.resultado, 'pass', JSON.stringify(r));
  assert.match(r.motivo, /sem app/);
  assert.equal(t.p().estagio, 'document');
});

test('F38: sem run.cmd e sem nenhuma execução o e2e é recusado, como com app', { timeout: 180000 }, () => {
  const t = projetoSemApp({ tester_sem_ferramenta: true });
  const r = t.hub('stage', 'todo');
  assert.equal(r.resultado, 'erro', JSON.stringify(r));
  assert.match(r.motivo, new RegExp(MOTIVO_SEM_EXECUCAO));
});

test('F38: o prompt do tester sem app manda executar a suíte e o exemplo do README, sem navegador', () => {
  const base = { slug: 'x', wt: 'C:/wt', spec: 'S', url: '', criterios: 'A1 — x', tarefas: [{ n: 1, resumo: 'lib' }], licoes: [], resultado: 'r.json', orientacao: '', tmp: 'C:/tmp', semApp: true, comandos: { aceite: 'node --test "tests/aceite/*.test.mjs"', verify: 'npm test' } };
  const p = promptTester(base);
  assert.match(p, /projeto sem app/);
  assert.match(p, /conferência por EXECUÇÃO/);
  assert.match(p, /Não abra navegador, não use o MCP playwright e não procure URL/);
  assert.match(p, /node --test "tests\/aceite\/\*\.test\.mjs"/);
  assert.match(p, /exemplo de uso do README/);
  assert.doesNotMatch(p, /browser_start_tracing/);
  assert.match(promptTester({ ...base, semApp: false, url: 'http://127.0.0.1:1/' }), /browser_start_tracing/);
});

// Visto em uso: fase só com critério provado por teste (GPS), num app atrás de login. O pedido exigia tudo pela interface e a demanda travou no e2e.
test('com app: critério que o plano prova por teste e a interface não alcança vale por execução; o de tela só pela tela', () => {
  const plano = { fases: [{ n: 1, itens: [{ tipo: 'aceite', id: 'A1', texto: 'a', prova: 'teste' }, { tipo: 'aceite', id: 'A2', texto: 'b', prova: 'regressao' }, { tipo: 'aceite', id: 'A3', texto: 'c', prova: 'tela' }, { tipo: 'aceite', id: 'A4', texto: 'd' }, { tipo: 'aceite', id: 'A5', texto: 'e', por: 'e2e' }] }] };
  assert.deepEqual(aceitesDaFase(plano, 1).map((x) => x.prova), ['teste', 'regressao', 'tela', undefined, 'tela']);
  const base = { slug: 'x', wt: '/w', spec: 'S', url: 'http://127.0.0.1:1/', criterios: 'A1', tarefas: [], licoes: [], resultado: 'r.json', orientacao: '', tmp: '/t', comandos: { aceite: 'npx jest {arquivos}', pasta: 'tests/aceite' } };
  const p = promptTester({ ...base, provadosPorTeste: ['A1', 'A2'] });
  assert.match(p, /`\[prova: tela\]` só vale pela interface\. A1, A2: a prova é um teste automatizado/);
  assert.match(p, /`npx jest \{arquivos\}`, com os arquivos de tests\/aceite/); assert.match(p, /Isso não é bloqueio/); assert.match(p, /Sem rodar o teste, não dê "ok"/);
  assert.match(p, /executar CADA critério de aceite pela interface/, 'a interface segue sendo o primeiro caminho');
  assert.doesNotMatch(promptTester(base), /\[prova: tela\]/, 'plano sem forma de prova: como antes');
});
