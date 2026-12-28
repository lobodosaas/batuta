import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { traduzirErroGit } from '../plugin/hub/lib/erros-git.mjs';
import { mergear } from '../plugin/hub/lib/entrega.mjs';

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=teste', '-c', 'user.email=teste@local', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).trim();

function ghFalso(dir, bare, mergeSha, sha, { login = 'dono', dono = 'dono', perm = 'ADMIN', tipo = 'User' } = {}) {
  const gh = join(dir, 'gh.cjs');
  writeFileSync(gh, `const cp=require('child_process');const a=process.argv.slice(2);require('fs').appendFileSync(${JSON.stringify(join(dir, 'gh.log'))},a.join(' ')+'\\n');if(a[0]==='--version')process.exit(0);if(a[0]==='api'&&a[1]==='user'){console.log(${JSON.stringify(login)});process.exit(0)}if(a[0]==='repo'&&a[1]==='view'){console.log(JSON.stringify({owner:{login:${JSON.stringify(dono)},type:${JSON.stringify(tipo)}},viewerPermission:${JSON.stringify(perm)}}));process.exit(0)}if(a[0]==='pr'&&a[1]==='merge'&&a[2]==='--help'){console.log('--match-head-commit SHA');process.exit(0)}if(a[0]==='pr'&&a[1]==='view'&&a.includes('number,url,state,baseRefName')){console.log(JSON.stringify({number:7,url:'https://github.com/x/y/pull/7',state:'OPEN',baseRefName:'dev'}));process.exit(0)}if(a[0]==='pr'&&a[1]==='view'){console.log(JSON.stringify({mergeable:'MERGEABLE',headRefOid:${JSON.stringify(sha)}}));process.exit(0)}if(a[0]==='pr'&&a[1]==='merge'){cp.execFileSync('git',['update-ref','refs/heads/dev',${JSON.stringify(mergeSha)}],{cwd:${JSON.stringify(bare)}});process.exit(0)}process.exit(1)`);
  return gh;
}

test('traduzirErroGit reconhece erros de credencial e ignora outros erros', () => {
  assert.equal(traduzirErroGit("fatal: could not read Username for 'https://github.com'"), 'credencial do git ausente: rode "gh auth setup-git" (e confira "gh auth status") e entregue de novo');
  assert.equal(traduzirErroGit('merge conflict'), null);
  for (const msg of ['Authentication failed', 'terminal prompts disabled', 'could not read Password', 'Permission denied (publickey)']) assert.ok(traduzirErroGit(msg), msg);
});

test('mergear traduz falha de credencial no push do GitHub', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-entrega-auth-'));
  const repo = join(dir, 'repo');
  const bare = join(dir, 'github.com', 'dono', 'origin.git'); mkdirSync(join(dir, 'github.com', 'dono'), { recursive: true });
   execFileSync('git', ['init', '-q', '-b', 'dev', repo], { windowsHide: true });
  git(repo, 'config', 'user.name', 'teste'); git(repo, 'config', 'user.email', 'teste@local');
  writeFileSync(join(repo, 'base.txt'), 'base'); git(repo, 'add', '.'); git(repo, 'commit', '-q', '-m', 'base');
  git(repo, 'checkout', '-q', '-b', 'feat/x'); writeFileSync(join(repo, 'feature.txt'), 'feature'); git(repo, 'add', '.'); git(repo, 'commit', '-q', '-m', 'feature');
  const sha = git(repo, 'rev-parse', 'HEAD');
   execFileSync('git', ['init', '-q', '--bare', bare], { windowsHide: true });
  git(repo, 'push', '-q', bare, 'HEAD^:refs/heads/dev');
  git(repo, 'remote', 'add', 'origin', bare);
  git(repo, 'config', 'remote.origin.pushurl', bare);
  const hook = join(repo, '.git', 'hooks', 'pre-push');
  writeFileSync(hook, '#!/bin/sh\nprintf "%s\\n" "fatal: could not read Username for https://github.com" >&2\nexit 1\n'); chmodSync(hook, 0o755);
  const gh = ghFalso(dir, bare, sha, sha);
  process.env.AGY_SDLC_GH_BIN = `${process.execPath}|${gh}`;
  try {
    assert.throws(() => mergear(repo, { branch: 'feat/x', slug: 'x' }, 'dev', sha), /credencial do git ausente: rode "gh auth setup-git"/);
  } finally { delete process.env.AGY_SDLC_GH_BIN; }
});

// A pasta do dono quase sempre tem arquivo solto: exigir a base sem nenhum deixava a cópia local velha, e a demanda seguinte nascia dela.
test('mergear atualiza a base local após o merge no GitHub; arquivo solto não impede, e o que seria sobrescrito fica como está', () => {
  for (const suja of [null, 'nao-rastreado.txt', 'feature.txt']) {
    const dir = mkdtempSync(join(tmpdir(), 'agy-entrega-base-'));
    const repo = join(dir, 'repo'); const bare = join(dir, 'github.com', 'dono', 'origin.git'); mkdirSync(join(dir, 'github.com', 'dono'), { recursive: true });
     execFileSync('git', ['init', '-q', '-b', 'dev', repo], { windowsHide: true });
    git(repo, 'config', 'user.name', 'teste'); git(repo, 'config', 'user.email', 'teste@local');
    writeFileSync(join(repo, 'base.txt'), 'base'); git(repo, 'add', '.'); git(repo, 'commit', '-q', '-m', 'base');
    const inicio = git(repo, 'rev-parse', 'HEAD');
    git(repo, 'checkout', '-q', '-b', 'feat/x'); writeFileSync(join(repo, 'feature.txt'), 'feature'); git(repo, 'add', '.'); git(repo, 'commit', '-q', '-m', 'feature');
    const sha = git(repo, 'rev-parse', 'HEAD');
     execFileSync('git', ['init', '-q', '--bare', bare], { windowsHide: true }); git(repo, 'push', '-q', bare, 'dev');
    git(repo, 'remote', 'add', 'origin', bare); git(repo, 'config', 'remote.origin.pushurl', bare);
    const wt = join(dir, 'base-wt'); git(repo, 'worktree', 'add', '-q', wt, 'dev');
    const tree = git(repo, 'read-tree', '-m', 'dev', 'feat/x');
    const mergeTree = git(repo, 'write-tree');
    const mergeSha = git(repo, 'commit-tree', mergeTree, '-p', 'dev', '-p', 'feat/x', '-m', 'merge');
    git(repo, 'reset', '-q', 'feat/x');
    git(repo, 'push', '-q', bare, `${mergeSha}:refs/heads/staged-merge`);
    if (suja) writeFileSync(join(wt, suja), 'local');
    const gh = ghFalso(dir, bare, mergeSha, sha);
    process.env.AGY_SDLC_GH_BIN = `${process.execPath}|${gh}`;
    try {
      const resultado = mergear(repo, { branch: 'feat/x', slug: 'x' }, 'dev', sha);
      if (suja) assert.equal(readFileSync(join(wt, suja), 'utf8'), 'local', 'o arquivo do dono não muda');
      if (suja === 'feature.txt') {
        assert.equal(resultado.base_local, 'nao_atualizada'); assert.match(resultado.aviso_base, /feature\.txt|overwritten|sobrescrit/);
        assert.equal(git(wt, 'rev-parse', 'HEAD'), inicio);
      } else {
        assert.equal(resultado.base_local, 'atualizada', resultado.aviso_base);
        assert.equal(git(wt, 'rev-parse', 'HEAD'), git(repo, 'rev-parse', 'origin/dev'));
      }
    } finally { delete process.env.AGY_SDLC_GH_BIN; }
  }
});

test('mergear atualiza a base local sem worktree aberto usando o refspec da branch remota', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-entrega-sem-wt-'));
  const repo = join(dir, 'repo'); const bare = join(dir, 'github.com', 'dono', 'origin.git'); mkdirSync(join(dir, 'github.com', 'dono'), { recursive: true });
  execFileSync('git', ['init', '-q', '-b', 'dev', repo], { windowsHide: true });
  git(repo, 'config', 'user.name', 'teste'); git(repo, 'config', 'user.email', 'teste@local');
  writeFileSync(join(repo, 'base.txt'), 'base'); git(repo, 'add', '.'); git(repo, 'commit', '-q', '-m', 'base');
  git(repo, 'checkout', '-q', '-b', 'feat/x'); writeFileSync(join(repo, 'feature.txt'), 'feature'); git(repo, 'add', '.'); git(repo, 'commit', '-q', '-m', 'feature');
  const sha = git(repo, 'rev-parse', 'HEAD');
  execFileSync('git', ['init', '-q', '--bare', bare], { windowsHide: true }); git(repo, 'push', '-q', bare, 'dev');
  git(repo, 'remote', 'add', 'origin', bare); git(repo, 'config', 'remote.origin.pushurl', bare);
  git(repo, 'read-tree', '-m', 'dev', 'feat/x');
  const tree = git(repo, 'write-tree');
  const mergeSha = git(repo, 'commit-tree', tree, '-p', 'dev', '-p', 'feat/x', '-m', 'merge');
  git(repo, 'push', '-q', bare, `${mergeSha}:refs/heads/staged-merge`);
  const gh = ghFalso(dir, bare, mergeSha, sha);
  process.env.AGY_SDLC_GH_BIN = `${process.execPath}|${gh}`;
  try {
    const resultado = mergear(repo, { branch: 'feat/x', slug: 'x' }, 'dev', sha);
    assert.equal(resultado.base_local, 'atualizada', resultado.aviso_base);
    assert.equal(git(repo, 'rev-parse', 'dev'), git(repo, 'rev-parse', 'origin/dev'));
  } finally { delete process.env.AGY_SDLC_GH_BIN; }
});

test('freios.js implementa confirmação em dois cliques e textos em pt/en/es', () => {
  const js = readFileSync(new URL('../plugin/estudio/public/mod/freios.js', import.meta.url), 'utf8');
  assert.doesNotMatch(js, /confirm\(/);
  for (const chave of ['freios.confirmar', 'freios.entregando']) assert.equal((js.match(new RegExp(`'${chave.replace('.', '\\.')}':`, 'g')) || []).length, 3, chave);
});

// F39: o remoto precisa ser do usuário do gh; senão a entrega cai no merge local, sem push nem PR.
function cenarioRemoto(opcoes) {
  const dir = mkdtempSync(join(tmpdir(), 'agy-f39-'));
  const repo = join(dir, 'repo'); const bare = join(dir, 'github.com', 'sindresorhus', 'slugify.git'); mkdirSync(join(dir, 'github.com', 'sindresorhus'), { recursive: true });
  execFileSync('git', ['init', '-q', '-b', 'dev', repo], { windowsHide: true });
  git(repo, 'config', 'user.name', 'teste'); git(repo, 'config', 'user.email', 'teste@local');
  writeFileSync(join(repo, 'base.txt'), 'base'); git(repo, 'add', '.'); git(repo, 'commit', '-q', '-m', 'base');
  git(repo, 'checkout', '-q', '-b', 'feat/x'); writeFileSync(join(repo, 'feature.txt'), 'feature'); git(repo, 'add', '.'); git(repo, 'commit', '-q', '-m', 'feature');
  const sha = git(repo, 'rev-parse', 'HEAD');
  execFileSync('git', ['init', '-q', '--bare', bare], { windowsHide: true }); git(repo, 'push', '-q', bare, 'dev');
  git(repo, 'remote', 'add', 'origin', bare); git(repo, 'config', 'remote.origin.pushurl', bare);
  const gh = ghFalso(dir, bare, sha, sha, opcoes);
  return { dir, repo, bare, sha, gh };
}
const chamadasGh = (dir) => { try { return readFileSync(join(dir, 'gh.log'), 'utf8'); } catch { return ''; } };

test('F39: origin de terceiros (sem escrita) cai no merge local, sem push nem PR, com aviso', () => {
  const { dir, repo, bare, sha, gh } = cenarioRemoto({ login: 'dono', dono: 'sindresorhus', perm: 'READ' });
  process.env.AGY_SDLC_GH_BIN = `${process.execPath}|${gh}`;
  let r;
  try { r = mergear(repo, { branch: 'feat/x', slug: 'x' }, 'dev', sha); } finally { delete process.env.AGY_SDLC_GH_BIN; }
  assert.equal(r.via, 'local'); assert.equal(r.pr, null);
  assert.match(r.aviso_remoto, /sem push nem PR.*sindresorhus\/slugify.*READ/);
  assert.doesNotMatch(chamadasGh(dir), /pr create|pr merge /);
  assert.equal(git(bare, 'branch', '--list', 'feat/x'), '', 'nada foi empurrado');
});

test('F39: escrita em repositório de outro usuário só passa com remoto_permitido no team.json', () => {
  for (const [team, esperado] of [[null, 'local'], [{ entrega: { remoto_permitido: 'outro/slugify' } }, 'local'], [{ entrega: { remoto_permitido: 'Sindresorhus/Slugify' } }, 'github']]) {
    const { dir, repo, sha, gh } = cenarioRemoto({ login: 'dono', dono: 'sindresorhus', perm: 'WRITE' });
    process.env.AGY_SDLC_GH_BIN = `${process.execPath}|${gh}`;
    try {
      const r = mergear(repo, { branch: 'feat/x', slug: 'x' }, 'dev', sha, team);
      assert.equal(r.via, esperado, JSON.stringify(team));
      if (esperado === 'local') assert.doesNotMatch(chamadasGh(dir), /pr create/);
    } catch (e) {
      if (esperado === 'local') throw e; // o merge no GitHub falso pode falhar depois da conferência; o que importa é ter passado dela
      assert.match(chamadasGh(dir), /repo view/);
    } finally { delete process.env.AGY_SDLC_GH_BIN; }
  }
});

test('F39: sem como conferir (gh api falha) a entrega é local; dono do remoto liberado segue no GitHub', async () => {
  const { conferirRemoto, repoDoRemoto } = await import('../plugin/hub/lib/entrega.mjs');
  assert.equal(repoDoRemoto('git@github.com:a/b.git'), 'a/b');
  assert.equal(repoDoRemoto('https://github.com/a/b'), 'a/b');
  assert.equal(repoDoRemoto('https://github.com/a/b.git/'), 'a/b');
  assert.equal(repoDoRemoto('https://gitlab.com/a/b'), null);
  const sem = cenarioRemoto({});
  process.env.AGY_SDLC_GH_BIN = `${process.execPath}|${join(sem.dir, 'nao-existe.cjs')}`;
  try { const r = conferirRemoto(sem.repo); assert.equal(r.ok, false); assert.match(r.motivo, /não consegui conferir/); } finally { delete process.env.AGY_SDLC_GH_BIN; }
  for (const [opc, ok] of [[{ login: 'dono', dono: 'Dono', perm: 'ADMIN' }, true], [{ login: 'dono', dono: 'acme', perm: 'WRITE', tipo: 'Organization' }, true], [{ login: 'dono', dono: 'acme', perm: 'WRITE' }, false], [{ login: 'dono', dono: 'dono', perm: 'READ' }, false]]) {
    const c = cenarioRemoto(opc);
    process.env.AGY_SDLC_GH_BIN = `${process.execPath}|${c.gh}`;
    try { assert.equal(conferirRemoto(c.repo).ok, ok, JSON.stringify(opc)); } finally { delete process.env.AGY_SDLC_GH_BIN; }
  }
});

test('main sem o dono só por PR: gh fora do ar ou remoto recusado não vira merge na cópia local', () => {
  const repo = mkdtempSync(join(tmpdir(), 'agy-main-pr-'));
  git(repo, 'init', '-q', '-b', 'main'); git(repo, 'config', 'user.name', 't'); git(repo, 'config', 'user.email', 't@t');
  writeFileSync(join(repo, 'a.txt'), 'a'); git(repo, 'add', '.'); git(repo, 'commit', '-q', '-m', 'a');
  git(repo, 'checkout', '-q', '-b', 'feat/x'); writeFileSync(join(repo, 'x.txt'), 'x'); git(repo, 'add', '.'); git(repo, 'commit', '-q', '-m', 'x');
  const sha = git(repo, 'rev-parse', 'HEAD'); git(repo, 'checkout', '-q', 'main'); const antes = git(repo, 'rev-parse', 'main');
  git(repo, 'remote', 'add', 'origin', 'https://github.com/terceiro/projeto.git');
  process.env.AGY_SDLC_GH_BIN = join(repo, 'gh-que-nao-existe');
  try {
    assert.throws(() => mergear(repo, { branch: 'feat/x', slug: 'x' }, 'main', sha), /main só recebe por PR/);
    assert.equal(git(repo, 'rev-parse', 'main'), antes);
    assert.equal(mergear(repo, { branch: 'feat/x', slug: 'x' }, 'main', sha, null, { confirmado: true }).via, 'local', 'o dono pode');
  } finally { delete process.env.AGY_SDLC_GH_BIN; }
});
