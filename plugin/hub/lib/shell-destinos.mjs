// Destinos de gravação de um comando de shell, para as regras que protegem uma pasta (a da suíte de aceite). Antes a regra
// negava todo comando que citasse a pasta e gravasse em qualquer lugar: rodar a suíte e guardar o log fora dela era barrado.
// Aqui só se responde "grava na pasta?" quando o destino dá para ler por inteiro; em qualquer dúvida a resposta é sim.
// É a primeira barreira, não a garantia: quem garante o teste intacto é o hub, pelo hash (aceite.mjs, barraDoAceite).
import { posix } from 'node:path';

// Escritor cujo destino depende da ordem e do tipo dos argumentos (copiar, mover, editar no lugar, cmdlets do PowerShell).
const ESCRITOR_OPACO = /\b(Set-Content|Add-Content|Out-File|New-Item|Copy-Item|Move-Item|mv|cp)\b|\bsed\s+-i/i;
// Construção que muda variável de um jeito que a leitura simples de `NOME=valor` não acompanha.
const VARIAVEL_VIVA = /\b(read|for|while|eval|source|unset|declare|local|typeset|export\s+-)\b|\+=/;
// Destino que o shell ainda transforma: variável sem valor conhecido, substituição, curinga, chaves, home.
const INDECIFRAVEL = /[$`%*?[\]{}~]/;
const PALAVRA = String.raw`(?:"[^"]*"|'[^']*'|[^\s|&;()<>"'])+`;
const FIM_DE_VALOR = /[\s;&|)]/;

const semAspas = (t) => String(t).replace(/["']/g, '');
const absoluto = (p) => p.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(p);
const normal = (p) => posix.normalize(String(p).split('\\').join('/'));

/** Troca `$NOME` e `${NOME}` pelo valor literal de `NOME=valor`, quando o comando o define uma vez só e sem ambiguidade. */
function resolverVariaveis(cmd) {
  if (VARIAVEL_VIVA.test(cmd)) return cmd;
  const valores = new Map();
  const ambiguas = new Set();
  for (const m of cmd.matchAll(/(?:^|[;\n&|(]|\bexport\s)[ \t]*([A-Za-z_]\w*)=("[^"$`\\]*"|'[^']*'|[^\s;&|()<>$`"'\\]*)/g)) {
    const depois = cmd[m.index + m[0].length];
    const valor = semAspas(m[2]);
    // Valor que continua depois do trecho lido (`X=$(cmd)`, `X=a"$b"`) ou nome definido duas vezes: não dá para saber.
    if ((depois !== undefined && !FIM_DE_VALOR.test(depois)) || (valores.has(m[1]) && valores.get(m[1]) !== valor)) ambiguas.add(m[1]);
    valores.set(m[1], valor);
  }
  return cmd.replace(/\$\{([A-Za-z_]\w*)\}|\$([A-Za-z_]\w*)/g, (tudo, a, b) => { const n = a || b; return valores.has(n) && !ambiguas.has(n) ? valores.get(n) : tudo; });
}

/**
 * O comando grava dentro da pasta protegida? `escreve` é o regex que a política usa para dizer que o comando grava por shell;
 * `naPasta(caminho)` diz se um caminho (normalizado, com `/`) está na pasta. Devolve true na dúvida.
 */
export function gravaNaPastaPorShell(cmd, escreve, naPasta) {
  const cru = String(cmd || '');
  // Só o texto sem aspas acusa a escrita (`te""e`): comando disfarçado.
  if (!escreve.test(cru)) return true;
  if (ESCRITOR_OPACO.test(cru) || ESCRITOR_OPACO.test(semAspas(cru))) return true;
  const texto = resolverVariaveis(cru);

  const destinos = [];
  for (const m of texto.matchAll(new RegExp(String.raw`(?:^|[^\d&>])>>?[ \t]*(${PALAVRA})`, 'g'))) destinos.push(m[1]);
  let escritores = 0;
  for (const m of texto.matchAll(new RegExp(String.raw`(?:^|[\s;&|(])(?:tee|mkdir|touch)(?=\s|$)((?:[ \t]+${PALAVRA})*)`, 'gi'))) {
    escritores++;
    const args = [...m[1].matchAll(new RegExp(PALAVRA, 'g'))].map((x) => x[0]).filter((a) => !semAspas(a).startsWith('-'));
    if (!args.length) return true;
    destinos.push(...args);
  }
  // Um tee, mkdir ou touch que a leitura acima não pegou inteiro (colado em aspas, em outra forma): não dá para provar.
  if ((texto.match(/\b(tee|mkdir|touch)\b/gi) || []).length !== escritores) return true;
  if (!destinos.length) return true;

  const pastas = [...texto.matchAll(new RegExp(String.raw`(?:^|[\s;&|(])(?:cd|pushd|chdir|Set-Location|sl)[ \t]+(${PALAVRA})`, 'gi'))].map((m) => semAspas(m[1]));
  if (pastas.some((p) => INDECIFRAVEL.test(p) || naPasta(normal(p)))) return true;

  for (const d of destinos.map(semAspas)) {
    if (!d || INDECIFRAVEL.test(d)) return true;
    if (naPasta(normal(d))) return true;
    if (absoluto(d) || !pastas.length) continue;
    // Destino relativo depois de um cd: vale contra a pasta para onde o cd foi. Com cd relativo não dá para compor.
    if (pastas.some((p) => !absoluto(p) || naPasta(normal(`${p}/${d}`)))) return true;
  }
  return false;
}
