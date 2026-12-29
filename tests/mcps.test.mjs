import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { adicionar, arqMcpsBatuta, definicaoAcp, foraDoAlcanceDoAgy, lerListaAgy, listar, remover, validar } from '../plugin/hub/lib/mcps.mjs';
import { escritaDoOrquestrador } from '../plugin/hub/lib/politica-orq.mjs';
import { decidir } from '../plugin/hub/lib/policy.mjs';
import { comandoDoDono } from '../plugin/hooks/dono.mjs';

function ambiente({ agyLista = 'NAME TYPE STATUS COMMAND/URL\n', agyOk = true } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'agy-mcp-'));
  mkdirSync(join(home, '.config', 'opencode'), { recursive: true });
  writeFileSync(join(home, '.claude.json'), JSON.stringify({ mcpServers: {
    kaneo: { type: 'http', url: 'https://task.exemplo/mcp' },
    'ai-memory': { type: 'http', url: 'https://mem.exemplo/mcp', headers: { Authorization: 'Bearer SEGREDO' } },
  } }));
  writeFileSync(join(home, '.config', 'opencode', 'opencode.json'), JSON.stringify({ $schema: 'x', mcp: { kaneo: { type: 'remote', url: 'https://task.exemplo/mcp', enabled: true } } }));
  const chamadas = [];
  const rodar = (cmd, args) => { chamadas.push([cmd, ...args]); if (args[0] === 'mcp' && args[1] === 'list') return { ok: agyOk, saida: agyLista }; return { ok: true, saida: '' }; };
  return { home, chamadas, op: { home, rodar, claudeBin: 'claude', agyBin: 'agy' } };
}

test('mcps: matriz por motor, sem valores secretos', () => {
  const { op } = ambiente({ agyLista: 'NAME           TYPE   STATUS   COMMAND/URL\nkaneo          http   enabled  https://task.exemplo/mcp\nplaywright     stdio  disabled npx -y @playwright/mcp@latest\n' });
  const { mcps } = listar(op);
  assert.deepEqual(mcps.map((m) => m.nome), ['ai-memory', 'kaneo', 'playwright']);
  const k = mcps.find((m) => m.nome === 'kaneo');
  assert.ok(k.motores.claude && k.motores.agy && k.motores.opencode);
  const mem = mcps.find((m) => m.nome === 'ai-memory');
  assert.deepEqual(mem.motores.claude.chavesHeader, ['Authorization']);
  assert.equal(mem.motores.agy, null);
  assert.doesNotMatch(JSON.stringify(mcps), /SEGREDO/, 'nunca devolve o valor do header');
  assert.equal(mcps.find((m) => m.nome === 'playwright').motores.agy.ativo, false);
});

test('mcps: agy fora do ar não derruba a listagem', () => {
  const { op } = ambiente({ agyOk: false });
  const r = listar(op);
  assert.equal(r.erros.agy, 'agy indisponível');
  assert.ok(r.mcps.length >= 2);
});

test('mcps: adicionar stdio monta os CLIs sem shell e grava o OpenCode', () => {
  const { op, chamadas, home } = ambiente();
  const r = adicionar({ nome: 'fs', tipo: 'stdio', comando: 'npx', args: ['-y', '@mcp/fs', '/work'], env: { TOKEN: 'x y' } }, ['claude', 'agy', 'opencode'], op);
  assert.deepEqual(r, { claude: 'ok', agy: 'ok', opencode: 'ok' });
  assert.ok(chamadas.some((c) => c.join(' ') === 'claude mcp add -s user fs -e TOKEN=x y -- npx -y @mcp/fs /work'));
  assert.ok(chamadas.some((c) => c.join(' ') === 'agy mcp add --env TOKEN=x y fs -- npx -y @mcp/fs /work'));
  const oc = JSON.parse(readFileSync(join(home, '.config', 'opencode', 'opencode.json'), 'utf8'));
  assert.deepEqual(oc.mcp.fs, { type: 'local', command: ['npx', '-y', '@mcp/fs', '/work'], environment: { TOKEN: 'x y' }, enabled: true });
  assert.ok(oc.mcp.kaneo, 'mantém os outros');
});

test('mcps: adicionar http com header e remover dos três', () => {
  const { op, chamadas, home } = ambiente();
  adicionar({ nome: 'api', tipo: 'http', url: 'https://api.exemplo/mcp', headers: { Authorization: 'Bearer T' } }, ['claude', 'agy', 'opencode'], op);
  assert.ok(chamadas.some((c) => c.join(' ') === 'claude mcp add -s user --transport http api https://api.exemplo/mcp -H Authorization: Bearer T'));
  assert.ok(chamadas.some((c) => c.join(' ') === 'agy mcp add --type http --header Authorization: Bearer T api https://api.exemplo/mcp'));
  const r = remover('api', undefined, op);
  assert.deepEqual(r, { batuta: 'ok', claude: 'ok', agy: 'ok', opencode: 'ok' });
  assert.ok(!JSON.parse(readFileSync(join(home, '.config', 'opencode', 'opencode.json'), 'utf8')).mcp.api);
});

test('mcps: validação barra nome, URL, comando e chaves ruins', () => {
  assert.match(validar({ nome: 'Ruim!', tipo: 'stdio', comando: 'x' }), /nome/);
  assert.match(validar({ nome: 'a', tipo: 'http', url: 'http://exemplo.com/mcp' }), /https/);
  assert.equal(validar({ nome: 'a', tipo: 'http', url: 'http://127.0.0.1:7400/mcp' }), null);
  assert.match(validar({ nome: 'a', tipo: 'stdio', comando: 'rm -rf /' }), /comando/);
  assert.match(validar({ nome: 'a', tipo: 'stdio', comando: '--evil' }), /comando/);
  assert.match(validar({ nome: 'a', tipo: 'stdio', comando: 'npx', env: { 'A B': '1' } }), /variável/);
  assert.match(validar({ nome: 'a', tipo: 'http', url: 'https://x/mcp', headers: { X: 'a\nb' } }), /uma linha/);
  assert.match(validar({ nome: 'a', tipo: 'ftp' }), /tipo/);
});

test('mcps: lê a tabela do agy', () => {
  assert.deepEqual(Object.keys(lerListaAgy('NAME TYPE STATUS COMMAND/URL\nx stdio enabled cmd a b\n')), ['x']);
});

test('mcps fase 2: definição ACP com valores vem do Claude, do OpenCode ou do agy', async () => {
  const { definicaoAcp } = await import('../plugin/hub/lib/mcps.mjs');
  const { home } = ambiente();
  assert.deepEqual(definicaoAcp('ai-memory', { home }), { type: 'http', name: 'ai-memory', url: 'https://mem.exemplo/mcp', headers: [{ name: 'Authorization', value: 'Bearer SEGREDO' }] });
  mkdirSync(join(home, '.gemini', 'config'), { recursive: true });
  writeFileSync(join(home, '.gemini', 'config', 'mcp_config.json'), JSON.stringify({ mcpServers: { so_agy: { command: 'npx', args: ['-y', 'x'], env: { A: '1' } } } }));
  assert.deepEqual(definicaoAcp('so_agy', { home }), { name: 'so_agy', command: 'npx', args: ['-y', 'x'], env: [{ name: 'A', value: '1' }] });
  assert.equal(definicaoAcp('nao-existe', { home }), null);
});

test('mcps fase 2: lê a saúde do Claude e do OpenCode (login pendente vira "login")', async () => {
  const { lerSaudeClaude, lerSaudeOpencode } = await import('../plugin/hub/lib/mcps.mjs');
  assert.deepEqual(lerSaudeClaude('Checking MCP server health…\n\nkaneo: https://t/mcp (HTTP) - ✔ Connected\nnovo: https://n/mcp (HTTP) - ⚠ Needs authentication\nruim: cmd - ✘ Failed to connect\n'), { kaneo: 'ok', novo: 'login', ruim: 'erro' });
  assert.deepEqual(lerSaudeOpencode('┌  MCP Servers\n│\n●  ✓ ai-memory \x1b[90mconnected\n│      https://m\n●  ! kaneo \x1b[90mneeds authentication\n└  2 server(s)\n'), { 'ai-memory': 'ok', kaneo: 'login' });
});

test('mcps fase 2: liberar um MCP para papéis grava o team.json sem tocar nos outros', async () => {
  const { liberarParaPapeis } = await import('../plugin/hub/lib/mcps.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'agy-team-'));
  const arq = join(dir, 'team.json');
  writeFileSync(arq, JSON.stringify({ pr_base: 'dev', mcp: { tester: ['playwright'], dev: ['outro'] } }));
  const m = liberarParaPapeis(arq, 'kaneo', ['dev', 'tester']);
  assert.deepEqual(m.dev, ['outro', 'kaneo']); assert.deepEqual(m.tester, ['playwright', 'kaneo']); assert.deepEqual(m.reviewer, []);
  const m2 = liberarParaPapeis(arq, 'kaneo', []);
  assert.deepEqual(m2.dev, ['outro']); assert.deepEqual(m2.tester, ['playwright']);
  assert.equal(JSON.parse(readFileSync(arq, 'utf8')).pr_base, 'dev');
  assert.throws(() => liberarParaPapeis(arq, 'kaneo', ['orquestrador']), /papel/);
});

test('mcps: por padrão o servidor fica só no Batuta e não toca na configuração geral de nenhum motor', () => {
  const { op, home, chamadas } = ambiente();
  const antes = ['.claude.json', '.config/opencode/opencode.json'].map((f) => readFileSync(join(home, f), 'utf8'));
  assert.deepEqual(adicionar({ nome: 'meu-mcp', tipo: 'http', url: 'https://x.exemplo/mcp', headers: { Authorization: 'Bearer SEGREDO' } }, undefined, op), { batuta: 'ok' });
  assert.deepEqual(['.claude.json', '.config/opencode/opencode.json'].map((f) => readFileSync(join(home, f), 'utf8')), antes);
  assert.equal(chamadas.length, 0, 'nenhum CLI de motor foi chamado');
  const m = listar(op).mcps.find((x) => x.nome === 'meu-mcp');
  assert.ok(m.motores.batuta && !m.motores.claude && !m.motores.agy && !m.motores.opencode);
  assert.doesNotMatch(JSON.stringify(m), /SEGREDO/);
  assert.deepEqual(definicaoAcp('meu-mcp', { home }), { type: 'http', name: 'meu-mcp', url: 'https://x.exemplo/mcp', headers: [{ name: 'Authorization', value: 'Bearer SEGREDO' }] }, 'o hub entrega na sessão do papel');
  if (process.platform !== 'win32') assert.equal(statSync(arqMcpsBatuta(home)).mode & 0o777, 0o600);
  assert.ok(escritaDoOrquestrador({ abs: arqMcpsBatuta(), raiz: home }), 'o orquestrador não edita a lista');
  assert.deepEqual(remover('meu-mcp', ['batuta'], op), { batuta: 'ok' });
  assert.equal(definicaoAcp('meu-mcp', { home }), null);
});

test('mcps: a lista do Batuta vence a do motor; o agy no terminal não enxerga o que está só no Batuta', () => {
  const { op, home } = ambiente();
  adicionar({ nome: 'kaneo', tipo: 'stdio', comando: 'npx', args: ['kaneo'] }, ['batuta'], op);
  assert.equal(definicaoAcp('kaneo', { home }).command, 'npx');
  assert.equal(foraDoAlcanceDoAgy(['kaneo'], { home }), true);
  assert.equal(foraDoAlcanceDoAgy(['playwright', 'ai-memory'], { home }), false);
  mkdirSync(join(home, '.gemini', 'config'), { recursive: true });
  writeFileSync(join(home, '.gemini', 'config', 'mcp_config.json'), JSON.stringify({ mcpServers: { kaneo: { command: 'npx' } } }));
  assert.equal(foraDoAlcanceDoAgy(['kaneo'], { home }), false);
});

test('mcps: a lista do Batuta guarda chaves: nenhum papel lê, por ferramenta ou pelo shell', () => {
  const casa = tmpdir(); const arq = join(casa, '.agy-sdlc', 'mcps.json');
  const opts = [{ optionId: 'a', kind: 'allow_once' }, { optionId: 'r', kind: 'reject_once' }];
  for (const papel of ['dev', 'reviewer', 'tester', 'orquestrador']) {
    const ctx = { papel, cwd: casa, raiz: casa, leitura: [casa], escrita: [casa], mcp: [], rede: [] };
    assert.equal(decidir({ toolCall: { kind: 'read', title: 'Read', rawInput: { path: arq } }, options: opts }, ctx).decisao, 'negar', `${papel} lendo`);
    assert.equal(decidir({ toolCall: { kind: 'execute', title: `cat ${arq}`, rawInput: { command: `cat ${arq}` } }, options: opts }, ctx).decisao, 'negar', `${papel} com cat`);
  }
  for (const cmd of ['cat ~/.agy-sdlc/mcps.json', 'cd ~/.agy-sdlc && cat mcps.json', 'jq . ~/.agy-sdlc/mcps*', 'cp ~/.agy-sdlc/mcps.json /tmp/x']) assert.ok(comandoDoDono(cmd), cmd);
  assert.equal(comandoDoDono('cat docs/mcps.json'), null, 'arquivo do projeto com o mesmo nome segue livre');
});

// O OpenCode 2 guarda os servidores em `mcp.servers` (com `disabled`) e lê também os soltos em `mcp` (com `enabled`). O Batuta só via os soltos: listava
// `servers` e `timeout` como se fossem servidores e não achava os de verdade.
test('mcps: OpenCode 2 com servidores nos dois formatos: lista, entrega, adiciona e remove', () => {
  const { home, op } = ambiente(); const arq = join(home, '.config', 'opencode', 'opencode.json');
  writeFileSync(join(home, '.claude.json'), '{}');
  const cfg = { $schema: 'x', mcp: { timeout: { startup: 1 }, solto: { type: 'local', command: ['npx', 'x'], enabled: false }, servers: { 'ai-memory': { type: 'remote', url: 'https://mem.exemplo/mcp', headers: { Authorization: 'Bearer SEGREDO' }, oauth: false }, midia: { type: 'local', command: ['node', 'm.mjs'], environment: { K: 'v' }, disabled: true } } } };
  const ler = () => JSON.parse(readFileSync(arq, 'utf8')); writeFileSync(arq, JSON.stringify(cfg));
  const l = listar(op).mcps; const por = Object.fromEntries(l.map((m) => [m.nome, m.motores.opencode]));
  assert.deepEqual(Object.keys(por).sort(), ['ai-memory', 'midia', 'solto']);
  assert.deepEqual([por['ai-memory'].ativo, por.midia.ativo, por.solto.ativo], [true, false, false]);
  assert.ok(!JSON.stringify(l).includes('SEGREDO'));
  assert.deepEqual(definicaoAcp('ai-memory', { home }), { type: 'http', name: 'ai-memory', url: 'https://mem.exemplo/mcp', headers: [{ name: 'Authorization', value: 'Bearer SEGREDO' }] });
  assert.deepEqual(definicaoAcp('midia', { home }), { name: 'midia', command: 'node', args: ['m.mjs'], env: [{ name: 'K', value: 'v' }] });
  assert.equal(definicaoAcp('servers', { home }), null); assert.equal(definicaoAcp('timeout', { home }), null);
  // Quem já usa o formato novo recebe nele, sem deixar duas definições do mesmo nome.
  assert.deepEqual(adicionar({ nome: 'solto', tipo: 'http', url: 'https://novo.exemplo/mcp' }, ['opencode'], op), { opencode: 'ok' });
  assert.deepEqual(ler().mcp.servers.solto, { type: 'remote', url: 'https://novo.exemplo/mcp' }); assert.equal('solto' in ler().mcp, false);
  assert.deepEqual(ler().mcp.timeout, { startup: 1 }); assert.deepEqual(ler().mcp.servers['ai-memory'], cfg.mcp.servers['ai-memory'], 'o resto fica como estava');
  assert.deepEqual(remover('ai-memory', ['opencode'], op), { opencode: 'ok' }); assert.deepEqual(Object.keys(ler().mcp.servers).sort(), ['midia', 'solto']);
  remover('servers', ['opencode'], op); remover('timeout', ['opencode'], op); assert.ok(ler().mcp.servers && ler().mcp.timeout, 'opção do formato novo não é servidor');
});
