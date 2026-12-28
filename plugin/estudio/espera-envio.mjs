// Quanto esperar antes de mandar uma mensagem ao terminal do orquestrador, e o que tirar da frente dela.

/**
 * A janela de avisos do Codex (F2) está aberta? Com ela na frente, o texto colado some sem erro. Vale o que foi desenhado por último: ela ou o
 * rodapé da caixa de digitação.
 */
export function avisosDoCodexAbertos(tela) {
  const s = String(tela || '').replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '').replace(/\x1b\[[0-9;?<>=]*[ -/]*[@-~]/g, '').replace(/\s+/g, '').toLowerCase();
  const janela = Math.max(s.lastIndexOf('keep&next'), s.lastIndexOf('dismiss&close'));
  return janela >= 0 && janela > s.lastIndexOf('?forshortcuts');
}

/**
 * Espera o terminal poder receber a mensagem: a tela quieta (e, com `soClaude`, reconhecida como pronta) ou, quando a mensagem vai por
 * arquivo (OpenCode), só o processo vivo. A tela do OpenCode tem animação e nunca fica quieta: esperar por ela gastava o prazo inteiro, e
 * quem mandou recebia erro de tempo esgotado com a mensagem entregue logo depois.
 * @param {object} o { tamanho: () => tamanho da saída, vivo, pronto: () => boolean, porArquivo: () => boolean, novo, soClaude, agora, dormir }
 */
export async function esperarTerminal({ tamanho, vivo, pronto, porArquivo, novo = false, soClaude = false, agora = Date.now, dormir = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const fim = agora() + (novo ? 90000 : 60000);
  let ultimo = -1; let quietoDesde = agora();
  while (agora() < fim) {
    await dormir(400);
    if (porArquivo() && vivo()) return;
    const n = tamanho();
    if (n !== ultimo) { ultimo = n; quietoDesde = agora(); }
    else if (agora() - quietoDesde > (novo ? 3000 : 800) && (!soClaude || pronto())) return;
    // Terminal fechado, ou só o shell depois de abrir: não adianta esperar mais.
    if (soClaude && !vivo()) return;
  }
}
