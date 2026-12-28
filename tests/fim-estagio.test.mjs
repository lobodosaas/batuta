// Acordar o orquestrador no fim do estágio e o leitor único de eventos.jsonl.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarLeitorEventos } from '../plugin/estudio/laco-casca.mjs';
import { criarFimEstagio, taskStartedDepois, textoFimEstagio, turnoCodexEncerrado } from '../plugin/estudio/fim-estagio.mjs';

const repoNovo = () => {
  const repo = mkdtempSync(join(tmpdir(), 'agy-fim-estagio-'));
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  return repo;
};
const arqEventos = (repo) => join(repo, '.agy-sdlc', 'eventos.jsonl');
const linha = (obj) => `${JSON.stringify(obj)}\n`;

test('REQ-1: leitor devolve só o que foi acrescentado depois de iniciar', () => {
  const repo = repoNovo();
  writeFileSync(arqEventos(repo), linha({ tipo: 'init', slug: 'a' }));
  const leitor = criarLeitorEventos(repo);
  leitor.iniciar();
  assert.deepEqual(leitor.olhar(), []);
  const fim = { t: '2026-12-19T00:00:00Z', slug: 'a', tipo: 'estagio', estagio: 'build', resultado: 'pass' };
  appendFileSync(arqEventos(repo), linha(fim));
  assert.deepEqual(leitor.olhar(), [fim]);
  assert.deepEqual(leitor.olhar(), [], 'não repete o que já leu');
});

test('REQ-1: linha escrita pela metade fica guardada e vale na leitura seguinte', () => {
  const repo = repoNovo();
  writeFileSync(arqEventos(repo), '');
  const leitor = criarLeitorEventos(repo);
  leitor.iniciar();
  appendFileSync(arqEventos(repo), '{"tipo":"estagio","slug":"a"');
  assert.deepEqual(leitor.olhar(), []);
  const fim = { tipo: 'estagio', slug: 'a', estagio: 'build', resultado: 'pass' };
  appendFileSync(arqEventos(repo), ',"estagio":"build","resultado":"pass"}');
  assert.deepEqual(leitor.olhar(), [], 'ainda sem quebra de linha');
  appendFileSync(arqEventos(repo), '\n');
  assert.deepEqual(leitor.olhar(), [fim]);
  assert.deepEqual(leitor.olhar(), []);
});

test('REQ-1: arquivo truncado recomeça do fim', () => {
  const repo = repoNovo();
  writeFileSync(arqEventos(repo), linha({ tipo: 'init', slug: 'a' }) + linha({ tipo: 'init', slug: 'b' }));
  const leitor = criarLeitorEventos(repo);
  leitor.iniciar();
  writeFileSync(arqEventos(repo), 'x'); // truncou: o que restou é o novo fim
  assert.deepEqual(leitor.olhar(), []);
  const novo = { tipo: 'estagio', slug: 'a', estagio: 'review', resultado: 'fail' };
  appendFileSync(arqEventos(repo), '\n' + linha(novo));
  assert.deepEqual(leitor.olhar(), [novo]);
});

const T0 = Date.parse('2026-12-19T12:00:00Z');
const eventoEstagio = (extra = {}) => ({ t: new Date(T0).toISOString(), slug: 'todo', tipo: 'estagio', estagio: 'build', tentativa: 1, resultado: 'pass', motivo: '', ...extra });

function cenario(extra = {}) {
  let filaEventos = [];
  const env = {
    repo: null,
    relogio: () => T0,
    lerEventos: () => { const x = filaEventos; filaEventos = []; return x; },
    acordar: async (texto) => { env.enviados.push(texto); },
    recusa: () => null,
    harness: () => 'codex',
    team: () => ({ laco: 'orquestrador' }),
    estagioVivo: () => false,
    demanda: (slug) => ({ slug, estado: 'rodando', estagio: 'build', tentativa_build: 1, historico: [], ...(env.demandas[slug] || {}) }),
    vivo: () => true,
    paradoPeloDono: () => false,
    registrar: (o) => { env.registrados.push(o); },
    limparDespertadores: (slugs) => { env.limpos.push(slugs); },
  };
  env.enviados = []; env.registrados = []; env.limpos = []; env.demandas = {};
  Object.assign(env, extra);
  env.eventos = (...lista) => { filaEventos.push(...lista); };
  env.ctl = criarFimEstagio(env);
  return env;
}

test('REQ-2: só entra na fila para laco não hub, harness sem aviso, estágio != aprovar e demanda que existe fora de fase', async () => {
  for (const [nome, extra] of Object.entries({
    'aprovar': { eventos: [eventoEstagio({ estagio: 'aprovar' })] },
    'laco hub': { team: () => ({ laco: 'hub' }), eventos: [eventoEstagio()] },
    'harness com aviso': { harness: () => 'claude', eventos: [eventoEstagio()] },
    'demanda ausente': { demanda: () => null, eventos: [eventoEstagio()] },
    'fase de enxame': { demanda: (slug) => ({ slug, fase_de: 'mae', estado: 'rodando' }), eventos: [eventoEstagio()] },
    'evento não estágio': { eventos: [{ tipo: 'init', slug: 'todo' }] },
  })) {
    const x = cenario(extra);
    x.eventos(...extra.eventos);
    await x.ctl.tocar();
    assert.equal(x.enviados.length, 0, nome);
  }
  for (const [nome, extra] of Object.entries({
    codex: { harness: () => 'codex' },
    agy: { harness: () => 'agy' },
    'laco padrão': { team: () => ({}) },
  })) {
    const x = cenario(extra);
    x.eventos(eventoEstagio());
    await x.ctl.tocar();
    assert.equal(x.enviados.length, 1, nome);
  }
});

test('REQ-3: espera o estágio encerrar, respeita recusa e acumula vários fins numa mensagem só', async () => {
  let rodando = true; let recusa = null;
  const c = cenario({ estagioVivo: () => rodando, recusa: () => recusa });
  c.eventos(eventoEstagio());
  await c.ctl.tocar();
  assert.equal(c.enviados.length, 0, 'estágio ainda rodando');
  rodando = false; recusa = 'ocupado';
  await c.ctl.tocar();
  assert.equal(c.enviados.length, 0, 'terminal ocupado');
  recusa = null;
  await c.ctl.tocar();
  assert.equal(c.enviados.length, 1, 'entregou quando liberou');
  assert.match(c.enviados[0], /estágio build de todo/);
  await c.ctl.tocar();
  assert.equal(c.enviados.length, 1, 'não repete a entrega');

  const multi = cenario();
  multi.eventos(
    eventoEstagio({ slug: 'a', estagio: 'build', resultado: 'fail', motivo: 'antigo' }),
    eventoEstagio({ slug: 'a', estagio: 'review', resultado: 'pass' }),
    eventoEstagio({ slug: 'b', estagio: 'build', resultado: 'pass' }),
  );
  await multi.ctl.tocar();
  assert.equal(multi.enviados.length, 1, 'uma mensagem só');
  assert.match(multi.enviados[0], /estágio review de a terminou: pass/);
  assert.doesNotMatch(multi.enviados[0], /estágio build de a/);
  assert.match(multi.enviados[0], /estágio build de b terminou: pass/);
  assert.equal(multi.enviados[0].split('\n').length, 2, 'uma linha por demanda');
});

test('REQ-3: recusado tenta de novo sozinho em até 5 s', async () => {
  let recusa = 'ocupado';
  const c = cenario({ recusa: () => recusa, intervaloMs: 20 });
  c.ctl.iniciar();
  try {
    c.eventos(eventoEstagio());
    await new Promise((r) => setTimeout(r, 90));
    assert.equal(c.enviados.length, 0);
    recusa = null;
    for (let i = 0; i < 100 && !c.enviados.length; i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal(c.enviados.length, 1);
  } finally { c.ctl.parar(); }
  assert.ok(criarFimEstagio({ repo: null, lerEventos: () => [] }).intervalo <= 5000);
});

test('REQ-4: terminal fechado, parado pelo dono ou parada que bloqueia descarta a fila sem abrir nada', async () => {
  const casos = [
    ['terminal fechado', () => { let fechado = true; return { extra: { vivo: () => !fechado }, libera: () => { fechado = false; } }; }],
    ['parado pelo dono', () => { let parado = true; return { extra: { paradoPeloDono: () => parado }, libera: () => { parado = false; } }; }],
    ['parada geral', () => { let parada = true; return { extra: { paradaBloqueia: () => parada }, libera: () => { parada = false; } }; }],
  ];
  for (const [nome, montar] of casos) {
    const { extra, libera } = montar();
    const c = cenario(extra);
    c.eventos(eventoEstagio());
    await c.ctl.tocar();
    assert.equal(c.enviados.length, 0, nome);
    libera();
    await c.ctl.tocar();
    assert.equal(c.enviados.length, 0, `${nome}: fila descartada, não entrega depois`);
  }
  const repoParado = repoNovo();
  writeFileSync(join(repoParado, '.agy-sdlc', 'parada.json'), JSON.stringify({ desde: new Date(T0).toISOString(), modo: 'parado', motivo: 'x' }));
  const parado = cenario({ repo: repoParado, paradaBloqueia: undefined });
  parado.eventos(eventoEstagio());
  await parado.ctl.tocar();
  assert.equal(parado.enviados.length, 0);
  const repoDreno = repoNovo();
  writeFileSync(join(repoDreno, '.agy-sdlc', 'parada.json'), JSON.stringify({ desde: new Date(T0).toISOString(), modo: 'dreno', motivo: 'x' }));
  const dreno = cenario({ repo: repoDreno, paradaBloqueia: undefined });
  dreno.eventos(eventoEstagio());
  await dreno.ctl.tocar();
  assert.equal(dreno.enviados.length, 1);
});

test('REQ-5: novo estágio ou demanda mudada antes da entrega tira o item da fila', async () => {
  let rodando = false; let recusa = 'ocupado';
  const c = cenario({ estagioVivo: () => rodando, recusa: () => recusa });
  c.eventos(eventoEstagio());
  await c.ctl.tocar();
  assert.equal(c.enviados.length, 0);
  rodando = true; recusa = null;
  await c.ctl.tocar();
  assert.equal(c.enviados.length, 0, 'estágio novo começou: descartou');
  rodando = false;
  await c.ctl.tocar();
  assert.equal(c.enviados.length, 0, 'item não volta');

  let estadoMudou = false;
  const d = cenario({
    recusa: () => (estadoMudou ? null : 'ocupado'),
    demanda: (slug) => ({ slug, estado: estadoMudou ? 'aguardando_aprovacao' : 'rodando', estagio: 'review', tentativa_build: 1, historico: [] }),
  });
  d.eventos(eventoEstagio());
  await d.ctl.tocar();
  assert.equal(d.enviados.length, 0);
  estadoMudou = true;
  await d.ctl.tocar();
  assert.equal(d.enviados.length, 0, 'demanda mudou por outra mão: descartou');
  await d.ctl.tocar();
  assert.equal(d.enviados.length, 0, 'item não volta');
});

test('REQ-6: texto do aviso, com motivo em uma linha de até 200 caracteres quando não é pass', () => {
  assert.equal(
    textoFimEstagio(eventoEstagio({ estagio: 'build', slug: 'x', resultado: 'pass' })),
    '[agy-sdlc · estágio] O estágio build de x terminou: pass. Confira HUB status x e siga o laço.',
  );
  const motivo = `falhou\nporque ${'z'.repeat(300)}`;
  const txt = textoFimEstagio(eventoEstagio({ estagio: 'review', slug: 'x', resultado: 'fail', motivo }));
  assert.match(txt, /^\[agy-sdlc · estágio\] O estágio review de x terminou: fail\. Motivo: /);
  assert.ok(!txt.includes('\n'), 'motivo em uma linha');
  const m = /Motivo: (.*)\. Confira HUB status x/.exec(txt);
  assert.ok(m && m[1].trim().length <= 200, JSON.stringify(txt));
  assert.ok(m[1].includes('falhou porque'));
});

test('REQ-8: um evento por entrega; falha tenta uma vez e depois desiste', async () => {
  const c = cenario();
  c.eventos(eventoEstagio({ slug: 'a' }), eventoEstagio({ slug: 'b' }));
  await c.ctl.tocar();
  const ev = c.registrados.filter((x) => x.tipo === 'orquestrador_acordado_estagio');
  assert.equal(ev.length, 1);
  assert.deepEqual(ev[0].slugs, ['a', 'b']);
  assert.equal(ev[0].resultado, 'enviado');

  let falhas = 1; let chamadas = 0;
  const f = cenario({ acordar: async () => { chamadas++; if (falhas-- > 0) throw new Error('sem terminal'); f.enviados.push('ok'); } });
  f.eventos(eventoEstagio({ slug: 'a' }));
  await f.ctl.tocar();
  assert.equal(chamadas, 1);
  assert.equal(f.enviados.length, 0);
  assert.equal(f.registrados.filter((x) => x.tipo === 'orquestrador_acordado_estagio').length, 0, 'ainda vai tentar de novo');
  await f.ctl.tocar();
  assert.equal(chamadas, 2, 'uma nova tentativa');
  assert.equal(f.enviados.length, 1);
  const ev2 = f.registrados.filter((x) => x.tipo === 'orquestrador_acordado_estagio');
  assert.equal(ev2.length, 1);
  assert.deepEqual(ev2[0].slugs, ['a']);
  assert.equal(ev2[0].resultado, 'enviado');

  let sempreFalha = 0;
  const z = cenario({ acordar: async () => { sempreFalha++; throw new Error('sem terminal'); } });
  z.eventos(eventoEstagio({ slug: 'a' }));
  await z.ctl.tocar();
  await z.ctl.tocar();
  await z.ctl.tocar();
  assert.equal(sempreFalha, 2, 'duas tentativas e desiste');
  const ev3 = z.registrados.filter((x) => x.tipo === 'orquestrador_acordado_estagio');
  assert.equal(ev3.length, 1);
  assert.deepEqual(ev3[0].slugs, ['a']);
  assert.notEqual(ev3[0].resultado, 'enviado');
});

test('REQ-7: entregue a mensagem, tira só os despertadores com nota exatamente "ver stage <slug>"', async () => {
  const repo = repoNovo();
  const agora = new Date(T0).toISOString();
  const arq = join(repo, '.agy-sdlc', 'despertadores.json');
  writeFileSync(arq, JSON.stringify([
    { id: '1', em: agora, nota: 'ver stage todo' },
    { id: '2', em: agora, nota: '  ver stage todo  ' },
    { id: '3', em: agora, nota: 'ver stage outro' },
    { id: '4', em: agora, nota: 'ver stage todo depois' },
    { id: '5', em: agora, nota: 'outra coisa' },
  ]));
  const c = cenario({ repo, limparDespertadores: undefined });
  c.eventos(eventoEstagio({ slug: 'todo' }));
  await c.ctl.tocar();
  assert.equal(c.enviados.length, 1);
  assert.deepEqual(JSON.parse(readFileSync(arq, 'utf8')).map((d) => d.id).sort(), ['3', '4', '5']);

  // falha do envio não remove despertador
  const repo2 = repoNovo();
  const arq2 = join(repo2, '.agy-sdlc', 'despertadores.json');
  writeFileSync(arq2, JSON.stringify([{ id: '1', em: agora, nota: 'ver stage todo' }]));
  const f = cenario({ repo: repo2, limparDespertadores: undefined, acordar: async () => { throw new Error('sem terminal'); } });
  f.eventos(eventoEstagio({ slug: 'todo' }));
  await f.ctl.tocar();
  assert.equal(JSON.parse(readFileSync(arq2, 'utf8')).length, 1);
});

test('REQ-9: server.mjs só inicia o fim-estagio fora do modo de teste', () => {
  const src = readFileSync(new URL('../plugin/estudio/server.mjs', import.meta.url), 'utf8');
  assert.match(src, /if \(!modoTeste\(\)\) fimEstagio\.iniciar\(\);/);
});

const esperarAte = async (cond, oque, ms = 45000) => {
  const fim = Date.now() + ms;
  while (Date.now() < fim) {
    if (cond()) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`esperei ${ms} ms e não aconteceu: ${oque}`);
};

async function estudioFimE2E({ team, envExtra = {}, pipeline = {}, codexScript = null }) {
  const base = mkdtempSync(join(tmpdir(), 'agy-fim-e2e-'));
  const casa = join(base, 'casa'); mkdirSync(casa, { recursive: true });
  const kit = join(base, 'kit'); mkdirSync(kit, { recursive: true });
  const auth = join(base, 'auth.json'); writeFileSync(auth, 'conteudo-de-teste');
  const repo = join(base, 'repo'); mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  mkdirSync(join(repo, 'specs', 'todo'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ pr_base: 'main', verify: { cmd: '' }, ...team }));
  writeFileSync(join(repo, 'specs', 'todo', 'pipeline.json'), JSON.stringify({
    slug: 'todo', adw: 'hotfix', estado: 'rodando', estagio: 'build', tentativa_build: 1,
    estagios: ['build', 'review', 'aprovar'], historico: [], base: 'main', atualizado: new Date().toISOString(), ...pipeline,
  }));
  const recebido = join(base, 'recebido.txt');
  const fakeCodex = join(base, 'codex-falso.mjs');
  writeFileSync(fakeCodex, codexScript ? codexScript(recebido) : `import { appendFileSync } from 'node:fs';
process.stdout.write(${JSON.stringify('OpenAI Codex\n\u203a Ask Codex to do anything\n? for shortcuts\n')});
process.stdin.setRawMode?.(true);
process.stdin.resume();
process.stdin.on('data', (d) => appendFileSync(${JSON.stringify(recebido)}, d));
setInterval(() => {}, 1000);
`);
  const salvo = {};
  const novo = {
    HOME: casa, USERPROFILE: casa, CLAUDE_KIT_HOME: kit, AGY_SDLC_CODEX_AUTH: auth,
    AGY_SDLC_CODEX_BIN: `${process.execPath}|${fakeCodex}`,
    AGY_SDLC_ESTUDIO_REGISTRAR: '0', AGY_SDLC_CODEX_SANDBOX: 'ok', AGY_SDLC_FIM_ESTAGIO_MS: '100',
    AGY_ESTUDIO_MODO_TESTE: '',
    ...envExtra,
  };
  for (const [k, v] of Object.entries(novo)) { salvo[k] = process.env[k]; process.env[k] = v; }
  const { iniciarEstudio } = await import('../plugin/estudio/server.mjs');
  const e = await iniciarEstudio(repo, 0);
  const ptys = new Set();
  const iniciarOrq = e.orq.iniciar.bind(e.orq);
  e.orq.iniciar = () => { iniciarOrq(); if (e.orq.proc) ptys.add(e.orq.proc); };
  const H = { 'x-estudio-token': e.token, 'content-type': 'application/json', connection: 'close' };
  const url = `http://127.0.0.1:${e.porta}`;
  const ler = (rel) => { try { return readFileSync(join(repo, '.agy-sdlc', rel), 'utf8'); } catch { return ''; } };
  const jsonl = (rel) => ler(rel).split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  return {
    base, repo, e, H, url, recebido, ler, jsonl,
    texto: () => { try { return readFileSync(recebido, 'utf8'); } catch { return ''; } },
    async fim() {
      try { await fetch(`${url}/api/orq/parar`, { method: 'POST', headers: H, body: '{}' }); } catch { /* já parou */ }
      await new Promise((ok) => setTimeout(ok, 300));
      try { e.orq?.parar?.(); } catch { /* já parou */ }
      try { e.fechar(); e.srv?.closeAllConnections?.(); } catch { /* fechando */ }
      await new Promise((ok) => setTimeout(ok, 500));
      for (const p of ptys) { try { p.kill?.(); } catch { /* já saiu */ } }
      for (const [k, v] of Object.entries(salvo)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
      try { rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* temp */ }
    },
  };
}

test('REQ-11: ponta a ponta com Codex falso manda uma mensagem quando o estágio termina; com laco hub nenhuma por este caminho', { timeout: 90000 }, async () => {
  const s = await estudioFimE2E({ team: { laco: 'orquestrador', orquestrador: { motor: 'codex' } } });
  try {
    s.e.orq.iniciar();
    await esperarAte(() => s.e.orq.saidaRecente().includes('Ask Codex to do anything'), 'prompt do Codex falso');
    await new Promise((r) => setTimeout(r, 200));
    appendFileSync(join(s.repo, '.agy-sdlc', 'eventos.jsonl'), JSON.stringify(eventoEstagio()) + '\n');
    const esperado = '[agy-sdlc · estágio] O estágio build de todo terminou: pass. Confira HUB status todo e siga o laço.';
    await esperarAte(() => s.texto().includes(esperado), 'mensagem no Codex falso', 30000);
    await esperarAte(() => s.jsonl('eventos.jsonl').filter((x) => x.tipo === 'orquestrador_acordado_estagio').length === 1, 'evento orquestrador_acordado_estagio', 15000);
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(s.texto().split(esperado).length - 1, 1, 'uma única mensagem');
    const evs = s.jsonl('eventos.jsonl').filter((x) => x.tipo === 'orquestrador_acordado_estagio');
    assert.equal(evs.length, 1);
    assert.deepEqual(evs[0].slugs, ['todo']);
    assert.equal(evs[0].resultado, 'enviado');
  } finally { await s.fim(); }

  const h = await estudioFimE2E({ team: { laco: 'hub', orquestrador: { motor: 'codex' } }, pipeline: { estagio: 'custom' } });
  try {
    h.e.orq.iniciar();
    await esperarAte(() => h.e.orq.saidaRecente().includes('Ask Codex to do anything'), 'prompt do Codex falso (hub)');
    await new Promise((r) => setTimeout(r, 200));
    appendFileSync(join(h.repo, '.agy-sdlc', 'eventos.jsonl'), JSON.stringify(eventoEstagio()) + '\n');
    await new Promise((r) => setTimeout(r, 1500));
    assert.ok(!h.texto().includes('[agy-sdlc · estágio]'), 'com laco hub o fim-estagio não manda nada');
    assert.equal(h.jsonl('eventos.jsonl').filter((x) => x.tipo === 'orquestrador_acordado_estagio').length, 0);
  } finally { await h.fim(); }

  const m = await estudioFimE2E({ team: { laco: 'orquestrador', orquestrador: { motor: 'codex' } }, envExtra: { AGY_ESTUDIO_MODO_TESTE: '1' } });
  try {
    m.e.orq.iniciar();
    await new Promise((r) => setTimeout(r, 800));
    appendFileSync(join(m.repo, '.agy-sdlc', 'eventos.jsonl'), JSON.stringify(eventoEstagio()) + '\n');
    await new Promise((r) => setTimeout(r, 1500));
    assert.ok(!m.texto().includes('[agy-sdlc · estágio]'), 'no modo de teste não roda');
    assert.equal(m.jsonl('eventos.jsonl').filter((x) => x.tipo === 'orquestrador_acordado_estagio').length, 0);
  } finally { await m.fim(); }
});


test('REQ-5: leitura que corta um caractere acentuado no meio não estraga o texto', () => {
  const repo = repoNovo();
  writeFileSync(arqEventos(repo), '');
  const leitor = criarLeitorEventos(repo);
  leitor.iniciar();
  const alvo = { tipo: 'estagio', slug: 'x', estagio: 'build', resultado: 'fail', motivo: 'estágio' };
  const bytes = Buffer.from(JSON.stringify(alvo) + '\n', 'utf8');
  const corte = bytes.indexOf(Buffer.from('á', 'utf8')) + 1;
  appendFileSync(arqEventos(repo), bytes.subarray(0, corte));
  assert.deepEqual(leitor.olhar(), []);
  appendFileSync(arqEventos(repo), bytes.subarray(corte));
  assert.deepEqual(leitor.olhar(), [alvo]);
  assert.equal(leitor.olhar().length, 0);
});

test('REQ-6: o fechar do Estúdio também para o fimEstagio', () => {
  const src = readFileSync(new URL('../plugin/estudio/server.mjs', import.meta.url), 'utf8');
  assert.match(src, /fechar: \(\) => \{[^}]*laco\.parar\(\);[^}]*fimEstagio\.parar\(\);/);
});

const linhaTurno = (tipo, t) => JSON.stringify({ timestamp: new Date(t).toISOString(), type: 'event_msg', payload: { type: tipo, turn_id: 't1' } });
const rolloutDe = (...turnos) => turnos.map(([tipo, t]) => linhaTurno(tipo, t)).join('\n');

test('REQ-1/2/4: helpers do rollout Codex são pequenos e testáveis', () => {
  assert.equal(turnoCodexEncerrado('codex', () => rolloutDe(['task_complete', T0])), true);
  assert.equal(turnoCodexEncerrado('codex', () => rolloutDe(['turn_aborted', T0])), true);
  assert.equal(turnoCodexEncerrado('codex', () => rolloutDe(['task_started', T0])), false);
  assert.equal(turnoCodexEncerrado('codex', () => null), false);
  assert.equal(turnoCodexEncerrado('codex', () => 'lixo' + String.fromCharCode(10) + '{'), false);
  assert.equal(turnoCodexEncerrado('codex', () => { throw new Error('sem disco'); }), false);
  assert.equal(turnoCodexEncerrado('claude', () => rolloutDe(['task_complete', T0])), false);
  assert.equal(turnoCodexEncerrado('agy', () => rolloutDe(['task_complete', T0])), false);
  assert.equal(taskStartedDepois(() => rolloutDe(['task_started', T0 + 1]), T0), true);
  assert.equal(taskStartedDepois(() => rolloutDe(['task_started', T0]), T0), false);
  assert.equal(taskStartedDepois(() => rolloutDe(['task_complete', T0 + 1]), T0), false);
  assert.equal(taskStartedDepois(() => null, T0), false);
});

test('REQ-1: Codex com turno encerrado no rollout fura só o ocupado; outras recusas continuam valendo', async () => {
  const completo = rolloutDe(['task_complete', T0 - 5000]);
  const recusaSimulada = (depois = null) => (opcoes = {}) => (opcoes && opcoes.ignorarOcupado ? depois : 'ocupado');
  for (const tipo of ['task_complete', 'turn_aborted']) {
    const rollout = rolloutDe([tipo, T0 - 5000]);
    const c = cenario({ recusa: recusaSimulada(), lerRollout: () => rollout });
    c.eventos(eventoEstagio());
    await c.ctl.tocar();
    assert.equal(c.enviados.length, 1, tipo);
    assert.equal(c.enviados[0], '[agy-sdlc · estágio] O estágio build de todo terminou: pass. Confira HUB status todo e siga o laço.');
  }
  for (const motivo of ['pergunta', 'teto', 'troca', 'envio', 'digitando']) {
    const c = cenario({
      recusa: motivo === 'troca' || motivo === 'envio' || motivo === 'digitando'
        ? () => motivo
        : recusaSimulada(motivo),
      lerRollout: () => completo,
    });
    c.eventos(eventoEstagio());
    await c.ctl.tocar();
    assert.equal(c.enviados.length, 0, motivo);
    assert.equal(c.enviados.length, 0, `${motivo}: não passa por cima`);
  }
  const parado = cenario({ recusa: recusaSimulada(), lerRollout: () => completo, paradoPeloDono: () => true });
  parado.eventos(eventoEstagio());
  await parado.ctl.tocar();
  assert.equal(parado.enviados.length, 0, 'parado pelo dono descarta');
});

test('REQ-2: sem rollout, ilegível, task_started por último ou outro harness mantém ocupado', async () => {
  const casos = [
    ['sem rollout', { lerRollout: () => null }],
    ['rollout vazio', { lerRollout: () => '' }],
    ['rollout ilegível', { lerRollout: () => 'isto não é json\n{' }],
    ['task_started por último', { lerRollout: () => rolloutDe(['task_complete', T0 - 9000], ['task_started', T0 - 1000]) }],
    ['outro harness', { harness: () => 'claude', lerRollout: () => rolloutDe(['task_complete', T0 - 5000]) }],
    ['agy', { harness: () => 'agy', lerRollout: () => rolloutDe(['task_complete', T0 - 5000]) }],
  ];
  for (const [nome, extra] of casos) {
    let comOpcao = 0;
    const c = cenario({
      ...extra,
      recusa: (opcoes) => { if (opcoes && opcoes.ignorarOcupado) comOpcao++; return 'ocupado'; },
    });
    c.eventos(eventoEstagio());
    await c.ctl.tocar();
    assert.equal(c.enviados.length, 0, nome);
    assert.equal(comOpcao, 0, `${nome}: não tenta ignorar o ocupado`);
  }
});

test('REQ-4: segundo fim logo depois do envio espera task_started mais novo ou 10 s', async () => {
  let agora = T0; let rollout = rolloutDe(['task_complete', T0 - 5000]); let recusa = null;
  const c = cenario({ relogio: () => agora, recusa: () => recusa, lerRollout: () => rollout });
  c.eventos(eventoEstagio({ slug: 'a' }));
  await c.ctl.tocar();
  assert.equal(c.enviados.length, 1);
  c.eventos(eventoEstagio({ slug: 'b' }));
  await c.ctl.tocar();
  assert.equal(c.enviados.length, 1, 'não cola por cima antes do task_started');
  agora = T0 + 9000;
  await c.ctl.tocar();
  assert.equal(c.enviados.length, 1, 'ainda dentro dos 10 s');
  agora = T0 + 10000;
  await c.ctl.tocar();
  assert.equal(c.enviados.length, 2, 'passados 10 s segue');

  // task_started mais novo que o envio libera antes dos 10 s
  let agora2 = T0; let rollout2 = rolloutDe(['task_complete', T0 - 5000]);
  const d = cenario({ relogio: () => agora2, recusa: () => null, lerRollout: () => rollout2 });
  d.eventos(eventoEstagio({ slug: 'a' }));
  await d.ctl.tocar();
  assert.equal(d.enviados.length, 1);
  d.eventos(eventoEstagio({ slug: 'b' }));
  await d.ctl.tocar();
  assert.equal(d.enviados.length, 1);
  rollout2 = rolloutDe(['task_complete', T0 - 5000], ['task_started', T0 - 1000]);
  agora2 = T0 + 2000;
  await d.ctl.tocar();
  assert.equal(d.enviados.length, 1, 'task_started anterior ao envio não vale');
  rollout2 = rolloutDe(['task_complete', T0 - 5000], ['task_started', T0 + 1000]);
  await d.ctl.tocar();
  assert.equal(d.enviados.length, 2, 'task_started mais novo que o envio libera');
});

const codexOcupadoComRollout = (recebido, rollout) => `import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const dir = join(process.env.CODEX_HOME, 'sessions', '2026', '12', '19');
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'rollout-2026-12-19T12-00-00-t1.jsonl'), ${JSON.stringify(rollout)});
process.stdout.write(${JSON.stringify('OpenAI Codex\n\u203a Ask Codex to do anything\n? for shortcuts\n\u2022 Working (0s \u2022 esc to interrupt)\n')});
process.stdin.setRawMode?.(true);
process.stdin.resume();
process.stdin.on('data', (d) => appendFileSync(${JSON.stringify(recebido)}, d));
setInterval(() => {}, 1000);
`;

test('REQ-8: Codex falso com "esc to interrupt" e rollout task_complete recebe em <10 s; com task_started por último não', { timeout: 90000 }, async () => {
  const completo = rolloutDe(['task_complete', Date.now() - 5000]);
  const s = await estudioFimE2E({ team: { laco: 'orquestrador', orquestrador: { motor: 'codex' } }, codexScript: (recebido) => codexOcupadoComRollout(recebido, completo) });
  try {
    s.e.orq.iniciar();
    await esperarAte(() => s.e.orq.saidaRecente().includes('esc to interrupt'), 'fluxo ocupado do Codex falso');
    await new Promise((r) => setTimeout(r, 200));
    const t0 = Date.now();
    appendFileSync(join(s.repo, '.agy-sdlc', 'eventos.jsonl'), JSON.stringify(eventoEstagio()) + '\n');
    const esperado = '[agy-sdlc · estágio] O estágio build de todo terminou: pass. Confira HUB status todo e siga o laço.';
    await esperarAte(() => s.texto().includes(esperado), 'mensagem com turno encerrado no rollout', 10000);
    assert.ok(Date.now() - t0 < 10000, `chegou em ${Date.now() - t0} ms`);
  } finally { await s.fim(); }

  const aberto = rolloutDe(['task_complete', Date.now() - 5000], ['task_started', Date.now() - 1000]);
  const x = await estudioFimE2E({ team: { laco: 'orquestrador', orquestrador: { motor: 'codex' } }, codexScript: (recebido) => codexOcupadoComRollout(recebido, aberto) });
  try {
    x.e.orq.iniciar();
    await esperarAte(() => x.e.orq.saidaRecente().includes('esc to interrupt'), 'fluxo ocupado do Codex falso (aberto)');
    await new Promise((r) => setTimeout(r, 200));
    appendFileSync(join(x.repo, '.agy-sdlc', 'eventos.jsonl'), JSON.stringify(eventoEstagio()) + '\n');
    await new Promise((r) => setTimeout(r, 3000));
    assert.ok(!x.texto().includes('[agy-sdlc · estágio]'), 'turno aberto: não cola');
    assert.equal(x.jsonl('eventos.jsonl').filter((e) => e.tipo === 'orquestrador_acordado_estagio').length, 0);
  } finally { await x.fim(); }
});

// Visto no projeto de teste com o Codex no comando: cada passo do plano (produto, arquiteto) deixava um ou dois minutos parados.
test('plano: o fim do produto e o do arquiteto acordam quem não tem aviso, sem demanda aberta e nos dois modos de laço', async () => {
  const fim = (extra) => ({ t: new Date(T0).toISOString(), slug: 'nova', ...extra });
  for (const [ev, texto] of [
    [fim({ tipo: 'stories_produto', ok: true }), /O produto escreveu as stories de nova\. Leia com hub_plano \(acao "resultado"\)/],
    [fim({ tipo: 'stories_produto', ok: false, erro: 'cota' }), /não entregou as stories de nova\. Motivo: cota\./],
    [fim({ tipo: 'plano_conferido', ok: true }), /O arquiteto aprovou o plano de nova\./],
    [fim({ tipo: 'plano_conferido', ok: false, conflitos: 2 }), /não passou: 2 conflito\(s\)\./],
  ]) for (const laco of ['orquestrador', 'hub']) {
    const x = cenario({ demanda: () => null, team: () => ({ laco }), harness: () => 'codex' });
    x.eventos(ev);
    await x.ctl.tocar();
    assert.equal(x.enviados.length, 1);
    assert.match(String(x.enviados[0]?.texto ?? x.enviados[0]), texto);
    await x.ctl.tocar();
    assert.equal(x.enviados.length, 1, 'uma vez só');
  }
  const claude = cenario({ demanda: () => null, harness: () => 'claude' });
  claude.eventos(fim({ tipo: 'plano_conferido', ok: true }));
  await claude.ctl.tocar();
  assert.equal(claude.enviados.length, 0, 'o Claude Code já recebe o aviso do próprio terminal');
});

test('plano: a mensagem tira o despertador "ver plano <slug>"', async () => {
  const repo = repoNovo();
  const arq = join(repo, '.agy-sdlc', 'despertadores.json');
  const agora = new Date(T0).toISOString();
  writeFileSync(arq, JSON.stringify([{ id: '1', em: agora, nota: 'ver plano nova' }, { id: '2', em: agora, nota: 'ver plano outra' }]));
  const c = cenario({ repo, limparDespertadores: undefined, demanda: () => null });
  c.eventos({ t: agora, tipo: 'plano_conferido', slug: 'nova', ok: true });
  await c.ctl.tocar();
  assert.deepEqual(JSON.parse(readFileSync(arq, 'utf8')).map((d) => d.id), ['2']);
});

// Visto no projeto de teste: com duas demandas em paralelo, o teto de 6 avisos em 10 min deixou as duas paradas por 5 minutos.
test('fim de estágio não entra no teto de avisos: sete seguidos, sete mensagens', { timeout: 120000 }, async () => {
  // Antigravity falso: no Codex o envio seguinte espera o rollout, e o teste levaria mais de um minuto. Depois do Enter a caixa volta vazia.
  const falso = join(mkdtempSync(join(tmpdir(), 'agy-falso-')), 'agy.mjs');
  writeFileSync(falso, `const caixa = ${JSON.stringify('\n────\n>\n────\n? for shortcuts\n')};
process.stdout.write(caixa); process.stdin.setRawMode?.(true); process.stdin.resume();
process.stdin.on('data', (d) => { if (String(d).endsWith('\\r')) process.stdout.write(caixa); });
setInterval(() => {}, 1000);
`);
  const s = await estudioFimE2E({ team: { laco: 'orquestrador', orquestrador: { motor: 'agy' } }, envExtra: { AGY_SDLC_AGY_BIN: `${process.execPath}|${falso}` } });
  const acordadas = () => s.jsonl('eventos.jsonl').filter((x) => x.tipo === 'orquestrador_acordado_estagio' && x.resultado === 'enviado').length;
  try {
    s.e.orq.iniciar();
    await esperarAte(() => s.e.orq.saidaRecente().includes('? for shortcuts'), 'tela do Antigravity falso');
    await new Promise((r) => setTimeout(r, 200));
    for (let n = 1; n <= 7; n++) {
      appendFileSync(join(s.repo, '.agy-sdlc', 'eventos.jsonl'), JSON.stringify(eventoEstagio()) + '\n');
      await esperarAte(() => acordadas() === n, `aviso ${n} de 7`, 20000);
    }
  } finally { await s.fim(); }
});
