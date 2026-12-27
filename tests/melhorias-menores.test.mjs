// Melhorias menores 03: histórico do plano/stories na base, título sem repetir na SPEC e `>|` no hook do dono.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { comandoDoDono, redirecionaPara } from '../plugin/hooks/dono.mjs';
import { gerarDoPlano, hashDoPlano, lerPlano, planoAlteradoForaDoHub, registrarHashDoPlano } from '../plugin/hub/lib/plano.mjs';
import { commitarPlanoNaBase, ehPlanejamentoDaDemanda } from '../plugin/hub/lib/planejamento-base.mjs';
import { mergear } from '../plugin/hub/lib/entrega.mjs';
import { protegidosDaBranch } from '../plugin/hub/lib/freios.mjs';
import { lerJsonl } from '../plugin/hub/lib/util.mjs';
import { projetoHub } from './projeto-hub.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const HOOKS = join(AQUI, '..', 'plugin', 'hooks');
const HUB = join(AQUI, '..', 'plugin', 'hub', 'agy-hub.mjs');

test('REQ-7: redirecionaPara devolve o alvo de >| como o de >', () => {
  for (const [semPipes, comPipes] of [
    ['echo x > arq.txt', 'echo x >| arq.txt'],
    ['echo x >arq.txt', 'echo x >|arq.txt'],
    ['echo x > "arq.txt"', 'echo x >| "arq.txt"'],
    ['echo x > \'arq.txt\'', 'echo x >| \'arq.txt\''],
    ['echo x 2> arq.txt', 'echo x 2>| arq.txt'],
    ['echo x &> arq.txt', 'echo x &>| arq.txt'],
  ]) assert.deepEqual(redirecionaPara(comPipes), redirecionaPara(semPipes), comPipes);
  assert.deepEqual(redirecionaPara('echo x >| alvo.txt'), ['alvo.txt']);
  for (const c of ['cmd1 | cmd2', 'cmd1 || cmd2', 'cmd 2>&1', 'cmd 2>&1 | tail -1']) assert.deepEqual(redirecionaPara(c), [], c);
});

test('REQ-7: hook nega escrita com >| em arquivo do dono como a de >', () => {
  const repo = mkdtempSync(join(tmpdir(), 'agy-mm-hook-'));
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), '{}');
  writeFileSync(join(repo, 'VISION.md'), '# visão\n');
  const nega = (command) => /"permissionDecision":"deny"/.test(execFileSync(process.execPath, [join(HOOKS, 'guard-bash.mjs')], {
    windowsHide: true, input: JSON.stringify({ cwd: repo, tool_name: 'Bash', tool_input: { command } }), encoding: 'utf8', env: { ...process.env, AGY_SDLC_DENTRO_ESTUDIO: '1' },
  }));
  assert.equal(nega('echo x > VISION.md'), true);
  assert.equal(nega('echo x >| VISION.md'), true);
  assert.equal(nega('echo x >|.agy-sdlc/pausa.json'), true);
  assert.equal(nega('echo x >| .agy-sdlc/ausente.json'), true);
  assert.equal(comandoDoDono('echo x >| VISION.md') !== null, true);
});

const HTML_SECOES = `<!doctype html><html><body data-slug="s1" data-intent="intent/s1.md"><h1>S1</h1>
<section id="objetivo"><h2>Objetivo</h2><p>Permitir cadastrar pessoas.</p></section>
<section id="contrato"><h3>CONTRATO:</h3><ul><li>entrada: nome</li></ul></section>
<section id="comportamento"><h2>Comportamento da tela</h2><p>Mostrar a lista.</p></section>
<section id="nao-fazer"><h2>não fazer!</h2><p>Apagar dados.</p></section>
<div class="phase" data-fase="1" data-status="draft"><h2>Fase 1</h2><ul>
<li data-id="T1.1" data-tipo="tarefa" data-dono="dev-1" data-arquivos="src/a.js">Criar a <code class="status">[]</code><span class="evid" data-run=""></span></li>
<li data-id="A1" data-tipo="aceite" data-prova="teste">Cadastra <code class="status">[]</code><span class="evid" data-run=""></span></li>
<li data-id="V1" data-tipo="validacao" data-por="verify">Verify <code class="status">[]</code><span class="evid" data-run=""></span></li>
</ul></div></body></html>`;

test('REQ-6: título da seção não se repete na SPEC gerada; subtítulo diferente fica', () => {
  const p = lerPlano(HTML_SECOES);
  assert.equal(p.objetivo, 'Objetivo\nPermitir cadastrar pessoas.', 'lerPlano continua com a linha do título');
  const hash = hashDoPlano(HTML_SECOES);
  const { spec } = gerarDoPlano(p, hash);
  assert.match(spec, /^<!-- gerado de docs\/planos\/s1\/plano\.html em [a-f0-9]{12}; não edite -->$/m);
  assert.match(spec, /## Objetivo\nPermitir cadastrar pessoas\./);
  assert.match(spec, /## Contrato\nentrada: nome/);
  assert.match(spec, /## Comportamento\nComportamento da tela\nMostrar a lista\./);
  assert.match(spec, /## Não fazer\nApagar dados\./);
  for (const repetido of [/## Objetivo\nObjetivo/, /## Contrato\nContrato/, /## Comportamento\nComportamento\n/, /## Não fazer\nNão fazer/]) assert.doesNotMatch(spec, repetido);
  assert.equal(hash, hashDoPlano(HTML_SECOES));
});

test('REQ-6: seção que só tem o título cai no texto padrão de seção vazia', () => {
  const html = HTML_SECOES
    .replace('<section id="objetivo"><h2>Objetivo</h2><p>Permitir cadastrar pessoas.</p></section>', '<section id="objetivo"><h2>Objetivo</h2></section>')
    .replace('<section id="contrato"><h3>CONTRATO:</h3><ul><li>entrada: nome</li></ul></section>', '<section id="contrato"><h2>Contrato</h2></section>');
  const { spec } = gerarDoPlano(lerPlano(html), hashDoPlano(html));
  assert.match(spec, /## Objetivo\nS1\n/);
  assert.match(spec, /## Contrato\nConforme descrito no plano\./);
  assert.doesNotMatch(spec, /## Objetivo\nObjetivo/);
  assert.doesNotMatch(spec, /## Contrato\nContrato/);
});

const gitTmp = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).trim();

test('REQ-1: stories diretas em .md são planejamento da demanda; subpasta e outro arquivo não', () => {
  for (const f of ['specs/n/stories/stories.md', 'specs/n/stories/s1.md']) assert.equal(ehPlanejamentoDaDemanda('n', f), true, f);
  for (const f of ['specs/n/stories/sub/stories.md', 'specs/n/stories/nota.txt', 'specs/n/stories', 'specs/outra/stories/a.md']) assert.equal(ehPlanejamentoDaDemanda('n', f), false, f);
});

test('REQ-1: no init as stories entram no commit de planejamento da base', { timeout: 120000 }, () => {
  const t = projetoHub({ iniciar: false });
  gitTmp(t.repo, 'checkout', '-q', 'dev');
  t.demanda('todo');
  mkdirSync(join(t.repo, 'specs', 'todo', 'stories'), { recursive: true });
  writeFileSync(join(t.repo, 'specs', 'todo', 'stories', 'stories.md'), '# stories\n');
  writeFileSync(join(t.repo, 'specs', 'todo', 'stories', 'extra.md'), '# extra\n');
  const i = t.hub('init', 'todo', '--adw', 'hotfix');
  assert.equal(i.ok, true, JSON.stringify(i));
  const noCommit = gitTmp(t.repo, 'show', '--name-only', '--format=', 'HEAD').split(/\r?\n/);
  assert.ok(noCommit.includes('specs/todo/stories/stories.md'), noCommit.join(', '));
  assert.ok(noCommit.includes('specs/todo/stories/extra.md'), noCommit.join(', '));
  assert.equal(gitTmp(t.repo, 'status', '--porcelain', '--', 'specs/todo/stories'), '');
});

function cenarioStory(branchStory, baseStory) {
  const repo = mkdtempSync(join(tmpdir(), 'agy-mm-story-'));
  gitTmp(repo, 'init', '-q', '-b', 'dev');
  writeFileSync(join(repo, 'base.txt'), 'base');
  gitTmp(repo, 'add', '.'); gitTmp(repo, 'commit', '-q', '-m', 'base');
  gitTmp(repo, 'checkout', '-q', '-b', 'feat/x');
  if (branchStory !== null) {
    mkdirSync(join(repo, 'specs', 'x', 'stories'), { recursive: true });
    writeFileSync(join(repo, 'specs', 'x', 'stories', 'stories.md'), branchStory);
  }
  writeFileSync(join(repo, 'feito.js'), 'ok\n');
  gitTmp(repo, 'add', '.'); gitTmp(repo, 'commit', '-q', '-m', 'feat');
  const sha = gitTmp(repo, 'rev-parse', 'HEAD');
  gitTmp(repo, 'checkout', '-q', 'dev');
  if (baseStory !== null) {
    mkdirSync(join(repo, 'specs', 'x', 'stories'), { recursive: true });
    writeFileSync(join(repo, 'specs', 'x', 'stories', 'stories.md'), baseStory);
  }
  return { repo, sha };
}
const entregarStory = (repo, sha) => mergear(repo, { branch: 'feat/x', slug: 'x' }, 'dev', sha);

test('REQ-1: entrega funciona com a story igual, editada ou ausente na branch', () => {
  const igual = cenarioStory('igual\n', 'igual\n');
  const r1 = entregarStory(igual.repo, igual.sha);
  assert.equal(r1.via, 'local');
  assert.equal(gitTmp(igual.repo, 'show', 'HEAD:specs/x/stories/stories.md'), 'igual');
  assert.equal(gitTmp(igual.repo, 'status', '--porcelain', '--', 'specs'), '');

  const editada = cenarioStory('antiga\n', 'nova\n');
  const r2 = entregarStory(editada.repo, editada.sha);
  assert.equal(r2.via, 'local');
  assert.equal(gitTmp(editada.repo, 'show', 'HEAD:specs/x/stories/stories.md'), 'nova');
  assert.equal(gitTmp(editada.repo, 'status', '--porcelain', '--', 'specs'), '');

  const ausente = cenarioStory(null, 'só na base\n');
  const r3 = entregarStory(ausente.repo, ausente.sha);
  assert.equal(r3.via, 'local');
  assert.equal(gitTmp(ausente.repo, 'show', 'HEAD:feito.js'), 'ok');
});

function repoBase(branch = 'dev') {
  const repo = mkdtempSync(join(tmpdir(), 'agy-mm-base-'));
  gitTmp(repo, 'init', '-q', '-b', branch);
  writeFileSync(join(repo, 'README.md'), 'x\n');
  gitTmp(repo, 'add', 'README.md'); gitTmp(repo, 'commit', '-q', '-m', 'init');
  return repo;
}
const escrever = (repo, rel, txt = 'x\n') => { const f = join(repo, rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, txt); };

test('REQ-2: commitarPlanoNaBase commita só docs/planos/<slug>/plano.html com a mensagem combinada', () => {
  const repo = repoBase('dev');
  escrever(repo, 'docs/planos/x/plano.html', '<html>plano</html>\n');
  const r = commitarPlanoNaBase(repo, 'x', 'dev');
  assert.equal(r.status, 'commitado', JSON.stringify(r));
  assert.equal(r.hash, gitTmp(repo, 'rev-parse', 'HEAD'));
  assert.deepEqual(r.arquivos, ['docs/planos/x/plano.html']);
  assert.equal(gitTmp(repo, 'log', '-1', '--format=%s'), 'docs(x): plano executado');
  assert.deepEqual(gitTmp(repo, 'show', '--name-only', '--format=', 'HEAD').split(/\r?\n/), ['docs/planos/x/plano.html']);
  assert.equal(commitarPlanoNaBase(repo, 'x', 'dev').status, 'nada');
});

test('REQ-2: commitarPlanoNaBase não age fora da branch base nem em base protegida, e nunca lança', () => {
  const outra = repoBase('dev');
  escrever(outra, 'docs/planos/x/plano.html');
  gitTmp(outra, 'checkout', '-q', '-b', 'outra');
  const antes = gitTmp(outra, 'rev-parse', 'HEAD');
  const r1 = commitarPlanoNaBase(outra, 'x', 'dev');
  assert.equal(r1.status, 'outra_branch');
  assert.match(r1.motivo, /outra/);
  assert.equal(gitTmp(outra, 'rev-parse', 'HEAD'), antes);

  for (const base of ['main', 'master']) {
    const repo = repoBase(base);
    escrever(repo, 'docs/planos/x/plano.html');
    const r = commitarPlanoNaBase(repo, 'x', base);
    assert.equal(r.status, 'protegida', base);
    assert.match(r.motivo, /protegida/);
    assert.equal(gitTmp(repo, 'rev-parse', 'HEAD'), gitTmp(repo, 'rev-parse', base));
  }
  const semGit = mkdtempSync(join(tmpdir(), 'agy-mm-nogit-'));
  const r3 = commitarPlanoNaBase(semGit, 'x', 'dev');
  assert.equal(r3.status, 'falhou');
  assert.equal(typeof r3.motivo, 'string');
});

test('REQ-4: commit do plano não leva arquivo de outra demanda', () => {
  const repo = repoBase('dev');
  escrever(repo, 'docs/planos/x/plano.html', '<html>x</html>\n');
  escrever(repo, 'docs/planos/outra/plano.html', '<html>outra</html>\n');
  const r = commitarPlanoNaBase(repo, 'x', 'dev');
  assert.equal(r.status, 'commitado');
  assert.deepEqual(gitTmp(repo, 'show', '--name-only', '--format=', 'HEAD').split(/\r?\n/), ['docs/planos/x/plano.html']);
  assert.match(gitTmp(repo, 'status', '--porcelain', '-uall'), /\?\? docs\/planos\/outra\/plano\.html/);
});

test('REQ-4: commit do plano não leva arquivo já no índice do dono', () => {
  const repo = repoBase('dev');
  escrever(repo, 'docs/planos/x/plano.html', '<html>x</html>\n');
  escrever(repo, 'src/outro.js', 'outro\n');
  gitTmp(repo, 'add', 'src/outro.js');
  const r = commitarPlanoNaBase(repo, 'x', 'dev');
  assert.equal(r.status, 'commitado');
  assert.deepEqual(gitTmp(repo, 'show', '--name-only', '--format=', 'HEAD').split(/\r?\n/), ['docs/planos/x/plano.html']);
  assert.deepEqual(gitTmp(repo, 'diff', '--cached', '--name-only').split(/\r?\n/), ['src/outro.js']);
  assert.equal(readFileSync(join(repo, 'src', 'outro.js'), 'utf8'), 'outro\n');
  assert.match(gitTmp(repo, 'status', '--porcelain'), /^A  src\/outro\.js$/m);
});

test('REQ-4: commit do plano não leva mudança de código', () => {
  const repo = repoBase('dev');
  escrever(repo, 'src/codigo.js', 'antigo\n');
  gitTmp(repo, 'add', 'src/codigo.js'); gitTmp(repo, 'commit', '-q', '-m', 'codigo');
  escrever(repo, 'src/codigo.js', 'novo\n');
  escrever(repo, 'docs/planos/x/plano.html', '<html>x</html>\n');
  const r = commitarPlanoNaBase(repo, 'x', 'dev');
  assert.equal(r.status, 'commitado');
  assert.deepEqual(gitTmp(repo, 'show', '--name-only', '--format=', 'HEAD').split(/\r?\n/), ['docs/planos/x/plano.html']);
  assert.equal(gitTmp(repo, 'show', 'HEAD:src/codigo.js'), 'antigo');
  assert.equal(readFileSync(join(repo, 'src', 'codigo.js'), 'utf8'), 'novo\n');
  assert.match(gitTmp(repo, 'status', '--porcelain', '--', 'src/codigo.js'), /^ ?M src\/codigo\.js$/m);
});

test('REQ-5: depois do commit o hash do plano segue válido e a demanda seguinte não toca área protegida', () => {
  const repo = repoBase('dev');
  escrever(repo, 'docs/planos/x/plano.html', '<html><body data-slug="x"></body></html>\n');
  escrever(repo, 'specs/x/pipeline.json', '{}\n');
  registrarHashDoPlano(repo, 'x');
  assert.equal(planoAlteradoForaDoHub(repo, 'x'), false);
  const r = commitarPlanoNaBase(repo, 'x', 'dev');
  assert.equal(r.status, 'commitado', JSON.stringify(r));
  assert.equal(planoAlteradoForaDoHub(repo, 'x'), false);
  assert.equal(gitTmp(repo, 'show', 'HEAD:docs/planos/x/plano.html').includes('data-slug="x"'), true);

  gitTmp(repo, 'checkout', '-q', '-b', 'feat/seguinte');
  escrever(repo, 'src/novo.js', 'ok\n');
  gitTmp(repo, 'add', 'src/novo.js'); gitTmp(repo, 'commit', '-q', '-m', 'seguinte');
  assert.deepEqual(protegidosDaBranch(repo, 'dev', 'feat/seguinte', {}), []);
});

const hubEm = (repo, args, env = {}) => {
  let s;
  try {
    s = execFileSync(process.execPath, [HUB, ...args], { cwd: repo, encoding: 'utf8', env: { ...process.env, AGY_SDLC_ESTUDIO_AUTO: '0', AGY_SDLC_ESTUDIO_REGISTRAR: '0', ...env }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  } catch (e) { s = String(e.stdout); }
  return JSON.parse(s.trim().split('\n').pop());
};

function repoConcluida({ remoto = null, hookPlano = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'agy-mm-entrega-'));
  const repo = join(dir, 'repo');
  let bare = null;
  gitTmp(dir, 'init', '-q', '-b', 'dev', repo);
  escrever(repo, '.gitignore', '.agy-sdlc/\nspecs/\n');
  gitTmp(repo, 'add', '.gitignore'); gitTmp(repo, 'commit', '-q', '-m', 'init');
  if (remoto) {
    bare = join(dir, 'github.com', 'dono', 'origin.git');
    mkdirSync(dirname(bare), { recursive: true });
    gitTmp(dir, 'init', '-q', '--bare', bare);
    gitTmp(repo, 'remote', 'add', 'origin', bare);
    gitTmp(repo, 'push', '-q', bare, 'dev');
  }
  gitTmp(repo, 'checkout', '-q', '-b', 'feat/x');
  escrever(repo, 'src/x.txt', 'x\n');
  gitTmp(repo, 'add', 'src/x.txt'); gitTmp(repo, 'commit', '-q', '-m', 'feat');
  const ponta = gitTmp(repo, 'rev-parse', 'HEAD');
  gitTmp(repo, 'checkout', '-q', 'dev');
  escrever(repo, '.agy-sdlc/team.json', JSON.stringify({ pr_base: 'dev', verify: { cmd: '' } }));
  escrever(repo, 'specs/x/pipeline.json', JSON.stringify({
    slug: 'x', adw: 'hotfix', estado: 'concluido', estagio: 'fim', tentativa_build: 1, estagios: ['build', 'review'], branch: 'feat/x', base: 'dev',
    historico: [{ estagio: 'build', resultado: 'pass' }, { estagio: 'review', resultado: 'pass', commit_revisado: ponta }], commit_aprovado: ponta, atualizado: '2026-12-01T00:00:00.000Z',
  }));
  escrever(repo, 'docs/planos/x/plano.html', '<html>plano</html>\n');
  if (hookPlano) {
    const h = join(repo, '.git', 'hooks', 'prepare-commit-msg');
    writeFileSync(h, '#!/bin/sh\nif grep -q "plano executado" "$1"; then exit 1; fi\nexit 0\n');
    chmodSync(h, 0o755);
  }
  return { dir, repo, ponta, bare };
}

test('REQ-3: entregar local commita o plano na base depois da entrega e registra campo e evento', { timeout: 120000 }, () => {
  const { repo } = repoConcluida();
  const r = hubEm(repo, ['entregar', 'x', '--confirmado']);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.entrega.via, 'local');
  assert.equal(r.plano_na_base?.status, 'commitado', JSON.stringify(r.plano_na_base));
  const ev = lerJsonl(join(repo, '.agy-sdlc', 'eventos.jsonl')).filter((e) => e.tipo === 'plano_na_base');
  assert.equal(ev.length, 1);
  assert.equal(ev[0].slug, 'x');
  assert.equal(ev[0].status, 'commitado');
  assert.equal(gitTmp(repo, 'log', '-1', '--format=%s'), 'docs(x): plano executado');
  assert.ok(gitTmp(repo, 'ls-files').split(/\r?\n/).includes('docs/planos/x/plano.html'));
  assert.equal(gitTmp(repo, 'status', '--porcelain', '--', 'docs/planos/x/plano.html'), '');
});

test('REQ-3: falha no commit do plano não muda o resultado da entrega', { timeout: 120000 }, () => {
  const { repo } = repoConcluida({ hookPlano: true });
  const r = hubEm(repo, ['entregar', 'x', '--confirmado']);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.entrega.via, 'local');
  assert.equal(r.plano_na_base?.status, 'falhou', JSON.stringify(r.plano_na_base));
  assert.ok(lerJsonl(join(repo, '.agy-sdlc', 'eventos.jsonl')).some((e) => e.tipo === 'plano_na_base' && e.status === 'falhou'));
  assert.equal(existsSync(join(repo, 'docs', 'planos', 'x', 'plano.html')), true);
  assert.doesNotMatch(gitTmp(repo, 'log', '--format=%s'), /docs\(x\): plano executado/);
});

test('REQ-3: entrega pelo GitHub não commita o plano na base local', { timeout: 120000 }, () => {
  const { dir, repo, ponta, bare } = repoConcluida({ remoto: true });
  const gh = join(dir, 'gh.cjs');
  writeFileSync(gh, `const cp=require('child_process');const a=process.argv.slice(2);
if(a[0]==='--version')process.exit(0);
if(a[0]==='api'&&a[1]==='user'){console.log('dono');process.exit(0)}
if(a[0]==='repo'&&a[1]==='view'){console.log(JSON.stringify({owner:{login:'dono',type:'User'},viewerPermission:'ADMIN'}));process.exit(0)}
if(a[0]==='pr'&&a[1]==='merge'&&a[2]==='--help'){console.log('--match-head-commit SHA');process.exit(0)}
if(a[0]==='pr'&&a[1]==='view'&&a.join(' ').includes('number,url,state,baseRefName')){console.log(JSON.stringify({number:7,url:'https://github.com/dono/origin/pull/7',state:'OPEN',baseRefName:'dev'}));process.exit(0)}
if(a[0]==='pr'&&a[1]==='view'){console.log(JSON.stringify({mergeable:'MERGEABLE',headRefOid:${JSON.stringify(ponta)}}));process.exit(0)}
if(a[0]==='pr'&&a[1]==='merge'){cp.execFileSync('git',['update-ref','refs/heads/dev',${JSON.stringify(ponta)}],{cwd:${JSON.stringify(bare)}});process.exit(0)}
process.exit(1);`);
  const r = hubEm(repo, ['entregar', 'x', '--confirmado'], { AGY_SDLC_GH_BIN: `${process.execPath}|${gh}` });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.entrega.via, 'github');
  assert.equal(r.plano_na_base, undefined);
  assert.ok(!lerJsonl(join(repo, '.agy-sdlc', 'eventos.jsonl')).some((e) => e.tipo === 'plano_na_base'));
  assert.doesNotMatch(gitTmp(repo, 'log', '--all', '--format=%s'), /docs\(x\): plano executado/);
  assert.ok(existsSync(join(repo, 'docs', 'planos', 'x', 'plano.html')));
});
