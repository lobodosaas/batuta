// Reserva do orquestrador: team.json → orquestrador.reserva lida pelo hub, doctor e painel Time,
// e gravada pelo painel sem apagar a reserva existente.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { orquestradorDoTeam } from '../plugin/hub/lib/capacidades.mjs';
import { decidirCotaOrquestrador } from '../plugin/hub/lib/cota-orquestrador.mjs';
import { avisosDeOrquestrador } from '../plugin/hub/lib/doctor.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const PUB = join(AQUI, '..', 'plugin', 'estudio', 'public');
const AGORA = Date.parse('2026-12-16T12:00:00.000Z');
const repoCom = (team = {}) => {
  const repo = mkdtempSync(join(tmpdir(), 'agy-reserva-orq-'));
  mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify(team));
  return repo;
};
const ler = (repo) => JSON.parse(readFileSync(join(repo, '.agy-sdlc', 'team.json'), 'utf8'));
const raw = (repo) => readFileSync(join(repo, '.agy-sdlc', 'team.json'), 'utf8');

test('REQ-1: orquestradorDoTeam lê motor (harness é nome antigo) e normaliza motor e reserva', () => {
  assert.deepEqual(orquestradorDoTeam({ orquestrador: { motor: 'codex' } }), { harness: 'codex', modelo: null, esforco: null, reserva: null, explicito: true });
  assert.deepEqual(orquestradorDoTeam({ orquestrador: { harness: 'codex' } }).harness, 'codex');
  const ambos = orquestradorDoTeam({ orquestrador: { motor: 'codex', harness: 'agy', modelo: 'gpt-6-luna', esforco: 'high', reserva: { motor: 'claude', harness: 'agy', modelo: 'sonnet' } } });
  assert.deepEqual(ambos, { harness: 'codex', modelo: 'gpt-6-luna', esforco: 'high', reserva: { harness: 'claude', modelo: 'sonnet' }, explicito: true });
  assert.deepEqual(orquestradorDoTeam({ orquestrador: { motor: 'claude', reserva: { motor: 'agy' } } }).reserva, { harness: 'agy', modelo: null });
  assert.deepEqual(orquestradorDoTeam({ orquestrador: { motor: 'claude', reserva: { harness: 'codex', modelo: 'gpt-6-luna' } } }).reserva, { harness: 'codex', modelo: 'gpt-6-luna' });
  assert.deepEqual(orquestradorDoTeam({ orquestrador: { motor: 'claude', reserva: 'agy' } }).reserva, { harness: 'agy', modelo: null });
});

test('REQ-1: o team.json gravado por salvarTime é lido por orquestradorDoTeam (motor, não harness)', async () => {
  const { salvarTime } = await import('../plugin/estudio/server.mjs');
  const repo = repoCom({});
  salvarTime(repo, { orquestrador: { motor: 'codex', modelo: 'gpt-6-luna', esforco: 'high', reserva: { motor: 'agy', modelo: 'gemini-4-neon' } } });
  const t = ler(repo);
  assert.deepEqual(t.orquestrador, { motor: 'codex', modelo: 'gpt-6-luna', esforco: 'high', reserva: { motor: 'agy', modelo: 'gemini-4-neon' } });
  const o = orquestradorDoTeam(t);
  assert.deepEqual([o.harness, o.modelo, o.esforco, o.explicito], ['codex', 'gpt-6-luna', 'high', true]);
  assert.deepEqual(o.reserva, { harness: 'agy', modelo: 'gemini-4-neon' });
});

test('REQ-2: decidirCotaOrquestrador aceita Antigravity como reserva, inclusive vinda do team.json salvo pelo painel', async () => {
  const { salvarTime } = await import('../plugin/estudio/server.mjs');
  const repo = repoCom({});
  salvarTime(repo, { orquestrador: { motor: 'claude', reserva: { motor: 'agy', modelo: 'gemini-4-neon' } } });
  const d = decidirCotaOrquestrador({ team: ler(repo), resetMs: 3600000, agora: AGORA });
  assert.equal(d.acao, 'reserva');
  assert.deepEqual(d.reserva, { harness: 'agy', modelo: 'gemini-4-neon' });
  assert.match(d.alerta.texto, /Antigravity/);
  // desconhecido não serve; igual ao principal também não.
  for (const reserva of [{ motor: 'xpto' }, { motor: 'claude' }]) {
    const espera = decidirCotaOrquestrador({ team: { orquestrador: { motor: 'claude', reserva } }, resetMs: 600000, agora: AGORA });
    assert.equal(espera.acao, 'esperar', JSON.stringify(reserva));
  }
});

test('REQ-3: doctor: reserva agy sem item, agy principal informativo sem ação, ações apontam motor e listam os três', () => {
  assert.deepEqual(avisosDeOrquestrador({ orquestrador: { motor: 'codex' } }), []);
  assert.deepEqual(avisosDeOrquestrador({ orquestrador: { motor: 'claude', reserva: { motor: 'agy' } } }), []);
  const agy = avisosDeOrquestrador({ orquestrador: { motor: 'agy' } });
  assert.equal(agy.length, 1);
  assert.equal(agy[0].ok, false);
  assert.equal(agy[0].obrigatorio, false);
  assert.equal(agy[0].acao, null);
  assert.match(agy[0].detalhe, /MCP sem shell/);
  const op = avisosDeOrquestrador({ orquestrador: { motor: 'xpto' } });
  assert.equal(op.length, 1);
  assert.equal(op[0].obrigatorio, true);
  assert.match(op[0].acao, /orquestrador\.motor/);
  for (const h of ['claude', 'codex', 'agy', 'opencode']) assert.match(op[0].acao, new RegExp(h, 'i'));
  const rs = avisosDeOrquestrador({ orquestrador: { motor: 'claude', reserva: { motor: 'xpto' } } });
  assert.equal(rs.length, 1);
  assert.equal(rs[0].obrigatorio, false);
  assert.match(rs[0].acao, /orquestrador\.reserva\.motor/);
  for (const h of ['claude', 'codex', 'agy']) assert.match(rs[0].acao, new RegExp(h, 'i'));
  const ig = avisosDeOrquestrador({ orquestrador: { motor: 'claude', reserva: { motor: 'claude' } } });
  assert.equal(ig.length, 1);
  assert.match(ig[0].acao, /orquestrador\.reserva\.motor/);
  for (const h of ['claude', 'codex', 'agy']) assert.match(ig[0].acao, new RegExp(h, 'i'));
});

test('REQ-4: configTime expõe orquestrador.reserva como { motor, modelo } ou null', async () => {
  const { configTime } = await import('../plugin/estudio/server.mjs');
  assert.equal(configTime(repoCom({})).orquestrador.reserva, null);
  assert.deepEqual(configTime(repoCom({ orquestrador: { motor: 'codex', reserva: { motor: 'agy', modelo: 'gemini-4-neon' } } })).orquestrador.reserva, { motor: 'agy', modelo: 'gemini-4-neon' });
  assert.deepEqual(configTime(repoCom({ orquestrador: { motor: 'codex', reserva: { harness: 'claude', modelo: 'sonnet' } } })).orquestrador.reserva, { motor: 'claude', modelo: 'sonnet' });
  assert.deepEqual(configTime(repoCom({ orquestrador: { motor: 'codex', reserva: 'claude' } })).orquestrador.reserva, { motor: 'claude', modelo: null });
  assert.deepEqual(configTime(repoCom({ orquestrador: { motor: 'codex', reserva: { motor: 'agy', harness: 'claude', modelo: 'gemini-4-neon' } } })).orquestrador.reserva, { motor: 'agy', modelo: 'gemini-4-neon' });
});

test('REQ-5: salvarTime preserva a reserva sem a chave, remove com null e remove se ficar igual ao principal', async () => {
  const { salvarTime } = await import('../plugin/estudio/server.mjs');
  const repo = repoCom({});
  salvarTime(repo, { orquestrador: { motor: 'codex', modelo: 'gpt-6-luna', esforco: 'high', reserva: { motor: 'claude', modelo: 'sonnet' } } });
  assert.deepEqual(ler(repo).orquestrador.reserva, { motor: 'claude', modelo: 'sonnet' });
  // Sem a chave reserva: mantém a gravada.
  salvarTime(repo, { orquestrador: { motor: 'codex', modelo: 'gpt-6-sol', esforco: 'medium' } });
  assert.deepEqual(ler(repo).orquestrador, { motor: 'codex', modelo: 'gpt-6-sol', esforco: 'medium', reserva: { motor: 'claude', modelo: 'sonnet' } });
  // Principal passa a ser o mesmo harness da reserva: remove.
  salvarTime(repo, { orquestrador: { motor: 'claude' } });
  assert.deepEqual(ler(repo).orquestrador, { motor: 'claude' });
  assert.equal('reserva' in ler(repo).orquestrador, false);
  // Nova reserva sem modelo: grava sem a chave modelo.
  salvarTime(repo, { orquestrador: { motor: 'codex', reserva: { motor: 'claude' } } });
  assert.deepEqual(ler(repo).orquestrador.reserva, { motor: 'claude' });
  assert.equal('modelo' in ler(repo).orquestrador.reserva, false);
  // reserva: null remove.
  salvarTime(repo, { orquestrador: { motor: 'codex', reserva: null } });
  assert.equal('reserva' in ler(repo).orquestrador, false);
});

test('REQ-5: salvarTime valida a reserva e não grava nada quando recusa', async () => {
  const { salvarTime } = await import('../plugin/estudio/server.mjs');
  const repo = repoCom({ orquestrador: { motor: 'codex', reserva: { motor: 'claude', modelo: 'sonnet' } } });
  const antes = raw(repo);
  for (const [b, re] of [
    [{ motor: 'codex', reserva: { motor: 'xpto' } }, /motor reserva do orquestrador inválido/],
    [{ motor: 'codex', reserva: { motor: 'claude', modelo: 'modelo com espaco' } }, /modelo da reserva do orquestrador inválido/],
  ]) {
    assert.throws(() => salvarTime(repo, { orquestrador: b }), re);
    assert.equal(raw(repo), antes);
  }
  assert.throws(() => salvarTime(repo, { orquestrador: { motor: 'codex', reserva: { motor: 'codex' } } }), /a reserva do orquestrador precisa ser outro harness/);
  assert.equal(raw(repo), antes);
  // Reserva legada com harness: ao salvar sem a chave, é mantida no formato oficial motor.
  const legado = repoCom({ orquestrador: { motor: 'codex', reserva: { harness: 'claude', modelo: 'sonnet' } } });
  salvarTime(legado, { orquestrador: { motor: 'codex' } });
  assert.deepEqual(ler(legado).orquestrador.reserva, { motor: 'claude', modelo: 'sonnet' });
  assert.deepEqual(orquestradorDoTeam(ler(legado)).reserva, { harness: 'claude', modelo: 'sonnet' });
});

test('REQ-6: painel Time tem seletores da reserva do orquestrador, listas do servidor e envio de corpo.orquestrador.reserva', () => {
  const html = readFileSync(join(PUB, 'index.html'), 'utf8');
  const js = readFileSync(join(PUB, 'estudio.js'), 'utf8');
  for (const id of ['time-reserva-orq-motor', 'time-reserva-orq-modelo']) {
    const m = new RegExp(`<select id="${id}"[^>]*>([\\s\\S]*?)</select>`).exec(html);
    assert.ok(m, id);
    assert.ok(!/value="(agy|opencode|claude|codex)"/.test(m[1]), `${id} sem harness fixo no HTML`);
  }
  assert.match(js, /\$\('#time-reserva-orq-motor'\)/);
  assert.match(js, /\$\('#time-reserva-orq-modelo'\)/);
  assert.match(js, /cfg\??\.orquestrador\??\.suportados/);
  assert.match(js, /cfg\??\.disponiveis/);
  assert.match(js, /corpo\.orquestrador\.reserva/);
  assert.match(js, /filter\(\(m\) => m !== principal\)/);
  assert.match(js, /preencherReservaOrq\(/);
});

test('REQ-6: textos da reserva do orquestrador nos três idiomas, com acentos e a ajuda completa', () => {
  const win = { dispatchEvent() {} };
  vm.runInNewContext(readFileSync(join(PUB, 'i18n.js'), 'utf8'), { window: win, document: { documentElement: {}, querySelectorAll: () => [] }, localStorage: { getItem: () => null, setItem() {} }, CustomEvent: class {} });
  const chaves = ['time.reservaOrq', 'time.ajudaReservaOrq', 'time.reservaOrqMotor', 'time.reservaOrqMotorNenhum', 'time.reservaOrqModelo', 'time.modeloDoHarnessReserva', 'time.ajudaReservaOrqMotor'];
  for (const i of ['pt', 'en', 'es']) {
    win.I18N.mudar(i);
    for (const k of chaves) { const v = win.I18N.t(k); assert.ok(v && v !== k && v.length > 3, `${i}: ${k}`); }
  }
  win.I18N.mudar('pt');
  assert.match(win.I18N.t('time.reservaOrq'), /Perfil de reserva do Claude/i);
  assert.match(win.I18N.t('time.ajudaReservaOrq'), /mesma conversa/i);
  assert.match(win.I18N.t('time.ajudaReservaOrqMotor'), /perfil reserva do Claude/i);
  assert.match(win.I18N.t('time.ajudaReservaOrqMotor'), /mesma conversa/i);
  assert.match(win.I18N.t('time.ajudaReservaOrqMotor'), /conversa nova/i);
  assert.match(win.I18N.t('time.ajudaReservaOrqMotor'), /resumo do estado/i);
  assert.match(win.I18N.t('time.ajudaReservaOrqMotor'), /entre um estágio e outro/i);
  assert.match(win.I18N.t('time.ajudaReservaOrqMotor'), /[áéíóúâêôãõç]/i);
  assert.equal(win.I18N.t('time.modeloDoHarnessReserva'), 'Padrão do harness');
  assert.equal(win.I18N.t('time.reservaOrqMotorNenhum'), 'Nenhum');
  win.I18N.mudar('es');
  assert.match(win.I18N.t('time.ajudaReservaOrqMotor'), /[áéíóúñ]/i);
  assert.match(win.I18N.t('time.ajudaReservaOrqMotor'), /misma conversación/i);
});

test('REQ-7: os seletores da reserva têm rótulo visível e ajuda ligada por aria-describedby', () => {
  const html = readFileSync(join(PUB, 'index.html'), 'utf8');
  for (const id of ['time-reserva-orq-motor', 'time-reserva-orq-modelo']) {
    const m = new RegExp(`<label[^>]*>((?:(?!</label>)[\\s\\S])*?)<select id="${id}"[^>]*aria-describedby="([^"]+)"((?:(?!</label>)[\\s\\S])*?)</label>`).exec(html);
    assert.ok(m, id);
    assert.match(m[1], /<span data-i18n="[^"]+">[^<]+<\/span>/, `${id}: rótulo visível`);
    assert.ok(!/class="[^"]*sr[^"]*"/.test(m[0]), `${id}: rótulo não é só para leitor de tela`);
    const ajuda = new RegExp(`<p[^>]*id="${m[2]}"[^>]*data-i18n="([^"]+)"`).exec(html);
    assert.ok(ajuda, `${id}: ajuda com id ${m[2]}`);
  }
});

test('REQ-8: CONTRATO documenta motor e reserva oficiais, harness como nome antigo e os três harnesses aceitos', () => {
  const c = readFileSync(join(AQUI, '..', 'plugin', 'CONTRATO.md'), 'utf8');
  const linha = c.split(/\r?\n/).find((l) => l.startsWith('`orquestrador` (opcional')) || '';
  assert.match(linha, /"motor": "claude\|codex\|agy"|"motor": "codex"/);
  assert.match(linha, /"reserva":\s*\{ "motor": "claude"/);
  assert.match(linha, /harness[^.]*(nome antigo|legado)/i);
  assert.match(linha, /precisa ser outro harness/i);
  assert.match(linha, /Claude, Codex ou Antigravity \(agy\)/);
  assert.doesNotMatch(linha, /servir de orquestrador pela ponte \(Claude ou Codex\)/);
});
