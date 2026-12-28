// Lógica pura da caixa de início do orquestrador, do rótulo do card de papel e da correção de zoom.
// O harness efetivo vem do painel Time (ou da reserva); os perfis só trocam o provedor do Claude Code.
(() => {
  'use strict';
  const HARNESS = { claude: 'Claude Code', codex: 'Codex', agy: 'Antigravity', opencode: 'OpenCode' };
  const NIVEIS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
  const SUFIXO = new RegExp(`-(${NIVEIS.join('|')})$`);
  const MARCA_ZOOM = Symbol('corrigidoZoom');

  /** Nome do harness que abre de verdade. Motor desconhecido cai no Claude Code. */
  function nomeHarness(motor) {
    return HARNESS[motor] || HARNESS.claude;
  }

  /** O que a caixa de início mostra e envia a partir de { motor, perfis, atual, esforco, reiniciar }. */
  function caixaInicio({ motor, motores, nomeModelo, perfis, atual, esforco, reiniciar } = {}) {
    const m = HARNESS[motor] ? motor : 'claude';
    const claude = m === 'claude';
    const lista = Array.isArray(perfis) ? perfis : [];
    return {
      motor: m,
      harness: HARNESS[m],
      chaveBotao: reiniciar ? 'orq.reiniciar' : 'orq.iniciar',
      mostrarPerfis: claude,
      mostrarAtual: claude,
      perfilPrincipal: claude ? (atual || null) : null,
      opcoes: claude ? [{ id: null, rotulo: 'Claude', temChave: true }, ...lista].filter((p) => (p.id || null) !== (atual || null)) : [],
      esforco: esforco || null,
      nomeModelo: nomeModelo || null,
      outras: (Array.isArray(motores) ? motores : []).filter((x) => HARNESS[x?.motor] && x.motor !== m), // começar com outra IA, num clique
    };
  }

  /** Rótulo do card de papel; no agy com esforço, tira o sufixo de nível do id do modelo. `nomeDe`: id → nome que a ferramenta mostra. */
  function rotuloPapel(motor, modelo, esforco, nomeDe = (x) => x) {
    let id = modelo || null;
    if (motor === 'agy' && esforco && id) {
      const m = String(id).match(SUFIXO);
      if (m) id = String(id).slice(0, -m[0].length);
    }
    return [motor, id && nomeDe(id), esforco].filter(Boolean).join(' · ');
  }

  const emCaixaInicio = (alvo, caixa) => {
    if (!caixa || !alvo) return false;
    if (alvo === caixa) return true;
    if (typeof caixa.contains === 'function' && caixa.contains(alvo)) return true;
    try { return typeof alvo.closest === 'function' && !!alvo.closest('.orq-iniciar'); } catch { return false; }
  };

  /** A correção de zoom só interessa ao xterm; a caixa de início passa intacta, salvo seleção começada no terminal. */
  function deveCorrigirZoom({ evento, zoom = 1, tela = null, caixa = null, selecionando = false } = {}) {
    if (!evento || evento[MARCA_ZOOM]) return false;
    if (Math.abs((Number(zoom) || 1) - 1) < 0.001) return false;
    if (!tela) return false;
    if (emCaixaInicio(evento.target, caixa)) return !!selecionando && (evento.type === 'mousemove' || evento.type === 'mouseup');
    return true;
  }

  /** Cópia do evento com as coordenadas corrigidas para o zoom do palco. */
  function montarCopiaZoom(evento, tela, zoom, Ctor) {
    const z = Number(zoom) || 1;
    const r = tela.getBoundingClientRect();
    const dados = {
      bubbles: true, cancelable: true, composed: true, view: evento.view || (typeof window !== 'undefined' ? window : null), detail: evento.detail,
      clientX: r.left + (evento.clientX - r.left) / z, clientY: r.top + (evento.clientY - r.top) / z,
      screenX: evento.screenX, screenY: evento.screenY, button: evento.button, buttons: evento.buttons,
      ctrlKey: evento.ctrlKey, shiftKey: evento.shiftKey, altKey: evento.altKey, metaKey: evento.metaKey, relatedTarget: evento.relatedTarget,
    };
    const C = Ctor || (typeof MouseEvent !== 'undefined' ? MouseEvent : null);
    if (C) return new C(evento.type, dados);
    return { type: evento.type, ...dados };
  }

  /** Decide e aplica a correção de um evento de mouse; devolve true quando trocou o original pela cópia. */
  function tratarEventoZoom(evento, { zoom = 1, tela = null, caixa = null, selecionando = false, Ctor = null } = {}) {
    if (!deveCorrigirZoom({ evento, zoom, tela, caixa, selecionando })) return false;
    const copia = montarCopiaZoom(evento, tela, zoom, Ctor);
    copia[MARCA_ZOOM] = true;
    evento.stopImmediatePropagation?.();
    evento.target.dispatchEvent(copia);
    if (copia.defaultPrevented) evento.preventDefault?.();
    return true;
  }

  /** Controlador da caixa de início: monta pelo DOM recebido e descarta resposta antiga de /api/orq/perfis. */
  function criarInicio({ caixa, ptyId, doc, el, t, apiPerfis, enviar, estaVivo }) {
    const estado = { reiniciar: false, seq: 0, nova: false };
    function montarCaixa(info, reiniciar) {
      const dec = caixaInicio({ ...info, reiniciar });
      const nova = el('input');
      Object.assign(nova, { type: 'checkbox', id: `nova-${ptyId}` });
      nova.checked = !!estado.nova;
      nova.addEventListener?.('change', () => { estado.nova = !!nova.checked; });
      const principal = el('button', 'botao primario', t(dec.chaveBotao, { harness: dec.harness }));
      principal.type = 'button';
      principal.onclick = () => enviar(dec.perfilPrincipal, nova.checked);
      const filhos = [principal];
      if (dec.mostrarAtual) {
        const perfis = info.perfis || [];
        const rotuloAtual = dec.perfilPrincipal ? (perfis.find((p) => p.id === dec.perfilPrincipal)?.rotulo || dec.perfilPrincipal) : (dec.nomeModelo || 'Claude');
        filhos.push(el('p', 'orq-atual', t('orq.perfilAtual', { perfil: rotuloAtual }) + (info.esforco ? ` · ${t('orq.esforco', { nivel: info.esforco })}` : '')));
      }
      else if (dec.nomeModelo) filhos.push(el('p', 'orq-atual', t('orq.perfilAtual', { perfil: dec.nomeModelo }) + (dec.esforco ? ` · ${t('orq.esforco', { nivel: dec.esforco })}` : '')));
      if (dec.outras.length) {
        const grade = el('div', 'orq-motores');
        for (const x of dec.outras) {
          const b = el('button', 'botao orq-motor'); b.type = 'button'; b.dataset && (b.dataset.motor = x.motor);
          b.append(el('b', '', HARNESS[x.motor]), el('span', '', [x.nomeModelo, x.esforco].filter(Boolean).join(' · ') || t('time.modeloDoHarness')));
          b.disabled = !x.instalado;
          b.title = x.instalado ? t('orq.comecarCom', { harness: HARNESS[x.motor] }) : t('orq.naoInstalado', { harness: HARNESS[x.motor] });
          b.onclick = () => enviar(null, nova.checked, x.motor);
          grade.append(b);
        }
        filhos.push(el('p', 'orq-ou', t('orq.ouCom')), grade);
      }
      if (dec.mostrarPerfis && dec.opcoes.length) {
        const outros = el('div', 'orq-perfis');
        for (const p of dec.opcoes) {
          const b = el('button', 'botao pequeno', t('orq.com', { perfil: p.rotulo }));
          b.type = 'button';
          b.disabled = !p.temChave;
          b.title = p.temChave ? (p.modelo || 'Claude') : t('orq.semChave', { perfil: p.rotulo });
          b.onclick = () => enviar(p.id, nova.checked);
          outros.append(b);
        }
        filhos.push(outros);
      }
      const rotNova = el('label', 'orq-nova'); rotNova.append(nova, doc.createTextNode(` ${t('orq.conversaNova')}`));
      filhos.push(rotNova);
      caixa.replaceChildren(...filhos);
      caixa.hidden = false;
    }
    async function montar(reiniciar) {
      estado.reiniciar = !!reiniciar;
      const seq = (estado.seq += 1);
      let info = { perfis: [], atual: null, motor: 'claude' };
      try { info = await apiPerfis(); } catch (e) { /* sem perfis: só o Claude */ }
      if (seq !== estado.seq) return false; // resposta antiga: vale o pedido mais novo
      if (estaVivo()) { caixa.hidden = true; return false; } // orquestrador vivo: a caixa continua escondida
      montarCaixa(info, estado.reiniciar);
      return true;
    }
    function remontar() { return montar(estado.reiniciar); }
    return { montar, remontar, estado };
  }

  const api = { nomeHarness, caixaInicio, rotuloPapel, emCaixaInicio, deveCorrigirZoom, montarCopiaZoom, tratarEventoZoom, criarInicio };
  if (typeof window !== 'undefined') window.InicioOrq = api;
  if (typeof globalThis !== 'undefined') globalThis.InicioOrq = api;
})();
