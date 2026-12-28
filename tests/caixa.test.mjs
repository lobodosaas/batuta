import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { cacheado, contar, horaDeAvisar, itensDoProjeto, LIMITES, normalizar, ordenar, paraAvisar, registrarFonte } from '../plugin/hub/lib/caixa.mjs';
import { listarProjetos, registrarProjeto, removerProjeto } from '../plugin/hub/lib/projetos.mjs';
import { aprovarIntent } from '../plugin/hub/lib/aprovacao.mjs';
import { avisarCaixa, caixaDeTodos, caixaJaAvisou, marcarVisto } from '../plugin/estudio/caixa-portal.mjs';
import { criarVigia } from '../plugin/estudio/vigia-portal.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const PUBLICO = join(AQUI, '..', 'plugin', 'estudio', 'public');
const HOME = () => process.env.AGY_SDLC_HOME;
const MIN = 60000;

function projeto(nome) {
  const repo = join(mkdtempSync(join(tmpdir(), 'agy-caixa-')), nome);
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  execFileSync('git', ['init', '-q', '-b', 'main'], { windowsHide: true, cwd: repo });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ pr_base: 'dev' }));
  // team.json commitado: sem isso a caixa lista "configuração do time por commitar" (W4b) e as listas exatas mudam.
  execFileSync('git', ['add', '.agy-sdlc/team.json'], { windowsHide: true, cwd: repo });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'team'], { windowsHide: true, cwd: repo });
  return repo;
}
function demanda(repo, slug, estado, extra = {}) {
  mkdirSync(join(repo, 'specs', slug), { recursive: true });
  writeFileSync(join(repo, 'specs', slug, 'SPEC.md'), '# SPEC\nStatus: approved\n');
  writeFileSync(join(repo, 'specs', slug, 'pipeline.json'), JSON.stringify({ slug, adw: 'hotfix', estagios: ['build', 'review', 'aprovar'], historico: [], estado, estagio: 'build', tentativa_build: 1, base: 'dev', atualizado: '2026-12-03T10:00:00.000Z', ...extra }));
}
const intent = (repo, slug, status, titulo = slug) => { mkdirSync(join(repo, 'intent'), { recursive: true }); writeFileSync(join(repo, 'intent', `${slug}.md`), `# Intent: ${titulo}\nStatus: ${status}\nOrigem: dono\n`); };
const alerta = (repo, a) => appendFileSync(join(repo, '.agy-sdlc', 'alertas.jsonl'), `${JSON.stringify({ run: 'r1', agente: 'dev-1', nivel: 'atencao', acao: '', ...a })}\n`);
const pergunta = (repo, slug, t, codigo = 'pergunta', agente = 'dev-1') => { demanda(repo, slug, 'rodando'); alerta(repo, { t: new Date(t).toISOString(), slug, agente, codigo, detalhe: 'Allow? (y/n)' }); };
const tipos = (repo, agora) => itensDoProjeto(repo, agora).map((i) => i.tipo).sort();
const um = (repo, tipo) => itensDoProjeto(repo).find((i) => i.tipo === tipo);
const limparProjetos = () => { for (const n of Object.keys(listarProjetos())) removerProjeto(n); for (const a of ['caixa-vistos.json', 'caixa-avisados.json', 'caixa-primeiro.json', 'vigia-memoria.json', 'vigia.jsonl']) rmSync(join(HOME(), a), { force: true }); };

test('formato: id estável `${tipo}:${slug}:${marca}`, gravidade alta|media|baixa, projeto vazio não tem item', () => {
  const repo = projeto('vazio');
  assert.deepEqual(itensDoProjeto(repo), []);
  demanda(repo, 'loja', 'bloqueado', { motivo: 'falta a chave do banco' });
  const [a] = itensDoProjeto(repo); const [b] = itensDoProjeto(repo);
  assert.deepEqual(Object.keys(a).sort(), ['desde', 'detalhe', 'gravidade', 'id', 'link', 'slug', 'tipo', 'titulo']);
  assert.equal(a.id, 'bloqueada:loja:2026-12-03T10:00:00.000Z');
  assert.equal(a.id, b.id, 'id estável entre leituras');
  assert.equal(a.gravidade, 'alta'); assert.equal(a.slug, 'loja'); assert.equal(a.link, '?slug=loja');
  assert.equal(a.titulo, 'falta a chave do banco'); assert.equal(a.desde, '2026-12-03T10:00:00.000Z');
});

test('pedido do navegador aparece e some com a condição', () => {
  const repo = projeto('nav');
  writeFileSync(join(repo, '.agy-sdlc', 'navegador-pedido.json'), JSON.stringify({ id: 'abc123', motivo: 'digite o código 2FA', desde: '2026-12-03T09:00:00.000Z' }));
  const i = um(repo, 'pedido_navegador');
  assert.equal(i.id, 'pedido_navegador::abc123'); assert.equal(i.gravidade, 'alta'); assert.equal(i.titulo, 'digite o código 2FA');
  rmSync(join(repo, '.agy-sdlc', 'navegador-pedido.json'));
  assert.deepEqual(tipos(repo), []);
});

test('bloqueada e esgotada aparecem e somem quando a demanda volta a rodar', () => {
  const repo = projeto('estados');
  demanda(repo, 'a', 'bloqueado'); demanda(repo, 'b', 'esgotado', { motivo: 'passou de 3 tentativas' });
  assert.deepEqual(tipos(repo), ['bloqueada', 'esgotada']);
  assert.equal(um(repo, 'esgotada').gravidade, 'alta');
  demanda(repo, 'a', 'rodando'); demanda(repo, 'b', 'rodando');
  assert.deepEqual(tipos(repo), []);
});

test('pergunta do agente e cota sem reserva: só enquanto o estágio não terminou', () => {
  const repo = projeto('alertas');
  demanda(repo, 'x', 'rodando');
  alerta(repo, { t: '2026-12-03T11:00:00.000Z', slug: 'x', codigo: 'pergunta', detalhe: 'Allow this command? (y/n)' });
  alerta(repo, { t: '2026-12-03T11:01:00.000Z', slug: 'x', agente: 'dev-2', codigo: 'cota', detalhe: 'cota do agy esgotada' });
  alerta(repo, { t: '2026-12-03T11:02:00.000Z', slug: 'x', agente: 'dev-3', codigo: 'caiu', detalhe: 'informativo' });
  assert.deepEqual(tipos(repo), ['cota_sem_reserva', 'pergunta_agente']);
  const p = um(repo, 'pergunta_agente');
  assert.equal(p.gravidade, 'alta'); assert.equal(p.titulo, 'dev-1'); assert.equal(p.detalhe, 'Allow this command? (y/n)');
  // G4: outro código do mesmo agente não esconde a pergunta; a pergunta e a cota dele aparecem juntas.
  alerta(repo, { t: '2026-12-03T11:03:00.000Z', slug: 'x', codigo: 'caiu', detalhe: '' });
  alerta(repo, { t: '2026-12-03T11:04:00.000Z', slug: 'x', codigo: 'cota', detalhe: 'cota do dev-1' });
  assert.deepEqual(tipos(repo), ['cota_sem_reserva', 'cota_sem_reserva', 'pergunta_agente']);
  // Estágio terminou depois do alerta: deixou de estar em aberto.
  demanda(repo, 'x', 'rodando', { historico: [{ estagio: 'build', resultado: 'fail', fim: '2026-12-03T11:05:00.000Z' }] });
  assert.deepEqual(tipos(repo), []);
  // Demanda que não está rodando também fecha (a bloqueada entra pela outra fonte).
  demanda(repo, 'y', 'bloqueado');
  alerta(repo, { t: '2026-12-03T12:00:00.000Z', slug: 'y', codigo: 'cota', detalhe: '' });
  assert.deepEqual(tipos(repo), ['bloqueada']);
});

const evento = (repo, slug, run, agente, e) => { const d = join(repo, 'specs', slug, 'runs', run, agente); mkdirSync(d, { recursive: true }); appendFileSync(join(d, 'eventos.jsonl'), `${JSON.stringify(e)}
`); };
test('G3: pergunta e cota fecham quando o agente segue (evento depois do alerta, inclusive sessão relançada) ou com motor reserva', () => {
  const repo = projeto('g3');
  demanda(repo, 'x', 'rodando');
  alerta(repo, { t: '2026-12-03T11:00:00.000Z', slug: 'x', codigo: 'pergunta', detalhe: 'Allow?' });
  alerta(repo, { t: '2026-12-03T11:00:00.000Z', slug: 'x', agente: 'dev-2', run: 'r1', codigo: 'cota', detalhe: '' });
  evento(repo, 'x', 'r1', 'dev-1', { t: '2026-12-03T10:59:00.000Z', tipo: 'passo' });
  evento(repo, 'x', 'r1', 'dev-1', { t: '2026-12-03T11:01:00.000Z', tipo: 'cutucada' });
  evento(repo, 'x', 'r1', 'dev-1', { t: '2026-12-03T11:01:00.000Z', tipo: 'alerta', codigo: 'pergunta' });
  assert.deepEqual(tipos(repo), ['cota_sem_reserva', 'pergunta_agente'], 'cutucada, alerta e evento antigo não contam');
  evento(repo, 'x', 'r1', 'dev-1', { t: '2026-12-03T11:02:00.000Z', tipo: 'passo', ferramenta: 'prompt' });
  assert.deepEqual(tipos(repo), ['cota_sem_reserva'], 'o dono respondeu e o agente seguiu');
  // Sessão relançada (ou com motor trocado) num run novo também conta.
  evento(repo, 'x', 'r2', 'dev-2', { t: '2026-12-03T11:05:00.000Z', tipo: 'inicio', modo: 'tui' });
  assert.deepEqual(tipos(repo), []);
  alerta(repo, { t: '2026-12-03T12:00:00.000Z', slug: 'x', agente: 'dev-3', codigo: 'cota', detalhe: '' });
  assert.deepEqual(tipos(repo), ['cota_sem_reserva']);
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ motores: { padrao: 'agy', reserva: 'opencode' } }));
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-a', '-m', 'reserva'], { windowsHide: true, cwd: repo }); // mudança commitada: não vira item do time por commitar
  assert.deepEqual(tipos(repo), [], 'motor reserva configurado fecha a cota');
  alerta(repo, { t: '2026-12-03T12:01:00.000Z', slug: 'x', agente: '../..', codigo: 'pergunta', detalhe: '' });
  assert.deepEqual(tipos(repo), ['pergunta_agente'], 'agente com nome estranho não vira caminho');
});

test('entrega protegida, SPEC por aprovar e intent em rascunho (os de painel-orq.mjs)', () => {
  const repo = projeto('dono');
  intent(repo, 'rascunho', 'draft', 'Checkout novo');
  intent(repo, 'aprovado', 'approved'); aprovarIntent(repo, 'aprovado');
  mkdirSync(join(repo, 'specs', 'aprovado'), { recursive: true });
  writeFileSync(join(repo, 'specs', 'aprovado', 'SPEC.md'), '# SPEC\nStatus: draft\n');
  demanda(repo, 'pronta', 'concluido', { base: 'main' });
  demanda(repo, 'entregue', 'concluido', { base: 'main', entrega: { pr: 1 } });
  assert.deepEqual(tipos(repo), ['entrega_protegida', 'intent_rascunho', 'spec_por_aprovar']);
  const i = um(repo, 'intent_rascunho');
  assert.equal(i.gravidade, 'media'); assert.equal(i.titulo, 'Checkout novo'); assert.equal(i.id, 'intent_rascunho:rascunho:');
  assert.ok(i.desde, 'desde = data do arquivo');
  assert.equal(um(repo, 'entrega_protegida').detalhe, 'main');
  intent(repo, 'rascunho', 'approved'); aprovarIntent(repo, 'rascunho');
  writeFileSync(join(repo, 'specs', 'aprovado', 'SPEC.md'), '# SPEC\nStatus: approved\n');
  demanda(repo, 'pronta', 'concluido', { base: 'main', entrega: { pr: 2 } });
  assert.deepEqual(tipos(repo), []);
});

test('vigia: achado já avisado e ainda visto aparece; V4 não repete; resolvido some', () => {
  limparProjetos();
  const repo = projeto('vigiado'); const nome = registrarProjeto(repo);
  const agora = Date.parse('2026-12-03T12:00:00Z');
  const mem = (itens) => writeFileSync(join(HOME(), 'vigia-memoria.json'), JSON.stringify({ [nome]: { itens, acordadas: [] } }));
  writeFileSync(join(HOME(), 'vigia.jsonl'), [
    { t: '2026-12-03T11:00:00Z', tipo: 'achado', projeto: nome, codigo: 'V1', motivo: 'o Estúdio saiu do ar', motivoT: { chave: 'v1.caiu', p: {} } },
    { t: '2026-12-03T11:00:00Z', tipo: 'achado', projeto: 'outro', codigo: 'V1', motivo: 'de outro projeto' },
  ].map((r) => JSON.stringify(r)).join('\n') + '\n');
  mem({
    [`V1:${nome}`]: { tentativas: 3, desde: agora - 40 * MIN, visto: agora - MIN, avisado: true },
    [`V4:${nome}:bloqueado:x:`]: { desde: agora - 40 * MIN, visto: agora - MIN, avisado: true },
    [`V3:${nome}`]: { tentativas: 1, desde: agora - 5 * MIN, visto: agora - MIN }, // ainda agindo: não é com o dono
  });
  const l = itensDoProjeto(repo, agora);
  assert.deepEqual(l.map((i) => i.tipo), ['vigia']);
  assert.equal(l[0].gravidade, 'alta', 'escada esgotada = erro');
  assert.equal(l[0].titulo, 'V1'); assert.equal(l[0].detalhe, 'o Estúdio saiu do ar');
  assert.equal(l[0].id, `vigia::V1:${nome}@${new Date(agora - 40 * MIN).toISOString()}`);
  assert.equal(itensDoProjeto(repo, agora, { idioma: 'en' })[0].detalhe, 'the Studio went down');
  // Visto há mais de 5 min: o vigia não vê mais o problema.
  assert.deepEqual(tipos(repo, agora + 10 * MIN), []);
  mem({ [`V3:${nome}:motor`]: { desde: agora - 40 * MIN, visto: agora - MIN, avisado: true } });
  assert.equal(itensDoProjeto(repo, agora)[0].gravidade, 'media', 'motor fora do ar = atenção');
  limparProjetos();
});

test('sugestões da revisão (F5) entram por registro de fonte; a que virou intent sai', () => {
  const repo = projeto('sugere');
  mkdirSync(join(repo, 'specs', 'x'), { recursive: true });
  writeFileSync(join(repo, 'specs', 'x', 'sugestoes.json'), JSON.stringify({ slug: 'x', itens: [
    { id: 'aaa111', lente: 'seguranca', texto: 'validar o e-mail', criada: '2026-12-03T08:00:00.000Z', intent: null },
    { id: 'bbb222', lente: 'clareza', texto: 'já virou intent', criada: '2026-12-03T08:00:00.000Z', intent: 'x-2' },
  ] }));
  const l = itensDoProjeto(repo);
  assert.deepEqual(l.map((i) => i.id), ['sugestao:x:aaa111']);
  assert.equal(l[0].gravidade, 'baixa'); assert.equal(l[0].titulo, 'validar o e-mail'); assert.equal(l[0].detalhe, 'seguranca');
});

test('pausa dos freios (F7) entra por registro de fonte: média, sem push (o V7 avisa), só lê pausa.json', () => {
  const repo = projeto('pausado');
  const agora = Date.parse('2026-12-03T12:00:00.000Z');
  const arq = join(repo, '.agy-sdlc', 'pausa.json');
  writeFileSync(arq, JSON.stringify({ itens: [
    { tipo: 'bloqueios', motivo: '3 demandas seguidas bloqueadas', escopo: 'tudo', desde: '2026-12-03T09:00:00.000Z' },
    { tipo: 'verify_base', motivo: 'o verify falhou em dev', escopo: 'entregas', desde: '2026-12-03T10:00:00.000Z' },
    { tipo: 'limite', limite: 'sessoes_dia', motivo: 'vencida', escopo: 'tudo', desde: '2026-12-02T10:00:00.000Z', ate: '2026-12-03T03:00:00.000Z' },
  ] }));
  const antes = readFileSync(arq, 'utf8');
  const l = itensDoProjeto(repo, agora).filter((i) => i.tipo === 'pausa');
  assert.deepEqual(l.map((i) => i.titulo), ['3 demandas seguidas bloqueadas', 'o verify falhou em dev'], 'a vencida não entra');
  assert.ok(l.every((i) => i.gravidade === 'media'));
  assert.ok(l.every((i) => /^pausa::/.test(i.id)), 'item do projeto, sem demanda');
  assert.deepEqual(paraAvisar(l), [], 'sem push: o V7 do vigia já avisa');
  assert.equal(readFileSync(arq, 'utf8'), antes, 'a caixa só lê');
  writeFileSync(arq, '{ quebrado');
  assert.deepEqual(itensDoProjeto(repo, agora).filter((i) => i.tipo === 'pausa'), [], 'ilegível: sem item, sem erro');
  rmSync(arq);
  assert.deepEqual(itensDoProjeto(repo, agora).filter((i) => i.tipo === 'pausa'), [], 'a pausa sumiu (retomar): o item some');
});

test('registrarFonte: fase seguinte soma o seu tipo; texto mascarado e limitado; fonte quebrada não derruba as outras', () => {
  const repo = projeto('fonte');
  demanda(repo, 'z', 'bloqueado', { motivo: `token=ghp_${'a'.repeat(36)} ${'x'.repeat(5000)}` });
  const tirar = registrarFonte((r, agora) => [{ tipo: 'pausa', gravidade: 'media', slug: null, marca: 'p1', titulo: '<img src=x onerror=alert(1)>', detalhe: 'Bearer abcdefghijklmnop', desde: new Date(agora).toISOString() }, { tipo: 'Inválido!', gravidade: 'alta' }]);
  const quebra = registrarFonte(() => { throw new Error('arquivo ruim'); });
  try {
    const l = itensDoProjeto(repo, Date.parse('2026-12-03T12:00:00Z'));
    assert.deepEqual(l.map((i) => i.tipo), ['bloqueada', 'pausa'], 'tipo inválido some; quebrada não derruba');
    const b = l[0];
    assert.doesNotMatch(b.titulo, /ghp_/); assert.ok(b.titulo.length <= LIMITES.titulo);
    const p = l[1];
    assert.equal(p.id, 'pausa::p1'); assert.equal(p.titulo, '<img src=x onerror=alert(1)>', 'HTML é dado: vai como texto, a tela usa textContent');
    assert.doesNotMatch(p.detalhe, /abcdefghijklmnop/);
  } finally { tirar(); quebra(); }
  assert.deepEqual(tipos(repo), ['bloqueada']);
});

test('G7: marca com segredo, longa ou com espaço vira hash estável; id curto passa como veio', () => {
  const segredo = `ghp_${'a'.repeat(36)}`;
  const ids = ['r1/dev-1/2026-12-03T11:00:00.000Z', segredo, `token=${'x'.repeat(10)}`, 'x'.repeat(200), 'tem espaço', '<b>'].map((marca) => normalizar({ tipo: 'pausa', marca }).id);
  assert.equal(ids[0], 'pausa::r1/dev-1/2026-12-03T11:00:00.000Z');
  for (const id of ids.slice(1)) { assert.match(id, /^pausa::h[0-9a-f]{16}$/); assert.doesNotMatch(id, /ghp_|xxxx/); }
  assert.equal(normalizar({ tipo: 'pausa', marca: segredo }).id, ids[1], 'hash estável entre leituras');
  assert.equal(new Set(ids).size, ids.length);
});

test('ordem: gravidade e depois idade; contador ignora o visto; aviso só para alta nova', () => {
  const l = ordenar([
    { id: 'b', gravidade: 'baixa', desde: '2026-01-01T00:00:00Z' },
    { id: 'm', gravidade: 'media', desde: '2026-01-01T00:00:00Z' },
    { id: 'a2', gravidade: 'alta', desde: null },
    { id: 'a1', gravidade: 'alta', desde: '2026-02-01T00:00:00Z' },
    { id: 'a0', gravidade: 'alta', desde: '2026-01-01T00:00:00Z' },
  ]);
  assert.deepEqual(l.map((i) => i.id), ['a0', 'a1', 'a2', 'm', 'b']);
  assert.equal(contar([{ visto: true }, { visto: false }, {}]), 2);
  assert.equal(contar([{ gravidade: 'baixa' }, { gravidade: 'media' }, { gravidade: 'alta' }]), 2, 'sugestão não acende a caixa');
  const alta = (id, tipo = 'pergunta_agente') => ({ id, tipo, gravidade: 'alta' });
  assert.deepEqual(paraAvisar([alta('x'), alta('y'), { id: 'z', tipo: 'pausa', gravidade: 'media' }, alta('w', 'cota_sem_reserva'), alta('n', 'pausa')], { y: 't' }).map((i) => i.id), ['x', 'w', 'n']);
  for (const t of ['pedido_navegador', 'bloqueada', 'esgotada', 'spec_por_aprovar', 'intent_rascunho', 'entrega_protegida', 'vigia']) assert.deepEqual(paraAvisar([alta('k', t)]), [], `${t} fica com o push do vigia`);
  const T = Date.parse('2026-12-03T12:00:00Z');
  assert.equal(horaDeAvisar({ desde: new Date(T - 14 * MIN).toISOString() }, T, 15), false);
  assert.equal(horaDeAvisar({ desde: new Date(T - 15 * MIN).toISOString() }, T, 15), true);
  assert.equal(horaDeAvisar({ desde: new Date(T - 60 * MIN).toISOString() }, T, 15, true), false, 'orquestrador ocupado segura');
});

test('portal: junta todos os projetos (ligados ou não), visto sai do contador e fica na lista até a condição sumir', () => {
  limparProjetos();
  const a = projeto('alfa'); const b = projeto('beta');
  const na = registrarProjeto(a); const nb = registrarProjeto(b);
  demanda(a, 'lenta', 'bloqueado'); intent(b, 'ideia', 'draft');
  const c = caixaDeTodos();
  assert.deepEqual(c.itens.map((i) => `${i.projeto}/${i.tipo}`), [`${na}/bloqueada`, `${nb}/intent_rascunho`]);
  assert.equal(c.contador, 2);
  const id = c.itens[0].id;
  assert.equal(marcarVisto(na, id), true);
  assert.equal(marcarVisto(na, 'nao:existe:'), false); assert.equal(marcarVisto('sem-projeto', id), false);
  for (const p of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) assert.equal(marcarVisto(p, id), false, p);
  const d = caixaDeTodos();
  assert.equal(d.contador, 1); assert.equal(d.itens.find((i) => i.id === id).visto, true);
  demanda(a, 'lenta', 'rodando');
  assert.equal(caixaDeTodos().itens.length, 1);
  // Carência de 15 min: o item pode sumir numa leitura (vigia lento) e voltar com o mesmo id, e o visto volta junto.
  assert.match(readFileSync(join(HOME(), 'caixa-vistos.json'), 'utf8'), /lenta/, 'visto fica durante a carência');
  demanda(a, 'lenta', 'bloqueado');
  assert.equal(caixaDeTodos(Date.now() + 10 * MIN).itens.find((i) => i.id === id).visto, true, 'voltou dentro da carência: ainda visto');
  demanda(a, 'lenta', 'rodando');
  caixaDeTodos(Date.now() + 10 * MIN + 14 * MIN);
  assert.match(readFileSync(join(HOME(), 'caixa-vistos.json'), 'utf8'), /lenta/, 'a carência conta da última vez que o item apareceu');
  caixaDeTodos(Date.now() + 10 * MIN + 16 * MIN);
  assert.doesNotMatch(readFileSync(join(HOME(), 'caixa-vistos.json'), 'utf8'), /lenta/, 'passada a carência, o visto sai');
  limparProjetos();
});

test('aviso: pergunta de agente avisa uma vez por id, só depois da espera do V4 e sem o orquestrador ocupado; canal que falhou tenta de novo', async () => {
  limparProjetos();
  const a = projeto('avisa'); const na = registrarProjeto(a);
  writeFileSync(join(HOME(), 'caixa-avisados.json'), '{}'); // não é a primeira subida (D2)
  const T = Date.now();
  pergunta(a, 'x', T - 10 * MIN); intent(a, 'y', 'draft');
  const enviados = [];
  let resposta = { ok: false, configurado: true };
  const avisar = async (m) => { enviados.push(m); return resposta; };
  await avisarCaixa({ avisar, agora: T });
  assert.equal(enviados.length, 0, 'ainda dentro dos 15 min');
  await avisarCaixa({ avisar, agora: T + 6 * MIN, ocupado: () => true });
  assert.equal(enviados.length, 0, 'orquestrador ocupado segura');
  await avisarCaixa({ avisar, agora: T + 6 * MIN });
  assert.equal(enviados.length, 1); assert.equal(enviados[0].projeto, na); assert.equal(enviados[0].gravidade, 'erro');
  await avisarCaixa({ avisar, agora: T + 8 * MIN });
  assert.equal(enviados.length, 2, 'não entregou: tenta na próxima');
  resposta = { ok: true, configurado: true };
  await avisarCaixa({ avisar, agora: T + 10 * MIN }); await avisarCaixa({ avisar, agora: T + 12 * MIN });
  assert.equal(enviados.length, 3, 'entregue: não repete');
  alerta(a, { t: new Date(T).toISOString(), slug: 'x', agente: 'dev-2', codigo: 'pergunta', detalhe: 'outra' });
  await avisarCaixa({ avisar, agora: T + 20 * MIN });
  assert.equal(enviados.length, 4, 'id novo avisa de novo');
  limparProjetos();
});

test('G1: achado do vigia aparece na caixa, mas a caixa nunca manda push dele (o vigia já avisou)', async () => {
  limparProjetos();
  writeFileSync(join(HOME(), 'caixa-avisados.json'), '{}');
  const repo = projeto('g1'); const nome = registrarProjeto(repo);
  const agora = Date.now();
  writeFileSync(join(HOME(), 'vigia-memoria.json'), JSON.stringify({ [nome]: { itens: { [`V5:${nome}`]: { desde: agora - 40 * MIN, visto: agora - MIN, avisado: true } }, acordadas: [] } }));
  assert.equal(itensDoProjeto(repo, agora)[0].gravidade, 'alta');
  const enviados = []; const avisar = async (m) => { enviados.push(m); return { ok: true, configurado: true }; };
  await avisarCaixa({ avisar, agora }); await avisarCaixa({ avisar, agora });
  assert.equal(enviados.length, 0);
  limparProjetos();
});

test('G5: avisado fica 24 h depois de sumir; leitura que falhou não poda visto nem avisado; vigia lento não some com o achado', async () => {
  limparProjetos();
  writeFileSync(join(HOME(), 'caixa-avisados.json'), '{}');
  const a = projeto('g5'); const na = registrarProjeto(a);
  const T0 = Date.now();
  pergunta(a, 'x', T0 - 30 * MIN);
  const enviados = []; const avisar = async (m) => { enviados.push(m); return { ok: true, configurado: true }; };
  await avisarCaixa({ avisar, agora: T0 });
  assert.equal(enviados.length, 1);
  const id = caixaDeTodos(T0).itens[0].id;
  assert.equal(marcarVisto(na, id), true);
  // A leitura dos alertas falha (arquivo em uso, virou pasta...): o item some da leitura, mas nada é podado.
  const arqAlertas = join(a, '.agy-sdlc', 'alertas.jsonl');
  const guardado = readFileSync(arqAlertas, 'utf8');
  rmSync(arqAlertas); mkdirSync(arqAlertas);
  assert.equal(caixaDeTodos(T0).itens.length, 0);
  await avisarCaixa({ avisar, agora: T0 + 2 * MIN });
  assert.match(readFileSync(join(HOME(), 'caixa-vistos.json'), 'utf8'), /pergunta_agente/);
  rmSync(arqAlertas, { recursive: true }); writeFileSync(arqAlertas, guardado);
  await avisarCaixa({ avisar, agora: T0 + 4 * MIN });
  assert.equal(enviados.length, 1, 'voltou sem avisar de novo');
  assert.equal(caixaDeTodos(T0).itens[0].visto, true, 'o visto continua');
  // Sumiu de verdade (sem falha): o avisado fica 24 h; voltando antes disso, não avisa de novo.
  rmSync(arqAlertas);
  await avisarCaixa({ avisar, agora: T0 + 60 * MIN });
  writeFileSync(arqAlertas, guardado);
  await avisarCaixa({ avisar, agora: T0 + 20 * 60 * MIN });
  assert.equal(enviados.length, 1);
  rmSync(arqAlertas);
  await avisarCaixa({ avisar, agora: T0 + 20 * 60 * MIN + 24 * 60 * MIN + MIN });
  assert.doesNotMatch(readFileSync(join(HOME(), 'caixa-avisados.json'), 'utf8'), /pergunta_agente/, 'passadas 24 h, sai do arquivo');
  // Vigia lento: o achado visto na última volta registrada continua, por mais velho que seja.
  const agora = Date.now();
  const mem = (visto, volta) => writeFileSync(join(HOME(), 'vigia-memoria.json'), JSON.stringify({ [na]: { volta, itens: { [`V5:${na}`]: { desde: agora - 60 * MIN, visto, avisado: true } } } }));
  mem(agora - 8 * MIN, agora - 8 * MIN);
  assert.deepEqual(tipos(a, agora), ['vigia'], 'vigia lento (volta de 8 min atrás): continua');
  mem(agora - 8 * MIN, agora - 6 * MIN);
  assert.deepEqual(tipos(a, agora), [], 'a volta seguinte não viu: resolvido');
  // L2: vigia desligado (volta parada há mais de 10 min): cai na regra dos 5 min e o achado velho some.
  mem(agora - 30 * MIN, agora - 30 * MIN);
  assert.deepEqual(tipos(a, agora), [], 'volta de 30 min atrás não segura o item para sempre');
  mem(agora - 2 * MIN, agora - 30 * MIN);
  assert.deepEqual(tipos(a, agora), ['vigia'], 'visto há 2 min ainda vale pela regra dos 5 min');
  limparProjetos();
});

test('G8: projeto que sai do registro sai de caixa-vistos e caixa-avisados', async () => {
  limparProjetos();
  writeFileSync(join(HOME(), 'caixa-avisados.json'), '{}');
  const a = projeto('fica'); const b = projeto('sai');
  const na = registrarProjeto(a); const nb = registrarProjeto(b);
  const T0 = Date.now();
  pergunta(a, 'x', T0 - 30 * MIN); pergunta(b, 'y', T0 - 30 * MIN);
  await avisarCaixa({ avisar: async () => ({ ok: true, configurado: true }), agora: T0 });
  for (const n of [na, nb]) assert.equal(marcarVisto(n, caixaDeTodos(T0).itens.find((i) => i.projeto === n).id), true);
  const conta = (nome) => Object.keys(JSON.parse(readFileSync(join(HOME(), nome), 'utf8'))).length;
  assert.equal(conta('caixa-avisados.json'), 2); assert.equal(conta('caixa-vistos.json'), 2);
  removerProjeto(nb);
  await avisarCaixa({ avisar: async () => ({ ok: true, configurado: true }), agora: T0 });
  assert.equal(conta('caixa-avisados.json'), 1); assert.equal(conta('caixa-vistos.json'), 1);
  assert.doesNotMatch(readFileSync(join(HOME(), 'caixa-vistos.json'), 'utf8'), /y:/);
  limparProjetos();
});

test('D2: primeira subida com a F3 semeia os altos que já existem, sem push; só o novo avisa', async () => {
  limparProjetos();
  const a = projeto('semeia'); registrarProjeto(a);
  const T = Date.now();
  pergunta(a, 'velha', T - 60 * MIN);
  const enviados = []; const avisar = async (m) => { enviados.push(m); return { ok: true, configurado: true }; };
  await avisarCaixa({ avisar, agora: T });
  assert.equal(enviados.length, 0, 'o que já existia não avisa');
  assert.ok(existsSync(join(HOME(), 'caixa-avisados.json')));
  await avisarCaixa({ avisar, agora: T });
  assert.equal(enviados.length, 0);
  pergunta(a, 'nova', T - 30 * MIN, 'cota', 'dev-9');
  await avisarCaixa({ avisar, agora: T });
  assert.deepEqual(enviados.map((m) => m.texto.split(' · ')[0]), ['nova']);
  // Primeira subida sem item nenhum também conta: o item que aparece depois avisa.
  limparProjetos();
  const b = projeto('vazia'); registrarProjeto(b);
  await avisarCaixa({ avisar, agora: T });
  pergunta(b, 'depois', T - 30 * MIN);
  await avisarCaixa({ avisar, agora: T });
  assert.equal(enviados.length, 2);
  limparProjetos();
});

test('G2/D1: sem duplicidade; pedido e bloqueada só com o V4 (um push, repete em 4 h), cota e V3 de motor um push só', async () => {
  limparProjetos();
  writeFileSync(join(HOME(), 'caixa-avisados.json'), '{}');
  const repo = projeto('umpush'); const nome = registrarProjeto(repo);
  const { marcarLigado } = await import('../plugin/estudio/vigia-portal.mjs');
  marcarLigado(nome);
  let relogio = Date.now();
  writeFileSync(join(repo, '.agy-sdlc', 'navegador-pedido.json'), JSON.stringify({ id: 'p1', motivo: 'senha', desde: new Date(relogio).toISOString() }));
  demanda(repo, 'b', 'bloqueado', { atualizado: new Date(relogio).toISOString() });
  const enviados = []; const avisar = async (m) => { enviados.push(m); return { ok: true, configurado: true, envios: [] }; };
  const v = criarVigia({ ocupados: new Set(), ligar: async () => ({ ok: true }), parar: () => ({ ok: true }), estudioAtivo: async () => ({ porta: 1, url: 'http://127.0.0.1:1/?t=x', inicio: new Date().toISOString() }), buscar: async () => ({ status: 200, json: async () => ({}) }), avisar, relogio: () => relogio });
  const volta = async () => { await v.passar(); await avisarCaixa({ avisar, agora: relogio, ocupado: v.ocupado }); relogio += 2 * MIN; };
  for (let m = 0; m < 14; m += 2) await volta();
  assert.equal(enviados.length, 0, 'antes dos 15 min, ninguém avisa');
  for (let m = 14; m < 4 * 60; m += 2) await volta();
  assert.equal(enviados.length, 2, 'um push do pedido e um da bloqueada, ambos do V4');
  assert.ok(enviados.every((m) => /esperando você/.test(JSON.stringify(m.titulo)) || m.titulo?.chave === 'titulo.V4'));
  for (let m = 0; m < 30; m += 2) await volta();
  assert.equal(enviados.length, 4, 'a repetição de 4 h continua com o vigia');
  assert.ok(Number.isFinite(JSON.parse(readFileSync(join(HOME(), 'vigia-memoria.json'), 'utf8'))[nome].volta), 'o vigia grava a marca da volta');
  // Cota sem reserva: o V3 de motor já avisado pelo vigia segura o da caixa; e o contrário.
  limparProjetos();
  writeFileSync(join(HOME(), 'caixa-avisados.json'), '{}');
  const r2 = projeto('cota'); const n2 = registrarProjeto(r2);
  pergunta(r2, 'c', Date.now() - 60 * MIN, 'cota');
  writeFileSync(join(HOME(), 'vigia-memoria.json'), JSON.stringify({ [n2]: { itens: { [`V3:${n2}:motor`]: { desde: 0, visto: Date.now(), avisado: true } } } }));
  const antes = enviados.length;
  await avisarCaixa({ avisar }); await avisarCaixa({ avisar });
  assert.equal(enviados.length, antes, 'V3 de motor já avisou: a caixa não repete');
  assert.equal(caixaJaAvisou(n2, `V3:${n2}:motor`), true, 'e o vigia vê a cota como avisada');
  assert.equal(caixaJaAvisou(n2, `V4:${n2}:navegador:x`), false);
  limparProjetos();
});

test('rotas reais: portal com dois projetos (um sem Estúdio), Estúdio filtrado no projeto; sem token 403', { timeout: 60000 }, async () => {
  limparProjetos();
  process.env.AGY_SDLC_ESTUDIO_REGISTRAR = '0';
  const vigiaAntes = process.env.AGY_SDLC_VIGIA; process.env.AGY_SDLC_VIGIA = '0';
  const a = projeto('ligado'); const b = projeto('desligado');
  const na = registrarProjeto(a); const nb = registrarProjeto(b);
  demanda(a, 'um', 'bloqueado', { motivo: '<script>alert(1)</script>' }); demanda(b, 'dois', 'esgotado');
  const { iniciarEstudio } = await import('../plugin/estudio/server.mjs');
  const { iniciarPortal } = await import('../plugin/estudio/portal.mjs');
  const e = await iniciarEstudio(a, 0);
  const p = await iniciarPortal(0);
  const E = `http://127.0.0.1:${e.porta}`; const B = `http://127.0.0.1:${p.porta}`;
  const HE = { 'x-estudio-token': e.token, 'content-type': 'application/json' };
  const HP = { 'x-portal-token': p.token, 'content-type': 'application/json' };
  try {
    for (const [u, m] of [[`${B}/api/caixa`, 'GET'], [`${B}/api/caixa/visto`, 'POST'], [`${E}/api/caixa`, 'GET'], [`${E}/api/caixa/visto`, 'POST']]) {
      assert.equal((await fetch(u, { method: m, body: m === 'POST' ? '{}' : undefined })).status, 403, u);
    }
    const c = await (await fetch(`${B}/api/caixa`, { headers: HP })).json();
    assert.deepEqual(c.itens.map((i) => `${i.projeto}/${i.tipo}`).sort(), [`${na}/bloqueada`, `${nb}/esgotada`].sort());
    assert.equal(c.contador, 2);
    const html = c.itens.find((i) => i.projeto === na);
    assert.equal(html.titulo, '<script>alert(1)</script>', 'JSON leva o texto como dado');
    const r = await fetch(`${B}/api/caixa/visto`, { method: 'POST', headers: HP, body: JSON.stringify({ projeto: nb, id: c.itens.find((i) => i.projeto === nb).id }) });
    assert.equal(r.status, 200);
    assert.equal((await fetch(`${B}/api/caixa/visto`, { method: 'POST', headers: HP, body: JSON.stringify({ projeto: nb, id: 'x' }) })).status, 404);
    for (const ruim of [{ projeto: '__proto__', id: 'x' }, { projeto: 'constructor', id: 'x' }, { projeto: nb }, { projeto: ['a'], id: 'x' }]) {
      assert.equal((await fetch(`${B}/api/caixa/visto`, { method: 'POST', headers: HP, body: JSON.stringify(ruim) })).status, 400, JSON.stringify(ruim));
    }
    assert.equal((await (await fetch(`${B}/api/caixa`, { headers: HP })).json()).contador, 1);
    // Estúdio: o mesmo painel, só deste projeto.
    const s = await (await fetch(`${E}/api/caixa`, { headers: HE })).json();
    assert.deepEqual(s.itens.map((i) => i.tipo), ['bloqueada']); assert.equal(s.contador, 1);
    assert.equal((await fetch(`${E}/api/caixa/visto`, { method: 'POST', headers: HE, body: JSON.stringify({ id: s.itens[0].id }) })).status, 200);
    assert.equal((await (await fetch(`${E}/api/caixa`, { headers: HE })).json()).contador, 0);
    assert.equal((await (await fetch(`${B}/api/caixa`, { headers: HP })).json()).contador, 0, 'visto vale nos dois');
    // Páginas carregam os módulos de tela.
    assert.match(await (await fetch(`${B}/`)).text(), /mod-portal\/caixa\.js/);
    assert.match(await (await fetch(`${E}/`)).text(), /mod\/caixa\.js/);
  } finally { e.fechar(); p.fechar(); delete process.env.AGY_SDLC_ESTUDIO_REGISTRAR; if (vigiaAntes === undefined) delete process.env.AGY_SDLC_VIGIA; else process.env.AGY_SDLC_VIGIA = vigiaAntes; limparProjetos(); }
});

test('G10: idioma padrão do portal (caixa e vigia): escolhido no Estúdio, senão o do navegador, senão inglês', async () => {
  const { runInNewContext } = await import('node:vm');
  for (const nome of ['caixa.js', 'vigia.js']) {
    const js = readFileSync(join(PUBLICO, 'mod-portal', nome), 'utf8');
    const trecho = js.slice(js.indexOf('  let idioma = '), js.indexOf('\n', js.indexOf("localStorage.getItem('estudio-idioma')")) + 1);
    const idioma = (salvo, lingua) => runInNewContext(`const TEXTOS = { pt: {}, en: {}, es: {} };\n${trecho}\nidioma`, { localStorage: { getItem: () => salvo }, navigator: { language: lingua } });
    assert.equal(idioma(JSON.stringify('es'), 'pt-BR'), 'es', nome);
    assert.equal(idioma(null, 'pt-BR'), 'pt', nome);
    assert.equal(idioma(null, 'es-MX'), 'es', nome);
    assert.equal(idioma(null, 'fr-FR'), 'en', nome);
    assert.equal(idioma('lixo{', 'pt-BR'), 'pt', `${nome}: armazenamento ilegível cai no idioma do navegador`);
    assert.equal(idioma(JSON.stringify('de'), 'de-DE'), 'en', nome);
  }
});

test('G2: bloqueio e pergunta resolvidos em 1 min não geram push nenhum (nem da caixa, nem do V4)', async () => {
  limparProjetos();
  writeFileSync(join(HOME(), 'caixa-avisados.json'), '{}');
  const repo = projeto('rapido'); const nome = registrarProjeto(repo);
  const { marcarLigado } = await import('../plugin/estudio/vigia-portal.mjs');
  marcarLigado(nome);
  let relogio = Date.now();
  const enviados = []; const avisar = async (m) => { enviados.push(m); return { ok: true, configurado: true, envios: [] }; };
  const v = criarVigia({ ocupados: new Set(), ligar: async () => ({ ok: true }), parar: () => ({ ok: true }), estudioAtivo: async () => ({ porta: 1, url: 'http://127.0.0.1:1/?t=x', inicio: new Date().toISOString() }), buscar: async () => ({ status: 200, json: async () => ({}) }), avisar, relogio: () => relogio });
  demanda(repo, 'b', 'bloqueado', { atualizado: new Date(relogio).toISOString() });
  pergunta(repo, 'p', relogio);
  await v.passar(); await avisarCaixa({ avisar, agora: relogio, ocupado: v.ocupado });
  relogio += MIN;
  demanda(repo, 'b', 'rodando'); // o orquestrador resolveu sozinho
  evento(repo, 'p', 'r1', 'dev-1', { t: new Date(relogio).toISOString(), tipo: 'passo' }); // o agente seguiu
  for (let m = 0; m < 60; m += 2) { await v.passar(); await avisarCaixa({ avisar, agora: relogio, ocupado: v.ocupado }); relogio += 2 * MIN; }
  assert.equal(enviados.length, 0);
  limparProjetos();
});

test('H1: cota avisada que já sumiu da caixa não cala um V3 de motor novo; só a cota viva conta', async () => {
  limparProjetos();
  const repo = projeto('h1'); const nome = registrarProjeto(repo);
  const { chaveRepo } = await import('../plugin/hub/lib/caixa.mjs');
  const oito = new Date(Date.now() - 8 * 60 * MIN).toISOString();
  writeFileSync(join(HOME(), 'caixa-avisados.json'), JSON.stringify({ [chaveRepo(repo)]: { [`cota_sem_reserva:x:r1/dev-1/${oito}`]: oito } }));
  assert.equal(caixaJaAvisou(nome, `V3:${nome}:motor`), false, 'cota de 8 h atrás, sem item vivo');
  pergunta(repo, 'x', Date.parse(oito), 'cota');
  assert.equal(caixaJaAvisou(nome, `V3:${nome}:motor`), true, 'a mesma cota, ainda viva');
  limparProjetos();
});

test('L1: antesDeOciar preserva a marca da volta na memória do vigia', async () => {
  limparProjetos();
  const repo = projeto('l1'); const nome = registrarProjeto(repo);
  const { marcarLigado } = await import('../plugin/estudio/vigia-portal.mjs');
  marcarLigado(nome);
  demanda(repo, 'aberta', 'bloqueado', { atualizado: new Date().toISOString() }); // V4 ainda não avisou
  const v = criarVigia({ ocupados: new Set(), ligar: async () => ({ ok: true }), parar: () => ({ ok: true }), estudioAtivo: async () => ({ porta: 1, url: 'http://127.0.0.1:1/?t=x', inicio: new Date().toISOString() }), buscar: async () => ({ status: 200, json: async () => ({}) }), avisar: async () => ({ ok: true, configurado: true, envios: [] }) });
  await v.passar();
  const volta = () => JSON.parse(readFileSync(join(HOME(), 'vigia-memoria.json'), 'utf8'))[nome].volta;
  const antes = volta();
  assert.ok(Number.isFinite(antes));
  assert.equal(await v.antesDeOciar(nome, repo), true);
  assert.equal(volta(), antes, 'a marca continua depois do aviso de ociosidade');
  limparProjetos();
});

test('L3: item alto sem `desde` conta a espera desde a primeira vez que a caixa o viu', async () => {
  limparProjetos();
  writeFileSync(join(HOME(), 'caixa-avisados.json'), '{}');
  const repo = projeto('l3'); registrarProjeto(repo);
  const T = Date.parse('2026-12-03T12:00:00Z');
  assert.equal(horaDeAvisar({ desde: null }, T, 15, false, T - 16 * MIN), true);
  assert.equal(horaDeAvisar({ desde: null }, T, 15, false, T - 14 * MIN), false);
  const tirar = registrarFonte((r) => (r === repo ? [{ tipo: 'sem_data', gravidade: 'alta', marca: 'm1', titulo: 'sem data' }] : []));
  try {
    const enviados = []; const avisar = async (m) => { enviados.push(m); return { ok: true, configurado: true }; };
    await avisarCaixa({ avisar, agora: T });
    await avisarCaixa({ avisar, agora: T + 10 * MIN });
    assert.equal(enviados.length, 0, 'ainda dentro da espera');
    await avisarCaixa({ avisar, agora: T + 16 * MIN });
    assert.equal(enviados.length, 1, 'passou a espera contada da primeira vista');
  } finally { tirar(); }
  limparProjetos();
});

test('cache: arquivo trocado com o mesmo tamanho e a mesma data é lido de novo (ino e ctime na chave)', async () => {
  const { statSync, utimesSync } = await import('node:fs');
  const repo = projeto('cache');
  demanda(repo, 'x', 'bloqueado', { motivo: 'aaaa' });
  const arq = join(repo, 'specs', 'x', 'pipeline.json');
  const data = new Date('2026-12-03T10:00:00.000Z'); // milissegundo inteiro: o utimes não arredonda
  utimesSync(arq, data, data);
  assert.equal(um(repo, 'bloqueada').titulo, 'aaaa');
  const antes = statSync(arq);
  await new Promise((ok) => setTimeout(ok, 30));
  demanda(repo, 'x', 'bloqueado', { motivo: 'bbbb' });
  utimesSync(arq, data, data);
  assert.equal(statSync(arq).size, antes.size); assert.equal(statSync(arq).mtimeMs, antes.mtimeMs);
  assert.equal(um(repo, 'bloqueada').titulo, 'bbbb');
});

test('Estúdio: i18n.js segue a mesma regra do portal (salvo → navegador pt/en/es → en)', async () => {
  const { runInNewContext } = await import('node:vm');
  const js = readFileSync(join(PUBLICO, 'i18n.js'), 'utf8');
  const idioma = (salvo, navegador) => {
    const win = {};
    const ctx = { window: win, document: { documentElement: {}, querySelectorAll: () => [] }, localStorage: { getItem: () => salvo, setItem() {} }, CustomEvent: class {} };
    if (navegador !== undefined) ctx.navigator = { language: navegador };
    runInNewContext(js, ctx);
    return win.I18N.idioma;
  };
  assert.equal(idioma(JSON.stringify('es'), 'pt-BR'), 'es');
  assert.equal(idioma(null, 'pt-BR'), 'pt');
  assert.equal(idioma(null, 'es-AR'), 'es');
  assert.equal(idioma(null, 'en-GB'), 'en');
  assert.equal(idioma(null, 'fr-FR'), 'en');
  assert.equal(idioma('lixo{', 'pt-BR'), 'pt', 'armazenamento ilegível cai no navegador');
  assert.equal(idioma(null, undefined), 'en', 'sem navigator (vm, testes antigos): inglês');
});

test('tela: texto de item só por textContent; textos em pt, en e es; i18n só nos próprios elementos', () => {
  for (const arq of [join(PUBLICO, 'mod-portal', 'caixa.js'), join(PUBLICO, 'mod', 'caixa.js')]) {
    assert.ok(existsSync(arq), arq);
    const js = readFileSync(arq, 'utf8');
    // innerHTML só com texto fixo (ícone): nunca com variável ou template com ${}.
    for (const m of js.matchAll(/innerHTML\s*=\s*([^;]+)/g)) assert.match(m[1].trim(), /^'[^'$]*'$/, `${arq}: ${m[0]}`);
    assert.doesNotMatch(js, /insertAdjacentHTML|outerHTML|document\.write/);
    for (const i of ['pt', 'en', 'es']) assert.match(js, new RegExp(`\\b${i}: \\{`), `${arq}: idioma ${i}`);
  }
  const estudio = readFileSync(join(PUBLICO, 'mod', 'caixa.js'), 'utf8');
  assert.match(estudio, /I18N\.aplicar\(\w+\)/); assert.doesNotMatch(estudio, /I18N\.aplicar\(\)/);
  assert.doesNotMatch(readFileSync(join(PUBLICO, 'mod-portal', 'caixa.js'), 'utf8'), /I18N/, 'o portal não carrega i18n.js');
});

// A data do arquivo tem resolução grossa (Linux: tique do kernel). Duas gravações do mesmo tamanho no mesmo tique
// tinham a mesma chave e o cache devolvia o conteúdo velho (o G5 falhava às vezes na VPS).
test('cache da caixa: arquivo regravado logo depois, com o mesmo tamanho, é lido de novo', () => {
  const arq = join(mkdtempSync(join(tmpdir(), 'agy-cache-')), 'x.json');
  const ler = () => cacheado(arq, (f) => readFileSync(f, 'utf8'), null);
  for (let i = 0; i < 300; i++) {
    writeFileSync(arq, `{"v":"a${i % 10}"}`);
    assert.equal(ler(), `{"v":"a${i % 10}"}`);
    writeFileSync(arq, `{"v":"b${i % 10}"}`);
    assert.equal(ler(), `{"v":"b${i % 10}"}`, `rodada ${i}`);
  }
});

// ---------- "Abrir": cada tipo leva a um lugar onde o dono vê o item e age, sem recarregar ----------
const rotasCaixa = () => {
  const ctx = { URLSearchParams };
  vm.runInNewContext(readFileSync(join(PUBLICO, 'caixa-rotas.js'), 'utf8'), ctx);
  return ctx.CaixaRotas;
};

test('abrir: destino de cada tipo da caixa (diálogo, seção e ações)', () => {
  const { destinoDe } = rotasCaixa();
  const d = (i) => JSON.parse(JSON.stringify(destinoDe(i)));
  assert.deepEqual(d({ tipo: 'bloqueada', slug: 'a' }), { modulo: 'item', slug: 'a', acoes: ['retomar', 'orientar'] });
  assert.deepEqual(d({ tipo: 'esgotada', slug: 'a' }), { modulo: 'item', slug: 'a', acoes: ['orientar'] }, 'esgotada: mais tentativas é com o orquestrador');
  assert.deepEqual(d({ tipo: 'spec_por_aprovar', slug: 'a' }), { modulo: 'item', slug: 'a', agente: 'orq', acoes: ['orientar'] });
  assert.deepEqual(d({ tipo: 'pergunta_agente', slug: 'a', titulo: 'dev-1' }), { modulo: 'demanda', slug: 'a', agente: 'dev-1' });
  assert.deepEqual(d({ tipo: 'cota_sem_reserva', slug: 'a', titulo: 'dev-2' }), { modulo: 'time', slug: 'a', agente: 'dev-2' });
  assert.deepEqual(d({ tipo: 'intent_rascunho', slug: 'x', link: '?slug=x&aprovar=1' }), { modulo: 'batedor', secao: 'rascunhos', foco: 'x' }, 'intent de fora: o Aprovar');
  assert.deepEqual(d({ tipo: 'intent_rascunho', slug: 'x', link: '?slug=x' }), { modulo: 'item', slug: null, acoes: ['orientar'] }, 'intent do dono ainda não é demanda');
  assert.deepEqual(d({ tipo: 'rascunho_batedor', slug: 'r' }), { modulo: 'batedor', secao: 'rascunhos', foco: 'r' });
  assert.deepEqual(d({ tipo: 'conferir_entrega', slug: 'c' }), { modulo: 'batedor', secao: 'conferir', foco: 'c' });
  assert.deepEqual(d({ tipo: 'resumo_dia', link: '?resumo=2026-12-03' }), { modulo: 'batedor', secao: 'resumo', foco: '2026-12-03' });
  assert.deepEqual(d({ tipo: 'sugestao', slug: 's', id: 'sugestao:s:ab12:cd' }), { modulo: 'sugestao', slug: 's', foco: 'ab12:cd' }, 'a marca inteira, com ":"');
  assert.deepEqual(d({ tipo: 'entrega_protegida', slug: 'e' }), { modulo: 'freios', secao: 'entregas', foco: 'e' });
  assert.deepEqual(d({ tipo: 'pausa' }), { modulo: 'freios', secao: 'estado' });
  assert.deepEqual(d({ tipo: 'pedido_navegador' }), { modulo: 'navegador' });
  assert.deepEqual(d({ tipo: 'vigia', detalhe: 'x' }), { modulo: 'item', slug: null, acoes: [] });
  assert.deepEqual(d({ tipo: 'tipo_novo', slug: 'z' }), { modulo: 'item', slug: 'z', acoes: [] }, 'tipo desconhecido: diálogo genérico');
  // Todo tipo que as fontes produzem tem destino (nenhum fica sem Abrir).
  for (const tipo of ['pedido_navegador', 'bloqueada', 'esgotada', 'pergunta_agente', 'cota_sem_reserva', 'entrega_protegida', 'spec_por_aprovar', 'intent_rascunho', 'vigia', 'sugestao', 'pausa', 'rascunho_batedor', 'conferir_entrega', 'resumo_dia']) {
    assert.ok(destinoDe({ tipo, slug: 'q', id: `${tipo}:q:m` }).modulo, tipo);
  }
});

test('abrir: a URL leva só ?item=<id>; links antigos ainda abrem; o pedido sai da URL depois de lido', () => {
  const { lerPedido, semPedido, comItem } = rotasCaixa();
  const j = (x) => JSON.parse(JSON.stringify(x));
  assert.deepEqual(j(lerPedido('?item=bloqueada%3Aa%3A2026')), { item: 'bloqueada:a:2026' });
  assert.deepEqual(j(lerPedido('?slug=x&aprovar=1')), { destino: { modulo: 'batedor', secao: 'rascunhos', foco: 'x' } });
  assert.deepEqual(j(lerPedido('?slug=x&conferir=1')), { destino: { modulo: 'batedor', secao: 'conferir', foco: 'x' } });
  assert.deepEqual(j(lerPedido('?resumo=2026-12-03')), { destino: { modulo: 'batedor', secao: 'resumo', foco: '2026-12-03' } });
  assert.equal(lerPedido(''), null); assert.equal(lerPedido('?slug=x'), null, 'só a demanda: o Estúdio já mostra');
  assert.equal(semPedido('?item=a&slug=b&aprovar=1&outro=2'), '?outro=2');
  assert.equal(semPedido('?item=a'), '');
  const u = comItem('?slug=b&conferir=1', 'sugestao:s:ab:cd');
  assert.equal(new URLSearchParams(u).get('item'), 'sugestao:s:ab:cd');
  assert.equal(new URLSearchParams(u).has('conferir'), false);
});

test('abrir: Retomar e Descartar no Estúdio, só com token; sugestão descartada sai da caixa e não volta na próxima revisão', { timeout: 60000 }, async () => {
  limparProjetos();
  process.env.AGY_SDLC_ESTUDIO_REGISTRAR = '0';
  const repo = projeto('acoes');
  demanda(repo, 'parada', 'bloqueado', { motivo: 'team.json sem "run"' });
  demanda(repo, 'gasta', 'esgotado', { motivo: '3 builds' });
  demanda(repo, 'revisada', 'concluido');
  const { gravarSugestoes, listarSugestoes } = await import('../plugin/hub/lib/revisao.mjs');
  gravarSugestoes(repo, 'revisada', 'r1', [{ lente: 'seguranca', texto: 'Indexar crm.rejected em um Map', evidencia: 'src/crm.ts:10' }]);
  const sug = listarSugestoes(repo, 'revisada')[0];
  assert.ok(um(repo, 'sugestao'));
  const { iniciarEstudio } = await import('../plugin/estudio/server.mjs');
  const e = await iniciarEstudio(repo, 0);
  const E = `http://127.0.0.1:${e.porta}`;
  const H = { 'x-estudio-token': e.token, 'content-type': 'application/json' };
  const post = (u, b, h = H) => fetch(`${E}${u}`, { method: 'POST', headers: h, body: JSON.stringify(b) });
  try {
    for (const u of ['/api/caixa/retomar', '/api/caixa/descartar']) assert.equal((await post(u, {}, { 'content-type': 'application/json' })).status, 403, u);
    // Retomar: só bloqueada; esgotada pede mais tentativas (decisão do orquestrador).
    assert.equal((await post('/api/caixa/retomar', { slug: 'gasta' })).status, 409);
    assert.equal((await post('/api/caixa/retomar', { slug: '../x' })).status, 400);
    assert.equal((await post('/api/caixa/retomar', { slug: 'nao-existe' })).status, 404);
    const r = await post('/api/caixa/retomar', { slug: 'parada' });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).estado, 'rodando');
    const p = JSON.parse(readFileSync(join(repo, 'specs', 'parada', 'pipeline.json'), 'utf8'));
    assert.equal(p.estado, 'rodando'); assert.equal(p.motivo, undefined);
    assert.ok(!itensDoProjeto(repo).some((i) => i.tipo === 'bloqueada'), 'retomada sai da caixa');
    assert.equal((await post('/api/caixa/retomar', { slug: 'parada' })).status, 409, 'já rodando');
    // Descartar a sugestão.
    assert.equal((await post('/api/caixa/descartar', { slug: 'revisada', id: 'x' })).status, 404);
    assert.equal((await post('/api/caixa/descartar', { slug: 'revisada', id: sug.id })).status, 200);
    assert.ok(!itensDoProjeto(repo).some((i) => i.tipo === 'sugestao'), 'descartada sai da caixa');
    const lista = await (await fetch(`${E}/api/revisao/sugestoes?slug=revisada`, { headers: H })).json();
    assert.equal(lista.sugestoes[0].descartada, true);
  } finally { e.fechar(); }
  // A revisão seguinte grava as sugestões de novo: a descartada não volta.
  gravarSugestoes(repo, 'revisada', 'r2', [{ lente: 'seguranca', texto: 'Indexar crm.rejected em um Map', evidencia: 'src/crm.ts:10' }, { lente: 'seguranca', texto: 'Outra' }]);
  assert.deepEqual(itensDoProjeto(repo).filter((i) => i.tipo === 'sugestao').map((i) => i.titulo), ['Outra']);
});

test('abrir: Retomar e Descartar são do dono; o orquestrador não chama essas rotas pelo shell', async () => {
  const { comandoDoDono } = await import('../plugin/hooks/dono.mjs');
  for (const c of ['curl -X POST http://127.0.0.1:4710/api/caixa/retomar -d "{\\"slug\\":\\"a\\"}"', 'Invoke-RestMethod -Method Post -Uri http://127.0.0.1:4710/api/caixa/descartar', 'curl -s http://127.0.0.1:4710/api/caixa/visto -d "{}"']) assert.notEqual(comandoDoDono(c), null, c);
  assert.equal(comandoDoDono('node "C:/p/plugin/hub/agy-hub.mjs" retomar parada'), null, 'retomar <slug> pelo hub segue com o orquestrador');
});

test('abrir no portal: item de outro projeto abre o Estúdio dele já no item (?item=<id>), sem o link cru', () => {
  const js = readFileSync(join(PUBLICO, 'mod-portal', 'caixa.js'), 'utf8');
  assert.match(js, /p\.abrir \+ `&item=\$\{encodeURIComponent\(i\.id\)\}`/);
  assert.doesNotMatch(js, /i\.link\.slice/);
  // No Estúdio, o Abrir não recarrega a página: pushState, nunca location.search/href.
  const est = readFileSync(join(PUBLICO, 'mod', 'caixa.js'), 'utf8');
  assert.match(est, /history\.pushState\(/);
  assert.doesNotMatch(est, /location\.(search|href)\s*=|location\.(assign|replace|reload)\(/);
  assert.doesNotMatch(readFileSync(join(PUBLICO, 'mod', 'batedor.js'), 'utf8'), /URLSearchParams\(location\.search\)/, 'o pedido da URL é lido num lugar só (o roteador da caixa)');
});

test('tela: nenhum texto do Estúdio é definido em dois arquivos (I18N.somar recusa e o módulo não carrega)', () => {
  const arqs = ['i18n.js', ...readdirSync(join(PUBLICO, 'mod')).filter((n) => n.endsWith('.js')).map((n) => join('mod', n))];
  const dono = new Map();
  for (const a of arqs) {
    const chaves = new Set([...readFileSync(join(PUBLICO, a), 'utf8').matchAll(/'([a-zA-Z]+\.[\w.]+)':/g)].map((m) => m[1]));
    for (const k of chaves) { assert.ok(!dono.has(k), `${k}: em ${dono.get(k)} e em ${a}`); dono.set(k, a); }
  }
});

test('M1: Retomar respeita os freios: parada (dreno ou agora) → 409 parada; pausa → retoma, mas avisa e não manda o /run', { timeout: 60000 }, async () => {
  limparProjetos();
  process.env.AGY_SDLC_ESTUDIO_REGISTRAR = '0';
  const repo = projeto('freios-retomar');
  demanda(repo, 'a', 'bloqueado', { motivo: 'x' });
  demanda(repo, 'b', 'bloqueado', { motivo: 'y' });
  const { gravarParada, pausar } = await import('../plugin/hub/lib/freios.mjs');
  const { iniciarEstudio } = await import('../plugin/estudio/server.mjs');
  const e = await iniciarEstudio(repo, 0);
  const post = (b) => fetch(`http://127.0.0.1:${e.porta}/api/caixa/retomar`, { method: 'POST', headers: { 'x-estudio-token': e.token, 'content-type': 'application/json' }, body: JSON.stringify(b) });
  const estado = (s) => JSON.parse(readFileSync(join(repo, 'specs', s, 'pipeline.json'), 'utf8')).estado;
  try {
    for (const modo of ['dreno', 'agora']) {
      gravarParada(repo, { modo });
      const r = await post({ slug: 'a' });
      assert.equal(r.status, 409, modo);
      assert.equal((await r.json()).codigo, 'parada');
      assert.equal(estado('a'), 'bloqueado', `${modo}: não retoma`);
      rmSync(join(repo, '.agy-sdlc', 'parada.json'), { force: true });
    }
    pausar(repo, { tipo: 'manual', motivo: 'pausa do dono' });
    const r = await post({ slug: 'b' });
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(estado('b'), 'rodando');
    assert.match(j.pausa, /pausa do dono/);
  } finally { e.fechar(); }
  // A tela: com pausa, avisa (com link para os Freios) e não manda o /run ao orquestrador.
  const { depoisDeRetomar } = rotasCaixa();
  assert.deepEqual(JSON.parse(JSON.stringify(depoisDeRetomar({ ok: true }))), { run: true, aviso: 'caixa.retomada', freios: false });
  assert.deepEqual(JSON.parse(JSON.stringify(depoisDeRetomar({ ok: true, pausa: 'manual' }))), { run: false, aviso: 'caixa.retomadaPausa', freios: true });
  const js = readFileSync(join(PUBLICO, 'mod', 'caixa.js'), 'utf8');
  for (const k of ['caixa.retomadaPausa', 'caixa.abrirFreios', 'caixa.erro.parada']) assert.equal((js.match(new RegExp(`'${k.replace(/\./g, '\.')}':`, 'g')) || []).length, 3, `${k} nos 3 idiomas`);
});

test('B1: rotas do dono pegas mesmo disfarçadas (%XX, /./, //, concatenação de literais); resíduo: montar por variável', async () => {
  const { comandoDoDono, normalizarRota } = await import('../plugin/hooks/dono.mjs');
  const U = 'http://127.0.0.1:4710';
  for (const c of [
    `curl -X POST ${U}/api/caixa/./retomar`, `curl -X POST ${U}/api/caixa%2Fretomar`, `curl ${U}/api%2Fcaixa%2Fdescartar`, `curl ${U}//api//caixa//visto`,
    `curl ${U}/api/%62atedor/rodar`, `curl ${U}/api/./freios/./parar`, `curl ${U}/api/visao/../visao`, `curl ${U}/api/%69ntent/aprovar`,
    `node -e "fetch('${U}/api/'+'cai'+'xa/retomar',{method:'POST'})"`, `node -e "fetch(\\"${U}/api/fr\\" + \\"eios/parar\\")"`,
  ]) assert.notEqual(comandoDoDono(c), null, c);
  assert.equal(normalizarRota("x/api/./cai'+'xa//retomar%2Fy"), 'x/api/caixa/retomar/y');
  // Não pega o que não é rota do dono.
  for (const c of [`curl ${U}/api/caixa`, `curl ${U}/api/demandas`, 'git log --oneline', 'echo 100%']) assert.equal(comandoDoDono(c), null, c);
});

test('B1a: junção com aspas misturadas, crase e template ${\'...\'} também é pega', async () => {
  const { comandoDoDono, normalizarRota } = await import('../plugin/hooks/dono.mjs');
  const U = 'http://127.0.0.1:4710';
  for (const c of [
    `node -e "fetch('${U}/api/cai'+\\"xa/retomar\\")"`, `node -e "fetch('${U}/api/cai'+\`xa/descartar\`)"`,
    `node -e "fetch(\`${U}/api/\${'caixa'}/retomar\`)"`, `node -e "fetch(\`${U}/api/\${"fre" + 'ios'}/parar\`)"`,
  ]) assert.notEqual(comandoDoDono(c), null, c);
  assert.equal(normalizarRota("'/api/cai'+\"xa/retomar\""), "'/api/caixa/retomar\"");
  // Legítimos seguem passando.
  for (const c of [`curl ${U}/api/caixa`, `curl ${U}/api/demandas`, 'git log --oneline', 'echo 100%', `node -e "console.log('a' + 'b')"`, 'node "C:/p/plugin/hub/agy-hub.mjs" retomar parada']) assert.equal(comandoDoDono(c), null, c);
});
