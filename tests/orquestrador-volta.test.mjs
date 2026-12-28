// O orquestrador que estava aberto volta sozinho quando o Estúdio reinicia (atualização, PC reiniciado); o que o dono fechou, não.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { orqEstavaAberto } from '../plugin/estudio/orq-comando.mjs';
import { iniciarEstudio } from '../plugin/estudio/server.mjs';

const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
const ate = async (cond, oque, ms = 15000) => { const fim = Date.now() + ms; while (!cond()) { if (Date.now() > fim) throw new Error(`não aconteceu: ${oque}`); await espera(100); } };

test('Estúdio reiniciado: reabre na mesma conversa sem mandar mensagem; fechado pelo dono ou com parada geral, fica fechado', { timeout: 90000 }, async () => {
  const base = mkdtempSync(join(tmpdir(), 'orq-volta-')); const repo = join(base, 'repo'); mkdirSync(join(repo, '.agy-sdlc'), { recursive: true });
  const reg = join(repo, '.agy-sdlc', 'orquestrador.json'); const lerReg = () => JSON.parse(readFileSync(reg, 'utf8'));
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ orquestrador: { motor: 'claude' } }));
  const diario = join(base, 'diario.txt'); writeFileSync(diario, '');
  const falso = join(base, 'claude.mjs');
  writeFileSync(falso, `import { appendFileSync } from 'node:fs'; const D = ${JSON.stringify(diario)}; appendFileSync(D, 'ABRIU ' + JSON.stringify(process.argv.slice(2)) + '\\n'); process.stdout.write('❯ '); process.stdin.setRawMode?.(true); process.stdin.on('data', (d) => appendFileSync(D, 'RECEBEU ' + JSON.stringify(String(d)) + '\\n')); setInterval(() => {}, 1000);`);
  const antes = { ...process.env }; Object.assign(process.env, { AGY_SDLC_CLAUDE_BIN: `${process.execPath}|${falso}`, AGY_SDLC_REABRIR_ORQ_MS: '200' });
  const aberturas = () => readFileSync(diario, 'utf8').split('\n').filter((l) => l.startsWith('ABRIU'));
  const subir = () => iniciarEstudio(repo, 0); const descer = async (e) => { const p = e.orq.proc; e.fechar(); e.srv.closeAllConnections?.(); try { p?.kill?.(); } catch { /* já saiu */ } await espera(400); };
  let e;
  try {
    // O registro dentro do projeto pode vir num repositório baixado: sozinho, não abre nada.
    writeFileSync(reg, JSON.stringify({ aberto: true, harness: 'claude' }));
    e = await subir(); await espera(900); assert.equal(aberturas().length, 0, 'nunca aberto nesta máquina: não abre sozinho');
    e.orq.iniciar(); await ate(() => aberturas().length === 1, 'primeira abertura'); const id = lerReg().sessionId;
    const conversas = join(homedir(), '.claude', 'projects', 'app'); mkdirSync(conversas, { recursive: true }); writeFileSync(join(conversas, `${id}.jsonl`), '{}\n'); // o Claude grava a conversa em disco
    await descer(e);
    e = await subir(); await ate(() => aberturas().length === 2, 'volta depois do reinício'); assert.equal(lerReg().sessionId, id, 'mesma conversa'); assert.ok(aberturas()[1].includes(id)); await espera(1200);
    assert.ok(!readFileSync(diario, 'utf8').includes('RECEBEU'), 'volta quieto: nenhuma mensagem');
    writeFileSync(join(repo, '.agy-sdlc', 'parada.json'), JSON.stringify({ desde: new Date().toISOString(), modo: 'imediata' })); const comParada = e;
    await descer(comParada); const n = aberturas().length; e = await subir(); await espera(1200); assert.equal(aberturas().length, n, 'parada geral: não reabre'); await descer(e);
    rmSync(join(repo, '.agy-sdlc', 'parada.json')); e = await subir(); await ate(() => aberturas().length === n + 1, 'parada desfeita: volta');
    const r = await fetch(`http://127.0.0.1:${e.porta}/api/orq/parar`, { method: 'POST', headers: { 'x-estudio-token': e.token, 'content-type': 'application/json' }, body: '{}' }); assert.equal(r.status, 200); await espera(600); assert.equal(orqEstavaAberto(repo), false, 'parar apaga a marca'); await descer(e);
    e = await subir(); await espera(1200); assert.equal(aberturas().length, n + 1, 'o dono fechou: fica fechado');
    e.orq.iniciar(); await ate(() => aberturas().length === n + 2, 'o dono abre de novo'); await descer(e);
    // Um pull trouxe hook novo do projeto: não roda sem o dono iniciar.
    mkdirSync(join(repo, '.claude'), { recursive: true }); writeFileSync(join(repo, '.claude', 'settings.json'), '{"hooks":{}}');
    e = await subir(); await espera(1200); assert.equal(aberturas().length, n + 2, 'config do projeto mudou: espera o dono'); await descer(e); rmSync(join(repo, '.claude'), { recursive: true });
    const rastro = join(base, 'rastro'); writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify({ estudio: { orquestrador_cmd: `touch '${rastro}'` } }));
    e = await subir(); await espera(1500); assert.equal(existsSync(rastro), false, 'comando que chegou no team.json não roda sozinho'); assert.equal(aberturas().length, n + 2);
  } finally { if (e) await descer(e); for (const k of Object.keys(process.env)) if (!(k in antes)) delete process.env[k]; Object.assign(process.env, antes); }
});
