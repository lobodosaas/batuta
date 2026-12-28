// E4 enxame, A9 e A10: o estágio `enxame` de ponta a ponta com o agy falso (poucas fases, rápido).
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { git } from './projeto-hub.mjs';
import { projetoEnxame } from './projeto-enxame.mjs';

const FASES = [
  { id: 'api', arquivos: 'src/api/', devs: 2 },
  { id: 'ui', arquivos: 'src/ui/', devs: 2, depende_de: ['api'] },
];

test('A9: duas fases (uma depende da outra) viram a mãe pronta para o review: gerente aprova, merge na mãe com verify', { timeout: 900000 }, () => {
  const t = projetoEnxame({ fases: FASES, cenario: { dev_arquivo_por_fase: true, gerente: { cutucar_apos_s: 999 } } });
  assert.equal(t.init.ok, true, JSON.stringify(t.init));
  assert.equal(t.init.adw, 'enxame');
  const r = t.rodar('stage', t.mae);
  assert.equal(r.resultado, 'pass', JSON.stringify(r));
  const p = t.p();
  assert.equal(p.estagio, 'review');
  for (const f of ['api', 'ui']) {
    const pf = t.fase(f);
    assert.equal(pf.adw, 'fase');
    assert.equal(pf.estado, 'concluido', `fase ${f}: ${pf.estado}/${pf.estagio} ${pf.motivo || ''}`);
    assert.ok(pf.integrada_em, `fase ${f} integrada`);
    assert.equal(pf.branch, `feat/${t.mae}--${f}`);
  }
  // os arquivos dos devs das duas fases estão na branch da mãe
  const arquivos = git(t.repo, 'ls-tree', '-r', '--name-only', `feat/${t.mae}`).split('\n');
  for (const f of ['api', 'ui']) for (const n of [1, 2]) assert.ok(arquivos.includes(`arquivo-${t.mae}--${f}-dev-${n}.txt`), `falta arquivo da fase ${f} dev-${n}: ${arquivos.join(',')}`);
  // a fase dependente só abriu depois de a api entrar na mãe
  const ev = t.eventos().filter((e) => e.slug === t.mae && e.tipo === 'fase_enxame');
  const quando = (id, estado) => ev.find((e) => e.fase_id === id && e.estado === estado)?.t;
  assert.ok(quando('ui', 'aberta') >= quando('api', 'integrada'), 'ui abriu depois da api integrada');
  const f = t.fake();
  assert.ok(f.gerente_vigia >= 2, `uma vigia por fase: ${JSON.stringify(f)}`);
  assert.equal(f['gerente_revisao:api'], 1);
  assert.equal(p.enxame_uso?.total ?? 0, 0, 'o uso do enxame zera no fim');
});

test('A10: conflito entre fases é resolvido pelo gerente; verify da mãe que falha volta ao gerente e desfaz o merge', { timeout: 900000 }, () => {
  const contagem = join(tmpdir(), `agy-enxame-verify-${process.pid}.txt`);
  writeFileSync(contagem, '');
  const verify = `import { appendFileSync, readFileSync } from 'node:fs';\nif (process.cwd().replace(/\\\\/g, '/').endsWith('/grande/integracao')) {\n  appendFileSync(${JSON.stringify(contagem)}, 'x');\n  if (readFileSync(${JSON.stringify(contagem)}, 'utf8').length === 1) { console.log('not ok 1 - teste da mae\\n  ---\\n  error: esperava 1, veio 2\\n  ...'); process.exit(1); }\n}\n`;
  const t = projetoEnxame({
    fases: [{ id: 'a', arquivos: 'src/a/' }, { id: 'b', arquivos: 'src/b/' }],
    verify, time: { enxame: { max_fases: 1, vigia_espera_s: 5 } },
    cenario: { dev_arquivo_por_fase: true, gerente: { cutucar_apos_s: 999, correcao: { arquivo: 'correcao-gerente.txt', conteudo: 'corrigido\n' } } },
  });
  const r = t.rodar('stage', t.mae);
  assert.equal(r.resultado, 'pass', JSON.stringify(r));
  const f = t.fake();
  assert.ok(f.gerente_correcao >= 1, `o verify falhou e voltou ao gerente: ${JSON.stringify(f)}`);
  const ev = t.eventos();
  assert.ok(ev.some((e) => e.tipo === 'fase_enxame' && e.estado === 'verify_falhou'), 'verify da mãe falhou uma vez');
  for (const id of ['a', 'b']) assert.ok(t.fase(id).integrada_em);
  assert.ok(existsSync(join(t.init.integracao, 'correcao-gerente.txt')), 'a correção do gerente entrou na mãe');
  assert.match(readFileSync(contagem, 'utf8'), /^xx+/, 'o verify da mãe rodou de novo depois da correção');
});

test('A10: dois devs de fases diferentes mexem no mesmo arquivo: conflito resolvido pelo gerente, sem comando do dono', { timeout: 900000 }, () => {
  const t = projetoEnxame({
    fases: [{ id: 'a', arquivos: 'src/a/' }, { id: 'b', arquivos: 'src/b/' }],
    cenario: { dev_arquivo_por_fase: true, conflito_entre_fases: { arquivo: 'compartilhado.txt', fases: ['a', 'b'] }, gerente: { cutucar_apos_s: 999 } },
  });
  const r = t.rodar('stage', t.mae);
  assert.equal(r.resultado, 'pass', JSON.stringify(r));
  const ev = t.eventos().filter((e) => e.tipo === 'fase_enxame');
  assert.ok(ev.some((e) => e.estado === 'conflito'), 'houve conflito entre as fases');
  assert.ok(ev.some((e) => e.estado === 'conflito_resolvido'), 'o gerente o resolveu');
  assert.ok(t.fake().gerente_conflito >= 1);
  const texto = readFileSync(join(t.init.integracao, 'compartilhado.txt'), 'utf8');
  assert.ok(!/^(<{7}|={7}|>{7})/m.test(texto), 'sem marcas de conflito na mãe');
  assert.match(texto, /fase grande--a/); assert.match(texto, /fase grande--b/);
});

test('E4 volta da mãe: o review final reprova com gap em arquivo de fase, a correção roda no build da mãe e o review passa', { timeout: 900000 }, () => {
  const t = projetoEnxame({
    fases: [{ id: 'api', arquivos: 'src/api/', devs: 1 }, { id: 'ui', arquivos: 'src/ui/', devs: 1 }],
    cenario: {
      dev_arquivo_por_fase: true, gerente: { cutucar_apos_s: 999 },
      rodadas_reviewer: [
        { veredito: 'reprovado', itens: [{ id: 'A1', status: 'falha', evidencia: 'src/api/x.js:3' }], gaps: [{ dono: 'dev-9', descricao: 'src/api/x.js devolve vazio', evidencia: 'src/api/x.js:3' }] },
        { veredito: 'aprovado', itens: [{ id: 'A1', status: 'ok', evidencia: 'x:1' }], gaps: [] },
      ],
    },
  });
  assert.equal(t.rodar('stage', t.mae).resultado, 'pass');
  assert.equal(t.p().estagio, 'review', 'depois das fases vai ao review (o build da mãe não roda na primeira passada)');
  assert.equal(t.rodar('stage', t.mae).resultado, 'fail');
  let p = t.p();
  assert.equal(p.estagio, 'build');
  assert.match(p.gaps_pendentes[0].dono, /^(\*|dev-1)$/, 'o gap vai ao dev de correção da mãe');
  const b = t.rodar('stage', t.mae);
  assert.equal(b.resultado, 'pass', JSON.stringify(b));
  p = t.p();
  assert.equal(p.estagio, 'review', 'a correção segue ao review, sem rodar as fases de novo');
  assert.ok(existsSync(join(t.init.integracao, `arquivo-${t.mae}-dev-1.txt`)), 'a correção entrou na integração da mãe');
  assert.equal(t.rodar('stage', t.mae).resultado, 'pass');
  p = t.p();
  assert.notEqual(p.estagio, 'review');
  assert.deepEqual(p.historico.map((h) => `${h.estagio}:${h.resultado}`), ['enxame:pass', 'review:fail', 'build:pass', 'review:pass']);
  for (const f of ['api', 'ui']) assert.ok(t.fase(f).integrada_em);
  assert.equal(t.fake()['gerente_revisao:api'], 1, 'as fases não rodaram de novo');
});

test('E4 gerente que escreve fora da regra no conflito (arquivo extra) é desfeito e a fase não entra na mãe', { timeout: 900000 }, () => {
  const t = projetoEnxame({
    fases: [{ id: 'a', arquivos: 'src/a/' }, { id: 'b', arquivos: 'src/b/' }],
    cenario: { dev_arquivo_por_fase: true, conflito_entre_fases: { arquivo: 'compartilhado.txt', fases: ['a', 'b'] }, gerente: { cutucar_apos_s: 999, sorrateiro: { arquivo: 'extra-do-gerente.txt' } } },
  });
  const r = t.rodar('stage', t.mae);
  assert.equal(r.resultado, 'erro', JSON.stringify(r));
  assert.match(r.motivo, /fora da regra/);
  const ev = t.eventos().filter((e) => e.tipo === 'gerente' && e.modo === 'conflito');
  assert.ok(ev.some((e) => e.ok === false && /fora da regra/.test(e.motivo)));
  assert.ok(!existsSync(join(t.init.integracao, 'extra-do-gerente.txt')), 'o arquivo extra não entrou na mãe');
});

test('E4 a vigia surda é encerrada antes de o gerente da revisão começar (nunca dois gerentes na fase)', { timeout: 900000 }, () => {
  const t = projetoEnxame({
    fases: [{ id: 'a', arquivos: 'src/a/', devs: 1 }, { id: 'b', arquivos: 'src/b/', devs: 1 }],
    cenario: { dev_arquivo_por_fase: true, gerente: { cutucar_apos_s: 999, vigia_surda: true } },
  });
  const r = t.rodar('stage', t.mae);
  assert.equal(r.resultado, 'pass', JSON.stringify(r));
  const ev = t.eventos();
  for (const id of ['a', 'b']) {
    const slug = `${t.mae}--${id}`;
    const fimDaVigia = ev.findIndex((e) => e.slug === slug && e.tipo === 'gerente' && e.modo === 'vigia');
    const inicioDaRevisao = ev.findIndex((e) => e.slug === slug && e.tipo === 'estagio_inicio' && e.estagio === 'gerente');
    assert.ok(fimDaVigia >= 0 && inicioDaRevisao >= 0, `eventos da fase ${id}`);
    assert.ok(fimDaVigia < inicioDaRevisao, `fase ${id}: a vigia terminou (${fimDaVigia}) antes de a revisão começar (${inicioDaRevisao})`);
    assert.equal(ev[fimDaVigia].ok, true);
  }
});
