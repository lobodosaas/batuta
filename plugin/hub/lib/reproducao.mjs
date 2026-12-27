// F7: reprodução de bug provada pelo hub, e a regra da demanda docs. O agente nunca declara a prova: o hub roda o teste
// no commit anterior ao conserto (tem que falhar, citando o teste, 2 vezes) e no commit novo (tem que passar, 2 vezes).
// O hub não executa comando livre do dev: ele monta o comando a partir do arquivo de teste (`node --test <arquivo>`, ou o
// `verify.isolado` do projeto com `{arquivos}` trocado pelo arquivo), sem shell, e só aceita o comando que o dev reportou
// se for exatamente esse.
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, normalize, relative, resolve, sep } from 'node:path';
import { envSemEstudio } from './verify-falhas.mjs';
import { mascarar } from './mascarar.mjs';
import { marcar } from './plano.mjs';

const TIMEOUT_S = 600;
const FIM_DA_SAIDA = 6000;
const RODADAS = 2; // a prova roda duas vezes: teste que falha ou passa por sorte (Math.random, relógio) não prova nada

/** Fim da saída, sem segredo: é o que vai para log, evidência e gap. */
export const cauda = (texto) => mascarar(String(texto ?? '')).slice(-FIM_DA_SAIDA).trim();

/**
 * Caminho do arquivo de teste: relativo, dentro do projeto, só letras, números e `_ @ + = , . - /`. Sem `..`, sem `-` na
 * frente (viraria opção do runner), sem curinga nem espaço. Devolve o caminho normalizado com "/" ou null.
 */
export function caminhoDoTeste(teste) {
  const t = String(teste ?? '').trim();
  if (!t || t.length > 300 || isAbsolute(t) || /^[a-z]:/i.test(t)) return null;
  const n = normalize(t).replace(/\\/g, '/');
  if (n === '.' || n.startsWith('/') || n.split('/').includes('..') || n.startsWith('-') || n.includes('//')) return null;
  if (!/^[\p{L}\p{N}_@+=,./-]+$/u.test(n)) return null;
  return n;
}

const EXT_NODE = new Set(['.mjs', '.cjs', '.js']);
const METACARACTERES = /[;&|`$<>(){}\r\n\0"'\\]/;

/**
 * O comando que o hub roda para o arquivo: { argv, texto } ou { erro }.
 * Arquivo .mjs/.cjs/.js: `node --test <arquivo>` (o hub acrescenta só o relatório TAP). Outro tipo de projeto: o
 * `verify.isolado` do team.json, com a palavra `{arquivos}` trocada pelo arquivo.
 */
export function comandoDaReproducao(teste, isolado = '') {
  const arquivo = caminhoDoTeste(teste);
  if (!arquivo) return { erro: `caminho de teste inválido: ${String(teste).slice(0, 100)} (relativo ao projeto, sem .., sem - na frente)` };
  if (EXT_NODE.has(extname(arquivo).toLowerCase())) return { arquivo, node: true, argv: [process.execPath, '--test', '--test-reporter=tap', arquivo], texto: `node --test ${arquivo}` };
  const modelo = String(isolado || '').trim();
  const partes = modelo.split(/\s+/).filter(Boolean);
  if (!partes.length || partes.filter((p) => p === '{arquivos}').length !== 1 || partes.some((p) => p !== '{arquivos}' && METACARACTERES.test(p))) {
    return { erro: `arquivo ${arquivo} não é de teste node e o team.json não tem verify.isolado com {arquivos}: o hub não roda comando livre` };
  }
  const argv = partes.map((p) => (p === '{arquivos}' ? arquivo : p));
  return { arquivo, node: false, argv, texto: argv.join(' ') };
}

const forma = (t) => String(t ?? '').trim().replace(/\\/g, '/').replace(/\s+/g, ' ').replace(/(^| )\.\//g, '$1');
const igual = (a, b) => forma(a) === forma(b);

/** O comando reportado é exatamente o que o hub roda para esse arquivo? { ok, cmd } ou { ok: false, motivo }. */
export function comandoValido(comando, teste, isolado = '') {
  const cmd = comandoDaReproducao(teste, isolado);
  if (cmd.erro) return { ok: false, motivo: cmd.erro };
  if (!igual(comando, cmd.texto)) return { ok: false, motivo: `o comando deve ser exatamente "${cmd.texto}" (o hub não roda comando livre)` };
  return { ok: true, cmd };
}

// Variáveis que mudariam o que o node carrega (--import, --require) ou o contexto de teste do pai.
export const envDoTeste = () => {
  const env = envSemEstudio();
  for (const k of Object.keys(env)) if (/^NODE_(OPTIONS|TEST_CONTEXT)$/i.test(k)) delete env[k];
  return env;
};

function rodar(cwd, argv) {
  const r = spawnSync(argv[0], argv.slice(1), { cwd, shell: false, encoding: 'utf8', timeout: TIMEOUT_S * 1000, windowsHide: true, maxBuffer: 64 * 1024 * 1024, env: envDoTeste() });
  const texto = `${r.stdout || ''}\n${r.stderr || ''}`;
  const estourou = r.error?.code === 'ETIMEDOUT' || r.signal === 'SIGTERM';
  return { codigo: r.status, saida: texto, estourou, erro: r.error && !estourou ? r.error.message : null };
}

const gitDe = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).trim();

/** Remove o worktree sem seguir link (junction/symlink do preparo) para dentro do projeto. */
export function removerWorktree(repo, dir) {
  try {
    if (existsSync(dir)) for (const f of readdirSync(dir)) { try { if (lstatSync(join(dir, f)).isSymbolicLink()) unlinkSync(join(dir, f)); } catch { /* não é link */ } }
  } catch { /* pasta ilegível: o rm abaixo tenta */ }
  try { gitDe(repo, ['worktree', 'remove', '--force', dir]); } catch { /* já removido ou nunca criado */ }
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* best-effort */ }
  try { gitDe(repo, ['worktree', 'prune']); } catch { /* sem prune */ }
}

// O teste que nem carrega (import de arquivo que a base não tem, sintaxe, require) também sai com erro: não prova o bug.
// Dependência ausente na base, em qualquer parte da saída, também dentro de um caso (N2): import, fixture ou arquivo que o teste lê.
const FALTA_NA_BASE = /ERR_MODULE_NOT_FOUND|Cannot find module|ENOENT|no such file/i;
// Dentro de um caso falhando só vale o código do erro que o runner relata (code: 'ENOENT'), não a mensagem de uma asserção (P4).
const FALTA_NO_CASO = /^\s*code: '?(?:ENOENT|ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND)'?\s*$/m;
// Erro de carga do arquivo: só vale FORA dos blocos de caso falhando (N4); a mensagem de uma asserção pode citar SyntaxError.
const NAO_CARREGA = /SyntaxError|ERR_REQUIRE|ERR_UNKNOWN_FILE_EXTENSION|ERR_PACKAGE_PATH_NOT_EXPORTED|does not provide an export named/;

/** A saída sem os blocos de caso falhando do relatório TAP: sobram os erros do próprio arquivo e do processo. */
function foraDosCasos(texto) {
  return String(texto).split(/^(?=\s*(?:not )?ok \d+)/m).filter((b) => !/^\s*not ok \d+/.test(b)).join('');
}

/** Relatório TAP do `node --test`: { tests, fail, pass, casosFalhando } (casosFalhando: `not ok` de subteste, não do arquivo que nem carregou). */
function lerTap(texto) {
  const num = (nome) => Number(new RegExp(`^# ${nome} (\\d+)`, 'm').exec(texto)?.[1] ?? NaN);
  const blocos = String(texto).split(/^(?=\s*(?:not )?ok \d+)/m).filter((b) => /^\s*not ok \d+/.test(b));
  return { tests: num('tests'), fail: num('fail'), pass: num('pass'), casosFalhando: blocos.filter((b) => !/^\s*exitCode:/m.test(b)).length };
}

/** Uma rodada na base: falhou de verdade, pelo teste? { ok } ou { ok: false, motivo }. */
function falhouNaBase(r, cmd) {
  if (r.estourou) return { ok: false, motivo: `o teste estourou ${TIMEOUT_S}s na base` };
  if (r.erro) return { ok: false, motivo: `infra: ${mascarar(r.erro)}` };
  if (r.codigo === 0) return { ok: false, motivo: 'o teste passou na base: ele não reproduz o bug' };
  const fora = cmd.node ? foraDosCasos(r.saida) : r.saida;
  const achado = FALTA_NA_BASE.exec(fora) || (cmd.node ? FALTA_NO_CASO.exec(r.saida) : null) || NAO_CARREGA.exec(fora);
  if (achado) return { ok: false, motivo: `o teste nem carrega na base (${achado[0]}): falta na base algo de que ele depende (arquivo, módulo ou fixture); um teste que não roda não prova o bug` };
  if (!r.saida.replace(/\\/g, '/').toLowerCase().includes(basename(cmd.arquivo).toLowerCase())) return { ok: false, motivo: `o teste falhou na base, mas a saída não cita ${basename(cmd.arquivo)}: falha por outro motivo` };
  if (cmd.node) {
    const t = lerTap(r.saida);
    if (!(t.tests >= 1) || !(t.fail >= 1) || t.casosFalhando < 1) return { ok: false, motivo: 'o runner não relatou nenhum caso de teste falhando na base (o arquivo saiu com erro sem rodar caso)' };
  }
  return { ok: true };
}

/** Uma rodada na integração: passou de verdade? */
function passou(r, cmd) {
  if (r.estourou) return { ok: false, motivo: `o teste estourou ${TIMEOUT_S}s` };
  if (r.erro) return { ok: false, motivo: `infra: ${mascarar(r.erro)}` };
  if (r.codigo !== 0) return { ok: false };
  if (cmd.node) {
    const t = lerTap(r.saida);
    if (!(t.tests >= 1) || !(t.pass >= 1) || t.fail !== 0) return { ok: false, motivo: 'o runner não relatou nenhum caso passando (teste todo pulado ou sem caso não prova a correção)' };
  }
  return { ok: true };
}

/**
 * C3. O teste do dev tem que falhar na base, 2 vezes. Worktree detached e limpo em `base` (commit ou branch, sem a
 * correção), com só o arquivo de teste copiado de `wt` (a pasta do dev); o hub roda `node --test <arquivo>` (ou o
 * `verify.isolado` do team) nele. O comando reportado tem que ser exatamente esse. ok = saiu com erro, a saída cita o
 * arquivo, o runner relatou ao menos 1 caso falhando e o teste não falhou por não carregar. `preparar(dir)` (opcional)
 * deixa a pasta pronta (dependências, .env). → { ok, saida, motivo?, arquivo, comando }
 */
export function provarReproducao({ repo, base, wt, teste, comando, isolado = '', preparar = null, marca = null }) {
  const valido = comandoValido(comando, teste, isolado);
  if (!valido.ok) return { ok: false, saida: '', motivo: valido.motivo };
  const { cmd } = valido;
  const arquivo = cmd.arquivo;
  const origem = resolve(wt, arquivo);
  const rel = relative(resolve(wt), origem);
  if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel) || !existsSync(origem) || !lstatSync(origem).isFile()) return { ok: false, saida: '', motivo: `o arquivo de teste ${arquivo} não existe na pasta do dev` };
  const dir = join(mkdtempSync(join(tmpdir(), 'agy-repro-')), 'base');
  let res = null;
  let saida = '';
  try {
    gitDe(repo, ['worktree', 'add', '--detach', '--force', dir, base]);
    if (preparar) {
      const prep = preparar(dir);
      if (prep && prep.ok === false) return { ok: false, saida: '', motivo: `infra: ${prep.erro || 'preparo do worktree falhou'}` };
    }
    const destino = join(dir, arquivo);
    mkdirSync(dirname(destino), { recursive: true });
    copyFileSync(origem, destino);
    for (let i = 1; i <= RODADAS && !res; i++) {
      const r = rodar(dir, cmd.argv);
      saida = cauda(r.saida);
      const v = falhouNaBase(r, cmd);
      if (!v.ok) res = { ok: false, saida, motivo: i > 1 ? `${v.motivo} (na 2ª rodada: o teste não falha sempre)` : v.motivo };
    }
  } catch (e) {
    return { ok: false, saida: '', motivo: `infra: não montei a base ${base}: ${mascarar(e.message).slice(0, 300)}` };
  } finally {
    removerWorktree(repo, dir);
    try { rmSync(dirname(dir), { recursive: true, force: true }); } catch { /* pasta temporária */ }
  }
  res = { ...(res || { ok: true, saida }), arquivo, comando: cmd.texto };
  if (marca) marcarProva(marca, 'V-REPRODUZ', res, `${cmd.texto} · falhou 2x na base ${String(base).slice(0, 8)}`);
  return res;
}

/** C4. Depois do merge do build: o mesmo teste (mesmo comando) tem que passar 2 vezes na integração. → { ok, saida } */
export function provarCorrecao({ wt, teste, comando, isolado = '', marca = null }) {
  const valido = comandoValido(comando, teste, isolado);
  if (!valido.ok) return { ok: false, saida: '', motivo: valido.motivo };
  const { cmd } = valido;
  let res = null;
  for (let i = 1; i <= RODADAS && !res; i++) {
    const r = rodar(wt, cmd.argv);
    const v = passou(r, cmd);
    if (!v.ok) res = { ok: false, saida: cauda(r.saida), ...(v.motivo ? { motivo: i > 1 ? `${v.motivo} (na 2ª rodada: o teste não passa sempre)` : v.motivo } : i > 1 ? { motivo: 'o teste falhou na 2ª rodada: ele não passa sempre' } : {}) };
    else if (i === RODADAS) res = { ok: true, saida: cauda(r.saida) };
  }
  if (marca) marcarProva(marca, 'V-CORRIGIDO', res, `${cmd.texto} · exit 0 (2x) na integração`);
  return res;
}

/** Marca V-REPRODUZ / V-CORRIGIDO no plano, quando ele os tiver. Nunca derruba o estágio. */
export function marcarProva({ repo, slug, run = '' }, id, res, evidencia) {
  if (!res.ok || !repo || !slug) return;
  try { marcar(repo, slug, id, { status: '[x]', por: 'hub', evidencia, run }); } catch { /* sem plano ou sem o item: nada a marcar */ }
}

// docs/ vale só para texto e imagem (svg pode levar script); fora dele, só markdown comum.
const DOCS_TEXTO = /^docs\/.*\.(?:md|txt|png|jpe?g|gif|webp|pdf)$/i;
const MD = /\.md$/i;
// Markdown que o agente lê como instrução (persona, skill, regra do projeto) é código.
const MD_DE_AGENTE = /(?:^|\/)(?:CLAUDE|AGENTS|SKILL|GEMINI)\.md$|^(?:plugin\/(?:.*\/)?|\.claude\/(?:.*\/)?)?(?:agents|commands|hooks)\/|^plugin\/(?:.*\/)?(?:skills|rules)\/|(?:^|\/)\.(?:claude|agents|agy|agy-sdlc|opencode|cursor)\//i;
const IMAGEM = /\.(?:png|jpe?g|gif|webp)$/i;

/** C6. Arquivos que a branch mudou desde `base` e não são documento: docs/** (texto e imagem), *.md comum e imagem. */
export function soDocs(wt, base) {
  let saida;
  try { saida = gitDe(wt, ['-c', 'core.quotepath=false', 'diff', '--name-only', '--no-renames', `${base}...HEAD`]); } catch (e) { return [`(não consegui ler o diff: ${mascarar(e.message).slice(0, 120)})`]; }
  const documento = (f) => !MD_DE_AGENTE.test(f) && (DOCS_TEXTO.test(f) || MD.test(f) || IMAGEM.test(f));
  return saida.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).filter((f) => !documento(f));
}

// ---------------------------------------------------------------- refazer a reprodução
// O hub prova o teste de reprodução só pelo executor de testes e congela o arquivo. Um erro que só o verify do projeto pega
// (tipos, lint) deixava a demanda sem saída: o verify nunca passava e o dev não podia tocar no teste. A saída é a do teste de
// aceite (aceite.mjs, contestaAceite): o dev contesta, a demanda volta ao estágio reproduzir e ele reescreve o teste.
const CITA_REPRODUCAO = /reprodu[cç][aã]o/i;

/** O que o dev lê quando esbarra no teste congelado: o gap do verify e o do teste alterado levam este texto. */
export const DICA_REPRODUCAO = 'Se o erro está no próprio teste de reprodução (tipos, lint ou outra checagem que só o verify do projeto faz), não o edite: chame reportar_bloqueio com tipo "spec", citando "teste de reprodução" e o erro. A demanda volta ao estágio de reprodução e você reescreve o teste lá.';

/** Dev de demanda bug contestou o teste de reprodução (reportar_bloqueio tipo spec citando a reprodução)? */
export function contestaReproducao(p, resultadoDoDev) {
  if (!/^bug(-|$)/.test(p?.adw || '') || !p.reproducao?.teste || !p.estagios?.includes('reproduzir') || resultadoDoDev?.bloqueio_tipo !== 'spec') return false;
  return CITA_REPRODUCAO.test(String(resultadoDoDev.bloqueio || resultadoDoDev.resumo || ''));
}

/** Resultado do build que devolve a demanda ao estágio `reproduzir` (transicionar trata `voltar_reproducao`). */
export function devolverAReproducao(dev, resultadoDoDev, { inicio, run, detalhes }) {
  const motivo = String(resultadoDoDev.bloqueio || resultadoDoDev.resumo || '').slice(0, 1500);
  return { resultado: 'fail', voltar_reproducao: true, motivo: `${dev} contestou o teste de reprodução: ${motivo.slice(0, 120)}`, gaps: [{ dono: dev, descricao: `o ${dev} diz que o teste de reprodução está errado: ${motivo}`, origem: dev }], inicio, run, detalhes };
}
