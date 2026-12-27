// E4/E1 A16–A17: conta de teste do e2e (só nomes de variável) e tester bloqueado por login como pedido único.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { contaPronta, ehPedidoDeLogin, resolverConta, secaoConta, validarConta } from '../plugin/hub/lib/e2e-conta.mjs';
import { promptTester } from '../plugin/hub/lib/prompts.mjs';
import { executar, passo } from '../plugin/hub/lib/laco.mjs';
import { lerTeam, transicionar } from '../plugin/hub/lib/pipeline.mjs';
import { projetoHub } from './projeto-hub.mjs';

const APP_FALSO = join(import.meta.dirname, 'app-falso.mjs').replaceAll(String.fromCharCode(92), '/');
const repoNovo = (team = {}) => {
  const repo = mkdtempSync(join(tmpdir(), 'agy-e4-conta-'));
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ laco: 'hub', ...team }));
  return repo;
};

test('A16: validarConta aceita só nomes de variável e recusa segredo em texto', () => {
  assert.equal(validarConta({ usuario_env: 'E2E_USUARIO', senha_env: 'E2E_SENHA', url_login: '/login', seed: 'npm run seed' }).ok, true);
  const ruim = validarConta({ usuario: 'admin@example.com', senha: 'hunter2', usuario_env: 'E2E_U', senha_env: 'E2E_S' });
  assert.equal(ruim.ok, false);
  assert.match(ruim.erros.join(' '), /valor em texto no team\.json/);
  assert.equal(validarConta({ usuario_env: 'admin@example.com', senha_env: 'E2E_S' }).ok, false, 'e-mail não é nome de variável');
  assert.equal(validarConta({ usuario_env: 'E2E_U' }).ok, false, 'falta a senha');
  assert.equal(validarConta('texto').ok, false);
});

test('A16: resolverConta lê o ambiente e o .env do projeto; sem valor, não está pronta', () => {
  const repo = repoNovo({ e2e: { conta: { usuario_env: 'E2E_TESTE_U', senha_env: 'E2E_TESTE_S' } } });
  const team = lerTeam(repo);
  assert.deepEqual(resolverConta(repo, { e2e: {} }).configurada, false);
  const sem = resolverConta(repo, team, {});
  assert.equal(sem.ok, false);
  assert.deepEqual(sem.faltando, ['E2E_TESTE_U', 'E2E_TESTE_S']);
  writeFileSync(join(repo, '.env'), '# conta\nE2E_TESTE_U=ana@example.com\nexport E2E_TESTE_S="s3cr3t"\n');
  const r = resolverConta(repo, team, {});
  assert.equal(r.ok, true);
  assert.equal(r.usuario, 'ana@example.com');
  assert.equal(r.senha, 's3cr3t');
  assert.equal(resolverConta(repo, team, { E2E_TESTE_U: 'x', E2E_TESTE_S: 'y' }).senha, 'y', 'o ambiente vence o .env');
  assert.equal(contaPronta(repo, team, {}), true);
  assert.equal(resolverConta(repo, { e2e: { conta: { usuario: 'a', senha: 'b' } } }, {}).ok, false);
});

test('A16: o prompt do tester leva a conta; sem conta, nada muda', () => {
  const base = { slug: 'x', wt: '/w', spec: '/s', url: 'http://127.0.0.1:1/', criterios: 'A1', tarefas: [], licoes: [], resultado: '/r.json', orientacao: '', tmp: '/t' };
  const sem = promptTester(base);
  assert.doesNotMatch(sem, /Conta de teste/);
  const com = promptTester({ ...base, conta: { ok: true, usuario: 'ana@example.com', senha: 's3cr3t', url_login: '/login', seed: 'npm run seed' } });
  assert.match(com, /## Conta de teste/);
  assert.match(com, /usuário: ana@example.com/);
  assert.match(com, /tela de login: \/login/);
  assert.equal(secaoConta({ ok: false }), '');
});

test('A16: ehPedidoDeLogin reconhece bloqueio por login e ignora o resto', () => {
  assert.equal(ehPedidoDeLogin('não consegui entrar: a tela de login exige usuário e senha de teste'), true);
  assert.equal(ehPedidoDeLogin('Sign in required; no credentials available'), true);
  assert.equal(ehPedidoDeLogin('critério A1 contradiz a SPEC'), false);
  assert.equal(ehPedidoDeLogin('app fora do ar: EADDRINUSE'), false);
});

test('A16: comando conta-e2e grava só nomes e recusa valores', () => {
  const t = projetoHub({ iniciar: false });
  const ruim = t.hub('conta-e2e', '--usuario-env', 'ana@example.com', '--senha-env', 'E2E_SENHA');
  assert.equal(ruim.ok, false);
  const ok = t.hub('conta-e2e', '--usuario-env', 'E2E_USUARIO', '--senha-env', 'E2E_SENHA', '--url-login', '/login');
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.equal(ok.configurada, true);
  assert.equal(ok.pronta, false);
  assert.deepEqual(ok.faltando, ['E2E_USUARIO', 'E2E_SENHA']);
  assert.deepEqual(lerTeam(t.repo).e2e.conta, { usuario_env: 'E2E_USUARIO', senha_env: 'E2E_SENHA', url_login: '/login' });
  writeFileSync(join(t.repo, '.env'), 'E2E_USUARIO=ana\nE2E_SENHA=zz\n');
  assert.equal(t.hub('conta-e2e', '--status').pronta, true);
  assert.equal(t.hub('conta-e2e', '--remover').removida, true);
  assert.equal(lerTeam(t.repo).e2e.conta, undefined);
});

test('B3: conta-e2e --status é só leitura: com flag de escrita recusa e não muda nada', () => {
  const t = projetoHub({ iniciar: false });
  t.hub('conta-e2e', '--usuario-env', 'E2E_USUARIO', '--senha-env', 'E2E_SENHA');
  const arq = join(t.repo, '.agy-sdlc', 'team.json');
  const antes = readFileSync(arq, 'utf8');
  for (const extra of [['--seed', 'x'], ['--remover'], ['--usuario-env=E2E_U'], ['--senha-env', 'E2E_X']]) {
    const r = t.hub('conta-e2e', '--status', ...extra);
    assert.equal(r.ok, false, extra.join(' '));
    assert.equal(readFileSync(arq, 'utf8'), antes, extra.join(' '));
  }
  assert.equal(t.hub('conta-e2e', '--status').ok, true);
});

const AGORA = new Date(2026, 11, 8, 12, 0, 0).getTime();
const acoes = (repo) => passo(repo, AGORA, { freios: () => null, lerTrava: () => null });
const gravar = (repo, p) => { mkdirSync(join(repo, 'specs', 'a'), { recursive: true }); writeFileSync(join(repo, 'specs', 'a', 'pipeline.json'), JSON.stringify(p)); };
const resultadoLogin = { resultado: 'erro', pedido_conta: true, motivo: 'tester bloqueado: tela de login', inicio: 'x' };

test('A17: pedido de conta vira bloqueio sem freio; sem conta pede ao orquestrador uma vez; com a conta o laço retoma sem gastar o teto', async () => {
  const repo = repoNovo({ autonomia: 'escura', e2e: { conta: { usuario_env: 'E2E_LOGIN_U', senha_env: 'E2E_LOGIN_S' } } });
  const p = transicionar(repo, { slug: 'a', estado: 'rodando', estagio: 'e2e', estagios: ['build', 'e2e', 'aprovar'], tentativa_build: 1, historico: [], atualizado: new Date(AGORA - 60000).toISOString() }, lerTeam(repo), resultadoLogin);
  assert.equal(p.estado, 'bloqueado');
  assert.match(p.motivo, /^conta de teste:/);
  assert.equal(p.pedido_conta.n, 1);
  // sem as variáveis: pede ao orquestrador (uma vez por versão)
  const a = acoes(repo);
  assert.deepEqual([a[0].acao, a[0].motivo], ['acordar_orq', 'pedido_conta']);
  const acordou = [];
  await executar(repo, a, { acordar: async (t) => { acordou.push(t); return true; } });
  assert.match(acordou[0], /conta-e2e/);
  assert.match(acordou[0], /é do dono/);
  assert.doesNotMatch(acordou[0], /Configure com agy-hub/, 'o orquestrador não configura a conta: pede ao dono');
  assert.equal(acoes(repo)[0].acao, 'nada', 'o pedido é único');
  // com a conta pronta: retoma sozinho, sem contar em retomadas_auto
  process.env.E2E_LOGIN_U = 'ana'; process.env.E2E_LOGIN_S = 'zz';
  try {
    const b = acoes(repo);
    assert.deepEqual([b[0].acao, b[0].causa, b[0].semContar], ['retomar_auto', 'conta_e2e', true]);
    await executar(repo, b, {});
    const q = JSON.parse(readFileSync(join(repo, 'specs', 'a', 'pipeline.json'), 'utf8'));
    assert.equal(q.estado, 'rodando');
    assert.equal(q.retomadas_auto, undefined);
  } finally { delete process.env.E2E_LOGIN_U; delete process.env.E2E_LOGIN_S; }
});

function projetoE2e(cenario, porta, time = {}) {
  const flag = join(mkdtempSync(join(tmpdir(), 'agy-app-flag-')), 'fora').replaceAll(String.fromCharCode(92), '/');
  const t = projetoHub({
    adw: 'feature',
    cenario: { entrega: 'canal', app_flag: flag, ...cenario },
    time: { verify: { cmd: 'node -e "console.log(1)"', timeout_s: 60 }, run: { cmd: `node "${APP_FALSO}" {port} "${flag}"`, health: 'http://127.0.0.1:{port}/', port: porta, timeout_s: 20 }, infra: { max_retomadas: 3, esperas_min: [2, 5, 15], sentinela_s: 0.2 }, ...time },
  });
  t.hub('stage', 'todo'); // build
  t.hub('stage', 'todo'); // review
  return t;
}

test('A17: tester bloqueado por login no hub vira pedido (bloqueado, sem contar no freio)', { timeout: 180000 }, () => {
  const t = projetoE2e({ bloqueio_login_tester: true }, 18781);
  const r = t.hub('stage', 'todo');
  assert.equal(r.estagio, 'e2e');
  assert.equal(r.resultado, 'erro', JSON.stringify(r));
  assert.equal(r.estado, 'bloqueado');
  assert.equal(t.p().pedido_conta.n, 1);
  assert.ok(t.eventos().some((e) => e.tipo === 'estado' && e.estado === 'bloqueado' && e.pedido_conta === true));
});

test('A16: com e2e.conta pronta o tester recebe a conta; a senha não fica no prompt gravado', { timeout: 180000 }, () => {
  const t = projetoE2e({}, 18782, { e2e: { conta: { usuario_env: 'E2E_HUB_U', senha_env: 'E2E_HUB_S', url_login: '/login' } } });
  t.env.E2E_HUB_U = 'ana@example.com'; t.env.E2E_HUB_S = 'senha-muito-secreta-42';
  const r = t.hub('stage', 'todo');
  assert.equal(r.resultado, 'pass', JSON.stringify(r));
  const prompts = readFileSync(`${join(t.repo, 'fake-estado.json')}.prompts_tester`, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.match(prompts[0], /usuário: ana@example.com/);
  assert.match(prompts[0], /senha: senha-muito-secreta-42/);
  const gravados = readdirSync(t.run()).filter((d) => d.startsWith('e2e-')).map((d) => join(t.run(d, 'tester'), 'prompt.md')).filter(existsSync);
  assert.ok(gravados.length > 0);
  for (const f of gravados) assert.doesNotMatch(readFileSync(f, 'utf8'), /senha-muito-secreta-42/);
});

test('A16: a senha que o tester escreveu num arquivo do run é varrida no fim, mesmo sem Estúdio como app', { timeout: 180000 }, () => {
  const t = projetoE2e({ pw_com_texto: 'login com senha-muito-secreta-42 ok' }, 18784, { e2e: { conta: { usuario_env: 'E2E_HUB_U', senha_env: 'E2E_HUB_S' } } });
  t.env.E2E_HUB_U = 'ana@example.com'; t.env.E2E_HUB_S = 'senha-muito-secreta-42';
  const r = t.hub('stage', 'todo');
  assert.equal(r.resultado, 'pass', JSON.stringify(r));
  const textos = readdirSync(t.run()).filter((d) => d.startsWith('e2e-'))
    .flatMap((d) => readdirSync(t.run(d), { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => [e.name, readFileSync(join(e.parentPath, e.name), 'utf8')]));
  assert.deepEqual(textos.filter(([, x]) => x.includes('senha-muito-secreta-42')).map(([n]) => n), [], 'nenhum arquivo do run guarda a senha');
  assert.ok(textos.some(([, x]) => x.includes('login com *** ok')), 'o arquivo com a senha foi gravado e varrido');
});

test('A17: conta configurada sem as variáveis é pedido, não bloqueio do agente', { timeout: 180000 }, () => {
  const t = projetoE2e({}, 18783, { e2e: { conta: { usuario_env: 'E2E_NAO_EXISTE_U', senha_env: 'E2E_NAO_EXISTE_S' } } });
  const r = t.hub('stage', 'todo');
  assert.equal(r.resultado, 'erro', JSON.stringify(r));
  assert.equal(t.p().estado, 'bloqueado');
  assert.match(t.p().motivo, /faltam as variáveis E2E_NAO_EXISTE_U, E2E_NAO_EXISTE_S/);
  assert.ok(t.p().pedido_conta);
});

test('B2: só variáveis E2E_ ou TEST_; env_arquivo só dentro do repo', () => {
  const base = { usuario_env: 'E2E_USUARIO', senha_env: 'E2E_SENHA' };
  assert.equal(validarConta({ usuario_env: 'TEST_USER', senha_env: 'TEST_PASS' }).ok, true);
  for (const nome of ['AWS_SECRET_ACCESS_KEY', 'GITHUB_TOKEN', 'PATH', 'E2EX', 'e2e_user']) {
    assert.equal(validarConta({ ...base, senha_env: nome }).ok, false, nome);
  }
  assert.equal(validarConta({ ...base, env_arquivo: '.env.e2e' }).ok, true);
  assert.equal(validarConta({ ...base, env_arquivo: 'config/e2e.env' }).ok, true);
  for (const a of ['../.env', '/etc/passwd', 'C:/Users/x/.env', 'a/../../b', '..', '.', '']) {
    assert.equal(validarConta({ ...base, env_arquivo: a }).ok, false, `env_arquivo ${a}`);
  }
  // nome fora do prefixo não chega a resolver: o valor do ambiente não vai para o prompt
  const r = resolverConta('/x', { e2e: { conta: { usuario_env: 'E2E_U', senha_env: 'AWS_SECRET_ACCESS_KEY' } } }, { E2E_U: 'a', AWS_SECRET_ACCESS_KEY: 'segredo' });
  assert.equal(r.ok, false);
  assert.equal(secaoConta(r).includes('segredo'), false);
});
