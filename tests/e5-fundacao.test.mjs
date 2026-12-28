// Etapa 5, T4: fundação do projeto. Simulação com agentes falsos (o executar injetado, como no batedor): projeto novo termina com
// proposta de visão, arquitetura.json válido e ADRs; divergência plantada chega ao dono como pergunta fechada; o init de feature
// antes da aprovação é recusado; só o dono grava o VISION.md.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validarArquitetura } from '../plugin/hub/lib/arquitetura-schema.mjs';
import {
  aprovarFundacao, conferirFundacao, iniciarFundacao, juntarDebate, lerFundacao, lerRespostasCli, MAX_RODADAS_DEBATE, modoFundacao, projetoTemCodigo,
  responderPerguntas, rodarAteODono, rodarEstagio, statusFundacao,
} from '../plugin/hub/lib/fundacao.mjs';
import { lerTextoVisao, SECOES } from '../plugin/hub/lib/visao.mjs';
import { decidir } from '../plugin/hub/lib/policy.mjs';
import { PAPEIS } from '../plugin/hub/lib/papeis.mjs';
import { lerJsonl } from '../plugin/hub/lib/util.mjs';
import { evento } from '../plugin/hub/lib/pipeline.mjs';
import { hashDoConteudo } from '../plugin/hub/lib/plano.mjs';
import { comandoDoDono } from '../plugin/hooks/dono.mjs';

const HUB = join(dirname(fileURLToPath(import.meta.url)), '..', 'plugin', 'hub', 'agy-hub.mjs');
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { windowsHide: true, cwd, stdio: 'ignore' });
const hub = (repo, args, env = {}) => {
  const r = spawnSync(process.execPath, [HUB, ...args, '--repo', repo], { windowsHide: true, cwd: repo, encoding: 'utf8', env: { ...process.env, AGY_SDLC_ESTUDIO_AUTO: '0', ...env } });
  return { status: r.status, ...JSON.parse(String(r.stdout).trim().split('\n').pop()) };
};

const PRODUTO = 'Um gerenciador de tarefas para equipes pequenas: criar, atribuir e concluir tarefas, com visão por pessoa.';

/** Repositório adotado: git com um commit, team.json com o modo da fundação; `codigo` planta um arquivo de produto. */
function projeto({ modo = 'exigir', codigo = false } = {}) {
  const repo = mkdtempSync(join(tmpdir(), 'agy-fund5-'));
  git(repo, 'init', '-q', '-b', 'main');
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ pr_base: 'main', fundacao: modo, verify: { cmd: '' } }));
  if (codigo) { mkdirSync(join(repo, 'src'), { recursive: true }); writeFileSync(join(repo, 'src', 'app.js'), 'export const soma = (a, b) => a + b;\n'); }
  writeFileSync(join(repo, 'README.md'), '# x\n');
  git(repo, 'add', '.'); git(repo, 'commit', '-q', '-m', 'init');
  return repo;
}
const team = (repo) => JSON.parse(readFileSync(join(repo, '.agy-sdlc', 'team.json'), 'utf8'));

const ARQUITETURA = {
  schema: 1, projeto: 'tarefas', linguagem: 'js',
  modulos: [{ id: 'rotas', nome: 'Rotas', papel: 'só HTTP', caminhos: ['src/rotas/**'] }, { id: 'servicos', nome: 'Serviços', papel: 'regra de negócio', caminhos: ['src/servicos/**'] }, { id: 'dados', nome: 'Dados', papel: 'persistência', caminhos: ['src/dados/**'] }],
  permite: [{ de: 'rotas', para: ['servicos'] }, { de: 'servicos', para: ['dados'] }, { de: 'dados', para: [] }],
  ignorar: ['**/*.test.*'],
};

/**
 * Agentes falsos do time. Devolve { executar, chamadas }. `cenario`: sobrescreve respostas por etapa-papel.
 * Divergência plantada: produto quer SQLite e o arquiteto quer Postgres (rodada 1); a qualidade objeta o escopo (rodada 2).
 */
function agentes(cenario = {}) {
  const chamadas = [];
  const executar = async (o) => {
    const m = /^fundacao-(debate-r1|debate-r2|visao|arquitetura|qualidade)-(produto|arquiteto|qualidade)$/.exec(o.nome);
    assert.ok(m, `nome de agente inesperado: ${o.nome}`);
    const [, etapa, papel] = m;
    chamadas.push({ etapa, papel, prompt: o.prompt, escrita: o.permissoes.escrita, cwd: o.cwd, nome: o.nome });
    const base = { papel, status: 'ok', arquivos: [] };
    const sobre = cenario[`${etapa}-${papel}`];
    if (typeof sobre === 'function') return sobre(o, base);
    if (sobre) return sobre;
    if (etapa === 'debate-r1') {
      const posicao = {
        produto: { resumo: 'web simples', decisoes: [{ tema: 'Escopo', escolha: 'Só web', motivo: 'foco', estrutural: false }, { tema: 'Banco de dados', escolha: 'SQLite', motivo: 'zero operação', estrutural: true }] },
        arquiteto: { resumo: 'três camadas', decisoes: [{ tema: 'Banco de dados', escolha: 'Postgres', motivo: 'concorrência', estrutural: true }, { tema: 'Camadas', escolha: 'rotas, serviços e dados', motivo: 'separa regra de HTTP', estrutural: true }] },
        qualidade: { resumo: 'testes nativos', decisoes: [{ tema: 'Testes', escolha: 'node:test', motivo: 'sem dependência', estrutural: false }] },
      }[papel];
      return { ok: true, resultado: { ...base, posicao } };
    }
    if (etapa === 'debate-r2') {
      const objecoes = papel === 'qualidade' ? [{ tema: 'Escopo', contra: 'produto', alternativa: 'Web e mobile', motivo: 'o aceite precisa cobrir o celular' }] : [];
      return { ok: true, resultado: { ...base, objecoes } };
    }
    if (etapa === 'visao') {
      if (papel === 'produto') return { ok: true, resultado: { ...base, frase: 'Gerenciador de tarefas para equipes pequenas.', secoes: { objetivos: '- Criar e concluir tarefas em 3 cliques', usuarios: '- Equipes de até 10 pessoas', fora: '- Aplicativo móvel nativo' } } };
      return { ok: true, resultado: { ...base, secoes: { principios: '- Regra de negócio fora da rota', arquitetura: '- rotas -> serviços -> dados', protegidas: 'auth\n- src/dados/**' } } };
    }
    if (etapa === 'qualidade') return { ok: true, resultado: { ...base, secoes: { qualidade: '- Todo serviço com teste node:test\n- Rota sem regra de negócio' } } };
    // arquitetura: o arquiteto grava o JSON e uma ADR por decisão estrutural (as do prompt), como a persona manda.
    const ids = [...o.prompt.matchAll(/- (D\d+) \[[^\]]*\] \(estrutural\)/g)].map((x) => x[1]);
    mkdirSync(join(o.cwd, 'docs', 'arquitetura'), { recursive: true });
    mkdirSync(join(o.cwd, 'docs', 'adr'), { recursive: true });
    writeFileSync(join(o.cwd, 'docs', 'arquitetura', 'arquitetura.json'), JSON.stringify(cenario.arquiteturaJson ?? ARQUITETURA, null, 2));
    const adrs = ids.map((id, i) => {
      const arq = `docs/adr/${String(i + 2).padStart(4, '0')}-decisao-${id.toLowerCase()}.md`;
      writeFileSync(join(o.cwd, arq), `# ADR ${i + 2}\n\nDecisão: ${id}\nStatus: proposta\n\n## Contexto\nVeio do debate da fundação.\n\n## Decisão\nVale o que o debate fechou.\n\n## Consequências\nA arquitetura segue o arquivo.\n`);
      return arq;
    });
    return { ok: true, resultado: { ...base, arquivos: ['docs/arquitetura/arquitetura.json', ...adrs], adrs: cenario.semAdrs ? [] : adrs, ...(cenario.desvios ? { desvios: cenario.desvios } : {}) } };
  };
  return { executar, chamadas };
}

test('arquitetura-schema: aceita o formato da ADR 0001 e aponta cada erro', () => {
  assert.deepEqual(validarArquitetura(ARQUITETURA), { ok: true, erros: [] });
  const ruim = validarArquitetura({ schema: 2, modulos: [{ id: 'A b', caminhos: [] }, { id: 'x', caminhos: ['../fora'] }, { id: 'x', caminhos: ['a/**'] }], permite: [{ de: 'x', para: ['y'] }, { de: 'x', para: [] }, { de: 'z', para: [] }], ignorar: 'nao' });
  assert.equal(ruim.ok, false);
  const t = ruim.erros.join('\n');
  for (const re of [/schema deve ser 1/, /modulos\[0\]\.id inválido/, /modulos\[0\]\.caminhos/, /glob inválido/, /id "x" repetido/, /cita "y"/, /"z" não é um módulo/, /de "x" repetido/, /ignorar deve ser uma lista/]) assert.match(t, re);
  assert.deepEqual(validarArquitetura(null), { ok: false, erros: ['arquitetura.json deve ser um objeto'] });
  assert.equal(validarArquitetura({ ...ARQUITETURA, permite: undefined }).ok, false);
  assert.equal(validarArquitetura({ ...ARQUITETURA, ignorar: undefined }).ok, true, 'ignorar é opcional');
});

test('juntarDebate: o que convergiu vira decisão; escolha diferente vira pergunta fechada com a recomendação de cada papel', () => {
  const pos = {
    produto: { decisoes: [{ tema: 'Banco de dados', escolha: 'SQLite', motivo: 'simples', estrutural: true }, { tema: 'Idioma', escolha: 'pt-BR' }] },
    arquiteto: { decisoes: [{ tema: 'banco  de dados', escolha: 'Postgres', motivo: 'escala', estrutural: true }, { tema: 'Idioma', escolha: 'PT-br.' }] },
    qualidade: { decisoes: [] },
  };
  const { convergidas, perguntas } = juntarDebate(pos, {});
  assert.deepEqual(convergidas.map((c) => c.tema), ['Idioma'], 'acento, caixa e pontuação não criam divergência');
  assert.deepEqual(convergidas[0].papeis, ['produto', 'arquiteto']);
  assert.equal(perguntas.length, 1);
  assert.deepEqual(perguntas[0].opcoes.map((o) => [o.id, o.escolha, o.papeis]), [['O1', 'SQLite', ['produto']], ['O2', 'Postgres', ['arquiteto']]]);
  assert.equal(perguntas[0].estrutural, true);
  assert.equal(perguntas[0].opcoes[1].motivos[0].motivo, 'escala');
  // Objeção com alternativa abre divergência num tema que convergia; objeção sem alternativa não conta (lerObjecoes).
  const r2 = juntarDebate(pos, { qualidade: [{ tema: 'Idioma', alternativa: 'en-US', motivo: 'mercado' }] });
  assert.equal(r2.convergidas.length, 0);
  assert.equal(r2.perguntas.length, 2);
});

test('juntarDebate: decisão que adia ao dono (campo ao_dono ou texto) vira pergunta com resposta livre, nunca decisão', () => {
  const pos = {
    produto: { decisoes: [
      { tema: 'Categorias', escolha: 'Não definir antecipadamente se as categorias são fixas ou livres; manter como pergunta aberta ao dono', estrutural: true },
      { tema: 'Formato do CSV', escolha: 'a definir', ao_dono: true },
      { tema: 'Idioma', escolha: 'pt-BR' },
      { tema: 'Local', escolha: 'Confirmar com o dono se o uso é local' },
    ] },
    arquiteto: { decisoes: [{ tema: 'Formato do CSV', escolha: 'UTF-8 com ponto e vírgula' }, { tema: 'Idioma', escolha: 'pt-BR' }] },
    qualidade: { decisoes: [] },
  };
  const { convergidas, perguntas, pendencias } = juntarDebate(pos, {});
  assert.deepEqual(convergidas.map((c) => c.tema), ['Idioma']);
  assert.deepEqual(pendencias, [], '"confirmar com o dono" não é pedido a outro papel');
  assert.deepEqual(perguntas.map((q) => q.tema), ['Categorias', 'Formato do CSV', 'Local']);
  assert.ok(perguntas.every((q) => q.ao_dono === true && q.livre === true));
  assert.deepEqual(perguntas[0].opcoes, [], 'sem opção concreta: só o campo livre');
  assert.deepEqual(perguntas[1].opcoes.map((o) => o.escolha), ['UTF-8 com ponto e vírgula'], 'a opção concreta de outro papel fica');
  assert.deepEqual(perguntas[0].adiada_por, ['produto']);
});

test('adiar ao dono: vira Q, a resposta livre vira decisão do dono e o arquiteto a recebe no pedido', async () => {
  const repo = projeto();
  const adiada = 'Manter como pergunta aberta ao dono se as categorias são fixas ou livres';
  const { executar, chamadas } = agentes({
    'debate-r1-produto': { ok: true, resultado: { papel: 'produto', status: 'ok', arquivos: [], posicao: { resumo: 'x', decisoes: [{ tema: 'Categorias', escolha: adiada, motivo: 'não sei', estrutural: true }, { tema: 'Escopo', escolha: 'Só web' }] } } },
    'debate-r1-arquiteto': { ok: true, resultado: { papel: 'arquiteto', status: 'ok', arquivos: [], posicao: { resumo: 'x', decisoes: [{ tema: 'Camadas', escolha: 'rotas, serviços e dados', estrutural: true }] } } },
    'debate-r2-qualidade': { ok: true, resultado: { papel: 'qualidade', status: 'ok', arquivos: [], objecoes: [] } },
  });
  iniciarFundacao(repo, { descricao: PRODUTO });
  const r1 = await rodarAteODono(repo, team(repo), { executar });
  assert.equal(r1.ok, true, JSON.stringify(r1));
  const f = lerFundacao(repo);
  assert.equal(f.estado, 'aguardando_dono');
  assert.equal(f.perguntas.length, 1);
  assert.equal(f.perguntas[0].tema, 'Categorias');
  assert.equal(f.perguntas[0].ao_dono, true);
  assert.deepEqual(f.perguntas[0].opcoes, []);
  assert.ok(!f.decisoes.some((d) => d.tema === 'Categorias'), 'o adiamento não vira decisão');
  assert.match(readFileSync(join(repo, 'docs', 'fundacao', 'debate.md'), 'utf8'), /resposta livre/);
  // Opção que não existe (e texto sem o prefixo, numa pergunta comum) continua recusada; texto livre vale na adiada.
  assert.throws(() => responderPerguntas(repo, { Q1: 'O1' }), /escolha uma das opções/);
  assert.equal(responderPerguntas(repo, { Q1: 'Categorias livres, o usuário cria as suas' }).proximo, 'visao');
  const f2 = lerFundacao(repo);
  const d = f2.decisoes.find((x) => x.tema === 'Categorias');
  assert.equal(d.origem, 'dono');
  assert.equal(d.escolha, 'Categorias livres, o usuário cria as suas');
  assert.equal(d.estrutural, true);
  assert.equal(d.pergunta, 'Q1');
  assert.equal(statusFundacao(repo, team(repo)).perguntas[0].resposta, 'Categorias livres, o usuário cria as suas');
  // Estágios seguintes: o arquiteto recebe a decisão do dono no pedido, e ela pede ADR (estrutural).
  const r2 = await rodarAteODono(repo, team(repo), { executar });
  assert.equal(r2.ok, true, JSON.stringify(r2));
  const arq = chamadas.find((c) => c.etapa === 'arquitetura').prompt;
  assert.match(arq, new RegExp(`${d.id} \\[Categorias\\] \\(estrutural\\): Categorias livres, o usuário cria as suas`));
  assert.doesNotMatch(arq, /pergunta aberta ao dono/);
});

test('responder: texto livre com o prefixo "texto:" ou { texto } vale em pergunta comum; não responde com texto vazio', async () => {
  const repo = projeto();
  const { executar } = agentes();
  iniciarFundacao(repo, { descricao: PRODUTO });
  await rodarAteODono(repo, team(repo), { executar });
  const [a, b] = lerFundacao(repo).perguntas;
  assert.equal(responderPerguntas(repo, { [a.id]: 'texto: MariaDB, o dono já tem servidor' }).abertas, 1);
  assert.equal(responderPerguntas(repo, { [b.id]: { texto: 'Só web por ora' } }).proximo, 'visao');
  const ds = lerFundacao(repo).decisoes.filter((x) => x.origem === 'dono');
  assert.deepEqual(ds.map((x) => x.escolha).sort(), ['MariaDB, o dono já tem servidor', 'Só web por ora']);
});

test('--responder: o parse separa por Q<n>=, aceita texto livre com vírgula, = e aspas, e mantém o formato antigo', () => {
  assert.deepEqual(lerRespostasCli('Q1=O1+O2'), { Q1: 'O1+O2' });
  assert.deepEqual(lerRespostasCli('Q1=O2,Q2=O1+O2'), { Q1: 'O2', Q2: 'O1+O2' });
  assert.deepEqual(lerRespostasCli('Q1=O1,Q2="texto, com vírgula e = sinal"'), { Q1: 'O1', Q2: 'texto, com vírgula e = sinal' });
  assert.deepEqual(lerRespostasCli('Q1=O1, Q2=texto, com vírgula e = sinal'), { Q1: 'O1', Q2: 'texto, com vírgula e = sinal' });
  assert.deepEqual(lerRespostasCli('Q2=texto: livre'), { Q2: 'texto: livre' });
  assert.deepEqual(lerRespostasCli('Q1=,Q2=O1, lixo'), { Q2: 'O1, lixo' }, 'resposta vazia cai');
});

test('--responder pelo CLI do hub: opção, texto livre com vírgula e "texto:" viram as decisões do dono', async () => {
  const repo = projeto();
  const { executar } = agentes();
  iniciarFundacao(repo, { descricao: PRODUTO });
  await rodarAteODono(repo, team(repo), { executar });
  const [a, b] = lerFundacao(repo).perguntas;
  const r1 = hub(repo, ['fundacao', '--responder', `${a.id}=texto: MariaDB, o dono já tem servidor = ok`]);
  assert.equal(r1.ok, true, JSON.stringify(r1));
  assert.equal(r1.abertas, 1);
  const r2 = hub(repo, ['fundacao', '--responder', `${b.id}=O1`]);
  assert.equal(r2.ok, true, JSON.stringify(r2));
  assert.equal(r2.proximo, 'visao');
  assert.ok(lerFundacao(repo).decisoes.some((d) => d.origem === 'dono' && d.escolha === 'MariaDB, o dono já tem servidor = ok'));
});

test('projeto novo: debate, divergência ao dono, visão proposta, arquitetura válida e ADRs, aprovação grava o VISION.md', async () => {
  const repo = projeto();
  const { executar, chamadas } = agentes();
  assert.equal(projetoTemCodigo(repo), false);
  iniciarFundacao(repo, { descricao: PRODUTO });
  assert.equal(lerFundacao(repo).existente, false);

  // Debate: duas rodadas, três papéis em cada.
  const r1 = await rodarAteODono(repo, team(repo), { executar });
  assert.equal(r1.ok, true, JSON.stringify(r1));
  const f = lerFundacao(repo);
  assert.equal(f.estado, 'aguardando_dono');
  assert.equal(f.debate.rodada, MAX_RODADAS_DEBATE);
  assert.deepEqual(chamadas.map((c) => c.etapa).sort(), ['debate-r1', 'debate-r1', 'debate-r1', 'debate-r2', 'debate-r2', 'debate-r2']);
  // Rodada 1: ninguém vê a posição dos outros. Rodada 2: cada um vê a dos outros e não a própria.
  for (const c of chamadas.filter((x) => x.etapa === 'debate-r1')) assert.doesNotMatch(c.prompt, /posicao-(produto|arquiteto|qualidade)>/, `${c.papel} viu posição de outro na rodada 1`);
  const r2produto = chamadas.find((x) => x.etapa === 'debate-r2' && x.papel === 'produto').prompt;
  assert.match(r2produto, /posicao-arquiteto>[\s\S]*Postgres/);
  assert.match(r2produto, /posicao-qualidade>/);
  assert.doesNotMatch(r2produto, /posicao-produto>/);
  assert.ok(chamadas.every((c) => c.cwd === repo));

  // Divergência plantada: pergunta fechada, com a recomendação de cada papel.
  const st = statusFundacao(repo, team(repo));
  assert.equal(st.perguntas.length, 2);
  const banco = st.perguntas.find((q) => q.tema === 'Banco de dados');
  assert.deepEqual(banco.opcoes.map((o) => ({ escolha: o.escolha, papeis: o.papeis })), [{ escolha: 'SQLite', papeis: ['produto'] }, { escolha: 'Postgres', papeis: ['arquiteto'] }]);
  const escopo = st.perguntas.find((q) => q.tema === 'Escopo');
  assert.deepEqual(escopo.opcoes.map((o) => o.papeis), [['produto'], ['qualidade']], 'a objeção da rodada 2 virou opção');
  assert.deepEqual(st.decisoes.map((d) => d.tema).sort(), ['Camadas', 'Testes'], 'o que convergiu não vai ao dono');
  assert.match(readFileSync(join(repo, 'docs', 'fundacao', 'debate.md'), 'utf8'), /Perguntas ao dono/);

  // Rodar de novo não fala com os agentes: espera o dono. Pergunta fechada: só as opções valem.
  const n = chamadas.length;
  assert.equal((await rodarEstagio(repo, team(repo), { executar })).aviso, 'nada a rodar neste estado');
  assert.throws(() => responderPerguntas(repo, { [banco.id]: 'MySQL' }), /escolha uma das opções/);
  assert.throws(() => responderPerguntas(repo, { Q99: 'O1' }), /pergunta desconhecida/);
  assert.equal(responderPerguntas(repo, { [banco.id]: 'O2' }).abertas, 1);
  assert.equal(responderPerguntas(repo, { [escopo.id]: 'O1' }).proximo, 'visao');
  assert.equal(chamadas.length, n);
  const dono = lerFundacao(repo).decisoes.filter((d) => d.origem === 'dono');
  assert.deepEqual(dono.map((d) => [d.tema, d.escolha]), [['Escopo', 'Só web'], ['Banco de dados', 'Postgres']]);

  // Visão, arquitetura, qualidade, até a aprovação.
  const r2 = await rodarAteODono(repo, team(repo), { executar });
  assert.equal(r2.ok, true, JSON.stringify(r2));
  const g = lerFundacao(repo);
  assert.equal(g.estado, 'aguardando_aprovacao');
  assert.equal(g.estagio, 'aprovar');
  assert.ok(!existsSync(join(repo, 'VISION.md')), 'a proposta não grava o VISION.md');

  const proposta = readFileSync(join(repo, 'docs', 'fundacao', 'visao-proposta.md'), 'utf8');
  const v = lerTextoVisao(proposta);
  for (const k of SECOES) assert.ok(v.secoes[k] && !/a definir/.test(v.secoes[k]), `seção ${k} escrita`);
  assert.equal(v.frase, 'Gerenciador de tarefas para equipes pequenas.');
  assert.equal(g.secoes.objetivos.papel, 'produto');
  assert.equal(g.secoes.arquitetura.papel, 'arquiteto');
  assert.equal(g.secoes.qualidade.papel, 'qualidade');
  // Cada papel só recebeu as seções dele.
  const visaoProd = chamadas.find((c) => c.etapa === 'visao' && c.papel === 'produto').prompt;
  assert.match(visaoProd, /"objetivos"/);
  assert.doesNotMatch(visaoProd, /"principios"/);

  // Arquitetura: JSON válido e uma ADR por decisão estrutural (Camadas e Banco de dados).
  const arq = JSON.parse(readFileSync(join(repo, 'docs', 'arquitetura', 'arquitetura.json'), 'utf8'));
  assert.equal(validarArquitetura(arq).ok, true);
  const estruturais = g.decisoes.filter((d) => d.estrutural);
  assert.deepEqual(estruturais.map((d) => d.tema).sort(), ['Banco de dados', 'Camadas']);
  assert.equal(g.adrs.length, estruturais.length);
  for (const a of g.adrs) assert.ok(existsSync(join(repo, a)), a);
  const arqChamada = chamadas.find((c) => c.etapa === 'arquitetura');
  assert.ok(arqChamada.escrita.some((e) => e.replace(/\\/g, '/').endsWith('docs/arquitetura')) && arqChamada.escrita.some((e) => e.replace(/\\/g, '/').endsWith('docs/adr')), 'o arquiteto escreve só na arquitetura e nas ADRs');
  assert.ok(!existsSync(join(repo, 'docs', 'fundacao', 'backlog-desvios.md')), 'projeto novo não tem desvios');

  // Aprovação do dono: lê a proposta, edita, aprova. O hub copia para o VISION.md e registra.
  const editada = proposta.replace('Criar e concluir tarefas em 3 cliques', 'Criar e concluir tarefas em 2 cliques');
  const ap = aprovarFundacao(repo, { texto: editada, por: 'dono' });
  assert.equal(ap.ok, true);
  assert.equal(readFileSync(join(repo, 'VISION.md'), 'utf8'), editada);
  assert.equal(lerFundacao(repo).estado, 'aprovada');
  assert.ok(lerFundacao(repo).aprovada.quando);
  assert.ok(lerJsonl(join(repo, '.agy-sdlc', 'eventos.jsonl')).some((e) => e.tipo === 'fundacao_aprovada' && e.por === 'dono'));
  assert.equal(statusFundacao(repo, team(repo)).aprovada, true);
  assert.throws(() => aprovarFundacao(repo, {}), /já foi aprovada/);
  assert.equal(conferirFundacao(repo, team(repo), 'feature').ok, true);
});

test('F2: responder aceita várias opções da mesma pergunta (O1+O2 ou lista) e cada uma vira decisão', async () => {
  const repo = projeto();
  const { executar } = agentes();
  iniciarFundacao(repo, { descricao: PRODUTO });
  await rodarAteODono(repo, team(repo), { executar });
  const qs = lerFundacao(repo).perguntas;
  const [a, b] = qs;
  assert.throws(() => responderPerguntas(repo, { [a.id]: 'O1+O9' }), /escolha uma das opções/);
  assert.throws(() => responderPerguntas(repo, { [a.id]: '' }), /escolha uma das opções/);
  assert.equal(lerFundacao(repo).perguntas[0].resposta, undefined, 'resposta inválida não grava nada');
  assert.equal(responderPerguntas(repo, { [a.id]: 'O2+O1+O1' }).abertas, 1);
  assert.deepEqual(statusFundacao(repo, team(repo)).perguntas[0].respostas, ['O1', 'O2'], 'ordem das opções, sem repetir');
  assert.equal(responderPerguntas(repo, { [b.id]: ['O2'] }).proximo, 'visao');
  const dono = lerFundacao(repo).decisoes.filter((d) => d.origem === 'dono');
  assert.deepEqual(dono.map((d) => [d.pergunta, d.escolha]), [[a.id, a.opcoes[0].escolha], [a.id, a.opcoes[1].escolha], [b.id, b.opcoes[1].escolha]]);
  assert.deepEqual(new Set(lerFundacao(repo).decisoes.map((d) => d.id)).size, lerFundacao(repo).decisoes.length, 'ids de decisão únicos');
});

test('F5: o prompt do arquiteto não cita arquivo do Batuta e manda numerar a ADR a partir do próximo número livre', async () => {
  const repo = projeto();
  mkdirSync(join(repo, 'docs', 'adr'), { recursive: true });
  writeFileSync(join(repo, 'docs', 'adr', '0004-algo.md'), '# ADR 4\n');
  const base = agentes();
  iniciarFundacao(repo, { descricao: PRODUTO });
  await rodarAteODono(repo, team(repo), { executar: base.executar });
  responderPerguntas(repo, Object.fromEntries(lerFundacao(repo).perguntas.map((q) => [q.id, 'O1'])));
  await rodarAteODono(repo, team(repo), { executar: base.executar });
  const p = base.chamadas.find((c) => c.etapa === 'arquitetura').prompt;
  assert.doesNotMatch(p, /archify|ADR 0001/);
  assert.match(p, /"schema": 1, "projeto", "linguagem" \(SÓ um destes códigos: js, ts, py, go, rb, java, rust, outra[^)]*\), "modulos"/);
  assert.match(p, /próximo número livre em docs\/adr\/ \(hoje 0005\)/);
});

test('F6: aprovar commita a fundação (só os caminhos dela) na branch atual; mudança do dono fica solta; fundacao.json não entra', async () => {
  const repo = projeto();
  const { executar } = agentes();
  iniciarFundacao(repo, { descricao: PRODUTO });
  await rodarAteODono(repo, team(repo), { executar });
  responderPerguntas(repo, Object.fromEntries(lerFundacao(repo).perguntas.map((q) => [q.id, 'O1'])));
  await rodarAteODono(repo, team(repo), { executar });
  writeFileSync(join(repo, 'README.md'), '# x\nmudança do dono\n');
  writeFileSync(join(repo, 'notas.txt'), 'solto\n');
  const out = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8', windowsHide: true }).trim();
  const antes = out('rev-parse', 'HEAD');
  const ap = aprovarFundacao(repo, { por: 'dono' });
  assert.ok(ap.commit && ap.commit !== antes, JSON.stringify(ap));
  assert.equal(out('log', '-1', '--format=%s'), 'docs: fundação aprovada pelo dono');
  assert.equal(out('branch', '--show-current'), 'main');
  const arquivos = out('show', '--name-only', '--format=', 'HEAD').split('\n').filter(Boolean);
  for (const esperado of ['VISION.md', 'docs/fundacao/debate.md', 'docs/fundacao/visao-proposta.md', 'docs/arquitetura/arquitetura.json']) assert.ok(arquivos.includes(esperado), esperado);
  assert.ok(arquivos.some((a) => /^docs\/adr\/.+\.md$/.test(a)), 'ADRs');
  assert.ok(arquivos.every((a) => a === 'VISION.md' || /^docs\/(fundacao|arquitetura|adr)\//.test(a)), arquivos.join(','));
  const status = out('status', '--porcelain');
  assert.match(status, /M README\.md/, 'mudança do dono continua solta');
  assert.match(status, /\?\? notas\.txt/);
  assert.match(status, /\.agy-sdlc\/fundacao\.json/, 'estado local não é commitado');
  // A demanda nasce da base já com visão e arquitetura.
  assert.equal(out('show', 'HEAD:VISION.md'), readFileSync(join(repo, 'VISION.md'), 'utf8').trim());
});

test('aprovar devolve as linhas de Áreas protegidas que não viraram caminho', async () => {
  const repo = projeto();
  const { executar } = agentes();
  iniciarFundacao(repo, { descricao: PRODUTO });
  await rodarAteODono(repo, team(repo), { executar });
  responderPerguntas(repo, Object.fromEntries(lerFundacao(repo).perguntas.map((q) => [q.id, 'O1'])));
  await rodarAteODono(repo, team(repo), { executar });
  const base = readFileSync(join(repo, 'docs', 'fundacao', 'visao-proposta.md'), 'utf8').replace(/## Áreas protegidas[\s\S]*$/, '');
  const texto = `${base}## Áreas protegidas\n- \`src/storage/**\` (escrita atômica)\n- Exposição de rede (\`HOST\` / bind além de \`127.0.0.1\`)\n`;
  const ap = aprovarFundacao(repo, { texto, por: 'dono' });
  assert.equal(ap.ok, true);
  assert.equal(ap.areas_ignoradas.length, 1);
  assert.match(ap.areas_ignoradas[0].linha, /^Exposição de rede/);
  assert.match(ap.areas_ignoradas[0].motivo, /não é caminho de arquivo/);
  assert.match(ap.aviso, /Exposição de rede/);
});

test('F6: sem git a aprovação vale e avisa que não commitou; o adopt ignora .agy-sdlc/fundacao.json', async () => {
  const repo = projeto();
  const { executar } = agentes();
  iniciarFundacao(repo, { descricao: PRODUTO });
  await rodarAteODono(repo, team(repo), { executar });
  responderPerguntas(repo, Object.fromEntries(lerFundacao(repo).perguntas.map((q) => [q.id, 'O1'])));
  await rodarAteODono(repo, team(repo), { executar });
  const g = join(repo, '.git');
  execFileSync(process.execPath, ['-e', 'require("fs").renameSync(process.argv[1], process.argv[2])', g, `${g}-off`], { windowsHide: true });
  const ap = aprovarFundacao(repo, { por: 'dono' });
  assert.equal(ap.ok, true);
  assert.equal(ap.commit, null);
  assert.match(ap.commit_aviso, /não foi commitada/);
  const novo = mkdtempSync(join(tmpdir(), 'agy-adopt-fj-'));
  git(novo, 'init', '-q', '-b', 'main');
  writeFileSync(join(novo, 'README.md'), '# n\n');
  git(novo, 'add', '.'); git(novo, 'commit', '-q', '-m', 'init');
  assert.equal(hub(novo, ['adopt']).ok, true);
  assert.match(readFileSync(join(novo, '.gitignore'), 'utf8'), /^\.agy-sdlc\/fundacao\.json$/m);
});

test('teto de duas rodadas: com o debate fechado, rodar o estágio de novo não chama agente e recompõe as perguntas', async () => {
  const repo = projeto();
  const { executar, chamadas } = agentes();
  iniciarFundacao(repo, { descricao: PRODUTO });
  await rodarEstagio(repo, team(repo), { executar });
  assert.equal(chamadas.length, 6);
  const f = lerFundacao(repo);
  f.estado = 'rodando'; // como se o hub fosse reaberto no meio do estágio
  writeFileSync(join(repo, '.agy-sdlc', 'fundacao.json'), JSON.stringify(f));
  const r = await rodarEstagio(repo, team(repo), { executar });
  assert.equal(chamadas.length, 6, 'não existe terceira rodada');
  assert.equal(r.perguntas, 2);
});

test('a posição da rodada 1 sem decisões, ou um agente sem resultado, repete o estágio e depois bloqueia', async () => {
  const repo = projeto();
  const { executar, chamadas } = agentes({ 'debate-r1-qualidade': { ok: true, resultado: { papel: 'qualidade', status: 'ok', arquivos: [], posicao: { resumo: 'x', decisoes: [] } } } });
  iniciarFundacao(repo, { descricao: PRODUTO });
  let r = await rodarEstagio(repo, team(repo), { executar });
  assert.equal(r.ok, false);
  assert.match(r.motivo, /rodada 1: qualidade: posicao ausente/);
  assert.equal(lerFundacao(repo).estado, 'rodando');
  assert.equal(chamadas.filter((c) => c.papel === 'produto').length, 1);
  await rodarEstagio(repo, team(repo), { executar }); // só quem faltou roda de novo
  assert.equal(chamadas.filter((c) => c.papel === 'produto').length, 1);
  r = await rodarEstagio(repo, team(repo), { executar });
  assert.equal(r.estado, 'bloqueada');
  assert.match(lerFundacao(repo).motivo, /qualidade/);
});

test('arquitetura.json inválido ou decisão estrutural sem ADR volta ao arquiteto com o motivo; passa depois de corrigido', async () => {
  const repo = projeto();
  const base = agentes();
  iniciarFundacao(repo, { descricao: PRODUTO });
  await rodarAteODono(repo, team(repo), { executar: base.executar });
  const f0 = lerFundacao(repo);
  responderPerguntas(repo, Object.fromEntries(f0.perguntas.map((q) => [q.id, 'O1'])));

  const ruim = agentes({ arquiteturaJson: { schema: 1, modulos: [{ id: 'a', caminhos: ['a/**'] }], permite: [{ de: 'a', para: ['b'] }] } });
  await rodarEstagio(repo, team(repo), { executar: ruim.executar }); // visão
  let r = await rodarEstagio(repo, team(repo), { executar: ruim.executar }); // arquitetura inválida
  assert.equal(r.ok, false);
  assert.match(r.motivo, /cita "b"/);
  assert.equal(lerFundacao(repo).estagio, 'arquitetura');

  const semAdr = agentes({ semAdrs: true });
  r = await rodarEstagio(repo, team(repo), { executar: semAdr.executar });
  assert.equal(r.ok, false);
  assert.match(r.motivo, /sem ADR/);
  assert.match(semAdr.chamadas[0].prompt, /cita "b"/, 'a falha anterior vai no prompt da nova tentativa');

  const bom = agentes();
  r = await rodarEstagio(repo, team(repo), { executar: bom.executar });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(lerFundacao(repo).estagio, 'qualidade');
});

test('projeto existente: o arquiteto lê o código, desenha o que existe e os desvios viram backlog; nada é refatorado', async () => {
  const repo = projeto({ modo: 'avisar', codigo: true });
  assert.equal(projetoTemCodigo(repo), true);
  const { executar, chamadas } = agentes({ desvios: [{ titulo: 'Rota acessa o banco', descricao: 'src/app.js mistura regra e dados', evidencia: 'src/app.js:1' }] });
  iniciarFundacao(repo, { descricao: PRODUTO });
  assert.equal(lerFundacao(repo).existente, true);
  await rodarAteODono(repo, team(repo), { executar });
  responderPerguntas(repo, Object.fromEntries(lerFundacao(repo).perguntas.map((q) => [q.id, 'O1'])));
  await rodarAteODono(repo, team(repo), { executar });
  assert.equal(lerFundacao(repo).estado, 'aguardando_aprovacao');
  assert.match(chamadas.find((c) => c.etapa === 'arquitetura').prompt, /JÁ TEM código[\s\S]*desvios/);
  const backlog = readFileSync(join(repo, 'docs', 'fundacao', 'backlog-desvios.md'), 'utf8');
  assert.match(backlog, /Rota acessa o banco \(src\/app\.js:1\)/);
  assert.equal(readFileSync(join(repo, 'src', 'app.js'), 'utf8'), 'export const soma = (a, b) => a + b;\n', 'o código segue como estava');
  // Projeto existente: a lista de desvios é obrigatória (pode ser vazia).
  const repo2 = projeto({ codigo: true });
  const sem = agentes();
  iniciarFundacao(repo2, { descricao: PRODUTO });
  await rodarAteODono(repo2, team(repo2), { executar: sem.executar });
  responderPerguntas(repo2, Object.fromEntries(lerFundacao(repo2).perguntas.map((q) => [q.id, 'O1'])));
  const r = await rodarAteODono(repo2, team(repo2), { executar: sem.executar });
  assert.equal(r.ok, false);
  assert.match(r.motivo, /devolva "desvios"/);
});

test('gate: exigir recusa feature e enxame sem fundação aprovada, com o motivo; avisar deixa seguir; hotfix, bug e docs não esperam', () => {
  const repo = projeto({ modo: 'exigir' });
  const t = team(repo);
  for (const adw of ['feature', 'enxame']) {
    const r = conferirFundacao(repo, t, adw);
    assert.equal(r.ok, false);
    assert.match(r.erro, /fundação não aprovada/);
    assert.match(r.erro, /fundacao: "exigir"/);
    assert.match(r.erro, /ainda não foi iniciada/);
    assert.match(r.erro, /\/agy-sdlc:fundacao/);
  }
  for (const adw of ['hotfix', 'bug', 'bug-sem-tela', 'docs']) assert.equal(conferirFundacao(repo, t, adw).ok, true, adw);
  iniciarFundacao(repo, { descricao: PRODUTO });
  assert.match(conferirFundacao(repo, t, 'feature').erro, /está em "debate" \(rodando\)/);
  const av = conferirFundacao(repo, { ...t, fundacao: 'avisar' }, 'feature');
  assert.equal(av.ok, true);
  assert.match(av.aviso, /fundação não aprovada/);
  assert.equal(modoFundacao({}), 'avisar', 'sem a chave, projeto antigo só avisa');
  assert.equal(modoFundacao({ fundacao: 'qualquer' }), 'avisar');
  assert.equal(modoFundacao({ fundacao: 'exigir' }), 'exigir');
});

test('hub init: feature antes da aprovação é recusada com o motivo; depois de aprovada o init segue; avisar mostra o aviso', async () => {
  const repo = projeto({ modo: 'exigir' });
  mkdirSync(join(repo, 'specs', 'feat-x', 'tarefas'), { recursive: true });
  writeFileSync(join(repo, 'specs', 'feat-x', 'SPEC.md'), '# SPEC\n\nFeature de teste.\n');
  writeFileSync(join(repo, 'specs', 'feat-x', 'tarefas', 'dev-1.md'), '# dev-1\n\nArquivos seus (só estes): src/x.js\n');
  const recusado = hub(repo, ['init', 'feat-x']);
  assert.equal(recusado.status, 1);
  assert.equal(recusado.ok, false);
  assert.match(recusado.erro, /fundação não aprovada.*exige/);
  assert.ok(!existsSync(join(repo, 'specs', 'feat-x', 'pipeline.json')), 'nada foi aberto');
  // hotfix passa no gate (o init segue até onde der: o erro não é o da fundação).
  const hotfix = hub(repo, ['init', 'feat-x', '--adw', 'hotfix']);
  assert.doesNotMatch(String(hotfix.erro || ''), /fundação/);
  assert.equal(hotfix.ok, true, JSON.stringify(hotfix));
  // Modo avisar: o init abre e traz o aviso.
  const repo2 = projeto({ modo: 'avisar' });
  mkdirSync(join(repo2, 'specs', 'feat-y', 'tarefas'), { recursive: true });
  writeFileSync(join(repo2, 'specs', 'feat-y', 'SPEC.md'), '# SPEC\n\nOutra.\n');
  writeFileSync(join(repo2, 'specs', 'feat-y', 'tarefas', 'dev-1.md'), '# dev-1\n\nArquivos seus (só estes): src/y.js\n');
  const avisado = hub(repo2, ['init', 'feat-y']);
  assert.equal(avisado.ok, true, JSON.stringify(avisado));
  assert.match(avisado.aviso_fundacao, /fundação não aprovada/);
});

test('hub init: com a fundação aprovada pelo dono a feature abre sem aviso', async () => {
  const repo = projeto({ modo: 'exigir' });
  const { executar } = agentes();
  iniciarFundacao(repo, { descricao: PRODUTO });
  await rodarAteODono(repo, team(repo), { executar });
  responderPerguntas(repo, Object.fromEntries(lerFundacao(repo).perguntas.map((q) => [q.id, 'O1'])));
  await rodarAteODono(repo, team(repo), { executar });
  aprovarFundacao(repo, { por: 'dono' });
  assert.ok(existsSync(join(repo, 'VISION.md')));
  git(repo, 'add', '.'); git(repo, 'commit', '-q', '-m', 'fundacao');
  mkdirSync(join(repo, 'specs', 'feat-z', 'tarefas'), { recursive: true });
  writeFileSync(join(repo, 'specs', 'feat-z', 'SPEC.md'), '# SPEC\n\nZ.\n');
  writeFileSync(join(repo, 'specs', 'feat-z', 'tarefas', 'dev-1.md'), '# dev-1\n\nArquivos seus (só estes): src/z.js\n');
  assert.match(hub(repo, ['init', 'feat-z']).erro, /falta o plano/, 'com arquitetura aprovada, o arquiteto confere antes');
  const plano = '<!doctype html><html><body data-slug="feat-z" data-intent="intent/feat-z.md"><h1>Z</h1><div class="phase" data-fase="1" data-status="approved"><ul><li data-id="T1" data-tipo="tarefa" data-dono="dev-1" data-arquivos="src/z.js"><code class="status">[]</code> Z</li><li data-id="A1" data-tipo="aceite" data-prova="tela"><code class="status">[]</code> abrir Z</li></ul></div></body></html>';
  mkdirSync(join(repo, 'docs', 'planos', 'feat-z'), { recursive: true });
  writeFileSync(join(repo, 'docs', 'planos', 'feat-z', 'plano.html'), plano);
  const gerado = hub(repo, ['plano', 'gerar', 'feat-z']);
  assert.equal(gerado.ok, true, JSON.stringify(gerado));
  evento(repo, { tipo: 'plano_conferido', slug: 'feat-z', ok: true, plano: hashDoConteudo(plano) });
  const r = hub(repo, ['init', 'feat-z']);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.aviso_fundacao, undefined);
});

test('só o dono grava a visão: nenhum papel escreve o VISION.md (política) e o orquestrador não responde nem aprova (hub e hook)', () => {
  const cwd = join(tmpdir(), 'proj-politica');
  const pedido = (alvo) => ({ toolCall: { kind: 'edit', title: 'edit', rawInput: { path: alvo }, locations: [{ path: alvo }] }, options: [{ optionId: 'a', kind: 'allow_once' }, { optionId: 'd', kind: 'reject_once' }] });
  for (const papel of PAPEIS) {
    const d = decidir(pedido(join(cwd, 'VISION.md')), { papel, cwd, leitura: [cwd], escrita: [cwd], mcp: [], rede: [] });
    assert.equal(d.decisao, 'negar', `${papel} escreveu o VISION.md`);
    assert.equal(d.regra, 'limite-do-papel');
  }
  // Os papéis técnicos gravam a proposta da fundação (e o arquiteto a arquitetura), nunca a visão oficial.
  const ok = decidir(pedido(join(cwd, 'docs', 'fundacao', 'visao-proposta.md')), { papel: 'produto', cwd, leitura: [cwd], escrita: [cwd], mcp: [], rede: [] });
  assert.equal(ok.decisao, 'permitir');
  // Hub: o orquestrador (marca AGY_SDLC_ORQ) não responde as perguntas nem aprova.
  const repo = projeto();
  iniciarFundacao(repo, { descricao: PRODUTO });
  for (const args of [['fundacao', '--aprovar'], ['fundacao', '--responder', 'Q1=O1']]) {
    const r = hub(repo, args, { AGY_SDLC_ORQ: '1' });
    assert.equal(r.ok, false);
    assert.match(r.erro, /é do dono/);
  }
  assert.ok(!existsSync(join(repo, 'VISION.md')));
  // Hook: o comando do dono é negado ao orquestrador, e a rota do Estúdio também.
  for (const cmd of ['node plugin/hub/agy-hub.mjs fundacao --aprovar', 'node plugin/hub/agy-hub.mjs fundacao --responder Q1=O1']) assert.match(String(comandoDoDono(cmd) || ''), /dono/, cmd);
  assert.match(String(comandoDoDono('curl -X POST http://127.0.0.1:1/api/fundacao/aprovar') || ''), /fundação/);
  assert.equal(comandoDoDono('node plugin/hub/agy-hub.mjs fundacao --rodar'), null, 'rodar é do orquestrador');
  assert.equal(comandoDoDono('node plugin/hub/agy-hub.mjs fundacao --status'), null);
});

test('aprovar antes da hora é recusado; a visão que o dono já tinha fica guardada', async () => {
  const repo = projeto();
  assert.throws(() => aprovarFundacao(repo, {}), /não foi iniciada/);
  iniciarFundacao(repo, { descricao: PRODUTO });
  assert.throws(() => aprovarFundacao(repo, {}), /ainda não chegou à aprovação/);
  assert.throws(() => iniciarFundacao(repo, { descricao: PRODUTO }), /já existe/);
  assert.throws(() => iniciarFundacao(repo, { descricao: 'curto', reiniciar: true }), /descreva o produto/);
  const { executar } = agentes();
  await rodarAteODono(repo, team(repo), { executar });
  responderPerguntas(repo, Object.fromEntries(lerFundacao(repo).perguntas.map((q) => [q.id, 'O1'])));
  await rodarAteODono(repo, team(repo), { executar });
  writeFileSync(join(repo, 'VISION.md'), '# Visão\n\nA visão antiga do dono.\n\n## Objetivos\n- antigo\n');
  assert.throws(() => aprovarFundacao(repo, { texto: '# Visão\n\nsem objetivos\n' }), /Objetivos/);
  aprovarFundacao(repo, {});
  assert.match(readFileSync(join(repo, '.agy-sdlc', 'fundacao', 'VISION.anterior.md'), 'utf8'), /A visão antiga do dono/);
  assert.match(readFileSync(join(repo, 'VISION.md'), 'utf8'), /Criar e concluir tarefas em 3 cliques/);
});

test('adopt: projeto novo grava fundacao "exigir"; projeto que já tem código grava "avisar"', () => {
  const novo = mkdtempSync(join(tmpdir(), 'agy-adopt5-'));
  git(novo, 'init', '-q', '-b', 'main');
  writeFileSync(join(novo, 'README.md'), '# novo\n');
  git(novo, 'add', '.'); git(novo, 'commit', '-q', '-m', 'init');
  assert.equal(hub(novo, ['adopt']).ok, true);
  assert.equal(team(novo).fundacao, 'exigir');
  const velho = mkdtempSync(join(tmpdir(), 'agy-adopt5-'));
  git(velho, 'init', '-q', '-b', 'main');
  mkdirSync(join(velho, 'src'), { recursive: true });
  writeFileSync(join(velho, 'src', 'index.ts'), 'export const x = 1;\n');
  git(velho, 'add', '.'); git(velho, 'commit', '-q', '-m', 'init');
  assert.equal(hub(velho, ['adopt']).ok, true);
  assert.equal(team(velho).fundacao, 'avisar');
  assert.match(readFileSync(join(velho, '.gitignore'), 'utf8'), /\.agy-sdlc\/fundacao\//);
});

test('Estúdio: a rota da fundação mostra o estado, recusa POST sem origem e deixa o dono responder e aprovar', { timeout: 60000 }, async () => {
  process.env.AGY_SDLC_ESTUDIO_REGISTRAR = '0';
  const repo = projeto();
  const { executar } = agentes();
  iniciarFundacao(repo, { descricao: PRODUTO });
  await rodarAteODono(repo, team(repo), { executar });
  const { iniciarEstudio } = await import('../plugin/estudio/server.mjs');
  const e = await iniciarEstudio(repo, 0);
  const base = `http://127.0.0.1:${e.porta}`;
  const cab = { 'x-estudio-token': e.token, 'content-type': 'application/json' };
  try {
    const j = await (await fetch(`${base}/api/fundacao`, { headers: cab })).json();
    assert.equal(j.estado, 'aguardando_dono');
    assert.equal(j.perguntas.length, 2);
    assert.equal(j.aprovada, false);
    const sem = await fetch(`${base}/api/fundacao/responder`, { method: 'POST', headers: cab, body: JSON.stringify({ respostas: { Q1: 'O1' } }) });
    assert.equal(sem.status, 403, 'sem Origin (curl com o token lido do disco) não decide pelo dono');
    const pagina = { ...cab, origin: base };
    const ruim = await fetch(`${base}/api/fundacao/responder`, { method: 'POST', headers: pagina, body: JSON.stringify({ respostas: { Q1: 'O7' } }) });
    assert.equal(ruim.status, 400);
    assert.equal((await ruim.json()).codigo, 'opcao');
    const aprovaCedo = await fetch(`${base}/api/fundacao/aprovar`, { method: 'POST', headers: pagina, body: '{}' });
    assert.equal(aprovaCedo.status, 400);
    assert.ok(!existsSync(join(repo, 'VISION.md')));
    // Prepara o fim da fundação (a rota "responder" dispara o hub; aqui os agentes falsos seguem em processo).
    responderPerguntas(repo, Object.fromEntries(lerFundacao(repo).perguntas.map((q) => [q.id, 'O1'])));
    await rodarAteODono(repo, team(repo), { executar });
    const pronto = await (await fetch(`${base}/api/fundacao`, { headers: cab })).json();
    assert.equal(pronto.estado, 'aguardando_aprovacao');
    assert.match(pronto.proposta, /## Objetivos/);
    const editado = pronto.proposta.replace('em 3 cliques', 'em 2 cliques');
    const ap = await fetch(`${base}/api/fundacao/aprovar`, { method: 'POST', headers: pagina, body: JSON.stringify({ texto: editado }) });
    assert.equal(ap.status, 200, await ap.clone().text());
    assert.equal(readFileSync(join(repo, 'VISION.md'), 'utf8'), editado);
    assert.equal((await ap.json()).aprovacao.por, 'dono');
  } finally { e.fechar(); }
  // O botão e o módulo de tela existem nas três línguas.
  const mod = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'plugin', 'estudio', 'public', 'mod', 'fundacao.js'), 'utf8');
  for (const lang of ['en', 'pt', 'es']) assert.match(mod, new RegExp(`${lang}: \\{ 'fundacao\\.botao'`));
});
