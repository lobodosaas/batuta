/* Estúdio do time agy-sdlc — cliente. Texto vindo das sessões é DADO: sempre textContent, nunca innerHTML. */
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const { t } = window.I18N;
  // Rótulos que dependem do idioma: título, subtítulo, persona e status de cada nó.
  const SUBS = { conformidade: 'sub.conformidade', 'histórico': 'sub.historico', playwright: 'sub.playwright' };
  const tituloDe = (n) => (n.id === 'orq' ? t('orq.titulo') : n.titulo);
  const subDe = (n, g = estado.grafo) => (n.tipo === 'hub' ? t('sub.integracao', { branch: g?.branch || '' }) : `${n.lente ? t(`sub.lente.${n.lente}`) : SUBS[n.sub] ? t(SUBS[n.sub]) : n.sub || ''}${n.mesmoMotor ? ` · ${t('sub.mesmoMotor')}` : ''}`);
  const personaDe = (n) => (n.tipo === 'hub' ? t('persona.hub') : n.id === 'orq' ? t('persona.orq') : n.persona || '');
  const statusDe = (n) => (n.statusChave ? t(`status.${n.statusChave}`) : n.status || '');
  const estadoDe = (e) => (e ? t(`estado.${e}`) : '');
  const etapaDe = (e) => { const k = `etapa.${e}`; const v = t(k); return v === k ? e : v; };
  const NS = 'http://www.w3.org/2000/svg';
  const NOTAS_FIO = ['♪', '♫', '♩'];

  // Prefixo do Estúdio: "/" direto na porta, "/<projeto>/" atrás do portal. Tudo que a página pede é relativo a ele,
  // e o que fica guardado no navegador leva o prefixo (vários projetos dividem a mesma origem no portal).
  const BASE = location.pathname.replace(/[^/]*$/, '') || '/';
  if (BASE !== '/') {
    const v = document.getElementById('voltar-portal');
    if (v) {
      v.hidden = false;
      // Sair do estúdio: as notas tocam antes de a página trocar.
      v.addEventListener('click', (e) => {
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0 || !soltarNotas(v)) return;
        e.preventDefault(); setTimeout(() => { location.href = v.href; }, 420);
      });
    }
  }
  const CHAVE = BASE === '/' ? 'estudio' : `estudio${BASE.replace(/\/+$/, '').replace(/\//g, '-')}`;

  // ---------- token (vem na URL uma vez; depois fica só na aba) ----------
  const params = new URLSearchParams(location.search);
  let token = params.get('t') || '';
  try {
    if (token) sessionStorage.setItem(`${CHAVE}-token`, token); else token = sessionStorage.getItem(`${CHAVE}-token`) || '';
  } catch (e) { /* sem storage: segue com o da URL */ }
  if (params.has('t')) { params.delete('t'); history.replaceState(null, '', location.pathname + (params.toString() ? `?${params}` : '')); }

  const api = async (caminho, opcoes = {}) => {
    const r = await fetch(caminho, { ...opcoes, headers: { 'content-type': 'application/json', 'x-estudio-token': token, ...(opcoes.headers || {}) } });
    const corpo = await r.json().catch(() => ({}));
    // codigo/dados: o módulo traduz o erro (a mensagem do servidor fica de reserva).
    if (!r.ok) throw Object.assign(new Error(corpo.erro || `HTTP ${r.status}`), { codigo: corpo.codigo || null, dados: corpo.dados || {} });
    return corpo;
  };

  const lembrar = (k, v) => { try { localStorage.setItem(`${CHAVE}-${k}`, JSON.stringify(v)); } catch (e) { /* ok */ } };
  const lembrado = (k, padrao) => { try { const v = localStorage.getItem(`${CHAVE}-${k}`); return v === null ? padrao : JSON.parse(v); } catch (e) { return padrao; } };

  const estado = { grafo: null, demandas: [], slug: params.get('slug') || lembrado('slug', null), sel: 'orq', aba: 'terminal', pos: {}, arrastando: null, detalhe: null, detalheEm: 0, maximo: null, zoom: Math.min(2, Math.max(0.25, Number(lembrado('zoom', 1)) || 1)), panorama: null };
  const el = (tag, cls, texto) => { const e = document.createElement(tag); if (cls) e.className = cls; if (texto !== undefined) e.textContent = texto; return e; };
  const COR_ESTADO = { preparando: 'azul', ativo: 'laranja', ok: 'verde', erro: 'vermelho', bloqueado: 'vermelho', reprovado: 'vermelho', atencao: 'vermelho', aprovando: 'laranja', monitorando: 'azul', fila: '' };
  const COR_TEXTO = { preparando: 'var(--destaque)', ativo: 'var(--laranja-claro)', ok: 'var(--verde)', erro: '#ff8a80', bloqueado: '#ff8a80', reprovado: '#ff8a80', atencao: '#ff8a80', aprovando: 'var(--laranja-claro)', monitorando: 'var(--destaque)', fila: 'var(--mut)' };
  const MARCAS = { Claude: 'claude', agy: 'antigravity', OpenCode: 'opencode', Codex: 'codex' }; // rótulo do motor no card → arquivo em marcas/
  const ALT_MARCA = { claude: 'Claude', antigravity: 'Antigravity', opencode: 'OpenCode', codex: 'Codex' };
  const marcaDe = (n) => MARCAS[n?.motor] || null;
  const pulsa = (s) => s === 'ativo' || s === 'aprovando' || s === 'preparando';
  const ponto = (s) => { const p = el('span', `ponto ${COR_ESTADO[s] || ''} ${pulsa(s) ? 'pulsa' : ''}`); return p; };

  // ---------- barras laterais ----------
  const lateral = (lado, aberta) => { $(`#${lado}`).classList.toggle('fechada', !aberta); lembrar(lado, aberta); setTimeout(() => ajustarTerminal(), 50); };
  lateral('esquerda', lembrado('esquerda', true));
  lateral('direita', lembrado('direita', true));
  $('#fechar-esquerda').onclick = () => lateral('esquerda', false);
  $('#abrir-esquerda').onclick = () => lateral('esquerda', true);
  $('#fechar-direita').onclick = () => lateral('direita', false);
  $('#abrir-direita').onclick = () => lateral('direita', true);

  // ---------- geometria dos fios ----------
  function curva(a, b) {
    const ax2 = a.x + a.w, bx2 = b.x + b.w;
    let x1, y1, x2, y2, d;
    if (b.x >= ax2 + 20) { x1 = ax2; y1 = a.y + a.h / 2; x2 = b.x; y2 = b.y + b.h / 2; const c = Math.max(40, (x2 - x1) / 2); d = `M${x1} ${y1} C ${x1 + c} ${y1}, ${x2 - c} ${y2}, ${x2} ${y2}`; }
    else if (bx2 + 20 <= a.x) { x1 = a.x; y1 = a.y + a.h / 2; x2 = bx2; y2 = b.y + b.h / 2; const c = Math.max(40, (x1 - x2) / 2); d = `M${x1} ${y1} C ${x1 - c} ${y1}, ${x2 + c} ${y2}, ${x2} ${y2}`; }
    else if (b.y >= a.y + a.h) { x1 = a.x + a.w / 2; y1 = a.y + a.h; x2 = b.x + b.w / 2; y2 = b.y; const c = Math.max(30, (y2 - y1) / 2); d = `M${x1} ${y1} C ${x1} ${y1 + c}, ${x2} ${y2 - c}, ${x2} ${y2}`; }
    else { x1 = a.x + a.w / 2; y1 = a.y; x2 = b.x + b.w / 2; y2 = b.y + b.h; const c = Math.max(30, (y1 - y2) / 2); d = `M${x1} ${y1} C ${x1} ${y1 - c}, ${x2} ${y2 + c}, ${x2} ${y2}`; }
    return { d, lx: (x1 + x2) / 2, ly: (y1 + y2) / 2 };
  }
  const noComPos = (n) => ({ ...n, ...(estado.pos[n.id] || {}) });

  function desenharFios() {
    const g = estado.grafo;
    const svg = $('#fios');
    const rotulos = $('#rotulos');
    if (!g) { svg.replaceChildren(); rotulos.replaceChildren(); return; }
    const nos = Object.fromEntries(nosDoPalco().map((n) => [n.id, noComPos(n)]));
    let w = 0, h = 0;
    for (const n of Object.values(nos)) { w = Math.max(w, n.x + n.w + 40); h = Math.max(h, n.y + n.h + 40); }
    $('#mundo').style.width = `${w}px`; $('#mundo').style.height = `${h}px`;
    estado.tamMundo = { w, h };
    aplicarZoom();
    svg.setAttribute('width', w); svg.setAttribute('height', h); svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const caminhos = [];
    const novosRotulos = [];
    for (const f of g.fios) {
      const a = nos[f.de], b = nos[f.para];
      if (!a || !b) continue;
      const c = curva(a, b);
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', c.d); p.setAttribute('fill', 'none');
      p.setAttribute('stroke', f.ativo ? 'var(--laranja)' : (f.retorno ? '#7a2a26' : f.enxame ? 'var(--enxame-fio)' : 'var(--fio)'));
      p.setAttribute('stroke-width', f.ativo ? '2.5' : '2');
      // Fio do enxame (gerente → devs da fase): a cor da fase; ativo segue o tracejado que corre.
      if (f.ativo || f.enxame) p.setAttribute('class', `${f.ativo ? 'ativo' : ''} ${f.enxame ? 'enxame' : ''}`.trim());
      caminhos.push(p);
      if (f.ativo && !estado.arrastando) {
        // Mensagem em trânsito: notas correm pelo fio, de quem fala para quem ouve.
        NOTAS_FIO.forEach((sinal, i) => {
          const nota = document.createElementNS(NS, 'text');
          nota.setAttribute('class', 'nota-fio'); nota.setAttribute('text-anchor', 'middle'); nota.setAttribute('dy', i % 2 ? '-5' : '11');
          nota.textContent = sinal;
          const m = document.createElementNS(NS, 'animateMotion');
          m.setAttribute('dur', '2.7s'); m.setAttribute('begin', `-${(i * 0.9).toFixed(1)}s`); m.setAttribute('repeatCount', 'indefinite'); m.setAttribute('path', c.d);
          nota.appendChild(m); caminhos.push(nota);
        });
      }
      if (f.rotulo) { const r = el('div', 'rotulo', f.rotulo); r.style.left = `${c.lx}px`; r.style.top = `${c.ly}px`; novosRotulos.push(r); }
    }
    svg.replaceChildren(...caminhos);
    rotulos.replaceChildren(...novosRotulos);
    desenharMolduras(g, nos);
  }

  // ---------- molduras do enxame ----------
  // Cada fase da demanda-mãe vira uma moldura em volta do gerente (líder) e dos devs dela, com nome, estado e dependências.
  // Acompanha o arraste: é redesenhada junto dos fios. Texto da fase (id) é dado: textContent.
  const ESTADOS_FASE = ['pendente', 'rodando', 'pronta', 'bloqueada', 'integrada'];
  function desenharMolduras(g, nos) {
    const host = $('#molduras');
    if (!host) return;
    const out = [];
    for (const f of g.fases || []) {
      const membros = Object.values(nos).filter((n) => n.grupo === f.id);
      if (!membros.length) continue;
      const x = Math.min(...membros.map((n) => n.x)) - 18, y = Math.min(...membros.map((n) => n.y)) - 50;
      const w = Math.max(...membros.map((n) => n.x + n.w)) + 18 - x, h = Math.max(...membros.map((n) => n.y + n.h)) + 18 - y;
      const estadoF = ESTADOS_FASE.includes(f.estado) ? f.estado : 'pendente';
      const m = el('section', `moldura-fase e-${estadoF}`);
      m.setAttribute('aria-label', t('enxame.aria', { id: f.id }));
      Object.assign(m.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
      const cab = el('div', 'mf-cabeca');
      cab.append(el('span', 'mf-fase', t('enxame.fase', { id: f.id })), el('span', 'mf-estado', t(`enxame.estado.${estadoF}`)));
      if (f.dependeDe?.length) cab.append(el('span', 'mf-dep', t('enxame.depende', { lista: f.dependeDe.join(', ') })));
      const nDevs = membros.filter((n) => !n.lider).length;
      cab.append(el('span', 'mf-devs', t('enxame.devs', { n: nDevs })));
      m.append(cab);
      out.push(m);
    }
    host.replaceChildren(...out);
  }

  // ---------- terminais (xterm ligado ao pty do Estúdio) ----------
  // Um terminal por pty: o do orquestrador (Claude Code, abre sob demanda) e um por sessão agy em modo tui.
  class Tela {
    constructor(host, ptyId, { sobDemanda = false } = {}) {
      this.host = host; this.ptyId = ptyId; this.vivo = false; this.fechado = false;
      this.espera = null; // saída que chega enquanto a gravação é redesenhada (lista), ou null
      this.term = new window.Terminal({ fontFamily: '"JetBrains Mono", ui-monospace, monospace', fontSize: 12, cursorBlink: true, scrollback: 8000, allowProposedApi: false,
        theme: sobDemanda
          ? { background: '#0b0f15', foreground: '#e6dcd6', cursor: '#d97757', selectionBackground: '#5a3326' } // Claude (Clay)
          : { background: '#0b0f15', foreground: '#c9d1db', cursor: '#749bff', selectionBackground: '#1f3a66' } }); // Antigravity (azul)
      this.fit = new window.FitAddon.FitAddon();
      this.term.loadAddon(this.fit);
      this.term.open(host);
      // O Claude Code liga o mouse do terminal e copia a própria seleção por OSC 52; sem isto nada era copiado.
      this.term.parser.registerOscHandler(52, (dados) => {
        const txt = window.AreaTransferencia.textoOsc52(dados);
        if (txt) window.AreaTransferencia.copiar(txt);
        return true;
      });
      // Botão direito com seleção do xterm (Shift+arrastar quando o app usa o mouse) copia.
      host.addEventListener('contextmenu', (e) => {
        if (!this.term.hasSelection()) return;
        e.preventDefault();
        window.AreaTransferencia.copiar(this.term.getSelection());
        this.term.clearSelection();
      });
      this.botao = null; this.reiniciar = false; this.inicio = null;
      if (sobDemanda) {
        // Painel de início: Claude original ou um perfil do claude-kit; continua a mesma conversa (ou começa outra).
        this.botao = el('div', 'iniciar orq-iniciar');
        this.botao.hidden = true;
        host.append(this.botao);
        this.inicio = window.InicioOrq.criarInicio({
          caixa: this.botao, ptyId: this.ptyId, doc: document, el, t,
          apiPerfis: () => api('api/orq/perfis'),
          enviar: (perfil, nova, motor) => this.ws?.readyState === 1 && this.ws.send(JSON.stringify({ tipo: 'iniciar', perfil: perfil || null, nova, ...(motor ? { motor } : {}) })),
          estaVivo: () => this.vivo,
        });
      }
      // Rajadas de digitação (ditado, automação, digitação muito rápida) chegam como centenas de teclas soltas; o
      // Claude Code perdia trechos no meio. Texto que chega junto (< 15 ms entre teclas) vai como uma colagem
      // (bracketed paste) quando o programa aceita; teclas de controle (Enter, setas, Ctrl+…) saem na hora, depois
      // do texto pendente, para a ordem nunca mudar.
      let rajada = ''; let timerRajada = null;
      const enviar = (d) => { if (this.ws?.readyState === 1 && this.vivo && !this.espera) this.ws.send(JSON.stringify({ tipo: 'entrada', dados: d })); };
      const soltar = () => {
        clearTimeout(timerRajada); timerRajada = null;
        if (!rajada) return;
        const t = rajada; rajada = '';
        enviar(t.length > 1 && this.term.modes?.bracketedPasteMode ? `\x1b[200~${t}\x1b[201~` : t);
      };
      this.term.onData((d) => {
        if (/[\x00-\x1f\x7f]/.test(d)) { soltar(); enviar(d); return; }
        rajada += d;
        clearTimeout(timerRajada); timerRajada = setTimeout(soltar, 15);
      });
      // Ctrl+V / Ctrl+Shift+V: o xterm mandaria ^V ao programa; aqui o navegador cola de verdade (evento paste):
      // texto vai ao terminal, imagem vira arquivo no projeto. É assim que ditado (Wispr Flow) e print entram.
      // Ctrl+C com texto selecionado copia (sem seleção continua sendo o ^C de interromper).
      this.term.attachCustomKeyEventHandler((e) => {
        // Shift+Enter = quebra de linha. O xterm manda \r (igual ao Enter); o Claude Code e o agy entendem ESC+\r
        // (o mesmo que Alt+Enter) como nova linha no input.
        if (e.key === 'Enter' && e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
          if (e.type === 'keydown' && this.ws?.readyState === 1 && this.vivo) this.ws.send(JSON.stringify({ tipo: 'entrada', dados: '\x1b\r' }));
          e.preventDefault();
          return false;
        }
        if (e.type !== 'keydown' || e.altKey || !(e.ctrlKey || e.metaKey)) return true;
        const k = e.key.toLowerCase();
        if (k === 'v') return false;
        if (k === 'c' && this.term.hasSelection()) {
          window.AreaTransferencia.copiar(this.term.getSelection());
          this.term.clearSelection();
          e.preventDefault();
          return false;
        }
        return true;
      });
      // O palco usa transform: scale (zoom). O xterm mede o mouse sem contar a escala: com zoom ≠ 100% a seleção cai
      // na linha errada (e piora quanto mais longe do topo). Corrige as coordenadas antes de o xterm ver o evento.
      let selecionando = false;
      const corrigir = (e) => window.InicioOrq.tratarEventoZoom(e, { zoom: estado.zoom || 1, tela: host.querySelector('.xterm-screen'), caixa: this.botao, selecionando, Ctor: typeof MouseEvent !== 'undefined' ? MouseEvent : null });
      host.addEventListener('mousedown', (e) => {
        if (e.button === 0 && !window.InicioOrq.emCaixaInicio(e.target, this.botao)) selecionando = true;
        corrigir(e);
      }, true);
      host.addEventListener('dblclick', corrigir, true);
      host.addEventListener('click', corrigir, true);
      this.mouseJanela = {
        mousemove: (e) => { if (selecionando || host.contains(e.target)) corrigir(e); },
        mouseup: (e) => { if (selecionando || host.contains(e.target)) corrigir(e); selecionando = false; },
      };
      for (const [tipo, fn] of Object.entries(this.mouseJanela)) window.addEventListener(tipo, fn, true);
      // Imagem colada ou arrastada: o navegador só repassa texto ao terminal, então o Estúdio envia a imagem ao
      // servidor, que salva no projeto e cola o caminho no prompt. Texto continua indo direto.
      const enviarImagem = async (arquivo) => {
        if (!this.vivo) return;
        try {
          const r = await fetch(`api/terminal/imagem?id=${encodeURIComponent(this.ptyId)}`, { method: 'POST', headers: { 'x-estudio-token': token, 'content-type': arquivo.type }, body: arquivo });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(j.erro || `HTTP ${r.status}`);
          notificar({ titulo: t('imagem.colada'), texto: j.arquivo.split(/[\\/]/).pop(), marca: sobDemanda ? 'claude' : 'antigravity', tipo: 'info' });
          this.focar();
        } catch (e) { notificar({ titulo: t('imagem.erro'), texto: e.message, marca: null, tipo: 'erro' }); }
      };
      this.enviarImagem = enviarImagem;
      const imagensDe = (lista) => [...(lista || [])].map((i) => (i.getAsFile ? (i.kind === 'file' ? i.getAsFile() : null) : i)).filter((f) => f && /^image\/(png|jpeg|gif|webp)$/.test(f.type));
      host.addEventListener('paste', (e) => {
        const imgs = imagensDe(e.clipboardData?.items);
        if (!imgs.length) return; // texto: o xterm cuida
        e.preventDefault(); e.stopImmediatePropagation();
        for (const f of imgs) enviarImagem(f);
      }, true);
      host.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.items || [])].some((i) => i.type.startsWith('image/'))) { e.preventDefault(); host.classList.add('soltar'); } });
      host.addEventListener('dragleave', () => host.classList.remove('soltar'));
      host.addEventListener('drop', (e) => {
        host.classList.remove('soltar');
        const imgs = imagensDe(e.dataTransfer?.files);
        if (!imgs.length) return;
        e.preventDefault(); e.stopPropagation();
        for (const f of imgs) enviarImagem(f);
      });
      this.obs = new ResizeObserver(() => this.ajustar());
      this.obs.observe(host);
      this.conectar();
    }
    montarInicio(reiniciar) {
      this.reiniciar = !!reiniciar;
      return this.inicio?.montar(reiniciar);
    }
    ajustar() {
      if (this.fechado || this.espera) return; // redesenhando a gravação: o ajuste vem no fim
      try { this.fit.fit(); } catch (e) { return; }
      if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ tipo: 'tamanho', cols: this.term.cols, rows: this.term.rows }));
    }
    escrever(d) { if (this.espera) this.espera.push(d); else this.term.write(d); }
    /** O que já saiu, na largura em que foi desenhado; só depois o terminal toma o tamanho do card. */
    async redesenhar(trechos) {
      const minha = this.espera = [];
      await window.Gravacao.reproduzir(this.term, trechos);
      if (this.fechado || this.espera !== minha) return; // reconectou no meio: a gravação nova assume
      this.espera = null;
      this.ajustar();
      for (const d of minha) this.term.write(d);
    }
    conectar() {
      if (this.fechado) return;
      this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${BASE}api/terminal?id=${encodeURIComponent(this.ptyId)}&t=${encodeURIComponent(token)}`);
      this.ws.onopen = () => this.ajustar();
      this.ws.onmessage = (m) => {
        let msg; try { msg = JSON.parse(m.data); } catch (e) { return; }
        if (msg.tipo === 'saida') this.escrever(msg.dados);
        else if (msg.tipo === 'gravacao') this.redesenhar(msg.trechos);
        else if (msg.tipo === 'vivo') { this.vivo = true; if (this.botao) this.botao.hidden = true; this.ajustar(); }
        else if (msg.tipo === 'parado') { this.vivo = false; if (this.botao) this.montarInicio(false); }
        else if (msg.tipo === 'erro') { notificar({ titulo: t('orq.erroInicio'), texto: msg.texto || '', marca: 'claude', tipo: 'erro' }); }
        else if (msg.tipo === 'encerrado' || msg.tipo === 'fim') {
          this.vivo = false;
          if (msg.tipo === 'fim') this.escrever(`\r\n\x1b[90m[${t('term.encerrada')}${msg.codigo != null ? ` · ${t('term.codigo', { n: msg.codigo })}` : ''}]\x1b[0m\r\n`);
          if (this.botao) this.montarInicio(true);
        }
      };
      this.ws.onclose = () => { this.vivo = false; if (!this.fechado) setTimeout(() => this.conectar(), 2000); };
    }
    focar() { this.term.focus(); }
    /** Teclas cruas ao pty (Esc, setas, Enter, Ctrl+C), usadas pela caixa de mensagem. */
    tecla(d) { if (this.ws?.readyState === 1 && this.vivo) { this.ws.send(JSON.stringify({ tipo: 'entrada', dados: d })); return true; } return false; }
    /**
     * Mensagem inteira de uma vez: o texto vai como colagem (bracketed paste) e o Enter logo depois. Num servidor longe
     * (VPS a 250 ms), digitar no terminal espera a volta de cada tecla; a caixa paga essa espera uma vez por mensagem.
     */
    enviarMensagem(txt) {
      if (!(this.ws?.readyState === 1 && this.vivo)) return false;
      const corpo = this.term.modes?.bracketedPasteMode ? `\x1b[200~${txt}\x1b[201~` : txt.replace(/\r?\n/g, '\x1b\r');
      this.tecla(corpo);
      // O Enter separado: colado junto, alguns programas o tomam como parte do texto.
      setTimeout(() => this.tecla('\r'), 80);
      return true;
    }
    destruir() {
      this.fechado = true;
      try { this.ws?.close(); } catch (e) { /* ok */ }
      for (const [tipo, fn] of Object.entries(this.mouseJanela || {})) window.removeEventListener(tipo, fn, true);
      this.obs.disconnect(); this.term.dispose();
    }
  }

  // ---------- ajuda por papel ----------
  const chaveAjuda = (n) => (n.id === 'orq' ? 'ajuda.orq' : n.tipo === 'hub' ? 'ajuda.hub' : `ajuda.${n.papel || 'dev'}`);
  const dica = el('div', 'dica-ajuda'); dica.id = 'dica-ajuda'; dica.setAttribute('role', 'tooltip'); dica.hidden = true; document.body.append(dica);
  function mostrarAjuda(botao, id) {
    const n = estado.grafo?.nos.find((x) => x.id === id);
    if (!n) return;
    dica.textContent = t(chaveAjuda(n));
    dica.hidden = false;
    botao.setAttribute('aria-describedby', 'dica-ajuda');
    const r = botao.getBoundingClientRect();
    const w = dica.offsetWidth, h = dica.offsetHeight;
    const x = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
    const y = r.bottom + 8 + h > window.innerHeight ? r.top - h - 8 : r.bottom + 8;
    dica.style.left = `${x}px`; dica.style.top = `${y}px`;
  }
  function esconderAjuda() { dica.hidden = true; }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') esconderAjuda(); });

  // ---------- dica dos botões de ícone ----------
  // Qualquer elemento com data-dica (texto) ou data-dica-chave (chave do i18n). A primeira espera um instante;
  // passando de um botão ao vizinho, a seguinte troca na hora.
  const dicaBotao = el('div', 'dica-botao'); dicaBotao.setAttribute('role', 'tooltip'); document.body.append(dicaBotao);
  let dicaAlvo = null, dicaEspera = 0, dicaQuente = 0;
  const textoDica = (a) => (a.dataset.dicaChave ? t(a.dataset.dicaChave) : a.dataset.dica || a.getAttribute('aria-label') || '');
  function mostrarDica(a) {
    const texto = textoDica(a);
    if (!texto || a.getAttribute('aria-expanded') === 'true') return;
    dicaBotao.textContent = texto;
    const r = a.getBoundingClientRect(); const w = dicaBotao.offsetWidth; const h = dicaBotao.offsetHeight;
    const x = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
    const abaixo = r.bottom + 10 + h <= window.innerHeight;
    dicaBotao.style.left = `${x}px`; dicaBotao.style.top = `${abaixo ? r.bottom + 10 : r.top - h - 10}px`;
    dicaBotao.style.setProperty('--seta', `${r.left + r.width / 2 - x}px`);
    dicaBotao.classList.toggle('acima', !abaixo);
    dicaBotao.classList.toggle('na-hora', Date.now() - dicaQuente < 400);
    dicaBotao.classList.add('visivel');
  }
  function esconderDica() {
    clearTimeout(dicaEspera);
    if (dicaBotao.classList.contains('visivel')) dicaQuente = Date.now();
    dicaBotao.classList.remove('visivel'); dicaAlvo = null;
  }
  function pedirDica(a, espera) {
    if (a === dicaAlvo) return;
    esconderDica(); dicaAlvo = a;
    if (!espera || Date.now() - dicaQuente < 400) mostrarDica(a); else dicaEspera = setTimeout(() => mostrarDica(a), 350);
  }
  const comDica = (e) => e.target.closest?.('[data-dica], [data-dica-chave]');
  document.addEventListener('pointerover', (e) => { if (e.pointerType === 'touch') return; const a = comDica(e); if (a) pedirDica(a, true); else if (dicaAlvo) esconderDica(); });
  document.addEventListener('focusin', (e) => { const a = comDica(e); if (a?.matches(':focus-visible')) pedirDica(a, false); });
  document.addEventListener('focusout', esconderDica);
  document.addEventListener('pointerdown', esconderDica, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') esconderDica(); });
  window.addEventListener('blur', esconderDica);

  // ---------- notas musicais e código ----------
  // O Batuta rege: ao ligar o som ou sair do estúdio, notas e símbolos de código saltam do botão.
  const SINAIS = ['♪', '{', '♫', '</>', '♩', '}', '♬', ';', '♪'];
  const TONS = ['#d4a24c', '#f3ece0', '#e89b80', '#749bff'];
  function soltarNotas(origem) {
    if (!origem?.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
    const r = origem.getBoundingClientRect();
    const cx = r.left + r.width / 2; const cy = r.top + r.height / 2;
    const desce = cy < window.innerHeight / 2 ? 1 : -1;
    SINAIS.forEach((s, i) => {
      const n = el('span', 'nota-solta'); n.textContent = s; n.setAttribute('aria-hidden', 'true');
      if (s.length > 1 || '{};'.includes(s)) n.classList.add('codigo');
      n.style.left = `${cx}px`; n.style.top = `${cy}px`; n.style.color = TONS[i % TONS.length];
      document.body.append(n);
      const ang = Math.PI * (0.12 + 0.76 * ((i * 5) % SINAIS.length) / (SINAIS.length - 1));
      const dist = 54 + ((i * 37) % 48);
      const dx = Math.cos(ang) * dist * 1.25; const dy = Math.sin(ang) * dist * desce;
      const giro = ((i % 2) ? 1 : -1) * (12 + (i * 7) % 20);
      const anim = n.animate([
        { transform: 'translate(-50%, -50%) scale(.6) rotate(0deg)', opacity: 0 },
        { opacity: 1, offset: 0.18 },
        { opacity: 1, offset: 0.7 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(1) rotate(${giro}deg)`, opacity: 0 },
      ], { duration: 1050 + (i % 3) * 120, delay: i * 30, easing: 'cubic-bezier(.23, 1, .32, 1)', fill: 'both' });
      anim.onfinish = anim.oncancel = () => n.remove();
    });
    return true;
  }

  // ---------- cards ----------
  const cards = new Map();
  // Recarrega a caixa de início dos cards parados (idioma, painel Time); o vivo não muda.
  const atualizarIniciosOrq = () => {
    for (const ref of cards.values()) {
      const tl = ref.tela;
      if (tl?.botao && !tl.vivo && !tl.botao.hidden) tl.montarInicio(tl.reiniciar);
    }
  };
  const MIN_W = 260, MIN_H = 140;
  function montarCard(n) {
    const card = el('article', 'card');
    card.dataset.id = n.id;
    const topo = el('div', 'topo-card');
    const pt = el('span', 'ponto');
    const titulo = el('span', 'titulo');
    const sub = el('span', 'sub');
    const status = el('span', 'status');
    const max = el('button', 'max');
    max.type = 'button'; max.setAttribute('aria-label', t('card.maximizar', { nome: tituloDe(n) })); max.title = t('card.maximizarDica');
    max.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"/></svg>';
    const marca = marcaDe(n);
    const logo = marca
      ? Object.assign(el('img', 'logo'), { src: `marcas/${marca}.svg`, alt: ALT_MARCA[marca], width: 16, height: 16 })
      : el('span', 'logo vazio');
    const ajuda = el('button', 'ajuda', '?'); ajuda.type = 'button';
    ajuda.addEventListener('mouseenter', () => mostrarAjuda(ajuda, n.id));
    ajuda.addEventListener('focus', () => mostrarAjuda(ajuda, n.id));
    ajuda.addEventListener('click', (e) => { e.stopPropagation(); mostrarAjuda(ajuda, n.id); });
    ajuda.addEventListener('mouseleave', esconderAjuda); ajuda.addEventListener('blur', esconderAjuda);
    const fixar = el('button', 'fixar'); fixar.type = 'button';
    fixar.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5M9 3h6l-1 6 3 3v2H7v-2l3-3-1-6z"/></svg>';
    fixar.onclick = (e) => { e.stopPropagation(); alternarFixo(n.id); };
    const extras = [];
    if (n.id === 'orq') {
      // Parar o orquestrador (para trocar de modelo, por exemplo). Pede um segundo clique em 3 s.
      const parar = el('button', 'parar-orq'); parar.type = 'button';
      parar.setAttribute('aria-label', t('orq.parar')); parar.title = t('orq.parar');
      parar.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';
      parar.onclick = async (e) => {
        e.stopPropagation();
        if (!parar.classList.contains('confirmando')) { parar.classList.add('confirmando'); parar.title = t('orq.pararConfirma'); setTimeout(() => { parar.classList.remove('confirmando'); parar.title = t('orq.parar'); }, 3000); return; }
        parar.classList.remove('confirmando');
        try { await api('api/orq/parar', { method: 'POST', body: '{}' }); } catch (err) { notificar({ titulo: t('orq.erroInicio'), texto: err.message, marca: 'claude', tipo: 'erro' }); }
      };
      extras.push(parar);
    }
    // Assumir (agente trabalhando): o hub para de cutucar e cobrar; o dono controla pelo terminal (Esc, modelo).
    let assumir = null;
    if (n.tipo === 'agente') {
      assumir = el('button', 'assumir'); assumir.type = 'button'; assumir.hidden = true;
      assumir.onclick = (e) => { e.stopPropagation(); alternarAssumido(n.id); };
      extras.push(assumir);
    }
    // Gerente do enxame: a marca de líder da fase ao lado do nome.
    const lider = n.lider ? el('span', 'tag-lider') : null;
    topo.append(logo, pt, ...(lider ? [lider] : []), titulo, sub, status, ajuda, ...extras, fixar, max);
    const corpo = el('div', 'corpo-card');
    const alca = el('div', 'alca'); alca.setAttribute('aria-hidden', 'true'); alca.title = t('card.redimensionar');
    card.append(topo, corpo, alca);
    const ref = { card, topo, logo, marca, assumir, lider, pt, titulo, sub, status, ajuda, fixar, corpo, tela: null, linhas: null, ptyAtual: null };
    max.onclick = (e) => { e.stopPropagation(); alternarMaximo(n.id); };
    topo.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) alternarMaximo(n.id); });
    card.addEventListener('pointerdown', (e) => { if (!e.target.closest('button')) selecionar(n.id); });
    topo.addEventListener('pointerdown', (e) => iniciarArraste(e, n.id, 'mover'));
    alca.addEventListener('pointerdown', (e) => iniciarArraste(e, n.id, 'tamanho'));
    for (const alvo of [topo, alca]) {
      alvo.addEventListener('pointermove', moverArraste);
      alvo.addEventListener('pointerup', soltarArraste);
      alvo.addEventListener('pointercancel', soltarArraste);
    }
    $('#cards').append(card);
    cards.set(n.id, ref);
    return ref;
  }

  /**
   * Caixa de mensagem sob o terminal: escrever aqui é local (sem atraso, mesmo com a VPS longe) e o Enter manda tudo
   * de uma vez. Com a caixa vazia, Enter, Esc, setas, Tab e Ctrl+C vão direto ao terminal (menus e interrupção).
   * Anexos (📎, colar ou arrastar; imagem ou qualquer arquivo) sobem para .agy-sdlc/anexos/ e viram etiquetas; no
   * Enter, os caminhos vão junto com o texto, numa mensagem só.
   */
  const LIMITE_ANEXO = 25 * 1024 * 1024;
  const tamanho = (b) => (b < 1024 ? `${b} B` : b < 1048576 ? `${Math.round(b / 1024)} KB` : `${(b / 1048576).toFixed(1)} MB`);
  function caixaMensagem(tela) {
    const caixa = el('form', 'caixa-msg');
    const etiquetas = el('div', 'caixa-anexos'); etiquetas.hidden = true;
    const linha = el('div', 'caixa-linha');
    const campo = el('textarea', 'caixa-campo');
    campo.rows = 1; campo.placeholder = t('caixa.dica'); campo.setAttribute('aria-label', t('caixa.rotulo'));
    campo.spellcheck = true;
    const clipe = el('button', 'caixa-clipe');
    clipe.type = 'button'; clipe.setAttribute('aria-label', t('caixa.anexar')); clipe.title = t('caixa.anexar');
    clipe.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5l-8.6 8.6a5.5 5.5 0 0 1-7.8-7.8l8.6-8.6a3.7 3.7 0 0 1 5.2 5.2l-8.6 8.6a1.8 1.8 0 0 1-2.6-2.6l7.9-7.9"/></svg>';
    const seletor = Object.assign(el('input'), { type: 'file', multiple: true, hidden: true });
    const enviar = el('button', 'caixa-enviar');
    enviar.type = 'submit'; enviar.setAttribute('aria-label', t('caixa.enviar')); enviar.title = t('caixa.enviar');
    enviar.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
    const aplicarIdioma = () => {
      campo.placeholder = t('caixa.dica');
      campo.setAttribute('aria-label', t('caixa.rotulo'));
      clipe.setAttribute('aria-label', t('caixa.anexar')); clipe.title = t('caixa.anexar');
      enviar.setAttribute('aria-label', t('caixa.enviar')); enviar.title = t('caixa.enviar');
    };
    caixa.atualizarIdioma = aplicarIdioma;

    const anexos = []; // { nome, bytes, arquivo (caminho no servidor), subindo, miniatura, no }
    const atualizar = () => {
      etiquetas.hidden = !anexos.length;
      caixa.classList.toggle('com-texto', !!campo.value || anexos.some((a) => a.arquivo));
    };
    const crescer = () => { campo.style.height = 'auto'; campo.style.height = `${Math.min(campo.scrollHeight, 140)}px`; atualizar(); };
    const recusar = () => { caixa.classList.remove('recusou'); void caixa.offsetWidth; caixa.classList.add('recusou'); };
    const tirar = (a) => {
      const i = anexos.indexOf(a); if (i >= 0) anexos.splice(i, 1);
      a.no.remove(); if (a.miniatura) URL.revokeObjectURL(a.miniatura);
      atualizar();
    };
    async function anexar(arquivo) {
      const a = { nome: arquivo.name || 'colado', bytes: arquivo.size, arquivo: null, subindo: true, miniatura: /^image\//.test(arquivo.type) ? URL.createObjectURL(arquivo) : null };
      a.no = el('div', 'caixa-anexo subindo');
      const ic = a.miniatura ? Object.assign(el('img', 'caixa-mini'), { src: a.miniatura, alt: '' }) : el('span', 'caixa-ext', (a.nome.split('.').pop() || '?').slice(0, 4).toUpperCase());
      const info = el('span', 'caixa-info'); info.append(el('span', 'caixa-nome', a.nome), el('span', 'caixa-tam', t('caixa.enviando')));
      info.title = a.nome;
      const x = el('button', 'caixa-tirar', '×'); x.type = 'button'; x.setAttribute('aria-label', t('caixa.remover', { nome: a.nome }));
      x.onclick = () => { tirar(a); campo.focus(); };
      a.no.append(ic, info, x);
      etiquetas.append(a.no); anexos.push(a); atualizar();
      if (arquivo.size > LIMITE_ANEXO) { notificar({ titulo: t('caixa.erroAnexo'), texto: t('caixa.grande', { nome: a.nome }), marca: null, tipo: 'erro' }); tirar(a); return; }
      try {
        const r = await fetch(`api/terminal/anexo?${tela.anexoQuery || `id=${encodeURIComponent(tela.ptyId)}`}&nome=${encodeURIComponent(a.nome)}`, { method: 'POST', headers: { 'x-estudio-token': token, 'content-type': arquivo.type || 'application/octet-stream' }, body: arquivo });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.erro || `HTTP ${r.status}`);
        if (!anexos.includes(a)) return; // removido enquanto subia
        a.arquivo = j.arquivo; a.subindo = false;
        a.no.classList.remove('subindo');
        info.lastChild.textContent = tamanho(a.bytes);
        atualizar();
      } catch (e) { notificar({ titulo: t('caixa.erroAnexo'), texto: `${a.nome}: ${e.message}`, marca: null, tipo: 'erro' }); tirar(a); }
    }
    const anexarTodos = (lista) => { for (const f of lista) anexar(f); campo.focus(); };

    const mandar = () => {
      if (anexos.some((a) => a.subindo)) { recusar(); notificar({ titulo: t('caixa.aguarde'), texto: '', marca: null, tipo: 'info' }); return; }
      const txt = campo.value.replace(/\s+$/, '');
      const caminhos = anexos.map((a) => `"${a.arquivo}"`).join(' ');
      const msg = [caminhos, txt].filter(Boolean).join(caminhos && txt.includes('\n') ? '\n' : ' ');
      if (!msg) return;
      if (!tela.enviarMensagem(msg)) { recusar(); return; }
      campo.value = '';
      for (const a of [...anexos]) tirar(a);
      crescer();
    };
    caixa.addEventListener('submit', (e) => { e.preventDefault(); mandar(); campo.focus(); });
    const DIRETO = { Escape: '\x1b', ArrowUp: '\x1b[A', ArrowDown: '\x1b[B', Tab: '\t' };
    campo.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      const vazio = !campo.value;
      const nada = vazio && !anexos.length;
      if (e.key === 'Enter' && !e.shiftKey && !e.altKey) { e.preventDefault(); if (nada) tela.tecla('\r'); else mandar(); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); tela.tecla(DIRETO.Escape); return; }
      // Backspace com o texto vazio tira o último anexo (como num chat).
      if (e.key === 'Backspace' && vazio && anexos.length) { e.preventDefault(); tirar(anexos[anexos.length - 1]); return; }
      if (nada && DIRETO[e.key] && !e.shiftKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); tela.tecla(DIRETO[e.key]); return; }
      if (vazio && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && !window.getSelection()?.toString()) { e.preventDefault(); tela.tecla('\x03'); }
    });
    campo.addEventListener('input', crescer);
    clipe.onclick = () => seletor.click();
    seletor.onchange = () => { anexarTodos([...seletor.files]); seletor.value = ''; };
    campo.addEventListener('paste', (e) => {
      const arqs = [...(e.clipboardData?.items || [])].filter((i) => i.kind === 'file').map((i) => i.getAsFile()).filter(Boolean);
      if (!arqs.length) return; // texto: o textarea cuida
      e.preventDefault();
      anexarTodos(arqs);
    });
    // Arrastar arquivo para a caixa: o terminal tem o próprio soltar (imagem direto no prompt); aqui vira anexo.
    caixa.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); e.stopPropagation(); caixa.classList.add('soltar'); } });
    caixa.addEventListener('dragleave', (e) => { if (!caixa.contains(e.relatedTarget)) caixa.classList.remove('soltar'); });
    caixa.addEventListener('drop', (e) => {
      caixa.classList.remove('soltar');
      const arqs = [...(e.dataTransfer?.files || [])];
      if (!arqs.length) return;
      e.preventDefault(); e.stopPropagation();
      anexarTodos(arqs);
    });
    linha.append(clipe, campo, enviar);
    caixa.append(etiquetas, linha, seletor);
    return caixa;
  }

  // ---------- time visível: card permanente por papel (E6-5) ----------
  const quandoDe = (iso) => String(iso || '').slice(0, 16).replace('T', ' ');
  function botaoFecharConversa(n) {
    const b = el('button', 'botao pequeno fechar-conversa', t('time.fechar')); b.type = 'button';
    b.onclick = async (e) => {
      e.stopPropagation(); b.disabled = true;
      try { await api('api/papel/conversar/fechar', { method: 'POST', body: JSON.stringify({ papel: n.papel }) }); } catch (err) { b.disabled = false; notificar({ titulo: t('time.erroConversa'), texto: err.message, marca: null, tipo: 'erro' }); }
    };
    return b;
  }
  /** Corpo do card sem conversa aberta: identidade, última entrega e o botão Conversar (produto e arquiteto). */
  function corpoDoPapel(ref, n) {
    const sig = JSON.stringify([n.motor, n.modelo && nomeModelo(n.modelo), n.esforco, n.identidade, n.ultimaEntrega, n.conversa, estado.abrindo === n.id, window.I18N.idioma]);
    if (ref.sigPapel === sig) return;
    ref.sigPapel = sig;
    const id = n.identidade || { escreve: [], nunca: [] };
    const linhas = [
      el('div', 'papel-id', window.InicioOrq.rotuloPapel(n.motor, n.modelo, n.esforco, nomeModelo)),
      el('div', 'papel-lim', `${t('time.escreve')}: ${id.escreve.join(', ') || '—'}`),
      el('div', 'papel-lim', `${t('time.nunca')}: ${id.nunca.join(', ') || '—'}`),
      el('div', 'papel-entrega', n.ultimaEntrega ? `${t('time.entrega')}: ${n.ultimaEntrega.demanda} · ${quandoDe(n.ultimaEntrega.quando)} · ${n.ultimaEntrega.resultado || '—'}${n.ultimaEntrega.motor ? ` · ${n.ultimaEntrega.motor}` : ''}` : t('time.semEntrega')),
    ];
    for (const l of linhas) l.title = l.textContent;
    if (n.conversa) {
      const b = el('button', 'botao pequeno conversar', estado.abrindo === n.id ? t('card.abrindo') : t('time.conversar')); b.type = 'button';
      b.disabled = !n.conversa.possivel || estado.abrindo === n.id;
      if (!n.conversa.possivel) { b.title = t(`time.motivo.${n.conversa.motivo}`); linhas.push(el('div', 'papel-motivo', b.title)); }
      b.onclick = async (e) => {
        e.stopPropagation(); estado.abrindo = n.id; ref.sigPapel = null; corpoDoPapel(ref, n);
        try { await api('api/papel/conversar', { method: 'POST', body: JSON.stringify({ papel: n.papel }) }); estado.abrirMaximo = n.id; }
        catch (err) { notificar({ titulo: t('time.erroConversa'), texto: err.message, marca: null, tipo: 'erro' }); }
        finally { estado.abrindo = null; ref.sigPapel = null; }
      };
      linhas.push(b);
    }
    ref.corpo.replaceChildren(...linhas);
    ref.corpo.classList.add('corpo-papel');
  }

  /** Corpo do card: terminal real quando há pty (orquestrador sempre; agy em modo tui), senão o resumo dos eventos. */
  function corpoDoCard(ref, n) {
    const pty = n.id === 'orq' ? 'orq' : n.pty;
    if (pty) {
      if (ref.ptyAtual !== pty) {
        ref.tela?.destruir();
        ref.corpo.replaceChildren();
        const host = el('div', 'xterm-host');
        ref.corpo.append(host);
        ref.tela = new Tela(host, pty, { sobDemanda: n.id === 'orq' });
        ref.corpo.append(caixaMensagem(ref.tela));
        ref.ptyAtual = pty; ref.linhas = null; ref.sigPapel = null; ref.corpo.classList.remove('corpo-papel');
        if (n.tipo === 'papel') {
          if (n.conversando) ref.corpo.prepend(botaoFecharConversa(n)); // terminal de trabalho (fundação, plano) quem fecha é o hub
          if (estado.abrirMaximo === n.id) { estado.abrirMaximo = null; if (estado.maximo !== n.id) setTimeout(() => alternarMaximo(n.id), 0); }
        }
      }
      return;
    }
    if (n.tipo === 'papel') {
      if (ref.tela) { ref.tela.destruir(); ref.tela = null; ref.ptyAtual = null; ref.corpo.replaceChildren(); ref.sigPapel = null; if (estado.maximo === n.id) setTimeout(() => alternarMaximo(n.id), 0); }
      corpoDoPapel(ref, n);
      return;
    }
    if (ref.tela) { ref.tela.destruir(); ref.tela = null; ref.ptyAtual = null; ref.corpo.replaceChildren(); }
    if (!ref.linhas) { ref.linhas = el('div', 'tela'); ref.corpo.replaceChildren(ref.linhas); }
    // Agente sem terminal (ACP): a mesma caixa, mas a mensagem vai pelo canal de controle e entra no próximo turno dele.
    const chaveAcp = n.tipo === 'agente' && n.run && n.estado === 'ativo' ? `${estado.slug}.${n.run}.${n.id}` : null;
    if (ref.caixaAcp?.chave !== chaveAcp) {
      ref.caixaAcp?.no.remove(); ref.caixaAcp = null;
      if (chaveAcp) {
        const alvo = { slug: estado.slug, run: n.run, agente: n.id };
        const canal = {
          anexoQuery: new URLSearchParams(alvo).toString(),
          tecla: () => {},
          enviarMensagem: (texto) => {
            api('api/controle', { method: 'POST', body: JSON.stringify({ ...alvo, acao: 'mensagem', texto }) })
              .then(() => notificar({ titulo: t('aviso.mensagem'), texto: '', marca: null, tipo: 'info' }))
              .catch((e) => notificar({ titulo: t('caixa.erroAnexo'), texto: e.message, marca: null, tipo: 'erro' }));
            return true;
          },
        };
        ref.caixaAcp = { chave: chaveAcp, no: caixaMensagem(canal) };
        ref.corpo.append(ref.caixaAcp.no);
      }
    }
    const linhas = (n.linhas || []).slice(n.tipo === 'hub' ? -4 : -8).map((l) => el('div', `t-${l.tipo}`, l.t));
    if (n.estado === 'ativo') linhas.push(el('span', 'cursor', '▍'));
    if (!linhas.length) linhas.push(el('div', 't-meta', n.estado === 'fila' ? t('card.fila') : n.estado === 'preparando' ? t('card.preparando') : (n.tipo === 'agente' ? t('card.tuiAqui') : '—')));
    if (n.podeAbrirTui) {
      const b = el('button', 'botao pequeno abrir-tui', t('card.abrirTui'));
      b.type = 'button';
      b.onclick = async (e) => { e.stopPropagation(); b.disabled = true; b.textContent = t('card.abrindo'); try { await api('api/tui/reabrir', { method: 'POST', body: JSON.stringify({ slug: estado.slug, run: n.run, agente: n.id }) }); } catch (err) { b.textContent = t('card.erro', { msg: err.message }); } };
      linhas.push(b);
    }
    ref.linhas.replaceChildren(...linhas);
  }

  // No palco ficam: orquestrador, Hub e agentes trabalhando ou que precisam de atenção. Os que terminaram bem saem
  // (continuam na lista "Sessões" da lateral, com o resultado no inspetor). "Mostrar encerradas" traz todos de volta.
  let verEncerradas = lembrado('ver-encerradas', false);
  const ATENCAO = ['erro', 'bloqueado', 'atencao', 'reprovado'];
  // Enxame: o grupo da fase aberta fica inteiro no palco (gerente e devs, inclusive preparando ou na fila).
  const noPalco = (n) => verEncerradas || n.tipo !== 'agente' || n.estado === 'ativo' || ATENCAO.includes(n.estado) || n.id === estado.sel || (!!n.grupo && !!n.faseAberta);
  const nosDoPalco = () => (estado.grafo?.nos || []).filter(noPalco);
  function atualizarCards() {
    const g = estado.grafo;
    const vivos = new Set(nosDoPalco().map((n) => n.id));
    for (const [id, ref] of cards) if (!vivos.has(id) && id !== 'orq') { ref.tela?.destruir(); ref.card.remove(); cards.delete(id); }
    if (!g) return;
    for (const n0 of nosDoPalco()) {
      const n = noComPos(n0);
      const ref = cards.get(n.id) || montarCard(n);
      const c = ref.card;
      if (estado.maximo !== n.id) { c.style.left = `${n.x}px`; c.style.top = `${n.y}px`; c.style.width = `${n.w}px`; c.style.height = `${n.h}px`; }
      c.className = `card marca-${marcaDe(n) || 'hub'} ${n.grupo ? 'enxame' : ''} ${n.lider ? 'lider' : ''} ${n.estado === 'fila' ? 'fila' : ''} ${n.estado === 'preparando' ? 'preparando' : ''} ${n.estado === 'ativo' ? 'ativo' : ''} ${['erro', 'bloqueado', 'atencao', 'reprovado'].includes(n.estado) ? 'alerta' : ''} ${estado.sel === n.id ? 'selecionado' : ''} ${estado.maximo === n.id ? 'maximo' : ''} ${n.fixo ? 'fixo' : ''}`;
      // O motor do agente pode mudar no mesmo card (cota → reserva, Trocar motor): a logo acompanha.
      const marcaAgora = marcaDe(n);
      if (marcaAgora !== ref.marca) {
        const novo = marcaAgora ? Object.assign(el('img', 'logo'), { src: `marcas/${marcaAgora}.svg`, alt: ALT_MARCA[marcaAgora], width: 16, height: 16 }) : el('span', 'logo vazio');
        ref.logo.replaceWith(novo); ref.logo = novo; ref.marca = marcaAgora;
      }
      ref.pt.className = `ponto ${COR_ESTADO[n.estado] || ''} ${pulsa(n.estado) ? 'pulsa' : ''}`;
      if (ref.assumir) {
        ref.assumir.hidden = !(n.run && n.estado === 'ativo');
        ref.assumir.textContent = t(n.assumido ? 'assumir.devolver' : 'assumir.botao');
        ref.assumir.title = t(n.assumido ? 'assumir.devolverDica' : 'assumir.dica');
        ref.assumir.setAttribute('aria-pressed', String(!!n.assumido));
        c.classList.toggle('assumido', !!n.assumido);
      }
      if (ref.lider) ref.lider.textContent = t('enxame.lider');
      ref.titulo.textContent = tituloDe(n);
      ref.ajuda.setAttribute('aria-label', t('ajuda.botao', { nome: tituloDe(n) }));
      ref.fixar.setAttribute('aria-pressed', String(!!n.fixo));
      ref.fixar.setAttribute('aria-label', t(n.fixo ? 'card.soltar' : 'card.fixar', { nome: tituloDe(n) })); ref.fixar.title = ref.fixar.getAttribute('aria-label');
      ref.sub.textContent = n.id === 'orq' && n.estado === 'ativo' && n.atividade ? n.atividade : (n.id === 'orq' && n.perfilRotulo ? `${n.sub || 'Claude Code'} · ${n.perfilRotulo}` : subDe(n, g));
      ref.sub.title = ref.sub.textContent;
      ref.status.textContent = statusDe(n);
      ref.status.style.color = COR_TEXTO[n.estado] || 'var(--mut)';
      corpoDoCard(ref, n);
    }
  }

  // ---------- maximizar ----------
  function alternarMaximo(id) {
    const ref = cards.get(id);
    if (!ref) return;
    estado.maximo = estado.maximo === id ? null : id;
    if (estado.maximo) {
      const palco = $('#palco');
      const z = estado.zoom;
      ref.card.style.left = `${palco.scrollLeft / z}px`; ref.card.style.top = `${palco.scrollTop / z}px`;
      ref.card.style.width = `${palco.clientWidth / z - 32}px`; ref.card.style.height = `${palco.clientHeight / z - 32}px`;
    }
    render();
    ref.tela?.ajustar(); ref.tela?.focar();
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && estado.maximo && !document.activeElement?.closest('.xterm')) alternarMaximo(estado.maximo); });

  // ---------- arraste (mover pela barra, redimensionar pela alça) ----------
  function iniciarArraste(e, id, modo) {
    if (e.button !== 0 || e.target.closest('button') || estado.maximo === id) return;
    const n = estado.grafo?.nos.find((x) => x.id === id);
    if (!n) return;
    const p = noComPos(n);
    if (p.fixo) return; // fixado: não move nem redimensiona
    estado.arrastando = { id, modo, sx: e.clientX, sy: e.clientY, ox: p.x, oy: p.y, ow: p.w, oh: p.h, moveu: false };
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) { /* ok */ }
  }
  function moverArraste(e) {
    const a = estado.arrastando;
    if (!a) return;
    const dx = (e.clientX - a.sx) / estado.zoom, dy = (e.clientY - a.sy) / estado.zoom;
    if (Math.abs(dx) + Math.abs(dy) > 2) a.moveu = true;
    const atual = { ...(estado.pos[a.id] || {}) };
    if (a.modo === 'mover') Object.assign(atual, { x: Math.max(0, Math.round(a.ox + dx)), y: Math.max(0, Math.round(a.oy + dy)), w: a.ow, h: a.oh });
    else Object.assign(atual, { x: a.ox, y: a.oy, w: Math.max(MIN_W, Math.round(a.ow + dx)), h: Math.max(MIN_H, Math.round(a.oh + dy)) });
    estado.pos[a.id] = atual;
    const ref = cards.get(a.id);
    if (ref) Object.assign(ref.card.style, { left: `${atual.x}px`, top: `${atual.y}px`, width: `${atual.w}px`, height: `${atual.h}px` });
    desenharFios();
  }
  function soltarArraste(e) {
    const a = estado.arrastando;
    estado.arrastando = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch (err) { /* ok */ }
    // Salva na demanda que está na tela (ou '*' sem demanda); o servidor também guarda como padrão do projeto.
    if (a?.moveu) api('api/layout', { method: 'POST', body: JSON.stringify({ slug: estado.grafo?.slug || '*', pos: { [a.id]: estado.pos[a.id] } }) }).catch(() => {});
    if (a?.modo === 'tamanho') cards.get(a.id)?.tela?.ajustar();
    desenharFios();
  }
  const botaoEncerradas = () => { const b = $('#ver-encerradas'); if (b) { b.setAttribute('aria-pressed', String(verEncerradas)); b.classList.toggle('ligado', verEncerradas); } };
  $('#ver-encerradas').onclick = () => { verEncerradas = !verEncerradas; lembrar('ver-encerradas', verEncerradas); botaoEncerradas(); render(); };
  setTimeout(botaoEncerradas, 0);
  $('#reorganizar').onclick = async () => {
    if (!estado.grafo) return;
    estado.pos = {}; estado.maximo = null;
    await api('api/layout', { method: 'POST', body: JSON.stringify({ slug: estado.grafo.slug || '*', pos: {}, reset: true }) }).catch(() => {});
    reconectar();
  };
  const ajustarTerminal = () => { for (const r of cards.values()) r.tela?.ajustar(); };

  // ---------- zoom e panorama ----------
  // O mundo é escalado com transform; a "escala" em volta tem o tamanho já com zoom, para a rolagem bater.
  function aplicarZoom() {
    const z = estado.zoom, tm = estado.tamMundo || { w: 0, h: 0 };
    $('#mundo').style.transform = `scale(${z})`;
    $('#escala').style.width = `${(tm.w + 32) * z}px`; $('#escala').style.height = `${(tm.h + 32) * z}px`;
    $('#zoom-valor').textContent = `${Math.round(z * 100)}%`;
  }
  /** Muda o zoom mantendo fixo o ponto (cx, cy) da tela do palco (padrão: o centro). */
  function zoomPara(novo, cx, cy) {
    const palco = $('#palco');
    const z0 = estado.zoom, z = Math.min(2, Math.max(0.25, novo));
    if (z === z0) return;
    if (cx == null) { cx = palco.clientWidth / 2; cy = palco.clientHeight / 2; }
    const mx = (palco.scrollLeft + cx) / z0, my = (palco.scrollTop + cy) / z0;
    estado.zoom = z; lembrar('zoom', z);
    aplicarZoom();
    palco.scrollLeft = mx * z - cx; palco.scrollTop = my * z - cy;
  }
  $('#zoom-mais').onclick = () => zoomPara(estado.zoom * 1.2);
  $('#zoom-menos').onclick = () => zoomPara(estado.zoom / 1.2);
  $('#zoom-valor').onclick = () => zoomPara(1);
  $('#zoom-ajustar').onclick = () => {
    const palco = $('#palco'), tm = estado.tamMundo;
    if (!tm) return;
    zoomPara(Math.min(1, (palco.clientWidth - 8) / (tm.w + 32), (palco.clientHeight - 8) / (tm.h + 32)));
    palco.scrollLeft = 0; palco.scrollTop = 0;
  };
  $('#palco').addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return; // rolagem normal continua rolando
    e.preventDefault();
    const r = $('#palco').getBoundingClientRect();
    zoomPara(estado.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  // Quando agentes começam a trabalhar fora da vista, a tela afasta até eles caberem (no máximo a 60%). Uma vez por estágio: depois o zoom é do dono.
  const enquadrados = new Set();
  function enquadrarAgentes() {
    const g = estado.grafo, palco = $('#palco');
    const chave = `${g?.slug}/${g?.estagio}/${g?.tentativa}`;
    if (!g?.slug || !palco.clientWidth || estado.arrastando || estado.maximo || enquadrados.has(chave)) return;
    const ativos = nosDoPalco().filter((n) => n.tipo === 'agente' && n.estado === 'ativo' && !n.grupo).map(noComPos);
    if (!ativos.length) return;
    enquadrados.add(chave);
    const z = Math.max(0.6, palco.clientWidth / (Math.max(...ativos.map((n) => n.x + n.w)) + 32));
    if (z < estado.zoom) { zoomPara(z, 0, 0); palco.scrollLeft = 0; }
  }
  // Arrastar o fundo (fora dos cards) move o ambiente inteiro.
  const ehFundo = (alvo) => !alvo.closest('.card') && !alvo.closest('button');
  $('#palco').addEventListener('pointerdown', (e) => {
    if ((e.button !== 0 && e.button !== 1) || !ehFundo(e.target)) return;
    const palco = $('#palco');
    estado.panorama = { x: e.clientX, y: e.clientY, sl: palco.scrollLeft, st: palco.scrollTop };
    palco.classList.add('movendo');
    try { palco.setPointerCapture(e.pointerId); } catch (err) { /* ok */ }
    e.preventDefault();
  });
  $('#palco').addEventListener('pointermove', (e) => {
    const p = estado.panorama;
    if (!p) return;
    const palco = $('#palco');
    palco.scrollLeft = p.sl - (e.clientX - p.x); palco.scrollTop = p.st - (e.clientY - p.y);
  });
  const fimPanorama = (e) => { if (!estado.panorama) return; estado.panorama = null; $('#palco').classList.remove('movendo'); try { $('#palco').releasePointerCapture(e.pointerId); } catch (err) { /* ok */ } };
  $('#palco').addEventListener('pointerup', fimPanorama);
  $('#palco').addEventListener('pointercancel', fimPanorama);

  // ---------- fixar card ----------
  function alternarFixo(id) {
    const n = estado.grafo?.nos.find((x) => x.id === id);
    if (!n) return;
    const p = noComPos(n);
    const novo = { x: p.x, y: p.y, w: p.w, h: p.h, fixo: !p.fixo };
    estado.pos[id] = novo;
    api('api/layout', { method: 'POST', body: JSON.stringify({ slug: estado.grafo?.slug || '*', pos: { [id]: novo } }) }).catch(() => {});
    render();
  }

  // ---------- seleção e inspetor ----------
  function selecionar(id) {
    if (estado.sel === id) return;
    estado.sel = id; estado.detalhe = null; estado.detalheEm = 0;
    render();
  }
  document.querySelectorAll('.abas button').forEach((b) => b.addEventListener('click', () => {
    estado.aba = b.dataset.aba;
    document.querySelectorAll('.abas button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    renderInspetor();
  }));

  // Painel do orquestrador: pendências, o que espera o dono, alertas dos agentes e decisões (só leitura).
  async function carregarOrq() {
    if (Date.now() - (estado.orqPainelEm || 0) < 3000) return;
    estado.orqPainelEm = Date.now();
    try { estado.orqPainel = await api('api/orq/painel'); }
    catch (e) { estado.orqPainel = { erro: e.message }; }
    if (estado.sel === 'orq') renderInspetor();
  }
  const ABAS_ORQ = { terminal: 'pendencias', permissoes: 'vez', resultado: 'alertas', tarefa: 'decisoes' };
  function rotularAbas(ehOrq, p) {
    const conta = { pendencias: p?.pendencias?.length, vez: p?.suaVez?.length, alertas: p?.alertas?.length, decisoes: p?.decisoes?.length };
    document.querySelectorAll('.abas button').forEach((b) => {
      const k = ABAS_ORQ[b.dataset.aba];
      b.textContent = ehOrq ? (conta[k] ? `${t(`orqAba.${k}`)} · ${conta[k]}` : t(`orqAba.${k}`)) : t(`aba.${b.dataset.aba}`);
    });
  }
  const hhmm = (iso) => (iso ? String(iso).slice(11, 16) : '--:--');
  function linhasOrq(p, g) {
    const L = [];
    if (!p) return [el('div', 't-meta', t('carregando'))];
    if (p.erro) return [el('div', 't-erro', p.erro)];
    const aba = ABAS_ORQ[estado.aba] || 'pendencias';
    if (aba === 'pendencias') {
      L.push(el('div', 't-meta', t(`orqp.modo.${p.modo}`)));
      for (const i of p.pendencias) { L.push(el('div', 't-passo', `${i.slug} · ${i.situacao}`)); L.push(el('div', 't-meta', i.instrucao)); }
      if (!p.pendencias.length) L.push(el('div', 't-ok', t('orqp.semPend')));
      L.push(el('div', 't-meta', t('orq.demanda', { slug: g.slug || '—', estado: estadoDe(g.estado), estagio: g.estagio ? etapaDe(g.estagio) : '—', n: g.tentativa })));
      if (g.motivo) L.push(el('div', 't-erro', g.motivo));
      L.push(el('div', 't-meta', t('orq.comandos')));
    } else if (aba === 'vez') {
      for (const i of p.suaVez) {
        if (i.tipo === 'intent') { L.push(el('div', 't-aviso', t('orqp.vez.intent', { slug: i.slug, titulo: i.titulo || i.slug }))); L.push(el('div', 't-meta', t('orqp.vez.intentComo', { arquivo: i.arquivo, origem: i.origem || t('orqp.manual') }))); }
        else if (i.tipo === 'spec') { L.push(el('div', 't-aviso', t('orqp.vez.spec', { slug: i.slug }))); L.push(el('div', 't-meta', t('orqp.vez.specComo', { arquivo: i.arquivo }))); }
        else { L.push(el('div', 't-aviso', t('orqp.vez.entrega', { slug: i.slug, base: i.base }))); L.push(el('div', 't-meta', t('orqp.vez.entregaComo'))); }
      }
      if (!p.suaVez.length) L.push(el('div', 't-ok', t('orqp.semVez')));
    } else if (aba === 'alertas') {
      for (const a of p.alertas) {
        L.push(el('div', a.nivel === 'critico' || a.nivel === 'erro' ? 't-erro' : a.nivel === 'info' ? 't-meta' : 't-aviso', `${hhmm(a.t)}  ${a.agente} (${a.slug})  ${a.codigo}${a.detalhe ? `: ${a.detalhe}` : ''}`));
        if (a.acao) L.push(el('div', 't-meta', `        ${a.acao}`));
      }
      if (!p.alertas.length) L.push(el('div', 't-ok', t('orqp.semAlertas')));
    } else {
      for (const d of p.decisoes) { L.push(el('div', 't-passo', d.titulo)); if (d.texto) L.push(el('div', 't-meta', d.texto)); }
      if (!p.decisoes.length) L.push(el('div', 't-meta', t('orqp.semDecisoes')));
    }
    return L;
  }

  async function carregarDetalhe(n) {
    if (!n?.run || Date.now() - estado.detalheEm < 1500) return;
    estado.detalheEm = Date.now();
    try { estado.detalhe = await api(`api/agente?slug=${encodeURIComponent(estado.slug)}&run=${encodeURIComponent(n.run)}&agente=${encodeURIComponent(n.id)}`); }
    catch (e) { estado.detalhe = { erro: e.message }; }
    renderInspetor();
  }

  // Vídeo e trace do e2e. O <video> é reaproveitado entre renders (a tela re-renderiza a cada tick do SSE;
  // um elemento novo reiniciaria o vídeo).
  const videos = new Map();
  const urlEvidencia = (n, e) => `api/evidencia?slug=${encodeURIComponent(estado.slug)}&run=${encodeURIComponent(n.run)}&agente=${encodeURIComponent(n.id)}&arquivo=${encodeURIComponent(e.arquivo)}&t=${encodeURIComponent(token)}`;
  function blocoEvidencias(n, evs) {
    if (!evs.length) return n.id === 'tester' ? [el('div', 't-meta', t('evid.nenhuma'))] : [];
    const out = [el('div', 't-passo', t('evid.titulo'))];
    for (const e of evs) {
      const href = urlEvidencia(n, e);
      const tam = e.bytes >= 1048576 ? `${(e.bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(e.bytes / 1024))} KB`;
      if (e.tipo === 'video') {
        if (!videos.has(href)) { const v = document.createElement('video'); v.controls = true; v.preload = 'metadata'; v.src = href; v.className = 'evid-video'; videos.set(href, v); }
        out.push(videos.get(href));
        const a = el('a', 'evid-link', t('evid.video', { tam })); a.href = href; a.target = '_blank'; a.rel = 'noopener';
        out.push(a);
      } else {
        const a = el('a', 'evid-link', t('evid.trace', { tam })); a.href = href; a.download = '';
        out.push(a, el('div', 't-meta', t('evid.traceDica')));
      }
    }
    return out;
  }

  function renderInspetor() {
    const g = estado.grafo;
    const n = g?.nos.find((x) => x.id === estado.sel);
    const caixa = $('#insp-conteudo');
    if (!n) { $('#insp-nome').textContent = '—'; caixa.replaceChildren(); return; }
    $('#insp-nome').textContent = tituloDe(n);
    $('#insp-persona').textContent = personaDe(n);
    $('#insp-ponto').className = `ponto ${COR_ESTADO[n.estado] || ''} ${pulsa(n.estado) ? 'pulsa' : ''}`;
    const det = [n.modelo, n.run ? `run ${n.run}` : null, statusDe(n)].filter(Boolean).join(' · ');
    $('#insp-detalhe').textContent = n.id === 'orq' ? t('orq.detalhe', { branch: g.branch, harness: n.sub || 'Claude Code' }) : (det || subDe(n, g));
    const ehAgente = n.tipo === 'agente' && n.run;
    const rodando = ehAgente && n.estado === 'ativo';
    $('#msg-rotulo').textContent = ehAgente ? t('msg.rotulo', { nome: n.titulo }) : t('msg.selecione');
    for (const id of ['#cutucar', '#relancar', '#assumir', '#troca-motor', '#troca-modelo', '#trocar']) $(id).disabled = !rodando;
    $('#assumir').textContent = t(rodando && n.assumido ? 'assumir.devolver' : 'assumir.botao');

    const linhas = [];
    // Orquestrador: as abas viram Pendências / Sua vez / Alertas / Decisões e os botões de agente somem.
    const ehOrq = n.id === 'orq';
    $('#insp-acoes').hidden = ehOrq;
    rotularAbas(ehOrq, estado.orqPainel);
    if (ehOrq) {
      carregarOrq();
      caixa.replaceChildren(...linhasOrq(estado.orqPainel, g));
      return;
    }
    if (n.tipo === 'hub') {
      for (const h of g.historico) linhas.push(el('div', `t-${h.resultado === 'pass' ? 'ok' : h.resultado === 'fail' ? 'aviso' : 'erro'}`, `${h.inicio ? new Date(h.inicio).toLocaleTimeString('pt-BR', { hour12: false }) : ''}  ${h.estagio} ${h.tentativa} · ${h.resultado} · ${h.motivo}`));
      caixa.replaceChildren(...(linhas.length ? linhas : [el('div', 't-meta', t('hub.semEstagios'))]));
      return;
    }
    if (!n.run) { caixa.replaceChildren(el('div', 't-meta', t('sessao.naoRodou'))); return; }
    carregarDetalhe(n);
    const d = estado.detalhe;
    if (!d) { caixa.replaceChildren(el('div', 't-meta', t('carregando'))); return; }
    if (d.erro) { caixa.replaceChildren(el('div', 't-erro', d.erro)); return; }
    if (estado.aba === 'terminal') { for (const l of d.linhas) linhas.push(el('div', `t-${l.tipo}`, l.t)); if (rodando) linhas.push(el('span', 'cursor', '▍')); }
    else if (estado.aba === 'permissoes') { for (const p of d.permissoes) linhas.push(el('div', p.decisao === 'negar' ? 't-negado' : 't-permitido', `${p.t}  ${p.decisao === 'negar' ? t('perm.negado') : t('perm.permitido')}  ${p.regra}\n          ${p.alvo}`)); if (!linhas.length) linhas.push(el('div', 't-meta', t('perm.nenhum'))); }
    else if (estado.aba === 'resultado') { linhas.push(...blocoEvidencias(n, d.evidencias || [])); let txt = d.resultado || t('resultado.vazio'); try { txt = JSON.stringify(JSON.parse(d.resultado), null, 2); } catch (e) { /* mostra cru */ } linhas.push(el('pre', '', txt)); }
    else { linhas.push(el('pre', '', d.prompt || '—')); }
    const noFim = caixa.scrollTop + caixa.clientHeight >= caixa.scrollHeight - 20;
    caixa.replaceChildren(...linhas);
    if (noFim && estado.aba === 'terminal') caixa.scrollTop = caixa.scrollHeight;
  }

  const avisar = (t) => { $('#acoes-aviso').textContent = t; setTimeout(() => { if ($('#acoes-aviso').textContent === t) $('#acoes-aviso').textContent = ''; }, 5000); };
  const controle = async (acao, texto, extra = {}) => {
    const n = estado.grafo?.nos.find((x) => x.id === estado.sel);
    if (!n?.run) return;
    try { await api('api/controle', { method: 'POST', body: JSON.stringify({ slug: estado.slug, run: n.run, agente: n.id, acao, texto, ...extra }) }); avisar(t(acao === 'mensagem' ? 'aviso.mensagem' : acao === 'cutucar' ? 'aviso.cutucar' : acao === 'trocar' ? 'aviso.trocar' : 'aviso.relancar', extra)); }
    catch (e) { avisar(t('aviso.erro', { msg: e.message })); }
  };
  $('#insp-acoes').addEventListener('submit', (e) => e.preventDefault()); // a mensagem agora vai pela caixa do card
  $('#cutucar').onclick = () => controle('cutucar');
  async function alternarAssumido(id) {
    const n = estado.grafo?.nos.find((x) => x.id === id);
    if (!n?.run) return;
    const acao = n.assumido ? 'devolver' : 'assumir';
    try {
      await api('api/controle', { method: 'POST', body: JSON.stringify({ slug: estado.slug, run: n.run, agente: n.id, acao }) });
      n.assumido = !n.assumido; n.statusChave = n.assumido ? 'assumido' : 'ativo';
      notificar({ titulo: t(acao === 'assumir' ? 'assumir.ok' : 'assumir.devolvido', { nome: n.titulo }), texto: '', marca: null, tipo: 'info' });
      render();
    } catch (e) { notificar({ titulo: t('aviso.erro', { msg: e.message }), texto: '', marca: null, tipo: 'erro' }); }
  }
  $('#assumir').onclick = () => alternarAssumido(estado.sel);
  $('#relancar').onclick = () => controle('relancar');
  // Trocar motor/modelo deste agente (cota acabou, modelo não rende): a mesma tarefa recomeça numa sessão nova no escolhido.
  let modelosTroca = null;
  const listarModelosTroca = async () => {
    try { modelosTroca = modelosTroca || (await api('api/time?modelos=1')).disponiveis || {}; } catch (e) { modelosTroca = {}; }
    $('#troca-modelos').replaceChildren(...(modelosTroca[$('#troca-motor').value] || []).slice(0, 400).map((m) => Object.assign(el('option', '', nomeModelo(m)), { value: m, label: nomeModelo(m) })));
  };
  // A lista de motores vem do servidor (nada fixo aqui): preenche o seletor de troca assim que a tela abre.
  api('api/time').then((cfg) => { for (const m of cfg.motores) NOMES_MOTOR[m] = cfg.infoMotores?.[m]?.nome || m; preencherMotores(cfg); }).catch(() => {});
  $('#troca-modelo').addEventListener('focus', listarModelosTroca);
  $('#troca-motor').addEventListener('change', () => { $('#troca-modelo').value = ''; listarModelosTroca(); });
  $('#trocar').onclick = () => controle('trocar', '', { motor: $('#troca-motor').value, modelo: $('#troca-modelo').value.trim() || null });

  // ---------- monitor da máquina (ícone no topo, estilo htop) ----------
  {
    const botao = $('#monitor'); const painel = $('#monitor-painel');
    let timer = null;
    const atualizar = async () => {
      try { window.Monitor.desenhar(painel, await api('api/sistema'), { host: 'Host', carga: t('monitor.carga'), tarefas: t('monitor.tarefas'), ligado: t('monitor.ligado'), mem: t('monitor.mem'), swap: t('monitor.swap'), disco: t('monitor.disco'), proc: t('monitor.proc') }); }
      catch (e) { painel.replaceChildren(el('div', 't-erro', `${t('monitor.erro')}: ${e.message}`)); }
    };
    const fechar = () => { painel.hidden = true; botao.setAttribute('aria-expanded', 'false'); clearInterval(timer); timer = null; };
    botao?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!painel.hidden) { fechar(); return; }
      painel.hidden = false; botao.setAttribute('aria-expanded', 'true');
      if (!painel.firstChild) painel.append(el('div', 't-meta', t('carregando')));
      atualizar(); timer = setInterval(atualizar, 2000);
    });
    document.addEventListener('click', (e) => { if (!painel.hidden && !painel.contains(e.target)) fechar(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !painel.hidden) fechar(); });
  }

  // ---------- listas, topo e rodapé ----------
  const badgeEstado = (e) => el('span', `badge-estado e-${e || 'x'}`, estadoDe(e));
  const escolherDemanda = (d) => { estado.slug = d.slug; lembrar('slug', d.slug); estado.pos = {}; estado.sel = 'orq'; estado.manualAte = Date.now() + 15 * 60000; estado.vivasNaEscolha = null; reconectar(); };
  const quando = (iso) => {
    const d = new Date(iso || '');
    if (Number.isNaN(d.getTime())) return '';
    const hoje = new Date().toDateString() === d.toDateString();
    return hoje ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString([], { day: '2-digit', month: 'short' });
  };
  function itemDemanda(d, { comData = false } = {}) {
    const b = el('button', 'item-demanda'); b.type = 'button';
    b.setAttribute('aria-current', String(d.slug === estado.slug));
    b.append(el('span', 'nome', d.slug));
    if (comData && quando(d.atualizado)) b.append(el('span', 'data', quando(d.atualizado)));
    b.append(badgeEstado(d.estado));
    b.onclick = () => { escolherDemanda(d); fecharPainelDemandas(); };
    return b;
  }
  function renderPainelDemandas() {
    const filtro = $('#busca-demandas').value.trim().toLowerCase();
    const lista = estado.demandas.filter((d) => !filtro || d.slug.toLowerCase().includes(filtro))
      .sort((a, c) => String(c.atualizado || '').localeCompare(String(a.atualizado || '')));
    const grupos = [['dem.andamento', lista.filter((d) => d.estado !== 'concluido')], ['dem.concluidas', lista.filter((d) => d.estado === 'concluido')]];
    const partes = [];
    // F9: as demandas em voo lado a lado (estágio e agentes de cada uma), antes das listas.
    const emVoo = lista.filter((d) => d.emVoo);
    if (emVoo.length) {
      const cab = el('div', 'pd-grupo'); cab.append(el('span', '', t('dem.emVoo')), el('span', 'contagem', String(emVoo.length)));
      const faixa = el('div', 'em-voo'); faixa.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin:0 2px 6px';
      for (const d of emVoo) {
        const c = itemDemanda(d); c.classList.add('em-voo-cartao'); c.style.cssText = 'flex:1 1 140px;width:auto;flex-direction:column;align-items:flex-start;gap:2px';
        c.append(el('span', 'data', `${etapaDe(d.estagio)} · ${d.agentes || 0} ${t('dem.agentes')}`));
        faixa.append(c);
      }
      partes.push(cab, faixa);
    }
    for (const [chave, itens] of grupos) {
      if (!itens.length) continue;
      const cab = el('div', 'pd-grupo'); cab.append(el('span', '', t(chave)), el('span', 'contagem', String(itens.length)));
      partes.push(cab, ...itens.map((d) => itemDemanda(d, { comData: true })));
    }
    if (!partes.length) partes.push(el('p', 'pd-vazio', t(filtro ? 'dem.semResultado' : 'dem.nenhuma')));
    $('#lista-painel-demandas').replaceChildren(...partes);
  }
  function abrirPainelDemandas() {
    const p = $('#painel-demandas');
    const r = $('#esquerda').getBoundingClientRect();
    p.style.left = `${Math.round(r.right + 8)}px`;
    p.style.top = `${Math.round(Math.max(r.top + 8, $('#seletor-demanda').getBoundingClientRect().top - 8))}px`;
    p.hidden = false;
    $('#seletor-demanda').setAttribute('aria-expanded', 'true');
    renderPainelDemandas();
    $('#busca-demandas').focus();
  }
  function fecharPainelDemandas(devolverFoco = false) {
    const p = $('#painel-demandas');
    if (p.hidden) return;
    p.hidden = true;
    $('#busca-demandas').value = '';
    $('#seletor-demanda').setAttribute('aria-expanded', 'false');
    if (devolverFoco) $('#seletor-demanda').focus();
  }
  $('#seletor-demanda').onclick = () => ($('#painel-demandas').hidden ? abrirPainelDemandas() : fecharPainelDemandas());
  $('#fechar-painel-demandas').onclick = () => fecharPainelDemandas(true);
  $('#busca-demandas').addEventListener('input', renderPainelDemandas);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#painel-demandas').hidden) fecharPainelDemandas(true); });
  document.addEventListener('pointerdown', (e) => { if (!$('#painel-demandas').hidden && !e.target.closest('#painel-demandas, #seletor-demanda')) fecharPainelDemandas(); });

  function renderListas() {
    const g = estado.grafo;
    // Lateral enxuta: só o seletor com a demanda atual (ou a mais recente). Todas as outras ficam no painel ao lado.
    const recentes = [...estado.demandas].sort((a, c) => String(c.atualizado || '').localeCompare(String(a.atualizado || '')));
    const atual = estado.demandas.find((d) => d.slug === estado.slug) || recentes[0];
    const sel = $('#seletor-demanda');
    const seta = '<svg class="seta" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
    sel.innerHTML = seta;
    sel.prepend(el('span', 'nome', atual?.slug || t('dem.nenhuma')), ...(atual ? [badgeEstado(atual.estado)] : []), el('span', 'contagem', String(estado.demandas.length)));
    sel.title = t('dem.abrir');
    $('#lista-demandas').replaceChildren();
    if (!$('#painel-demandas').hidden) renderPainelDemandas();
    const todos = (g?.nos || []).filter((n) => n.tipo !== 'papel'); // os cards permanentes do time não são sessões
    // Qualidade, produto e arquiteto trabalham no card permanente, sem card de sessão: entram na lista enquanto trabalham.
    const papeis = (g?.nos || []).filter((n) => n.tipo === 'papel' && n.estado === 'ativo' && !todos.some((x) => x.papel === n.papel && x.estado === 'ativo'));
    const vivos = new Set([...todos, ...papeis].map((n) => n.id));
    for (const k of avatares.keys()) if (!vivos.has(k.split('|')[1])) avatares.delete(k);
    // A lateral segue o palco: agentes que já terminaram saem da lista (ficam a um clique, em "N encerradas").
    const sessoes = nosDoPalco().filter((n) => n.tipo !== 'papel');
    const nos = [...sessoes, ...papeis];
    const ocultas = todos.length - sessoes.length;
    const maisEncerradas = [];
    if (ocultas > 0) {
      const m = el('button', 'sessoes-encerradas', t('lateral.encerradas', { n: ocultas }));
      m.type = 'button';
      m.onclick = () => $('#ver-encerradas')?.click();
      maisEncerradas.push(m);
    }
    $('#lista-sessoes').replaceChildren(...nos.map((n) => {
      const b = el('button', ''); b.type = 'button';
      b.setAttribute('aria-current', String(n.id === estado.sel));
      b.append(avatarDe(n), el('span', 'nome', tituloDe(n)), el('span', 'motor', n.motor));
      b.onclick = () => selecionar(n.id);
      return b;
    }), ...maisEncerradas);
    // Lateral recolhida: só os avatares (maiores), clicáveis para selecionar a sessão.
    $('#trilho-pontos').replaceChildren(...nos.map((n) => {
      const b = el('button', 'trilho-avatar'); b.type = 'button';
      b.setAttribute('aria-label', `${tituloDe(n)}: ${statusDe(n)}`); b.setAttribute('aria-current', String(n.id === estado.sel));
      b.append(avatarDe(n, 'trilho')); b.onclick = () => selecionar(n.id);
      return b;
    }));
  }

  const CHIP = { rodando: '', aguardando_aprovacao: 'espera', aguardando_infra: 'espera', concluido: 'ok', bloqueado: 'alerta', esgotado: 'alerta' };
  // F3: de quem é a vez. "aguardando aprovação" é o gate do orquestrador; o dono só é chamado quando o orquestrador
  // para no prompt esperando resposta. Aí o botão "Aguardando você" pisca e leva ao terminal dele.
  let vezAtual = null;
  function renderVez(v) {
    const antes = vezAtual?.vez;
    vezAtual = v;
    const b = $('#vez-voce');
    if (b) { b.hidden = v?.vez !== 'voce'; b.title = v?.motivo || ''; }
    if (v?.vez === 'voce' && antes && antes !== 'voce') { notificar({ titulo: t('vez.notifTitulo'), texto: t('vez.notifTexto'), marca: 'claude', tipo: 'info' }); tocar('fim'); }
    renderTopo();
  }
  $('#vez-voce')?.addEventListener('click', () => {
    selecionar('orq');
    const ref = cards.get('orq');
    ref?.card?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    setTimeout(() => ref?.tela?.focar?.(), 150);
  });
  // Plano da demanda: buscado com o token no header (na URL ele vazaria pelo Referer) e mostrado num iframe sem permissões
  // (sandbox vazio: sem script, sem formulário, sem navegação do topo). O HTML é escrito por agente: é dado, nunca da página.
  async function abrirPlano(slug) {
    try {
      const r = await fetch(`api/plano/${encodeURIComponent(slug)}`, { headers: { 'x-estudio-token': token } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const html = await r.text();
      const dlg = el('dialog', 'dialogo-plano');
      const fechar = el('button', 'botao-plano', t('plano.fechar'));
      fechar.type = 'button';
      fechar.onclick = () => dlg.close();
      const quadro = document.createElement('iframe');
      quadro.setAttribute('sandbox', '');
      quadro.setAttribute('referrerpolicy', 'no-referrer');
      quadro.title = `${t('plano.botao')} · ${slug}`;
      quadro.style.cssText = 'width:min(1000px,92vw);height:78vh;border:0;background:#fff;display:block';
      quadro.srcdoc = html;
      dlg.append(fechar, quadro);
      dlg.addEventListener('close', () => dlg.remove());
      document.body.append(dlg);
      dlg.showModal();
    } catch (e) { notificar({ titulo: t('plano.botao'), texto: String(e.message || e), marca: 'claude', tipo: 'erro' }); }
  }
  function renderTopo() {
    const g = estado.grafo;
    $('#slug').textContent = g?.slug || '—'; $('#slug').title = g?.slug || '';
    const chip = $('#chip-estado');
    chip.className = `chip ${CHIP[g?.estado] || ''}`;
    chip.textContent = !g || !g.slug ? t('chip.semDemanda') : (g.estado === 'concluido' && !g.entrega && ausente?.merge && !ausente?.parado) ? t('chip.entregando') : g.estado === 'rodando' ? t('chip.rodando', { estagio: etapaDe(g.estagio), n: g.tentativa }) : g.estado === 'aguardando_aprovacao' ? t(vezAtual?.vez === 'voce' ? 'chip.aguardandoVoce' : 'chip.orqRevisando') : estadoDe(g.estado);
    // Fase em curso (só demanda por fases) e botão do plano (só com plano.html; abre numa aba, só leitura, sem script).
    if (g?.fase && g.estado === 'rodando') chip.textContent += ` · ${t('plano.fase', { n: g.fase })}`;
    const botaoPlano = $('#plano-demanda');
    if (botaoPlano) {
      botaoPlano.hidden = !g?.slug || !g.temPlano;
      botaoPlano.onclick = () => { if (g?.slug) abrirPlano(g.slug); };
    }
    const r = $('#rodape');
    if (!g) { r.replaceChildren(); return; }
    if (!g.slug) { r.replaceChildren(el('span', 'mut', t('rodape.vazio'))); return; }
    const feitas = new Set(g.historico.filter((h) => h.resultado === 'pass').map((h) => h.estagio));
    const itens = [el('span', 'mut', t('rodape.pipeline'))];
    g.estagios.forEach((e, i) => {
      // Trilha de etapas (stepper): marcador + nome; a linha entre etapas fica verde quando a anterior terminou.
      const fase = e === g.estagio && g.estado !== 'concluido' ? 'atual' : feitas.has(e) || g.estado === 'concluido' ? 'feita' : 'pendente';
      if (i) itens.push(el('span', `liga ${fase === 'pendente' ? '' : 'cheia'}`));
      const etapa = el('span', `etapa ${fase}`);
      const marca = el('span', 'marca-etapa', fase === 'feita' ? '✓' : '');
      marca.setAttribute('aria-hidden', 'true');
      etapa.append(marca, el('span', 'nome-etapa', etapaDe(e)));
      itens.push(etapa);
    });
    itens.push(el('div', 'cresce'));
    const inicio = g.historico[0]?.inicio;
    const fim = g.estado === 'concluido' ? g.atualizado : new Date().toISOString();
    const min = inicio ? Math.max(0, Math.round((new Date(fim) - new Date(inicio)) / 60000)) : 0;
    itens.push(el('span', 'mut', [inicio ? t('rodape.inicio', { hora: new Date(inicio).toLocaleTimeString(window.I18N.locale, { hour: '2-digit', minute: '2-digit' }), min }) : t('rodape.semEstagios'), t('rodape.retornos', { n: g.historico.filter((h) => h.resultado !== 'pass').length }), t('rodape.branch', { b: g.branch })].join(' · ')));
    r.replaceChildren(...itens);
  }

  // ---------- avatares das sessões (pixel, desenhados aqui) ----------
  // Os mesmos personagens do site: mascote do Claude Code, arco do Antigravity, bloco do OpenCode e hexágono do Codex; o hub é a batuta.
  // Um canvas de 44 px por sessão, reaproveitado entre atualizações. Cada um tem o seu relógio: olha para os lados,
  // pisca e, de vez em quando, pula, acena ou se inclina. Trabalhando, balança mais rápido.
  const avatares = new Map();
  const semMovimento = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const entreN = (a, b) => a + Math.random() * (b - a);
  const TERRA = '#D97757', TERRA_L = '#EB9675', TERRA_S = '#B85F40', OLHO = '#1c070b', LUZ = '#fff6df';
  const RAMPA = ['#345cf0', '#327cf6', '#2ca0ec', '#2abea0', '#76ce52', '#ecd03e', '#f6a83a', '#f2763a', '#e84c40', '#d63856'];
  // Arco do Antigravity numa grade de 17 x 19 (pixel de 2): a mesma forma do site, amostrada.
  const noArco = (ux, uy) => {
    if (ux < 0 || uy < 0 || ux > 16 || uy > 18) return false;
    const x = ux * 46 / 16, y = uy * 51 / 18, dx = Math.abs(x - 23), v = y / 51;
    let hw = 10 + 14 * Math.pow(v, 0.72);
    if (y < 12) hw = Math.min(hw, Math.sqrt(Math.max(0, 169 - (12 - y) * (12 - y))) + 1.5);
    if (dx > hw) return false;
    return !(y >= 29 && dx < 2 + 9 * Math.pow((y - 29) / 23, 0.7));
  };
  const DESENHOS = {
    claude(g, q, s) {
      const x = 4 + s.dx, y = 9 + s.dy;
      q(x + 6, y + 3, 24, 15, TERRA); q(x + 6, y + 3, 24, 2, TERRA_L); q(x + 6, y + 16, 24, 2, TERRA_S); q(x + 28, y + 5, 2, 11, '#C96B4B');
      q(x, y + 9, 6, 6, TERRA); q(x, y + 9, 6, 1, TERRA_L); q(x, y + 14, 6, 1, TERRA_S);
      const by = y + 9 - s.braco;
      q(x + 30, by, 6, 6, TERRA); q(x + 30, by, 6, 1, TERRA_L); q(x + 30, by + 5, 6, 1, TERRA_S);
      [9, 13, 20, 24].forEach((lx, i) => { const sobe = s.passo && i % 2 === s.passo - 1 ? 1 : 0; q(x + lx, y + 18, 3, 6 - sobe, TERRA); q(x + lx, y + 22 - sobe, 3, 2, TERRA_S); });
      for (const ex of [12, 22]) {
        if (s.pisca) q(x + ex, y + 9, 3, 1, OLHO);
        else { q(x + ex + s.ox, y + 6 + s.oy, 3, 6, OLHO); q(x + ex + s.ox + (s.ox > 0 ? 2 : 0), y + 6 + s.oy, 1, 2, LUZ); }
      }
    },
    antigravity(g, q, s) {
      const x = 5 + s.dx, y = 4 + s.dy;
      for (let uy = 0; uy < 19; uy++) for (let ux = 0; ux < 17; ux++) {
        if (!noArco(ux, uy)) continue;
        const borda = !noArco(ux - 1, uy) || !noArco(ux + 1, uy) || !noArco(ux, uy - 1);
        q(x + ux * 2, y + uy * 2, 2, 2, RAMPA[Math.min(9, Math.floor(ux * 10 / 17))]);
        if (borda) q(x + ux * 2, y + uy * 2, 2, 2, 'rgba(26, 8, 22, .45)');
      }
      q(x + 10, y + 4, 4, 2, 'rgba(255, 255, 255, .5)');
      for (const ex of [12, 20]) {
        if (s.pisca) q(x + ex, y + 12, 3, 1, OLHO);
        else { q(x + ex + s.ox, y + 9 + s.oy, 3, 5, OLHO); q(x + ex + s.ox + (s.ox > 0 ? 2 : 0), y + 9 + s.oy, 1, 2, LUZ); }
      }
    },
    opencode(g, q, s) {
      const x = 8 + s.dx, y = 4 + s.dy;
      q(x, y, 28, 36, '#0b0808'); q(x + 1, y + 1, 26, 34, '#151111'); q(x + 1, y + 1, 26, 1, '#2c2525');
      q(x + 4, y + 4, 20, 28, '#f3ece0'); q(x + 22, y + 4, 2, 28, '#cfc6b4'); q(x + 4, y + 30, 20, 2, '#cfc6b4'); q(x + 4, y + 4, 20, 1, '#fff');
      q(x + 8, y + 8, 12, 8, '#151111'); q(x + 8, y + 16, 12, 12, '#5a5858'); q(x + 8, y + 16, 12, 1, '#757272'); q(x + 18, y + 17, 2, 11, '#4a4848');
      for (const ex of [10, 15]) {
        if (s.pisca) q(x + ex, y + 12, 3, 1, LUZ);
        else { q(x + ex + s.ox, y + 10 + s.oy, 3, 4, LUZ); q(x + ex + s.ox + (s.ox > 0 ? 2 : 0), y + 11 + s.oy, 1, 2, '#151111'); }
      }
    },
    // Codex: o hexágono da marca, com olhos.
    codex(g, q, s) {
      const x = 6 + s.dx, y = 5 + s.dy;
      const meia = (l) => Math.min(16, 4 + 2 * Math.min(l, 16 - l)); // meia largura de cada faixa de 2 px
      for (let l = 0; l < 17; l++) { const m = meia(l); q(x + 16 - m, y + l * 2, m * 2, 2, '#0c7a60'); if (l > 0 && l < 16) q(x + 18 - m, y + l * 2, m * 2 - 4, 2, l < 3 ? '#3cc49f' : '#10a37f'); }
      for (const ex of [10, 19]) {
        if (s.pisca) q(x + ex, y + 18, 3, 1, LUZ);
        else { q(x + ex + s.ox, y + 14 + s.oy, 3, 6, LUZ); q(x + ex + s.ox + (s.ox > 0 ? 2 : 0), y + 15 + s.oy, 1, 3, OLHO); }
      }
    },
    hub(g, q, s) {
      const x = 6 + s.dx, y = 6 + s.dy;
      q(x + 2, y, 28, 32, '#1c070b'); q(x, y + 2, 32, 28, '#1c070b'); q(x + 2, y + 1, 28, 1, '#3a1119');
      // A batuta marca o tempo: gira em torno do cabo. Da ponta saem notas, que sobem e somem.
      const a = -Math.PI / 4 + s.giro, cx = x + 9, cy = y + 23;
      if (s.notas) {
        const px = cx + Math.cos(a) * 19, py = cy + Math.sin(a) * 19;
        for (let i = 0; i < 2; i++) {
          const p = (s.t * 0.42 + i * 0.5) % 1;
          const nx = Math.round(px + (i ? 3 : -5) + Math.sin(p * 6.3 + i * 2) * 2), ny = Math.round(py - 2 - p * 11);
          g.globalAlpha = p < 0.15 ? p / 0.15 : Math.max(0, 1 - (p - 0.45) / 0.55);
          const c = i ? '#d4a24c' : '#f3ece0';
          q(nx, ny, 2, 2, c); q(nx + 2, ny - 5, 1, 6, c); q(nx + 3, ny - 5, 2, 1, c); q(nx + 4, ny - 4, 1, 2, c);
        }
        g.globalAlpha = 1;
      }
      for (let i = 0; i < 20; i++) { const cabo = i < 6; q(Math.round(cx + Math.cos(a) * i) - (cabo ? 1 : 0), Math.round(cy + Math.sin(a) * i) - (cabo ? 1 : 0), cabo ? 4 : 2, cabo ? 4 : 2, cabo ? '#d4a24c' : '#f3ece0'); }
    },
  };
  function novoAvatar(tipo) {
    const cv = el('canvas'); cv.width = 44; cv.height = 44; cv.setAttribute('aria-hidden', 'true');
    return { cv, g: cv.getContext('2d'), tipo, ritmo: 'normal', fase: Math.random() * 10, ox: 0, oy: 0, olhar: entreN(0.5, 2.5), piscar: entreN(1, 4), pisca: 0, acao: null, fimAcao: 0, proxima: entreN(2, 7), ultimo: '' };
  }
  function desenharAvatar(a, t, dt) {
    const trabalha = a.ritmo === 'rapido';
    if (!semMovimento) {
      a.olhar -= dt; a.piscar -= dt; a.proxima -= dt; a.pisca = Math.max(0, a.pisca - dt);
      if (a.olhar <= 0) { a.ox = Math.round(entreN(-1.4, 1.4)); a.oy = Math.round(entreN(-1.2, 1.2)); a.olhar = entreN(0.7, trabalha ? 1.8 : 3.6); }
      if (a.piscar <= 0) { a.pisca = 0.14; a.piscar = entreN(2.2, 6); }
      if (a.acao && t > a.fimAcao) a.acao = null;
      if (a.proxima <= 0) { a.acao = ['pulo', 'aceno', 'inclina', 'passos'][Math.floor(Math.random() * 4)]; a.fimAcao = t + entreN(0.8, 1.5); a.proxima = entreN(trabalha ? 2.5 : 4, trabalha ? 6 : 11); }
    }
    const tt = t + a.fase; const hz = trabalha ? 4 : a.ritmo === 'calmo' ? 0.5 : 0.9;
    const s = { ox: a.ox, oy: a.oy, pisca: a.pisca > 0, dx: 0, dy: semMovimento ? 0 : (Math.floor(tt * hz) % 2 ? -1 : 0), braco: 0, passo: 0, t: tt, notas: !semMovimento && (a.fixo || trabalha), giro: semMovimento ? 0 : Math.sin(tt * (trabalha ? 6 : 2)) * (trabalha ? 0.32 : 0.12) };
    if (a.acao === 'pulo') s.dy = -Math.round(Math.abs(Math.sin((a.fimAcao - t) * 7)) * 3);
    else if (a.acao === 'aceno') { s.braco = 4 + (Math.floor(tt * 7) % 2) * 2; s.giro += 0.3; }
    else if (a.acao === 'inclina') s.dx = Math.round(Math.sin((a.fimAcao - t) * 5) * 2);
    else if (a.acao === 'passos') { s.passo = 1 + (Math.floor(tt * 6) % 2); s.dx = s.passo === 1 ? -1 : 1; }
    const chave = `${s.ox},${s.oy},${s.pisca},${s.dx},${s.dy},${s.braco},${s.passo},${s.giro.toFixed(2)},${s.notas ? Math.floor(tt * 12) : ''}`;
    if (chave === a.ultimo) return;
    a.ultimo = chave;
    a.g.clearRect(0, 0, 44, 44);
    const q = (x, y, w, h, c) => { a.g.fillStyle = c; a.g.fillRect(x, y, w, h); };
    if (!a.fixo) q(12, 40, 20, 2, 'rgba(0, 0, 0, .28)');
    (DESENHOS[a.tipo] || DESENHOS.hub)(a.g, q, s);
  }
  // Só se mexe quem está trabalhando ou pensando (e a batuta do topo enquanto alguém trabalha). Parado, bloqueado, com
  // falha, entregue ou ocioso fica no último quadro. Sem ninguém animando, o laço não pede quadro: render() o acorda.
  let relogioAvatar = 0, lacoAvatar = 0;
  const animando = () => [...avatares.values()].filter((a) => a.anima && a.cv.isConnected);
  function animarAvatares(agora) {
    lacoAvatar = 0;
    const vivos = animando();
    if (!vivos.length || document.hidden) return;
    lacoAvatar = requestAnimationFrame(animarAvatares);
    if (agora - relogioAvatar < 80) return; // ~12 quadros por segundo: passo de pixel art
    const dt = Math.min(0.25, (agora - relogioAvatar) / 1000); relogioAvatar = agora;
    for (const a of vivos) desenharAvatar(a, agora / 1000, dt);
    if (logoBatuta) desenharAvatar(logoBatuta, agora / 1000, dt);
  }
  function acordarAvatares() {
    if (semMovimento || lacoAvatar || document.hidden || !animando().length) return;
    relogioAvatar = performance.now() - 80; // sem salto de tempo acumulado enquanto dormia
    lacoAvatar = requestAnimationFrame(animarAvatares);
  }
  document.addEventListener('visibilitychange', acordarAvatares);
  // Logo do topo: a mesma batuta, sempre soltando notas. Fica fora do mapa, que é limpo junto com as sessões.
  let logoBatuta = null;
  {
    const lugar = $('#logo-batuta');
    if (lugar) {
      logoBatuta = novoAvatar('hub'); logoBatuta.fixo = true; logoBatuta.proxima = Infinity;
      lugar.replaceChildren(logoBatuta.cv);
      desenharAvatar(logoBatuta, performance.now() / 1000, 0);
    }
  }
  const ritmoDe = (estadoNo) => (estadoNo === 'ativo' ? 'rapido' : ['ok', 'concluido'].includes(estadoNo) ? 'calmo' : 'normal');
  function avatarDe(n, onde = 'lista') {
    const chave = `${onde}|${n.id}`;
    const tipo = marcaDe(n) || 'hub';
    let a = avatares.get(chave);
    if (!a || a.tipo !== tipo) {
      a = novoAvatar(tipo);
      a.caixa = el('span', 'avatar'); a.caixa.append(a.cv, el('span', 'status'));
      avatares.set(chave, a);
      desenharAvatar(a, performance.now() / 1000, 0);
    }
    a.ritmo = ritmoDe(n.estado);
    a.anima = n.estado === 'ativo' || n.estado === 'aprovando';
    a.caixa.dataset.estado = n.estado;
    a.caixa.title = `${tituloDe(n)}: ${statusDe(n)}`;
    return a.caixa;
  }

  // ---------- indicador "ao vivo" (demanda rodando agora, quando não é a que está na tela) ----------
  function renderAoVivo(vendo) {
    const b = $('#ao-vivo-demanda');
    if (!b) return;
    const v = estado.viva;
    const o = estado.orqInfo;
    if ((!v || v.slug === vendo) && o?.ocupado) {
      // Nada rodando no pipeline (ou é a demanda da tela), mas o orquestrador está trabalhando: mostra o quê.
      b.hidden = false;
      $('#ao-vivo-texto').textContent = t('vivo.orq', { atividade: o.atividade || t('status.ativo') });
      b.title = o.atividade || '';
      b.onclick = () => selecionar('orq');
      return;
    }
    b.hidden = !v || v.slug === vendo;
    if (b.hidden) return;
    $('#ao-vivo-texto').textContent = t('vivo.chip', { slug: v.slug, etapa: etapaDe(v.estagio) });
    b.title = t('vivo.dica');
    b.onclick = () => { estado.slug = v.slug; lembrar('slug', v.slug); estado.pos = {}; estado.sel = 'orq'; estado.manualAte = 0; reconectar(); };
  }

  // ---------- modo ausente ----------
  let ausente = null;
  let confirmandoAusente = false;
  function renderAusente() {
    const b = $('#ausente');
    if (!b) return;
    const ligado = !!ausente;
    b.setAttribute('aria-pressed', String(ligado));
    b.classList.toggle('ligado', ligado);
    b.classList.toggle('parado', !!ausente?.parado);
    b.classList.toggle('confirmando', confirmandoAusente);
    const base = estado.grafo?.base || 'dev';
    $('#ausente-texto').textContent = confirmandoAusente ? t(ligado ? 'ausente.confirmarSair' : 'ausente.confirmarCurto') : !ligado ? t('ausente.off') : ausente.parado ? t('ausente.parado') : t(ausente.merge ? 'ausente.on' : 'ausente.onSemMerge', { base });
    b.title = ausente?.parado ? t('ausente.parouPor', { motivo: ausente.parado.motivo }) : confirmandoAusente ? t('ausente.confirmar') : t('ausente.dica');
  }
  // ---------- modo livre (chave na barra de cima) ----------
  // Estúdio aberto antes desta versão não manda o estado: a chave fica escondida em vez de mostrar o que não sabe.
  function renderLivre(livre) {
    const b = $('#livre');
    if (!b) return;
    b.hidden = typeof livre !== 'boolean';
    b.setAttribute('aria-checked', String(livre === true));
    b.title = t(livre ? 'livre.dicaLigado' : 'livre.dicaDesligado');
  }
  // Painel "Time": motor e modelo por papel (grava no team.json; vale da próxima sessão em diante).
  // Nomes dos motores vêm do servidor (configTime.infoMotores): a lista de motores existe em um lugar só.
  const NOMES_MOTOR = {};
  // O nome que a própria ferramenta dá a cada modelo ("DeepSeek V4.1 Flash 1214"); o id continua no valor e na dica.
  let NOMES_MODELO = {};
  const APELIDOS_CLAUDE = ['opus', 'sonnet', 'haiku', 'fable'];
  const guardarNomes = (disponiveis) => { if (disponiveis?.nomes) NOMES_MODELO = Object.assign({}, ...Object.values(disponiveis.nomes)); };
  const nomeModelo = (id) => { const nome = NOMES_MODELO[id]; return !nome ? id : APELIDOS_CLAUDE.includes(id) ? t('time.sempreNovo', { nome }) : nome; };
  // Até onde vai o thinking do modelo (o último nível que ele aceita). undefined: a ferramenta não informa.
  const sufixoThinking = (niveis) => (!Array.isArray(niveis) ? '' : ` · ${niveis.some((n) => n !== 'none') ? t('time.thinkingAte', { nivel: niveis.at(-1) }) : t('time.thinkingFixo')}`);
  const opcaoModelo = (id, niveis) => Object.assign(el('option', '', `${nomeModelo(id)}${sufixoThinking(niveis)}`), { value: id, title: id });
  api('api/time?modelos=1').then((cfg) => { guardarNomes(cfg.disponiveis); atualizarIniciosOrq(); if (estado.grafo) render(); }).catch(() => {}); // cards e caixa de início trocam o id pelo nome
  // Seletores de motor (reserva, troca no card, teto por motor) com a lista que o servidor mandou.
  const preencherMotores = (cfg) => {
    const opt = (m) => Object.assign(el('option', '', NOMES_MOTOR[m] || m), { value: m });
    const reserva = $('#time-reserva');
    reserva.replaceChildren(Object.assign(el('option', '', t('time.reservaNenhum')), { value: '' }), ...cfg.motores.map(opt));
    const troca = $('#troca-motor'); const atual = troca.value;
    troca.replaceChildren(...cfg.motores.map(opt));
    if (cfg.motores.includes(atual)) troca.value = atual;
    $('#time-tetos').replaceChildren(...cfg.motores.map((m) => {
      const lb = el('label', 'time-teto');
      const inp = Object.assign(el('input'), { type: 'number', min: '0', max: '50', step: '1', value: cfg.tetos?.[m] || '', placeholder: t('time.tetoSem') });
      inp.dataset.motor = m; inp.setAttribute('aria-label', `${NOMES_MOTOR[m] || m} · ${t('time.teto')}`);
      lb.append(document.createTextNode(`${NOMES_MOTOR[m] || m} `), inp);
      return lb;
    }));
    // E4/E6: como cada motor com TUI roda (auto = terminal no card com o Estúdio no ar; acp = sem terminal).
    $('#time-execucao').replaceChildren(...Object.keys(cfg.execucao || {}).map((m) => {
      const lb = el('label', 'time-teto');
      const sel = el('select');
      sel.dataset.motor = m; sel.setAttribute('aria-label', `${NOMES_MOTOR[m] || m} · ${t('time.execucao')}`);
      sel.replaceChildren(...(cfg.execucoes || ['auto', 'tui', 'acp']).map((v) => Object.assign(el('option', '', t(`time.execucao.${v}`)), { value: v })));
      sel.value = cfg.execucao[m];
      lb.append(document.createTextNode(`${NOMES_MOTOR[m] || m} `), sel);
      return lb;
    }));
  };
  // ---------- seção Enxame do painel Time ----------
  // Mesmas contas do servidor (enxameDoTime) com o que está no diálogo agora: teto do motor dos devs (menos 1 se o gerente
  // divide o motor) e quantas fases cheias cabem no total. O servidor valida de novo ao salvar.
  let enxameCarregado = null;
  const enxameDoDialogo = () => ({ max_fases: Number($('#time-enxame-fases').value), devs_por_fase: Number($('#time-enxame-devs').value), max_agentes: Number($('#time-enxame-agentes').value) });
  function avisarEnxame() {
    const lista = $('#time-enxame-avisos');
    if (!lista) return;
    const e = enxameDoDialogo();
    const motorDo = (papel) => document.querySelector(`#time-linhas tr[data-chave="${papel}"] .time-motor`)?.value;
    const tetoDe = (m) => Number(document.querySelector(`#time-tetos input[data-motor="${m}"]`)?.value) || Infinity;
    const itens = [];
    if (![e.max_fases, e.devs_por_fase, e.max_agentes].every(Number.isInteger)) { lista.replaceChildren(); return; }
    if (e.devs_por_fase + 1 > e.max_agentes) itens.push(['erro', t('time.erroEnxameCabe', { n: e.devs_por_fase + 1, total: e.max_agentes })]);
    const mDev = motorDo('dev');
    if (mDev) {
      const teto = tetoDe(mDev) - (mDev === motorDo('gerente') ? 1 : 0);
      if (teto < e.devs_por_fase) itens.push(['aviso', t('time.avisoTetoDev', { motor: NOMES_MOTOR[mDev] || mDev, teto: Math.max(0, teto), devs: e.devs_por_fase })]);
    }
    const cabem = Math.floor(e.max_agentes / (e.devs_por_fase + 1));
    if (cabem < e.max_fases) itens.push(['aviso', t('time.avisoFasesEsperam', { cabem, max: e.max_fases })]);
    lista.replaceChildren(...itens.map(([tipo, txt]) => el('li', tipo, txt)));
  }
  // ---------- seção Autonomia do painel Time ----------
  let autonomiaCarregada = null;
  const ajudaAutonomia = () => { const m = $('#time-autonomia-modo')?.value; const p = $('#time-autonomia-ajuda'); if (p) p.textContent = m ? t(`time.autonomiaAjuda.${m}`) : ''; };
  $('#time-autonomia-modo')?.addEventListener('change', ajudaAutonomia);
  $('#time-form')?.addEventListener('input', avisarEnxame);
  $('#time-form')?.addEventListener('change', avisarEnxame);
  // ---------- reserva do orquestrador (outro harness, com modelo próprio) ----------
  let cfgTime = null;
  const motorPrincipalOrq = () => document.querySelector('#time-linhas tr[data-chave="orquestrador"] .time-motor')?.value || '';
  // O orquestrador do agy não tem coluna de esforço: o nível vai no próprio modelo ("Gemini Hydrogen (Medium)").
  const modelosDoOrq = (cfg, motor) => (motor === 'agy' && cfg?.disponiveis?.agyCompletos?.length ? cfg.disponiveis.agyCompletos : cfg?.disponiveis?.[motor] || []);
  const preencherReservaOrqModelo = (cfg, manter) => {
    const selMotor = $('#time-reserva-orq-motor');
    const selModelo = $('#time-reserva-orq-modelo');
    if (!selMotor || !selModelo) return;
    const motor = selMotor.value;
    const atual = manter !== undefined ? manter : selModelo.value;
    const lista = motor ? modelosDoOrq(cfg, motor) : [];
    const opcoes = motor ? [...new Set([...(atual ? [atual] : []), ...lista])] : [];
    selModelo.replaceChildren(Object.assign(el('option', '', t('time.modeloDoHarnessReserva')), { value: '' }), ...opcoes.map((m) => opcaoModelo(m)));
    selModelo.disabled = !motor;
    selModelo.value = motor && atual && opcoes.includes(atual) ? atual : '';
  };
  const preencherReservaOrq = (cfg, manter = {}) => {
    const selMotor = $('#time-reserva-orq-motor');
    if (!selMotor) return;
    const principal = motorPrincipalOrq();
    const suportados = (cfg?.orquestrador?.suportados || []).filter((m) => m !== principal);
    const querMotor = manter.motor !== undefined ? manter.motor : selMotor.value;
    selMotor.replaceChildren(Object.assign(el('option', '', t('time.reservaOrqMotorNenhum')), { value: '' }), ...suportados.map((m) => Object.assign(el('option', '', NOMES_MOTOR[m] || m), { value: m })));
    selMotor.value = suportados.includes(querMotor) ? querMotor : '';
    preencherReservaOrqModelo(cfg, manter.modelo);
  };
  $('#time-reserva-orq-motor')?.addEventListener('change', () => preencherReservaOrqModelo(cfgTime, ''));
  const abrirTime = async () => {
    const dlg = $('#time-dialogo');
    const status = $('#time-status');
    status.textContent = t('time.carregando');
    $('#time-linhas').replaceChildren();
    $('#time-salvar').disabled = true; // sem a lista, salvar gravaria o diálogo vazio por cima do time
    dlg.showModal();
    let cfg;
    try { cfg = await api('api/time?modelos=1'); } catch (e) { status.textContent = e.message; return; }
    status.textContent = '';
    cfgTime = cfg; guardarNomes(cfg.disponiveis);
    for (const m of cfg.motores) NOMES_MOTOR[m] = cfg.infoMotores?.[m]?.nome || m;
    preencherMotores(cfg);
    const linha = (rotulo, motorAtual, modeloAtual, esforcoAtual, chave, auto = false) => {
      const tr = el('tr');
      tr.dataset.chave = chave;
      const selMotor = el('select', 'time-motor');
      selMotor.setAttribute('aria-label', `${rotulo} · ${t('time.motor')}`);
      for (const m of (chave === 'orquestrador' ? cfg.orquestrador.motores : cfg.motores)) selMotor.append(Object.assign(el('option', '', NOMES_MOTOR[m] || m), { value: m, selected: !auto && m === motorAtual }));
      if (chave === 'reviewer') selMotor.prepend(Object.assign(el('option', '', t('time.motorAuto')), { value: 'auto', selected: auto }));
      const selModelo = el('select', 'time-modelo');
      selModelo.setAttribute('aria-label', `${rotulo} · ${t('time.modelo')}`);
      const preencher = (manter) => {
        const motor = selMotor.value;
        const lista = chave === 'orquestrador' ? modelosDoOrq(cfg, motor) : cfg.disponiveis?.[motor] || [];
        selModelo.replaceChildren();
        if (motor === 'auto') { selModelo.append(Object.assign(el('option', '', t('time.modeloAuto', { modelos: Object.entries(cfg.porPapel.reviewer.porMotor || cfg.padrao.modelos).map(([m, x]) => `${NOMES_MOTOR[m] || m}: ${nomeModelo(x)}`).join(' · ') })), { value: '' })); return; }
        if (chave === 'orquestrador') selModelo.append(Object.assign(el('option', '', t('time.modeloDoHarness')), { value: '' }));
        else if (chave !== 'padrao') selModelo.append(Object.assign(el('option', '', t('time.usarPadrao', { modelo: nomeModelo(cfg.padrao.modelos[motor]) })), { value: '' }));
        const opcoes = [...new Set([...(manter ? [manter] : []), ...(chave === 'padrao' ? [cfg.padrao.modelos[motor]] : []), ...lista])].filter(Boolean);
        // Lista longa (OpenCode tem centenas): agrupa por provedor, o que vem antes da primeira "/".
        const grupos = new Map();
        for (const m of opcoes) { const g = m.includes('/') ? m.split('/')[0] : ''; if (!grupos.has(g)) grupos.set(g, []); grupos.get(g).push(m); }
        const ordem = (g) => (g === 'opencode' ? 0 : g === 'opencode-go' ? 1 : g ? 2 : -1); // os do OpenCode no topo
        for (const [g, ms] of [...grupos].sort((a, b) => ordem(a[0]) - ordem(b[0]))) {
          const alvo = g && grupos.size > 1 ? Object.assign(el('optgroup'), { label: cfg.disponiveis?.provedores?.[g] || g }) : selModelo;
          for (const m of ms) {
            const niveis = chave === 'orquestrador' && motor === 'agy' ? undefined : cfg.disponiveis?.niveis?.[motor]?.[m]; // orquestrador do agy: o nível já está no nome
            alvo.append(NOMES_MODELO[m] || !(g && grupos.size > 1) ? opcaoModelo(m, niveis) : Object.assign(el('option', '', `${m.slice(g.length + 1)}${sufixoThinking(niveis)}`), { value: m, title: m }));
          }
          if (alvo !== selModelo) selModelo.append(alvo);
        }
        selModelo.value = manter && opcoes.includes(manter) ? manter : (chave === 'padrao' ? cfg.padrao.modelos[motor] : '');
      };
      // Esforço: só os níveis do modelo da linha (cada modelo aceita um conjunto). Modelo sem níveis: "fixo".
      const selEsforco = el('select', 'time-esforco');
      selEsforco.setAttribute('aria-label', `${rotulo} · ${t('time.esforco')}`);
      const niveisDoModelo = () => {
        const motor = selMotor.value;
        if (chave === 'orquestrador') { // cada harness tem os seus níveis (Antigravity: nenhum); no OpenCode são os do modelo
          if (motor === 'opencode') return selModelo.value ? cfg.disponiveis?.niveis?.opencode?.[selModelo.value] || [] : [];
          return cfg.orquestrador.niveis[motor] || [];
        }
        const id = selModelo.value || cfg.padrao.modelos[motor];
        const n = cfg.disponiveis?.niveis?.[motor]?.[id];
        return Array.isArray(n) ? n : cfg.niveis; // fora do catálogo: todos (o hub ajusta ao que o modelo aceitar)
      };
      const preencherEsforco = (manter) => {
        const niveis = niveisDoModelo();
        const atual = manter !== undefined ? manter : selEsforco.value;
        selEsforco.replaceChildren();
        if (!niveis.length) {
          selEsforco.append(Object.assign(el('option', '', t('time.esforcoFixo')), { value: '' }));
          selEsforco.disabled = true;
          return;
        }
        selEsforco.disabled = false;
        selEsforco.append(Object.assign(el('option', '', t(chave === 'padrao' || chave === 'orquestrador' ? 'time.esforcoModelo' : 'time.esforcoTime')), { value: '' }));
        for (const n of niveis) selEsforco.append(Object.assign(el('option', '', n), { value: n }));
        selEsforco.value = atual && niveis.includes(atual) ? atual : '';
      };
      preencher(modeloAtual);
      preencherEsforco(esforcoAtual || '');
      selMotor.addEventListener('change', () => { preencher(null); preencherEsforco(); if (chave === 'orquestrador') preencherReservaOrq(cfgTime); });
      selModelo.addEventListener('change', () => preencherEsforco());
      const tdMotor = el('td');
      const tdModelo = el('td');
      const tdEsforco = el('td');
      tdMotor.append(selMotor);
      tdModelo.append(selModelo);
      tdEsforco.append(selEsforco);
      tr.append(el('td', 'time-papel', rotulo), tdMotor, tdModelo, tdEsforco);
      return tr;
    };
    const linhas = [linha(t('time.padrao'), cfg.padrao.motor, cfg.padrao.modelos[cfg.padrao.motor], cfg.padrao.esforco, 'padrao')];
    for (const p of cfg.papeis) linhas.push(linha(t(`time.papel.${p}`), cfg.porPapel[p].motor, cfg.porPapel[p].modelo, cfg.porPapel[p].esforco, p, cfg.porPapel[p].auto));
    // W9: o orquestrador é uma linha como as dos papéis (harness, modelo, esforço); o time continua misto.
    linhas.push(linha(t('time.papel.orquestrador'), cfg.orquestrador.motor, cfg.orquestrador.modelo, cfg.orquestrador.esforco, 'orquestrador'));
    $('#time-linhas').replaceChildren(...linhas);
    preencherReservaOrq(cfg, { motor: cfg.orquestrador?.reserva?.motor || '', modelo: cfg.orquestrador?.reserva?.modelo || '' });
    $('#time-reserva').value = cfg.reserva || '';
    $('#time-navegador-visivel').checked = cfg.navegadorVisivel === true;
    // Enxame: guarda o que veio para só mandar se o dono mexeu (o padrão do hub pode não fechar a conta do total).
    enxameCarregado = cfg.enxame ? { max_fases: cfg.enxame.max_fases, devs_por_fase: cfg.enxame.devs_por_fase, max_agentes: cfg.enxame.max_agentes } : null;
    if (enxameCarregado) { $('#time-enxame-fases').value = enxameCarregado.max_fases; $('#time-enxame-devs').value = enxameCarregado.devs_por_fase; $('#time-enxame-agentes').value = enxameCarregado.max_agentes; }
    avisarEnxame();
    // Autonomia: o modo vem dos modos do hub; manda só o que mudou (retomadas só se o dono mexeu no número).
    autonomiaCarregada = cfg.autonomia || null;
    if (autonomiaCarregada) {
      const sel = $('#time-autonomia-modo');
      sel.replaceChildren(...autonomiaCarregada.modos.map((m) => Object.assign(el('option', '', t(`time.autonomia.${m}`)), { value: m })));
      sel.value = autonomiaCarregada.modo;
      $('#time-autonomia-retomadas').value = autonomiaCarregada.retomadas_max;
      $('#time-autonomia-livre').checked = autonomiaCarregada.livre === true;
    }
    ajudaAutonomia();
    try {
      const po = await api('api/orq/perfis');
      const sel = $('#time-reserva-orq');
      sel.replaceChildren(Object.assign(el('option', '', t('time.reservaOrqNenhum')), { value: '' }), ...po.perfis.map((p) => Object.assign(el('option', '', `${p.rotulo}${p.modelo ? ` · ${p.modelo}` : ''}${p.temChave ? '' : ` (${t('orq.semChaveCurto')})`}`), { value: p.id, disabled: !p.temChave })));
      sel.value = po.reserva || '';
    } catch (e) { /* sem perfis */ }
    if (!cfg.disponiveis?.opencode?.length) status.textContent = t('time.semLista');
    $('#time-salvar').disabled = false;
  };
  $('#time')?.addEventListener('click', () => { abrirTime().catch(() => {}); });
  // Métricas de confiança: aprovadas de primeira, tentativas, horas do pedido à entrega, reversões.
  // ---------- Apps: MCPs dos três motores (os valores de env/header vão ao servidor e nunca voltam) ----------
  const appsMotores = () => [...document.querySelectorAll('.apps-motores input:checked')].map((i) => i.value);
  const appsPares = () => Object.fromEntries($('#apps-segredos').value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => { const i = l.indexOf('='); return i > 0 ? [l.slice(0, i).trim(), l.slice(i + 1)] : [l, '']; }));
  const appsDef = () => {
    const tipo = $('#apps-tipo').value; const pares = appsPares();
    return tipo === 'http'
      ? { nome: $('#apps-nome').value.trim(), tipo, url: $('#apps-url').value.trim(), headers: pares }
      : { nome: $('#apps-nome').value.trim(), tipo, comando: $('#apps-comando').value.trim(), args: $('#apps-args').value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean), env: pares };
  };
  const appsPrevia = () => {
    const d = appsDef();
    const cmd = d.tipo === 'http' ? d.url : [d.comando, ...d.args].join(' ');
    $('#apps-previa').textContent = cmd.trim() ? t('apps.previa', { cmd }) : '';
  };
  ['#apps-tipo', '#apps-comando', '#apps-args', '#apps-url'].forEach((q) => $(q)?.addEventListener('input', appsPrevia));
  $('#apps-tipo')?.addEventListener('change', () => {
    const http = $('#apps-tipo').value === 'http';
    document.querySelectorAll('.so-stdio').forEach((e) => { e.hidden = http; });
    document.querySelectorAll('.so-http').forEach((e) => { e.hidden = !http; });
    appsPrevia();
  });
  async function appsCarregar(comSaude = false) {
    const st = $('#apps-status'); st.textContent = t(comSaude ? 'apps.verificando' : 'time.carregando');
    let r; try { r = await api(`api/mcps${comSaude ? '?saude=1' : ''}`); } catch (e) { st.textContent = e.message; return; }
    const pendLogin = [];
    // App padrão ausente (Reason Network): mostra as instruções que o servidor montou; nada é instalado daqui.
    const faltaPadrao = (r.padrao || []).filter((p) => !p.instalado || !p.daemon);
    const boxPadrao = $('#apps-padrao');
    if (boxPadrao) { boxPadrao.hidden = !faltaPadrao.length; boxPadrao.textContent = faltaPadrao.map((p) => `${p.titulo}: ${p.instrucoes || ''}`).join(String.fromCharCode(10, 10)); }
    st.textContent = r.erros?.agy ? r.erros.agy : (r.mcps.length ? '' : t('apps.vazio'));
    $('#apps-linhas').replaceChildren(...r.mcps.map((m) => {
      const tr = el('tr');
      const nome = el('td'); nome.append(el('b', '', m.nome), el('span', 'alvo', m.alvo || '')); tr.append(nome, el('td', '', m.tipo));
      const precisaLogin = [];
      for (const mo of ['batuta', 'claude', 'agy', 'opencode']) {
        const v = m.motores[mo]; const sd = r.saude?.[mo]?.[m.nome];
        if (v && sd === 'login') { precisaLogin.push(mo); tr.append(el('td', 'login', t('apps.login'))); continue; }
        tr.append(el('td', v ? (v.ativo && sd !== 'erro' ? 'ok' : 'off') : 'nao', v ? (!v.ativo ? t('apps.desligado') : sd === 'erro' ? '✘' : '✓') : '—'));
      }
      if (precisaLogin.length) pendLogin.push({ nome: m.nome, motores: precisaLogin });
      const pap = el('td'); const caixa = el('div', 'apps-papeis');
      for (const p of r.papeisMcp || []) {
        const lb = el('label'); const cb = el('input'); cb.type = 'checkbox'; cb.value = p;
        cb.checked = (r.papeis?.[p] || []).includes(m.nome);
        cb.onchange = async () => {
          const papeis = [...caixa.querySelectorAll('input:checked')].map((i) => i.value);
          try { await api('api/mcps/papeis', { method: 'POST', body: JSON.stringify({ nome: m.nome, papeis }) }); $('#apps-status').textContent = t('apps.papelSalvo', { nome: m.nome, papeis: papeis.join(', ') || t('apps.nenhum') }); }
          catch (e) { cb.checked = !cb.checked; $('#apps-status').textContent = e.message; }
        };
        lb.append(cb, document.createTextNode(p)); caixa.append(lb);
      }
      pap.append(caixa); tr.append(pap);
      const acao = el('td'); const b = el('button', 'botao pequeno', t('apps.remover')); b.type = 'button';
      b.onclick = async () => {
        const mot = ['claude', 'agy', 'opencode'].filter((x) => m.motores[x]);
        if (!confirm(t('apps.confirmar', { nome: m.nome, motores: mot.join(', ') }))) return;
        try { const x = await api('api/mcps/remover', { method: 'POST', body: JSON.stringify({ nome: m.nome, motores: mot }) }); $('#apps-status').textContent = t('apps.feito', { nome: m.nome, res: JSON.stringify(x.resultado) }); }
        catch (e) { $('#apps-status').textContent = e.message; }
        appsCarregar();
      };
      acao.append(b); tr.append(acao);
      return tr;
    }));
    const box = $('#apps-login');
    box.hidden = !pendLogin.length;
    box.replaceChildren(...pendLogin.map((p) => el('p', '', `${p.nome}: ${t('apps.comoLogin', { motores: p.motores.join(', '), nome: p.nome })}`)));
  }
  $('#apps')?.addEventListener('click', () => { $('#apps-dialogo').showModal(); appsCarregar(); });
  $('#apps-saude')?.addEventListener('click', async () => { $('#apps-saude').disabled = true; await appsCarregar(true); $('#apps-saude').disabled = false; });
  $('#apps-salvar')?.addEventListener('click', async () => {
    const st = $('#apps-status'); $('#apps-salvar').disabled = true;
    try {
      const x = await api('api/mcps', { method: 'POST', body: JSON.stringify({ def: appsDef(), motores: appsMotores() }) });
      st.textContent = t('apps.feito', { nome: $('#apps-nome').value.trim(), res: JSON.stringify(x.resultado) });
      $('#apps-segredos').value = ''; $('#apps-novo').open = false;
      window.Modais?.limpar($('#apps-dialogo'));
      appsCarregar();
    } catch (e) { st.textContent = e.message; }
    $('#apps-salvar').disabled = false;
  });

  // ---------- navegador do projeto (VPS): noVNC ligado ao x11vnc pela ponte /api/navegador ----------
  // Abre "só ver"; Assumir libera mouse e teclado (senha e 2FA ficam com o dono), Devolver volta a só ver.
  const nav = { rfb: null, controle: false, pedido: null, pedidoVisto: null, agindo: false, iv: null };
  const navStatus = (txt) => { $('#nav-status').textContent = txt; };
  const navBotoes = (ligado) => {
    $('#nav-ligar').hidden = ligado; $('#nav-desligar').hidden = !ligado; $('#nav-assumir').hidden = !ligado; $('#nav-cheia').hidden = !ligado;
    $('#nav-colar').hidden = !(ligado && nav.controle); if (!nav.controle) $('#nav-colar-caixa').hidden = true;
    $('#nav-assumir').textContent = t(nav.controle ? 'nav.devolver' : 'nav.assumir');
  };
  const navDesconectar = () => { try { nav.rfb?.disconnect(); } catch { /* já caiu */ } nav.rfb = null; nav.controle = false; $('#nav-tela').classList.remove('controle'); };
  async function navConectar() {
    navDesconectar();
    const { default: RFB } = await import(`${BASE}vendor/novnc/core/rfb.js`);
    const tela = $('#nav-tela'); tela.replaceChildren();
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${BASE}api/navegador?t=${encodeURIComponent(token)}`;
    const rfb = new RFB(tela, url, { wsProtocols: ['binary'] });
    rfb.viewOnly = true; rfb.scaleViewport = true; rfb.resizeSession = false; rfb.focusOnClick = true;
    rfb.addEventListener('connect', () => navStatus(t('nav.assistindo')));
    // Copiar no Chrome do projeto (com você no controle) chega à sua área de transferência.
    rfb.addEventListener('clipboard', (e) => {
      if (nav.rfb !== rfb || !nav.controle || !e.detail?.text) return;
      window.AreaTransferencia.copiar(e.detail.text).then((ok) => { if (ok) navStatus(t('nav.copiado')); });
    });
    // Queda da conexão (rede, proxy) com o diálogo aberto: tenta de novo em 2 s se o navegador continua ligado.
    rfb.addEventListener('disconnect', () => {
      if (nav.rfb !== rfb) return;
      navStatus(t('nav.caiu')); nav.rfb = null; navRenderAgindo();
      setTimeout(async () => {
        if (!$('#nav-dialogo').open || nav.rfb) return;
        try { if ((await api('api/navegador')).ligado) await navConectar(); } catch { /* segue caído */ }
      }, 2000);
    });
    nav.rfb = rfb; navBotoes(true);
  }
  async function navAbrir() {
    const dlg = $('#nav-dialogo');
    if (!dlg.open) dlg.showModal();
    navAtualizar(); clearInterval(nav.iv); nav.iv = setInterval(navAtualizar, 2000);
    let e; try { e = await api('api/navegador'); } catch (err) { navStatus(err.message); return; }
    if (e.ligado) { await navConectar(); return; }
    navDesconectar(); navBotoes(false); $('#nav-tela').textContent = t('nav.desligado'); navStatus('');
  }
  $('#navegador')?.addEventListener('click', navAbrir);
  $('#nav-ligar')?.addEventListener('click', async () => {
    $('#nav-ligar').disabled = true; $('#nav-tela').textContent = t('nav.ligando');
    try { await api('api/navegador/subir', { method: 'POST' }); await navConectar(); }
    catch (err) { $('#nav-tela').textContent = err.message; }
    $('#nav-ligar').disabled = false;
  });
  $('#nav-desligar')?.addEventListener('click', async () => {
    navDesconectar();
    try { await api('api/navegador/parar', { method: 'POST' }); } catch { /* segue */ }
    navBotoes(false); $('#nav-tela').textContent = t('nav.desligado'); navStatus('');
  });
  $('#nav-assumir')?.addEventListener('click', async () => {
    if (!nav.rfb) return;
    nav.controle = !nav.controle; nav.rfb.viewOnly = !nav.controle;
    $('#nav-tela').classList.toggle('controle', nav.controle);
    if (nav.controle) nav.rfb.focus();
    navStatus(t(nav.controle ? 'nav.controle' : 'nav.assistindo')); navBotoes(true);
    navRenderPedido();
    // Devolver com um pedido aberto: libera o orquestrador que está esperando (agy-hub navegador --pedir).
    if (!nav.controle && nav.pedido) {
      const id = nav.pedido.id;
      try { await api('api/navegador/devolver', { method: 'POST', body: JSON.stringify({ id }) }); nav.pedido = null; navRenderPedido(); navStatus(t('nav.devolvido')); }
      catch (err) { navStatus(err.message); }
    }
  });
  // Colar: o texto vai para a área de transferência do X (x11vnc) e o Ctrl+V é enviado ao Chrome do projeto.
  const XK_CONTROL_L = 0xffe3, XK_V = 0x0076;
  async function navColar(texto) {
    if (!nav.rfb || !nav.controle || !texto) return;
    nav.rfb.clipboardPasteFrom(texto);
    await new Promise((ok) => setTimeout(ok, 150));
    nav.rfb.sendKey(XK_CONTROL_L, 'ControlLeft', true); nav.rfb.sendKey(XK_V, 'KeyV', true);
    nav.rfb.sendKey(XK_V, 'KeyV', false); nav.rfb.sendKey(XK_CONTROL_L, 'ControlLeft', false);
    nav.rfb.focus(); navStatus(t('nav.colado'));
  }
  function navCampoColar() {
    $('#nav-colar-caixa').hidden = false; const c = $('#nav-colar-texto'); c.value = ''; c.focus();
  }
  async function navColarDaArea() {
    try { const txt = await navigator.clipboard.readText(); if (txt) { await navColar(txt); return; } } catch { /* sem permissão */ }
    navStatus(t('nav.colarSemPermissao')); navCampoColar();
  }
  // Ctrl+V (ou Cmd+V) com você no controle: o noVNC mandaria só a tecla, sem o texto do seu computador.
  $('#nav-tela')?.addEventListener('keydown', (e) => {
    if (!nav.controle || e.altKey || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'v') return;
    e.preventDefault(); e.stopImmediatePropagation();
    navColarDaArea();
  }, true);
  $('#nav-colar')?.addEventListener('click', navColarDaArea);
  $('#nav-colar-texto')?.addEventListener('keydown', async (e) => {
    if (e.key === 'Escape') { e.preventDefault(); $('#nav-colar-caixa').hidden = true; nav.rfb?.focus(); return; }
    if (e.key !== 'Enter') return;
    e.preventDefault(); // dentro do <form method="dialog">: Enter fecharia o diálogo
    const txt = e.target.value; e.target.value = ''; $('#nav-colar-caixa').hidden = true;
    await navColar(txt);
  });
  // N1: borda âmbar enquanto o orquestrador age. N3: faixa do pedido de controle.
  function navRenderAgindo() {
    const tela = $('#nav-tela'); if (!tela) return;
    tela.classList.toggle('agindo', !!nav.agindo && !!nav.rfb);
    if (nav.rfb && !nav.controle) navStatus(t(nav.agindo ? 'nav.agindo' : 'nav.assistindo'));
  }
  function navRenderPedido() {
    const faixa = $('#nav-pedido'); if (!faixa) return;
    faixa.hidden = !nav.pedido;
    faixa.textContent = nav.pedido ? t('nav.pedido', { motivo: nav.pedido.motivo }) : '';
    $('#nav-assumir')?.classList.toggle('chamando', !!nav.pedido && !nav.controle);
  }
  // N2: histórico das ações (mais nova primeiro), atualizado enquanto o diálogo está aberto.
  function navRenderAcoes(acoes) {
    const ol = $('#nav-acoes'); if (!ol) return;
    if (!acoes?.length) { ol.replaceChildren(el('li', 'vazio', t('nav.semAcoes'))); return; }
    ol.replaceChildren(...acoes.map((a) => {
      const li = el('li');
      const hora = el('time', '', a.t ? new Date(a.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '');
      if (a.t) hora.dateTime = a.t;
      li.append(hora, el('span', 'acao', a.acao));
      if (a.alvo) li.append(el('span', 'alvo', a.alvo));
      return li;
    }));
  }
  async function navAtualizar() {
    let r; try { r = await api('api/navegador/atividade'); } catch { return; }
    nav.agindo = r.agindo; nav.pedido = r.pedido || null;
    navRenderAcoes(r.acoes); navRenderAgindo(); navRenderPedido();
  }
  // Vem do fluxo ao vivo (SSE), com o diálogo aberto ou fechado.
  function renderNav(n) {
    if (!n) return;
    nav.agindo = n.agindo; nav.pedido = n.pedido || null;
    if (nav.pedido && nav.pedido.id !== nav.pedidoVisto) {
      nav.pedidoVisto = nav.pedido.id;
      notificar({ titulo: t('nav.pedidoNotif'), texto: nav.pedido.motivo, marca: 'claude', tipo: 'info' }); tocar('fim');
      navAbrir();
    }
    navRenderAgindo(); navRenderPedido();
  }
  $('#nav-cheia')?.addEventListener('click', () => $('#nav-tela').requestFullscreen?.());
  $('#nav-dialogo')?.addEventListener('close', () => { navDesconectar(); clearInterval(nav.iv); nav.iv = null; });
  api('api/navegador').then((e) => { if (e.disponivel) $('#navegador').hidden = false; }).catch(() => {});

  $('#metricas')?.addEventListener('click', async () => {
    const dlg = $('#met-dialogo');
    $('#met-status').textContent = t('time.carregando'); $('#met-cartoes').replaceChildren(); $('#met-linhas').replaceChildren();
    dlg.showModal();
    let m;
    try { m = await api('api/metricas'); } catch (e) { $('#met-status').textContent = e.message; return; }
    $('#met-status').textContent = m.demandas.length ? '' : t('met.vazio');
    const r = m.resumo;
    const num = (v, suf = '') => (v == null ? '—' : `${String(v).replace('.', t('met.decimal'))}${suf}`);
    const cartao = (valor, rotulo) => { const c = el('div', 'met-cartao'); c.append(el('strong', '', valor), el('span', '', rotulo)); return c; };
    $('#met-cartoes').append(
      cartao(num(r.de_primeira, '%'), t('met.dePrimeira')),
      cartao(num(r.tentativas_media), t('met.tentativasMedia')),
      cartao(num(r.horas_mediana, ' h'), t('met.horasMediana')),
      cartao(num(r.taxa_reversao, '%'), t('met.taxaReversao', { n: r.revertidas })),
      cartao(`${r.entregues}/${r.demandas}`, t('met.entregues')),
    );
    $('#met-linhas').replaceChildren(...m.demandas.map((d) => {
      const tr = el('tr');
      const marcas = `${d.primeira ? ' ✓' : ''}${d.refeito ? ` · ${t('met.refeito')}` : ''}`;
      tr.append(el('td', '', d.slug), el('td', '', `${estadoDe(d.estado)}${marcas}`), el('td', '', String(d.tentativas)), el('td', '', String(d.reprovacoes)), el('td', '', num(d.horas)), el('td', '', d.revertida ? String(d.revertida) : '—'));
      return tr;
    }));
  });
  $('#time-cancelar')?.addEventListener('click', () => $('#time-dialogo').close());
  $('#time-form')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if ($('#time-salvar').disabled) return;
    const tetos = Object.fromEntries([...document.querySelectorAll('#time-tetos input')].map((i) => [i.dataset.motor, i.value === '' ? 0 : Number(i.value)]));
    const execucao = Object.fromEntries([...document.querySelectorAll('#time-execucao select')].map((s) => [s.dataset.motor, s.value]));
    const corpo = { porPapel: {}, padrao: { modelos: {} }, tetos, execucao, reserva: $('#time-reserva').value, navegadorVisivel: $('#time-navegador-visivel').checked };
    const rMotor = $('#time-reserva-orq-motor')?.value || '';
    const rModelo = $('#time-reserva-orq-modelo')?.value || '';
    const reservaOrq = rMotor ? { motor: rMotor, ...(rModelo ? { modelo: rModelo } : {}) } : null;
    for (const tr of $('#time-linhas').children) {
      const motor = tr.querySelector('.time-motor').value;
      const modelo = tr.querySelector('.time-modelo').value;
      const esforco = tr.querySelector('.time-esforco').value || null;
      if (tr.dataset.chave === 'padrao') { corpo.padrao.motor = motor; corpo.padrao.esforco = esforco; if (modelo) corpo.padrao.modelos[motor] = modelo; } else if (tr.dataset.chave === 'orquestrador') { corpo.orquestrador = { motor, modelo, esforco }; corpo.orquestrador.reserva = reservaOrq; } else corpo.porPapel[tr.dataset.chave] = { motor, modelo, esforco };
    }
    const enx = enxameDoDialogo();
    if (enxameCarregado && Object.keys(enx).some((k) => enx[k] !== enxameCarregado[k])) corpo.enxame = enx;
    if (autonomiaCarregada) {
      const modo = $('#time-autonomia-modo').value; const ret = $('#time-autonomia-retomadas').value;
      const mudouRet = ret !== '' && Number(ret) !== autonomiaCarregada.retomadas_max;
      const livre = $('#time-autonomia-livre').checked; const mudouLivre = livre !== (autonomiaCarregada.livre === true);
      if (modo !== autonomiaCarregada.modo || mudouRet || mudouLivre) corpo.autonomia = { modo, ...(mudouRet ? { retomadas_max: Number(ret) } : {}), ...(mudouLivre ? { livre } : {}) };
    }
    try {
      await api('api/time', { method: 'POST', body: JSON.stringify(corpo) });
      await api('api/orq/reserva', { method: 'POST', body: JSON.stringify({ perfil: $('#time-reserva-orq').value || null }) });
      atualizarIniciosOrq();
      $('#time-dialogo').close();
      notificar({ titulo: t('time.salvo'), texto: t('time.salvoTexto'), marca: null, tipo: 'info' });
    } catch (e) { $('#time-status').textContent = e.message; }
  });

  $('#livre')?.addEventListener('click', async (ev) => {
    const b = ev.currentTarget;
    b.disabled = true;
    try {
      const r = await api('api/autonomia/livre', { method: 'POST', body: JSON.stringify({ ligar: b.getAttribute('aria-checked') !== 'true' }) });
      renderLivre(r.livre);
      notificar({ titulo: t(r.livre ? 'livre.ligou' : 'livre.desligou'), texto: t(r.livre ? 'livre.dicaLigado' : 'livre.dicaDesligado'), marca: 'claude', tipo: 'info' });
    } catch (e) { notificar({ titulo: t('aviso.erro', { msg: e.message }), texto: '', marca: 'claude', tipo: 'erro' }); }
    b.disabled = false;
  });

  $('#ausente')?.addEventListener('click', async () => {
    if (!confirmandoAusente) { confirmandoAusente = true; renderAusente(); setTimeout(() => { confirmandoAusente = false; renderAusente(); }, 5000); return; }
    confirmandoAusente = false;
    try {
      const r = await api('api/ausente', { method: 'POST', body: JSON.stringify({ ligar: !ausente }) });
      ausente = r.ausente || null;
      notificar({ titulo: ausente ? t('ausente.on', { base: estado.grafo?.base || 'dev' }) : t('ausente.off'), texto: ausente ? '' : t('ausente.voltou'), marca: 'claude', tipo: 'info' });
    } catch (e) { notificar({ titulo: t('aviso.erro', { msg: e.message }), texto: '', marca: 'claude', tipo: 'erro' }); }
    renderAusente();
  });

  // ---------- som, notificações e nascimento de sessões ----------
  let audio = null;
  let somLigado = lembrado('som', true);
  const atualizarBotaoSom = () => { const b = $('#som'); if (b) { b.setAttribute('aria-pressed', String(somLigado)); b.dataset.dica = t(somLigado ? 'som.on' : 'som.off'); b.classList.toggle('desligado', !somLigado); } };
  document.addEventListener('pointerdown', () => { if (!audio) try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audio = null; } }, { once: false });
  $('#som')?.addEventListener('click', () => { somLigado = !somLigado; lembrar('som', somLigado); atualizarBotaoSom(); if (somLigado) { tocar('abrir'); soltarNotas($('#som')); } });
  atualizarBotaoSom();
  /** Toques sintetizados (sem arquivo): 'abrir' = subida suave, 'fim' = dois tons, 'alerta' = tom grave. */
  function tocar(tipo) {
    if (!somLigado || !audio) return;
    if (audio.state === 'suspended') audio.resume().catch(() => {});
    const notas = tipo === 'abrir' ? [[523.25, 0, .18], [783.99, .09, .28]] : tipo === 'fim' ? [[659.25, 0, .16], [987.77, .12, .32]] : [[220, 0, .35], [196, .16, .4]];
    const t0 = audio.currentTime + .01;
    for (const [freq, ini, dur] of notas) {
      const o = audio.createOscillator(); const gn = audio.createGain();
      o.type = tipo === 'alerta' ? 'triangle' : 'sine'; o.frequency.setValueAtTime(freq, t0 + ini);
      gn.gain.setValueAtTime(0, t0 + ini); gn.gain.linearRampToValueAtTime(.09, t0 + ini + .02); gn.gain.exponentialRampToValueAtTime(.0001, t0 + ini + dur);
      o.connect(gn).connect(audio.destination); o.start(t0 + ini); o.stop(t0 + ini + dur + .05);
    }
  }
  function notificar({ titulo, texto, marca, tipo = 'ok' }) {
    const caixa = $('#notificacoes');
    if (!caixa) return;
    const n = el('div', `notificacao ${tipo} ${marca ? `marca-${marca}` : ''}`);
    n.setAttribute('role', 'status');
    if (marca) n.append(Object.assign(el('img', 'logo'), { src: `marcas/${marca}.svg`, alt: '', width: 20, height: 20 }));
    const corpo = el('div', 'texto');
    corpo.append(el('strong', '', titulo), el('span', '', texto || ''));
    const fechar = el('button', 'fechar', '×'); fechar.type = 'button'; fechar.setAttribute('aria-label', t('notif.fechar'));
    fechar.onclick = () => n.remove();
    n.append(corpo, fechar);
    caixa.append(n);
    while (caixa.children.length > 5) caixa.firstElementChild.remove();
    setTimeout(() => { n.classList.add('saindo'); setTimeout(() => n.remove(), 400); }, 7000);
  }
  const vistos = { inicial: true, nos: new Map(), demanda: null };
  const FINAL = { ok: ['notif.entregou', 'ok', 'fim'], reprovado: ['notif.reprovou', 'alerta', 'alerta'], erro: ['notif.erro', 'erro', 'alerta'], bloqueado: ['notif.bloqueou', 'alerta', 'alerta'] };
  /** Compara com o quadro anterior: sessão nova (efeito + som), sessão que terminou e mudança da demanda (notificação + som). */
  function observarMudancas() {
    const g = estado.grafo;
    if (!g) return;
    const chave = g.slug || '-';
    if (vistos.demanda !== chave) { vistos.demanda = chave; vistos.inicial = true; vistos.nos.clear(); vistos.estadoDemanda = g.estado; }
    for (const n of g.nos) {
      const antes = vistos.nos.get(n.id);
      const marca = marcaDe(n);
      if (!antes && !vistos.inicial) {
        const ref = cards.get(n.id);
        if (ref) { ref.card.classList.add('nascendo'); setTimeout(() => ref.card.classList.remove('nascendo'), 1400); }
        tocar('abrir');
        if (n.id !== 'orq') notificar({ titulo: t('notif.entrou', { nome: tituloDe(n) }), texto: n.tipo === 'hub' ? t('notif.integracao') : t('notif.sessaoAberta', { persona: personaDe(n) }), marca, tipo: 'info' });
      }
      if (antes && antes.estado === 'ativo' && FINAL[n.estado] && n.tipo === 'agente') {
        const [chaveFinal, tipo, som] = FINAL[n.estado];
        const r = n.resumo;
        notificar({ titulo: t(chaveFinal, { nome: tituloDe(n) }), texto: r ? [r.veredito, r.placar, r.gaps ? t('notif.gaps', { n: r.gaps }) : null].filter(Boolean).join(' · ') || (r.texto || '').slice(0, 90) : '', marca, tipo });
        tocar(som);
      }
      vistos.nos.set(n.id, { estado: n.estado });
    }
    if (!vistos.inicial && g.slug && vistos.estadoDemanda !== g.estado) {
      const msgs = { aguardando_aprovacao: [t('notif.prontoAprovar'), t('notif.prontoAprovarTxt'), 'info', 'fim'], aguardando_infra: [t('estado.aguardando_infra'), t('notif.infra'), 'info', 'fim'], concluido: [t('notif.concluida'), t('notif.concluidaTxt', { slug: g.slug }), 'ok', 'fim'], bloqueado: [t('notif.bloqueada'), g.motivo || '', 'alerta', 'alerta'], esgotado: [t('notif.esgotado'), g.motivo || '', 'alerta', 'alerta'] };
      const m = msgs[g.estado];
      if (m) { notificar({ titulo: m[0], texto: m[1], marca: 'claude', tipo: m[2] }); tocar(m[3]); }
    }
    vistos.estadoDemanda = g.estado;
    vistos.inicial = false;
  }

  function render() {
    queueMicrotask(acordarAvatares); // depois que as listas trocaram os avatares
    $('#vazio').hidden = !!estado.grafo;
    atualizarCards();
    observarMudancas();
    if (!estado.arrastando) desenharFios();
    enquadrarAgentes();
    renderListas();
    renderTopo();
    renderInspetor();
  }

  // ---------- conexão ao vivo ----------
  let fonte = null;
  const alertasVistos = new Set();
  let primeiraCarga = true;
  let conexao = 'conexao.conectando';
  let deNovo = null;
  function reconectar() {
    clearTimeout(deNovo);
    fonte?.close();
    const q = new URLSearchParams({ t: token });
    if (estado.slug) q.set('slug', estado.slug);
    fonte = new EventSource(`api/sse?${q}`);
    fonte.onopen = () => { $('#ponto-conexao').className = 'ponto on pulsa'; conexao = 'conexao.aoVivo'; $('#conexao').textContent = t(conexao); };
    fonte.onerror = () => { $('#ponto-conexao').className = 'ponto vermelho'; conexao = token ? 'conexao.reconectando' : 'conexao.semToken'; $('#conexao').textContent = t(conexao);
      // Resposta de erro (o portal devolve 503 enquanto o Estúdio reinicia) encerra o EventSource de vez: sem isto a tela congela até um F5.
      if (fonte.readyState === 2) { clearTimeout(deNovo); deNovo = setTimeout(reconectar, 3000); }
    };
    fonte.onmessage = (m) => {
      let s; try { s = JSON.parse(m.data); } catch (e) { return; }
      if (s.erro) return;
      // Estúdio reiniciado numa versão nova: esta página é da versão antiga (botões e telas velhos). Recarrega.
      if (s.versao) {
        if (!estado.versao) estado.versao = s.versao;
        else if (s.versao !== estado.versao && !estado.recarregando) {
          estado.recarregando = true;
          notificar({ titulo: t('versao.nova', { v: s.versao }), texto: '', marca: null, tipo: 'info' });
          setTimeout(() => location.reload(), 2500);
        }
      }
      estado.demandas = s.demandas || [];
      // Seguir o que está rodando: se a tela mostra uma demanda parada e outra está viva, troca e avisa
      // (a escolha manual na lista vale por 15 min, menos para a demanda que começou depois dela).
      const VIVOS = ['rodando', 'aguardando_aprovacao', 'aguardando_infra'];
      const entregando = (d) => d.estado === 'concluido' && !d.entregue && s.ausente?.merge && !s.ausente?.parado;
      estado.viva = estado.demandas.filter((d) => VIVOS.includes(d.estado) || entregando(d)).map((d) => (entregando(d) ? { ...d, estagio: 'entrega' } : d)).sort((a, c) => String(c.atualizado || '').localeCompare(String(a.atualizado || '')))[0] || null;
      const vivas = estado.demandas.filter((d) => VIVOS.includes(d.estado)).map((d) => d.slug);
      estado.vivasNaEscolha ||= vivas;
      const vendo = s.grafo?.slug;
      const vendoViva = VIVOS.includes(s.grafo?.estado) || (s.grafo?.estado === 'concluido' && !s.grafo?.entrega && s.ausente?.merge && !s.ausente?.parado);
      if (estado.viva && vendo && estado.viva.slug !== vendo && !vendoViva && (Date.now() > (estado.manualAte || 0) || !estado.vivasNaEscolha?.includes(estado.viva.slug))) {
        estado.slug = estado.viva.slug; lembrar('slug', estado.slug); estado.pos = {}; estado.sel = 'orq';
        notificar({ titulo: t('vivo.seguindo', { slug: estado.viva.slug }), texto: t('vivo.seguindoTxt', { etapa: etapaDe(estado.viva.estagio) }), marca: 'claude', tipo: 'info' });
        reconectar();
        return;
      }
      estado.orqInfo = s.orq || null;
      renderAoVivo(vendo);
      ausente = s.ausente || null; renderAusente(); renderLivre(s.livre);
      renderVez(s.vez || null);
      renderNav(s.nav);
      for (const a of s.alertas || []) {
        if (alertasVistos.has(a.t)) continue;
        alertasVistos.add(a.t);
        if (!primeiraCarga) { notificar({ titulo: t('alerta.titulo', { agente: a.agente, codigo: a.codigo }), texto: a.detalhe || '', marca: a.agente === 'orquestrador' ? 'claude' : 'antigravity', tipo: a.nivel === 'erro' ? 'erro' : 'alerta' }); tocar('alerta'); }
      }
      primeiraCarga = false;
      $('#projeto').textContent = (s.repo || '').split(/[\\/]/).pop() || '—';
      $('#projeto').title = s.repo || '';
      // O servidor decide a demanda mostrada (slug lembrado de outro projeto cai na mais recente).
      const slugTela = s.grafo?.slug || null;
      if (slugTela !== (estado.grafo?.slug ?? slugTela)) estado.pos = {}; // trocou de demanda: posições locais não valem
      if (slugTela && slugTela !== estado.slug) { estado.slug = slugTela; lembrar('slug', slugTela); }
      // E6-5: os cards permanentes do time entram no palco junto das sessões (tipo 'papel'), ligados aos cards de run do papel.
      if (s.grafo) { s.grafo.nos = [...s.grafo.nos, ...(s.grafo.time || [])]; s.grafo.fios = [...s.grafo.fios, ...(s.grafo.fiosTime || [])]; }
      estado.grafo = s.grafo;
      for (const w of esperandoDemanda.splice(0)) { if (w.slug === slugTela) w.ok(true); else esperandoDemanda.push(w); }
      // Posições locais (arraste) ficam por cima do layout salvo até a troca de demanda ou Reorganizar.
      estado.detalheEm = 0;
      render();
      ultimoEstado = s;
      for (const fn of ouvintes) avisarModulo(fn, s);
    };
  }
  // ---------- abrir uma demanda a partir de outro lugar (caixa de entrada) ----------
  // Troca a demanda como a escolha manual (o "seguir o que está rodando" espera 15 min) e resolve quando a tela já a
  // mostra. false: a demanda não existe no projeto ou não chegou em 6 s.
  const esperandoDemanda = [];
  function verDemanda(slug) {
    return new Promise((ok) => {
      if (!slug || !estado.demandas.some((d) => d.slug === slug)) return ok(false);
      estado.manualAte = Date.now() + 15 * 60000; estado.vivasNaEscolha = null;
      if (estado.grafo?.slug === slug) return ok(true);
      const w = { slug, ok: (v) => { clearTimeout(w.fim); ok(v); } };
      w.fim = setTimeout(() => { const i = esperandoDemanda.indexOf(w); if (i >= 0) esperandoDemanda.splice(i, 1); ok(false); }, 6000);
      esperandoDemanda.push(w);
      escolherDemanda({ slug });
    });
  }
  // Destinos dos módulos (caixa de entrada → Batedor, Freios...): o módulo registra, o roteador da caixa chama.
  const destinos = {};

  // ---------- módulos de tela (public/mod) ----------
  const ouvintes = [];
  let ultimoEstado = null;
  // Erro num módulo não pode parar a tela nem os outros módulos.
  const avisarModulo = (fn, s) => { try { fn(s); } catch (e) { console.error('módulo do Estúdio:', e); } };
  window.Estudio = {
    api, t, el, $, lembrar, lembrado, selecionar, verDemanda, notificar,
    /** Depois de trocar o token: esta aba passa a usar o novo (as outras perdem o acesso). */
    guardarToken: (novo) => { token = novo; try { sessionStorage.setItem(`${CHAVE}-token`, novo); } catch (e) { /* sem storage */ } reconectar(); }, // o servidor derrubou o SSE do token antigo
    demandas: () => estado.demandas,
    temCard: (id) => !!estado.grafo?.nos?.some((n) => n.id === id),
    /** O módulo abre o próprio destino: fn({ secao, foco, ... }) → true se abriu. */
    aoAbrir(modulo, fn) { destinos[modulo] = fn; },
    abrirDestino: async (modulo, d) => { const fn = destinos[modulo]; return fn ? !!(await fn(d)) : false; },
    aoEstado(fn) { ouvintes.push(fn); if (ultimoEstado) avisarModulo(fn, ultimoEstado); },
  };
  // Idioma: aplica os textos fixos, liga o seletor e redesenha tudo ao trocar.
  window.I18N.aplicar();
  const seletor = $('#idioma');
  if (seletor) { seletor.value = window.I18N.idioma; seletor.onchange = () => window.I18N.mudar(seletor.value); }
  window.addEventListener('idioma', () => {
    $('#conexao').textContent = t(conexao);
    atualizarBotaoSom(); renderAusente();
    atualizarIniciosOrq();
    render();
    document.querySelectorAll('.caixa-msg').forEach((c) => c.atualizarIdioma?.());
  });
  reconectar();
})();
