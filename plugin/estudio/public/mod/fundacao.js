/* Diálogo "Fundação": o dono descreve o produto, decide as divergências do debate (perguntas fechadas) e lê, edita e aprova a visão
   proposta. Só a aprovação grava o VISION.md. O texto de agente e do projeto é dado: sempre textContent. */
(() => {
  'use strict';
  window.I18N.somar({
    en: { 'fundacao.botao': 'Foundation', 'fundacao.timeDecide': 'Let the team decide', 'fundacao.timeDecideAjuda': 'The three roles vote on each point and the hub records who voted for what. You still approve the result.', 'fundacao.titulo': 'Project foundation', 'fundacao.ajuda': 'Product, architect and quality debate your product in two rounds. You only decide what they disagree on, then read, edit and approve the proposed vision. Approving copies it to VISION.md; agents never write it.', 'fundacao.descricao': 'Describe the product: what it is, who uses it, what it must do', 'fundacao.iniciar': 'Start the foundation', 'fundacao.rodar': 'Run next stage', 'fundacao.estagio': 'Stage: {estagio}', 'fundacao.estado.rodando': 'Agents are working.', 'fundacao.estado.aguardando_dono': 'Waiting for your decision on the questions below.', 'fundacao.estado.aguardando_aprovacao': 'Read, edit and approve the proposed vision.', 'fundacao.estado.aprovada': 'Foundation approved.', 'fundacao.estado.bloqueada': 'Blocked: {motivo}', 'fundacao.estado.nao_iniciada': 'Not started.', 'fundacao.modo': 'Gate (team.json): {modo}', 'fundacao.perguntas': 'Divergences', 'fundacao.recomendam': 'recommended by {papeis}', 'fundacao.responder': 'Send answers', 'fundacao.livre': 'Or write your own answer', 'fundacao.decisoes': 'Decisions', 'fundacao.proposta': 'Proposed vision (editable)', 'fundacao.aprovar': 'Approve and write VISION.md', 'fundacao.confirma': 'Copy this text to VISION.md and approve the foundation?', 'fundacao.aprovada': 'Foundation approved. VISION.md written.', 'fundacao.enviada': 'Answers sent.', 'fundacao.carregando': 'Loading the foundation…', 'fundacao.existente': 'Existing project: the architect draws what exists and lists deviations as backlog; nothing is refactored.', 'fundacao.erro.origem': 'The foundation only changes from the Studio page.' },
    pt: { 'fundacao.botao': 'Fundação', 'fundacao.timeDecide': 'Deixar o time decidir', 'fundacao.timeDecideAjuda': 'Os três papéis votam em cada ponto e o hub anota quem votou em quê. A aprovação final continua sua.', 'fundacao.titulo': 'Fundação do projeto', 'fundacao.ajuda': 'Produto, arquiteto e qualidade debatem o seu produto em duas rodadas. Você decide só o que eles divergem, depois lê, edita e aprova a visão proposta. Aprovar copia para o VISION.md; agente nunca o grava.', 'fundacao.descricao': 'Descreva o produto: o que é, quem usa, o que precisa fazer', 'fundacao.iniciar': 'Iniciar a fundação', 'fundacao.rodar': 'Rodar o próximo estágio', 'fundacao.estagio': 'Estágio: {estagio}', 'fundacao.estado.rodando': 'Os agentes estão trabalhando.', 'fundacao.estado.aguardando_dono': 'Espera a sua decisão nas perguntas abaixo.', 'fundacao.estado.aguardando_aprovacao': 'Leia, edite e aprove a visão proposta.', 'fundacao.estado.aprovada': 'Fundação aprovada.', 'fundacao.estado.bloqueada': 'Bloqueada: {motivo}', 'fundacao.estado.nao_iniciada': 'Ainda não iniciada.', 'fundacao.modo': 'Gate (team.json): {modo}', 'fundacao.perguntas': 'Divergências', 'fundacao.recomendam': 'recomendado por {papeis}', 'fundacao.responder': 'Enviar respostas', 'fundacao.livre': 'Ou escreva a sua resposta', 'fundacao.decisoes': 'Decisões', 'fundacao.proposta': 'Visão proposta (editável)', 'fundacao.aprovar': 'Aprovar e gravar o VISION.md', 'fundacao.confirma': 'Copiar este texto para o VISION.md e aprovar a fundação?', 'fundacao.aprovada': 'Fundação aprovada. VISION.md gravado.', 'fundacao.enviada': 'Respostas enviadas.', 'fundacao.carregando': 'Carregando a fundação…', 'fundacao.existente': 'Projeto existente: o arquiteto desenha o que existe e lista os desvios como backlog; nada é refatorado.', 'fundacao.erro.origem': 'A fundação só muda pela página do Estúdio.' },
    es: { 'fundacao.botao': 'Fundación', 'fundacao.timeDecide': 'Dejar que el equipo decida', 'fundacao.timeDecideAjuda': 'Los tres roles votan cada punto y el hub registra quién votó qué. La aprobación final sigue siendo tuya.', 'fundacao.titulo': 'Fundación del proyecto', 'fundacao.ajuda': 'Producto, arquitecto y calidad debaten tu producto en dos rondas. Tú decides solo en lo que discrepan, luego lees, editas y apruebas la visión propuesta. Aprobar la copia a VISION.md; los agentes nunca la escriben.', 'fundacao.descricao': 'Describe el producto: qué es, quién lo usa, qué debe hacer', 'fundacao.iniciar': 'Iniciar la fundación', 'fundacao.rodar': 'Ejecutar la siguiente etapa', 'fundacao.estagio': 'Etapa: {estagio}', 'fundacao.estado.rodando': 'Los agentes están trabajando.', 'fundacao.estado.aguardando_dono': 'Espera tu decisión en las preguntas de abajo.', 'fundacao.estado.aguardando_aprovacao': 'Lee, edita y aprueba la visión propuesta.', 'fundacao.estado.aprovada': 'Fundación aprobada.', 'fundacao.estado.bloqueada': 'Bloqueada: {motivo}', 'fundacao.estado.nao_iniciada': 'Aún no iniciada.', 'fundacao.modo': 'Gate (team.json): {modo}', 'fundacao.perguntas': 'Divergencias', 'fundacao.recomendam': 'recomendado por {papeis}', 'fundacao.responder': 'Enviar respuestas', 'fundacao.livre': 'O escriba su respuesta', 'fundacao.decisoes': 'Decisiones', 'fundacao.proposta': 'Visión propuesta (editable)', 'fundacao.aprovar': 'Aprobar y escribir VISION.md', 'fundacao.confirma': '¿Copiar este texto a VISION.md y aprobar la fundación?', 'fundacao.aprovada': 'Fundación aprobada. VISION.md escrito.', 'fundacao.enviada': 'Respuestas enviadas.', 'fundacao.carregando': 'Cargando la fundación…', 'fundacao.existente': 'Proyecto existente: el arquitecto dibuja lo que existe y lista las desviaciones como backlog; no se refactoriza nada.', 'fundacao.erro.origem': 'La fundación solo cambia desde la página del Estudio.' },
  });
  const { api, t, el, $ } = window.Estudio;

  const botao = el('button', 'icone'); botao.type = 'button'; botao.id = 'fundacao';
  botao.dataset.dicaChave = 'fundacao.botao'; botao.dataset.i18nAria = 'fundacao.botao';
  botao.innerHTML = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 3 8l9 5 9-5-9-5z"/><path d="m3 13 9 5 9-5"/><path d="m3 17 9 5 9-5"/></svg>';
  ($('#visao') || $('#freios') || $('#licoes') || $('#time')).after(botao);

  const dlg = el('dialog', 'time-dialogo fundacao-dialogo'); dlg.id = 'fundacao-dialogo'; dlg.setAttribute('aria-labelledby', 'fundacao-titulo');
  const form = el('form'); form.method = 'dialog';
  const topo = el('header'); const titulo = el('h2'); titulo.id = 'fundacao-titulo'; titulo.dataset.i18n = 'fundacao.titulo'; topo.append(titulo);
  const ajuda = el('p', 'time-ajuda'); ajuda.dataset.i18n = 'fundacao.ajuda';
  const situacao = el('p', 'fundacao-situacao'); situacao.setAttribute('aria-live', 'polite');
  const corpo = el('div', 'fundacao-corpo');
  const status = el('p', 'time-status'); status.setAttribute('role', 'status');
  const rodape = el('footer');
  const fechar = el('button', 'botao pequeno'); fechar.type = 'submit'; fechar.dataset.i18n = 'met.fechar';
  rodape.append(fechar);
  form.append(topo, ajuda, situacao, corpo, status, rodape); dlg.append(form); document.body.append(dlg);
  window.I18N.aplicar(dlg); botao.setAttribute('aria-label', t('fundacao.botao'));
  window.addEventListener('idioma', () => botao.setAttribute('aria-label', t('fundacao.botao')));

  let atual = null;
  let espera = null;
  const textoErro = (e) => (e?.codigo && window.I18N.t(`fundacao.erro.${e.codigo}`) !== `fundacao.erro.${e.codigo}` ? t(`fundacao.erro.${e.codigo}`) : e?.message || String(e));
  const botaoDe = (chave, fn, primario) => { const b = el('button', `botao pequeno${primario ? ' primario' : ''}`, t(chave)); b.type = 'button'; b.onclick = async () => { b.disabled = true; status.textContent = ''; try { await fn(); } catch (e) { status.textContent = textoErro(e); } b.disabled = false; }; return b; };
  const post = (rota, corpoJson) => api(`api/fundacao/${rota}`, { method: 'POST', body: JSON.stringify(corpoJson || {}) });

  function desenhar(r) {
    atual = r;
    clearTimeout(espera);
    const e = r.estado || 'nao_iniciada';
    situacao.textContent = [t(`fundacao.estado.${e}`, { motivo: r.motivo || '' }), r.estagio ? t('fundacao.estagio', { estagio: r.estagio }) : '', t('fundacao.modo', { modo: r.modo })].filter(Boolean).join(' · ');
    const blocos = [];
    if (!r.existe) {
      const d = el('textarea', 'visao-texto'); d.rows = 6; d.setAttribute('aria-label', t('fundacao.descricao')); d.placeholder = t('fundacao.descricao');
      blocos.push(d, botaoDe('fundacao.iniciar', async () => { desenhar(await post('iniciar', { descricao: d.value })); acompanhar(); }, true));
    } else {
      if (r.existente) blocos.push(el('p', 'time-ajuda', t('fundacao.existente')));
      if (r.decisoes?.length) {
        const h = el('h3', 'visao-h', t('fundacao.decisoes')); const ul = el('ul');
        for (const d of r.decisoes) ul.append(el('li', '', `${d.id} [${d.tema}]: ${d.escolha}`));
        blocos.push(h, ul);
      }
      if (e === 'aguardando_dono') {
        const escolhas = {}; const livres = {};
        blocos.push(el('h3', 'visao-h', t('fundacao.perguntas')));
        blocos.push(botaoDe('fundacao.timeDecide', async () => { desenhar(await post('time-decide')); acompanhar(); }, true), el('p', 'time-ajuda', t('fundacao.timeDecideAjuda')));
        for (const q of r.perguntas.filter((x) => !x.resposta)) {
          const fs = el('fieldset'); fs.append(el('legend', '', `${q.id} ${q.tema}`));
          for (const o of q.opcoes) {
            // Caixas, não botões de rádio: opções que se completam podem ser marcadas juntas (cada marcada vira uma decisão).
            const l = el('label'); const rd = el('input'); rd.type = 'checkbox'; rd.name = q.id; rd.value = o.id;
            rd.onchange = () => { const s = new Set(escolhas[q.id] || []); if (rd.checked) s.add(o.id); else s.delete(o.id); escolhas[q.id] = [...s]; };
            l.append(rd, el('span', '', ` ${o.escolha} (${t('fundacao.recomendam', { papeis: o.papeis.join(', ') })})`));
            fs.append(l, el('br'));
          }
          // Resposta livre: vale em toda pergunta (obrigatória nas adiadas ao dono, sem opção dos papéis).
          const li = el('textarea'); li.rows = 2; li.placeholder = t('fundacao.livre'); li.setAttribute('aria-label', `${q.id} ${t('fundacao.livre')}`);
          li.oninput = () => { livres[q.id] = li.value.trim(); };
          fs.append(li);
          blocos.push(fs);
        }
        blocos.push(botaoDe('fundacao.responder', async () => { desenhar(await post('responder', { respostas: { ...Object.fromEntries(Object.entries(escolhas).filter(([, v]) => v.length)), ...Object.fromEntries(Object.entries(livres).filter(([, v]) => v).map(([k, v]) => [k, { texto: v }])) } })); status.textContent = t('fundacao.enviada'); acompanhar(); }, true));
      }
      if (e === 'aguardando_aprovacao' || e === 'aprovada') {
        const rot = el('label', 'freios-rotulo', t('fundacao.proposta')); const p = el('textarea', 'visao-texto'); p.rows = 18; p.value = r.proposta || ''; p.readOnly = e === 'aprovada'; rot.htmlFor = p.id = 'fundacao-proposta';
        blocos.push(rot, p);
        if (e === 'aguardando_aprovacao') blocos.push(botaoDe('fundacao.aprovar', async () => { if (!confirm(t('fundacao.confirma'))) return; desenhar(await post('aprovar', { texto: p.value })); status.textContent = t('fundacao.aprovada'); }, true));
      }
      if (e === 'rodando' || e === 'bloqueada') blocos.push(botaoDe('fundacao.rodar', async () => { await post('rodar'); acompanhar(); }));
    }
    corpo.replaceChildren(...blocos);
  }
  // Os agentes rodam no hub: enquanto "rodando", o diálogo aberto consulta o estado.
  function acompanhar() {
    clearTimeout(espera);
    if (!dlg.open) return;
    espera = setTimeout(async () => { try { const r = await api('api/fundacao'); if (r.estado !== atual?.estado || r.estagio !== atual?.estagio) desenhar(r); } catch (e) { status.textContent = textoErro(e); } if (atual?.estado === 'rodando') acompanhar(); }, 3000);
  }
  async function carregar() {
    status.textContent = t('fundacao.carregando');
    try { desenhar(await api('api/fundacao')); status.textContent = ''; if (atual.estado === 'rodando') acompanhar(); } catch (e) { status.textContent = textoErro(e); }
  }
  botao.addEventListener('click', () => { corpo.replaceChildren(); dlg.showModal(); carregar(); });
  dlg.addEventListener('close', () => clearTimeout(espera));
  window.addEventListener('idioma', () => { if (atual) desenhar(atual); });
})();
