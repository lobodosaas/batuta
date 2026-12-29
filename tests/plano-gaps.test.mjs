// F5b, correções da revisão independente: G1 (plano.html contornável), G2 (token e HTML do agente na rota), G3 (A de tela nos
// modelos), G4 (revisão da fase arquivada), G5 (fecharFase limpa), G8 (motivo da fase que não fecha).
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decidir } from '../plugin/hub/lib/policy.mjs';
import { explicarNegacao } from '../plugin/hub/lib/aviso-negacao.mjs';
import { hashDoPlano, lerPlano, marcar, planoAlteradoForaDoHub, registrarHashDoPlano } from '../plugin/hub/lib/plano.mjs';
import { ADW, transicionar, TEAM_PADRAO } from '../plugin/hub/lib/pipeline.mjs';
import { fecharFase } from '../plugin/hub/lib/fases.mjs';
import { planoParaExibir } from '../plugin/estudio/rotas/plano.mjs';
import { projetoHub } from './projeto-hub.mjs';

const AQUI = import.meta.dirname;
const ler = (...p) => readFileSync(join(AQUI, '..', ...p), 'utf8');

// ------------------------------------------------------------------ G1: política

const raiz = mkdtempSync(join(tmpdir(), 'agy-g1-'));
const OPCOES = [{ kind: 'allow_once', optionId: 'a' }, { kind: 'reject_once', optionId: 'r' }];
const ctx = (papel) => ({ papel, cwd: raiz, leitura: [raiz], escrita: [raiz], mcp: [], rede: [] });
const shell = (cmd, papel = 'dev') => decidir({ toolCall: { name: 'run_command', kind: 'execute', rawInput: { CommandLine: cmd } }, options: OPCOES }, ctx(papel));
const arquivo = (path, papel = 'dev', kind = 'edit', name = 'write_file') => decidir({ toolCall: { name, kind, locations: [{ path }], rawInput: { Path: path } }, options: OPCOES }, ctx(papel));
const PLANO = join(raiz, 'docs', 'planos', 'x', 'plano.html');

test('G1: shell que escreve, move ou apaga o plano.html é negado em qualquer variação', () => {
  const ruins = [
    'cd docs/planos/x && echo x > plano.html',
    'cd docs/planos/x; echo x>plano.html',
    'node -e "require(\'fs\').writeFileSync(\'docs/planos/x/plano.html\',\'x\')"',
    'python -c "open(\'docs/planos/x/plano.html\',\'w\').write(\'x\')"',
    'python3 -c "import pathlib; pathlib.Path(\'docs/planos/x/plano.html\').write_text(\'x\')"',
    'perl -pi -e "s/a/b/" docs/planos/x/plano.html',
    'dd if=/dev/zero of=docs/planos/x/plano.html',
    'truncate -s0 docs/planos/x/plano.html',
    'install -m 644 outro.html docs/planos/x/plano.html',
    'git apply docs/planos/x/mudanca.patch',
    'echo x > plano.*', 'cp a.html plano.htm?', 'sed -i s/a/b/ plano.h*',
    'mv docs/planos/x docs/planos/z', 'cp -r docs/planos/x docs/planos/z',
    'cd docs && cd planos && touch x/plano.html', 'cd docs && cd planos; echo x > x/plano.html', 'echo x > docs/planos/x/PLANO.HTML', 'echo x > docs/planos/x/PLANO~1.HTM',
    'cat docs/planos/x/plano.html > docs/planos/x/plano.html',
    'find . -name plano.html -exec sh -c "echo x > {}" ;',
    'Set-Content -Path docs\\planos\\x\\plano.html -Value x', 'ri docs\\planos\\x\\plano.html',
  ];
  for (const papel of ['dev', 'reviewer', 'tester', 'document']) {
    for (const c of ruins) assert.equal(shell(c, papel).decisao, 'negar', `${papel}: ${c}`);
  }
  for (const c of ruins.slice(0, 6)) assert.equal(shell(c).regra, 'plano-protegido', c);
});

test('G1: leitura simples do plano e comandos que só citam arquivos parecidos seguem liberados', () => {
  for (const c of ['cat docs/planos/x/plano.html', 'grep -n A1 docs/planos/x/plano.html', 'ls docs/planos', 'git diff docs/planos/x/plano.html', 'node --test tests/plano.test.mjs', 'npm test -- plano-marcas', 'cat src/plano.mjs']) {
    assert.equal(shell(c).decisao, 'permitir', c);
  }
});

test('G1: ferramenta de arquivo, caminho normalizado: .., caixa, espaço, ponto, ::$DATA e nome curto', () => {
  const ruins = [
    PLANO, PLANO.toUpperCase(), `${PLANO} `, `${PLANO}.`, `${PLANO}::$DATA`, `${PLANO}  . `,
    join(raiz, 'docs', 'planos', 'y', '..', 'x', 'plano.html'), join(raiz, 'docs', 'planos', 'x', '.', 'plano.html'),
    join(raiz, 'docs', 'planos', 'x', 'PLANO~1.HTM'), join(raiz, 'docs', 'planos', 'x', 'plano.htm'),
    PLANO.split('\\').join('/'),
  ];
  for (const papel of ['dev', 'reviewer', 'tester', 'document']) {
    for (const p of ruins) assert.equal(arquivo(p, papel).decisao, 'negar', `${papel}: ${p}`);
  }
  assert.equal(arquivo(PLANO).regra, 'plano-protegido');
  assert.equal(arquivo(join(raiz, 'docs', 'planos', 'x'), 'dev', 'move', 'move_file').decisao, 'negar', 'mover a pasta do plano');
  assert.equal(arquivo(join(raiz, 'docs', 'planos'), 'dev', 'delete', 'delete_file').decisao, 'negar', 'apagar docs/planos');
  // E5/T1: docs/planos/** é nunca: do dev; outro arquivo da pasta segue para o papel cujo limite permite (e a regra não é plano-protegido).
  assert.notEqual(arquivo(join(raiz, 'docs', 'planos', 'x', 'notas.md')).regra, 'plano-protegido', 'outro arquivo da pasta não é plano-protegido');
  assert.equal(arquivo(PLANO, 'dev', 'read', 'read_file').decisao, 'permitir', 'ler segue');
  const tester = decidir({ toolCall: { name: 'bash', kind: 'other', title: 'echo x > docs/planos/x/plano.html' }, options: OPCOES }, ctx('tester'));
  assert.equal(tester.decisao, 'negar', 'shell do tester pedido fora de execute');
});

// ------------------------------------------------------------------ G1: hash do plano

const PLANO_UM = (st = '[]', ev = '') => `<!doctype html><html><body data-slug="g1" data-intent="intent/g1.md"><h1>g1</h1><section id="objetivo">o</section>
<div class="phase" data-fase="1" data-status="approved"><ul>
<li data-id="T1" data-tipo="tarefa" data-dono="dev-1" data-arquivos="a.txt"><code class="status">${st}</code> t <span class="evid" data-run="">${ev}</span></li>
<li data-id="A1" data-tipo="aceite"><code class="status">${st}</code> a <span class="evid" data-run="">${ev}</span></li>
</ul></div></body></html>
`;
function repoG1(html = PLANO_UM()) {
  const repo = mkdtempSync(join(tmpdir(), 'agy-g1b-'));
  mkdirSync(join(repo, 'docs', 'planos', 'g1'), { recursive: true });
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), '{}');
  writeFileSync(join(repo, 'docs', 'planos', 'g1', 'plano.html'), html);
  return repo;
}
const arqPlano = (repo) => join(repo, 'docs', 'planos', 'g1', 'plano.html');

test('G1: o hub guarda o hash a cada marca; plano mexido por fora é recusado por marcar', () => {
  const repo = repoG1();
  assert.equal(planoAlteradoForaDoHub(repo, 'g1'), false, 'sem hash guardado não há o que comparar');
  registrarHashDoPlano(repo, 'g1');
  assert.equal(marcar(repo, 'g1', 'T1', { status: '[wip]', evidencia: 'x', por: 'hub' }).ok, true);
  assert.equal(planoAlteradoForaDoHub(repo, 'g1'), false, 'a marca do hub atualiza o hash');
  writeFileSync(arqPlano(repo), readFileSync(arqPlano(repo), 'utf8').replace('<code class="status">[]</code> a', '<code class="status">[x]</code> a'));
  assert.equal(planoAlteradoForaDoHub(repo, 'g1'), true);
  const r = marcar(repo, 'g1', 'T1', { status: '[x]', evidencia: 'y', por: 'hub' });
  assert.equal(r.ok, false);
  assert.match(r.erro, /plano\.html ou hash alterado fora do hub/);
  registrarHashDoPlano(repo, 'g1'); // o dono aceita (plano gerar)
  assert.equal(marcar(repo, 'g1', 'T1', { status: '[x]', evidencia: 'y', por: 'hub' }).ok, true);
});

test('G1: approve recusa plano com [x] posto à mão (sem marca) e com qualquer mudança depois do hub', { timeout: 300000 }, () => {
  const t = projetoHub({ iniciar: false, time: { verify: { cmd: 'node -e "process.exit(0)"', timeout_s: 60 } } });
  const html = PLANO_UM();
  mkdirSync(join(t.repo, 'docs', 'planos', 'todo'), { recursive: true });
  const arq = join(t.repo, 'docs', 'planos', 'todo', 'plano.html');
  const base = html.replace('data-slug="g1"', 'data-slug="todo"');
  writeFileSync(arq, base);
  writeFileSync(join(t.repo, 'specs', 'todo', 'SPEC.md'), `<!-- gerado de docs/planos/todo/plano.html em ${hashDoPlano(base)}; não edite -->\n# SPEC\n`);
  assert.equal(t.hub('init', 'todo', '--adw', 'hotfix').ok, true);
  assert.ok(existsSync(join(t.repo, '.agy-sdlc', 'plano-hash.json')), 'o init guarda o ponto de partida');
  // Um agente com shell marca as próprias caixas [x] com evidência inventada.
  const falso = base.replaceAll('<code class="status">[]</code>', '<code class="status">[x]</code>').replaceAll('<span class="evid" data-run=""></span>', '<span class="evid" data-run="">feito · eu mesmo</span>');
  writeFileSync(arq, falso);
  writeFileSync(join(t.repo, 'specs', 'todo', 'SPEC.md'), `<!-- gerado de docs/planos/todo/plano.html em ${hashDoPlano(falso)}; não edite -->\n# SPEC\n`);
  const p = t.p(); p.estagio = 'aprovar'; p.estado = 'aguardando_aprovacao'; t.gravarP(p);
  assert.deepEqual(lerPlano(falso).fases[0].itens.map((i) => i.status), ['[x]', '[x]'], 'as caixas estão todas [x] com evidência');
  const r = t.hub('approve', 'todo');
  assert.equal(r.ok, false, JSON.stringify(r));
  assert.match(r.erro, /plano\.html ou hash alterado fora do hub/);
  assert.equal(t.p().estagio, 'aprovar');
});

// ------------------------------------------------------------------ G2: rota

test('G2: o plano sai sem meta, base, script, link, iframe e afins; o texto fica', () => {
  const sujo = '<!doctype html><html><head><meta name="referrer" content="unsafe-url"><meta http-equiv="refresh" content="0;url=https://evil.example/"><base href="https://evil.example/"><link rel="stylesheet" href="https://evil.example/x.css"><style>b{}</style></head><body onload="x()"><script>fetch(1)</script><SCRIPT src=x></SCRIPT><iframe src="https://evil.example"></iframe><embed src=x><object data=x></object><h1>Plano</h1><a href="https://evil.example" referrerpolicy="unsafe-url">sai</a></body></html>';
  const limpo = planoParaExibir(sujo);
  for (const re of [/<meta/i, /<base/i, /<script/i, /<link/i, /<iframe/i, /<embed/i, /<object/i, /http-equiv/i]) assert.doesNotMatch(limpo, re, String(re));
  assert.match(limpo, /<h1>Plano<\/h1>/); assert.match(limpo, /<style>b\{\}<\/style>/);
});

test('G2: o cliente busca o plano com o token no header e o mostra em iframe sandbox="" (nunca token na URL)', () => {
  const js = ler('plugin', 'estudio', 'public', 'estudio.js');
  assert.match(js, /fetch\(`api\/plano\/\$\{encodeURIComponent\(slug\)\}`, \{ headers: \{ 'x-estudio-token': token \} \}\)/);
  assert.match(js, /setAttribute\('sandbox', ''\)/);
  assert.match(js, /quadro\.srcdoc = html/);
  assert.doesNotMatch(js, /api\/plano\/[^`]*\?t=/, 'sem token na URL do plano');
  assert.doesNotMatch(js, /window\.open\(`api\/plano/);
});

// ------------------------------------------------------------------ G3: A de tela nos modelos

test('G3: o modelo faseado tem A de tela (data-por="e2e") e os textos do planf3 ensinam o atributo', () => {
  const faseado = lerPlano(ler('plugin', 'skills', 'planf3', 'modelos', 'faseado.html'));
  const tela = faseado.fases.flatMap((f) => f.itens).filter((i) => i.tipo === 'aceite' && i.por === 'e2e');
  assert.deepEqual(tela.map((i) => i.id), ['A3']);
  assert.equal(faseado.erros.filter((e) => /repetido/.test(e)).length, 0);
  assert.match(ler('plugin', 'skills', 'planf3', 'modelos', 'curto.html'), /data-por="e2e"/);
  assert.equal(lerPlano(ler('plugin', 'skills', 'planf3', 'modelos', 'curto.html')).fases.flatMap((f) => f.itens).length, 3, 'o comentário do modelo curto não vira item');
  assert.match(ler('plugin', 'skills', 'planf3', 'SKILL.md'), /data-por="e2e"/);
});

// ------------------------------------------------------------------ G4, G5, G8: fases

const novoP = (extra = {}) => ({ slug: 'todo', adw: 'feature', estado: 'rodando', estagio: 'aprovar', tentativa_build: 2, tentativas_ambiente: 0, estagios: ADW.feature, historico: [], branch: 'feat/todo', base: 'main', fase: 1, fases_fechadas: [], ...extra });
const DUAS = (f1) => `<!doctype html><html><body data-slug="todo" data-intent="intent/todo.md"><h1>t</h1>
<div class="phase" data-fase="1" data-status="approved"><ul><li data-id="T1" data-tipo="tarefa" data-dono="dev-1" data-arquivos="a"><code class="status">${f1}</code> t <span class="evid" data-run="">${f1 === '[x]' ? 'abc · ok' : ''}</span></li><li data-id="A1" data-tipo="aceite"><code class="status">${f1}</code> a <span class="evid" data-run="">${f1 === '[x]' ? 'a.js:1 · r' : ''}</span></li></ul></div>
<div class="phase" data-fase="2" data-status="approved"><ul><li data-id="T2" data-tipo="tarefa" data-dono="dev-2" data-arquivos="b"><code class="status">[]</code> t <span class="evid" data-run=""></span></li></ul></div></body></html>`;
function repoFases(f1) {
  const repo = mkdtempSync(join(tmpdir(), 'agy-g4-'));
  mkdirSync(join(repo, 'docs', 'planos', 'todo'), { recursive: true });
  mkdirSync(join(repo, 'specs', 'todo'), { recursive: true });
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), '{}');
  writeFileSync(join(repo, 'docs', 'planos', 'todo', 'plano.html'), DUAS(f1));
  return repo;
}
const aprovar = (repo, p) => transicionar(repo, p, { ...TEAM_PADRAO }, { resultado: 'pass', motivo: 'ok', inicio: new Date().toISOString() });

test('G4: ao abrir a fase seguinte a revisão e a rubrica da anterior ficam arquivadas, e a nova começa limpa', () => {
  const repo = repoFases('[x]');
  writeFileSync(join(repo, 'specs', 'todo', 'revisao.json'), JSON.stringify({ rodada: 2, checklist: [{ id: 'K1', estado: 'feito' }] }));
  writeFileSync(join(repo, 'specs', 'todo', 'rubrica-revisao.md'), '# rubrica da fase 1\n');
  const p = aprovar(repo, novoP());
  assert.equal(p.fase, 2);
  assert.equal(JSON.parse(readFileSync(join(repo, 'specs', 'todo', 'revisao-fase-1.json'), 'utf8')).rodada, 2);
  assert.equal(readFileSync(join(repo, 'specs', 'todo', 'rubrica-revisao-fase-1.md'), 'utf8'), '# rubrica da fase 1\n');
  assert.equal(JSON.parse(readFileSync(join(repo, 'specs', 'todo', 'revisao.json'), 'utf8')).rodada, 0, 'a fase 2 começa na rodada 0');
});

test('G5: fecharFase limpa o commit aprovado, o revisado, o da entrega e o verify_ok da fase que fechou', () => {
  const p = novoP({ commit_aprovado: 'a1', commit_revisado: 'b2', commit_entrega: 'c3', verify_ok: { commit: 'a1' }, fase: 1 });
  fecharFase(p, 1);
  for (const k of ['commit_aprovado', 'commit_revisado', 'commit_entrega', 'verify_ok']) assert.equal(p[k], undefined, k);
});

test('G8: fase que não fecha bloqueia dizendo quais caixas estão abertas e o que fazer', () => {
  const repo = repoFases('[]');
  const p = aprovar(repo, novoP());
  assert.equal(p.estado, 'bloqueado');
  assert.match(p.motivo, /fase 1 não fecha: caixas abertas no plano \(T1, A1\)/);
  assert.match(p.motivo, /rode o estágio que falta/);
  assert.match(p.motivo, /HUB approve/);
  const mexido = repoFases('[x]');
  registrarHashDoPlano(mexido, 'todo');
  writeFileSync(join(mexido, 'docs', 'planos', 'todo', 'plano.html'), `${DUAS('[x]')}\n<!-- mexido -->`);
  const q = aprovar(mexido, novoP());
  assert.equal(q.estado, 'bloqueado'); assert.match(q.motivo, /alterado fora do hub/); assert.equal(q.fase, 1);
});

// ------------------------------------------------------------------ G1a, G1b, G1c (re-revisão)

test('G1a: shell que cita .agy-sdlc, plano-hash ou ids-plano é negado; leitura simples e o caminho dos worktrees seguem', () => {
  const ruins = [
    "echo '{}' > ../../../plano-hash.json",
    'node -e "require(\'fs\').writeFileSync(\'.agy-sdlc/plano-hash.json\',\'{}\')"',
    'node -e "require(\'fs\').writeFileSync(\'../../../.agy-sdlc/ids-plano/x.json\',\'[]\')"',
    'rm -rf .agy-sdlc/ids-plano', 'cd ../../.. && echo x > ids-plano/a.json', 'python -c "open(\'.agy-sdlc/team.json\',\'w\')"',
  ];
  for (const papel of ['dev', 'reviewer', 'tester', 'document']) for (const c of ruins) assert.equal(shell(c, papel).decisao, 'negar', `${papel}: ${c}`);
  assert.equal(shell('cat .agy-sdlc/plano-hash.json').decisao, 'permitir', 'leitura simples de um comando só');
  assert.equal(shell('node .agy-sdlc/wt/s/dev-1/script.mjs').decisao, 'permitir', 'o worktree mora em .agy-sdlc/wt');
});

test('G1c: git apply e git am são negados ao shell', () => {
  for (const c of ['git apply mudanca.patch', 'git -C . apply --index m.patch', 'git am < m.mbox']) assert.equal(shell(c).decisao, 'negar', c);
});

test('G1b: hash em dois lugares; approve recusa hash reescrito, hash apagado e plano adulterado com o hash recalculado só no arquivo', { timeout: 300000 }, async () => {
  const { createHash } = await import('node:crypto');
  const { rmSync } = await import('node:fs');
  const t = projetoHub({ iniciar: false, time: { verify: { cmd: 'node -e "process.exit(0)"', timeout_s: 60 } } });
  const original = PLANO_UM().replace('data-slug="g1"', 'data-slug="todo"').replaceAll('<code class="status">[]</code>', '<code class="status">[x]</code>').replaceAll('<span class="evid" data-run=""></span>', '<span class="evid" data-run="">ok · evidência</span>');
  mkdirSync(join(t.repo, 'docs', 'planos', 'todo'), { recursive: true });
  const arq = join(t.repo, 'docs', 'planos', 'todo', 'plano.html');
  const arqHash = join(t.repo, '.agy-sdlc', 'plano-hash.json');
  const spec = (html) => writeFileSync(join(t.repo, 'specs', 'todo', 'SPEC.md'), `<!-- gerado de docs/planos/todo/plano.html em ${hashDoPlano(html)}; não edite -->\n# SPEC\n`);
  writeFileSync(arq, original); spec(original);
  assert.equal(t.hub('init', 'todo', '--adw', 'hotfix').ok, true);
  const hash = createHash('sha256').update(readFileSync(arq)).digest('hex');
  assert.equal(t.p().plano_hash, hash, 'o init grava o hash no pipeline.json');
  assert.equal(JSON.parse(readFileSync(arqHash, 'utf8')).todo, hash, 'e no arquivo de hash');
  const p = t.p(); p.estagio = 'aprovar'; p.estado = 'aguardando_aprovacao'; t.gravarP(p);
  const recusa = (motivo) => { const r = t.hub('approve', 'todo'); assert.equal(r.ok, false, `${motivo}: ${JSON.stringify(r)}`); assert.match(r.erro, /plano\.html ou hash alterado fora do hub/, motivo); assert.equal(t.p().estagio, 'aprovar', motivo); };

  writeFileSync(arqHash, '{}'); recusa('hash reescrito como {}');
  rmSync(arqHash); recusa('arquivo de hash apagado');
  writeFileSync(arqHash, JSON.stringify({ todo: hash })); // restaura
  // G1c: o plano muda por um caminho que a política não pega (glob, variável): o approve recusa do mesmo jeito.
  const adulterado = original.replace('a <span', 'a (alterado) <span');
  writeFileSync(arq, adulterado); spec(adulterado); recusa('plano mudado por fora (hash do arquivo antigo)');
  writeFileSync(arqHash, JSON.stringify({ todo: createHash('sha256').update(readFileSync(arq)).digest('hex') }));
  recusa('plano adulterado com o hash recalculado só no arquivo, sem mexer no pipeline.json');
  // O dono aceita pelo hub: plano gerar atualiza os dois lugares e o approve passa.
  assert.equal(t.hub('plano', 'gerar', 'todo').ok, true);
  assert.equal(t.p().plano_hash, createHash('sha256').update(readFileSync(arq)).digest('hex'));
  const ok = t.hub('approve', 'todo');
  assert.equal(ok.ok, true, JSON.stringify(ok));
});

// ------------------------------------------------------------------ G1d, G1e, G1f (última rodada)

test('G1d: a exceção de .agy-sdlc/wt/ não vale com .. depois dela', () => {
  for (const c of ['echo {} > .agy-sdlc/wt/../eventos.jsonl', 'echo x > .agy-sdlc/wt/x/../../team.json', 'echo x > .AGY-SDLC/WT/../team.json', 'node .agy-sdlc/wt/s/dev-1/a.mjs ../../../team.json']) {
    for (const papel of ['dev', 'reviewer', 'tester', 'document']) assert.equal(shell(c, papel).decisao, 'negar', `${papel}: ${c}`);
  }
  assert.equal(shell('node .agy-sdlc/wt/s/dev-1/a.mjs').decisao, 'permitir');
});

test('G1e: nenhum papel roda o hub pelo shell; só o health do tester (saude) passa', () => {
  const ruins = ['agy-hub plano gerar x', 'node plugin/hub/agy-hub.mjs approve x', 'node "C:/p/plugin/hub/agy-hub.mjs" reject x --gaps g.json', 'HUB=agy-hub.mjs; node $HUB init x', 'node agy-hub.mjs saude x && node agy-hub.mjs approve x'];
  for (const papel of ['dev', 'reviewer', 'tester', 'document']) for (const c of ruins) assert.equal(shell(c, papel).decisao, 'negar', `${papel}: ${c}`);
  assert.equal(shell('node "C:/p/plugin/hub/agy-hub.mjs" saude todo', 'tester').decisao, 'permitir', 'health do app, como no prompt do tester');
  assert.equal(shell('node agy-hub.mjs saude todo --repo C:/proj', 'tester').decisao, 'permitir');
  assert.equal(shell('node "/home/x/Área de trabalho/hub/agy-hub.mjs" saude todo --repo "/home/x/Área de trabalho/app"', 'tester').decisao, 'permitir', 'caminho com espaço');
  assert.equal(shell('node "/home/x/Área de trabalho/hub/agy-hub.mjs" approve todo --repo "/home/x/Área de trabalho/app"', 'tester').decisao, 'negar');
});

test('G1f: pipeline.json, revisao, rubrica, aprovacao e sessoes não se escrevem pelo shell; leitura simples segue', () => {
  const ruins = ['echo x > specs/todo/pipeline.json', 'node -e "require(\'fs\').writeFileSync(\'specs/todo/sessoes.json\',\'{}\')"', 'rm specs/todo/revisao.json', 'sed -i s/a/b/ specs/todo/rubrica-revisao.md', 'echo ok > aprovacao.md', 'mv revisao-fase-1.json x.json'];
  for (const papel of ['dev', 'reviewer', 'tester', 'document']) for (const c of ruins) assert.equal(shell(c, papel).decisao, 'negar', `${papel}: ${c}`);
  assert.equal(shell('cat specs/todo/pipeline.json').decisao, 'permitir');
  assert.equal(shell('grep fase specs/todo/revisao.json').decisao, 'permitir');
  assert.equal(shell('cat specs/todo/SPEC.md').decisao, 'permitir');
  assert.equal(shell('node --test tests/pipeline.test.mjs').decisao, 'permitir', 'nome parecido não é o arquivo');
});

// Visto em uso: o tester juntou o health que o pedido manda rodar com um `ls`, foi barrado, leu que o shell só servia para leitura e desistiu da suíte.
test('health do tester junto de outros comandos passa; o resto do hub e o plano seguem barrados', () => {
  const s = 'node "/a b/plugin/hub/agy-hub.mjs" saude todo --repo "/a b/proj"';
  for (const c of [`${s}; echo "---"; ls "/w/tests/aceite" 2>&1`, `${s} 2>&1; echo ---; mkdir -p "/w/tmp" && echo tmp-ok`, `sleep 20; ${s}; ls`, `${s} && cat SPEC.md`, `${s} 2>&1`]) assert.notEqual(shell(c, 'tester').regra, 'plano-protegido', c);
  for (const c of [`${s}; node "/a b/plugin/hub/agy-hub.mjs" approve todo`, `${s}; echo x > docs/planos/todo/plano.html`, `${s}; rm .agy-sdlc/team.json`, `X=approve; ${s}; node "/a b/plugin/hub/agy-hub.mjs" $X todo`, `${s} > .agy-sdlc/team.json`, `${s} | tee docs/planos/x/plano.html`, `node "/a b/plugin/hub/agy-hub.mjs" approve todo; ls`]) assert.equal(shell(c, 'tester').decisao, 'negar', c);
});

test('a recusa ao tester diz o que o shell ainda aceita', () => {
  const ctx = { papel: 'tester', mcp: ['playwright'], rede: ['localhost'], escrita: ['/r/tmp'], leitura: ['/w'] };
  const t = explicarNegacao({ regra: 'plano-protegido', alvo: 'x' }, ctx);
  assert.match(t, /rode a suíte de testes do projeto e o `saude` do hub/); assert.match(t, /não para o shell todo/); assert.doesNotMatch(t, /não são permitidos além/);
  assert.match(explicarNegacao({ regra: 'tester-comando-fora-da-lista', alvo: 'x' }, ctx), /não são permitidos além de leitura simples/, 'na lista de permissão o texto segue o dela');
});
