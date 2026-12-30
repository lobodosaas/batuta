// Padrão de IA do dono para projeto novo: $AGY_SDLC_HOME/padrao-time.json (padrão ~/.agy-sdlc), com os mesmos campos do
// team.json. O `adopt` o copia para o team.json que cria; projeto já adotado não muda. Sem o arquivo, vale o de fábrica.
//   { "motores": { "padrao": "opencode", "reviewer": "opencode" }, "modelos": { "opencode": { "padrao": "..." } } }
// Sem `motores.reviewer`, a revisão cruzada escolhe o motor do reviewer (revisao.mjs): quem quer um só motor fixa o papel.
import { join } from 'node:path';
import { CAMPOS_CONFIG } from './config-origem.mjs';
import { MOTORES } from './motores.mjs';
import { PAPEIS } from './papeis.mjs';
import { homeAgy } from './projetos.mjs';
import { lerJson } from './util.mjs';

const CHAVES_MOTORES = new Set(['padrao', 'reserva', ...PAPEIS]);
const ehObjeto = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

function conferir(p) {
  if (!ehObjeto(p)) throw new Error('não é um objeto');
  for (const k of CAMPOS_CONFIG) if (p[k] !== undefined && k !== 'execucao' && !ehObjeto(p[k])) throw new Error(`"${k}" não é um objeto`);
  for (const [papel, motor] of Object.entries(p.motores || {})) {
    if (!CHAVES_MOTORES.has(papel)) throw new Error(`papel desconhecido em motores: ${papel}`);
    if (!MOTORES.includes(motor)) throw new Error(`motor desconhecido em motores.${papel}: ${motor}`);
  }
}

/** { config, aviso }: só os campos que escolhem a IA. Arquivo com erro não vale em parte: config vazia e o motivo no aviso. */
export function padraoDoTime() {
  const arq = join(homeAgy(), 'padrao-time.json');
  try {
    const p = lerJson(arq, {});
    conferir(p);
    return { config: Object.fromEntries(CAMPOS_CONFIG.filter((k) => p[k] !== undefined).map((k) => [k, p[k]])), aviso: null };
  } catch (e) {
    return { config: {}, aviso: `${arq} ignorado (${e.message}): o projeto fica com o padrão de fábrica` };
  }
}
