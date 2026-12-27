// Redesenha no xterm a gravação de um terminal, cada trecho na largura em que foi feito.
// Quem chama ajusta ao card só depois: aí o xterm requebra as linhas inteiras, em vez de receber um desenho que não cabe.
(() => {
  // O resize não espera o que ainda está na fila de escrita: sem aguardar o write, o trecho sai na largura errada.
  const escrever = (term, dados) => new Promise((ok) => term.write(dados, ok));
  async function reproduzir(term, trechos) {
    term.reset(); // reconexão: a gravação já traz tudo, senão o conteúdo dobra
    for (const x of trechos || []) {
      term.resize(x.cols, x.rows);
      await escrever(term, x.dados);
    }
  }
  window.Gravacao = { reproduzir };
})();
