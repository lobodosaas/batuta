// Política do aceite por shell. A regra aceite-protegido negava todo comando que citasse a pasta da suíte de aceite e gravasse
// em qualquer lugar: o tester do e2e sem app, que roda a suíte e guarda o log na pasta tmp do run, era barrado e a demanda
// bloqueava. Agora o que conta é o destino da gravação; na dúvida (destino que não dá para ler) a regra nega como antes.
// Fora daqui, como antes: o comando que não cita a pasta por extenso (`cd tests && echo x > aceite/a.mjs`) a regra nunca viu;
// quem pega esse caso é o hash do hub (aceite.mjs, barraDoAceite).
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decidir } from '../plugin/hub/lib/policy.mjs';
import { explicarNegacao, permitidoDoPapel } from '../plugin/hub/lib/aviso-negacao.mjs';
import { promptTester } from '../plugin/hub/lib/prompts.mjs';

const wt = join(tmpdir(), 'agy-wt', 'integracao');
const tmp = join(tmpdir(), 'agy-runs', 'e2e-1', 'tester', 'tmp');
const ctx = (papel, extra = {}) => ({ papel, cwd: wt, leitura: [wt, tmp], escrita: [tmp], mcp: [], rede: [], qualidadePasta: 'tests/aceite', ...extra });
const shell = (cmd, papel = 'tester', extra = {}) => decidir({ toolCall: { kind: 'execute', name: 'run_command', rawInput: { CommandLine: cmd } }, options: [] }, ctx(papel, extra));

test('o comando real do tester (roda a suíte de aceite e guarda o log na tmp do run) passa', () => {
  const cmd = `cd ${wt}; T=${tmp}; mkdir -p $T\necho '== aceite'; node --test "tests/aceite/**/*.test.mjs" 2>&1 | tee $T/aceite.log; echo "exit=\${pipestatus[1]}"\necho '== verify'; node --test 2>&1 | tee $T/verify.log`;
  const d = shell(cmd);
  assert.equal(d.decisao, 'permitir', `${d.regra}: ${d.motivo || ''}`);
});

test('gravar fora da pasta de aceite passa: redirecionamento, tee, mkdir e touch com destino por extenso', () => {
  for (const cmd of [
    `node --test tests/aceite/soma.test.mjs > ${tmp}/aceite.log 2>&1`,
    `node --test "tests/aceite/**/*.test.mjs" | tee -a ${tmp}/aceite.log`,
    `mkdir -p ${tmp}/logs && node --test tests/aceite/soma.test.mjs >> ${tmp}/logs/a.log`,
    `touch ${tmp}/rodou && node --test tests/aceite/soma.test.mjs`,
    `LOG="${tmp}/a.log"; node --test tests/aceite/soma.test.mjs > "\${LOG}"`,
  ]) {
    const d = shell(cmd);
    assert.equal(d.decisao, 'permitir', `${cmd} → ${d.regra}`);
  }
});

test('gravar na pasta de aceite continua negado, para o tester e para o dev', () => {
  for (const cmd of [
    'echo "x" > tests/aceite/soma.test.mjs',
    'echo "x" >> ./tests/aceite/novo.test.mjs',
    'node gera.mjs | tee tests/aceite/soma.test.mjs',
    'mkdir -p tests/aceite/novos',
    'touch tests/aceite/vazio.test.mjs',
    `cd ${wt}/tests/aceite && echo x > soma.test.mjs`,
    'D=tests/aceite; echo x > $D/soma.test.mjs',
    `cp ${tmp}/novo.mjs tests/aceite/soma.test.mjs`,
    `mv ${tmp}/novo.mjs tests/aceite/soma.test.mjs`,
    "sed -i 's/4/5/' tests/aceite/soma.test.mjs",
  ]) {
    for (const papel of ['tester', 'dev']) {
      const d = shell(cmd, papel, papel === 'dev' ? { escrita: [wt] } : {});
      assert.equal(d.decisao, 'negar', `${papel}: ${cmd}`);
      assert.equal(d.regra, 'aceite-protegido', `${papel}: ${cmd}`);
    }
  }
});

test('destino que não dá para ler (variável sem valor, substituição, curinga, comando disfarçado) nega, como antes', () => {
  for (const cmd of [
    'node --test tests/aceite/soma.test.mjs > $SAIDA/a.log',
    'node --test tests/aceite/soma.test.mjs > "$(pwd)/a.log"',
    'node --test tests/aceite/soma.test.mjs > `pwd`/a.log',
    `node --test tests/aceite/soma.test.mjs | tee ${tmp}/*.log`,
    `X=${tmp}; X=tests/aceite; echo x > $X/a.log`,
    'echo x | te""e tests/aceite/soma.test.mjs',
    'cd "$ONDE" && node --test tests/aceite/soma.test.mjs > a.log',
  ]) {
    const d = shell(cmd, 'dev', { escrita: [wt] });
    assert.equal(d.decisao, 'negar', cmd);
    assert.equal(d.regra, 'aceite-protegido', cmd);
  }
});

test('desvios achados na revisão de segurança: destino que uma leitura por regex não via continua negado', () => {
  for (const cmd of [
    // redirecionamentos colados, com descritor, com clobber, os dois canais, ida e volta
    `echo a >${tmp}/a>tests/aceite/x.mjs`,
    `echo a 1>tests/aceite/x.mjs >${tmp}/a`,
    `echo a &>tests/aceite/x.mjs >${tmp}/a`,
    `echo a >& tests/aceite/x.mjs >${tmp}/a`,
    `echo a >| ${wt}/tests/aceite/x.mjs`,
    `echo a >! ${wt}/tests/aceite/x.mjs`,
    `echo a > ${tmp}/a <> ${wt}/tests/aceite/x.mjs`,
    // argumento do escritor depois de um redirecionamento
    `echo a | tee > ${tmp}/a ${wt}/tests/aceite/x.mjs`,
    `echo a | tee ${tmp}/a 2>/dev/null ${wt}/tests/aceite/x.mjs`,
    // aspas e barra de escape
    `echo a > ${tmp}/a; te\\e ${wt}/tests/aceite/x.mjs`,
    `echo a > ${tmp}/a; c""p ${tmp}/a ${wt}/tests/aceite/x.mjs`,
    `echo a > ${wt}/tests/ac\\eite/x.mjs; ls tests/aceite`,
    // variável redefinida de um jeito que a leitura simples não acompanha
    `D=${tmp}; printf -v D ${wt}/tests/aceite; echo x > $D/x.mjs`,
    `D=${tmp}; readonly D=${wt}/tests/aceite; echo x > $D/x.mjs`,
    `D=${tmp}; true && D=${wt}/tests/aceite; echo x > $D/x.mjs`,
    `D=${tmp}; if true; then D=${wt}/tests/aceite; fi; echo x > $D/x.mjs`,
    `D=${tmp}; D+=/../integracao/tests/aceite; echo x > $D/x.mjs`,
    `echo x > \${D:=${wt}/tests/aceite}/x.mjs`,
    `D="${tmp}/a ${wt}/tests/aceite/x.mjs"; touch $D`,
    // subir de pasta, bloco, subshell, heredoc, código inline, opção que grava, comando fora da lista
    `echo x > ${tmp}/../../../../agy-wt/integracao/tests/aceite/x.mjs`,
    `{ echo x > ${tmp}/a; }; ls tests/aceite`,
    `(echo x > ${wt}/tests/aceite/x.mjs); ls tests/aceite`, `(cd tests/aceite; echo x > x.mjs) > ${tmp}/a`, // com o destino fora da pasta, o grupo passa
    `cat > ${tmp}/a <<EOF\n$(echo x > tests/aceite/x.mjs)\nEOF`, `cat > tests/aceite/x.mjs <<EOF\nx\nEOF`, // o corpo que só cita a pasta é dado e passa
    `node -e "require('fs').writeFileSync('tests/aceite/x.mjs','')" > ${tmp}/a`,
    `node --test --test-reporter-destination=tests/aceite/x.mjs > ${tmp}/a`,
    `node gera.mjs tests/aceite/x.mjs > ${tmp}/a`,
    `dd of=tests/aceite/x.mjs > ${tmp}/a`,
    // variável que o shell preenche, conta que executa substituição, falso descritor, falso destino nulo
    `_=${tmp}; echo ${wt}/tests/aceite; echo x > $_/x.mjs`,
    `RANDOM=${tmp}; ls tests/aceite; echo x > $RANDOM/x.mjs`,
    `test -v 'a[$(cp ${tmp}/a tests/aceite/x.mjs)]' > ${tmp}/a`,
    `exit 'a[$(node gera.mjs tests/aceite/x.mjs)]' > ${tmp}/a`,
    'ls tests/aceite >&1x',
    'ls tests/aceite 1> nul.txt',
  ]) {
    const d = shell(cmd, 'dev', { escrita: [wt] });
    assert.equal(d.decisao, 'negar', cmd);
  }
});

test('o reviewer não grava com descritor, &> nem >|; duplicar descritor e destino nulo seguem livres', () => {
  const rv = (cmd) => shell(cmd, 'reviewer', { qualidadePasta: undefined });
  for (const cmd of ['ls 1>a.txt', 'ls &>a.txt', 'ls >|a.txt', 'ls 2>>a.txt', 'ls > nul.txt', 'ls > "nul x"', 'ls > "nul;x"', 'ls > "/dev/null x"', 'ls >&1" x"', 'ls >&1` echo x`', 'ls > nul` echo x`', 'ls >&1}', 'echo $(echo "a) "; ls >&1" x"', 'ls # "\nls >&1" x"', 'ls > $null/tmp/x', ...(process.platform === 'win32' ? [] : ['ls > $null', 'X=ll; printf -v nu$X a.txt; ls > $null', 'for null in a.txt; do ls > $null; done']), 'ls > \ra.txt', 'ls >\fa.txt', 'ls > \u00a0a.txt', 'ls > /dev/null\u00a0x', 'ls >! a.txt', 'ls >&| a.txt', 'ls >&! a.txt', 'ls >>&| a.txt', 'ls &>| a.txt', 'ls &>>! a.txt', 'ls 2>&1 > a.txt', 'ls > /dev/null > a.txt']) assert.equal(rv(cmd).regra, 'reviewer-nao-escreve-por-shell', cmd);
  for (const cmd of ['ls 2>&1', 'ls 2>/dev/null', 'ls 2>>/dev/null', 'ls &>/dev/null', '(ls 2>&1)', 'ls 2>&-', 'ls 2>&1 | head -5', 'ls > NUL', 'bash -c "ls 2>&1"', 'ls 2> /dev/null; pwd']) assert.equal(rv(cmd).decisao, 'permitir', cmd);
});

test('docs/arquitetura: gravação com descritor também é barrada', () => {
  const d = shell('ls &>docs/arquitetura/x.md', 'dev', { escrita: [wt] });
  assert.equal(d.regra, 'arquitetura-protegida');
});

test('leitura e execução sem gravar em arquivo seguem livres, mesmo com comando fora da lista', () => {
  for (const cmd of ['git diff tests/aceite 2>/dev/null', 'git log --oneline -- tests/aceite 2>&1', 'node --test tests/aceite/soma.test.mjs 2>>/dev/null', 'node --test tests/aceite/soma.test.mjs &> /dev/null', 'node --test tests/aceite/soma.test.mjs >&2']) {
    const d = shell(cmd, 'dev', { escrita: [wt] });
    assert.equal(d.decisao, 'permitir', `${cmd} → ${d.regra}`);
  }
});

test('a negação por shell diz o que barrou e como seguir, em vez de mandar usar o navegador', () => {
  const d = shell('node --test tests/aceite/soma.test.mjs > $SAIDA/a.log');
  assert.equal(d.regra, 'aceite-protegido');
  assert.match(d.motivo, /grava/);
  assert.match(d.motivo, /por extenso|comando separado/);
  const texto = explicarNegacao(d, ctx('tester', { semApp: true }));
  assert.match(texto, /grava/);
  assert.doesNotMatch(texto, /playwright/i);
  assert.doesNotMatch(texto, /comandos de shell não são permitidos/);
});

test('permitidoDoPapel: o tester do e2e sem app roda a suíte pelo shell; com app também, junto do navegador', () => {
  const semApp = permitidoDoPapel(ctx('tester', { semApp: true })).join('; ');
  assert.match(semApp, /rode a suíte/);
  assert.doesNotMatch(semApp, /não são permitidos/);
  const comApp = permitidoDoPapel(ctx('tester', { mcp: ['playwright'], rede: ['127.0.0.1'] })).join('; ');
  assert.match(comApp, /rode a suíte de testes do projeto/);
  assert.match(permitidoDoPapel(ctx('tester'), { shellRestrito: true }).join('; '), /leitura simples/, 'shell por lista de permissão');
  assert.match(comApp, /playwright/);
});

test('o prompt do tester sem app e a política dizem a mesma coisa: rodar pelo shell, log na tmp, sem navegador', () => {
  const p = promptTester({ slug: 'x', wt, spec: 's', url: '', semApp: true, comandos: { aceite: 'node --test {arquivos}', verify: 'node --test' }, criterios: 'A1', tarefas: [], licoes: [], resultado: '/r.json', orientacao: '', tmp });
  assert.match(p, /não use o MCP playwright/);
  assert.match(p, new RegExp(tmp.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(p, /nunca na pasta dos testes/);
});

// Visto em uso: com prazo na frente e opções comuns do Jest, a execução que provaria o critério era barrada e o tester bloqueou a fase.
test('Jest e Vitest com prazo e opções que não gravam passam; as que gravam ou carregam arquivo, não', () => {
  const alvo = 'tests/aceite/a.aceite.test.ts tests/aceite/b.regressao.test.ts';
  for (const cmd of [
    `cd "${wt}" && timeout 500 npx jest --runInBand --verbose ${alvo} > "${tmp}/jest.log" 2>&1; echo "EXIT=$?" >> "${tmp}/jest.log"`,
    `timeout 300 npx jest ${alvo} --json > "${tmp}/j.json"`, `npx jest --ci --maxWorkers=2 --testNamePattern=A1 ${alvo} > ${tmp}/a.log`, `/usr/bin/timeout 90s npx vitest run --no-coverage ${alvo} | tee ${tmp}/a.log`, `timeout 60 node --test tests/aceite/a.test.mjs > ${tmp}/a.log`,
  ]) assert.equal(shell(cmd).decisao, 'permitir', `${cmd} → ${shell(cmd).regra}`);
  for (const cmd of [
    `npx jest -u ${alvo} > ${tmp}/a.log`, `npx jest --updateSnapshot ${alvo} > ${tmp}/a.log`, `npx jest --json --outputFile=tests/aceite/x.json ${alvo} > ${tmp}/a.log`, `npx jest --config=x.js ${alvo} > ${tmp}/a.log`, `npx jest --coverage ${alvo} > ${tmp}/a.log`,
    `npx jest --runInBand ${alvo} > tests/aceite/a.log`, `timeout 500 node grava.mjs tests/aceite/a.test.ts > ${tmp}/a.log`, `timeout --foreground 5 npx jest ${alvo} > ${tmp}/a.log`, `timeout 5 X=1 npx jest ${alvo} > ${tmp}/a.log`, `npx mocha --require x.js ${alvo} > ${tmp}/a.log`,
  ]) assert.equal(shell(cmd).decisao, 'negar', cmd);
});
