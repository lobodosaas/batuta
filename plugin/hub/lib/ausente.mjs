// Modo ausente: o dono saiu da tela e autorizou o orquestrador a seguir sozinho.
// Arquivo: .agy-sdlc/ausente.json (só existe enquanto o modo está ligado).
//   { desde, merge, permitir_main, limite_voltas, voltas, assinatura, parado }
// Os hooks do Claude (Stop e PreToolUse) leem este arquivo; o hub grava.
import { existsSync, readdirSync, readFileSync, readlinkSync, unlinkSync } from 'node:fs';
import { uptime } from 'node:os';
import { join } from 'node:path';
import { gravarJson, lerJson, pipelineDoHub } from './util.mjs';
import { lerParada, lerPausa, protegidosDaBranch } from './freios.mjs';
import { adwDoIntent, lerTeam } from './pipeline.mjs';
import { conferirFundacao, esperaDoDono, lerFundacao } from './fundacao.mjs';
import { git } from './git.mjs';
import { aprovadoPeloDono, exigeDono, pedidoEncerrado } from './aprovacao.mjs';
import { ehEscura, modoAutonomia, soDoDono } from './autonomia.mjs';
import { jaNaBase } from './entregue-fora.mjs';
import { pendenciaNegacao } from './negacoes.mjs';
import { versionado } from './confiados.mjs';

export const arqAusente = (repo) => join(repo, '.agy-sdlc', 'ausente.json');
// Autonomia do plano (dono presente): SPEC aprovada autoriza conduzir o plano inteiro sem pedir licença.
// team.json → "autonomia": "plano" (padrão) | "manual". Estado do hook Stop em .agy-sdlc/autonomia.json.
export const arqAutonomia = (repo) => join(repo, '.agy-sdlc', 'autonomia.json');
export { modoAutonomia };
export const lerAutonomia = (repo) => lerJson(arqAutonomia(repo), null) || { voltas: 0, assinatura: '', parado: null };
export const gravarAutonomia = (repo, a) => gravarJson(arqAutonomia(repo), a);
/** A SPEC da demanda está aprovada? (com o dono presente, é a autorização do plano) */
export const specAprovada = (repo, slug) => aprovado(ler(join(repo, 'specs', slug, 'SPEC.md')));
export const lerAusente = (repo) => lerJson(arqAusente(repo), null);
export const gravarAusente = (repo, a) => gravarJson(arqAusente(repo), a);
/** O dono saiu e o modo está valendo: ligado nesta máquina (não veio versionado no repositório) e não parado. */
export const donoFora = (repo) => { const a = lerAusente(repo); return !!a && !a.parado && !versionado(repo, '.agy-sdlc/ausente.json'); };
/**
 * O que vale com o dono fora, para todo orquestrador. O Claude recebe no gancho de parada; OpenCode, Codex e agy, em cada mensagem automática
 * (`comOrdemAusente`): sem isso o OpenCode parou na primeira dúvida e esperou o dono.
 */
export const ORDEM_AUSENTE = 'O dono não está na tela e autorizou você a seguir sozinho. Não pare e não pergunte: decida pelo caminho seguro e registre a decisão em docs/decisions.md. Dúvida que o intent deixou em aberto também é sua: escolha o que for mais fácil de desfazer, grave em specs/<slug>/orientacao.md (o time lê) e siga. Só espera o dono o que é dele: perigo, segredo, cota, falta de acesso e pergunta da fundação.';
export function apagarAusente(repo) { try { unlinkSync(arqAusente(repo)); } catch { /* já não existia */ } }

/** Branches que o merge automático nunca toca, salvo liberação explícita (permitir_main no modo ausente, `autonomia.main` no team.json). */
export { PROTEGIDAS } from './autonomia.mjs';

/** Demandas do projeto com o estado de cada uma (lidas dos pipeline.json). */
export function demandas(repo) {
  const dir = join(repo, 'specs');
  if (!existsSync(dir)) return [];
  const lista = [];
  for (const slug of readdirSync(dir)) {
    const arq = join(dir, slug, 'pipeline.json');
    if (!existsSync(arq)) continue;
    try {
      const p = JSON.parse(readFileSync(arq, 'utf8'));
      if (!pipelineDoHub(p)) continue; // pipeline.json de outra ferramenta na mesma pasta
      if (p.fase_de) continue; // E4: fase do enxame é sub-demanda da mãe (enxame.mjs/fasesDe); o laço, as vagas e a caixa só veem a mãe
      lista.push({ slug, ...p });
    } catch { /* ignora pipeline corrompido */ }
  }
  return lista;
}

// Vale só a linha de cabeçalho: a primeira que começa com "Status:", separando por LF. Uma regex multilinha sobre o
// arquivo inteiro aceitaria um "Status: approved" escondido no corpo (o JavaScript também quebra linha em U+2028/U+2029).
const aprovado = (txt) => {
  const linha = String(txt || '').split('\n').find((l) => /^Status:/i.test(l));
  return !!linha && /^Status:\s*approved\b/i.test(linha) && !/[\u2028\u2029\u0085]/.test(linha);
};
const ler = (arq) => { try { return readFileSync(arq, 'utf8'); } catch { return ''; } };

/**
 * Intents que o dono aprovou e ainda não viraram pipeline. Cada um: { slug, spec }, com
 * spec = 'falta' (sem SPEC.md), 'draft' (SPEC por aprovar) ou 'approved' (pronta para iniciar).
 */
export function semPipeline(repo) {
  const dir = join(repo, 'intent');
  if (!existsSync(dir)) return [];
  const lista = [];
  for (const nome of readdirSync(dir)) {
    if (!nome.endsWith('.md') || /^template/i.test(nome)) continue;
    const slug = nome.slice(0, -3);
    if (existsSync(join(repo, 'specs', slug, 'pipeline.json'))) continue;
    if (!aprovado(ler(join(dir, nome)))) continue;
    // Intent de fora do dono aprovado sem passar pelo Estúdio espera o dono (Aprovar), não o orquestrador.
    if (exigeDono(repo, slug) && !aprovadoPeloDono(repo, slug)) continue;
    const arqSpec = join(repo, 'specs', slug, 'SPEC.md');
    lista.push({ slug, spec: !existsSync(arqSpec) ? 'falta' : aprovado(ler(arqSpec)) ? 'approved' : 'draft' });
  }
  return lista;
}

/** Minutos até a repetição marcada pelo hub, com 2 de folga para o estágio andar (5 se não há hora). */
function minutosAte(quando) {
  const ms = Date.parse(quando) - Date.now();
  return Number.isFinite(ms) ? Math.max(1, Math.ceil(ms / 60000)) + 2 : 5;
}

/** Um estágio está rodando agora? (trava com processo vivo) */
export function estagioRodando(repo, slug) {
  const t = lerTrava(join(repo, 'specs', slug, '.lock'));
  return !!t && t.vivo;
}

/**
 * Trava de estágio. Grava {pid, inicio}. Vale como viva só se o processo existe E a trava é
 * mais nova que o boot da máquina (depois de desligar, o Windows pode reusar o mesmo pid).
 */
/** Quanto a batida da trava pode atrasar. Folga larga: o verify síncrono segura o event loop do dono por minutos. */
export const TOLERANCIA_BATIDA_MS = 15 * 60000;
/**
 * O espaço de processos (pid namespace do Linux) em que este processo vive; null nos outros sistemas. A sandbox do Codex abre um novo: lá dentro o
 * pid de um estágio vivo não existe. Quem grava a trava grava o seu (`ns`).
 */
export function espacoDePids() { try { return readlinkSync('/proc/self/ns/pid'); } catch { return null; } }
export function lerTrava(arq) {
  if (!existsSync(arq)) return null;
  let t;
  try { const txt = readFileSync(arq, 'utf8').trim(); t = txt.startsWith('{') ? JSON.parse(txt) : { pid: Number(txt), inicio: 0 }; } catch { return { vivo: false }; }
  // Trava de outro espaço: o pid não diz nada aqui (não existe, ou é outro processo). Vale a batida.
  const ns = t.ns ? espacoDePids() : null;
  const outroEspaco = !!ns && t.ns !== ns;
  let existe = outroEspaco && t.batida !== undefined;
  if (!outroEspaco) try { process.kill(t.pid, 0); existe = true; } catch { existe = false; }
  const boot = Date.now() - Math.round(uptime() * 1000);
  const depoisDoBoot = Number(t.inicio || 0) >= boot - 60000; // trava antiga (ou sem data) = de antes do boot
  // Trava com batida (o dono a renova a cada 30 s): pid vivo que não bate há mais que a tolerância é outro processo
  // que herdou o pid (reuso no Windows) ou um estágio que travou de vez. Trava sem batida (antiga) segue a regra acima.
  const comBatida = t.batida !== undefined || t.laco === true;
  const batendo = !comBatida || Date.now() - Number(t.batida || t.inicio || 0) < TOLERANCIA_BATIDA_MS;
  return { ...t, outroEspaco, vivo: existe && depoisDoBoot && batendo };
}

/**
 * O que ainda falta o orquestrador fazer sem perguntar. Lista vazia = pode parar.
 * Cada item: { slug, situacao, instrucao }.
 * - Modo ausente (`ausente` = conteúdo do ausente.json): também planeja intents aprovados e entrega se `merge`.
 * - Autonomia do plano (`{ plano: true }`, dono presente): só o que a SPEC aprovada já autoriza —
 *   estágios, aprovação, retomada, entrega na base (nunca main/master) e iniciar a próxima SPEC aprovada.
 * - `comDono`: soma os itens que são do dono (`doDono: true`, ex.: teto de rodadas de revisão), com a instrução de
 *   parar. Eles não contam como pendência: sem `comDono` ficam de fora (o hook deixa o orquestrador parar).
 */
export function pendencias(repo, ausente, { plano = false, comDono = false } = {}) {
  const itens = [];
  const pararCmd = plano ? 'HUB autonomia --parar --motivo "<por quê>" e mande ao dono uma mensagem só' : 'HUB ausente --parar --motivo "<por quê>" [--retomar-em <hora do reset da cota, ex.: +80m ou 17:15>] (o Estúdio te acorda na hora, quando o projeto andar ou, com pendência, a cada 30 min)';
  // Freios: pausa e parada geral são do dono. Com elas nada novo é pedido (o que roda termina); área protegida e
  // pausa de entregas tiram a entrega automática da lista.
  const pausa = lerPausa(repo);
  const parada = lerParada(repo);
  const semEstagio = !!pausa?.tudo || (!!parada && parada.modo !== 'dreno');
  let team = null;
  // Aqui é só a lista de pendências: sem como conferir (git falhou), quem decide é o gate do `entregar`, que barra
  // (falha fechada) e devolve o motivo ao orquestrador.
  const tocaProtegido = (d) => { try { team ||= lerTeam(repo); return !!protegidosDaBranch(repo, d.base, d.branch || `feat/${d.slug}`, team)?.length; } catch { return false; } };
  // O gate já barrou por área protegida/git (espera_dono) e a branch não mudou: é do dono, não insiste.
  const esperaDono = (d) => { if (!d.espera_dono) return false; try { return (git(repo, ['rev-parse', '--verify', '-q', `refs/heads/${d.branch || `feat/${d.slug}`}^{commit}`], { permitirFalha: true }) || null) === (d.espera_dono.ponta ?? null); } catch { return true; } };
  // Código que já entrou na base por fora (PR do projeto, merge à mão): não há o que entregar; o hub grava `ja_na_base`.
  const naBase = (d) => { try { team ||= lerTeam(repo); return !!jaNaBase(repo, d, team); } catch { return false; } };
  const baseDoDono = (b) => { try { team ||= lerTeam(repo); return soDoDono(team, b); } catch { return soDoDono(null, b); } };
  const podeEntregar = (d) => !d.entrega && !pausa && !parada && !esperaDono(d) && (plano ? !baseDoDono(d.base) : !!ausente?.merge) && !tocaProtegido(d) && !naBase(d);
  const escura = plano && (() => { try { return ehEscura(lerTeam(repo)); } catch { return false; } })();
  // W4: a fundação espera o dono (pergunta fechada, aprovação). Não é do orquestrador: nem ele nem um papel decide a
  // divergência, e o laço não o cobra (senão gira em falso). Só aparece com `comDono`, como "esperando o dono".
  const fundacaoDono = esperaDoDono(repo);
  if (comDono && fundacaoDono) itens.push({ slug: 'fundacao', doDono: true, situacao: fundacaoDono.situacao, instrucao: 'é do dono (aviso na caixa dele): não responda, não aprove e não decida a divergência por ele; deixe a pendência e siga o resto do trabalho autorizado' });
  // Intent de feature/enxame com a SPEC aprovada, mas o init barrado pela fundação (team.json: exigir): espera o dono também.
  const barradoPelaFundacao = (slug) => { try { team ||= lerTeam(repo); return !conferirFundacao(repo, team, adwDoIntent(ler(join(repo, 'intent', `${slug}.md`)))).ok; } catch { return false; } };
  let ativa = false; // alguma demanda em andamento: não inicia outra (uma por vez; planejar pode)
  for (const d of demandas(repo)) {
    const rodando = estagioRodando(repo, d.slug);
    if (rodando || ['rodando', 'aguardando_aprovacao', 'aguardando_infra', 'bloqueado', 'esgotado'].includes(d.estado) || (d.estado === 'concluido' && podeEntregar(d))) ativa = true;
    if (rodando) continue; // um estágio em segundo plano vai acordar o orquestrador ao terminar
    if (semEstagio && ['rodando', 'bloqueado', 'esgotado'].includes(d.estado)) continue; // o hub recusaria: espera o dono
    if (d.estado === 'rodando') itens.push({ slug: d.slug, situacao: `rodando · ${d.estagio} · tentativa ${d.tentativa_build}`, instrucao: `rode o próximo estágio: HUB stage ${d.slug} (em segundo plano) e acompanhe` });
    else if (d.estado === 'aguardando_aprovacao') itens.push({ slug: d.slug, situacao: 'aguardando a sua aprovação', instrucao: `aplique a skill aprovar e rode HUB approve ${d.slug} --rubrica ... ou HUB reject ${d.slug} --gaps ...` });
    // `espera`: não há o que fazer agora. O gancho de parada pede o despertador uma vez e deixa o turno acabar.
    else if (d.estado === 'aguardando_infra') itens.push({ slug: d.slug, espera: true, situacao: `aguardando ambiente até ${d.infra?.proxima || 'nova tentativa'}`, instrucao: `o hub repete sozinho às ${d.infra?.proxima || 'na próxima verificação'}; não aja no estágio. Agende HUB despertar --em +${minutosAte(d.infra?.proxima)}m --nota "conferir ${d.slug} depois da repetição do hub" e encerre o turno` });
    else if (d.estado === 'bloqueado' && d.revisao_teto) { if (comDono) itens.push({ slug: d.slug, doDono: true, situacao: (d.revisao_teto.config ? `teto de falhas de configuração: ${d.motivo || ''}` : `teto de rodadas de revisão: ${d.motivo || ''}`).trim(), instrucao: d.revisao_teto.config ? `é do dono (aviso na caixa dele): não rode retomar; diga a ele numa mensagem só o que está errado na configuração (gaps_config no pipeline.json) e rode ${pararCmd}` : `é do dono (checklist aberta na caixa dele): não rode retomar; mande a ele a checklist numa mensagem só e rode ${pararCmd}` }); }
    else if (['bloqueado', 'esgotado'].includes(d.estado) && pendenciaNegacao(repo, d.slug)) { if (comDono) { const n = pendenciaNegacao(repo, d.slug); itens.push({ slug: d.slug, doDono: true, situacao: `${n.papel} negado 3 vezes pela política (${n.regra}: ${n.alvo})`, instrucao: `é do dono: o limite de escrita do papel (team.json → limites.gerados, protegidos) só ele muda; não amplie nem contorne. Mande a ele uma mensagem só com o papel, a regra e o caminho e rode ${pararCmd}` }); } }
    else if (d.estado === 'bloqueado') itens.push({ slug: d.slug, situacao: `bloqueada: ${d.motivo || 'sem motivo'}`, instrucao: `analise o motivo; se der para resolver (tarefa ambígua, infra passageira), ajuste e rode HUB retomar ${d.slug}; se não der, rode ${pararCmd}` });
    else if (d.estado === 'esgotado') itens.push({ slug: d.slug, situacao: `esgotada: ${d.motivo || 'tentativas acabaram'}`, instrucao: `diagnostique pela saída do verify e pelos runs/ (falha de ambiente ou teste instável não é culpa do dev). Se há caminho dentro do intent, corrija o que for preciso (SPEC, tarefa, orientacao.md, ambiente) e rode HUB retomar ${d.slug} --mais-tentativas 2 --motivo "<o que mudou>"; se não há, rode ${pararCmd}` });
    else if (d.estado === 'concluido' && podeEntregar(d)) itens.push({ slug: d.slug, situacao: 'concluída, falta entregar', instrucao: `rode HUB entregar ${d.slug} (o hub confere os gates e faz o merge na base)` });
  }
  // Intents aprovados pelo dono: com ele ausente, o gate do plano é do orquestrador.
  for (const i of semPipeline(repo)) {
    if (plano && !escura && i.spec !== 'approved') continue; // com o dono presente, o gate do plano é dele (na fábrica escura é do orquestrador)
    // O plano passa pelo produto e pelo arquiteto: a SPEC sai do plano.html, nunca escrita à mão.
    const aprove = `aprove você mesmo (data-status="approved" nas fases, plano gerar de novo) e registre em docs/decisions.md`;
    if (i.spec === 'falta') itens.push({ slug: i.slug, situacao: 'intent aprovado, sem SPEC', instrucao: `siga o procedimento plan para ${i.slug}: o produto escreve as stories, você monta o plano e gera a SPEC, o arquiteto confere; revise contra o intent, ${aprove}` });
    else if (i.spec === 'draft') itens.push({ slug: i.slug, situacao: 'SPEC em rascunho', instrucao: `retome o procedimento plan de ${i.slug}: revise docs/planos/${i.slug}/plano.html contra o intent, corrija o que faltar, confira com o arquiteto e ${aprove}` });
    else if (barradoPelaFundacao(i.slug)) { if (comDono) itens.push({ slug: i.slug, doDono: true, situacao: 'SPEC aprovada, init barrado: fundação não aprovada', instrucao: 'espera a aprovação da fundação pelo dono (team.json: fundacao "exigir"): não rode init nem aprove a fundação; siga o resto' }); }
    else if (!ativa && !pausa?.tudo && !parada) itens.push({ slug: i.slug, situacao: 'SPEC aprovada, falta iniciar', instrucao: `se o intent depende de demanda ainda não entregue, comece por ela; senão rode HUB init ${i.slug} e conduza como em /agy-sdlc:run ${i.slug}` });
  }
  // Fábrica escura: intent em rascunho de autor confiável (sem Origem/Sugestão) também é do orquestrador aprovar.
  if (escura) {
    for (const slug of rascunhosDoDono(repo)) itens.push({ slug, situacao: 'intent em rascunho', instrucao: `leia intent/${slug}.md; se o problema, o resultado e o critério de pronto estão claros e cabem na VISION.md, grave "Status: approved (fábrica escura, orquestrador)" e siga para a SPEC; se faltar algo, complete o intent com o que o repositório responde e só pergunte ao dono o que ele só sabe` });
  }
  return itens;
}

/** Intents em rascunho (Status diferente de approved e de encerrado) que não vieram de fora do dono e ainda não viraram pipeline. */
export function rascunhosDoDono(repo) {
  const dir = join(repo, 'intent');
  if (!existsSync(dir)) return [];
  const lista = [];
  for (const nome of readdirSync(dir)) {
    if (!nome.endsWith('.md') || /^template/i.test(nome)) continue;
    const slug = nome.slice(0, -3);
    if (existsSync(join(repo, 'specs', slug, 'pipeline.json'))) continue;
    const txt = ler(join(dir, nome));
    if (aprovado(txt) || pedidoEncerrado(txt) || exigeDono(repo, slug)) continue;
    lista.push(slug);
  }
  return lista;
}

/** Assinatura do progresso: se não muda entre duas paradas, o orquestrador está girando em falso. */
export const assinatura = (repo) => [
  ...demandas(repo).map((d) => `${d.slug}:${d.estado}:${d.estagio}:${d.tentativa_build}:${d.entrega ? 1 : 0}`),
  ...semPipeline(repo).map((i) => `${i.slug}:spec-${i.spec}`),
  ...fundacaoNaAssinatura(repo), // o dono responder ou aprovar é progresso: acorda o ausente parado
].sort().join('|');
function fundacaoNaAssinatura(repo) {
  const f = lerFundacao(repo);
  return f ? [`fundacao:${f.estado}:${f.estagio}:${(f.perguntas || []).filter((q) => q.resposta).length}`] : [];
}

// Modo ausente parado: quem acorda o orquestrador é o Estúdio (sempre no ar), não ele mesmo.
// Acorda quando (1) chegou a hora marcada no --parar (--retomar-em, ex.: reset da cota), (2) o progresso mudou
// (alguém aprovou um intent, uma demanda andou) ou (3) há pendência e passou REPETIR_MIN desde a parada, no máximo
// ACORDADAS_MAX vezes seguidas sem progresso (cota que voltou, infra passageira). Sem pendência, nunca acorda.
export const REPETIR_MIN = 30;
export const ACORDADAS_MAX = 6;

/** "+90m", "+2h", "17:15" (próxima ocorrência, hora local) ou data ISO → ISO; inválido → null. */
export function horaDeRetomar(valor, agora = new Date()) {
  const v = String(valor || '').trim();
  let m = v.match(/^\+(\d+)\s*(m|min|h)$/i);
  if (m) return new Date(agora.getTime() + Number(m[1]) * (/^h$/i.test(m[2]) ? 3600000 : 60000)).toISOString();
  m = v.match(/^(\d{1,2}):(\d{2})$/);
  if (m && +m[1] < 24 && +m[2] < 60) {
    const d = new Date(agora); d.setHours(+m[1], +m[2], 0, 0);
    if (d <= agora) d.setDate(d.getDate() + 1);
    return d.toISOString();
  }
  const t = Date.parse(v);
  return /\d{4}-\d{2}-\d{2}/.test(v) && Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/** O ausente parado deve voltar agora? Devolve { motivo, progresso } ou null. */
export function deveAcordar(repo, a, agora = Date.now()) {
  const p = a?.parado;
  if (!p) return null;
  if (!pendencias(repo, a).length) return null;
  if (p.assinatura && assinatura(repo) !== p.assinatura) return { motivo: 'o projeto andou desde a parada', progresso: true };
  if (p.retomar_em && Date.parse(p.retomar_em) <= agora) return { motivo: `chegou a hora marcada (${p.motivo})`, progresso: false };
  if (!p.retomar_em && (a.acordadas || 0) < ACORDADAS_MAX && agora - Date.parse(p.quando) >= REPETIR_MIN * 60000) return { motivo: `nova tentativa depois de ${REPETIR_MIN} min (${p.motivo})`, progresso: false };
  return null;
}

/** Tira a parada (volta a valer o hook) e conta a acordada; progresso zera a contagem. */
export function retomarAusente(repo, a, { progresso = false } = {}) {
  a.parado = null; a.voltas = 0; a.assinatura = assinatura(repo);
  a.acordadas = progresso ? 0 : (a.acordadas || 0) + 1;
  gravarAusente(repo, a);
  return a;
}
