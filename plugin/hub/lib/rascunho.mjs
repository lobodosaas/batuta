// Pasta de rascunho do agente: logs, cópias e scripts descartáveis. Toda IA usa uma, e o Claude Code manda o modelo usar a dele em
// /tmp, fora do projeto: a trava barrava, e o agente gastava turnos contornando. Aqui cada agente tem a sua, onde grava, lê e apaga.
// Fica fora do projeto (não suja o git, não some com o worktree) e sem espaço no caminho, que o agente esquece de pôr entre aspas.
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { gravaNaPastaPorShell } from './shell-destinos.mjs';
import { partesDoAgente } from './shell-texto.mjs';
import { dentro } from './util.mjs';

const uid = () => process.getuid?.() ?? 0;
/** Fora do Windows é sempre a /tmp do sistema: o TMPDIR muda de um processo do hub para outro, e o Estúdio precisa reconhecer a pasta. */
export function raizRascunho() {
  if (process.platform === 'win32') return join(tmpdir(), 'batuta-rascunho');
  let raiz = '/tmp'; try { raiz = realpathSync('/tmp'); } catch { /* sem /tmp: a criação falha adiante */ }
  return join(raiz, `batuta-${uid()}`);
}

/** Cria a pasta e confere que é pasta de verdade e deste usuário: a /tmp é de todos, e alguém pode ter posto um atalho no lugar. */
function garantir(pasta) {
  try {
    if (!existsSync(pasta)) mkdirSync(pasta, { mode: 0o700 });
    const s = lstatSync(pasta);
    return s.isDirectory() && (process.platform === 'win32' || (s.uid === uid() && (s.mode & 0o077) === 0));
  } catch { return false; }
}

/** O rascunho de um run (`runDir`), criado na hora; a sessão que continua o mesmo run acha o mesmo. null = não deu para criar com segurança. */
export function pastaRascunho(runDir) {
  if (!runDir) return null;
  const raiz = raizRascunho();
  const pasta = join(raiz, createHash('sha256').update(resolve(String(runDir))).digest('hex').slice(0, 10));
  return garantir(raiz) && garantir(pasta) ? pasta : null;
}

/** `p` tem a forma de um rascunho e existe? Quem recebe o caminho por arquivo confere antes de usar. */
export const rascunhoValido = (p) => typeof p === 'string' && dirname(p) === raizRascunho() && /^[0-9a-f]{10}$/.test(basename(p)) && garantir(raizRascunho()) && garantir(p);

/** A sessão com o rascunho nas áreas do papel e, no pedido, onde ele fica. O pedido do tester já traz a pasta temporária dele: não recebe duas. */
export function comRascunho(o) {
  const pasta = pastaRascunho(o.runDir);
  if (!pasta) return o;
  // O OpenCode manda o modelo usar /tmp/opencode, a mesma para toda sessão: dá para usar, mas só o rascunho próprio se apaga.
  const areas = [pasta, ...(o.motor === 'opencode' ? [join(tmpdir(), 'opencode')] : [])];
  const permissoes = { ...o.permissoes, leitura: [...(o.permissoes?.leitura || []), ...areas], escrita: [...(o.permissoes?.escrita || []), ...areas], rascunho: pasta };
  if (o.papel === 'tester') return { ...o, permissoes };
  const secao = `\n\n## Pasta de rascunho\nLogs, cópias e scripts descartáveis vão em \`${pasta}\`. É só sua: ali você grava, lê e apaga (\`rm -r ${pasta}/<nome>\`, com o caminho por extenso). Não use outra pasta temporária. O que é da entrega não fica nela.`;
  return { ...o, permissoes, prompt: `${o.prompt}${secao}`, ...(o.promptNovo ? { promptNovo: `${o.promptNovo}${secao}` } : {}) };
}

/** Onde o agente pode gravar por shell e apagar mesmo sendo papel que só lê: o rascunho e a `tmp` do próprio run. */
const areasDe = (ctx) => [ctx?.rascunho, ctx?.runDir && join(ctx.runDir, 'tmp')].filter(Boolean);

/** `p` cai estritamente dentro de uma das áreas, também com os atalhos seguidos? O último nome não é seguido: apagar um atalho apaga só ele. */
function naArea(p, areas) {
  const abs = resolve(p);
  let pai = dirname(abs); while (!existsSync(pai) && dirname(pai) !== pai) pai = dirname(pai);
  let real; try { real = join(realpathSync(pai), relative(pai, abs)); } catch { return false; }
  return areas.some((a) => { let r; try { r = realpathSync(a); } catch { return false; } return dentro(abs, a) && resolve(abs) !== resolve(a) && dentro(real, r) && real !== r; });
}
/** Para gravar, o último nome também conta: `> rascunho/atalho` grava no alvo do atalho. A própria pasta vale (`mkdir -p`). */
const gravaNaArea = (p, areas) => { if (areas.some((a) => resolve(p) === resolve(a))) return true; try { if (lstatSync(p).isSymbolicLink()) return false; } catch { /* ainda não existe */ } return naArea(p, areas); };

/** O comando grava, e tudo o que grava cai no rascunho? `escreve(parte)`: a parte grava em arquivo (policy.mjs). */
export function gravaSoNoRascunho(cmd, ctx, escreve) {
  const areas = areasDe(ctx);
  const partes = areas.length ? partesDoAgente(cmd).filter(escreve) : [];
  return partes.length > 0 && partes.every((p) => !gravaNaPastaPorShell(p, (x) => !gravaNaArea(x, areas)));
}

const PALAVRA = String.raw`(?:"[^"$\x60\\*?]*"(?:\*[\w.-]*)?|'[^'*?]*'|[^\s"'$\x60\\*?;&|<>(){}\[\]~!#^=]+(?:\*[\w.-]*)?)`;
const UM_CD = new RegExp(String.raw`^cd\s+(${PALAVRA})\s*&&\s*`);
const UM_RM = new RegExp(String.raw`^(?:rm(?:\s+-[rRfvd]+|\s+--)*|rmdir)((?:\s+${PALAVRA})+)\s*$`);
const palavras = (s) => (s.match(new RegExp(PALAVRA, 'g')) || []).map((x) => x.replace(/["']/g, ''));

/** A parte só apaga coisa do rascunho? Caminho por extenso, ou relativo depois de um `cd` para dentro dele. */
function apagaSoRascunho(parte, areas) {
  let texto = parte.trim(); let base = null;
  for (let m; (m = UM_CD.exec(texto)); texto = texto.slice(m[0].length)) {
    const [p] = palavras(m[1]);
    if (!isAbsolute(p) && !base) base = null; else base = resolve(base || '/', p);
  }
  const m = UM_RM.exec(texto);
  if (!m) return false;
  // `cd X; rm -r a`: se a pasta não existir, o rm roda na anterior.
  if (base && !existsSync(base)) return false;
  return palavras(m[1]).every((p) => {
    if (p.startsWith('-') || /(^|[\\/])\.\.?([\\/]|$)/.test(p.replace(/^\.[\\/]/, '')) || /\*.*[\\/]/.test(p) || /[\\/]$/.test(p) || (!isAbsolute(p) && !base)) return false;
    return naArea(resolve(base || '/', p.replace(/\*.*$/, 'x')), areas);
  });
}

/** O comando sem os `rm` que só apagam o rascunho do agente, para a regra que barra apagar. Comando que não se divide em partes volta como veio. */
export function semApagarRascunho(cmd, ctx) {
  if (!/\brm(?:dir)?\s/.test(cmd)) return cmd;
  const areas = areasDe(ctx); const partes = areas.length ? partesDoAgente(cmd) : [];
  return partes.some((p) => apagaSoRascunho(p, areas)) ? partes.filter((p) => !apagaSoRascunho(p, areas)).join('\n') : cmd;
}
