// Fundação e plano: produto, arquiteto e qualidade abrem no terminal do card do papel. Antes rodavam sempre por ACP e o card
// dizia "parado" (visto na fundação do projeto de teste).
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cardsDoTime, terminalDoPapel, trabalhandoNaFundacao } from '../plugin/estudio/time.mjs';
import { executorDe } from '../plugin/hub/lib/stages.mjs';
import { iniciarFundacao, rodarEstagio } from '../plugin/hub/lib/fundacao.mjs';
import { rodarStoriesProduto } from '../plugin/hub/lib/plano-papeis.mjs';

const projeto = () => { const d = mkdtempSync(join(tmpdir(), 'agy-papel-')); mkdirSync(join(d, '.agy-sdlc'), { recursive: true }); writeFileSync(join(d, '.agy-sdlc', 'team.json'), '{}'); return d; };

test('terminal do papel: o vivo vence; encerrado há pouco ainda aparece; de outro papel ou da demanda não', () => {
  const agora = Date.parse('2026-12-27T12:00:00Z');
  const r = (id, vivo, inicio, fim = null) => ({ id, vivo, inicio, fim });
  const l = [
    r('fundacao.001-debate-r1-arquiteto', false, '2026-12-27T11:40:00Z', '2026-12-27T11:50:00Z'),
    r('fundacao.004-debate-r2-arquiteto', true, '2026-12-27T11:55:00Z'),
    r('fundacao.005-debate-r2-qualidade', false, '2026-12-27T09:00:00Z', '2026-12-27T09:10:00Z'),
    r('loja.stories-1.produto', true, '2026-12-27T11:58:00Z'),
    r('loja.build-1.dev-1', true, '2026-12-27T11:58:00Z'),
  ];
  assert.equal(terminalDoPapel(l, 'arquiteto', agora).id, 'fundacao.004-debate-r2-arquiteto');
  assert.equal(terminalDoPapel(l.slice(0, 1), 'arquiteto', agora).id, 'fundacao.001-debate-r1-arquiteto');
  assert.equal(terminalDoPapel(l, 'produto', agora).id, 'loja.stories-1.produto');
  assert.equal(terminalDoPapel(l, 'qualidade', agora), null, 'terminou faz tempo: volta a identidade do papel');
  assert.equal(terminalDoPapel(l, 'dev', agora), null, 'o dev tem card de run');
});

test('card do papel: trabalhando enquanto a sessão da fundação está aberta, com ou sem terminal', () => {
  const d = projeto();
  const run = join(d, '.agy-sdlc', 'fundacao', 'runs', '007-debate-r1-qualidade');
  mkdirSync(run, { recursive: true });
  const f = (x) => writeFileSync(join(d, '.agy-sdlc', 'fundacao.json'), JSON.stringify(x));
  const s = (x) => writeFileSync(join(run, 'sessao.json'), JSON.stringify(x));
  f({ em_execucao: { pid: process.pid, inicio: '2026-12-27T12:00:00Z' } });
  s({ inicio: '2026-12-27T12:00:01Z', fim: null });
  assert.deepEqual(trabalhandoNaFundacao(d), ['qualidade']);
  const por = Object.fromEntries(cardsDoTime(d, {}, [], { cache: false }).map((n) => [n.papel, n]));
  assert.equal(por.qualidade.status, 'trabalhando');
  assert.equal(por.produto.status, 'parado');
  s({ inicio: '2026-12-27T12:00:01Z', fim: '2026-12-27T12:01:00Z' });
  assert.deepEqual(trabalhandoNaFundacao(d), []);
  s({ inicio: '2026-12-27T11:00:00Z', fim: null });
  assert.deepEqual(trabalhandoNaFundacao(d), [], 'sessão de uma execução anterior que caiu');
  f({}); assert.deepEqual(trabalhandoNaFundacao(d), []);
});

test('executor: Claude Code e Codex no terminal; agy com a política exigida e OpenCode no ACP', () => {
  const o = { exigePolitica: true };
  assert.deepEqual(['claude', 'codex', 'agy'].map((m) => executorDe({}, m, true, o)), ['tui', 'tui', 'acp']);
  assert.equal(executorDe({}, 'codex', false, o), 'acp', 'sem o Estúdio segue como era');
  for (const arq of ['fundacao.mjs', 'plano-papeis.mjs']) {
    const f = readFileSync(join(import.meta.dirname, '..', 'plugin', 'hub', 'lib', arq), 'utf8');
    assert.match(f, /executarNoMotor\(repo, team, \{ \.\.\.o, exigePolitica: true \}\)/, arq);
  }
});

test('fundação e plano dizem ao executor o id do terminal que o card procura', async () => {
  const d = projeto();
  const vistos = [];
  const executar = async (o, ctx) => { vistos.push([o.papel, o.ptyId, ctx.repo === d]); return { ok: false, erro: 'teste' }; };
  iniciarFundacao(d, { descricao: 'Um gerenciador de tarefas para equipes pequenas: criar, atribuir e concluir tarefas.' });
  await rodarEstagio(d, {}, { executar });
  await rodarStoriesProduto(d, {}, 'loja', { executar });
  assert.ok(vistos.length >= 4);
  for (const [papel, id, comRepo] of vistos) {
    assert.ok(comRepo);
    assert.equal(terminalDoPapel([{ id, vivo: true, inicio: '' }], papel)?.id, id, `${papel}: ${id}`);
  }
});

test('Estúdio no ar: a fundação pede o terminal do Codex ao Estúdio', { timeout: 60000 }, async () => {
  const d = projeto();
  const pedidos = [];
  const srv = createServer((req, res) => {
    let b = ''; req.on('data', (x) => { b += x; }); req.on('end', () => {
      if (req.url === '/api/pty' && req.method === 'POST') pedidos.push(JSON.parse(b));
      res.writeHead(req.url === '/' ? 200 : 400, { 'content-type': 'application/json' }); res.end('{"erro":"teste"}');
    });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  try {
    writeFileSync(join(d, '.agy-sdlc', 'estudio-servidor.json'), JSON.stringify({ url: `http://127.0.0.1:${srv.address().port}/?t=x`, pid: process.pid }));
    iniciarFundacao(d, { descricao: 'Um gerenciador de tarefas para equipes pequenas: criar, atribuir e concluir tarefas.' });
    await rodarEstagio(d, { motores: { padrao: 'codex' } });
    assert.ok(pedidos.length >= 3, `pedidos: ${pedidos.length}`);
    assert.ok(pedidos.every((p) => p.motor === 'codex' && /^fundacao\.\d+-/.test(p.id)));
  } finally { srv.close(); }
});
