// Detecta como o projeto funciona e sugere o team.json, para projetos novos e já em andamento.
// Só lê arquivos e o git; nunca grava. Cada escolha vem com a evidência (o arquivo ou script que a justifica).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { git } from './git.mjs';

const ler = (arq) => { try { return readFileSync(arq, 'utf8'); } catch { return null; } };
// JSON com comentários (tsconfig): tira comentários fora de strings, para não confundir "**/*.ts" com "/*".
export function semComentarios(t) {
  let out = '', i = 0, str = false;
  while (i < t.length) {
    const c = t[i], d = t[i + 1];
    if (str) { out += c; if (c === '\\') { out += d ?? ''; i += 2; continue; } if (c === '"') str = false; i++; continue; }
    if (c === '"') { str = true; out += c; i++; continue; }
    if (c === '/' && d === '/') { while (i < t.length && t[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { i += 2; while (i < t.length && !(t[i] === '*' && t[i + 1] === '/')) i++; i += 2; continue; }
    out += c; i++;
  }
  return out;
}
export const lerJsonc = (arq) => {
  const t = ler(arq);
  if (!t) return null;
  const limpo = t.replace(/^﻿/, '');
  try { return JSON.parse(limpo); } catch { /* tem comentário ou vírgula sobrando */ }
  try { return JSON.parse(semComentarios(limpo).replace(/,(\s*[}\]])/g, '$1')); } catch { return null; }
};

const GERENCIADORES = [
  { nome: 'pnpm', locks: ['pnpm-lock.yaml'], instalar: 'pnpm install --frozen-lockfile', rodar: (s) => `pnpm ${s}` },
  { nome: 'yarn', locks: ['yarn.lock'], instalar: 'yarn install --frozen-lockfile', rodar: (s) => `yarn ${s}` },
  { nome: 'bun', locks: ['bun.lock', 'bun.lockb'], instalar: 'bun install --frozen-lockfile', rodar: (s) => `bun run ${s}` },
  { nome: 'npm', locks: ['package-lock.json'], instalar: 'npm ci --no-audit --no-fund', rodar: (s) => (s === 'test' ? 'npm test' : `npm run ${s}`) },
];
/**
 * Gerenciador de pacotes pelo lockfile: comando de instalação limpa e de rodar script. Com mais de um lockfile, vale o que
 * mudou por último no git: o outro é sobra de quem trocou de gerenciador, e a instalação limpa por ele falha.
 */
function gerenciador(repo) {
  const achados = GERENCIADORES.flatMap((g) => g.locks.filter((l) => existsSync(join(repo, l))).map((lock) => ({ ...g, lock })));
  if (!achados.length) return { ...GERENCIADORES.at(-1), instalar: 'npm install --no-audit --no-fund', lock: null };
  if (new Set(achados.map((a) => a.nome)).size === 1) return achados[0];
  const mudou = (l) => Number(git(repo, ['log', '-1', '--format=%ct', '--', l], { permitirFalha: true }) || 0);
  return achados.map((a) => ({ a, t: mudou(a.lock) })).sort((x, y) => y.t - x.t)[0].a; // empate: a ordem da lista
}

/** tsconfig que confere os arquivos do app, ou null. A raiz só com `references` não confere nenhum (modelo do Vite). */
function tsconfigDoApp(repo, deps) {
  if (!deps.typescript) return null;
  if (existsSync(join(repo, 'tsconfig.app.json'))) return 'tsconfig.app.json';
  const raiz = lerJsonc(join(repo, 'tsconfig.json'));
  return raiz && !(Array.isArray(raiz.files) && !raiz.files.length && !raiz.include) ? 'tsconfig.json' : null;
}

/** Testes em supabase/tests: 'deno' (rodam sozinhos), 'sql' (pedem o banco no ar) ou null. */
function testesDoSupabase(repo) {
  let nomes = [];
  try { nomes = readdirSync(join(repo, 'supabase', 'tests'), { recursive: true }).map(String); } catch { return null; }
  if (nomes.some((n) => /[._]test\.[cm]?[jt]sx?$/.test(n) && /\bDeno\.test\b/.test(ler(join(repo, 'supabase', 'tests', n)) || ''))) return 'deno';
  return nomes.some((n) => /\.sql$/.test(n)) ? 'sql' : null;
}
// Sem a variável, o Deno instala o package.json no node_modules do worktree e quebra a conferência de tipos.
const DENO_SUPABASE = `${process.platform === 'win32' ? 'set "DENO_NO_PACKAGE_JSON=1" && ' : 'DENO_NO_PACKAGE_JSON=1 '}deno test --no-lock -A supabase/tests`;

/** O projeto varre todos os arquivos (então worktrees dentro dele entrariam no typecheck/testes)? */
function varreTudo(repo) {
  const motivos = [];
  const ts = lerJsonc(join(repo, 'tsconfig.json'));
  if (ts && (!ts.include || ts.include.some((p) => /^\*\*\//.test(p) || p === '.' || p === './')) && !(ts.exclude || []).some((e) => /agy-sdlc/.test(e))) motivos.push(`tsconfig.json inclui ${JSON.stringify(ts.include || '(tudo)')}`);
  for (const f of ['vitest.config.ts', 'vitest.config.mts', 'vitest.config.js', 'jest.config.js', 'jest.config.ts']) {
    const t = ler(join(repo, f));
    if (t && !/include\s*:/.test(t) && !/roots\s*:|testMatch\s*:/.test(t)) motivos.push(`${f} sem include (busca testes no projeto inteiro)`);
  }
  if (!motivos.length && existsSync(join(repo, 'package.json')) && (existsSync(join(repo, 'eslint.config.js')) || existsSync(join(repo, 'eslint.config.mjs')) || existsSync(join(repo, '.eslintrc.json')))) motivos.push('eslint configurado na raiz');
  return motivos;
}

/** Branch base: integração em andamento > dev > branch padrão do remoto > atual. */
function base(repo) {
  const existe = (b) => git(repo, ['rev-parse', '--verify', '--quiet', `refs/heads/${b}`], { permitirFalha: true }) !== null;
  const linhas = (git(repo, ['worktree', 'list', '--porcelain'], { permitirFalha: true }) || '').split(/\r?\n/);
  const nosWorktrees = linhas.filter((l) => l.startsWith('branch refs/heads/')).map((l) => l.slice(18));
  const integ = nosWorktrees.filter((b) => /^(integ|integra|integration|integracao)[/-]/i.test(b));
  if (integ.length) {
    const recente = integ.map((b) => ({ b, t: Number(git(repo, ['log', '-1', '--format=%ct', b], { permitirFalha: true }) || 0) })).sort((a, c) => c.t - a.t)[0].b;
    return { valor: recente, evidencia: `branch de integração com worktree aberto (${integ.join(', ')}); a mais recente` };
  }
  for (const b of ['dev', 'develop', 'staging']) if (existe(b)) return { valor: b, evidencia: `existe a branch ${b}` };
  const remoto = git(repo, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], { permitirFalha: true });
  if (remoto) return { valor: remoto.replace(/^origin\//, ''), evidencia: 'branch padrão do remoto origin', protegida: true };
  return { valor: git(repo, ['branch', '--show-current'], { permitirFalha: true }) || 'main', evidencia: 'branch atual (sem remoto nem dev)', protegida: true };
}

/** Pasta de onde copiar o .env: a do worktree da base (estado atual do projeto), senão a raiz do repo. */
function origemEnv(repo, branchBase) {
  const linhas = (git(repo, ['worktree', 'list', '--porcelain'], { permitirFalha: true }) || '').split(/\r?\n/);
  for (let i = 0; i < linhas.length; i++) {
    if (linhas[i] === `branch refs/heads/${branchBase}`) {
      const wt = linhas.slice(0, i).reverse().find((l) => l.startsWith('worktree '))?.slice(9);
      if (wt && existsSync(join(wt, '.env'))) return { de: relativo(repo, join(wt, '.env')), evidencia: `.env do worktree da base (${branchBase})` };
    }
  }
  if (existsSync(join(repo, '.env'))) return { de: '.env', evidencia: '.env na raiz do repo' };
  return null;
}
function relativo(de, para) {
  const a = de.replace(/\\/g, '/').split('/'), b = para.replace(/\\/g, '/').split('/');
  let i = 0; while (i < a.length && i < b.length && a[i].toLowerCase() === b[i].toLowerCase()) i++;
  return [...Array(a.length - i).fill('..'), ...b.slice(i)].join('/') || '.';
}

/** Arquivos que o adopt e o método acrescentam ao projeto e que lint ou teste do projeto podem passar a varrer (F30). */
export const ARQUIVOS_DO_BATUTA = ['docs/', 'intent/', 'specs/', 'VISION.md', '.agy-sdlc/'];

/**
 * F30: o adopt acrescenta markdown e pastas que o lint (xo, eslint, prettier) ou os testes do projeto podem varrer. Só avisa:
 * nunca altera o projeto. Devolve { ferramentas: [{ nome, onde, sugestao }], scripts: [{ nome, cmd }], avisos } ou null sem lint nem teste.
 */
export function avisosDeLint(repo, pkg, scripts = {}, deps = {}) {
  const ferramentas = [];
  const ign = ARQUIVOS_DO_BATUTA.map((a) => (a.endsWith('/') ? `${a}**` : a));
  const tem = (...arqs) => arqs.some((a) => existsSync(join(repo, a)));
  if (deps.xo || pkg?.xo !== undefined || tem('xo.config.js', 'xo.config.mjs', 'xo.config.ts')) ferramentas.push({ nome: 'xo', onde: 'package.json', sugestao: `"xo": { "ignores": ${JSON.stringify(ign)} } (campo xo.ignores do package.json; mantenha o que já existe lá)` });
  if (deps.eslint || tem('.eslintrc', '.eslintrc.json', '.eslintrc.js', '.eslintrc.cjs', 'eslint.config.js', 'eslint.config.mjs', 'eslint.config.cjs')) ferramentas.push({ nome: 'eslint', onde: '.eslintignore', sugestao: `.eslintignore com ${ARQUIVOS_DO_BATUTA.join(', ')} (no eslint.config.js, "ignores")` });
  if (deps.prettier || tem('.prettierrc', '.prettierrc.json', '.prettierrc.js', 'prettier.config.js', 'prettier.config.mjs')) ferramentas.push({ nome: 'prettier', onde: '.prettierignore', sugestao: `.prettierignore com ${ARQUIVOS_DO_BATUTA.join(', ')}` });
  const roda = ['lint', 'test'].filter((s) => scripts[s] && !/no test specified/.test(scripts[s])).map((s) => ({ nome: s, cmd: scripts[s] }));
  if (!ferramentas.length && !roda.length) return null;
  const avisos = [`os arquivos do Batuta (${ARQUIVOS_DO_BATUTA.join(', ')}) podem entrar no lint ou nos testes do projeto e fazê-los falhar; o adopt não altera o projeto, então rode o lint e o teste uma vez e, se falharem, ignore essas pastas`];
  for (const f of ferramentas) avisos.push(`${f.nome}: ${f.sugestao}`);
  for (const s of roda) {
    const nomes = ferramentas.map((f) => `${f.nome} (${f.onde})`);
    avisos.push(`npm ${s.nome === 'test' ? 'test' : `run ${s.nome}`} roda "${s.cmd}": ${nomes.length ? `o ignore de cada ferramenta acima vale aqui: ${nomes.join(', ')}` : 'confira se o comando varre docs/, intent/ e specs/ e restrinja o alvo ou exclua essas pastas'}`);
  }
  return { ferramentas, scripts: roda, avisos };
}

// W4f (LB10): o aceite executável precisa de pasta e comando. Acha a pasta de aceite que o projeto já tem (senão tests/aceite) e o
// comando do executor de testes dele, com {arquivos} no lugar dos testes da story. Go e Cargo não rodam por lista de arquivos: vazio.
const PASTAS_DE_ACEITE = ['tests/aceite', 'test/aceite', 'tests/acceptance', 'test/acceptance', 'tests/aceitacao', '__tests__/aceite'];
const EH_TESTE = /(\.(test|spec)\.[cm]?[jt]sx?$)|(^test_.*\.py$)|(_test\.py$)/;
function arquivosDeTeste(repo, limite = 300) {
  const achados = [];
  const andar = (dir, rel, nivel) => {
    if (achados.length >= limite || nivel > 4) return;
    let itens = [];
    try { itens = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of itens) {
      if (/^(node_modules|\.git|\.agy-sdlc|dist|build|coverage|\.venv|venv|__pycache__)$/.test(e.name)) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) andar(join(dir, e.name), r, nivel + 1);
      else if (EH_TESTE.test(e.name)) achados.push(r);
    }
  };
  andar(repo, '', 0);
  return achados;
}
/** Globs (um por pasta de topo e sufixo) que casam os testes JS/TS achados: `tests/**\/*.test.js`. Pasta de topo = a do arquivo. */
export function globsDeTestesJs(repo) {
  const globs = new Set();
  for (const t of arquivosDeTeste(repo)) {
    const m = /^([^/]+)\/.*\.(test|spec)\.([cm]?[jt]sx?)$/.exec(t) || /^()[^/]+\.(test|spec)\.([cm]?[jt]sx?)$/.exec(t);
    if (m) globs.add(m[1] ? `${m[1]}/**/*.${m[2]}.${m[3]}` : `*.${m[2]}.${m[3]}`);
  }
  return [...globs];
}
export function detectarQualidade(repo, pkg, scripts, deps) {
  const pasta = PASTAS_DE_ACEITE.find((p) => existsSync(join(repo, p))) || 'tests/aceite';
  const testes = arquivosDeTeste(repo);
  const roda = String(scripts?.test || '');
  const importaNodeTest = testes.find((t) => /\.[cm]?[jt]sx?$/.test(t) && /['"]node:test['"]/.test(ler(join(repo, t)) || ''));
  const escolha = (cmd, evidencia) => ({ qualidade: { pasta, cmd }, evidencia });
  if (deps.jest || /\bjest\b/.test(roda)) return escolha('npx jest {arquivos}', 'executor jest (package.json)');
  if (deps.vitest || /\bvitest\b/.test(roda)) return escolha('npx vitest run {arquivos}', 'executor vitest (package.json)');
  if (deps.mocha || /\bmocha\b/.test(roda)) return escolha('npx mocha {arquivos}', 'executor mocha (package.json)');
  if (/\bnode\s+--test\b/.test(roda) || importaNodeTest) return escolha('node --test {arquivos}', importaNodeTest ? `executor node:test (${importaNodeTest} importa node:test)` : 'executor node:test (script test do package.json)');
  const py = existsSync(join(repo, 'pytest.ini')) || /\[tool\.pytest/.test(ler(join(repo, 'pyproject.toml')) || '') || testes.some((t) => t.endsWith('.py'));
  if (py) return escolha('python -m pytest -q {arquivos}', 'executor pytest (pytest.ini, pyproject ou test_*.py)');
  return { qualidade: { pasta, cmd: '' }, evidencia: null };
}

/**
 * Sugestão de team.json + evidências + avisos. `andamento` = sinais de projeto já em andamento
 * (worktrees, muitos commits, branches de feature).
 */
export function detectarProjeto(repo) {
  const evid = [];
  const avisos = [];
  const sug = {};
  const pkg = lerJsonc(join(repo, 'package.json'));
  const scripts = pkg?.scripts || {};
  const deps = { ...(pkg?.dependencies || {}), ...(pkg?.devDependencies || {}) };
  const pm = gerenciador(repo);

  const b = base(repo);
  sug.pr_base = b.valor; evid.push(`pr_base = ${b.valor}: ${b.evidencia}`);
  if (b.protegida && /^(main|master)$/.test(b.valor)) avisos.push(`a base sugerida é ${b.valor}: o modo ausente nunca faz merge nela; considere criar uma branch dev ou de integração`);

  // Projeto em andamento?
  const worktrees = (git(repo, ['worktree', 'list'], { permitirFalha: true }) || '').split(/\r?\n/).filter(Boolean).length;
  const commits = Number(git(repo, ['rev-list', '--count', 'HEAD'], { permitirFalha: true }) || 0);
  const andamento = worktrees > 1 || commits > 50;
  if (andamento) evid.push(`projeto em andamento: ${commits} commits, ${worktrees} worktree(s)`);

  // Verify: tipos + testes do banco + testes do app, do mais rápido ao mais demorado; sem script de tipos nem de teste, também o build.
  const partes = [];
  if (scripts.typecheck) partes.push(pm.rodar('typecheck'));
  else if (scripts['type-check']) partes.push(pm.rodar('type-check'));
  else {
    const ts = tsconfigDoApp(repo, deps);
    if (ts) { partes.push(`npx tsc -p ${ts} --noEmit`); avisos.push(`o projeto não tem script de typecheck: o verify confere os tipos por ${ts}. Rode "npx tsc -p ${ts} --noEmit" uma vez na base: se já falha hoje, o time não passa do build`); }
  }
  const banco = testesDoSupabase(repo);
  if (banco === 'deno') partes.push(DENO_SUPABASE);
  else if (banco === 'sql') avisos.push('os testes de supabase/tests são SQL e pedem um banco no ar: ficaram fora do verify');
  const temTeste = scripts.test && !/no test specified/.test(scripts.test);
  if (temTeste) partes.push(pm.rodar('test'));
  if (!temTeste && !scripts.typecheck && !scripts['type-check'] && scripts.build) partes.push(pm.rodar('build'));
  if (partes.length) { sug.verify = { cmd: partes.join(' && '), timeout_s: 1500 }; evid.push(`verify = ${sug.verify.cmd}: package.json, tsconfig e supabase/tests`); }
  else if (pkg) avisos.push('package.json sem typecheck/test/build: o verify fica vazio e o e2e vira a única prova');
  else if (existsSync(join(repo, 'pyproject.toml')) || existsSync(join(repo, 'pytest.ini'))) { sug.verify = { cmd: 'python -m pytest -q', timeout_s: 1500 }; evid.push('verify = pytest: pyproject/pytest.ini'); }
  else if (existsSync(join(repo, 'Cargo.toml'))) { sug.verify = { cmd: 'cargo test', timeout_s: 1500 }; evid.push('verify = cargo test: Cargo.toml'); }
  else if (existsSync(join(repo, 'go.mod'))) { sug.verify = { cmd: 'go test ./...', timeout_s: 1500 }; evid.push('verify = go test: go.mod'); }

  // Qualidade (aceite executável): pasta e comando do executor de testes, mesmo em projeto que já tem código (LB10).
  const q = detectarQualidade(repo, pkg, scripts, deps);
  sug.qualidade = q.qualidade;
  if (q.qualidade.cmd) evid.push(`qualidade = ${q.qualidade.cmd} em ${q.qualidade.pasta}: ${q.evidencia}`);
  else avisos.push('não achei o executor de testes: qualidade.cmd fica vazio e o aceite executável antes do build não roda (a demanda com stories de prova "teste" recusa o init). Preencha qualidade.cmd no team.json, ex.: node --test {arquivos}');

  // Projeto node:test sem script de teste (nem package.json): o verify é `node --test` com o glob dos testes achados (LB10).
  if (!sug.verify && q.evidencia?.startsWith('executor node:test')) {
    const globs = globsDeTestesJs(repo);
    if (globs.length) { sug.verify = { cmd: `node --test ${globs.map((g) => `"${g}"`).join(' ')}`, timeout_s: 1500 }; evid.push(`verify = ${sug.verify.cmd}: testes node:test sem script de teste no package.json`); }
  }
  // Projeto sem manifesto nem teste achado (o projeto novo): o verify ficava vazio sem aviso nenhum.
  if (!sug.verify && !pkg) avisos.push('não achei como verificar o projeto (sem package.json, pyproject.toml, Cargo.toml, go.mod nem teste node:test): verify.cmd fica vazio e o build integra sem rodar teste nem checagem nenhuma. Preencha verify.cmd no team.json assim que o projeto tiver testes, ex.: node --test');

  // Run (e2e): pelo framework.
  const temLogin = ['src/app/login', 'app/login', 'src/pages/login.tsx', 'pages/login.tsx', 'src/app/(auth)/login'].some((p) => existsSync(join(repo, p)));
  if (deps.next) { sug.run = { cmd: 'npx next dev -p {port}', health: `http://127.0.0.1:{port}/${temLogin ? 'login' : ''}`, port: 3040, timeout_s: 300 }; evid.push(`run = next dev: dependência next${temLogin ? '; health em /login' : ''}`); }
  else if (deps.vite) { sug.run = { cmd: 'npx vite --port {port} --strictPort', health: 'http://127.0.0.1:{port}/', port: 5180, timeout_s: 120 }; evid.push('run = vite: dependência vite'); }
  else if (scripts.dev) { sug.run = { cmd: `${pm.rodar('dev')} -- --port {port}`, health: 'http://127.0.0.1:{port}/', port: 3040, timeout_s: 180 }; evid.push('run = script dev (confira se aceita --port)'); avisos.push('confira se o script dev aceita --port {port}'); }
  else if (existsSync(join(repo, 'index.html'))) { sug.run = { cmd: 'python -I -m http.server {port} --bind 127.0.0.1', health: 'http://127.0.0.1:{port}/', port: 8765, timeout_s: 30 }; evid.push('run = servidor estático: index.html na raiz'); }
  else avisos.push('não achei como subir o app: sem run.cmd o e2e roda por execução (suíte de aceite e exemplo de uso do README), sem app nem navegador; se há app, preencha run.cmd e run.health');

  // Worktrees fora do repo quando o projeto varre tudo.
  const varre = varreTudo(repo);
  if (varre.length) { sug.wt_dir = `../wt-agy-${basename(repo)}`; evid.push(`wt_dir = ${sug.wt_dir}: ${varre.join('; ')}`); }

  // Preparar: dependências instaladas de verdade (link não funciona no sandbox do agy nem no Turbopack), .env e banco.
  const cmd = [];
  if (pkg && Object.keys(deps).length) { cmd.push(pm.instalar); evid.push(`preparar instala dependências (${pm.instalar}): ${pm.lock || 'package.json'}`); }
  const prisma = existsSync(join(repo, 'prisma', 'schema.prisma'));
  const scriptDb = ['db:prepare', 'db:setup', 'db:prepare:test', 'setup:db'].find((s) => scripts[s]);
  if (scriptDb) { cmd.push(pm.rodar(scriptDb)); evid.push(`preparar roda ${scriptDb}: script do projeto para o banco`); }
  else if (prisma) {
    const sqlite = /provider\s*=\s*"sqlite"/.test(ler(join(repo, 'prisma', 'schema.prisma')) || '');
    cmd.push('npx prisma generate');
    if (sqlite) cmd.push('npx prisma db push --skip-generate');
    evid.push(`preparar roda prisma generate${sqlite ? ' + db push (SQLite: um banco por worktree)' : ''}`);
    if (!sqlite) avisos.push('banco não é SQLite: cada worktree usaria o mesmo banco; confira a DATABASE_URL antes de rodar devs em paralelo');
  }
  const env = origemEnv(repo, sug.pr_base);
  if (cmd.length || env) {
    sug.preparar = { ...(env ? { copiar: [{ de: env.de, para: '.env' }] } : {}), ...(cmd.length ? { cmd: cmd.join(' && '), timeout_s: 1200 } : {}) };
    if (env) evid.push(`preparar copia .env: ${env.evidencia}`);
  }
  if (existsSync(join(repo, '.env.example')) && !env) avisos.push('existe .env.example mas nenhum .env: crie um .env (com valores de teste) para os worktrees');

  // Specs já existentes em outro formato: o orquestrador converte ao planejar.
  const specs = join(repo, 'specs');
  if (existsSync(specs)) {
    const outros = readdirSync(specs).filter((f) => { try { return statSync(join(specs, f)).isFile() && /\.(html|md)$/i.test(f); } catch { return false; } });
    if (outros.length) evid.push(`specs/ já tem ${outros.length} arquivo(s) do projeto (ex.: ${outros[0]}); o orquestrador converte ao planejar`);
  }
  const lint = avisosDeLint(repo, pkg, scripts, deps);
  if (lint) avisos.push(...lint.avisos);
  return { andamento, sugestao: sug, evidencias: evid, avisos, ...(lint ? { lint } : {}) };
}
