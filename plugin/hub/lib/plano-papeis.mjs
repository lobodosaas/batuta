// Papéis que o hub roda na fase de plano (antes não havia comando que os acionasse; o orquestrador não pode fazer o trabalho deles):
//   plano stories <slug> --rodar   → produto escreve specs/<slug>/stories/stories.md
//   plano conferir <slug> --rodar  → arquiteto confere o plano contra a arquitetura (só leitura)
// Mesmo padrão de rodarPapel (fundacao.mjs): motor/modelo/esforço do team.json, escrita só no run (e nas stories), cwd na raiz.
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { modeloDe } from './motores.mjs';
import { evento } from './pipeline.mjs';
import { donoFora } from './ausente.mjs';
import { ehEscura } from './autonomia.mjs';
import { lerOrientacao } from './orientacao.mjs';
import { gravarJson, lerJson, lerJsonl } from './util.mjs';
import { promptConferirPlano, promptStoriesProduto } from './prompts.mjs';
import { conferirPlano, contextoDoArquiteto } from './arquitetura-lei.mjs';
import { hashDoConteudo, lerPlano } from './plano.mjs';
import { PROVAS } from './stories.mjs';
import { limparTexto } from './revisao.mjs';

const str = (v, max = 400) => limparTexto(String(v ?? ''), max);

// Mesma escolha das demandas: com o Estúdio no ar, Claude Code e Codex abrem no terminal do card do papel. O agy fica no ACP
// (exigePolitica): aqui o papel trabalha na raiz do projeto, e na TUI dele a política do hub não decide cada escrita.
async function executarPadrao(o, { repo, team }) {
  const { executarNoMotor } = await import('./stages.mjs');
  return executarNoMotor(repo, team, { ...o, exigePolitica: true });
}

/** Próxima pasta de run: specs/<slug>/runs/<nome>-N/<papel> (retomar não reaproveita resultado velho). */
function novoRun(repo, slug, nome, papel) {
  const runs = join(repo, 'specs', slug, 'runs');
  let n = 1;
  while (existsSync(join(runs, `${nome}-${n}`))) n++;
  const dir = join(runs, `${nome}-${n}`, papel);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** Roda um papel uma vez. `escrita`: caminhos relativos ao repo que ele pode gravar além do run. Devolve { ok, resultado?, erro? }. */
async function rodar(repo, team, slug, { papel, etapa, prompt, escrita = [], executar = executarPadrao }) {
  const runDir = novoRun(repo, slug, etapa, papel);
  for (const e of escrita) mkdirSync(join(repo, e), { recursive: true });
  const m = modeloDe(team, papel);
  let r;
  try {
    r = await executar({
      papel, nome: `plano-${etapa}-${papel}`, ptyId: `${slug}.${basename(dirname(runDir))}.${papel}`, cwd: repo, runDir, prompt: prompt(join(runDir, 'resultado.json')), motor: m.motor, modelo: m.modelo, reservas: m.reservas, esforco: m.esforco,
      pastaDividida: true, // o cwd é a raiz do projeto: nenhuma limpeza por pasta (ela matava o Estúdio, o hub e os outros papéis)
      permissoes: { leitura: [repo], escrita: [runDir, ...escrita.map((e) => join(repo, e))], mcp: [], rede: team.rede_permitida || [] },
      watchdog: { ...(team.watchdog || {}), max_min: Math.min(Number(team.watchdog?.max_min) || 30, 30) },
    }, { repo, team });
  } catch (e) { r = { ok: false, erro: e.message }; }
  if (!r?.ok || r.resultado?.status !== 'ok') return { ok: false, bloqueado: r?.resultado?.status === 'bloqueado', erro: str(r?.erro || r?.resultado?.bloqueio || r?.resultado?.resumo || 'sem resultado') };
  return { ok: true, resultado: r.resultado };
}

/** Confere o stories.md: existe, não vazio e todo aceite (`- A1 [prova: teste|tela|regressao] ...`) declara a forma de prova. Devolve a lista de erros. */
export function errosDoArquivoDeStories(texto) {
  const t = String(texto ?? '');
  if (!t.trim()) return ['o arquivo de stories está vazio'];
  const aceites = t.split(/\r?\n/).filter((l) => /^\s*[-*]\s*A\d+\b/.test(l));
  if (!aceites.length) return [`nenhum critério de aceite (- A1 [prova: ${PROVAS.join('|')}] ação -> resultado)`];
  const prova = new RegExp(`\\[prova:\\s*(?:${PROVAS.join('|')})\\s*\\]`, 'i');
  const sem = aceites.filter((l) => !prova.test(l.replace(/ã/gi, 'a'))).map((l) => /A\d+/.exec(l)[0]);
  return sem.length ? [`aceite sem forma de prova (${PROVAS.join(', ')}): ${sem.join(', ')}`] : [];
}

/** `plano stories <slug> --rodar`: o produto escreve as stories. Devolve { ok, slug, arquivo, resumo } ou { ok:false, slug, erro }. */
export async function rodarStoriesProduto(repo, team, slug, { executar } = {}) {
  const arquivo = `specs/${slug}/stories/stories.md`;
  const r = await rodar(repo, team, slug, {
    papel: 'produto', etapa: 'stories', executar, escrita: [`specs/${slug}/stories`],
    prompt: (resultado) => promptStoriesProduto({ wt: repo, slug, intent: `intent/${slug}.md`, resultado, orientacao: lerOrientacao(repo, { slug }) }),
  });
  let erro = r.ok ? null : `o produto não entregou: ${r.erro}`;
  if (!erro) {
    const abs = join(repo, 'specs', slug, 'stories', 'stories.md');
    if (!existsSync(abs)) erro = `o produto terminou sem gravar ${arquivo}`;
    else { const e = errosDoArquivoDeStories(readFileSync(abs, 'utf8')); if (e.length) erro = `${arquivo} incompleto: ${e.join('; ')}`; }
  }
  evento(repo, { tipo: 'stories_produto', slug, ok: !erro, arquivo, ...(erro ? { erro } : {}) });
  // Parou numa dúvida e não há dono para responder: quem decide é o orquestrador, e a orientação leva a decisão ao produto.
  if (erro && r.bloqueado && (donoFora(repo) || ehEscura(team))) return { ok: false, slug, arquivo, erro, como_seguir: `se a dúvida é de regra ou comportamento, decida você: escolha o que for mais seguro e fácil de desfazer, grave em specs/${slug}/orientacao.md como decisão provisória, registre em docs/decisions.md e rode plano stories ${slug} --rodar de novo. O dono confere depois.` };
  if (erro) return { ok: false, slug, arquivo, erro };
  return { ok: true, slug, arquivo, resumo: str(r.resultado.resumo, 600) };
}

// O canal (hub_plano) só conhecia o que ele mesmo iniciou: rodado pelo terminal, o aviso de fim mandava ler um resultado que ele dizia não existir.
const arqResultado = (repo, slug) => join(repo, '.agy-sdlc', 'mcp', `plano-${slug}.resultado.json`);
export function gravarResultadoDoPlano(repo, slug, acao, resultado) { gravarJson(arqResultado(repo, slug), { acao, fim: new Date().toISOString(), resultado }); }
/** Último resultado de stories/conferir, por onde quer que tenha rodado, ou null. `desde`: só vale o que terminou depois. */
export function resultadoDoPlano(repo, slug, desde = null) {
  const r = lerJson(arqResultado(repo, slug), null);
  return r?.resultado && (!desde || Date.parse(r.fim) >= Date.parse(desde)) ? r : null;
}

/** Gap do arquiteto → conflito no formato do hub: { item, regra, descricao }. */
const conflitoDoGap = (g) => ({ item: str(g?.evidencia, 120) || 'plano', regra: str(g?.regra, 300) || 'arquitetura do projeto', descricao: str(g?.descricao, 500) || 'sem descrição' });

/**
 * `plano conferir <slug> --rodar`: parte determinística + arquiteto (só leitura). Sem arquitetura.json, pula como o conferir sem --rodar.
 * Devolve { ok, slug, conflitos, declara_adr, pulado?, motivo?, veredito?, erro? }. Falha do arquiteto não aprova o plano: ok:false com erro.
 */
export async function conferirPlanoRodando(repo, team, slug, { executar } = {}) {
  const caminho = join(repo, 'docs', 'planos', slug, 'plano.html');
  if (!existsSync(caminho)) throw new Error(`falta o plano: ${caminho}`);
  const html = readFileSync(caminho, 'utf8');
  const plano = lerPlano(html);
  if (plano.erros.length) throw new Error(`plano inválido: ${plano.erros.join('; ')}`);
  const lei = contextoDoArquiteto(repo);
  const det = conferirPlano(plano);
  if (!lei.json.trim()) {
    evento(repo, { tipo: 'plano_conferido', slug, ok: det.ok, pulado: true, conflitos: det.conflitos.length });
    return { ok: true, slug, pulado: true, motivo: 'sem docs/arquitetura/arquitetura.json no projeto: a conferência do plano é só a lente do arquiteto, se houver visão', conflitos: det.conflitos, declara_adr: det.declaraAdr };
  }
  const r = await rodar(repo, team, slug, {
    papel: 'arquiteto', etapa: 'conferir', executar,
    prompt: (resultado) => promptConferirPlano({ wt: repo, slug, plano: `docs/planos/${slug}/plano.html`, lei, previo: det.conflitos, resultado }),
  });
  if (!r.ok) {
    evento(repo, { tipo: 'plano_conferido', slug, ok: false, erro: r.erro, conflitos: det.conflitos.length });
    return { ok: false, slug, erro: `o arquiteto não conferiu o plano: ${r.erro}`, conflitos: det.conflitos, declara_adr: det.declaraAdr };
  }
  // Só vale veredito dado, sobre este texto: resposta sem ele, ou plano trocado enquanto o arquiteto lia, não aprova.
  const hash = hashDoConteudo(html);
  const falhou = !['aprovado', 'reprovado'].includes(r.resultado.veredito) ? 'o arquiteto não deu veredito (aprovado ou reprovado)'
    : !existsSync(caminho) || hashDoConteudo(readFileSync(caminho, 'utf8')) !== hash ? 'o plano mudou enquanto o arquiteto conferia' : null;
  if (falhou) {
    evento(repo, { tipo: 'plano_conferido', slug, ok: false, erro: falhou, conflitos: det.conflitos.length });
    return { ok: false, slug, erro: `${falhou}: confira de novo`, conflitos: det.conflitos, declara_adr: det.declaraAdr };
  }
  const gaps = Array.isArray(r.resultado.gaps) ? r.resultado.gaps : [];
  const veredito = r.resultado.veredito;
  const doArquiteto = gaps.map(conflitoDoGap);
  if (veredito === 'reprovado' && !doArquiteto.length) doArquiteto.push({ item: 'plano', regra: 'arquitetura do projeto', descricao: str(r.resultado.resumo, 500) || 'o arquiteto reprovou sem apontar o gap' });
  const conflitos = [...det.conflitos, ...doArquiteto];
  evento(repo, { tipo: 'plano_conferido', slug, ok: !conflitos.length, plano: hash, veredito, conflitos: conflitos.length, do_arquiteto: doArquiteto.length });
  return { ok: !conflitos.length, slug, veredito, conflitos, declara_adr: det.declaraAdr, resumo: str(r.resultado.resumo, 600) };
}

/**
 * Gate do init: em projeto com arquitetura.json, feature e enxame só abrem com ESTE plano conferido pelo arquiteto. O procedimento já
 * mandava conferir, mas nada cobrava, e o orquestrador ia do plano direto para a obra. Plano mudado depois pede outra conferência.
 * Devolve o motivo da recusa, ou null.
 */
export function faltaConferencia(repo, slug, adw) {
  if (!['feature', 'enxame'].includes(adw) || !contextoDoArquiteto(repo).json.trim()) return null;
  const caminho = join(repo, 'docs', 'planos', slug, 'plano.html');
  const como = `rode "plano conferir ${slug} --rodar" (o hub chama o arquiteto) e depois o init`;
  if (!existsSync(caminho)) return `falta o plano (docs/planos/${slug}/plano.html): neste projeto o arquiteto confere o plano antes da obra. Escreva o plano, rode "plano gerar ${slug}", ${como}`;
  const ultima = lerJsonl(join(repo, '.agy-sdlc', 'eventos.jsonl')).filter((e) => e.tipo === 'plano_conferido' && e.slug === slug).at(-1);
  if (!ultima) return `o arquiteto ainda não conferiu este plano contra a arquitetura do projeto: ${como}`;
  if (!ultima.ok) return `o arquiteto não aprovou este plano: resolva os conflitos no plano, ${como}`;
  return ultima.plano === hashDoConteudo(readFileSync(caminho, 'utf8')) ? null : `o plano mudou depois da conferência do arquiteto: ${como}`;
}
