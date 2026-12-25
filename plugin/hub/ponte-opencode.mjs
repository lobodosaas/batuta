#!/usr/bin/env node
// Abre o OpenCode 2.x como orquestrador (W10): sobe um servidor OpenCode SÓ deste projeto (porta livre e senha próprias,
// separado do serviço do dono), cria ou retoma a sessão com tudo pedindo permissão, responde cada pedido pela política do
// hub (lib/ponte-opencode.mjs) e abre a TUI do OpenCode ligada a essa sessão, no mesmo terminal.
// Uso: node ponte-opencode.mjs <abertura.json>   (arquivo privado gravado pelo Estúdio; a senha nunca passa por argumento)
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, openSync } from 'node:fs';
import { createServer } from 'node:net';
import { REGRAS_DA_SESSAO, criarTradutor } from './lib/ponte-opencode.mjs';
import { anexarJsonl, gravarJson, lerJson } from './lib/util.mjs';

const a = lerJson(process.argv[2], null);
if (!a?.cwd || !a?.arqPonte) { console.error('agy-sdlc: abertura do orquestrador OpenCode ausente ou ilegível'); process.exit(2); }
// O servidor usa os dados do dono (o login do OpenCode 2.x fica no cofre do sistema e no banco dele: uma pasta de dados
// separada abre sem login). Por isso as regras salvas do projeto são conferidas na abertura, mais abaixo.
const ambiente = { ...process.env };
const bin = Array.isArray(a.bin) && a.bin.length ? a.bin : ['opencode'];
const senha = randomBytes(18).toString('hex');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

const portaLivre = () => new Promise((ok, erro) => {
  const s = createServer();
  s.once('error', erro);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); });
});

const porta = await portaLivre();
const url = `http://127.0.0.1:${porta}`;
const cab = { authorization: `Basic ${Buffer.from(`opencode:${senha}`).toString('base64')}`, 'content-type': 'application/json' };
const api = async (metodo, caminho, corpo) => {
  const r = await fetch(url + caminho, { method: metodo, headers: cab, ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }), signal: AbortSignal.timeout(20000) });
  const texto = await r.text();
  let json = null; try { json = texto ? JSON.parse(texto) : null; } catch { json = null; }
  return { ok: r.ok, status: r.status, dados: json?.data ?? json };
};

// Servidor do projeto: a configuração (regra de permissão, MCP do canal, instruções) vale só para ele.
const log = a.log ? openSync(a.log, 'a', 0o600) : 'ignore';
const servidor = spawn(bin[0], [...bin.slice(1), 'serve', '--port', String(porta), '--hostname', '127.0.0.1'], {
  cwd: a.cwd, stdio: ['ignore', log, log], windowsHide: true,
  env: { ...ambiente, OPENCODE_SERVER_PASSWORD: senha, OPENCODE_CONFIG_CONTENT: JSON.stringify(a.config || {}), OPENCODE_DISABLE_AUTOUPDATE: '1' },
});
let tui = null;
let saindo = false;
const encerrar = (codigo) => {
  if (saindo) return; saindo = true;
  try { tui?.kill(); } catch { /* já saiu */ }
  try { servidor.kill(); } catch { /* já saiu */ }
  if (typeof log === 'number') { try { closeSync(log); } catch { /* fechado */ } }
  process.exit(codigo);
};
servidor.once('exit', (c) => { if (!saindo) { console.error(`agy-sdlc: o servidor OpenCode do orquestrador encerrou (código ${c}); veja ${a.log || 'o registro'}`); encerrar(1); } });
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => encerrar(0));

// Pronto quando responde com a senha (até 40 s: a primeira subida carrega os provedores).
let pronto = false;
for (let i = 0; i < 80 && !pronto && !saindo; i++) { await dormir(500); try { pronto = (await api('GET', '/api/session/active')).ok; } catch { /* ainda subindo */ } }
if (!pronto) { console.error('agy-sdlc: o servidor OpenCode do orquestrador não respondeu'); encerrar(1); }

// Sessão: retoma a do registro se ainda existe; senão cria. Nos dois casos a regra "tudo pede permissão" é gravada de novo.
const modelo = (() => { const m = /^([^/\s]+)\/([^#\s]+)(?:#(\S+))?$/.exec(String(a.modelo || '')); return m ? { providerID: m[1], id: m[2], ...(m[3] ? { variant: m[3] } : {}) } : null; })();
let sessao = null;
if (a.sessao) { const r = await api('GET', `/api/session/${encodeURIComponent(a.sessao)}`); if (r.ok && r.dados?.id) sessao = r.dados.id; }
const retomada = !!sessao;
if (sessao) {
  const r = await api('PATCH', `/api/session/${encodeURIComponent(sessao)}`, { permissions: REGRAS_DA_SESSAO });
  if (!r.ok) { console.error(`agy-sdlc: não deu para gravar a regra de permissão na sessão (HTTP ${r.status}); o orquestrador não abre`); encerrar(1); }
} else {
  const r = await api('POST', '/api/session', { title: a.titulo || 'orquestrador', location: { directory: a.cwd }, ...(modelo ? { model: modelo } : {}), permissions: REGRAS_DA_SESSAO });
  if (!r.ok || !r.dados?.id) { console.error(`agy-sdlc: não deu para criar a sessão do orquestrador (HTTP ${r.status})`); encerrar(1); }
  sessao = r.dados.id;
}
// Confere o que ficou gravado: sem a regra, nada garante que o OpenCode pergunte. A mesma conferência roda antes de cada
// liberação: se a regra da sessão mudou no meio (alguém a trocou pela API), o orquestrador fecha.
const regraDaSessaoOk = async () => {
  try {
    const r = await api('GET', `/api/session/${encodeURIComponent(sessao)}`);
    const regras = Array.isArray(r.dados?.permissions) ? r.dados.permissions : null;
    return !!regras && regras.some((x) => x.action === '*' && x.resource === '*' && x.effect === 'ask') && !regras.some((x) => x.effect === 'allow');
  } catch { return false; }
};
if (!await regraDaSessaoOk()) { console.error('agy-sdlc: a sessão do orquestrador não ficou com a regra "tudo pede permissão"; o orquestrador não abre'); encerrar(1); }
if (a.registro) gravarJson(a.registro, { sessao, retomada, porta, criado: new Date().toISOString() }, { privado: true });

// Regra salva do OpenCode ("Always allow") passa por cima da regra da sessão: o comando salvo roda sem pedir e fica fora
// da política. Com regra salva no projeto o orquestrador não abre (são escolhas do dono: ele as remove). Durante a sessão,
// a regra criada por um "Always allow" na tela é apagada na hora; se sobrar alguma, ou não der para conferir, ele fecha.
const regrasSalvas = async () => { const r = await api('GET', '/api/permission/saved'); if (!r.ok || !Array.isArray(r.dados)) throw new Error(`HTTP ${r.status}`); return r.dados; };
const texto = (g) => `${g.action} ${g.resource ?? ''}`.trim();
try {
  const salvas = await regrasSalvas();
  if (salvas.length) {
    console.error(`agy-sdlc: este projeto tem ${salvas.length} regra(s) salva(s) no OpenCode ("Always allow"): ${salvas.slice(0, 8).map(texto).join('; ')}. Elas rodam sem pedir permissão e ficariam fora da política do hub. Remova cada uma com "opencode api DELETE /api/permission/saved/<id>" (ids: ${salvas.slice(0, 8).map((g) => g.id).join(', ')}) e abra o orquestrador de novo.`);
    encerrar(1);
  }
} catch (e) { console.error(`agy-sdlc: não deu para conferir as regras salvas do OpenCode (${e.message}); o orquestrador não abre`); encerrar(1); }
const semRegraSalva = async (quando) => {
  try {
    const salvas = await regrasSalvas();
    if (!salvas.length) return;
    for (const g of salvas) await api('DELETE', `/api/permission/saved/${encodeURIComponent(g.id)}`);
    if (a.eventosRun) anexarJsonl(a.eventosRun, { tipo: 'regra_salva_apagada', quando, regras: salvas.map(texto).slice(0, 20) });
    if ((await regrasSalvas()).length) throw new Error('a regra salva continua lá');
  } catch (e) {
    console.error(`agy-sdlc: regra salva do OpenCode fora do controle do hub (${e.message}); o orquestrador fecha`);
    encerrar(1);
  }
};

const tradutor = criarTradutor({ sessao, cwd: a.cwd, arqPonte: a.arqPonte, mcps: Array.isArray(a.mcps) ? a.mcps : [], porta });
tradutor.iniciar(retomada ? 'resume' : 'startup');
const responder = async (r) => {
  let corpo = r.corpo;
  if (corpo.decision !== 'reject' && !await regraDaSessaoOk()) corpo = { decision: 'reject', message: 'agy-sdlc: a regra de permissão da sessão mudou; o orquestrador fecha.' };
  try { await api('POST', `/api/session/${encodeURIComponent(r.sessionID)}/permission/${encodeURIComponent(r.requestID)}/reply`, corpo); } catch { /* o pedido fica aberto: nada roda sem resposta */ }
  if (corpo !== r.corpo) { console.error('agy-sdlc: a regra de permissão da sessão do orquestrador mudou; fechando'); encerrar(1); }
};

// Escuta os eventos; a cada (re)conexão confere as regras salvas e nega os pedidos que ficaram abertos (a chamada de origem se perdeu).
(async () => {
  while (!saindo) {
    try {
      await semRegraSalva('conexão');
      const pend = await api('GET', `/api/session/${encodeURIComponent(sessao)}/permission`);
      for (const p of Array.isArray(pend.dados) ? pend.dados : []) { const r = tradutor.evento({ type: 'permission.asked', data: p }); if (r) await responder(r); }
      const resp = await fetch(`${url}/api/event`, { headers: cab });
      const dec = new TextDecoder();
      let resto = '';
      for await (const bloco of resp.body) {
        resto += dec.decode(bloco, { stream: true });
        const linhas = resto.split('\n');
        resto = linhas.pop();
        for (const l of linhas) {
          const i = l.indexOf('{');
          if (i < 0) continue;
          let e = null; try { e = JSON.parse(l.slice(i)); } catch { continue; }
          if (e.type === 'permission.replied' && e.data?.reply === 'always') await semRegraSalva('Always allow na tela'); // de qualquer sessão deste servidor
          const r = tradutor.evento(e);
          if (r) await responder(r);
        }
      }
    } catch { /* conexão caiu */ }
    if (!saindo) await dormir(1000);
  }
})();

// A TUI do OpenCode, no terminal do card, ligada ao servidor do projeto e à sessão do orquestrador.
tui = spawn(bin[0], [...bin.slice(1), '--server', url, '--session', sessao, a.cwd], { cwd: a.cwd, stdio: 'inherit', windowsHide: true, env: { ...ambiente, OPENCODE_SERVER_PASSWORD: senha } });
tui.once('exit', (c) => encerrar(c ?? 0));
tui.once('error', (e) => { console.error(`agy-sdlc: não deu para abrir o OpenCode (${e.message})`); encerrar(1); });
