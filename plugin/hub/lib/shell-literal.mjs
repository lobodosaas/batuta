// Texto de comando como o shell o leria para palavras literais (D-36). Quem confere o texto de um comando com regex
// (hooks/dono.mjs para o orquestrador, policy.mjs para os agentes) confere também esta forma, porque aspas e barra no
// meio da palavra (`git pu""sh`, `--con'f'irmado`, `r\m`) não mudam o que o shell executa.

import { neutralizar } from '../../hooks/partes.mjs';
import { semHereDoc } from './shell-texto.mjs';

/**
 * Continuação de linha some, aspas somem e a barra invertida antes de letra some. Aspas que agrupavam palavras também
 * somem: o texto fica mais estrito (casa mais), nunca menos. Não resolve variável, substituição nem eval: isso quem
 * confere trata como indireção e recusa.
 */
export function normalizarShell(comando) {
  return String(comando || '').replace(/\\\r?\n/g, '').replace(/["']/g, '').replace(/\\(?=[^\s\\/:.])/g, '');
}

/** O regex casa o texto cru ou o normalizado? */
export const casaLiteral = (re, comando) => re.test(comando) || re.test(normalizarShell(comando));

/**
 * O regex casa o texto cru ou o texto só sem aspas (a barra fica)? Para regra que olha caminho do Windows
 * (`.agy-sdlc\wt\x`): tirar a barra de letra para letra mudaria o caminho e faria casar o que o texto cru não casa.
 */
export const casaSemAspas = (re, comando) => re.test(comando) || re.test(String(comando || '').replace(/\\\r?\n/g, '').replace(/["']/g, ''));

// Palavras que o agente nunca pode montar por variável: o que a política nega (git que muda o remoto, apagar, rede,
// hub, sistema).
const SENSIVEL = /\b(git|gh|rm|rmdir|unlink|shred|rimraf|trash|del|erase|curl|wget|ssh|scp|sftp|iwr|irm|agy-hub|Remove-Item|Clear-Content|Invoke-WebRequest|Invoke-RestMethod|shutdown|(?<!-)format|setx|bcdedit|takeown|icacls|diskpart)\b/i;
const POS = String.raw`(^|[;&|(\n]\s*)((sudo|nohup|time|nice|command)\s+)*`;
const SEMPRE = [
  new RegExp(POS + String.raw`(eval|source|exec|iex|invoke-expression|alias)(\s|$)`, 'i'),
  /(^|[\s;&|(){}])base64(\s|$)|\|\s*(sudo\s+)?(bash|sh|zsh|dash|ksh|fish|cmd|powershell|pwsh)(\.exe)?(\s|$)|<<<|[<>]\(/i,
];

/**
 * Motivo (curto) se o comando do agente monta, por indireção, algo que a política nega: eval, base64 | sh, comando que
 * vem de variável ou substituição, ou variável/crase no mesmo trecho de uma palavra sensível (`G=git; $G push`,
 * `rm$IFS-rf x`). Sem palavra sensível, `$VAR` comum (`echo $HOME`, `npm run x -- $A`) passa. Devolve null se não há.
 */
export function indirecaoDeAgente(comando) {
  const cru = String(comando || '');
  const norm = normalizarShell(cru);
  for (const re of SEMPRE) if (re.test(cru) || re.test(norm)) return 'eval-ou-base64-ou-pipe-em-shell';
  if (/\bxargs\b/i.test(norm) && SENSIVEL.test(norm.slice(norm.search(/\bxargs\b/i)))) return 'xargs-com-comando-sensivel';
  // O que está entre aspas simples ou no corpo de um arquivo gravado (`cat > a.ts <<'E'`) não é comando nem variável do shell.
  // Com um shell no comando (`bash -c '…'`), o que está entre aspas é comando: vale o texto cru.
  const limpo = /\b(?:(?:ba|z|da|k|fi|c|tc)?sh|cmd|powershell|pwsh|su|env\s+-\S*S)\b/i.test(cru) ? null : neutralizar(semHereDoc(cru), { semDolar: true });
  for (const texto of new Set(limpo === null ? [cru, norm] : [limpo, normalizarShell(limpo)])) {
    for (const trecho of texto.split(/&&|\|\||[;&|\n]/)) {
      const t = trecho.trim().replace(/\$\?/g, '');
      if (!/[$`]/.test(t)) continue;
      // O comando em si vem de uma variável ou de uma substituição: não dá para provar o que roda.
      if (/^(\w+=\S*\s+)*[$`]/.test(t)) return 'comando-vem-de-variavel';
      if (SENSIVEL.test(t)) return 'variavel-junto-de-comando-sensivel';
    }
  }
  return null;
}
