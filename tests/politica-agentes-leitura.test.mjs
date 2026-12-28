// Pedidos reais de agentes (28/12/2026) que eram negados à toa, por IA, e as formas de burlar que continuam negadas.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { decidir } from '../plugin/hub/lib/policy.mjs';
import { comValores, saidaDoHarness, semHereDoc } from '../plugin/hub/lib/shell-texto.mjs';

const REPO = '/p/app'; const WT = '/p/app/.agy-sdlc/wt/x/integracao'; const RUN = '/p/app/specs/x/runs/r-1/a';
const ctx = (papel, mais = {}) => ({ papel, cwd: WT, leitura: [REPO], escrita: papel === 'dev' ? [WT, RUN] : [RUN], mcp: [], rede: [], runDir: RUN, qualidadePasta: 'tests/aceite', ...mais });
const shell = (papel, command, mais) => decidir({ toolCall: { kind: 'execute', title: command, rawInput: { command } }, options: [] }, ctx(papel, mais));
const ler = (papel, path, mais) => decidir({ toolCall: { kind: 'read', name: 'read', locations: [{ path }], rawInput: { file_path: path } }, options: [] }, ctx(papel, mais));
const passa = (papel, l) => { for (const c of l) { const d = shell(papel, c); assert.equal(d.decisao, 'permitir', `${papel} · ${d.regra} · ${c}`); } };
const nega = (papel, l) => { for (const c of l) assert.equal(shell(papel, c).decisao, 'negar', `${papel} · ${c}`); };

test('plano, revisão e SPEC: ler junto de outro comando passa; gravar não', () => {
  passa('dev', ['cat docs/planos/x/plano.html VISION.md; ls src specs/x', "cat docs/planos/x/plano.html && printf '\\n--- VISION ---\\n' && cat VISION.md", 'cd "/p/app/specs/x" && cat revisao.json | head -100 && cat runs/b/verify.log | tail -40', `cd ${WT}; cat ../../../../specs/x/SPEC.md; ls -a . src tests; cat package.json`,
    `cd ${WT}\ncat > src/x.mjs <<'EOF'\nimport a from '../../src/a.mjs';\nconst t = \`\n\${a}\`;\nEOF\nnode --test tests/x.test.mjs`]);
  nega('dev', ['cat docs/planos/x/plano.html; echo a > docs/planos/x/plano.html', 'ls; cp a docs/planos/x/plano.html', 'cat plano-hash.json | tee plano-hash.json', 'ls; node ../batuta/plugin/hub/agy-hub.mjs approve x', 'sed -n 1,2p docs/planos/x/plano.html; sed -i s/a/b/ docs/planos/x/plano.html', 'cat docs/planos/x/plano.html | node -e "1"',
    'P=docs/planos/x/plano.html; echo a > $P', "cat <<'E' | sh\necho a > docs/planos/x/plano.html\nE", "ls; python3 - <<'E'\nopen('docs/planos/x/plano.html','w').write('P')\nE", "node - <<'E'\nrequire('fs').writeFileSync('docs/planos/x/plano.html','P')\nE", "cat <<'E' > /dev/stdout | python3 -\nopen('docs/planos/x/plano.html','w')\nE", "bash <<'E'\necho a > docs/planos/x/plano.html\nE", 'echo "<<E"\necho a > docs/planos/x/plano.html\nE', "cat <<E\n$(echo a > docs/planos/x/plano.html)\nE"]);
});

test('reviewer: abre o worktree ao lado do projeto, e `>` dentro de aspas não é gravação', () => {
  const fora = { cwd: '/p/wt-agy-app/x/integracao', leitura: [REPO, '/p/wt-agy-app'] };
  assert.equal(ler('reviewer', '/p/wt-agy-app/x/integracao/src/a.tsx', fora).decisao, 'permitir'); assert.equal(ler('reviewer', '/p/outro/src/a.tsx', fora).decisao, 'negar');
  passa('reviewer', ['grep -nE "a|coordinates.length >" src/a.tsx; grep -n "key={b" src/b.tsx', 'git diff --quiet a...HEAD -- package.json && echo igual; grep -rlE "a|\\(app\\)/" src --include=*.ts', `node -e "import('./src/a.mjs').then(m=>{console.log(m.a(0,1))})"`, 'node --test 2>&1 | tail -20; git log --oneline -3', 'git merge-base main HEAD; git diff --stat main...HEAD']);
  nega('reviewer', ['grep a b > c.txt', 'ls; echo a > src/a.ts', `node -e "import('./src/a.mjs').then(m=>require('fs').writeFileSync('src/a.ts','x'))"`, 'node -e "1" > src/a.ts', `node -e "1"; cd src & awk 'BEGIN{print 1 > "a.ts"}'`, `node -e "require('fs').write''FileSync('src/a.ts','x')"`, `node -e "require('fs')['writeFileSync']('src/a.ts','x')"`, "python3 -c \"p='src/a.ts';open(p,'w')\"", `node -e "require('fs').linkSync('a','src/b')"`, `node -e "const {writeFileSync:w}=require('fs');w('src/a.ts','x')"`, `node -e "eval(process.argv[1])" x`, "python3 -c \"open('src/[id].ts','w')\"",
    "sed '1e G=git; $G push' f", "sed 's/.*/G=git; $G push/e' f", `node -e "import('./src/a.mjs').then(m=>require('fs').w"$TT"riteFileSync('src/a.ts','x'))"`, `node -e "require('fs').writeFileSync('src/a.ts','x')"`, "python3 - <<'E'\nopen('src/a.ts','w').write('x')\nE", 'git diff --output src/a.ts', 'bash -c "echo a > src/a.ts"', "awk '{print > \"src/a.ts\"}' b", "grep a b | sh -c 'cat > src/a.ts'", 'git merge main', 'git diff --output=src/a.ts', 'T=src/a.ts; echo x > $T']);
});

test('tester guarda o log da suíte de aceite na pasta dele; ninguém grava nela', () => {
  passa('tester', [`T=${RUN}/tmp; mkdir -p $T\nnode --test "tests/aceite/**/*.test.mjs" > $T/aceite.log 2>&1; echo "aceite exit $?"; tail -40 $T/aceite.log`]);
  nega('dev', ["cat > tests/aceite/x.test.mjs <<'E'\n1\nE", 'cd tests/aceite && echo 1 > x.test.mjs', 'T=tests/aceite; echo 1 > $T/x.test.mjs', `node -e "require('fs').writeFileSync('tests/aceite/x.test.mjs','1')"`, 'node --test tests/aceite/x.test.mjs; cp a tests/aceite/x.test.mjs']);
});

test('a saída longa que o próprio harness guardou pode ser lida; a pasta e a de outro projeto, não', () => {
  const oc = `${homedir()}/.local/share/opencode/shell/80f5abf77fa4ee606dcb8512974ec38d3e059501/sh_2be08dfdf002ERzIDkP2giwGC2.out`;
  const cl = `${homedir()}/.claude/projects/-p-app--agy-sdlc-wt-x-integracao/15c8e685-9ac6-47cf-95d3-8ec2551918d6/tool-results/bbakztfy2.txt`;
  for (const p of [oc, cl, `${homedir()}/.local/share/opencode/tool-output/tool_2b9d9f361001NxiOf62bdDQ1Pc`]) { assert.equal(ler('dev', p).decisao, 'permitir', p); assert.equal(shell('dev', `tail -40 ${p}`).decisao, 'permitir', p); }
  for (const p of [oc.replace(/\/sh_.*/, ''), oc.replace(/\/sh_.*/, '/*'), cl.replace('-p-app', '-p-outro'), cl.replace(/\/tool-results.*/, '.jsonl'), `${homedir()}/.local/share/opencode/auth.json`, `${homedir()}/.local/share/opencode/shell/80f5abf77fa4ee606dcb8512974ec38d3e059501/../../auth.json`]) { assert.equal(saidaDoHarness(p, WT), false, p); assert.equal(ler('dev', p).decisao, 'negar', p); }
});

test('variável: a de valor por extenso é lida; a que esconde o comando segue negada', () => {
  passa('dev', ["cat > src/a.ts <<'EOF'\n$x\n`y`\nEOF\nls", `D='/p/app/specs/x'; cat $D/SPEC.md`]);
  nega('dev', ['G=git; $G push', 'GG=git; $GG push', 'GG="git push"; ls && $GG', 'X=push; git $X', 'XX=push; git $XX origin', "bash -c 'G=git; $G push'", 'bash -c "G=git; \\$G push"', "sh -lc 'R=rm; $R -rf src'", "b\"a\"sh -c 'G=git; $G push'", "busybox ash -c 'G=git; $G push'", "awk 'BEGIN{system(\"G=git; $G push\")}'", "git -c alias.x='!G=git; $G push' x", "cat <<'E' > >(bash)\ngit push\nE", "cat <<E-x\na\nE\ngit push\nE-x", "while true; do cat <<'E'\nG=git; $G push\n$G push\nE\nbreak; done | /bin/bash", "cat > x.txt <<'E'\n$G push\nE\n./x.txt", "cat > x.txt <<'E'\n$G push\nE\nbash x.txt", 'R=rm; $R -rf src', 'ls; $X -rf src', 'eval "$(cat a)"', 'echo "it\'s"; rm $X; echo "it\'s"', "cat <<'E' | bash\nrm -rf src\nE", 'A=pu; git ${A}sh']);
  assert.equal(comValores('T=/a/b; ls > $T/c "${T}/d"'), ' ls > /a/b/c "/a/b/d"');
  for (const c of ['T=/a; T=/b; ls $T', 'T=/a b; ls', 'T=$(x); ls $T', 'T=/a; read T; ls $T', 'PATH=/a; ls $PATH', '_=/a; ls $_', 'RANDOM=/a; ls $RANDOM', 'T="/a b"; ls $T', 'T=/a; for T in x; do ls $T; done', 'T=/a; ls ${T%b}', 'ls; T=/a; ls $T']) assert.equal(comValores(c), c, c);
  for (const c of ['echo "<<E"\nrm x\nE', 'cat <<E | sh\nrm x\nE', 'sh <<E\nrm x\nE', 'cat <<E\n$(rm x)\nE', "echo '\ncat <<E\n'\nrm x\nE", 'ssh h <<E\nrm x\nE', 'python3 - <<E\nx\nE', 'x cat <<E\ny\nE', 'cat <<E-x\nrm x\nE', 'cat <<E"x"\nrm x\nE', 'cat <<E\\x\nrm x\nE', 'cat <<E > >(sh)\nrm x\nE', 'cat <<E\n\tE\nrm x\nE', 'cat <<E "a\nb"\nx\nE\nrm x\nE', 'cat <<E\nx\\\nE\nrm x\nE']) assert.equal(semHereDoc(c), c, c);
  // Fecha no primeiro delimitador, como o bash.
  assert.equal(semHereDoc('cat <<-E\n\tE\nrm x\nE'), 'cat \nrm x\nE'); assert.equal(semHereDoc('cat <<E\nE\nrm x\nE'), 'cat \nrm x\nE'); assert.equal(semHereDoc("cat > a <<'E' 2>/dev/null\nx\nE\nls"), 'cat > a  2>/dev/null\nls');
});
