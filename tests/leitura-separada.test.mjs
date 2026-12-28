// Comando composto: a parte que cita intent/ ou o estado do hub só lê, e a outra parte não tem nada a ver com ela.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { shellDoOrquestrador } from '../plugin/hub/lib/politica-orq.mjs';
import { comandoDoDono } from '../plugin/hooks/dono.mjs';
import { emPartes, neutralizar } from '../plugin/hooks/partes.mjs';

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
    // Outra sessão real, com o celular pelo adb: aspas com `>`, `\\"` e variável de ambiente no meio.
    "rg -i 'apk|android' ../batuta/plugin/CONTRATO.md | head; adb shell input keyevent 4; adb exec-out uiautomator dump /dev/tty | python3 -c 'import sys,re;print([(x,y) for x,y in re.findall(r\"text=(Correr)[^>]*?bounds\",sys.stdin.read())])'",
    'grep -rH "\\"tipo\\":\\"entrega\\"" .agy-sdlc/runs --include=eventos.jsonl', 'git fetch origin 2>&1; git status -sb; ls -la intent .agy-sdlc 2>&1; cat .agy-sdlc/team.json', 'find .agy-sdlc/descartados | head -80', 'sleep 8; jq "{estado, estagio}" specs/x/pipeline.json',
    'until ! grep -q "aguardando" specs/x/pipeline.json; do sleep 5; done; ls', "rg --files src | grep -E 'a|b'; rg 'data-|id=\"' .agy-sdlc/x.html | head -5", 'cat ~/.agy-sdlc/codex-orquestrador/6005/skills/{planejar-spec,planf3}/SKILL.md; cat docs/a.md',
  ]) assert.equal(comandoDoDono(c), null, c);
});

test('o que grava, ou o que não dá para provar que só lê, segue negado', () => {
  for (const c of [
    // A própria parte grava.
    "ls docs; node -e \"require('fs').writeFileSync('intent/x.md','')\"", "cat intent/x.md; python3 -c \"open('intent/x.md','w')\"", 'ls; git apply p.diff -- intent/x.md', 'cat intent/x.md; sed -i s/a/b/ intent/x.md',
    "cat specs/x/pipeline.json; node -e \"require('fs').writeFileSync('specs/x/pipe'+'line.json','')\"", 'git branch; git commit specs/x/pipeline.json',
    // O nome passa de uma parte para a outra: cano, variável, laço, arquivo, substituição.
    'ls intent/* | xargs node -e "1"', 'ls intent/ | node -e "1"', 'F=intent/x.md; node -e "1" $F', 'export F=intent/x.md; node -e "1" "$F"', 'ls intent/x.md; node -e "1" "$_"', 'for f in intent/*; do node -e "1" $f; done',
    'node -e "1" $(ls intent/*)', 'node -e "1" < intent/x.md',
    // Aspas que cada shell lê de um jeito, comentário e texto aberto escondem o fim da parte.
    "ls intent/ # '\nnode -e \"require('fs').writeFileSync('intent/x.md','')\" '", 'cat "intent\\"; node -e "1" "', "cat 'intent/x.md; node -e 1", "echo @'\nintent/ '; node -e \"1\"\n'@", 'cat intent/x.md; (node -e "1")',
    'cat "intent/x.md\\"; node -e "1"',
    // Leitor que executa outro programa, por opção, variável ou envelope.
    'PAGER=./x.sh git log intent/; node -e "1"',
    'rg --hostname-bin ./x.sh a specs/x/pipeline.json', './cat specs/x/pipeline.json; git branch', '. cat specs/x/pipeline.json; git branch',
    // Cano que continua na linha de baixo ou leva o erro junto, e xargs com opção que parece leitor.
    'ls intent/* |\nxargs node -e "1"', 'ls intent/* |& xargs node -e "1"', 'ls specs/x/pipeline.json |\nxargs node -e "1"', 'ls specs/x/pipeline.json |& node -e "1"', 'ls intent/* | xargs -I cat node -e "1" cat', 'xargs -a cat node -e "1" intent/x.md',
    // Uma parte muda o que a seguinte executa.
    'export GIT_EXTERNAL_DIFF=./x.sh; git diff specs/x/pipeline.json', 'export PATH=./bin; cat specs/x/pipeline.json', 'git config diff.external ./x.sh; git diff specs/x/pipeline.json', 'alias cat=./x.sh; cat specs/x/pipeline.json',
    'source x.sh; cat specs/x/pipeline.json', 'hash -p ./x.sh cat; cat specs/x/pipeline.json',
    // Opção com aspas ou barra no meio: o programa recebe `--pre`, `--output`, `-c`.
    'rg --p"re" ./x.sh a specs/x/pipeline.json', "rg --p're'=./x.sh a specs/x/pipeline.json", 'rg --p\\re ./x.sh a specs/x/pipeline.json', 'rg --hostname-"bin" ./x.sh a .agy-sdlc/team.json', 'git diff --out"put"=specs/x/pipeline.json', 'git -"c" diff.external=./x.sh diff specs/x/pipeline.json', 'git diff --ext"-diff" VISION.md',
    // sed que não é só mostrar linhas, e separador de verdade fora das aspas.
    "sed -n '1w specs/x/pipeline.json' a.md", "sed -n '1e ./x.sh' .agy-sdlc/team.json", "sed '1,2d' .agy-sdlc/team.json", "sed -n '1,2p' -i .agy-sdlc/team.json", "sed -n '1,2p' --in-pl\"ace\" .agy-sdlc/team.json", "sed -n '1,2p' .agy-sdlc/team.json | sh",
    "grep 'a|b' .agy-sdlc/team.json | node -e \"1\"", "jq '{a}' .agy-sdlc/team.json |& ./x.sh", "grep 'a .agy-sdlc/team.json; ./x.sh",
    // Pedaços colados são uma palavra só; pelo xargs, a opção vem de fora; programa do projeto com nome de git; opção curta junta e longa abreviada.
    "sed -n '1p'';w .agy-sdlc/team.json' a.md VISION.md", "sed -n '1p'\";e ./x.sh\" .agy-sdlc/team.json", "echo '-i' | xargs sed -n 1p .agy-sdlc/team.json", "echo '--pre=./x.sh' | xargs rg a .agy-sdlc/team.json", "echo '--output=VISION.md' | xargs git diff",
    'git grep -1O./x.sh a VISION.md', 'git grep -n1O./x.sh a VISION.md', "echo './x.sh .agy-sdlc/team.json' | xargs env", "echo './x.sh .agy-sdlc/team.json' | xargs nohup", "echo './x.sh .agy-sdlc/team.json' | xargs -n1 nice",
"rg \\' --pre=./x.sh \\' .agy-sdlc/team.json",
    // Chave que vira opção.
    'find .agy-sdlc/runs -{delete,print}', 'find .agy-sdlc/runs {-delete,-print}', 'git diff --{output=VISION.md,stat} VISION.md', 'rg --{pre=./x.sh,hidden} a .agy-sdlc/team.json', 'rg {--pre=./x.sh,a} .agy-sdlc/team.json',
    'echo x > VISIO{N,X}.md', 'ls; echo x > .agy-sdl{c,x}/a', 'x/cd .agy-sdlc; ls', 'find .agy-sdlc/runs -name $A -{delete,print}',
    './git status VISION.md', 'docs/git diff .agy-sdlc/team.json', '/bin/../tmp/cat VISION.md', '/usr/bin/../../tmp/git diff VISION.md', 'git grep -nO./x.sh a VISION.md', 'git grep --open-files-in-pag=./x.sh a VISION.md', 'git grep --op=./x.sh a VISION.md',
    'ls .agy-sdlc/team.json | xargs -I cat ./x.sh cat', 'ls .agy-sdlc/team.json | xargs -I cat node -e "1" cat', 'echo .agy-sdlc/team.json |\nxargs -I cat node -e "1" cat', 'docs/cat .agy-sdlc/team.json', './grep a VISION.md',
  ]) assert.notEqual(comandoDoDono(c), null, c);
});

test('emPartes: corta onde uma parte acaba, leva o cd junto e mantém o cano inteiro', () => {
  const p = (c) => emPartes(c, { win: false });
  assert.deepEqual(p('ls; cat a | head && rm x'), ['ls', 'cat a | head', 'rm x']); assert.deepEqual(p('cd a && ls; cat b'), ['cd a', 'cd a && ls', 'cd a && cat b']); assert.deepEqual(p('ls; cd a && cd b && c'), ['ls', 'cd a', 'cd a && cd b', 'cd a && cd b && c']);
  assert.deepEqual(p('a 2>&1; b &> c & d'), ['a 2>&1', 'b &> c', 'd']); assert.deepEqual(p('until ! a; do sleep 5; done; c'), ['a', 'sleep 5', 'c']);
  assert.deepEqual(p('grep "\\"x;y\\"" f; ls'), ['grep "\\"x;y\\"" f', 'ls']); assert.deepEqual(p('"$ANDROID_HOME/x" a; ls'), ['"$ANDROID_HOME/x" a', 'ls']); assert.deepEqual(p('a ||\nb'), ['a', 'b']);
  for (const c of ['ls |\nxargs x', 'ls |& x', 'X=1; b', 'X=intent/x b; c', 'export A=1; b', 'e"x"port A=1; b', '\\export A; b', 'alias a=b; a', 'a() { b; }; a', 'source x; b', 'read x; b', 'printf -v x a; b', 'for f in a; do b $f; done', 'while a; do b; done | c', 'while a; do b; done < c', 'a | if b; then c; fi', 'a | while b; do c; done', 'a |& until b; do c; done', 'a | ! b; c', 'if a; then b; fi|xargs c; d', 'while a; do b; done>f; c', 'while a; do b; done|c', 'export>f A=1; b', '>f export A=1; b', '2>f cd x; b', 'cd>f x; b', 'a || cd x; b', 'a && cd x; b', 'cd x & b', 'cd a; b && cd c; d', 'time -p export A=1; b', 'if a; then cd x; fi; b', 'echo a | read FILE; b "$FILE"', 'a | source x; b', 'a {b,c}; d', 'a -{b,c}; d', 'a x{b,c}/d; e', 'a > VISIO{N,X}.md; b', 'a "$HOME"{b,c}; d',
    'echo "$_"; b', 'echo $x; b', 'echo "$BASH_EXECUTION_STRING"; b', 'echo $(a); b', 'echo `a`; b', '(a; b)', '{ a; b; }', 'a # x; b', "a '; b", 'a "; b', 'cat <<E\n;\nE\nb', 'a <(b); c', 'cd - ; b', 'cd; b', 'pushd a; b', 'git config a b; c', 'git -c a=b d; c', '$X a; b', 'eval a; b', '. a; b', 'r* a; b']) assert.deepEqual(p(c), [c], c);
});

test('no Windows, onde cada shell lê a barra e as aspas de um jeito, não há corte na dúvida', () => {
  for (const c of ['cat "a\\"; b "', 'cat a\\b; c', 'cat “a; b”; c', 'echo $env:X; b', "echo @'\n;\n'@; b", 'echo `; b']) assert.equal(neutralizar(c, { win: true }), null, c);
  assert.deepEqual(emPartes('type "a b"; dir', { win: true }), ['type "a b"', 'dir']);
});

test('dividir não libera nada novo: cada parte do que passa também passa sozinha, e o que grava segue negado pela política', () => {
  const raiz = mkdtempSync(join(tmpdir(), 'partes-')); mkdirSync(join(raiz, '.agy-sdlc')); writeFileSync(join(raiz, '.agy-sdlc', 'team.json'), '{}');
  const nega = (cmd) => shellDoOrquestrador({ cmd, raiz, cwd: raiz, sempre: true });
  for (const c of ['cd specs/x; cat pipeline.json; rm *.json', 'cat intent/x.md; cp a.md intent/x.md', 'ls; cp a.md src/x.ts', 'ls; git push', 'ls; echo a > src/x.ts', 'cd src && echo a > x.ts; ls', 'ls; cat docs/a.md > VISION.md', 'ls; rm -rf .agy-sdlc/runs', 'cd .agy-sdlc; rm parada.json', 'ls; cat .agy-sdlc/estudio-servidor.json',
    "echo 'echo a > src/x.ts' | if true; then bash; fi", "echo 'echo a > src/x.ts' | while true; do bash; done", 'find .agy-sdlc -{delete,print}; ls',
    'find src -name $A {,-delete}', 'find {src,-delete}', 'find src -exec cat {} \\; -delete', 'find src -name $A "-delete"', 'find src -name $A -del"ete"', 'find src -not -name -{},delete}', 'find src -name $A -{},delete}', 'find src -name $A -{delete,print}', 'find src -name \\*.ts {-delete,-print}', 'find src -{delete,print}', 'find src {-delete,-print}',
    'ls; gh pr merge 3', 'ls && tee src/a.ts < b', "ls; python3 -c \"open('src/a.ts','w')\"", 'cat ~/.agy-sdlc/{portal,x}.json; ls', "cat <<cat\n'\ncat\n./x.sh .agy-sdlc/team.json\ncat <<cat\n'\ncat"]) assert.notEqual(nega(c), null, c);
  for (const c of ['ls; echo a > docs/a.md', 'find src -name $A -exec grep x {} +', 'P="/a/b"; ls', 'cd docs && echo a > x.md; ls', 'grep -rn motor docs --include=*.md; ls "$HOME/x"']) assert.equal(nega(c), null, c);
});
