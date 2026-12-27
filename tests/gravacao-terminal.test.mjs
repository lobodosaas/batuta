// Medido na demanda d5 do projeto de teste: o Codex desenhou em 120 colunas e o card, com 54, mostrou o texto cortado e
// letras empilhadas na última coluna.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { anotarTamanho, lerTamanhos, relativos, trechos, TAMANHO_PADRAO } from '../plugin/estudio/gravacao.mjs';

const ESTUDIO = join(import.meta.dirname, '..', 'plugin', 'estudio');
const ler = (...p) => readFileSync(join(ESTUDIO, ...p), 'utf8');

test('tamanho: anota só quando muda, e o último na mesma posição vale', () => {
  let l = anotarTamanho([], { em: 0, cols: 120, rows: 34 });
  l = anotarTamanho(l, { em: 10, cols: 120, rows: 34 });
  assert.equal(l.length, 1);
  l = anotarTamanho(l, { em: 20, cols: 80, rows: 20 });
  l = anotarTamanho(l, { em: 20, cols: 54, rows: 12 });
  assert.deepEqual(l, [{ em: 0, cols: 120, rows: 34 }, { em: 20, cols: 54, rows: 12 }]);
  for (let i = 0; i < 500; i++) l = anotarTamanho(l, { em: 30 + i, cols: 60 + (i % 2), rows: 20 });
  assert.ok(l.length <= 60, 'arrastar a borda do card não faz a lista crescer sem fim');
});

test('trechos: corta onde o tamanho mudou; buffer que perdeu o início mantém o tamanho em vigor', () => {
  const l = [{ em: 0, cols: 120, rows: 34 }, { em: 4, cols: 90, rows: 30 }, { em: 8, cols: 54, rows: 12 }];
  assert.deepEqual(trechos('aaaabbbbcc', relativos(l, 0)).map((x) => [x.cols, x.dados]), [[120, 'aaaa'], [90, 'bbbb'], [54, 'cc']]);
  assert.deepEqual(trechos('bbcc', relativos(l, 6)).map((x) => [x.cols, x.dados]), [[90, 'bb'], [54, 'cc']]);
  assert.deepEqual(trechos('xyz', []), [{ ...TAMANHO_PADRAO, dados: 'xyz' }], 'gravação antiga: a largura em que o hub abre');
  assert.deepEqual(trechos('', []), []);
});

test('tamanhos do disco: fora do formato vira vazio', () => {
  assert.deepEqual(lerTamanhos('[{"em":0,"cols":120,"rows":34}]'), [{ em: 0, cols: 120, rows: 34 }]);
  for (const ruim of ['', '{', '{}', '[{"em":0,"cols":9999999,"rows":34}]', '[{"em":-1,"cols":80,"rows":34}]', '[null]']) assert.deepEqual(lerTamanhos(ruim), []);
});

test('replay no xterm de verdade: desenho de 120 colunas chega inteiro num card de 54', async () => {
  globalThis.self ??= globalThis;
  const { Terminal } = createRequire(join(ESTUDIO, 'server.mjs'))('@xterm/xterm');
  const ctx = { window: {}, Promise };
  vm.runInNewContext(ler('public', 'gravacao.js'), ctx);
  const frase = 'Sua tarefa completa esta no arquivo /home/x/projetos/teste/specs/d5/runs/build-1/dev-1/prompt.md . Leia inteiro';
  let d = '';
  for (let i = 0; i < frase.length; i += 9) d += `\x1b[1;${i + 1}H${frase.slice(i, i + 9)}`;
  d += '\x1b[3;1Hfim';
  // O que o dono vê: só as colunas que cabem na tela.
  const texto = (t) => { let s = ''; for (let i = 0; i < t.buffer.active.length; i++) { const l = t.buffer.active.getLine(i); s += (l.isWrapped ? '' : '\n') + l.translateToString(true, 0, t.cols); } return s; };
  const t = new Terminal({ cols: 54, rows: 12, scrollback: 200, allowProposedApi: true });
  await new Promise((ok) => t.write(d, ok));
  assert.ok(!texto(t).includes(frase), 'direto em 54 colunas estraga: é o defeito');
  for (let vez = 0; vez < 2; vez++) { // a segunda é a reconexão: não dobra o conteúdo
    await ctx.window.Gravacao.reproduzir(t, trechos(d, []));
    t.resize(54, 12);
    assert.equal(texto(t).split(frase).length, 2, 'a frase inteira, uma vez');
  }
  // Codex e agy usam a tela alternativa, em que o xterm não requebra: encerrada, a gravação sai na tela normal.
  const alt = `\x1b[?1049h\x1b[2J${d}`;
  await ctx.window.Gravacao.reproduzir(t, trechos(alt, []));
  t.resize(54, 12);
  assert.ok(!texto(t).includes(frase), 'na tela alternativa a ponta direita fica escondida');
  await ctx.window.Gravacao.reproduzir(t, trechos(alt, [], { encerrado: true }));
  t.resize(54, 12);
  assert.ok(texto(t).includes(frase));
});

test('Estúdio: servidor manda a gravação com tamanhos, a tela espera o fim do redesenho', () => {
  const s = ler('server.mjs'), c = ler('public', 'estudio.js'), h = ler('public', 'index.html');
  assert.match(s, /tipo: 'gravacao', trechos: trechos\(this\.buffer, this\.tamanhosDoBuffer\(\), \{ encerrado: !this\.proc \}\)/);
  assert.match(s, /'\/gravacao\.js': join/);
  assert.ok(!/term\.buffer = atual\.buffer/.test(s), 'terminal relançado herda também os tamanhos');
  assert.ok(h.indexOf('src="gravacao.js"') > 0 && h.indexOf('src="gravacao.js"') < h.indexOf('src="estudio.js"'));
  assert.match(c, /if \(this\.fechado \|\| this\.espera\) return;/);
  assert.match(c, /this\.vivo && !this\.espera\)/, 'resposta do xterm à consulta gravada não vai ao programa');
});

test('cada motor tem o seu avatar', () => {
  const c = ler('public', 'estudio.js');
  const marcas = [...c.match(/const MARCAS = \{([^}]*)\}/)[1].matchAll(/: '(\w+)'/g)].map((m) => m[1]);
  assert.ok(marcas.includes('codex'));
  for (const m of marcas) assert.match(c, new RegExp(`\\n    ${m}\\(g, q, s\\) \\{`), `sem desenho: ${m}`);
});
