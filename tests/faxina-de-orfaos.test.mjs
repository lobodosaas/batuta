// Faxina do portal (R3): só encerra processo de projeto parado que perdeu quem o abriu. Programa que alguém abriu na
// pasta e segue aberto (terminal, editor, sessão de IA, teste rodando) tem dono vivo e fica.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lerProcessos, temDonoVivo, varrerOrfaos } from '../plugin/hub/lib/unidade.mjs';

const projeto = () => {
  const repo = join(realpathSync(mkdtempSync(join(tmpdir(), 'agy-faxina-'))), 'loja');
  mkdirSync(join(repo, 'src'), { recursive: true });
  return repo;
};
const SYSTEMD = 50; // o systemd do usuário, que adota quem perdeu o pai
/** Monta a tabela de processos: [pid, ppid, nome, cwd, meu = true]. O init e o systemd do usuário já entram. */
const tabela = (...linhas) => new Map([[1, 0, 'systemd', '/'], [SYSTEMD, 1, 'systemd', '/'], ...linhas]
  .map(([pid, ppid, nome, cwd, meu = true]) => [pid, { ppid, nome, cwd, meu }]));
const pids = (repo, procs, vivos = new Set()) => varrerOrfaos({ loja: repo }, vivos, { procs }).map((x) => x.pid).sort((a, b) => a - b);

test('faxina: processo que perdeu o pai é órfão, também quando sobra uma cadeia inteira', () => {
  const repo = projeto();
  const procs = tabela(
    [100, SYSTEMD, 'node', repo],                  // agente que sobrou, adotado pelo systemd
    [110, 1, 'node', join(repo, 'src')],           // sem systemd do usuário: adotado pelo init
    [200, SYSTEMD, 'sh', repo],                    // `sh -c "npx vite"` que sobrou...
    [201, 200, 'node', repo],                      // ...e o servidor que ele abriu
    [202, 201, 'esbuild', join(repo, 'src')],
  );
  assert.deepEqual(pids(repo, procs), [100, 110, 201, 202], 'o shell fica de fora; sai sozinho quando o filho morre');
  assert.deepEqual(pids(repo, procs, new Set(['loja'])), [], 'projeto com Estúdio no ar não é varrido');
  const achado = varrerOrfaos({ loja: repo }, new Set(), { procs })[0];
  assert.deepEqual(achado, { pid: 100, projeto: 'loja', cwd: repo, comando: 'node' });
});

test('faxina: programa aberto por alguém que segue lá não é órfão', () => {
  const repo = projeto();
  const casa = '/home/dona';
  const procs = tabela(
    [300, SYSTEMD, 'konsole', casa], [301, 300, 'fish', repo], [302, 301, 'node', repo],                 // terminal
    [310, 301, 'claude', repo], [311, 310, 'zsh', repo], [312, 311, 'node', repo],                       // sessão de IA e o teste que ela roda
    [320, SYSTEMD, 'code', casa], [321, 320, 'node', repo],                                              // editor aberto pelo menu
    [330, SYSTEMD, 'opencode', casa], [331, 330, 'node', join(repo, 'src')],                             // serviço de outra ferramenta
    [340, SYSTEMD, 'tmux: server', repo], [341, 340, 'bash', repo], [342, 341, 'vim', repo],             // tmux nascido na pasta
    [350, 1, 'sshd', null, false], [351, 350, 'sshd-session', '/'], [352, 351, 'bash', repo], [353, 352, 'npm', repo], // ssh
    [360, 999, 'node', repo],                                                                            // pai sumiu da leitura
    [370, SYSTEMD, 'node', repo, false],                                                                 // processo de outro usuário
  );
  assert.deepEqual(pids(repo, procs), []);
  assert.equal(temDonoVivo(302, procs, [repo]), true);
  assert.equal(temDonoVivo(342, procs, [repo]), true, 'sessão de gente segura o que roda nela');
  assert.equal(temDonoVivo(360, procs, [repo]), true, 'na dúvida, não encerra');
});

test('faxina: na máquina de verdade, o processo solto é achado e encerrado; o que tem dono fica', { skip: process.platform !== 'linux' }, async (t) => {
  const repo = projeto();
  // Solto: o shell que o abriu termina na hora e ele é adotado pelo init (ou pelo systemd do usuário).
  const solto = Number(execFileSync('sh', ['-c', 'sleep 300 >/dev/null 2>&1 & echo $!'], { cwd: repo, encoding: 'utf8', windowsHide: true }).trim());
  // Com dono: filho deste teste, que roda fora da pasta do projeto.
  const comDono = spawn('sleep', ['300'], { cwd: repo, stdio: 'ignore', windowsHide: true });
  const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  try {
    const pai = lerProcessos().get(lerProcessos().get(solto)?.ppid);
    if (solto !== 1 && lerProcessos().get(solto)?.ppid !== 1 && pai?.nome !== 'systemd') return t.skip(`ambiente adota órfãos em "${pai?.nome}", não no init`);
    const achados = varrerOrfaos({ loja: repo }, new Set()).map((x) => x.pid);
    assert.deepEqual(achados, [solto]);
    varrerOrfaos({ loja: repo }, new Set(), { matar: true });
    for (let i = 0; i < 50 && vivo(solto); i++) await new Promise((ok) => setTimeout(ok, 100));
    assert.equal(vivo(solto), false, 'o órfão foi encerrado');
    assert.equal(vivo(comDono.pid), true, 'o processo com dono segue');
  } finally {
    try { process.kill(solto, 'SIGKILL'); } catch { /* já saiu */ }
    comDono.kill('SIGKILL');
  }
});
