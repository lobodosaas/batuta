#!/usr/bin/env node
// Abre o OpenCode 2.x como orquestrador (W10): sobe um servidor OpenCode SÓ deste projeto (porta livre e senha próprias,
// separado do serviço do dono), cria ou retoma a sessão com tudo pedindo permissão, responde cada pedido pela política do
// hub (lib/ponte-opencode.mjs) e abre a TUI do OpenCode ligada a essa sessão, no mesmo terminal.
// Uso: node ponte-opencode.mjs <abertura.json>   (arquivo privado gravado pelo Estúdio; a senha nunca passa por argumento)
// No Linux a senha também não passa pelo ambiente dos processos do OpenCode: vai por um descritor (lib/sem-despejo.mjs).
// Este processo guarda a senha na memória: não abre o inspetor do Node e, no Linux, fica não despejável.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readdirSync, realpathSync, renameSync, unlinkSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import inspector from 'node:inspector';
import { createServer } from 'node:net';
import { REGRAS_DA_SESSAO, criarTradutor } from './lib/ponte-opencode.mjs';
import { ambienteComSenhaPorDescritor, ambienteLegivel, bibliotecaIntacta, compilarSemDespejo, entregarSenha, MARCA_DA_PONTE, reabrirComBiblioteca, senhaExposta, stdioComSenha } from './lib/sem-despejo.mjs';
import { anexarJsonl, gravarJson, lerJson } from './lib/util.mjs';

// O Node abre o inspetor quando recebe SIGUSR1, e qualquer processo do mesmo usuário manda o sinal: pelo inspetor se lê
// a memória deste processo, onde a senha fica. Com um ouvinte do sinal o inspetor não abre (medido no Node 24.22).
process.on('SIGUSR1', () => {});
const inspetorAberto = () => { try { return !!inspector.url(); } catch { return false; } };

const a = lerJson(process.argv[2], null);
if (!a?.cwd || !a?.arqPonte) { console.error('agy-sdlc: abertura do orquestrador OpenCode ausente ou ilegível'); process.exit(2); }
// O servidor usa os dados do dono (o login do OpenCode 2.x fica no cofre do sistema e no banco dele: uma pasta de dados
// separada abre sem login). Por isso as regras salvas do projeto são conferidas na abertura, mais abaixo.
const ambiente = { ...process.env };
delete ambiente.BATUTA_PONTE_PROTEGIDA;
const bin = Array.isArray(a.bin) && a.bin.length ? a.bin : ['opencode'];
// Ambiente dos DOIS processos do OpenCode (servidor e tela): sem config do projeto e sem atualização automática, e a senha.
// O OpenCode só aceita a senha por variável. No Linux, posta no ambiente ela ficaria em /proc/<pid>/environ, que qualquer
// processo do mesmo usuário lê (um agente do time com shell falaria com este servidor por fora da política). Lá a senha
// vai por um descritor, e uma biblioteca carregada antes do programa a põe na variável e marca o processo como não
// despejável. Sem conseguir montar isso no Linux, o orquestrador não abre. Fora do Linux não há /proc: vale a variável.
const semSenha = { ...ambiente, OPENCODE_CONFIG_PROJECT_DISABLE: '1', OPENCODE_DISABLE_AUTOUPDATE: '1' };
delete semSenha.OPENCODE_SERVER_PASSWORD;
delete semSenha.OPENCODE_PASSWORD;
let isolado = false;
let marcaDaLib = null;
if (process.platform === 'linux') {
  const r = compilarSemDespejo(dirname(a.arqPonte));
  if (!r.lib) { console.error(`agy-sdlc: o orquestrador OpenCode precisa de um compilador C no Linux (cc, gcc ou clang) para tirar a senha do servidor do alcance dos outros processos: ${r.motivo}. Instale um e abra de novo.`); process.exit(2); }
  // Este processo também se fecha: reabre a si mesmo com a biblioteca (só volta daqui quando não reabriu). Num Node sem
  // `process.execve` ele segue como processo comum, e a memória dele fica ao alcance de quem pode depurá-lo. Se já
  // reabriu e continua legível, a biblioteca não carregou nele: não abre.
  if (ambienteLegivel(process.pid)) {
    reabrirComBiblioteca(r.lib);
    if (process.env.BATUTA_PONTE_PROTEGIDA) { console.error('agy-sdlc: este processo reabriu com a biblioteca de isolamento e não ficou protegido (ela não carregou no Node); o orquestrador OpenCode não abre'); process.exit(2); }
  }
  isolado = r.lib;
  marcaDaLib = r.marca;
}
if (inspetorAberto()) { console.error('agy-sdlc: este processo abriu com o inspetor do Node ligado (--inspect ou SIGUSR1): por ele se lê a senha do servidor OpenCode. O orquestrador não abre.'); process.exit(2); }
// A senha só nasce depois que o processo está fechado.
const senha = randomBytes(18).toString('hex');
const ambienteOc = isolado ? ambienteComSenhaPorDescritor(semSenha, isolado) : { ...semSenha, OPENCODE_SERVER_PASSWORD: senha };
/** Abre um processo do OpenCode (servidor ou tela); no Linux a senha é entregue pelo descritor. */
const abrirOc = (args, stdio, env) => {
  // A biblioteca fica numa pasta que outro processo do mesmo usuário alcança: trocada, o programa abriria sem a proteção.
  if (isolado && !bibliotecaIntacta(isolado, marcaDaLib)) { console.error('agy-sdlc: a biblioteca de isolamento da senha foi trocada depois de compilada; o orquestrador OpenCode não abre'); process.exit(2); }
  const p = spawn(bin[0], [...bin.slice(1), ...args], { cwd: a.cwd, stdio: isolado ? stdioComSenha(stdio) : stdio, windowsHide: true, env });
  if (isolado) entregarSenha(p, senha);
  return p;
};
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
// `--stdio`: nesse modo o OpenCode tira a senha do ambiente que os processos filhos herdam (medido no
// 2.4.5: sem ele o shell das ferramentas herda OPENCODE_SERVER_PASSWORD; o orquestrador não tem shell, é segunda trava) e encerra quando a
// entrada fecha, ou seja, junto com este processo.
const log = a.log ? openSync(a.log, 'a', 0o600) : 'ignore';
// A configuração (canal MCP com o token, instruções) vai por ARQUIVO privado: no ambiente, os processos filhos a herdariam.
// A config do PROJETO (opencode.json e .opencode/) fica de fora: ela pode trazer servidor MCP, plugin e regra de permissão
// escritos por quem mexe no repositório (medido no 2.4.5: sem a opção, o servidor carrega os dois arquivos do projeto).
const servidor = abrirOc(['serve', '--stdio', '--port', String(porta), '--hostname', '127.0.0.1'], ['pipe', log, log], { ...ambienteOc, [MARCA_DA_PONTE]: '1', ...(a.arqConfig ? { OPENCODE_CONFIG: a.arqConfig } : {}) });
let tui = null;
let saindo = false;
/** Fecha tudo. `aviso` sai depois que a TUI devolve o terminal (antes, a tela dela cobriria o texto). */
const encerrar = (codigo, aviso) => {
  if (saindo) return; saindo = true;
  try { servidor.stdin?.end(); servidor.kill(); } catch { /* já saiu */ }
  if (typeof log === 'number') { try { closeSync(log); } catch { /* fechado */ } }
  const fim = () => { if (aviso) console.error(`agy-sdlc: ${aviso}`); process.exit(codigo); };
  if (!tui || tui.exitCode !== null || tui.signalCode !== null) return fim();
  tui.once('exit', fim);
  try { tui.kill(); } catch { /* já saiu */ }
  setTimeout(fim, 2000);
};
/** Algo liberou ação por fora da política (ou não dá mais para conferir): registra e fecha o orquestrador. */
const violacao = (motivo) => {
  if (saindo) return;
  if (a.eventosRun) { try { anexarJsonl(a.eventosRun, { t: new Date().toISOString(), tipo: 'orquestrador_fechado', motivo }); } catch { /* o aviso na tela basta */ } }
  encerrar(1, `${motivo}. O orquestrador OpenCode foi fechado: nada mais roda nesta sessão. Abra o orquestrador de novo.`);
};
servidor.once('exit', (c) => { if (!saindo) { console.error(`agy-sdlc: o servidor OpenCode do orquestrador encerrou (código ${c}); veja ${a.log || 'o registro'}`); encerrar(1); } });
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => encerrar(0));

// Pronto quando responde com a senha (até 40 s: a primeira subida carrega os provedores).
let pronto = false;
for (let i = 0; i < 80 && !pronto && !saindo; i++) { await dormir(500); try { pronto = (await api('GET', '/api/session/active')).ok; } catch { /* ainda subindo */ } }
if (!pronto) { console.error('agy-sdlc: o servidor OpenCode do orquestrador não respondeu'); encerrar(1); }

// Conferência do isolamento da senha (Linux): o ambiente do servidor e o da tela não podem ser legíveis (a biblioteca não
// carregou, como num binário estático) e nenhum processo pode mostrar a senha no ambiente. A vigia repete as duas partes.
const pidsDoOc = () => [servidor.pid, tui?.pid].filter((p) => Number.isInteger(p));
const senhaAVista = () => (isolado ? senhaExposta(null, senha) : null);
// Processo do OpenCode com o ambiente legível em duas voltas seguidas da vigia (uma só pode ser o instante entre o
// processo nascer e a biblioteca carregar).
const abertos = new Map();
const ocAberto = () => {
  if (!isolado) return null;
  for (const pid of pidsDoOc()) {
    if (!ambienteLegivel(pid)) { abertos.delete(pid); continue; }
    abertos.set(pid, (abertos.get(pid) || 0) + 1);
    if (abertos.get(pid) >= 2) return pid;
  }
  return null;
};
if (isolado && !saindo) {
  if (ambienteLegivel(servidor.pid)) { console.error('agy-sdlc: o processo do servidor OpenCode não ficou protegido (a biblioteca de isolamento não carregou neste binário); o orquestrador não abre'); encerrar(1); }
  const pid = senhaAVista();
  if (pid) { console.error(`agy-sdlc: a senha do servidor OpenCode aparece no ambiente do processo ${pid}; o orquestrador não abre`); encerrar(1); }
}

// Segunda trava da config do projeto: o servidor diz quais arquivos de config carregou; nenhum pode ficar dentro do projeto
// (se uma versão futura do OpenCode ignorar a opção acima, o orquestrador não abre). Sem conseguir conferir, também não abre.
{
  const real = (p) => { try { return realpathSync(p); } catch { return resolve(String(p)); } };
  const raiz = real(a.cwd);
  let docs = null;
  try { const r = await api('GET', `/api/config?directory=${encodeURIComponent(a.cwd)}`); if (r.ok && Array.isArray(r.dados)) docs = r.dados; } catch { docs = null; }
  if (!docs) { console.error('agy-sdlc: não deu para conferir a configuração que o OpenCode carregou; o orquestrador não abre'); encerrar(1); }
  const doProjeto = (docs || []).map((d) => d?.path).filter((p) => typeof p === 'string' && p && (real(p) === raiz || real(p).startsWith(raiz + sep)));
  if (doProjeto.length) { console.error(`agy-sdlc: o OpenCode carregou configuração de dentro do projeto (${doProjeto.slice(0, 5).join(', ')}): ela ficaria fora da política do hub; o orquestrador não abre`); encerrar(1); }
}

// Sessão: retoma a do registro se ainda existe; senão cria. Nos dois casos a regra "tudo pede permissão" é gravada de novo.
const modelo = (() => { const m = /^([^/\s]+)\/([^#\s]+)(?:#(\S+))?$/.exec(String(a.modelo || '')); return m ? { providerID: m[1], id: m[2], ...(m[3] ? { variant: m[3] } : {}) } : null; })();
let sessao = null;
if (a.sessao) { const r = await api('GET', `/api/session/${encodeURIComponent(a.sessao)}`); if (r.ok && r.dados?.id) sessao = r.dados.id; }
const retomada = !!sessao;
if (sessao) {
  const r = await api('PATCH', `/api/session/${encodeURIComponent(sessao)}`, { permissions: REGRAS_DA_SESSAO });
  if (!r.ok) { console.error(`agy-sdlc: não deu para gravar a regra de permissão na sessão (HTTP ${r.status}); o orquestrador não abre`); encerrar(1); }
  // A conversa guarda o modelo com que nasceu: o que o dono trocou no painel (modelo ou esforço) entra aqui.
  if (modelo) { const m = await api('POST', `/api/session/${encodeURIComponent(sessao)}/model`, { model: modelo }); if (!m.ok) console.error(`agy-sdlc: a conversa segue no modelo anterior; o OpenCode recusou ${a.modelo} (HTTP ${m.status})`); }
} else {
  const r = await api('POST', '/api/session', { title: a.titulo || 'orquestrador', location: { directory: a.cwd }, ...(modelo ? { model: modelo } : {}), permissions: REGRAS_DA_SESSAO });
  if (!r.ok || !r.dados?.id) { console.error(`agy-sdlc: não deu para criar a sessão do orquestrador (HTTP ${r.status})`); encerrar(1); }
  sessao = r.dados.id;
}
// Confere o que ficou gravado: sem a regra, nada garante que o OpenCode pergunte. A mesma conferência roda antes de cada
// liberação e na vigia (a cada 2 s): se a regra da sessão mudou no meio (alguém a trocou pela API), o orquestrador fecha.
const estadoDaRegra = async () => {
  try {
    const r = await api('GET', `/api/session/${encodeURIComponent(sessao)}`);
    if (!r.ok) return 'erro';
    const regras = Array.isArray(r.dados?.permissions) ? r.dados.permissions : [];
    return regras.some((x) => x.action === '*' && x.resource === '*' && x.effect === 'ask') && !regras.some((x) => x.effect === 'allow') ? 'ok' : 'mudou';
  } catch { return 'erro'; }
};
if (await estadoDaRegra() !== 'ok') { console.error('agy-sdlc: a sessão do orquestrador não ficou com a regra "tudo pede permissão"; o orquestrador não abre'); encerrar(1); }
if (a.registro) gravarJson(a.registro, { sessao, retomada, porta, criado: new Date().toISOString() }, { privado: true });

// Regra salva do OpenCode ("Always allow") passa por cima da regra da sessão: o comando salvo roda sem pedir e fica fora
// da política. Com regra salva no projeto o orquestrador não abre (são escolhas do dono: ele as remove). Depois de aberto,
// regra salva que aparecer é apagada e o orquestrador fecha (alguém respondeu "Always allow" por fora da ponte).
const regrasSalvas = async () => { const r = await api('GET', '/api/permission/saved'); if (!r.ok || !Array.isArray(r.dados)) throw new Error(`HTTP ${r.status}`); return r.dados; };
const texto = (g) => `${g.action} ${g.resource ?? ''}`.trim();
try {
  const salvas = await regrasSalvas();
  if (salvas.length) {
    console.error(`agy-sdlc: este projeto tem ${salvas.length} regra(s) salva(s) no OpenCode ("Always allow"): ${salvas.slice(0, 8).map(texto).join('; ')}. Elas rodam sem pedir permissão e ficariam fora da política do hub. Remova cada uma com "opencode api DELETE /api/permission/saved/<id>" (ids: ${salvas.slice(0, 8).map((g) => g.id).join(', ')}) e abra o orquestrador de novo.`);
    encerrar(1);
  }
} catch (e) { console.error(`agy-sdlc: não deu para conferir as regras salvas do OpenCode (${e.message}); o orquestrador não abre`); encerrar(1); }

// Negação feita pela própria ponte (sem passar pela política): vai para os mesmos registros que o Estúdio acompanha.
const arqEventosDaPonte = lerJson(a.arqPonte, null)?.eventos || null;
const aoNegar = ({ ferramenta, alvo, motivo }) => {
  if (a.eventosRun) anexarJsonl(a.eventosRun, { t: new Date().toISOString(), tipo: 'permissao', ferramenta, alvo, decisao: 'negar', regra: 'ponte-opencode', via: 'ponte', motivo });
  if (arqEventosDaPonte) anexarJsonl(arqEventosDaPonte, { t: Date.now(), ev: 'negado', ferramenta, regra: 'ponte-opencode' });
};
const tradutor = criarTradutor({ sessao, cwd: a.cwd, arqPonte: a.arqPonte, mcps: Array.isArray(a.mcps) ? a.mcps : [], porta, aoNegar, leitura: Array.isArray(a.leitura) ? a.leitura : null, escrita: Array.isArray(a.escrita) ? a.escrita : null });
tradutor.iniciar(retomada ? 'resume' : 'startup');

// Vigia: não depende de pedido de permissão (com a regra trocada o OpenCode nem pergunta). Três leituras seguidas sem
// resposta também fecham: sem conferir, nada garante a política.
let semLer = 0;
let vigiando = false;
const vigiar = async () => {
  if (saindo || vigiando) return;
  vigiando = true;
  try {
    if (inspetorAberto()) return violacao('o inspetor do Node foi aberto no processo que guarda a senha do servidor OpenCode');
    const pidDaSenha = senhaAVista();
    if (pidDaSenha) return violacao(`a senha do servidor OpenCode apareceu no ambiente do processo ${pidDaSenha}, ao alcance de outros processos`);
    const pidAberto = ocAberto();
    if (pidAberto) return violacao(`o processo ${pidAberto} do OpenCode ficou sem a proteção da senha (a biblioteca de isolamento não carregou nele)`);
    const regra = await estadoDaRegra();
    if (regra === 'mudou') return violacao('a regra de permissão da sessão do orquestrador foi trocada por fora do hub');
    let salvas = null;
    try { salvas = await regrasSalvas(); } catch { salvas = null; }
    if (salvas?.length) {
      for (const g of salvas) { try { await api('DELETE', `/api/permission/saved/${encodeURIComponent(g.id)}`); } catch { /* o orquestrador fecha de qualquer jeito */ } }
      return violacao(`apareceu regra salva no OpenCode ("Always allow": ${salvas.slice(0, 5).map(texto).join('; ')}); ela foi apagada`);
    }
    semLer = regra === 'erro' || !salvas ? semLer + 1 : 0;
    if (semLer >= 3) return violacao('não dá mais para conferir as regras de permissão do OpenCode');
  } finally { vigiando = false; }
};
const relogio = setInterval(vigiar, 2000);
relogio.unref?.();

const responder = async (r) => {
  let corpo = r.corpo;
  if (corpo.decision !== 'reject' && await estadoDaRegra() !== 'ok') corpo = { decision: 'reject', message: 'agy-sdlc: não deu para conferir a regra de permissão da sessão; negado.' };
  try { await api('POST', `/api/session/${encodeURIComponent(r.sessionID)}/permission/${encodeURIComponent(r.requestID)}/reply`, corpo); } catch { /* o pedido fica aberto: nada roda sem resposta */ }
  if (corpo !== r.corpo) await vigiar();
};
const tratar = async (e) => {
  const r = tradutor.evento(e);
  if (r?.violacao) { await vigiar(); return violacao(r.violacao); }
  if (r) await responder(r);
};

// Entrada: o Estúdio entrega as mensagens para o orquestrador em arquivos (um por mensagem, na ordem do nome) e a ponte
// as envia pela API da sessão. Colar na tela dependeria de adivinhar a caixa de digitação do OpenCode, e um Enter a mais
// responderia a um pedido de permissão aberto.
if (a.entrada) {
  mkdirSync(a.entrada, { recursive: true, mode: 0o700 });
  const tentativas = new Map();
  let entregando = false;
  const entregar = async () => {
    if (saindo || entregando) return;
    entregando = true;
    try {
      for (const nome of readdirSync(a.entrada).filter((n) => n.endsWith('.json')).sort()) {
        const arq = join(a.entrada, nome);
        const texto = lerJson(arq, null)?.texto;
        let ok = typeof texto !== 'string' || !texto.trim(); // ilegível ou vazio: sai da fila
        if (!ok) { try { ok = (await api('POST', `/api/session/${encodeURIComponent(sessao)}/prompt`, { text: texto })).ok; } catch { ok = false; } }
        const n = (tentativas.get(nome) || 0) + 1;
        if (ok || n >= 5) { tentativas.delete(nome); try { if (ok) unlinkSync(arq); else renameSync(arq, `${arq}.falhou`); } catch { /* já saiu */ } } else tentativas.set(nome, n);
        if (!ok) break; // a ordem das mensagens vale
      }
    } catch { /* pasta saindo */ } finally { entregando = false; }
  };
  setInterval(entregar, 400).unref?.();
}

// Escuta os eventos. A escuta abre ANTES da conferência (o que acontecer durante ela fica na fila da conexão); a cada
// (re)conexão a vigia roda e os pedidos que ficaram abertos são negados (a chamada de origem se perdeu).
(async () => {
  while (!saindo) {
    try {
      const resp = await fetch(`${url}/api/event`, { headers: cab });
      await vigiar();
      const pend = await api('GET', `/api/session/${encodeURIComponent(sessao)}/permission`);
      for (const p of Array.isArray(pend.dados) ? pend.dados : []) await tratar({ type: 'permission.asked', data: p });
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
          await tratar(e);
        }
      }
    } catch { /* conexão caiu */ }
    if (!saindo) await dormir(1000);
  }
})();

// A TUI do OpenCode, no terminal do card, ligada ao servidor do projeto e à sessão do orquestrador.
tui = abrirOc(['--server', url, '--session', sessao, a.cwd], 'inherit', ambienteOc);
tui.once('exit', (c) => encerrar(c ?? 0));
tui.once('error', (e) => { console.error(`agy-sdlc: não deu para abrir o OpenCode (${e.message})`); encerrar(1); });
