// Achados do uso real com o Codex no comando (28 e 29/12/2026): cada teste repete o que apareceu lá.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { TOLERANCIA_BATIDA_MS, espacoDePids, lerTrava } from '../plugin/hub/lib/ausente.mjs';
import { criar, listar } from '../plugin/hub/lib/despertador.mjs';
import { doctor } from '../plugin/hub/lib/doctor.mjs';
import { gravarResultadoDoPlano, resultadoDoPlano } from '../plugin/hub/lib/plano-papeis.mjs';
import { criarFimEstagio, textoFimDoPlano } from '../plugin/estudio/fim-estagio.mjs';

const LINUX = { skip: process.platform !== 'linux' && 'o espaço de processos é do Linux' };
const temp = (p) => mkdtempSync(join(tmpdir(), `agy-achado-${p}-`));

// ---------------------------------------------------------------- estágio "parado" visto de dentro da sandbox do Codex
test('trava de outro espaço de processos vale pela batida, não pelo pid', LINUX, () => {
  const arq = join(temp('trava'), '.lock'); const agora = Date.now();
  const t = (extra) => { writeFileSync(arq, JSON.stringify({ pid: process.pid, inicio: agora, batida: agora, ns: espacoDePids(), ...extra })); return lerTrava(arq); };
  assert.equal(espacoDePids(), readlinkSync('/proc/self/ns/pid'));
  assert.equal(t({}).vivo, true); assert.equal(t({}).outroEspaco, false);
  const morto = spawnSync(process.execPath, ['-e', ''], { windowsHide: true }).pid;
  assert.equal(t({ pid: morto }).vivo, false, 'mesmo espaço: o pid decide');
  assert.equal(t({ pid: morto, ns: 'pid:[1]' }).vivo, true, 'a sandbox não vê o pid, mas a batida é recente');
  assert.equal(t({ pid: morto, ns: 'pid:[1]' }).outroEspaco, true);
  assert.equal(t({ ns: 'pid:[1]', batida: agora - TOLERANCIA_BATIDA_MS - 1000 }).vivo, false, 'parou de bater: o pid igual daqui é outro processo');
  assert.equal(t({ pid: morto, ns: 'pid:[1]', batida: undefined }).vivo, false, 'sem batida não há prova de vida');
  assert.equal(t({ pid: morto, ns: undefined }).vivo, false, 'trava de versão anterior: como antes');
});

test('HUB status dentro de outro espaço de processos vê o estágio que roda fora', { skip: LINUX.skip || (spawnSync('unshare', ['-Urpf', '--mount-proc', 'true'], { windowsHide: true }).status !== 0 && 'sem unshare nesta máquina') }, () => {
  const dir = temp('ns'); const dono = spawn('sleep', ['60'], { stdio: 'ignore', windowsHide: true });
  try {
    const arq = join(dir, '.lock'); writeFileSync(arq, JSON.stringify({ pid: dono.pid, inicio: Date.now(), batida: Date.now(), ns: espacoDePids() }));
    const lib = new URL('../plugin/hub/lib/ausente.mjs', import.meta.url).href;
    const r = spawnSync('unshare', ['-Urpf', '--mount-proc', process.execPath, '--input-type=module', '-e', `import { lerTrava } from ${JSON.stringify(lib)}; let pid = 'visto'; try { process.kill(${dono.pid}, 0); } catch (e) { pid = e.code; } console.log(JSON.stringify({ pid, vivo: lerTrava(${JSON.stringify(arq)}).vivo }));`], { encoding: 'utf8', windowsHide: true });
    assert.deepEqual(JSON.parse(r.stdout), { pid: 'ESRCH', vivo: true }, r.stderr);
  } finally { dono.kill(); }
});

// ---------------------------------------------------------------- "nenhuma execução" depois do aviso de conclusão
test('resultado do plano: o que rodou pelo terminal aparece no canal; o mais novo vale', () => {
  const repo = temp('plano');
  assert.equal(resultadoDoPlano(repo, 'x'), null);
  gravarResultadoDoPlano(repo, 'x', 'conferir', { ok: true, slug: 'x', pulado: true, conflitos: [] });
  assert.deepEqual(resultadoDoPlano(repo, 'x').resultado, { ok: true, slug: 'x', pulado: true, conflitos: [] });
  assert.equal(resultadoDoPlano(repo, 'outro'), null);
  assert.equal(resultadoDoPlano(repo, 'x', new Date(Date.now() + 60000).toISOString()), null, 'começou outra depois: o resultado velho não responde por ela');
});

// ---------------------------------------------------------------- aprovação do arquiteto que não houve
test('conferência pulada não é aprovação do arquiteto', () => {
  const t = textoFimDoPlano({ tipo: 'plano_conferido', slug: 'x', ok: true, pulado: true, conflitos: 0 });
  assert.doesNotMatch(t, /arquiteto aprovou/); assert.match(t, /conferência do plano de x foi pulada: o projeto não tem docs\/arquitetura\/arquitetura\.json/);
  assert.match(textoFimDoPlano({ tipo: 'plano_conferido', slug: 'x', ok: false, pulado: true, conflitos: 2 }), /pulada.*2 conflito\(s\)/);
  assert.match(textoFimDoPlano({ tipo: 'plano_conferido', slug: 'x', ok: true, veredito: 'aprovado' }), /O arquiteto aprovou o plano de x\./);
});

// ---------------------------------------------------------------- despertador que chega depois de resolvido
function comEstagioVivo(slugs, emPlano = []) {
  const repo = temp('desp'); mkdirSync(join(repo, '.agy-sdlc', 'mcp'), { recursive: true });
  for (const s of [...slugs, ...emPlano, 'parada']) mkdirSync(join(repo, 'specs', s), { recursive: true });
  for (const s of slugs) writeFileSync(join(repo, 'specs', s, '.lock'), JSON.stringify({ pid: process.pid, inicio: Date.now(), batida: Date.now(), ns: espacoDePids() }));
  for (const s of emPlano) writeFileSync(join(repo, '.agy-sdlc', 'mcp', `plano-${s}.json`), JSON.stringify({ pid: process.pid, acao: 'conferir', inicio: new Date().toISOString() }));
  return repo;
}
const fim = (repo, eventos, extra = {}) => {
  const enviados = []; let fila = eventos;
  const ctl = criarFimEstagio({ repo, harness: 'codex', team: { laco: 'orquestrador' }, lerEventos: () => { const x = fila; fila = []; return x; }, acordar: async (t) => { enviados.push(t); }, demanda: (slug) => ({ slug, estado: 'rodando', estagio: 'build', historico: [] }), ...extra });
  return { ctl, enviados };
};
const depois = () => new Date(Date.now() + 1000).toISOString();

test('despertador marcado para esperar um estágio sai quando o aviso do fim chega, seja qual for o texto', async () => {
  const repo = comEstagioVivo(['mapa', 'mapa-2']);
  const nota = 'Ver stage mapa via HUB status, seguir run no Estúdio. O dono confirmou ritmo do km.';
  criar(repo, { em: '+30m', nota }); criar(repo, { em: '+30m', nota: 'conferir mapa-2 e seguir o laço' }); criar(repo, { em: '+30m', nota: 'conferir o build do Gradle' }); criar(repo, { em: '+30m', nota: 'retomar parada amanhã' });
  const { ctl, enviados } = fim(repo, [{ t: depois(), slug: 'mapa', tipo: 'estagio', estagio: 'aceite', resultado: 'pass' }]);
  await ctl.tocar();
  assert.deepEqual(listar(repo).map((d) => d.nota).sort(), ['conferir mapa-2 e seguir o laço', 'conferir o build do Gradle', 'retomar parada amanhã']);
  assert.match(enviados[0], /O dono confirmou ritmo do km/, 'o que ele anotou não se perde: vai no aviso');
  const outro = comEstagioVivo(['mapa']); criar(outro, { em: '+30m', nota: 'ver stage mapa' });
  const f = fim(outro, [{ t: depois(), slug: 'mapa', tipo: 'estagio', estagio: 'aceite', resultado: 'pass' }]); await f.ctl.tocar();
  assert.equal(listar(outro).length, 0); assert.doesNotMatch(f.enviados[0], /Despertador retirado/, 'nota que só diz isso não vai no aviso');
});

test('despertador do estágio novo fica; o do estágio que o orquestrador já passou sai sem aviso', async () => {
  const repo = comEstagioVivo(['mapa']);
  const velho = criar(repo, { em: '+30m', nota: 'conferir aceite mapa' });
  const t = depois();
  const novo = criar(repo, { em: '+40m', nota: 'conferir build mapa' }, new Date(Date.now() + 5000));
  let vivo = false;
  const { ctl, enviados } = fim(repo, [{ t, slug: 'mapa', tipo: 'estagio', estagio: 'aceite', resultado: 'pass' }], { estagioVivo: () => vivo, recusa: () => (vivo ? null : 'ocupado') });
  await ctl.tocar(); // ocupado: fica na fila
  vivo = true; await ctl.tocar(); // enquanto isso ele iniciou o estágio seguinte
  assert.equal(enviados.length, 0);
  assert.deepEqual(listar(repo).map((d) => d.id), [novo.id]); assert.ok(velho.id);
});

test('fim do plano tira só o despertador do plano', async () => {
  const repo = comEstagioVivo(['mapa'], ['nova']);
  criar(repo, { em: '+10m', nota: 'ler resultado da conferência de nova e avançar' }); criar(repo, { em: '+30m', nota: 'ver o build de mapa' });
  const { ctl } = fim(repo, [{ t: depois(), slug: 'nova', tipo: 'plano_conferido', ok: true }]);
  await ctl.tocar();
  assert.deepEqual(listar(repo).map((d) => d.nota), ['ver o build de mapa']);
});

// ---------------------------------------------------------------- OpenCode "ausente" quando só não grava o log
test('doctor: OpenCode que não responde não é OpenCode ausente', LINUX, () => {
  const bin = temp('oc'); const repo = temp('ocrepo'); mkdirSync(join(repo, '.agy-sdlc')); writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ motores: { dev: 'opencode' } }));
  const antes = { PATH: process.env.PATH, BIN: process.env.AGY_SDLC_OPENCODE_BIN };
  const com = (script) => {
    writeFileSync(join(bin, 'opencode'), `#!/bin/sh\n${script}\n`); chmodSync(join(bin, 'opencode'), 0o755);
    process.env.PATH = `${bin}${delimiter}${antes.PATH}`; delete process.env.AGY_SDLC_OPENCODE_BIN;
    try { return doctor({ repo }).itens.filter((i) => /OpenCode/.test(i.nome)); } finally { process.env.PATH = antes.PATH; if (antes.BIN) process.env.AGY_SDLC_OPENCODE_BIN = antes.BIN; }
  };
  // Como na sandbox do Codex: a pasta de dados do usuário não aceita gravação, outra aceita.
  const preso = com('[ "$1" = models ] && exit 9\n[ -n "$XDG_DATA_HOME" ] && { echo "opencode v2.6.7"; exit 0; }\necho "PlatformError: Unknown: FileSystem.open (opencode.log)" >&2; exit 1');
  assert.equal(preso[0].ok, true); assert.match(preso[0].detalhe, /v2\.6\.7.*não grava na pasta de dados/); assert.equal(preso[0].acao, null);
  assert.equal(preso[1].ok, false); assert.equal(preso[1].obrigatorio, false, 'não conferido não barra'); assert.match(preso[1].detalhe, /não conferido/);
  const quebrado = com('echo "erro qualquer" >&2; exit 3');
  assert.equal(quebrado[0].ok, false); assert.match(quebrado[0].detalhe, /instalado, mas .*código 3.*erro qualquer/); assert.doesNotMatch(quebrado[0].acao, /npm install/);
  process.env.AGY_SDLC_OPENCODE_BIN = join(bin, 'nao-existe');
  try { const falta = doctor({ repo }).itens.find((i) => i.nome.startsWith('OpenCode')); assert.equal(falta.detalhe, 'não encontrado'); assert.match(falta.acao, /npm install/); } finally { if (antes.BIN) process.env.AGY_SDLC_OPENCODE_BIN = antes.BIN; else delete process.env.AGY_SDLC_OPENCODE_BIN; }
});
