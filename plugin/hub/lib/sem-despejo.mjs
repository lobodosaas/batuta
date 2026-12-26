// Senha do servidor do OpenCode do orquestrador fora do alcance dos outros processos do mesmo usuário (Linux).
// O OpenCode só aceita a senha por variável de ambiente. Posta no ambiente do processo, ela fica em /proc/<pid>/environ,
// que qualquer processo do mesmo usuário lê: um agente do time com shell falaria com o orquestrador por fora da política.
// Aqui a senha vai por um descritor e a biblioteca nativo/sem-despejo.c, carregada antes do programa, a põe na variável
// e marca o processo como não despejável. Fora do Linux não há /proc: vale a variável de sempre.
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FONTE = join(dirname(fileURLToPath(import.meta.url)), '..', 'nativo', 'sem-despejo.c');
/** Descritor por onde a senha chega ao processo (o primeiro depois de entrada, saída e erro). */
export const FD_DA_SENHA = 3;

/**
 * Compila a biblioteca numa pasta privada (a do orquestrador, a cada abertura: uma biblioteca guardada entre aberturas
 * seria um arquivo a mais para alguém trocar).
 * @returns {{ lib: string } | { lib: null, motivo: string }}
 */
export function compilarSemDespejo(pasta, { fonte = FONTE, compiladores = ['cc', 'gcc', 'clang'] } = {}) {
  if (!existsSync(fonte)) return { lib: null, motivo: `fonte ausente (${fonte})` };
  const lib = join(pasta, 'sem-despejo.so');
  try { mkdirSync(pasta, { recursive: true, mode: 0o700 }); rmSync(lib, { force: true }); } catch (e) { return { lib: null, motivo: e.message }; }
  let ultimo = 'nenhum compilador C encontrado (cc, gcc ou clang)';
  for (const cc of compiladores) {
    try {
      execFileSync(cc, ['-shared', '-fPIC', '-O2', '-o', lib, fonte], { stdio: ['ignore', 'ignore', 'pipe'], timeout: 60000, windowsHide: true });
      chmodSync(lib, 0o700);
      return { lib };
    } catch (e) {
      if (e.code !== 'ENOENT') ultimo = `${cc}: ${String(e.stderr || e.message).trim().split('\n').pop().slice(0, 200)}`;
    }
  }
  return { lib: null, motivo: ultimo };
}

/**
 * Ambiente de um processo que recebe a senha pelo descritor: sem a senha, com a biblioteca na frente das que o dono já
 * carrega e os nomes que ela lê. `programa`: trecho do nome do executável que recebe a senha. O `opencode` do PATH pode
 * ser um script que roda outros programas antes do de verdade; só o executável com esse trecho no nome lê o descritor.
 */
export function ambienteComSenhaPorDescritor(env, lib, { variavel = 'OPENCODE_SERVER_PASSWORD', programa = 'opencode' } = {}) {
  const { OPENCODE_SERVER_PASSWORD: _a, OPENCODE_PASSWORD: _b, [variavel]: _c, ...resto } = env;
  return { ...resto, LD_PRELOAD: [lib, env.LD_PRELOAD].filter(Boolean).join(':'), BATUTA_SENHA_FD: String(FD_DA_SENHA), BATUTA_SENHA_VAR: variavel, BATUTA_SENHA_EXE: programa };
}

/** `stdio` do spawn com o descritor da senha no fim (entrada, saída e erro vêm de quem chama). */
export const stdioComSenha = (stdio) => [...(Array.isArray(stdio) ? stdio : [stdio, stdio, stdio]), 'pipe'];

/** Escreve a senha no descritor do processo aberto e fecha a ponta de cá. */
export function entregarSenha(processo, senha) {
  const cano = processo.stdio?.[FD_DA_SENHA];
  if (!cano) return false;
  cano.on('error', () => { /* o processo saiu antes de ler */ });
  cano.end(senha);
  return true;
}

/** Ambiente inicial do processo, se este processo consegue lê-lo; null quando o sistema nega (não despejável) ou ele saiu. */
function ambienteDe(pid) {
  try { return readFileSync(`/proc/${pid}/environ`, 'latin1'); } catch { return null; }
}
/** O ambiente inicial do processo é legível por outro processo do mesmo usuário? (Linux) */
export const ambienteLegivel = (pid) => ambienteDe(pid) !== null;

/** pid → pid do pai, de todos os processos (o `stat` é legível mesmo em processo não despejável). */
function pais() {
  const mapa = new Map();
  let nomes = [];
  try { nomes = readdirSync('/proc'); } catch { return mapa; }
  for (const n of nomes) {
    if (!/^\d+$/.test(n)) continue;
    try {
      const t = readFileSync(`/proc/${n}/stat`, 'latin1');
      const depois = t.slice(t.lastIndexOf(')') + 2).split(' '); // estado, pai, ...
      mapa.set(Number(n), Number(depois[1]));
    } catch { /* saiu */ }
  }
  return mapa;
}

/**
 * Algum dos processos dados, ou um descendente, mostra a senha no ambiente inicial? Devolve o pid, ou null. É a conferência
 * do que a biblioteca promete: pega o binário estático (ignora LD_PRELOAD), o programa aberto por um script com a senha
 * no ambiente, e o filho que herda a variável.
 */
export function senhaExposta(raizes, senha) {
  if (process.platform !== 'linux' || !senha) return null;
  const pai = pais();
  const alvo = new Set(raizes.filter((p) => Number.isInteger(p) && p > 0));
  for (let mudou = true; mudou;) {
    mudou = false;
    for (const [pid, p] of pai) if (!alvo.has(pid) && alvo.has(p)) { alvo.add(pid); mudou = true; }
  }
  for (const pid of alvo) if (ambienteDe(pid)?.includes(senha)) return pid;
  return null;
}
