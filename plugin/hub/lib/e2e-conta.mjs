// E1: conta de teste do e2e. team.json → e2e.conta guarda só NOMES de variável (nunca o valor); o hub lê o valor do ambiente
// do processo ou do .env do projeto, mascara como segredo e põe no prompt do tester.
//   "e2e": { "conta": { "usuario_env": "E2E_USUARIO", "senha_env": "E2E_SENHA", "url_login": "/login", "seed": "npm run seed:e2e", "env_arquivo": ".env" } }
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { exigirDono } from './dono-sessao.mjs';

const NOME_DE_VARIAVEL = /^[A-Za-z_][A-Za-z0-9_]*$/;
// Só variáveis de teste: o valor vai para o prompt do tester, então um nome qualquer (AWS_SECRET..., GITHUB_TOKEN) vazaria.
const PREFIXO_PERMITIDO = /^(E2E|TEST)_/;
const CHAVES = ['usuario_env', 'senha_env', 'url_login', 'seed', 'env_arquivo'];
// Chaves que um humano põe por engano com o valor em texto.
const SEGREDO_EM_TEXTO = /^(usuario|user|username|email|login|senha|password|pass|token|secret|segredo)$/i;

/** `env_arquivo` relativo e que, resolvido, não sai do repositório. */
export function envArquivoNoRepo(arq, base = resolve('/repo-base')) {
  if (typeof arq !== 'string' || !arq || isAbsolute(arq) || /^[a-z]:/i.test(arq)) return false;
  const r = relative(base, resolve(base, arq));
  return r !== '' && !r.startsWith('..') && !isAbsolute(r);
}

/** Confere a forma da conta. Só nomes de variável; valor em texto é recusado. */
export function validarConta(conta) {
  const erros = [];
  if (!conta || typeof conta !== 'object' || Array.isArray(conta)) return { ok: false, erros: ['e2e.conta deve ser um objeto'] };
  for (const k of Object.keys(conta)) {
    if (SEGREDO_EM_TEXTO.test(k)) erros.push(`e2e.conta.${k}: valor em texto no team.json (vai para o git). Use ${k === 'senha' || /pass|secret|token|segredo/i.test(k) ? 'senha_env' : 'usuario_env'} com o NOME da variável`);
    else if (!CHAVES.includes(k)) erros.push(`e2e.conta.${k}: chave desconhecida (${CHAVES.join(', ')})`);
  }
  for (const k of ['usuario_env', 'senha_env']) {
    if (conta[k] === undefined) { if (!erros.length) erros.push(`e2e.conta.${k} faltando`); } else if (typeof conta[k] !== 'string' || !NOME_DE_VARIAVEL.test(conta[k])) erros.push(`e2e.conta.${k} deve ser o nome de uma variável de ambiente (ex.: E2E_USUARIO), não o valor`);
    else if (!PREFIXO_PERMITIDO.test(conta[k])) erros.push(`e2e.conta.${k}: só variáveis com prefixo E2E_ ou TEST_ (recebido ${conta[k]})`);
  }
  if (conta.env_arquivo !== undefined && !envArquivoNoRepo(conta.env_arquivo)) erros.push('e2e.conta.env_arquivo deve ficar dentro do repositório (caminho relativo, sem ..)');
  if (conta.seed !== undefined && typeof conta.seed !== 'string') erros.push('e2e.conta.seed deve ser um comando (texto)');
  if (conta.url_login !== undefined && typeof conta.url_login !== 'string') erros.push('e2e.conta.url_login deve ser um caminho (texto)');
  return { ok: erros.length === 0, erros };
}

function lerEnvArquivo(arq) {
  const out = {};
  let txt = '';
  try { txt = readFileSync(arq, 'utf8'); } catch { return out; }
  for (const linha of txt.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(linha);
    if (!m || linha.trim().startsWith('#')) continue;
    out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

/** { configurada, ok, usuario, senha, url_login, seed, faltando, erros }. `ok` = conta válida e com os dois valores resolvidos. */
export function resolverConta(repo, team, env = process.env) {
  const conta = team?.e2e?.conta;
  if (!conta) return { configurada: false, ok: false, faltando: [], erros: [] };
  const v = validarConta(conta);
  if (!v.ok) return { configurada: true, ok: false, faltando: [], erros: v.erros };
  const arquivo = lerEnvArquivo(join(repo, conta.env_arquivo || '.env'));
  const valor = (nome) => (env[nome] !== undefined && env[nome] !== '' ? env[nome] : arquivo[nome]);
  const usuario = valor(conta.usuario_env);
  const senha = valor(conta.senha_env);
  const faltando = [conta.usuario_env, conta.senha_env].filter((n) => !valor(n));
  return { configurada: true, ok: faltando.length === 0, usuario, senha, url_login: conta.url_login || null, seed: conta.seed || null, faltando, erros: [] };
}

/**
 * Endereços de fora que o navegador do tester alcança além do app (`e2e.origens`, só o dono grava): a API de que o app depende. Só origem
 * https exata (`https://api.exemplo.com`), sem caminho nem curinga; o resto é ignorado.
 */
export function origensDoE2e(team) {
  const lista = Array.isArray(team?.e2e?.origens) ? team.e2e.origens : [];
  return lista.filter((o) => { try { const u = new URL(o); return u.protocol === 'https:' && u.origin === o && /^[a-z0-9.-]+$/.test(u.hostname); } catch { return false; } });
}

/** A conta está pronta para o tester usar? */
export const contaPronta = (repo, team, env = process.env) => resolverConta(repo, team, env).ok;

/** O bloqueio do tester é por falta de login ou de conta de teste? */
export const ehPedidoDeLogin = (texto) => /\b(login|log ?in|sign ?in|senha|password|credencia|conta de teste|usu[aá]rio de teste|autentica|n[aã]o (consegui|consigo) (entrar|logar)|acesso (negado|restrito))/i.test(String(texto || ''));

/** Linhas do prompt do tester com a conta (com os valores: o worker os mascara nos logs). */
export function secaoConta(conta) {
  if (!conta?.ok) return '';
  return `\n## Conta de teste\nO app exige login. Use esta conta de teste (criada para o e2e; não use dados reais):\n- usuário: ${conta.usuario}\n- senha: ${conta.senha}${conta.url_login ? `\n- tela de login: ${conta.url_login}` : ''}${conta.seed ? `\n- dados de teste: o hub já rodou o seed (${conta.seed})` : ''}\nNão grave a senha em arquivo nem no resultado.json.\n`;
}

/** O dono grava (ou remove) a conta de teste no team.json. Recusa dentro da sessão do orquestrador. */
export function gravarConta(repo, team, conta) {
  exigirDono('`conta-e2e` (gravar a conta de teste)');
  if (conta === null) { if (team.e2e) delete team.e2e.conta; } else team.e2e = { ...(team.e2e || {}), conta };
  writeFileSync(join(repo, '.agy-sdlc', 'team.json'), JSON.stringify(team, null, 2) + '\n');
}
