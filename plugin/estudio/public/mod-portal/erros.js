/* Erros no portal: o que deu problema em todos os projetos, somado por causa, para saber o que corrigir primeiro no Batuta.
   Texto de erro, comando e nome de projeto são dado: só textContent. A lista só é lida com a janela aberta. */
(() => {
  'use strict';
  const P = window.Portal;
  const { api, el, $ } = P;
  const TEXTOS = {
    pt: {
      botao: 'Erros', titulo: 'Erros', fechar: 'Fechar', explica: 'O que deu problema em todos os projetos desta máquina, do que mais se repete ao que menos se repete. Clique num item para ver onde foi.',
      vazio: 'Nenhum erro neste período.', lendo: 'Lendo…', falhou: 'Não deu para ler: ', d7: '7 dias', d30: '30 dias', d0: 'Tudo', periodo: 'Período', filtro: 'Tipo', ultima: 'última vez', projetos: 'Projetos', exemplos: 'Casos mais recentes',
      semMotivo: 'O motivo não foi guardado (registro antigo).', ferramentaFalhou: '{motor}: a ferramenta {codigo} falhou', comandoErro: '{motor}: comando terminou com erro', outra: 'outra IA',
      't.todos': 'Todos', 't.ferramenta': 'Ferramenta falhou', 't.trava': 'Trava barrou', 't.sessao': 'IA caiu ou não abriu', 't.demanda': 'Trabalho parou', 't.comando': 'Comando com erro',
      'e.ferramenta': 'A IA foi usar uma ferramenta e deu problema.', 'e.trava': 'O Batuta não deixou a IA fazer algo. É o certo quando era proibido; a mesma trava muitas vezes pode ser defeito dela.', 'e.sessao': 'A IA não abriu, caiu, travou ou ficou sem cota.', 'e.demanda': 'O trabalho parou e precisou de alguém.', 'e.comando': 'O comando rodou e acusou erro. Muitas vezes é normal, como um teste que ainda não passa.',
      'c.sem_resultado': 'A IA terminou sem entregar o resultado', 'c.infra_repeticao': 'O Batuta teve que repetir a IA', 'c.infra_esgotado': 'A IA falhou em todas as repetições', 'c.auth': 'IA sem login válido', 'c.travado': 'A IA ficou parada sem avançar', 'c.caiu': 'A IA caiu e foi reaberta', 'c.caiu_teto': 'A IA caiu vezes demais', 'c.reserva': 'Trocou para a IA reserva', 'c.cota': 'A cota da IA acabou', 'c.cota_orquestrador': 'A cota do orquestrador acabou', 'c.api': 'O serviço da IA falhou', 'c.nao_abriu': 'A IA nem abriu', 'c.modo_acp': 'A IA rodou sem aparecer na tela', 'c.tempo': 'A IA passou do tempo máximo', 'c.pergunta': 'A IA parou numa pergunta',
      'c.bloqueado': 'Agente bloqueado', 'c.sandbox': 'O sistema negou um comando', 'c.preparo': 'O preparo da pasta de trabalho falhou', 'c.entrega_volta': 'A entrega voltou vezes demais', 'c.verify_base': 'A prova falhou depois da entrega', 'c.verify_base_infra': 'A prova falhou por máquina ocupada', 'c.bloqueios': 'Vários trabalhos seguidos parados', 'c.falha_config': 'Erro na configuração do trabalho', 'c.falha_config_teto': 'Erros demais na configuração',
      'c.trava': 'Trava do Batuta', 'c.plano-protegido': 'Barrou mexer no plano', 'c.leitura-fora-do-projeto': 'Barrou ler fora do projeto', 'c.escrita-fora-da-area-do-papel': 'Barrou gravar fora da área dele', 'c.aceite-protegido': 'Barrou mexer no teste de aceite', 'c.comando-indireto': 'Barrou comando montado de forma indireta', 'c.comando-proibido': 'Barrou comando proibido', 'c.comando-ilegivel': 'Barrou comando que não conseguiu ler', 'c.reviewer-nao-escreve-por-shell': 'Barrou o revisor de gravar arquivo', 'c.criar-link-proibido': 'Barrou criar atalho de pasta', 'c.gerente-hub-fora-da-lista': 'Barrou comando do gerente', 'c.padrao-negar': 'Barrou ferramenta desconhecida', 'c.teste-pesado-trava-ocupada': 'Barrou teste pesado com outro rodando', 'c.rede-fora-da-allowlist': 'Barrou site não liberado', 'c.mcp-nao-liberado-para-papel': 'Barrou ferramenta não liberada', 'c.orquestrador-shell': 'Barrou comando do orquestrador', 'c.orquestrador-escrita': 'Barrou o orquestrador de gravar arquivo', 'c.ponte-opencode': 'Barrou o orquestrador no OpenCode',
    },
    en: {
      botao: 'Errors', titulo: 'Errors', fechar: 'Close', explica: 'What went wrong across all projects on this machine, most repeated first. Click an item to see where it happened.',
      vazio: 'No errors in this period.', lendo: 'Reading…', falhou: 'Could not read: ', d7: '7 days', d30: '30 days', d0: 'All', periodo: 'Period', filtro: 'Type', ultima: 'last time', projetos: 'Projects', exemplos: 'Most recent cases',
      semMotivo: 'The reason was not kept (old record).', ferramentaFalhou: '{motor}: the {codigo} tool failed', comandoErro: '{motor}: command ended with an error', outra: 'another AI',
      't.todos': 'All', 't.ferramenta': 'Tool failed', 't.trava': 'Blocked by a rule', 't.sessao': 'AI crashed or did not open', 't.demanda': 'Work stopped', 't.comando': 'Command with error',
      'e.ferramenta': 'The AI tried to use a tool and it failed.', 'e.trava': 'Batuta did not let the AI do something. That is right when it was forbidden; the same rule many times may be a flaw in the rule.', 'e.sessao': 'The AI did not open, crashed, got stuck or ran out of quota.', 'e.demanda': 'The work stopped and needed someone.', 'e.comando': 'The command ran and reported an error. Often this is normal, like a test that does not pass yet.',
      'c.sem_resultado': 'The AI ended without delivering the result', 'c.infra_repeticao': 'Batuta had to run the AI again', 'c.infra_esgotado': 'The AI failed on every retry', 'c.auth': 'AI without a valid login', 'c.travado': 'The AI sat still without progress', 'c.caiu': 'The AI crashed and was reopened', 'c.caiu_teto': 'The AI crashed too many times', 'c.reserva': 'Switched to the backup AI', 'c.cota': 'The AI quota ran out', 'c.cota_orquestrador': 'The orchestrator quota ran out', 'c.api': 'The AI service failed', 'c.nao_abriu': 'The AI did not even open', 'c.modo_acp': 'The AI ran without showing on screen', 'c.tempo': 'The AI went over the time limit', 'c.pergunta': 'The AI stopped at a question',
      'c.bloqueado': 'Agent blocked', 'c.sandbox': 'The system denied a command', 'c.preparo': 'Preparing the work folder failed', 'c.entrega_volta': 'The delivery came back too many times', 'c.verify_base': 'The check failed after delivery', 'c.verify_base_infra': 'The check failed on a busy machine', 'c.bloqueios': 'Several jobs in a row stopped', 'c.falha_config': 'Mistake in the job configuration', 'c.falha_config_teto': 'Too many configuration mistakes',
      'c.trava': 'Batuta rule', 'c.plano-protegido': 'Blocked changing the plan', 'c.leitura-fora-do-projeto': 'Blocked reading outside the project', 'c.escrita-fora-da-area-do-papel': 'Blocked writing outside its area', 'c.aceite-protegido': 'Blocked changing the acceptance test', 'c.comando-indireto': 'Blocked an indirectly built command', 'c.comando-proibido': 'Blocked a forbidden command', 'c.comando-ilegivel': 'Blocked a command it could not read', 'c.reviewer-nao-escreve-por-shell': 'Blocked the reviewer from writing a file', 'c.criar-link-proibido': 'Blocked creating a folder link', 'c.gerente-hub-fora-da-lista': 'Blocked a manager command', 'c.padrao-negar': 'Blocked an unknown tool', 'c.teste-pesado-trava-ocupada': 'Blocked a heavy test while another ran', 'c.rede-fora-da-allowlist': 'Blocked a site that is not allowed', 'c.mcp-nao-liberado-para-papel': 'Blocked a tool that is not allowed', 'c.orquestrador-shell': 'Blocked an orchestrator command', 'c.orquestrador-escrita': 'Blocked the orchestrator from writing a file', 'c.ponte-opencode': 'Blocked the orchestrator in OpenCode',
    },
    es: {
      botao: 'Errores', titulo: 'Errores', fechar: 'Cerrar', explica: 'Lo que falló en todos los proyectos de esta máquina, de lo que más se repite a lo que menos. Haz clic en un ítem para ver dónde fue.',
      vazio: 'Ningún error en este período.', lendo: 'Leyendo…', falhou: 'No se pudo leer: ', d7: '7 días', d30: '30 días', d0: 'Todo', periodo: 'Período', filtro: 'Tipo', ultima: 'última vez', projetos: 'Proyectos', exemplos: 'Casos más recientes',
      semMotivo: 'El motivo no se guardó (registro antiguo).', ferramentaFalhou: '{motor}: la herramienta {codigo} falló', comandoErro: '{motor}: el comando terminó con error', outra: 'otra IA',
      't.todos': 'Todos', 't.ferramenta': 'Falló una herramienta', 't.trava': 'Una regla lo bloqueó', 't.sessao': 'La IA se cayó o no abrió', 't.demanda': 'El trabajo se detuvo', 't.comando': 'Comando con error',
      'e.ferramenta': 'La IA fue a usar una herramienta y falló.', 'e.trava': 'Batuta no dejó que la IA hiciera algo. Es lo correcto si estaba prohibido; la misma regla muchas veces puede ser un defecto de ella.', 'e.sessao': 'La IA no abrió, se cayó, se trabó o se quedó sin cuota.', 'e.demanda': 'El trabajo se detuvo y necesitó a alguien.', 'e.comando': 'El comando corrió y marcó error. Muchas veces es normal, como una prueba que todavía no pasa.',
      'c.sem_resultado': 'La IA terminó sin entregar el resultado', 'c.infra_repeticao': 'Batuta tuvo que repetir la IA', 'c.infra_esgotado': 'La IA falló en todas las repeticiones', 'c.auth': 'IA sin inicio de sesión válido', 'c.travado': 'La IA se quedó quieta sin avanzar', 'c.caiu': 'La IA se cayó y se volvió a abrir', 'c.caiu_teto': 'La IA se cayó demasiadas veces', 'c.reserva': 'Cambió a la IA de reserva', 'c.cota': 'Se acabó la cuota de la IA', 'c.cota_orquestrador': 'Se acabó la cuota del orquestador', 'c.api': 'Falló el servicio de la IA', 'c.nao_abriu': 'La IA ni siquiera abrió', 'c.modo_acp': 'La IA corrió sin aparecer en pantalla', 'c.tempo': 'La IA pasó el tiempo máximo', 'c.pergunta': 'La IA se detuvo en una pregunta',
      'c.bloqueado': 'Agente bloqueado', 'c.sandbox': 'El sistema negó un comando', 'c.preparo': 'Falló la preparación de la carpeta de trabajo', 'c.entrega_volta': 'La entrega volvió demasiadas veces', 'c.verify_base': 'La prueba falló después de la entrega', 'c.verify_base_infra': 'La prueba falló por máquina ocupada', 'c.bloqueios': 'Varios trabajos seguidos detenidos', 'c.falha_config': 'Error en la configuración del trabajo', 'c.falha_config_teto': 'Demasiados errores de configuración',
      'c.trava': 'Regla de Batuta', 'c.plano-protegido': 'Bloqueó cambiar el plan', 'c.leitura-fora-do-projeto': 'Bloqueó leer fuera del proyecto', 'c.escrita-fora-da-area-do-papel': 'Bloqueó escribir fuera de su área', 'c.aceite-protegido': 'Bloqueó cambiar la prueba de aceptación', 'c.comando-indireto': 'Bloqueó un comando armado de forma indirecta', 'c.comando-proibido': 'Bloqueó un comando prohibido', 'c.comando-ilegivel': 'Bloqueó un comando que no pudo leer', 'c.reviewer-nao-escreve-por-shell': 'Bloqueó al revisor de escribir un archivo', 'c.criar-link-proibido': 'Bloqueó crear un enlace de carpeta', 'c.gerente-hub-fora-da-lista': 'Bloqueó un comando del gerente', 'c.padrao-negar': 'Bloqueó una herramienta desconocida', 'c.teste-pesado-trava-ocupada': 'Bloqueó una prueba pesada con otra corriendo', 'c.rede-fora-da-allowlist': 'Bloqueó un sitio no permitido', 'c.mcp-nao-liberado-para-papel': 'Bloqueó una herramienta no permitida', 'c.orquestrador-shell': 'Bloqueó un comando del orquestador', 'c.orquestrador-escrita': 'Bloqueó al orquestador de escribir un archivo', 'c.ponte-opencode': 'Bloqueó al orquestador en OpenCode',
    },
  };
  // Idioma: o escolhido no Estúdio (mesma origem); sem escolha, o do navegador (pt, en ou es); senão inglês.
  let idioma = 'en'; let salvo = null;
  try { salvo = JSON.parse(localStorage.getItem('estudio-idioma')); } catch (e) { /* sem escolha */ } { const n = String(navigator.language || '').slice(0, 2).toLowerCase(); idioma = TEXTOS[salvo] ? salvo : TEXTOS[n] ? n : 'en'; }
  const t = (k, p = {}) => Object.entries(p).reduce((s, [n, v]) => s.replace(`{${n}}`, () => v), TEXTOS[idioma][k] || TEXTOS.pt[k] || k);
  const local = idioma === 'en' ? 'en-US' : idioma === 'es' ? 'es-ES' : 'pt-BR';
  const hora = (iso) => new Date(iso).toLocaleString(local, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const MOTORES = { claude: 'Claude Code', codex: 'Codex', agy: 'Antigravity', opencode: 'OpenCode' };
  const TIPOS = ['ferramenta', 'trava', 'sessao', 'demanda', 'comando'];

  let dias = 7; let filtro = 'todos'; let dados = null; let erro = ''; let pedido = 0;
  let dlg; let periodo; let tipos; let ajuda; let lista;

  const botao = P.botao('fantasma', null, null); botao.id = 'btn-erros';
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'ic'); svg.setAttribute('viewBox', '0 0 24 24');
  const traco = document.createElementNS('http://www.w3.org/2000/svg', 'path'); traco.setAttribute('d', 'M12 4l9 16H3zM12 10v4M12 17h.01'); svg.append(traco);
  botao.append(svg, el('span', 'rot', t('botao'))); botao.setAttribute('aria-label', t('botao'));
  botao.onclick = abrir;
  $('#btn-ajuda').before(botao);

  function montar() {
    dlg = el('dialog', 'erros-dlg'); dlg.setAttribute('aria-labelledby', 'erros-titulo');
    const topo = el('div', 'dlg-topo'); const h = el('h3', '', t('titulo')); h.id = 'erros-titulo';
    const x = P.botao('icone fantasma', 'i-x'); x.setAttribute('aria-label', t('fechar')); x.onclick = () => dlg.close();
    topo.append(h, x);
    periodo = el('div', 'erros-filtro'); periodo.setAttribute('role', 'group'); periodo.setAttribute('aria-label', t('periodo'));
    tipos = el('div', 'erros-filtro'); tipos.setAttribute('role', 'group'); tipos.setAttribute('aria-label', t('filtro'));
    ajuda = el('p', 'mut'); lista = el('div', 'erros-lista');
    const corpo = el('div', 'dlg-corpo'); corpo.append(el('p', 'mut', t('explica')), periodo, tipos, ajuda, lista);
    dlg.append(topo, corpo); document.body.append(dlg);
  }

  const opcao = (rotulo, ligada, aoClicar) => { const b = P.botao('pequeno', null, rotulo); b.setAttribute('aria-pressed', String(ligada)); b.onclick = aoClicar; return b; };
  const nomeDe = (g) => {
    const motor = MOTORES[g.motor] || t('outra');
    if (g.tipo === 'ferramenta') return t('ferramentaFalhou', { motor, codigo: g.codigo });
    if (g.tipo === 'comando') return t('comandoErro', { motor });
    return TEXTOS.pt[`c.${g.codigo}`] ? t(`c.${g.codigo}`) : `${t('c.trava')}: ${g.codigo}`;
  };

  function grupo(g) {
    const d = el('details', `erros-item ${g.tipo}`);
    const s = el('summary');
    const meio = el('div', 'erros-meio');
    const nome = el('b', '', nomeDe(g)); if (g.detalhe) nome.append(' · ', el('span', 'mono mut', g.detalhe));
    meio.append(nome, el('span', 'mut erros-amostra', g.exemplos[0]?.texto || (g.semMotivo ? t('semMotivo') : '')));
    s.append(el('span', 'erros-vezes', `${g.vezes}×`), meio, el('span', 'mut erros-quando', `${t('ultima')} ${hora(g.ultima)}`));
    const dentro = el('div', 'erros-dentro');
    dentro.append(el('p', '', `${t('projetos')}: ${Object.entries(g.projetos).sort((a, b) => b[1] - a[1]).map(([n, v]) => `${n} (${v})`).join(', ')}`));
    if (g.semMotivo) dentro.append(el('p', 'mut', t('semMotivo')));
    dentro.append(el('p', 'mut', t('exemplos')));
    for (const e of g.exemplos) {
      const c = el('div', 'erros-caso');
      c.append(el('span', 'mut', [hora(e.t), e.projeto, e.slug, e.agente].filter((v) => v && v !== '-').join(' · ')));
      if (e.texto) c.append(el('code', 'mono', e.texto));
      dentro.append(c);
    }
    d.append(s, dentro);
    return d;
  }

  function desenhar() {
    periodo.replaceChildren(...[7, 30, 0].map((n) => opcao(t(`d${n}`), dias === n, () => { dias = n; carregar(); })));
    const conta = (k) => (k === 'todos' ? dados?.total : dados?.porTipo[k]) ?? 0;
    tipos.replaceChildren(...['todos', ...TIPOS].map((k) => opcao(`${t(`t.${k}`)} (${conta(k)})`, filtro === k, () => { filtro = k; desenhar(); })));
    ajuda.hidden = filtro === 'todos'; ajuda.textContent = filtro === 'todos' ? '' : t(`e.${filtro}`);
    if (erro) { lista.replaceChildren(el('p', 'mut', t('falhou') + erro)); return; }
    if (!dados) { lista.replaceChildren(el('p', 'mut', t('lendo'))); return; }
    const vistos = dados.grupos.filter((g) => filtro === 'todos' || g.tipo === filtro);
    lista.replaceChildren(...(vistos.length ? vistos.map(grupo) : [el('p', 'mut', t('vazio'))]));
  }

  async function carregar() {
    const n = ++pedido; dados = null; erro = ''; desenhar();
    try { const r = await api(`api/erros?dias=${dias}`); if (n === pedido) dados = r; } catch (e) { if (n === pedido) erro = e.message; }
    if (n === pedido) desenhar(); // trocou de período no meio: vale o último pedido
  }

  function abrir() {
    if (!dlg) montar();
    if (!dlg.open) dlg.showModal();
    carregar();
  }
})();
