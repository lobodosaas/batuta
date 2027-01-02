// W10: o OpenCode 2.x como orquestrador no Estúdio. Sem shell: o Estúdio abre hub/ponte-opencode.mjs (servidor OpenCode só do
// projeto, sessão com tudo pedindo permissão, política do papel a cada pedido) com o canal MCP do hub e a persona sem shell.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { avaliarOrquestrador } from '../plugin/hub/lib/capacidades.mjs';
import { avisosDeOrquestrador } from '../plugin/hub/lib/doctor.mjs';
import { salvarTime } from '../plugin/estudio/server.mjs';
import { MOTORES_ORQ, MOTORES_ORQ_SUPORTADOS, configOrq, niveisDoOrq, rotulosDoOrq } from '../plugin/estudio/orq-config.mjs';
import { instrucoesOpencodeOrq, mcpsParaOpencode, montarComandoOrq } from '../plugin/estudio/orq-comando.mjs';
import { perguntaNaTela, tuiPronta } from '../plugin/estudio/orq-estado.mjs';

const json = (arq) => JSON.parse(readFileSync(arq, 'utf8'));

/** Projeto adotado e o arquivo do canal MCP no formato que o Estúdio grava para o Claude. */
function cenario() {
  const repo = mkdtempSync(join(tmpdir(), 'w10-orq-'));
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  const dirCanal = mkdtempSync(join(tmpdir(), 'w10-canal-'));
  const canal = join(dirCanal, 'abc123.json');
  writeFileSync(canal, JSON.stringify({ mcpServers: { batuta: { command: '/usr/bin/node', args: ['/plugin/hub/mcp-batuta.mjs'], env: { BATUTA_PAPEL: 'orquestrador', BATUTA_TOKEN: 'segredo-do-canal' } } } }));
  const navegador = join(dirCanal, 'nav.json');
  writeFileSync(navegador, JSON.stringify({ mcpServers: { navegador: { url: 'http://127.0.0.1:9333/mcp' }, 'nome invalido': { command: 'x' } } }));
  const team = { orquestrador: { motor: 'opencode', modelo: 'opencode/deepseek-v4.1-flash-free' }, rede_permitida: ['exemplo.test'] };
  return { repo, canal, navegador, team };
}

test('W10: o OpenCode serve de orquestrador pela via de permissão, com o aviso de que é sem shell', () => {
  const a = avaliarOrquestrador('opencode');
  assert.deepEqual([a.serve, a.via], [true, 'permissao']);
  assert.match(a.motivo, /sem shell/);
  assert.ok(MOTORES_ORQ.includes('opencode') && MOTORES_ORQ_SUPORTADOS.includes('opencode'));
  assert.ok(niveisDoOrq('opencode').includes('max'), 'o conjunto é do modelo: o painel filtra');
  assert.equal(configOrq({ orquestrador: { motor: 'opencode', modelo: 'opencode/x-1', esforco: 'max' } }).esforco, 'max');
  assert.deepEqual(configOrq({ orquestrador: { motor: 'opencode', modelo: 'opencode/x-1' } }), { motor: 'opencode', modelo: 'opencode/x-1', esforco: null, legado: false });
  assert.deepEqual(rotulosDoOrq({ orquestrador: { motor: 'opencode' } }), { sub: 'OpenCode', motor: 'OpenCode' });
  // O doctor avisa (não é a política por chamada da ponte de hooks), sem barrar.
  const itens = avisosDeOrquestrador({ orquestrador: { motor: 'opencode' } });
  assert.equal(itens.length, 1);
  assert.deepEqual([itens[0].ok, itens[0].obrigatorio], [false, false]);
});

test('W10: servidores MCP do formato do Claude viram a chave mcp do OpenCode', () => {
  const { canal, navegador } = cenario();
  assert.deepEqual(mcpsParaOpencode([canal, navegador]), {
    batuta: { type: 'local', command: ['/usr/bin/node', '/plugin/hub/mcp-batuta.mjs'], environment: { BATUTA_PAPEL: 'orquestrador', BATUTA_TOKEN: 'segredo-do-canal' }, enabled: true },
    navegador: { type: 'remote', url: 'http://127.0.0.1:9333/mcp', enabled: true },
  });
});

test('W10: sem o canal MCP o OpenCode não abre como orquestrador (sem shell, ele não alcança o hub)', () => {
  const { repo, team, navegador } = cenario();
  assert.deepEqual([montarComandoOrq({ repo, team, mcpArquivos: [] }).codigo, montarComandoOrq({ repo, team, mcpArquivos: [navegador] }).codigo], ['canal', 'canal']);
});

test('W10: o comando abre a ponte do OpenCode com a abertura, a política do orquestrador e a config privada', () => {
  const { repo, team, canal, navegador } = cenario();
  const r = montarComandoOrq({ repo, team, mcpArquivos: [navegador, canal], nomeProj: 'loja', opencodeBin: ['/bin/opencode-falso'] });
  assert.equal(r.ok, true, r.erro);
  assert.equal(r.motor, 'opencode');
  assert.equal(r.cmd, process.execPath);
  assert.match(r.args[0], /[\\/]hub[\\/]ponte-opencode\.mjs$/);
  assert.ok(existsSync(r.args[0]), 'o programa da ponte existe');
  assert.match(r.rotulo, /^OpenCode · opencode\/deepseek-v4\.1-flash-free · sem shell$/);
  assert.deepEqual(r.env, {}, 'nada do canal vai no ambiente da sessão');
  assert.deepEqual([r.retomar, r.sessionId, r.reg.harness, r.reg.sessionId, r.reg.nome], [false, null, 'opencode', null, 'orquestrador-loja']);
  const a = json(r.args[1]);
  assert.deepEqual([a.cwd, a.sessao, a.titulo, a.modelo, a.bin], [repo, null, 'orquestrador-loja', 'opencode/deepseek-v4.1-flash-free', ['/bin/opencode-falso']]);
  assert.deepEqual(a.mcps, ['batuta'], 'só o canal: o navegador do projeto roda código e abre endereço da máquina local');
  assert.equal(a.registro, r.registroOc);
  assert.equal(a.entrada, r.entrada);
  assert.deepEqual(a.escrita, [repo]);
  assert.ok(a.leitura.includes(repo) && a.leitura.some((p) => /procedimentos$/.test(p)));
  assert.ok(!JSON.stringify(a).includes('segredo-do-canal'), 'a abertura não leva o token do canal');
  // A ponte: papel orquestrador, com a raiz no projeto.
  const ponte = json(a.arqPonte);
  assert.deepEqual([ponte.harness, ponte.cwd, ponte.ctx.papel, ponte.ctx.raiz], ['opencode', repo, 'orquestrador', repo]);
  assert.deepEqual(ponte.ctx.rede, ['exemplo.test']);
  assert.equal(ponte.eventos, r.eventos);
  // A config do OpenCode fica ao lado do arquivo do canal, privada, com o canal e as instruções.
  assert.equal(a.arqConfig, canal.replace(/\.json$/, '-opencode.json'));
  const cfg = json(a.arqConfig);
  assert.equal(cfg.mcp.batuta.environment.BATUTA_TOKEN, 'segredo-do-canal');
  assert.deepEqual(Object.keys(cfg.mcp), ['batuta'], 'a config do OpenCode leva só o canal');
  if (process.platform !== 'win32') assert.equal(statSync(a.arqConfig).mode & 0o077, 0, 'só o dono lê a config com o token');
  const instrucoes = readFileSync(cfg.instructions[0], 'utf8');
  assert.match(instrucoes, /Shell é sempre negado/);
  assert.match(instrucoes, /hub_stage/, 'a persona sem shell (ferramentas do canal)');
  assert.ok(!instrucoes.includes('{{PROCEDIMENTOS}}') && !/^---/.test(instrucoes));
});

test('W10: a conversa retoma pelo id do servidor; conversa nova e troca de harness começam do zero', () => {
  const { repo, team, canal } = cenario();
  const base = { repo, team, mcpArquivos: [canal], opencodeBin: ['x'] };
  const reg = { harness: 'opencode', sessionId: 'ses_d54f4f3bcffe46VUr0a0h8iudo' };
  const r = montarComandoOrq({ ...base, reg });
  assert.deepEqual([r.retomar, r.sessionId, json(r.args[1]).sessao], [true, reg.sessionId, reg.sessionId]);
  const nova = montarComandoOrq({ ...base, reg, nova: true });
  assert.deepEqual([nova.retomar, json(nova.args[1]).sessao, nova.reg.anterior], [false, null, reg.sessionId]);
  const veioDoCodex = montarComandoOrq({ ...base, reg: { harness: 'codex', sessionId: '0196a1b2-0000-7000-8000-000000000001' } });
  assert.deepEqual([veioDoCodex.retomar, json(veioDoCodex.args[1]).sessao], [false, null]);
  assert.match(veioDoCodex.aviso, /agora é OpenCode \(era Codex\)/);
  const idEstranho = montarComandoOrq({ ...base, reg: { harness: 'opencode', sessionId: '../../x' } });
  assert.deepEqual([idEstranho.retomar, json(idEstranho.args[1]).sessao], [false, null]);
});

test('W10: as instruções do OpenCode trocam os nomes das ferramentas e apontam os procedimentos do plugin', () => {
  const t = instrucoesOpencodeOrq({ repo: '/p/loja' });
  assert.match(t, /^# Orquestrador do agy-sdlc \(OpenCode\)/);
  assert.match(t, /Projeto: \/p\/loja/);
  assert.match(t, /`read_file`, use `read`/);
  assert.match(t, /servidor MCP `batuta`/);
  assert.match(t, /procedimentos/);
});

test('W10: a tela do OpenCode pronta é reconhecida, e pedido de permissão na tela não segura a mensagem automática', () => {
  assert.equal(tuiPronta('  Build  DeepSeek V4.1 Flash Free OpenCode   shift+tab agents   ctrl+p commands'), true);
  assert.equal(tuiPronta('shift+tabagentsctrl+pcommands'), true, 'os espaços podem sair como movimento do cursor');
  assert.equal(tuiPronta('abrindo o servidor...'), false);
  assert.equal(perguntaNaTela('Permission required  Allow once  Always allow  Reject  enter confirm', 'opencode'), false, 'quem responde é a ponte; a mensagem entra pela API da sessão');
});

test('W10: o esforço do orquestrador OpenCode segue como variante do modelo ("#max"); sem modelo ou sem nível, nada a mais', () => {
  const { repo, team, canal } = cenario();
  const abre = (o) => json(montarComandoOrq({ repo, team: { ...team, orquestrador: { motor: 'opencode', ...o } }, mcpArquivos: [canal], opencodeBin: ['/bin/opencode-falso'] }).args[1]).modelo;
  assert.equal(abre({ modelo: 'opencode/x-1', esforco: 'max' }), 'opencode/x-1#max');
  assert.equal(abre({ modelo: 'opencode/x-1' }), 'opencode/x-1');
  assert.equal(abre({ esforco: 'max' }), null);
});

test('W10: o painel grava o nível do orquestrador OpenCode ajustado ao que o modelo aceita', () => {
  const { repo } = cenario(); const arq = join(repo, '.agy-sdlc', 'team.json');
  const catalogo = { niveis: { opencode: { 'opencode/x-1': ['none', 'high'], 'opencode/fixo': [] } } };
  const grava = (o, c = catalogo) => { salvarTime(repo, { orquestrador: { motor: 'opencode', ...o } }, c); return json(arq).orquestrador; };
  assert.deepEqual(grava({ modelo: 'opencode/x-1', esforco: 'max' }), { motor: 'opencode', modelo: 'opencode/x-1', esforco: 'high' });
  assert.deepEqual(grava({ modelo: 'opencode/fixo', esforco: 'max' }), { motor: 'opencode', modelo: 'opencode/fixo' });
  assert.deepEqual(grava({ modelo: 'opencode/novo', esforco: 'max' }), { motor: 'opencode', modelo: 'opencode/novo', esforco: 'max' }, 'fora do catálogo: fica o pedido');
  assert.deepEqual(grava({ esforco: 'max' }), { motor: 'opencode' });
});
