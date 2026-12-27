// E6 / W4c (LB6): erro de configuração do orquestrador não gasta tentativa de build do dev. Volta ao orquestrador como gap de
// config (evento falha_de_config) e, depois do teto, vira pendência do dono.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { comandoQueNaoRoda } from '../plugin/hub/lib/falha-config.mjs';
import { barraDoAceite, provarVerde } from '../plugin/hub/lib/aceite.mjs';
import { suiteDeAceite } from '../plugin/hub/lib/tdd-build.mjs';
import { lerTeam, transicionar } from '../plugin/hub/lib/pipeline.mjs';
import { pendencias } from '../plugin/hub/lib/ausente.mjs';
import { retomarDemanda } from '../plugin/hub/lib/retomar.mjs';
import { itensDoProjeto } from '../plugin/hub/lib/caixa.mjs';
import { listarAlertas } from '../plugin/hub/lib/alertas.mjs';
import { lerJsonl } from '../plugin/hub/lib/util.mjs';
import { git, projetoHub } from './projeto-hub.mjs';

const CMD_RUIM = 'comando-que-nao-existe-w4c-xyz {arquivos}';

test('comandoQueNaoRoda: comando ausente é config; teste que falha, mesmo com "Cannot find module", é do dev', () => {
  assert.match(comandoQueNaoRoda(127, ''), /127/);
  assert.match(comandoQueNaoRoda(1, 'sh: 1: jest: not found\n'), /não rodou/);
  assert.match(comandoQueNaoRoda(1, "'pytest' não é reconhecido como um comando interno ou externo"), /não rodou/);
  assert.match(comandoQueNaoRoda(1, 'npm error Missing script: "test:aceite"\n'), /não rodou/);
  assert.match(comandoQueNaoRoda(1, 'No test files found, exiting with code 1\n'), /não rodou/);
  assert.equal(comandoQueNaoRoda(1, "not ok 1 - soma\n  Error: Cannot find module './soma.mjs'\n"), null);
  assert.equal(comandoQueNaoRoda(1, '# fail 2\nnot ok 3 - x\n'), null);
  assert.equal(comandoQueNaoRoda(0, ''), null);
});

test('comandoQueNaoRoda: caminho de teste que o node não acha é configuração, não falha do dev', () => {
  assert.match(comandoQueNaoRoda(1, "Could not find '{arquivos}'\n"), /o comando não rodou: Could not find '\{arquivos\}'/);
  assert.match(comandoQueNaoRoda(1, "Could not find 'tests/aceite/sumiu.test.mjs'\n"), /Could not find/);
  // Dentro da saída de um teste (recuado, ou no meio de uma linha) a frase não conta: aí a falha é do código.
  assert.equal(comandoQueNaoRoda(1, "not ok 1 - carrega\n  ---\n  error: \"Could not find 'config.json'\"\n  ...\n# fail 1\n"), null);
  assert.equal(comandoQueNaoRoda(1, "# Error: Could not find 'x'\n# fail 1\n"), null);
});

test('suiteDeAceite: caminho fixo do qualidade.cmd que não existe não gasta tentativa do dev', async () => {
  const eventos = [];
  const r = await suiteDeAceite({ wt: tmpdir(), base: 'HEAD', tocados: [], team: { qualidade: { cmd: 'node --test tests/aceite/sumiu.test.mjs' }, verify: {} }, log: join(tmpdir(), 'agy-w4c-aceite3.log'), rodar: async () => ({ status: 'fail', codigo: 1, saida: "Could not find 'tests/aceite/sumiu.test.mjs'\n", log: 'l' }), evento: (e) => eventos.push(e) });
  assert.equal(r.falha_config, true);
  assert.equal(r.gaps[0].dono, 'orquestrador');
  assert.equal(eventos.at(-1).estado, 'config');
});

test('provarVerde: comando que não existe vira config; teste que falha continua sendo falha de código', () => {
  const wt = mkdtempSync(join(tmpdir(), 'agy-w4c-'));
  const ruim = provarVerde({ wt, arquivos: ['tests/aceite/a.test.mjs'], q: { pasta: 'tests/aceite', cmd: CMD_RUIM, timeout_s: 30 } });
  assert.equal(ruim.ok, false);
  assert.equal(ruim.config, true, JSON.stringify(ruim));
  const codigo = provarVerde({ wt, arquivos: ['x'], q: { pasta: 'tests/aceite', cmd: 'node -e "console.log(\'not ok 1 - falha\');process.exit(1)"', timeout_s: 30 } });
  assert.equal(codigo.ok, false);
  assert.equal(codigo.config, undefined, 'falha de teste não é config');
});

test('barraDoAceite: aceite que não roda devolve falha_config ao orquestrador; teste vermelho continua gap do dev', () => {
  const integ = mkdtempSync(join(tmpdir(), 'agy-w4c-int-'));
  mkdirSync(join(integ, 'tests', 'aceite'), { recursive: true });
  writeFileSync(join(integ, 'tests', 'aceite', 'a.test.mjs'), 'x');
  const p = { slug: 's', aceite: { arquivos: ['tests/aceite/a.test.mjs'], testes: ['tests/aceite/a.test.mjs'], pasta: 'tests/aceite', comando: 'x', shas: {} } };
  const c = { integracao: integ };
  const base = (cmd) => barraDoAceite(integ, p, { qualidade: { pasta: 'tests/aceite', cmd, timeout_s: 30 } }, c, 'r1', 'ini', []);
  const cfg = base(CMD_RUIM);
  assert.equal(cfg.falha_config, true, JSON.stringify(cfg));
  assert.equal(cfg.resultado, 'fail');
  assert.equal(cfg.gaps[0].dono, 'orquestrador');
  assert.equal(cfg.gaps[0].origem, 'config');
  assert.match(cfg.gaps[0].descricao, /qualidade\.cmd/);
  const codigo = base('node -e "process.exit(1)"');
  assert.equal(codigo.falha_config, undefined);
  assert.equal(codigo.gaps[0].dono, '*', 'falha de teste segue para o dev');
});

test('suiteDeAceite (suíte central do build): comando inexistente é config, não regressão do dev', async () => {
  const eventos = [];
  const r = await suiteDeAceite({ wt: tmpdir(), base: 'HEAD', tocados: [], team: { qualidade: { cmd: 'jest-que-nao-existe' }, verify: {} }, log: join(tmpdir(), 'agy-w4c-aceite.log'), rodar: async () => ({ status: 'fail', saida: 'sh: 1: jest-que-nao-existe: not found\n', log: 'l' }), evento: (e) => eventos.push(e) });
  assert.equal(r.falha_config, true, JSON.stringify(r));
  assert.equal(r.gaps[0].dono, 'orquestrador');
  const real = await suiteDeAceite({ wt: tmpdir(), base: 'HEAD', tocados: [], team: { qualidade: { cmd: 'node --test' }, verify: {} }, log: join(tmpdir(), 'agy-w4c-aceite2.log'), rodar: async () => ({ status: 'fail', saida: 'not ok 1 - soma\n# fail 1\n', log: 'l' }), evento: () => {} });
  assert.equal(real.falha_config, undefined);
});

/** Pipeline mínimo para o transicionar: build falhando por config ou por código. */
function pipelineDe(repo, extra = {}) {
  mkdirSync(join(repo, 'specs', 'x'), { recursive: true });
  return { slug: 'x', adw: 'hotfix', estado: 'rodando', estagio: 'build', estagios: ['build', 'review', 'aprovar'], tentativa_build: 1, historico: [], ...extra };
}
const repoVazio = () => { const r = mkdtempSync(join(tmpdir(), 'agy-w4c-p-')); mkdirSync(join(r, '.agy-sdlc'), { recursive: true }); return r; };
const falhaDeConfig = (n = 1) => ({ resultado: 'fail', falha_config: true, motivo: `config: aceite ${n}`, gaps: [{ dono: 'orquestrador', descricao: 'qualidade.cmd não roda', origem: 'config' }], inicio: 'i', run: null });

test('transicionar: falha de config bloqueia para o orquestrador, não gasta tentativa e registra falha_de_config', () => {
  const repo = repoVazio();
  const team = { ...lerTeam(repo), max_tentativas_build: 3 };
  const p = transicionar(repo, pipelineDe(repo), team, falhaDeConfig());
  assert.equal(p.tentativa_build, 1, 'a tentativa do dev não foi gasta');
  assert.equal(p.estado, 'bloqueado');
  assert.equal(p.estagio, 'build');
  assert.equal(p.falhas_config, 1);
  assert.match(p.motivo, /falha de configuração \(1\/3\)/);
  assert.deepEqual(p.gaps_pendentes ?? [], [], 'o dev não recebe o gap de config');
  const ev = lerJsonl(join(repo, '.agy-sdlc', 'eventos.jsonl')).find((e) => e.tipo === 'falha_de_config');
  assert.ok(ev, 'evento falha_de_config');
  assert.equal(ev.n, 1);
  assert.equal(ev.max, 3);
  assert.equal(ev.gaps[0].dono, 'orquestrador');
  assert.ok(listarAlertas(repo).some((a) => a.codigo === 'falha_config'));
  assert.equal(p.revisao_teto, undefined);
});

test('transicionar: falha de código continua gastando a tentativa', () => {
  const repo = repoVazio();
  const team = { ...lerTeam(repo), max_tentativas_build: 5 };
  const p = transicionar(repo, pipelineDe(repo), team, { resultado: 'fail', motivo: 'teste falhou', gaps: [{ dono: 'dev-1', descricao: 'soma errada' }], inicio: 'i', run: null });
  assert.equal(p.tentativa_build, 2);
  assert.equal(p.estado, 'rodando');
  assert.equal(p.falhas_config, undefined);
});

test('o teto de falhas de config vira pendência do dono; o orquestrador não retoma sozinho; o dono libera sem gastar tentativa', () => {
  const repo = repoVazio();
  const team = { ...lerTeam(repo), max_tentativas_build: 3 };
  let p = pipelineDe(repo);
  for (let i = 1; i <= 3; i++) {
    p = transicionar(repo, p, team, falhaDeConfig(i));
    assert.equal(p.revisao_teto, undefined, `falha ${i}: ainda é do orquestrador`);
    p.estado = 'rodando'; // o orquestrador corrigiu e retomou
  }
  p = transicionar(repo, p, team, falhaDeConfig(4));
  assert.equal(p.estado, 'bloqueado');
  assert.equal(p.tentativa_build, 1, 'nenhuma tentativa do dev gasta em 4 falhas de config');
  assert.equal(p.revisao_teto?.config, true, 'teto: é do dono');
  assert.match(p.motivo, /teto de falhas de configuração/);
  assert.ok(listarAlertas(repo).some((a) => a.codigo === 'falha_config_teto'));
  writeFileSync(join(repo, 'specs', 'x', 'pipeline.json'), JSON.stringify(p));

  // Pendência: o laço não cobra o orquestrador; a caixa e o resumo do dono mostram.
  assert.deepEqual(pendencias(repo, null, { plano: true }).filter((i) => i.slug === 'x'), []);
  const dono = pendencias(repo, null, { plano: true, comDono: true }).find((i) => i.slug === 'x');
  assert.equal(dono?.doDono, true);
  assert.match(dono.situacao, /falhas de configuração/);
  assert.ok(itensDoProjeto(repo).some((i) => i.tipo === 'revisao_teto' && i.slug === 'x'));
  assert.throws(() => retomarDemanda(repo, 'x', {}), (e) => e.codigo === 'teto');
  assert.throws(() => retomarDemanda(repo, 'x', { auto: true }), (e) => e.codigo === 'teto');

  const r = retomarDemanda(repo, 'x', { dono: true, motivo: 'dono corrigiu a config' });
  assert.equal(r.estado, 'rodando');
  const depois = JSON.parse(readFileSync(join(repo, 'specs', 'x', 'pipeline.json'), 'utf8'));
  assert.equal(depois.tentativa_build, 1, 'liberar o teto de config não gasta nem soma tentativa');
  assert.equal(depois.falhas_config, 0);
  assert.equal(depois.revisao_teto, undefined);
});

test('pelo hub: arquivo que a SPEC pede para o dev mas falta na lista da tarefa volta ao orquestrador, sem gastar tentativa', { timeout: 170000 }, () => {
  const spec = '# SPEC\n\n## Arquivos e donos\n| Arquivo | Dono |\n| --- | --- |\n| arquivo-dev-1.txt | dev-1 |\n| arquivo-dev-2.txt | dev-2 |\n';
  const t = projetoHub({ iniciar: false, spec });
  writeFileSync(join(t.repo, 'specs', 'todo', 'tarefas', 'dev-1.md'), '# dev-1\nArquivos seus (só estes): arquivo-dev-1.txt\n');
  writeFileSync(join(t.repo, 'specs', 'todo', 'tarefas', 'dev-2.md'), '# dev-2\nArquivos seus (só estes): outro.txt\n'); // esqueceu arquivo-dev-2.txt
  assert.equal(t.hub('init', 'todo', '--adw', 'hotfix').ok, true);
  const r = t.hub('stage', 'todo');
  assert.equal(r.resultado, 'fail', JSON.stringify(r));
  const p = t.p();
  assert.equal(p.tentativa_build, 1, 'a tentativa do dev não foi gasta');
  assert.equal(p.estado, 'bloqueado');
  assert.equal(p.falhas_config, 1);
  assert.match(p.motivo, /falha de configuração/);
  assert.match(JSON.stringify(p.gaps_config), /arquivo-dev-2\.txt/);
  assert.match(JSON.stringify(p.gaps_config), /tarefas\/dev-2\.md/);
  assert.ok(t.eventos().some((e) => e.tipo === 'falha_de_config' && e.estagio === 'build'));
  assert.equal(git(t.repo, 'ls-tree', '-r', '--name-only', p.branch).includes('arquivo-dev-2.txt'), false, 'o arquivo alheio continua fora do commit');
});

test('pelo hub: arquivo alheio que a SPEC não prevê continua sendo gap do dev (gasta a tentativa)', { timeout: 170000 }, () => {
  const t = projetoHub({ iniciar: false, spec: '# SPEC\n\n## Arquivos e donos\n| Arquivo | Dono |\n| --- | --- |\n| arquivo-dev-1.txt | dev-1 |\n' });
  writeFileSync(join(t.repo, 'specs', 'todo', 'tarefas', 'dev-1.md'), '# dev-1\nArquivos seus (só estes): arquivo-dev-1.txt\n');
  writeFileSync(join(t.repo, 'specs', 'todo', 'tarefas', 'dev-2.md'), '# dev-2\nArquivos seus (só estes): outro.txt\n');
  assert.equal(t.hub('init', 'todo', '--adw', 'hotfix').ok, true);
  t.hub('stage', 'todo');
  const p = t.p();
  assert.equal(p.tentativa_build, 2, 'arquivo fora da SPEC é do dev');
  assert.equal(p.estado, 'rodando');
  assert.ok(p.gaps_pendentes.some((g) => g.dono === 'dev-2' && /arquivo de outro dono/.test(g.descricao)));
  assert.equal(p.falhas_config, undefined);
});
