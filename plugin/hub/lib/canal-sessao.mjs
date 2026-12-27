import { createHash } from 'node:crypto';
import { existsSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { agyBin } from './acp.mjs';
import { comTrava, gravarJson, lerJson } from './util.mjs';

const norm = (p) => {
  let r = resolve(String(p)).replace(/[\\/]+$/, '');
  if (process.platform === 'win32') r = r.toLowerCase();
  return r.replace(/\\/g, '/');
};
const arqSessao = (cwd, home) => join(home, '.agy-sdlc', 'canal', `${createHash('sha256').update(norm(cwd)).digest('hex').slice(0, 16)}.json`);

export function lerSessaoCanal({ cwd = process.cwd(), home = homedir() } = {}) {
  try { return lerJson(arqSessao(cwd, home), { sessoes: [] }).sessoes || []; } catch { return []; }
}

/** O processo do hub que registrou a sessão ainda existe? Registro sem pid (versão antiga) fica: não dá para saber. */
const hubVivo = (s) => { if (!Number.isInteger(s.pid)) return true; try { process.kill(s.pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; } };

/**
 * Registra a sessão do agente na pasta. O hub que morreu no meio (queda, processo encerrado) não tira o registro dele; com
 * dois na mesma pasta o canal não sabe de quem é a entrega e oferece zero ferramentas ao agente. Por isso o registro novo leva
 * o pid do hub e tira os de hub morto. A limpeza é aqui, no hub, e não na leitura: o servidor do canal pode rodar isolado.
 */
export function registrarSessaoCanal({ cwd, runDir, papel, token, home = homedir(), pid = process.pid }) {
  const arq = arqSessao(cwd, home);
  comTrava(arq, () => {
    const sessoes = lerSessaoCanal({ cwd, home }).filter((s) => s.token !== token && hubVivo(s));
    sessoes.push({ runDir, papel, token, pid, desde: new Date().toISOString() });
    gravarJson(arq, { sessoes }, { privado: true });
  }, { esperar: true });
  return arq;
}

export function removerSessaoCanal({ cwd, token, runDir, home = homedir() }) {
  const arq = arqSessao(cwd, home);
  comTrava(arq, () => {
    const sessoes = lerSessaoCanal({ cwd, home }).filter((s) => token ? s.token !== token : runDir ? s.runDir !== runDir : true);
    if (!sessoes.length) { if (existsSync(arq)) unlinkSync(arq); }
    else gravarJson(arq, { sessoes }, { privado: true });
  }, { esperar: true });
}

export function garantirCanalAgy({ home = homedir(), bin = agyBin(), script } = {}) {
  const config = join(home, '.gemini', 'config', 'mcp_config.json');
  try {
    const batuta = lerJson(config, {}).mcpServers?.batuta;
    if (batuta?.command === process.execPath && JSON.stringify(batuta.args) === JSON.stringify([script])) return { mudou: false };
  } catch { /* cadastro inexistente ou inválido */ }
  const [cmd, ...pre] = bin;
  execFileSync(cmd, [...pre, 'mcp', 'add', 'batuta', '--', process.execPath, script], { windowsHide: true, timeout: 30000, stdio: 'ignore' });
  return { mudou: true };
}
