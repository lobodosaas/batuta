import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACORDADAS_MAX, deveAcordar, horaDeRetomar, lerAusente, lerTrava, retomarAusente } from '../plugin/hub/lib/ausente.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const HUB = join(AQUI, '..', 'plugin', 'hub', 'agy-hub.mjs');
const HOOKS = join(AQUI, '..', 'plugin', 'hooks');
const FAKE = join(AQUI, 'fake-agy.mjs');

/** Projeto git com a base escolhida, adotado, com uma demanda "todo" de dois devs e o agy falso. */
function projeto(base) {
  const repo = mkdtempSync(join(tmpdir(), 'agy-ausente-'));
  const g = (...a) => execFileSync('git', a, { windowsHide: true, cwd: repo, stdio: 'ignore' });
  g('init', '-q', '-b', 'main');
  writeFileSync(join(repo, '.gitignore'), '.agy-sdlc/wt/\n.agy-sdlc/ausente.json\n.agy-sdlc/eventos.jsonl\nspecs/*/runs/\nspecs/*/.lock\ncenario.json\nfake-estado.json\nrubrica.md\n');
  g('add', '.'); g('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init');
  if (base !== 'main') g('branch', base);
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({
    pr_base: base,
    verify: { cmd: 'node -e "process.exit(0)"', timeout_s: 60 },
    run: { cmd: 'node -e "require(\'http\').createServer((q,s)=>s.end(\'ok\')).listen({port})"', health: 'http://127.0.0.1:{port}/', port: 18767, timeout_s: 20 },
  }));
  mkdirSync(join(repo, 'specs', 'todo', 'tarefas'), { recursive: true });
  writeFileSync(join(repo, 'specs', 'todo', 'SPEC.md'), '# SPEC\n');
  writeFileSync(join(repo, 'specs', 'todo', 'tarefas', 'dev-1.md'), '# dev-1\n');
  writeFileSync(join(repo, 'specs', 'todo', 'tarefas', 'dev-2.md'), '# dev-2\n');
  writeFileSync(join(repo, 'cenario.json'), '{}');
  const env = { ...process.env, AGY_SDLC_AGY_BIN: `${process.execPath}|${FAKE}`, FAKE_AGY_CENARIO: join(repo, 'cenario.json'), FAKE_AGY_ESTADO: join(repo, 'fake-estado.json'), AGY_SDLC_ESTUDIO_AUTO: '0' };
  const hub = (...a) => {
    try { return JSON.parse(execFileSync(process.execPath, [HUB, ...a], { windowsHide: true, cwd: repo, env, encoding: 'utf8' }).trim().split('\n').pop()); } catch (e) { return JSON.parse(String(e.stdout).trim().split('\n').pop()); }
  };
  return { repo, hub };
}

function concluir({ hub, repo }) {
  hub('init', 'todo');
  for (let k = 0; k < 8; k++) { const r = hub('stage', 'todo'); if (r.estado !== 'rodando') break; }
  writeFileSync(join(repo, 'rubrica.md'), '# ok\n');
  const a = hub('approve', 'todo', '--rubrica', join(repo, 'rubrica.md'));
  assert.equal(a.estado, 'concluido', JSON.stringify(a));
}

const hook = (nome, entrada, env = {}) => execFileSync(process.execPath, [join(HOOKS, nome)], { windowsHide: true, input: JSON.stringify(entrada), encoding: 'utf8', env: { ...process.env, AGY_SDLC_ESTUDIO_AUTO: '0', AGY_SDLC_DENTRO_ESTUDIO: '1', ...env } });

test('entregar: sem autorização não faz merge; com o modo ausente faz merge local na base, sem tocar a main, e não repete', { timeout: 120000 }, () => {
  const p = projeto('dev');
  concluir(p);
  const sem = p.hub('entregar', 'todo');
  assert.equal(sem.ok, false);
  assert.ok(sem.falhas.some((f) => /autoriza/.test(f)), JSON.stringify(sem));

  assert.equal(p.hub('ausente').ok, true);
  const r = p.hub('entregar', 'todo');
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.entrega.via, 'local');
  assert.equal(r.entrega.base, 'dev');
  const naDev = execFileSync('git', ['ls-tree', '-r', '--name-only', 'dev'], { windowsHide: true, cwd: p.repo, encoding: 'utf8' });
  assert.match(naDev, /arquivo-dev-1\.txt/);
  assert.match(naDev, /arquivo-dev-2\.txt/);
  const naMain = execFileSync('git', ['ls-tree', '-r', '--name-only', 'main'], { windowsHide: true, cwd: p.repo, encoding: 'utf8' });
  assert.doesNotMatch(naMain, /arquivo-dev-1/, 'main não foi tocada');

  const de_novo = p.hub('entregar', 'todo');
  assert.equal(de_novo.ok, false);
  assert.ok(de_novo.falhas.some((f) => /já entregue/.test(f)));

  const volta = p.hub('presente');
  assert.equal(volta.ok, true);
  assert.ok(volta.eventos.some((e) => e.tipo === 'entregue'), 'o resumo da volta mostra a entrega');
});

test('entregar: com o modo ausente, nunca faz merge em main/master', { timeout: 120000 }, () => {
  const p = projeto('main');
  concluir(p);
  p.hub('ausente');
  const r = p.hub('entregar', 'todo');
  assert.equal(r.ok, false);
  assert.ok(r.falhas.some((f) => /main\/master/.test(f)), JSON.stringify(r));
});

test('hook Stop: com pendência e modo ausente, bloqueia a parada com a próxima ação; para de insistir sem progresso', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-stop-'));
  mkdirSync(join(dir, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(dir, '.agy-sdlc', 'team.json'), '{}');
  mkdirSync(join(dir, 'specs', 'x'), { recursive: true });
  writeFileSync(join(dir, 'specs', 'x', 'pipeline.json'), JSON.stringify({ estado: 'rodando', estagio: 'review', tentativa_build: 1 }));
  const parar = (env) => hook('continuar-ausente.mjs', { cwd: dir, stop_hook_active: false }, env);

  // Sem modo ausente vale a autonomia do plano (padrão): a demanda iniciada segue sem pedir licença.
  assert.match(JSON.parse(parar()).reason, /autonomia do plano/);
  writeFileSync(join(dir, '.agy-sdlc', 'autonomia.json'), '{}');
  writeFileSync(join(dir, '.agy-sdlc', 'team.json'), JSON.stringify({ autonomia: 'manual' }));
  assert.equal(parar(), '', 'autonomia manual e sem modo ausente: deixa parar');
  writeFileSync(join(dir, '.agy-sdlc', 'ausente.json'), JSON.stringify({ desde: '2026-11-19T00:00:00Z', merge: true, limite_voltas: 3, voltas: 0, assinatura: '', parado: null }));
  assert.equal(parar({ AGY_SDLC_DENTRO_ESTUDIO: '' }), '', 'fora do card Orquestrador: não age');

  const s = JSON.parse(parar());
  assert.equal(s.decision, 'block');
  assert.match(s.reason, /stage x/);
  assert.match(s.reason, /docs\/decisions\.md/);

  // Sem progresso (mesma assinatura) até o limite: desiste e libera a parada.
  parar(); parar();
  const fim = JSON.parse(parar());
  assert.equal(fim.decision, undefined);
  assert.match(fim.systemMessage, /sem progresso/);
  assert.ok(JSON.parse(readFileSync(join(dir, '.agy-sdlc', 'ausente.json'), 'utf8')).parado, 'grava o motivo da parada');
  assert.equal(parar(), '', 'depois de parado, não insiste mais');
});

// Medido na demanda d2 do projeto de teste: o gancho impedia o fim do turno e mandava "não aja", várias vezes seguidas.
test('hook Stop: só resta esperar o hub repetir: pede o despertador uma vez e deixa parar, sem dar por desistido', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-stop-espera-'));
  mkdirSync(join(dir, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(dir, '.agy-sdlc', 'team.json'), '{}');
  const pipeline = (slug, p) => { mkdirSync(join(dir, 'specs', slug), { recursive: true }); writeFileSync(join(dir, 'specs', slug, 'pipeline.json'), JSON.stringify({ tentativa_build: 1, ...p })); };
  const parar = () => hook('continuar-ausente.mjs', { cwd: dir, stop_hook_active: false });
  pipeline('x', { estado: 'aguardando_infra', estagio: 'reproduzir', infra: { proxima: new Date(Date.now() + 4.5 * 60000).toISOString() } });
  const s = JSON.parse(parar());
  assert.equal(s.decision, 'block');
  assert.match(s.reason, /despertar --em \+7m/);
  assert.match(s.reason, /encerre o turno/);
  assert.equal(parar(), '', 'na segunda parada, deixa encerrar');
  assert.equal(JSON.parse(readFileSync(join(dir, '.agy-sdlc', 'autonomia.json'), 'utf8')).parado ?? null, null, 'não é desistência');
  // Com outra demanda que dá para tocar, continua cobrando.
  pipeline('y', { estado: 'rodando', estagio: 'review' });
  assert.match(JSON.parse(parar()).reason, /stage y/);
  assert.match(JSON.parse(parar()).reason, /stage y/);
});

test('hook Stop: demanda concluída sem entrega pede "entregar"; estágio rodando em segundo plano deixa parar', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-stop2-'));
  mkdirSync(join(dir, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(dir, '.agy-sdlc', 'team.json'), '{}');
  mkdirSync(join(dir, 'specs', 'x'), { recursive: true });
  writeFileSync(join(dir, '.agy-sdlc', 'ausente.json'), JSON.stringify({ desde: '2026-11-19T00:00:00Z', merge: true, limite_voltas: 8, voltas: 0, assinatura: '', parado: null }));
  writeFileSync(join(dir, 'specs', 'x', 'pipeline.json'), JSON.stringify({ estado: 'concluido', estagio: 'fim', tentativa_build: 1 }));
  assert.match(JSON.parse(hook('continuar-ausente.mjs', { cwd: dir })).reason, /entregar x/);

  writeFileSync(join(dir, 'specs', 'x', 'pipeline.json'), JSON.stringify({ estado: 'rodando', estagio: 'build', tentativa_build: 1 }));
  writeFileSync(join(dir, 'specs', 'x', '.lock'), JSON.stringify({ pid: process.pid, inicio: Date.now() }));
  assert.equal(hook('continuar-ausente.mjs', { cwd: dir }), '', 'o estágio em segundo plano acorda o orquestrador ao terminar');
});

test('hook AskUserQuestion: com o modo ausente, a pergunta é negada com a instrução de decidir sozinho', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-perg-'));
  mkdirSync(join(dir, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(dir, '.agy-sdlc', 'team.json'), '{}');
  const perguntar = () => hook('pergunta-ausente.mjs', { cwd: dir, tool_name: 'AskUserQuestion' });
  assert.match(JSON.parse(perguntar()).hookSpecificOutput.permissionDecisionReason, /texto da resposta/, 'dono presente: pergunta vai no texto, não por AskUserQuestion');
  writeFileSync(join(dir, '.agy-sdlc', 'ausente.json'), JSON.stringify({ desde: '2026-11-19T00:00:00Z', merge: true, parado: null }));
  const s = JSON.parse(perguntar());
  assert.equal(s.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(s.hookSpecificOutput.permissionDecisionReason, /decisions\.md/);
});

test('trava: de antes do boot (ou formato antigo) não bloqueia; atual com processo vivo bloqueia', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-trava-'));
  const arq = join(dir, '.lock');
  writeFileSync(arq, JSON.stringify({ pid: process.pid, inicio: Date.now() }));
  assert.equal(lerTrava(arq).vivo, true);
  writeFileSync(arq, JSON.stringify({ pid: process.pid, inicio: 0 }));
  assert.equal(lerTrava(arq).vivo, false, 'pid reaproveitado depois de religar o PC');
  writeFileSync(arq, String(process.pid));
  assert.equal(lerTrava(arq).vivo, false, 'formato antigo (só o pid) é tratado como de antes do boot');
  writeFileSync(arq, JSON.stringify({ pid: 999999, inicio: Date.now() }));
  assert.equal(lerTrava(arq).vivo, false, 'processo morto');
});

test('hook Stop: intent aprovado sem pipeline vira pendência (escrever/aprovar SPEC, depois iniciar); intent em rascunho não', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-stop3-'));
  mkdirSync(join(dir, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(dir, '.agy-sdlc', 'team.json'), '{}');
  mkdirSync(join(dir, 'intent'), { recursive: true });
  writeFileSync(join(dir, 'intent', 'TEMPLATE.md'), '# Intent\n\nStatus: approved\n');
  writeFileSync(join(dir, 'intent', 'rascunho.md'), '# Intent\n\nStatus: draft\n');
  writeFileSync(join(dir, 'intent', 'd3.md'), '# Intent\n\nStatus: approved (2026-11-21, dono)\n');
  writeFileSync(join(dir, '.agy-sdlc', 'ausente.json'), JSON.stringify({ desde: '2026-11-19T00:00:00Z', merge: true, limite_voltas: 8, voltas: 0, assinatura: '', parado: null }));
  const parar = () => hook('continuar-ausente.mjs', { cwd: dir });

  let r = JSON.parse(parar()).reason;
  assert.match(r, /d3: intent aprovado, sem SPEC/);
  assert.doesNotMatch(r, /rascunho|TEMPLATE/);

  mkdirSync(join(dir, 'specs', 'd3'), { recursive: true });
  writeFileSync(join(dir, 'specs', 'd3', 'SPEC.md'), '# SPEC\nStatus: draft\n');
  r = JSON.parse(parar()).reason;
  assert.match(r, /d3: SPEC em rascunho/);
  assert.match(r, /procedimento plan de d3.*aprove você mesmo \(data-status=\\?"approved\\?"/, 'a SPEC sai do plano: aprovar é no plano');

  writeFileSync(join(dir, 'specs', 'd3', 'SPEC.md'), '# SPEC\nStatus: approved (modo ausente, orquestrador)\n');
  assert.match(JSON.parse(parar()).reason, /init d3/);

  // Outra demanda em andamento: não inicia a d3 (uma por vez); o estágio em segundo plano acorda o orquestrador.
  mkdirSync(join(dir, 'specs', 'x'), { recursive: true });
  writeFileSync(join(dir, 'specs', 'x', 'pipeline.json'), JSON.stringify({ estado: 'rodando', estagio: 'build', tentativa_build: 1 }));
  writeFileSync(join(dir, 'specs', 'x', '.lock'), JSON.stringify({ pid: process.pid, inicio: Date.now() }));
  assert.equal(parar(), '');

  // Já iniciada: sai da lista de intents.
  writeFileSync(join(dir, 'specs', 'd3', 'pipeline.json'), JSON.stringify({ estado: 'concluido', estagio: 'fim', tentativa_build: 1, entrega: { ok: true } }));
  writeFileSync(join(dir, 'specs', 'x', 'pipeline.json'), JSON.stringify({ estado: 'concluido', estagio: 'fim', tentativa_build: 1, entrega: { ok: true } }));
  assert.equal(parar(), '');
});

test('autonomia do plano (dono presente): SPEC aprovada segue sem perguntar e entrega na base; rascunho e main ficam com o dono', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-plano-'));
  execFileSync('git', ['init', '-q'], { windowsHide: true, cwd: dir });
  mkdirSync(join(dir, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(dir, '.agy-sdlc', 'team.json'), '{}');
  mkdirSync(join(dir, 'intent'), { recursive: true });
  writeFileSync(join(dir, 'intent', 'd5.md'), '# Intent\n\nStatus: approved (dono)\n');
  writeFileSync(join(dir, 'intent', 'd6.md'), '# Intent\n\nStatus: approved (dono)\n');
  mkdirSync(join(dir, 'specs', 'd5'), { recursive: true });
  writeFileSync(join(dir, 'specs', 'd5', 'SPEC.md'), '# SPEC\nStatus: approved (dono)\n');
  mkdirSync(join(dir, 'specs', 'd6'), { recursive: true });
  writeFileSync(join(dir, 'specs', 'd6', 'SPEC.md'), '# SPEC\nStatus: draft\n');
  const parar = () => hook('continuar-ausente.mjs', { cwd: dir });

  const r = JSON.parse(parar()).reason;
  assert.match(r, /autonomia do plano/);
  assert.match(r, /init d5/);
  assert.doesNotMatch(r, /\bd6\b/, 'SPEC em rascunho: com o dono presente, o gate é dele');

  // Concluída numa base de integração: entrega sem perguntar. Na main: não (fica para o dono).
  writeFileSync(join(dir, 'specs', 'd5', 'pipeline.json'), JSON.stringify({ estado: 'concluido', estagio: 'fim', tentativa_build: 1, base: 'integ/x' }));
  assert.match(JSON.parse(parar()).reason, /entregar d5/);
  writeFileSync(join(dir, 'specs', 'd5', 'pipeline.json'), JSON.stringify({ estado: 'concluido', estagio: 'fim', tentativa_build: 1, base: 'main' }));
  assert.equal(parar(), '');

  // Escalou ao dono: o hook deixa parar até o progresso mudar.
  writeFileSync(join(dir, 'specs', 'd5', 'pipeline.json'), JSON.stringify({ estado: 'bloqueado', estagio: 'build', tentativa_build: 2, base: 'integ/x' }));
  execFileSync(process.execPath, [HUB, 'autonomia', '--parar', '--motivo', 'falta credencial'], { windowsHide: true, cwd: dir, encoding: 'utf8' });
  assert.equal(parar(), '');
  writeFileSync(join(dir, 'specs', 'd5', 'pipeline.json'), JSON.stringify({ estado: 'rodando', estagio: 'build', tentativa_build: 3, base: 'integ/x' }));
  assert.match(JSON.parse(parar()).reason, /stage d5/, 'progresso mudou: volta a valer');
});

test('entregar (gates): SPEC aprovada autoriza a base de integração, nunca a main', async () => {
  const { gates } = await import('../plugin/hub/lib/entrega.mjs');
  const p = { estado: 'concluido', estagios: ['build', 'review'], historico: [{ estagio: 'build', resultado: 'pass' }, { estagio: 'review', resultado: 'pass' }] };
  assert.deepEqual(gates(p, { base: 'integ/x', plano: true }), []);
  assert.match(gates(p, { base: 'integ/x', plano: false }).join(), /sem autorização/);
  assert.match(gates(p, { base: 'main', plano: true }).join(), /não vai para main\/master sem o dono liberar/);
});

test('hook Stop: demanda esgotada é pendência (diagnosticar e retomar ou escalar) e segura o início da próxima', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-esgot-'));
  mkdirSync(join(dir, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(dir, '.agy-sdlc', 'team.json'), '{}');
  mkdirSync(join(dir, 'intent'), { recursive: true });
  writeFileSync(join(dir, 'intent', 'b.md'), '# Intent\nStatus: approved\n');
  mkdirSync(join(dir, 'specs', 'b'), { recursive: true });
  writeFileSync(join(dir, 'specs', 'b', 'SPEC.md'), '# SPEC\nStatus: approved\n');
  mkdirSync(join(dir, 'specs', 'a'), { recursive: true });
  writeFileSync(join(dir, 'specs', 'a', 'pipeline.json'), JSON.stringify({ estado: 'esgotado', estagio: 'build', tentativa_build: 3, base: 'dev', motivo: 'verify falhou' }));
  const r = JSON.parse(hook('continuar-ausente.mjs', { cwd: dir })).reason;
  assert.match(r, /a: esgotada/);
  assert.match(r, /retomar a --mais-tentativas 2/);
  assert.doesNotMatch(r, /init b/, 'não inicia outra enquanto a esgotada não se resolve');
});

test('verify: o resumo guarda as linhas de falha do meio da saída e a saída inteira no log', async () => {
  const { resumirSaida } = await import('../plugin/hub/lib/stages.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'agy-verify-'));
  const linhas = ['---- login::senha_errada stdout ----', "thread 'login::senha_errada' panicked at tests/login.rs:42", ...Array.from({ length: 60 }, (_, i) => `     Running tests/t${i}.rs`), 'error: test failed, to rerun pass `-p wablast-painel --test login`'];
  const log = join(dir, 'verify.log');
  const s = resumirSaida(linhas.join('\n'), log);
  assert.match(s, /panicked at tests\/login\.rs:42/);
  assert.match(s, /---- login::senha_errada stdout ----/);
  assert.match(s, /--test login/);
  assert.equal(readFileSync(log, 'utf8').split('\n').length, linhas.length);
});

test('ausente parado: acorda na hora marcada, quando o projeto anda ou a cada 30 min com pendência; sem pendência, nunca', () => {
  const agora = new Date('2026-11-25T20:00:00');
  assert.equal(horaDeRetomar('+90m', agora), new Date('2026-11-25T21:30:00').toISOString());
  assert.equal(horaDeRetomar('+2h', agora), new Date('2026-11-25T22:00:00').toISOString());
  assert.equal(horaDeRetomar('21:15', agora), new Date('2026-11-25T21:15:00').toISOString());
  assert.equal(horaDeRetomar('19:00', agora), new Date('2026-11-26T19:00:00').toISOString(), 'hora que já passou: amanhã');
  assert.equal(horaDeRetomar('2026-11-26T08:00:00Z'), '2026-11-26T08:00:00.000Z');
  for (const ruim of ['', 'amanhã', '25:00', '+x']) assert.equal(horaDeRetomar(ruim, agora), null, ruim);

  const dir = mkdtempSync(join(tmpdir(), 'agy-acorda-'));
  mkdirSync(join(dir, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(dir, '.agy-sdlc', 'team.json'), '{}');
  execFileSync('git', ['init', '-q'], { windowsHide: true, cwd: dir });
  mkdirSync(join(dir, 'specs', 'x'), { recursive: true });
  const pipe = (estado) => writeFileSync(join(dir, 'specs', 'x', 'pipeline.json'), JSON.stringify({ estado, estagio: 'build', tentativa_build: 1, motivo: 'cota' }));
  pipe('bloqueado');
  const hub = (...a) => JSON.parse(execFileSync(process.execPath, [HUB, ...a], { windowsHide: true, cwd: dir, encoding: 'utf8' }).trim().split('\n').pop());
  hub('ausente');
  assert.throws(() => execFileSync(process.execPath, [HUB, 'ausente', '--parar', '--motivo', 'x', '--retomar-em', 'logo'], { windowsHide: true, cwd: dir, stdio: 'pipe' }));
  hub('ausente', '--parar', '--motivo', 'cota do agy', '--retomar-em', '+60m');
  const a = lerAusente(dir);
  assert.ok(a.parado.retomar_em && a.parado.assinatura, 'grava a hora e a assinatura');
  const t0 = Date.parse(a.parado.quando);
  assert.equal(deveAcordar(dir, a, t0 + 59 * 60000), null, 'antes da hora: fica parado');
  assert.match(deveAcordar(dir, a, t0 + 61 * 60000).motivo, /hora marcada/);

  // Projeto andou (o dono resolveu algo): acorda já.
  pipe('rodando');
  assert.equal(deveAcordar(dir, a, t0 + 1000).progresso, true);
  retomarAusente(dir, a, { progresso: true });
  assert.equal(lerAusente(dir).parado, null);

  // Sem hora marcada: nova tentativa a cada 30 min, no máximo ACORDADAS_MAX seguidas sem progresso.
  hub('ausente', '--parar', '--motivo', 'infra');
  let b = lerAusente(dir);
  const t1 = Date.parse(b.parado.quando);
  assert.equal(deveAcordar(dir, b, t1 + 29 * 60000), null);
  assert.ok(deveAcordar(dir, b, t1 + 31 * 60000));
  b.acordadas = ACORDADAS_MAX;
  assert.equal(deveAcordar(dir, b, t1 + 31 * 60000), null, 'teto de tentativas');

  // Sem pendência (tudo entregue, ou esperando o dono aprovar um intent): nunca acorda.
  pipe('concluido');
  b = { ...lerAusente(dir), merge: false, acordadas: 0 };
  assert.equal(deveAcordar(dir, b, t1 + 10 * 3600000), null);
});
