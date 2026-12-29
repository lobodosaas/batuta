// Atribuição sozinha (`z=caminho; comando`) só guarda um valor no shell: não é variável na frente do comando.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comandoDoDono, soLe } from '../plugin/hooks/dono.mjs';

const LINUX = { skip: process.platform === 'win32' && 'no Windows o comando com escape não se divide' };
const HUB = 'node "../batuta/plugin/hub/agy-hub.mjs"';
const passa = (c) => assert.equal(comandoDoDono(c), null, c);
const nega = (c) => assert.equal(typeof comandoDoDono(c), 'string', c);

test('atribuição sozinha de variável comum não barra a leitura', LINUX, () => {
  // O comando barrado no Codex (uso real, 29/12/2026): o `z` vem de um atalho e não é usado.
  passa(`z=../referencia/bundle/saida.js; ${HUB} status | tail -c 550; ${HUB} autonomia --status | head -c 500; grep -nE '50 m|médio|T2.1|A8"|Histórico' docs/planos/mapa/plano.html; head -15 ../batuta/plugin/procedimentos/run.md; grep -n 'laco\\|verify' .agy-sdlc/team.json | cut -c1-160; tail -4 docs/decisions.md`);
  for (const c of [
    'z=1; cat .agy-sdlc/team.json', 'z=1\ncat .agy-sdlc/team.json', 'z=1 && cat .agy-sdlc/team.json', 'a=1 b="x y"; cat .agy-sdlc/team.json',
    'cat .agy-sdlc/team.json; z=1', 'z=; cat .agy-sdlc/ausente.json', 'z=1; cat .agy-sdlc/team-origem.json', 'z=1; cat specs/x/pipeline.json', 'z=1; cat ~/.claude.json',
    'MEU_ARQUIVO=x; cat .agy-sdlc/team.json',
  ]) passa(c);
  assert.equal(soLe('z=1; cat a.txt'), true);
});

// Cada alvo cobre um dos pontos do dono.mjs que consultam a regra.
const ALVOS = ['cat .agy-sdlc/team.json', 'cat .agy-sdlc/ausente.json', 'cat .agy-sdlc/team-origem.json', 'cat specs/x/pipeline.json', 'cat ~/.claude.json'];

test('variável na frente do comando segue barrada em todos os pontos', () => {
  for (const alvo of ALVOS) {
    for (const p of ['z=1 ', 'a=1 b=2 ', 'env z=1 ', 'sudo z=1 ', 'export z=1; ', 'declare -x z=1; ', "$env:z='1'; ", 'z=1 2>&1 ', 'z=1 >/dev/null ', 'z=1 \\\n', 'z=$(id) ', 'z=${HOME} ', 'z=`id` ', 'z="a;b" ', "z='a\nb' ", 'z=a\\;b ', 'z=1; y=2 ']) nega(p + alvo);
  }
  for (const c of ['z=1 cat a.txt', 'env z=1 cat a.txt', 'export z=1; cat a.txt', 'z=$(id) cat a.txt', 'z=1']) assert.equal(soLe(c), false, c);
});

test('atribuição sozinha de variável que muda a execução segue barrada', () => {
  const nomes = ['PATH', 'path', 'PAGER', 'GIT_PAGER', 'GIT_EXTERNAL_DIFF', 'NODE_OPTIONS', 'LD_PRELOAD', 'LD_LIBRARY_PATH', 'DYLD_INSERT_LIBRARIES', 'BASH_ENV', 'ENV', 'IFS', 'CDPATH', 'HOME', 'RIPGREP_CONFIG_PATH', 'LESSOPEN', 'EDITOR', 'PYTHONSTARTUP', 'PROMPT_COMMAND', 'PS4', 'XDG_CONFIG_HOME', 'https_proxy', 'npm_config_prefix', 'AGY_SDLC_ORQ', 'BATUTA_PONTE'];
  for (const alvo of ALVOS) for (const n of nomes) nega(`${n}=x; ${alvo}`);
  nega('z=1; PATH=/tmp/x; cat .agy-sdlc/team.json');
  for (const n of nomes) assert.equal(soLe(`${n}=x; cat a.txt`), false, n);
  // Nome comum que o shell já recebeu exportado: a atribuição sozinha muda o ambiente dos programas seguintes.
  process.env.VARIAVEL_DO_TESTE = '1';
  try { nega('VARIAVEL_DO_TESTE=x; cat .agy-sdlc/team.json'); } finally { delete process.env.VARIAVEL_DO_TESTE; }
});

test('caminho protegido escondido na variável segue barrado', () => {
  for (const c of [
    'z=.agy-sdlc/team.json; rm "$z"', 'z=.agy-sdlc/team.json; rm $z', 'z=.agy-sdlc/pausa.json; cat "$z"', 'z=.agy-sdlc/ausente.json; tee ${z}', 'Z1=.agy-sdlc/team.json; rm "$Z1"', 'Z1=.agy-sdlc/x; echo a > $Z1',
    'NOME=portal; cat .agy-sdlc/$NOME.json', 'NOME=portal; cat ".agy-sdlc/${NOME}.json"', 'NOME=portal && cat .agy-sdlc/$NOME.json', 'NOME=estudio-servidor\ncat .agy-sdlc/$NOME.json', 'NOME=mcps; cat .agy-sdlc/$NOME.json',
    'CMD=rm; $CMD .agy-sdlc/team.json', 'z=rm; $z .agy-sdlc/team.json', 'z=team-origem.json; rm "$z"', 'z=specs/x/pipeline.json; rm "$z"', 'z=~/.claude.json; rm "$z"',
    'OPC=--pre=sh; rg $OPC x .agy-sdlc/team.json', 'z=1; rm .agy-sdlc/team.json', 'z=1; echo x > .agy-sdlc/team.json', 'z=1; bash -c "cat .agy-sdlc/team.json"',
  ]) nega(c);
});

test('valor que o shell pode executar não é só um valor guardado', () => {
  for (const n of ['z', 'RANDOM', 'SRANDOM', 'OPTIND', 'HISTCMD', 'SECONDS', 'UID', 'LINES']) {
    for (const v of ["'a[$(id)]'", "'a[`id`]'", '"a[\\$(id)]"', 'a[1]', "'$(id)'", '$OUTRA']) { nega(`${n}=${v}; cat .agy-sdlc/team.json`); assert.equal(soLe(`${n}=${v}; cat a.txt`), false, `${n}=${v}`); }
  }
  for (const n of ['RANDOM', 'SRANDOM', 'OPTIND', 'HISTCMD', 'SECONDS']) nega(`${n}=1; cat .agy-sdlc/team.json`);
});
