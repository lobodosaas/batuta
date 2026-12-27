// O que o terminal do orquestrador está fazendo de verdade. Mensagem automática só entra quando é seguro colar e dar Enter:
// Claude vivo (não o shell que fica depois dele), sem trabalho em andamento, sem pergunta na tela e sem o dono digitando.
import { readFileSync } from 'node:fs';

const DIGITANDO_MS = 2 * 60000; // tecla recente
const RASCUNHO_MS = 30 * 60000; // texto começado e não enviado
const SAIDA_MS = 60000; // o Claude trabalhando redesenha a tela o tempo todo; sem saída há 1 min, "esc to interrupt" é resto

// Respostas automáticas do terminal: OSC e DCS, foco, mouse, atributos, estado, posição do cursor, tamanho da janela.
const RESPOSTA = /\x1b[\]P][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[(?:[IO]|M[\s\S]{3}|<[\d;]*[Mm]|[?>=][\d;$]*[A-Za-z]|\d+;\d+\$y|\d+;\d+R|[\d;]+[nt])/g;
/** Sobrou algo além de resposta do terminal? Então é o dono digitando. */
export const ehTecla = (d) => d.replace(RESPOSTA, '') !== '';

/** Evidência de que a tela do Claude abriu (caixa de digitação ou a linha de modo), no que saiu desde o início. */
// Antigravity: a caixa é a linha `>` entre duas réguas e o rodapé traz `? for shortcuts` quando está parado (`esc to cancel` e `Generating` quando trabalha).
// OpenCode: o rodapé parado traz `ctrl+p commands` (os espaços podem sair como movimento do cursor).
export const tuiPronta = (saida) => /❯|›|bypass permissions on|\? for shortcuts|OpenAI Codex|Ask Codex|ctrl\+p\s*commands/.test(saida);

/** O texto colado continua na caixa, esperando o Enter? Colagem longa aparece recolhida em "[Pasted text ...]". */
export function naCaixa(tela, inicio) {
  const i = Math.max(tela.lastIndexOf('❯'), tela.lastIndexOf('›'), tela.lastIndexOf('\n>')); // Claude Code (❯), Codex (›) e Antigravity (> no começo da linha)
  if (i < 0) return false;
  const caixa = tela.slice(i);
  return !/esc to interrupt/i.test(caixa) && (caixa.replace(/\s+/g, '').includes(inicio) || /\[Pasted text/i.test(caixa));
}

/** Há um menu de escolha aberto na tela? (o Enter de uma mensagem automática escolheria pelo dono) */
// Na TUI do Codex os espaços podem sair como movimento do cursor: o texto sem espaços também vale.
const PERGUNTA_COMPACTA = /trustthisfolder\?|trustandcontinue|folderaccess|hooksneedreview|allowcommand\?|wouldyouliketo(?:run|make)|backtoagentcommandcenter|couldn'tsetupyoursandbox|usecodexwithnon-adminsandbox|trysettingupadminsandbox|enterselect·?escback/i;
// Rodapé e opção marcada de um menu do Claude Code ou do Codex, sem os espaços (`enter\x1b[9Gto\x1b[12Gconfirm`): com espaço nunca casava,
// o card dizia "monitorando" e a mensagem automática seguinte respondia o menu pelo dono.
const MENU_COMPACTO = /enterto(?:select|confirm|continue)|esctocancel|doyouwantto(?:proceed|make|create|allow)|[❯›]\d+\.\S/gi;
// Linha de modo da caixa de digitação: redesenhada depois do menu, ele já fechou e o que sobrou na tela é resto.
const CAIXA_ABERTA = /\?forshortcuts|shift\+tabtocycle|bypasspermissionson/i;
/** O último menu da tela continua aberto? */
function menuAberto(tela) {
  const s = String(tela).slice(-1500).replace(/\s+/g, '');
  const ultimo = [...s.matchAll(MENU_COMPACTO)].at(-1);
  return !!ultimo && !CAIXA_ABERTA.test(s.slice(ultimo.index));
}
// Antigravity: o rodapé de trabalho tem `esc to cancel`, que NÃO é pergunta; as dele são a permissão de ferramenta e de arquivo.
const PERGUNTA_AGY = /Allow (?:calling this tool|access to this file)\?|Do you want to (?:proceed|allow)|Trust this folder\?|Always allow/i;
// OpenCode: quem responde aos pedidos de permissão é a ponte do hub, e a mensagem automática entra pela API da sessão, não pela tela.
export const perguntaNaTela = (tela, harness = null) => harness === 'opencode' ? false : harness === 'agy' ? PERGUNTA_AGY.test(String(tela).slice(-1500)) : PERGUNTA_COMPACTA.test(String(tela).slice(-1500).replace(/\s+/g, '')) || menuAberto(tela) || /Enter to (?:select|confirm|continue)|Esc to cancel|❯\s*\d+\.\s|›\s*\d+\.\s|Allow command\?|Would you like to (?:run|make)|Hooks need review|Trust this folder\?|enter select · esc back|Couldn't set up your sandbox/i.test(String(tela).slice(-1500));

/**
 * Sugestão de plugin LSP do Claude Code: ele mesmo a retira em segundos e ela não trava o turno. O Enter automático continua
 * proibido (escolheria pelo dono), mas o card não fica vermelho por ela. Outra pergunta aberta depois dela vale normalmente.
 */
export const PASSAGEIRA_MS = 90000;
export function perguntaPassageira(tela) {
  const s = String(tela).slice(-1500).replace(/\s+/g, '').toLowerCase();
  const i = Math.max(s.lastIndexOf('lsppluginrecommendation'), s.lastIndexOf('installthislspplugin?'));
  return i >= 0 && !PERGUNTA_COMPACTA.test(s.slice(i)) && !/doyouwantto|yes,itrust|quicksafetycheck|entertoselect/.test(s.slice(i));
}

// Login do Codex vencido/sem sessão: a tela de login inteira do CLI ou o erro de refresh token com o pedido de logar de
// novo. Frases soltas não bastam (uma conversa comum pode citá-las). A TUI redesenha com cursor: vale sem espaços. Só no
// Codex. Login feito na própria TUI redesenha a tela pronta depois: a tela pronta depois da última frase de login vence,
// mas o erro de token no histórico continua valendo com a tela pronta embaixo.
export const loginNaTela = (tela, harness = null) => {
  if (harness !== 'codex') return false;
  const s = String(tela).replace(/\s+/g, '').toLowerCase().slice(-1500);
  const tem = (x) => s.includes(x);
  const erro = tem('accesstokencouldnotberefreshed') && tem('logoutandsigninagain');
  if (erro) return true;
  const telaLogin = tem('signinwithchatgpt') && tem('signinwithdevicecode')
    && (tem('choosehowyouwanttousecodex') || tem('pressentertocontinue'));
  if (!telaLogin) return false;
  const marcadores = ['signinwithchatgpt', 'signinwithdevicecode', 'signinanotherway', 'choosehowyouwanttousecodex', 'pressentertocontinue'];
  const ultimoLogin = Math.max(...marcadores.map((m) => s.lastIndexOf(m)));
  return s.lastIndexOf('askcodextodoanything') < ultimoLogin;
};

/** O Claude está rodando no terminal, ou só sobrou o shell? `cmdline` do processo do terminal (Linux) decide; senão, o prompt na tela. */
export function claudeNoTerminal({ cmdline = null, tela = '' }) {
  if (cmdline !== null) return /(^|\0)-lc(\0|$)/.test(cmdline); // depois do Claude, o shell é trocado por outro sem -lc (exec)
  return !/^PS [^\n]*>\s*$/.test(String(tela).trimEnd().split(/\r?\n/).pop() || '');
}

/**
 * @param {object} o { orq (Terminal), ocupado(orq), lerReg(), gravarReg(extra), relogio }
 * `paradoPeloDono` fica no registro do orquestrador (sobrevive ao reinício do Estúdio) e some quando ele volta a abrir.
 */
export function criarOrqEstado({ orq, ocupado, lerReg, gravarReg, relogio = Date.now }) {
  const nasceu = relogio();
  let ultimaTecla = 0; let rascunho = false; let linha = ''; let colando = false; let ctrlC = 0; let saidaEm = 0; // saída pedida pelo dono
  let ultimaOcupada = 0; let vivoAntes = false; let mudouEm = nasceu; let passageiraDesde = 0;
  const cmdline = () => {
    if (process.platform !== 'linux' || !orq.proc?.pid) return null;
    // Processo que já saiu (o kill do parar está pendente) não tem cmdline: não é Claude. Null cairia na tela, que ainda tem texto.
    try { return readFileSync(`/proc/${orq.proc.pid}/cmdline`, 'utf8'); } catch { return ''; }
  };
  // Só o que esta sessão escreveu: o prompt do shell de uma sessão anterior não conta.
  const limpo = () => (orq.saidaRecente ? orq.saidaRecente().slice(-2000).replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '').replace(/\x1b\[[0-9;?<>=]*[ -\/]*[@-~]/g, '') : orq.tela(600));
  // Texto visível da sessão atual, sem ANSI; sem saidaRecente, a tela de sempre.
  const telaSessao = (n = 3000) => {
    if (typeof orq.saidaRecente !== 'function') return orq.tela(n);
    return String(orq.saidaRecente() || '')
      .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
      .replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, '')
      .replace(/\x1b[()][A-Za-z0-9]/g, '')
      .slice(-n);
  };
  // orq.parando: o parar já foi pedido e o terminal só não saiu ainda; contar como Claude vivo apagaria o "parado pelo dono".
  // orq.direto: o harness é o próprio processo do terminal (sem o shell do orquestrador antigo); vivo é o terminal vivo.
  const vivo = () => orq.vivo && !orq.parando && (orq.direto === true || claudeNoTerminal({ cmdline: cmdline(), tela: orq.vivo ? limpo() : '' }));
  // Vista uma vez nesta sessão, vale até ela fechar: parado por horas, o Claude só redesenha a linha de estado.
  let tuiDe = null;
  const viuTui = () => { if (tuiDe !== orq.inicio && tuiPronta(orq.saidaRecente?.() ?? '')) tuiDe = orq.inicio; return !!orq.inicio && tuiDe === orq.inicio; };
  const trabalhando = () => orq.vivo && relogio() - (orq.ultimaSaida || 0) < SAIDA_MS && ocupado(orq);
  orq.aoDigitar = (d) => {
    if (!ehTecla(d)) return;
    ultimaTecla = relogio();
    // Só comando de saída conta como "o dono fechou": queda logo depois de ele digitar não pode calar o vigia.
    const s = d.replace(RESPOSTA, '');
    for (let i = 0; i < s.length;) {
      if (s.startsWith('\x1b[200~', i)) { colando = true; i += 6; continue; }
      if (s.startsWith('\x1b[201~', i)) { colando = false; i += 6; continue; }
      const esc = /^\x1b\[[\d;]*([~A-Za-z])/.exec(s.slice(i, i + 16));
      // Seta para cima ou para baixo troca a sugestão do menu: o que o Enter confirma já não é o que foi digitado.
      // Também puxa uma mensagem do histórico, que este controle não vê com segurança: o histórico do Claude tem as sessões
      // anteriores e as mensagens que o Estúdio cola, que não passam por aqui. Por isso "/exit" vindo do histórico não conta
      // como saída do dono (falso negativo aceito): o vigia trata o fechamento como queda. Para parar de vez, botão Parar.
      if (esc) { if (/[AB]/.test(esc[1])) linha += '\0'; i += esc[0].length; continue; }
      const c = s[i++];
      // Quebra de linha dentro da colagem não envia: a linha "/exit" de um texto colado não é comando.
      if (colando) { linha = (linha + (c === '\r' ? '\n' : c)).slice(-200); continue; }
      if (c === '\x03') { if (relogio() - ctrlC < 3000) saidaEm = relogio(); ctrlC = relogio(); linha = ''; }
      else if (c === '\x04') saidaEm = relogio();
      // /exi e /qui já só completam para /exit e /quit no menu do Claude (Enter ou Tab confirmam a sugestão).
      // Quebra de linha só no fim (colagem de "/exit" com Enter junto); antes do comando, a caixa tem duas linhas e não é comando.
      else if (c === '\r' || c === '\n') { if (/^[ \t]*\/(exi|exit|qui|quit)\t?[ \t]*\n?$/.test(linha)) saidaEm = relogio(); linha = ''; }
      else if (c === '\x7f' || c === '\b') linha = linha.slice(0, -1);
      else if (c === '\x15' || c === '\x1b') linha = '';
      else linha = (linha + c).slice(-200);
    }
    // O rascunho olha o texto sem as respostas automáticas: Enter seguido de foco não deixa rascunho preso.
    rascunho = !/[\r\n\x03\x15]$/.test(s) && s !== '\x1b';
  };
  const r = {
    vivo,
    /** Pode colar e dar Enter? Claude vivo, tela dele já aberta e nenhuma pergunta nela. */
    pronto: () => vivo() && viuTui() && !perguntaNaTela(telaSessao(3000), orq.harness),
    digitando: () => orq.vivo && (relogio() - ultimaTecla < DIGITANDO_MS || (rascunho && relogio() - ultimaTecla < RASCUNHO_MS)),
    /** Uma amostra do terminal (a cada 5 s): última vez trabalhando, e quem fechou o Claude. */
    amostrar() {
      const v = vivo(); viuTui();
      if (trabalhando()) ultimaOcupada = relogio();
      if (v !== vivoAntes) {
        mudouEm = relogio();
        if (!v && saidaEm && relogio() - saidaEm < 30000) r.marcarParadoPeloDono();
        saidaEm = 0;
        vivoAntes = v;
      }
    },
    marcarParadoPeloDono: () => gravarReg({ paradoPeloDono: new Date(relogio()).toISOString() }),
    estado() {
      r.amostrar();
      const v = vivoAntes;
      const desde = Math.max(mudouEm, ultimaOcupada, v ? Date.parse(orq.inicio) || 0 : 0);
      const tela = v ? telaSessao(3000) : '';
      const pergunta = v && perguntaNaTela(tela, orq.harness);
      if (pergunta && perguntaPassageira(tela)) passageiraDesde ||= relogio(); else passageiraDesde = 0;
      return {
        vivo: v, ocupado: trabalhando(), pergunta, digitando: r.digitando(),
        // Pergunta que espera o dono: a passageira só conta se não sumir sozinha no prazo.
        precisaDoDono: pergunta && (!passageiraDesde || relogio() - passageiraDesde > PASSAGEIRA_MS),
        paradoHaMin: Math.max(0, relogio() - desde) / 60000, paradoPeloDono: v ? null : (lerReg().paradoPeloDono || null),
      };
    },
  };
  setInterval(() => { try { r.amostrar(); } catch { /* terminal saindo */ } }, 5000).unref();
  return r;
}
