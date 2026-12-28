/* Caixa de entrada no Estúdio: o mesmo painel do portal, só deste projeto. Título, motivo e fala de agente são dado:
   sempre textContent. "Abrir" leva, sem recarregar a página, a um lugar onde o dono vê o item e age (destino de cada
   tipo em caixa-rotas.js): o diálogo do item (motivo, Retomar, Orientar o orquestrador), o da sugestão (Virar intent,
   Descartar) ou o diálogo de outro módulo (Batedor, Freios, Time, Navegador). A URL leva ?item=<id> (history.pushState):
   Voltar fecha, o portal abre o Estúdio já no item, e item que sumiu mostra "Isso já foi resolvido". */
(() => {
  'use strict';
  window.I18N.somar({
    en: {
      'caixa.opcional': 'Optional ({n}): nothing here waits for you', 'caixa.soOpcional': 'Nothing waits for you. Optional ({n}):', 'caixa.botao': 'Inbox', 'caixa.titulo': 'Inbox', 'caixa.ajuda': 'What is waiting for you in this project. Seen leaves the counter; the item goes away when the problem does. The number counts only what waits for you.', 'caixa.vazio': 'Nothing is waiting for you right now.',
      'caixa.abrir': 'Open', 'caixa.visto': 'Seen', 'caixa.jaVisto': 'seen', 'caixa.g.alta': 'urgent', 'caixa.g.media': 'important', 'caixa.g.baixa': 'when you can',
      'caixa.tipo.pedido_navegador': 'browser request', 'caixa.tipo.bloqueada': 'demand blocked', 'caixa.tipo.revisao_teto': 'review round limit reached', 'caixa.tipo.rodadas_serie': 'fix-up rounds in a row', 'caixa.tipo.esgotada': 'attempts exhausted', 'caixa.tipo.pergunta_agente': 'agent on a question',
      'caixa.tipo.cota_sem_reserva': 'quota with no backup engine', 'caixa.tipo.troca_motor': 'engine switched to the backup', 'caixa.tipo.motor_volta': 'main engine back', 'caixa.tipo.config_fora': 'team.json changed outside the panel', 'caixa.tipo.entrega_protegida': 'delivery awaits your OK', 'caixa.tipo.spec_por_aprovar': 'SPEC to approve', 'caixa.tipo.intent_rascunho': 'draft intent', 'caixa.tipo.fundacao_pergunta': 'foundation: question for you to decide', 'caixa.tipo.fundacao_aprovacao': 'foundation awaits your approval',
      'caixa.tipo.vigia': 'watch could not fix', 'caixa.tipo.sugestao': 'review suggestion', 'caixa.tipo.pausa': 'pause', 'caixa.tipo.rascunho_batedor': 'scout draft', 'caixa.tipo.conferir_entrega': 'check delivery', 'caixa.tipo.resumo_dia': 'daily summary', 'caixa.tipo.outro': 'item',
      'caixa.resolvido': 'This has already been resolved.', 'caixa.tipo.team_por_commitar': 'team configuration to commit', 'caixa.team.carregando': 'Loading the diff…', 'caixa.team.commitar': 'Review and commit the team configuration', 'caixa.team.commitada': 'Team configuration committed.', 'caixa.team.invalido': 'Invalid team.json, fix it first: {erros}', 'caixa.team.chavesDono': 'This change touches owner keys: {chaves}. Check them before committing.', 'caixa.demanda': 'Demand', 'caixa.desde': 'Since', 'caixa.motivo': 'Reason', 'caixa.retomar': 'Resume', 'caixa.retomada': '{slug} resumed: the orchestrator continues', 'caixa.orientarAjuda': 'Guide the orchestrator (it receives this text in its terminal)', 'caixa.orientarVazio': 'Write what the orchestrator should do.', 'caixa.enviarOrq': 'Send to the orchestrator', 'caixa.enviado': 'Sent to the orchestrator', 'caixa.origem': 'From', 'caixa.origemRevisao': 'review of {slug}', 'caixa.lente': 'Lens', 'caixa.evidencia': 'File', 'caixa.virarIntent': 'Turn into draft intent', 'caixa.virou': 'Draft created: intent/{slug}.md', 'caixa.descartar': 'Discard', 'caixa.descartada': 'Suggestion discarded', 'caixa.erro.estado': 'This demand is no longer stopped.', 'caixa.erro.tentativas': 'Attempts exhausted: more attempts is the orchestrator’s call. Guide it below.', 'caixa.erro.sumiu': 'This has already been resolved.', 'caixa.retomadaPausa': '{slug} resumed, but the hub is paused: nothing starts until you lift the pause (Brakes).', 'caixa.abrirFreios': 'Open Brakes', 'caixa.erro.parada': 'A general stop is in effect: resume it in Brakes first.',
    },
    pt: {
      'caixa.opcional': 'Opcional ({n}): nada aqui espera você', 'caixa.soOpcional': 'Nada espera você. Opcional ({n}):', 'caixa.botao': 'Caixa de entrada', 'caixa.titulo': 'Caixa de entrada', 'caixa.ajuda': 'O que espera você neste projeto. Visto sai do contador; o item some quando o problema some. O número conta só o que espera você.', 'caixa.vazio': 'Nada espera você agora.',
      'caixa.abrir': 'Abrir', 'caixa.visto': 'Visto', 'caixa.jaVisto': 'visto', 'caixa.g.alta': 'urgente', 'caixa.g.media': 'importante', 'caixa.g.baixa': 'quando der',
      'caixa.tipo.pedido_navegador': 'pedido no navegador', 'caixa.tipo.bloqueada': 'demanda bloqueada', 'caixa.tipo.revisao_teto': 'teto de rodadas de revisão', 'caixa.tipo.rodadas_serie': 'rodadas de ajustes em série', 'caixa.tipo.esgotada': 'tentativas esgotadas', 'caixa.tipo.pergunta_agente': 'agente numa pergunta',
      'caixa.tipo.cota_sem_reserva': 'cota sem motor reserva', 'caixa.tipo.troca_motor': 'motor trocado pelo reserva', 'caixa.tipo.motor_volta': 'motor principal de volta', 'caixa.tipo.config_fora': 'team.json mudou fora do painel', 'caixa.tipo.entrega_protegida': 'entrega espera o seu OK', 'caixa.tipo.spec_por_aprovar': 'SPEC por aprovar', 'caixa.tipo.intent_rascunho': 'intent em rascunho', 'caixa.tipo.fundacao_pergunta': 'fundação: pergunta para você decidir', 'caixa.tipo.fundacao_aprovacao': 'fundação espera a sua aprovação',
      'caixa.tipo.vigia': 'vigia sem solução', 'caixa.tipo.sugestao': 'sugestão da revisão', 'caixa.tipo.pausa': 'pausa', 'caixa.tipo.rascunho_batedor': 'rascunho do batedor', 'caixa.tipo.conferir_entrega': 'conferir entrega', 'caixa.tipo.resumo_dia': 'resumo do dia', 'caixa.tipo.outro': 'item',
      'caixa.resolvido': 'Isso já foi resolvido.', 'caixa.tipo.team_por_commitar': 'configuração do time por commitar', 'caixa.team.carregando': 'Carregando o diff…', 'caixa.team.commitar': 'Revisar e commitar a configuração do time', 'caixa.team.commitada': 'Configuração do time commitada.', 'caixa.team.invalido': 'team.json inválido, corrija antes: {erros}', 'caixa.team.chavesDono': 'Esta mudança toca chaves do dono: {chaves}. Confira antes de commitar.', 'caixa.demanda': 'Demanda', 'caixa.desde': 'Desde', 'caixa.motivo': 'Motivo', 'caixa.retomar': 'Retomar', 'caixa.retomada': '{slug} retomada: o orquestrador continua', 'caixa.orientarAjuda': 'Orientar o orquestrador (ele recebe este texto no terminal)', 'caixa.orientarVazio': 'Escreva o que o orquestrador deve fazer.', 'caixa.enviarOrq': 'Enviar ao orquestrador', 'caixa.enviado': 'Enviado ao orquestrador', 'caixa.origem': 'De onde veio', 'caixa.origemRevisao': 'revisão de {slug}', 'caixa.lente': 'Lente', 'caixa.evidencia': 'Arquivo', 'caixa.virarIntent': 'Virar intent em rascunho', 'caixa.virou': 'Rascunho criado: intent/{slug}.md', 'caixa.descartar': 'Descartar', 'caixa.descartada': 'Sugestão descartada', 'caixa.erro.estado': 'Esta demanda já não está parada.', 'caixa.erro.tentativas': 'Tentativas esgotadas: liberar mais é decisão do orquestrador. Oriente-o abaixo.', 'caixa.erro.sumiu': 'Isso já foi resolvido.', 'caixa.retomadaPausa': '{slug} retomada, mas o hub está pausado: nada começa até tirar a pausa (Freios).', 'caixa.abrirFreios': 'Abrir Freios', 'caixa.erro.parada': 'Há uma parada geral em vigor: retome pelos Freios antes.',
    },
    es: {
      'caixa.opcional': 'Opcional ({n}): nada de esto te espera', 'caixa.soOpcional': 'Nada te espera. Opcional ({n}):', 'caixa.botao': 'Bandeja de entrada', 'caixa.titulo': 'Bandeja de entrada', 'caixa.ajuda': 'Lo que te espera en este proyecto. Lo visto sale del contador; el ítem desaparece cuando el problema desaparece. El número cuenta solo lo que te espera.', 'caixa.vazio': 'Nada te espera ahora.',
      'caixa.abrir': 'Abrir', 'caixa.visto': 'Visto', 'caixa.jaVisto': 'visto', 'caixa.g.alta': 'urgente', 'caixa.g.media': 'importante', 'caixa.g.baixa': 'cuando puedas',
      'caixa.tipo.pedido_navegador': 'pedido en el navegador', 'caixa.tipo.bloqueada': 'demanda bloqueada', 'caixa.tipo.revisao_teto': 'tope de rondas de revisión', 'caixa.tipo.rodadas_serie': 'rondas de ajustes en serie', 'caixa.tipo.esgotada': 'intentos agotados', 'caixa.tipo.pergunta_agente': 'agente en una pregunta',
      'caixa.tipo.cota_sem_reserva': 'cuota sin motor de reserva', 'caixa.tipo.troca_motor': 'motor cambiado por el de reserva', 'caixa.tipo.motor_volta': 'motor principal de vuelta', 'caixa.tipo.config_fora': 'team.json cambió fuera del panel', 'caixa.tipo.entrega_protegida': 'entrega espera tu OK', 'caixa.tipo.spec_por_aprovar': 'SPEC por aprobar', 'caixa.tipo.intent_rascunho': 'intent en borrador', 'caixa.tipo.fundacao_pergunta': 'fundación: pregunta para que decidas', 'caixa.tipo.fundacao_aprovacao': 'la fundación espera tu aprobación',
      'caixa.tipo.vigia': 'vigía sin solución', 'caixa.tipo.sugestao': 'sugerencia de la revisión', 'caixa.tipo.pausa': 'pausa', 'caixa.tipo.rascunho_batedor': 'borrador del explorador', 'caixa.tipo.conferir_entrega': 'revisar entrega', 'caixa.tipo.resumo_dia': 'resumen del día', 'caixa.tipo.outro': 'ítem',
      'caixa.resolvido': 'Esto ya se resolvió.', 'caixa.tipo.team_por_commitar': 'configuración del equipo por commitear', 'caixa.team.carregando': 'Cargando el diff…', 'caixa.team.commitar': 'Revisar y commitear la configuración del equipo', 'caixa.team.commitada': 'Configuración del equipo commiteada.', 'caixa.team.invalido': 'team.json inválido, corrígelo antes: {erros}', 'caixa.team.chavesDono': 'Este cambio toca claves del dueño: {chaves}. Revísalas antes de commitear.', 'caixa.demanda': 'Demanda', 'caixa.desde': 'Desde', 'caixa.motivo': 'Motivo', 'caixa.retomar': 'Reanudar', 'caixa.retomada': '{slug} reanudada: el orquestador sigue', 'caixa.orientarAjuda': 'Orientar al orquestador (recibe este texto en su terminal)', 'caixa.orientarVazio': 'Escribe lo que debe hacer el orquestador.', 'caixa.enviarOrq': 'Enviar al orquestador', 'caixa.enviado': 'Enviado al orquestador', 'caixa.origem': 'De dónde viene', 'caixa.origemRevisao': 'revisión de {slug}', 'caixa.lente': 'Lente', 'caixa.evidencia': 'Archivo', 'caixa.virarIntent': 'Convertir en intent borrador', 'caixa.virou': 'Borrador creado: intent/{slug}.md', 'caixa.descartar': 'Descartar', 'caixa.descartada': 'Sugerencia descartada', 'caixa.erro.estado': 'Esta demanda ya no está detenida.', 'caixa.erro.tentativas': 'Intentos agotados: liberar más es decisión del orquestador. Oriéntalo abajo.', 'caixa.erro.sumiu': 'Esto ya se resolvió.', 'caixa.retomadaPausa': '{slug} reanudada, pero el hub está en pausa: nada empieza hasta quitar la pausa (Frenos).', 'caixa.abrirFreios': 'Abrir Frenos', 'caixa.erro.parada': 'Hay una parada general vigente: reanúdala primero en Frenos.',
    },
  });
  const { api, t, el, $ } = window.Estudio;
  const tipoDe = (tipo) => { const k = `caixa.tipo.${tipo}`; return t(k) === k ? t('caixa.tipo.outro') : t(k); };

  const botao = el('button', 'icone caixa-botao'); botao.type = 'button'; botao.id = 'caixa';
  botao.dataset.dicaChave = 'caixa.botao';
  botao.innerHTML = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 13h5l2 3h4l2-3h5M5.5 5h13L21 13v6H3v-6z"/></svg>';
  const num = el('span', 'caixa-num'); num.hidden = true; botao.append(num);
  $('#time').before(botao);

  const dlg = el('dialog', 'time-dialogo caixa-dialogo'); dlg.id = 'caixa-dialogo'; dlg.setAttribute('aria-labelledby', 'caixa-titulo');
  const form = el('form'); form.method = 'dialog';
  const topo = el('header'); const titulo = el('h2'); titulo.id = 'caixa-titulo'; titulo.dataset.i18n = 'caixa.titulo'; topo.append(titulo);
  const ajuda = el('p', 'time-ajuda'); ajuda.dataset.i18n = 'caixa.ajuda';
  const lista = el('ul', 'caixa-lista');
  const status = el('p', 'time-status'); status.setAttribute('role', 'status');
  const rodape = el('footer'); const fechar = el('button', 'botao pequeno'); fechar.type = 'submit'; fechar.dataset.i18n = 'met.fechar'; rodape.append(fechar);
  form.append(topo, ajuda, lista, status, rodape); dlg.append(form); document.body.append(dlg);
  // Só nos elementos deste módulo: aplicar na página inteira desfaz textos que o Estúdio troca sozinho.
  window.I18N.aplicar(dlg);

  let estado = { itens: [], contador: 0 };

  function desenharContador() {
    num.hidden = !estado.contador;
    num.textContent = estado.contador > 99 ? '99+' : String(estado.contador);
    botao.setAttribute('aria-label', estado.contador ? `${t('caixa.botao')} (${estado.contador})` : t('caixa.botao'));
  }

  function item(i) {
    const li = el('li', `caixa-item ${i.gravidade}${i.visto ? ' visto' : ''}`);
    const corpo = el('div');
    const cab = el('p', 'caixa-cab');
    cab.append(el('span', `caixa-g ${i.gravidade}`, t(`caixa.g.${i.gravidade}`)), el('span', '', tipoDe(i.tipo)));
    if (i.slug) cab.append(el('span', 'caixa-slug', i.slug));
    if (i.desde) cab.append(el('span', 'caixa-desde', new Date(i.desde).toLocaleString(window.I18N.locale)));
    corpo.append(cab);
    if (i.titulo) corpo.append(el('p', 'caixa-titulo', i.titulo));
    if (i.detalhe) corpo.append(el('p', 'caixa-detalhe', i.detalhe));
    const acoes = el('div', 'caixa-acoes');
    // Todo item tem destino (caixa-rotas.js): abre no lugar, sem recarregar a página.
    const abrir = el('button', 'botao pequeno primario', t('caixa.abrir')); abrir.type = 'button';
    abrir.setAttribute('aria-label', `${t('caixa.abrir')}: ${tipoDe(i.tipo)}${i.slug ? ` ${i.slug}` : ''}`);
    abrir.onclick = () => { dlg.close(); abrirItem(i, { empilhar: true }); };
    acoes.append(abrir);
    if (i.visto) acoes.append(el('span', 'caixa-desde', t('caixa.jaVisto')));
    else {
      const v = el('button', 'botao pequeno', t('caixa.visto')); v.type = 'button';
      v.onclick = async () => {
        v.disabled = true;
        try { await api('api/caixa/visto', { method: 'POST', body: JSON.stringify({ id: i.id }) }); } catch (e) { status.textContent = e.message; }
        await atualizar(true);
      };
      acoes.append(v);
    }
    li.append(corpo, acoes);
    return li;
  }

  function desenharLista() {
    // Primeiro o que espera o dono (é o que o número conta); o opcional vem depois, com título próprio.
    const opcionais = estado.itens.filter((i) => i.gravidade === 'baixa');
    const dele = estado.itens.filter((i) => i.gravidade !== 'baixa');
    const divisa = opcionais.length ? [el('li', 'caixa-divisa', t(dele.length ? 'caixa.opcional' : 'caixa.soOpcional', { n: opcionais.length }))] : [];
    lista.replaceChildren(...dele.map(item), ...divisa, ...opcionais.map(item));
    status.textContent = estado.itens.length ? '' : t('caixa.vazio');
  }

  async function atualizar(forcar) {
    let novo;
    try { novo = await api(`api/caixa?idioma=${window.I18N.idioma}`); } catch (e) { return; } // Estúdio reiniciando: tenta na próxima
    if (!forcar && JSON.stringify(novo) === JSON.stringify(estado)) return;
    estado = novo;
    desenharContador();
    if (dlg.open) desenharLista();
  }

  botao.addEventListener('click', () => { desenharLista(); dlg.showModal(); atualizar(true); });
  // ---------- diálogo do item: ver e agir ----------
  const dlgI = el('dialog', 'time-dialogo caixa-dialogo caixa-item-dialogo'); dlgI.id = 'caixa-item'; dlgI.setAttribute('aria-labelledby', 'caixa-item-titulo');
  const formI = el('form'); formI.method = 'dialog';
  const topoI = el('header'); const tituloI = el('h2'); tituloI.id = 'caixa-item-titulo'; topoI.append(tituloI);
  const corpoI = el('div', 'caixa-item-corpo');
  const acoesI = el('div', 'caixa-acoes caixa-item-acoes');
  const statusI = el('p', 'time-status'); statusI.setAttribute('role', 'status');
  const rodapeI = el('footer'); const fecharI = el('button', 'botao pequeno'); fecharI.type = 'submit'; fecharI.dataset.i18n = 'met.fechar'; rodapeI.append(fecharI);
  formI.append(topoI, corpoI, acoesI, statusI, rodapeI); dlgI.append(formI); document.body.append(dlgI);
  window.I18N.aplicar(dlgI);

  const POST = (corpo) => ({ method: 'POST', body: JSON.stringify(corpo) });
  const campo = (rotulo, valor, cls = '') => { const p = el('p', `caixa-campo ${cls}`); p.append(el('span', 'caixa-rotulo', rotulo), el('span', 'caixa-valor', valor)); return p; };
  const botaoI = (chave, cls = 'botao pequeno') => { const b = el('button', cls, t(chave)); b.type = 'button'; return b; };
  const textoErro = (e) => { const k = `caixa.erro.${e?.codigo}`; return e?.codigo && t(k) !== k ? t(k) : e?.message || String(e); };
  async function agirI(fn) {
    statusI.textContent = '';
    const bs = [...dlgI.querySelectorAll('.caixa-item-corpo button, .caixa-item-acoes button')];
    for (const b of bs) b.disabled = true;
    try { await fn(); } catch (e) { statusI.textContent = textoErro(e); }
    for (const b of bs) b.disabled = false;
  }
  // Ação feita: fecha o diálogo e confirma no aviso do Estúdio.
  async function concluir(chave, vars) {
    window.Modais?.limpar(dlgI); dlgI.close();
    window.Estudio.notificar({ titulo: t(chave, vars), texto: '', marca: null, tipo: 'ok' });
    await atualizar(true);
  }
  function botaoVisto(id, jaVisto) {
    if (jaVisto) return null;
    const v = botaoI('caixa.visto');
    v.onclick = () => agirI(async () => {
      try { await api('api/caixa/visto', POST({ id })); } catch (e) { /* já sumiu: nada a marcar */ }
      dlgI.close(); await atualizar(true);
    });
    return v;
  }
  function mostrarDialogo(titulo, corpo, acoes) {
    tituloI.textContent = titulo;
    corpoI.replaceChildren(...corpo.filter(Boolean));
    acoesI.replaceChildren(...acoes.filter(Boolean));
    acoesI.hidden = !acoesI.children.length;
    statusI.textContent = '';
    if (!dlgI.open) dlgI.showModal();
    (acoesI.querySelector('button') || corpoI.querySelector('textarea') || fecharI).focus();
  }
  function mostrarResolvido(id) {
    mostrarDialogo(t('caixa.titulo'), [el('p', 'caixa-resolvido', t('caixa.resolvido'))], [botaoVisto(id, false)]);
  }
  /** Texto livre para o orquestrador, no terminal dele. */
  function orientar(i) {
    const box = el('div', 'caixa-orientar');
    const rot = el('label', 'freios-rotulo', t('caixa.orientarAjuda')); rot.htmlFor = 'caixa-orientar';
    const area = el('textarea', 'freios-protegidos'); area.id = 'caixa-orientar'; area.rows = 3; area.dataset.sujoFoco = '';
    const enviar = botaoI('caixa.enviarOrq', 'botao pequeno primario');
    enviar.onclick = () => {
      const txt = area.value.trim();
      if (!txt) { statusI.textContent = t('caixa.orientarVazio'); area.focus(); return; }
      agirI(async () => {
        await api('api/orq/enviar', POST({ texto: `[caixa de entrada · ${i.tipo}${i.slug ? ` · ${i.slug}` : ''}] ${txt}` }));
        await concluir('caixa.enviado');
      });
    };
    box.append(rot, area, enviar);
    return box;
  }
  function botaoFreios() {
    const b = botaoI('caixa.abrirFreios', 'botao pequeno primario caixa-freios');
    b.onclick = async () => { dlgI.close(); await window.Estudio.abrirDestino('freios', { secao: 'estado' }); };
    return b;
  }
  function mostrarItem(i, d) {
    const parada = ['bloqueada', 'esgotada'].includes(i.tipo);
    const corpo = [
      i.slug ? campo(t('caixa.demanda'), i.slug, 'caixa-mono') : null,
      i.desde ? campo(t('caixa.desde'), new Date(i.desde).toLocaleString(window.I18N.locale)) : null,
      i.titulo ? (parada ? campo(t('caixa.motivo'), i.titulo, 'caixa-motivo') : el('p', 'caixa-titulo', i.titulo)) : null,
      i.detalhe ? el('p', 'caixa-detalhe', i.detalhe) : null,
      d.acoes?.includes('orientar') ? orientar(i) : null,
    ];
    const acoes = [];
    if (d.acoes?.includes('retomar')) {
      const b = botaoI('caixa.retomar', 'botao pequeno primario');
      b.onclick = () => agirI(async () => {
        let resp;
        try { resp = await api('api/caixa/retomar', POST({ slug: i.slug })); } catch (e) { if (e.codigo === 'parada' && !acoesI.querySelector('.caixa-freios')) acoesI.append(botaoFreios()); throw e; }
        const depois = R.depoisDeRetomar(resp);
        // A demanda voltou a "rodando": o orquestrador conduz de novo (abre se estiver fechado). Hub pausado: nada
        // começa, então o /run não sai; o dono vê o aviso com o caminho para os Freios.
        if (depois.run) {
          api('api/orq/enviar', POST({ texto: `[caixa de entrada] O dono retomou ${i.slug} pelo Estúdio. Continue com /agy-sdlc:run ${i.slug}.` })).catch(() => {});
          await concluir(depois.aviso, { slug: i.slug });
          return;
        }
        acoesI.replaceChildren(botaoFreios());
        statusI.textContent = t(depois.aviso, { slug: i.slug });
        await atualizar(true);
      });
      acoes.push(b);
    }
    if (d.acoes?.includes('commitar_team')) {
      // W4b: o dono revê o diff do team.json (texto puro) e commita só esse arquivo. O hub confere JSON e branch.
      const pre = el('pre', 'caixa-diff'); pre.textContent = t('caixa.team.carregando');
      const aviso = el('p', 'caixa-detalhe');
      corpo.push(aviso, pre);
      const b = botaoI('caixa.team.commitar', 'botao pequeno primario'); b.disabled = true;
      api('api/caixa/team').then((r) => {
        if (!r.pendente) { dlgI.close(); atualizar(true); return; }
        pre.textContent = r.diff;
        aviso.textContent = !r.valido ? t('caixa.team.invalido', { erros: r.erros.join('; ') }) : r.chavesDono.length ? t('caixa.team.chavesDono', { chaves: r.chavesDono.join(', ') }) : '';
        b.disabled = !r.valido;
      }).catch((e) => { pre.textContent = textoErro(e); });
      b.onclick = () => agirI(async () => { await api('api/caixa/team/commitar', POST({})); await concluir('caixa.team.commitada'); });
      acoes.push(b);
    }
    acoes.push(botaoVisto(i.id, i.visto));
    mostrarDialogo(tipoDe(i.tipo), corpo, acoes);
  }
  async function mostrarSugestao(i, d) {
    let s = null;
    try { s = (await api(`api/revisao/sugestoes?slug=${encodeURIComponent(d.slug)}`)).sugestoes.find((x) => x.id === d.foco); } catch (e) { /* demanda sumiu */ }
    if (!s || s.intent || s.descartada) return mostrarResolvido(i.id);
    const lente = t(s.lente === 'conformidade' ? 'rev.conformidade' : `sub.lente.${s.lente}`);
    const corpo = [
      el('p', 'caixa-titulo', s.texto),
      campo(t('caixa.origem'), t('caixa.origemRevisao', { slug: d.slug })),
      campo(t('caixa.lente'), lente.replace(/^[^:]*:\s*/, '')),
      s.evidencia ? campo(t('caixa.evidencia'), s.evidencia, 'caixa-mono') : null,
    ];
    const virar = botaoI('caixa.virarIntent', 'botao pequeno primario');
    virar.onclick = () => agirI(async () => { const r = await api('api/revisao/intent', POST({ slug: d.slug, id: s.id })); await concluir('caixa.virou', { slug: r.slug }); });
    const descartar = botaoI('caixa.descartar');
    descartar.onclick = () => agirI(async () => { await api('api/caixa/descartar', POST({ slug: d.slug, id: s.id })); await concluir('caixa.descartada'); });
    mostrarDialogo(tipoDe(i.tipo), corpo, [virar, descartar, botaoVisto(i.id, i.visto)]);
  }

  // ---------- roteador: item → destino, sem recarregar ----------
  const R = window.CaixaRotas;
  const limparUrl = () => { const s = R.semPedido(location.search); if (s !== location.search) history.replaceState(null, '', location.pathname + s); };
  // O destino fechou: o Voltar do navegador volta para onde estava (desfaz o pushState) ou a URL perde o ?item.
  // history.back() é assíncrono: até o popstate dele chegar, um Abrir novo espera (senão o back desfaria o item novo)
  // e o popstate dele não fecha nada (o dono pode já ter aberto outro diálogo).
  let voltando = null; let fimVolta = null;
  function sair(id) {
    if (history.state?.caixaItem !== id || new URLSearchParams(location.search).get('item') !== id) { limparUrl(); return; }
    voltando = new Promise((ok) => { fimVolta = () => { clearTimeout(t); voltando = null; fimVolta = null; ok(); }; const t = setTimeout(fimVolta, 1500); });
    history.back();
  }
  async function irPara(i, d) {
    const naTela = d.slug ? await window.Estudio.verDemanda(d.slug) : false;
    if (naTela && d.agente && window.Estudio.temCard(d.agente)) window.Estudio.selecionar(d.agente);
    switch (d.modulo) {
      case 'item': return mostrarItem(i, d);
      case 'sugestao': return mostrarSugestao(i, d);
      case 'demanda':
        // Pergunta de agente: o card dele fica selecionado, com o terminal; o aviso repete a pergunta.
        if (!naTela) return mostrarItem(i, { ...d, acoes: ['orientar'] });
        window.Estudio.notificar({ titulo: `${tipoDe(i.tipo)}${i.titulo ? ` · ${i.titulo}` : ''}`, texto: i.detalhe || '', marca: 'antigravity', tipo: 'alerta' });
        return null;
      case 'time': { const b = $('#time'); if (b) { b.click(); return null; } return mostrarItem(i, d); }
      case 'navegador': { const b = $('#navegador'); if (b && !b.hidden) { b.click(); return null; } return mostrarItem(i, d); }
      default: if (!(await window.Estudio.abrirDestino(d.modulo, d))) return mostrarItem(i, d);
    }
    return null;
  }
  // Item aberto agora: quando o último diálogo fecha (mesmo antes de o módulo terminar de carregar), a URL sai do item.
  // Enquanto o destino abre, fechar não conta: o close da própria lista da caixa chega depois (evento em fila); quem
  // fechou o destino durante a carga é visto na conferência do fim de abrirItem.
  let itemAberto = null; let abrindo = false;
  const terminar = () => { const id = itemAberto; itemAberto = null; if (id) sair(id); };
  document.addEventListener('close', () => { if (itemAberto && !abrindo && !document.querySelector('dialog[open]')) terminar(); }, true);
  /** Abre o item. `empilhar`: clique na caixa (a URL ganha ?item=<id> com pushState). */
  async function abrirItem(i, { empilhar = false } = {}) {
    itemAberto = i.id; abrindo = true;
    if (empilhar) { if (voltando) await voltando; history.pushState({ caixaItem: i.id }, '', location.pathname + R.comItem(location.search, i.id)); }
    try {
      await irPara(i, R.destinoDe(i));
      await new Promise((r) => setTimeout(r, 80)); // o módulo pode abrir o diálogo depois de um await
    } finally { abrindo = false; }
    // Destino sem diálogo (card selecionado) ou já fechado: a URL volta agora.
    if (itemAberto === i.id && !document.querySelector('dialog[open]')) terminar();
  }
  /** Pedido da URL (?item=… do portal ou de um link; ?slug=…&aprovar|conferir|resumo antigo). */
  async function abrirPedido(p) {
    if (!history.state?.caixaItem) limparUrl(); // veio de fora: F5 não abre de novo
    if (p.destino) { await window.Estudio.abrirDestino(p.destino.modulo, p.destino); return; }
    await atualizar(true);
    const i = estado.itens.find((x) => x.id === p.item);
    if (!i) { mostrarResolvido(p.item); return; }
    await abrirItem(i);
  }
  const fecharTudo = () => { for (const d of document.querySelectorAll('dialog[open]')) d.close(); };
  window.addEventListener('popstate', () => {
    if (R.aoPopstate(location.search, { voltando: !!fimVolta, abrir: abrirPedido, fecharTudo }) === 'volta') fimVolta(); // o back do sair()
  });
  // Chegada com pedido na URL: espera os módulos e o primeiro estado (a lista de demandas) antes de abrir.
  const pedidoInicial = R.lerPedido(location.search);
  if (pedidoInicial) {
    let feito = false;
    const ir = () => window.Estudio.aoEstado(() => { if (feito) return; feito = true; setTimeout(() => abrirPedido(pedidoInicial), 0); });
    if (document.readyState === 'complete') ir(); else window.addEventListener('load', ir, { once: true });
  }
  window.addEventListener('idioma', () => { window.I18N.aplicar(dlg); desenharContador(); atualizar(true).then(() => { if (dlg.open) desenharLista(); }); });
  desenharContador();
  atualizar();
  setInterval(atualizar, 30000);
})();
