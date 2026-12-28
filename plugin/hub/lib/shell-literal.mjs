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

// Programas que tratam o argumento como dado. Fora da lista (um shell, awk, find, env...), o que está entre aspas pode virar comando.
const DADO = new Set('cat tee sed grep egrep fgrep rg ls head tail wc cut tr sort uniq echo printf jq diff stat test [ true false pwd cd mkdir touch cp mv node nodejs npx npm python python3 git export sleep wait date basename dirname tsc jest vitest'.split(' '));
/** O comando sem o que está entre aspas simples e sem corpo de arquivo gravado; null quando algum programa dele pode rodar esse texto. */
function soComandos(cru) {
  const limpo = neutralizar(semHereDoc(cru), { semDolar: true });
  if (limpo === null || /system|exec|spawn|popen|subprocess|child_process|alias/i.test(cru)) return null;
  for (const trecho of limpo.split(/&&|\|\||[;&|\n]/)) {
    const t = trecho.trim().replace(/^(?:(?:if|then|else|elif|do|while|until|!)\s+)*(?:\w+=\S*\s+)*/, '').split(/\s+/);
    if (!t[0] || /^(?:fi|done|\w+=\S*)$/.test(t[0])) continue;
    if (!DADO.has(t[0]) || (/^(?:git|np[mx])$/.test(t[0]) && t.some((x) => /^(?:-c|--call|--config-env)/.test(x.replace(/["']/g, ''))))) return null;
  }
  return limpo;
}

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
  const limpo = soComandos(cru);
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
