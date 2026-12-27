import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export function lerEntrada() {
  try { return JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { return {}; }
}

/**
 * A sessão é a do card Orquestrador do Estúdio? Os hooks do plugin carregam em toda sessão do Claude Code do usuário, e fora do
 * Estúdio quem fala é o dono: ali o Batuta não injeta regra nem nega nada. Vale qualquer uma das duas marcas que o Estúdio põe,
 * porque a AGY_SDLC_ORQ o orquestrador não consegue tirar do ambiente (indirecao.mjs).
 */
export const sessaoDoEstudio = (env = process.env) => env.AGY_SDLC_DENTRO_ESTUDIO === '1' || env.AGY_SDLC_ORQ === '1';

/** Sobe a partir de `dir` até achar `.agy-sdlc/team.json`. Devolve a raiz do projeto adotado ou null. */
export function raizAdotada(dir) {
  let d = resolve(dir || process.cwd());
  for (let i = 0; i < 40; i++) {
    if (existsSync(join(d, '.agy-sdlc', 'team.json'))) return d;
    const pai = dirname(d);
    if (pai === d) return null;
    d = pai;
  }
  return null;
}
