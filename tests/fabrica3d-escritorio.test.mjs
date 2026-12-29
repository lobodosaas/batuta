// Fábrica 3D como escritório: tela dos monitores, freios no SSE, trilha das etapas, mascote voxel, pessoas e momentos.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { demandas, freiosDaTela, grafoDemanda, telaDoAgente } from '../plugin/estudio/modelo.mjs';

const AGORA = Date.parse('2026-12-04T12:00:00Z');
const ev = (seg, e) => ({ t: new Date(AGORA - seg * 1000).toISOString(), ...e });
const RAIZ = 'C:\\proj\\wt\\dev-1';

// ---------- tela do monitor ----------
test('tela: últimos passos da sessão, com a ação segura do balão, sem argumento nem token', () => {
  const lista = [
    ev(90, { tipo: 'inicio', cwd: '/velho' }), ev(80, { tipo: 'passo', ferramenta: 'edit_file', titulo: '/velho/x.js', status: 'completed' }),
    ev(60, { tipo: 'inicio', cwd: RAIZ }),
    ev(50, { tipo: 'passo', ferramenta: 'run_command', titulo: 'npm test --token segredo123 ghp_abcdefghijklmnopqrstuvwxyz0123456789', status: 'in_progress' }),
    ev(49, { tipo: 'passo', ferramenta: 'run_command', titulo: 'npm test --token segredo123', status: 'failed' }),
    ev(40, { tipo: 'passo', ferramenta: 'edit_file', titulo: `${RAIZ}\\src\\app.js`, status: 'completed' }),
    ev(39, { tipo: 'passo', ferramenta: 'edit_file', titulo: `${RAIZ}\\src\\app.js`, status: 'completed' }),
    ev(30, { tipo: 'permissao', decisao: 'negar', regra: 'rm -rf /', alvo: 'rm -rf / --senha=x' }),
    ev(20, { tipo: 'texto', trecho: 'vou pensar com a chave sk-ant-123' }),
    ev(10, { tipo: 'cutucada', motivo: 'parado há 5 min' }), ev(9, { tipo: 'relancado', motivo: 'processo caiu' }),
    ev(5, { tipo: 'erro', fase: 'cota', erro: 'quota reached token=abc' }), ev(4, { tipo: 'erro', fase: 'qualquer coisa', erro: 'x' }),
    ev(1, { tipo: 'passo', ferramenta: 'write', titulo: 'write', status: 'pending' }),
  ];
  const tela = telaDoAgente(lista, 20);
  assert.deepEqual(tela.map((l) => [l.tipo, l.texto, !!l.falhou]), [
    ['rodar', 'Rodar npm test', false], ['rodar', 'Rodar npm test', true], ['editar', 'Editar src/app.js', false],
    ['negado', undefined, false], ['cutucada', undefined, false], ['relancado', undefined, false], ['erro', 'cota', false], ['erro', 'infra', false],
  ], 'sessão anterior, fala, pendente e repetição seguida não entram');
  assert.equal(tela[2].h, new Date(ev(39, {}).t).toTimeString().slice(0, 8), 'repetição seguida só atualiza a hora (no relógio da máquina)');
  const json = JSON.stringify(tela);
  for (const segredo of ['segredo123', 'ghp_', 'rm -rf', 'senha', 'sk-ant', 'abc', 'velho']) assert.ok(!json.includes(segredo), segredo);
  assert.equal(telaDoAgente(lista).length, 6, 'padrão: 6 linhas, as mais novas');
  assert.deepEqual(telaDoAgente([]), []);
});

test('modelo: cada agente leva tela, cutucadas e relançamentos; a lista de demandas diz quem espera o dono', () => {
  const repo = mkdtempSync(join(tmpdir(), 'agy-fab-esc-'));
  const pasta = join(repo, 'specs', 'todo');
  mkdirSync(join(pasta, 'tarefas'), { recursive: true });
  writeFileSync(join(pasta, 'tarefas', 'dev-1.md'), '# dev-1\n');
  writeFileSync(join(pasta, 'pipeline.json'), JSON.stringify({ slug: 'todo', estado: 'rodando', estagio: 'build', estagios: ['build', 'review', 'aprovar'], tentativa_build: 1, historico: [], branch: 'feat/todo', base: 'main', espera_dono: { motivo: 'x' } }));
  writeFileSync(join(pasta, '.lock'), '');
  const base = join(pasta, 'runs', 'build', 'dev-1'); mkdirSync(base, { recursive: true });
  writeFileSync(join(base, 'sessao.json'), '{}');
  writeFileSync(join(base, 'eventos.jsonl'), [ev(60, { tipo: 'inicio', cwd: repo }), ev(50, { tipo: 'cutucada', motivo: 'a' }), ev(40, { tipo: 'relancado', motivo: 'b' }), ev(30, { tipo: 'inicio', cwd: repo }), ev(20, { tipo: 'cutucada', motivo: 'c' }), ev(10, { tipo: 'passo', ferramenta: 'read_file', titulo: join(repo, 'a.md'), status: 'completed' })].map((e) => JSON.stringify(e)).join('\n') + '\n');
  const dev = grafoDemanda(repo, 'todo', AGORA).nos.find((n) => n.id === 'dev-1');
  assert.equal(dev.cutucadas, 2, 'o run inteiro conta, não só a sessão atual'); assert.equal(dev.relancados, 1);
  assert.deepEqual(dev.tela.map((l) => l.tipo), ['cutucada', 'ler']);
  assert.equal(demandas(repo)[0].esperaDono, true);
});

// ---------- freios no SSE ----------
test('freios: nada freado é null; parada, dreno, pausa e área protegida aparecem sem texto livre', () => {
  const repo = mkdtempSync(join(tmpdir(), 'agy-fab-freios-'));
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  assert.equal(freiosDaTela(repo, []), null);
  writeFileSync(join(repo, '.agy-sdlc', 'parada.json'), JSON.stringify({ desde: '2026-12-04T10:00:00Z', modo: 'dreno', motivo: 'fim do dia' }));
  assert.deepEqual(freiosDaTela(repo, []), { parada: { modo: 'dreno' }, pausa: null, protegidas: [] }, 'só o modo: nada de texto ou data do arquivo');
  writeFileSync(join(repo, '.agy-sdlc', 'parada.json'), '{ quebrado');
  assert.equal(freiosDaTela(repo, []).parada.modo, 'parado', 'formato desconhecido: falha fechada');
  writeFileSync(join(repo, '.agy-sdlc', 'parada.json'), JSON.stringify({ modo: 'imediata' }));
  writeFileSync(join(repo, '.agy-sdlc', 'pausa.json'), JSON.stringify({ itens: [{ tipo: 'bloqueios', motivo: '3 bloqueadas', desde: '2026-12-04T09:00:00Z', escopo: 'tudo' }] }));
  const f = freiosDaTela(repo, [{ slug: 'auth', esperaDono: true }, { slug: 'feita', esperaDono: true, entregue: true }, { slug: 'livre' }], AGORA);
  assert.deepEqual(f, { parada: { modo: 'imediata' }, pausa: { tudo: true, tipos: ['bloqueios'] }, protegidas: ['auth'] });
});

test('freios: o SSE do Estúdio manda o campo junto com o grafo', () => {
  const fonte = readFileSync(fileURLToPath(new URL('../plugin/estudio/server.mjs', import.meta.url)), 'utf8');
  assert.match(fonte, /freios: freiosDaTela\(repo, lista\)/);
});

// ---------- cena: trilha, freios, tela e fila no idioma da tela ----------
import { cenaDe, freiosDe, telaNaLingua, trilhaDe } from '../plugin/estudio/public/fabrica/cena.js';
import { TEXTOS } from '../plugin/estudio/public/fabrica/textos.js';
import { buildCom3Devs } from './estado-fake.mjs';
const em = (lingua) => (k, v = {}) => (TEXTOS[lingua][k] ?? k).replace(/\{(\w+)\}/g, (_, x) => v[x] ?? '');

test('trilha: feito, atual e próximo; tentativa que falhou aparece; parada vira "falhou"; entrega no fim', () => {
  const g = { slug: 'todo', estado: 'rodando', estagio: 'review', estagios: ['build', 'review', 'e2e', 'aprovar'], tentativa: 2, entrega: null,
    historico: [{ estagio: 'build', tentativa: 1, resultado: 'fail', motivo: 'verify' }, { estagio: 'build', tentativa: 2, resultado: 'pass' }] };
  const tr = trilhaDe(g);
  assert.deepEqual(tr.etapas.map((e) => [e.id, e.estado, e.tentativas, e.falhas]), [['build', 'feito', 2, 1], ['review', 'atual', 1, 0], ['e2e', 'proximo', 0, 0], ['aprovar', 'proximo', 0, 0], ['entrega', 'proximo', 0, 0]]);
  assert.equal(tr.etapas[0].detalhe, '1 de 2 falharam'); assert.equal(tr.etapas[1].nome, 'revisão');
  assert.equal(trilhaDe({ ...g, estado: 'bloqueado' }).etapas[1].estado, 'falhou');
  assert.ok(trilhaDe({ ...g, estado: 'concluido', entrega: { sha: 'x' } }).etapas.every((e) => e.estado === 'feito'));
  assert.equal(trilhaDe({ slug: null, estagios: [] }), null);
  assert.equal(trilhaDe(g, em('en')).etapas[0].detalhe, '1 of 2 failed');
  assert.equal(trilhaDe(g, em('es')).etapas[0].detalhe, '1 de 2 fallaron');
});

test('freios na cena: dreno é âmbar, parada é vermelho, área protegida pede o dono; a legenda abre com o freio', () => {
  assert.equal(freiosDe(null), null);
  assert.deepEqual(freiosDe({ parada: { modo: 'dreno' }, pausa: null, protegidas: [] }), { titulo: 'Fechando', sub: 'termina o que está em andamento', grave: false, luz: 'ambar', protegidas: [] });
  assert.equal(freiosDe({ parada: { modo: 'imediata' }, protegidas: [] }).luz, 'vermelho');
  assert.equal(freiosDe({ pausa: { tudo: false, tipos: ['limite'] }, protegidas: [] }, em('en')).titulo, 'Deliveries paused');
  const p = freiosDe({ protegidas: ['a', 'b', 'c', 'd'] });
  assert.equal(p.titulo, 'Área protegida'); assert.equal(p.sub, 'só você entrega: a, b, c…'); assert.equal(p.luz, null);
  const e = buildCom3Devs(); e.freios = { parada: { modo: 'parado' }, pausa: null, protegidas: [] };
  const c = cenaDe(e);
  assert.equal(c.freios.titulo, 'Parado'); assert.match(c.legenda, /^Parado, /);
});

test('tela no idioma: ação traduzida, tipos fixos por chave; o orquestrador diz por que espera', () => {
  const tela = [{ h: '10:00:01', tipo: 'editar', texto: 'Editar src/a.js' }, { h: '10:00:02', tipo: 'negado' }, { h: '10:00:03', tipo: 'erro', texto: 'cota' }, { h: '10:00:04', tipo: 'rodar', texto: 'Rodar npm test', falhou: true }];
  assert.deepEqual(telaNaLingua(tela, em('en')).map((l) => l.texto), ['Edit src/a.js', 'Permission denied', 'Quota reached', 'Run npm test']);
  assert.deepEqual(telaNaLingua(tela, em('es')).map((l) => l.texto), ['Editar src/a.js', 'Permiso denegado', 'Cuota agotada', 'Ejecutar npm test']);
  assert.equal(telaNaLingua(tela, em('pt'))[3].falhou, true);
  const e = buildCom3Devs(); const orq = e.grafo.nos.find((n) => n.id === 'orq'); orq.estado = 'aprovando'; e.vez = { vez: 'voce', slug: 'todo' };
  assert.equal(cenaDe(e).agentes.find((a) => a.chave === 'orq').espera, 'todo: sua vez');
  e.nav = { pedido: { id: 1 } }; assert.equal(cenaDe(e, null, em('en')).agentes.find((a) => a.chave === 'orq').espera, 'Asks for the browser');
});

// ---------- mascote ----------
import { CORES_MASCOTE, moldarMascote, retangulosMascote, VOXEL } from '../plugin/estudio/public/fabrica/mascote.js';
import vm from 'node:vm';

test('mascote: mesmos retângulos e cores do mascote do site (grade 12 x 9), com o braço direito à parte', () => {
  const fonte = readFileSync(fileURLToPath(new URL('../site/palco-pixel.js', import.meta.url)), 'utf8');
  const cores = /const TERRA = [^\n]+/.exec(fonte)[0];
  const corpo = /const mascote = \(pisca\) => tela2\(72, 54, \(\) => \{\n([\s\S]*?)\n  \}\);/.exec(fonte)[1];
  const desenho = (pisca) => { const out = []; vm.runInNewContext(`${cores}; ${corpo}`, { r: (x, y, w, h, cor) => out.push([x, y, w, h, String(cor).toLowerCase()]), pisca }); return out; };
  const nosso = (pisca) => retangulosMascote(pisca).filter((r) => r.parte !== 'bracoD').map((r) => [r.x, r.y, r.w, r.h, r.cor.toLowerCase()]);
  for (const pisca of [false, true]) assert.deepEqual(nosso(pisca).sort(), desenho(pisca).sort(), pisca ? 'piscando' : 'aberto');
  const todos = retangulosMascote();
  assert.ok(todos.every((r) => r.x >= 0 && r.x + r.w <= 72 && r.y >= 0 && r.y + r.h <= 54), 'cabe em 12 x 9 pixels de 6');
  const braco = todos.filter((r) => r.parte === 'bracoD'); const esq = todos.filter((r) => r.parte === 'corpo' && r.x === 0);
  assert.deepEqual(braco.map((r) => [72 - r.x - r.w, r.y, r.w, r.h, r.cor]), esq.map((r) => [r.x, r.y, r.w, r.h, r.cor]), 'braço direito espelha o esquerdo');
  assert.equal(CORES_MASCOTE.terra, '#D97757');
});

test('mascote 3D: um pixel do site vira um voxel, centrado e com as peças nas juntas', async () => {
  const THREE = await import('../plugin/estudio/node_modules/three/build/three.module.js');
  const { criarMontador } = await import('../plugin/estudio/public/fabrica/mundo.js');
  const g = moldarMascote(() => criarMontador(THREE), (c) => new THREE.Color(c));
  g.corpo.computeBoundingBox(); const b = g.corpo.boundingBox;
  assert.ok(Math.abs(b.max.y - 8 * VOXEL) < 0.01, 'topo do corpo (a linha de cima da grade é vazia)'); assert.ok(Math.abs(b.max.z - 2 * VOXEL) < 0.01, '4 voxels de fundo'); assert.ok(Math.abs(b.min.y - 3 * VOXEL) < 0.01, 'corpo começa no quadril');
  assert.ok(Math.abs(b.min.x + 6 * VOXEL) < 0.01 && Math.abs(b.max.x - 4 * VOXEL) < 0.02, 'braço esquerdo no corpo, o direito à parte');
  assert.equal(g.pernasX.length, 4); assert.ok(Math.abs(g.altura - 9 * VOXEL) < 1e-9); assert.ok(Math.abs(g.largura - 12 * VOXEL) < 1e-9);
  g.perna.computeBoundingBox(); assert.ok(Math.abs(g.perna.boundingBox.min.y + 2 * VOXEL) < 0.01, 'perna de 2 pixels a partir do quadril');
});

// ---------- pessoas ----------
import { alcance, ALTURA, aparencia, CABELOS, MEDIDAS, moldarPessoa, pose, poseMascote, ROUPAS } from '../plugin/estudio/public/fabrica/equipe.js';

test('pessoas: aparência fixa por chave, variada entre agentes; roupa e acessório pelo papel', () => {
  assert.deepEqual(aparencia('dev-1', 'dev'), aparencia('dev-1', 'dev'));
  const devs = Array.from({ length: 16 }, (_, i) => aparencia(`dev-${i + 1}`, 'dev'));
  assert.ok(new Set(devs.map((a) => a.cabelo)).size >= 3, 'cabelos variam'); assert.ok(new Set(devs.map((a) => a.pele)).size >= 3, 'peles variam');
  assert.ok(new Set(devs.map((a) => a.roupa)).size >= 3, 'cores de roupa variam');
  for (const [papel, r] of Object.entries(ROUPAS)) { const a = aparencia('x', papel); assert.equal(a.peca, r.peca); assert.equal(a.acessorio, r.acessorio); assert.ok(r.cores.includes(a.roupa)); }
  assert.ok(devs.every((a) => CABELOS.includes(a.cabelo)));
  assert.ok(CABELOS.length >= 8, 'mais estilos de cabelo'); assert.ok(devs.every((a) => typeof a.barba === 'boolean'));
  const muitos = Array.from({ length: 60 }, (_, i) => aparencia(`agente-${i}`, 'dev'));
  assert.equal(new Set(muitos.map((a) => a.cabelo)).size, CABELOS.length, 'todo estilo aparece'); assert.ok(muitos.some((a) => a.barba) && muitos.some((a) => !a.barba));
  assert.ok(muitos.every((a) => !a.barba || !['coque', 'rabo', 'longo'].includes(a.cabelo)), 'barba só com cabelo curto');
});

test('pessoas: proporção humana (perto de 6 cabeças), com pescoço, cotovelo e joelho', async () => {
  const M = MEDIDAS;
  assert.ok(Math.abs(M.altura * 1.5 - ALTURA) < 1e-9, 'a altura não mudou: placas, clique e enquadre dependem dela');
  const cabecas = M.altura / M.cabeca; assert.ok(cabecas >= 5.3 && cabecas <= 6.5, `${cabecas.toFixed(2)} cabeças`);
  assert.ok(0 < M.joelho && M.joelho < M.quadril && M.quadril < M.ombro && M.ombro < M.pescoco && M.pescoco < M.altura);
  assert.ok(Math.abs(M.pescoco + M.cabeca - M.altura) < 0.04, 'pescoço + cabeça fecham a altura');
  const ponta = M.ombro - M.braco - M.antebraco - M.mao; assert.ok(ponta > M.joelho && ponta < M.quadril, 'a mão solta chega ao meio da coxa');
  assert.ok(M.ombros > M.pernas * 2, 'ombros mais largos que o quadril');
  // As geometrias batem com as medidas: cada peça nasce na própria junta.
  const THREE = await import('../plugin/estudio/node_modules/three/build/three.module.js');
  const { lerPaleta } = await import('../plugin/estudio/public/fabrica/mundo.js');
  const p = lerPaleta(THREE, () => '');
  for (const papel of Object.keys(ROUPAS)) for (const chave of ['a', 'dev-2', 'x9', 'reviewer']) {
    const g = moldarPessoa(THREE, p, papel, aparencia(chave, papel), p.agy);
    const caixa = (geo) => { geo.computeBoundingBox(); return geo.boundingBox; };
    for (const n of ['bacia', 'corpo', 'cabeca', 'olhos', 'braco', 'antebraco', 'coxa', 'canela', 'caneca']) assert.ok(g[n]?.isBufferGeometry && g[n].attributes.position.count > 0, `${papel}: ${n}`);
    const pe = caixa(g.canela).min.y; assert.ok(Math.abs(pe + M.joelho) < 0.01, `${papel}: a sola fica no chão (${pe.toFixed(3)})`);
    assert.ok(Math.abs(caixa(g.coxa).min.y + (M.quadril - M.joelho)) < 0.09, 'a coxa acaba no joelho');
    const topo = M.pescoco + caixa(g.cabeca).max.y; assert.ok(topo > M.altura - 0.02 && topo < M.altura + 0.09, `${papel}/${chave}: topo da cabeça em ${topo.toFixed(3)}`);
    const mao = caixa(g.antebraco).min.y; assert.ok(Math.abs(mao + M.antebraco + M.mao) < 0.03, 'antebraço e mão');
    assert.ok(caixa(g.corpo).max.x <= M.ombros + 0.03 && caixa(g.corpo).max.x > M.pernas * 2 - 0.02, 'tronco afunilado até os ombros');
    // Sombreamento suave: normais contínuas (o tronco não é facetado).
    assert.ok(g.corpo.attributes.normal.count === g.corpo.attributes.position.count && g.corpo.index.count > g.corpo.attributes.position.count);
    for (const geo of Object.values(g)) geo?.dispose?.();
  }
});

test('animação por estado: digitando, pensando, andando, parado, bloqueado, esperando, concluído, falhou e sentado', () => {
  const f = (status, extra = {}) => pose({ status, papel: 'dev', fase: 0, ...extra }, 1.3);
  const assinatura = (r) => JSON.stringify(Object.values(r).map((x) => x.toFixed(2)));
  const estados = ['trabalhando', 'pensando', 'esperando_voce', 'bloqueado', 'falhou', 'entregou', 'ocioso'].map((s) => assinatura(f(s)));
  assert.equal(new Set(estados).size, 7, 'cada status tem a sua pose');
  assert.notEqual(assinatura(f('ocioso', { andando: true })), assinatura(f('ocioso')));
  const sentado = f('trabalhando', { sentado: true }); assert.ok(sentado.pd < -1.2 && sentado.pe < -1.2 && sentado.y < 0, 'sentado: pernas para a frente e quadril baixo');
  assert.ok(sentado.jd > 1.2 && sentado.je > 1.2, 'sentado: joelho dobrado, canela para baixo');
  assert.ok(sentado.cd > 0.5 && sentado.ce > 0.5, 'digitando: cotovelo dobrado, antebraço sobre a mesa');
  // Digitação: os antebraços se alternam no tempo.
  const tecla = [0, 0.07, 0.14, 0.21, 0.28].map((d) => pose({ status: 'trabalhando', papel: 'dev', fase: 0, sentado: true }, 1 + d));
  assert.ok(new Set(tecla.map((r) => r.cd.toFixed(3))).size > 2 && tecla.some((r) => Math.abs(r.cd - r.ce) > 0.02));
  // Caminhada: o joelho dobra na perna que vai para a frente, uma de cada vez, e os braços balançam ao contrário das pernas.
  const passos = Array.from({ length: 40 }, (_, i) => pose({ status: 'ocioso', papel: 'dev', fase: 0, andando: true }, i * 0.03));
  assert.ok(passos.some((r) => r.jd > 0.6) && passos.some((r) => r.je > 0.6) && passos.every((r) => !(r.jd > 0.6 && r.je > 0.6)));
  assert.ok(passos.every((r) => r.pd * r.dx <= 1e-9), 'braço direito oposto à perna direita');
  // O pé de apoio fica no chão em todo o passo (nem flutua, nem afunda), e o quadril oscila pouco.
  // Em unidades do mundo (a pose é em unidades do boneco, e o mundo multiplica por TAM = ALTURA / altura).
  const TAM = ALTURA / MEDIDAS.altura; const sola = (r, p, j) => TAM * (MEDIDAS.quadril + r.y - alcance(p, j));
  for (const r of passos) { const baixo = Math.min(sola(r, r.pd, r.jd), sola(r, r.pe, r.je)); assert.ok(Math.abs(baixo) < 1e-9, `sola a ${baixo.toFixed(3)} do chão`); assert.ok(r.y * TAM <= 0.05 && r.y * TAM > -0.12, `quadril ${(r.y * TAM).toFixed(3)}`); }
  assert.ok(Math.abs(alcance(0, 0) - MEDIDAS.quadril) < 1e-9, 'perna reta: do quadril ao chão');
  // Nenhuma junta dobra para o lado errado, e nada vira NaN, em nenhum estado.
  for (const status of ['trabalhando', 'pensando', 'esperando_voce', 'bloqueado', 'falhou', 'entregou', 'ocioso']) for (const papel of ['dev', 'reviewer', 'tester', 'document']) for (const extra of [{}, { andando: true }, { sentado: true }, { levando: true }]) for (let t = 0; t < 9; t += 0.37) {
    const r = pose({ status, papel, fase: 3, ...extra }, t);
    assert.ok(Object.values(r).every(Number.isFinite), `${status}/${papel}`); assert.ok(r.cd >= 0 && r.ce >= 0 && r.jd >= 0 && r.je >= 0, `${status}/${papel}: junta ao contrário`);
    assert.ok(r.cd < 2.6 && r.ce < 2.6 && r.jd < 2.4 && r.je < 2.4);
  }
  // Respiração: o peito mexe em quem está vivo na cena. Piscada só com quadros correndo (senão congelaria de olho fechado).
  assert.notEqual(pose({ status: 'trabalhando', papel: 'dev', fase: 0 }, 0.2).resp, pose({ status: 'trabalhando', papel: 'dev', fase: 0 }, 1.4).resp);
  const olhos = (status, extra = {}) => Array.from({ length: 200 }, (_, i) => pose({ status, papel: 'dev', fase: 0, ...extra }, i * 0.05).olhos);
  assert.ok(olhos('trabalhando').some((o) => o < 0.5) && olhos('trabalhando').filter((o) => o < 0.5).length < 20, 'pisca de vez em quando');
  for (const status of ['ocioso', 'entregou', 'bloqueado', 'falhou']) {
    assert.ok(olhos(status).every((o) => o === 1), `${status}: não pisca`);
    // Parado, a pose não depende do relógio (fora a respiração): o quadro que fica na tela é sempre o mesmo.
    const semResp = (t) => { const { resp, ...r } = pose({ status, papel: 'dev', fase: 2 }, t); return r; };
    assert.deepEqual(semResp(0.4), semResp(7.3), status);
    const mm = (t) => poseMascote({ status }, t); assert.deepEqual(mm(0.4), mm(7.3), `mascote ${status}`);
  }
  // Mascote: mesma figura, animação melhor. Anda em diagonal com balanço, olha em volta pensando, pula ao acenar.
  const anda = Array.from({ length: 30 }, (_, i) => poseMascote({ status: 'ocioso', andando: true }, i * 0.03));
  assert.ok(anda.some((r) => r.gz > 0.01) && anda.some((r) => r.gz < -0.01), 'balança ao andar'); assert.ok(anda.every((r) => r.esc > 0.9 && r.esc < 1.1));
  const pensa = Array.from({ length: 80 }, (_, i) => poseMascote({ status: 'pensando' }, i * 0.1));
  assert.ok(new Set(pensa.map((r) => r.olharX.toFixed(3))).size > 5 && pensa.some((r) => r.olharY !== 0), 'olhar que passeia');
  assert.ok(Array.from({ length: 40 }, (_, i) => poseMascote({ status: 'esperando_voce' }, i * 0.05)).some((r) => r.y > 0.03), 'pulinho de quem chama o dono');
  for (const status of ['trabalhando', 'pensando', 'esperando_voce', 'ocioso']) for (let t = 0; t < 9; t += 0.41) assert.ok(Object.values(poseMascote({ status, andando: t > 4 }, t)).every(Number.isFinite));
  const m = (status, extra = {}) => poseMascote({ status, ...extra }, 1.3);
  assert.ok(m('esperando_voce').braco > 1.4, 'mascote acena para o dono'); assert.ok(m('ocioso', { andando: true }).pernas !== 0);
  assert.equal(m('falhou').olhos, 0.17); assert.ok(poseMascote({ status: 'trabalhando' }, 4.25).olhos < 1, 'pisca');
  assert.equal(poseMascote({ status: 'ocioso' }, 4.25).olhos, 1, 'parado não pisca (não há quadros correndo)');
});

// ---------- palco sem WebGL: monitores, momentos, freios e sinais ----------
async function montar({ reduzido = false } = {}) {
  const THREE = await import('../plugin/estudio/node_modules/three/build/three.module.js');
  const { criarMundo, lerPaleta } = await import('../plugin/estudio/public/fabrica/mundo.js');
  const { criarEquipe } = await import('../plugin/estudio/public/fabrica/equipe.js');
  const { criarMovimento } = await import('../plugin/estudio/public/fabrica/movimento.js');
  const pinturas = { n: 0 };
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : k === 'fillText' ? () => { pinturas.n++; } : /Gradient$/.test(String(k)) ? () => ({ addColorStop() {} }) : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
  const paleta = lerPaleta(THREE, () => ''); const mov = criarMovimento({ reduzido });
  return { THREE, pinturas, mov, mundo: criarMundo(THREE, { paleta, idioma: 'pt', novaTela: (width, height) => ({ width, height, getContext: () => ctx }) }), equipe: criarEquipe(THREE, { paleta, mov, reduzido }) };
}
const ag = (chave, estacao, assento, status, extra = {}) => ({ chave, papel: chave.replace(/-\d+$/, ''), motor: chave === 'orq' ? 'Claude' : 'agy', estacao, assento, status, acao: null, noId: chave, tela: [], ...extra });
const cenaCom = (agentes, extra = {}) => ({ demanda: 'd', parada: false, agentes, caixas: [], fila: { total: 0, mostradas: 0, itens: [] }, conserto: [], placar: {}, legenda: '', trilha: null, freios: null, painel: {}, textos: {}, ...extra });

test('monitor: pinta o log do dev da mesa e só repinta quando a tela muda; cursor só com o agente ativo', async () => {
  const { mundo, mov, pinturas } = await montar();
  mov.definirEstacoes({ build: 2 });
  const tela = [{ h: '10:00:00', tipo: 'editar', texto: 'Editar src/a.js' }];
  const c1 = cenaCom([ag('dev-1', 'build', 0, 'trabalhando', { tela }), ag('dev-2', 'build', 1, 'ocioso')]);
  mundo.atualizar(c1, mov.contagens); const depois1 = pinturas.n; assert.ok(depois1 > 0);
  mundo.atualizar(c1, mov.contagens); mundo.atualizar(cenaCom(c1.agentes.map((a) => ({ ...a }))), mov.contagens);
  assert.equal(pinturas.n, depois1, 'mesma tela: nenhum fillText');
  const c2 = cenaCom([ag('dev-1', 'build', 0, 'trabalhando', { tela: [...tela, { h: '10:00:05', tipo: 'rodar', texto: 'Rodar npm test' }] }), c1.agentes[1]]);
  mundo.atualizar(c2, mov.contagens); assert.ok(pinturas.n > depois1, 'linha nova repinta');
  assert.equal(mundo.emLaco, true, 'cursor piscando');
  mundo.atualizar(cenaCom(c2.agentes.map((a) => ({ ...a, status: 'ocioso' }))), mov.contagens); assert.equal(mundo.emLaco, false);
  mundo.destruir();
});

test('freios no escritório: placa na recepção e luz do rack acendem e apagam', async () => {
  const { mundo, mov, THREE } = await montar();
  const achar = () => { const r = {}; mundo.grupo.traverse((o) => { if (o.geometry?.type === 'SphereGeometry' && o.material?.isMeshBasicMaterial && !o.material.map) r.farol = o; if (o.geometry?.parameters?.width === 2.4 && o.geometry?.parameters?.height === 0.9) r.placa = o; }); return r; };
  mundo.atualizar(cenaCom([]), mov.contagens); const { farol, placa } = achar();
  assert.ok(farol && placa); assert.equal(placa.visible, false);
  const cinza = farol.material.color.getHex();
  mundo.atualizar(cenaCom([], { freios: { titulo: 'Parado', sub: 'x', grave: true, luz: 'vermelho', protegidas: [] } }), mov.contagens);
  assert.equal(placa.visible, true); assert.notEqual(farol.material.color.getHex(), cinza);
  mundo.atualizar(cenaCom([], { freios: { titulo: 'Área protegida', sub: 'y', grave: false, luz: null, protegidas: ['a'] } }), mov.contagens);
  assert.equal(placa.visible, true); assert.equal(farol.material.color.getHex(), cinza, 'área protegida não acende o rack');
  mundo.atualizar(cenaCom([]), mov.contagens); assert.equal(placa.visible, false);
  assert.ok(THREE);
});

test('momentos: confete ao entregar e fumaça ao falhar, só na virada; nada com menos movimento', async () => {
  const rodar = (equipe, ms, t0) => { for (let t = t0; t < t0 + ms; t += 33) equipe.passo(33, t); return t0 + ms; };
  const { equipe } = await montar();
  equipe.atualizar(cenaCom([ag('dev-1', 'build', 0, 'entregou'), ag('reviewer', 'revisao', 0, 'trabalhando')]), 0); let t = rodar(equipe, 300, 0);
  assert.equal(equipe.momentos, 0, 'abrir a visão não repete nada');
  equipe.atualizar(cenaCom([ag('dev-1', 'build', 0, 'entregou'), ag('reviewer', 'revisao', 0, 'falhou')]), t); t = rodar(equipe, 66, t);
  assert.equal(equipe.momentos, 1, 'fumaça de quem falhou'); assert.equal(equipe.ativo, true);
  equipe.atualizar(cenaCom([ag('dev-1', 'build', 0, 'trabalhando'), ag('reviewer', 'revisao', 0, 'falhou')]), t); t = rodar(equipe, 66, t);
  equipe.atualizar(cenaCom([ag('dev-1', 'build', 0, 'entregou'), ag('reviewer', 'revisao', 0, 'falhou')]), t); t = rodar(equipe, 66, t);
  assert.equal(equipe.momentos, 2, 'confete de quem entregou');
  rodar(equipe, 2500, t); assert.equal(equipe.momentos, 0, 'somem sozinhos');
  const r = await montar({ reduzido: true });
  r.equipe.atualizar(cenaCom([ag('dev-1', 'build', 0, 'trabalhando')]), 0); rodar(r.equipe, 100, 0);
  r.equipe.atualizar(cenaCom([ag('dev-1', 'build', 0, 'entregou')]), 100); rodar(r.equipe, 100, 100);
  r.equipe.atualizar(cenaCom([ag('dev-1', 'build', 0, 'falhou')]), 200); rodar(r.equipe, 100, 200);
  assert.equal(r.equipe.momentos, 0, 'prefers-reduced-motion: sem confete nem fumaça');
});

test('figuras: orquestrador é o mascote (4 pernas, sem cabeça), hub é o rack, dev senta; o sinal muda com o motivo do bloqueio', async () => {
  const rodar = (equipe, ms, t0) => { for (let t = t0; t < t0 + ms; t += 33) equipe.passo(33, t); return t0 + ms; };
  const { equipe, mov, THREE } = await montar();
  const time = [ag('orq', 'aprovacao', 0, 'ocioso'), ag('hub', 'integracao', 0, 'ocioso'), ag('dev-1', 'build', 0, 'bloqueado', { bloqueadoPor: 'permissao' })];
  equipe.atualizar(cenaCom(time), 0); rodar(equipe, 200, 0);
  const perto = (o, q) => Math.abs(o.position.x - q.x) < 1e-6 && Math.abs(o.position.z - q.z) < 1e-6;
  const raizDe = (chave) => equipe.grupo.children.find((o) => o.isGroup && perto(o, mov.posicao(chave)));
  const pecas = (g) => g.children.filter((o) => o.isMesh);
  const tronco = (chave) => raizDe(chave).children.find((o) => o.isGroup);
  // Mascote: 4 pernas presas à raiz; no tronco, corpo, olhos e braço direito (nenhuma cabeça).
  assert.equal(pecas(raizDe('orq')).length, 4, 'quatro pernas'); assert.equal(pecas(tronco('orq')).length, 3, 'corpo, olhos e braço: sem cabeça');
  // Pessoa: bacia com duas coxas (cada uma com a canela no joelho) e o tronco, que leva corpo, cabeça (com os olhos) e
  // dois braços (cada um com o antebraço no cotovelo).
  const dev = {}; raizDe('dev-1').traverse((o) => { if (o.isMesh) (dev[o.name] ||= []).push(o); });
  for (const [nome, n] of [['bacia', 1], ['corpo', 1], ['cabeca', 1], ['olhos', 1], ['braco', 2], ['antebraco', 2], ['coxa', 2], ['canela', 2]]) assert.equal(dev[nome]?.length, n, nome);
  assert.ok(dev.canela.every((o) => o.parent.name === 'coxa') && dev.antebraco.every((o) => o.parent.name === 'braco') && dev.olhos[0].parent.name === 'cabeca');
  assert.ok(dev.coxa.every((o) => o.parent === dev.bacia[0].parent) && dev.braco.every((o) => o.parent === dev.corpo[0].parent) && dev.corpo[0].parent.parent === dev.bacia[0].parent, 'tronco preso à bacia');
  assert.ok(dev.canela.every((o) => o.rotation.x > 1.2), 'sentado: joelho dobrado');
  // Geometria compartilhada entre os dois lados (custo baixo).
  assert.equal(dev.braco[0].geometry, dev.braco[1].geometry); assert.equal(dev.canela[0].geometry, dev.canela[1].geometry);
  // Rack: sem pernas; gabinete e a fileira de LEDs (material sem luz, que pisca).
  assert.equal(pecas(raizDe('hub')).length, 0); const rack = pecas(tronco('hub'));
  assert.equal(rack.length, 2); assert.ok(rack[1].material instanceof THREE.MeshBasicMaterial, 'LEDs');
  const sinal = () => { const q = mov.posicao('dev-1'); return equipe.grupo.children.find((o) => o.isMesh && perto(o, q) && o.position.y > 2); };
  const geoPermissao = sinal().geometry;
  assert.ok(sinal().visible);
  equipe.atualizar(cenaCom(time.map((a) => (a.chave === 'dev-1' ? { ...a, bloqueadoPor: 'cota' } : a))), 300); rodar(equipe, 100, 300);
  assert.notEqual(sinal().geometry, geoPermissao, 'cadeado vira ampulheta');
  assert.equal(mov.posicao('dev-1').lugar, 'build:0');
});

// ---------- textos e tema ----------
test('textos: chaves novas nos três idiomas, sem sobras do tema musical', () => {
  const chaves = (l) => Object.keys(TEXTOS[l]).sort();
  assert.deepEqual(chaves('en'), chaves('pt')); assert.deepEqual(chaves('es'), chaves('pt'));
  for (const k of ['fab.tela.negado', 'fab.trilha.falhas', 'fab.freio.dreno', 'fab.espera.navegador', 'fab.card.ultimas', 'fab.leg.coordenando']) assert.ok(TEXTOS.pt[k] && TEXTOS.en[k] && TEXTOS.es[k], k);
  assert.ok(!('fab.leg.conduzindo' in TEXTOS.pt));
});

test('nenhuma palavra do tema musical no código do escritório (plugin/estudio/public/fabrica)', () => {
  const pasta = fileURLToPath(new URL('../plugin/estudio/public/fabrica/', import.meta.url));
  const proibidas = /maestro|batuta|piano|partitura|cortina|gongo|metr[oô]nomo|pauta|regente|regendo|p[oó]dio|sinfoni|orquestra[lçs]|m[uú]sica|conduzindo|conducting/i;
  for (const nome of readdirSync(pasta)) {
    const texto = readFileSync(join(pasta, nome), 'utf8');
    const linha = texto.split('\n').findIndex((l) => proibidas.test(l));
    assert.equal(linha, -1, `${nome}:${linha + 1} ${texto.split('\n')[linha]?.match(proibidas)?.[0]}`);
  }
});


// ---------- correções da revisão ----------
const inst = (g) => { const r = []; g.traverse((o) => { if (o.isInstancedMesh) r.push(o); }); return r; };

test('M1: confete e fumaça terminam mesmo com a fábrica parando, e nada sobra na cena', async () => {
  const rodar = (equipe, ms, t0) => { for (let t = t0; t < t0 + ms; t += 33) equipe.passo(33, t); return t0 + ms; };
  const { equipe } = await montar();
  equipe.atualizar(cenaCom([ag('dev-1', 'build', 0, 'trabalhando')]), 0); let t = rodar(equipe, 300, 0);
  equipe.atualizar(cenaCom([ag('dev-1', 'build', 0, 'falhou')], { parada: true }), t); t = rodar(equipe, 66, t);
  assert.equal(equipe.momentos, 1); assert.equal(equipe.ativo, true, 'o laço segue até o momento acabar');
  rodar(equipe, 5000, t);
  assert.equal(equipe.momentos, 0); assert.equal(inst(equipe.grupo).length, 0, 'nenhum InstancedMesh sobrando'); assert.equal(equipe.ativo, false);
});
test('B3: cada fumaça tem o próprio material, descartado quando ela acaba', async () => {
  const rodar = (equipe, ms, t0) => { for (let t = t0; t < t0 + ms; t += 33) equipe.passo(33, t); return t0 + ms; };
  const { equipe } = await montar();
  const dois = (st) => cenaCom([ag('dev-1', 'build', 0, st), ag('dev-2', 'build', 1, st)]);
  equipe.atualizar(dois('trabalhando'), 0); let t = rodar(equipe, 300, 0);
  equipe.atualizar(dois('falhou'), t); t = rodar(equipe, 66, t);
  const mats = inst(equipe.grupo).map((m) => m.material);
  assert.equal(mats.length, 2); assert.notEqual(mats[0], mats[1]);
  const descartados = new Set(); for (const m of mats) m.addEventListener('dispose', () => descartados.add(m));
  rodar(equipe, 3000, t); assert.equal(descartados.size, 2);
});
test('M2: o monitor vazio vem da cena no idioma da tela e repinta ao trocar de idioma', async () => {
  const THREE = await import('../plugin/estudio/node_modules/three/build/three.module.js');
  const { criarMundo, lerPaleta } = await import('../plugin/estudio/public/fabrica/mundo.js');
  const { criarMovimento } = await import('../plugin/estudio/public/fabrica/movimento.js');
  const escritos = [];
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : k === 'fillText' ? (s) => escritos.push(s) : /Gradient$/.test(String(k)) ? () => ({ addColorStop() {} }) : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
  const mundo = criarMundo(THREE, { paleta: lerPaleta(THREE, () => ''), idioma: 'pt', novaTela: (width, height) => ({ width, height, getContext: () => ctx }) });
  const mov = criarMovimento(); mov.definirEstacoes({ build: 1 });
  const dev = [ag('dev-1', 'build', 0, 'ocioso')];
  mundo.atualizar(cenaCom(dev, { textos: { telaVazia: em('pt')('fab.tela.vazia') } }), mov.contagens);
  assert.ok(escritos.includes('Nenhum passo ainda'));
  escritos.length = 0; mundo.atualizar(cenaCom(dev, { textos: { telaVazia: em('es')('fab.tela.vazia') } }), mov.contagens);
  assert.ok(escritos.includes('Sin pasos todavía'), 'troca de idioma repinta');
  assert.equal(cenaDe(buildCom3Devs(), null, em('en')).textos.telaVazia, 'No steps yet');
});
test('B1: só o orquestrador leva o motivo de "esperando você"; os outros ficam com a ação ou o bloqueio', () => {
  const e = buildCom3Devs(); e.vez = { vez: 'voce', slug: 'todo' };
  e.grafo.nos.find((n) => n.id === 'orq').estado = 'atencao'; e.grafo.nos.find((n) => n.id === 'dev-1').estado = 'atencao';
  const c = cenaDe(e);
  assert.equal(c.agentes.find((a) => a.chave === 'orq').espera, 'todo: sua vez');
  const dev = c.agentes.find((a) => a.chave === 'dev-1'); assert.equal(dev.status, 'esperando_voce'); assert.equal('espera' in dev, false);
});
test('B4: hora fora do formato não vai para a tela', () => {
  const tela = telaDoAgente([{ t: 'lixo<script>', tipo: 'inicio', cwd: RAIZ }, { t: 'lixo<script>', tipo: 'cutucada' }, { t: '2026-12-04T10:11:12.000Z', tipo: 'relancado' }]);
  assert.deepEqual(tela.map((l) => l.h), ['', new Date('2026-12-04T10:11:12.000Z').toTimeString().slice(0, 8)]);
});

test('custo dos bonecos: 16 devs e o resto do time cabem no orçamento de malhas, com um material só', async () => {
  const { equipe } = await montar();
  const time = [ag('orq', 'aprovacao', 0, 'ocioso'), ag('hub', 'integracao', 0, 'trabalhando'), ag('reviewer', 'revisao', 0, 'trabalhando'), ag('tester', 'e2e', 0, 'pensando'), ag('document', 'docs', 0, 'ocioso'), ...Array.from({ length: 16 }, (_, i) => ag(`dev-${i + 1}`, 'build', i, 'trabalhando'))];
  equipe.atualizar(cenaCom(time), 0); for (let t = 0; t < 400; t += 33) equipe.passo(33, t);
  const malhas = []; equipe.grupo.traverse((o) => { if (o.isMesh && o.visible) malhas.push(o); });
  // Por pessoa: 13 peças do corpo, até 2 objetos nas mãos, sombra de contato, anel, disco e sinal.
  assert.ok(malhas.length <= 21 * 19, `${malhas.length} malhas`);
  const corpos = malhas.filter((o) => o.castShadow); assert.ok(corpos.length <= 21 * 15, `${corpos.length} malhas com sombra`);
  assert.equal(new Set(corpos.filter((o) => o.name).map((o) => o.material)).size, 1, 'todas as peças de gente no mesmo material');
  equipe.destruir();
});

test('F1: no mundo, quem senta encosta a bacia no assento e ninguém flutua nem afunda o pé (parado e andando)', async () => {
  const { equipe, mov, THREE } = await montar();
  const { bancadas } = await import('../plugin/estudio/public/fabrica/movimento.js');
  const rodar = (ms, t0, cada = () => {}) => { for (let t = t0; t < t0 + ms; t += 33) { equipe.passo(33, t); cada(); } return t0 + ms; };
  const pecas = (chave, nome) => { const q = mov.posicao(chave); const raiz = equipe.grupo.children.find((o) => o.isGroup && Math.abs(o.position.x - q.x) < 1e-6 && Math.abs(o.position.z - q.z) < 1e-6); const r = []; raiz.updateMatrixWorld(true); raiz.traverse((o) => { if (o.isMesh && o.name === nome) r.push(new THREE.Box3().setFromObject(o, true)); }); return r; };
  const sola = (chave) => Math.min(...pecas(chave, 'canela').map((b) => b.min.y));
  const time = [ag('dev-1', 'build', 0, 'trabalhando'), ag('dev-2', 'build', 1, 'bloqueado'), ag('reviewer', 'revisao', 0, 'ocioso'), ag('tester', 'e2e', 0, 'falhou'), ag('document', 'docs', 0, 'trabalhando')];
  equipe.atualizar(cenaCom(time), 0); let t = rodar(600, 0);
  // Sentado: o assento da cadeira fica a 0,54 da escala da baia; a bacia apoia nele (não paira, não atravessa) e os pés chegam ao chão.
  const assento = 0.54 * bancadas(2)[0].escala;
  for (const chave of ['dev-1', 'dev-2']) {
    const bacia = pecas(chave, 'bacia')[0].min.y;
    assert.ok(bacia >= assento - 0.02 && bacia <= assento + 0.03, `${chave}: bacia em ${bacia.toFixed(3)}, assento em ${assento.toFixed(3)}`);
    assert.ok(sola(chave) >= -0.005 && sola(chave) <= 0.04, `${chave}: sola em ${sola(chave).toFixed(3)}`);
    // A placa e o sinal acompanham a cabeça de quem sentou.
    const topo = Math.max(...pecas(chave, 'cabeca').map((b) => b.max.y)); const p = equipe.pontos(chave);
    assert.ok(p.topo.y > topo && p.topo.y - topo < 1.2, `${chave}: placa a ${(p.topo.y - topo).toFixed(2)} da cabeça`);
  }
  // Em pé, parado em qualquer pose: a sola no chão.
  for (const chave of ['reviewer', 'tester', 'document']) assert.ok(Math.abs(sola(chave)) <= 0.012, `${chave}: sola em ${sola(chave).toFixed(3)}`);
  // Andando: em todo quadro o pé de apoio toca o chão.
  equipe.atualizar(cenaCom(time.map((a) => (a.chave === 'reviewer' ? { ...a, estacao: 'docs', assento: 1 } : a))), t);
  const solas = []; t = rodar(2500, t, () => { if (mov.posicao('reviewer')?.andando) solas.push(sola('reviewer')); });
  assert.ok(solas.length > 20, 'andou'); assert.ok(Math.min(...solas) >= -0.02 && Math.max(...solas) <= 0.03, `sola de ${Math.min(...solas).toFixed(3)} a ${Math.max(...solas).toFixed(3)}`);
  equipe.destruir();
});

test('baias pequenas (muitos devs): a cadeira não encolhe com a mesa, e a bacia apoia no assento com 2, 6 e 16 devs', async () => {
  const { ASSENTO } = await import('../plugin/estudio/public/fabrica/mundo.js');
  const { bancadas } = await import('../plugin/estudio/public/fabrica/movimento.js');
  assert.equal(ASSENTO, 0.54);
  for (const n of [2, 6, 16]) {
    const { equipe, mundo, mov, THREE } = await montar();
    const devs = Array.from({ length: n }, (_, i) => ag(`dev-${i + 1}`, 'build', i, i % 3 ? 'trabalhando' : 'bloqueado'));
    equipe.atualizar(cenaCom(devs), 0); mundo.atualizar(cenaCom(devs), mov.contagens); for (let t = 0; t < 600; t += 33) equipe.passo(33, t);
    mundo.grupo.updateMatrixWorld(true); equipe.grupo.updateMatrixWorld(true);
    const cadeiras = []; mundo.grupo.traverse((o) => { if (o.isMesh && o.name === 'cadeira') cadeiras.push(o); });
    assert.equal(cadeiras.length, n, `${n} devs: uma cadeira por baia`);
    const escala = bancadas(n)[0].escala; if (n === 16) assert.ok(escala < 0.9, 'com 16 as baias encolhem');
    const caixaDe = (o) => new THREE.Box3().setFromObject(o, true);
    for (const a of devs) {
      const q = mov.posicao(a.chave); const cadeira = cadeiras.find((c) => { const p = c.getWorldPosition(new THREE.Vector3()); return Math.hypot(p.x - q.x, p.z - q.z) < 0.02; });
      assert.ok(cadeira, `${n} devs, ${a.chave}: cadeira sob o dev`);
      const s = cadeira.getWorldScale(new THREE.Vector3()); assert.ok(Math.abs(s.y - 1) < 1e-9 && Math.abs(s.x - 1) < 1e-9, 'cadeira em tamanho de gente, qualquer que seja a baia');
      // O tampo do assento é a face de cima da peça mais baixa da cadeira que cobre o centro dela: aqui, a altura declarada.
      const raiz = equipe.grupo.children.find((o) => o.isGroup && Math.abs(o.position.x - q.x) < 1e-6 && Math.abs(o.position.z - q.z) < 1e-6);
      let bacia = null; const solas = []; raiz.traverse((o) => { if (o.isMesh && o.name === 'bacia') bacia = caixaDe(o); if (o.isMesh && o.name === 'canela') solas.push(caixaDe(o).min.y); });
      assert.ok(bacia.min.y >= ASSENTO - 0.02 && bacia.min.y <= ASSENTO + 0.03, `${n} devs, ${a.chave}: bacia em ${bacia.min.y.toFixed(3)}`);
      assert.ok(Math.min(...solas) >= -0.005 && Math.min(...solas) <= 0.04, `${n} devs, ${a.chave}: sola em ${Math.min(...solas).toFixed(3)}`);
      const c = caixaDe(cadeira); assert.ok(c.min.y >= -1e-6 && c.max.y > ASSENTO + 0.3 && c.max.y < 1.4, 'cadeira no chão, com encosto');
    }
    equipe.destruir(); mundo.destruir();
  }
});

test('mesas com muitos devs: o tampo fica na altura de sempre, as mãos de quem digita ficam no teclado e o monitor não invade o vizinho (2, 9 e 16 devs)', async () => {
  const { TAMPO } = await import('../plugin/estudio/public/fabrica/mundo.js');
  assert.ok(Math.abs(TAMPO - 0.89) < 1e-9);
  for (const n of [2, 9, 16]) {
    const { equipe, mundo, mov, THREE } = await montar();
    const devs = Array.from({ length: n }, (_, i) => ag(`dev-${i + 1}`, 'build', i, 'trabalhando'));
    equipe.atualizar(cenaCom(devs), 0); mundo.atualizar(cenaCom(devs), mov.contagens); for (let t = 0; t < 700; t += 33) equipe.passo(33, t);
    mundo.grupo.updateMatrixWorld(true); equipe.grupo.updateMatrixWorld(true);
    const caixaDe = (o) => new THREE.Box3().setFromObject(o, true);
    const pegar = (nome) => { const r = []; mundo.grupo.traverse((o) => { if (o.isMesh && o.name === nome) r.push(caixaDe(o)); }); return r; };
    const mesas = pegar('mesa'); const monitores = pegar('monitor'); const cadeiras = pegar('cadeira');
    assert.equal(mesas.length, n); assert.equal(monitores.length, n);
    // F7: o tampo fica na altura de sempre com qualquer aperto. Mede-se a borda da frente da malha da mesa (z local de
    // 0,3 a 0,46), onde só há tampo: mais atrás, teclado, mouse, caneca e papel ficam acima dele (o papel chega a z 0,27).
    let tampos = 0;
    mundo.grupo.traverse((o) => {
      if (!o.isMesh || o.name !== 'mesa') return;
      const p = o.geometry.attributes.position; const v = new THREE.Vector3(); let alto = -Infinity;
      for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); if (v.z < 0.3 || v.z > 0.46) continue; alto = Math.max(alto, v.applyMatrix4(o.matrixWorld).y); }
      assert.ok(Math.abs(alto - TAMPO) <= 0.005, `${n} devs: tampo a ${alto.toFixed(3)}, esperado ${TAMPO}`); tampos++;
    });
    assert.equal(tampos, n);
    const gente = devs.map((a) => { const q = mov.posicao(a.chave); const raiz = equipe.grupo.children.find((o) => o.isGroup && Math.abs(o.position.x - q.x) < 1e-6 && Math.abs(o.position.z - q.z) < 1e-6); const maos = []; raiz.traverse((o) => { if (o.isMesh && o.name === 'antebraco') maos.push(caixaDe(o)); }); return { q, corpo: caixaDe(raiz), maos }; });
    for (let i = 0; i < n; i++) {
      const rot = `${n} devs, baia ${i}`;
      // Tampo na altura de sempre, qualquer que seja o aperto.
      const mesa = mesas.find((m) => m.min.x <= gente[i].q.x + 1 && m.max.x >= gente[i].q.x && Math.abs((m.min.z + m.max.z) / 2 - gente[i].q.z) < 1.2 && m.max.z < gente[i].q.z + 0.3);
      assert.ok(mesa, `${rot}: mesa à frente do dev`);
      // O ponto mais alto da malha da mesa é o suporte do monitor; o tampo é medido pela borda da frente.
      // Mãos: o ponto mais baixo de cada antebraço (a mão) fica sobre a mesa, a até 3 cm do tampo (o teclado tem 3 cm).
      for (const mao of gente[i].maos) {
        assert.ok(mao.min.y >= TAMPO - 0.005 && mao.min.y <= TAMPO + 0.03, `${rot}: mão a ${(mao.min.y - TAMPO).toFixed(3)} do tampo`);
        assert.ok(mao.min.z < mesa.max.z && mao.min.z > mesa.min.z - 0.05, `${rot}: mão sobre a mesa (z ${mao.min.z.toFixed(2)}, mesa ${mesa.min.z.toFixed(2)}..${mesa.max.z.toFixed(2)})`);
      }
      // Monitor: em pé sobre o tampo, e sem atravessar mesa, monitor, cadeira ou gente de outra baia.
      const meu = monitores.reduce((a, b) => (Math.hypot((b.min.x + b.max.x) / 2 - gente[i].q.x, (b.min.z + b.max.z) / 2 - gente[i].q.z) < Math.hypot((a.min.x + a.max.x) / 2 - gente[i].q.x, (a.min.z + a.max.z) / 2 - gente[i].q.z) ? b : a));
      assert.ok(meu.min.y >= TAMPO - 1e-6 && meu.min.y < TAMPO + 0.2, `${rot}: monitor a ${(meu.min.y - TAMPO).toFixed(3)} do tampo`);
      assert.ok(meu.min.x >= mesa.min.x - 0.02 && meu.max.x <= mesa.max.x + 0.02, `${rot}: monitor dentro da largura da mesa`);
      for (const outro of [...monitores, ...mesas, ...cadeiras]) if (outro !== meu && outro !== mesa && Math.hypot((outro.min.x + outro.max.x) / 2 - (mesa.min.x + mesa.max.x) / 2, (outro.min.z + outro.max.z) / 2 - (mesa.min.z + mesa.max.z) / 2) > 1.3) assert.ok(!meu.intersectsBox(outro), `${rot}: monitor atravessa o móvel de outra baia`);
      for (let j = 0; j < n; j++) if (j !== i) assert.ok(!meu.intersectsBox(gente[j].corpo), `${rot}: monitor atravessa o dev ${j + 1}`);
    }
    equipe.destruir(); mundo.destruir();
  }
});

// ---------- sala de jogos (f13) ----------
test('sala de jogos: cada jogo tem a sua pose, animada; sinuca alterna a vez; com o relógio parado a pose é fixa', () => {
  const j = (jogo, lado = 0, t = 1.3, extra = {}) => pose({ status: 'entregou', papel: 'dev', fase: 0, jogo, lado, ...extra }, t);
  const assinatura = (r) => JSON.stringify(Object.entries(r).filter(([k]) => k !== 'resp' && k !== 'olhos').map(([, x]) => x.toFixed(2)));
  const jogos = ['sinuca', 'pingpong', 'toto', 'torcida'].map((g) => assinatura(j(g)));
  assert.equal(new Set([...jogos, assinatura(j(null))]).size, 5, 'cada jogo tem a sua pose, e nenhuma é a de quem só entregou');
  for (const g of ['sinuca', 'pingpong', 'toto', 'torcida']) {
    assert.ok(new Set(Array.from({ length: 30 }, (_, i) => assinatura(j(g, 0, i * 0.13)))).size > 3, `${g} mexe com o tempo`);
    for (let t = 0; t < 9; t += 0.37) for (const lado of [0, 1]) { const r = j(g, lado, t); assert.ok(Object.values(r).every(Number.isFinite), g); assert.ok(r.cd >= 0 && r.ce >= 0 && r.jd >= 0 && r.je >= 0 && r.cd < 2.6 && r.ce < 2.6, `${g}: junta ao contrário`); }
    assert.equal(assinatura(j(g, 0, 0.35)), assinatura(j(g, 0, 0.35)), 'mesmo instante, mesma pose');
  }
  // Sinuca: um tacada (inclinado sobre a mesa), o outro espera em pé; a vez troca com o tempo.
  const quem = (t) => [j('sinuca', 0, t).inc > 0.4, j('sinuca', 1, t).inc > 0.4];
  const vezes = Array.from({ length: 40 }, (_, i) => quem(i * 0.5));
  assert.ok(vezes.every(([a, b]) => a !== b), 'sempre um de cada vez'); assert.ok(vezes.some(([a]) => a) && vezes.some(([, b]) => b), 'a vez troca');
  // Andando, a pose de jogo não vale.
  assert.equal(assinatura(j('toto', 0, 1.3, { andando: true })), assinatura(j(null, 0, 1.3, { andando: true })));
});

test('sala de jogos no cenário: sinuca, ping-pong e totó; a bolinha e as barras só mexem com dupla jogando e nunca parado', async () => {
  const { mundo, mov } = await montar();
  const nomes = new Set(); mundo.grupo.traverse((o) => { if (o.name) nomes.add(o.name); });
  for (const n of ['bolinha', 'barra-toto']) assert.ok(nomes.has(n), n);
  const bolinha = mundo.grupo.getObjectByName('bolinha'); const barra = mundo.grupo.getObjectByName('barra-toto');
  mundo.atualizar({ parada: false, agentes: [], estacoes: [], fila: {}, conserto: [], placar: {} }, mov.contagens);
  const antes = [bolinha.position.x, barra.rotation.z];
  mundo.animar(300, false, new Set()); assert.deepEqual([bolinha.position.x, barra.rotation.z], antes, 'sem dupla, nada mexe'); assert.equal(mundo.emLaco, false);
  mundo.animar(300, false, new Set(['pingpong', 'toto'])); assert.notEqual(bolinha.position.x, antes[0]); assert.notEqual(barra.rotation.z, antes[1]); assert.equal(mundo.emLaco, true);
  mundo.atualizar({ parada: true, agentes: [], estacoes: [], fila: {}, conserto: [], placar: {} }, mov.contagens); assert.equal(mundo.emLaco, false, 'parado não pede quadro');
  const parado = [bolinha.position.x, barra.rotation.z]; mundo.animar(300, false, new Set(['pingpong', 'toto']));
  assert.deepEqual([bolinha.position.x, barra.rotation.z], parado, 'com a fábrica parada, a bolinha e as barras não mexem'); assert.equal(mundo.emLaco, false);
});

test('sala de jogos: nome no piso nos três idiomas', async () => {
  const { NOMES_PISO } = await import('../plugin/estudio/public/fabrica/mundo.js');
  const { ZONAS } = await import('../plugin/estudio/public/fabrica/movimento.js');
  for (const l of ['pt', 'en', 'es']) assert.deepEqual(Object.keys(NOMES_PISO[l]).sort(), Object.keys(ZONAS).sort(), l);
  assert.equal(NOMES_PISO.pt.jogos, 'Sala de jogos');
});

test('aguardando revisão: pose própria sentado na mesa (mãos atrás da cabeça), parada no relógio, sem caneca', () => {
  const f = (status) => JSON.stringify(Object.entries(pose({ status, papel: 'dev', fase: 0, sentado: true }, 1.3)).filter(([k]) => k !== 'resp').map(([, x]) => x.toFixed(2)));
  assert.notEqual(f('aguardando_revisao'), f('ocioso')); assert.notEqual(f('aguardando_revisao'), f('entregou'));
  const r = pose({ status: 'aguardando_revisao', papel: 'dev', fase: 0, sentado: true }, 1.3);
  assert.ok(r.cd < 2.6 && r.ce < 2.6 && Object.values(r).every(Number.isFinite));
  const semResp = (t) => { const { resp, ...x } = pose({ status: 'aguardando_revisao', papel: 'dev', fase: 2 }, t); return x; };
  assert.deepEqual(semResp(0.4), semResp(7.3));
});
