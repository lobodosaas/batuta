// Teto de rodadas de revisão e rodadas em série são do dono: o orquestrador não contorna pelo retomar.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { retomarDemanda } from '../plugin/hub/lib/retomar.mjs';
import { pendencias } from '../plugin/hub/lib/ausente.mjs';
import { comandoDoDono } from '../plugin/hooks/dono.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));

function repoTeto(extra = {}) {
  const repo = mkdtempSync(join(tmpdir(), 'agy-teto-'));
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  mkdirSync(join(repo, 'specs', 's'), { recursive: true });
  writeFileSync(join(repo, 'specs', 's', 'pipeline.json'), JSON.stringify({ slug: 's', adw: 'hotfix', estado: 'bloqueado', estagio: 'review', tentativa_build: 2, estagios: ['build', 'review', 'aprovar'], historico: [], branch: 'feat/s', base: 'dev', motivo: 'teto de rodadas de revisão (3): 1 item(ns) aberto(s)', revisao_teto: { rodada: 3, max: 3, abertos: 1 }, ...extra }));
  return repo;
}

test('A1: retomar recusa o teto de rodadas sem o dono; com dono libera uma rodada', () => {
  const repo = repoTeto();
  assert.throws(() => retomarDemanda(repo, 's', { motivo: 'orquestrador' }), (e) => e.codigo === 'teto' && /do dono/.test(e.message));
  const p0 = JSON.parse(readFileSync(join(repo, 'specs', 's', 'pipeline.json'), 'utf8'));
  assert.equal(p0.estado, 'bloqueado', 'nada mudou');
  const r = retomarDemanda(repo, 's', { motivo: 'dono', dono: true });
  assert.equal(r.estagio, 'build');
  const p = JSON.parse(readFileSync(join(repo, 'specs', 's', 'pipeline.json'), 'utf8'));
  assert.equal(p.rodadas_extra, 1); assert.equal(p.revisao_teto, undefined);
});

test('A1: o hook nega ao orquestrador `retomar <slug> --dono`; sem --dono, retomar comum passa', () => {
  for (const c of ['node agy-hub.mjs retomar s --dono', 'HUB retomar s --motivo x --dono', 'node "/p/agy-hub.mjs" retomar s --dono=1']) assert.notEqual(comandoDoDono(c), null, c);
  assert.equal(comandoDoDono('node agy-hub.mjs retomar s --motivo "ajustei a SPEC"'), null);
});

test('A1: rota da caixa retoma o teto como dono', () => {
  const src = readFileSync(join(AQUI, '..', 'plugin', 'estudio', 'rotas', 'caixa.mjs'), 'utf8');
  assert.match(src, /retomarDemanda\(repo, b\.slug, \{ motivo: 'dono pela caixa de entrada', dono: true \}\)/);
});

test('A1: no modo ausente e na autonomia, o teto vira item do dono (parar), fora da contagem de pendências', () => {
  const repo = repoTeto();
  assert.deepEqual(pendencias(repo, { desde: new Date().toISOString() }), [], 'não conta como pendência');
  const l = pendencias(repo, { desde: new Date().toISOString() }, { comDono: true });
  assert.equal(l.length, 1);
  assert.equal(l[0].doDono, true);
  assert.match(l[0].instrucao, /é do dono/);
  assert.match(l[0].instrucao, /ausente --parar/);
  assert.match(pendencias(repo, null, { plano: true, comDono: true })[0].instrucao, /autonomia --parar/);
});

test('A2: a lista de escala do modo ausente inclui teto de rodadas e rodadas em série com ausente --parar', () => {
  const orq = readFileSync(join(AQUI, '..', 'plugin', 'agents', 'orquestrador.md'), 'utf8');
  const ausente = orq.slice(orq.indexOf('## Modo ausente'), orq.indexOf('## Disciplina'));
  assert.match(ausente, /teto de rodadas[^\n]*rodadas em série[^\n]*precisa_do_dono[^\n]*`HUB ausente --parar/);
});

// ---------------------------------------------------------------- R1 e B8: arquivos do hub e libs do hub
import { execFileSync } from 'node:child_process';
const HOOKS = join(AQUI, '..', 'plugin', 'hooks');
const guard = (cwd, tool_name, file_path) => /"permissionDecision":"deny"/.test(execFileSync(process.execPath, [join(HOOKS, 'guard-orquestrador.mjs')], { windowsHide: true, input: JSON.stringify({ cwd, tool_name, tool_input: { file_path, content: '{}', old_string: 'a', new_string: 'b' } }), encoding: 'utf8', env: { ...process.env, AGY_SDLC_DENTRO_ESTUDIO: '1' } }));

test('R1: Edit/Write em revisao.json, rubrica-revisao.md e pipeline.json são negados ao orquestrador', () => {
  const repo = repoTeto();
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), '{}');
  for (const f of ['specs/s/revisao.json', 'specs/s/rubrica-revisao.md', 'specs/s/pipeline.json']) {
    for (const tool of ['Edit', 'Write']) assert.equal(guard(repo, tool, f), true, `${tool} ${f}`);
  }
  assert.equal(guard(repo, 'Write', 'specs/s/aprovacao.md'), false, 'a rubrica do orquestrador continua dele');
});

test('R1: pelo shell, revisao.json, rubrica-revisao.md e pipeline.json só se leem', () => {
  for (const c of [
    'rm specs/s/revisao.json', 'rm -f specs/s/rubrica-revisao.md', 'echo {} > specs/s/revisao.json', 'Remove-Item specs\\s\\revisao.json',
    'mv specs/s/revisao.json /tmp/x', 'cp /tmp/x specs/s/revisao.json', 'del specs\\s\\pipeline.json', "node -e \"require('fs').unlinkSync('specs/s/revisao.json')\"",
  ]) assert.notEqual(comandoDoDono(c), null, c);
  for (const c of ['cat specs/s/revisao.json', 'jq .checklist specs/s/revisao.json', 'type specs\\s\\rubrica-revisao.md', 'git diff -- specs/s/pipeline.json', 'node agy-hub.mjs status s']) assert.equal(comandoDoDono(c), null, c);
});

test('B8: node -e/--eval/-p que cita as libs do hub é negado', () => {
  for (const c of [
    "node -e \"import('./plugin/hub/lib/retomar.mjs').then(m=>m.retomarDemanda('.', 's', {dono:true}))\"",
    'node --eval "require(\'/x/hub/lib/pipeline.mjs\')"',
    'node -p "require(\'./agy-hub.mjs\')"',
    "node --input-type=module -e \"import {retomarDemanda} from 'file:///c:/p/retomar.mjs'\"",
    "node -e \"import('./plugin/hub/'+'lib/retomar.mjs')\"",
  ]) assert.notEqual(comandoDoDono(c), null, c);
  assert.equal(comandoDoDono('node -e "console.log(1+1)"'), null);
  assert.equal(comandoDoDono('node plugin/hub/agy-hub.mjs status s'), null);
});

test('resíduo: glob, diretório e git clean sobre specs/<slug> são negados; escrita comum na pasta da demanda passa', () => {
  for (const c of [
    'rm specs/s/*.json', 'rm -rf specs/s', 'rm -rf specs/s/', 'rm -r ./specs/s', 'git clean -fdx specs/s', 'git clean -fdX', 'git clean -fd -- specs',
    'Remove-Item -Recurse specs/s', 'Remove-Item -Recurse -Force specs\\s', 'ri specs\\s\\* -Recurse', 'rmdir /s /q specs\\s', 'mv specs/s /tmp/x', 'del specs\\s\\*.json',
  ]) assert.notEqual(comandoDoDono(c), null, c);
  for (const c of ['git add specs/x/SPEC.md', 'echo ok > specs/x/orientacao.md', 'cat specs/x/SPEC.md', 'ls specs/x', 'ls specs', 'git status specs', 'rm specs/x/rascunho.md']) assert.equal(comandoDoDono(c), null, c);
});
