// Etapa 5, T2: produto, arquiteto e qualidade existem no hub (fonte única, personas, contratos, doctor, painel Time)
// e abrem por ACP com o agy falso, entregando pelo canal.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAPEIS, PAPEIS_MCP, PAPEIS_TECNICOS, PERSONA, mcpPadrao } from '../plugin/hub/lib/papeis.mjs';
import * as motores from '../plugin/hub/lib/motores.mjs';
import { PAPEIS_MCP as MCP_DOS_MCPS } from '../plugin/hub/lib/mcps.mjs';
import { avisosDeModelo } from '../plugin/hub/lib/doctor.mjs';
import { promptTecnico } from '../plugin/hub/lib/prompts.mjs';
import { validarObjeto } from '../plugin/hub/lib/resultado.mjs';
import { rodarAgente } from '../plugin/hub/lib/worker.mjs';
import { lerJson, lerJsonl } from '../plugin/hub/lib/util.mjs';
import { lerEstadoFake } from './estado-fake.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(AQUI, '..');
const FAKE = join(AQUI, 'fake-agy.mjs');
const NOVOS = ['produto', 'arquiteto', 'qualidade'];
const temp = () => mkdtempSync(join(tmpdir(), 'agy-papeis-'));

// ---------------------------------------------------------------- fonte única
test('fonte única: os três papéis estão em papeis.mjs e o resto do hub lê de lá', () => {
  for (const p of NOVOS) { assert.ok(PAPEIS.includes(p), p); assert.ok(PAPEIS_MCP.includes(p), p); assert.ok(PAPEIS_TECNICOS.includes(p), p); assert.equal(PERSONA[p], `sdlc-${p}`); }
  assert.deepEqual(PAPEIS_TECNICOS, NOVOS);
  assert.deepEqual(motores.PAPEIS, PAPEIS, 'motores.mjs reexporta a mesma lista');
  assert.deepEqual(MCP_DOS_MCPS, PAPEIS_MCP, 'mcps.mjs reexporta a mesma lista');
  assert.ok(!PAPEIS_MCP.includes('gerente'), 'o gerente não recebe MCP');
  assert.equal(PERSONA.batedor, 'sdlc-batedor');
  assert.deepEqual(mcpPadrao().tester, ['playwright']);
  for (const p of NOVOS) assert.deepEqual(mcpPadrao()[p], []);
});

test('o template de projeto traz motor/modelo/MCP dos três papéis', () => {
  const t = lerJson(join(RAIZ, 'plugin', 'templates', 'project', '.agy-sdlc', 'team.json'));
  for (const p of NOVOS) { assert.deepEqual(t.mcp[p], [], p); assert.ok(p in t.modelos, p); }
  for (const p of PAPEIS_MCP) assert.ok(p in t.mcp, `template sem mcp.${p}`);
});

function arquivosJs(dir, acc = []) {
  for (const nome of readdirSync(dir)) {
    if (nome === 'node_modules') continue;
    const c = join(dir, nome);
    if (statSync(c).isDirectory()) arquivosJs(c, acc); else if (/\.(mjs|js)$/.test(nome)) acc.push(c);
  }
  return acc;
}

test('sem hardcode: nenhuma lista fixa de papéis fora de papeis.mjs', () => {
  // cena.js é a Fábrica 3D: lista os papéis das estações da esteira (estágio, não papel do time).
  const liberados = new Set(['plugin/hub/lib/papeis.mjs', 'plugin/estudio/public/fabrica/cena.js']);
  const achados = [];
  for (const arq of arquivosJs(join(RAIZ, 'plugin'))) {
    const rel = relative(RAIZ, arq).split('\\').join('/');
    if (liberados.has(rel)) continue;
    if (/['"]dev['"],\s*['"]reviewer['"],\s*['"]tester['"],\s*['"]document['"]/.test(readFileSync(arq, 'utf8'))) achados.push(rel);
  }
  assert.deepEqual(achados, []);
});

test('painel Time: configTime lista os três papéis com motor, modelo e esforço; o /api/mcps manda papeisMcp', async () => {
  const { configTime, salvarTime } = await import('../plugin/estudio/server.mjs');
  const repo = temp();
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ motores: { padrao: 'agy', arquiteto: 'claude' }, modelos: { claude: { arquiteto: 'opus' } }, esforco: { qualidade: 'high' } }));
  const c = configTime(repo);
  for (const p of NOVOS) assert.ok(c.papeis.includes(p) && c.porPapel[p], p);
  assert.equal(c.porPapel.arquiteto.motor, 'claude');
  assert.equal(c.porPapel.arquiteto.modelo, 'opus');
  assert.equal(c.porPapel.produto.motor, 'agy');
  assert.equal(c.porPapel.qualidade.esforco, 'high');
  salvarTime(repo, { porPapel: { produto: { motor: 'codex', modelo: 'gpt-6-luna', esforco: 'low' } } });
  assert.equal(configTime(repo).porPapel.produto.motor, 'codex');
  const fonte = readFileSync(join(RAIZ, 'plugin', 'estudio', 'server.mjs'), 'utf8');
  assert.match(fonte, /papeisMcp: PAPEIS_MCP/);
});

test('painel Time pela rota do Estúdio no ar: mostra produto, arquiteto e qualidade', { timeout: 60000 }, async () => {
  const { execFileSync } = await import('node:child_process');
  const repo = temp();
  execFileSync('git', ['init', '-q', '-b', 'main'], { windowsHide: true, cwd: repo });
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ pr_base: 'main', verify: { cmd: '' } }));
  const { iniciarEstudio } = await import('../plugin/estudio/server.mjs');
  const e = await iniciarEstudio(repo, 0);
  try {
    const j = await (await fetch(`http://127.0.0.1:${e.porta}/api/time`, { headers: { 'x-estudio-token': e.token } })).json();
    assert.deepEqual(j.papeis, PAPEIS);
    for (const p of NOVOS) assert.ok(j.porPapel[p]?.motor, p);
  } finally { e.fechar(); }
});

test('Estúdio: i18n e cards têm o nome dos três papéis nas três línguas', () => {
  const i18n = readFileSync(join(RAIZ, 'plugin', 'estudio', 'public', 'i18n.js'), 'utf8');
  const fab = readFileSync(join(RAIZ, 'plugin', 'estudio', 'public', 'fabrica', 'textos.js'), 'utf8');
  for (const p of NOVOS) {
    assert.equal(i18n.split(`'time.papel.${p}'`).length - 1, 3, `time.papel.${p}`);
    assert.equal(fab.split(`'fab.papel.${p}'`).length - 1, 3, `fab.papel.${p}`);
  }
  const estudio = readFileSync(join(RAIZ, 'plugin', 'estudio', 'public', 'estudio.js'), 'utf8');
  assert.doesNotMatch(estudio, /PAPEIS_APPS/);
});

// ---------------------------------------------------------------- personas
const persona = (p) => readFileSync(join(RAIZ, 'plugin', 'agy-plugin', 'agents', `sdlc-${p}.md`), 'utf8');
const SECOES = ['Profissão e finalidade', 'Artefato', 'Decide e veta', 'Limite', 'Régua', 'Passagem'];

test('personas novas: frontmatter com escreve e nunca, seis seções fixas antes do fluxo', () => {
  for (const p of NOVOS) {
    const txt = persona(p);
    const fm = /^---\n([\s\S]*?)\n---/.exec(txt)[1];
    const lista = (k) => JSON.parse(new RegExp(`^${k}: (\\[.*\\])$`, 'm').exec(fm)?.[1] ?? 'null');
    assert.ok(lista('escreve')?.length, `${p}: escreve`);
    assert.ok(lista('nunca')?.length, `${p}: nunca`);
    assert.ok(lista('nunca').includes('src/**'), `${p}: nunca escreve código do produto`);
    assert.ok(!lista('escreve').some((g) => /^src|\.test\./.test(g) && p !== 'qualidade'), `${p}: escreve fora do papel`);
    assert.match(fm, new RegExp(`^name: sdlc-${p}$`, 'm'));
    const titulos = [...txt.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    assert.deepEqual(titulos.slice(0, 6), SECOES, `${p}: seções`);
    assert.ok(titulos.indexOf('Fluxo') > 5, `${p}: fluxo depois das seis seções`);
    assert.match(txt, /entregar_resultado/);
  }
  assert.match(persona('produto'), /sem critério verificável/);
  assert.match(persona('arquiteto'), /arquitetura\.json/);
  assert.match(persona('qualidade'), /aceite não passa/);
});

// ---------------------------------------------------------------- contrato do resultado.json
const ok = (papel, extra = {}) => ({ papel, status: 'ok', resumo: 'x', arquivos: [], ...extra });

test('contrato: produto recusa story sem critério verificável e aceita a completa', () => {
  const story = { id: 'S1', titulo: 't', aceite: [{ id: 'A1', criterio: 'o saldo mostra 2 casas', prova: 'teste' }] };
  assert.equal(validarObjeto(ok('produto', { stories: [story] }), 'produto').ok, true);
  assert.match(validarObjeto(ok('produto', { stories: [{ ...story, aceite: [] }] }), 'produto').motivo, /story S1 sem criterio verificavel/);
  assert.match(validarObjeto(ok('produto', { stories: [{ id: 'S2', titulo: 't' }] }), 'produto').motivo, /story S2/);
  assert.match(validarObjeto(ok('produto', { stories: [{ ...story, aceite: [{ id: 'A1', criterio: ' ' }] }] }), 'produto').motivo, /sem criterio/);
  assert.match(validarObjeto(ok('produto', { stories: [{ ...story, aceite: [{ id: 'A1', criterio: 'c', prova: 'olho' }] }] }), 'produto').motivo, /prova/);
});

test('contrato: arquivos obrigatório, veredito válido e reprovado exige gaps (os três papéis)', () => {
  for (const p of NOVOS) {
    assert.equal(validarObjeto(ok(p), p).ok, true, p);
    assert.match(validarObjeto({ papel: p, status: 'ok', resumo: 'x' }, p).motivo, /arquivos/);
    assert.match(validarObjeto(ok(p, { veredito: 'talvez' }), p).motivo, /veredito/);
    assert.match(validarObjeto(ok(p, { veredito: 'reprovado' }), p).motivo, /exige gaps/);
    assert.match(validarObjeto(ok(p, { veredito: 'reprovado', gaps: [] }), p).motivo, /exige gaps/);
    assert.equal(validarObjeto(ok(p, { veredito: 'reprovado', gaps: [{ descricao: 'd', evidencia: 'e' }] }), p).ok, true, p);
    assert.equal(validarObjeto({ papel: p, status: 'bloqueado', resumo: 'x', bloqueio: 'falta' }, p).ok, true, 'bloqueado não exige artefato');
    assert.match(validarObjeto(ok('dev'), p).motivo, /papel dev no lugar de/);
  }
  assert.match(validarObjeto(ok('arquiteto', { adrs: 'x' }), 'arquiteto').motivo, /adrs/);
  assert.equal(validarObjeto(ok('arquiteto', { adrs: ['docs/adr/0001-a.md'] }), 'arquiteto').ok, true);
  assert.match(validarObjeto(ok('qualidade', { testes: { placar: '0/1' } }), 'qualidade').motivo, /comando/);
  assert.equal(validarObjeto(ok('qualidade', { testes: { comando: 'node --test', placar: '0/1', vermelho: ['A1'] } }), 'qualidade').ok, true);
});

// ---------------------------------------------------------------- doctor
test('doctor: avisa (não bloqueia) quando arquiteto ou qualidade usam o modelo do dev', () => {
  const igual = avisosDeModelo({ motores: { padrao: 'agy' }, modelos: {} });
  assert.deepEqual(igual.map((i) => i.nome), ['arquiteto: mesmo modelo do dev', 'qualidade: mesmo modelo do dev']);
  assert.ok(igual.every((i) => i.ok === false && i.obrigatorio === false), 'aviso, nunca obrigatório');
  assert.match(igual[0].detalhe, /agy \(gemini-4-hydrogen-medium\)/);
  const soArquiteto = avisosDeModelo({ motores: { padrao: 'agy', arquiteto: 'claude' }, modelos: { claude: { arquiteto: 'opus' } } });
  assert.deepEqual(soArquiteto.map((i) => i.nome), ['qualidade: mesmo modelo do dev']);
  const outroModelo = avisosDeModelo({ motores: { padrao: 'agy' }, modelos: { agy: { padrao: 'gemini-4-hydrogen-medium', arquiteto: 'gemini-4-hydrogen-high', qualidade: 'gemini-3.8-flash-high' } } });
  assert.deepEqual(outroModelo, []);
  const produtoIgual = avisosDeModelo({ motores: { padrao: 'agy' }, modelos: {} });
  assert.ok(!produtoIgual.some((i) => /produto/.test(i.nome)), 'o aviso é só de arquiteto e qualidade');
});

// ---------------------------------------------------------------- ACP com o agy falso
async function comFake(cenario, fn) {
  const base = temp();
  const arqCenario = join(base, 'cenario.json'); const estado = join(base, 'estado.json');
  writeFileSync(arqCenario, JSON.stringify(cenario));
  const chaves = ['AGY_SDLC_AGY_BIN', 'AGY_SDLC_OC_SERVIDOR', 'FAKE_AGY_CENARIO', 'FAKE_AGY_ESTADO'];
  const antes = Object.fromEntries(chaves.map((k) => [k, process.env[k]]));
  process.env.AGY_SDLC_AGY_BIN = `${process.execPath}|${FAKE}`; process.env.AGY_SDLC_OC_SERVIDOR = '0';
  process.env.FAKE_AGY_CENARIO = arqCenario; process.env.FAKE_AGY_ESTADO = estado;
  try { return await fn({ base, estado: () => lerEstadoFake(estado) }); } finally {
    for (const k of chaves) if (antes[k] === undefined) delete process.env[k]; else process.env[k] = antes[k];
  }
}

const abrir = (base, papel, extra = {}) => {
  const cwd = join(base, 'projeto'); const runDir = join(base, `run-${papel}`);
  mkdirSync(cwd, { recursive: true }); mkdirSync(runDir, { recursive: true });
  const prompt = promptTecnico(papel, { wt: cwd, tarefa: 'Escreva o artefato do seu papel.', contexto: ['VISION.md'], resultado: join(runDir, 'resultado.json') });
  return { papel, nome: papel, cwd, runDir, prompt, permissoes: { leitura: [cwd], escrita: [runDir], mcp: [] }, watchdog: { sem_evento_min: 1, cutucadas: 0, relancamentos: 0, max_min: 2 }, ...extra };
};

test('ACP: produto, arquiteto e qualidade abrem com o agy falso e entregam resultado válido pelo canal', { timeout: 120000 }, async () => {
  await comFake({ entrega: 'canal' }, async ({ base }) => {
    for (const papel of NOVOS) {
      const o = abrir(base, papel);
      const r = await rodarAgente(o);
      assert.equal(r.ok, true, `${papel}: ${JSON.stringify(r)}`);
      assert.equal(r.resultado.papel, papel);
      assert.equal(validarObjeto(r.resultado, papel).ok, true, papel);
      assert.equal(lerJson(join(o.runDir, 'resultado.json')).papel, papel);
      const sessao = lerJson(join(o.runDir, 'sessao.json'));
      assert.equal(sessao.persona, `sdlc-${papel}`, 'a persona do papel abre a sessão');
      assert.ok(lerJsonl(join(o.runDir, 'eventos.jsonl')).some((e) => e.tipo === 'entrega' && e.via === 'canal'), `${papel}: entrega pelo canal`);
    }
    assert.equal(lerJson(join(base, 'run-produto', 'resultado.json')).stories[0].aceite[0].id, 'A1');
    assert.deepEqual(lerJson(join(base, 'run-qualidade', 'resultado.json')).testes.vermelho, ['A1']);
    assert.deepEqual(lerJson(join(base, 'run-arquiteto', 'resultado.json')).adrs, ['docs/adr/0001-fake.md']);
  });
});

test('ACP: o canal recusa o resultado do produto com story sem aceite e aceita o corrigido', { timeout: 60000 }, async () => {
  const { chamarFerramenta } = await import('../plugin/hub/lib/canal.mjs');
  const runDir = temp();
  const ctx = { runDir, papel: 'produto', cwd: temp(), token: 't' };
  const ruim = chamarFerramenta(ctx, 'entregar_resultado', { resultado: ok('produto', { stories: [{ id: 'S1', titulo: 't', aceite: [] }] }) });
  assert.equal(ruim.ok, false);
  assert.match(ruim.texto, /resultado recusado: story S1 sem criterio verificavel/);
  const bom = chamarFerramenta(ctx, 'entregar_resultado', { resultado: ok('produto', { stories: [{ id: 'S1', titulo: 't', aceite: [{ id: 'A1', criterio: 'c', prova: 'tela' }] }] }) });
  assert.equal(bom.ok, true);
});

test('prompt dos papéis novos: título, pasta, contexto, tarefa e formato do resultado', () => {
  for (const p of NOVOS) {
    const t = promptTecnico(p, { wt: '/proj', tarefa: 'faça X', contexto: ['VISION.md', 'specs/x/SPEC.md'], resultado: '/r/resultado.json', orientacao: 'cuidado' });
    assert.match(t, new RegExp(`^# ${p[0].toUpperCase()}${p.slice(1)}\\n`));
    assert.match(t, /Pasta de trabalho: \/proj/);
    assert.match(t, /- VISION\.md\n- specs\/x\/SPEC\.md/);
    assert.match(t, /## Tarefa\nfaça X/);
    assert.match(t, /Orientação do orquestrador\ncuidado/);
    assert.match(t, new RegExp(`"papel": "${p}"`));
    assert.match(t, /entregar_resultado/);
  }
  assert.throws(() => promptTecnico('dev', { wt: '/p', tarefa: 't' }), /papel sem prompt/);
});

test('doctor: plugin agy-sdlc desligado no agy (agy plugin disable) é falha; ausente da lista ou ligado, não', async () => {
  const { pluginAgyDesligado } = await import('../plugin/hub/lib/doctor.mjs');
  assert.equal(pluginAgyDesligado({ plugins: { 'agy-sdlc': { enabled: false }, swarm: { enabled: true } } }), true);
  assert.equal(pluginAgyDesligado({ plugins: { 'agy-sdlc': { enabled: true } } }), false);
  assert.equal(pluginAgyDesligado({ plugins: { swarm: { enabled: true } } }), false);
  assert.equal(pluginAgyDesligado({}), false);
  assert.equal(pluginAgyDesligado(null), false);
});
