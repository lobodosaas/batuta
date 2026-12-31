// Etapa 5, T7: aceite executável antes do build. O papel qualidade escreve os testes de aceite da story (a fase do plano) na
// pasta da suíte central (team.json → qualidade.pasta; comando próprio em qualidade.cmd); o hub prova que eles FALHAM na base
// (worktree limpo, só com os testes novos), o papel produto confere cada teste contra o critério, e no fim do build o hub exige
// que eles PASSEM. O dev nunca escreve na pasta (política: regra aceite-protegido); teste errado ele devolve por reportar_bloqueio.
// O estágio recebe de stages.mjs o que é de lá (estagiosDoAceite(d)): este arquivo não importa stages.mjs (sem ciclo).
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { commitar, foraDaBranch, git, head } from './git.mjs';
import { agora, gravarJson, lerJson } from './util.mjs';
import { arqPipeline, evento, MAX_VOLTAS_ACEITE } from './pipeline.mjs';
import { lerOrientacao } from './orientacao.mjs';
import { responderItens, temAceite } from './dono-do-gap.mjs';
import { promptTecnico } from './prompts.mjs';
import { provaDoAceite } from './stories.mjs';
import { cauda, caminhoDoTeste, envDoTeste, removerWorktree } from './reproducao.mjs';
import { placarDe } from './tdd-build.mjs';
import { comandoQueNaoRoda, resultadoDeConfig } from './falha-config.mjs';
import { conferirVermelhoPorTeste } from './aceite-tap.mjs';
import { classificarVermelho, trechoConfere } from './aceite-motivo.mjs';
import { sujosDoPreparo } from './worktrees.mjs';
import { modoLivre } from './politica-orq.mjs';
import { provarVermelhoFora } from './aceite-prova.mjs';

/** ADW que ganham o estágio `aceite` (quando o team.json tem `qualidade`). */
export const ADW_COM_ACEITE = ['feature', 'enxame'];
/** Rodadas seguidas que o estágio devolve ao papel qualidade antes de bloquear (a 3ª falha bloqueia). */
export const MAX_RODADAS_ACEITE = 3;
export { MAX_VOLTAS_ACEITE };
const RODADAS = 2; // a prova roda duas vezes: teste que falha ou passa por sorte não prova nada
const TIMEOUT_PADRAO_S = 600;

/** Pasta relativa ao projeto, sem `..`, sem `-` na frente, com `/` e sem barra no fim; null se inválida. */
function pastaValida(valor) {
  if (typeof valor !== 'string') return null;
  return caminhoDoTeste(valor.trim().replace(/\\/g, '/').replace(/\/+$/, ''));
}

/** `team.qualidade` válido: { pasta, cmd, timeout_s }; null quando não está configurado ou está incompleto (o aceite é pulado). */
export function qualidadeDoTeam(team) {
  const q = team?.qualidade;
  if (!q || typeof q !== 'object' || Array.isArray(q)) return null;
  const pasta = pastaValida(q.pasta);
  const cmd = typeof q.cmd === 'string' ? q.cmd.trim() : '';
  if (!pasta || !cmd) return null;
  return { pasta, cmd, timeout_s: Number.isFinite(q.timeout_s) && q.timeout_s > 0 ? q.timeout_s : TIMEOUT_PADRAO_S };
}

/** Itens do doctor: `qualidade` no team.json com campo faltando ou inválido (ausente não é aviso: o aceite só é pulado). */
export function avisosDeQualidade(team) {
  const q = team?.qualidade;
  // Ausente, ou o modelo do projeto novo (cmd em branco): o aceite só é pulado, sem aviso.
  if (q === undefined || q === null || qualidadeDoTeam(team) || (q && typeof q === 'object' && !String(q.cmd ?? '').trim())) return [];
  const motivo = typeof q !== 'object' || Array.isArray(q) ? 'deve ser um objeto { pasta, cmd }'
    : !pastaValida(q.pasta) ? 'qualidade.pasta deve ser uma pasta relativa ao projeto (ex.: tests/aceite), sem ..'
      : 'qualidade.cmd deve ser o comando que roda a suíte de aceite';
  return [{ nome: 'qualidade: aceite desligado', ok: false, obrigatorio: false, detalhe: `team.json: ${motivo}. Sem isso o estágio aceite é pulado.`, acao: 'edite .agy-sdlc/team.json → qualidade: { "pasta": "tests/aceite", "cmd": "node --test \\"tests/aceite/*.test.mjs\\"" }' }];
}

/**
 * Estágios antes do build que o init acrescenta: `arquitetura` (plano com ADR) e `aceite` (feature/enxame com qualidade). `porFase`: enxame
 * com plano, em que cada fase escreve o aceite dela; na mãe, o teste vermelho de uma fase reprovaria o verify da outra.
 */
export function estagiosAntesDoBuild(adw, comAdr, team, { porFase = false } = {}) {
  const comAceite = ADW_COM_ACEITE.includes(adw) && !!qualidadeDoTeam(team);
  return { antes: [...(comAdr ? ['arquitetura'] : []), ...(comAceite && !porFase ? ['aceite'] : [])], comAceite, pulado: ADW_COM_ACEITE.includes(adw) && !comAceite };
}

/**
 * W4f (LB10): o plano depende do aceite executável (feature/enxame com critério de prova "teste") e o team.json não tem
 * `qualidade.cmd`? Sem ele o estágio aceite é pulado, o dev é proibido de escrever na pasta de aceite e ninguém escreve o teste:
 * falta de configuração do orquestrador, que o init recusa e o `plano gerar` avisa antes do build. Devolve o motivo, ou null.
 */
export function faltaQualidadeParaAceite(plano, adw, team) {
  if (!ADW_COM_ACEITE.includes(adw) || qualidadeDoTeam(team)) return null;
  const ids = (plano?.fases || []).flatMap((f) => (f.itens || []).filter((i) => i.tipo === 'aceite' && provaDoAceite(i) === 'teste').map((i) => i.id || '?'));
  if (!ids.length) return null;
  const q = team?.qualidade;
  const falta = !q || typeof q !== 'object' ? 'sem o bloco `qualidade`' : !String(q.cmd ?? '').trim() ? '`qualidade.cmd` vazio' : '`qualidade.pasta` inválida';
  return `o plano tem ${ids.length} critério(s) de aceite com prova "teste" (${ids.slice(0, 6).join(', ')}) e o team.json não tem qualidade.cmd configurado (${falta}). Sem isso o aceite antes do build é pulado, o dev não pode escrever em tests/aceite e ninguém escreve o teste. Configure team.json → qualidade: { "pasta": "tests/aceite", "cmd": "<comando do executor de testes com {arquivos}>" } (ex.: "node --test {arquivos}", "npx jest {arquivos}", "python -m pytest -q {arquivos}") e rode init de novo`;
}

/** Comando da suíte para os arquivos da story: `{arquivos}` no `qualidade.cmd` vira a lista; sem ela, roda o comando como está. */
export function comandoDeAceite(q, arquivos) {
  return q.cmd.includes('{arquivos}') ? q.cmd.split('{arquivos}').join(arquivos.join(' ')) : q.cmd;
}

/** A story em curso: a fase do plano (`fase` null = plano inteiro). Critérios `{ id, texto }` provados por teste e as tarefas dela. */
export function storyDaFase(plano, fase) {
  const itens = (plano?.fases || []).filter((f) => fase == null || f.n === fase).flatMap((f) => f.itens || []);
  return {
    fase,
    // E5/T6: critério provado na tela (data-prova="tela") é do tester no e2e, não vira teste de aceite automatizado.
    // F28: critério de regressão (preservação) entra, marcado: o teste dele deve passar na base, e não falhar.
    criterios: itens.filter((i) => i.tipo === 'aceite' && provaDoAceite(i) !== 'tela').map((i) => ({ id: i.id, texto: i.texto, ...(provaDoAceite(i) === 'regressao' ? { regressao: true } : {}) })),
    tarefas: itens.filter((i) => i.tipo === 'tarefa').map(({ id, texto, dono }) => ({ id, texto, dono })),
  };
}

/** Arquivos e pastas que dizem que a base já tem código de produto (na raiz do repositório). */
const MARCAS_DE_PRODUTO = ['package.json', 'pyproject.toml', 'go.mod', 'src'];

/** A base (commit) não tem código de produto: nem package.json, pyproject.toml, go.mod nem src/? Projeto vazio: a 1ª story nasce aqui. */
export function baseSemCodigo(repo, base) {
  const lista = git(repo, ['ls-tree', '--name-only', base], { permitirFalha: true });
  if (lista === null) return false; // não deu para ler a base: não assume projeto vazio
  const nomes = new Set(lista.split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
  return !MARCAS_DE_PRODUTO.some((m) => nomes.has(m));
}

const AVISO_BASE_VAZIA = `ATENÇÃO, a base é um projeto sem código de produto (não há package.json, pyproject.toml, go.mod nem src/). Nesta story o teste só pode falhar porque o ponto de entrada do produto ainda não existe, e isso CONTA como vermelho: o hub aceita essa falha (não é "teste que falha por motivo errado"). Mesmo assim, escreva o teste assim:
- Carregue o produto por import dinâmico DENTRO do teste (por exemplo, \`const { criarApp } = await import('../../src/app.mjs')\` dentro do \`test(...)\`), nunca por import estático no topo do arquivo. Assim o arquivo carrega, o teste roda e a falha vem da asserção.
- Faça uma asserção que diga o que faltou (por exemplo, "o ponto de entrada src/app.mjs deve existir e exportar criarApp"), em vez de deixar só um erro de módulo não encontrado.
- O teste fala com o app real, sem stub: suba o app do produto e chame-o (HTTP, CLI ou a API pública), sem mock nem dublê do que o critério pede para provar.`;

const limpa = (t) =>String(t ?? '').replace(/\s+/g, ' ').replace(/</g, '‹').replace(/>/g, '›').trim();

/** F28: o arquivo é teste de regressão (critério de preservação)? O nome do arquivo contém "regressao" (ex.: `preservacao.regressao.test.mjs`). */
export const ehRegressao = (arquivo) => /regress(ao|ão)/i.test(basename(String(arquivo)));

/** Pedido ao papel qualidade: a story, a pasta, o comando e o que o hub vai provar. `gaps`: o que voltou da rodada anterior. */
export function tarefaDeQualidade({ slug, q, story, spec, wt = '', arquivosAntes = [], gaps = [], baseVazia = false }) {
  const crit = story.criterios.length ? story.criterios.map((c) => `- ${c.id}${c.regressao ? ' [regressão]' : ''} — ${limpa(c.texto)}`).join('\n') : '- (o plano não lista critérios com id: derive-os da SPEC, "Critérios de aceite")';
  const temRegressao = story.criterios.some((c) => c.regressao);
  return `Escreva os testes de aceite da story${story.fase !== null ? ` da fase ${story.fase}` : ''} da demanda "${slug}", ANTES de o dev construir. Não escreva código do produto.
Critérios da story (um ou mais testes por critério; cite o id do critério no nome do teste):
${crit}
SPEC: ${spec}
Onde escrever: só em ${wt ? `${String(wt).replace(/\\/g, '/')}/` : ''}${q.pasta}/ (suíte central do projeto, na sua pasta de trabalho; a mesma pasta fora dela é negada). O nome do arquivo de teste contém "test", "spec" ou "aceite". O comando da suíte é: ${q.cmd}${q.cmd.includes('{arquivos}') ? ' ({arquivos} vira a lista dos testes da story)' : ''}.
O hub vai rodar esse comando num worktree limpo do commit da base, só com os seus testes novos aplicados, e exigir que FALHE citando o arquivo de cada teste novo. Teste que já nasce verde reprova o estágio; reescreva até falhar pelo motivo certo (a funcionalidade não existe ainda).${temRegressao ? `
Critério marcado [regressão] é de preservação ("o que já existe continua igual"): ele já passa na base por definição. Escreva o teste dele num arquivo cujo nome contém "regressao" (ex.: ${q.pasta}/preservacao.regressao.test.mjs), separado dos testes que nascem vermelhos. O hub exige que esse arquivo PASSE na base (se falhar, o critério está errado e volta a você) e continue verde no fim do build. Os demais critérios seguem a regra acima.` : ''} Depois o papel produto lê cada teste contra o critério. O dev não pode alterar o que você escrever: quando o teste estiver errado, ele devolve a você.
Precisa de código novo para o teste existir (helper ou fixture do produto)? Peça ao dev: reportar_bloqueio com tipo "spec". Critério ambíguo: reportar_bloqueio com tipo "spec" e o id.${baseVazia ? `\n${AVISO_BASE_VAZIA}` : ''}${arquivosAntes.length ? `\nTestes já escritos para esta story (corrija-os, não recomece): ${arquivosAntes.join(', ')}` : ''}${gaps.length ? `\n## Correções pedidas (resolva TODAS)\n${gaps.map((g, i) => `${i + 1}. [${g.origem || 'hub'}] ${limpa(g.descricao)}${g.evidencia ? ` (evidência: ${limpa(g.evidencia)})` : ''}`).join('\n')}` : ''}
Liste em "arquivos" os testes que criou ou alterou e entregue "testes": { "comando", "placar", "vermelho": [ids dos testes novos que falham na base] }.`;
}

/** Pedido ao papel produto: lê cada teste de aceite contra o critério e aprova ou devolve. */
export function tarefaDeProduto({ slug, story, arquivos, spec, confirmar = null }) {
  const crit = story.criterios.length ? story.criterios.map((c) => `- ${c.id}${c.regressao ? ' [regressão: o teste deve passar na base]' : ''} — ${limpa(c.texto)}`).join('\n') : '- (o plano não lista critérios com id: use os da SPEC)';
  return `Confira os testes de aceite da story${story.fase !== null ? ` da fase ${story.fase}` : ''} da demanda "${slug}" contra o critério de cada um. Você não altera nada: só julga. SPEC: ${spec}
Critérios:
${crit}
Testes a ler (todos, por inteiro):
${arquivos.map((a) => `- ${a}${ehRegressao(a) ? ' (regressão: passa na base por definição)' : ''}`).join('\n')}
Para cada critério, responda: existe teste que o prova? O teste passaria com uma implementação errada ou parcial (asserção fraca, só confere que a função existe, mocka o que devia provar, sempre verdadeira)? O teste exige algo que o critério não pede?
Veredito "aprovado" só se TODO critério tem teste que o prova e nenhum teste passa sem provar. Senão "reprovado", com um gap por problema (descricao e evidencia: arquivo:linha ou id do critério).${confirmar ? `
## Vermelho a confirmar (${confirmar.motivo})
O hub rodou os testes novos na base sem a implementação e eles falharam, mas não consegue dizer se a falha é de ASSERÇÃO dentro do teste (ou de módulo do produto que a story cria) ou de import, sintaxe, pacote que falta, coleta ou zero testes executados. Leia a saída abaixo. Só confirme se a falha é de asserção do teste novo. Se for erro de import, sintaxe, coleta ou nada executado, reprove com gap citando o trecho.
Para aprovar, devolva "vermelho_confirmado": [{ "arquivo": "<teste>", "motivo": "por que a falha é de asserção", "trecho": "linha copiada da saída abaixo que mostra a asserção falhando" }] com um item por teste (${confirmar.arquivos.join(', ')}). O hub confere que o trecho está na saída; sem isso o aceite não fecha.
Saída:
${confirmar.trecho}` : ''}`;
}

// ---------------------------------------------------------------- execução dos testes
function rodarShell(cwd, cmd, timeoutS) {
  const r = spawnSync(cmd, { cwd, shell: true, encoding: 'utf8', timeout: timeoutS * 1000, windowsHide: true, maxBuffer: 64 * 1024 * 1024, env: envDoTeste() });
  const estourou = r.error?.code === 'ETIMEDOUT' || r.signal === 'SIGTERM';
  return { codigo: r.status, saida: `${r.stdout || ''}\n${r.stderr || ''}`, estourou, erro: r.error && !estourou ? r.error.message : null };
}

const cita = (saida, arquivo) => String(saida).replace(/\\/g, '/').toLowerCase().includes(basename(arquivo).toLowerCase());
/** Linha em que o executor diz o resultado de um arquivo: `PASS x`, `FAIL x` (Jest, Vitest), `FAILED x::teste`, `ERROR x` (pytest). */
const MARCA = /^\s*(?:(?:PASS|FAIL)\s.*|(?:FAILED|ERROR)\s+\S+)/;
/**
 * Quais dos `arquivos` a saída dá como falha. O Jest cita também os que passaram (`PASS x`, `Ran all test suites matching x`): se ele marca o
 * resultado de algum dos arquivos, valem só as marcas de falha. Executor que não marca: arquivo citado é arquivo que falhou.
 */
export function citadosComoFalha(saida, arquivos) {
  const marcas = String(saida).replace(/\x1b\[[0-9;]*m/g, '').split(/\r?\n/).map((l) => MARCA.exec(l)?.[0]).filter((m) => m && arquivos.some((a) => cita(m, a)));
  const onde = marcas.length ? marcas.filter((m) => !/^\s*PASS\s/.test(m)).join('\n') : saida;
  return arquivos.filter((a) => cita(onde, a));
}

/**
 * Vermelho provado. Worktree detached e limpo em `base` (o commit sem a implementação), só com os arquivos da story copiados de
 * `wt`; o hub roda o comando 2 vezes e exige falha que cite o arquivo de CADA teste novo. Teste que passa não é citado: reprova.
 * F28: `regressao` (arquivos de critério de preservação) vão junto, mas o contrário: têm que PASSAR na base (a saída não os cita
 * como falha e, com `{arquivos}`, rodam sozinhos e passam). `arquivos` traz todos os arquivos a copiar; `testes` só os vermelhos.
 * → { ok, saida, motivo?, comando }
 */
export function provarVermelho({ repo, base, wt, arquivos, testes = arquivos, regressao = [], q, preparar = null, baseVazia = false }) {
  const comando = comandoDeAceite(q, [...testes, ...regressao]);
  const raiz = mkdtempSync(join(tmpdir(), 'agy-aceite-'));
  const dir = join(raiz, 'base');
  let saida = '';
  let res = null;
  let porArquivo = null;
  let bruta = '';
  let saidasPorArquivo = null;
  let confirmar = null;
  try {
    git(repo, ['worktree', 'add', '--detach', '--force', dir, base]);
    if (preparar) {
      const prep = preparar(dir);
      if (prep && prep.ok === false) return { ok: false, saida: '', comando, motivo: `infra: ${prep.erro || 'preparo do worktree falhou'}` };
    }
    const textoNaBase = {}; // W1c: arquivo de aceite que já existia na base (a story o alterou): o texto de antes de ser sobrescrito
    for (const a of arquivos) {
      const origem = join(wt, a);
      if (!existsSync(origem)) return { ok: false, saida: '', comando, motivo: `o arquivo ${a} não existe na pasta de integração` };
      if (existsSync(join(dir, a))) { try { textoNaBase[a] = readFileSync(join(dir, a), 'utf8'); } catch { /* ilegível: tratado como novo */ } }
      mkdirSync(dirname(join(dir, a)), { recursive: true });
      copyFileSync(origem, join(dir, a));
    }
    for (let i = 1; i <= RODADAS && !res; i++) {
      const r = rodarShell(dir, comando, q.timeout_s);
      saida = cauda(r.saida);
      bruta = r.saida;
      const sufixo = i > 1 ? ' (na 2ª rodada: o teste não falha sempre)' : '';
      if (r.estourou) res = { ok: false, saida, comando, motivo: `a suíte de aceite estourou ${q.timeout_s}s na base` };
      else if (r.erro) res = { ok: false, saida, comando, motivo: `infra: ${r.erro}` };
      else if (r.codigo !== 0 && comandoQueNaoRoda(r.codigo, r.saida)) res = { ok: false, config: true, saida, comando, motivo: `${comandoQueNaoRoda(r.codigo, r.saida)} ("${comando}")` };
      else if (r.codigo === 0) res = { ok: false, saida, comando, motivo: `a suíte de aceite passou inteira na base${sufixo}: teste que já nasce verde não prova o critério` };
      else {
        const falhos = citadosComoFalha(r.saida, [...testes, ...regressao]);
        const verdes = testes.filter((a) => !falhos.includes(a));
        if (verdes.length) res = { ok: false, saida, comando, motivo: `a suíte falhou na base, mas a saída não cita ${verdes.join(', ')}${sufixo}: esse teste já nasce verde (ou nem roda)` };
        const quebrados = regressao.filter((a) => falhos.includes(a));
        if (!res && quebrados.length) res = { ok: false, saida, comando, motivo: `o teste de regressão ${quebrados.join(', ')} falhou na base${sufixo}: o critério de preservação está errado (o que já existe tem que passar)` };
      }
    }
    // F36: com node:test, cada teste novo (não o arquivo inteiro) precisa falhar na base; teste que já passa não se esconde atrás do que falha.
    if (!res) {
      const porTeste = conferirVermelhoPorTeste({ q, arquivos: testes, comandoDeAceite, rodar: (cmd) => rodarShell(dir, cmd, q.timeout_s), base: textoNaBase, textoDe: (a) => readFileSync(join(dir, a), 'utf8') });
      if (porTeste.modo === 'arquivo') porArquivo = porTeste.motivo;
      else if (porTeste.quebrados.length) {
        const lista = porTeste.quebrados.slice(0, 8).map((v) => `"${v.nome}" (${v.arquivo})`).join(', ');
        res = { ok: false, saida, comando, motivo: `na base, o teste que a story não mudou falhou: ${lista}. Teste inalterado de arquivo de aceite que já existia é regressão e tem que passar na base: o critério de preservação está errado (o que já existe tem que passar)` };
      } else if (porTeste.verdes.length) {
        const lista = porTeste.verdes.slice(0, 8).map((v) => `"${v.nome}" (${v.arquivo})`).join(', ');
        res = { ok: false, saida, comando, motivo: `na base, ${porTeste.verdes.length} de ${porTeste.total} teste(s) novo(s) já passa(m): ${lista}. Todo teste novo precisa falhar sem a implementação (teste que já nasce verde não prova o critério)` };
      } else saidasPorArquivo = porTeste.saidas;
    }
    // W2: vermelho só vale por asserção. Import, sintaxe, módulo não encontrado, coleta ou zero testes reprovam; executor desconhecido vira "a confirmar".
    if (!res) {
      const alvos = saidasPorArquivo ? testes.map((arquivo) => ({ arquivo, saida: saidasPorArquivo[arquivo] ?? '' })) : [{ arquivo: '', saida: bruta }];
      const julgados = alvos.map(({ arquivo, saida: s }) => ({ arquivo, ...classificarVermelho({ cmd: q.cmd, saida: s, baseVazia, dir, pasta: q.pasta, arquivo }) }));
      const ruins = julgados.filter((j) => j.veredito === 'invalido');
      if (ruins.length) {
        const lista = ruins.slice(0, 5).map((j) => `${j.arquivo ? `${j.arquivo}: ` : ''}${j.motivo}`).join('; ');
        res = { ok: false, saida: cauda(ruins[0].trecho || saida), comando, motivo: `o teste falha pelo motivo errado, não por asserção (${lista}). O vermelho do aceite só vale quando uma asserção do teste novo falha; erro de import, sintaxe, módulo não encontrado, coleta ou nenhum teste executado não prova o critério`, tipo_vermelho: ruins[0].tipo };
      } else {
        const conf = julgados.find((j) => j.veredito === 'confirmar');
        if (conf) confirmar = { executor: conf.executor, motivo: conf.motivo, trecho: conf.trecho, arquivos: testes };
      }
    }
    if (!res && regressao.length && q.cmd.includes('{arquivos}')) {
      const comandoRegr = comandoDeAceite(q, regressao);
      const r = rodarShell(dir, comandoRegr, q.timeout_s);
      const saidaRegr = cauda(r.saida);
      if (r.estourou) res = { ok: false, saida: saidaRegr, comando: comandoRegr, motivo: `o teste de regressão estourou ${q.timeout_s}s na base` };
      else if (r.erro) res = { ok: false, saida: saidaRegr, comando: comandoRegr, motivo: `infra: ${r.erro}` };
      else if (r.codigo !== 0) res = { ok: false, saida: saidaRegr, comando: comandoRegr, motivo: `o teste de regressão ${regressao.join(', ')} falhou na base: o critério de preservação está errado (o que já existe tem que passar)` };
    }
  } catch (e) {
    return { ok: false, saida: '', comando, motivo: `infra: não montei a base ${base}: ${String(e.message).slice(0, 300)}` };
  } finally {
    removerWorktree(repo, dir);
    try { rmSync(raiz, { recursive: true, force: true }); } catch { /* pasta temporária */ }
  }
  return { ...(res || { ok: true, saida, comando }), ...(porArquivo ? { por_arquivo: porArquivo } : {}), ...(confirmar && !res ? { confirmar } : {}) };
}

/** Verde exigido: o mesmo comando, na integração, tem que passar 2 vezes. → { ok, saida, motivo?, comando } */
export function provarVerde({ wt, arquivos, q }) {
  const comando = comandoDeAceite(q, arquivos);
  let saida = '';
  for (let i = 1; i <= RODADAS; i++) {
    const r = rodarShell(wt, comando, q.timeout_s);
    saida = cauda(r.saida);
    const sufixo = i > 1 ? ' (na 2ª rodada: o teste não passa sempre)' : '';
    if (r.estourou) return { ok: false, saida, comando, motivo: `a suíte de aceite estourou ${q.timeout_s}s${sufixo}` };
    if (r.erro) return { ok: false, saida, comando, motivo: `infra: ${r.erro}` };
    if (r.codigo !== 0 && comandoQueNaoRoda(r.codigo, r.saida)) return { ok: false, config: true, saida, comando, motivo: `${comandoQueNaoRoda(r.codigo, r.saida)} ("${comando}")` };
    if (r.codigo !== 0) return { ok: false, saida, comando, motivo: `a suíte de aceite falhou${sufixo}` };
    if (placarDe(r.saida).placar === '0/0') return { ok: false, saida, comando, motivo: `a suíte de aceite não executou nenhum teste${sufixo}` };
  }
  return { ok: true, saida, comando };
}

const shaDe = (wt, arq) => git(wt, ['hash-object', arq], { permitirFalha: true });

/**
 * Modo livre: o orquestrador também escreve teste. O contrato da story passa a ser o que está na integração (o que saiu da pasta deixa a
 * lista), e o verde continua exigido. Sem nenhum teste sobrando, ou com a mudança feita por um dev, nada muda e a barra abaixo devolve.
 */
function aceitarMudados(repo, p, wt, run) {
  const ac = p.aceite;
  const existe = (a) => existsSync(join(wt, a));
  const sumiram = ac.arquivos.filter((a) => !existe(a));
  const mudaram = ac.arquivos.filter((a) => existe(a) && ac.shas?.[a] && shaDe(wt, a) !== ac.shas[a]);
  const testes = (ac.testes || ac.arquivos).filter(existe);
  if (!testes.length || (!sumiram.length && !mudaram.length)) return;
  // Só vale o que está commitado desde a prova, com commit que explique cada arquivo, e nenhum de dev: o commit dele quem faz é o hub, com
  // esta mensagem (stages.mjs → construir), também na fase do enxame.
  const mexidos = [...sumiram, ...mudaram];
  if (!ac.commit || git(wt, ['status', '--porcelain', '--', ...mexidos], { permitirFalha: true }) !== '') return;
  const explicado = (a) => {
    const assuntos = git(wt, ['log', '--full-history', '-m', '--format=%s', `${ac.commit}..HEAD`, '--', a], { permitirFalha: true });
    return !!assuntos && !assuntos.split('\n').some((s) => /^feat\([\w-]+\): dev-\d+ tentativa /.test(s));
  };
  if (!mexidos.every(explicado)) return;
  const arquivos = ac.arquivos.filter(existe);
  Object.assign(ac, { arquivos, testes, shas: Object.fromEntries(arquivos.map((a) => [a, shaDe(wt, a)])) });
  evento(repo, { slug: p.slug, tipo: 'aceite_livre', sumiram, mudaram, run });
}

/**
 * Fim do build: o teste de aceite da story tem que estar intacto (mesmo conteúdo da prova do hub) e passar. Devolve o resultado
 * do estágio quando barra (gap ao dev), ou null.
 */
export function barraDoAceite(repo, p, team, c, run, inicio, detalhes) {
  const ac = p.aceite;
  if (!ac?.arquivos?.length) return null;
  const q = qualidadeDoTeam(team) || { pasta: ac.pasta, cmd: ac.comando, timeout_s: TIMEOUT_PADRAO_S };
  if (!q.cmd) return null;
  const gap = (descricao, extra = {}) => ({ resultado: 'fail', motivo: `aceite: ${descricao.slice(0, 400)}`, gaps: [{ dono: '*', descricao, origem: 'aceite', ...extra }], inicio, run, detalhes });
  const dica = 'Se o teste de aceite está ERRADO (não o seu código), não o edite: chame reportar_bloqueio com tipo "spec", citando "aceite" e o teste; a correção volta ao papel qualidade.';
  if (modoLivre(repo)) aceitarMudados(repo, p, c.integracao, run);
  for (const a of ac.arquivos) {
    if (!existsSync(join(c.integracao, a))) return gap(`o teste de aceite ${a} foi removido da branch: ele é o contrato da story e tem que passar. Restaure-o. ${dica}`);
    if (ac.shas?.[a] && shaDe(c.integracao, a) !== ac.shas[a]) return gap(`o teste de aceite ${a} foi alterado depois da prova do hub (o hub provou que a versão original falhava na base). Restaure-o e corrija o código, não o teste. ${dica}`);
  }
  const res = provarVerde({ wt: c.integracao, arquivos: ac.testes?.length ? ac.testes : ac.arquivos, q });
  evento(repo, { slug: p.slug, tipo: 'aceite_verde', ok: res.ok, arquivos: ac.arquivos.length, ...(res.motivo ? { motivo: res.motivo } : {}), run });
  if (res.ok) return null;
  if (/^infra:/.test(res.motivo || '')) return { resultado: 'erro', motivo: res.motivo, inicio, run, detalhes };
  // W4c: comando de aceite que nem roda é erro de configuração (team.json → qualidade.cmd), não do dev: volta ao orquestrador.
  if (res.config) return resultadoDeConfig({ motivo: `o comando de aceite do team.json não roda: ${res.motivo}`, gaps: [{ descricao: `team.json → qualidade.cmd ("${q.cmd}") não roda na integração: ${res.motivo}.\nSaída:\n${res.saida.slice(-1200)}\nCorrija o comando (ele roda na raiz da integração; {arquivos} vira a lista de testes da story) e rode retomar. Não é culpa do dev.` }], inicio, run, detalhes });
  return gap(`os testes de aceite da story ainda falham depois do build (o hub rodou "${res.comando}" na integração): ${res.motivo}.\nSaída:\n${res.saida.slice(-1500)}\n${dica}`);
}

/** Dev contestou o teste de aceite (reportar_bloqueio tipo spec citando aceite): a correção volta ao papel qualidade. */
export function contestaAceite(p, resultadoDoDev) {
  if (!p.aceite || !temAceite(p) || resultadoDoDev?.bloqueio_tipo !== 'spec') return false;
  return /aceite/i.test(String(resultadoDoDev.bloqueio || resultadoDoDev.resumo || ''));
}

/** Resultado do build que devolve a demanda ao estágio `aceite` (transicionar trata `voltar_aceite`). */
export function devolverAoAceite(dev, resultadoDoDev, { inicio, run, detalhes }) {
  const motivo = String(resultadoDoDev.bloqueio || resultadoDoDev.resumo || '').slice(0, 1500);
  return { resultado: 'fail', voltar_aceite: true, motivo: `${dev} contestou o teste de aceite: ${motivo.slice(0, 120)}`, gaps: [{ dono: 'qualidade', descricao: `o ${dev} diz que o teste de aceite está errado: ${motivo}`, origem: dev }], inicio, run, detalhes };
}

/** Rodadas seguidas do aceite sem fechar, contadas no histórico (um pass ou outro estágio zera). */
function aceitesSemFechar(p) {
  const falhas = [];
  for (let i = (p.historico || []).length - 1; i >= 0; i--) {
    const h = p.historico[i];
    if (h.estagio === 'aceite' && h.falha_config) continue; // erro de configuração não é rodada da qualidade
    if (h.estagio !== 'aceite' || h.resultado !== 'fail') break;
    falhas.unshift(h.motivo || 'sem motivo');
  }
  return falhas;
}

const rel = (f) => String(f).replace(/\\/g, '/').replace(/^\.\//, '');
const EH_TESTE = /test|spec|aceite|accept/i;

// ---------------------------------------------------------------- o estágio
/** `d`: { caminhos, agenteUnico, planoEFase }, de stages.mjs. → { aceite } */
export function estagiosDoAceite(d) {
  async function aceite(repo, p, team) {
    const inicio = agora();
    const q = qualidadeDoTeam(team);
    if (!q) {
      evento(repo, { slug: p.slug, tipo: 'aceite_pulado', motivo: 'sem qualidade.pasta e qualidade.cmd no team.json' });
      return { resultado: 'pass', motivo: 'aceite pulado: sem qualidade.pasta e qualidade.cmd no team.json', inicio };
    }
    const c = d.caminhos(repo, p.slug);
    const solto = foraDaBranch(c.integracao, p.branch);
    if (solto) return { resultado: 'erro', motivo: solto, inicio };
    const { plano, fase } = d.planoEFase(repo, p);
    const chave = fase === null ? 'unica' : String(fase);
    const anterior = p.aceite?.chave === chave ? p.aceite : null;
    const rascunho = p.aceite_pend?.chave === chave ? p.aceite_pend : null; // rodada anterior que não fechou: mesma base, mesmos arquivos
    const base = anterior?.base || rascunho?.base || head(c.integracao); // o commit sem os testes da story; as rodadas seguintes provam contra o mesmo
    const baseVazia = baseSemCodigo(repo, base); // F8: 1ª story de projeto vazio: falhar por ponto de entrada ausente é o vermelho
    const antes = aceitesSemFechar(p);
    const gaps = p.gaps_aceite || [];
    const story = storyDaFase(plano, fase);
    const orientacao = lerOrientacao(repo, p);
    const pastaAbs = join(c.integracao, q.pasta);
    mkdirSync(pastaAbs, { recursive: true });

    // Sem prova o gap volta ao papel qualidade; na 3ª rodada seguida o estágio bloqueia (o orquestrador ou o dono decide).
    const semProva = (motivo, gapsNovos, run) => {
      evento(repo, { slug: p.slug, tipo: 'aceite', ok: false, fase: chave, motivo: motivo.slice(0, 300) });
      if (antes.length >= MAX_RODADAS_ACEITE - 1) {
        p.bloqueio_tipo = 'agente';
        return { resultado: 'erro', motivo: `qualidade bloqueado: o aceite não fechou em ${MAX_RODADAS_ACEITE} rodadas: ${[...antes, motivo].map((m, i) => `${i + 1}) ${m}`).join('; ')}`, resultado_agente: { status: 'bloqueado', bloqueio_tipo: 'agente' }, inicio, run };
      }
      p.gaps_aceite = gapsNovos;
      return { resultado: 'fail', motivo, gaps: gapsNovos, inicio, run };
    };
    const doAgente = (a, papel) => (a.resultado === 'fail' ? semProva(`${papel}: ${a.motivo}`, [{ dono: 'qualidade', descricao: a.motivo, origem: papel }], a.run) : a);

    const aq = await d.agenteUnico(repo, p, team, 'qualidade', ({ c: cc, resultado }) => promptTecnico('qualidade', {
      wt: cc.integracao, resultado, orientacao,
      contexto: [cc.spec, 'VISION.md (seção Barra de qualidade)', q.pasta],
      tarefa: tarefaDeQualidade({ slug: p.slug, q, story, spec: cc.spec, wt: cc.integracao, arquivosAntes: anterior?.arquivos || rascunho?.arquivos || [], gaps, baseVazia }),
    }), { escrita: [pastaAbs] });
    if (!aq.r) return doAgente(aq, 'qualidade');

    const dentro = (f) => rel(f).startsWith(`${q.pasta}/`);
    const cm = commitar(c.integracao, `test(${p.slug}): aceite${fase !== null ? ` da fase ${fase}` : ''} (qualidade)`, { permitidos: dentro, ignorar: sujosDoPreparo(repo, c.integracao) });
    if (cm.alheios?.length) return { resultado: 'erro', motivo: `qualidade bloqueado: escreveu fora de ${q.pasta}/ (${cm.alheios.slice(0, 5).join(', ')}); só a pasta da suíte de aceite é do papel`, inicio, run: aq.run };
    const declarados = [...(anterior?.arquivos || []), ...(rascunho?.arquivos || []), ...(Array.isArray(aq.r.arquivos) ? aq.r.arquivos : []), ...cm.arquivos].map(rel).filter((f) => dentro(f) && existsSync(join(c.integracao, f)));
    const arquivos = [...new Set(declarados)];
    const ignorado = arquivos.find((f) => git(c.integracao, ['check-ignore', '-q', '--', f], { permitirFalha: true }) !== null);
    if (ignorado) return semProva('teste ignorado pelo git', [{ dono: 'qualidade', descricao: `${ignorado} é ignorado pelo git e não iria para a branch. Use um arquivo versionável.`, origem: 'hub' }], aq.run);
    const todosTestes = arquivos.filter((f) => EH_TESTE.test(basename(f)));
    const regressao = todosTestes.filter(ehRegressao); // F28: critério de preservação, passa na base
    const testes = todosTestes.filter((f) => !ehRegressao(f)); // só estes têm que nascer vermelhos
    if (!arquivos.length || !todosTestes.length) return semProva('a qualidade não entregou teste de aceite', [{ dono: 'qualidade', descricao: `Nenhum arquivo de teste em ${q.pasta}/ (o nome contém test, spec ou aceite). Escreva os testes dos critérios da story e liste-os em "arquivos".`, origem: 'hub' }], aq.run);
    // F13/F28: a story precisa de ao menos um teste que nasça vermelho; só regressão não prova nada novo.
    if (!testes.length) return semProva('só há teste de regressão: falta o teste que nasce vermelho', [{ dono: 'qualidade', descricao: `Todos os testes entregues (${regressao.join(', ')}) são de regressão (nome com "regressao"), que passam na base. A story precisa de ao menos um teste de critério novo que FALHE na base, em arquivo sem "regressao" no nome.`, origem: 'hub' }], aq.run);

    p.aceite_pend = { chave, base, arquivos };
    // O hub prova o vermelho: nada que o agente declara vale como prova.
    const prova = await provarVermelhoFora({ repo, base, wt: c.integracao, arquivos, testes, regressao, q, baseVazia, team });
    evento(repo, { slug: p.slug, tipo: 'aceite_vermelho', ok: prova.ok, fase: chave, arquivos: testes, ...(regressao.length ? { regressao } : {}), base, ...(baseVazia ? { base_vazia: true } : {}), ...(prova.motivo ? { motivo: prova.motivo } : {}) });
    if (prova.confirmar) evento(repo, { slug: p.slug, tipo: 'aceite_vermelho_a_confirmar', fase: chave, executor: prova.confirmar.executor, arquivos: testes, motivo: prova.confirmar.motivo });
    if (!prova.ok && prova.tipo_vermelho) evento(repo, { slug: p.slug, tipo: 'aceite_falso_vermelho', fase: chave, vermelho: prova.tipo_vermelho, arquivos: testes });
    if (prova.por_arquivo) evento(repo, { slug: p.slug, tipo: 'aceite_por_arquivo', fase: chave, motivo: prova.por_arquivo, arquivos: testes });
    if (!prova.ok) {
      if (/^infra:/.test(prova.motivo || '')) return { resultado: 'erro', motivo: prova.motivo, inicio, run: aq.run };
      // W4c: o comando de aceite não roda (não é teste que falha): erro de configuração do orquestrador, não rodada da qualidade.
      if (prova.config) return resultadoDeConfig({ motivo: `o comando de aceite do team.json não roda: ${prova.motivo}`, gaps: [{ descricao: `team.json → qualidade.cmd ("${q.cmd}") não roda: ${prova.motivo}.\nSaída:\n${prova.saida.slice(-1200)}\nCorrija o comando (ele roda na raiz do worktree; {arquivos} vira a lista de testes) e rode retomar.` }], inicio, run: aq.run });
      return semProva(prova.motivo, [{ dono: 'qualidade', descricao: `O hub rodou "${prova.comando}" no código SEM a implementação, só com os seus testes (${testes.join(', ')}): ${prova.motivo}. Reescreva até cada teste novo falhar pelo motivo certo (a saída tem que citar o arquivo dele).\nSaída do hub:\n${prova.saida.slice(-1500)}`, origem: 'hub' }], aq.run);
    }

    // O produto lê cada teste contra o critério: a defesa contra teste que passa sem provar.
    const ap = await d.agenteUnico(repo, p, team, 'produto', ({ c: cc, resultado }) => promptTecnico('produto', {
      wt: cc.integracao, resultado, orientacao, contexto: [cc.spec, ...todosTestes], tarefa: tarefaDeProduto({ slug: p.slug, story, arquivos: todosTestes, spec: cc.spec, confirmar: prova.confirmar || null }),
    }));
    if (!ap.r) return doAgente(ap, 'produto');
    const veredito = ap.r.veredito;
    evento(repo, { slug: p.slug, tipo: 'aceite_produto', veredito: veredito || null, fase: chave, gaps: Array.isArray(ap.r.gaps) ? ap.r.gaps.length : 0 });
    if (veredito !== 'aprovado') {
      const lista = (Array.isArray(ap.r.gaps) ? ap.r.gaps : []).filter((g) => g && typeof g === 'object').map((g) => ({ dono: 'qualidade', descricao: String(g.descricao || 'o produto devolveu o teste'), ...(g.evidencia ? { evidencia: String(g.evidencia) } : {}), origem: 'produto' }));
      return semProva('o produto devolveu os testes de aceite', lista.length ? lista : [{ dono: 'qualidade', descricao: 'o produto não aprovou os testes de aceite e não disse por quê: releia cada critério e reforce a asserção', origem: 'produto' }], ap.run);
    }

    // W2: executor desconhecido: o produto tem que confirmar o motivo do vermelho citando um trecho que está na saída guardada pelo hub.
    if (prova.confirmar) {
      const lista = Array.isArray(ap.r.vermelho_confirmado) ? ap.r.vermelho_confirmado.filter((x) => x && typeof x === 'object') : [];
      const guardado = `${prova.confirmar.trecho}\n${prova.saida}`;
      const faltam = testes.filter((t) => !lista.some((x) => rel(x.arquivo || '') === rel(t) && String(x.motivo || '').trim() && trechoConfere(x.trecho, guardado)));
      evento(repo, { slug: p.slug, tipo: 'aceite_vermelho_confirmado', ok: !faltam.length, fase: chave, executor: prova.confirmar.executor, ...(faltam.length ? { faltam } : {}) });
      if (faltam.length) return semProva('o produto não confirmou o motivo do vermelho', [{ dono: 'qualidade', descricao: `O comando de aceite usa um executor que o hub não lê (${prova.confirmar.executor}); o produto precisa confirmar, com o trecho da saída, que cada teste falha por asserção. Sem confirmação para: ${faltam.join(', ')}. Deixe a falha de asserção explícita e visível na saída (mensagem da asserção).`, origem: 'produto' }], ap.run);
    }

    // Teste corrigido com o código do dev já integrado: o piso continua antes desse código, enquanto nenhuma revisão o aprovou.
    const piso = anterior && !p.aprovados?.review ? anterior.piso || anterior.commit : head(c.integracao);
    // Prova feita: o commit com os testes é o piso do "jogar fora" (convergencia.alvoDoRefazer) e o build confere esses mesmos arquivos.
    p.aceite = { chave, fase, base, pasta: q.pasta, ...(prova.confirmar ? { vermelho_confirmado_por: 'produto' } : {}), arquivos, testes: todosTestes, ...(regressao.length ? { regressao } : {}), comando: q.cmd, shas: Object.fromEntries(arquivos.map((a) => [a, shaDe(c.integracao, a)])), commit: head(c.integracao), piso, run: aq.run };
    responderItens(p, 'qualidade', gaps, { arquivos: cm.arquivos, resumo: aq.r.resumo });
    // W1: os aceites de cada story ficam guardados; o verify do dev da story N roda os das stories 1..N-1 junto com o dela.
    p.aceites_fases = { ...(p.aceites_fases || {}), [chave]: { arquivos: todosTestes } };
    delete p.gaps_aceite; delete p.bloqueio_tipo; delete p.aceite_pend;
    try { const disco = lerJson(arqPipeline(repo, p.slug), null); if (disco) gravarJson(arqPipeline(repo, p.slug), { ...disco, aceite: p.aceite, aceites_fases: p.aceites_fases }); } catch { /* o transicionar grava no fim */ }
    evento(repo, { slug: p.slug, tipo: 'aceite', ok: true, fase: chave, arquivos: testes, base });
    return { resultado: 'pass', motivo: `aceite provado pelo hub: ${testes.join(', ')} falha(m) na base e o produto os conferiu`, inicio, run: ap.run };
  }
  return { aceite };
}
