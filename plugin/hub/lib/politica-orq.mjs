// Política do papel orquestrador (etapa 6, W7). As regras que antes viviam só nos hooks do plugin Claude Code
// (guard-orquestrador, guard-bash) ficam aqui, em funções puras: o hook as chama e a `decidir` (policy.mjs) as chama para o
// papel `orquestrador`, que chega pela ponte de hooks de Claude e Codex. Uma regra, um lugar: nada de regex copiada.
//   escritaDoOrquestrador  → motivo (texto) para negar a escrita de um arquivo, ou null
//   shellDoOrquestrador    → motivo para negar um comando de shell, ou null
// O texto do motivo é o mesmo que o hook sempre mostrou; o hook só o embrulha no JSON do harness.
import { existsSync, lstatSync, readFileSync, readlinkSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, parse, relative, sep } from 'node:path';
import { chavesDoDonoMudadas, comandoDoDono, conteudoDepois } from '../../hooks/dono.mjs';
import { emPartes } from '../../hooks/partes.mjs';
import { EXT_SCRIPT, comandoDeScript, demandaAtiva, scriptSuspeito, vale } from '../../hooks/script-dono.mjs';
import { linhaDeOrigem, linhaDeStatus } from './aprovacao.mjs';
import { orquestradorLivre } from './autonomia.mjs';
import { confiado } from './confiados.mjs';
import { lerDeFora } from './gatilhos.mjs';
import { arquivosDoCadastro } from './mcps.mjs';
import { casaGlob, violaLimite } from './limite-papel.mjs';
import { alvosDeEscrita } from './shell-escrita.mjs';
import { ORQUESTRADOR } from './papeis.mjs';
import { casaLiteral } from './shell-literal.mjs';
import { raizWorktrees } from './worktrees.mjs';

const dentroDe = (f, d) => { const r = relative(d, f); return !r.startsWith('..') && !isAbsolute(r); };
/**
 * Caminho sem atalhos (symlink), como o sistema o anda: um pedaço por vez, seguindo cada atalho antes de aplicar o
 * `..` seguinte (`atalho/..` sobe a partir do destino do atalho, não do lugar onde ele está). O trecho que ainda não
 * existe fica como veio; atalho quebrado é seguido do mesmo jeito, porque escrever nele cria o arquivo no destino.
 * Devolve null quando não dá para saber onde o caminho cai (atalhos demais, trecho que existe e não se lê).
 */
function semAtalho(p) {
  try { return realpathSync.native(p); } catch { /* não existe inteiro, ou passa por atalho quebrado: anda à mão */ }
  // No Windows a barra invertida também separa; nos outros sistemas ela é letra de nome de arquivo.
  const corte = process.platform === 'win32' ? /[\\/]+/ : /\/+/;
  const pedacos = (c) => c.split(corte).filter(Boolean);
  let atual = parse(p).root || sep;
  const fila = pedacos(p.slice(atual.length));
  for (let saltos = 0; fila.length;) {
    const c = fila.shift();
    if (c === '.') continue;
    if (c === '..') { atual = dirname(atual); continue; }
    const prox = join(atual, c);
    let st = null;
    try { st = lstatSync(prox); } catch (e) { if (e?.code !== 'ENOENT') return null; }
    if (!st?.isSymbolicLink()) { atual = prox; continue; }
    if (++saltos > 40) return null;
    let alvo;
    try { alvo = readlinkSync(prox); } catch { return null; }
    const raizDoAlvo = parse(alvo).root;
    if (raizDoAlvo) atual = raizDoAlvo;
    fila.unshift(...pedacos(alvo.slice(raizDoAlvo.length)));
  }
  // Sem atalhos no caminho; falta a grafia do disco (caixa, nome curto do Windows) no trecho que existe.
  const resto = [];
  for (let d = atual; ; d = dirname(d)) {
    try { return join(realpathSync.native(d), ...resto); } catch { /* ainda não existe: sobe um nível */ }
    if (dirname(d) === d) return atual;
    resto.unshift(basename(d));
  }
}
// macOS e Windows não distinguem caixa no disco: `~/.AGY-SDLC` é a mesma pasta.
const SEM_CAIXA = process.platform === 'win32' || process.platform === 'darwin';
const mesmaCaixa = (p) => (SEM_CAIXA ? p.toLowerCase() : p);
/**
 * Onde o alvo cai no disco. Com `..` depois de um atalho há duas leituras: a do texto (quem arruma o caminho antes de
 * abrir) e a do disco (quem entrega o caminho como veio). Valem as duas; null = não dá para saber.
 */
const reais = (abs, cru) => [...new Set([abs, cru].filter(Boolean))].map((p) => semAtalho(p));
/** O alvo cai na pasta do hub? Na dúvida (caminho que não se resolve), sim. */
function naPastaDoHub(abs, cru, shell = false) {
  const hub = pastasDoHub().map((d) => mesmaCaixa(semAtalho(d) ?? d));
  // Pelo shell o alvo pode ser a pasta de cima (`cp -r pasta ~`, `mv x ~/`, `tar -C`): quem escreve nela troca o que está dentro.
  return reais(abs, cru).some((real) => real === null || hub.some((d) => dentroDe(mesmaCaixa(real), d) || (shell && dentroDe(d, mesmaCaixa(real)))));
}
/** O alvo é um dos arquivos em que os motores guardam os servidores MCP? */
function noCadastroMcp(abs, cru, shell = false) {
  const arquivos = arquivosDoCadastro().map((a) => mesmaCaixa(semAtalho(a) ?? a));
  // Pelo shell também a pasta que guarda o arquivo, em qualquer nível (`cp -r opencode ~/.config/`, `mv x ~/.codex`).
  return reais(abs, cru).some((real) => real === null || arquivos.some((a) => (shell ? dentroDe(a, mesmaCaixa(real)) : a === mesmaCaixa(real))));
}
const MSG_CADASTRO_MCP = 'o cadastro de servidores MCP dos motores (~/.claude.json, config do OpenCode, do agy e do Codex) é do dono: o orquestrador não escreve ali. Veja com `HUB mcp --listar` e libere para os papéis com `HUB mcp --papeis`.';
/** Pasta do hub na casa do usuário (tokens, aprovações do dono, registro de projetos, portal): fora de qualquer repo. */
const pastasDoHub = () => [process.env.AGY_SDLC_HOME, join(homedir(), '.agy-sdlc')].filter(Boolean);
const MSG_PASTA_HUB = 'a pasta do hub na casa do usuário (~/.agy-sdlc) guarda o que é do dono (tokens, aprovações, registro de projetos): o orquestrador não escreve ali.';
const MSG_WT = 'código dos agy não se edita à mão: devolva ao dev com `reject --gaps` ou escreva specs/<slug>/orientacao.md.';
// Motivo de cada glob de `nunca` (a lista e a ordem vêm de papeis.mjs → ORQUESTRADOR.nunca).
const MOTIVO_NUNCA = {
  '.agy-sdlc/wt/**': MSG_WT,
  'specs/*/pipeline.json': 'pipeline.json, revisao.json e rubrica-revisao.md só mudam pelo hub (agy-hub.mjs): a checklist e o teto de rodadas de revisão não se editam à mão.',
  'specs/*/revisao.json': 'pipeline.json, revisao.json e rubrica-revisao.md só mudam pelo hub (agy-hub.mjs): a checklist e o teto de rodadas de revisão não se editam à mão.',
  'specs/*/rubrica-revisao.md': 'pipeline.json, revisao.json e rubrica-revisao.md só mudam pelo hub (agy-hub.mjs): a checklist e o teto de rodadas de revisão não se editam à mão.',
  '.agy-sdlc/ausente.json': 'ausente.json só muda pelo hub (`HUB ausente`, `HUB ausente --parar`) e pelo dono (/agy-sdlc:presente).',
  'VISION.md': 'VISION.md é do dono: ele edita pelo Estúdio (botão Visão). Leia com `HUB visao`; conflito do intent com a visão volta ao dono.',
  '.agy-sdlc/batedor/**': 'os arquivos do batedor (.agy-sdlc/batedor/) são do hub: use `HUB batedor --status`; recusar ou conferir é do dono, no Estúdio.',
  '.agy-sdlc/pausa.json': 'pausa.json e parada.json são do hub e do dono: leia com `HUB freios`; só o dono retoma (Estúdio → Freios).',
  '.agy-sdlc/parada.json': 'pausa.json e parada.json são do hub e do dono: leia com `HUB freios`; só o dono retoma (Estúdio → Freios).',
  '.agy-sdlc/team-origem.json': 'team-origem.json é o registro do painel do Estúdio e do hub (origem das mudanças de motor e modelo): só eles gravam. Mude motor, modelo e esforço no team.json; o hub avisa o dono.',
  '.agy-sdlc/intents-de-fora.json': 'intents-de-fora.json é o registro do hub dos intents que não vieram do dono: só o hub grava.',
  'docs/arquitetura/**': 'docs/arquitetura/** é a lei de arquitetura do projeto: só o arquiteto altera, com ADR, no estágio dele; peça a ele ou deixe a pendência ao dono.',
  'docs/adr/**': 'as ADRs são do arquiteto: o orquestrador não as escreve; registre a decisão em docs/decisions.md e peça a ADR ao arquiteto.',
  '.agy-sdlc/segredos/**': 'a pasta de segredos do hub (.agy-sdlc/segredos/) não se escreve pelo orquestrador.',
  '.agy-sdlc/intents-aprovados.json': 'intents-aprovados.json é o registro das aprovações do dono: só o Estúdio grava (Batedor → Aprovar).',
};

/** Texto que um script grava (conteúdo depois da ferramenta e as peças soltas da entrada). */
function textoDoScript(abs, ferramenta, e) {
  let atual = '';
  try { atual = readFileSync(abs, 'utf8'); } catch { atual = ''; }
  const pecas = [conteudoDepois(atual, ferramenta, e), e.content, e.new_string, ...(Array.isArray(e.edits) ? e.edits.map((x) => x?.new_string) : [])];
  return pecas.filter((x) => typeof x === 'string').join('\n');
}

/**
 * Plano de um pedido que ainda não começou: planejar o próximo com outro rodando não toca no que está em obra. O da demanda iniciada
 * (as caixas e evidências que o hub marca) segue fora do alcance da ferramenta de arquivo e do shell.
 */
const planoDoProximo = (raiz, rel) => { const slug = /^docs\/planos\/([\w-]+)\/[^/]+$/.exec(rel)?.[1]; return !!slug && !existsSync(join(raiz, 'specs', slug, 'pipeline.json')); };

const lerTeam = (raiz) => { try { return JSON.parse(readFileSync(join(raiz, '.agy-sdlc', 'team.json'), 'utf8').replace(/^\uFEFF/, '')); } catch { return null; } };
/** O dono ligou o modo livre neste projeto? O team.json pode ter vindo num clone: só vale em projeto confirmado nesta máquina. */
export const modoLivre = (raiz) => !!raiz && orquestradorLivre(lerTeam(raiz)) && confiado(raiz);
/** O que o orquestrador precisa saber com o botão ligado (hooks regras.mjs e continuar-ausente.mjs). */
export const TEXTO_LIVRE = 'MODO LIVRE LIGADO pelo dono: você também escreve no código, nos testes e nas pastas do time, e roda git e scripts nelas. Junção com conflito, teste velho ou arquivo que travou a demanda: resolva você mesmo e siga. Não peça ao dono para colar comando. Mexa na pasta de integração da demanda, com o estágio dela parado, e commite na branch dela; a revisão e a entrega pelo hub continuam. Seguem com o dono: push, segredos, freios, VISION.md e o estado do hub (pipeline, revisão).';
/** Do `nunca` do papel, o que o modo livre abre: é do time. O resto da lista é do hub e do dono. */
const ABRE_NO_LIVRE = new Set(['.agy-sdlc/wt/**', 'docs/arquitetura/**', 'docs/adr/**']);

/**
 * A pasta dos worktrees serve de passagem? `wt_dir` é do team.json, que o orquestrador edita: apontado para o projeto, para uma pasta acima
 * dele ou para onde o hub e o dono guardam o que é deles, ele abriria tudo. Aí as outras regras continuam valendo.
 */
const DO_HUB_E_DO_DONO = [...ORQUESTRADOR.nunca.filter((g) => !/^docs\/|\/wt\/\*\*$/.test(g)), '.agy-sdlc/team.json', '.agy-sdlc/mcp/**', 'intent/**', '.git/**'].map((g) => g.replace(/\/?\*.*$/, '').toLowerCase());
function wtSeparado(raiz, wtRaiz) {
  if (dentroDe(raiz, wtRaiz)) return false;
  const rel = relative(raiz, wtRaiz).replace(/\\/g, '/').toLowerCase();
  if (rel.startsWith('..') || isAbsolute(rel)) return true;
  return !DO_HUB_E_DO_DONO.some((p) => p === rel || p.startsWith(`${rel}/`) || rel.startsWith(`${p}/`));
}

/**
 * Motivo para negar a escrita do orquestrador em `abs`, ou null.
 * @param {object} o { abs: caminho absoluto, raiz: projeto adotado, ferramenta: nome da ferramenta, entrada: tool_input
 *   ({ content, old_string, new_string, edits } quando o harness os manda), sempre: vale a regra de script mesmo sem demanda rodando
 *   nem marca (o papel orquestrador da ponte já é a sessão dele) }
 */
export function escritaDoOrquestrador({ abs, cru = null, raiz, ferramenta = 'Write', entrada = {}, sempre = false, shell = false }) {
  const livre = modoLivre(raiz);
  // Com src/** aberto, um atalho criado ali levaria ao que é do dono: vale também a regra do lugar onde o caminho cai no disco.
  if (livre) {
    const base = semAtalho(raiz);
    for (const real of reais(abs, cru)) {
      if (real === null || base === null) return 'não deu para saber onde este caminho cai (atalho quebrado ou em laço): escreva pelo caminho direto.';
      const destino = dentroDe(real, base) ? join(raiz, relative(base, real)) : real;
      if (destino !== abs) { const m = escritaDoOrquestrador({ abs: destino, raiz, ferramenta, entrada, sempre, shell }); if (m) return m; }
    }
  }
  const wtRaiz = raizWorktrees(raiz);
  let rel = relative(raiz, abs).replace(/\\/g, '/');
  if (process.platform === 'win32') rel = rel.toLowerCase();

  // Script que mexe no que é do dono (marca AGY_SDLC_ORQ, hub, libs do hub): o orquestrador não o escreve, nem fora do repo
  // (um .mjs em /tmp que apaga a marca e importa as libs contornaria a checagem de texto). Vale na sessão dele ou com demanda rodando.
  if (EXT_SCRIPT.test(abs) && (sempre || vale(raiz))) {
    const termo = scriptSuspeito(textoDoScript(abs, ferramenta, entrada));
    if (termo) return `script que cita ${termo} não se escreve pelo orquestrador: ele não roda nem importa o que é do dono (marca, hub, libs do hub). Use o hub pela linha de comando (node …/agy-hub.mjs <cmd>).`;
  }

  // Worktrees do time (podem ficar fora do repo, em team.wt_dir): nunca se editam à mão.
  // Pelo shell o orquestrador roda os verify e testes DENTRO do worktree (`npm test > ../t.log`): ali só vale o resto. Edição de código à mão no worktree é pela ferramenta de arquivo.
  // Antes da regra dos worktrees: `wt_dir` é do team.json e não pode servir de passagem para a pasta do hub.
  if (naPastaDoHub(abs, cru, shell)) return MSG_PASTA_HUB;
  if (noCadastroMcp(abs, cru, shell)) return MSG_CADASTRO_MCP;
  if (dentroDe(abs, wtRaiz)) {
    if (!shell && !livre) return MSG_WT;
    if (wtSeparado(raiz, wtRaiz)) return null;
  }
  if (rel.startsWith('..') || isAbsolute(rel)) return null;

  // Windows não distingue caixa (rel já veio em minúsculas); nos outros sistemas a caixa conta, como no hook de sempre.
  const semCaixa = process.platform === 'win32';
  const nunca = ORQUESTRADOR.nunca.find((g) => (!shell || g !== '.agy-sdlc/wt/**') && !(livre && ABRE_NO_LIVRE.has(g)) && casaGlob(g, rel, semCaixa));
  if (nunca) return MOTIVO_NUNCA[nunca] || 'este caminho é do hub e do dono: o orquestrador não o escreve.';

  // F8: intent que não nasceu do dono (Origem:/Sugestão:) só o dono aprova, pelo Estúdio. A linha Status e a de origem
  // não mudam pela mão do orquestrador; o resto do intent (resultado, escopo) ele pode refinar.
  if (/^intent\/[^/]+\.md$/.test(rel)) {
    let atual = '';
    try { atual = readFileSync(abs, 'utf8'); } catch { atual = ''; }
    const depois = conteudoDepois(atual, ferramenta, entrada);
    const origemAntes = linhaDeOrigem(atual);
    // No registro do hub, o intent é de fora mesmo sem a linha de origem (apagada por outro caminho).
    const slugIntent = rel.slice('intent/'.length, -3);
    const registrado = Object.keys(lerDeFora(raiz)).some((s) => s.toLowerCase() === slugIntent);
    if (registrado && depois !== null && linhaDeStatus(atual) !== linhaDeStatus(depois)) return 'este intent veio de fora do dono (registro do hub): só ele aprova, no Estúdio (Batedor → Aprovar). A linha Status não muda à mão.';
    if (origemAntes || (depois && linhaDeOrigem(depois))) {
      const novoRascunho = !atual && depois && /^Status:\s*draft\b/i.test(linhaDeStatus(depois) || '');
      if (depois === null || (!novoRascunho && (linhaDeStatus(atual) !== linhaDeStatus(depois) || origemAntes !== linhaDeOrigem(depois)))) {
        return 'este intent veio de fora do dono (Origem/Sugestão): só ele aprova, no Estúdio (Batedor → Aprovar). A linha Status e a de origem não mudam à mão; o resto do intent você pode refinar.';
      }
    }
  }
  if (rel === '.agy-sdlc/team.json') {
    let atual = '';
    try { atual = readFileSync(abs, 'utf8'); } catch { atual = ''; }
    const mudou = chavesDoDonoMudadas(atual, conteudoDepois(atual, ferramenta, entrada));
    if (mudou.length) return `no team.json, ${mudou.join(', ')} é do dono (Estúdio → Freios, ou o terminal dele). O resto do arquivo pode mudar.`;
  }

  // Com demanda ativa o orquestrador não escreve código do produto: só specs/, intent/ e .agy-sdlc/ (menos wt/, já barrado acima).
  if (!livre && demandaAtiva(raiz) && !planoDoProximo(raiz, rel) && !ORQUESTRADOR.escreveComDemanda.some((g) => casaGlob(g, rel))) return `há demanda rodando e o orquestrador não escreve código do produto (${rel}). Delegue ao time agy.`;
  return null;
}

// Opções globais do git (-C dir, -c k=v, --git-dir...) podem vir antes do subcomando.
const GIT_PUSH = /\bgit(?:\.exe)?(?:\s+(?:-[Cc]\s+\S+|--(?:git-dir|work-tree|namespace|exec-path|config-env)(?:=\S+|\s+\S+)|--?[\w-]+(?:=\S+)?))*\s+push\b/i;
// `gh pr create` e `gh pr merge` (opções globais como -R antes do subcomando): PR e merge pela rede também são do dono.
const GH_PR = /\bgh(?:\.exe)?(?:\s+(?:-R\s+\S+|--repo(?:=|\s+)\S+|--[\w-]+(?:=\S+)?))*\s+pr\s+(?:create|merge)\b/i;

/**
 * Motivo para negar um comando de shell do orquestrador (operação do dono, token do Estúdio e do portal, a pasta .agy-sdlc,
 * marca AGY_SDLC_ORQ, script que importa as libs do hub), ou null.
 * @param {object} o { cmd, raiz, cwd (pasta do pedido), sempre: a regra de script vale sem marca nem demanda rodando }
 */
export function shellDoOrquestrador({ cmd, raiz, cwd, sempre = false }) {
  if (typeof cmd !== 'string' || !cmd) return null;
  // Os worktrees do time (.agy-sdlc/wt ou team.wt_dir, como escrito, relativo e absoluto) são da skill aprovar.
  const wtDir = lerTeam(raiz)?.wt_dir || null;
  const livre = modoLivre(raiz);
  const abs = raizWorktrees(raiz);
  const separado = wtSeparado(raiz, abs);
  // O cwd do pedido, relativo à raiz: um `..` dentro do worktree vale a partir dele.
  const cwdRel = cwd ? relative(raiz, cwd) : '';
  const motivo = comandoDoDono(cmd, { pastasWt: (separado ? [wtDir, abs, relative(raiz, abs)] : []).filter((p) => typeof p === 'string' && p && !p.startsWith('..')), cwdRel: cwdRel.startsWith('..') ? '' : cwdRel });
  if (motivo) return motivo;
  // Publicar na rede (push) é do dono: o orquestrador deixa a branch pronta e pede a ele. Vale com ou sem sandbox (no Windows não há).
  if (casaLiteral(GIT_PUSH, cmd)) return '`git push` é do dono: o orquestrador deixa a branch pronta e pede a ele (Estúdio ou o terminal dele); não publica na rede. Para guardar no GitHub o que está em andamento, `HUB guardar` (só branches copia/...). A entrega é `HUB entregar`.';
  if (casaLiteral(GH_PR, cmd)) return '`gh pr create` e `gh pr merge` são do dono: a entrega é `HUB entregar` (o hub faz o merge ou o push e a PR, com os gates).';
  // Escrita por shell (redirecionamento, tee, cp, mv, sed -i, Set-Content, node -e...): cada alvo passa pelo MESMO limite da ferramenta de arquivo
  // (limite da persona e regras do hub e do dono). Alvo que não dá para ler é negado: no Windows o Codex roda sem sandbox e a ponte é a trava.
  const alvos = []; const crus = []; let inseguro = null;
  for (const p of emPartes(cmd)) { const r = alvosDeEscrita(p, cwd || raiz, { comCrus: true }); alvos.push(...r.alvos); crus.push(...r.crus); inseguro ||= r.inseguro; }
  // Alvo ilegível: negado na política (sempre: a ponte é a trava, sem sandbox no Windows). O hook do Claude, que nunca leu o alvo (`rm -rf dist/*`), segue como era.
  if (inseguro && sempre) return `o comando escreve em arquivo e a política não consegue ler o alvo (${inseguro}): escreva pela ferramenta de arquivo ou por um comando com o caminho explícito.`;
  for (const [i, alvo] of alvos.entries()) {
    // Na política (sempre) vale o limite da persona inteiro, como na ferramenta de arquivo. No hook do Claude, que sempre deixou escrever fora do `escreve:` (`npm test > saida.txt`), só o `nunca:`.
    const v = livre ? null : violaLimite('orquestrador', alvo, cwd || raiz);
    if (v && (sempre || v.motivo === 'nunca')) return `escrita por shell em ${alvo}: fora do que o orquestrador pode alterar (limite do papel: nunca src/**, tests/**, ADR, arquitetura, VISION.md). Delegue ao time agy.`;
    const m = escritaDoOrquestrador({ abs: alvo, cru: crus[i], raiz, ferramenta: 'Bash', entrada: {}, sempre, shell: true });
    if (m) return m;
  }
  // Script em arquivo (node x.mjs, python x.py, pwsh x.ps1) que mexe na marca ou nas libs do hub.
  return sempre || vale(raiz) ? comandoDeScript(cmd, cwd || raiz) : null;
}
