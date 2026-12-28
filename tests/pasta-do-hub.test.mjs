// ~/.agy-sdlc guarda token do portal e chaves: pelo shell só passa arquivo por extenso (e os secretos têm regra própria pelo nome).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { leituraAmplaDoHub } from '../plugin/hub/lib/pasta-do-hub.mjs';
import { decidir } from '../plugin/hub/lib/policy.mjs';
import { comandoDoDono } from '../plugin/hooks/dono.mjs';

const H = homedir();
const NEGADOS = ['cat ~/.agy-sdlc/m*', 'cat ~/.agy-sdlc//mcps.json/../portal.json', 'cat ~/.agy-sdlc/./mcps.json', 'grep -r Bearer ~/.agy-sdlc', `rg token ${H}/.agy-sdlc/`, 'cd ~/.agy-sdlc && cat mcps.json',
  'cat $HOME/.agy-sdlc/[mp]*.json', 'cp -r ~/.agy-sdlc /tmp/x', 'cat ~/.ag*/mcps.json', 'cat "$HOME"/.agy-sdlc/{mcps,portal}.json', 'cat ~/.agy-sd\\lc/m?ps.json', 'find ~/.agy-sdlc -name "m*" -exec cat {} +'];
const LIVRES = ['ls ~/.agy-sdlc', `cat ${H}/.agy-sdlc/portal.log`, 'cat .agy-sdlc/team.json', 'grep -rn agy-sdlc README.md', 'npm test', 'ls -la ~/.agy-sdlc/', 'cat ~/.agy-sdlc-notas/x.md', 'cat ~/.config/a*.json'];

test('leituraAmplaDoHub: curinga, desvio de caminho, cd e busca na pasta são negados; caminho por extenso e listagem passam', () => {
  for (const c of NEGADOS) assert.ok(leituraAmplaDoHub(c), c);
  for (const c of LIVRES) assert.equal(leituraAmplaDoHub(c), null, c);
  assert.ok(leituraAmplaDoHub('cat /srv/hub/m*', { hub: '/srv/hub' }), 'pasta trocada por AGY_SDLC_HOME');
});

test('vale para todos os papéis pela política e para o orquestrador pelo hook', () => {
  const opts = [{ optionId: 'a', kind: 'allow_once' }, { optionId: 'r', kind: 'reject_once' }];
  for (const papel of ['dev', 'reviewer', 'tester', 'produto', 'orquestrador']) {
    const ctx = { papel, cwd: '/tmp', raiz: '/tmp', leitura: ['/tmp'], escrita: ['/tmp'], mcp: [], rede: [] };
    for (const c of NEGADOS) assert.equal(decidir({ toolCall: { kind: 'execute', title: c, rawInput: { command: c } }, options: opts }, ctx).decisao, 'negar', `${papel}: ${c}`);
  }
  for (const c of NEGADOS) assert.ok(comandoDoDono(c), c);
});
