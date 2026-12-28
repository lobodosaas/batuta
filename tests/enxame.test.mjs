// E4 enxame: declaração e validação das fases (A1), agendamento (A2), papel gerente (A3), política (A4), comandos (A5), init (A6),
// vagas (A7), chave do dono (A8) e modelo do Estúdio (A11).
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { configEnxame, custoDaFase, estadoDaFase, fasesProntasParaAbrir, gapsDaMae, lerFases, validarFases } from '../plugin/hub/lib/enxame.mjs';
import { motorDe, modeloDe, PAPEIS } from '../plugin/hub/lib/motores.mjs';
import { validarObjeto } from '../plugin/hub/lib/resultado.mjs';
import { decidir, hubDoGerente } from '../plugin/hub/lib/policy.mjs';
import { agirDoGerente, statusDaFase } from '../plugin/hub/lib/gerente-cmd.mjs';
import { agentesEmUso, usoDoProjeto } from '../plugin/hub/lib/vagas.mjs';
import { demandas as demandasHub } from '../plugin/hub/lib/ausente.mjs';
import { CHAVES_DO_DONO } from '../plugin/hooks/dono.mjs';
import { demandas as demandasModelo, fasesDoEnxame, grafoDemanda } from '../plugin/estudio/modelo.mjs';
import { lerTeam, TEAM_PADRAO, ADW } from '../plugin/hub/lib/pipeline.mjs';
import { git } from './projeto-hub.mjs';
import { projetoEnxame } from './projeto-enxame.mjs';

const TABELA = `# SPEC\n\n## Fases\n| Fase | Depende de | Arquivos | Compartilhados |\n|---|---|---|---|\n| schema | - | db/ | - |\n| api | schema | src/api/, src/lib/a.js | README.md |\n| ui | schema | src/ui/** | README.md |\n\n## Outra\n| x | y |\n`;

test('A1: lerFases lê a tabela; validarFases aceita o enxame bom', () => {
  const { declarada, fases } = lerFases(TABELA);
  assert.equal(declarada, true);
  assert.deepEqual(fases.map((f) => f.id), ['schema', 'api', 'ui']);
  assert.deepEqual(fases[1], { id: 'api', depende_de: ['schema'], arquivos: ['src/api/', 'src/lib/a.js'], compartilhados: ['README.md'] });
  assert.deepEqual(fases[0].depende_de, []);
  assert.equal(lerFases('# SPEC\nsem fases\n').declarada, false);
  assert.deepEqual(validarFases('grande', fases, { tarefas: () => 1 }), []);
});

test('A1: validarFases recusa ciclo, id repetido, dependência inexistente, arquivo em duas fases, fase sem tarefa e slug longo', () => {
  const f = (id, depende_de, arquivos) => ({ id, depende_de, arquivos, compartilhados: [] });
  const erros = (fases, opts) => validarFases('m', fases, opts).join(' | ');
  assert.match(erros([f('a', ['b'], ['x/']), f('b', ['a'], ['y/'])]), /ciclo/);
  assert.match(erros([f('a', ['b'], ['x/']), f('b', ['c'], ['y/']), f('c', ['a'], ['z/'])]), /ciclo/);
  assert.match(erros([f('a', ['a'], ['x/']), f('b', [], ['y/'])]), /depende de si mesma/);
  assert.match(erros([f('a', [], ['x/']), f('a', [], ['y/'])]), /repetida/);
  assert.match(erros([f('a', ['zz'], ['x/']), f('b', [], ['y/'])]), /"zz", que não existe/);
  assert.match(erros([f('a', [], ['src/']), f('b', [], ['src/api/x.js'])]), /arquivo em duas fases \(a, b\)/);
  assert.match(erros([f('a', [], ['src/**']), f('b', [], ['src/lib/y.js'])]), /arquivo em duas fases/);
  assert.match(erros([f('a', [], []), f('b', [], ['y/'])]), /sem arquivos/);
  assert.match(erros([f('a', [], ['x/']), f('b', [], ['y/'])], { tarefas: (id) => (id === 'a' ? 1 : 0) }), /fase "b" sem tarefas/);
  assert.match(erros([f('a', [], ['x/'])]), /2 ou mais fases/);
  assert.match(validarFases('m'.repeat(35), [f('longa-demais', [], ['x/']), f('b', [], ['y/'])]).join(' '), /passa de 41/);
  assert.deepEqual(validarFases('m', [f('a', [], ['x/']), f('b', ['a'], ['y/']), f('c', ['a', 'b'], ['z/'])], { tarefas: () => 1 }), [], 'dependência em losango/cadeia não é ciclo');
});

test('A2: fasesProntasParaAbrir respeita dependência, cruzam, max_fases e o orçamento de agentes (total e por motor)', () => {
  const fases = [
    { id: 'a', depende_de: [], arquivos: ['x/'] }, { id: 'b', depende_de: [], arquivos: ['y/'] }, { id: 'c', depende_de: [], arquivos: ['z/'] },
    { id: 'd', depende_de: ['a'], arquivos: ['w/'] }, { id: 'e', depende_de: [], arquivos: ['y/sub.js'] },
  ];
  const todos = (e) => Object.fromEntries(fases.map((f) => [f.id, e[f.id] || 'pendente']));
  const team = { enxame: { max_fases: 3, devs_por_fase: 5 } };
  const devs = { a: 5, b: 5, c: 5, d: 5, e: 5 };
  const ids = (r) => r.map((x) => x.id);
  // livre: a, b, c abrem (d espera a; e cruza com b); max_fases 3
  assert.deepEqual(ids(fasesProntasParaAbrir({ fases, estados: todos({}), devs, team, orcamento: { livre: 99 } })), ['a', 'b', 'c']);
  // d depende de a: só depois de integrada; e continua barrada enquanto b está em curso
  assert.deepEqual(ids(fasesProntasParaAbrir({ fases, estados: todos({ a: 'integrada', b: 'rodando' }), devs, team, orcamento: { livre: 99 } })), ['c', 'd']);
  assert.deepEqual(ids(fasesProntasParaAbrir({ fases, estados: todos({ a: 'integrada', b: 'integrada', c: 'integrada' }), devs, team, orcamento: { livre: 99 } })), ['d', 'e']);
  // max_fases conta as em curso
  assert.deepEqual(ids(fasesProntasParaAbrir({ fases, estados: todos({ a: 'rodando', b: 'rodando' }), devs, team: { enxame: { max_fases: 2 } }, orcamento: { livre: 99 } })), []);
  // orçamento: fase de 5 devs custa 6; com 13 livres cabem duas (12) e a terceira espera
  assert.deepEqual(ids(fasesProntasParaAbrir({ fases, estados: todos({}), devs, team, orcamento: { livre: 13 } })), ['a', 'b']);
  // pouca vaga encolhe o lote em vez de travar: 4 livres = gerente + 3 devs
  const r = fasesProntasParaAbrir({ fases, estados: todos({}), devs, team, orcamento: { livre: 4 } });
  assert.deepEqual(r.map((x) => [x.id, x.custo.lote, x.custo.total]), [['a', 3, 4]]);
  assert.equal(custoDaFase(team, 5, 1), null, 'nem o gerente e 1 dev cabem em 1 vaga');
  // teto por motor: claude com 4 agentes; fase = gerente(claude) + 5 devs(claude) estoura; devs_por_fase 3 cabe uma só
  const claude = { motores: { padrao: 'claude' }, limites: { agentes_por_motor: { claude: 4 } }, enxame: { max_fases: 3, devs_por_fase: 5 } };
  const c1 = fasesProntasParaAbrir({ fases, estados: todos({}), devs, team: claude, orcamento: { livre: 99, porMotor: {} } });
  assert.deepEqual(c1.map((x) => [x.id, x.custo.lote, x.custo.total]), [['a', 3, 4]], 'gerente e devs do mesmo motor dividem o teto');
  const c2 = fasesProntasParaAbrir({ fases, estados: todos({}), devs, team: claude, orcamento: { livre: 99, porMotor: { claude: 3 } } });
  assert.deepEqual(c2.map((x) => [x.id, x.custo.lote]), [], 'com 3 dos 4 do claude em uso nem o gerente e 1 dev cabem');
});

test('A2: configEnxame traz os padrões e ignora valor ruim; estadoDaFase', () => {
  assert.deepEqual(configEnxame({}), { max_fases: 3, devs_por_fase: 5, vigia_espera_s: 60, espera_vaga_s: 1800, voltas_integracao: 2, gerente_max_min: 240 });
  assert.equal(configEnxame({ enxame: { max_fases: 'x', devs_por_fase: 0 } }).max_fases, 3);
  assert.equal(configEnxame({ enxame: { devs_por_fase: 8 } }).devs_por_fase, 8);
  assert.deepEqual(TEAM_PADRAO.enxame, { max_fases: 3, devs_por_fase: 5, vigia_espera_s: 60, espera_vaga_s: 1800, voltas_integracao: 2, gerente_max_min: 240 });
  assert.equal(estadoDaFase(null), 'pendente');
  assert.equal(estadoDaFase({ estado: 'rodando' }), 'rodando');
  assert.equal(estadoDaFase({ estado: 'concluido' }), 'pronta');
  assert.equal(estadoDaFase({ estado: 'concluido', integrada_em: 'x' }), 'integrada');
  assert.equal(estadoDaFase({ estado: 'esgotado' }), 'bloqueada');
  assert.ok(ADW.enxame.includes('enxame') && ADW.fase.join() === 'build,gerente');
});

test('A3: o gerente é um papel do time (motor e modelo do team.json) e o resultado dele exige veredito, menos a vigia', () => {
  assert.ok(PAPEIS.includes('gerente'));
  const team = { motores: { padrao: 'agy', gerente: 'claude' }, modelos: { claude: { gerente: 'opus', padrao: 'sonnet' } } };
  assert.equal(motorDe(team, 'gerente'), 'claude');
  assert.equal(modeloDe(lerTeamDe(team), 'gerente').modelo, 'opus');
  assert.equal(validarObjeto({ papel: 'gerente', status: 'ok' }, 'gerente').ok, false);
  assert.equal(validarObjeto({ papel: 'gerente', status: 'ok', veredito: 'aprovado' }, 'gerente').ok, true);
  assert.equal(validarObjeto({ papel: 'gerente', modo: 'vigia', vigia: true, status: 'ok' }, 'gerente').ok, true);
  assert.equal(validarObjeto({ papel: 'gerente', modo: 'conflito', status: 'ok' }, 'gerente').ok, true);
  assert.equal(validarObjeto({ papel: 'reviewer', status: 'ok', veredito: 'aprovado' }, 'gerente').ok, false, 'papel de outro agente não vale');
});
const lerTeamDe = (t) => { const repo = mkdtempSync(join(tmpdir(), 'agy-enx-t-')); mkdirSync(join(repo, '.agy-sdlc')); writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify(t)); return lerTeam(repo); };

// ---------------------------------------------------------------- A4: política
const opts = [{ optionId: 'allow', kind: 'allow_once' }, { optionId: 'deny', kind: 'reject_once' }];
const WT = 'C:/proj/.agy-sdlc/wt/grande--f1/integracao';
const RUN = 'C:/proj/specs/grande--f1/runs/gerente-1/gerente';
const ctx = (extra = {}) => ({ papel: 'gerente', cwd: WT, leitura: ['C:/proj'], escrita: [RUN], rede: ['127.0.0.1'], mcp: [], gerente: { mae: 'grande', fase: 'f1' }, ...extra });
const sh = (c, x) => decidir({ toolCall: { name: 'run_command', kind: 'execute', rawInput: { CommandLine: c } }, options: opts }, ctx(x));
const HUBP = 'C:/plugin/hub/agy-hub.mjs';

test('A4: política do gerente: só os 3 comandos do hub, da própria fase', () => {
  for (const ok of ['status', 'cutucar dev-3', 'relancar dev-12']) {
    const d = sh(`node ${HUBP} gerente grande f1 ${ok} --repo C:/proj`);
    assert.equal(d.decisao, 'permitir', `${ok}: ${d.regra}`);
  }
  assert.equal(sh(`node "${HUBP}" gerente grande f1 status`).decisao, 'permitir');
  // Visto no projeto de teste: o hub fica em "Área de trabalho", e a vigia não conseguia nem consultar a fase.
  const ESPACO = '/home/x/Área de trabalho/batuta/plugin/hub/agy-hub.mjs'; const PROJ = '/home/x/Área de trabalho/app';
  const g = { gerente: { mae: 'grande', fase: 'f1', repo: PROJ } };
  for (const ok of [`node "${ESPACO}" gerente grande f1 status --repo "${PROJ}"`, `node '${ESPACO}' gerente grande f1 cutucar dev-1 --repo '${PROJ}'`, `node ${ESPACO.replaceAll(' ', '\\ ')} gerente grande f1 status --repo ${PROJ.replaceAll(' ', '\\ ')}`]) assert.equal(sh(ok, g).decisao, 'permitir', ok);
  for (const ok of ['sleep 60 && ', 'sleep 5; ', 'sleep 30s && ']) assert.equal(sh(`${ok}node "${ESPACO}" gerente grande f1 status --repo "${PROJ}"`, g).decisao, 'permitir', ok);
  for (const ruim of [`sleep 60 && node "${ESPACO}" gerente grande f2 status`, `sleep 60 && rm -rf x && node "${ESPACO}" gerente grande f1 status`, `sleep $(rm x) && node "${ESPACO}" gerente grande f1 status`, `node ${ESPACO} gerente grande f1 status`, `node "${ESPACO}" gerente grande f2 status --repo "${PROJ}"`, `node "${ESPACO}" gerente grande f1 status --repo "/home/x/Área de trabalho/outro"`, `node "$(rm -rf x) agy-hub.mjs" gerente grande f1 status`, `node "/x; rm -rf y; agy-hub.mjs" gerente grande f1 status`, `node "${ESPACO}" gerente grande f1 status --repo "${PROJ}"; rm x`]) assert.equal(sh(ruim, g).decisao, 'negar', ruim);
  for (const ruim of [
    'gerente grande f2 status', 'gerente outra f1 status', 'gerente grande f1 cutucar dev-1; rm -rf x', 'gerente grande f1 cutucar dev-1 && node x.mjs', 'gerente grande f1 cutucar',
    'gerente grande f1 reset dev-1', 'approve grande', 'reject grande --gaps x', 'entregar grande', 'retomar grande --dono', 'init grande', 'stage grande--f1', 'gerente grande f1 status > x.txt',
  ]) {
    const d = sh(`node ${HUBP} ${ruim}`);
    assert.equal(d.decisao, 'negar', `${ruim} deveria ser negado (${d.regra})`);
  }
  assert.equal(hubDoGerente(`node ${HUBP} gerente grande f1 status`, { papel: 'reviewer', gerente: { mae: 'grande', fase: 'f1' } }), false, 'só o papel gerente');
  assert.equal(sh(`node ${HUBP} gerente grande f1 status`, { gerente: undefined }).decisao, 'negar', 'sem ctx.gerente nada passa');
  assert.equal(sh(`node ${HUBP} gerente grande f1 status`, { papel: 'dev' }).decisao, 'negar');
});

test('A4: o gerente lê como o reviewer, não escreve por shell, git só de leitura; escreve só na área dada', () => {
  assert.equal(sh('git diff dev...HEAD').decisao, 'permitir');
  assert.equal(sh('git status').decisao, 'permitir');
  for (const c of ['git add -A', 'git commit -m x', 'git merge feat/x', 'git checkout dev', 'git reset --hard', 'git push', 'git stash']) assert.equal(sh(c).decisao, 'negar', c);
  assert.equal(sh('echo oi > arquivo.txt').decisao, 'negar');
  assert.equal(sh('sed -i s/a/b/ x.js').decisao, 'negar');
  assert.equal(sh('npm install').decisao, 'negar');
  assert.equal(sh('cat specs/grande--f1/pipeline.json').decisao, 'permitir', 'ler o estado é permitido');
  const edit = (p, c = ctx()) => decidir({ toolCall: { name: 'write_file', kind: 'edit', locations: [{ path: p }], rawInput: { Path: p } }, options: opts }, c);
  assert.equal(edit(`${RUN}/resultado.json`).decisao, 'permitir');
  assert.equal(edit(`${WT}/src/a.js`).decisao, 'negar', 'vigia e revisão não editam a integração');
  assert.equal(edit(`${WT}/src/a.js`, ctx({ escrita: [RUN, WT] })).decisao, 'permitir', 'conflito e correção editam a integração da fase');
  assert.equal(edit('C:/proj/specs/grande--f1/pipeline.json', ctx({ escrita: [RUN, WT] })).decisao, 'negar');
  assert.equal(edit('C:/proj/specs/grande--f1/revisao.json', ctx({ escrita: [RUN, WT] })).decisao, 'negar');
  assert.equal(edit('C:/proj/.agy-sdlc/wt/grande/integracao/x.js', ctx({ escrita: [RUN, WT] })).decisao, 'negar', 'a mãe não é dele');
  assert.equal(edit('C:/proj/.agy-sdlc/wt/grande--f2/integracao/x.js', ctx({ escrita: [RUN, WT] })).decisao, 'negar', 'outra fase não é dele');
});

// ---------------------------------------------------------------- A5 e A7: comandos e vagas (repo falso)
function repoFase({ estado = 'rodando', dev = 'dev-1', vivo = true, entregue = false } = {}) {
  const repo = mkdtempSync(join(tmpdir(), 'agy-enx-c-'));
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ motores: { dev: 'claude' } }));
  const slug = 'grande--f1';
  const runDir = join(repo, 'specs', slug, 'runs', 'build-1', dev);
  mkdirSync(runDir, { recursive: true });
  writeFileSync(join(runDir, 'sessao.json'), JSON.stringify({ inicio: 'x', fim: vivo ? null : 'y' }));
  writeFileSync(join(runDir, 'eventos.jsonl'), '{"tipo":"inicio"}\n');
  if (entregue) writeFileSync(join(runDir, 'resultado.json'), '{}');
  writeFileSync(join(repo, 'specs', slug, 'pipeline.json'), JSON.stringify({ slug, adw: 'fase', fase_de: 'grande', fase_id: 'f1', estado, estagio: 'build', tentativa_build: 1, tarefas: { [dev]: { estado: 'trabalhando', rodada: 1 } }, estagios: ['build', 'gerente'], historico: [] }));
  return { repo, runDir, slug };
}
const linhasControle = (dir) => { try { return readFileSync(join(dir, 'controle.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };

test('A5: status lê; cutucar e relancar gravam o pedido certo no run vivo e respeitam os limites', () => {
  const { repo, runDir } = repoFase();
  const st = statusDaFase(repo, 'grande', 'f1', Date.now() + 90000);
  assert.equal(st.ok, true);
  assert.equal(st.devs['dev-1'].entregue, false);
  assert.ok(st.devs['dev-1'].sem_evento_s >= 89);
  assert.equal(st.build_pronto, false);
  assert.deepEqual(linhasControle(runDir), [], 'status não escreve nada');
  const c1 = agirDoGerente(repo, 'grande', 'f1', 'cutucar', 'dev-1');
  assert.equal(c1.ok, true, JSON.stringify(c1));
  assert.deepEqual(linhasControle(runDir).map((l) => [l.acao, l.origem]), [['cutucar', 'gerente']]);
  for (let i = 0; i < 4; i++) assert.equal(agirDoGerente(repo, 'grande', 'f1', 'cutucar', 'dev-1').ok, true);
  assert.match(agirDoGerente(repo, 'grande', 'f1', 'cutucar', 'dev-1').erro, /teto 5/);
  const r1 = agirDoGerente(repo, 'grande', 'f1', 'relancar', 'dev-1');
  assert.equal(r1.ok, true);
  const trocar = linhasControle(runDir).filter((l) => l.acao === 'trocar');
  assert.deepEqual(trocar.map((l) => l.motor), ['claude'], 'relançar troca a sessão no mesmo motor do dev');
  assert.equal(agirDoGerente(repo, 'grande', 'f1', 'relancar', 'dev-1').ok, true);
  assert.match(agirDoGerente(repo, 'grande', 'f1', 'relancar', 'dev-1').erro, /teto 2/);
});

test('A5: o hub recusa fase alheia, fase parada, dev inexistente, dev sem sessão viva e ação fora da lista', () => {
  const { repo } = repoFase();
  assert.match(agirDoGerente(repo, 'grande', 'f9', 'cutucar', 'dev-1').erro, /não existe/);
  assert.match(agirDoGerente(repo, 'outra', 'f1', 'cutucar', 'dev-1').erro, /não existe/);
  assert.match(agirDoGerente(repo, 'grande', 'f1', 'cutucar', 'dev-7').erro, /dev inexistente/);
  assert.match(agirDoGerente(repo, 'grande', 'f1', 'cutucar', '../x').erro, /dev inexistente/);
  assert.match(agirDoGerente(repo, 'grande', 'f1', 'approve', 'dev-1').erro, /use:/);
  assert.match(statusDaFase(repo, 'outra', 'f1').erro, /não existe/);
  assert.match(agirDoGerente(repoFase({ estado: 'bloqueado' }).repo, 'grande', 'f1', 'cutucar', 'dev-1').erro, /só age em fase rodando/);
  assert.match(agirDoGerente(repoFase({ vivo: false }).repo, 'grande', 'f1', 'cutucar', 'dev-1').erro, /não tem sessão viva/);
  assert.match(agirDoGerente(repoFase({ entregue: true }).repo, 'grande', 'f1', 'relancar', 'dev-1').erro, /não tem sessão viva/);
  const entregue = statusDaFase(repoFase({ entregue: true }).repo, 'grande', 'f1');
  assert.equal(entregue.build_pronto, true, 'todos os devs em campo entregaram');
});

test('A7: o uso do enxame soma nas vagas e por motor; a fase não é uma demanda do laço', () => {
  const { repo } = repoFase();
  const mae = join(repo, 'specs', 'grande');
  mkdirSync(mae, { recursive: true });
  writeFileSync(join(mae, 'pipeline.json'), JSON.stringify({ slug: 'grande', adw: 'enxame', estado: 'rodando', estagio: 'enxame', estagios: ADW.enxame, enxame_uso: { total: 7, porMotor: { claude: 7 } } }));
  writeFileSync(join(mae, '.lock'), JSON.stringify({ pid: process.pid, inicio: Date.now(), batida: Date.now() }));
  assert.deepEqual(demandasHub(repo).map((d) => d.slug), ['grande'], 'a fase não aparece');
  assert.equal(agentesEmUso(repo, { team: lerTeam(repo) }), 7);
  assert.deepEqual(usoDoProjeto(repo, { team: lerTeam(repo) }).porMotor, { claude: 7 });
  assert.equal(usoDoProjeto(repo, { team: lerTeam(repo), exceto: 'grande' }).total, 0);
  // ainda sem registro de uso, o pedido de início vale 1
  writeFileSync(join(mae, 'pipeline.json'), JSON.stringify({ slug: 'grande', adw: 'enxame', estado: 'rodando', estagio: 'enxame', estagios: ADW.enxame }));
  assert.equal(agentesEmUso(repo, { team: lerTeam(repo) }), 1);
});

test('A8: enxame é chave do dono no team.json', () => {
  assert.ok(CHAVES_DO_DONO.includes('enxame'));
});

// ---------------------------------------------------------------- A6: init
test('A6: init da mãe com fases vira enxame; SPEC inválida é recusada; sem tabela segue como feature', () => {
  const t = projetoEnxame({ fases: [{ id: 'a', arquivos: 'src/a/' }, { id: 'b', arquivos: 'src/b/', depende_de: ['a'] }] });
  assert.equal(t.init.ok, true, JSON.stringify(t.init));
  assert.equal(t.init.adw, 'enxame');
  const p = t.p();
  assert.deepEqual(p.estagios, ADW.enxame);
  assert.equal(p.estagio, 'enxame');
  assert.equal(p.branch, 'feat/grande');
  const arq = git(t.repo, 'ls-tree', '-r', '--name-only', 'feat/grande');
  assert.match(arq, /specs\/grande\/fases\/a\/tarefas\/dev-1\.md/, 'as tarefas das fases entram no histórico da mãe');
  assert.deepEqual(demandasHub(t.repo).map((d) => d.slug), ['grande']);

  const ruim = projetoEnxame({ mae: 'ruim', iniciar: false, fases: [{ id: 'a', arquivos: 'src/', depende_de: ['b'] }, { id: 'b', arquivos: 'src/x.js', depende_de: ['a'] }] });
  const r = ruim.hub('init', 'ruim');
  assert.equal(r.ok, false, JSON.stringify(r));
  assert.match(r.erro || JSON.stringify(r), /ciclo|arquivo em duas fases/);
  assert.equal(existsSync(join(ruim.repo, 'specs', 'ruim', 'pipeline.json')), false, 'nada foi criado');

  const so = projetoEnxame({ mae: 'comum', iniciar: false, fases: [{ id: 'a', arquivos: 'src/a/' }, { id: 'b', arquivos: 'src/b/' }] });
  writeFileSync(join(so.repo, 'specs', 'comum', 'SPEC.md'), '# SPEC\nStatus: approved\nsem fases\n');
  const c = so.hub('init', 'comum');
  assert.equal(c.ok, true);
  assert.equal(c.adw, 'feature', 'sem tabela de fases nada muda');
  assert.equal(so.hub('init', 'outro', '--adw', 'fase').ok, false, 'adw fase é interno (o hub recusa antes de olhar a demanda)');
});

// ---------------------------------------------------------------- A11: Estúdio
test('A11: o modelo do Estúdio esconde a fase e lista as fases da mãe; o grafo ganha o grupo (gerente + devs)', () => {
  const t = projetoEnxame({ fases: [{ id: 'a', arquivos: 'src/a/', devs: 2 }, { id: 'b', arquivos: 'src/b/', devs: 1 }] });
  const dir = join(t.repo, 'specs');
  for (const [id, devs] of [['a', ['dev-1', 'dev-2']], ['b', ['dev-1']]]) {
    const slug = `grande--${id}`;
    mkdirSync(join(dir, slug, 'runs', 'build-1', 'dev-1'), { recursive: true });
    writeFileSync(join(dir, slug, 'pipeline.json'), JSON.stringify({ slug, adw: 'fase', fase_de: 'grande', fase_id: id, estado: id === 'a' ? 'rodando' : 'concluido', estagio: id === 'a' ? 'build' : 'gerente', tentativa_build: 1, depende_de: id === 'b' ? ['a'] : [], estagios: ADW.fase, historico: [], tarefas: Object.fromEntries(devs.map((d) => [d, { estado: 'trabalhando' }])), branch: `feat/${slug}`, base: 'feat/grande', integrada_em: id === 'b' ? 'x' : undefined }));
  }
  const lista = demandasModelo(t.repo);
  assert.deepEqual(lista.map((d) => d.slug), ['grande']);
  const fases = lista[0].fases;
  assert.deepEqual(fases.map((f) => [f.id, f.estado, f.devs.length, f.dependeDe, f.integrada]), [['a', 'rodando', 2, [], false], ['b', 'integrada', 1, ['a'], true]]);
  assert.deepEqual(fasesDoEnxame(t.repo, 'grande').map((f) => f.id), ['a', 'b']);
  const g = grafoDemanda(t.repo, 'grande');
  assert.deepEqual(g.fases.map((f) => f.id), ['a', 'b']);
  const nos = g.nos.filter((n) => n.grupo);
  assert.deepEqual(nos.map((n) => n.id).sort(), ['a/dev-1', 'a/dev-2', 'a/gerente', 'b/dev-1'], 'fase aberta mostra o grupo todo (sem sessão: na fila); a integrada, só quem teve sessão');
});

test('E4 volta da mãe: gapsDaMae marca a fase dona do arquivo apontado no gap', () => {
  const fases = [{ id: 'api', arquivos: ['src/api/'], compartilhados: [] }, { id: 'ui', arquivos: ['src/ui/**'], compartilhados: ['compartilhado.txt'] }];
  const [a, b, c, d] = gapsDaMae(fases, [
    { dono: '*', descricao: 'src/api/x.js devolve vazio' },
    { dono: '*', descricao: 'quebra', evidencia: 'src\\ui\\tela.js:3' },
    { dono: 'dev-1', descricao: 'sem arquivo citado' },
    { dono: '*', descricao: 'conflito em compartilhado.txt', falhas: ['a'] },
  ]);
  assert.match(a.descricao, /^\[fase api: src\/api\/\] src\/api\/x\.js/);
  assert.match(b.descricao, /^\[fase ui: src\/ui\/\*\*\]/);
  assert.equal(c.descricao, 'sem arquivo citado');
  assert.match(d.descricao, /^\[fase ui:/);
  assert.deepEqual(gapsDaMae(fases, null), []);
});

test('E4 verify da mãe: rodarVerifyAsync não prende o event loop (a batida segue) e devolve o formato do rodarVerify', async () => {
  const { rodarVerifyAsync } = await import('../plugin/hub/lib/stages.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'agy-vasync-'));
  let batidas = 0; const rel = setInterval(() => { batidas++; }, 50);
  const t0 = Date.now();
  const v = await rodarVerifyAsync(dir, { cmd: 'node -e "setTimeout(() => { console.log(\'ok\'); }, 1500)"', timeout_s: 30, trava: false }, join(dir, 'v.log'));
  clearInterval(rel);
  assert.equal(v.status, 'pass'); assert.match(v.saida, /ok/);
  assert.ok(Date.now() - t0 >= 1400);
  assert.ok(batidas >= 15, `o event loop ficou livre durante o verify (${batidas} batidas)`);
  const f = await rodarVerifyAsync(dir, { cmd: 'node -e "process.exit(3)"', timeout_s: 30, trava: false }, null);
  assert.equal(f.status, 'fail'); assert.equal(f.codigo, 3);
  const t = await rodarVerifyAsync(dir, { cmd: 'node -e "setTimeout(() => {}, 20000)"', timeout_s: 1, trava: false }, null);
  assert.equal(t.status, 'timeout');
  assert.equal((await rodarVerifyAsync(dir, { cmd: '' }, null)).status, 'sem_verify');
});

test('E4 verify da mãe: a espera pela trava do verify é assíncrona (o event loop não para) e estoura rodando sem ela', async () => {
  const { comTravaDeVerifyAsync, arqTrava } = await import('../plugin/hub/lib/verify-trava.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'agy-vtrava-'));
  const outro = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true });
  try {
    writeFileSync(arqTrava(dir), JSON.stringify({ pid: outro.pid, inicio: Date.now() }));
    let batidas = 0; const rel = setInterval(() => { batidas++; }, 50);
    const avisos = [];
    const r = await comTravaDeVerifyAsync(async () => 'rodou', { dir, esperaMaxS: 1.5, log: (x) => avisos.push(x) });
    clearInterval(rel);
    assert.equal(r.valor, 'rodou'); assert.equal(r.semTrava, 'espera');
    assert.ok(batidas >= 15, `esperou sem prender o event loop (${batidas} batidas)`);
    assert.ok(avisos.some((a) => /esperando a trava/.test(a)));
    assert.ok(existsSync(arqTrava(dir)), 'a trava do outro não é apagada');
    rmSync(arqTrava(dir), { force: true });
    const livre = await comTravaDeVerifyAsync(async () => 1, { dir, esperaMaxS: 5 });
    assert.equal(livre.valor, 1); assert.equal(existsSync(arqTrava(dir)), false, 'solta a própria trava');
  } finally { outro.kill(); }
});

test('E4 verify da mãe: o estágio enxame roda o verify da integração pelo caminho assíncrono', () => {
  const fonte = readFileSync(new URL('../plugin/hub/lib/enxame-estagios.mjs', import.meta.url), 'utf8');
  assert.match(fonte, /await d\.rodarVerify\(cM\.integracao/);
  assert.match(readFileSync(new URL('../plugin/hub/lib/stages.mjs', import.meta.url), 'utf8'), /rodarVerify: rodarVerifyAsync/);
});

test('E4 política do gerente: nunca edita SPEC, tarefas nem teste alheio; no conflito só os arquivos em conflito', () => {
  const edit = (p, c) => decidir({ toolCall: { name: 'write_file', kind: 'edit', locations: [{ path: p }], rawInput: { Path: p } }, options: opts }, c);
  const g = (extra = {}) => ctx({ escrita: [RUN, WT], gerente: { mae: 'grande', fase: 'f1', raiz: WT, modo: 'correcao', arquivos: ['src/f1/'], compartilhados: ['src/comum.js'], ...extra } });
  assert.equal(edit(`${WT}/src/f1/a.js`, g()).decisao, 'permitir');
  assert.equal(edit(`${RUN}/resultado.json`, g()).decisao, 'permitir', 'o run segue livre');
  for (const ruim of ['specs/grande--f1/SPEC.md', 'specs/grande--f1/tarefas/dev-1.md', 'docs/SPEC.md', 'specs/x/qualquer.txt']) assert.equal(edit(`${WT}/${ruim}`, g()).regra, 'gerente-escrita-barrada', ruim);
  assert.equal(edit(`${WT}/tests/outro.test.mjs`, g()).decisao, 'negar', 'teste que a SPEC não dá à fase');
  assert.equal(edit(`${WT}/src/f2/x.test.js`, g()).decisao, 'negar');
  assert.equal(edit(`${WT}/src/f1/a.test.js`, g()).decisao, 'permitir', 'teste dentro dos arquivos da fase');
  assert.equal(edit(`${WT}/src/comum.js`, g()).decisao, 'permitir');
  const c = g({ modo: 'conflito', conflitos: ['src/comum.js', 'tests/dos-dois.test.mjs'] });
  assert.equal(edit(`${WT}/src/comum.js`, c).decisao, 'permitir');
  assert.equal(edit(`${WT}/tests/dos-dois.test.mjs`, c).decisao, 'permitir', 'o teste em conflito o gerente resolve');
  assert.equal(edit(`${WT}/src/f1/a.js`, c).decisao, 'negar', 'no conflito, arquivo fora do conflito não');
  assert.equal(edit(`${WT}/specs/grande--f1/SPEC.md`, c).decisao, 'negar');
});

test('E4 hub confere o diff do gerente: arquivo fora da regra é desfeito (correção e conflito)', async () => {
  const { conferirEdicaoDoGerente } = await import('../plugin/hub/lib/enxame.mjs');
  const { execFileSync } = await import('node:child_process');
  const gi = (d, ...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: d, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  const wt = mkdtempSync(join(tmpdir(), 'agy-conf-'));
  gi(wt, 'init', '-q', '-b', 'main'); gi(wt, 'config', 'core.autocrlf', 'false');
  for (const [f, t] of [['src/f1/a.js', 'a\n'], ['tests/t.test.mjs', 't\n'], ['specs/x/SPEC.md', 's\n'], ['src/f2/b.js', 'b\n']]) { mkdirSync(join(wt, f, '..'), { recursive: true }); writeFileSync(join(wt, f), t); }
  gi(wt, 'add', '.'); gi(wt, 'commit', '-q', '-m', 'base');
  const g = { modo: 'correcao', arquivos: ['src/f1/'], compartilhados: [] };
  writeFileSync(join(wt, 'src/f1/a.js'), 'a2\n'); writeFileSync(join(wt, 'src/f1/novo.js'), 'n\n');
  assert.deepEqual(conferirEdicaoDoGerente(wt, g), { ok: true, violacoes: [] });
  writeFileSync(join(wt, 'specs/x/SPEC.md'), 'mudou\n'); writeFileSync(join(wt, 'tests/t.test.mjs'), 'mudou\n'); writeFileSync(join(wt, 'tests/novo.test.mjs'), 'n\n');
  const r = conferirEdicaoDoGerente(wt, g);
  assert.equal(r.ok, false);
  assert.deepEqual(r.violacoes.map((v) => v.arquivo).sort(), ['specs/x/SPEC.md', 'tests/novo.test.mjs', 'tests/t.test.mjs']);
  assert.equal(readFileSync(join(wt, 'specs/x/SPEC.md'), 'utf8'), 's\n', 'a SPEC voltou');
  assert.equal(readFileSync(join(wt, 'tests/t.test.mjs'), 'utf8'), 't\n');
  assert.equal(existsSync(join(wt, 'tests/novo.test.mjs')), false, 'o arquivo novo saiu');
  assert.equal(readFileSync(join(wt, 'src/f1/a.js'), 'utf8'), 'a2\n', 'o que cabe fica');
  // conflito: o que o merge trouxe está no índice; só o que mudou depois, fora dos conflitos, é violação
  gi(wt, 'add', '.'); gi(wt, 'commit', '-q', '-m', 'fix');
  writeFileSync(join(wt, 'src/f2/b.js'), 'trazido pelo merge\n'); gi(wt, 'add', 'src/f2/b.js');
  writeFileSync(join(wt, 'src/f1/a.js'), 'resolvido\n'); writeFileSync(join(wt, 'src/f1/extra.js'), 'x\n');
  const c = conferirEdicaoDoGerente(wt, { modo: 'conflito', conflitos: ['src/f1/a.js'], arquivos: ['src/f1/'] });
  assert.deepEqual(c.violacoes.map((v) => v.arquivo), ['src/f1/extra.js']);
  assert.equal(existsSync(join(wt, 'src/f1/extra.js')), false);
  assert.equal(readFileSync(join(wt, 'src/f2/b.js'), 'utf8'), 'trazido pelo merge\n', 'o que veio do merge não é do gerente');
  assert.equal(conferirEdicaoDoGerente(wt, { modo: 'conflito', conflitos: ['src/f1/a.js'], arquivos: ['src/f1/'] }).ok, true);
});

test('E4 gerente: o --repo do comando é o do contexto; outro projeto é negado', () => {
  const g = { mae: 'grande', fase: 'f1', repo: 'C:/proj' };
  assert.equal(sh(`node ${HUBP} gerente grande f1 status --repo C:/proj`, { gerente: g }).decisao, 'permitir');
  // Barra invertida só é separador de pasta no Windows; no Linux "C:\\proj" é outro nome e a negação é o certo.
  if (process.platform === 'win32') assert.equal(sh(`node ${HUBP} gerente grande f1 status --repo "C:\\proj"`, { gerente: g }).decisao, 'permitir', 'mesma pasta, outra grafia');
  assert.equal(sh(`node ${HUBP} gerente grande f1 status`, { gerente: g }).decisao, 'permitir', 'sem --repo vale o cwd da sessão');
  assert.equal(sh(`node ${HUBP} gerente grande f1 cutucar dev-1 --repo C:/outro`, { gerente: g }).decisao, 'negar');
  assert.equal(sh(`node ${HUBP} gerente grande f1 status --repo C:/proj/../outro`, { gerente: g }).decisao, 'negar');
});

test('E4 gerente_max_min: o teto de tempo da sessão do gerente vem do team.json (padrão 240)', () => {
  assert.equal(configEnxame({}).gerente_max_min, 240);
  assert.equal(configEnxame({ enxame: { gerente_max_min: 45 } }).gerente_max_min, 45);
  assert.equal(configEnxame({ enxame: { gerente_max_min: 0 } }).gerente_max_min, 240, 'valor inválido volta ao padrão');
});

test('E4 antesDoMerge: ponto de volta persistido vale na retomada; sem ponto seguro devolve null', async () => {
  const { antesDoMerge } = await import('../plugin/hub/lib/enxame.mjs');
  const { execFileSync } = await import('node:child_process');
  const gi = (d, ...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: d, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  const wt = mkdtempSync(join(tmpdir(), 'agy-antes-'));
  gi(wt, 'init', '-q', '-b', 'mae'); writeFileSync(join(wt, 'a.txt'), 'a\n'); gi(wt, 'add', '.'); gi(wt, 'commit', '-q', '-m', 'base');
  gi(wt, 'checkout', '-q', '-b', 'fase-1'); writeFileSync(join(wt, 'f1.txt'), '1\n'); gi(wt, 'add', '.'); gi(wt, 'commit', '-q', '-m', 'f1');
  gi(wt, 'checkout', '-q', '-b', 'fase-2', 'mae'); writeFileSync(join(wt, 'f2.txt'), '2\n'); gi(wt, 'add', '.'); gi(wt, 'commit', '-q', '-m', 'f2');
  gi(wt, 'checkout', '-q', 'mae');
  const base = gi(wt, 'rev-parse', 'HEAD');
  assert.equal(antesDoMerge(wt, 'fase-1', undefined), base, 'sem persistido: o HEAD de agora');
  assert.equal(antesDoMerge(wt, 'fase-1', 'abc'), base, 'a fase ainda não entrou: o HEAD de agora (o persistido é velho)');
  gi(wt, 'merge', '--no-ff', '-q', '-m', 'merge fase-1', 'fase-1'); // o processo caiu aqui, antes do verify
  const depois = gi(wt, 'rev-parse', 'HEAD');
  assert.notEqual(depois, base);
  assert.equal(antesDoMerge(wt, 'fase-1', base), base, 'retomada: volta ao ponto de antes do merge, não ao HEAD que já tem a fase');
  assert.equal(antesDoMerge(wt, 'fase-1', depois), depois);
  gi(wt, 'merge', '--no-ff', '-q', '-m', 'merge fase-2', 'fase-2'); // outra fase entrou depois: voltar ao ponto antigo a desfaria também
  assert.equal(antesDoMerge(wt, 'fase-1', base), null);
});

test('E4 tamanhoDoDiff da mãe não conta a SPEC e as tarefas das fases (specs/<mae>--<fase>/)', async () => {
  const { tamanhoDoDiff } = await import('../plugin/hub/lib/revisao.mjs');
  const { execFileSync } = await import('node:child_process');
  const gi = (d, ...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: d, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  const wt = mkdtempSync(join(tmpdir(), 'agy-diff-'));
  gi(wt, 'init', '-q', '-b', 'base'); writeFileSync(join(wt, 'a.txt'), 'a\n'); gi(wt, 'add', '.'); gi(wt, 'commit', '-q', '-m', 'base');
  gi(wt, 'checkout', '-q', '-b', 'feat/grande');
  for (const [f, t] of [['src/x.js', 'x\n'], ['specs/grande/SPEC.md', 's\n'], ['specs/grande--api/SPEC.md', 's\n'], ['specs/grande--api/tarefas/dev-1.md', 't\n']]) { mkdirSync(join(wt, f, '..'), { recursive: true }); writeFileSync(join(wt, f), t); }
  gi(wt, 'add', '.'); gi(wt, 'commit', '-q', '-m', 'tudo');
  assert.deepEqual(tamanhoDoDiff(wt, 'base', 'grande'), { arquivos: 1, linhas: 1 });
});

test('E4 enxame_uso velho de uma execução que caiu é zerado quando o estágio começa', () => {
  const t = projetoEnxame({ fases: [{ id: 'a', arquivos: 'src/a/' }, { id: 'b', arquivos: 'src/b/' }] });
  t.gravarP({ ...t.p(t.mae), enxame_uso: { total: 9, porMotor: { claude: 9 }, fases: 2 } }, t.mae);
  writeFileSync(join(t.repo, 'specs', t.mae, 'SPEC.md'), '# SPEC\nStatus: approved\n'); // sem fases: o estágio devolve erro logo no começo
  const r = t.rodar('stage', t.mae);
  assert.equal(r.resultado, 'erro', JSON.stringify(r));
  assert.equal(t.p(t.mae).enxame_uso?.total ?? 0, 0, 'o uso de 9 vagas era de um processo morto');
});

test('E4 gate de entrega: o build da mãe do enxame vale pelo estágio enxame; nas outras demandas continua exigido', async () => {
  const { gates } = await import('../plugin/hub/lib/entrega.mjs');
  const h = (...e) => e.map((estagio) => ({ estagio, resultado: 'pass' }));
  const base = { estado: 'concluido', branch: 'feat/x', slug: 'x' };
  const falhas = (p) => gates(p, { base: 'dev', confirmado: true }).filter((f) => /sem aprovação no histórico/.test(f));
  assert.deepEqual(falhas({ ...base, adw: 'enxame', estagios: ADW.enxame, historico: h('enxame', 'review', 'e2e', 'document', 'aprovar') }), []);
  assert.deepEqual(falhas({ ...base, adw: 'enxame', estagios: ADW.enxame, historico: h('review', 'e2e', 'document', 'aprovar') }), ['estágio enxame sem aprovação no histórico', 'estágio build sem aprovação no histórico']);
  assert.deepEqual(falhas({ ...base, adw: 'feature', estagios: ADW.feature, historico: h('review', 'e2e', 'document', 'aprovar') }), ['estágio build sem aprovação no histórico']);
});
