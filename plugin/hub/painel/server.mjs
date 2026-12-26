// Painel ao vivo do agy-sdlc: lê os arquivos do projeto (nunca escreve) e empurra o estado por SSE.
// O estado só sai com o token do link (?t=) e com Host de loopback; a página trata todo valor como texto.
import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lerJson, lerJsonl, pipelineDoHub } from '../lib/util.mjs';

const HTML = join(dirname(fileURLToPath(import.meta.url)), 'index.html');

// Contadores vêm de arquivos que o agente e o repositório escrevem: viram número aqui, nunca texto livre.
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

const ehPasta = (c) => { try { return statSync(c).isDirectory(); } catch { return false; } };
const subdirs = (d) => (existsSync(d) ? readdirSync(d).filter((f) => ehPasta(join(d, f))) : []);

export function instantaneo(repo) {
  const specs = join(repo, 'specs');
  const demandas = [];
  for (const slug of subdirs(specs)) {
    const pArq = join(specs, slug, 'pipeline.json');
    if (!existsSync(pArq)) continue;
    let p;
    try { p = lerJson(pArq); } catch { continue; }
    if (!pipelineDoHub(p)) continue; // pipeline.json de outra ferramenta
    const runsDir = join(specs, slug, 'runs');
    const runs = subdirs(runsDir).sort((a, b) => statSync(join(runsDir, b)).mtimeMs - statSync(join(runsDir, a)).mtimeMs);
    const agentes = [];
    for (const run of runs.slice(0, 3)) {
      for (const ag of subdirs(join(runsDir, run))) {
        const base = join(runsDir, run, ag);
        const ev = lerJsonl(join(base, 'eventos.jsonl'));
        let sessao = {};
        try { sessao = lerJson(join(base, 'sessao.json'), {}); } catch { sessao = {}; }
        let resultado = null;
        try { resultado = lerJson(join(base, 'resultado.json'), null); } catch { resultado = null; }
        const fim = ev.find((e) => e.tipo === 'fim' || e.tipo === 'erro');
        agentes.push({
          run, agente: ag, papel: sessao.papel || ag.replace(/-\d+$/, ''),
          ativo: !fim && !sessao.fim,
          inicio: sessao.inicio || ev[0]?.t, fim: sessao.fim || fim?.t || null,
          passos: ev.filter((e) => e.tipo === 'passo').length,
          permissoes: { permitir: ev.filter((e) => e.tipo === 'permissao' && e.decisao === 'permitir').length, negar: ev.filter((e) => e.tipo === 'permissao' && e.decisao === 'negar').length },
          ultimos: ev.filter((e) => e.tipo !== 'texto').slice(-6),
          fala: [...ev].reverse().find((e) => e.tipo === 'texto')?.trecho?.slice(-400) || '',
          cutucadas: num(sessao.cutucadas), relancamentos: num(sessao.relancamentos),
          resultado: resultado ? { status: resultado.status, veredito: resultado.veredito || null, placar: resultado.placar || null, resumo: String(resultado.resumo || '').slice(0, 300), gaps: Array.isArray(resultado.gaps) ? resultado.gaps.length : 0 } : null,
          erro: ev.find((e) => e.tipo === 'erro')?.erro || null,
        });
      }
    }
    const historico = (Array.isArray(p.historico) ? p.historico : []).map((h) => ({ ...h, tentativa: num(h?.tentativa) }));
    demandas.push({ slug, estado: p.estado, estagio: p.estagio, estagios: Array.isArray(p.estagios) ? p.estagios : [], tentativa: num(p.tentativa_build), motivo: p.motivo || null, historico, atualizado: p.atualizado, agentes });
  }
  demandas.sort((a, b) => String(b.atualizado).localeCompare(String(a.atualizado)));
  const eventos = lerJsonl(join(repo, '.agy-sdlc', 'eventos.jsonl')).slice(-40).reverse();
  return { repo, agora: new Date().toISOString(), demandas, eventos };
}

/**
 * @param {string} repo
 * @param {number} [porta]
 * @param {{ token?: string }} [op] token fixo (testes); sem ele, um novo a cada subida.
 * @returns {Promise<import('node:http').Server & { token: string }>}
 */
export function iniciarPainel(repo, porta = 4700, { token = randomBytes(24).toString('hex') } = {}) {
  const clientes = new Set();
  const esperado = Buffer.from(token);
  const temToken = (url) => { const t = Buffer.from(url.searchParams.get('t') || ''); return t.length === esperado.length && timingSafeEqual(t, esperado); };
  const hostLocal = (req) => [`127.0.0.1:${porta}`, `localhost:${porta}`].includes(String(req.headers.host || '').toLowerCase());
  let ultimo = '';
  const tick = () => {
    if (!clientes.size) return;
    let s;
    try { s = JSON.stringify(instantaneo(repo)); } catch (e) { s = JSON.stringify({ erro: e.message }); }
    if (s === ultimo) return;
    ultimo = s;
    for (const res of clientes) res.write(`data: ${s}\n\n`);
  };
  setInterval(tick, 1500).unref?.();
  const srv = createServer((req, res) => {
    let url;
    try { url = new URL(req.url, `http://127.0.0.1:${porta}`); } catch { res.writeHead(400); res.end(); return; }
    // Host fora do loopback (DNS rebinding) não recebe nada.
    if (!hostLocal(req)) { res.writeHead(403); res.end(); return; }
    if (url.pathname === '/' || url.pathname === '/index.html') {
      // Script inline com nonce: a CSP barra qualquer outro script na página.
      const nonce = randomBytes(16).toString('base64');
      const html = readFileSync(HTML, 'utf8').replace('<script>', `<script nonce="${nonce}">`);
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'` });
      res.end(html);
      return;
    }
    if (!temToken(url)) { res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' }); res.end('token ausente ou errado: abra o link que o comando painel imprimiu'); return; }
    if (url.pathname === '/eventos') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      clientes.add(res);
      res.write(`data: ${JSON.stringify(instantaneo(repo))}\n\n`);
      req.on('close', () => clientes.delete(res));
      return;
    }
    if (url.pathname === '/estado') { res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff' }); res.end(JSON.stringify(instantaneo(repo))); return; }
    res.writeHead(404); res.end();
  });
  return new Promise((ok, falha) => {
    srv.once('error', falha);
    srv.listen(porta, '127.0.0.1', () => { srv.token = token; ok(srv); });
  });
}
