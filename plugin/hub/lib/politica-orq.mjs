// Política do papel orquestrador (etapa 6, W7). As regras que antes viviam só nos hooks do plugin Claude Code
// (guard-orquestrador, guard-bash) ficam aqui, em funções puras: o hook as chama e a `decidir` (policy.mjs) as chama para o
// papel `orquestrador`, que chega pela ponte de hooks de Claude e Codex. Uma regra, um lugar: nada de regex copiada.
//   escritaDoOrquestrador  → motivo (texto) para negar a escrita de um arquivo, ou null
//   shellDoOrquestrador    → motivo para negar um comando de shell, ou null
// O texto do motivo é o mesmo que o hook sempre mostrou; o hook só o embrulha no JSON do harness.
import { lstatSync, readFileSync, readlinkSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { chavesDoDonoMudadas, comandoDoDono, conteudoDepois } from '../../hooks/dono.mjs';
import { EXT_SCRIPT, comandoDeScript, demandaAtiva, scriptSuspeito, vale } from '../../hooks/script-dono.mjs';
import { linhaDeOrigem, linhaDeStatus } from './aprovacao.mjs';
import { lerDeFora } from './gatilhos.mjs';
import { casaGlob, violaLimite } from './limite-papel.mjs';
import { alvosDeEscrita } from './shell-escrita.mjs';
import { ORQUESTRADOR } from './papeis.mjs';
import { casaLiteral } from './shell-literal.mjs';
import { raizWorktrees } from './worktrees.mjs';

const dentroDe = (f, d) => { const r = relative(d, f); return !r.startsWith('..') && !isAbsolute(r); };
/**
 * Caminho sem atalhos (symlink): resolve o trecho que existe e recoloca o que ainda não existe. Atalho quebrado (aponta
 * para um arquivo que ainda não existe) é seguido à mão: escrever nele cria o arquivo no destino. Devolve null quando
 * não dá para saber onde o caminho cai (atalhos demais, trecho que existe e não se lê).
 */
function semAtalho(p, saltos = 0) {
  const resto = [];
  for (let d = p; ; d = dirname(d)) {
    try { return join(realpathSync.native(d), ...resto); } catch { /* não existe, ou é atalho quebrado */ }
    let st = null;
    try { st = lstatSync(d); } catch { /* não existe mesmo: sobe um nível */ }
    if (st?.isSymbolicLink()) {
      if (saltos >= 16) return null;
      let alvo;
      try { alvo = readlinkSync(d); } catch { return null; }
      return semAtalho(join(resolve(dirname(d), alvo), ...resto), saltos + 1);
    }
    if (st) return null;
    if (dirname(d) === d) return p;
    resto.unshift(basename(d));
  }
}
// macOS e Windows não distinguem caixa no disco: `~/.AGY-SDLC` é a mesma pasta.
const SEM_CAIXA = process.platform === 'win32' || process.platform === 'darwin';
const mesmaCaixa = (p) => (SEM_CAIXA ? p.toLowerCase() : p);
/** O alvo cai na pasta do hub? Na dúvida (caminho que não se resolve), sim. */
function naPastaDoHub(abs) {
  const real = semAtalho(abs);
  if (real === null) return true;
  return pastasDoHub().some((d) => dentroDe(mesmaCaixa(real), mesmaCaixa(semAtalho(d) ?? d)));
}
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
 * Motivo para negar a escrita do orquestrador em `abs`, ou null.
 * @param {object} o { abs: caminho absoluto, raiz: projeto adotado, ferramenta: nome da ferramenta, entrada: tool_input
 *   ({ content, old_string, new_string, edits } quando o harness os manda), sempre: vale a regra de script mesmo sem demanda rodando
 *   nem marca (o papel orquestrador da ponte já é a sessão dele) }
 */
export function escritaDoOrquestrador({ abs, raiz, ferramenta = 'Write', entrada = {}, sempre = false, shell = false }) {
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
  if (naPastaDoHub(abs)) return MSG_PASTA_HUB;
  if (dentroDe(abs, wtRaiz)) return shell ? null : MSG_WT;
  if (rel.startsWith('..') || isAbsolute(rel)) return null;

  // Windows não distingue caixa (rel já veio em minúsculas); nos outros sistemas a caixa conta, como no hook de sempre.
  const semCaixa = process.platform === 'win32';
  const nunca = ORQUESTRADOR.nunca.find((g) => (!shell || g !== '.agy-sdlc/wt/**') && casaGlob(g, rel, semCaixa));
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
  if (demandaAtiva(raiz) && !ORQUESTRADOR.escreveComDemanda.some((g) => casaGlob(g, rel))) return `há demanda rodando e o orquestrador não escreve código do produto (${rel}). Delegue ao time agy.`;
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
  let wtDir = null;
  try { wtDir = JSON.parse(readFileSync(join(raiz, '.agy-sdlc', 'team.json'), 'utf8').replace(/^﻿/, '')).wt_dir || null; } catch { wtDir = null; }
  const abs = raizWorktrees(raiz);
  // O cwd do pedido, relativo à raiz: um `..` dentro do worktree vale a partir dele.
  const cwdRel = cwd ? relative(raiz, cwd) : '';
  const motivo = comandoDoDono(cmd, { pastasWt: [wtDir, abs, relative(raiz, abs)].filter((p) => typeof p === 'string' && p && !p.startsWith('..')), cwdRel: cwdRel.startsWith('..') ? '' : cwdRel });
  if (motivo) return motivo;
  // Publicar na rede (push) é do dono: o orquestrador deixa a branch pronta e pede a ele. Vale com ou sem sandbox (no Windows não há).
  if (casaLiteral(GIT_PUSH, cmd)) return '`git push` é do dono: o orquestrador deixa a branch pronta e pede a ele (Estúdio ou o terminal dele); não publica na rede. A entrega é `HUB entregar`.';
  if (casaLiteral(GH_PR, cmd)) return '`gh pr create` e `gh pr merge` são do dono: a entrega é `HUB entregar` (o hub faz o merge ou o push e a PR, com os gates).';
  // Escrita por shell (redirecionamento, tee, cp, mv, sed -i, Set-Content, node -e...): cada alvo passa pelo MESMO limite da ferramenta de arquivo
  // (limite da persona e regras do hub e do dono). Alvo que não dá para ler é negado: no Windows o Codex roda sem sandbox e a ponte é a trava.
  const { alvos, inseguro } = alvosDeEscrita(cmd, cwd || raiz);
  // Alvo ilegível: negado na política (sempre: a ponte é a trava, sem sandbox no Windows). O hook do Claude, que nunca leu o alvo (`rm -rf dist/*`), segue como era.
  if (inseguro && sempre) return `o comando escreve em arquivo e a política não consegue ler o alvo (${inseguro}): escreva pela ferramenta de arquivo ou por um comando com o caminho explícito.`;
  for (const alvo of alvos) {
    // Na política (sempre) vale o limite da persona inteiro, como na ferramenta de arquivo. No hook do Claude, que sempre deixou escrever fora do `escreve:` (`npm test > saida.txt`), só o `nunca:`.
    const v = violaLimite('orquestrador', alvo, cwd || raiz);
    if (v && (sempre || v.motivo === 'nunca')) return `escrita por shell em ${alvo}: fora do que o orquestrador pode alterar (limite do papel: nunca src/**, tests/**, ADR, arquitetura, VISION.md). Delegue ao time agy.`;
    const m = escritaDoOrquestrador({ abs: alvo, raiz, ferramenta: 'Bash', entrada: {}, sempre, shell: true });
    if (m) return m;
  }
  // Script em arquivo (node x.mjs, python x.py, pwsh x.ps1) que mexe na marca ou nas libs do hub.
  return sempre || vale(raiz) ? comandoDeScript(cmd, cwd || raiz) : null;
}
