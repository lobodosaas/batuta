// F8: o passo do laço do hub (laco.mjs). A1–A6 da SPEC, mais corrida, freios e erros.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir, uptime } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { executar, iniciarStage, lerLaco, MAX_LANCES, marcarAcordado, passo, JANELA_RESULTADO_MS } from '../plugin/hub/lib/laco.mjs';
import { lerTrava } from '../plugin/hub/lib/ausente.mjs';
import { projetoHub } from './projeto-hub.mjs';
import { gravarParada, pausar } from '../plugin/hub/lib/freios.mjs';
import { lerTeam, TEAM_PADRAO } from '../plugin/hub/lib/pipeline.mjs';

const AGORA = new Date(2026, 11, 8, 12, 0, 0).getTime();
const repoNovo = (team = {}) => {
  const repo = mkdtempSync(join(tmpdir(), 'agy-laco-'));
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify(team));
  return repo;
};
const demanda = (repo, slug, p) => {
  mkdirSync(join(repo, 'specs', slug), { recursive: true });
  writeFileSync(join(repo, 'specs', slug, 'pipeline.json'), JSON.stringify({ slug, estado: 'rodando', estagio: 'build', tentativa_build: 1, atualizado: '2026-12-08T10:00:00.000Z', ...p }));
};
const livre = () => null;
const semTrava = () => null;
const vivo = () => ({ pid: process.pid, vivo: true });
const acoesDe = (repo, opts = {}) => passo(repo, AGORA, { freios: livre, lerTrava: semTrava, ...opts });

test('C3: o padrão do laço é orquestrador', () => {
  assert.equal(TEAM_PADRAO.laco, 'orquestrador');
  assert.equal(lerTeam(repoNovo()).laco, 'orquestrador');
  assert.equal(lerTeam(repoNovo({ laco: 'hub' })).laco, 'hub');
});

test('A2: rodando sem trava devolve stage; com trava viva devolve nada', () => {
  const repo = repoNovo(); demanda(repo, 'a', {});
  assert.deepEqual(acoesDe(repo).map((a) => [a.slug, a.acao]), [['a', 'stage']]);
  assert.deepEqual(acoesDe(repo, { lerTrava: vivo }).map((a) => a.acao), ['nada']);
  assert.deepEqual(acoesDe(repo, { lerTrava: () => ({ pid: 1, vivo: false }) }).map((a) => a.acao), ['stage'], 'trava morta não segura');
});

test('estágio do orquestrador (aprovar) e demanda concluída não geram stage', () => {
  const repo = repoNovo(); demanda(repo, 'a', { estagio: 'aprovar' }); demanda(repo, 'b', { estado: 'concluido', estagio: 'fim' });
  assert.deepEqual(acoesDe(repo).map((a) => [a.slug, a.acao]), [['a', 'nada']]);
});

test('A3: dois passos seguidos com a casca criando a trava rodam um stage só', () => {
  const repo = repoNovo(); demanda(repo, 'a', {});
  let trava = null; const lerTrava = () => trava;
  const iniciados = [];
  const tick = async () => executar(repo, passo(repo, AGORA, { freios: livre, lerTrava }), { iniciar: (r, s) => { iniciados.push(s); trava = { pid: process.pid, vivo: true }; return { ok: true }; } });
  return tick().then(tick).then(() => assert.deepEqual(iniciados, ['a']));
});

test('corrida: dois ticks concorrentes com a trava real do disco iniciam um stage só', async () => {
  const repo = repoNovo(); demanda(repo, 'a', {});
  const n = []; const iniciar = (r, s) => { n.push(s); writeFileSync(join(r, 'specs', s, '.lock'), JSON.stringify({ pid: process.pid, inicio: Date.now() })); return { ok: true }; };
  const tick = () => executar(repo, passo(repo, Date.now(), { freios: livre }), { iniciar });
  await Promise.all([tick(), tick()]); // cada tick lê o disco antes do outro gravar? não: passo é síncrono e executar grava antes de ceder
  await tick();
  assert.equal(n.length, 1);
});

test('iniciarStage cria a trava com o pid do filho antes de devolver o controle', () => {
  const repo = repoNovo({ verify: { cmd: '' } }); demanda(repo, 'a', {});
  const r = iniciarStage(repo, 'a');
  assert.equal(r.ok, true);
  const arq = join(repo, 'specs', 'a', '.lock');
  assert.ok(existsSync(arq));
  assert.equal(JSON.parse(readFileSync(arq, 'utf8')).pid, r.pid);
  assert.equal(lerLaco(repo).lances.a.n, 1);
  assert.equal(iniciarStage(repo, 'a').ok, false, 'trava viva: não inicia de novo');
  assert.equal(passo(repo, Date.now(), { freios: livre })[0].acao, 'nada');
});

test('A4: pausa, parada e dreno ativos não devolvem stage nem retomar_infra', () => {
  const repo = repoNovo(); demanda(repo, 'a', {}); demanda(repo, 'i', { estado: 'aguardando_infra', infra: { proxima: new Date(AGORA - 1000).toISOString(), tipo: 'ambiente' } });
  const real = (r, o = {}) => passo(r, AGORA, { lerTrava: semTrava, ...o }).map((a) => a.acao);
  assert.deepEqual(real(repo), ['stage', 'retomar_infra']);
  pausar(repo, { tipo: 'manual', motivo: 'dono pausou' }, AGORA);
  assert.deepEqual(real(repo), ['nada', 'nada']);
  const r2 = repoNovo(); demanda(r2, 'a', {});
  gravarParada(r2, { modo: 'dreno', motivo: 'x' }, AGORA);
  assert.deepEqual(real(r2), ['nada'], 'dreno também para o laço');
  const r3 = repoNovo({ limites: { sessoes_dia: 1 } }); demanda(r3, 'a', {});
  assert.deepEqual(real(r3, { freios: () => 'limite do dia atingido: sessões 1/1' }), ['nada']);
});

test('pausa só de entregas não para o estágio', () => {
  const repo = repoNovo(); demanda(repo, 'a', {});
  pausar(repo, { tipo: 'limite', limite: 'entregas_auto_dia', motivo: 'm', escopo: 'entregas' }, AGORA);
  assert.deepEqual(passo(repo, AGORA, { lerTrava: semTrava }).map((a) => a.acao), ['stage']);
});

test('A5: aguardando_aprovacao acorda uma vez por atualizado', () => {
  const repo = repoNovo(); demanda(repo, 'a', { estado: 'aguardando_aprovacao', estagio: 'aprovar' });
  assert.equal(acoesDe(repo)[0].acao, 'acordar_orq');
  assert.equal(acoesDe(repo)[0].acao, 'nada');
  assert.equal(lerLaco(repo).acordados.a, '2026-12-08T10:00:00.000Z');
  demanda(repo, 'a', { estado: 'aguardando_aprovacao', estagio: 'aprovar', atualizado: '2026-12-08T11:00:00.000Z' });
  assert.equal(acoesDe(repo)[0].acao, 'acordar_orq', 'versão nova acorda de novo');
});

test('acordar recusado pela casca não grava: tenta no próximo passo', async () => {
  const repo = repoNovo(); demanda(repo, 'a', { estado: 'esgotado', estagio: 'build' });
  const r1 = await executar(repo, acoesDe(repo, { marcar: false }), { acordar: async () => false });
  assert.equal(r1[0].executado, false);
  assert.equal(acoesDe(repo, { marcar: false })[0].acao, 'acordar_orq');
  let texto = '';
  await executar(repo, acoesDe(repo, { marcar: false }), { acordar: async (t) => { texto = t; return true; } });
  assert.match(texto, /esgotou/);
  assert.equal(acoesDe(repo, { marcar: false })[0].acao, 'nada');
});

test('A6: bloqueado do agente, thrash e esgotado acordam; o resto não; aguardando_infra espera a hora', () => {
  const repo = repoNovo();
  demanda(repo, 'spec', { estado: 'bloqueado', bloqueio_tipo: 'spec', motivo: 'SPEC ambígua' });
  demanda(repo, 'agente', { estado: 'bloqueado', bloqueio_tipo: 'agente', estagio: 'reproduzir' });
  demanda(repo, 'thrash', { estado: 'bloqueado', motivo: 'thrash: as mesmas falhas em duas reprovacoes seguidas (review)' });
  demanda(repo, 'esgot', { estado: 'esgotado' });
  demanda(repo, 'amb', { estado: 'bloqueado', motivo: 'ambiente: passou de 5 tentativas' });
  demanda(repo, 'teto', { estado: 'bloqueado', motivo: 'teto de rodadas', revisao_teto: { rodadas: 3 } });
  demanda(repo, 'cedo', { estado: 'aguardando_infra', infra: { proxima: new Date(AGORA + 60000).toISOString() } });
  demanda(repo, 'hora', { estado: 'aguardando_infra', infra: { proxima: new Date(AGORA).toISOString() } });
  const por = Object.fromEntries(acoesDe(repo).map((a) => [a.slug, a.acao]));
  assert.deepEqual(por, { spec: 'acordar_orq', agente: 'acordar_orq', thrash: 'acordar_orq', esgot: 'acordar_orq', amb: 'nada', teto: 'nada', cedo: 'nada', hora: 'retomar_infra' });
});

test('sem progresso: depois de MAX_LANCES lances na mesma versão, não roda mais e acorda uma vez', () => {
  const repo = repoNovo(); demanda(repo, 'a', {});
  writeFileSync(join(repo, '.agy-sdlc', 'laco.json'), JSON.stringify({ lances: { a: { atualizado: '2026-12-08T10:00:00.000Z', n: MAX_LANCES } } }));
  assert.equal(acoesDe(repo)[0].acao, 'acordar_orq');
  assert.equal(acoesDe(repo)[0].acao, 'nada');
  demanda(repo, 'a', { atualizado: '2026-12-08T10:05:00.000Z' });
  assert.equal(acoesDe(repo)[0].acao, 'stage', 'versão nova zera a conta');
});

test('erro numa ação não derruba as outras nem o passo', async () => {
  const repo = repoNovo(); demanda(repo, 'a', {}); demanda(repo, 'b', {});
  const r = await executar(repo, acoesDe(repo), { iniciar: (_, s) => { if (s === 'a') throw new Error('boom'); return { ok: true }; } });
  assert.deepEqual(r.map((x) => [x.slug, x.executado, x.erro || null]), [['a', false, 'boom'], ['b', true, null]]);
  writeFileSync(join(repo, 'specs', 'a', 'pipeline.json'), '{ quebrado');
  assert.deepEqual(acoesDe(repo).map((a) => a.slug), ['b'], 'pipeline corrompido é ignorado');
});

test('marcarAcordado grava em .agy-sdlc/laco.json', () => {
  const repo = repoNovo(); marcarAcordado(repo, 'x', 'v1');
  assert.deepEqual(JSON.parse(readFileSync(join(repo, '.agy-sdlc', 'laco.json'), 'utf8')).acordados, { x: 'v1' });
});

test('C2: agy-hub laco --passo imprime as ações sem gravar nem executar', () => {
  const repo = repoNovo(); execFileSync('git', ['init', '-q', repo], { windowsHide: true }); demanda(repo, 'a', {}); demanda(repo, 'b', { estado: 'esgotado' });
  const hub = fileURLToPath(new URL('../plugin/hub/agy-hub.mjs', import.meta.url));
  const r = JSON.parse(execFileSync(process.execPath, [hub, 'laco', '--passo', '--repo', repo], { encoding: 'utf8', windowsHide: true }).trim().split('\n').pop());
  assert.equal(r.ok, true);
  assert.deepEqual(r.acoes.map((a) => [a.slug, a.acao]), [['a', 'stage'], ['b', 'acordar_orq']]);
  assert.equal(existsSync(join(repo, '.agy-sdlc', 'laco.json')), false);
  assert.equal(existsSync(join(repo, 'specs', 'a', '.lock')), false);
});

// ---------------------------------------------------------------- revisão G1–G6
const evInicio = (repo, slug, t) => appendFileSync(join(repo, '.agy-sdlc', 'eventos.jsonl'), JSON.stringify({ t: new Date(t).toISOString(), slug, tipo: 'estagio_inicio', estagio: 'build' }) + '\n');

test('G1: estagio_inicio mais novo que o pipeline.json (trava já solta) vale como resultado ainda não gravado', () => {
  const repo = repoNovo(); demanda(repo, 'a', { atualizado: new Date(AGORA - 60000).toISOString() });
  evInicio(repo, 'a', AGORA - 30000);
  assert.equal(acoesDe(repo)[0].acao, 'nada');
  assert.match(acoesDe(repo)[0].motivo, /resultado ainda não/);
  demanda(repo, 'a', { atualizado: new Date(AGORA - 10000).toISOString() }); // o resultado foi gravado depois do início
  assert.equal(acoesDe(repo)[0].acao, 'stage');
  demanda(repo, 'a', { atualizado: new Date(AGORA - 3600000).toISOString() }); // início velho demais: o filho morreu sem gravar
  const r2 = repoNovo(); demanda(r2, 'a', { atualizado: new Date(AGORA - 3600000).toISOString() }); evInicio(r2, 'a', AGORA - JANELA_RESULTADO_MS - 1000);
  assert.equal(acoesDe(r2)[0].acao, 'stage');
  const r3 = repoNovo(); demanda(r3, 'a', { atualizado: new Date(AGORA - 60000).toISOString() }); evInicio(r3, 'outra', AGORA - 1000);
  assert.equal(acoesDe(r3)[0].acao, 'stage', 'início de outra demanda não conta');
});

test('G1: o stage real só solta a trava depois de gravar o resultado no pipeline.json', { timeout: 120000 }, async () => {
  const x = projetoHub({ cenario: {} });
  const lock = join(x.repo, 'specs', 'todo', '.lock');
  const filho = spawn(process.execPath, [fileURLToPath(new URL('../plugin/hub/agy-hub.mjs', import.meta.url)), 'stage', 'todo', '--repo', x.repo], { cwd: x.repo, env: x.env, stdio: 'ignore', windowsHide: true });
  let fim = false; filho.on('exit', () => { fim = true; });
  const antes = Date.parse(x.p().atualizado) || 0;
  let visto = false; let furo = null;
  while (!fim) {
    const tem = existsSync(lock);
    if (tem) visto = true;
    else if (visto) {
      let at = 0; try { at = Date.parse(JSON.parse(readFileSync(join(x.repo, 'specs', 'todo', 'pipeline.json'), 'utf8')).atualizado) || 0; } catch { /* gravando */ continue; }
      if (at <= antes) furo = 'trava solta com o pipeline.json ainda velho';
      break;
    }
    await new Promise((r) => setImmediate(r));
  }
  await new Promise((r) => (fim ? r() : filho.on('exit', r)));
  assert.equal(visto, true); assert.equal(furo, null);
});

test('G2: trava mais velha que o teto vira matar_stage; o laço mata, solta a trava e acorda uma vez', async () => {
  const repo = repoNovo({ laco_teto_min: 30 }); demanda(repo, 'a', {});
  const velha = { pid: process.pid, inicio: AGORA - 31 * 60000, batida: AGORA, laco: true, vivo: true };
  const a = passo(repo, AGORA, { freios: livre, lerTrava: () => velha });
  assert.deepEqual(a.map((x) => x.acao), ['matar_stage']);
  assert.equal(passo(repo, AGORA, { freios: livre, lerTrava: () => ({ ...velha, inicio: AGORA - 29 * 60000 }) })[0].acao, 'nada');
  assert.equal(passo(repoNovo() && repo, AGORA, { freios: () => 'pausa', lerTrava: () => velha })[0].acao, 'matar_stage', 'freio não impede matar o que travou');
  const padrao = repoNovo(); demanda(padrao, 'a', {});
  assert.equal(passo(padrao, AGORA, { freios: livre, lerTrava: () => ({ ...velha, inicio: AGORA - 200 * 60000 }) })[0].acao, 'nada', 'padrão 240 min');
  assert.equal(passo(padrao, AGORA, { freios: livre, lerTrava: () => ({ ...velha, inicio: AGORA - 241 * 60000 }) })[0].acao, 'matar_stage');
  assert.equal(TEAM_PADRAO.laco_teto_min, 240);
  const arq = join(repo, 'specs', 'a', '.lock'); writeFileSync(arq, JSON.stringify(velha));
  const mortos = []; const acordados = [];
  const r = await executar(repo, a, { matar: (pid) => mortos.push(pid), acordar: async (t) => { acordados.push(t); return true; } });
  assert.deepEqual(mortos, [process.pid]); assert.equal(existsSync(arq), false);
  assert.equal(acordados.length, 1); assert.match(acordados[0], /teto/);
  assert.equal(r[0].executado, true);
});

test('E4: trava do enxame passa do teto de idade mas bate: não é morta; sem bater, é', () => {
  const repo = repoNovo({ laco_teto_min: 30 }); demanda(repo, 'm', { estagio: 'enxame', adw: 'enxame' });
  const viva = { pid: process.pid, inicio: AGORA - 300 * 60000, batida: AGORA - 20000, laco: true, vivo: true };
  assert.equal(passo(repo, AGORA, { freios: livre, lerTrava: () => viva })[0].acao, 'nada', 'enxame longo que bate segue');
  const parada = { ...viva, batida: AGORA - 31 * 60000 };
  assert.equal(passo(repo, AGORA, { freios: livre, lerTrava: () => parada })[0].acao, 'matar_stage', 'sem bater além do teto');
  const outro = repoNovo({ laco_teto_min: 30 }); demanda(outro, 'a', { estagio: 'build' });
  assert.equal(passo(outro, AGORA, { freios: livre, lerTrava: () => viva })[0].acao, 'matar_stage', 'os outros estágios seguem pela idade');
});

test('G2: matarArvore derruba um processo preso de verdade', { timeout: 30000 }, async () => {
  const { matarArvore } = await import('../plugin/hub/lib/laco.mjs');
  const f = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore', windowsHide: true }); f.unref();
  let morreu = false; f.on('exit', () => { morreu = true; });
  matarArvore(f.pid);
  for (let i = 0; i < 100 && !morreu; i++) await new Promise((r) => setTimeout(r, 100));
  assert.equal(morreu, true);
  assert.equal(matarArvore(process.pid), false, 'nunca mata o próprio processo');
});

test('G3: pid vivo sem batida recente não é trava viva (pid reaproveitado); com batida, é', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-trava-')); const arq = join(dir, '.lock');
  const grava = (o) => writeFileSync(arq, JSON.stringify({ pid: process.pid, ...o }));
  grava({ inicio: Date.now(), batida: Date.now() }); assert.equal(lerTrava(arq).vivo, true);
  grava({ inicio: Date.now() - 3600000, batida: Date.now() - 3600000 }); assert.equal(lerTrava(arq).vivo, false);
  // Trava de antes do boot é morta: numa máquina ligada há menos de uma hora, o início "antigo" é o próprio boot.
  const antigo = Date.now() - Math.min(3600000, Math.round(uptime() * 1000));
  grava({ inicio: antigo, batida: Date.now() - 20000 }); assert.equal(lerTrava(arq).vivo, true, 'estágio longo que bate continua vivo');
  grava({ inicio: Date.now() - 3600000, laco: true }); assert.equal(lerTrava(arq).vivo, false, 'laço sem batida e velha');
  grava({ inicio: Date.now() }); assert.equal(lerTrava(arq).vivo, true, 'trava antiga, sem batida: regra de antes');
});

test('G4: trava criada com wx; trava viva de outro Estúdio não é tocada; trava morta é trocada', () => {
  const repo = repoNovo(); demanda(repo, 'a', {});
  const arq = join(repo, 'specs', 'a', '.lock');
  const alheia = JSON.stringify({ pid: process.pid, inicio: Date.now(), batida: Date.now(), laco: true, token: 'outro' });
  writeFileSync(arq, alheia);
  assert.equal(iniciarStage(repo, 'a').ok, false);
  assert.equal(readFileSync(arq, 'utf8'), alheia, 'conteúdo intacto');
  writeFileSync(arq, JSON.stringify({ pid: 2147483000, inicio: Date.now() - 100, batida: Date.now() - 100, laco: true }));
  const r = iniciarStage(repo, 'a');
  assert.equal(r.ok, true);
  assert.equal(JSON.parse(readFileSync(arq, 'utf8')).pid, r.pid);
});

test('G5: a trava do laço só vale para o stage; approve com o mesmo token é barrado', () => {
  const x = projetoHub({});
  const lock = join(x.repo, 'specs', 'todo', '.lock');
  writeFileSync(lock, JSON.stringify({ pid: process.pid, inicio: Date.now(), batida: Date.now(), laco: true, token: 'T1' }));
  const hub = fileURLToPath(new URL('../plugin/hub/agy-hub.mjs', import.meta.url));
  let saida = '';
  try { saida = execFileSync(process.execPath, [hub, 'approve', 'todo', '--rubrica', join(x.repo, 'rubrica.md')], { windowsHide: true, cwd: x.repo, env: { ...x.env, AGY_SDLC_LACO_TOKEN: 'T1' }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch (e) { saida = String(e.stdout); }
  assert.match(saida, /já existe um estágio rodando/);
  assert.doesNotMatch(saida, /"ok":true/);
});
