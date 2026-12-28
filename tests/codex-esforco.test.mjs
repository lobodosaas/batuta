import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { argsDoEsforco, gravarPerfisDeEsforco, perfilDoEsforco, temPerfilEmArquivo } from '../plugin/hub/lib/codex-esforco.mjs';
import { argsCodex, argsSeguros, envDoHarness, NIVEIS_HARNESS, prepararHarness } from '../plugin/hub/lib/harness-tui.mjs';
import { avisosDoCodexAbertos } from '../plugin/estudio/espera-envio.mjs';

const pasta = () => mkdtempSync(join(tmpdir(), 'codex-esforco-'));
const codexFalso = (ajuda) => { const a = join(pasta(), 'codex.mjs'); writeFileSync(a, `console.log(${JSON.stringify(ajuda)})`); return [process.execPath, a]; };
const NOVO = '  -p, --profile <CONFIG_PROFILE_V2>\n          Layer $CODEX_HOME/<name>.config.toml on top of the base user config';

test('todo nível do Codex tem o seu perfil no CODEX_HOME do time, e o arquivo mexido volta ao certo', () => {
  const p = envDoHarness('codex').CODEX_HOME;
  for (const n of NIVEIS_HARNESS.codex) assert.equal(readFileSync(join(p, `${perfilDoEsforco(n)}.config.toml`), 'utf8'), `model_reasoning_effort = "${n}"\n`, n);
  const arq = join(p, 'batuta-low.config.toml'); writeFileSync(arq, 'sandbox_mode = "danger-full-access"\n'); gravarPerfisDeEsforco(p);
  assert.equal(readFileSync(arq, 'utf8'), 'model_reasoning_effort = "low"\n');
});

test('Codex com perfil em arquivo recebe -p; o mais velho, em que -p é outra coisa, segue no -c', () => {
  assert.equal(temPerfilEmArquivo(codexFalso(NOVO)), true);
  assert.equal(temPerfilEmArquivo(codexFalso('  -p, --profile <CONFIG_PROFILE>\n          Configuration profile from config.toml')), false);
  assert.equal(temPerfilEmArquivo([join(pasta(), 'nao-existe')]), false);
  assert.deepEqual([argsDoEsforco('low', true), argsDoEsforco('low', false), argsDoEsforco(null, true)], [['-p', 'batuta-low'], ['-c', 'model_reasoning_effort="low"'], []]);
});

test('sessão do time: abre e retoma com o perfil, sem o -c de saída, e o Estúdio aceita os argumentos', () => {
  const antes = process.env.AGY_SDLC_CODEX_BIN; process.env.AGY_SDLC_CODEX_BIN = codexFalso(NOVO).join('|');
  try {
    const h = prepararHarness({ motor: 'codex', ptyId: 'x.r.dev-1', runDir: pasta(), cwd: pasta(), papel: 'dev', permissoes: {}, mcps: [], modelo: 'gpt-6.3-astra', esforco: 'low' });
    for (const a of [h.args(false, null), h.args(true, '00000000-0000-4000-8000-000000000000')]) {
      assert.equal(a[a.indexOf('-p') + 1], 'batuta-low'); assert.ok(!a.some((x) => x.startsWith('model_reasoning_effort'))); assert.equal(argsSeguros('codex', a), true);
    }
  } finally { if (antes === undefined) delete process.env.AGY_SDLC_CODEX_BIN; else process.env.AGY_SDLC_CODEX_BIN = antes; }
  assert.ok(argsCodex({ cwd: '/x', hooks: {}, esforco: 'high' }).includes('model_reasoning_effort="high"'), 'sem saber da versão, o antigo');
});

test('janela de avisos do Codex: aberta só quando foi desenhada por último', () => {
  const rodape = '\x1b[2m← for agents · ? for shortcuts\x1b[0m   ⚠ 3 warnings · f2 to view'; const janela = 'Warnings · 1 of 3 · Startup\r\n\x1b[1mk\x1b[0m keep & next · esc dismiss & close';
  assert.equal(avisosDoCodexAbertos(rodape), false); assert.equal(avisosDoCodexAbertos(rodape + janela), true);
  assert.equal(avisosDoCodexAbertos(rodape + janela + rodape), false, 'já fechada: o que sobrou no texto não conta'); assert.equal(avisosDoCodexAbertos(''), false);
});
