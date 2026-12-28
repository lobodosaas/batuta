// W10: a senha do servidor do OpenCode do orquestrador fora do alcance dos outros processos do mesmo usuário (Linux).
// O OpenCode só aceita a senha por variável; no ambiente inicial do processo ela ficaria em /proc/<pid>/environ. A senha
// vai por um descritor e a biblioteca nativo/sem-despejo.c a põe na variável e marca o processo como não despejável.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { FD_DA_SENHA, ambienteComSenhaPorDescritor, ambienteLegivel, bibliotecaIntacta, compilarSemDespejo, entregarSenha, limparAmbienteDaPonte, MARCA_DA_PONTE, senhaExposta, stdioComSenha } from '../plugin/hub/lib/sem-despejo.mjs';

const temCompilador = () => ['cc', 'gcc', 'clang'].some((c) => { try { execFileSync(c, ['--version'], { stdio: 'ignore', windowsHide: true }); return true; } catch { return false; } });
const pular = process.platform !== 'linux' ? 'só no Linux (/proc)' : !temCompilador() ? 'sem compilador C' : false;
const SENHA = 'senha-de-teste-7f3a9c';
const PROGRAMA = basename(process.execPath);
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
const lib = () => { const r = compilarSemDespejo(mkdtempSync(join(tmpdir(), 'w10-lib-'))); assert.ok(r.lib, r.motivo); return r.lib; };

/** Abre um processo que imprime a variável e fica de pé; devolve o que ele imprimiu e o processo. */
async function abrir(cmd, args, env, { senha = SENHA } = {}) {
  const p = spawn(cmd, args, { env, stdio: stdioComSenha(['ignore', 'pipe', 'pipe']), windowsHide: true });
  if (senha !== null) entregarSenha(p, senha);
  let saida = '';
  p.stdout.on('data', (d) => { saida += d; });
  for (let i = 0; i < 100 && !saida.includes('\n') && p.exitCode === null; i++) await dormir(50);
  return { p, saida: () => saida.trim() };
}
const IMPRIME = ['-e', 'console.log(process.env.SEGREDO_T ?? "vazio"); setTimeout(() => {}, 20000)'];

test('W10: a biblioteca compila numa pasta privada; sem compilador ou sem a fonte, diz o motivo', { skip: pular }, () => {
  const pasta = mkdtempSync(join(tmpdir(), 'w10-lib-'));
  const r = compilarSemDespejo(pasta);
  assert.ok(r.lib && existsSync(r.lib), r.motivo);
  assert.equal(statSync(r.lib).mode & 0o077, 0, 'só o dono');
  assert.match(compilarSemDespejo(pasta, { compiladores: ['compilador-que-nao-existe'] }).motivo, /nenhum compilador/);
  assert.match(compilarSemDespejo(pasta, { fonte: join(pasta, 'nao-existe.c') }).motivo, /fonte ausente/);
});

test('W10: a biblioteca trocada depois de compilada é percebida', { skip: pular }, () => {
  const r = compilarSemDespejo(mkdtempSync(join(tmpdir(), 'w10-lib-')));
  assert.equal(bibliotecaIntacta(r.lib, r.marca), true);
  writeFileSync(r.lib, 'outra coisa');
  assert.equal(bibliotecaIntacta(r.lib, r.marca), false);
  assert.equal(bibliotecaIntacta(join(tmpdir(), 'nao-existe.so'), r.marca), false);
  assert.equal(bibliotecaIntacta(r.lib, null), false);
});

test('W10: o ambiente do processo leva a biblioteca e os nomes, nunca a senha', () => {
  const env = ambienteComSenhaPorDescritor({ PATH: '/bin', LD_PRELOAD: '/outra.so', OPENCODE_SERVER_PASSWORD: 'x', OPENCODE_PASSWORD: 'y' }, '/p/sem-despejo.so');
  assert.deepEqual(env, { PATH: '/bin', LD_PRELOAD: '/p/sem-despejo.so:/outra.so', BATUTA_SENHA_FD: String(FD_DA_SENHA), BATUTA_SENHA_VAR: 'OPENCODE_SERVER_PASSWORD', BATUTA_SENHA_EXE: 'opencode' });
  assert.deepEqual(stdioComSenha('inherit'), ['inherit', 'inherit', 'inherit', 'pipe']);
  assert.deepEqual(stdioComSenha(['pipe', 1, 2]), ['pipe', 1, 2, 'pipe']);
});

test('W10: a senha chega ao programa pelo descritor e o ambiente dele não é legível por outro processo', { skip: pular }, async () => {
  const env = ambienteComSenhaPorDescritor({ ...process.env }, lib(), { variavel: 'SEGREDO_T', programa: PROGRAMA });
  const { p, saida } = await abrir(process.execPath, IMPRIME, env);
  try {
    assert.equal(saida(), SENHA, 'o programa enxerga a senha na variável');
    assert.equal(ambienteLegivel(p.pid), false, 'processo não despejável: /proc/<pid>/environ é do root');
    assert.equal(senhaExposta([p.pid], SENHA), null);
    // Outro processo do mesmo usuário (não o pai) também não lê, e o `ps` com o ambiente não mostra.
    assert.throws(() => execFileSync('cat', [`/proc/${p.pid}/environ`], { stdio: 'pipe', windowsHide: true }));
    assert.ok(!execFileSync('ps', ['eww', '-p', String(p.pid)], { encoding: 'latin1', windowsHide: true }).includes(SENHA));
  } finally { p.kill('SIGKILL'); }
});

test('W10: sem a biblioteca, a senha no ambiente fica à vista e a conferência aponta o processo', { skip: pular }, async () => {
  const { p } = await abrir(process.execPath, IMPRIME, { ...process.env, SEGREDO_T: SENHA }, { senha: null });
  try {
    assert.equal(ambienteLegivel(p.pid), true);
    assert.equal(senhaExposta([p.pid], SENHA), p.pid);
    assert.equal(senhaExposta([p.pid], 'outra-senha'), null);
    // Sem raízes, a conferência olha todos os processos: pega o que não descende de ninguém conhecido.
    assert.equal(senhaExposta(null, SENHA), p.pid);
    assert.equal(senhaExposta(null, 'outra-senha'), null);
  } finally { p.kill('SIGKILL'); }
});

test('W10: o programa aberto por um script recebe a senha; o script e os auxiliares dele não a consomem', { skip: pular }, async () => {
  // O `opencode` do PATH pode ser um script: roda auxiliares (aqui o `true` e o `cat`) e só então o programa.
  const pasta = mkdtempSync(join(tmpdir(), 'w10-script-'));
  const script = join(pasta, 'atalho');
  writeFileSync(script, `#!/bin/sh\n/usr/bin/true\ncat /dev/null\nexec "${process.execPath}" "$@"\n`);
  chmodSync(script, 0o755);
  const env = ambienteComSenhaPorDescritor({ ...process.env }, lib(), { variavel: 'SEGREDO_T', programa: PROGRAMA });
  const { p, saida } = await abrir(script, IMPRIME, env);
  try {
    assert.equal(saida(), SENHA);
    assert.equal(senhaExposta([p.pid], SENHA), null, 'a senha não foi para o ambiente inicial do programa');
    assert.equal(ambienteLegivel(p.pid), false);
  } finally { p.kill('SIGKILL'); }
});

test('W10: descendente que herda a senha no ambiente é apontado pela conferência', { skip: pular }, async () => {
  // Um filho aberto com a variável no ambiente e sem a biblioteca (como um binário estático, que ignora LD_PRELOAD).
  const codigo = `const { spawn } = require('node:child_process'); const env = { ...process.env }; delete env.LD_PRELOAD; const f = spawn('sleep', ['20'], { env, stdio: 'ignore', windowsHide: true }); console.log(f.pid); setTimeout(() => {}, 20000)`;
  const env = ambienteComSenhaPorDescritor({ ...process.env }, lib(), { variavel: 'SEGREDO_T', programa: PROGRAMA });
  const { p, saida } = await abrir(process.execPath, ['-e', codigo], env);
  const filho = Number(saida());
  try {
    assert.ok(filho > 0, saida());
    assert.ok(readFileSync(`/proc/${filho}/environ`, 'latin1').includes(SENHA), 'o filho herdou a variável');
    assert.equal(senhaExposta([p.pid], SENHA), filho, 'a conferência desce nos descendentes');
  } finally { try { process.kill(filho, 'SIGKILL'); } catch { /* já saiu */ } p.kill('SIGKILL'); }
});

test('W10: sem senha no descritor o programa não abre (ele geraria uma senha que o lançador não conhece)', { skip: pular }, async () => {
  const env = ambienteComSenhaPorDescritor({ ...process.env }, lib(), { variavel: 'SEGREDO_T', programa: PROGRAMA });
  const p = spawn(process.execPath, IMPRIME, { env, stdio: stdioComSenha(['ignore', 'pipe', 'pipe']), windowsHide: true });
  p.stdio[FD_DA_SENHA].end();
  const codigo = await new Promise((ok) => p.once('exit', ok));
  assert.equal(codigo, 98);
});

test('W10: o processo que guarda a senha se reabre fechado: mesmo pid, não despejável e sem inspetor por SIGUSR1', { skip: pular || (typeof process.execve !== 'function' ? 'Node sem process.execve' : false) }, async () => {
  const modulo = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '..', 'plugin', 'hub', 'lib', 'sem-despejo.mjs')).href;
  const pasta = mkdtempSync(join(tmpdir(), 'w10-reabre-'));
  const script = join(pasta, 'ponte.mjs');
  // Como a ponte: ouvinte do sinal, reabre se ainda está legível, e então diz como ficou.
  writeFileSync(script, `import { ambienteLegivel, reabrirComBiblioteca } from ${JSON.stringify(modulo)};
import inspector from 'node:inspector';
process.on('SIGUSR1', () => {});
if (ambienteLegivel(process.pid)) { console.log('antes ' + process.pid); reabrirComBiblioteca(process.argv[2]); }
console.log(JSON.stringify({ pid: process.pid, legivel: ambienteLegivel(process.pid), marca: process.env.BATUTA_PONTE_PROTEGIDA, semSinal: process.execArgv.includes('--disable-sigusr1') }));
setTimeout(() => console.log('inspetor ' + (inspector.url() ? 'aberto' : 'fechado')), 1500);
setTimeout(() => {}, 20000);
`);
  const p = spawn(process.execPath, [script, lib()], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let saida = '';
  p.stdout.on('data', (d) => { saida += d; });
  try {
    for (let i = 0; i < 100 && !saida.includes('}') && p.exitCode === null; i++) await dormir(50);
    const [antes, depois] = saida.trim().split('\n');
    const estado = JSON.parse(depois);
    assert.equal(antes, `antes ${p.pid}`);
    assert.equal(estado.pid, p.pid, 'a reabertura troca a imagem do processo, não o pid');
    assert.equal(estado.legivel, false);
    assert.equal(estado.marca, '1');
    assert.equal(ambienteLegivel(p.pid), false, 'outro processo não lê o ambiente dele');
    assert.equal(estado.semSinal, process.allowedNodeEnvironmentFlags.has('--disable-sigusr1'));
    process.kill(p.pid, 'SIGUSR1');
    for (let i = 0; i < 60 && !saida.includes('inspetor') && p.exitCode === null; i++) await dormir(50);
    assert.match(saida, /inspetor fechado/);
  } finally { p.kill('SIGKILL'); }
});

test('W10: a ponte que reabriu e continua legível não abre o orquestrador', { skip: pular }, () => {
  // A marca diz que a reabertura já aconteceu; sem a biblioteca carregada, o processo segue legível.
  const pasta = mkdtempSync(join(tmpdir(), 'w10-ponte-'));
  const abertura = join(pasta, 'abertura.json');
  writeFileSync(abertura, JSON.stringify({ cwd: pasta, arqPonte: join(pasta, 'cfg', 'ponte.json') }));
  const ponte = join(dirname(fileURLToPath(import.meta.url)), '..', 'plugin', 'hub', 'ponte-opencode.mjs');
  const env = { ...process.env, BATUTA_PONTE_PROTEGIDA: '1' };
  delete env.LD_PRELOAD;
  const r = spawnSync(process.execPath, [ponte, abertura], { env, encoding: 'utf8', timeout: 60000, windowsHide: true });
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /não ficou protegido/);
});

// Medido no OpenCode 2.6.7: ele repassa o ambiente inteiro ao servidor MCP que abre, e do canal nascem o hub e o time. Com a biblioteca a
// caixa isolada do Codex e a do navegador não abrem; com a configuração, o OpenCode do time receberia o canal do orquestrador.
test('W10: o que a ponte pôs no ambiente não passa do canal para o hub e o time; o que é do dono fica', () => {
  const daPonte = { [MARCA_DA_PONTE]: '1', LD_PRELOAD: '/x/sem-despejo.so:/dono/outra.so', OPENCODE_CONFIG: '/x/canal-opencode.json', OPENCODE_CONFIG_PROJECT_DISABLE: '1', OPENCODE_DISABLE_AUTOUPDATE: '1' };
  assert.deepEqual(limparAmbienteDaPonte({ ...daPonte, PATH: '/bin' }), { PATH: '/bin', LD_PRELOAD: '/dono/outra.so' });
  assert.deepEqual(limparAmbienteDaPonte({ [MARCA_DA_PONTE]: '1', LD_PRELOAD: '/x/sem-despejo.so' }), {});
  const doDono = { OPENCODE_CONFIG: '/dono/opencode.json', LD_PRELOAD: '/dono/outra.so' };
  assert.deepEqual(limparAmbienteDaPonte({ ...doDono }), doDono, 'sem a marca da ponte não mexe');
  const raiz = join(dirname(fileURLToPath(import.meta.url)), '..', 'plugin', 'hub');
  assert.match(readFileSync(join(raiz, 'ponte-opencode.mjs'), 'utf8'), /'serve'.*\[MARCA_DA_PONTE\]: '1'/, 'a ponte marca o servidor');
  assert.match(readFileSync(join(raiz, 'mcp-batuta.mjs'), 'utf8'), /^limparAmbienteDaPonte\(process\.env\)/m, 'o canal limpa antes de atender');
});
