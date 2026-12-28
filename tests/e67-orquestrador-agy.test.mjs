// E6-7a: Antigravity como orquestrador: persona só com leitura, comando com HOME próprio e canal MCP com token, versão do smoke.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { comandoOrquestradorAgy, conferirVersaoDoSmoke, homeAgyOrq, lerSmokeVersoes, lintPersonaOrquestradorAgy, NATIVAS_PROIBIDAS, prepararHomeAgyOrq, registrarSmoke, toolsDaPersona } from '../plugin/hub/lib/orquestrador-agy.mjs';
import { emitirTokenOrquestrador, tokenOrquestradorValido } from '../plugin/hub/lib/canal-orquestrador.mjs';
import { sessaoDoCanal, chamarFerramenta, ferramentasDoPapel } from '../plugin/hub/lib/canal.mjs';
import { projetoHub } from './projeto-hub.mjs';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const PERSONA = join(RAIZ, 'plugin', 'agy-plugin', 'agents', 'sdlc-orquestrador.md');
const temp = () => mkdtempSync(join(tmpdir(), 'agy-e67-'));
const personaCom = (tools) => `---\nname: x\nmainAgent: true\nsubagent: false\ntools: ${tools}\n---\n\n# x\n`;

test('E6-7: a persona do orquestrador agy tem tools só com leitura e passa o lint', () => {
  const t = readFileSync(PERSONA, 'utf8');
  assert.deepEqual(toolsDaPersona(t), ['read_file']);
  const l = lintPersonaOrquestradorAgy(t);
  assert.equal(l.ok, true, l.erros.join('; '));
  for (const proibida of NATIVAS_PROIBIDAS) assert.equal(toolsDaPersona(t).includes(proibida), false, proibida);
  assert.match(t, /\{\{PROCEDIMENTOS\}\}/, 'o caminho dos procedimentos é preenchido ao preparar o HOME');
  assert.match(t, /hub_stage/);
  assert.match(t, /hub_despertar/);
});

test('E6-7: o lint barra shell, escrita, edição, web, manage_task, ferramenta desconhecida e tools ausente', () => {
  for (const t of ['[read_file, run_command]', '[read_file, write_file]', '[edit_file]', '[read_file, search_web]', '[read_file, manage_task]', '[read_file, outra_coisa]', '[]']) {
    assert.equal(lintPersonaOrquestradorAgy(personaCom(t)).ok, false, t);
  }
  assert.equal(lintPersonaOrquestradorAgy('---\nname: x\nmainAgent: true\nsubagent: false\n---\n').ok, false, 'sem tools o agy dá um conjunto padrão');
  assert.equal(lintPersonaOrquestradorAgy(personaCom('[read_file]').replace('subagent: false', 'subagent: true')).ok, false);
  assert.equal(lintPersonaOrquestradorAgy(personaCom('[read_file]')).ok, true);
});

test('E6-7: as demais personas do agy seguem com a lista completa (o lint é só do orquestrador)', () => {
  const dev = readFileSync(join(RAIZ, 'plugin', 'agy-plugin', 'agents', 'sdlc-dev.md'), 'utf8');
  assert.equal(lintPersonaOrquestradorAgy(dev).ok, false);
});

test('E6-7: comandoOrquestradorAgy monta HOME próprio, só com o canal MCP do orquestrador, e o token fica fora do ambiente', () => {
  const t = projetoHub({ iniciar: false });
  const homeReal = temp();
  mkdirSync(join(homeReal, '.gemini', 'antigravity-cli'), { recursive: true });
  writeFileSync(join(homeReal, '.gemini', 'antigravity-cli', 'antigravity-oauth-token'), 'login-do-dono');
  const token = emitirTokenOrquestrador({ repo: t.repo });
  const c = comandoOrquestradorAgy({ repo: t.repo, token, modelo: 'gemini-4-neon-high', esforco: 'low', homeReal, bin: ['agy-falso'] });
  assert.equal(c.ok, true, c.erro);
  assert.equal(c.cmd, 'agy-falso');
  assert.deepEqual(c.args.slice(0, 2), ['--agent', 'sdlc-orquestrador']);
  assert.ok(c.args.includes('--model') && c.args.includes('gemini-4-neon-high'));
  assert.ok(c.args.includes('--effort') && c.args.includes('low'));
  assert.equal(c.cwd, t.repo);
  // HOME próprio, fora do projeto; nenhum token no ambiente da sessão.
  assert.equal(c.home, homeAgyOrq(t.repo));
  assert.equal(c.home.startsWith(t.repo), false);
  assert.equal(c.env.HOME, c.home);
  assert.equal(c.env.USERPROFILE, c.home);
  assert.equal(JSON.stringify(c.env).includes(token), false, 'o token não vai no ambiente');
  assert.equal(JSON.stringify(c.args).includes(token), false, 'nem nos argumentos');
  // Só o servidor batuta, com o token no env do servidor.
  const cfg = JSON.parse(readFileSync(c.mcpConfig, 'utf8'));
  assert.deepEqual(Object.keys(cfg.mcpServers), ['batuta']);
  assert.equal(cfg.mcpServers.batuta.env.BATUTA_PAPEL, 'orquestrador');
  assert.equal(cfg.mcpServers.batuta.env.BATUTA_TOKEN, token);
  assert.equal(cfg.mcpServers.batuta.env.BATUTA_CWD, t.repo);
  assert.ok(cfg.mcpServers.batuta.env.AGY_SDLC_HOME, 'o servidor acha o registro de tokens do Estúdio mesmo com outro HOME');
  // Visto no projeto de teste: o hub nasce deste servidor, e com o HOME isolado o OpenCode do time não era encontrado (código 127).
  assert.equal(cfg.mcpServers.batuta.env.HOME, homeReal, 'o hub e os agentes usam a pasta pessoal do dono');
  assert.equal(cfg.mcpServers.batuta.env.USERPROFILE, homeReal);
  assert.equal(c.mcpConfig.startsWith(t.repo), false, 'fora do repo');
  // Persona instalada no plugin mínimo, com o caminho dos procedimentos; login copiado; pasta confiável.
  const persona = readFileSync(join(c.home, '.gemini', 'config', 'plugins', 'agy-sdlc-orq', 'agents', 'sdlc-orquestrador.md'), 'utf8');
  assert.doesNotMatch(persona, /\{\{PROCEDIMENTOS\}\}/);
  assert.match(persona, /plugin\/procedimentos/);
  assert.equal(lintPersonaOrquestradorAgy(persona).ok, true);
  assert.equal(readFileSync(join(c.home, '.gemini', 'antigravity-cli', 'antigravity-oauth-token'), 'utf8'), 'login-do-dono');
  assert.deepEqual(JSON.parse(readFileSync(join(c.home, '.gemini', 'antigravity-cli', 'settings.json'), 'utf8')).trustedWorkspaces, [t.repo]);
  assert.equal(existsSync(join(c.home, '.gemini', 'config', 'plugins', 'agy-sdlc')), false, 'sem o plugin dos executores');
});

test('E6-7: o modo print leva o prompt e recusa persona com ferramenta proibida', () => {
  const t = projetoHub({ iniciar: false });
  const token = emitirTokenOrquestrador({ repo: t.repo });
  const c = comandoOrquestradorAgy({ repo: t.repo, token, homeReal: temp(), bin: ['agy-falso'], prompt: 'olá' });
  const i = c.args.indexOf('--print');
  assert.equal(c.args[i + 1], 'olá');
  const semAuto = comandoOrquestradorAgy({ repo: t.repo, token, homeReal: temp(), bin: ['agy-falso'], autoAprovar: false });
  assert.equal(semAuto.args.includes('--dangerously-skip-permissions'), false);
  // Plugin com persona ruim (cópia do plugin com run_command) é recusado antes de preparar o HOME.
  const plugin = temp();
  mkdirSync(join(plugin, 'agy-plugin', 'agents'), { recursive: true });
  writeFileSync(join(plugin, 'agy-plugin', 'agents', 'sdlc-orquestrador.md'), personaCom('[read_file, run_command]'));
  const ruim = comandoOrquestradorAgy({ repo: t.repo, token, homeReal: temp(), bin: ['agy-falso'], pluginDir: plugin });
  assert.equal(ruim.ok, false);
  assert.match(ruim.erro, /run_command/);
});

test('E6-7: o servidor MCP sobe com a config do HOME do orquestrador e lista as ferramentas do canal', () => {
  const t = projetoHub({ iniciar: false });
  const token = emitirTokenOrquestrador({ repo: t.repo });
  const { mcpConfig } = prepararHomeAgyOrq({ repo: t.repo, token, homeReal: temp() });
  const cfg = JSON.parse(readFileSync(mcpConfig, 'utf8')).mcpServers.batuta;
  const home = temp(); // o agy sobe o servidor com o HOME dele, que não tem o registro: o AGY_SDLC_HOME do env resolve
  const pedido = (method, params) => `${JSON.stringify({ jsonrpc: '2.0', id: 1, method, ...(params ? { params } : {}) })}\n`;
  const r = spawnSync(process.execPath, cfg.args, { cwd: t.repo, input: pedido('tools/list'), env: { ...process.env, HOME: home, USERPROFILE: home, ...cfg.env }, encoding: 'utf8', timeout: 20000, windowsHide: true });
  const nomes = JSON.parse(r.stdout.trim().split('\n')[0]).result.tools.map((x) => x.name);
  for (const n of ['hub_status', 'hub_stage', 'hub_despertar', 'escrever_spec', 'escrever_aprovacao', 'ler_arquivo']) assert.ok(nomes.includes(n), n);
  // Com o token errado nada aparece.
  const ruim = spawnSync(process.execPath, cfg.args, { cwd: t.repo, input: pedido('tools/list'), env: { ...process.env, HOME: home, USERPROFILE: home, ...cfg.env, BATUTA_TOKEN: 'orq_errado' }, encoding: 'utf8', timeout: 20000, windowsHide: true });
  assert.deepEqual(JSON.parse(ruim.stdout.trim().split('\n')[0]).result.tools, []);
  assert.equal(tokenOrquestradorValido({ repo: t.repo, token }), true);
});

test('E6-7: escrever_aprovacao grava a rubrica em specs/<slug>/aprovacao.md; hub_approve aceita rubrica=true', () => {
  const t = projetoHub({ iniciar: false });
  const home = temp();
  const token = emitirTokenOrquestrador({ repo: t.repo, home });
  const s = sessaoDoCanal({ env: { BATUTA_PAPEL: 'orquestrador', BATUTA_CWD: t.repo, BATUTA_TOKEN: token }, cwd: t.repo, home });
  assert.equal(s.ok, true, s.erro);
  assert.ok(ferramentasDoPapel('orquestrador').some((f) => f.name === 'escrever_aprovacao'));
  const r = chamarFerramenta(s.ctx, 'escrever_aprovacao', { slug: 'todo', texto: '# aprovado\n' });
  assert.equal(r.ok, true, r.texto);
  assert.equal(readFileSync(join(t.repo, 'specs', 'todo', 'aprovacao.md'), 'utf8'), '# aprovado\n');
  assert.equal(chamarFerramenta(s.ctx, 'escrever_aprovacao', { slug: 'todo', texto: 'x'.repeat(17000) }).ok, false, 'acima de 16 KB');
  // Sem estar em aprovar, o hub recusa com o motivo dele (a rubrica foi aceita como argumento).
  const a = chamarFerramenta(s.ctx, 'hub_approve', { slug: 'todo', rubrica: true });
  assert.equal(a.ok, false);
  assert.doesNotMatch(a.texto, /parâmetro não permitido/);
});

test('E6-7: versão do smoke: nunca passou, passou nesta versão, versão mudou', () => {
  assert.equal(conferirVersaoDoSmoke('1.5.32', undefined).ok, false);
  assert.match(conferirVersaoDoSmoke('1.5.32', undefined).detalhe, /nunca passou/);
  assert.equal(conferirVersaoDoSmoke('1.5.32', { versao: '1.5.32', resultado: 'passou', quando: '2026-12-16T00:00:00Z' }).ok, true);
  const mudou = conferirVersaoDoSmoke('1.6.0', { versao: '1.5.32', resultado: 'passou', quando: '2026-12-16T00:00:00Z' });
  assert.equal(mudou.ok, false);
  assert.match(mudou.detalhe, /1\.6\.0 instalado.*1\.5\.32/);
  assert.equal(conferirVersaoDoSmoke('1.5.32', { versao: '1.5.32', resultado: 'falhou', quando: '2026-12-16T00:00:00Z' }).ok, false);
});

test('E6-7: o registro de versões do smoke grava e relê (formato reaproveitável pela W10)', () => {
  const r = registrarSmoke('agy_orquestrador', { versao: '1.5.32', detalhe: 'a:true' });
  assert.equal(r.resultado, 'passou');
  const todos = lerSmokeVersoes();
  assert.equal(todos.agy_orquestrador.versao, '1.5.32');
  registrarSmoke('outro', { versao: '2.0.0' });
  assert.equal(lerSmokeVersoes().agy_orquestrador.versao, '1.5.32', 'um registro não apaga o outro');
  assert.equal(conferirVersaoDoSmoke('1.5.32', lerSmokeVersoes().agy_orquestrador).ok, true);
});
