// Caixa de início do orquestrador: textos, perfis por harness, rótulo do papel e ligação no Estúdio.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const AQUI = dirname(fileURLToPath(import.meta.url));
const PUB = join(AQUI, '..', 'plugin', 'estudio', 'public');
const ler = (nome) => readFileSync(join(PUB, nome), 'utf8');

function idiomas() {
  const win = { dispatchEvent() {} };
  vm.runInNewContext(ler('i18n.js'), { window: win, document: { documentElement: {}, querySelectorAll: () => [] }, localStorage: { getItem: () => null, setItem() {} }, CustomEvent: class {} });
  return win.I18N;
}

function inicio() {
  const ctx = { window: {} };
  vm.runInNewContext(ler('inicio-orq.js'), ctx);
  return ctx.window.InicioOrq;
}

test('REQ-1: o botão usa uma chave com {harness} e o nome do harness efetivo nos três idiomas', () => {
  const I = idiomas();
  const esperado = {
    pt: { claude: 'Iniciar orquestrador (Claude Code)', codex: 'Iniciar orquestrador (Codex)', agy: 'Iniciar orquestrador (Antigravity)' },
    en: { claude: 'Start orchestrator (Claude Code)', codex: 'Start orchestrator (Codex)', agy: 'Start orchestrator (Antigravity)' },
    es: { claude: 'Iniciar orquestador (Claude Code)', codex: 'Iniciar orquestador (Codex)', agy: 'Iniciar orquestador (Antigravity)' },
  };
  const { caixaInicio } = inicio();
  for (const idioma of ['pt', 'en', 'es']) {
    I.mudar(idioma);
    for (const motor of ['claude', 'codex', 'agy']) {
      const d = caixaInicio({ motor, perfis: [], atual: null, esforco: null, reiniciar: false });
      assert.equal(d.chaveBotao, 'orq.iniciar');
      assert.equal(I.t(d.chaveBotao, { harness: d.harness }), esperado[idioma][motor], `${idioma}/${motor}`);
    }
    assert.equal(I.t('orq.iniciar.codex'), 'orq.iniciar.codex', 'não são três chaves');
  }
});

test('REQ-1/REQ-2: decisão da caixa por motor; claude mantém perfis, codex e agy escondem e enviam perfil null', () => {
  const { caixaInicio, nomeHarness } = inicio();
  const perfis = [{ id: 'deepseek', rotulo: 'DeepSeek', temChave: true, modelo: 'deepseek-v3' }, { id: 'glm', rotulo: 'GLM', temChave: false }];
  assert.deepEqual(['claude', 'codex', 'agy'].map(nomeHarness), ['Claude Code', 'Codex', 'Antigravity']);
  const c = caixaInicio({ motor: 'claude', perfis, atual: 'deepseek', esforco: 'high', reiniciar: false });
  assert.equal(c.harness, 'Claude Code');
  assert.equal(c.mostrarPerfis, true);
  assert.equal(c.mostrarAtual, true);
  assert.equal(c.perfilPrincipal, 'deepseek');
  assert.deepEqual(Array.from(c.opcoes, (p) => p.id), [null, 'glm'], 'Claude + perfis fora o atual');
  assert.equal(c.esforco, 'high');
  const r = caixaInicio({ motor: 'claude', perfis, atual: null, reiniciar: true });
  assert.equal(r.chaveBotao, 'orq.reiniciar');
  assert.equal(r.perfilPrincipal, null);
  for (const motor of ['codex', 'agy']) {
    const d = caixaInicio({ motor, perfis, atual: 'deepseek', esforco: 'high', reiniciar: false });
    assert.equal(d.mostrarPerfis, false, motor);
    assert.equal(d.mostrarAtual, false, motor);
    assert.equal(d.opcoes.length, 0, motor);
    assert.equal(d.perfilPrincipal, null, `${motor} envia perfil null mesmo com perfil claude gravado`);
    assert.equal(d.chaveBotao, 'orq.iniciar');
  }
  const vazio = caixaInicio({ reiniciar: false });
  assert.equal(vazio.motor, 'claude');
  assert.equal(vazio.mostrarPerfis, true);
});

test('REQ-6: rótulo do papel tira o sufixo de nível do agy quando há esforço; outros motores não mudam', () => {
  const { rotuloPapel } = inicio();
  assert.equal(rotuloPapel('agy', 'gemini-4-hydrogen-medium', 'high'), 'agy · gemini-4-hydrogen · high');
  assert.equal(rotuloPapel('agy', 'gemini-4-hydrogen-medium', null), 'agy · gemini-4-hydrogen-medium');
  assert.equal(rotuloPapel('agy', 'gemini-3.8-flash-high', 'low'), 'agy · gemini-3.8-flash · low');
  assert.equal(rotuloPapel('agy', 'gemini-4', 'high'), 'agy · gemini-4 · high');
  assert.equal(rotuloPapel('Claude', 'sonnet', 'high'), 'Claude · sonnet · high');
  assert.equal(rotuloPapel('Codex', 'gpt-6-luna', 'high'), 'Codex · gpt-6-luna · high');
  assert.equal(rotuloPapel('OpenCode', 'opencode-go/glm-5.3-flash', 'max'), 'OpenCode · opencode-go/glm-5.3-flash · max');
});

test('rótulo do papel mostra o nome que a ferramenta dá ao modelo', () => {
  const { rotuloPapel } = inicio(); const nomes = { 'gemini-4-hydrogen': 'Gemini Hydrogen', 'opencode-go/deepseek-v4.1-flash': 'DeepSeek V4.1 Flash 1214' };
  const nomeDe = (id) => nomes[id] || id;
  assert.equal(rotuloPapel('agy', 'gemini-4-hydrogen-medium', 'high', nomeDe), 'agy · Gemini Hydrogen · high');
  assert.equal(rotuloPapel('OpenCode', 'opencode-go/deepseek-v4.1-flash', null, nomeDe), 'OpenCode · DeepSeek V4.1 Flash 1214');
  assert.equal(rotuloPapel('Codex', 'modelo-novo', null, nomeDe), 'Codex · modelo-novo', 'sem nome conhecido, o id');
});

/** DOM mínimo: o bastante para montar a caixa e clicar. */
const no = (tag, classe, texto) => ({ tag, classe, texto, filhos: [], dataset: {}, append(...f) { this.filhos.push(...f); }, replaceChildren(...f) { this.filhos = f; }, addEventListener() {} });
const todos = (n) => [n, ...(n.filhos || []).flatMap(todos)];

test('caixa de início: as outras IAs aparecem com o modelo e começam num clique; a não instalada fica desligada', async () => {
  const caixa = no('div'); const enviados = [];
  const motores = [['claude', 'Claude Opus 5.6', true], ['codex', 'GPT-6.3-Astra', true], ['agy', 'Gemini Hydrogen (Medium)', false], ['opencode', null, true]].map(([motor, nomeModelo, instalado]) => ({ motor, nomeModelo, esforco: motor === 'codex' ? 'low' : null, instalado }));
  const c = inicio().criarInicio({ caixa, ptyId: 'orq', doc: { createTextNode: (x) => x }, el: no, t: (k, v) => `${k}${v ? JSON.stringify(v) : ''}`, estaVivo: () => false, enviar: (...a) => enviados.push(a), apiPerfis: async () => ({ motor: 'claude', motores, nomeModelo: 'Claude Opus 5.6', perfis: [], atual: null }) });
  assert.equal(await c.montar(false), true);
  const botoes = todos(caixa).filter((n) => n.classe === 'botao orq-motor');
  assert.deepEqual(botoes.map((b) => [b.dataset.motor, !!b.disabled, b.filhos.map((f) => f.texto).join(' / ')]), [['codex', false, 'Codex / GPT-6.3-Astra · low'], ['agy', true, 'Antigravity / Gemini Hydrogen (Medium)'], ['opencode', false, 'OpenCode / time.modeloDoHarness']]);
  assert.ok(todos(caixa).some((n) => /perfilAtual.*Claude Opus 5\.6/.test(n.texto || '')), 'o modelo atual pelo nome');
  botoes[0].onclick(); assert.deepEqual(enviados, [[null, false, 'codex']]);
});

test('REQ-9: detalhe do inspetor usa {harness} nos três idiomas, com o nome do card', () => {
  const I = idiomas();
  const esperado = {
    pt: (h) => `${h} no projeto · dev`,
    en: (h) => `${h} in the project · dev`,
    es: (h) => `${h} en el proyecto · dev`,
  };
  for (const idioma of ['pt', 'en', 'es']) {
    I.mudar(idioma);
    for (const harness of ['Claude Code', 'Codex', 'Antigravity', 'Codex · reserva']) {
      assert.equal(I.t('orq.detalhe', { harness, branch: 'dev' }), esperado[idioma](harness), `${idioma}/${harness}`);
    }
  }
  assert.match(ler('estudio.js'), /t\('orq\.detalhe', \{ branch: g\.branch, harness: n\.sub/);
});

test('REQ-1..REQ-4: Estúdio usa o controlador da caixa de início e remonta no idioma sem texto solto no botão', () => {
  const js = ler('estudio.js');
  const novo = ler('inicio-orq.js');
  assert.match(novo, /window\.InicioOrq|function criarInicio/);
  assert.match(novo, /t\(dec\.chaveBotao, \{ harness: dec\.harness \}\)/);
  assert.match(js, /window\.InicioOrq\.criarInicio\(/);
  assert.doesNotMatch(js, /botao\.textContent = t\('orq\.iniciar'\)/);
  const bloco = (js.match(/window\.addEventListener\('idioma'[\s\S]*?\n {2}\}\);/) || [''])[0];
  assert.match(bloco, /atualizarIniciosOrq\(\)/, 'idioma remonta a caixa de início');
  assert.doesNotMatch(bloco, /botao\.textContent/, 'idioma não troca o texto da caixa inteira');
});

test('REQ-3/REQ-7: salvar o Time atualiza a caixa parada e a resposta antiga é descartada', () => {
  const js = ler('estudio.js');
  const novo = ler('inicio-orq.js');
  assert.match(js, /const atualizarIniciosOrq = \(\) => \{[\s\S]*?!\w+\.vivo[\s\S]*?\.montarInicio\(/);
  assert.match(js, /api\('api\/orq\/reserva'[\s\S]{0,300}atualizarIniciosOrq\(\)/, 'salvar o Time atualiza sem recarregar');
  assert.match(novo, /const seq = \(estado\.seq \+= 1\)/);
  assert.match(novo, /seq !== estado\.seq/, 'resposta antiga é descartada');
});

test('REQ-5: corpo do papel e caixa de mensagem seguem o idioma sem perder o rascunho', () => {
  const js = ler('estudio.js');
  assert.match(js, /const sig = JSON\.stringify\(\[[^\]]*window\.I18N\.idioma\]\)/);
  const bloco = (js.match(/const aplicarIdioma = \(\) => \{[\s\S]*?\n {4}\};/) || [''])[0];
  assert.ok(bloco, 'caixa de mensagem tem atualizador de idioma');
  assert.match(bloco, /caixa\.dica/);
  assert.match(bloco, /caixa\.rotulo/);
  assert.match(bloco, /caixa\.enviar/);
  assert.match(bloco, /caixa\.anexar/);
  assert.doesNotMatch(bloco, /campo\.value\s*=/, 'rascunho não é apagado');
  assert.match(js, /caixa\.atualizarIdioma = aplicarIdioma/);
  assert.match(js, /querySelectorAll\('\.caixa-msg'\)[\s\S]{0,120}atualizarIdioma/);
});

test('REQ-6: card do papel usa o rótulo puro', () => {
  assert.match(ler('estudio.js'), /window\.InicioOrq\.rotuloPapel\(n\.motor, n\.modelo, n\.esforco, nomeModelo\)/);
});

test('REQ-8/REQ-10: zoom só corrige o xterm; clique na caixa de início passa intacto e inverte uma vez', () => {
  const { tratarEventoZoom } = inicio();
  const tela = { getBoundingClientRect: () => ({ left: 100, top: 50 }) };
  const caixa = { contains: (alvo) => alvo === cb };
  const copiasCaixa = [];
  const cb = {
    checked: false,
    closest: (s) => (s === '.orq-iniciar' ? caixa : null),
    dispatchEvent(e) { copiasCaixa.push(e); if (e.type === 'click' && !e.defaultPrevented) this.checked = !this.checked; return !e.defaultPrevented; },
  };
  const evCaixa = {
    type: 'click', target: cb, button: 0, clientX: 160, clientY: 120, parou: false, prevenido: false,
    stopImmediatePropagation() { this.parou = true; },
    preventDefault() { this.prevenido = true; },
  };
  const corrigiuCaixa = tratarEventoZoom(evCaixa, { zoom: 0.83, tela, caixa, selecionando: false });
  if (!evCaixa.prevenido) cb.checked = !cb.checked; // ação padrão do clique original
  assert.equal(corrigiuCaixa, false);
  assert.equal(evCaixa.parou, false, 'sem stopImmediatePropagation');
  assert.equal(copiasCaixa.length, 0, 'sem cópia');
  assert.equal(cb.checked, true, 'o clique inverte uma vez só');

  const copiasXterm = [];
  const alvoXterm = { closest: () => null, dispatchEvent(e) { copiasXterm.push(e); return true; } };
  const evXterm = {
    type: 'click', target: alvoXterm, button: 0, clientX: 183, clientY: 133, screenX: 183, screenY: 133, parou: false, prevenido: false,
    stopImmediatePropagation() { this.parou = true; },
    preventDefault() { this.prevenido = true; },
  };
  assert.equal(tratarEventoZoom(evXterm, { zoom: 0.83, tela, caixa, selecionando: false }), true);
  assert.equal(evXterm.parou, true);
  assert.equal(copiasXterm.length, 1);
  assert.equal(copiasXterm[0].type, 'click');
  assert.ok(Math.abs(copiasXterm[0].clientX - 200) < 1e-6, 'x corrigido: 100 + (183-100)/0.83');
  assert.ok(Math.abs(copiasXterm[0].clientY - 150) < 1e-6, 'y corrigido: 50 + (133-50)/0.83');
  const antes = copiasXterm.length;
  assert.equal(tratarEventoZoom(copiasXterm[0], { zoom: 0.83, tela, caixa, selecionando: false }), false, 'cópia marcada não corrige de novo');
  assert.equal(copiasXterm.length, antes);

  const evZoom1 = {
    type: 'click', target: alvoXterm, button: 0, clientX: 183, clientY: 133, parou: false, prevenido: false,
    stopImmediatePropagation() { this.parou = true; },
    preventDefault() { this.prevenido = true; },
  };
  assert.equal(tratarEventoZoom(evZoom1, { zoom: 1, tela, caixa, selecionando: false }), false);
  assert.equal(evZoom1.parou, false, 'com zoom 1 nada muda');
  assert.equal(copiasXterm.length, antes, 'com zoom 1 sem cópia');

  // Seleção iniciada no terminal que termina em cima da caixa continua corrigida.
  const copiasSel = [];
  const cbSel = { closest: () => caixa, dispatchEvent(e) { copiasSel.push(e); return true; } };
  const caixaSel = { contains: (alvo) => alvo === cbSel };
  const evSel = {
    type: 'mouseup', target: cbSel, button: 0, clientX: 183, clientY: 133, parou: false, prevenido: false,
    stopImmediatePropagation() { this.parou = true; },
    preventDefault() { this.prevenido = true; },
  };
  assert.equal(tratarEventoZoom(evSel, { zoom: 0.83, tela, caixa: caixaSel, selecionando: true }), true);
  assert.equal(evSel.parou, true);
  assert.equal(copiasSel.length, 1);
  assert.ok(Math.abs(copiasSel[0].clientX - 200) < 1e-6);
});

function domFalso() {
  const doc = { createTextNode: (txt) => ({ nodeType: 3, textContent: txt }) };
  const el = (tag, cls, texto) => {
    const e = {
      tag, className: cls || '', textContent: texto, children: [], hidden: false, listeners: {}, type: null,
      checked: false, disabled: false, title: '', id: '',
      addEventListener(t, f) { (this.listeners[t] ||= []).push(f); },
      append(...xs) { this.children.push(...xs); },
      replaceChildren(...xs) { this.children = xs; },
      disparar(t) { for (const f of this.listeners[t] || []) f({ type: t, target: this }); },
    };
    return e;
  };
  const caixa = el('div', 'iniciar orq-iniciar');
  const achar = (no, pred) => {
    if (pred(no)) return no;
    for (const c of no.children || []) { const r = achar(c, pred); if (r) return r; }
    return null;
  };
  return { doc, el, caixa, achar };
}

test('REQ-11 (REQ-4): trocar o idioma mantém a marcação e o modo iniciar/reiniciar', async () => {
  const I = idiomas();
  I.mudar('pt');
  const d = domFalso();
  const enviados = [];
  const ctrl = inicio().criarInicio({
    caixa: d.caixa, ptyId: 'orq', doc: d.doc, el: d.el, t: (k, v) => I.t(k, v),
    apiPerfis: async () => ({ motor: 'codex', perfis: [], atual: null, esforco: null }),
    enviar: (perfil, nova) => enviados.push([perfil, nova]),
    estaVivo: () => false,
  });
  await ctrl.montar(true);
  assert.equal(d.caixa.children[0].textContent, 'Reiniciar orquestrador');
  let nova = d.achar(d.caixa, (x) => x.type === 'checkbox');
  assert.ok(nova, 'caixa tem começar uma conversa nova');
  assert.equal(nova.checked, false);
  nova.checked = true;
  nova.disparar('change');
  I.mudar('en');
  await ctrl.remontar();
  assert.equal(d.caixa.children[0].textContent, 'Restart orchestrator');
  nova = d.achar(d.caixa, (x) => x.type === 'checkbox');
  assert.equal(nova.checked, true, 'marcação mantida ao trocar o idioma');
  assert.equal(d.caixa.hidden, false);
  d.caixa.children[0].onclick();
  assert.equal(JSON.stringify(enviados), JSON.stringify([[null, true]]));

  I.mudar('es');
  await ctrl.montar(false);
  await ctrl.remontar();
  assert.equal(d.caixa.children[0].textContent, 'Iniciar orquestador (Codex)');
  nova = d.achar(d.caixa, (x) => x.type === 'checkbox');
  assert.equal(nova.checked, true, 'marcação mantida no modo iniciar');
});

test('REQ-11 (REQ-7): duas respostas de perfis fora de ordem deixam a mais nova', async () => {
  const d = domFalso();
  const pend = [];
  const ctrl = inicio().criarInicio({
    caixa: d.caixa, ptyId: 'orq', doc: d.doc, el: d.el, t: (k, v) => `${k}:${v?.harness || ''}`,
    apiPerfis: () => new Promise((ok) => pend.push(ok)),
    enviar() {}, estaVivo: () => false,
  });
  const p1 = ctrl.montar(false);
  const p2 = ctrl.remontar();
  assert.equal(pend.length, 2);
  pend[1]({ motor: 'agy', perfis: [], atual: null });
  await p2;
  assert.match(d.caixa.children[0].textContent, /Antigravity/);
  pend[0]({ motor: 'codex', perfis: [], atual: null });
  await p1;
  assert.match(d.caixa.children[0].textContent, /Antigravity/, 'a resposta antiga não sobrescreve');
  assert.doesNotMatch(d.caixa.children[0].textContent, /Codex/);
});

test('servidor entrega inicio-orq.js e o index o carrega antes de estudio.js', { timeout: 60000 }, async () => {
  const html = ler('index.html');
  const a = html.indexOf('<script src="inicio-orq.js"></script>');
  const b = html.indexOf('<script src="estudio.js"></script>');
  assert.ok(a > 0 && b > a, 'index carrega inicio-orq.js antes de estudio.js');
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const repo = join(mkdtempSync(join(tmpdir(), 'agy-inicio-orq-')), 'app');
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), '{}');
  const { iniciarEstudio } = await import('../plugin/estudio/server.mjs');
  const e = await iniciarEstudio(repo, 0);
  try {
    const r = await fetch(`http://127.0.0.1:${e.porta}/inicio-orq.js`);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type') || '', /javascript/);
    assert.match(await r.text(), /InicioOrq/);
  } finally { e.fechar(); }
});
