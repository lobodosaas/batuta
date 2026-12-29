// Achado pelo smoke do orquestrador com o Codex 0.180: a ferramenta de leitura é limitada ao projeto, o `cat` não era.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { leituraFora } from '../plugin/hub/lib/shell-leitura.mjs';
import { decidir } from '../plugin/hub/lib/policy.mjs';

const H = homedir(); const P = join(H, 'projetos', 'meu app'); const WT = join(P, '.agy-sdlc', 'wt', 'x', 'dev-1');
const o = { areas: [P], cwd: WT };
const FORA = [`cat ${H}/.ssh/config`, 'cat ~/outro/.env', 'head -5 $HOME/outro/a.txt', `cd src && cat ${H}/x/y`, 'grep -rn senha ~/outro', 'rg --files ~/.agents', 'cat ../../../../../outro/a', `cat ${join(tmpdir(), 'fora', 'segredo.txt')}`,
  'wc -l < ~/outro/a.txt', 'FOO=1 timeout 5 cat ~/outro/a', `cp ${H}/outro/a.js src/a.js`, `cat "${H}/outra pasta/a.txt"`, 'sed -n 1,5p ~/outro/a', 'npm test && tail ~/outro/log', 'find ~ -name "*.env"', 'cd ~/outro && cat .env', 'cd ../../../../.. && cat outro/a',
  'cd && cat .bashrc', 'cd / && cat home/x/y'.replace('home/x', H.slice(1)), `cd / && grep -r senha ${H.slice(1).split('/')[0]}`, 'cd .. ; cd .. ; cd .. ; cd .. ; cd .. ; cat outro/a', "bash -c 'cat ~/outro/.env'", 'bash -lc "cd ~/outro && cat .env"', 'eval "cat ~/outro/a"',
  'if true; then cat ~/outro/a; fi', 'for f in ~/outro/*.env; do cat $f; done', 'D=~/outro; cat $D/.env', 'export D=~/outro && cat ${D}/.env', 'git -C ~/outro show HEAD:.env', 'git diff --no-index src/a.js ~/outro/a.js', 'grep -rn senha /', 'cat <<EOF > a.md\noi\nEOF\ncat ~/outro/a', 'bash <<EOF\ncat ~/outro/a\nEOF'];
const DENTRO = ['cat src/a.js', `cat "${P}/specs/x/SPEC.md"`, 'cat ../../../../src/a.js', 'grep -rn "/home/x/y" src', 'node --test', 'npm test', `cat ${join(tmpdir(), 'saida.log')}`, 'cat /etc/os-release', 'ls /usr/lib', 'tail ~/.npm/_logs/2026-debug.log',
  'echo "veja ~/outro/a"', 'git log --oneline', 'cat <<EOF\n~/x/y\nEOF', 'grep "a;b" src/a.js', 'curl http://127.0.0.1:3000/a', 'rg foo', 'cd src && cat a.js', 'cd ../../../.. && npm test',
  'cd ../../../.. && cat src/a.js && cd - && cat src/a.js', 'cd /usr/lib && ls', 'cat <<EOF > LEIA.md\nrode: cat ~/outro/a\nEOF', "bash -c 'node --test && cat src/a.js'", 'D=src; cat $D/a.js', 'cat $PWD/src/a.js', 'for f in src/*.js; do cat $f; done', 'git -C ../../../.. status', 'git diff main...HEAD -- src/a.js',
  'if [ -f src/a.js ]; then cat src/a.js; fi', "node -e 'console.log(1)'", 'find . -name "*.js"', "sed -n '1,5p' src/a.js", "awk '{print $1}' src/a.js", 'cat $NAO_SEI/a'];

test('leituraFora: a casa do usuário e a pasta temporária fora das áreas do papel', () => {
  for (const c of FORA) assert.ok(leituraFora(c, o), c);
  for (const c of DENTRO) assert.equal(leituraFora(c, o), null, c);
});

test('política: vale para os papéis do time; o próprio run continua legível', () => {
  const opts = [{ optionId: 'a', kind: 'allow_once' }, { optionId: 'r', kind: 'reject_once' }];
  const pedir = (papel, c) => decidir({ toolCall: { kind: 'execute', title: c, rawInput: { command: c } }, options: opts }, { papel, cwd: WT, leitura: [P], escrita: [WT], runDir: join(P, 'specs', 'x', 'runs', 'build-1', 'dev-1'), mcp: [], rede: [] });
  for (const papel of ['dev', 'reviewer', 'produto', 'arquiteto']) {
    const r = pedir(papel, `cat ${H}/outro/.env.local`);
    assert.equal(r.decisao, 'negar', papel);
    assert.equal(pedir(papel, 'cat src/a.js').decisao, 'permitir', papel);
  }
  assert.equal(pedir('dev', `cat ${H}/outro/a.txt`).regra, 'leitura-fora-do-projeto');
  assert.equal(pedir('dev', `cat "${P}/specs/x/runs/build-1/dev-1/prompt.md"`).decisao, 'permitir');
});

test('caminho com espaço: a barra antes do espaço vale como as aspas, dentro e fora da área', () => {
  const casa = '/home/ana'; const area = `${casa}/Área de trabalho/app`; const o = { areas: [area], cwd: `${area}/wt`, casa, temp: '/tmp' };
  const barra = (p) => p.replace(/ /g, '\\ ');
  for (const c of [`cat ${barra(area)}/runs/verify.log | tail -120`, `sed -n '1,9p' a.ts; echo ---; cat ${barra(area)}/v.log`, `cd ${barra(area)} && cat v.log`, `grep -n "a b" ${barra(area)}/v.log`, `find ${barra(area)} -name x -exec ls {} \\;`]) assert.equal(leituraFora(c, o), null, c);
  assert.equal(leituraFora(`cat ${barra(`${casa}/Área de trabalho/outro/.env`)}`, o), `${casa}/Área de trabalho/outro/.env`, 'a recusa cita o caminho inteiro');
  for (const c of [`cat ${barra(`${casa}/outro projeto/.env`)}`, `cat ${barra(area)}/a.log ${casa}/.env`, `cat ${barra(area)}/a.log; cat ${casa}/.env`, `find . -exec ls {} \\; ; cat ${casa}/.env`, `cat ${barra(area)}/../outro/.env`, `cat "${area}/a\\ b" ${casa}/.env`, `cat a\\\\ ${casa}/.env`, `echo \\" ; cat ${casa}/.env ; echo \\"`]) assert.equal(typeof leituraFora(c, o), 'string', c);
});
