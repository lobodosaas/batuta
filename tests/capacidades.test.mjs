// A5 (etapa 6): fonte única de capacidades por harness, lida por motores, harness-tui e doctor.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAMPOS_CAPACIDADE, CAPACIDADES, HARNESSES, avaliarOrquestrador, capacidade, harnessesCom, orquestradorDoTeam } from '../plugin/hub/lib/capacidades.mjs';
import { MOTORES, MOTORES_ADAPTADOR } from '../plugin/hub/lib/motores.mjs';
import { HARNESS_TUI, NIVEIS_HARNESS } from '../plugin/hub/lib/harness-tui.mjs';
import { avisosDeOrquestrador } from '../plugin/hub/lib/doctor.mjs';

test('A5: todo harness declara os mesmos campos e a tabela traz o que o hub já assumia', () => {
  assert.deepEqual(HARNESSES, ['agy', 'opencode', 'claude', 'codex']);
  for (const h of HARNESSES) assert.deepEqual(Object.keys(CAPACIDADES[h]), CAMPOS_CAPACIDADE, h);
  assert.equal(capacidade('claude', 'hook_pre_ferramenta'), true);
  assert.equal(capacidade('claude', 'aviso_fim_segundo_plano'), true);
  assert.equal(capacidade('codex', 'aviso_fim_segundo_plano'), false);
  assert.equal(capacidade('codex', 'sandbox_so'), 'condicional', 'Linux depende do namespace sem privilégio; Windows sem administrador não cria processo filho');
  assert.equal(capacidade('claude', 'sandbox_so'), false);
  assert.equal(capacidade('agy', 'hook_pre_ferramenta'), false);
  assert.equal(capacidade('inexistente', 'mcp'), null);
  assert.deepEqual(harnessesCom('mcp'), HARNESSES, 'todos aceitam MCP');
});

test('A5: motores, TUI, adaptador ACP e níveis de esforço leem da tabela, sem mudar o que já valia', () => {
  assert.deepEqual(MOTORES, ['agy', 'opencode', 'claude', 'codex']);
  assert.deepEqual(HARNESS_TUI, ['claude', 'codex']);
  assert.deepEqual(MOTORES_ADAPTADOR, ['claude', 'codex']);
  assert.deepEqual(HARNESS_TUI, harnessesCom('tui_ponte'));
  assert.deepEqual(MOTORES_ADAPTADOR, harnessesCom('adaptador_acp'));
  assert.deepEqual(NIVEIS_HARNESS, { claude: ['low', 'medium', 'high', 'xhigh', 'max'], codex: ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'] });
});

test('A5: claude e codex servem de orquestrador pela ponte; agy só pelo MCP sem shell; opencode sem shell, por permissão (W10)', () => {
  assert.deepEqual([avaliarOrquestrador('claude').serve, avaliarOrquestrador('claude').via], [true, 'ponte']);
  assert.deepEqual([avaliarOrquestrador('codex').serve, avaliarOrquestrador('codex').via], [true, 'ponte']);
  const agy = avaliarOrquestrador('agy');
  assert.deepEqual([agy.serve, agy.via], [true, 'mcp']);
  assert.match(agy.motivo, /E6-7/);
  const oc = avaliarOrquestrador('opencode');
  assert.deepEqual([oc.serve, oc.via], [true, 'permissao']);
  assert.match(oc.motivo, /sem shell/);
  assert.equal(avaliarOrquestrador('xpto').serve, false);
});

test('orquestradorDoTeam: padrão Claude; lê harness, modelo, esforço e reserva do team.json', () => {
  assert.deepEqual(orquestradorDoTeam({}), { harness: 'claude', modelo: null, esforco: null, reserva: null, explicito: false });
  assert.deepEqual(orquestradorDoTeam({ orquestrador: 'x' }).harness, 'claude', 'valor inválido volta ao padrão');
  const o = orquestradorDoTeam({ orquestrador: { harness: 'codex', modelo: 'gpt-6-luna', esforco: 'high', reserva: { harness: 'claude', modelo: 'sonnet' } } });
  assert.deepEqual(o, { harness: 'codex', modelo: 'gpt-6-luna', esforco: 'high', reserva: { harness: 'claude', modelo: 'sonnet' }, explicito: true });
  assert.deepEqual(orquestradorDoTeam({ orquestrador: { harness: 'claude', reserva: 'codex' } }).reserva, { harness: 'codex', modelo: null });
});

test('doctor: orquestrador num harness que não serve vira aviso; Claude e Codex, nenhum item', () => {
  assert.deepEqual(avisosDeOrquestrador({}), []);
  assert.deepEqual(avisosDeOrquestrador({ orquestrador: { harness: 'codex' } }), []);
  const desconhecido = avisosDeOrquestrador({ orquestrador: { harness: 'xpto' } });
  assert.equal(desconhecido.length, 1);
  assert.equal(desconhecido[0].ok, false); assert.equal(desconhecido[0].obrigatorio, true);
  assert.match(desconhecido[0].detalhe, /desconhecido/);
  // OpenCode (W10): serve, sem shell; o doctor informa, sem barrar.
  const op = avisosDeOrquestrador({ orquestrador: { harness: 'opencode' } });
  assert.equal(op.length, 1);
  assert.equal(op[0].ok, false); assert.equal(op[0].obrigatorio, false);
  assert.match(op[0].detalhe, /sem shell/);
  const agy = avisosDeOrquestrador({ orquestrador: { harness: 'agy' } });
  assert.equal(agy[0].ok, false); assert.equal(agy[0].obrigatorio, false);
  assert.match(agy[0].detalhe, /MCP sem shell/);
  const rs = avisosDeOrquestrador({ orquestrador: { harness: 'claude', reserva: { harness: 'xpto' } } });
  assert.equal(rs.length, 1); assert.match(rs[0].nome, /reserva/); assert.equal(rs[0].obrigatorio, false);
  assert.deepEqual(avisosDeOrquestrador({ orquestrador: { harness: 'claude', reserva: { harness: 'opencode' } } }), [], 'OpenCode serve de reserva');
  assert.equal(avisosDeOrquestrador({ orquestrador: { harness: 'claude', reserva: { harness: 'claude' } } })[0]?.nome.includes('reserva'), true, 'reserva igual ao principal não protege da cota');
});

test('RESERVA: orquestradorDoTeam lê motor e reserva com motor (harness é nome antigo; motor vence)', () => {
  const o = orquestradorDoTeam({ orquestrador: { motor: 'codex', harness: 'agy', reserva: { motor: 'claude', harness: 'codex', modelo: 'sonnet' } } });
  assert.deepEqual(o, { harness: 'codex', modelo: null, esforco: null, reserva: { harness: 'claude', modelo: 'sonnet' }, explicito: true });
  assert.equal(orquestradorDoTeam({ orquestrador: { motor: 'agy' } }).harness, 'agy');
  assert.deepEqual(orquestradorDoTeam({ orquestrador: { motor: 'codex', reserva: { motor: 'agy' } } }).reserva, { harness: 'agy', modelo: null });
});

test('N1: dev e reviewer fixado no mesmo modelo só informam (sem ação, sem bloquear); reviewer automático não entra', async () => {
  const { avisosDeModelo } = await import('../plugin/hub/lib/doctor.mjs');
  const fixo = avisosDeModelo({ motores: { padrao: 'claude', reviewer: 'claude', arquiteto: 'codex', qualidade: 'codex' }, modelos: {} });
  assert.deepEqual(fixo.map((i) => i.nome), ['reviewer: mesmo modelo do dev']);
  assert.equal(fixo[0].ok, false); assert.equal(fixo[0].obrigatorio, false);
  assert.equal(fixo[0].acao, null, 'não recomenda trocar nem unificar');
  assert.match(fixo[0].detalhe, /Informativo/);
  const automatico = avisosDeModelo({ motores: { padrao: 'claude', arquiteto: 'codex', qualidade: 'codex' }, modelos: {} });
  assert.deepEqual(automatico, [], 'sem reviewer fixo a revisão cruzada escolhe outro motor');
});
