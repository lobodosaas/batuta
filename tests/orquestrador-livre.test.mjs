// Modo livre (team.json → autonomia.livre): o dono liga e o orquestrador passa a escrever no código, nos testes e nos worktrees do time.
// O que é do dono (o próprio botão, segredos, freios, estado do hub, push) continua barrado. Desligado, nada muda.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decidirHook } from '../plugin/hub/lib/ponte-tui.mjs';
import { escritaDoOrquestrador, shellDoOrquestrador } from '../plugin/hub/lib/politica-orq.mjs';
import { orquestradorLivre, validarAutonomia } from '../plugin/hub/lib/autonomia.mjs';
import { comandoDoDono } from '../plugin/hooks/dono.mjs';
import { confiar } from '../plugin/hub/lib/confiados.mjs';
import { barraDoAceite } from '../plugin/hub/lib/aceite.mjs';
import { refazerIntegracao } from '../plugin/hub/lib/convergencia.mjs';
import { git, projetoHub } from './projeto-hub.mjs';

const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'plugin');
const HUB = join(PLUGIN, 'hub', 'agy-hub.mjs');
function projeto({ livre = true, conhecido = true } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), 'agy-livre-')).replace(/\\/g, '/');
  for (const d of ['.agy-sdlc', 'specs/x', 'src', 'tests/aceite']) mkdirSync(join(raiz, d), { recursive: true });
  writeFileSync(join(raiz, '.agy-sdlc/team.json'), JSON.stringify({ wt_dir: `../${raiz.split('/').pop()}-wt`, autonomia: { modo: 'escura', ...(livre ? { livre: true } : {}) } }));
  writeFileSync(join(raiz, 'specs/x/SPEC.md'), 'Status: approved\n');
  writeFileSync(join(raiz, 'specs/x/pipeline.json'), JSON.stringify({ slug: 'x', estado: 'rodando', estagio: 'build' }));
  execFileSync('git', ['init', '-q', '-b', 'main', raiz], { windowsHide: true });
  if (conhecido) confiar(raiz);
  return { raiz, wt: `${raiz}-wt/x/integracao` };
}
const ctx = (raiz) => ({ papel: 'orquestrador', cwd: raiz, raiz, leitura: [raiz], escrita: [raiz], mcp: [], rede: [] });
const escreve = (raiz, abs) => decidirHook({ hook_event_name: 'PreToolUse', cwd: raiz, tool_name: 'Write', tool_input: { file_path: abs, content: 'x' } }, ctx(raiz)).decisao;
const roda = (raiz, cmd) => decidirHook({ hook_event_name: 'PreToolUse', cwd: raiz, tool_name: 'Bash', tool_input: { command: cmd } }, ctx(raiz)).decisao;

const DO_CODIGO = ['src/a.ts', 'tests/aceite/menu.test.ts', 'docs/adr/0001.md', 'app.json'];
test('ligado: escreve código, teste e a pasta do time, pela ferramenta e pelo shell', () => {
  const { raiz, wt } = projeto();
  for (const rel of DO_CODIGO) assert.equal(escreve(raiz, `${raiz}/${rel}`), 'permitir', rel);
  assert.equal(escreve(raiz, `${wt}/src/a.ts`), 'permitir', 'pasta de integração');
  for (const cmd of [`git -C "${wt}" merge --no-ff main`, `git -C "${wt}" checkout fb5a045 -- tests/aceite/menu.test.ts`, 'cp a.ts src/b.ts', 'echo x > tests/aceite/menu.test.ts']) assert.equal(roda(raiz, cmd), 'permitir', cmd);
  assert.equal(escritaDoOrquestrador({ abs: join(raiz, 'src/a.ts'), raiz }), null, 'o hook do Claude usa a mesma regra');
});

test('desligado: tudo segue barrado como antes', () => {
  const { raiz, wt } = projeto({ livre: false });
  for (const rel of DO_CODIGO) assert.equal(escreve(raiz, `${raiz}/${rel}`), 'negar', rel);
  assert.equal(escreve(raiz, `${wt}/src/a.ts`), 'negar');
  assert.equal(roda(raiz, 'echo x > tests/aceite/menu.test.ts'), 'negar');
});

test('ligado: o que é do dono continua barrado', () => {
  const { raiz } = projeto();
  for (const rel of ['VISION.md', 'specs/x/pipeline.json', 'specs/x/revisao.json', '.agy-sdlc/pausa.json', '.agy-sdlc/ausente.json', '.agy-sdlc/segredos/x', '.agy-sdlc/intents-aprovados.json']) assert.equal(escreve(raiz, `${raiz}/${rel}`), 'negar', rel);
  assert.equal(escreve(raiz, join(homedir(), '.agy-sdlc', 'confiados.json')), 'negar', 'pasta do hub na casa do dono');
  for (const cmd of ['git push origin main', 'gh pr merge 3', 'echo x > .agy-sdlc/pausa.json', 'node /p/agy-hub.mjs entregar x --confirmado', 'node /p/agy-hub.mjs retomar x --dono']) assert.equal(roda(raiz, cmd), 'negar', cmd);
});

test('ligado: `wt_dir` apontado para o projeto, atalho e alvo ilegível não abrem o que é do dono', () => {
  const { raiz } = projeto();
  const time = join(raiz, '.agy-sdlc/team.json');
  const team = JSON.parse(readFileSync(time, 'utf8'));
  const semDono = { file_path: time, content: JSON.stringify({ ...team, autonomia: { modo: 'escura', livre: true, main: true } }) };
  for (const wt_dir of ['.', '..', '.agy-sdlc', 'specs', 'specs/x', '.agy-sdlc/segredos', './specs/../']) {
    writeFileSync(time, JSON.stringify({ ...team, wt_dir }));
    for (const rel of ['.agy-sdlc/pausa.json', 'specs/x/pipeline.json', 'VISION.md']) {
      assert.equal(escreve(raiz, `${raiz}/${rel}`), 'negar', `${wt_dir} ${rel}`);
      assert.ok(escritaDoOrquestrador({ abs: join(raiz, rel), raiz, ferramenta: 'Bash', shell: true, sempre: true }), `shell ${wt_dir} ${rel}`);
    }
    assert.match(escritaDoOrquestrador({ abs: time, raiz, ferramenta: 'Write', entrada: semDono }) || '', /autonomia/, wt_dir);
  }
  writeFileSync(time, JSON.stringify(team));
  symlinkSync(join(raiz, '.agy-sdlc'), join(raiz, 'src/atalho'));
  assert.equal(escreve(raiz, `${raiz}/src/atalho/pausa.json`), 'negar', 'atalho para a pasta do hub');
  assert.equal(escreve(raiz, `${raiz}/src/b.ts`), 'permitir');
  // `atalho/..` no texto é src/; no disco é a pasta de cima do destino do atalho.
  mkdirSync(join(raiz, 'specs/x/runs'), { recursive: true });
  symlinkSync(join(raiz, 'specs/x/runs'), join(raiz, 'src/runs'));
  assert.equal(escreve(raiz, `${raiz}/src/runs/../pipeline.json`), 'negar', 'atalho seguido de ..');
  assert.equal(roda(raiz, 'p=x; echo 1 > "$p"'), 'negar', 'alvo que não dá para ler');
});

test('o orquestrador não liga o próprio botão: arquivo, comando e hub', () => {
  const { raiz } = projeto({ livre: false });
  const time = join(raiz, '.agy-sdlc/team.json');
  const com = JSON.stringify({ ...JSON.parse(readFileSync(time, 'utf8')), autonomia: { modo: 'escura', livre: true } });
  assert.match(escritaDoOrquestrador({ abs: time, raiz, ferramenta: 'Write', entrada: { content: com } }), /autonomia é do dono/);
  assert.match(comandoDoDono('node /p/agy-hub.mjs autonomia --livre sim'), /do dono/);
  assert.match(shellDoOrquestrador({ cmd: 'node /p/agy-hub.mjs autonomia --livre=sim', raiz }), /do dono/);
  const r = spawnSync(process.execPath, [HUB, 'autonomia', '--livre', 'sim', '--repo', raiz], { windowsHide: true, encoding: 'utf8', cwd: raiz, env: { ...process.env, AGY_SDLC_ORQ: '1' } });
  assert.notEqual(r.status, 0);
  assert.match(r.stdout, /é do dono/);
  assert.equal(JSON.parse(readFileSync(time, 'utf8')).autonomia.livre, undefined);
});

test('projeto que o dono não confirmou nesta máquina (veio num clone) não vale como livre', () => {
  const { raiz } = projeto({ conhecido: false });
  assert.equal(escreve(raiz, `${raiz}/src/a.ts`), 'negar');
});

test('comando do dono e painel: liga e desliga sem mexer no resto da autonomia', async () => {
  const { raiz } = projeto({ livre: false });
  const time = () => JSON.parse(readFileSync(join(raiz, '.agy-sdlc/team.json'), 'utf8'));
  const env = { ...process.env }; delete env.AGY_SDLC_ORQ; delete env.AGY_SDLC_DENTRO_ESTUDIO;
  const cli = (v) => JSON.parse(execFileSync(process.execPath, [HUB, 'autonomia', '--livre', v, '--repo', raiz], { windowsHide: true, encoding: 'utf8', cwd: raiz, env }).trim().split('\n').pop());
  assert.equal(cli('sim').livre, true);
  assert.deepEqual(time().autonomia, { modo: 'escura', livre: true });
  assert.equal(orquestradorLivre(time()), true);
  assert.equal(cli('nao').livre, false);
  assert.equal(orquestradorLivre(time()), false);
  assert.throws(() => cli('talvez'));
  const { configTime, salvarTime } = await import('../plugin/estudio/server.mjs');
  assert.equal(configTime(raiz).autonomia.livre, false);
  salvarTime(raiz, { autonomia: { modo: 'escura', livre: true } });
  assert.equal(configTime(raiz).autonomia.livre, true);
  salvarTime(raiz, { autonomia: { modo: 'plano' } });
  assert.deepEqual([configTime(raiz).autonomia.modo, configTime(raiz).autonomia.livre], ['plano', true], 'trocar o modo não desliga');
  assert.throws(() => validarAutonomia({ modo: 'plano', livre: 'sim' }), /livre/);
});

test('barra de cima: um clique liga e desliga, só pela página do dono, e a tela recebe o estado', { timeout: 90000 }, async () => {
  const { raiz } = projeto({ livre: false });
  rmSync(join(raiz, 'specs/x'), { recursive: true });
  const { iniciarEstudio } = await import('../plugin/estudio/server.mjs');
  const e = await iniciarEstudio(raiz, 0, { aoEncerrar: () => {} });
  const base = `http://127.0.0.1:${e.porta}`;
  const cab = { 'x-estudio-token': e.token, 'content-type': 'application/json' };
  const pedir = (ligar, extra = { origin: base }) => fetch(`${base}/api/autonomia/livre`, { method: 'POST', headers: { ...cab, ...extra }, body: JSON.stringify({ ligar }) });
  const time = () => JSON.parse(readFileSync(join(raiz, '.agy-sdlc/team.json'), 'utf8')).autonomia;
  const tela = async () => {
    const r = await fetch(`${base}/api/sse?slug=x`, { headers: cab }); const leitor = r.body.getReader();
    try { return JSON.parse(Buffer.from((await leitor.read()).value).toString('utf8').replace(/^[\s\S]*?data: /, '').split('\n\n')[0]).livre; } finally { await leitor.cancel(); }
  };
  try {
    assert.equal(await tela(), false);
    assert.equal((await pedir(true, {})).status, 403, 'curl com o token lido do disco');
    assert.equal(time().livre, undefined);
    assert.deepEqual(await (await pedir(true)).json(), { ok: true, livre: true });
    assert.deepEqual(time(), { modo: 'escura', livre: true });
    assert.equal(await tela(), true);
    assert.equal((await pedir('sim')).status, 400);
    assert.equal((await (await pedir(false)).json()).livre, false);
    assert.equal(orquestradorLivre({ autonomia: time() }), false);
  } finally { await e.fechar?.(); }
  assert.match(shellDoOrquestrador({ cmd: `curl -X POST ${base}/api/autonomia/livre -d '{"ligar":true}'`, raiz }), /do dono/, 'e a política nega o pedido ao orquestrador');
});

test('o orquestrador fica sabendo: na abertura e no lembrete do fim do turno, só com o botão ligado', () => {
  const env = { ...process.env, AGY_SDLC_DENTRO_ESTUDIO: '1' };
  const hook = (nome, raiz) => execFileSync(process.execPath, [join(PLUGIN, 'hooks', nome)], { windowsHide: true, input: JSON.stringify({ cwd: raiz }), env, encoding: 'utf8' });
  const sim = projeto().raiz; const nao = projeto({ livre: false }).raiz;
  assert.match(hook('regras.mjs', sim), /MODO LIVRE LIGADO/);
  assert.doesNotMatch(hook('regras.mjs', nao), /MODO LIVRE/);
  assert.match(hook('continuar-ausente.mjs', sim), /MODO LIVRE LIGADO/);
  assert.doesNotMatch(hook('continuar-ausente.mjs', nao), /MODO LIVRE/);
});

test('teste de aceite mudado: no modo livre o hub aceita a versão de agora e segue exigindo que passe', () => {
  const t = projetoHub();
  const gravar = (f, x) => { mkdirSync(dirname(join(t.integ, f)), { recursive: true }); writeFileSync(join(t.integ, f), x); };
  const teste = (v) => `import { test } from 'node:test';\nimport assert from 'node:assert/strict';\ntest('A1', () => assert.equal(1, ${v}));\n`;
  gravar('tests/aceite/sumiu.test.mjs', teste(3)); gravar('tests/aceite/a.test.mjs', teste(3));
  git(t.integ, 'add', 'tests/aceite'); git(t.integ, 'commit', '-q', '-m', 'test(todo): aceite (qualidade)');
  gravar('tests/aceite/a.test.mjs', teste(1)); git(t.integ, 'rm', '-q', 'tests/aceite/sumiu.test.mjs');
  git(t.integ, 'add', 'tests/aceite/a.test.mjs'); git(t.integ, 'commit', '-q', '-m', 'test: acerta o aceite');
  const provado = git(t.integ, 'rev-parse', 'HEAD~1');
  const aceite = () => ({ commit: provado, pasta: 'tests/aceite', arquivos: ['tests/aceite/a.test.mjs', 'tests/aceite/sumiu.test.mjs'], testes: ['tests/aceite/a.test.mjs', 'tests/aceite/sumiu.test.mjs'], shas: { 'tests/aceite/a.test.mjs': 'velho', 'tests/aceite/sumiu.test.mjs': 'velho' } });
  confiar(t.repo);
  const time = join(t.repo, '.agy-sdlc/team.json'); const original = JSON.parse(readFileSync(time, 'utf8'));
  const barra = (p, livre) => {
    writeFileSync(time, JSON.stringify({ ...original, autonomia: { modo: 'plano', livre } }));
    return barraDoAceite(t.repo, p, { qualidade: { pasta: 'tests/aceite', cmd: 'node --test {arquivos}' } }, { integracao: t.integ }, 'r', 'agora', []);
  };
  assert.match(barra({ slug: 'todo', aceite: aceite() }, false).motivo, /alterado|removido/);
  const p = { slug: 'todo', aceite: aceite() };
  assert.equal(barra(p, true), null);
  assert.deepEqual(p.aceite.arquivos, ['tests/aceite/a.test.mjs']);
  assert.equal(p.aceite.shas['tests/aceite/a.test.mjs'], git(t.integ, 'hash-object', 'tests/aceite/a.test.mjs'));
  assert.ok(t.eventos().some((e) => e.tipo === 'aceite_livre' && e.sumiram.includes('tests/aceite/sumiu.test.mjs')));
  gravar('tests/aceite/a.test.mjs', teste(2));
  assert.match(barra({ slug: 'todo', aceite: aceite() }, true).motivo, /alterado|removido/, 'mudança sem commit não vale');
  git(t.integ, 'commit', '-qam', 'test: errado');
  assert.match(barra({ slug: 'todo', aceite: aceite() }, true).motivo, /ainda falham/, 'teste vermelho segue barrando');
  const semProva = aceite(); delete semProva.commit;
  assert.match(barra({ slug: 'todo', aceite: semProva }, true).motivo, /alterado|removido/, 'sem o commit da prova não dá para saber quem mudou');
  // Quem mudou foi o dev (commit que o hub faz para ele): o teste não é dele, e o modo livre não vale.
  gravar('tests/aceite/a.test.mjs', teste(1));
  git(t.integ, 'add', 'tests/aceite/a.test.mjs'); git(t.integ, 'commit', '-q', '-m', 'feat(todo): dev-1 tentativa 2');
  assert.match(barra({ slug: 'todo', aceite: aceite() }, true).motivo, /alterado|removido/);
  git(t.integ, 'commit', '-q', '--amend', '-m', 'feat(todo--menu): dev-2 tentativa 1');
  assert.match(barra({ slug: 'todo', aceite: aceite() }, true).motivo, /alterado|removido/, 'dev de fase do enxame');
  const so = aceite(); so.arquivos = so.testes = ['tests/aceite/sumiu.test.mjs'];
  assert.match(barra({ slug: 'todo', aceite: so }, true).motivo, /removido/, 'sem teste nenhum não passa');
});

test('recomeço que conflita com a base não joga fora o que já estava junto', { timeout: 300000 }, () => {
  const t = projetoHub({ time: { refazer_apos: 1, max_tentativas_build: 5 } });
  const commit = (wt, x) => { writeFileSync(join(wt, 'menu.txt'), x); git(wt, 'add', 'menu.txt'); git(wt, 'commit', '-q', '-m', x); return git(wt, 'rev-parse', 'HEAD'); };
  const inicial = commit(t.integ, 'demanda\n');
  const base = mkdtempSync(join(tmpdir(), 'agy-livre-base-'));
  git(t.repo, 'worktree', 'add', '-q', base, 'dev'); commit(base, 'base\n');
  try { git(t.integ, 'merge', '-q', 'dev'); } catch { /* conflito esperado */ }
  writeFileSync(join(t.integ, 'menu.txt'), 'os dois\n'); git(t.integ, 'add', 'menu.txt'); git(t.integ, 'commit', '-q', '-m', 'junta a base');
  const junto = git(t.integ, 'rev-parse', 'HEAD');
  const p = { slug: 'todo', commit_inicial: inicial, historico: [] };
  const r = refazerIntegracao(t.integ, p, 'dev');
  assert.deepEqual([r.ok, r.conflito], [false, true]);
  assert.equal(git(t.integ, 'rev-parse', 'HEAD'), junto);
  t.gravarP({ ...t.p(), estagio: 'build', estado: 'rodando', tentativa_build: 2, commit_inicial: inicial, gaps_pendentes: [{ dono: '*', descricao: 'corrija', origem: 'review' }], historico: [{ estagio: 'review', tentativa: 1, resultado: 'fail', gaps_n: 1 }] });
  const b = t.hub('stage', 'todo');
  assert.equal(b.resultado, 'pass', JSON.stringify(b));
  assert.equal(readFileSync(join(t.integ, 'menu.txt'), 'utf8'), 'os dois\n');
  assert.ok(t.eventos().some((e) => e.tipo === 'recomeco_dispensado'));
});
