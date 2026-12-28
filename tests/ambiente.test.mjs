import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { tipoDaFalha, CASOS_FALHA, criterioDeAmbiente, sentinelaDoApp } from '../plugin/hub/lib/ambiente.mjs';
import { TEAM_PADRAO, criarPipeline, transicionar } from '../plugin/hub/lib/pipeline.mjs';
import { promptTester } from '../plugin/hub/lib/prompts.mjs';
import { git, projetoHub } from './projeto-hub.mjs';

test('CASOS_FALHA cobre causas representativas e tipoDaFalha classifica cada uma', () => {
  assert.ok(CASOS_FALHA.length >= 12);
  for (const { entrada, tipo } of CASOS_FALHA) assert.equal(tipoDaFalha(entrada), tipo, JSON.stringify(entrada));
  assert.equal(tipoDaFalha({ resultado: { status: 'bloqueado', bloqueio_tipo: 'spec' } }), 'agente');
  assert.equal(tipoDaFalha({ resultado: { status: 'bloqueado', bloqueio_tipo: 'ambiente' } }), 'ambiente');
});

test('G4: bloqueio de SPEC que cita 500, timeout, caiu ou cota continua agente; 5xx só em contexto HTTP', () => {
  for (const bloqueio of ['SPEC ambígua na linha 500', 'o timeout do critério A3 contradiz a SPEC', 'a cota diária citada na SPEC não fecha', 'o item caiu da lista, falta definição']) {
    for (const bloqueio_tipo of ['spec', 'acesso', undefined]) {
      assert.equal(tipoDaFalha({ motivo: bloqueio, resultado: { status: 'bloqueado', bloqueio, bloqueio_tipo } }), 'agente', `${bloqueio} / ${bloqueio_tipo}`);
    }
  }
  assert.equal(tipoDaFalha({ motivo: 'o arquivo tem 500 linhas' }), 'codigo');
  for (const m of ['HTTP 503 ao abrir', 'status 502', '502 Bad Gateway', 'health 500']) assert.equal(tipoDaFalha({ motivo: m }), 'ambiente', m);
});

test('transicionar agenda falha ambiental sem tentativa/gap e pass limpa infra', () => {
  const repo = mkdtempSync(join(tmpdir(), 'agy-pipeline-ambiente-'));
  let p = criarPipeline(repo, 'x', 'hotfix', 'main');
  p = transicionar(repo, p, TEAM_PADRAO, { resultado: 'erro', estagio: 'build', motivo: 'EADDRINUSE: porta ocupada' });
  assert.equal(p.estado, 'aguardando_infra');
  assert.equal(p.infra.tipo, 'ambiente');
  assert.equal(p.tentativa_build, 1);
  assert.equal(p.infra.tentativas, 0);
  assert.equal(TEAM_PADRAO.infra.sentinela_s, 10);
  p = transicionar(repo, { ...p, estagio: 'build', estagios: ['build'] }, TEAM_PADRAO, { resultado: 'pass' });
  assert.equal('infra' in p, false);
});

test('transicionar mantém bloqueio spec e estaciona o segundo bloqueio ambiental do agente', () => {
  const repo = mkdtempSync(join(tmpdir(), 'agy-pipeline-bloqueio-'));
  const base = { slug: 'x', estado: 'rodando', estagio: 'review', estagios: ['build', 'review'], tentativa_build: 1, historico: [] };
  const spec = transicionar(repo, { ...base, slug: 'spec' }, TEAM_PADRAO, {
    resultado: 'erro', motivo: 'reviewer bloqueado: SPEC ambígua',
    resultado_agente: { status: 'bloqueado', bloqueio_tipo: 'spec' },
  });
  assert.equal(spec.estado, 'bloqueado');
  const ambiente = transicionar(repo, { ...base, slug: 'ambiente' }, TEAM_PADRAO, {
    resultado: 'erro', motivo: 'tester bloqueado: app indisponível',
    resultado_agente: { status: 'bloqueado', bloqueio_tipo: 'ambiente' },
  });
  assert.equal(ambiente.estado, 'aguardando_infra');
  assert.equal(ambiente.infra.tipo, 'ambiente');
  assert.equal(ambiente.infra.estagio, 'review');
});

test('critério só é ambiental quando há queda registrada', () => {
  assert.equal(criterioDeAmbiente({ observado: '502 Bad Gateway' }, [{ ok: false }]), true);
  assert.equal(criterioDeAmbiente({ observado: 'timeout' }, []), false);
  assert.equal(criterioDeAmbiente({ observado: 'botão ausente' }, [{ ok: false }]), false);
});

test('sentinela registra queda e restauração usando relógio injetado', async () => {
  const arquivo = join(mkdtempSync(join(tmpdir(), 'agy-sentinela-')), 'app.jsonl');
  const chamadas = [];
  let atual = 0;
  const relogio = {
    now: () => atual,
    setInterval(fn) { chamadas.push(fn); return 1; },
    clearInterval() {},
  };
  const original = globalThis.fetch;
  let status = 200;
  globalThis.fetch = async () => ({ status });
  try {
    const s = sentinelaDoApp({ url: 'http://localhost', intervaloS: 1, arquivo, relogio });
    await chamadas[0]();
    atual = 1000; status = 502; await chamadas[0]();
    atual = 2000; status = 200; await chamadas[0]();
    assert.equal(s.quedas(), 1);
    await s.parar();
    const linhas = readFileSync(arquivo, 'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(linhas.length, 3);
    assert.equal(linhas[1].status, 502);
  } finally { globalThis.fetch = original; }
});

test('sentinela consulta app HTTP real e marca saúde 502 como queda', async () => {
  const server = createServer((_, res) => { res.writeHead(status); res.end('health'); });
  let status = 200;
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const arquivo = join(mkdtempSync(join(tmpdir(), 'agy-sentinela-http-')), 'app.jsonl');
  const s = sentinelaDoApp({ url: `http://127.0.0.1:${server.address().port}/`, arquivo });
  try {
    await s.sondar();
    status = 502;
    await s.sondar();
    assert.equal(s.quedas(), 1);
    assert.equal(criterioDeAmbiente({ observado: '502 Bad Gateway' }, s.quedas()), true);
    await s.parar();
    const linhas = readFileSync(arquivo, 'utf8').trim().split('\n').map(JSON.parse);
    assert.deepEqual(linhas.map((x) => x.status), [200, 502]);
  } finally { await new Promise((resolve) => server.close(resolve)); }
});

test('promptTester instrui usar saude do hub e reportar bloqueio de ambiente', () => {
  const p = promptTester({ slug: 'x', wt: '/w', spec: '/s', url: 'http://localhost', criterios: 'A1', tarefas: [], resultado: '/r', tmp: '/tmp' });
  assert.match(p, /node "[^"\n]+agy-hub\.mjs" saude x\./);
  const comRepo = promptTester({ slug: 'x', repo: '/a b/proj', wt: '/w', spec: '/s', url: 'http://localhost', criterios: 'A1', tarefas: [], resultado: '/r', tmp: '/tmp' });
  assert.match(comRepo, /saude x --repo "\/a b\/proj"/, 'a pasta do tester é o worktree: o projeto vai por extenso');
  assert.match(p, /reportar_bloqueio.*ambiente/);
});

// ---- e2e de ponta a ponta com agente falso e app falso (A2, A3, A4, A6)
const APP_FALSO = join(import.meta.dirname, 'app-falso.mjs').replaceAll(String.fromCharCode(92), '/');
function projetoE2e(cenario, porta, extra = {}) {
  const flag = join(mkdtempSync(join(tmpdir(), 'agy-app-flag-')), 'fora').replaceAll(String.fromCharCode(92), '/');
  const t = projetoHub({
    adw: 'feature',
    cenario: { entrega: 'canal', app_flag: flag, ...cenario },
    time: {
      verify: { cmd: 'node -e "console.log(\'verify-do-hub-ok\')"', timeout_s: 60 },
      run: { cmd: `node "${APP_FALSO}" {port} "${flag}"`, health: 'http://127.0.0.1:{port}/', port: porta, timeout_s: 20 },
      infra: { max_retomadas: 3, esperas_min: [2, 5, 15], sentinela_s: 0.2 },
      ...extra,
    },
  });
  t.hub('stage', 'todo'); // build
  t.hub('stage', 'todo'); // review
  return t;
}
const promptsDoTester = (t) => readFileSync(`${join(t.repo, 'fake-estado.json')}.prompts_tester`, 'utf8').trim().split('\n').map((l) => JSON.parse(l));

test('A2: app cai para 502 durante o tester e o critério vira ambiente, sem gap', { timeout: 180000 }, () => {
  const t = projetoE2e({ app_queda: 'permanente', e2e: ['reprovado'], observado_tester: '502 Bad Gateway ao abrir a página' }, 18771);
  const r = t.hub('stage', 'todo');
  assert.equal(r.estagio, 'e2e'); assert.equal(r.resultado, 'erro', JSON.stringify(r));
  assert.equal(r.estado, 'aguardando_infra');
  const p = t.p();
  assert.equal(p.infra.tipo, 'ambiente');
  assert.equal(p.tentativa_build, 1, 'não gasta tentativa de build');
  assert.equal(p.gaps_pendentes?.length || 0, 0, 'nenhum gap nasce');
  const quedas = readFileSync(t.run('e2e-1', 'app', 'app.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.ok(quedas.some((q) => q.ok === false && q.status === 502), JSON.stringify(quedas));
});

test('A3: app que cai e volta chama o tester de novo uma vez, com o aviso no prompt', { timeout: 180000 }, () => {
  const t = projetoE2e({ app_queda: 'volta' }, 18772);
  const r = t.hub('stage', 'todo');
  assert.equal(r.resultado, 'pass', JSON.stringify(r));
  assert.equal(r.tentativa_build, 1);
  const prompts = promptsDoTester(t);
  assert.equal(prompts.length, 2, 'tester chamado 2 vezes');
  assert.doesNotMatch(prompts[0], /O app caiu às/);
  assert.match(prompts[1], /O app caiu às \d\d:\d\d e voltou; refaça os critérios depois desse horário\./);
});

test('A4: tester bloqueado por ambiente roda o verify limpo e repete; a segunda vez aguarda infra', { timeout: 180000 }, () => {
  const t = projetoE2e({ bloqueio_ambiente_tester: true }, 18773);
  const r = t.hub('stage', 'todo');
  assert.equal(r.resultado, 'erro', JSON.stringify(r));
  assert.equal(r.estado, 'aguardando_infra');
  assert.equal(t.p().infra.tipo, 'ambiente');
  assert.equal(r.tentativa_build, 1);
  const prompts = promptsDoTester(t);
  assert.equal(prompts.length, 2, 'mesmo papel chamado de novo uma só vez');
  assert.doesNotMatch(prompts[0], /Verify rodado pelo hub/);
  assert.match(prompts[1], /## Verify rodado pelo hub/);
  assert.match(prompts[1], /verify-do-hub-ok/);
  assert.ok(!git(t.integ, 'worktree', 'list').includes('.verify-'), 'worktree de verify removido');
});

test('A6: bloqueio de spec no tester continua bloqueado', { timeout: 180000 }, () => {
  const t = projetoE2e({ bloqueio_spec_tester: true }, 18774);
  const r = t.hub('stage', 'todo');
  assert.equal(r.resultado, 'erro', JSON.stringify(r));
  assert.equal(r.estado, 'bloqueado');
  assert.equal(t.p().infra, undefined);
});

test('G2: sentinela recusa URL externa e registra queda sem requisição', async () => {
  const arq = join(mkdtempSync(join(tmpdir(), 'agy-sent-')), 'app.jsonl');
  const s = sentinelaDoApp({ url: 'http://example.com/', intervaloS: 60, arquivo: arq });
  await s.sondar(); await s.parar();
  assert.equal(s.quedas(), 1);
  assert.match(readFileSync(arq, 'utf8'), /recusado/);
});

test('G5: app que morreu sobe de novo uma vez e o aviso usa a hora da queda registrada', { timeout: 180000 }, () => {
  const t = projetoE2e({ app_queda: 'morre' }, 18775);
  const r = t.hub('stage', 'todo');
  assert.equal(r.resultado, 'pass', JSON.stringify(r));
  const prompts = promptsDoTester(t);
  assert.equal(prompts.length, 2);
  const registros = readFileSync(t.run('e2e-1', 'app', 'app.jsonl'), 'utf8').trim().split(String.fromCharCode(10)).map((l) => JSON.parse(l.trim()));
  const queda = registros.find((q) => q.ok === false);
  assert.ok(queda, JSON.stringify(registros));
  const hora = new Date(queda.t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  assert.ok(prompts[1].includes(`O app caiu às ${hora} e voltou`), `esperava ${hora}`);
});
