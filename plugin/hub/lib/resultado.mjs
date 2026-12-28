// Resultado de um agente: o resultado.json que ele grava na pasta do run ou, se ele não puder gravar (regra do projeto,
// sandbox), o mesmo JSON num bloco ```json``` da resposta final. Validado pelo papel nos dois caminhos.
// Recusa explícita de gravar (pt, en, es) não é infra: o hub não repete em laço.
import { PROVAS } from './stories.mjs';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { lerJson } from './util.mjs';
import { mascarar } from './mascarar.mjs';
import { PAPEIS_TECNICOS } from './papeis.mjs';

// Ids do plano que o reviewer tem de responder num run. Ficam em <repo>/.agy-sdlc/ids-plano/<run>.json, fora da pasta do run:
// o reviewer escreve no run e não pode apagar a exigência (G6).
const raizDoRun = (runDir) => {
  let d = resolve(runDir);
  for (;;) {
    if (existsSync(join(d, '.agy-sdlc'))) return d;
    const acima = dirname(d);
    if (acima === d) return null;
    d = acima;
  }
};
const arqIds = (runDir) => {
  const raiz = raizDoRun(runDir);
  const chave = createHash('sha1').update(resolve(runDir).split('\\').join('/').toLowerCase()).digest('hex').slice(0, 24);
  return raiz ? join(raiz, '.agy-sdlc', 'ids-plano', `${chave}.json`) : null;
};

/** O hub grava os ids exigidos neste run (lista vazia apaga a exigência). */
export function gravarIdsPlano(runDir, ids) {
  const arq = arqIds(runDir);
  if (!arq) return;
  if (!ids?.length) { rmSync(arq, { force: true }); return; }
  mkdirSync(dirname(arq), { recursive: true });
  writeFileSync(arq, JSON.stringify(ids.map((x) => String(x).trim().toUpperCase())));
}

/** Ids do plano que o reviewer tem de responder neste run, ou [] sem plano. */
export function idsPlanoDoRun(runDir) {
  try {
    const arq = arqIds(runDir);
    const ids = arq ? lerJson(arq, []) : [];
    return Array.isArray(ids) ? ids.map((x) => String(x).trim().toUpperCase()).filter(Boolean) : [];
  } catch { return []; }
}

const ehLista = (v) => Array.isArray(v);
/** Contrato dos papéis de decisão (produto, arquiteto, qualidade) num resultado ok: motivo da recusa ou null. */
function recusaTecnica(papel, r) {
  if (!ehLista(r.arquivos) || r.arquivos.some((a) => typeof a !== 'string')) return 'campo arquivos ausente ou invalido (lista de caminhos; [] se so leu)';
  if (r.veredito !== undefined && !['aprovado', 'reprovado'].includes(r.veredito)) return 'campo veredito invalido';
  if (r.veredito === 'reprovado' && !(ehLista(r.gaps) && r.gaps.length)) return 'veredito reprovado exige gaps';
  if (r.gaps !== undefined && !ehLista(r.gaps)) return 'campo gaps deve ser uma lista';
  if (papel === 'produto' && r.stories !== undefined) {
    if (!ehLista(r.stories)) return 'campo stories deve ser uma lista';
    for (const [i, s] of r.stories.entries()) {
      const id = s && typeof s === 'object' && s.id ? String(s.id) : `#${i + 1}`;
      const aceite = s && typeof s === 'object' ? s.aceite : null;
      if (!ehLista(aceite) || !aceite.length || aceite.some((a) => !a || typeof a !== 'object' || !String(a.id ?? '').trim() || !String(a.criterio ?? '').trim())) return `story ${id} sem criterio verificavel (aceite com id e criterio)`;
      if (aceite.some((a) => a.prova !== undefined && !PROVAS.includes(a.prova))) return `story ${id}: prova do aceite deve ser ${PROVAS.join(', ')}`;
    }
  }
  if (papel === 'arquiteto' && r.adrs !== undefined && (!ehLista(r.adrs) || r.adrs.some((a) => typeof a !== 'string'))) return 'campo adrs deve ser uma lista de caminhos';
  if (papel === 'qualidade' && r.testes !== undefined && (!r.testes || typeof r.testes !== 'object' || ehLista(r.testes) || typeof r.testes.comando !== 'string' || !r.testes.comando.trim())) return 'campo testes deve trazer o comando da suite de aceite';
  return null;
}

/** O objeto tem o formato mínimo do papel? { ok, motivo?, resultado? }. opts.idsPlano: o reviewer responde um item por id. */
export function validarObjeto(r, papel, opts = {}) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) return { ok: false, motivo: 'resultado.json nao e objeto' };
  // A lente do enxame é papel "reviewer"; o papel vem como o hub chamou.
  if (typeof r.papel === 'string' && r.papel !== papel) return { ok: false, motivo: `papel ${r.papel} no lugar de ${papel}` };
  if (!['ok', 'bloqueado'].includes(r.status)) return { ok: false, motivo: 'campo status ausente ou invalido' };
  // E4: o gerente da fase dá veredito como o reviewer; a sessão de vigia, de conflito ou de correção (`vigia: true`) só reporta.
  const comVeredito = papel === 'reviewer' || papel === 'tester' || (papel === 'gerente' && r.vigia !== true && !['conflito', 'correcao', 'destravar'].includes(r.modo));
  if (comVeredito && r.status === 'ok' && !['aprovado', 'reprovado'].includes(r.veredito)) {
    return { ok: false, motivo: 'campo veredito ausente ou invalido' };
  }
  // Item sem status volta ao reviewer na hora. Aceito, contava como falha: um "aprovado" sem gap nenhum virava reprovação, e o dev
  // gastava uma tentativa mexendo em código certo.
  if (papel === 'reviewer' && r.status === 'ok' && Array.isArray(r.itens)) {
    const semStatus = r.itens.filter((i) => i && typeof i === 'object' && !String(i.status ?? '').trim()).map((i) => String(i.id ?? '?').slice(0, 40));
    if (semStatus.length) return { ok: false, motivo: `item sem status: ${semStatus.join(', ')} (use "ok" ou "falha")` };
  }
  // Com plano.html: sem item para algum A do plano, o resultado volta ao agente (pelo canal: "resultado recusado").
  if (papel === 'reviewer' && r.status === 'ok' && opts.idsPlano?.length) {
    const dados = new Set((Array.isArray(r.itens) ? r.itens : []).filter((i) => i && typeof i === 'object').map((i) => String(i.id ?? '').trim().toUpperCase()));
    const faltam = opts.idsPlano.filter((id) => !dados.has(id));
    if (faltam.length) return { ok: false, motivo: `faltam itens do plano: ${faltam.join(', ')}` };
  }
  // Rodada de correção (F4): o dev responde por item em `itens`; é opcional e só precisa ser lista.
  if (papel === 'dev' && r.itens !== undefined && !Array.isArray(r.itens)) return { ok: false, motivo: 'campo itens deve ser uma lista' };
  if (PAPEIS_TECNICOS.includes(papel) && r.status === 'ok') {
    const motivo = recusaTecnica(papel, r);
    if (motivo) return { ok: false, motivo };
  }
  if (papel === 'batedor' && r.status === 'ok' && !Array.isArray(r.achados)) return { ok: false, motivo: 'campo achados ausente ou invalido' };
  return { ok: true, resultado: r };
}

/** Lê e valida o resultado.json do run. */
export function validarResultado(arq, papel) {
  if (!existsSync(arq)) return { ok: false, motivo: 'resultado.json nao existe' };
  let r;
  try { r = lerJson(arq); } catch (e) { return { ok: false, motivo: `resultado.json invalido: ${e.message}` }; }
  return validarObjeto(r, papel, { idsPlano: idsPlanoDoRun(dirname(arq)) });
}

/** Resultado entregue pelo canal, pela resposta final ou pelo arquivo legado, nessa ordem. */
export function entregaDoRun({ runDir, papel, token, texto }) {
  const idsPlano = idsPlanoDoRun(runDir);
  try {
    const canal = lerJson(join(runDir, 'entrega-canal.json'), null);
    if (token && canal?.token === token && validarObjeto(canal.resultado, papel, { idsPlano }).ok) return { ok: true, resultado: canal.resultado, via: 'canal' };
  } catch { /* canal ausente ou incompleto */ }
  const resposta = resultadoDaResposta(texto, papel, { exigirPapel: true, idsPlano });
  if (resposta) return { ok: true, resultado: resposta, via: 'resposta' };
  const arquivo = validarResultado(join(runDir, 'resultado.json'), papel);
  return arquivo.ok ? { ok: true, resultado: arquivo.resultado, via: 'arquivo' } : { ok: false, motivo: arquivo.motivo };
}

const BLOCO = /```[ \t]*json[ \t]*\r?\n([\s\S]*?)\r?\n?```/gi;
const MAX_TEXTO = 400000;

/**
 * O último bloco ```json``` da resposta que vale como resultado do papel, ou null.
 * `exigirPapel`: o bloco tem de trazer "papel" igual ao da sessão (o hub não aceita JSON de outro papel citado no texto).
 */
export function resultadoDaResposta(texto, papel, { exigirPapel = false, idsPlano = [] } = {}) {
  const t = String(texto ?? '').slice(-MAX_TEXTO);
  const blocos = [...t.matchAll(BLOCO)].map((m) => m[1]).reverse();
  for (const b of blocos) {
    let o;
    try { o = JSON.parse(b); } catch { continue; }
    if (exigirPapel && o?.papel !== papel) continue;
    if (validarObjeto(o, papel, { idsPlano }).ok) return o;
  }
  return null;
}

// Recusa de gravar o arquivo, em português, inglês e espanhol. Só a frase do agente: "gravei" não casa.
const RECUSA = new RegExp([
  String.raw`n[aã]o\s+(?:posso|vou|consigo|devo|tenho\s+permiss[aã]o\s+para)\s+(?:gravar|escrever|criar|salvar)`,
  String.raw`recus\w*\s+(?:a\s+)?(?:gravar|escrever|escrita|grava[cç][aã]o|essa\s+escrita|criar)`,
  String.raw`\b(?:i\s+)?(?:can(?:no|')t|cannot|won't|will\s+not|am\s+not\s+(?:allowed|permitted)\s+to|must\s+not|refuse\s+to)\s+(?:be\s+allowed\s+to\s+)?(?:write|create|save)`,
  String.raw`\bnot\s+allowed\s+to\s+write`,
  String.raw`no\s+(?:puedo|debo|voy\s+a|tengo\s+permiso\s+para)\s+(?:escribir|grabar|guardar|crear)`,
  String.raw`me\s+niego\s+a\s+(?:escribir|grabar|guardar|crear)`,
].join('|'), 'gi');
// O que ele recusa gravar tem de estar perto do verbo: o resultado, um arquivo, o .json, a pasta do hub.
const OBJETO = /resultado|\bresult\b|\.json|pasta do hub|carpeta del hub|hub folder/i;
const JANELA = 80;

/** Trecho (mascarado, até 400 caracteres) em que o agente recusa gravar o resultado, ou null. */
export function recusaNoTexto(texto) {
  const t = String(texto ?? '').slice(-MAX_TEXTO);
  const m = [...t.matchAll(RECUSA)].find((x) => OBJETO.test(t.slice(Math.max(0, x.index - JANELA), x.index + x[0].length + JANELA)));
  if (!m) return null;
  const ini = Math.max(0, t.lastIndexOf('\n', m.index) + 1, m.index - 120);
  const trecho = t.slice(ini, ini + 600).replace(/\s+/g, ' ').trim();
  return [...mascarar(trecho)].slice(0, 400).join('').trim();
}
