// Esforço do Codex na TUI. `-c model_reasoning_effort` está de saída (aviso no 0.180.0: "Save defaults in config.toml") e o `--effort` só existe
// no `codex exec`. O caminho novo é um perfil: `-p <nome>` soma `<CODEX_HOME>/<nome>.config.toml`. Um arquivo por nível, porque os agentes do
// time dividem o mesmo CODEX_HOME e cada um pode ter o seu.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const NIVEIS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
export const perfilDoEsforco = (nivel) => `batuta-${nivel}`;

/** Grava os perfis de esforço no CODEX_HOME. */
export function gravarPerfisDeEsforco(pasta) {
  for (const n of NIVEIS) {
    const arq = join(pasta, `${perfilDoEsforco(n)}.config.toml`); const texto = `model_reasoning_effort = "${n}"\n`;
    try { if (!existsSync(arq) || readFileSync(arq, 'utf8') !== texto) writeFileSync(arq, texto, { mode: 0o600 }); } catch { /* pasta só de leitura: o Codex acusa o perfil que falta */ }
  }
}

const vistos = new Map();
/** Este Codex entende perfil em arquivo? Num mais velho o `-p` é outra coisa (seção do config.toml), e vale o `-c`. */
export function temPerfilEmArquivo([bin, ...pre]) {
  const chave = [bin, ...pre].join('\0');
  if (!vistos.has(chave)) {
    const r = spawnSync(bin, [...pre, '--help'], { encoding: 'utf8', timeout: 10000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    vistos.set(chave, /<name>\.config\.toml/.test(r.stdout || ''));
  }
  return vistos.get(chave);
}

/** Argumentos do esforço para `nivel` (null = nenhum). */
export const argsDoEsforco = (nivel, porPerfil) => (!nivel ? [] : porPerfil && NIVEIS.includes(nivel) ? ['-p', perfilDoEsforco(nivel)] : ['-c', `model_reasoning_effort="${nivel}"`]);
