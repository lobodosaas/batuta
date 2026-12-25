// OpenCode 2.x: modelo por session/set_config_option (session/set_model não existe) e sessao.json com o modelo que rodou.
// O opencode falso é tests/fake-agy.mjs com cenario.oc2. A suíte nunca chama o OpenCode de verdade.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rodarAgente } from '../plugin/hub/lib/worker.mjs';
import { lerEstadoFake } from './estado-fake.mjs';

const FAKE = join(dirname(fileURLToPath(import.meta.url)), 'fake-agy.mjs');
const jsonl = (arq) => (existsSync(arq) ? readFileSync(arq, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

async function rodar(cenario, { servidor = false, ...o } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'oc2-'));
  const cwd = join(base, 'cwd'); const runDir = join(base, 'run');
  mkdirSync(cwd); mkdirSync(runDir);
  const estado = join(base, 'estado.json'); const arqCenario = join(base, 'cenario.json');
  writeFileSync(arqCenario, JSON.stringify(cenario));
  const vars = { AGY_SDLC_OPENCODE_BIN: `${process.execPath}|${FAKE}`, FAKE_AGY_CENARIO: arqCenario, FAKE_AGY_ESTADO: estado, AGY_SDLC_OC_SERVIDOR: servidor ? '1' : '0' };
  const antes = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  Object.assign(process.env, vars);
  try {
    const r = await rodarAgente({
      papel: 'dev', nome: 'dev-1', cwd, runDir, canal: false, motor: 'opencode', modelo: 'opencode-go/glm-5.4', esforco: 'high',
      prompt: `# Tarefa de dev-1\nseu worktree git): ${cwd}\ngrave o arquivo abaixo\n${join(runDir, 'resultado.json')}`,
      permissoes: { leitura: [cwd], escrita: [cwd, runDir], mcp: [] }, watchdog: { sem_evento_min: 1, cutucadas: 0, relancamentos: 0 }, ...o,
    });
    return { r, runDir, estado: lerEstadoFake(estado), eventos: jsonl(join(runDir, 'eventos.jsonl')), sessao: JSON.parse(readFileSync(join(runDir, 'sessao.json'), 'utf8')) };
  } finally { for (const [k, v] of Object.entries(antes)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
}

test('P29: OpenCode 2.x troca o modelo por set_config_option e sessao.json registra o modelo que rodou', async () => {
  const { estado, eventos, sessao } = await rodar({ oc2: true });
  assert.equal(estado['modelo:opencode-go/glm-5.4'], 1, 'o modelo pedido chegou ao motor');
  assert.equal(estado['effort:high'], 1, 'o esforço segue depois do modelo, com os níveis da resposta');
  assert.equal(sessao.modelo, 'opencode-go/glm-5.4');
  assert.equal(sessao.modelo_padrao_acp, 'opencode-go/deepseek-v4.1-flash', 'o padrão do motor fica registrado à parte');
  assert.ok(eventos.some((e) => e.tipo === 'modelo' && e.modelo === 'opencode-go/glm-5.4'));
  assert.ok(!eventos.some((e) => e.tipo === 'erro' && e.fase === 'modelo'), 'nenhum erro de modelo');
});

test('P29: modelo recusado pelo OpenCode 2.x vira erro de modelo no evento; a sessão segue no padrão e não registra o pedido', async () => {
  const { eventos, sessao } = await rodar({ oc2: true, oc2_modelo_invalido: 'opencode-go/glm-5.4' });
  assert.ok(eventos.some((e) => e.tipo === 'erro' && e.fase === 'modelo' && /glm-5\.4/.test(e.erro)));
  assert.notEqual(sessao.modelo, 'opencode-go/glm-5.4');
});

test('OpenCode antigo (sem opção "model" no session/new) segue por session/set_model', async () => {
  const { estado, sessao } = await rodar({}, { modelo: 'opencode-go/glm-5.3-flash' });
  assert.equal(estado['modelo:opencode-go/glm-5.3-flash'], 1);
  assert.equal(sessao.modelo, 'opencode-go/glm-5.3-flash');
});

test('P28/item 4: passo `execute` do code mode leva o nome das ferramentas chamadas no título, sem gravar o código', async () => {
  const { eventos } = await rodar({ oc2: true, oc2_execute: true });
  const passos = eventos.filter((e) => e.tipo === 'passo' && e.toolCallId === 'oc2-x1');
  const fim = passos.find((e) => e.status === 'completed');
  assert.equal(fim.titulo, 'execute: tools.search, tools.batuta.entregar_resultado');
  assert.equal(fim.ferramenta, 'execute', 'o update final não traz o nome: vale o do início do passo');
  assert.ok(!JSON.stringify(eventos).includes('NAO-GRAVAR'), 'o código inteiro não vai para o log');
});

test('item 1: o `acp` recusa --port/--hostname (OpenCode 2.x): reabre sem servidor, registra o evento e a sessão segue', async () => {
  const { r, runDir, eventos, sessao } = await rodar({ oc2: true }, { servidor: true });
  assert.ok(eventos.some((e) => e.tipo === 'servidor_indisponivel' && /Unrecognized flag/.test(e.motivo)));
  assert.ok(!existsSync(join(runDir, 'opencode-servidor.json')), 'sem servidor, sem arquivo com endereço e senha');
  assert.ok(!eventos.some((e) => e.tipo === 'erro' && e.fase === 'abrir'));
  assert.equal(sessao.modelo, 'opencode-go/glm-5.4');
  assert.equal(r.ok, true);
});
