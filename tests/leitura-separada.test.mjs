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
    // Mais três da mesma sessão: separador dentro das aspas e o `sed -n` que só mostra linhas.
    "sed -n '10,14p' ../batuta/plugin/procedimentos/plan.md; head -35 VISION.md; cat intent/x.md | head -10; jq '{verify,planos,laco,protegidos}' .agy-sdlc/team.json",
    "head -26 VISION.md; head -10 intent/x.md; jq '{verify,planos,laco,protegidos}' .agy-sdlc/team.json", "head -26 VISION.md; grep -E 'verify|planos|laco|protegidos' .agy-sdlc/team.json", "grep -nE 'a|b' VISION.md", "sed -n '1,$p' specs/x/pipeline.json", 'ls .agy-sdlc/runs | xargs -n1 echo', '/usr/bin/cat .agy-sdlc/team.json', 'git log --oneline -3 -- VISION.md', 'git diff --stat VISION.md', 'ls .agy-sdlc/runs | xargs cat',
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
    // Opção com aspas ou barra no meio: o programa recebe `--pre`, `--output`, `-c`.
    'rg --p"re" ./x.sh a specs/x/pipeline.json', "rg --p're'=./x.sh a specs/x/pipeline.json", 'rg --p\\re ./x.sh a specs/x/pipeline.json', 'rg --hostname-"bin" ./x.sh a .agy-sdlc/team.json', 'git diff --out"put"=specs/x/pipeline.json', 'git -"c" diff.external=./x.sh diff specs/x/pipeline.json', 'git diff --ext"-diff" VISION.md',
    // sed que não é só mostrar linhas, e separador de verdade fora das aspas.
    "sed -n '1w specs/x/pipeline.json' a.md", "sed -n '1e ./x.sh' .agy-sdlc/team.json", "sed '1,2d' .agy-sdlc/team.json", "sed -n '1,2p' -i .agy-sdlc/team.json", "sed -n '1,2p' --in-pl\"ace\" .agy-sdlc/team.json", "sed -n '1,2p' .agy-sdlc/team.json | sh",
    "grep 'a|b' .agy-sdlc/team.json | node -e \"1\"", "jq '{a}' .agy-sdlc/team.json; ./x.sh", "jq '{a}' .agy-sdlc/team.json |& ./x.sh", "grep 'a' VISION.md; python3 -c \"1\"", "grep 'a .agy-sdlc/team.json; ./x.sh",
    // Pedaços colados são uma palavra só; pelo xargs, a opção vem de fora; programa do projeto com nome de git; opção curta junta e longa abreviada.
    "sed -n '1p'';w .agy-sdlc/team.json' a.md VISION.md", "sed -n '1p'\";e ./x.sh\" .agy-sdlc/team.json", "echo '-i' | xargs sed -n 1p .agy-sdlc/team.json", "echo '--pre=./x.sh' | xargs rg a .agy-sdlc/team.json", "echo '--output=VISION.md' | xargs git diff",
    'git grep -1O./x.sh a VISION.md', 'git grep -n1O./x.sh a VISION.md', "echo './x.sh .agy-sdlc/team.json' | xargs env", "echo './x.sh .agy-sdlc/team.json' | xargs nohup", "echo './x.sh .agy-sdlc/team.json' | xargs -n1 nice",
    'grep "a\\" .agy-sdlc/team.json; ./x.sh "', 'cat .agy-sdlc/team.json \\"; ./x.sh \\"', 'grep \\" VISION.md | ./x.sh; echo \\"', "rg \\' --pre=./x.sh \\' .agy-sdlc/team.json",
    './git status VISION.md', 'docs/git diff .agy-sdlc/team.json', '/bin/../tmp/cat VISION.md', '/usr/bin/../../tmp/git diff VISION.md', 'git grep -nO./x.sh a VISION.md', 'git grep --open-files-in-pag=./x.sh a VISION.md', 'git grep --op=./x.sh a VISION.md',
    'ls .agy-sdlc/team.json | xargs -I cat ./x.sh cat', 'ls .agy-sdlc/team.json | xargs -I cat node -e "1" cat', 'echo .agy-sdlc/team.json |\nxargs -I cat node -e "1" cat', 'docs/cat .agy-sdlc/team.json', './grep a VISION.md',
  ]) assert.notEqual(comandoDoDono(c), null, c);
});
