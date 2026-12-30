// A trava não pode parar o agente em coisa inofensiva: rascunho próprio, log do teste, leitura do plano. E segue barrando o resto:
// cada liberação aqui tem, ao lado, o jeito de abusar dela.
import './home-temp.mjs';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { envPtyHarness } from '../plugin/estudio/server.mjs';
import { prepararHarness } from '../plugin/hub/lib/harness-tui.mjs';
import { decidir } from '../plugin/hub/lib/policy.mjs';
import { decidirHook } from '../plugin/hub/lib/ponte-tui.mjs';
import { comRascunho, pastaRascunho, raizRascunho } from '../plugin/hub/lib/rascunho.mjs';

process.env.AGY_SDLC_VERIFY_COM_TRAVA = '1'; // a vez da suíte pesada não entra na conta destes testes
const temp = () => mkdtempSync(join(tmpdir(), 'agy rasc-')); // com espaço, como "Área de trabalho"
const base = temp(); const repo = join(base, 'app'); const wt = join(base, 'wt', 'integracao'); const runDir = join(repo, 'specs', 'loja', 'runs', 'e2e-1', 'a');
for (const d of [join(repo, 'docs', 'planos', 'loja'), join(wt, 'tests', 'aceite'), join(wt, 'src'), join(runDir, 'tmp', 'prova')]) mkdirSync(d, { recursive: true });
writeFileSync(join(repo, 'docs', 'planos', 'loja', 'plano.html'), 'x');
const R = pastaRascunho(runDir); const T = join(runDir, 'tmp');
mkdirSync(join(R, 'mut'), { recursive: true });
after(() => { rmSync(R, { recursive: true, force: true }); rmSync(base, { recursive: true, force: true }); });

const ctx = (papel, motor = 'claude') => { const { permissoes } = comRascunho({ papel, motor, runDir, cwd: wt, prompt: '', permissoes: { leitura: [repo, join(base, 'wt')], escrita: papel === 'dev' ? [wt, runDir] : [runDir], mcp: [], rede: [], qualidadePasta: 'tests/aceite' } }); return { papel, cwd: wt, ...permissoes, runDir }; };
/** A mesma pergunta pelos dois caminhos: gancho (Claude Code, Codex) e ACP (OpenCode, Antigravity). */
function passa(papel, command) {
  const h = decidirHook({ tool_name: 'Bash', tool_input: { command }, cwd: wt }, ctx(papel));
  const a = decidir({ toolCall: { name: 'shell', kind: 'execute', title: command, rawInput: { command } } }, ctx(papel, 'opencode'));
  assert.equal(h.decisao, a.decisao, `as IAs não podem divergir: ${command}\n${h.regra} | ${a.regra}`);
  return h.decisao === 'permitir';
}
const libera = (papel, ...cmds) => { for (const c of cmds) assert.ok(passa(papel, c), `devia passar (${papel}): ${c}`); };
const barra = (papel, ...cmds) => { for (const c of cmds) assert.ok(!passa(papel, c), `devia barrar (${papel}): ${c}`); };

// ---------------------------------------------------------------- a pasta
test('cada agente tem a sua pasta, só do dono, sem espaço no caminho', () => {
  assert.equal(dirname(R), raizRascunho());
  assert.doesNotMatch(R, /\s/);
  assert.notEqual(R, pastaRascunho(join(repo, 'outro'))); assert.equal(R, pastaRascunho(runDir), 'a sessão que continua acha a mesma');
  if (process.platform !== 'win32') assert.equal(lstatSync(R).mode & 0o777, 0o700);
  rmSync(pastaRascunho(join(repo, 'outro')), { recursive: true });
});

test('pasta trocada por um atalho não vale: o agente fica sem rascunho, não com o de outro', { skip: process.platform === 'win32' }, () => {
  const alvo = join(repo, 'atalho'); const p = pastaRascunho(alvo);
  rmSync(p, { recursive: true }); symlinkSync(repo, p);
  try { assert.equal(pastaRascunho(alvo), null); } finally { rmSync(p); }
});

test('o Claude Code recebe a pasta como temporária; os outros não, e caminho de fora não vale', () => {
  const h = prepararHarness({ motor: 'claude', ptyId: 'r.e2e-1.a', runDir, cwd: wt, papel: 'qualidade', permissoes: { rascunho: R }, mcps: [], nome: 'a' });
  assert.equal(envPtyHarness('claude', h.env).CLAUDE_CODE_TMPDIR, R);
  assert.equal(envPtyHarness('codex', h.env).CLAUDE_CODE_TMPDIR, undefined);
  const falsa = prepararHarness({ motor: 'claude', ptyId: 'r.e2e-1.b', runDir, cwd: wt, papel: 'qualidade', permissoes: { rascunho: repo }, mcps: [], nome: 'b' });
  assert.equal(envPtyHarness('claude', falsa.env).CLAUDE_CODE_TMPDIR, undefined);
  // `deny` do Claude Code vence o gancho: com o rm ali, nem o rascunho próprio dava para apagar. Sem a ponte, o dontAsk nega.
  const s = JSON.parse(readFileSync(join(h.cfg, 'claude-settings.json'), 'utf8'));
  assert.ok(!s.permissions.deny.some((d) => /rm/.test(d))); assert.equal(s.permissions.defaultMode, 'dontAsk');
});

test('o pedido diz onde é o rascunho; o tester, que já tem pasta própria no pedido, não recebe duas', () => {
  const o = (papel) => comRascunho({ papel, motor: 'opencode', runDir, prompt: 'P', promptNovo: 'N', permissoes: {} });
  assert.ok(o('dev').prompt.startsWith('P') && o('dev').prompt.includes(R)); assert.ok(o('dev').promptNovo.includes(R));
  assert.equal(o('tester').prompt, 'P'); assert.ok(o('tester').permissoes.escrita.includes(R));
  assert.equal(comRascunho({ papel: 'dev', prompt: 'P', permissoes: {} }).prompt, 'P', 'sem run não há rascunho');
});

// ---------------------------------------------------------------- 1. usar o rascunho
test('rascunho: gravar e ler o próprio passa em todo papel; o de outra sessão e o resto da casa, não', () => {
  for (const papel of ['dev', 'qualidade', 'produto', 'arquiteto', 'document', 'reviewer']) {
    libera(papel, `cat ${R}/claude-1000/s/123/scratchpad/base.log`, `tail -20 ${R}/tasks/b1.output | cut -c1-200`);
    barra(papel, `cat ${raizRascunho()}/0000000000/base.log`, `cat /tmp/claude-1000/s/9/scratchpad/x.log`, `cat ${R}/../0000000000/x`, `cat ~/outro/.env`,
      `ls ${raizRascunho()}`, `grep -r senha ${raizRascunho()}`, `cp -r ${raizRascunho()} .`, `grep -r senha ${dirname(raizRascunho())}`,
      `cp -r ${dirname(raizRascunho())}/batuta-* .`, `grep -r senha ${dirname(raizRascunho())}/{batuta-1000,x}`, `cd ${dirname(raizRascunho())} && rg senha`, `cd ${dirname(raizRascunho())} && grep -r senha`, `cd ${dirname(raizRascunho())} && rg -e senha -g x`, `cd ${dirname(raizRascunho())} && rg -t js senha`);
  }
  libera('produto', `npx jest --verbose tests/aceite > ${R}/base.log 2>&1; grep -E "Tests" ${R}/base.log; git status --short`);
});

test('reviewer: guarda saída no rascunho; no código e fora dele continua sem gravar', () => {
  libera('reviewer',
    `git diff origin/main...HEAD > ${R}/d.diff; wc -l ${R}/d.diff`,
    `cd "${wt}" && git diff origin/main...HEAD -- src ':!*.test.*' > ${R}/prod.diff; wc -l ${R}/prod.diff`,
    `cd "${wt}" && S=${R}; npx jest --runInBand --verbose tests/aceite >$S/jest.log 2>&1; echo $?; tail -150 $S/jest.log; git status --short`,
    `mkdir -p ${R}/sim && (npx tsc --noEmit; echo TSC $?; npx jest 2>&1 | tail -60) 2>&1 | tail -80`,
    `cd "${wt}"; cat > ${R}/w.py <<'EOF'\nprint(1)\nEOF`,
    `cd "${wt}"; mkdir -p ${R}; npx tsc --noEmit 2>&1 | tail -5; git status --short`,
    `cd "${wt}" && git diff > ${R}/d.diff; for re in 'eyJ[A-Z]{20}' 'AIza'; do echo "== $re"; LC_ALL=C /usr/bin/grep -E -e "$re" ${R}/d.diff | cut -c1-160 | head -5; done`,
    `mkdir -p ${R}/s && (npx expo lint; echo LINT $?; CI=1 npx jest 2>&1 | tail -60) 2>&1 | tail -80; ls ${wt.replace(/ /g, '\\ ')}/src`);
  barra('reviewer',
    'git diff > src/x.diff', `echo x > ${R}/../x`, `echo x > "${wt}/src/a.js"`, `tee ${R}/a.log src/a.js < x`, `cp ${R}/a.js src/a.js`, `S=${R}; S=src; echo x > $S/a`,
    `echo x > ${R}/a; echo x > src/a`, `git diff --output=src/a > ${R}/a`, `git grep --op=sh x > ${R}/a`, `git -c core.pager=x log > ${R}/a`, `git diff {--output,src/a} HEAD > ${R}/a`, `find {-delete,src} > ${R}/a`, `find * > ${R}/a`, `sort {-o,src/a} x > ${R}/a`, `printf {-v,PATH} x > ${R}/a`,`for x in $(touch src/a); do echo; done > ${R}/a`, `LD_PRELOAD=x cat a > ${R}/a`, `cd "${wt}" && (echo x > src/a.js) > ${R}/a`, `for f in src/*; do echo x > $f; done > ${R}/a`, 'mkdir -p src/novo', `npx eslint --fix src > ${R}/a`, `npx eslint -o src/a src > ${R}/a`, `NODE_OPTIONS=x npx jest > ${R}/a`, `export TMPDIR=src; echo x > ${R}/a`, `sed -i s/a/b/ src/a.js > ${R}/a`);
});

// ---------------------------------------------------------------- 2. apagar o próprio rascunho
test('apagar: só o que está dentro do próprio rascunho ou da tmp do run', () => {
  mkdirSync(join(R, 'cd'), { recursive: true });
  libera('qualidade', `rm -r ${R}/mut`, `rm -rf "${T}/prova" "${T}/outra"; git status --short`, `cd "${T}" && rm -r prova ./a.js; ls`, `rm "${T}/"*.txt`, `rm -rf ${R}/mut/*`, `rm -f ${R}/a.log && ls ${R}`, `rmdir ${R}/mut`);
  for (const papel of ['dev', 'qualidade', 'tester', 'reviewer']) {
    barra(papel, 'rm -r src', 'find src -name a.js -delete', 'find . -type f -delete | head', 'rm -rf /', `rm -r ${R}`, `rm -r "${T}"`, `rm -r ${R}/../x`, `rm -r ${R}/a src`, `rm -r ${R}/a; rm -r src`, `cd ${R} && rm -r ../..`, `cd ${R}/nao-existe; rm -r src`, `rm -r $X/a`, `X=/; rm -r ${R}/$X`,
      `rm -r tests/aceite/ref`, 'rm -r prova', `find ${R} -delete; rm -r src`, `rm -r ${R}/a | sh`, `rm -r ${R}/a & git push`, `bash -c "rm -r ${R}/a"`, `rm -r ${R}/{a,/etc}`, `rm -r ${R}/*/../../x`, `rm -r ${R}*`, `rm -r "${repo}/specs"`);
  }
});

test('apagar: o que o comando faz antes não troca a pasta debaixo do rm', () => {
  mkdirSync(join(R, 'mut', 'a'), { recursive: true }); writeFileSync(join(R, 'arq'), 'x');
  libera('qualidade', `cd ${R} && ls && rm -r mut`, `cd ${R}/mut && rm -r a`, `ls ${R}; rm -r ${R}/mut/a`, `cp -r src ${R}/copia && rm -r ${R}/copia`);
  barra('qualidade',
    // o cd pode falhar, e o rm rodaria na pasta do código
    `rm -r ${R}/mut; cd ${R}/mut; rm -r src`, `cd ${R}/arq; rm -r src`, `cd ${R}; rm -r src`, `cd ${R} && ls; rm -r src`, `cd ${R}\nrm -r src`, `cd ${R} || rm -r src`, `cd ${R} & rm -r src`, `cd nada && rm -r src`,
    // node_modules costuma ser atalho para o do projeto: copiado para o rascunho, continua sendo
    `cp -a node_modules ${R}/nm; rm -r ${R}/nm/react`, `rm -r ${R}/mut; cp -a node_modules ${R}/mut; rm -r ${R}/mut/a`, `tar xf a.tar -C ${R}; rm -r ${R}/novo/a`);
  barra('reviewer', `git archive HEAD | tar x -C ${R}; echo x > ${R}/novo/atalho/a.js`, `tar xf a.tar -C ${R}; echo x > ${R}/novo`);
  libera('reviewer', `echo x > ${R}/novo; node analisa.mjs ${R}/novo`, `rm -rf ${R}/copia; mkdir -p ${R}/copia && ls > ${R}/copia/l`);
  // a própria área trocada por um atalho, e o separador que some junto com uma parte vazia
  barra('qualidade', `mv ${R} ${R}x; cp -a node_modules ${R}; rm -r ${R}/react`, `cd nada; time && rm -r mut`, `cd ${R}/nada; time && rm -r src`, `find . -name 'a;b' -delete`, `find . \\( -name a -o -name b \\) "-delete"`,
    `find src {-delete,-print}`, `find src -{delete,print}`, `find src -delet{e,e}`, `find . -name \\' -o -name ';' -delete`, `find . -name "a\\"b;" -delete`, `find src -de\\\nlete`, `find src -de""lete`, `f\\ind . -name 'a;b' -del\\ete`, `m\\v ${R} ${R}x; cp -a node_modules ${R}; rm -r ${R}/react`);
  barra('reviewer', `while true; do echo x > ${R}/n; tar xf a.tar -C ${R}; done`, `echo x > ${R}/n & tar xf a.tar -C ${R}`, `for f in a b; do echo x > ${R}/n; node x.mjs --out ${R}; done`);
  libera('dev', `cat > src/a.js <<'E'\nconst x = lista.find((y) => { return y; });\nE`, 'find src -name "*.test.js" | head', `find src -name '*.js' -exec grep -l "a{2}" {} +`, `find . -path ./node_modules -prune -o \\( -name "*a*" -o -name "*.b.*" \\) -print 2>/dev/null | head`, 'echo "nada de delete" && find src -type f');
});

test('apagar: atalho dentro do rascunho não leva para fora', { skip: process.platform === 'win32' }, () => {
  symlinkSync(join(wt, 'src'), join(R, 'atalho'));
  barra('qualidade', `rm -r ${R}/atalho/a.js`, `cd ${R}/atalho && rm -r a.js`, `rm -r ${R}/atalho/`);
  barra('reviewer', `echo x > ${R}/atalho/a.js`);
  libera('qualidade', `rm ${R}/atalho`); // o atalho em si
});

// ---------------------------------------------------------------- 3. guardar o resultado do teste
test('tester: roda o aceite e guarda o log, com o que costuma vir junto', () => {
  const j = 'npx jest --runInBand --verbose';
  libera('tester',
    `cd "${wt}" && ${j} --json --outputFile="${T}/j.json" tests/aceite/a.test.tsx > "${T}/j.log" 2>&1; echo EXIT=$?`,
    `cd "${wt}" && (${j} tests/aceite/a.test.tsx > "${T}/j.log" 2>&1; echo "EXIT=$?" >> "${T}/j.log") ; tail -5 "${T}/j.log"`,
    `cd "${wt}" && ls tests/aceite/ 2>&1; LOG="${T}/j.log"; (timeout 540 ${j} tests/aceite/a.test.tsx > "$LOG" 2>&1; echo "EXIT=$?" >> "$LOG") ; tail -n 60 "$LOG"`,
    `cd "${wt}" && LOG="${T}/j.log" && (${j} tests/aceite > "$LOG" 2>&1; echo "EXIT=$?" >> "$LOG") & \necho started`,
    `cd "${wt}" && T="${T}" && nohup ${j} --cacheDirectory "$T/cache" tests/aceite/a.test.tsx > "$T/j.log" 2>&1 &\necho started`,
    `cd "${wt}" && nice -n 10 ${j} tests/aceite/a.test.tsx > "${T}/j.log" 2>&1; echo "exit=$?" >> "${T}/j.log"`,
    `adb shell wm density 540 && sleep 3 && T="${T}"; adb exec-out screencap -p > "$T/a.png"; adb shell uiautomator dump /sdcard/ui.xml >/dev/null && adb pull /sdcard/ui.xml "$T/ui.xml" >/dev/null; cd "${wt}" && grep -nE "A2[0-5]" tests/aceite/a.test.tsx | head -40`,
    `node --test "tests/aceite/**/*.test.mjs" 2>&1 | tee "${T}/a.log"; git status --short`);
});

test('tester e dev: nada disso vira jeito de gravar na pasta do aceite', () => {
  for (const papel of ['tester', 'dev']) barra(papel,
    `(echo x > "${wt}/tests/aceite/a.test.tsx")`, `(cd tests/aceite; echo x > a.test.tsx)`, `npx jest --json --outputFile="${wt}/tests/aceite/a.json" tests/aceite`, `npx jest --json --outputFile tests/aceite/a.json tests/aceite > "${T}/l"`,
    `npx jest --cacheDirectory "${wt}/tests/aceite/c" tests/aceite > "${T}/l"`, `cd "${wt}" && D="${wt}/tests/aceite"; echo x > "$D/a.test.tsx"`, `cd "${wt}" && D=x; echo x > "$D/aceite/a"; ls tests/aceite`,
    `for f in tests/aceite/*; do echo x > "$f"; done`, `for f in a; do cp x tests/aceite/$f; done`, `nice -n 5 tee tests/aceite/a < x`, `nohup touch tests/aceite/a`, `(D=${T}); echo x > "$D/a"; ls tests/aceite`, `npx jest --config=x.js tests/aceite > "${T}/l"`,
    `(ls tests/aceite) > tests/aceite/x`, `git show HEAD:a > tests/aceite/a`);
});

// ---------------------------------------------------------------- 4. ler o plano
const PLANO = 'docs/planos/loja/plano.html';
test('plano: ler junto com outros arquivos passa, em laço também', () => {
  for (const papel of ['arquiteto', 'document', 'dev', 'reviewer']) libera(papel,
    `cat ${PLANO} && cat VISION.md && for f in docs/adr/*.md; do cat "$f"; done`,
    `cat ${PLANO} VISION.md docs/adr/*.md; ls src specs/loja specs/loja/{stories,aceite}`,
    `sed -E 's/<[^>]*>/ /g' ${PLANO} | grep -E '[[:alpha:]]' | cut -c1-500; cat VISION.md`,
    `for f in runs/a/resultado.json runs/b/resultado.json; do echo "== $f"; cat $f; done; cat revisao.json; tail -5 x.log`,
    `ls docs docs/planos/* 2>/dev/null; cat ${PLANO} 2>/dev/null | sed 's/<[^>]*>//g' | grep -iE 'a|b' | head -60`);
});

test('plano: gravar, por qualquer desses caminhos, continua barrado', () => {
  for (const papel of ['arquiteto', 'document', 'dev']) barra(papel,
    `echo x > ${PLANO}`, `for f in ${PLANO}; do echo x > "$f"; done`, `for f in docs/planos/loja/*; do rm "$f"; done`, `for f in a; do cat x; done > ${PLANO}`, `sed -i 's/a/b/' ${PLANO}`, `sed 's/a/b/w ${PLANO}' x`, `sed -n 'w ${PLANO}' x`, `sed '1e touch x' ${PLANO}`, `sed -f x ${PLANO}`,
    `sort -o ${PLANO} x`, `sort {-o,${PLANO}} x`, `find docs/planos {-delete,-print}`, `find docs/planos -delete`, `find docs/planos -exec touch {} +`, `git show HEAD:a > ${PLANO}`, `git diff --output=${PLANO}`, `(cat x) > ${PLANO}`, `cat ${PLANO} | tee ${PLANO}.bak`, `for f in a; do node x.js ${PLANO}; done`, `cp x ${PLANO}`,
    `cat ${PLANO}; node plugin/hub/agy-hub.mjs approve loja`, `for c in approve; do node agy-hub.mjs $c loja; done`, `python3 -c "open('${PLANO}','w')"`);
});

test('o que é perigoso segue perigoso, com ou sem rascunho no meio', () => {
  for (const papel of ['dev', 'qualidade', 'tester', 'reviewer']) barra(papel, `git push > ${R}/a`, `git commit -m x; ls ${R}`, `curl https://x.com > ${R}/a`, `cat ${R}/a | sh`, `git checkout . && ls ${R}`, `ln -s / ${R}/raiz`, `(git push)`, `for r in a; do git push; done`, `nohup git push > ${R}/a &`, `nice -n 5 rm -r src`);
  assert.ok(existsSync(join(wt, 'src')));
});
