// E4/E6: Claude Code e Codex em TUI no card do agente. A1–A12 da SPEC (specs/e4-e6-tui-claude-codex/SPEC.md).
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { lerJsonl } from '../plugin/hub/lib/util.mjs';
import { caminhosDoPatch, decidirHook, executarPonte, passosDaPonte, ultimaResposta } from '../plugin/hub/lib/ponte-tui.mjs';
import { argsClaude, argsCodex, argsSeguros, comandoPonte, hooksDaPonte, pastaConfigTui, ponteValida, prepararHarness, raizTui, telaOcupada, TELA, toml } from '../plugin/hub/lib/harness-tui.mjs';
import { execucaoDe } from '../plugin/hub/lib/motores.mjs';
import { montarComandoOrq } from '../plugin/estudio/orq-comando.mjs';
import { ACENO, aberturaDoCodex } from '../plugin/hub/lib/worker-tui.mjs';
import { nasceuNoEstudio } from '../plugin/hooks/comum.mjs';
import { rodarFake } from './fake-tui-harness.mjs';

const temp = (p = 'agy-tuih-') => mkdtempSync(join(tmpdir(), p));
const PONTE = fileURLToPath(new URL('../plugin/hub/ponte-tui.mjs', import.meta.url));

test('A1 execucaoDe: texto vale para todos, objeto por motor, padrão auto; OpenCode sempre acp', () => {
  assert.equal(execucaoDe({}, 'claude'), 'auto');
  assert.equal(execucaoDe({}, 'codex'), 'auto');
  assert.equal(execucaoDe({ execucao: 'acp' }, 'claude'), 'acp');
  assert.equal(execucaoDe({ execucao: 'tui' }, 'codex'), 'tui');
  assert.equal(execucaoDe({ execucao: { claude: 'acp' } }, 'claude'), 'acp');
  assert.equal(execucaoDe({ execucao: { claude: 'acp' } }, 'codex'), 'auto');
  assert.equal(execucaoDe({ execucao: { padrao: 'tui', codex: 'acp' } }, 'agy'), 'tui');
  assert.equal(execucaoDe({ execucao: { padrao: 'tui', codex: 'acp' } }, 'codex'), 'acp');
  assert.equal(execucaoDe({ execucao: 'tui' }, 'opencode'), 'acp');
  assert.equal(execucaoDe({ execucao: { claude: 'xpto' } }, 'claude'), 'auto', 'valor inválido cai no padrão');
});

test('A2 args do Claude: id fixo ou retomada, sem settings do usuário, dontAsk, só os MCPs do run, modelo e esforço', () => {
  const a = argsClaude({ sessionId: 'S', settings: 'C:/cfg/s.json', mcp: 'C:/cfg/m.json', modelo: 'sonnet', esforco: 'high', nome: 'dev-1' });
  const depois = (f) => a[a.indexOf(f) + 1];
  assert.equal(depois('--session-id'), 'S');
  assert.equal(depois('--setting-sources'), '');
  assert.equal(depois('--settings'), 'C:/cfg/s.json');
  assert.equal(depois('--permission-mode'), 'dontAsk');
  assert.ok(a.includes('--strict-mcp-config'));
  assert.equal(depois('--mcp-config'), 'C:/cfg/m.json');
  assert.equal(depois('--model'), 'sonnet');
  assert.equal(depois('--effort'), 'high');
  const r = argsClaude({ sessionId: 'S', retomar: true, settings: 's', mcp: 'm' });
  assert.equal(r[r.indexOf('--resume') + 1], 'S');
  assert.equal(r.includes('--session-id'), false);
  assert.ok(argsSeguros('claude', a));
});

test('A3 args do Codex: resume, bypass da confiança de hook, sandbox, never, raízes de escrita, pasta untrusted, hooks e MCP em TOML', () => {
  const hooks = hooksDaPonte('codex', 'node "C:/p/ponte-tui.mjs"');
  const a = argsCodex({ sessionId: 'S', retomar: true, cwd: 'C:\\wt\\x', escrita: ['C:\\run'], modelo: 'gpt-6-luna', esforco: 'high', mcps: { batuta: { command: 'node', args: ['b.mjs'], env: { BATUTA_TOKEN: 't' } } }, hooks });
  assert.deepEqual(a.slice(0, 2), ['resume', 'S']);
  assert.ok(a.includes('--dangerously-bypass-hook-trust'));
  assert.equal(a[a.indexOf('-m') + 1], 'gpt-6-luna');
  const cs = a.filter((_, i) => a[i - 1] === '-c');
  const tem = (re) => assert.ok(cs.some((c) => re.test(c)), `${re} em ${cs.join(' ')}`);
  tem(/^model_reasoning_effort="high"$/);
  tem(/^sandbox_mode="workspace-write"$/);
  tem(/^approval_policy="never"$/);
  tem(/^sandbox_workspace_write=\{ writable_roots = \["C:\\\\run"\], network_access = true \}$/);
  tem(/^projects=\{ "C:\\\\wt\\\\x" = \{ trust_level = "untrusted" \} \}$/);
  tem(/^hooks=\{ SessionStart = \[\{ hooks = \[\{ type = "command", command = "node \\"C:\/p\/ponte-tui\.mjs\\"", timeout = 30 \}\] \}\], .*PreToolUse = \[\{ matcher = "\.\*"/);
  tem(/^mcp_servers=\{ batuta = \{ command = "node", args = \["b\.mjs"\], env = \{ BATUTA_TOKEN = "t" \}, default_tools_approval_mode = "approve" \} \}$/);
  tem(/^check_for_update_on_startup=false$/);
  assert.ok(argsSeguros('codex', a));
  const novo = argsCodex({ cwd: 'C:/wt', hooks });
  assert.equal(novo[0], '--dangerously-bypass-hook-trust', 'sessão nova não leva resume');
  const csNovo = novo.filter((_, i) => novo[i - 1] === '-c');
  assert.ok(csNovo.includes('check_for_update_on_startup=false'), 'sessão nova também desliga o menu de atualização');
  assert.ok(argsSeguros('codex', novo));
  assert.equal(toml({ 'a b': [1, true, 'x"y'] }), '{ "a b" = [1, true, "x\\"y"] }');
});

test('A3 args do Codex: montarComandoOrq com o motor codex leva check_for_update_on_startup=false', () => {
  const repo = temp().replace(/\\/g, '/');
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ orquestrador: { motor: 'codex' } }));
  const r = montarComandoOrq({
    repo, team: { orquestrador: { motor: 'codex' } }, nomeProj: 'proj', pluginInstalado: true, mcpArquivos: [],
    modeloPadrao: 'opus', sondaSandbox: { ok: true }, home: temp(), plataforma: 'linux',
  });
  assert.equal(r.ok, true, r.erro);
  const cs = r.args.filter((_, i) => r.args[i - 1] === '-c');
  assert.ok(cs.includes('check_for_update_on_startup=false'), cs.join(' '));
  assert.ok(argsSeguros('codex', r.args));
});

test('A3b argsSeguros recusa o que abre sem a política', () => {
  for (const ruim of [['--dangerously-skip-permissions'], ['--permission-mode', 'bypassPermissions'], ['--permission-mode', 'acceptEdits'], ['--allow-dangerously-skip-permissions'], ['--add-dir', 'C:/'], ['--plugin-dir', 'x']]) assert.equal(argsSeguros('claude', ruim), false, ruim.join(' '));
  for (const ruim of [['--dangerously-bypass-approvals-and-sandbox'], ['-s', 'danger-full-access'], ['-c', 'sandbox_mode="danger-full-access"'], ['-a', 'on-request'], ['--yolo']]) assert.equal(argsSeguros('codex', ruim), false, ruim.join(' '));
  assert.equal(argsSeguros('agy', ['--dangerously-skip-permissions']), true, 'agy segue a validação de sempre');
  assert.match(comandoPonte('C:\\Program Files\\nodejs\\node.exe', 'C:\\a b\\p.mjs'), /^node "C:\/a b\/p\.mjs"$/);
  assert.match(comandoPonte('C:\\nodejs\\node.exe', 'C:\\p.mjs'), /^C:\/nodejs\/node\.exe "C:\/p\.mjs"$/);
});

test('A4 ponte: pedido do hook passa pela política do ACP', () => {
  const wt = temp(); const run = temp(); const fora = temp();
  const ctx = { papel: 'dev', cwd: wt, leitura: [wt, run], escrita: [wt, run], mcp: [] };
  const d = (tool_name, tool_input) => decidirHook({ tool_name, tool_input, cwd: wt }, ctx);
  assert.equal(d('Bash', { command: 'git push origin main' }).decisao, 'negar');
  assert.equal(d('Bash', { command: 'npm test' }).decisao, 'permitir');
  assert.equal(d('Write', { file_path: join(wt, 'a.js') }).decisao, 'permitir');
  assert.equal(d('Write', { file_path: join(fora, 'a.js') }).decisao, 'negar');
  assert.equal(d('Edit', { file_path: 'rel.js' }).decisao, 'permitir', 'relativo resolve no worktree');
  assert.equal(d('Read', { file_path: join(fora, 'x') }).decisao, 'negar');
  assert.equal(d('Grep', { pattern: 'x', path: wt }).decisao, 'permitir');
  assert.equal(d('Glob', { pattern: `${fora.replace(/\\/g, '/')}/**/*.js` }).decisao, 'negar', 'glob absoluto fora do projeto');
  assert.equal(d('WebFetch', { url: 'https://exemplo.com' }).decisao, 'negar');
  assert.equal(d('mcp__batuta__entregar_resultado', { resultado: {} }).decisao, 'permitir');
  assert.equal(d('mcp__playwright__browser_navigate', { url: 'http://x' }).decisao, 'negar', 'MCP fora do papel');
  assert.equal(d('TodoWrite', { todos: [] }).decisao, 'permitir');
  assert.equal(d('FerramentaNova', {}).decisao, 'negar');
  // Codex: shell em vetor e apply_patch.
  assert.equal(d('Bash', { command: ['git', 'commit', '-m', 'x'] }).decisao, 'negar');
  const patch = (corpo) => d('apply_patch', { command: `*** Begin Patch\n${corpo}\n*** End Patch` });
  assert.equal(patch(`*** Update File: ${join(wt, 'a.js')}\n@@\n-x\n+y`).decisao, 'permitir');
  assert.equal(patch(`*** Add File: ${join(fora, 'b.js')}\n+x`).decisao, 'negar');
  assert.equal(patch(`*** Delete File: ${join(wt, 'a.js')}`).decisao, 'negar', 'apagar é pelo remover_arquivos');
  assert.deepEqual(caminhosDoPatch('*** Update File: a\n*** Move to: b').map((x) => x.op), ['update', 'move']);
  // Reviewer só lê.
  const rv = { papel: 'reviewer', cwd: wt, leitura: [wt, run], escrita: [run], mcp: [] };
  assert.equal(decidirHook({ tool_name: 'Edit', tool_input: { file_path: join(wt, 'a.js') } }, rv).decisao, 'negar');
});

test('A4b hook de verdade: decide, grava a permissão no eventos.jsonl e registra os passos na ponte', () => {
  const wt = temp(); const run = temp();
  const h = prepararHarness({ motor: 'claude', ptyId: 'd.build-1.dev-1', runDir: run, cwd: wt, papel: 'dev', permissoes: { leitura: [wt], escrita: [wt, run], mcp: [] }, mcps: [], modelo: 'sonnet', esforco: 'ultra', nome: 'dev-1' });
  assert.equal(h.esforco, 'max', 'esforço ajustado ao Claude');
  assert.ok(ponteValida(h.arqPonte));
  assert.ok(!ponteValida(join(temp(), 'ponte.json')), 'fora de ~/.agy-sdlc/tui não vale');
  assert.ok(h.cfg.startsWith(raizTui()));
  assert.equal(pastaConfigTui('d.build-1.dev-1', run), h.cfg);
  const settings = JSON.parse(readFileSync(join(h.cfg, 'claude-settings.json'), 'utf8'));
  assert.equal(settings.permissions.defaultMode, 'dontAsk');
  assert.ok(settings.hooks.PreToolUse[0].hooks[0].command.includes('ponte-tui.mjs'));
  const roda = (entrada, ponte = h.arqPonte) => spawnSync(process.execPath, [PONTE], { input: JSON.stringify(entrada), encoding: 'utf8', windowsHide: true, env: { ...process.env, BATUTA_PONTE: ponte } });
  const neg = roda({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git push' }, cwd: wt });
  assert.equal(neg.status, 0);
  assert.equal(JSON.parse(neg.stdout).hookSpecificOutput.permissionDecision, 'deny');
  const ok = roda({ hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: join(wt, 'a.txt') }, cwd: wt });
  assert.equal(JSON.parse(ok.stdout).hookSpecificOutput.permissionDecision, 'allow');
  const perms = lerJsonl(join(run, 'eventos.jsonl')).filter((e) => e.tipo === 'permissao');
  assert.deepEqual(perms.map((e) => e.decisao), ['negar', 'permitir']);
  roda({ hook_event_name: 'SessionStart', session_id: 'abc', source: 'startup', transcript_path: 'x' });
  roda({ hook_event_name: 'UserPromptSubmit', prompt: 'faça' });
  roda({ hook_event_name: 'PostToolUse', tool_name: 'Write', tool_input: { file_path: 'a.txt' }, tool_response: {} });
  roda({ hook_event_name: 'Stop', last_assistant_message: 'pronto' });
  const ev = lerJsonl(h.eventos);
  assert.deepEqual(ev.map((e) => e.ev), ['negado', 'inicio', 'prompt', 'ferramenta', 'fim_turno']);
  const passos = passosDaPonte(ev);
  assert.deepEqual(passos.map((p) => p.type), ['PERMISSAO', 'USER_INPUT', 'Write', 'PLANNER_RESPONSE']);
  assert.equal(passos.at(-1).content, 'pronto');
});

test('conversa reaberta com o mesmo --settings e sem BATUTA_PONTE: a política do hub segue valendo, sem negar tudo', () => {
  const wt = temp('agy tuih com espaco-'); const run = temp();
  const opcoes = { ptyId: 'orq', runDir: run, cwd: wt, papel: 'dev', permissoes: { leitura: [wt], escrita: [wt, run], mcp: [] }, mcps: [], nome: 'dev-1' };
  const h = prepararHarness({ motor: 'claude', ...opcoes });
  const comando = JSON.parse(readFileSync(join(h.cfg, 'claude-settings.json'), 'utf8')).hooks.PreToolUse[0].hooks[0].command;
  const env = { ...process.env }; delete env.BATUTA_PONTE;
  const roda = (tool_name, tool_input) => spawnSync(comando, { shell: true, input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name, tool_input, cwd: wt }), encoding: 'utf8', windowsHide: true, env });
  const ok = roda('Write', { file_path: join(wt, 'a.txt') });
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(JSON.parse(ok.stdout).hookSpecificOutput.permissionDecision, 'allow');
  assert.equal(JSON.parse(roda('Bash', { command: 'git push' }).stdout).hookSpecificOutput.permissionDecision, 'deny', 'a política não afrouxa');
  // O Codex recebe o mesmo caminho nos hooks do -c.
  const c = prepararHarness({ motor: 'codex', ...opcoes });
  assert.ok(c.args(false, null).join(' ').includes('ponte.json'));
});

// A conversa do orquestrador reaberta à mão (outro terminal, o Herdr) repete o --settings do Estúdio: ali quem fala é o dono.
test('orquestrador reaberto fora do Estúdio: a ponte não nega nem registra; dentro, a trava é a mesma', { skip: process.platform === 'linux' && nasceuNoEstudio() && 'suíte rodando dentro do Estúdio' }, () => {
  const wt = temp(); const run = temp();
  mkdirSync(join(wt, '.agy-sdlc')); writeFileSync(join(wt, '.agy-sdlc', 'team.json'), '{}');
  const opcoes = { motor: 'claude', runDir: run, cwd: wt, permissoes: { raiz: wt, leitura: [wt], escrita: [wt], mcp: [] }, mcps: [] };
  const h = prepararHarness({ ...opcoes, ptyId: 'orq', papel: 'orquestrador', nome: 'orquestrador-x' });
  const comandoDe = (x) => JSON.parse(readFileSync(join(x.cfg, 'claude-settings.json'), 'utf8')).hooks.PreToolUse[0].hooks[0].command;
  const limpo = { ...process.env }; for (const k of ['BATUTA_PONTE', 'AGY_SDLC_DENTRO_ESTUDIO', 'AGY_SDLC_ORQ']) delete limpo[k];
  const roda = (entrada, env = {}, cmd = comandoDe(h)) => {
    const r = spawnSync(cmd, { shell: true, input: JSON.stringify({ cwd: wt, permission_mode: 'dontAsk', ...entrada }), encoding: 'utf8', windowsHide: true, env: { ...limpo, ...env } });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecision : '';
  };
  const barrados = [
    { tool_name: 'Bash', tool_input: { command: 'rm .agy-sdlc/team.json' } }, { tool_name: 'Bash', tool_input: { command: 'claude mcp add x -- y' } },
    { tool_name: 'Edit', tool_input: { file_path: join(wt, 'src', 'a.js'), old_string: 'a', new_string: 'b' } }, { tool_name: 'FerramentaNova', tool_input: {} },
  ].map((e) => ({ hook_event_name: 'PreToolUse', ...e }));
  const outros = ['SessionStart', 'UserPromptSubmit', 'PostToolUse', 'Stop'].map((hook_event_name) => ({ hook_event_name, prompt: 'oi', tool_name: 'Bash' }));
  for (const e of barrados) {
    // O dontAsk veio na linha de comando do Estúdio: sem resposta o Claude nega tudo. Nos outros modos quem decide é o Claude Code do dono.
    assert.equal(roda(e), 'allow', e.tool_name);
    for (const permission_mode of ['default', 'acceptEdits', 'plan', undefined]) assert.equal(roda({ ...e, permission_mode }), '', `${e.tool_name} ${permission_mode}`);
  }
  for (const e of outros) assert.equal(roda(e), '');
  assert.deepEqual(lerJsonl(h.eventos), [], 'a conversa de fora não entra nos passos do card');
  assert.deepEqual(lerJsonl(join(run, 'eventos.jsonl')), []);
  // Dentro: qualquer das marcas, ou a ponte que só quem abre a sessão pelo hub põe no ambiente.
  for (const env of [{ AGY_SDLC_DENTRO_ESTUDIO: '1' }, { AGY_SDLC_ORQ: '1' }, { BATUTA_PONTE: h.arqPonte }]) for (const e of barrados) assert.equal(roda(e, env), 'deny', `${Object.keys(env)} ${e.tool_name}`);
  assert.equal(roda({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git status' } }, { AGY_SDLC_ORQ: '1' }), 'allow');
  // Agente do time não é conversa do dono: a política dele vale onde for reaberto.
  const dev = prepararHarness({ ...opcoes, ptyId: 'd.build-1.dev-1', papel: 'dev', nome: 'dev-1' });
  assert.equal(roda({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git push' } }, {}, comandoDe(dev)), 'deny');
});

test('ponte sem configuração: a negação diz a causa e como sair', () => {
  const r = executarPonte(JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'ls' } }), '');
  assert.equal(r.codigo, 2);
  assert.match(r.erro, /ponte da política indisponível/);
  assert.match(r.erro, /--settings/);
  assert.match(r.erro, /reabrir pelo card do Estúdio/);
});

test('A5 ponte falha fechada: sem configuração, PreToolUse nega com código 2', () => {
  const r = executarPonte(JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: 'x' } }), join(temp(), 'nao-existe.json'));
  assert.equal(r.codigo, 2);
  assert.equal(executarPonte('{lixo', '').codigo, 2, 'entrada ilegível nega');
  assert.equal(executarPonte(JSON.stringify({ hook_event_name: 'Stop' }), '').codigo, 0, 'evento que não é permissão nunca trava');
  const p = spawnSync(process.execPath, [PONTE], { input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'ls' } }), encoding: 'utf8', windowsHide: true, env: { ...process.env, BATUTA_PONTE: '' } });
  assert.equal(p.status, 2);
});

test('ultimaResposta lê o transcript do Claude e o rollout do Codex', () => {
  const d = temp();
  const cl = join(d, 'c.jsonl');
  writeFileSync(cl, [{ type: 'user', message: { content: 'x' } }, { type: 'assistant', message: { content: [{ type: 'text', text: 'resposta claude' }] } }, { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash' }] } }].map((x) => JSON.stringify(x)).join('\n'));
  assert.equal(ultimaResposta(cl), 'resposta claude');
  const cx = join(d, 'r.jsonl');
  writeFileSync(cx, [{ type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'resposta codex' }] } }, { type: 'response_item', payload: { type: 'function_call' } }].map((x) => JSON.stringify(x)).join('\n'));
  assert.equal(ultimaResposta(cx), 'resposta codex');
  assert.equal(ultimaResposta(join(d, 'nada')), '');
});

// ---------------------------------------------------------------- worker com TUI falsa (Estúdio falso + hooks de verdade)
const RESULTADO_REV = { papel: 'reviewer', status: 'ok', resumo: 'TUI', veredito: 'aprovado' };

test('A6 Claude TUI: aperto de mão, tarefa colada, entrega pelo canal, evento entrega motor claude modo tui', { timeout: 120000 }, async () => {
  const r = await rodarFake({ motor: 'claude', cenario: { entregar: 'canal', resultado: RESULTADO_REV } });
  assert.equal(r.res.ok, true, JSON.stringify(r.res));
  assert.equal(r.res.via, 'canal');
  const p = r.pedidos[0];
  assert.equal(p.motor, 'claude');
  assert.equal(p.args[p.args.indexOf('--permission-mode') + 1], 'dontAsk');
  assert.ok(p.env.BATUTA_PONTE && !('CODEX_HOME' in p.env), 'env só com o que o Estúdio aceita');
  assert.ok(r.colados.some((t) => t.includes('Sua tarefa completa')), 'tarefa colada');
  assert.match(readFileSync(join(r.runDir, 'prompt.md'), 'utf8'), /^\S[\s\S]*---/, 'persona no começo do prompt.md');
  const ev = lerJsonl(join(r.runDir, 'eventos.jsonl'));
  assert.ok(ev.some((e) => e.tipo === 'entrega' && e.via === 'canal' && e.motor === 'claude' && e.modo === 'tui'));
  assert.ok(ev.some((e) => e.tipo === 'permissao' && e.decisao === 'negar' && e.via === 'hook'), 'git push do agente negado pela ponte');
  const s = JSON.parse(readFileSync(join(r.runDir, 'sessao.json'), 'utf8'));
  assert.equal(s.modo, 'tui'); assert.equal(s.motor, 'claude'); assert.match(s.sessionId, /^[0-9a-f-]{36}$/);
  assert.equal(p.args[p.args.indexOf('--session-id') + 1], s.sessionId);
});

test('A7 sem SessionStart da ponte a sessão não abre e nada é colado', { timeout: 120000 }, async () => {
  const r = await rodarFake({ motor: 'claude', cenario: { semPonte: true }, espera: 3 });
  assert.equal(r.res.ok, false);
  assert.match(r.res.erro, /nao abriu sessao/);
  assert.equal(r.colados.length, 0);
  assert.ok(lerJsonl(join(r.runDir, 'eventos.jsonl')).some((e) => e.tipo === 'erro' && e.fase === 'abrir' && /ponte/.test(e.erro)));
});

test('A8 pty morre: relança com --resume <id> e manda continuar', { timeout: 120000 }, async () => {
  const r = await rodarFake({ motor: 'claude', cenario: { morrerNaPrimeira: true, entregar: 'canal', resultado: RESULTADO_REV } });
  assert.equal(r.res.ok, true, JSON.stringify(r.res));
  assert.equal(r.pedidos.length, 2);
  const id = r.pedidos[0].args[r.pedidos[0].args.indexOf('--session-id') + 1];
  assert.equal(r.pedidos[1].args[r.pedidos[1].args.indexOf('--resume') + 1], id);
  assert.ok(r.colados.some((t) => /queda técnica/.test(t)));
});

// Bug real (crm-farma, build-2b): "nao retomou sessao: terminal já está rodando". Nunca dois pty da mesma sessão, e o
// terminal vivo com o id do agente não derruba a sessão: o worker reaproveita (é a mesma conversa) ou encerra e reabre.
test('A8b Estúdio não responde a leitura da tela com o pty vivo: não relança nem cai em "terminal já está rodando"', { timeout: 120000 }, async () => {
  const r = await rodarFake({ motor: 'claude', cenario: { telaFalha: 2, entregar: 'canal', resultado: RESULTADO_REV } });
  assert.equal(r.res.ok, true, JSON.stringify(r.res));
  assert.equal(r.pedidos.length, 1, 'um pty só');
  assert.ok(!lerJsonl(join(r.runDir, 'eventos.jsonl')).some((e) => e.tipo === 'relancado'), 'falha de leitura não é queda');
});

test('A8c pty caiu e o card já reabriu a sessão (mesmo id vivo): reaproveita o terminal e manda continuar', { timeout: 120000 }, async () => {
  // 1a leitura do pty morto: o enviar da tarefa; 2a: o laço, que relança; o card reabre entre as duas respostas.
  const r = await rodarFake({ motor: 'claude', cenario: { morrerNaPrimeira: true, reabertoPorFora: 2, entregar: 'canal', resultado: RESULTADO_REV } });
  assert.equal(r.res.ok, true, JSON.stringify(r.res));
  assert.equal(r.pedidos.length, 1, 'não abre um segundo pty da mesma sessão');
  assert.ok(lerJsonl(join(r.runDir, 'eventos.jsonl')).some((e) => e.tipo === 'pty_reaproveitado'));
  assert.ok(r.colados.some((t) => /queda técnica/.test(t)), 'manda continuar no terminal reaproveitado');
});

for (const motor of ['claude', 'codex']) {
  test(`A8d retomada (${motor}) com terminal anterior do mesmo id ainda vivo: encerra, espera sair e reabre com a retomada`, { timeout: 120000 }, async () => {
    const sid = '0f0e0d0c-1111-2222-3333-444455556666';
    const r = await rodarFake({ motor, cenario: { vivoAntes: true, morteLenta: 1500, entregar: motor === 'claude' ? 'canal' : 'resposta', resultado: RESULTADO_REV, sessionId: sid }, retomar: sid });
    assert.equal(r.res.ok, true, JSON.stringify(r.res));
    assert.equal(r.res.retomada, true, 'a conversa foi retomada, não trocada por uma nova');
    assert.equal(r.pedidos.length, 1);
    const a = r.pedidos[0].args;
    if (motor === 'claude') assert.equal(a[a.indexOf('--resume') + 1], sid); else assert.deepEqual(a.slice(0, 2), ['resume', sid]);
    assert.ok(lerJsonl(join(r.runDir, 'eventos.jsonl')).some((e) => e.tipo === 'pty_encerrado'));
  });
}

test('A8e agy TUI: retomada com terminal anterior do mesmo id vivo encerra, espera e reabre com --conversation', { timeout: 120000 }, async () => {
  const { createServer } = await import('node:http');
  const { appendFileSync } = await import('node:fs');
  const { rodarAgenteTui } = await import('../plugin/hub/lib/worker-tui.mjs');
  const casa = temp(); const cwd = temp(); const runDir = temp();
  const sid = '0a0b0c0d-1111-2222-3333-444455556666';
  const logs = join(casa, '.gemini', 'antigravity-cli', 'brain', sid, '.system_generated', 'logs');
  mkdirSync(logs, { recursive: true });
  const transcript = join(logs, 'transcript.jsonl');
  writeFileSync(transcript, '');
  let vivo = true; const pedidos = [];
  const resultado = { papel: 'reviewer', status: 'ok', resumo: 'TUI', veredito: 'aprovado' };
  const srv = createServer((req, res) => {
    let corpo = ''; req.on('data', (d) => { corpo += d; });
    req.on('end', () => {
      const b = corpo ? JSON.parse(corpo) : {};
      const responder = (o, st = 200) => { res.statusCode = st; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
      if (req.url === '/api/pty') {
        if (vivo) return responder({ erro: 'terminal já está rodando', vivo: true }, 409);
        pedidos.push(b); vivo = true;
        appendFileSync(b.args[b.args.indexOf('--log-file') + 1], `Created conversation ${sid}\n`);
        return responder({ ok: true });
      }
      if (req.url === '/api/pty/encerrar') { setTimeout(() => { vivo = false; }, 1500); return responder({ ok: true }); }
      if (req.url.startsWith('/api/pty/tela')) return responder({ vivo, tela: '? for shortcuts', fim: vivo ? null : 'x' });
      if (req.url === '/api/pty/escrever' && b.dados.includes('Sua tarefa completa')) appendFileSync(transcript, `${JSON.stringify({ type: 'USER_INPUT', content: 'task' })}\n${JSON.stringify({ type: 'PLANNER_RESPONSE', content: `\`\`\`json\n${JSON.stringify(resultado)}\n\`\`\``, status: 'DONE' })}\n`);
      return responder({ ok: true });
    });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const old = Object.fromEntries(['USERPROFILE', 'HOME'].map((k) => [k, process.env[k]]));
  process.env.USERPROFILE = casa; process.env.HOME = casa;
  try {
    const r = await rodarAgenteTui({ papel: 'reviewer', nome: 'reviewer', cwd, runDir, prompt: 'P', promptNovo: 'P', canal: false, ptyId: 'x.review-2.reviewer', retomar: { sessionId: sid }, permissoes: {}, watchdog: { sem_evento_min: 1, max_min: 1 } }, { base: `http://127.0.0.1:${srv.address().port}`, token: 't' });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.retomada, true);
    assert.equal(pedidos.length, 1);
    assert.equal(pedidos[0].args[pedidos[0].args.indexOf('--conversation') + 1], sid);
    assert.ok(lerJsonl(join(runDir, 'eventos.jsonl')).some((e) => e.tipo === 'pty_encerrado'));
  } finally {
    for (const [k, v] of Object.entries(old)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    srv.close();
  }
});

test('A9 cota na tela parada: devolve cota sem cutucar', { timeout: 120000 }, async () => {
  const r = await rodarFake({ motor: 'claude', cenario: { cota: 'You’ve hit your usage limit · resets 3pm' } });
  assert.equal(r.res.ok, false);
  assert.match(r.res.erro, /api do modelo falhou: cota/);
  assert.ok(r.res.cota);
});

test('A10 Codex TUI: entrega pelo bloco json da última resposta (transcript), retomada por codex resume', { timeout: 120000 }, async () => {
  const r = await rodarFake({ motor: 'codex', cenario: { entregar: 'resposta', resultado: RESULTADO_REV } });
  assert.equal(r.res.ok, true, JSON.stringify(r.res));
  assert.equal(r.res.via, 'resposta');
  const p = r.pedidos[0];
  assert.equal(p.motor, 'codex');
  assert.ok(p.args.includes('--dangerously-bypass-hook-trust'));
  assert.equal(p.args.includes('resume'), false);
  assert.ok(existsSync(join(r.runDir, 'resultado.json')));
  const s = JSON.parse(readFileSync(join(r.runDir, 'sessao.json'), 'utf8'));
  assert.equal(s.sessionId, r.sessionIdFake, 'id da sessão vem do SessionStart da ponte');
  // Retomada da mesma conversa (correção da próxima rodada).
  const r2 = await rodarFake({ motor: 'codex', cenario: { entregar: 'resposta', resultado: RESULTADO_REV, sessionId: r.sessionIdFake }, retomar: r.sessionIdFake, base: r.base });
  assert.equal(r2.res.ok, true, JSON.stringify(r2.res));
  assert.equal(r2.res.retomada, true);
  assert.deepEqual(r2.pedidos[0].args.slice(0, 2), ['resume', r.sessionIdFake]);
});



// Medido no Codex 0.180 (demanda d2 do projeto de teste): a pasta não confiável abre "Folder access" e o SessionStart só vem com a
// primeira mensagem. O hub esperava 90 s, três vezes, e o Codex nunca abria no terminal.
test('Codex 0.180: abre restrito, manda o aceno e só depois do turno dele a tarefa', { timeout: 120000 }, async () => {
  const r = await rodarFake({ motor: 'codex', cenario: { codex180: true, entregar: 'resposta', resultado: RESULTADO_REV } });
  assert.equal(r.res.ok, true, JSON.stringify(r.res));
  assert.equal(r.entersNoMenu, 1);
  assert.equal(r.colados[0], ACENO);
  assert.match(r.colados[1], /Sua tarefa completa/);
  assert.equal(r.colados.filter((c) => c === ACENO).length, 1);
  assert.ok(r.fimDoAceno && r.tarefaEm >= r.fimDoAceno, 'a tarefa não entra na fila do turno do aceno');
  assert.equal(JSON.parse(readFileSync(join(r.runDir, 'sessao.json'), 'utf8')).sessionId, r.sessionIdFake);
});

// Medido na demanda maximo-lista do projeto de teste: o Enter chegou com o Codex ainda desenhando a abertura e se perdeu. O texto ficou
// na caixa, e o hub esperou 90 s para abrir outra sessão.
test('Codex: Enter perdido na abertura é repetido, sem colar o texto de novo', { timeout: 60000 }, async () => {
  const r = await rodarFake({ motor: 'codex', cenario: { codex180: true, perderEnters: 2, entregar: 'resposta', resultado: RESULTADO_REV }, espera: 40 });
  assert.equal(r.res.ok, true, JSON.stringify(r.res));
  assert.equal(r.pedidos.length, 1, 'a mesma sessão: não abriu outra');
  assert.equal(r.colados.filter((c) => c === ACENO).length, 1);
  assert.equal(r.colados.filter((c) => /Sua tarefa completa/.test(c)).length, 1);
});

test('Claude Code: Enter perdido na tarefa é repetido antes de o hub cobrar', { timeout: 60000 }, async () => {
  const r = await rodarFake({ motor: 'claude', cenario: { perderEnters: 1, entregar: 'resposta', resultado: RESULTADO_REV }, espera: 20 });
  assert.equal(r.res.ok, true, JSON.stringify(r.res));
  assert.equal(r.colados.length, 1);
});

test('Codex 0.180 sem os hooks do hub: só o aceno foi enviado, a tarefa nunca', { timeout: 60000 }, async () => {
  const r = await rodarFake({ motor: 'codex', cenario: { codex180: true, semPonte: true, entregar: 'resposta', resultado: RESULTADO_REV }, espera: 9 });
  assert.equal(r.res.ok, false);
  assert.match(r.res.erro, /ponte de hooks/);
  assert.ok(r.colados.length && r.colados.every((c) => c === ACENO));
});

// Medido na review da d7 do projeto de teste: card de 62 colunas, o Codex só redesenha pedaços. O revisor entregou "aprovado" e o hub
// esperou para sempre, porque o "esc to interrupt" antigo seguia nos últimos 500 caracteres.
test('Codex num card pequeno: "esc to interrupt" antigo seguido do rodapé livre é turno encerrado', { timeout: 60000 }, async () => {
  const telaFinal = 'Resultado entregue\nesc to interrupt\nao hub: aprovado. Os 49 testes passaram.\n? for shortcuts \nWorked for 32s • 20:10';
  const r = await rodarFake({ motor: 'codex', cenario: { codex180: true, telaFinal, entregar: 'resposta', resultado: RESULTADO_REV }, espera: 20 });
  assert.equal(r.res.ok, true, JSON.stringify(r.res));
});

// Medido na fundação do projeto de teste (arquiteto, 120 colunas): nem o rodapé foi redesenhado. O hook Stop avisou o fim do turno.
for (const motor of ['codex', 'claude']) {
  test(`${motor}: o aviso de fim de turno vale mais que a tela`, { timeout: 60000 }, async () => {
    const telaFinal = 'Working(30s  •esc to interrupt)  └ Tip: Use /agents · Running hook4 tol calls';
    const r = await rodarFake({ motor, cenario: { ...(motor === 'codex' ? { codex180: true } : {}), telaFinal, entregar: 'resposta', resultado: RESULTADO_REV }, espera: 20 });
    assert.equal(r.res.ok, true, JSON.stringify(r.res));
  });
}

test('telaOcupada: vale o que foi desenhado por último', () => {
  assert.equal(telaOcupada('Working (30s • esc to interrupt) Running hook  Worked for 36s  •20:29', TELA.codex), false);
  const { codex, claude } = TELA;
  assert.equal(telaOcupada('? for shortcuts … esc to interrupt', codex), true);
  assert.equal(telaOcupada('esc to interrupt … ? for shortcuts', codex), false);
  assert.equal(telaOcupada('Working (3s • esc to interrupt)', codex), true);
  assert.equal(telaOcupada('esc to interrupt … ? for shortcuts', claude), false);
  assert.equal(telaOcupada(`esc to interrupt${'x'.repeat(600)}`, codex), false);
  assert.equal(telaOcupada('', codex), false);
  assert.equal(telaOcupada('esc to cancel', { ocupado: /esc to cancel/i }), true, 'motor sem rodapé livre conhecido segue como era');
});

test('Codex: outra opção marcada na tela da pasta não é confirmada', { timeout: 60000 }, async () => {
  const r = await rodarFake({ motor: 'codex', cenario: { codex180: true, menuPasta: '1. Trust and continue', entregar: 'resposta', resultado: RESULTADO_REV }, espera: 4 });
  assert.equal(r.res.ok, false);
  assert.equal(r.entersNoMenu, 0);
  assert.deepEqual(r.colados, []);
});

test('aberturaDoCodex: vale a última tela, com ou sem espaços', () => {
  const PASTA = 'Folder access\n /p\n› 1. Open restricted\n  2. Back to Agent Command Center'; const CAIXA = '› Ask Codex to do anything';
  assert.equal(aberturaDoCodex(PASTA), 'pasta');
  assert.equal(aberturaDoCodex(PASTA.replace(/ /g, '')), 'pasta');
  assert.equal(aberturaDoCodex(`${PASTA}\n${CAIXA}`), 'caixa');
  assert.equal(aberturaDoCodex('Folder access\n  1. Open restricted\n› 2. Back to Agent Command Center'), null);
  assert.equal(aberturaDoCodex(''), null);
});

test('A1b executorDe: claude/codex vão à TUI com o Estúdio no ar; acp mantém o adaptador; OpenCode sempre ACP; gerente também na TUI', async () => {
  const { executorDe } = await import('../plugin/hub/lib/stages.mjs');
  assert.equal(executorDe({}, 'claude', true), 'tui');
  assert.equal(executorDe({}, 'codex', true), 'tui');
  assert.equal(executorDe({}, 'claude', false), 'acp', 'auto sem Estúdio cai no ACP');
  assert.equal(executorDe({ execucao: { claude: 'acp' } }, 'claude', true), 'acp');
  assert.equal(executorDe({ execucao: 'tui' }, 'codex', false), 'sem_estudio');
  assert.equal(executorDe({}, 'opencode', true), 'acp');
  assert.equal(executorDe({}, 'claude', true, { papel: 'gerente', exigePolitica: true }), 'tui', 'o gerente de Claude roda na TUI (ponte de hooks)');
  assert.equal(executorDe({}, 'codex', true, { papel: 'gerente', exigePolitica: true }), 'tui');
  assert.equal(executorDe({}, 'agy', true, { papel: 'gerente', exigePolitica: true }), 'acp', 'no agy a TUI não tem a política do hub');
  assert.equal(executorDe({}, 'agy', true), 'tui');
});

test('A11 Estúdio: /api/pty abre claude/codex pelo binário do servidor, com env do motor; recusa args perigosos e ponte fora; execucao no painel Time [estúdio real]', { timeout: 60000 }, async () => {
  const { execFileSync } = await import('node:child_process');
  const repo = temp('agy-tuih-repo-');
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: repo, windowsHide: true });
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ pr_base: 'main', verify: { cmd: '' } }));
  const saida = join(temp(), 'harness.json');
  const fake = join(temp(), 'harness-falso.mjs');
  writeFileSync(fake, `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(saida)}, JSON.stringify({ args: process.argv.slice(2), env: { MDS: process.env.CLAUDE_CODE_DISABLE_CLAUDE_MDS || null, PONTE: process.env.BATUTA_PONTE || null, X: process.env.X_PEDIDO || null, KEY: process.env.ANTHROPIC_API_KEY || null } }));\nsetTimeout(() => {}, 20000);\n`);
  const antes = Object.fromEntries(['AGY_SDLC_CLAUDE_BIN', 'AGY_SDLC_CODEX_BIN', 'ANTHROPIC_API_KEY'].map((k) => [k, process.env[k]]));
  process.env.AGY_SDLC_CLAUDE_BIN = `${process.execPath}|${fake}`;
  process.env.AGY_SDLC_CODEX_BIN = `${process.execPath}|${fake}`;
  process.env.ANTHROPIC_API_KEY = 'sk-nao-vaza';
  const { iniciarEstudio } = await import('../plugin/estudio/server.mjs');
  const e = await iniciarEstudio(repo, 0);
  const base = `http://127.0.0.1:${e.porta}`;
  const H = { 'x-estudio-token': e.token, 'content-type': 'application/json' };
  const post = (p, b) => fetch(`${base}${p}`, { method: 'POST', headers: H, body: JSON.stringify(b) });
  const rotaTime = ['', 'api', 'time'].join('/');
  const ponte = join(pastaConfigTui('todo.build-1.dev-1', repo), 'ponte.json');
  try {
    assert.equal((await post('/api/pty', { id: 'todo.build-1.dev-1', cwd: repo, motor: 'cmd', args: [] })).status, 400, 'motor desconhecido');
    assert.equal((await post('/api/pty', { id: 'todo.build-1.dev-1', cwd: repo, motor: 'claude', args: ['--dangerously-skip-permissions'] })).status, 400, 'arg perigoso');
    assert.equal((await post('/api/pty', { id: 'todo.build-1.dev-1', cwd: repo, motor: 'claude', args: [], env: { BATUTA_PONTE: join(repo, 'ponte.json') } })).status, 400, 'ponte fora de ~/.agy-sdlc/tui');
    const ab = await post('/api/pty', { id: 'todo.build-1.dev-1', cwd: repo, motor: 'claude', args: ['--session-id', 'S', '--setting-sources', '', '--permission-mode', 'dontAsk'], env: { BATUTA_PONTE: ponte, X_PEDIDO: 'nao', npm_config_yes: 'true' } });
    assert.equal(ab.status, 200, await ab.text());
    let r = null;
    for (let i = 0; i < 50 && !r; i++) { await new Promise((ok) => setTimeout(ok, 200)); try { r = JSON.parse(readFileSync(saida, 'utf8')); } catch { r = null; } }
    assert.ok(r, 'o binário do harness abriu');
    assert.deepEqual(r.args, ['--session-id', 'S', '--setting-sources', '', '--permission-mode', 'dontAsk']);
    assert.equal(r.env.MDS, '1');
    assert.equal(r.env.PONTE, ponte);
    assert.equal(r.env.X, null, 'env do pedido fora da lista não passa');
    assert.equal(r.env.KEY, null, 'chave de API não vaza para o harness');
    await post('/api/pty/encerrar', { id: 'todo.build-1.dev-1' });
    // Painel Time: execução por motor.
    const c = await (await fetch(`${base}${rotaTime}`, { headers: H })).json();
    assert.deepEqual(c.execucao, { agy: 'auto', claude: 'auto', codex: 'auto' });
    assert.equal((await post(rotaTime, { execucao: { claude: 'rm' } })).status, 400);
    const s = await (await post(rotaTime, { execucao: { claude: 'acp', codex: 'tui' } })).json();
    assert.deepEqual(s.execucao, { agy: 'auto', claude: 'acp', codex: 'tui' });
    const t = JSON.parse(readFileSync(join(repo, '.agy-sdlc', 'team.json'), 'utf8'));
    assert.deepEqual(t.execucao, { claude: 'acp', codex: 'tui' });
    assert.equal(t.pr_base, 'main');
  } finally {
    e.fechar();
    for (const [k, v] of Object.entries(antes)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

test('A11b sessão relançada: quem olhava o card é desligado do terminal que acabou e, ao voltar, vê o novo [estúdio real]', { timeout: 60000 }, async () => {
  const { execFileSync } = await import('node:child_process');
  const { createRequire } = await import('node:module');
  const { WebSocket } = createRequire(new URL('../plugin/estudio/server.mjs', import.meta.url))('ws');
  const repo = temp('agy-tuih-relanca-');
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: repo, windowsHide: true });
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ pr_base: 'main', verify: { cmd: '' } }));
  const fake = join(temp(), 'harness-falso.mjs');
  writeFileSync(fake, "console.log(`sessao ${process.argv[3]}`);\nif (process.argv[3] === 'S1') setTimeout(() => {}, 1500); else setInterval(() => {}, 1000);\n");
  const antes = process.env.AGY_SDLC_CLAUDE_BIN;
  process.env.AGY_SDLC_CLAUDE_BIN = `${process.execPath}|${fake}`;
  const { iniciarEstudio } = await import('../plugin/estudio/server.mjs');
  const e = await iniciarEstudio(repo, 0);
  const id = 'todo.e2e-1.tester';
  const abrir = (sid) => fetch(`http://127.0.0.1:${e.porta}/api/pty`, { method: 'POST', headers: { 'x-estudio-token': e.token, 'content-type': 'application/json' }, body: JSON.stringify({ id, cwd: repo, motor: 'claude', args: ['--session-id', sid] }) });
  const olhar = () => {
    const ws = new WebSocket(`ws://127.0.0.1:${e.porta}/api/terminal?id=${id}&t=${e.token}`, { origin: `http://127.0.0.1:${e.porta}` });
    const v = { ws, texto: '', tipos: [], fechou: false };
    ws.on('message', (m) => { const x = JSON.parse(String(m)); v.tipos.push(x.tipo); v.texto += JSON.stringify(x); });
    ws.on('close', () => { v.fechou = true; }); ws.on('error', () => {});
    return v;
  };
  const ate = async (cond) => { for (let i = 0; i < 75 && !cond(); i++) await new Promise((ok) => setTimeout(ok, 200)); return cond(); };
  try {
    assert.equal((await abrir('S1')).status, 200);
    const card = olhar();
    assert.ok(await ate(() => card.tipos.includes('fim')), 'a primeira sessão acabou à vista do card');
    assert.equal((await abrir('S2')).status, 200);
    assert.ok(await ate(() => card.fechou), 'o card preso à sessão encerrada é desligado');
    const volta = olhar();
    assert.ok(await ate(() => volta.tipos.includes('vivo') && volta.texto.includes('sessao S2')), 'ao reconectar, o card mostra a sessão viva');
    volta.ws.close();
  } finally {
    e.fechar();
    if (antes === undefined) delete process.env.AGY_SDLC_CLAUDE_BIN; else process.env.AGY_SDLC_CLAUDE_BIN = antes;
  }
});
test('A12 doctor: motor em TUI confere as flags do CLI; adaptador ACP só obriga quando o motor pode cair no ACP', { timeout: 120000 }, async () => {
  const { doctor } = await import('../plugin/hub/lib/doctor.mjs');
  const repo = temp('agy-tuih-doc-');
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ motores: { dev: 'claude', reviewer: 'codex' }, execucao: { claude: 'tui', codex: 'tui' } }));
  const ajuda = (texto) => { const f = join(temp(), 'ajuda.mjs'); writeFileSync(f, `console.log(${JSON.stringify(texto)});`); return `${process.execPath}|${f}`; };
  const chaves = ['AGY_SDLC_CLAUDE_BIN', 'AGY_SDLC_CODEX_BIN', 'AGY_SDLC_CLAUDE_ACP_BIN', 'AGY_SDLC_CODEX_ACP_BIN'];
  const antes = Object.fromEntries(chaves.map((k) => [k, process.env[k]]));
  const cwdAntes = process.cwd();
  process.env.AGY_SDLC_CLAUDE_BIN = ajuda('--setting-sources <s>\n--settings <file-or-json>\n--permission-mode <mode> (choices: "acceptEdits", "dontAsk")\n--effort <level>');
  process.env.AGY_SDLC_CODEX_BIN = ajuda('--sandbox\n--ask-for-approval');
  delete process.env.AGY_SDLC_CLAUDE_ACP_BIN; delete process.env.AGY_SDLC_CODEX_ACP_BIN;
  process.chdir(repo);
  try {
    const r = doctor({ fix: false });
    const item = (re) => r.itens.find((i) => re.test(i.nome));
    const cl = item(/^Claude Code: TUI/);
    const cx = item(/^Codex \(OpenAI\): TUI/);
    assert.ok(cl?.ok && cl.obrigatorio, JSON.stringify(cl));
    assert.ok(cx && !cx.ok && cx.obrigatorio, 'Codex sem --dangerously-bypass-hook-trust não serve para a TUI');
    assert.match(cx.detalhe, /dangerously-bypass-hook-trust/);
    assert.equal(item(/^Claude Code: adaptador ACP/).obrigatorio, false, 'execucao tui: adaptador opcional');
  } finally {
    process.chdir(cwdAntes);
    for (const [k, v] of Object.entries(antes)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

test('A14 gerente em TUI: a ponte aplica a lista fechada do hub e a regra de escrita do gerente', () => {
  const integ = temp('agy-tuih-integ-'); const run = temp(); const repo = temp('agy-tuih-repo-');
  const g = { mae: 'mae', fase: 'f1', repo, raiz: integ, modo: 'correcao', arquivos: ['src/a.js'], compartilhados: [] };
  const ctx = { papel: 'gerente', cwd: integ, leitura: [repo, integ], escrita: [run, integ], mcp: [], gerente: g };
  const d = (tool_name, tool_input) => decidirHook({ tool_name, tool_input, cwd: integ }, ctx);
  assert.equal(d('Bash', { command: `node agy-hub.mjs gerente mae f1 status --repo ${repo}` }).decisao, 'permitir', 'comando da lista do gerente passa');
  assert.equal(d('Bash', { command: 'node agy-hub.mjs gerente mae f1 cutucar dev-2' }).decisao, 'permitir');
  assert.equal(d('Bash', { command: 'node agy-hub.mjs approve mae' }).decisao, 'negar', 'hub fora da lista');
  assert.equal(d('Bash', { command: 'node agy-hub.mjs gerente outra f1 status' }).decisao, 'negar', 'outra demanda');
  assert.equal(d('Bash', { command: 'git commit -m x' }).decisao, 'negar', 'git do gerente só lê');
  assert.equal(d('Bash', { command: 'git status' }).decisao, 'permitir');
  assert.equal(d('Edit', { file_path: join(integ, 'src', 'a.js') }).decisao, 'permitir', 'código da fase na integração');
  assert.equal(d('Write', { file_path: join(integ, 'specs', 'f1', 'SPEC.md') }).decisao, 'negar', 'SPEC é do orquestrador');
  assert.equal(d('apply_patch', { command: `*** Begin Patch\n*** Update File: ${join(integ, 'src', 'outro.test.js')}\n+x\n*** End Patch` }).decisao, 'negar', 'teste que a fase não tem');
});

test('A15 gerente vigia em TUI: o hub encerra a sessão (parar) sem cobrar resultado', { timeout: 120000 }, async () => {
  let n = 0;
  const r = await rodarFake({ motor: 'claude', papel: 'gerente', cenario: {}, parar: () => ++n > 2 });
  assert.equal(r.res.ok, true, JSON.stringify(r.res));
  assert.equal(r.res.parado, true);
  assert.equal(r.res.resultado.vigia, true);
  assert.ok(lerJsonl(join(r.runDir, 'eventos.jsonl')).some((e) => e.tipo === 'parado'));
  assert.equal(r.pedidos[0].motor, 'claude', 'o gerente abre na TUI');
});
