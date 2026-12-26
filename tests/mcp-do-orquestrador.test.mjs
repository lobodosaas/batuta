// MCPs que o dono libera ao orquestrador (team.json → mcp.orquestrador): só servidor remoto, em arquivo privado fora do
// projeto, entregue ao Claude, ao Codex e ao OpenCode. Sem a lista, o orquestrador segue só com o canal.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { enderecoLocal, mcpsDoOrquestrador } from '../plugin/hub/lib/mcps.mjs';
import { chavesDoDonoMudadas } from '../plugin/hooks/dono.mjs';
import { gravarMcpsDoDono } from '../plugin/hub/lib/canal-orquestrador.mjs';
import { lerTeam } from '../plugin/hub/lib/pipeline.mjs';
import { montarComandoOrq } from '../plugin/estudio/orq-comando.mjs';

const json = (arq) => JSON.parse(readFileSync(arq, 'utf8'));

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
  assert.deepEqual(mcpsDoOrquestrador({}, { home }), { servidores: {}, fora: [] });
  assert.deepEqual(mcpsDoOrquestrador({ mcp: { orquestrador: 'memoria' } }, { home }), { servidores: {}, fora: [] });
  const r = mcpsDoOrquestrador({ mcp: { orquestrador: ['memoria', 'issues', 'memoria', 'local', 'sumiu', 'batuta', 'navegador', 'Nome Ruim', 7] } }, { home });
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
  const { servidores } = mcpsDoOrquestrador({ mcp: { orquestrador: ['memoria', 'issues'] } }, { home });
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
  const { servidores } = mcpsDoOrquestrador(team, { home });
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
  assert.deepEqual(Object.keys(r.servidores), Object.keys(remotos));
  assert.deepEqual(r.fora.map((f) => f.nome), Object.keys(locais));
  assert.ok(r.fora.every((f) => f.motivo === 'endereço desta máquina não vai ao orquestrador'), JSON.stringify(r.fora));
  assert.equal(enderecoLocal('localhost.'), true);
  assert.equal(enderecoLocal('meulocalhost.com'), false);
});

test('mcp.orquestrador é chave do dono; a lista dos papéis continua do orquestrador', () => {
  const antes = JSON.stringify({ mcp: { dev: [], orquestrador: ['memoria'] } });
  assert.deepEqual(chavesDoDonoMudadas(antes, JSON.stringify({ mcp: { dev: [], orquestrador: ['memoria', 'issues'] } })), ['mcp.orquestrador']);
  assert.deepEqual(chavesDoDonoMudadas(JSON.stringify({ mcp: { dev: [] } }), JSON.stringify({ mcp: { dev: [], orquestrador: ['issues'] } })), ['mcp.orquestrador']);
  assert.deepEqual(chavesDoDonoMudadas(antes, JSON.stringify({ mcp: { dev: ['memoria'], orquestrador: ['memoria'] } })), []);
});
