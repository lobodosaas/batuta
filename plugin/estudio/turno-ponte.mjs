// O turno do orquestrador, lido do registro da ponte (`{ ev: 'prompt' | 'fim_turno', ... }`), que é exato. A tela não é: a do OpenCode só
// redesenha o que mudou, e o "esc interrupt" do turno passado continua no texto dela.
import { closeSync, fstatSync, openSync, readSync } from 'node:fs';

const CAUDA = 64 * 1024;

/** 'prompt' (em turno), 'fim_turno' (parado) ou null (sem registro ou sem marca na parte lida). */
export function ultimoTurnoDaPonte(arq) {
  let fd;
  try {
    fd = openSync(arq, 'r');
    const tam = fstatSync(fd).size; const n = Math.min(tam, CAUDA);
    const buf = Buffer.alloc(n); readSync(fd, buf, 0, n, tam - n);
    for (const linha of buf.toString('utf8').split('\n').reverse()) {
      let ev; try { ev = JSON.parse(linha)?.ev; } catch { continue; } // vazia, ou cortada no começo da leitura
      if (ev === 'prompt' || ev === 'fim_turno') return ev;
    }
    return null;
  } catch { return null; } finally { if (fd !== undefined) closeSync(fd); }
}
