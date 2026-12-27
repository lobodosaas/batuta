import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
const HUB = join(AQUI, '..', 'plugin', 'hub', 'agy-hub.mjs');
const HOOKS = join(AQUI, '..', 'plugin', 'hooks');
const FAKE = join(AQUI, 'fake-agy.mjs');

// Projeto "em andamento" como o Prumo: caminho com espaço, worktrees fora do repo (também com espaço),
// dependências e .env vindos de outra pasta, e um comando de preparo (o "db push").
test('projeto em andamento: caminho com espaço, worktrees fora do repo e preparo de cada worktree', { timeout: 180000 }, () => {
  const raiz = join(mkdtempSync(join(tmpdir(), 'agy wt-')), 'Meus Projetos');
  const repo = join(raiz, 'app');
  mkdirSync(repo, { recursive: true });
  const g = (...a) => execFileSync('git', a, { windowsHide: true, cwd: repo, stdio: 'ignore' });
  g('init', '-q', '-b', 'main');
  writeFileSync(join(repo, '.gitignore'), 'node_modules\n.env\npreparado.txt\n.agy-sdlc/\nspecs/*/runs/\nspecs/*/.lock\ncenario.json\nfake-estado.json\nrubrica.md\n');
  g('add', '.'); g('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init');
  g('branch', 'integ/paridade');
  // "Origem" das dependências e do .env: a integração atual do projeto, fora do repo.
  mkdirSync(join(raiz, 'wt', 'integracao', 'node_modules', 'pacote'), { recursive: true });
  writeFileSync(join(raiz, 'wt', 'integracao', 'node_modules', 'pacote', 'index.js'), 'module.exports = 1;\n');
  writeFileSync(join(raiz, 'wt', 'integracao', '.env'), 'DATABASE_URL="file:./dev.db"\n');

  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({
    pr_base: 'integ/paridade',
    wt_dir: '../wt agy',
    preparar: {
      links: [{ de: '../wt/integracao/node_modules', para: 'node_modules' }],
      copiar: [{ de: '../wt/integracao/.env', para: '.env' }],
      cmd: 'node -e "require(\'fs\').writeFileSync(\'preparado.txt\', require(\'path\').basename(process.cwd()))"',
    },
    verify: { cmd: 'node -e "require(\'./node_modules/pacote\'); process.exit(require(\'fs\').existsSync(\'.env\') ? 0 : 1)"', timeout_s: 60 },
    run: { cmd: 'node -e "require(\'http\').createServer((q,s)=>s.end(\'ok\')).listen({port})"', health: 'http://127.0.0.1:{port}/', port: 18768, timeout_s: 20 },
  }));
  mkdirSync(join(repo, 'specs', 'r14', 'tarefas'), { recursive: true });
  writeFileSync(join(repo, 'specs', 'r14', 'SPEC.md'), '# SPEC\n');
  writeFileSync(join(repo, 'specs', 'r14', 'tarefas', 'dev-1.md'), '# dev-1\n');
  writeFileSync(join(repo, 'specs', 'r14', 'tarefas', 'dev-2.md'), '# dev-2\n');
  writeFileSync(join(repo, 'cenario.json'), '{}');
  const env = { ...process.env, AGY_SDLC_AGY_BIN: `${process.execPath}|${FAKE}`, FAKE_AGY_CENARIO: join(repo, 'cenario.json'), FAKE_AGY_ESTADO: join(repo, 'fake-estado.json'), AGY_SDLC_ESTUDIO_AUTO: '0' };
  const hub = (...a) => { try { return JSON.parse(execFileSync(process.execPath, [HUB, ...a], { windowsHide: true, cwd: repo, env, encoding: 'utf8' }).trim().split('\n').pop()); } catch (e) { return JSON.parse(String(e.stdout).trim().split('\n').pop()); } };

  const i = hub('init', 'r14');
  assert.equal(i.ok, true, JSON.stringify(i));
  const wtRaiz = join(raiz, 'wt agy', 'r14');
  assert.ok(existsSync(join(wtRaiz, 'integracao')), 'integração fora do repo, em wt_dir');
  assert.ok(!existsSync(join(repo, '.agy-sdlc', 'wt')), 'nada de worktree dentro do repo');
  assert.equal(readFileSync(join(wtRaiz, 'integracao', 'preparado.txt'), 'utf8'), 'integracao', 'comando de preparo rodou na integração');

  const passos = [];
  for (let k = 0; k < 8; k++) { const r = hub('stage', 'r14'); passos.push(`${r.estagio}:${r.resultado}`); if (r.estado !== 'rodando') break; }
  assert.deepEqual(passos, ['build:pass', 'review:pass', 'e2e:pass', 'document:pass'], 'o verify enxerga node_modules ligado e .env copiado');
  for (const d of ['dev-1', 'dev-2']) {
    assert.ok(lstatSync(join(wtRaiz, d, 'node_modules')).isSymbolicLink(), `${d}: node_modules é link para a integração do projeto`);
    assert.match(readFileSync(join(wtRaiz, d, '.env'), 'utf8'), /DATABASE_URL/);
    assert.equal(readFileSync(join(wtRaiz, d, 'preparado.txt'), 'utf8'), d);
  }
  const log = execFileSync('git', ['log', '--name-only', '--format=', 'feat/r14'], { windowsHide: true, cwd: repo, encoding: 'utf8' });
  assert.doesNotMatch(log, /node_modules|\.env|preparado\.txt/, 'nada do preparo entra nos commits');

  writeFileSync(join(repo, 'rubrica.md'), '# ok\n');
  assert.equal(hub('approve', 'r14', '--rubrica', join(repo, 'rubrica.md')).estado, 'concluido');
  hub('ausente');
  const e = hub('entregar', 'r14');
  assert.equal(e.ok, true, JSON.stringify(e));
  assert.equal(e.entrega.base, 'integ/paridade');
  assert.match(execFileSync('git', ['ls-tree', '-r', '--name-only', 'integ/paridade'], { windowsHide: true, cwd: repo, encoding: 'utf8' }), /arquivo-dev-1\.txt/);

  // Limpar remove os worktrees mas NÃO o destino do link (o node_modules da integração do projeto).
  const l = hub('limpar', 'r14');
  assert.equal(l.ok, true, JSON.stringify(l));
  assert.ok(!existsSync(wtRaiz), 'worktrees da demanda removidos');
  assert.ok(existsSync(join(raiz, 'wt', 'integracao', 'node_modules', 'pacote', 'index.js')), 'a origem do link continua intacta');
  assert.match(execFileSync('git', ['branch', '--list', 'feat/r14*'], { windowsHide: true, cwd: repo, encoding: 'utf8' }), /feat\/r14/, 'branches ficam');
  mkdirSync(join(wtRaiz, 'dev-1'), { recursive: true });

  // O guard barra edição à mão nos worktrees, mesmo fora do repo.
  const saida = execFileSync(process.execPath, [join(HOOKS, 'guard-orquestrador.mjs')], { windowsHide: true, input: JSON.stringify({ cwd: repo, tool_input: { file_path: join(wtRaiz, 'dev-1', 'arquivo-dev-1.txt') } }), encoding: 'utf8', env: { ...process.env, AGY_SDLC_DENTRO_ESTUDIO: '1' } });
  assert.match(saida, /"permissionDecision":"deny"/);
});
