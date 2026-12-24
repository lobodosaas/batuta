// D-36, camada 1, falsos positivos: o que o orquestrador e o Estúdio rodam no fluxo normal não pode ser negado
// (uma recusa à toa para a fábrica autônoma). Os de bypass ficam em e4-hook-dono.test.mjs.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { comandoDoDono } from '../plugin/hooks/dono.mjs';

const HUB = join(import.meta.dirname, '..', 'plugin', 'hub', 'agy-hub.mjs').replace(/\\/g, '/');
// O repositório pode estar numa pasta com espaço ("Área de trabalho"): o caminho vai entre aspas, como no shell.
const aspas = (p) => (/\s/.test(p) ? `"${p}"` : p);
const H = `node ${aspas(HUB)}`;
const MSG = ['feat(hub): checagem do dono nas libs', '', 'Importar hub/lib/retomar.mjs direto agora bate na marca AGY_SDLC_ORQ.', 'O agy-hub retomar --dono segue do dono; node -e "x" e $(pwd) aqui são texto.'].join('\n');

const LEGITIMOS = [
  // fluxo normal do orquestrador
  `${H} status`, `${H} init minha-demanda --repo "$PWD"`, `${H} init x --repo "$(pwd)"`, `${H} stage minha-demanda`, `${H} approve x --rubrica rubrica.md`,
  `${H} reject x --gaps "falta teste; ver \`src/a.ts\` e $HOME"`, `${H} retomar minha-demanda`, `${H} retomar x --motivo "teto=3 ajustado"`,
  `${H} retomar x --motivo "node -e falhou"`, `${H} retomar x --motivo "texto com $ e = e node -e"`, `${H} retomar x --repo "$PWD" --motivo 'ajuste $feito'`,
  `${H} parar x`, `${H} ausente --status`, `${H} ausente --parar`, `${H} conta-e2e --status`, `${H} entregar x`, `${H} entregar x --repo "$PWD"`,
  `${H} freios`, `${H} autonomia --status`, `${H} autonomia --parar --motivo "preciso do dono"`, `${H} batedor --status`, `${H} batedor --rodar --agendado`,
  `${H} intent --listar`, `${H} visao`, 'agy-hub status', 'agy-hub retomar x --motivo "ok"',
  // variável e expansão em chamada do hub sem subcomando do dono
  'for s in a b; do agy-hub status $s; done', `for s in a b; do ${H} stage $s; done`, `${H} status; echo $?`, `${H} status && echo "ok $?"`,
  `FOO=1 ${H} status`, `export REPO_X=1; ${H} status`, `${H} status | python -c "import sys,json; print(json.load(sys.stdin))"`, `${H} status | head -5`,
  `${H} status 2>&1 | tail -3`, `cd "$PWD" && ${H} status`, `${H} status --repo=$PWD`,
  // git que cita o hub na mensagem ou nos caminhos (o Estúdio desenvolve o próprio agy-sdlc)
  'git add plugin/hub/lib/x.mjs tests/y.test.mjs', 'git status', 'git diff --stat -- plugin/hub/lib',
  `git add plugin/hub/lib/x && git commit -m "$(cat <<'EOF'\n${MSG}\nEOF\n)"`,
  `git commit -m "fix(hub): agy-hub retomar --dono só o dono; cita hub/lib e AGY_SDLC_ORQ"`,
  `git commit -m "feat: hub/lib/retomar.mjs com \\$VAR"`, `git commit -F - <<'EOF'\n${MSG}\nEOF`,
  `cat > /tmp/msg.txt <<'EOF'\n${MSG}\nEOF\ngit commit -F /tmp/msg.txt`, `echo "agy-hub retomar --dono é do dono" > /tmp/nota.md`,
  `echo "AGY_SDLC_ORQ=1 marca o orquestrador" >> /tmp/nota.md`, 'grep -rn "agy-hub" plugin/hooks', 'grep -n "exigirDono" plugin/hub/lib/freios.mjs',
  'node --test tests/e4-hook-dono.test.mjs', 'npm test', 'echo $HOME', 'ls $HOME',
];

test('hook do dono: o fluxo normal do orquestrador e do Estúdio (status, init, stage, approve, retomar, git commit...) passa', () => {
  for (const c of LEGITIMOS) assert.equal(comandoDoDono(c), null, c);
});

test('hook do dono: com subcomando do dono, expansão sem resolução segue negada; sem expansão, passa', () => {
  for (const c of [
    `${H} entregar x $F`, `${H} retomar $S`, `${H} retomar x $(echo --dono)`, `${H} retomar x "$F"`, `${H} freios $X`, `${H} retomar x --{dono,motivo}`,
    `${H} entregar x --{confirmado,x}`, `${H} retomar x *`, `${H} intent $A $B`, 'a=agy-; ${a}hub entregar x --confirmado', 'echo "agy-hub entregar x --confirmado" | bash',
    `echo retomar | xargs ${H}`, `${H} $SUB x`, `export AGY_SDLC_ORQ=; ${H} status`, `unset AGY_SDLC_ORQ; ${H} status`, `AGY_SDLC_ORQ= ${H} status`,
    `$env:AGY_SDLC_ORQ=''; ${H} status`, `Remove-Item Env:AGY_SDLC_ORQ; ${H} status`, `env -u AGY_SDLC_ORQ ${H} status`, `bash -c "${H} entregar x"`,
    `node -e "require('child_process').execSync('agy-hub status')"`, `H=${aspas(HUB)}; node $H status`,
  ]) assert.notEqual(comandoDoDono(c), null, c);
});
