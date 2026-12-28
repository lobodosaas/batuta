// Quanto esperar antes de mandar uma mensagem ao terminal do orquestrador.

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
