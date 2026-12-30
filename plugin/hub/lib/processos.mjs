// Processos esquecidos pelos agentes: servidores e smokes que o agente sobe em segundo plano e não encerra.
// Eles seguram arquivos do worktree abertos, e a escrita seguinte falha com EPERM / acesso negado
// (foi o que travou o dev-2 do Prumo: um "npm run smoke" com "next start" vivo dentro do worktree).
// O hub encerra tudo que roda de dentro do worktree ao fim de cada sessão e antes de um dev começar.
import { spawnSync } from 'node:child_process';
import { existsSync, readlinkSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ehClaude = (p) => /^claude(\.exe)?$/i.test(p?.Name || '');
// Hub e agy marcam processos do time (agentes, app do e2e): o que nasce deles não é do orquestrador.
const ehDoTime = (p) => /agy-hub\.mjs|[\\/]agy(\.exe)?["\s]|^"?agy(\.exe)?"?\s|\bagy acp\b/i.test(p?.CommandLine || '') || /^agy(\.exe)?$/i.test(p?.Name || '');

// O Estúdio e o portal são do dono (unidades de longa vida): a limpeza por pasta nunca os encerra.
const ehEstudioOuPortal = (p) => /agy-hub\.mjs["']?\s+(estudio|portal)\b/i.test(p?.CommandLine || '');
const ehHub = (p) => /agy-hub\.mjs/i.test(p?.CommandLine || '');

/** O pid e toda a cadeia de pais dele (até a raiz), pela lista de processos. */
export function ancestraisDe(lista, pid) {
  const porPid = new Map(lista.map((p) => [p.ProcessId, p]));
  const r = new Set([pid]);
  for (let a = porPid.get(pid), n = 0; a && n < 60 && !r.has(a.ParentProcessId); a = porPid.get(a.ParentProcessId), n++) r.add(a.ParentProcessId);
  return r;
}

/**
 * Raiz de um repositório adotado (.agy-sdlc/team.json e .git de verdade, não o arquivo .git de um worktree): limpar por
 * pasta aqui mataria o Estúdio, o hub e os agentes que citam o repositório. Nunca se limpa.
 */
export function ehRaizAdotada(pasta) {
  try { return existsSync(join(pasta, '.agy-sdlc', 'team.json')) && statSync(join(pasta, '.git')).isDirectory(); } catch { return false; }
}

/**
 * Decide, numa lista de processos (ProcessId, ParentProcessId, Name, CommandLine), quais rodam de dentro da pasta
 * e não são do orquestrador. "Do orquestrador" = subindo pelos pais, chega ao Claude Code sem passar pelo hub
 * nem pelo agy (são as ferramentas que ele mesmo roda para conferir o trabalho). Exportada para teste.
 */
export function filtrarProcessos(lista, pasta, { porCwd = false, poupar = null, poupaHubs = false } = {}) {
  // Caminho do Windows (C:\...) fica como está mesmo rodando no Linux (teste e listas vindas de outra máquina).
  const alvo = /^[A-Za-z]:[\\/]/.test(pasta) ? pasta : resolve(pasta);
  const variantes = [alvo, alvo.replace(/\\/g, '/')].map((v) => v.toLowerCase());
  const porPid = new Map(lista.map((p) => [p.ProcessId, p]));
  const doOrquestrador = (p) => {
    for (let a = porPid.get(p.ParentProcessId), n = 0; a && n < 40; a = porPid.get(a.ParentProcessId), n++) {
      if (ehDoTime(a)) return false;
      if (ehClaude(a)) return true;
    }
    return false;
  };
  // porCwd: também quem roda com o diretório de trabalho dentro da pasta (o agente: a linha de comando não cita o worktree).
  const cwdDentro = (c) => { if (!porCwd || !c) return false; const x = String(c).toLowerCase(); return variantes.some((v) => x === v || x.startsWith(v.endsWith('/') || v.endsWith('\\') ? v : `${v}${v.includes('\\') ? '\\' : '/'}`)); };
  return lista
    .filter((p) => ((p.CommandLine && variantes.some((v) => p.CommandLine.toLowerCase().includes(v))) || cwdDentro(p.Cwd)) && !ehClaude(p) && !doOrquestrador(p) && !(poupar && poupar.has(p.ProcessId)) && !(poupaHubs && ehHub(p)))
    .map((p) => ({ pid: p.ProcessId, pai: p.ParentProcessId, cmd: p.CommandLine }));
}

/** Lista de processos do sistema (ProcessId, ParentProcessId, Name, CommandLine). */
function listarProcessos() {
  if (process.platform === 'win32') {
    const ps = 'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine | ConvertTo-Json -Compress';
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 64 * 1024 * 1024 });
    // O PowerShell 5.1 não escapa caracteres de controle crus no JSON (basta um processo com um deles na linha de
    // comando para a lista inteira não abrir, e a limpeza não encontraria nada): troca-os por espaço antes do parse.
    const saida = String(r.stdout || '[]').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ');
    let lista = [];
    try { lista = JSON.parse(saida); } catch { return []; }
    return Array.isArray(lista) ? lista : [lista];
  }
  const r = spawnSync('ps', ['-eo', 'pid=,ppid=,comm=,args='], { windowsHide: true, encoding: 'utf8', timeout: 15000 });
  return String(r.stdout || '').split('\n').map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/)).filter(Boolean)
    .map((m) => ({ ProcessId: Number(m[1]), ParentProcessId: Number(m[2]), Name: m[3].split('/').pop(), CommandLine: m[4], Cwd: cwdDe(Number(m[1])) }));
}
/** Linux: diretório de trabalho do processo (/proc/<pid>/cwd), ou null (outro usuário, já saiu). */
const cwdDe = (pid) => { try { return readlinkSync(`/proc/${pid}/cwd`); } catch { return null; } };

/** Mata a lista de pids, filhos primeiro (no Linux o kill não leva a árvore). */
function matarComFilhos(todos, raizes, meus) {
  const filhos = new Map();
  for (const p of todos) { if (!filhos.has(p.ParentProcessId)) filhos.set(p.ParentProcessId, []); filhos.get(p.ParentProcessId).push(p.ProcessId); }
  const alvo = [];
  const juntar = (pid) => { for (const f of filhos.get(pid) || []) if (!meus.has(f)) juntar(f); alvo.push(pid); };
  for (const pid of raizes) juntar(pid);
  for (const pid of alvo) try { process.kill(pid, 'SIGKILL'); } catch { /* já saiu */ }
  return alvo;
}

/**
 * `parar <slug>`: encerra o processo do estágio (o hub) com a árvore inteira e tudo que roda dentro dos worktrees da
 * demanda, pela linha de comando ou pelo diretório de trabalho (Linux). Sem isso, no Linux o agente ficava órfão.
 */
export function encerrarDemanda(pidHub, pasta) {
  const todos = listarProcessos();
  const meus = new Set([...ancestraisDe(todos, process.pid), process.ppid]); // a cadeia inteira de pais, não só o pai
  const avisos = [];
  // O pid da trava pode ter sido reaproveitado: só encerra se a linha de comando dele é a do hub.
  let hub = null;
  if (pidHub && !meus.has(pidHub)) {
    const p = todos.find((x) => x.ProcessId === pidHub);
    if (p && ehEstudioOuPortal(p)) avisos.push({ pid: pidHub, cmd: String(p.CommandLine).slice(0, 160), motivo: 'é o Estúdio ou o portal: não encerrei' });
    else if (p && /agy-hub\.mjs/i.test(p.CommandLine || '')) hub = pidHub;
    else if (p) avisos.push({ pid: pidHub, cmd: String(p.CommandLine || p.Name || '').slice(0, 160), motivo: 'o pid da trava não é o hub (pid reaproveitado): não encerrei' });
  }
  const raiz = ehRaizAdotada(pasta);
  if (raiz) avisos.push({ pid: null, cmd: pasta, motivo: 'a pasta é a raiz de um repositório adotado: não limpei por pasta' });
  if (process.platform === 'win32') {
    if (hub) spawnSync('taskkill', ['/T', '/F', '/PID', String(hub)], { windowsHide: true, timeout: 15000 });
    return { hub: !!hub, encerrados: raiz ? [] : encerrarProcessosEm(pasta), avisos };
  }
  const { matar, avisar } = raiz ? { matar: [], avisar: [] } : daDemanda(todos, pasta, hub);
  const porPidTodos = new Map(todos.map((x) => [x.ProcessId, x]));
  const achados = matar.filter((p) => !meus.has(p.pid) && !ehEstudioOuPortal(porPidTodos.get(p.pid)));
  const pids = new Set(achados.map((p) => p.pid));
  const raizes = [...(hub ? [hub] : []), ...achados.filter((p) => !pids.has(p.pai)).map((p) => p.pid)];
  matarComFilhos(todos, raizes, meus);
  for (const p of avisar) avisos.push({ pid: p.pid, cmd: String(p.cmd).slice(0, 160), motivo: 'roda no worktree da demanda mas não é do time nem do estágio: não encerrei' });
  return { hub: !!hub, encerrados: achados.map((p) => ({ pid: p.pid, cmd: String(p.cmd).slice(0, 160) })), avisos };
}

/**
 * O que `parar <slug>` encerra na pasta da demanda. Pela linha de comando (cita o worktree): como sempre. Só pelo cwd:
 * só quem descende do hub do estágio (`pidHub`, já conferido) ou é do time (agy, hub); o resto (shell do dono,
 * `npm run dev` aberto pelo VS Code) vai para `avisar`. Exportada para teste.
 */
export function daDemanda(lista, pasta, pidHub) {
  const porPid = new Map(lista.map((p) => [p.ProcessId, p]));
  const pelaLinha = new Set(filtrarProcessos(lista, pasta).map((p) => p.pid));
  const descendeDoHub = (p) => {
    if (!pidHub) return false;
    for (let a = porPid.get(p.ParentProcessId), n = 0; a && n < 40; a = porPid.get(a.ParentProcessId), n++) if (a.ProcessId === pidHub) return true;
    return false;
  };
  const matar = []; const avisar = [];
  for (const p of filtrarProcessos(lista, pasta, { porCwd: true })) {
    const orig = porPid.get(p.pid);
    if (pelaLinha.has(p.pid) || descendeDoHub(orig) || ehDoTime(orig)) matar.push(p); else avisar.push(p);
  }
  return { matar, avisar };
}

/** Processos rodando de dentro da pasta (o binário do node_modules dela, um script dela...), fora os do orquestrador. */
export function processosEm(pasta) {
  return filtrarProcessos(listarProcessos(), pasta);
}

/** Os pids e tudo que nasceu deles, pela lista de processos. */
function comDescendentes(todos, pids) {
  const r = new Set(pids.filter(Boolean));
  for (let antes = -1; antes !== r.size;) { antes = r.size; for (const p of todos) if (r.has(p.ParentProcessId)) r.add(p.ProcessId); }
  return r;
}

/**
 * Encerra (com a árvore) os processos rodando de dentro da pasta. Nunca o próprio hub. Devolve o que encerrou.
 * `poupar`: pids que são do hub, não do agente (o app do e2e), e ficam com os filhos deles.
 */
export function encerrarProcessosEm(pasta, { poupar = [] } = {}) {
  if (ehRaizAdotada(pasta)) return Object.assign([], { aviso: 'a pasta é a raiz de um repositório adotado: nada encerrado' });
  const todos = listarProcessos();
  // Nunca a cadeia de pais (Estúdio, hub do estágio, shell), nem o que pediram para poupar.
  const meus = new Set([...ancestraisDe(todos, process.pid), process.ppid, ...comDescendentes(todos, poupar)]);
  const achados = filtrarProcessos(todos, pasta, { poupar: meus, poupaHubs: true });
  // Só as raízes: encerrar a raiz com /T leva os filhos junto.
  const pids = new Set(achados.map((p) => p.pid));
  const raizes = achados.filter((p) => !pids.has(p.pai));
  if (process.platform === 'win32') {
    for (const p of raizes) spawnSync('taskkill', ['/T', '/F', '/PID', String(p.pid)], { windowsHide: true, timeout: 15000 });
  } else {
    // No Linux o kill não leva a árvore: junta os descendentes de cada raiz e encerra todos (filhos primeiro).
    matarComFilhos(todos, raizes.map((p) => p.pid), meus);
  }
  return achados.map((p) => ({ pid: p.pid, cmd: String(p.cmd).slice(0, 160) }));
}
