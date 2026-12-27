// F7 Freios: área protegida, limites do dia, pausa, parada com dreno, verify depois do merge e sobreposição.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { pendencias } from '../plugin/hub/lib/ausente.mjs';
import { suaVez } from '../plugin/estudio/painel-orq.mjs';
import { gates, TOCA_PROTEGIDO } from '../plugin/hub/lib/entrega.mjs';
import {
  arquivosDaSpec, barrarInicio, diaDe, paradaBloqueiaReligar, fecharSessoes, erroDoGlob, fusoValido, inicioDoDia, proximaMeiaNoite, bloqueiosSeguidos, conferirBloqueios, concluirParada, duracao, estadoFreios, globParaRegex, gravarParada,
  lerParada, lerPausa, passoDaParada, pausar, protegidosDe, protegidosTocados, retomarFreios, salvarFreios, SEMPRE_PROTEGIDOS, tocados, usoDoDia,
} from '../plugin/hub/lib/freios.mjs';
import { lerTeam, TEAM_PADRAO } from '../plugin/hub/lib/pipeline.mjs';
import { promptLente, promptReviewer } from '../plugin/hub/lib/prompts.mjs';
import { deveEnxamear } from '../plugin/hub/lib/revisao.mjs';
import { lerJsonl } from '../plugin/hub/lib/util.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const HUB = join(AQUI, '..', 'plugin', 'hub', 'agy-hub.mjs');
const FAKE = join(AQUI, 'fake-agy.mjs');
const git = (dir, ...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { windowsHide: true, cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const H = 3600000;
// Relógio falso: meio-dia local de um dia fixo; o dia seguinte é +24 h.
const DIA = new Date(2026, 11, 3, 12, 0, 0).getTime();

/** Pasta adotada sem git (para o que só lê arquivos). */
function pasta(team = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'agy-freios-'));
  mkdirSync(join(dir, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(dir, '.agy-sdlc', 'team.json'), JSON.stringify(team));
  return dir;
}
const ev = (dir, ...linhas) => writeFileSync(join(dir, '.agy-sdlc', 'eventos.jsonl'), linhas.map((l) => JSON.stringify(l)).join('\n') + '\n');
const pipeline = (dir, slug, p) => { mkdirSync(join(dir, 'specs', slug), { recursive: true }); writeFileSync(join(dir, 'specs', slug, 'pipeline.json'), JSON.stringify({ slug, tentativa_build: 1, ...p })); };
const sessao = (dir, slug, agente, inicio, fim) => {
  const d = join(dir, 'specs', slug, 'runs', 'build-1', agente);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, 'sessao.json'), JSON.stringify({ inicio: new Date(inicio).toISOString(), fim: fim ? new Date(fim).toISOString() : null }));
};

/** Projeto git adotado com a demanda "todo" (dois devs) e o agy falso. */
function projeto({ base = 'dev', time = {}, spec = '# SPEC\n' } = {}) {
  const repo = mkdtempSync(join(tmpdir(), 'agy-freios-'));
  git(repo, 'init', '-q', '-b', 'main');
  writeFileSync(join(repo, '.gitignore'), '.agy-sdlc/\nspecs/*/runs/\nspecs/*/.lock\ncenario.json\nfake-estado.json\nfake-estado.json.d/\nrubrica.md\n');
  git(repo, 'add', '.gitignore'); git(repo, 'commit', '-q', '-m', 'init');
  if (base !== 'main') git(repo, 'branch', base);
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({
    pr_base: base, execucao: 'acp', verify: { cmd: 'node -e "process.exit(0)"', timeout_s: 60 }, watchdog: { relancamentos: 0 }, max_repeticoes_infra: 1,
    run: { cmd: 'node -e "require(\'http\').createServer((q,s)=>s.end(\'ok\')).listen({port})"', health: 'http://127.0.0.1:{port}/', port: 18791, timeout_s: 20 }, ...time,
  }));
  const demanda = (slug, texto = spec) => {
    mkdirSync(join(repo, 'specs', slug, 'tarefas'), { recursive: true });
    writeFileSync(join(repo, 'specs', slug, 'SPEC.md'), texto);
    for (const n of [1, 2]) writeFileSync(join(repo, 'specs', slug, 'tarefas', `dev-${n}.md`), `# dev-${n}\n`);
  };
  demanda('todo');
  writeFileSync(join(repo, 'cenario.json'), '{}');
  writeFileSync(join(repo, 'rubrica.md'), '# ok\n');
  const env = { ...process.env, AGY_SDLC_AGY_BIN: `${process.execPath}|${FAKE}`, AGY_SDLC_OPENCODE_BIN: join(tmpdir(), 'nao-existe', 'opencode'), AGY_SDLC_ESPERA_API: '0', FAKE_AGY_CENARIO: join(repo, 'cenario.json'), FAKE_AGY_ESTADO: join(repo, 'fake-estado.json'), AGY_SDLC_ESTUDIO_AUTO: '0' };
  const hub = (...a) => {
    let s;
    try { s = execFileSync(process.execPath, [HUB, ...a], { windowsHide: true, cwd: repo, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 170000 }); } catch (e) { s = String(e.stdout); }
    return JSON.parse(s.trim().split('\n').pop());
  };
  const concluir = (slug = 'todo') => {
    const i = hub('init', slug, '--adw', 'hotfix');
    assert.equal(i.ok, true, JSON.stringify(i));
    for (let k = 0; k < 8; k++) { const r = hub('stage', slug); if (r.estado !== 'rodando') break; }
    const a = hub('approve', slug, '--rubrica', join(repo, 'rubrica.md'));
    assert.equal(a.estado, 'concluido', JSON.stringify(a));
    return i;
  };
  const time_ = (x) => { const arq = join(repo, '.agy-sdlc', 'team.json'); writeFileSync(arq, JSON.stringify({ ...JSON.parse(readFileSync(arq, 'utf8')), ...x })); };
  return { repo, hub, demanda, concluir, time: time_, eventos: () => lerJsonl(join(repo, '.agy-sdlc', 'eventos.jsonl')) };
}

// ---------------------------------------------------------------- 6.1 áreas protegidas
test('globParaRegex: ** é qualquer profundidade, * não passa de /, sem diferenciar maiúsculas', () => {
  const auth = globParaRegex('**/auth/**');
  for (const a of ['auth/x.js', 'src/auth/login.js', 'src/Auth/Login.JS', 'a/b/AUTH/c/d.ts']) assert.ok(auth.test(a), a);
  for (const a of ['authx/y.js', 'src/oauth.js', 'auth']) assert.ok(!auth.test(a), a);
  assert.ok(globParaRegex('**/pagamento*/**').test('src/Pagamentos/cobrar.js'));
  assert.ok(globParaRegex('.github/workflows/**').test('.GitHub/Workflows/ci.yml'));
  assert.ok(globParaRegex('LICENSE*').test('license.md'));
  assert.ok(!globParaRegex('LICENSE*').test('docs/LICENSE'), 'padrão sem pasta vale na raiz');
  assert.ok(globParaRegex('CLAUDE.md').test('claude.MD'));
  assert.ok(!globParaRegex('CLAUDE.md').test('CLAUDExmd'), 'ponto é literal');
  assert.ok(globParaRegex('src\\db\\*.sql').test('src/db/a.sql'), 'barra invertida vira barra');
  // Sem curinga é pasta: vale o próprio caminho e tudo abaixo.
  const pastaAuth = globParaRegex('src/auth');
  assert.ok(pastaAuth.test('src/auth') && pastaAuth.test('src/Auth/login.js') && !pastaAuth.test('src/authx/a.js'));
  assert.ok(globParaRegex('infra/').test('infra/main.tf'));
  // {a,b}: um ou outro.
  const ch = globParaRegex('**/{migrations,seeds}/*.{sql,js}');
  assert.ok(ch.test('db/migrations/1.sql') && ch.test('Seeds/x.JS') && !ch.test('db/migrations/1.ts') && !ch.test('db/outros/1.sql'));
  assert.equal(erroDoGlob('{a,b'), 'chave aberta sem fechar');
  assert.equal(erroDoGlob('{a,{b}}'), 'chaves aninhadas não são suportadas');
  assert.equal(erroDoGlob('**/{a,b}/**'), null);
});

test('protegidos: os sempre protegidos valem sem configurar e não saem; os do time somam', () => {
  assert.deepEqual(protegidosDe({}), SEMPRE_PROTEGIDOS);
  assert.deepEqual(protegidosDe({ protegidos: ['**/auth/**', '', 7, '**/CLAUDE.md'] }), [...SEMPRE_PROTEGIDOS, '**/auth/**']);
  // Regras dos agentes valem em qualquer pasta (subprojeto, pacote do monorepo).
  assert.deepEqual(protegidosTocados(['pkg/web/CLAUDE.md', 'a/b/.claude/settings.json', 'docs/AGENTS.md', 'docs/LICENSE', 'src/claude.js'], protegidosDe({})), ['pkg/web/CLAUDE.md', 'a/b/.claude/settings.json', 'docs/AGENTS.md']);
  const p = protegidosDe(lerTeam(pasta({})));
  assert.deepEqual(protegidosTocados(['src/app.js', '.agy-sdlc/team.json', 'Claude.md', 'docs/x.md', 'LICENSE', '.Claude/settings.json', 'VISION.md'], p), ['.agy-sdlc/team.json', 'Claude.md', 'LICENSE', '.Claude/settings.json', 'VISION.md']);
  assert.deepEqual(TEAM_PADRAO.protegidos, []);
  assert.deepEqual(Object.values(TEAM_PADRAO.limites), [0, 0, 0, 0], 'limites começam em 0 = sem limite');
});

test('tocados: renomear para fora da pasta protegida ainda conta; maiúsculas não enganam', () => {
  const repo = mkdtempSync(join(tmpdir(), 'agy-tocados-'));
  git(repo, 'init', '-q', '-b', 'dev');
  mkdirSync(join(repo, 'src', 'Auth'), { recursive: true });
  writeFileSync(join(repo, 'src', 'Auth', 'login.js'), 'export const login = () => "conteúdo grande o bastante para o -M achar o rename";\n'.repeat(5));
  writeFileSync(join(repo, 'app.js'), '1\n');
  git(repo, 'add', '.'); git(repo, 'commit', '-q', '-m', 'base');
  git(repo, 'checkout', '-q', '-b', 'feat/x');
  git(repo, 'mv', 'src/Auth/login.js', 'src/login.js');
  writeFileSync(join(repo, 'app.js'), '2\n');
  git(repo, 'commit', '-q', '-am', 'move');
  const t = tocados(repo, 'dev', 'feat/x');
  assert.ok(t.includes('src/Auth/login.js') && t.includes('src/login.js') && t.includes('app.js'), JSON.stringify(t));
  assert.deepEqual(protegidosTocados(t, protegidosDe({ protegidos: ['**/auth/**'] })), ['src/Auth/login.js'], 'o caminho antigo, em Auth/, barra');
  assert.equal(tocados(repo, 'dev', 'nao-existe'), null);
});

test('gates: área protegida barra o modo ausente e a autonomia do plano; --confirmado passa', () => {
  const p = { estado: 'concluido', estagios: ['build'], historico: [{ estagio: 'build', resultado: 'pass' }], branch: 'feat/x' };
  const prot = ['src/auth/a.js'];
  assert.ok(gates(p, { base: 'dev', ausente: { merge: true }, protegidos: prot }).some((f) => f.startsWith(TOCA_PROTEGIDO)));
  assert.ok(gates(p, { base: 'dev', plano: true, protegidos: prot }).some((f) => f.includes('src/auth/a.js')));
  assert.deepEqual(gates(p, { base: 'dev', confirmado: true, protegidos: prot }), []);
  assert.deepEqual(gates(p, { base: 'dev', ausente: { merge: true }, protegidos: [] }), [], 'sem protegido, como antes');
  assert.ok(gates(p, { base: 'dev', ausente: { merge: true }, protegidos: null }).some((f) => f.startsWith(TOCA_PROTEGIDO) && /git falhou/.test(f)), 'erro de git barra (falha fechada)');
  assert.deepEqual(gates(p, { base: 'dev', confirmado: true, protegidos: null }), []);
  assert.ok(gates(p, { base: 'dev', ausente: { merge: true }, pausa: { motivo: 'limite' } }).some((f) => /hub pausado/.test(f)));
  assert.deepEqual(gates(p, { base: 'dev', confirmado: true, pausa: { motivo: 'limite' } }), [], 'o dono passa a pausa');
  for (const modo of ['dreno', 'imediata', 'parado']) assert.ok(gates(p, { base: 'dev', ausente: { merge: true }, parada: { modo } }).some((f) => f.startsWith(`parada geral (${modo}): só o dono entrega`)), modo);
  assert.deepEqual(gates(p, { base: 'dev', confirmado: true, parada: { modo: 'dreno' } }), []);
});

test('revisão: protegido tocado entra no prompt e liga o enxame no automático', () => {
  const o = { slug: 's', wt: '/w', spec: '/w/SPEC.md', base: 'dev', tarefas: [{ n: 1, resumo: 'r' }], licoes: [], resultado: '/r.json' };
  assert.doesNotMatch(promptReviewer(o), /Área protegida/);
  const comP = promptReviewer({ ...o, protegidos: ['src/auth/a.js', 'x<y>\nz'] });
  assert.match(comP, /## Área protegida[\s\S]*- src\/auth\/a\.js/);
  assert.match(comP, /- x y  z/, 'nome não abre tag nem quebra linha');
  assert.match(promptLente('seguranca', { ...o, protegidos: ['src/auth/a.js'] }), /Área protegida[\s\S]*src\/auth\/a\.js/);
  const team = { revisao: { enxame: 'auto', lentes: ['seguranca'], limite_linhas: 400, limite_arquivos: 15 } };
  assert.equal(deveEnxamear(team, { linhas: 1, arquivos: 1 }, false), false);
  assert.equal(deveEnxamear(team, { linhas: 1, arquivos: 1 }, true), true);
});

test('entregar: protegido barra a entrega automática, passa com --confirmado e o verify roda na base depois', { timeout: 240000 }, () => {
  const p = projeto({ time: { protegidos: ['ARQUIVO-DEV-1.TXT'] } });
  p.concluir();
  p.hub('ausente');
  const r = p.hub('entregar', 'todo');
  assert.equal(r.ok, false);
  assert.ok(r.falhas.some((f) => f.startsWith(TOCA_PROTEGIDO) && f.includes('arquivo-dev-1.txt')), JSON.stringify(r));
  assert.ok(pendencias(p.repo, { merge: true }).every((i) => !/entregar todo/.test(i.instrucao)), 'o modo ausente não manda entregar');
  const alertas = lerJsonl(join(p.repo, '.agy-sdlc', 'alertas.jsonl'));
  assert.ok(alertas.some((a) => a.codigo === 'protegido' && a.slug === 'todo'));
  assert.deepEqual(suaVez(p.repo).find((i) => i.slug === 'todo'), { slug: 'todo', tipo: 'entrega-protegida', base: 'dev', area: ['arquivo-dev-1.txt'] }, 'aparece na vez do dono');
  const ok = p.hub('entregar', 'todo', '--confirmado');
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.equal(ok.entrega.por, 'dono');
  assert.equal(ok.entrega.verify_base, 'pass');
  assert.ok(p.eventos().some((e) => e.tipo === 'verify_base' && e.status === 'pass'));
  assert.equal(existsSync(join(p.repo, '.agy-sdlc', 'wt', '_verify-base-todo')), false, 'o worktree temporário sai');
});

// ---------------------------------------------------------------- 6.2 limites e pausa
test('usoDoDia: conta só o dia local; sessão que atravessa a meia-noite conta a parte do dia', () => {
  const dir = pasta();
  const ontem = DIA - 24 * H;
  ev(dir,
    { t: new Date(DIA - H).toISOString(), tipo: 'init', slug: 'a' }, { t: new Date(ontem).toISOString(), tipo: 'init', slug: 'b' },
    { t: new Date(DIA - H).toISOString(), tipo: 'entregue', slug: 'a', por: 'modo ausente' }, { t: new Date(DIA - H).toISOString(), tipo: 'entregue', slug: 'c', por: 'dono' });
  const meiaNoite = new Date(DIA); meiaNoite.setHours(0, 0, 0, 0);
  sessao(dir, 'a', 'dev-1', DIA - 3 * H, DIA - H); // 2 h hoje
  sessao(dir, 'a', 'dev-2', DIA - 30 * 60000, null); // aberta (estágio vivo): 0,5 h até agora
  writeFileSync(join(dir, 'specs', 'a', '.lock'), JSON.stringify({ pid: process.pid, inicio: Date.now() }));
  sessao(dir, 'b', 'dev-1', meiaNoite.getTime() - H, meiaNoite.getTime() + H); // de ontem: 1 h hoje, não conta como aberta hoje
  const u = usoDoDia(dir, DIA);
  assert.deepEqual({ ...u, dia: undefined }, { dia: undefined, demandas_dia: 1, entregas_auto_dia: 1, sessoes_dia: 2, horas_agente_dia: 3.5 });
  assert.equal(usoDoDia(dir, DIA + 24 * H).demandas_dia, 0, 'outro dia');
});

test('sessão sem fim: aberta só com estágio vivo; órfã termina no último sinal de vida; parar grava o fim', () => {
  const dir = pasta();
  sessao(dir, 'orfa', 'dev-1', DIA - 3 * H, null);
  const d = join(dir, 'specs', 'orfa', 'runs', 'build-1', 'dev-1');
  writeFileSync(join(d, 'eventos.jsonl'), '{}\n');
  utimesSync(join(d, 'sessao.json'), new Date(DIA - 3 * H), new Date(DIA - 3 * H));
  utimesSync(join(d, 'eventos.jsonl'), new Date(DIA - 2 * H), new Date(DIA - 2 * H));
  assert.equal(usoDoDia(dir, DIA).horas_agente_dia, 1, 'órfã: até o último evento, não até agora');
  // Com o estágio vivo (trava com pid vivo), a mesma sessão está aberta e conta até agora.
  writeFileSync(join(dir, 'specs', 'orfa', '.lock'), JSON.stringify({ pid: process.pid, inicio: Date.now() }));
  assert.equal(usoDoDia(dir, DIA).horas_agente_dia, 3);
  assert.equal(fecharSessoes(dir, 'orfa', DIA - H), 1);
  assert.equal(JSON.parse(readFileSync(join(d, 'sessao.json'), 'utf8')).fim, new Date(DIA - H).toISOString());
  assert.equal(usoDoDia(dir, DIA).horas_agente_dia, 2);
  assert.equal(fecharSessoes(dir, 'orfa', DIA), 0, 'a fechada fica como está');
});

test('limite atingido pausa (stage e init recusam) e a pausa some sozinha na virada do dia', () => {
  const dir = pasta({ limites: { sessoes_dia: 2, demandas_dia: 0 } });
  const team = lerTeam(dir);
  sessao(dir, 'a', 'dev-1', DIA - H, DIA - 30 * 60000);
  assert.equal(barrarInicio(dir, team, 'stage', DIA), null, 'abaixo do teto');
  sessao(dir, 'a', 'dev-2', DIA - H, DIA - 30 * 60000);
  const m = barrarInicio(dir, team, 'stage', DIA);
  assert.match(m, /hub pausado: limite do dia atingido: sessões de agente 2\/2/);
  assert.match(barrarInicio(dir, team, 'init', DIA), /hub pausado/);
  assert.equal(lerPausa(dir, DIA).itens[0].tipo, 'limite');
  assert.ok(lerJsonl(join(dir, '.agy-sdlc', 'alertas.jsonl')).some((a) => a.codigo === 'pausa'), 'alerta ao orquestrador');
  // Dia seguinte: as sessões de ontem não contam e a pausa some.
  assert.equal(lerPausa(dir, DIA + 24 * H), null);
  assert.equal(barrarInicio(dir, team, 'stage', DIA + 24 * H), null);
  assert.equal(existsSync(join(dir, '.agy-sdlc', 'pausa.json')), false, 'o hub limpa a pausa vencida');
  assert.equal(lerJsonl(join(dir, '.agy-sdlc', 'eventos.jsonl')).filter((e) => e.tipo === 'pausa_fim').length, 1);
});

test('lerPausa só lê (o vigia não grava); a limpeza da pausa vencida roda uma vez só com processos ao mesmo tempo', { timeout: 120000 }, async () => {
  const dir = pasta({ limites: { sessoes_dia: 1 } });
  const arq = join(dir, '.agy-sdlc', 'pausa.json');
  const vencida = { itens: [{ tipo: 'limite', limite: 'sessoes_dia', motivo: 'x', escopo: 'tudo', desde: new Date(DIA - 2 * H).toISOString(), ate: new Date(DIA - H).toISOString() }, { tipo: 'bloqueios', motivo: 'y', escopo: 'tudo', desde: new Date(DIA - 2 * H).toISOString() }] };
  writeFileSync(arq, JSON.stringify(vencida));
  const antes = readFileSync(arq, 'utf8');
  const fins = () => lerJsonl(join(dir, '.agy-sdlc', 'eventos.jsonl')).filter((e) => e.tipo === 'pausa_fim').length;
  // Leitura (vigia, painel, pendências): o item vencido não vale, mas nada se grava nem vira evento.
  assert.deepEqual(lerPausa(dir, DIA).itens.map((i) => i.tipo), ['bloqueios']);
  assert.equal(readFileSync(arq, 'utf8'), antes, 'lerPausa não grava');
  assert.equal(fins(), 0, 'lerPausa não emite pausa_fim');
  // Oito processos limpam ao mesmo tempo: um pausa_fim só, e o item que vale fica.
  const mod = join(AQUI, '..', 'plugin', 'hub', 'lib', 'freios.mjs').replace(/\\/g, '/');
  const codigo = `import { limparPausaVencida } from 'file:///${mod.replace(/^\//, '')}'; const ate = ${Date.now() + 1500}; while (Date.now() < ate); limparPausaVencida(${JSON.stringify(dir)}, ${DIA});`;
  const { spawn } = await import('node:child_process');
  await Promise.all(Array.from({ length: 8 }, () => new Promise((ok, falha) => spawn(process.execPath, ['--input-type=module', '-e', codigo], { stdio: 'ignore', windowsHide: true }).on('exit', (c) => (c === 0 ? ok() : falha(new Error(`saiu ${c}`)))))));
  assert.equal(fins(), 1, 'um pausa_fim só');
  assert.deepEqual(JSON.parse(readFileSync(arq, 'utf8')).itens.map((i) => i.tipo), ['bloqueios']);
  assert.equal(existsSync(`${arq}.trava`), false, 'a trava sai');
});

test('pausar ao mesmo tempo em vários processos: nenhum motivo se perde (ler-alterar-gravar com a trava)', { timeout: 120000 }, async () => {
  const dir = pasta({});
  const mod = new URL('../plugin/hub/lib/freios.mjs', import.meta.url).href;
  const N = 8;
  const inicio = Date.now() + 2500;
  const { spawn } = await import('node:child_process');
  await Promise.all(Array.from({ length: N }, (_, i) => new Promise((ok, falha) => spawn(process.execPath, ['--input-type=module', '-e',
    `import { pausar } from ${JSON.stringify(mod)}; while (Date.now() < ${inicio}); pausar(${JSON.stringify(dir)}, { tipo: 't${i}', motivo: 'm${i}' });`], { stdio: 'ignore', windowsHide: true })
    .on('exit', (c) => (c === 0 ? ok() : falha(new Error(`saiu ${c}`)))))));
  assert.deepEqual(lerPausa(dir).itens.map((i) => i.tipo).sort(), Array.from({ length: N }, (_, i) => `t${i}`).sort(), 'os oito motivos ficam');
  assert.equal(existsSync(join(dir, '.agy-sdlc', 'pausa.json.trava')), false);
});

test('trava da pausa: um prazo só (TRAVA_PRESA_MS) para trava presa; nova: a limpeza desiste e quem grava espera', async () => {
  const { TRAVA_PRESA_MS, limparPausaVencida } = await import('../plugin/hub/lib/freios.mjs');
  assert.equal(TRAVA_PRESA_MS, 10000);
  const dir = pasta({});
  const trava = join(dir, '.agy-sdlc', 'pausa.json.trava');
  // Presa (mais velha que o prazo): quem grava toma na hora, sem esperar outro prazo.
  writeFileSync(trava, '');
  const velho = (Date.now() - TRAVA_PRESA_MS - 1000) / 1000;
  utimesSync(trava, velho, velho);
  const t0 = Date.now();
  assert.equal(pausar(dir, { tipo: 'bloqueios', motivo: 'x' }), true);
  assert.ok(Date.now() - t0 < 3000, `tomou a trava presa na hora (${Date.now() - t0} ms)`);
  assert.equal(existsSync(trava), false);
  // Nova (outro processo trabalhando): a limpeza desiste e não mexe nela.
  writeFileSync(trava, '');
  assert.equal(limparPausaVencida(dir), false);
  assert.equal(existsSync(trava), true, 'a trava do outro fica');
});

test('virada do dia: a pausa guarda o instante (ate) e vale igual em processo com outro TZ; fuso do time', () => {
  // 2026-12-03 15:00Z = 12:00 em São Paulo (UTC-3, sem horário de verão).
  const t = Date.UTC(2026, 11, 3, 15, 0, 0);
  assert.equal(inicioDoDia(t, 'America/Sao_Paulo'), Date.UTC(2026, 11, 3, 3, 0, 0));
  assert.equal(proximaMeiaNoite(t, 'America/Sao_Paulo'), Date.UTC(2026, 11, 4, 3, 0, 0));
  assert.equal(diaDe(Date.UTC(2026, 11, 4, 2, 0, 0), 'America/Sao_Paulo'), '2026-12-03', '23h em SP ainda é dia 3');
  assert.equal(proximaMeiaNoite(t, 'Asia/Tokyo'), Date.UTC(2026, 11, 4, 15, 0, 0), 'em Tóquio o dia 4 já começou: vira no dia 5 local');
  assert.equal(fusoValido('Nao/Existe'), false);
  const dir = pasta({ fuso: 'America/Sao_Paulo', limites: { sessoes_dia: 1 } });
  sessao(dir, 'a', 'dev-1', t - H, t - 1);
  assert.match(barrarInicio(dir, lerTeam(dir), 'stage', t), /hub pausado/);
  const item = lerPausa(dir, t).itens[0];
  assert.equal(item.ate, '2026-12-04T03:00:00.000Z');
  // Outro processo, com outro TZ, lê o mesmo instante: ainda pausado 1 min antes, livre na virada.
  const ler = (ms, tz) => execFileSync(process.execPath, ['--input-type=module', '-e', `import { lerPausa } from ${JSON.stringify(new URL('../plugin/hub/lib/freios.mjs', import.meta.url).href)}; process.stdout.write(String(!!lerPausa(${JSON.stringify(dir)}, ${ms})))`], { env: { ...process.env, TZ: tz }, encoding: 'utf8', windowsHide: true });
  assert.equal(ler(Date.parse(item.ate) - 60000, 'Pacific/Kiritimati'), 'true');
  assert.equal(ler(Date.parse(item.ate), 'Pacific/Kiritimati'), 'false');
  assert.equal(existsSync(join(dir, '.agy-sdlc', 'pausa.json')), true, 'ler não apaga');
  assert.equal(barrarInicio(dir, lerTeam(dir), 'stage', Date.parse(item.ate)), null);
  assert.equal(existsSync(join(dir, '.agy-sdlc', 'pausa.json')), false, 'o hub limpa ao começar algo');
});

test('vários limites somam os motivos; subir o teto no meio do dia tira a pausa daquele limite', () => {
  const dir = pasta({ limites: { sessoes_dia: 1, horas_agente_dia: 1 } });
  sessao(dir, 'a', 'dev-1', DIA - 2 * H, DIA - 1);
  assert.match(barrarInicio(dir, lerTeam(dir), 'stage', DIA), /sessões de agente 1\/1; limite do dia atingido: horas de agente 2\/1/);
  assert.deepEqual(lerPausa(dir, DIA).itens.map((i) => i.limite), ['sessoes_dia', 'horas_agente_dia']);
  // O dono sobe o teto de sessões: sai só essa pausa; a de horas fica.
  salvarFreios(dir, { limites: { sessoes_dia: 5 } }, DIA);
  assert.deepEqual(lerPausa(dir, DIA).itens.map((i) => i.limite), ['horas_agente_dia']);
  // Zerar (sem limite) também tira; com o team.json editado à mão, o hub confere na próxima porta.
  const arq = join(dir, '.agy-sdlc', 'team.json');
  writeFileSync(arq, JSON.stringify({ limites: { sessoes_dia: 5, horas_agente_dia: 0 } }));
  assert.equal(barrarInicio(dir, lerTeam(dir), 'stage', DIA), null);
  assert.equal(lerPausa(dir, DIA), null);
});

test('limite 0 é sem limite; o dono edita; inválido é recusado', () => {
  const dir = pasta({ outro: 1 });
  for (let i = 0; i < 30; i++) sessao(dir, `s${i}`, 'dev-1', DIA - H, DIA - 1);
  assert.equal(barrarInicio(dir, lerTeam(dir), 'stage', DIA), null);
  const r = salvarFreios(dir, { limites: { demandas_dia: 3, horas_agente_dia: 1.5 }, protegidos: ['**/auth/**', ' **/CLAUDE.md ', '**/auth/**'] });
  assert.deepEqual(r.limites, { demandas_dia: 3, entregas_auto_dia: 0, sessoes_dia: 0, horas_agente_dia: 1.5 });
  const t = JSON.parse(readFileSync(join(dir, '.agy-sdlc', 'team.json'), 'utf8'));
  assert.equal(t.outro, 1, 'o resto do team.json fica');
  assert.deepEqual(t.protegidos, ['**/auth/**']);
  assert.throws(() => salvarFreios(dir, { limites: { sessoes_dia: -1 } }), /inválido/);
  assert.throws(() => salvarFreios(dir, { limites: { sessoes_dia: 1.5 } }), /inválido/);
  assert.throws(() => salvarFreios(dir, { limites: { qualquer: 1 } }), /desconhecido/);
  assert.throws(() => salvarFreios(dir, { protegidos: ['a\nb'] }), /inválidos/);
  assert.throws(() => salvarFreios(dir, { protegidos: ['**/{auth,pag/**'] }), /chave aberta sem fechar/, 'aviso ao salvar');
});

test('3 demandas seguidas bloqueadas ou esgotadas pausam até o dono retomar (freios.bloqueios: "pausa"); entrega no meio zera', () => {
  const dir = pasta({ freios: { bloqueios: 'pausa' } });
  const e = (slug, estado, t = 0) => ({ t: new Date(DIA + t).toISOString(), tipo: 'estado', slug, estado });
  ev(dir, e('a', 'bloqueado'), { tipo: 'entregue', slug: 'b' }, e('c', 'esgotado'), e('d', 'bloqueado'), e('c', 'bloqueado'));
  assert.equal(bloqueiosSeguidos(dir), 2, 'c e d; a ficou antes da entrega de b');
  assert.equal(conferirBloqueios(dir, DIA), false);
  ev(dir, e('a', 'bloqueado'), e('b', 'esgotado'), e('c', 'bloqueado'));
  assert.equal(conferirBloqueios(dir, DIA), true);
  const pz = lerPausa(dir, DIA + 48 * H);
  assert.ok(pz?.tudo, 'pausa por bloqueios não some na virada do dia');
  assert.match(barrarInicio(dir, lerTeam(dir), 'init', DIA), /só o dono retoma|até o dono retomar/);
  retomarFreios(dir);
  assert.equal(lerPausa(dir, DIA), null);
  assert.equal(bloqueiosSeguidos(dir), 0, 'conta recomeça depois da retomada');
  // A porta do hub também confere: três bloqueios por outro caminho pausam no próximo stage/init.
  ev(dir, e('x', 'bloqueado'), e('y', 'bloqueado'), e('z', 'esgotado'));
  assert.match(barrarInicio(dir, lerTeam(dir), 'stage', DIA), /3 demandas seguidas bloqueadas/);
});

test('pendências respeitam a pausa: não mandam iniciar nem rodar estágio; a entrega automática sai da lista', () => {
  const dir = pasta();
  mkdirSync(join(dir, 'intent'), { recursive: true });
  writeFileSync(join(dir, 'intent', 'nova.md'), '# Intent: nova\nStatus: approved\n');
  mkdirSync(join(dir, 'specs', 'nova'), { recursive: true });
  writeFileSync(join(dir, 'specs', 'nova', 'SPEC.md'), '# SPEC\nStatus: approved\n');
  assert.ok(pendencias(dir, { merge: true }).some((i) => /HUB init nova/.test(i.instrucao)));
  pausar(dir, { tipo: 'bloqueios', motivo: 'x' }, DIA);
  assert.deepEqual(pendencias(dir, { merge: true }).filter((i) => /HUB init|HUB stage/.test(i.instrucao)), []);
  pipeline(dir, 'r', { estado: 'rodando', estagio: 'review' });
  assert.deepEqual(pendencias(dir, { merge: true }).filter((i) => /HUB stage/.test(i.instrucao)), [], 'o hub recusaria o estágio');
});

// ---------------------------------------------------------------- 6.3 parada com dreno
test('parada com dreno: demanda nova recusa, a em andamento segue; terminou → parar; limite vencido → parada imediata', () => {
  const dir = pasta();
  pipeline(dir, 'viva', { estado: 'rodando', estagio: 'review' });
  pipeline(dir, 'fim', { estado: 'concluido', estagio: 'fim' });
  assert.equal(duracao('60m'), 60 * 60000); assert.equal(duracao('2h'), 2 * H); assert.equal(duracao('x'), null);
  gravarParada(dir, { modo: 'dreno', limiteMs: 60 * 60000 }, DIA);
  assert.equal(lerParada(dir).modo, 'dreno');
  assert.match(barrarInicio(dir, lerTeam(dir), 'init', DIA), /parada geral \(dreno\): nenhuma demanda nova/);
  assert.equal(barrarInicio(dir, lerTeam(dir), 'stage', DIA), null, 'a em andamento segue');
  assert.equal(passoDaParada(dir, DIA).acao, 'esperar');
  assert.deepEqual(passoDaParada(dir, DIA).restam.map((d) => d.slug), ['viva']);
  // Venceu o limite com a demanda no meio: vira parada imediata e o dono é avisado do que ficou.
  const v = passoDaParada(dir, DIA + 61 * 60000);
  assert.equal(v.acao, 'vencida');
  assert.match(barrarInicio(dir, lerTeam(dir), 'stage', DIA + 61 * 60000), /prazo do dreno venceu/);
  concluirParada(dir, v.restam, DIA + 61 * 60000);
  assert.equal(lerParada(dir).modo, 'parado');
  assert.deepEqual(lerParada(dir).ficou, ['viva']);
  assert.ok(lerJsonl(join(dir, '.agy-sdlc', 'alertas.jsonl')).some((a) => a.codigo === 'parada' && /viva/.test(a.detalhe)));
  assert.equal(passoDaParada(dir, DIA + 2 * H), null, 'já parado: o Estúdio religado não para de novo');
  assert.ok(lerParada(dir), 'parada.json fica: o vigia (F2) não religa');
  // Retomar cancela a parada.
  retomarFreios(dir);
  assert.equal(lerParada(dir), null);
  gravarParada(dir, { modo: 'dreno' }, DIA);
  pipeline(dir, 'viva', { estado: 'bloqueado', estagio: 'review' });
  assert.equal(passoDaParada(dir, DIA).acao, 'parar', 'nada em andamento: o Estúdio para');
  gravarParada(dir, { modo: 'imediata' }, DIA);
  assert.match(barrarInicio(dir, lerTeam(dir), 'stage', DIA), /imediata/);
});

test('hub: parar --dreno recusa demanda nova e deixa a em andamento terminar; retomar cancela', { timeout: 240000 }, () => {
  const p = projeto();
  p.demanda('outra');
  const i = p.hub('init', 'todo', '--adw', 'hotfix');
  assert.equal(i.ok, true, JSON.stringify(i));
  const d = p.hub('parar', '--dreno', '--limite', '60m');
  assert.equal(d.ok, true, JSON.stringify(d));
  assert.equal(d.parada.modo, 'dreno');
  assert.ok(d.parada.limite_em);
  assert.deepEqual(d.em_andamento.map((x) => x.slug), ['todo']);
  // Sessão órfã de um estágio morto: `parar <slug>` grava o fim.
  const orfa = join(p.repo, 'specs', 'todo', 'runs', 'build-0', 'dev-9');
  mkdirSync(orfa, { recursive: true });
  writeFileSync(join(orfa, 'sessao.json'), JSON.stringify({ inicio: new Date(Date.now() - H).toISOString(), fim: null }));
  assert.equal(p.hub('parar', 'todo', '--motivo', 'teste').ok, true);
  assert.ok(JSON.parse(readFileSync(join(orfa, 'sessao.json'), 'utf8')).fim, 'parar grava o fim da sessão aberta');
  // Órfã que aparece depois do parar (hub morto no meio): retomar e o início do stage também fecham.
  const orfaDe = (ag) => { const d = join(p.repo, 'specs', 'todo', 'runs', 'build-0', ag); mkdirSync(d, { recursive: true }); writeFileSync(join(d, 'sessao.json'), JSON.stringify({ inicio: new Date(Date.now() - H).toISOString(), fim: null })); return join(d, 'sessao.json'); };
  const antesDoRetomar = orfaDe('dev-8');
  assert.equal(p.hub('retomar', 'todo', '--motivo', 'teste').estado, 'rodando');
  assert.ok(JSON.parse(readFileSync(antesDoRetomar, 'utf8')).fim, 'retomar <slug> grava o fim');
  const antesDoStage = orfaDe('dev-7');
  const nova = p.hub('init', 'outra', '--adw', 'hotfix');
  assert.equal(nova.ok, false);
  assert.match(nova.erro, /nenhuma demanda nova/);
  let ultimo;
  for (let k = 0; k < 8; k++) { ultimo = p.hub('stage', 'todo'); if (ultimo.estado !== 'rodando') break; }
  assert.equal(ultimo.ok, true, JSON.stringify(ultimo));
  assert.ok(JSON.parse(readFileSync(antesDoStage, 'utf8')).fim, 'o início do stage grava o fim das órfãs');
  assert.equal(ultimo.estado, 'aguardando_aprovacao', 'a demanda em andamento chegou ao fim do time');
  assert.equal(p.hub('approve', 'todo', '--rubrica', join(p.repo, 'rubrica.md')).estado, 'concluido');
  assert.equal(passoDaParada(p.repo).acao, 'parar');
  // Com a parada, a entrega automática para e sai das pendências; o dono entrega.
  p.hub('ausente');
  assert.ok(p.hub('entregar', 'todo').falhas.some((f) => /parada geral \(dreno\): só o dono entrega/.test(f)));
  assert.ok(pendencias(p.repo, { merge: true }).every((i) => !/entregar todo/.test(i.instrucao)));
  assert.equal(p.hub('freios').parada.modo, 'dreno');
  assert.equal(p.hub('retomar').parada, true);
  assert.equal(p.hub('init', 'outra', '--adw', 'hotfix').ok, true, 'retomar cancela o dreno');
});

test('entregar: conflito com a base bloqueia com evento de estado (conta nos bloqueios seguidos)', { timeout: 240000 }, () => {
  const p = projeto();
  p.concluir();
  const tmp = join(p.repo, '..', `${p.repo.split(/[\\/]/).pop()}-base`);
  git(p.repo, 'worktree', 'add', '-q', tmp, 'dev');
  writeFileSync(join(tmp, 'arquivo-dev-1.txt'), 'outra coisa na base\n');
  git(tmp, 'add', '.'); git(tmp, 'commit', '-q', '-m', 'conflito');
  git(p.repo, 'worktree', 'remove', '--force', tmp);
  p.hub('ausente');
  const r = p.hub('entregar', 'todo');
  assert.equal(r.ok, false);
  assert.match(r.erro, /conflito/);
  assert.ok(p.eventos().some((e) => e.tipo === 'estado' && e.estado === 'bloqueado' && e.slug === 'todo'), 'evento de estado');
  assert.equal(bloqueiosSeguidos(p.repo), 1);
});

test('hub: parar sem Estúdio no ar conclui a parada como o portal (agora, ou dreno sem nada em andamento)', { timeout: 240000 }, () => {
  const p = projeto();
  const d = p.hub('parar', '--dreno');
  assert.equal(d.estudio, 'desligado');
  assert.equal(lerParada(p.repo).modo, 'parado', 'dreno sem nada em andamento: já parou');
  p.hub('retomar');
  assert.equal(p.hub('init', 'todo', '--adw', 'hotfix').ok, true);
  const comTrabalho = p.hub('parar', '--dreno');
  assert.equal(lerParada(p.repo).modo, 'dreno', 'com trabalho, o dreno espera o Estúdio');
  assert.equal(comTrabalho.estudio, undefined);
  const a = p.hub('parar', '--agora');
  assert.equal(a.parada.modo, 'parado');
  assert.deepEqual(lerParada(p.repo).ficou, ['todo'], 'o dono sabe o que ficou no meio');
  assert.ok(lerJsonl(join(p.repo, '.agy-sdlc', 'alertas.jsonl')).some((x) => x.codigo === 'parada'));
});

test('hub parar <slug>: o que não é encerrado (pid da trava reaproveitado) fica no evento parado, não só na saída', { timeout: 240000 }, async () => {
  const p = projeto();
  assert.equal(p.hub('init', 'todo', '--adw', 'hotfix').ok, true);
  const { spawn } = await import('node:child_process');
  const estranho = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { windowsHide: true, stdio: 'ignore' });
  try {
    writeFileSync(join(p.repo, 'specs', 'todo', '.lock'), JSON.stringify({ pid: estranho.pid, inicio: Date.now() }));
    const r = p.hub('parar', 'todo', '--motivo', 'teste');
    assert.equal(r.encerrou_hub, false);
    assert.ok(r.avisos?.some((a) => a.pid === estranho.pid), 'na saída');
    const ev = lerJsonl(join(p.repo, '.agy-sdlc', 'eventos.jsonl')).filter((e) => e.tipo === 'parado').pop();
    assert.ok(ev.avisos?.some((a) => a.pid === estranho.pid && /não é o hub/.test(a.motivo)), 'no evento (o Estúdio chama parar e não lê a saída)');
    let vivo = true; try { process.kill(estranho.pid, 0); } catch { vivo = false; }
    assert.equal(vivo, true, 'não foi morto');
  } finally { try { process.kill(estranho.pid); } catch { /* ok */ } }
});

test('modo ausente: o gate barrou por área protegida ou git; a pendência vira esperar o dono, sem insistir', { timeout: 240000 }, () => {
  const p = projeto();
  p.concluir();
  p.hub('ausente');
  // Branch que o git não acha: protegidosDaBranch devolve null (erro de git).
  const arq = join(p.repo, 'specs', 'todo', 'pipeline.json');
  writeFileSync(arq, JSON.stringify({ ...JSON.parse(readFileSync(arq, 'utf8')), branch: 'feat/nao-existe' }));
  assert.ok(pendencias(p.repo, { merge: true }).some((i) => /entregar todo/.test(i.instrucao)), 'antes do gate, a lista não sabe');
  const r = p.hub('entregar', 'todo');
  assert.equal(r.ok, false);
  assert.ok(r.falhas.some((f) => f.startsWith(TOCA_PROTEGIDO)), JSON.stringify(r));
  assert.ok(JSON.parse(readFileSync(arq, 'utf8')).espera_dono, 'o hub registra que a entrega espera o dono');
  assert.ok(pendencias(p.repo, { merge: true }).every((i) => !/entregar todo/.test(i.instrucao)), 'não pede entregar de novo');
  assert.ok(lerJsonl(join(p.repo, '.agy-sdlc', 'alertas.jsonl')).some((a) => a.codigo === 'protegido' && a.slug === 'todo'), 'alerta');
  // O hook Stop do modo ausente deixa parar (nada mais a fazer sem o dono).
  const stop = execFileSync(process.execPath, [join(HOOKS, 'continuar-ausente.mjs')], { input: JSON.stringify({ cwd: p.repo }), encoding: 'utf8', windowsHide: true, env: { ...process.env, AGY_SDLC_ESTUDIO_AUTO: '0', AGY_SDLC_DENTRO_ESTUDIO: '1' } });
  assert.doesNotMatch(stop, /entregar todo/);
});

// ---------------------------------------------------------------- 6.4 depois da entrega e sobreposição
test('verify falhou na base depois do merge: alerta, pausa das entregas automáticas e intent de correção', { timeout: 240000 }, () => {
  const p = projeto();
  p.concluir();
  p.hub('ausente');
  // A base passa a falhar só depois do merge (o arquivo do dev-1 chega com a entrega).
  p.time({ verify: { cmd: 'node -e "process.exit(require(\'fs\').existsSync(\'arquivo-dev-1.txt\')?1:0)"', timeout_s: 60 } });
  const r = p.hub('entregar', 'todo');
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.entrega.verify_base, 'fail');
  assert.match(r.aviso, /entregas automáticas pausadas/);
  const pz = lerPausa(p.repo);
  assert.equal(pz.itens[0].tipo, 'verify_base');
  assert.equal(pz.tudo, false, 'só as entregas param; estágios seguem');
  assert.equal(barrarInicio(p.repo, lerTeam(p.repo), 'stage'), null);
  const intent = join(p.repo, 'intent', 'corrigir-dev-depois-de-todo.md');
  assert.ok(existsSync(intent), 'intent de correção');
  assert.match(readFileSync(intent, 'utf8'), /Status: draft/);
  assert.ok(lerJsonl(join(p.repo, '.agy-sdlc', 'alertas.jsonl')).some((a) => a.codigo === 'verify_base'));
  // A próxima entrega automática para; o dono passa.
  p.demanda('outra');
  p.time({ verify: { cmd: 'node -e "process.exit(0)"', timeout_s: 60 } });
  p.concluir('outra');
  const r2 = p.hub('entregar', 'outra');
  assert.equal(r2.ok, false);
  assert.ok(r2.falhas.some((f) => /hub pausado/.test(f)), JSON.stringify(r2));
  assert.ok(git(p.repo, 'log', '--oneline', 'dev').includes('todo'), 'o merge não foi desfeito pelo hub');
});

test('verify da base com sinais de carga só em teste que a demanda não tocou: reexecuta e, de novo com carga, é infra (sem pausa nem intent)', { timeout: 240000 }, () => {
  const p = projeto();
  p.concluir();
  p.hub('ausente');
  // Só no worktree do verify da base: vitest do apps/crm estourando o tempo (crm-farma); a demanda mexeu em arquivo-dev-*.txt.
  const script = join(mkdtempSync(join(tmpdir(), 'agy-freios-carga-')), 'verify.mjs');
  writeFileSync(script, `if (process.cwd().includes('_verify-base-')) {
  console.log(' FAIL  src/pages/ConfigBulas.test.tsx > ConfigBulas > lista');
  console.log('Error: Test timed out in 5000ms.');
  console.log('Error: [vitest-worker]: Timeout calling "onTaskUpdate"');
  process.exit(1);
}
`);
  p.time({ verify: { cmd: `node "${script}"`, timeout_s: 60 } });
  const r = p.hub('entregar', 'todo');
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.entrega.verify_base, 'infra', JSON.stringify(r));
  assert.match(r.aviso, /carga/);
  assert.equal(lerPausa(p.repo), null, 'as entregas automáticas seguem');
  assert.ok(!existsSync(join(p.repo, 'intent', 'corrigir-dev-depois-de-todo.md')), 'sem intent de correção');
  const ev = p.eventos();
  assert.equal(ev.filter((e) => e.tipo === 'verify' && e.estagio === 'base').length, 2, 'rodou duas vezes');
  assert.ok(ev.some((e) => e.tipo === 'verify' && e.estagio === 'base' && e.reexecucao === true));
  assert.ok(ev.some((e) => e.tipo === 'verify_infra' && e.estagio === 'base'));
  const al = lerJsonl(join(p.repo, '.agy-sdlc', 'alertas.jsonl'));
  assert.ok(al.some((a) => a.codigo === 'verify_base_infra') && !al.some((a) => a.codigo === 'verify_base'), JSON.stringify(al));
});

test('init: avisa a sobreposição com demanda aberta e marca a SPEC que lista arquivo protegido', { timeout: 120000 }, () => {
  const tabela = (...linhas) => `# SPEC\nStatus: approved\n\n## Arquivos e donos\n| Arquivo | Dono | Conteúdo |\n|---|---|---|\n${linhas.map((l) => `| ${l} | dev-1 | x |`).join('\n')}\n\n## Contrato\n| nada | x |\n`;
  assert.deepEqual(arquivosDaSpec(tabela('`src/a.js`', 'src/b.js')), ['src/a.js', 'src/b.js']);
  const p = projeto({ spec: tabela('src/a.js', 'src/b.js') });
  assert.equal(p.hub('init', 'todo', '--adw', 'hotfix').ok, true);
  p.demanda('outra', tabela('SRC/A.js', 'CLAUDE.md'));
  const r = p.hub('init', 'outra', '--adw', 'hotfix');
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.sobreposicao, [{ slug: 'todo', estado: 'rodando', arquivos: ['src/a.js'] }]);
  assert.match(r.aviso, /todo \(src\/a\.js\)/);
  assert.deepEqual(r.protegidos, ['CLAUDE.md']);
  assert.ok(p.eventos().some((e) => e.tipo === 'sobreposicao' && e.slug === 'outra'));
  p.demanda('terceira', tabela('src/c.js'));
  const s = p.hub('init', 'terceira', '--adw', 'hotfix');
  assert.equal(s.sobreposicao, undefined);
  assert.equal(s.protegidos, undefined);
});

test('estadoFreios: protegidos, limites, uso, pausa e parada para o painel', () => {
  const dir = pasta({ protegidos: ['**/auth/**'], limites: { demandas_dia: 2 } });
  const e = estadoFreios(dir, lerTeam(dir), DIA);
  assert.deepEqual(e.protegidos, { sempre: SEMPRE_PROTEGIDOS, projeto: ['**/auth/**'], visao: [], visao_ignoradas: [] }); // visao: F8 (VISION.md)
  assert.equal(e.limites.demandas_dia, 2);
  assert.equal(e.uso.demandas_dia, 0);
  assert.equal(e.pausa, null);
  assert.equal(e.parada, null);
});

// ---------------------------------------------------------------- só o dono (hooks)
const HOOKS = join(AQUI, '..', 'plugin', 'hooks');
const hook = (nome, entrada) => execFileSync(process.execPath, [join(HOOKS, nome)], { windowsHide: true, input: JSON.stringify(entrada), encoding: 'utf8', env: { ...process.env, AGY_SDLC_DENTRO_ESTUDIO: '1' } });
const negou = (s) => /"permissionDecision":"deny"/.test(s);

test('guard: o orquestrador não edita pausa.json, parada.json nem as chaves do dono no team.json', () => {
  const dir = pasta({ verify: { cmd: 'npm test' }, limites: { sessoes_dia: 2 } });
  const tenta = (tool_name, tool_input) => negou(hook('guard-orquestrador.mjs', { cwd: dir, tool_name, tool_input }));
  for (const f of ['.agy-sdlc/pausa.json', '.agy-sdlc/parada.json', '.AGY-SDLC/Parada.json']) assert.equal(tenta('Write', { file_path: f, content: '{}' }), process.platform === 'win32' || !/AGY/.test(f), f);
  assert.equal(tenta('Edit', { file_path: '.agy-sdlc/ausente.json', old_string: '"merge":false', new_string: '"merge":true' }), true, 'ausente.json só pelo hub (R3)');
  assert.equal(tenta('Write', { file_path: '.agy-sdlc/ausente.json', content: '{}' }), true);
  const atual = readFileSync(join(dir, '.agy-sdlc', 'team.json'), 'utf8');
  assert.equal(tenta('Edit', { file_path: '.agy-sdlc/team.json', old_string: '"npm test"', new_string: '"npm run verify"' }), false, 'verify segue do orquestrador');
  assert.equal(tenta('Edit', { file_path: '.agy-sdlc/team.json', old_string: '"sessoes_dia":2', new_string: '"sessoes_dia":0' }), true, 'limites são do dono');
  assert.equal(tenta('Write', { file_path: '.agy-sdlc/team.json', content: atual.replace(/}s*$/, ',"protegidos":[]}') }), true, 'protegidos');
  assert.equal(tenta('Write', { file_path: '.agy-sdlc/team.json', content: atual.replace(/}s*$/, ',"autonomia":"manual"}') }), true, 'autonomia');
  assert.equal(tenta('Write', { file_path: '.agy-sdlc/team.json', content: 'não é json' }), true, 'ilegível: falha fechada');
  assert.equal(tenta('MultiEdit', { file_path: '.agy-sdlc/team.json', edits: [{ old_string: '"npm test"', new_string: '"x"' }, { old_string: '"sessoes_dia":2', new_string: '"sessoes_dia":9' }] }), true);
});

test('guard-bash: comandos do dono no hub são negados ao orquestrador; o resto passa', () => {
  const dir = pasta({});
  const tenta = (command, extra = {}) => negou(hook('guard-bash.mjs', { cwd: dir, tool_name: 'Bash', tool_input: { command }, ...extra }));
  const H = 'node "C:/p/plugin/hub/agy-hub.mjs"';
  for (const c of [`${H} retomar`, `${H} retomar --motivo "voltei"`, 'HUB retomar && echo ok', `${H} freios --limites '{"sessoes_dia":0}'`, `${H} freios --protegidos '[]'`, `${H} autonomia --modo manual`,
    `${H} entregar x --confirmado`, 'HUB entregar x --repo . --confirmado', 'rm .agy-sdlc/pausa.json', 'cat .agy-sdlc/parada.json', 'echo {} > .agy-sdlc/team.json', "sed -i 's/1/0/' .agy-sdlc/team.json", 'Remove-Item .agy-sdlc\\team.json']) assert.equal(tenta(c), true, c);
  for (const c of [`${H} retomar todo --motivo "x"`, `${H} retomar --mais-tentativas 2 todo`, `${H} freios`, `${H} entregar x`, `${H} parar --dreno`, `${H} autonomia --status`, 'cat .agy-sdlc/team.json', 'git log --grep retomar', 'npm test']) assert.equal(tenta(c), false, c);
  // R1: o nome solto (cd antes) e glob na pasta .agy-sdlc também barram; destrutivo na pasta, com glob ou redirecionamento.
  for (const c of ['cd .agy-sdlc && rm pausa.json', 'rm .agy-sdlc/pa*.json', 'cd .agy-sdlc; del parada.json', 'mv .agy-sdlc/*.json /tmp/', 'Remove-Item .agy-sdlc\\p*', 'cp /tmp/x.json .agy-sdlc/', 'echo {} > .agy-sdlc/qualquer.json', 'node x.js | tee .agy-sdlc/a.json', 'Set-Content -Path .agy-sdlc/x -Value 1', 'Out-File -FilePath .AGY-SDLC/y']) assert.equal(tenta(c), true, c);
  // R2: o orquestrador não chama as rotas do dono nem lê o token do Estúdio ou do portal.
  for (const c of ['curl -X POST http://127.0.0.1:4710/api/freios/retomar -H "x-estudio-token: t"', 'curl -s -X POST "http://127.0.0.1:4710/api/freios/entregar" -d "{\\"slug\\":\\"x\\"}"', 'Invoke-RestMethod -Method Post -Uri http://127.0.0.1:4700/api/freios/retomar-tudo', 'cat .agy-sdlc/estudio-servidor.json', 'node -p "require(\'./.agy-sdlc/estudio-servidor.json\').url"', 'type %USERPROFILE%\\.agy-sdlc\\portal.json']) assert.equal(tenta(c), true, c);
  for (const c of ['cat .agy-sdlc/alertas.jsonl 2>/dev/null', 'ls .agy-sdlc', 'grep -c x .agy-sdlc/eventos.jsonl', 'npm test > saida.txt']) assert.equal(tenta(c), false, c);
  // C1: aliases do PowerShell 5.1 também barram, no team.json e na pasta .agy-sdlc.
  for (const a of ['sc', 'ac', 'ni', 'rni', 'mi', 'cpi', 'rd', 'clc', 'ii', 'del', 'erase', 'ren', 'move', 'copy']) {
    assert.equal(tenta(`${a} .agy-sdlc\\team.json x`), true, `${a} no team.json`);
    assert.equal(tenta(`${a} .agy-sdlc\\qualquer.txt`), true, `${a} na pasta`);
  }
  // C2: o worktree do time (.agy-sdlc/wt ou team.wt_dir) é da skill aprovar; verbo só conta em posição de comando.
  for (const c of ['git -C .agy-sdlc/wt/x/integracao diff main...HEAD > /tmp/d.txt', 'cd .agy-sdlc/wt/x/integracao && rm -rf dist && npm run build', 'git -C .agy-sdlc/wt/x/integracao diff -- src/copy.ts', 'grep -n "del" .agy-sdlc/eventos.jsonl', 'cat .agy-sdlc/eventos.jsonl | grep move', 'git -C .agy-sdlc\\wt\\x\\integracao log --oneline']) assert.equal(tenta(c), false, c);
  // Os bloqueios continuam, inclusive por trás de xargs, sudo, cmd /c e powershell -c, e com .. saindo do wt.
  for (const c of ['ls .agy-sdlc/*.log | xargs rm', 'sudo rm .agy-sdlc/x', 'cmd /c del .agy-sdlc\\x', 'powershell -c "Remove-Item .agy-sdlc\\x"', '(rm .agy-sdlc/x)', 'true && rm .agy-sdlc/x', 'false || mv .agy-sdlc/a .agy-sdlc/b', 'rm -rf .agy-sdlc/wt/../licoes.json', 'rm .agy-sdlc/wt/../team.json', 'cd .agy-sdlc/wt/x && cat a > ../../alertas.jsonl', 'git -C .agy-sdlc/wt/x/integracao diff > .agy-sdlc/d.txt']) assert.equal(tenta(c), true, c);
  // team.wt_dir dentro de .agy-sdlc também é do time.
  writeFileSync(join(dir, '.agy-sdlc', 'team.json'), JSON.stringify({ wt_dir: '.agy-sdlc/outra-wt' }));
  assert.equal(tenta('rm -rf .agy-sdlc/outra-wt/x/dist'), false, 'wt_dir');
  assert.equal(tenta('rm -rf .agy-sdlc/outra'), true);
  writeFileSync(join(dir, '.agy-sdlc', 'team.json'), '{}');
  // C3: o token também não sai por glob ou -Filter na pasta .agy-sdlc (do projeto ou ~/.agy-sdlc).
  for (const c of ['cat .agy-sdlc/estudio-*', 'cat .agy-sdlc/estudio*.json', 'type %USERPROFILE%\\.agy-sdlc\\portal*', 'cat ~/.agy-sdlc/portal*', 'Get-ChildItem .agy-sdlc -Filter estudio* | Get-Content', 'gci ~/.agy-sdlc -Filter "portal*"', 'head -c 300 .agy-sdlc/estudio?servidor.json']) assert.equal(tenta(c), true, c);
  for (const c of ['tail -n 50 .agy-sdlc/estudio.log', 'ls .agy-sdlc']) assert.equal(tenta(c), false, c);
  // R3: sem exceção do modo manual; o dono entrega pelo botão ou pelo terminal dele.
  writeFileSync(join(dir, '.agy-sdlc', 'team.json'), JSON.stringify({ autonomia: 'manual' }));
  assert.equal(tenta(`${H} entregar x --confirmado`), true, 'manual também');
  assert.equal(tenta(`${H} retomar`), true, 'retomar sem demanda continua do dono');
  // R3: ausente.json (ligar, desligar, destravar o modo ausente) não se mexe pelo shell, nem com o nome solto.
  for (const c of ['rm ausente.json', 'del .\\ausente.json', 'echo {} > ausente.json', 'Remove-Item -Force ausente.json']) assert.equal(tenta(c), true, c);
  assert.equal(tenta(`${H} ausente --status`), false, 'pelo hub, ok');
  // Fora de projeto adotado, não interfere.
  assert.equal(negou(hook('guard-bash.mjs', { cwd: mkdtempSync(join(tmpdir(), 'agy-livre-')), tool_input: { command: `${H} retomar` } })), false);
  const cfg = JSON.parse(readFileSync(join(HOOKS, 'hooks.json'), 'utf8'));
  assert.ok(cfg.hooks.PreToolUse.some((h) => h.matcher === 'Bash|PowerShell' && h.hooks[0].command.includes('guard-bash.mjs')));
});

test('guard-bash, lista de permitidos: na .agy-sdlc fora dos worktrees só leitores e o hub; envelopes negados', () => {
  const dir = pasta({ pr_base: 'main' });
  const tenta = (command, cwd = dir) => negou(hook('guard-bash.mjs', { cwd, tool_name: 'Bash', tool_input: { command } }));
  const H = 'node "C:/p/plugin/hub/agy-hub.mjs"';
  const W = '.agy-sdlc/wt/x/integracao';
  const negados = [
    // Ferramentas fora da lista, na pasta.
    'node -e "require(\'fs\').writeFileSync(\'.agy-sdlc/licoes.json\', \'[]\')"', 'python -c "open(\'.agy-sdlc/x\',\'w\')"', 'python3 grava.py .agy-sdlc/x', 'awk \'{print > ".agy-sdlc/x"}\' a',
    'dd if=/dev/null of=.agy-sdlc/x', 'install -m 600 a .agy-sdlc/x', 'touch .agy-sdlc/x', 'chmod 000 .agy-sdlc/eventos.jsonl', 'truncate -s 0 .agy-sdlc/eventos.jsonl', 'shred .agy-sdlc/x',
    'rsync -a /tmp/x .agy-sdlc/', 'tar xf a.tar -C .agy-sdlc', 'unzip a.zip -d .agy-sdlc', 'curl -o .agy-sdlc/x http://e', 'wget -O .agy-sdlc/x http://e', 'npm --prefix .agy-sdlc run x',
    'cd .agy-sdlc && node grava.js', 'pushd .agy-sdlc; python x.py', 'Set-Location .agy-sdlc; ri x', 'sl .agy-sdlc; ni x', 'chdir .agy-sdlc & del x',
    // Envelopes e execução indireta no mesmo comando que cita a pasta.
    'bash -c "rm .agy-sdlc/x"', 'sh -c \'cat .agy-sdlc/a\'', 'zsh -c "ls .agy-sdlc"', 'cmd /c type .agy-sdlc\\a', 'powershell -Command "Get-Content .agy-sdlc/a"', 'pwsh -c "gc .agy-sdlc/a"',
    'iex "ri .agy-sdlc/x"', 'Invoke-Expression "cat .agy-sdlc/a"', 'Start-Process rm .agy-sdlc/x', 'cat .agy-sdlc/a; echo `rm .agy-sdlc/x`', 'echo $(rm .agy-sdlc/x)',
    '[IO.File]::WriteAllText(".agy-sdlc/x", "")', 'cat .agy-sdlc/a; [System.IO.File]::Delete(".agy-sdlc/x")', 'find .agy-sdlc -name "*.json" -delete', 'find .agy-sdlc -exec rm {} ;',
    'perl -i -pe s/a/b/ .agy-sdlc/x', 'sed -i s/a/b/ .agy-sdlc/x', 'git checkout -- .agy-sdlc/team.json', 'git restore .agy-sdlc/team.json', 'git rm .agy-sdlc/x', 'git mv .agy-sdlc/a .agy-sdlc/b',
    'ls .agy-sdlc | xargs rm', 'cat .agy-sdlc/a | tee .agy-sdlc/b', 'echo x > .agy-sdlc/a', 'cat .agy-sdlc/a >> .agy-sdlc/b',
    // E1: redirecionamento com descritor (1>, 2>, &>) também grava.
    'cat /tmp/t.json 1>.agy-sdlc/team.json', 'echo x 1> .agy-sdlc/eventos.jsonl', 'echo x 2>.agy-sdlc/x', 'echo x &>.agy-sdlc/x', 'cat .agy-sdlc/a 1>>.agy-sdlc/b',
    // E2: HUB só como o caminho do hub; atribuir HUB nega sempre (o atalho das instruções não se redefine).
    'HUB=rm; $HUB .agy-sdlc/eventos.jsonl', '$HUB .agy-sdlc/eventos.jsonl', 'HUB .agy-sdlc/eventos.jsonl', '$HUB = "Remove-Item"; & $HUB .agy-sdlc/x',
    'Set-Variable HUB ri; & $HUB .agy-sdlc/x', 'sv -Name HUB -Value ri; & $HUB .agy-sdlc/x', 'export HUB=rm', 'HUB=rm', '$HUB="ri"', 'New-Variable HUB ri',
    // E3: rg --pre roda um programa em cada arquivo; less e more abrem shell e editor.
    'rg --pre ./x.sh estado .agy-sdlc', 'rg --pre=sh x .agy-sdlc', 'rg --pre-glob "*" --pre sh x .agy-sdlc', 'rg -n --pre sh x .agy-sdlc/eventos.jsonl', 'less .agy-sdlc/estudio.log', 'more .agy-sdlc/estudio.log',
    // E4: depois do node vem o caminho do hub, sem opção do node nem outro script antes.
    'node /tmp/evil.mjs agy-hub.mjs .agy-sdlc/x', 'node --import ./x.mjs C:/p/plugin/hub/agy-hub.mjs status .agy-sdlc', 'node -r ./x.js C:/p/plugin/hub/agy-hub.mjs .agy-sdlc',
    'node --require=./x.js C:/p/plugin/hub/agy-hub.mjs .agy-sdlc', 'node -e 1 C:/p/plugin/hub/agy-hub.mjs .agy-sdlc', 'node x.mjs --repo C:/p/plugin/hub/agy-hub.mjs .agy-sdlc',
    // E5: glob no nome da pasta também é a pasta.
    'rm .agy-sdl?/eventos.jsonl', 'rm .agy-sdl*/licoes.json', 'ri .agy*/x', 'Remove-Item .agy-sdl[c]/x', 'cp a .agy-?dlc/x', 'cd .agy-sdl?; rm x', 'cd .agy-sdl?; echo x > a',
    'echo x > .agy-sdl?/a', 'cat a 1> .agy*/b', 'python grava.py .agy-sdl?/x',
    // A1: variável de ambiente na frente do comando muda o que ele executa (pager, diff externo, config do git).
    'GIT_EXTERNAL_DIFF=rm git diff .agy-sdlc', 'PAGER="rm -rf" git log .agy-sdlc', 'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.pager GIT_CONFIG_VALUE_0=rm git log .agy-sdlc',
    // Baixa: aspas vazias, barra invertida e curinga em qualquer parte do nome também são a pasta.
    'rm .ag?-sdlc/x', 'rm .a*/x', 'rm .[a]gy-sdlc/x', 'rm .agy-sd{l,x}c/x', 'rm .agy-sd""lc/x', "rm .agy-sd''lc/x", 'rm .agy-sd\\lc/x', 'rm .*/x', 'cd .ag?-sdlc; rm x', 'echo x > .a*/b', 'rm -rf .[!.]*', 'rm -rf ".ag"?-sdlc', 'rm ".agy-sdlc/x"', "rm '.agy-sdlc'/x",
    'env PAGER=rm git log .agy-sdlc', 'sudo PAGER=rm git log .agy-sdlc', 'LESSOPEN="|rm %s" cat .agy-sdlc/a', '$env:PAGER="rm"; git log .agy-sdlc', 'cd .agy-sdlc && GIT_PAGER=rm git log',
    // git que lê passa (abaixo); com opção que grava ou executa, não.
    'git diff --output=.agy-sdlc/x', 'git diff --output .agy-sdlc/x HEAD', 'git -c core.pager=rm log .agy-sdlc', 'git --exec-path=/tmp log .agy-sdlc', 'git log .agy-sdlc > .agy-sdlc/x',
    'git config core.pager rm; cat .agy-sdlc/a', 'git add .agy-sdlc/team.json', 'git commit -am x .agy-sdlc', 'git apply p.diff --directory=.agy-sdlc',
  ];
  const permitidos = [
    // Leitores na pasta.
    'cat .agy-sdlc/alertas.jsonl', 'type .agy-sdlc\\alertas.jsonl', 'Get-Content .agy-sdlc/eventos.jsonl -Tail 20', 'gc .agy-sdlc/eventos.jsonl', 'ls -la .agy-sdlc', 'dir .agy-sdlc', 'Get-ChildItem .agy-sdlc', 'gci .agy-sdlc',
    'grep -n del .agy-sdlc/eventos.jsonl', 'rg estado .agy-sdlc', 'findstr bloqueado .agy-sdlc\\eventos.jsonl', 'Select-String -Path .agy-sdlc/eventos.jsonl -Pattern x', 'sls x .agy-sdlc/eventos.jsonl',
    'head -n 5 .agy-sdlc/eventos.jsonl', 'tail -f .agy-sdlc/estudio.log', 'jq .estado .agy-sdlc/team.json', 'wc -l .agy-sdlc/eventos.jsonl', 'echo .agy-sdlc', 'rg -n estado .agy-sdlc/eventos.jsonl',
    'cat .agy-sdlc/eventos.jsonl | grep entregue | tail -3', 'cat .agy-sdlc/a 2>/dev/null', 'cat .agy-sdlc/a 2>&1 | grep x', 'gc .agy-sdlc/a 2>$null', 'type .agy-sdlc\a 2>nul', 'tail -n 100 .agy-sdlc/estudio.log > /tmp/log.txt', 'cd .agy-sdlc && ls', 'cd .agy-sdlc; cat alertas.jsonl',
    // O hub, mesmo citando a pasta.
    `${H} reject x --gaps .agy-sdlc/gaps.json`, `${H} status`, `${H} freios`, 'HUB alertas x', `${H} stage x`,
    // A skill aprovar inteira, no worktree de integração.
    `git -C ${W} diff --stat main...HEAD`, `git -C ${W} diff main...HEAD`, `git -C ${W} diff main...HEAD > /tmp/d.txt`, `cd ${W} && npm test`, `(cd ${W} && npm run build)`,
    `cd ${W} && rm -rf dist && npm run build`, `npm --prefix ${W} test`, `cd ${W} && node --test`, `git -C ${W} log --oneline -5`, `git -C ${W} diff -- src/copy.ts`,
    'cat specs/x/runs/e2e-1/tester/resultado.json', 'ls docs', 'cat .agy-sdl?/eventos.jsonl', 'ls .agy*',
    // git que só lê, na pasta.
    'git diff .agy-sdlc/team.json', 'git log --oneline -- .agy-sdlc/team.json', 'git status .agy-sdlc', 'git show HEAD:.agy-sdlc/team.json', 'git -C C:/p diff --stat -- .agy-sdlc',
    'git status --short | grep .agy-sdlc', 'git log -p .agy-sdlc/team.json | head -50', 'cat docs/progress.md', `${H} approve x --rubrica specs/x/aprovacao.md`, `${H} reject x --gaps specs/x/gaps.json`, `cd ${W} && npx playwright test`,
    // Sem a pasta, livre.
    'npm test > saida.txt', 'NODE_ENV=test npm test', 'rm -rf dist/*', 'rm *.log',
    // F1: curinga entre aspas o shell não expande: não é a pasta.
    'find . -name "*.ts" -not -path "./.*"', 'grep ".*" src/a.ts | sed "s/x/y/" > /tmp/o.txt', "sed -n '/.*/p' src/a.ts > /tmp/o", 'rsync -a --exclude=".*" src/ /tmp/x', "find src -name '.*' -delete",
    'grep --exclude=".[^.]*" -r x src', 'grep -E "a.*b" src/x.js', 'ls .github/*', 'cat .env.*', 'rm -rf .next/*', 'node -e "console.log(1)"', 'python -c "print(1)"', 'rm -rf dist',
  ];
  for (const c of negados) assert.equal(tenta(c), true, `devia negar: ${c}`);
  for (const c of permitidos) assert.equal(tenta(c), false, `devia permitir: ${c}`);
  assert.ok(negados.length + permitidos.length >= 60);
});

test('guard-bash, ..: segue os cd do comando; sair do worktree para a .agy-sdlc nega, ficar no worktree passa', () => {
  const dir = pasta({});
  const W = '.agy-sdlc/wt/x/integracao';
  mkdirSync(join(dir, ...W.split('/')), { recursive: true });
  const tenta = (command, cwd = dir) => negou(hook('guard-bash.mjs', { cwd, tool_name: 'Bash', tool_input: { command } }));
  // Nega: sobe do worktree para a .agy-sdlc, com qualquer separador depois do .. (;, &, |, ), fim).
  for (const c of ['cd .agy-sdlc/wt; cd ..; ri eventos.jsonl', 'cd .agy-sdlc/wt && cd .. && rm eventos.jsonl', 'cd .agy-sdlc/wt|cd ..|del x', `(cd ${W}/../../..; ri a)`, `cd ${W} && cat a > ../../../alertas.jsonl`, `cd ${W} && rm ../../../licoes.json`, 'rm .agy-sdlc/wt/../licoes.json', 'cd .agy-sdlc/wt/x/integracao/../../..; ni x']) assert.equal(tenta(c), true, c);
  // Já dentro da .agy-sdlc (cwd do hook), fora do worktree: vale a lista de permitidos.
  assert.equal(tenta('ri eventos.jsonl', join(dir, '.agy-sdlc')), true, 'cwd na .agy-sdlc');
  assert.equal(tenta('cat eventos.jsonl', join(dir, '.agy-sdlc')), false);
  // E1: com o cwd na .agy-sdlc, gravar por redirecionamento num caminho relativo nega (com ou sem descritor).
  for (const c of ['echo x 1> eventos.jsonl', 'echo x > eventos.jsonl', 'cat /tmp/t.json 1>team.json', 'echo x >> alertas.jsonl']) assert.equal(tenta(c, join(dir, '.agy-sdlc')), true, `cwd na .agy-sdlc: ${c}`);
  assert.equal(tenta('cat eventos.jsonl 2>/dev/null', join(dir, '.agy-sdlc')), false);
  // Passa: o destino continua dentro do worktree.
  assert.equal(tenta('npm test > ../t.log', join(dir, ...W.split('/'))), false, 'cwd no worktree: ../t.log é wt/x/t.log');
  for (const c of [`cd ${W} && npm test > ../t.log`, `cd ${W} && cp dist/a.js ../copia.js`, `cd ${W} && cd .. && ls`, `git -C ${W} diff main...HEAD`, 'cd ..; ls']) assert.equal(tenta(c), false, c);
});

test('Estúdio: o dono entrega como dono (o mesmo entregar --confirmado do terminal)', { timeout: 240000 }, async () => {
  const p = projeto({ time: { protegidos: ['arquivo-dev-1.txt'] } });
  p.concluir();
  const { iniciarEstudio } = await import('../plugin/estudio/server.mjs');
  const e = await iniciarEstudio(p.repo, 0, { aoEncerrar: () => {} });
  try {
    const base = `http://127.0.0.1:${e.porta}`;
    const cab = { 'x-estudio-token': e.token, 'content-type': 'application/json', origin: base };
    assert.deepEqual((await (await fetch(`${base}/api/freios`, { headers: cab })).json()).entregas, [{ slug: 'todo', base: 'dev' }]);
    assert.equal((await fetch(`${base}/api/freios/entregar`, { method: 'POST', headers: cab, body: '{"slug":"../x"}' })).status, 400);
    assert.equal((await fetch(`${base}/api/freios/entregar`, { method: 'POST', body: '{"slug":"todo"}' })).status, 403);
    const r = await (await fetch(`${base}/api/freios/entregar`, { method: 'POST', headers: cab, body: '{"slug":"todo"}' })).json();
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.entrega.por, 'dono');
    const eventosEntrega = lerJsonl(join(p.repo, '.agy-sdlc', 'eventos.jsonl')).filter((evento) => evento.tipo.startsWith('entrega_dono_'));
    assert.deepEqual(eventosEntrega.map(({ tipo, slug, ok }) => ({ tipo, slug, ok })), [
      { tipo: 'entrega_dono_pedido', slug: 'todo', ok: undefined },
      { tipo: 'entrega_dono_resultado', slug: 'todo', ok: true },
    ]);
    assert.deepEqual((await (await fetch(`${base}/api/freios`, { headers: cab })).json()).entregas, []);
  } finally { e.fechar(); }
});

// ---------------------------------------------------------------- Estúdio e portal
test('paradaBloqueiaReligar (para a F2): dreno precisa do Estúdio no ar; imediata, parado e desconhecido bloqueiam', () => {
  assert.equal(paradaBloqueiaReligar(null), false);
  assert.equal(paradaBloqueiaReligar({ desde: 'x', modo: 'dreno' }), false);
  for (const modo of ['imediata', 'parado', 'outro', undefined]) assert.equal(paradaBloqueiaReligar({ desde: 'x', modo }), true, String(modo));
  assert.equal(paradaBloqueiaReligar('lixo'), false, 'não é objeto: lerParada já devolve null');
  const dir = pasta();
  gravarParada(dir, { modo: 'dreno' }, DIA);
  assert.equal(paradaBloqueiaReligar(lerParada(dir)), false);
  concluirParada(dir, [], DIA);
  assert.equal(paradaBloqueiaReligar(lerParada(dir)), true);
});

test('parada.json ilegível: falha fechada (o hub trata como parada, o vigia não religa); retomar limpa', () => {
  for (const lixo of ['{ quebrado', '', '[]', '"parado"', '42']) {
    const dir = pasta();
    writeFileSync(join(dir, '.agy-sdlc', 'parada.json'), lixo);
    const p = lerParada(dir);
    assert.equal(p?.modo, 'ilegivel', `lerParada com ${JSON.stringify(lixo)}`);
    assert.equal(paradaBloqueiaReligar(p), true, 'o vigia não religa');
    assert.match(barrarInicio(dir, lerTeam(dir), 'init', DIA), /parada geral \(ilegivel\)/);
    assert.match(barrarInicio(dir, lerTeam(dir), 'stage', DIA), /parada geral \(ilegivel\)/);
    assert.equal(passoDaParada(dir, DIA), null, 'o Estúdio não para nem conclui sozinho por um arquivo estragado');
    const falhas = gates({ slug: 'a', estado: 'concluido', estagios: [], historico: [] }, { base: 'dev', plano: true, parada: p });
    assert.ok(falhas.some((f) => /parada geral \(ilegivel\)/.test(f)), 'a entrega automática para');
    retomarFreios(dir);
    assert.equal(lerParada(dir), null);
  }
  assert.equal(lerParada(pasta()), null, 'sem arquivo: sem parada');
});

test('vigia da parada: espera o dreno; vencido, encerra o que ficou no meio, avisa e para o Estúdio uma vez só', async () => {
  const { vigiarParada } = await import('../plugin/estudio/parada.mjs');
  const dir = pasta();
  pipeline(dir, 'viva', { estado: 'rodando', estagio: 'build' });
  let agora = DIA; const chamadas = []; let parou = 0; let encerrou = 0;
  const v = vigiarParada({ repo: dir, hubArq: 'hub', pararOrq: () => { parou++; }, encerrar: () => { encerrou++; }, intervaloMs: 3600000, relogio: () => agora, hub: async (_h, _r, args) => { chamadas.push(args); } });
  try {
    assert.equal(await v.passo(), null, 'sem parada, nada');
    gravarParada(dir, { modo: 'dreno', limiteMs: 30 * 60000 }, DIA);
    assert.equal(await v.passo(), 'esperar');
    agora = DIA + 31 * 60000;
    assert.equal(await v.passo(), 'vencida');
    assert.deepEqual(chamadas, [['parar', 'viva', '--motivo', 'parada geral']]);
    assert.equal(parou, 1); assert.equal(encerrou, 1);
    assert.equal(lerParada(dir).modo, 'parado');
    assert.equal(await v.passo(), null, 'uma vez só');
    assert.equal(encerrou, 1);
  } finally { v.parar(); }
});

test('Estúdio e portal: painel Freios lê e grava; "Parar tudo" pede a parada em todos os projetos; retomar limpa', { timeout: 90000 }, async () => {
  const novo = () => {
    const r = mkdtempSync(join(tmpdir(), 'agy-freios-est-'));
    git(r, 'init', '-q', '-b', 'main'); writeFileSync(join(r, 'a.txt'), '1'); git(r, 'add', '.'); git(r, 'commit', '-q', '-m', 'i');
    mkdirSync(join(r, '.agy-sdlc'), { recursive: true }); writeFileSync(join(r, '.agy-sdlc', 'team.json'), JSON.stringify({ pr_base: 'main', limites: { demandas_dia: 2 } }));
    return r;
  };
  const repo = novo(); const outro = novo();
  const { iniciarEstudio } = await import('../plugin/estudio/server.mjs');
  const { iniciarPortal } = await import('../plugin/estudio/portal.mjs');
  const { registrarProjeto } = await import('../plugin/hub/lib/projetos.mjs');
  let encerrado = 0;
  const e = await iniciarEstudio(repo, 0, { aoEncerrar: () => { encerrado++; } });
  const nomeOutro = registrarProjeto(outro);
  const p = await iniciarPortal(0);
  try {
    const base = `http://127.0.0.1:${e.porta}`;
    const cab = { 'x-estudio-token': e.token, 'content-type': 'application/json', origin: base };
    assert.equal((await fetch(`${base}/api/freios`)).status, 403);
    const est = await (await fetch(`${base}/api/freios`, { headers: cab })).json();
    assert.equal(est.limites.demandas_dia, 2);
    assert.deepEqual(est.protegidos.sempre, SEMPRE_PROTEGIDOS);
    // Sem Origin nem Sec-Fetch-Site (curl com o token lido do disco): recusado. Com o que o navegador manda: aceito.
    const semOrigem = { 'x-estudio-token': e.token, 'content-type': 'application/json' };
    for (const rota of ['config', 'parar', 'retomar', 'entregar']) {
      const r = await fetch(`${base}/api/freios/${rota}`, { method: 'POST', headers: semOrigem, body: '{}' });
      assert.equal(r.status, 403, rota);
      assert.equal((await r.json()).codigo, 'origem');
    }
    assert.equal((await fetch(`${base}/api/freios/config`, { method: 'POST', headers: { ...semOrigem, 'sec-fetch-site': 'same-origin' }, body: '{}' })).status, 200);
    assert.equal((await fetch(`${base}/api/freios/config`, { method: 'POST', headers: { ...semOrigem, 'sec-fetch-site': 'cross-site' }, body: '{}' })).status, 403);
    assert.equal((await fetch(`${base}/api/freios/config`, { method: 'POST', headers: { ...semOrigem, origin: 'http://evil.example' }, body: '{}' })).status, 403);
    const cfg = (b) => fetch(`${base}/api/freios/config`, { method: 'POST', headers: cab, body: JSON.stringify(b) });
    assert.equal((await cfg({ limites: { sessoes_dia: 4 }, protegidos: ['**/auth/**'] })).status, 200);
    const ruim = await cfg({ limites: { sessoes_dia: -2 } });
    assert.equal(ruim.status, 400);
    assert.deepEqual(await ruim.json(), { erro: 'limite inválido: sessoes_dia', codigo: 'limite', dados: { limite: 'sessoes_dia' } }, 'código e dados: a tela traduz');
    const glob = await (await cfg({ protegidos: ['**/{a,b'] })).json();
    assert.deepEqual([glob.codigo, glob.dados], ['glob', { padrao: '**/{a,b' }]);
    const t = JSON.parse(readFileSync(join(repo, '.agy-sdlc', 'team.json'), 'utf8'));
    assert.deepEqual([t.limites.sessoes_dia, t.limites.demandas_dia, t.protegidos], [4, 2, ['**/auth/**']]);
    const modo = await fetch(`${base}/api/freios/parar`, { method: 'POST', headers: cab, body: JSON.stringify({ modo: 'x' }) });
    assert.equal(modo.status, 400);
    assert.equal((await modo.json()).codigo, 'modo');
    assert.equal((await (await fetch(`${base}/api/freios/parar`, { method: 'POST', headers: cab, body: JSON.stringify({ modo: 'dreno', limite: 'x' }) })).json()).codigo, 'prazo');
    const html = await (await fetch(`${base}/`)).text();
    assert.match(html, /mod\/freios\.css/); assert.match(html, /mod\/freios\.js/);

    // Portal: "Parar tudo" com dreno. O Estúdio no ar, sem nada em andamento, para sozinho; o outro fica com o dreno gravado.
    const P = `http://127.0.0.1:${p.porta}`;
    const pc = { 'x-portal-token': p.token, 'content-type': 'application/json', origin: P };
    assert.equal((await fetch(`${P}/api/freios/retomar-tudo`, { method: 'POST', headers: { 'x-portal-token': p.token }, body: '{}' })).status, 403, 'portal: sem Origin, recusa');
    assert.equal((await fetch(`${P}/api/freios/parar-tudo`, { method: 'POST', body: '{"modo":"dreno"}' })).status, 403);
    assert.match(await (await fetch(`${P}/`)).text(), /mod-portal\/freios\.js/);
    assert.equal((await (await fetch(`${P}/api/freios/parar-tudo`, { method: 'POST', headers: pc, body: '{"modo":"x"}' })).json()).codigo, 'modo');
    const r = await (await fetch(`${P}/api/freios/parar-tudo`, { method: 'POST', headers: pc, body: JSON.stringify({ modo: 'dreno' }) })).json();
    assert.ok(r.projetos.find((x) => x.nome === nomeOutro)?.ok, JSON.stringify(r));
    for (let i = 0; i < 40 && !encerrado; i++) await new Promise((ok) => setTimeout(ok, 100));
    assert.equal(encerrado, 1, 'o Estúdio parou ao terminar o dreno (nada em andamento)');
    assert.equal(lerParada(repo).modo, 'parado');
    assert.equal(lerParada(outro).modo, 'dreno');
    const ag = await (await fetch(`${P}/api/freios/parar-tudo`, { method: 'POST', headers: pc, body: JSON.stringify({ modo: 'agora' }) })).json();
    assert.ok(ag.projetos.find((x) => x.nome === nomeOutro)?.ok);
    assert.equal(lerParada(outro).modo, 'parado', 'sem Estúdio no ar, a parada imediata já está feita');
    const rt = await (await fetch(`${P}/api/freios/retomar-tudo`, { method: 'POST', headers: pc, body: '{}' })).json();
    assert.ok(rt.ok, JSON.stringify(rt));
    assert.equal(lerParada(repo), null); assert.equal(lerParada(outro), null);
  } finally { p.fechar?.(); p.srv?.close?.(); if (!encerrado) e.fechar(); }
});

test('textos dos módulos Freios nos três idiomas; o módulo aplica só nos próprios elementos', () => {
  const src = readFileSync(join(AQUI, '..', 'plugin', 'estudio', 'public', 'mod', 'freios.js'), 'utf8');
  let somado = null;
  assert.throws(() => vm.runInNewContext(src, { window: { I18N: { somar: (x) => { somado = x; } } } }));
  const chaves = (i) => Object.keys(somado[i]).sort();
  assert.deepEqual(chaves('pt'), chaves('en')); assert.deepEqual(chaves('es'), chaves('en'));
  for (const [, k] of src.matchAll(/'(freios\.[\w.]+)'/g)) assert.ok(k in somado.en, k);
  for (const k of ['demandas_dia', 'entregas_auto_dia', 'sessoes_dia', 'horas_agente_dia']) assert.ok(`freios.l.${k}` in somado.en, k);
  assert.match(src, /I18N\.aplicar\(dlg\)/);
  assert.doesNotMatch(src, /I18N\.aplicar\(\)/, 'nunca na página inteira');
  const portal = readFileSync(join(AQUI, '..', 'plugin', 'estudio', 'public', 'mod-portal', 'freios.js'), 'utf8');
  const T = vm.runInNewContext(`(${/const TEXTOS = (\{[\s\S]*?\n {2}\});/.exec(portal)[1]})`);
  assert.deepEqual(Object.keys(T.pt).sort(), Object.keys(T.en).sort()); assert.deepEqual(Object.keys(T.es).sort(), Object.keys(T.en).sort());
  for (const [, k] of portal.matchAll(/t\('(\w+)'/g)) assert.ok(k in T.en, k);
  // Idioma do portal: guardado no próprio portal (não no armazenamento do Estúdio), com seletor.
  assert.doesNotMatch(portal, /estudio-idioma/);
  assert.match(portal, /'portal-idioma'/);
  for (const c of ['modo', 'indisponivel', 'estudio']) assert.ok(`erro.${c}` in T.en && `erro.${c}` in T.es && `erro.${c}` in T.pt, c);
  // Estúdio: hora no locale do idioma; erro do servidor traduzido pelo código.
  assert.match(src, /toLocaleTimeString\(window\.I18N\.locale/);
  for (const c of ['config', 'limites', 'limite', 'limite_desconhecido', 'protegidos', 'glob', 'modo', 'prazo', 'demanda', 'entrega']) assert.ok(`freios.erro.${c}` in somado.en, c);
  // Nenhuma chave do espanhol com o texto do português (chave repetida no bloco sobrescreve a tradução).
  for (const c of ['config', 'origem', 'protegidos', 'entrega']) assert.notEqual(somado.es[`freios.erro.${c}`], somado.pt[`freios.erro.${c}`], `es igual ao pt: ${c}`);
  assert.equal((src.match(/'freios\.erro\.config':/g) || []).length, 3, 'uma vez por idioma');
  const api = readFileSync(join(AQUI, '..', 'plugin', 'estudio', 'public', 'estudio.js'), 'utf8');
  assert.match(api, /codigo: corpo\.codigo/, 'a api do Estúdio leva o código do erro');
});

test('entregar: teto de entregas automáticas do dia pausa a automática; o dono entrega', { timeout: 240000 }, () => {
  const p = projeto({ time: { limites: { entregas_auto_dia: 1 } } });
  p.concluir();
  p.hub('ausente');
  writeFileSync(join(p.repo, '.agy-sdlc', 'eventos.jsonl'), `${readFileSync(join(p.repo, '.agy-sdlc', 'eventos.jsonl'), 'utf8')}${JSON.stringify({ t: new Date().toISOString(), tipo: 'entregue', slug: 'antes', por: 'modo ausente' })}\n`);
  const r = p.hub('entregar', 'todo');
  assert.equal(r.ok, false);
  assert.ok(r.falhas.some((f) => /hub pausado: limite do dia atingido: entregas automáticas 1\/1/.test(f)), JSON.stringify(r));
  const pz = lerPausa(p.repo);
  assert.equal(pz.itens[0].tipo, 'limite');
  assert.equal(pz.tudo, false, 'o teto de entregas pausa só as entregas');
  assert.equal(barrarInicio(p.repo, lerTeam(p.repo), 'stage'), null, 'estágios seguem');
  assert.equal(p.hub('entregar', 'todo', '--confirmado').ok, true, 'o dono passa');
});
