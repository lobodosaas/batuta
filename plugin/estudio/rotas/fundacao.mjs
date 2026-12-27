// Fundação no Estúdio (E5/T4): o dono descreve o produto, responde às divergências do debate (perguntas fechadas), lê a proposta
// de visão, edita e aprova. Só aqui (e no terminal dele) a visão vai para o VISION.md. Regras em hub/lib/fundacao.mjs.
// Os estágios (agentes) rodam no hub, em outro processo (`agy-hub fundacao --rodar`): o Estúdio não espera os agentes.
import { execFile } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { aprovarFundacao, deixarOTimeDecidir, iniciarFundacao, lerFundacao, lerProposta, responderPerguntas, statusFundacao } from '../../hub/lib/fundacao.mjs';
import { daPagina } from './freios.mjs';

const HUB = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'hub', 'agy-hub.mjs');

export function rotas({ repo, json, lerCorpo, lerTeam }) {
  let filho = null; // a rodada de estágios em andamento por este Estúdio
  const rodar = () => {
    if (filho) return false;
    filho = execFile(process.execPath, [HUB, 'fundacao', '--rodar', '--repo', repo], { cwd: repo, windowsHide: true, timeout: 3 * 3600000, maxBuffer: 8 * 1024 * 1024 }, () => { filho = null; });
    return true;
  };
  const estado = () => ({ ...statusFundacao(repo, lerTeam()), rodando: !!filho || !!lerFundacao(repo)?.em_execucao, proposta: lerProposta(repo) });
  const erro = (res, json, e) => json(res, 400, { erro: e.message, codigo: e.codigo || 'fundacao' });

  return async (req, res, url) => {
    if (url.pathname === '/api/fundacao' && req.method === 'GET') { json(res, 200, estado()); return true; }
    if (!url.pathname.startsWith('/api/fundacao/') || req.method !== 'POST') return false;
    if (!daPagina(req)) { json(res, 403, { erro: 'a fundação só muda pela página do Estúdio', codigo: 'origem' }); return true; }
    const b = await lerCorpo(req);
    try {
      if (url.pathname === '/api/fundacao/iniciar') {
        iniciarFundacao(repo, { descricao: b?.descricao, reiniciar: b?.reiniciar === true, timeDecide: b?.time_decide === true });
        rodar();
        json(res, 202, { ok: true, ...estado() });
        return true;
      }
      if (url.pathname === '/api/fundacao/rodar') {
        if (!rodar()) { json(res, 409, { erro: 'a fundação já está rodando', codigo: 'rodando' }); return true; }
        json(res, 202, { ok: true, iniciado: true });
        return true;
      }
      if (url.pathname === '/api/fundacao/responder') {
        // respostas: { Q1: 'O2', Q2: ['O1', 'O2'] }: a tela marca uma ou mais opções por pergunta.
        const r = responderPerguntas(repo, b?.respostas);
        if (r.abertas === 0) rodar(); // sem pergunta aberta o debate acabou: o hub segue para a visão
        json(res, 200, { ...r, ...estado() });
        return true;
      }
      if (url.pathname === '/api/fundacao/time-decide') {
        deixarOTimeDecidir(repo);
        rodar();
        json(res, 202, { ok: true, ...estado() });
        return true;
      }
      if (url.pathname === '/api/fundacao/aprovar') {
        const r = aprovarFundacao(repo, { texto: typeof b?.texto === 'string' ? b.texto : undefined, por: 'dono' });
        json(res, 200, { ...r, ...estado() });
        return true;
      }
    } catch (e) { erro(res, json, e); return true; }
    return false;
  };
}
