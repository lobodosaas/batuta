// Segredo que o agente precisa usar (o token do Estúdio na URL do e2e) mas que não pode ficar nos arquivos do run
// (prompt.md, resultado.json, traces, console do Playwright).
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** O segredo como aparece num arquivo: cru, escapado em JSON (aspas, barra, quebra) e em URL. A forma mais longa primeiro. */
function formas(segredo) {
  const s = String(segredo);
  let url = s; try { url = encodeURIComponent(s); } catch { /* texto que não vira URL */ }
  const json = JSON.stringify(s).slice(1, -1);
  return [...new Set([JSON.stringify(json).slice(1, -1), json, url, s])].sort((a, b) => b.length - a.length);
}
const todasAsFormas = (segredos) => (segredos || []).filter(Boolean).flatMap(formas);

/** Troca cada segredo por *** no texto, em qualquer das formas. */
export const semSegredos = (texto, segredos = []) => todasAsFormas(segredos).reduce((t, s) => t.split(s).join('***'), String(texto ?? ''));

// Vocabulário fechado do resultado: um segredo igual a uma dessas palavras não pode mudar o veredito. Vale pelo valor, não pelo
// nome do campo: texto livre escrito num `status` ou `id` é limpo como o resto.
const VOCABULARIO = {
  papel: /^[a-z]{2,20}$/, status: /^(ok|falha|bloqueado|nao_executado|erro)$/, veredito: /^(aprovado|reprovado)$/, resultado: /^(pass|fail|erro)$/,
  bloqueio_tipo: /^(spec|ambiente|acesso)$/, id: /^[A-Z]{1,3}[\d.]{1,6}$/, dono: /^(\*|dev-\d{1,3}|qualidade|orquestrador)$/, run: /^[a-z]{2,12}-\d{1,4}[a-z]?$/, inicio: /^\d{4}-\d\d-\d\dT[\d:.]+Z$/, fim: /^\d{4}-\d\d-\d\dT[\d:.]+Z$/,
};
/** O mesmo num objeto: muda todo texto, inclusive o nome de campo que o agente inventou; números e vocabulário fechado ficam. */
export function objetoSemSegredos(v, segredos, campo = '') {
  if (typeof v === 'string') return Object.hasOwn(VOCABULARIO, campo) && VOCABULARIO[campo].test(v) ? v : semSegredos(v, segredos);
  if (Array.isArray(v)) return v.map((x) => objetoSemSegredos(x, segredos, campo));
  return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [CAMPOS_DO_HUB.has(k) ? k : semSegredos(k, segredos), objetoSemSegredos(x, segredos, k)])) : v;
}
// Nomes que o hub lê no resultado: nunca mudam, mesmo que o segredo seja igual a um deles.
const CAMPOS_DO_HUB = new Set([...Object.keys(VOCABULARIO), 'r', 'motivo', 'resultado_agente', 'resumo', 'bloqueio', 'criterios', 'gaps', 'observado', 'descricao', 'evidencia', 'placar', 'licoes', 'arquivos', 'testes', 'itens', 'motivo_ambiente', 'console_erros', 'orientacao']);

/** Sessão TUI: o agente lê o prompt.md, então o segredo vai por um arquivo fora do runDir e o prompt só diz onde. */
export function gravarArquivoDeSegredos(arquivo, segredos) {
  mkdirSync(dirname(arquivo), { recursive: true });
  writeFileSync(arquivo, `${segredos.filter(Boolean).join('\n')}\n`, { encoding: 'utf8', mode: 0o600 });
  try { chmodSync(arquivo, 0o600); } catch { /* sem chmod no Windows */ }
}
export const notaDeSegredos = (arquivo) => `\n\n## Segredo desta sessão\nOnde este prompt mostra "***" no lugar de um valor (por exemplo ?t=***, o token de acesso do app), use o valor que está em ${arquivo}. Não copie esse valor para o resultado, para log nem para arquivo do projeto.\n`;
export const removerArquivoDeSegredos = (arquivo) => { try { rmSync(arquivo, { force: true }); } catch { /* já removido */ } };

const LIMITE = 64 * 1024 * 1024;

/**
 * Varre a pasta do run: arquivo de texto com o segredo (json, jsonl, yml, log, trace, network, html...) vira ***; arquivo
 * binário com o segredo em claro é apagado (o que vale também para o que o Playwright gravou). → { trocados, apagados }
 */
export function varrerSegredos(dir, segredos) {
  const out = { trocados: [], apagados: [] };
  const alvos = todasAsFormas(segredos).map((s) => Buffer.from(s));
  if (!alvos.length || !existsSync(dir)) return out;
  const andar = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) { andar(p); continue; }
      if (!e.isFile()) continue;
      let buf;
      try { if (statSync(p).size > LIMITE) continue; buf = readFileSync(p); } catch { continue; }
      if (!alvos.some((a) => buf.includes(a))) continue;
      const binario = buf.subarray(0, 8192).includes(0);
      try {
        if (binario) { rmSync(p, { force: true }); out.apagados.push(p); } else { writeFileSync(p, semSegredos(buf.toString('utf8'), segredos)); out.trocados.push(p); }
      } catch { /* arquivo preso: o próximo passo tenta de novo */ }
    }
  };
  andar(dir);
  return out;
}
