// R1 e R3 da Fase 1 (servidor Linux com systemd):
//   R1 cada Estúdio roda numa unidade própria (`agy-projeto-<nome>`) com teto de memória, CPU e processos. Parar é
//      `systemctl --user stop`: o systemd encerra a árvore inteira (orquestrador, agentes, apps de e2e), sem órfão.
//   R3 varredura de órfãos: processos do usuário rodando dentro da pasta (ou dos worktrees) de um projeto cujo
//      Estúdio não está no ar e que ninguém mais segura (quem os abriu já morreu). Cada ação vai para o log do portal.
// Fora do Linux, ou sem systemd do usuário, tudo cai no caminho antigo (processo destacado, kill pelo pid).
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, readlinkSync, statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { lerJson } from './util.mjs';
import { nomeDoProjeto, registrarProjeto } from './projetos.mjs';
import { raizWorktrees } from './worktrees.mjs';

const uid = () => (typeof process.getuid === 'function' ? process.getuid() : null);
/** Ambiente para falar com o systemd do usuário (quem entra por sudo não tem XDG_RUNTIME_DIR). */
function envSystemd() {
  const env = { ...process.env };
  if (!env.XDG_RUNTIME_DIR && uid() !== null && existsSync(`/run/user/${uid()}`)) env.XDG_RUNTIME_DIR = `/run/user/${uid()}`;
  return env;
}
const systemctl = (...args) => spawnSync('systemctl', ['--user', ...args], { windowsHide: true, encoding: 'utf8', env: envSystemd(), timeout: 20000 });

let temSystemd = null;
/** Usa unidade quando: Linux, systemd do usuário respondendo, fora dos testes e sem AGY_SDLC_SYSTEMD=0. */
export function usaUnidade() {
  if (process.platform !== 'linux' || process.env.NODE_TEST_CONTEXT || process.env.AGY_SDLC_SYSTEMD === '0') return false;
  if (temSystemd === null) {
    const r = spawnSync('systemd-run', ['--version'], { windowsHide: true, encoding: 'utf8', timeout: 5000 });
    temSystemd = r.status === 0 && systemctl('is-system-running').stdout.trim() !== '';
  }
  return temSystemd;
}

export const nomeUnidade = (nome) => `agy-projeto-${nome}`;

/** Tetos da unidade: team.json → estudio.limites { memoria, cpu, tarefas }, senão AGY_SDLC_LIMITE_*, senão padrão. */
export function limites(repo) {
  const l = lerJson(join(repo, '.agy-sdlc', 'team.json'), {})?.estudio?.limites || {};
  return {
    MemoryMax: String(l.memoria || process.env.AGY_SDLC_LIMITE_MEMORIA || '16G'),
    CPUQuota: String(l.cpu || process.env.AGY_SDLC_LIMITE_CPU || '600%'),
    TasksMax: String(l.tarefas || process.env.AGY_SDLC_LIMITE_TAREFAS || '4096'),
  };
}

/** Sobe o Estúdio do projeto numa unidade transitória do systemd. Devolve o nome da unidade. */
export function subirEmUnidade(repo, hubArq, porta, { novoToken = false } = {}) {
  let nome;
  try { nome = registrarProjeto(repo); } catch { nome = nomeDoProjeto(repo); }
  const unit = nomeUnidade(nome);
  systemctl('stop', `${unit}.service`);
  systemctl('reset-failed', `${unit}.service`);
  const lim = limites(repo);
  // A unidade nasce com o ambiente do systemd, não com o de quem chamou: passa o ambiente atual (PATH dos CLIs,
  // origens do túnel, perfis) e o nome da unidade, que o Estúdio grava no registro para o "parar".
  const env = Object.entries({ ...process.env, AGY_SDLC_UNIT: unit })
    .filter(([k, v]) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(k) && typeof v === 'string' && !/[\n\0]/.test(v) && !/^(_|PWD|OLDPWD|SHLVL|INVOCATION_ID|JOURNAL_STREAM|MANAGERPID|SYSTEMD_EXEC_PID|NOTIFY_SOCKET)$/.test(k))
    .map(([k, v]) => `--setenv=${k}=${v}`);
  const r = spawnSync('systemd-run', ['--user', `--unit=${unit}`, '--collect', '--quiet',
    `--working-directory=${repo}`, '-p', `MemoryMax=${lim.MemoryMax}`, '-p', `CPUQuota=${lim.CPUQuota}`, '-p', `TasksMax=${lim.TasksMax}`,
    '-p', 'KillMode=control-group', '-p', 'TimeoutStopSec=15', ...env,
    process.execPath, hubArq, 'estudio', '--repo', repo, '--port', String(porta), ...(novoToken ? ['--novo-token'] : [])],
  { windowsHide: true, encoding: 'utf8', env: envSystemd(), timeout: 30000 });
  if (r.status !== 0) throw new Error(`systemd-run falhou: ${(r.stderr || r.stdout || '').trim().slice(-300)}`);
  return unit;
}

/** Para o Estúdio do projeto: pela unidade (árvore inteira) quando existir; senão pelo pid, como antes. */
export function pararEstudio(repo) {
  const r = lerJson(join(repo, '.agy-sdlc', 'estudio-servidor.json'), null);
  if (r?.unit && process.platform === 'linux' && systemctl('is-active', `${r.unit}.service`).stdout.trim() === 'active') {
    systemctl('stop', `${r.unit}.service`);
    return { ok: true, parado: r.pid, unit: r.unit };
  }
  if (!r?.pid) return { ok: true, aviso: 'não estava no ar' };
  if (process.platform === 'win32') spawnSync('taskkill', ['/T', '/F', '/PID', String(r.pid)], { windowsHide: true, timeout: 15000 });
  else { try { process.kill(r.pid, 'SIGTERM'); } catch { /* já parado */ } }
  return { ok: true, parado: r.pid };
}

const SHELLS = /^(bash|sh|dash|zsh|fish|tmux.*|screen|sshd|sudo|su|login|sftp-server|systemd)$/;
// Sessão aberta por gente: o que roda debaixo dela tem dono, mesmo que ela tenha nascido dentro da pasta do projeto.
const SESSAO_DE_GENTE = /^(tmux.*|screen|sshd.*|sudo|su|login|sftp-server)$/;
const dentroDe = (p, pai) => { const a = resolve(p); const b = resolve(pai); return a === b || a.startsWith(b.endsWith(sep) ? b : b + sep); };

/** Processos da máquina (Linux, /proc): pid → { ppid, nome, cwd, meu }. `cwd` é null quando não dá para ler (outro usuário). */
export function lerProcessos() {
  const procs = new Map();
  const meu = uid();
  for (const d of readdirSync('/proc')) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const stat = readFileSync(`/proc/${d}/stat`, 'utf8');
      const ppid = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]); // "pid (nome) estado ppid ..."
      const nome = readFileSync(`/proc/${d}/comm`, 'utf8').trim();
      const dono = meu === null || statSync(`/proc/${d}`).uid === meu;
      let cwd = null;
      if (dono) { try { cwd = readlinkSync(`/proc/${d}/cwd`); } catch { /* sem acesso */ } }
      procs.set(Number(d), { ppid, nome, cwd, meu: dono });
    } catch { /* saiu no meio da leitura */ }
  }
  return procs;
}

/**
 * O processo tem dono vivo? Sobe pelos pais até o init (pid 1, ou o systemd do usuário, que adota quem perdeu o pai).
 * Achou no caminho um processo de fora das pastas do projeto, uma sessão de gente (ssh, tmux) ou um pai que não dá
 * para ler: alguém abriu esse processo e ainda está lá (terminal, editor, outra ferramenta). Chegou ao init só
 * passando por processos do próprio projeto: quem o abriu já morreu, é órfão.
 */
export function temDonoVivo(pid, procs, pastas) {
  const vistos = new Set([pid]);
  for (let p = procs.get(pid)?.ppid; p && p !== 1 && !vistos.has(p); p = procs.get(p).ppid) {
    vistos.add(p);
    const pai = procs.get(p);
    if (!pai) return true;
    if (pai.nome === 'systemd') return false;
    if (SESSAO_DE_GENTE.test(pai.nome) || !pai.cwd || !pastas.some((x) => dentroDe(pai.cwd, x))) return true;
  }
  return false;
}

/**
 * R3: órfãos de um projeto parado: processos do mesmo usuário com diretório de trabalho dentro do projeto (pasta do
 * repo ou dos worktrees) e sem dono vivo (`temDonoVivo`). Programa que alguém abriu ali e segue aberto (terminal,
 * editor, sessão de IA, teste rodando) não é órfão e fica. Linux (/proc). `projetos`: { nome: repo }; `vivos`: Set de
 * nomes com Estúdio no ar. Devolve [{ pid, projeto, cwd, comando }] e, com `matar`, encerra (TERM, depois KILL).
 */
export function varrerOrfaos(projetos, vivos, { matar = false, log = () => {}, procs = null } = {}) {
  if (!procs && (process.platform !== 'linux' || !existsSync('/proc'))) return [];
  const alvos = Object.entries(projetos).filter(([n]) => !vivos.has(n)).map(([n, repo]) => ({ n, pastas: [repo, raizWorktrees(repo)] }));
  if (!alvos.length) return [];
  const todos = procs || lerProcessos();
  const achados = [];
  for (const [pid, x] of todos) {
    if (pid === process.pid || !x.meu || !x.cwd) continue;
    // Shell de gente (você entrou na pasta pelo SSH) nunca é órfão.
    if (SHELLS.test(x.nome)) continue;
    const a = alvos.find((y) => y.pastas.some((p) => dentroDe(x.cwd, p)));
    if (!a || temDonoVivo(pid, todos, a.pastas)) continue;
    let comando = x.nome;
    if (!procs) { try { comando = readFileSync(`/proc/${pid}/cmdline`, 'utf8').split(String.fromCharCode(0)).join(' ').trim().slice(0, 160) || x.nome; } catch { /* saiu */ } }
    achados.push({ pid, projeto: a.n, cwd: x.cwd, comando });
  }
  if (matar && achados.length) {
    for (const x of achados) { try { process.kill(x.pid, 'SIGTERM'); } catch { /* já saiu */ } }
    setTimeout(() => { for (const x of achados) { try { process.kill(x.pid, 0); process.kill(x.pid, 'SIGKILL'); } catch { /* saiu */ } } }, 5000).unref?.();
    for (const x of achados) log(`${new Date().toISOString()} portal: órfão encerrado em ${x.projeto} (pid ${x.pid}): ${x.comando}`);
  }
  return achados;
}
