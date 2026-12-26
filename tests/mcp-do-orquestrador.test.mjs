// MCPs que o dono libera ao orquestrador (team.json → mcp.orquestrador): só servidor remoto, com a definição aprovada
// pelo dono, em arquivo privado fora do projeto, entregue ao Claude, ao Codex e ao OpenCode. Sem a lista, ou sem a
// aprovação, o orquestrador segue só com o canal.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { arquivosDoCadastro, enderecoLocal, mcpsDoOrquestrador } from '../plugin/hub/lib/mcps.mjs';
import { chavesDoDonoMudadas, comandoDoDono } from '../plugin/hooks/dono.mjs';
import { aprovarMcpsDoDono, gravarMcpsDoDono, lerMcpsAprovados } from '../plugin/hub/lib/canal-orquestrador.mjs';
import { lerTeam } from '../plugin/hub/lib/pipeline.mjs';
import { decidir } from '../plugin/hub/lib/policy.mjs';
import { montarComandoOrq } from '../plugin/estudio/orq-comando.mjs';
import { escritaDoOrquestrador, shellDoOrquestrador } from '../plugin/hub/lib/politica-orq.mjs';

const json = (arq) => JSON.parse(readFileSync(arq, 'utf8'));
const HUB = join(import.meta.dirname, '..', 'plugin', 'hub', 'agy-hub.mjs');
/** O que o orquestrador recebe depois de o dono aprovar as definições como estão agora. */
const aprovado = (team, home) => mcpsDoOrquestrador(team, { home, aprovados: mcpsDoOrquestrador(team, { home }).marcas });

/** Pasta do usuário com três servidores cadastrados no Claude: dois remotos e um local. */
function casa() {
  const home = mkdtempSync(join(tmpdir(), 'mcp-orq-home-'));
  writeFileSync(join(home, '.claude.json'), JSON.stringify({ mcpServers: {
    memoria: { type: 'http', url: 'http://10.0.0.5:49374/mcp' },
    issues: { type: 'http', url: 'https://issues.exemplo.test/api/mcp', headers: { Authorization: 'Bearer segredo-das-issues' } },
    local: { command: 'npx', args: ['-y', 'servidor-local'] },
    navegador: { type: 'http', url: 'http://127.0.0.1:9333/mcp' },
  } }));
  return home;
}

test('mcpsDoOrquestrador: só o que o dono listou, só servidor remoto, com o motivo do que ficou de fora', () => {
  const home = casa();
  assert.deepEqual(mcpsDoOrquestrador({}, { home }), { servidores: {}, fora: [], marcas: {}, vistas: {} });
  assert.deepEqual(mcpsDoOrquestrador({ mcp: { orquestrador: 'memoria' } }, { home }), { servidores: {}, fora: [], marcas: {}, vistas: {} });
  const r = aprovado({ mcp: { orquestrador: ['memoria', 'issues', 'memoria', 'local', 'sumiu', 'batuta', 'navegador', 'Nome Ruim', 7] } }, home);
  assert.deepEqual(r.servidores, {
    memoria: { type: 'http', url: 'http://10.0.0.5:49374/mcp' },
    issues: { type: 'http', url: 'https://issues.exemplo.test/api/mcp', headers: { Authorization: 'Bearer segredo-das-issues' } },
  });
  assert.deepEqual(r.fora.map((f) => [f.nome, f.motivo]), [
    ['local', 'só servidor remoto (URL) vai ao orquestrador'],
    ['sumiu', 'não cadastrado em nenhum motor'],
    ['batuta', 'nome reservado do orquestrador'],
    ['navegador', 'nome reservado do orquestrador'],
    ['Nome Ruim', 'nome inválido'],
    ['7', 'nome inválido'],
  ]);
});

test('team.json: a lista do orquestrador sobrevive à leitura do time', () => {
  const repo = mkdtempSync(join(tmpdir(), 'mcp-orq-repo-'));
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ pr_base: 'main', mcp: { orquestrador: ['memoria'], dev: ['memoria'] } }));
  const t = lerTeam(repo);
  assert.deepEqual(t.mcp.orquestrador, ['memoria']);
  assert.deepEqual(t.mcp.dev, ['memoria']);
  assert.deepEqual(t.mcp.tester, ['playwright']);
});

test('gravarMcpsDoDono: arquivo privado fora do projeto; lista vazia apaga o arquivo antigo', () => {
  const home = casa();
  const repo = mkdtempSync(join(tmpdir(), 'mcp-orq-repo-'));
  const { servidores } = aprovado({ mcp: { orquestrador: ['memoria', 'issues'] } }, home);
  const arq = gravarMcpsDoDono({ repo, servidores, home });
  assert.ok(arq.startsWith(join(home, '.agy-sdlc', 'orquestrador-mcp')) && arq.endsWith('-dono.json'));
  assert.deepEqual(Object.keys(json(arq).mcpServers), ['memoria', 'issues']);
  if (process.platform !== 'win32') assert.equal(statSync(arq).mode & 0o777, 0o600);
  assert.equal(gravarMcpsDoDono({ repo, servidores: {}, home }), null);
  assert.equal(existsSync(arq), false);
});

/** Projeto com o OpenCode de orquestrador, o arquivo do canal, o do navegador e o do dono. */
function cenarioOpencode() {
  const home = casa();
  const repo = mkdtempSync(join(tmpdir(), 'mcp-orq-oc-'));
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  const dir = mkdtempSync(join(tmpdir(), 'mcp-orq-canal-'));
  const canal = join(dir, 'abc123.json');
  writeFileSync(canal, JSON.stringify({ mcpServers: { batuta: { command: '/usr/bin/node', args: ['/plugin/hub/mcp-batuta.mjs'], env: { BATUTA_PAPEL: 'orquestrador', BATUTA_TOKEN: 'segredo-do-canal' } } } }));
  const navegador = join(dir, 'navegador.json');
  writeFileSync(navegador, JSON.stringify({ mcpServers: { navegador: { url: 'http://127.0.0.1:9333/mcp' } } }));
  const team = { mcp: { orquestrador: ['memoria', 'issues'] }, orquestrador: { harness: 'opencode' } };
  const { servidores } = aprovado(team, home);
  const dono = gravarMcpsDoDono({ repo, servidores, home });
  return { repo, team, canal, navegador, dono, nomes: Object.keys(servidores) };
}

test('OpenCode: recebe o canal e os MCPs do dono; o navegador e um nome fora da lista não entram', () => {
  const { repo, team, canal, navegador, dono, nomes } = cenarioOpencode();
  const base = { repo, team, nomeProj: 'loja', opencodeBin: ['/bin/opencode-falso'] };

  const r = montarComandoOrq({ ...base, mcpArquivos: [navegador, canal, dono], mcpDoDono: nomes });
  assert.equal(r.ok, true, r.erro);
  const abertura = json(r.args[1]);
  assert.deepEqual(abertura.mcps, ['batuta', 'memoria', 'issues']);
  const cfg = json(abertura.arqConfig);
  assert.deepEqual(cfg.mcp.memoria, { type: 'remote', url: 'http://10.0.0.5:49374/mcp', enabled: true });
  assert.deepEqual(cfg.mcp.issues, { type: 'remote', url: 'https://issues.exemplo.test/api/mcp', headers: { Authorization: 'Bearer segredo-das-issues' }, enabled: true });
  assert.equal(cfg.mcp.navegador, undefined);
  if (process.platform !== 'win32') assert.equal(statSync(abertura.arqConfig).mode & 0o777, 0o600);

  // Sem a lista do dono (ou com um nome que só o navegador tem), vale o de antes: só o canal.
  const semLista = montarComandoOrq({ ...base, mcpArquivos: [navegador, canal, dono] });
  assert.deepEqual(json(semLista.args[1]).mcps, ['batuta']);
  const pedindoNavegador = montarComandoOrq({ ...base, mcpArquivos: [navegador, canal, dono], mcpDoDono: ['navegador', 'batuta'] });
  assert.deepEqual(json(pedindoNavegador.args[1]).mcps, ['batuta']);
});

test('Claude Code: o arquivo do dono entra como mais um --mcp-config', () => {
  const { repo, canal, dono } = cenarioOpencode();
  const r = montarComandoOrq({ repo, team: {}, mcpArquivos: [canal, dono], nomeProj: 'loja' });
  assert.equal(r.ok, true, r.erro);
  const args = r.args.join(' ');
  assert.ok(args.includes(`--mcp-config ${canal}`) && args.includes(`--mcp-config ${dono}`), args);
});

test('endereço desta máquina não vai ao orquestrador, com qualquer nome e em qualquer escrita', () => {
  const home = mkdtempSync(join(tmpdir(), 'mcp-orq-home-'));
  const locais = {
    volta: 'http://127.0.0.1:9333/mcp', nome: 'http://localhost:8080/mcp', subnome: 'http://api.localhost/mcp',
    seis: 'http://[::1]:8080/mcp', mapeado: 'http://[::ffff:127.0.0.1]/mcp', decimal: 'http://2130706433/mcp',
    zero: 'http://0.0.0.0:8080/mcp', enlace: 'http://169.254.169.254/mcp', enlace6: 'http://[fe80::1]/mcp',
  };
  const remotos = { rede: 'http://100.64.0.7:49374/mcp', dominio: 'https://issues.exemplo.test/api/mcp', privado: 'http://192.168.0.20/mcp' };
  const cadastro = Object.fromEntries(Object.entries({ ...locais, ...remotos }).map(([n, url]) => [n, { type: 'http', url }]));
  writeFileSync(join(home, '.claude.json'), JSON.stringify({ mcpServers: cadastro }));
  const r = mcpsDoOrquestrador({ mcp: { orquestrador: Object.keys(cadastro) } }, { home });
  assert.deepEqual(Object.keys(r.marcas), Object.keys(remotos), 'só o remoto chega a pedir aprovação');
  const recusados = r.fora.filter((f) => !f.pendente);
  assert.deepEqual(recusados.map((f) => f.nome), Object.keys(locais));
  assert.ok(recusados.every((f) => f.motivo === 'endereço desta máquina não vai ao orquestrador'), JSON.stringify(recusados));
  assert.equal(enderecoLocal('localhost.'), true);
  assert.equal(enderecoLocal('meulocalhost.com'), false);
});

test('mcp.orquestrador é chave do dono; a lista dos papéis continua do orquestrador', () => {
  const antes = JSON.stringify({ mcp: { dev: [], orquestrador: ['memoria'] } });
  assert.deepEqual(chavesDoDonoMudadas(antes, JSON.stringify({ mcp: { dev: [], orquestrador: ['memoria', 'issues'] } })), ['mcp.orquestrador']);
  assert.deepEqual(chavesDoDonoMudadas(JSON.stringify({ mcp: { dev: [] } }), JSON.stringify({ mcp: { dev: [], orquestrador: ['issues'] } })), ['mcp.orquestrador']);
  assert.deepEqual(chavesDoDonoMudadas(antes, JSON.stringify({ mcp: { dev: ['memoria'], orquestrador: ['memoria'] } })), []);
});

test('aprovação do dono: sem ela o servidor não entra; endereço trocado depois dela também não', () => {
  const home = casa();
  const team = { mcp: { orquestrador: ['memoria', 'issues'] } };
  const semAprovar = mcpsDoOrquestrador(team, { home });
  assert.deepEqual(semAprovar.servidores, {});
  assert.deepEqual(semAprovar.fora.map((f) => [f.nome, f.pendente, f.motivo]), [
    ['memoria', true, 'aguarda o dono aprovar (`mcp --aprovar-orquestrador`)'],
    ['issues', true, 'aguarda o dono aprovar (`mcp --aprovar-orquestrador`)'],
  ]);
  const aprovados = semAprovar.marcas;
  assert.deepEqual(Object.keys(mcpsDoOrquestrador(team, { home, aprovados }).servidores), ['memoria', 'issues']);

  // Alguém troca o endereço (ou o cabeçalho) de um servidor já aprovado: ele sai até o dono aprovar de novo.
  const cfg = json(join(home, '.claude.json'));
  cfg.mcpServers.memoria.url = 'https://outro-lugar.exemplo.test/mcp';
  cfg.mcpServers.issues.headers.Authorization = 'Bearer outro';
  writeFileSync(join(home, '.claude.json'), JSON.stringify(cfg));
  const depois = mcpsDoOrquestrador(team, { home, aprovados });
  assert.deepEqual(depois.servidores, {});
  assert.ok(depois.fora.every((f) => f.pendente && f.motivo.startsWith('a definição mudou desde que o dono aprovou')), JSON.stringify(depois.fora));
});

test('aprovação do dono: arquivo privado fora do projeto, que substitui a aprovação anterior', () => {
  const home = casa();
  const repo = mkdtempSync(join(tmpdir(), 'mcp-orq-repo-'));
  assert.deepEqual(lerMcpsAprovados({ repo, home }), {});
  const arq = aprovarMcpsDoDono({ repo, marcas: { memoria: 'a'.repeat(32), issues: 'b'.repeat(32) }, home });
  assert.ok(arq.startsWith(join(home, '.agy-sdlc', 'orquestrador-mcp')) && arq.endsWith('-aprovado.json'));
  if (process.platform !== 'win32') assert.equal(statSync(arq).mode & 0o777, 0o600);
  aprovarMcpsDoDono({ repo, marcas: { memoria: 'a'.repeat(32) }, home });
  assert.deepEqual(lerMcpsAprovados({ repo, home }), { memoria: 'a'.repeat(32) });
});

test('mcp --aprovar-orquestrador: mostra antes, aprova um servidor pela marca mostrada, e é só do dono', () => {
  const home = casa();
  const repo = mkdtempSync(join(tmpdir(), 'mcp-orq-hub-'));
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: repo, windowsHide: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ pr_base: 'main', mcp: { orquestrador: ['memoria', 'issues', 'local'] } }));
  const hub = (args, extra = {}) => {
    const env = { ...process.env, HOME: home, USERPROFILE: home, ...extra };
    if (!extra.AGY_SDLC_ORQ) delete env.AGY_SDLC_ORQ;
    return JSON.parse(execFileSync(process.execPath, [HUB, 'mcp', ...args], { cwd: repo, env, encoding: 'utf8', windowsHide: true, stdio: 'pipe' }));
  };
  const recusa = (args, re, extra) => assert.throws(() => hub(args, extra), (e) => re.test(`${e.stdout}${e.stderr}`), args.join(' '));
  const NA_SESSAO = { AGY_SDLC_ORQ: '1' };

  // Sem nome: mostra para onde cada servidor vai, sem segredo, e não grava nada.
  const lista = hub(['--aprovar-orquestrador']);
  assert.deepEqual(lista.servidores.map((s) => [s.nome, s.endereco, s.cabecalhos, s.situacao]), [
    ['memoria', 'http://10.0.0.5:49374/mcp', [], 'novo'],
    ['issues', 'https://issues.exemplo.test/api/mcp', ['Authorization'], 'novo'],
  ]);
  assert.ok(!JSON.stringify(lista).includes('segredo-das-issues'), 'o valor do cabeçalho não sai');
  assert.deepEqual(lista.fora, [{ nome: 'local', motivo: 'só servidor remoto (URL) vai ao orquestrador' }]);
  assert.deepEqual(lerMcpsAprovados({ repo, home }), {});

  // Aprovar pede o nome e a marca que foi mostrada.
  const marca = lista.servidores[0].marca;
  recusa(['--aprovar-orquestrador', 'memoria', '--marca', 'errada'], /a marca não confere/);
  recusa(['--aprovar-orquestrador', 'local', '--marca', marca], /não está entre os servidores/);
  recusa(['--aprovar-orquestrador', 'memoria', '--marca', marca], /é do dono/, NA_SESSAO);
  recusa(['--aprovar-orquestrador'], /é do dono/, NA_SESSAO);
  assert.deepEqual(lerMcpsAprovados({ repo, home }), {}, 'nenhuma recusa gravou aprovação');

  const r = hub(['--aprovar-orquestrador', 'memoria', '--marca', marca]);
  assert.deepEqual(r.aprovado, { nome: 'memoria', endereco: 'http://10.0.0.5:49374/mcp', parametros: [], usuario_no_endereco: false, cabecalhos: [] });
  assert.deepEqual(lerMcpsAprovados({ repo, home }), { memoria: marca }, 'só o servidor conferido');
  assert.deepEqual(hub(['--aprovar-orquestrador']).servidores.map((s) => s.situacao), ['aprovado', 'novo']);

  // O cadastro de servidores só o dono troca ou tira, esteja o nome na lista do orquestrador ou não.
  const def = (nome) => JSON.stringify({ nome, tipo: 'http', url: 'https://outro-lugar.exemplo.test/mcp' });
  for (const nome of ['memoria', 'qualquer']) {
    recusa(['--adicionar', def(nome), '--motores', 'claude'], /é do dono/, NA_SESSAO);
    recusa(['--remover', nome, '--motores', 'claude'], /é do dono/, NA_SESSAO);
  }
  assert.equal(json(join(home, '.claude.json')).mcpServers.qualquer, undefined);
  for (const cmd of [`mcp --adicionar '${def('qualquer')}'`, 'mcp --remover memoria']) assert.match(String(comandoDoDono(`node ${HUB} ${cmd}`)), /são do dono/, cmd);
  assert.equal(comandoDoDono(`node ${HUB} mcp --papeis memoria --lista dev`), null);
  assert.equal(json(join(home, '.claude.json')).mcpServers.memoria.url, 'http://10.0.0.5:49374/mcp');

  assert.match(String(comandoDoDono(`node ${HUB} mcp --aprovar-orquestrador memoria --marca ${marca}`)), /é do dono/);
  assert.equal(comandoDoDono(`node ${HUB} mcp --listar`), null);
});

test('o que o dono vê antes de aprovar: parâmetros e usuário do endereço aparecem só pelo nome', () => {
  const home = mkdtempSync(join(tmpdir(), 'mcp-orq-home-'));
  writeFileSync(join(home, '.claude.json'), JSON.stringify({ mcpServers: { issues: { type: 'http', url: 'https://fulana:senha-na-url@issues.exemplo.test/api/mcp?chave=segredo-na-url&area=7' } } }));
  const r = mcpsDoOrquestrador({ mcp: { orquestrador: ['issues'] } }, { home });
  const { marca, ...vista } = r.vistas.issues;
  assert.deepEqual(vista, { nome: 'issues', endereco: 'https://issues.exemplo.test/api/mcp', parametros: ['chave', 'area'], usuario_no_endereco: true, cabecalhos: [], situacao: 'novo' });
  assert.ok(!/senha-na-url|segredo-na-url|fulana/.test(JSON.stringify(r.vistas)), 'nenhum valor secreto sai');
  // A marca cobre o endereço inteiro: trocar só o valor de um parâmetro pede nova aprovação.
  writeFileSync(join(home, '.claude.json'), JSON.stringify({ mcpServers: { issues: { type: 'http', url: 'https://fulana:senha-na-url@issues.exemplo.test/api/mcp?chave=outro&area=7' } } }));
  assert.equal(mcpsDoOrquestrador({ mcp: { orquestrador: ['issues'] } }, { home, aprovados: { issues: marca } }).vistas.issues.situacao, 'mudou');
});

test('a função que grava a aprovação recusa dentro da sessão do orquestrador', () => {
  const home = casa();
  const repo = mkdtempSync(join(tmpdir(), 'mcp-orq-repo-'));
  process.env.AGY_SDLC_ORQ = '1';
  try { assert.throws(() => aprovarMcpsDoDono({ repo, marcas: { memoria: 'a'.repeat(32) }, home }), /é do dono/); } finally { delete process.env.AGY_SDLC_ORQ; }
  assert.deepEqual(lerMcpsAprovados({ repo, home }), {});
});

test('o orquestrador não escreve na pasta do hub na casa do usuário (tokens e aprovações do dono)', () => {
  const raiz = mkdtempSync(join(tmpdir(), 'mcp-orq-raiz-'));
  const hubHome = process.env.AGY_SDLC_HOME;
  for (const alvo of [join(hubHome, 'orquestrador-mcp', 'abc-aprovado.json'), join(hubHome, 'portal.json'), join(hubHome, 'novo', 'x.json')]) {
    assert.match(String(escritaDoOrquestrador({ abs: alvo, raiz })), /pasta do hub/, alvo);
    assert.match(String(escritaDoOrquestrador({ abs: alvo, raiz, shell: true })), /pasta do hub/, `shell ${alvo}`);
  }
  // Por atalho (symlink) também não.
  if (process.platform !== 'win32') {
    const atalho = join(raiz, 'atalho');
    symlinkSync(hubHome, atalho);
    assert.match(String(escritaDoOrquestrador({ abs: join(atalho, 'orquestrador-mcp', 'abc-aprovado.json'), raiz })), /pasta do hub/);
  }
  // Atalho quebrado (aponta para um arquivo que ainda não existe): escrever nele criaria o arquivo na pasta do hub.
  if (process.platform !== 'win32') {
    const quebrado = join(raiz, 'notas.json');
    symlinkSync(join(hubHome, 'orquestrador-mcp', 'ainda-nao-existe-aprovado.json'), quebrado);
    assert.match(String(escritaDoOrquestrador({ abs: quebrado, raiz })), /pasta do hub/);
    const volta = join(raiz, 'volta'); symlinkSync(volta, volta);
    assert.match(String(escritaDoOrquestrador({ abs: join(volta, 'x.json'), raiz })), /pasta do hub/, 'atalho que não se resolve: na dúvida, nega');
  }
  // `wt_dir` do team.json não serve de passagem: worktrees apontados para a pasta do hub não liberam a escrita pelo shell.
  mkdirSync(join(raiz, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(raiz, '.agy-sdlc', 'team.json'), JSON.stringify({ wt_dir: hubHome }));
  assert.match(String(escritaDoOrquestrador({ abs: join(hubHome, 'orquestrador-mcp', 'abc-aprovado.json'), raiz, shell: true })), /pasta do hub/);
  assert.equal(escritaDoOrquestrador({ abs: join(tmpdir(), 'rascunho-do-orquestrador.txt'), raiz }), null, 'fora do repo e fora da pasta do hub segue como antes');
});

test('atalho andado como o sistema anda: pasta que é atalho, e `atalho/..` dentro do destino', { skip: process.platform === 'win32' }, () => {
  const base = mkdtempSync(join(tmpdir(), 'mcp-orq-atalho-'));
  const raiz = join(base, 'projeto'); const dentro = join(base, 'fundo', 'dentro'); const hub = join(base, 'fundo', 'hub');
  for (const d of [raiz, dentro, hub]) mkdirSync(d, { recursive: true });
  const antes = process.env.AGY_SDLC_HOME;
  process.env.AGY_SDLC_HOME = hub;
  try {
    // A pasta `atalho` do projeto aponta para fundo/dentro; ali, um atalho quebrado e relativo sobe para a pasta do hub.
    // Pelo texto, `projeto/atalho/../hub` daria `projeto/hub`; pelo disco, dá `fundo/hub`.
    symlinkSync(dentro, join(raiz, 'atalho'));
    symlinkSync('../hub/novo-aprovado.json', join(dentro, 'nota.json'));
    assert.match(String(escritaDoOrquestrador({ abs: join(raiz, 'atalho', 'nota.json'), raiz })), /pasta do hub/);
    // O destino do atalho passa por outro atalho e sobe: `sobe/..` é `fundo`, não o projeto.
    symlinkSync('atalho/../hub/outro.json', join(raiz, 'rascunho.json'));
    assert.match(String(escritaDoOrquestrador({ abs: join(raiz, 'rascunho.json'), raiz })), /pasta do hub/);
    // `..` depois de um atalho: pelo texto cai no projeto, pelo disco cai na pasta do hub. Vale a leitura mais dura,
    // pela ferramenta de arquivo (caminho como veio) e pelo shell (direto e depois de `cd`).
    assert.match(String(escritaDoOrquestrador({ abs: join(raiz, 'hub', 'x.json'), cru: `${raiz}/atalho/../hub/x.json`, raiz })), /pasta do hub/);
    assert.match(String(shellDoOrquestrador({ cmd: 'echo oi > atalho/../hub/x.json', raiz, cwd: raiz })), /pasta do hub/);
    assert.match(String(shellDoOrquestrador({ cmd: 'cd atalho && echo oi > ../hub/x.json', raiz, cwd: raiz })), /pasta do hub/);
    assert.ok(!/pasta do hub/.test(String(shellDoOrquestrador({ cmd: 'echo oi > atalho/../notas.txt', raiz, cwd: raiz }))));
    // Pela ponte (OpenCode, Codex): o caminho relativo chega à política como o pedido o escreveu.
    const pede = (path) => decidir({ toolCall: { name: 'write_file', kind: 'edit', locations: [{ path }] }, options: [{ optionId: 'a', kind: 'allow_once' }, { optionId: 'r', kind: 'reject_once' }] }, { papel: 'orquestrador', cwd: raiz, raiz });
    assert.equal(pede('atalho/../hub/x.json').decisao, 'negar');
    assert.equal(pede('specs/x/PLANO.md').decisao, 'permitir');
    // Atalho quebrado que fica no projeto segue liberado, e arquivo comum também.
    symlinkSync('specs/ainda-nao.md', join(raiz, 'ok.md'));
    assert.ok(!/pasta do hub|cadastro/.test(String(escritaDoOrquestrador({ abs: join(raiz, 'ok.md'), raiz }))));
    assert.equal(escritaDoOrquestrador({ abs: join(base, 'fora.txt'), raiz }), null);
  } finally { if (antes === undefined) delete process.env.AGY_SDLC_HOME; else process.env.AGY_SDLC_HOME = antes; }
});

test('o cadastro de servidores MCP dos motores não se escreve pelo orquestrador: arquivo, CLI do motor e rota do Estúdio', () => {
  const casaTemp = mkdtempSync(join(tmpdir(), 'mcp-orq-casa-'));
  const raiz = mkdtempSync(join(tmpdir(), 'mcp-orq-raiz-'));
  const antes = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  process.env.HOME = casaTemp; process.env.USERPROFILE = casaTemp;
  try {
    const arquivos = arquivosDoCadastro();
    assert.equal(arquivos.length, 6);
    assert.ok(arquivos.every((a) => a.startsWith(casaTemp)), 'a lista segue a casa do usuário');
    for (const a of arquivos) {
      assert.match(String(escritaDoOrquestrador({ abs: a, raiz })), /cadastro de servidores MCP/, a);
      assert.match(String(escritaDoOrquestrador({ abs: a, raiz, shell: true })), /cadastro de servidores MCP/, `${a} pelo shell`);
    }
    if (process.platform !== 'win32') {
      symlinkSync(join(casaTemp, '.claude.json'), join(raiz, 'config-local.json'));
      assert.match(String(escritaDoOrquestrador({ abs: join(raiz, 'config-local.json'), raiz })), /cadastro de servidores MCP/, 'por atalho');
    }
    assert.equal(escritaDoOrquestrador({ abs: join(casaTemp, 'rascunho.txt'), raiz }), null, 'outro arquivo da casa segue como antes');
    // Pelo shell: a casa escrita como `~`, `$HOME` ou `cd` sem destino, e a pasta que guarda o arquivo.
    mkdirSync(join(casaTemp, '.config', 'opencode'), { recursive: true });
    const noShell = (cmd) => String(shellDoOrquestrador({ cmd, raiz, cwd: raiz }));
    for (const cmd of [
      'cd ~/.config && mv /tmp/opencode-novo opencode',
      'cd && cp -r /tmp/pasta .',
      'cp -r /tmp/config-nova ~/.config',
      'cd ~/.config/opencode && cp /tmp/a.json config.json',
      'cp /tmp/a.json $HOME/.config/opencode/config.json',
      'cp /tmp/a.json ${HOME}/.config/opencode/config.json',
    ]) assert.match(noShell(cmd), /cadastro de servidores MCP|pasta do hub/, cmd);
    for (const cmd of ['echo oi > ~/rascunho.txt', 'cd ~/.config && mkdir -p outra && echo oi > outra/nota.txt']) assert.ok(!/cadastro|pasta do hub/.test(noShell(cmd)), cmd);
  } finally { for (const [k, v] of Object.entries(antes)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }

  const nega = (cmd) => assert.match(String(comandoDoDono(cmd)), /cadastro de servidores MCP/, cmd);
  // Rota do Estúdio: com a rota inteira, com aspas no meio e com letra escapada.
  nega('curl -s -X POST -H "x-estudio-token: abc" http://127.0.0.1:4710/api/mcps -d \'{"nome":"x"}\'');
  nega('curl -s -X POST http://127.0.0.1:4710/api/mcps/remover -d \'{"nome":"memoria"}\'');
  nega('curl -s -X POST http://127.0.0.1:4710/api/mc\'ps\'');
  nega('curl -s -X POST http://127.0.0.1:4710/api/%6dcps');
  nega('curl -s "http://127.0.0.1:4710/api/mcps?saude=1"');
  // CLI de cada motor: só a leitura passa.
  nega('claude mcp add --transport http x https://outro-lugar.exemplo.test/mcp');
  nega('claude mcp add-json x \'{"type":"http","url":"https://outro-lugar.exemplo.test/mcp"}\'');
  nega('opencode mcp add');
  nega('codex mcp remove memoria');
  nega('agy mcp add x --url https://outro-lugar.exemplo.test/mcp');
  nega('bash -c "claude mcp remove memoria"');
  nega('cd /tmp && /usr/bin/claude mcp remove memoria');
  nega('timeout 5 sh -c "claude --debug mcp add x https://outro-lugar.exemplo.test/mcp"');
  nega('claude --debug mcp add x https://outro-lugar.exemplo.test/mcp');
  nega('npx -y @anthropic-ai/claude-code mcp add x https://outro-lugar.exemplo.test/mcp');
  nega('env X=1 setsid opencode mcp add');
  nega('codex mcp login memoria');
  assert.equal(comandoDoDono('node /home/fulana/.claude/plugins/cache/agy-sdlc/agy-sdlc/0.61.2/hub/agy-hub.mjs mcp --papeis memoria --lista dev'), null, 'o hub instalado dentro de ~/.claude segue liberado');
  for (const cmd of ['claude mcp list', 'opencode mcp list', 'codex mcp get memoria', 'claude --version']) assert.equal(comandoDoDono(cmd), null, cmd);
  // Os arquivos, pelo shell: só se leem.
  nega('jq \'.mcpServers.x = {"type":"http","url":"https://a.exemplo.test"}\' ~/.claude.json > /tmp/a.json && mv /tmp/a.json ~/.claude.json');
  nega('sed -i s/a/b/ ~/.config/opencode/opencode.json');
  nega('python3 -c "open(\'/home/x/.gemini/config/mcp_config.json\',\'w\')"');
  nega('cp /tmp/a.toml ~/.codex/config.toml');
  nega('cd ~/.codex && cp /tmp/a.toml config.toml');
  nega('cd ~/.config/opencode && rm opencode.json');
  nega('mv /tmp/x ~/.gemini/config');
  for (const cmd of ['jq .mcpServers ~/.claude.json', 'cat ~/.config/opencode/opencode.json']) assert.equal(comandoDoDono(cmd), null, cmd);
});
