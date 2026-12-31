// `agy-hub guardar`: o orquestrador põe no GitHub do dono uma cópia do que está em andamento, sem abrir a trava do `git push`.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { guardarCopia } from '../plugin/hub/lib/copia-remota.mjs';
import { FERRAMENTAS_ORQUESTRADOR, chamarFerramentaOrquestrador } from '../plugin/hub/lib/canal-orquestrador.mjs';
import { repoDoRemoto } from '../plugin/hub/lib/entrega.mjs';
import { shellDoOrquestrador } from '../plugin/hub/lib/politica-orq.mjs';

const HUB = fileURLToPath(new URL('../plugin/hub/agy-hub.mjs', import.meta.url));
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=teste', '-c', 'user.email=teste@local', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).trim();
const gravar = (repo, arquivos) => { for (const [f, t] of Object.entries(arquivos)) { mkdirSync(dirname(join(repo, f)), { recursive: true }); writeFileSync(join(repo, f), t); } };
const commitar = (repo, arquivos, msg = 'mudança') => { gravar(repo, arquivos); git(repo, 'add', ...Object.keys(arquivos)); git(repo, 'commit', '-q', '-m', msg); return git(repo, 'rev-parse', 'HEAD'); };

/** Projeto com `origin` "no GitHub" (pasta local com o nome certo), a base publicada e uma branch por demanda. */
function projeto({ partes = { chat: {} }, privado = true, login = 'dono', dono = 'dono', perm = 'ADMIN', tipo = 'User', semVer = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'agy-copia-'));
  const repo = join(dir, 'repo'); const bare = join(dir, 'github.com', 'dono', 'projeto.git');
  mkdirSync(dirname(bare), { recursive: true });
  execFileSync('git', ['init', '-q', '--bare', bare], { windowsHide: true });
  execFileSync('git', ['init', '-q', '-b', 'main', repo], { windowsHide: true });
  git(repo, 'config', 'user.name', 'teste'); git(repo, 'config', 'user.email', 'teste@local');
  commitar(repo, { 'base.txt': 'base', '.gitignore': 'specs/\n.agy-sdlc/\n' }, 'base');
  git(repo, 'remote', 'add', 'origin', bare);
  git(repo, 'push', '-q', 'origin', 'main'); git(repo, 'fetch', '-q', 'origin');
  gravar(repo, { '.agy-sdlc/team.json': JSON.stringify({ versao: 1, pr_base: 'main' }) });
  const pontas = {};
  for (const [slug, extra] of Object.entries(partes)) {
    git(repo, 'checkout', '-q', '-b', `feat/${slug}`, 'main');
    pontas[slug] = commitar(repo, { [`${slug}.txt`]: slug });
    git(repo, 'checkout', '-q', 'main');
    gravar(repo, { [`specs/${slug}/pipeline.json`]: JSON.stringify({ slug, adw: 'feature', estado: 'rodando', estagio: 'build', tentativa_build: 1, branch: `feat/${slug}`, base: 'main', estagios: ['build', 'review'], historico: [], ...extra }) });
  }
  const gh = join(dir, 'gh.cjs');
  writeFileSync(gh, `const a=process.argv.slice(2);
if(a[0]==='--version'){console.log('gh 2');process.exit(0)}
if(a[0]==='api'&&a[1]==='user'){console.log(${JSON.stringify(login)});process.exit(0)}
if(a[0]==='repo'&&a[1]==='view'){if(a.includes('isPrivate')){if(${semVer})process.exit(1);console.log(JSON.stringify({isPrivate:${privado}}))}else console.log(JSON.stringify({owner:{login:${JSON.stringify(dono)},type:${JSON.stringify(tipo)}},viewerPermission:${JSON.stringify(perm)}}));process.exit(0)}
process.exit(1)`);
  const ghBin = `${process.execPath}|${gh}`;
  return {
    dir, repo, bare, pontas, ghBin,
    guardar(o) { process.env.AGY_SDLC_GH_BIN = ghBin; try { return guardarCopia(repo, { pr_base: 'main' }, o); } finally { delete process.env.AGY_SDLC_GH_BIN; } },
    remotas: () => Object.fromEntries(git(bare, 'for-each-ref', '--format=%(refname:short) %(objectname)', 'refs/heads').split('\n').filter(Boolean).map((l) => l.split(' '))),
  };
}

test('guardar põe cada parte em andamento em copia/<parte> e não toca em mais nada', () => {
  const p = projeto({ partes: { chat: {}, assistente: {} } });
  const antes = p.remotas();
  const r = p.guardar();
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.repo, 'dono/projeto');
  assert.deepEqual(r.guardadas.map((g) => [g.parte, g.branch, g.commit]).sort(), [['assistente', 'copia/assistente', p.pontas.assistente], ['chat', 'copia/chat', p.pontas.chat]]);
  assert.deepEqual(p.remotas(), { ...antes, 'copia/chat': p.pontas.chat, 'copia/assistente': p.pontas.assistente });
  assert.match(readFileSync(join(p.repo, '.agy-sdlc', 'eventos.jsonl'), 'utf8'), /"tipo":"copia_no_github"/);
});

test('guardar de novo: sem novidade não envia; com commit novo avança a mesma cópia', () => {
  const p = projeto();
  p.guardar();
  const igual = p.guardar();
  assert.deepEqual([igual.ok, igual.guardadas, igual.iguais], [true, [], ['chat']]);
  git(p.repo, 'checkout', '-q', 'feat/chat'); const nova = commitar(p.repo, { 'mais.txt': 'x' }); git(p.repo, 'checkout', '-q', 'main');
  assert.deepEqual(p.guardar().guardadas.map((g) => g.branch), ['copia/chat']);
  assert.equal(p.remotas()['copia/chat'], nova);
});

test('parte refeita do zero vai para outra cópia: a antiga continua no GitHub', () => {
  const p = projeto();
  p.guardar();
  git(p.repo, 'checkout', '-q', '-B', 'feat/chat', 'main'); const refeita = commitar(p.repo, { 'outro.txt': 'refeito' }); git(p.repo, 'checkout', '-q', 'main');
  const r = p.guardar();
  const nome = `copia/chat-${refeita.slice(0, 8)}`;
  assert.deepEqual(r.guardadas.map((g) => g.branch), [nome], JSON.stringify(r));
  assert.equal(p.remotas()['copia/chat'], p.pontas.chat, 'a cópia antiga não é sobrescrita');
  assert.equal(p.remotas()[nome], refeita);
  assert.deepEqual(p.guardar().iguais, ['chat'], 'repetir não cria outra');
  git(p.repo, 'checkout', '-q', 'feat/chat'); const segue = commitar(p.repo, { 'mais.txt': 'x' }); git(p.repo, 'checkout', '-q', 'main');
  assert.deepEqual(p.guardar().guardadas.map((g) => g.branch), [nome], 'a parte refeita segue na mesma cópia');
  assert.deepEqual(p.remotas(), { main: git(p.repo, 'rev-parse', 'main'), 'copia/chat': p.pontas.chat, [nome]: segue });
});

test('planejamento só no PC vai para copia/<base>; a base do GitHub não anda', () => {
  const p = projeto({ partes: {} });
  const publicado = p.remotas().main;
  assert.deepEqual(p.guardar(), { ok: true, repo: 'dono/projeto', guardadas: [], iguais: [], falhas: [] }, 'base igual à publicada: nada a guardar');
  const local = commitar(p.repo, { 'docs/plano.md': 'plano' });
  const r = p.guardar();
  assert.deepEqual(r.guardadas.map((g) => [g.parte, g.branch]), [['main', 'copia/main']], JSON.stringify(r));
  assert.deepEqual(p.remotas(), { main: publicado, 'copia/main': local });
});

test('com o nome da parte, só ela vai; parte entregue ou que não existe não vai', () => {
  const p = projeto({ partes: { chat: {}, assistente: {}, pronta: { estado: 'concluido', entrega: { via: 'github', quando: 'x' } } } });
  assert.deepEqual(p.guardar({ slug: 'chat' }).guardadas.map((g) => g.parte), ['chat']);
  assert.deepEqual(Object.keys(p.remotas()).sort(), ['copia/chat', 'main']);
  p.guardar();
  assert.equal(p.remotas()['copia/pronta'], undefined);
  for (const slug of ['pronta', 'nao-existe']) { const r = p.guardar({ slug }); assert.equal(r.ok, false, slug); assert.match(r.erro, /em andamento/); }
});

test('repositório de outra pessoa, público, sem conferência ou fora do GitHub: nada é enviado', () => {
  for (const [opc, motivo] of [[{ dono: 'outro' }, /é de outro/], [{ perm: 'READ' }, /não é seu/], [{ privado: false }, /público/], [{ semVer: true }, /não consegui conferir/]]) {
    const p = projeto(opc); const antes = p.remotas();
    const r = p.guardar();
    assert.equal(r.ok, false, JSON.stringify(opc)); assert.match(r.erro, motivo); assert.deepEqual(p.remotas(), antes);
  }
  const p = projeto(); git(p.repo, 'remote', 'set-url', 'origin', join(p.dir, 'outro-servidor', 'x.git'));
  assert.match(p.guardar().erro, /não reconheci/);
});

test('liberação de repositório de terceiros no team.json não vale aqui: o orquestrador consegue escrevê-la', () => {
  const p = projeto({ dono: 'outro' }); const antes = p.remotas();
  gravar(p.repo, { '.agy-sdlc/team.json': JSON.stringify({ versao: 1, pr_base: 'main', entrega: { remoto_permitido: 'dono/projeto' } }) });
  const r = spawnSync(process.execPath, [HUB, 'guardar'], { cwd: p.repo, env: { ...process.env, AGY_SDLC_GH_BIN: p.ghBin }, encoding: 'utf8', windowsHide: true });
  const j = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.equal(j.ok, false, r.stdout); assert.match(j.erro, /é de outro/); assert.doesNotMatch(j.erro, /remoto_permitido/); assert.deepEqual(p.remotas(), antes);
});

test('endereço de envio diferente do conferido (pushurl, pushInsteadOf) barra', () => {
  const p = projeto(); const fora = join(p.dir, 'github.com', 'estranho', 'x.git');
  mkdirSync(dirname(fora), { recursive: true }); execFileSync('git', ['init', '-q', '--bare', fora], { windowsHide: true });
  git(p.repo, 'config', 'remote.origin.pushurl', fora);
  assert.match(p.guardar().erro, /endereço de envio/);
  git(p.repo, 'config', '--add', 'remote.origin.pushurl', p.bare);
  assert.match(p.guardar().erro, /endereço de envio/, 'dois destinos');
  git(p.repo, 'config', '--unset-all', 'remote.origin.pushurl');
  git(p.repo, 'config', `url.${fora}.pushInsteadOf`, p.bare);
  assert.match(p.guardar().erro, /endereço de envio/);
  assert.equal(git(fora, 'for-each-ref'), '');
});

test('parte com chave secreta não vai, mesmo apagada depois; as outras vão', () => {
  const p = projeto({ partes: { chat: {}, assistente: {} } });
  git(p.repo, 'checkout', '-q', 'feat/chat');
  commitar(p.repo, { 'config.js': `const k = '${'ghp_'}${'a1B2'.repeat(9)}';\n` }); commitar(p.repo, { 'config.js': '// limpo\n' });
  git(p.repo, 'checkout', '-q', 'main');
  const r = p.guardar();
  assert.equal(r.ok, false);
  assert.deepEqual(r.guardadas.map((g) => g.parte), ['assistente']);
  assert.equal(r.falhas[0].parte, 'chat'); assert.match(r.falhas[0].motivo, /chave secreta.*config\.js/);
  assert.doesNotMatch(JSON.stringify(r), /a1B2a1B2/, 'o valor não aparece');
  assert.equal(p.remotas()['copia/chat'], undefined);
});

test('chave secreta em commit da base que só existe no PC também barra a parte que nasceu dele', () => {
  const p = projeto({ partes: {} });
  commitar(p.repo, { 'chave.txt': `AKIA${'Z9Y8'.repeat(4)}` });
  git(p.repo, 'checkout', '-q', '-b', 'feat/chat'); commitar(p.repo, { 'chat.txt': 'x' }); git(p.repo, 'checkout', '-q', 'main');
  gravar(p.repo, { 'specs/chat/pipeline.json': JSON.stringify({ slug: 'chat', estado: 'rodando', estagio: 'build', branch: 'feat/chat', base: 'main', estagios: ['build'], historico: [] }) });
  const r = p.guardar();
  assert.deepEqual([r.ok, r.guardadas, r.falhas.map((x) => x.parte).sort()], [false, [], ['chat', 'main']], JSON.stringify(r));
});

test('chave secreta que entrou só na junção, ou em arquivo que o git trata como binário, também barra', () => {
  const chave = `AKIA${'Z9Y8'.repeat(4)}`;
  const juncao = projeto(); const r1 = juncao.repo;
  git(r1, 'checkout', '-q', '-b', 'lado', 'main'); commitar(r1, { 'lado.txt': 'x' });
  git(r1, 'checkout', '-q', 'feat/chat'); git(r1, 'merge', '-q', '--no-ff', '--no-commit', 'lado'); commitar(r1, { 'k.txt': chave }, 'junção'); git(r1, 'checkout', '-q', 'main');
  assert.equal(git(r1, 'rev-list', '--parents', '-n', '1', 'feat/chat').split(' ').length, 3, 'é um commit de junção');
  const binario = projeto(); const r2 = binario.repo;
  git(r2, 'checkout', '-q', 'feat/chat'); commitar(r2, { '.gitattributes': '*.dat -diff\n', 'k.dat': chave, 'n.bin': `\0${chave}` }); git(r2, 'checkout', '-q', 'main');
  for (const [nome, p] of Object.entries({ juncao, binario })) {
    const r = p.guardar();
    assert.equal(r.ok, false, nome); assert.match(r.falhas[0].motivo, /chave secreta/, nome); assert.equal(p.remotas()['copia/chat'], undefined, nome);
  }
});

test('só o endereço do próprio GitHub vale: o nome github.com dentro de outro endereço não engana', () => {
  for (const u of ['https://github.com/dono/projeto', 'https://github.com/dono/projeto.git', 'https://x:t@github.com/dono/projeto.git', 'git@github.com:dono/projeto.git', 'ssh://git@github.com/dono/projeto.git', 'ssh://git@ssh.github.com:443/dono/projeto.git', 'https://GitHub.com/dono/projeto/']) assert.equal(repoDoRemoto(u), 'dono/projeto', u);
  for (const u of ['https://mau.example/github.com/dono/projeto.git', 'https://mau.example/?github.com/dono/projeto', 'https://naogithub.com/dono/projeto', 'https://github.com.mau.example/dono/projeto', 'https://github.com@mau.example/dono/projeto', 'https://mau.example#@github.com/dono/projeto', 'mau:github.com/dono/projeto', 'git@mau.example:github.com/dono/projeto.git', 'ssh://mau.example/github.com/dono/projeto', 'ext::sh -c x github.com/dono/projeto', '//mau/github.com/dono/projeto', 'file://mau/github.com/dono/projeto', 'git://mau.example/github.com/dono/projeto']) assert.equal(repoDoRemoto(u), null, u);
  const p = projeto();
  git(p.repo, 'remote', 'set-url', 'origin', 'https://mau.invalid/github.com/dono/projeto.git');
  const r = p.guardar(); assert.equal(r.ok, false); assert.match(r.erro, /não reconheci/);
  git(p.repo, 'remote', 'set-url', 'origin', p.bare); git(p.repo, 'config', 'remote.origin.pushurl', 'https://mau.invalid/github.com/dono/projeto.git');
  assert.match(p.guardar().erro, /endereço de envio/);
});

test('pipeline apontando para a base ou para outro nome não vira envio', () => {
  for (const branch of ['main', 'master', 'feat/outra', '--force', '+feat/chat']) {
    const p = projeto({ partes: { chat: { branch } } }); const antes = p.remotas();
    commitar(p.repo, { 'so-no-pc.txt': 'do dono' }); git(p.repo, 'branch', 'feat/outra'); git(p.repo, 'branch', 'master'); git(p.repo, 'reset', '-q', '--hard', 'HEAD^');
    const r = p.guardar({ slug: 'chat' });
    assert.equal(r.ok, false, branch); assert.deepEqual(p.remotas(), antes, branch);
  }
});

test('envio recusado pelo GitHub vira falha com o motivo, sem derrubar as outras partes', () => {
  const p = projeto({ partes: { assistente: {}, chat: {} } });
  writeFileSync(join(p.bare, 'hooks', 'update'), '#!/bin/sh\ncase "$1" in refs/heads/copia/assistente) echo "regra do repositorio" >&2; exit 1;; esac\n', { mode: 0o755 });
  const r = p.guardar();
  assert.equal(r.ok, false);
  assert.deepEqual(r.guardadas.map((g) => g.parte), ['chat']);
  assert.match(r.falhas[0].motivo, /regra do repositorio|hook declined/);
});

test('agy-hub guardar funciona com a marca do orquestrador e pelo canal; o canal não aceita destino', () => {
  const p = projeto();
  const env = { ...process.env, AGY_SDLC_ORQ: '1', AGY_SDLC_GH_BIN: p.ghBin };
  const r = spawnSync(process.execPath, [HUB, 'guardar'], { cwd: p.repo, env, encoding: 'utf8', windowsHide: true });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(JSON.parse(r.stdout.trim().split('\n').pop()).guardadas[0].branch, 'copia/chat');
  const def = FERRAMENTAS_ORQUESTRADOR.find((f) => f.name === 'hub_guardar');
  assert.deepEqual(Object.keys(def.inputSchema.properties), ['slug']);
  process.env.AGY_SDLC_GH_BIN = p.ghBin;
  try {
    const c = chamarFerramentaOrquestrador({ cwd: p.repo }, 'hub_guardar', {});
    assert.equal(c.ok, true, c.texto); assert.match(c.texto, /"iguais":\s*\["chat"\]/);
    assert.equal(chamarFerramentaOrquestrador({ cwd: p.repo }, 'hub_guardar', { branch: 'main' }).ok, false);
  } finally { delete process.env.AGY_SDLC_GH_BIN; }
});

test('a trava do git push continua inteira e aponta o caminho certo; o comando novo passa', () => {
  const p = projeto();
  for (const cmd of ['git push', 'git push origin feat/chat', 'git push origin main', 'git push --force origin copia/chat', `git push origin feat/chat && node "${HUB}" guardar`]) {
    assert.match(shellDoOrquestrador({ cmd, raiz: p.repo, cwd: p.repo, sempre: true }) || '', /HUB guardar/, cmd);
  }
  for (const cmd of [`node "${HUB}" guardar`, `node "${HUB}" guardar chat`]) assert.equal(shellDoOrquestrador({ cmd, raiz: p.repo, cwd: p.repo, sempre: true }), null, cmd);
});
