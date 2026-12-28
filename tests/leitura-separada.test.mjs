// Comando composto: a parte que cita intent/ ou o estado do hub só lê, e a outra parte não tem nada a ver com ela.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comandoDoDono } from '../plugin/hooks/dono.mjs';

test('leitura de intent/ ou do pipeline.json ao lado de outro comando passa', () => {
  for (const c of [
    // Os três que o Codex levou numa sessão real em 28/12/2026.
    "node -p \"require('./docs/bugs.json').bugs.map(b=>[b.id,b.status,b.titulo])\"; rg 'ENCARREGADO|\\[E-MAIL' src/core/terms.ts; rg 'E2E_' intent/ | head -3",
    'git log --oneline --grep="Merge pull request #5"; ls docs; head -6 intent/base-login-correr.md',
    "git branch -avv | head; grep -nE 'entrega|via' specs/*/pipeline.json | cut -c1-145 | tail -8",
    'node -e "console.log(1)" && cat intent/x.md', "cat intent/x.md\npython3 -c \"print(1)\"", 'grep -n x intent/a.md 2>/dev/null; node -p "1+1" 2>&1', 'jq .estado specs/x/pipeline.json; git branch --show-current',
  ]) assert.equal(comandoDoDono(c), null, c);
});

test('o que grava, ou o que não dá para provar que só lê, segue negado', () => {
  for (const c of [
    // A própria parte grava.
    "ls docs; node -e \"require('fs').writeFileSync('intent/x.md','')\"", "cat intent/x.md; python3 -c \"open('intent/x.md','w')\"", 'ls; git apply p.diff -- intent/x.md', 'cat intent/x.md; sed -i s/a/b/ intent/x.md',
    "cat specs/x/pipeline.json; node -e \"require('fs').writeFileSync('specs/x/pipe'+'line.json','')\"", 'git branch; git commit specs/x/pipeline.json',
    // O nome passa de uma parte para a outra: cano, variável, laço, arquivo, substituição.
    'ls intent/* | xargs node -e "1"', 'ls intent/ | node -e "1"', 'F=intent/x.md; node -e "1" $F', 'export F=intent/x.md; node -e "1" "$F"', 'ls intent/x.md; node -e "1" "$_"', 'for f in intent/*; do node -e "1" $f; done',
    'ls intent/* > l.txt; node -e "1"', 'node -e "1" $(ls intent/*)', 'node -e "1" < intent/x.md', 'cat intent/x.md; cp a.md b.md', 'cd specs/x; cat pipeline.json; rm *.json',
    // Aspas que cada shell lê de um jeito, comentário e texto aberto escondem o fim da parte.
    "ls intent/ # '\nnode -e \"require('fs').writeFileSync('intent/x.md','')\" '", 'cat "intent\\"; node -e "1" "', "cat intent/x.md \\'; node -e \"1\" \\'", "cat 'intent/x.md; node -e 1", 'cat intent/x.md “; node -e "1"', "echo @'\nintent/ '; node -e \"1\"\n'@", 'cat intent/x.md; (node -e "1")',
    'cat "intent/x.md\\"; node -e "1"',
    // Leitor que executa outro programa, por opção, variável ou envelope.
    'rg --pre ./x.sh a intent/; node -e "1"', 'PAGER=./x.sh git log intent/; node -e "1"', 'bash -c "ls"; cat intent/x.md; node -e "1"',
    'rg --hostname-bin ./x.sh a specs/x/pipeline.json', './cat specs/x/pipeline.json; git branch', '. cat specs/x/pipeline.json; git branch',
    // Cano que continua na linha de baixo ou leva o erro junto, e xargs com opção que parece leitor.
    'ls intent/* |\nxargs node -e "1"', 'ls intent/* |& xargs node -e "1"', 'ls specs/x/pipeline.json |\nxargs node -e "1"', 'ls specs/x/pipeline.json |& node -e "1"', 'ls intent/* | xargs -I cat node -e "1" cat', 'xargs -a cat node -e "1" intent/x.md',
    // Uma parte muda o que a seguinte executa.
    'export GIT_EXTERNAL_DIFF=./x.sh; git diff specs/x/pipeline.json', 'export PATH=./bin; cat specs/x/pipeline.json', 'git config diff.external ./x.sh; git diff specs/x/pipeline.json', 'alias cat=./x.sh; cat specs/x/pipeline.json',
    'source x.sh; cat specs/x/pipeline.json', 'hash -p ./x.sh cat; cat specs/x/pipeline.json', 'git branch nova; cat specs/x/pipeline.json', 'git branch -D x; cat specs/x/pipeline.json',
  ]) assert.notEqual(comandoDoDono(c), null, c);
});
