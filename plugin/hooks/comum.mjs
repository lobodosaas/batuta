import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export function lerEntrada() {
  try { return JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { return {}; }
}

const MARCAS = ['AGY_SDLC_DENTRO_ESTUDIO', 'AGY_SDLC_ORQ'];
const temMarca = (env) => MARCAS.some((m) => env[m] === '1');

/**
 * Linux: este processo descende da sessão do Estúdio, mesmo com o ambiente limpo? O ambiente é do filho, que pode apagá-lo
 * (`env -i`, um script que abre o `claude` sem as marcas); de quem ele nasceu, não. Dois sinais: um ancestral com a marca no
 * ambiente em que foi aberto, ou o grupo de processos (cgroup) da unidade do Estúdio, que vale também para quem se soltou do pai.
 */
export function nasceuNoEstudio({ pid = process.pid, proc = '/proc' } = {}) {
  const ler = (p, arq) => { try { return readFileSync(join(proc, String(p), arq), 'utf8'); } catch { return ''; } };
  if (/\/agy-projeto-[^/\n]*\.service/.test(ler(pid, 'cgroup'))) return true;
  for (let p = pid, i = 0; p > 1 && i < 40; i++) {
    if (ler(p, 'environ').split('\0').some((v) => MARCAS.some((m) => v === `${m}=1`))) return true;
    p = Number(/^PPid:\s*(\d+)/m.exec(ler(p, 'status'))?.[1] || 0);
  }
  return false;
}

/**
 * A sessão é a do card Orquestrador do Estúdio (ou nasceu dela)? Os hooks do plugin carregam em toda sessão do Claude Code do
 * usuário, e fora do Estúdio quem fala é o dono: ali o Batuta não injeta regra nem nega nada. No Windows e no macOS só o
 * ambiente responde.
 */
export const sessaoDoEstudio = (env = process.env) => temMarca(env) || (process.platform === 'linux' && nasceuNoEstudio());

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
