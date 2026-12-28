// A pasta do hub na casa do usuário (~/.agy-sdlc) guarda os segredos dele: token do portal, chave dos avisos, chaves dos MCPs.
// Regra por nome de arquivo não basta no shell: curinga (`m*`), `//`, `/./`, `..`, `cd` e leitor recursivo (`grep -r`, `rg`)
// chegam ao arquivo sem escrever o nome dele. Ali só passa caminho escrito por extenso; a pasta em si, só listada.
// É uma barreira sobre o texto do comando, não uma sandbox: busca recursiva na casa inteira (`grep -r x ~`), caminho relativo com
// `..` e curinga no começo do nome (`~/.?gy-sdlc`) ainda passam.
import { homedir } from 'node:os';
import { join } from 'node:path';

const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const LISTA = /(?:^|[;&|(]\s*)(?:ls|dir|stat|test|\[)\b[^;&|]*$/;
const POR_EXTENSO = /^(?:\/[\w-][\w.-]*)+\/?$/;

/** Motivo (texto) quando o comando alcança a pasta do hub na casa do usuário de um jeito que não dá para conferir, ou null. */
export function leituraAmplaDoHub(cmd, { casa = homedir(), hub = process.env.AGY_SDLC_HOME || join(casa, '.agy-sdlc') } = {}) {
  // Aspas e barra invertida o shell tira antes de abrir o arquivo.
  // `{a,b}` no lugar de uma pasta inteira do caminho são só duas pastas escritas por extenso; no nome do arquivo, não passa.
  const texto = String(cmd || '').replace(/["'\\]/g, '').replace(/\/\{([\w-]+)(?:,[\w-]+)+\}(?=\/)/g, '/$1');
  const casas = `(?:~|\\$HOME|\\$\\{HOME\\}|${escapar(casa)})`;
  const pasta = new RegExp(`(?:${casas}/[/.]*\\.agy-sdlc|${escapar(hub)})(?![\\w.-])([^\\s;&|<>()]*)`, 'g');
  for (const m of texto.matchAll(pasta)) {
    const resto = m[1];
    if (resto === '' || resto === '/') { if (!LISTA.test(texto.slice(0, m.index))) return MOTIVO; continue; }
    if (!POR_EXTENSO.test(resto) || resto.split('/').includes('..')) return MOTIVO;
  }
  // O próprio nome da pasta por curinga (`~/.agy*`, `~/.a*/mcps.json`).
  if (new RegExp(`${casas}/[/.]*\\.a[\\w-]*[*?\\[{]`).test(texto)) return MOTIVO;
  return null;
}
const MOTIVO = 'a pasta do hub na casa do usuário (~/.agy-sdlc) guarda tokens e chaves do dono: ali só passa arquivo com o caminho por extenso (sem curinga, `..`, `cd` nem busca na pasta inteira).';
