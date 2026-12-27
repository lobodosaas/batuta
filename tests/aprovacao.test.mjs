// Aprovação de intent que não nasceu do dono (gatilho, revisão, batedor): só o dono aprova; o orquestrador não
// contorna pelo Status, pela linha de origem, pelo shell nem pela fila do modo ausente.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { aprovadoPeloDono, aprovarIntent, esperandoAprovacao, exigeDono } from '../plugin/hub/lib/aprovacao.mjs';
import { pendencias, semPipeline } from '../plugin/hub/lib/ausente.mjs';
import { criarIntentRascunho } from '../plugin/hub/lib/gatilhos.mjs';
import { suaVez } from '../plugin/estudio/painel-orq.mjs';
import { comandoDoDono } from '../plugin/hooks/dono.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const HUB = join(AQUI, '..', 'plugin', 'hub', 'agy-hub.mjs');

function pasta() {
  const dir = mkdtempSync(join(tmpdir(), 'agy-aprov-'));
  mkdirSync(join(dir, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(dir, '.agy-sdlc', 'team.json'), JSON.stringify({ pr_base: 'main' }));
  mkdirSync(join(dir, 'intent'), { recursive: true });
  return dir;
}
const hub = (dir, ...a) => {
  let s;
  try { s = execFileSync(process.execPath, [HUB, ...a, '--repo', dir], { windowsHide: true, cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, AGY_SDLC_ESTUDIO_AUTO: '0' } }); } catch (e) { s = String(e.stdout); }
  return JSON.parse(s.trim().split('\n').pop());
};
const hook = (dir, tool_name, tool_input) => /"permissionDecision":"deny"/.test(execFileSync(process.execPath, [join(AQUI, '..', 'plugin', 'hooks', 'guard-orquestrador.mjs')], { windowsHide: true, input: JSON.stringify({ cwd: dir, tool_name, tool_input }), encoding: 'utf8', env: { ...process.env, AGY_SDLC_DENTRO_ESTUDIO: '1' } }));

// ---------------------------------------------------------------- Q1
test('Q1: intent de fora aprovado fora do Estúdio não entra nas pendências do ausente; vai para o Aprovar do dono', () => {
  const dir = pasta();
  writeFileSync(join(dir, 'intent', 'de-fora.md'), '# Intent: De fora\n\nStatus: approved\nOrigem: cron x\n');
  writeFileSync(join(dir, 'intent', 'do-dono.md'), '# Intent: Do dono\n\nStatus: approved\n');
  assert.deepEqual(semPipeline(dir).map((i) => i.slug), ['do-dono']);
  const ausente = { desde: new Date().toISOString(), merge: false, voltas: 0, parado: null };
  assert.ok(!pendencias(dir, ausente).some((p) => p.slug === 'de-fora'), 'o orquestrador não planeja o que o dono não aprovou');
  assert.ok(!pendencias(dir, null, { plano: true }).some((p) => p.slug === 'de-fora'));
  const e = esperandoAprovacao(dir);
  assert.deepEqual(e.map((i) => [i.slug, i.foraDoEstudio]), [['de-fora', true]]);
  assert.ok(suaVez(dir).some((i) => i.slug === 'de-fora' && i.tipo === 'intent' && i.foraDoEstudio), 'esperando o dono (suaVez/caixa)');
  // O mesmo aprovarIntent resolve: entra no registro, sai do Aprovar e volta às pendências.
  assert.equal(aprovarIntent(dir, 'de-fora'), true);
  assert.deepEqual(esperandoAprovacao(dir), []);
  assert.deepEqual(semPipeline(dir).map((i) => i.slug).sort(), ['de-fora', 'do-dono']);
});

test('Q1: rótulo "aprovado fora do Estúdio" nos três idiomas (Estúdio e caixa)', async () => {
  const src = readFileSync(join(AQUI, '..', 'plugin', 'estudio', 'public', 'mod', 'batedor.js'), 'utf8');
  let somado = null;
  assert.throws(() => vm.runInNewContext(src, { window: { I18N: { somar: (x) => { somado = x; } } } }));
  assert.deepEqual(['pt', 'en', 'es'].map((l) => typeof somado[l]['bat.foraDoEstudio']), ['string', 'string', 'string']);
  assert.match(somado.pt['bat.foraDoEstudio'], /aprovado fora do Estúdio: confirme/);
  assert.notEqual(somado.es['bat.foraDoEstudio'], somado.pt['bat.foraDoEstudio']);
  const { textoCaixa } = await import('../plugin/hub/lib/batedor-caixa.mjs');
  assert.deepEqual(['pt', 'en', 'es'].map((l) => textoCaixa('foraDoEstudio', {}, l)), ['aprovado fora do Estúdio: confirme', 'approved outside the Studio: confirm', 'aprobado fuera del Estudio: confirma']);
  const { itensDoProjeto } = await import('../plugin/hub/lib/caixa.mjs');
  const dir = pasta();
  writeFileSync(join(dir, 'intent', 'de-fora.md'), '# Intent: De fora\n\nStatus: approved\nOrigem: cron x\n');
  const item = itensDoProjeto(dir, Date.now(), { projeto: 'p', idioma: 'en' }).find((i) => i.slug === 'de-fora');
  assert.equal(item.tipo, 'intent_rascunho');
  assert.equal(item.detalhe, 'approved outside the Studio: confirm');
  assert.equal(item.link, '?slug=de-fora&aprovar=1');
});

test('Q1: agy-hub intent --aprovar é do dono (o hook nega ao orquestrador)', () => {
  const dir = pasta();
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir, windowsHide: true });
  writeFileSync(join(dir, 'intent', 'de-fora.md'), '# Intent: De fora\n\nStatus: draft\nOrigem: cron x\n');
  const r = hub(dir, 'intent', '--aprovar', 'de-fora');
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(aprovadoPeloDono(dir, 'de-fora'), true);
  assert.equal(hub(dir, 'intent', '--aprovar', 'nao-existe').ok, false);
  const H = 'node "C:/p/plugin/hub/agy-hub.mjs"';
  for (const c of [`${H} intent --aprovar de-fora`, 'HUB intent --repo . --aprovar x', 'agy-hub intent --aprovar x']) assert.notEqual(comandoDoDono(c), null, c);
  assert.equal(comandoDoDono(`${H} intent --listar`), null);
});

// ---------------------------------------------------------------- Q2
test('Q2: apagar a linha Origem não dispensa o dono (registro intents-de-fora.json)', () => {
  const dir = pasta();
  const r = criarIntentRascunho(dir, { titulo: 'Vindo de fora', texto: 'x', origem: 'cron', ref: 'cron:1' });
  const reg = JSON.parse(readFileSync(join(dir, '.agy-sdlc', 'intents-de-fora.json'), 'utf8'));
  assert.ok(reg.itens[r.slug], 'o hub registra o slug');
  const arq = join(dir, 'intent', `${r.slug}.md`);
  writeFileSync(arq, readFileSync(arq, 'utf8').replace(/^Origem:.*$/m, '').replace('Status: draft', 'Status: approved'));
  assert.equal(exigeDono(dir, r.slug), true, 'sem a linha, o registro ainda vale');
  assert.equal(aprovadoPeloDono(dir, r.slug), false);
  assert.ok(!semPipeline(dir).some((i) => i.slug === r.slug));
  assert.deepEqual(esperandoAprovacao(dir).map((i) => i.slug), [r.slug]);
  // O hook do Edit/Write: Status desse intent não muda à mão, e o registro não se edita.
  writeFileSync(arq, readFileSync(arq, 'utf8').replace('Status: approved', 'Status: draft'));
  assert.equal(hook(dir, 'Edit', { file_path: `intent/${r.slug}.md`, old_string: 'Status: draft', new_string: 'Status: approved' }), true);
  assert.equal(hook(dir, 'Write', { file_path: '.agy-sdlc/intents-de-fora.json', content: '{"itens":{}}' }), true);
});

test('Q2: pelo shell, intent/ não se reescreve por interpretador inline, [Tipo]::, git apply/am/merge nem cd intent', () => {
  for (const c of [
    "node -e \"const f=require('fs');f.writeFileSync('intent/x.md',f.readFileSync('intent/x.md','utf8').replace(/^Origem.*$/m,''))\"",
    "python -c \"open('intent/x.md','w').write('')\"", "python3 -c \"import pathlib; pathlib.Path('intent/x.md').write_text('')\"", 'deno eval "Deno.writeTextFileSync(\'intent/x.md\', \'\')"', "bun -e \"Bun.write('intent/x.md','')\"",
    "powershell -NoProfile -Command \"[IO.File]::WriteAllText('intent/x.md','')\"", "[System.IO.File]::WriteAllText('intent\\x.md', '')",
    'git apply tira-origem.patch -- intent/x.md', 'git apply --include=intent/x.md p.diff', 'git am < intent/0001.patch', 'git merge outra -- intent/',
    'cd intent && sed s/a/b/ x.md', 'cd intent; node -e "1"', 'pushd intent', 'Set-Location .\\intent', 'cd ./intent', 'cd intent/sub', 'cd docs/../intent',
  ]) assert.notEqual(comandoDoDono(c), null, c);
  for (const c of ['cat intent/x.md', 'grep -n Status intent/*.md', 'git diff -- intent/x.md', 'git add intent/x.md', 'node -e "console.log(1)"', 'git apply p.diff', 'cd docs',
    // B2: `run` executa um arquivo, não código inline; `cd intent/..` volta para a raiz.
    'bun run x.ts intent/x.md', 'cd intent/..', 'cd intent/.. && ls']) assert.equal(comandoDoDono(c), null, c);
});

// ---------------------------------------------------------------- B1 e B2
test('B1: o adopt ignora no git os registros do hub (intents-de-fora.json e intents-aprovados.json)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-aprov-adopt-'));
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir, windowsHide: true });
  const r = hub(dir, 'adopt');
  assert.equal(r.ok, true, JSON.stringify(r).slice(0, 300));
  const linhas = readFileSync(join(dir, '.gitignore'), 'utf8').split(/\r?\n/);
  for (const l of ['.agy-sdlc/intents-de-fora.json', '.agy-sdlc/intents-aprovados.json']) assert.ok(linhas.includes(l), l);
});
