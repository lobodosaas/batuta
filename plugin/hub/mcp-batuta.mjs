import { createInterface } from 'node:readline';
import { sessaoDoCanal, ferramentasDoPapel, chamarFerramenta } from './lib/canal.mjs';
import { limparAmbienteDaPonte } from './lib/sem-despejo.mjs';

limparAmbienteDaPonte(process.env); // o hub e o time nascem daqui: não levam o que é só do OpenCode do orquestrador

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
const responder = (id, result) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`);

// Sem sessão válida a lista de ferramentas sai vazia. O motivo vai nas instruções do servidor e no stderr: antes o agente só via
// que as ferramentas "não existem", e ninguém sabia por quê.
const semFerramentas = (erro) => `O servidor batuta está sem ferramentas nesta sessão: ${erro}. Só importa se o hub do agy-sdlc abriu esta sessão: nesse caso, entregue o resultado num bloco json na última mensagem e cite este motivo.`;
// O motor pede a lista uma vez, ao abrir. Se a sessão só ficar válida depois, avisa para ele pedir de novo.
const ESPERA_MS = 1000;
const MAX_ESPERAS = 60;
let espera = null;
function avisarQuandoHouverSessao() {
  if (espera) return;
  let n = 0;
  espera = setInterval(() => {
    const ok = sessaoDoCanal().ok;
    if (ok) process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' })}\n`);
    if (ok || ++n >= MAX_ESPERAS) { clearInterval(espera); espera = null; }
  }, ESPERA_MS);
  espera.unref();
}

rl.on('line', (linha) => {
  let req;
  try { req = JSON.parse(linha); } catch { return; }
  if (req.id === undefined) return;
  const { id, method, params = {} } = req;
  if (method === 'initialize') {
    const sessao = sessaoDoCanal();
    return responder(id, { protocolVersion: params.protocolVersion || '2025-06-18', capabilities: { tools: { listChanged: true } }, serverInfo: { name: 'batuta', version: '0.47.0' }, ...(sessao.ok ? {} : { instructions: semFerramentas(sessao.erro) }) });
  }
  if (method === 'ping' || method === 'server/discover') return responder(id, {});
  if (method === 'tools/list') {
    const sessao = sessaoDoCanal();
    if (!sessao.ok) { process.stderr.write(`batuta: ${semFerramentas(sessao.erro)}\n`); avisarQuandoHouverSessao(); }
    return responder(id, { tools: sessao.ok ? ferramentasDoPapel(sessao.ctx.papel, sessao.ctx) : [] });
  }
  if (method === 'tools/call') {
    const sessao = sessaoDoCanal();
    const r = sessao.ok ? chamarFerramenta(sessao.ctx, params.name, params.arguments || {}) : { ok: false, texto: sessao.erro };
    return responder(id, { content: [{ type: 'text', text: r.texto }], isError: !r.ok });
  }
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } })}\n`);
});
rl.on('close', () => process.exit(0));
const paiOriginal = process.ppid;
const vigiaPai = setInterval(() => {
  try { process.kill(paiOriginal, 0); } catch (e) { if (e.code === 'ESRCH') process.exit(0); }
}, 2000);
vigiaPai.unref();
