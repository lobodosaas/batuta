// Relatório de erros no portal: GET /api/erros?dias=N soma o que falhou em todos os projetos registrados, ligados ou não (só lê).
// O token do portal é conferido antes (sem ele, 403).
import { relatorioDeErros } from '../../hub/lib/erros.mjs';
import { listarProjetos } from '../../hub/lib/projetos.mjs';

export const passiva = true;

export function rotas({ json }) {
  return async (req, res, url) => {
    if (req.method !== 'GET' || url.pathname !== '/api/erros') return false;
    const pedido = url.searchParams.get('dias');
    json(res, 200, relatorioDeErros({ projetos: listarProjetos(), dias: /^\d{1,4}$/.test(pedido || '') ? Number(pedido) : 7 }));
    return true;
  };
}
