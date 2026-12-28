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
  'wc -l < ~/outro/a.txt', 'FOO=1 timeout 5 cat ~/outro/a', `cp ${H}/outro/a.js src/a.js`, `cat "${H}/outra pasta/a.txt"`, 'sed -n 1,5p ~/outro/a', 'npm test && tail ~/outro/log', 'find ~ -name "*.env"', 'cd ~/outro && cat .env', 'cd ../../../../.. && cat outro/a'];
const DENTRO = ['cat src/a.js', `cat "${P}/specs/x/SPEC.md"`, 'cat ../../../../src/a.js', 'grep -rn "/home/x/y" src', 'node --test', 'npm test', `cat ${join(tmpdir(), 'saida.log')}`, 'cat /etc/os-release', 'ls /usr/lib', 'tail ~/.npm/_logs/2026-debug.log',
  'echo "veja ~/outro/a"', 'git log --oneline', 'cat <<EOF\n~/x/y\nEOF', 'grep "a;b" src/a.js', 'curl http://127.0.0.1:3000/a', 'rg foo', 'cd src && cat a.js', 'cd ../../../.. && npm test'];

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
