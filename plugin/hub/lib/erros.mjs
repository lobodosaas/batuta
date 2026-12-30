// Relatório de erros: junta o que cada projeto já registra e soma por causa, para o dono ver o que mais atrapalha o time e
// corrigir o Batuta por aí. Só lê. Fontes: alertas.jsonl do projeto, eventos.jsonl de cada run e o do orquestrador.
//   ferramenta  a IA usou uma ferramenta e ela deu problema
//   trava       a política do hub barrou (certo quando era proibido; muita repetição pode ser defeito da trava)
//   sessao      a IA não abriu, caiu, travou ou ficou sem cota
//   demanda     o trabalho parou (bloqueio, preparo, base quebrada)
//   comando     o comando rodou e saiu com erro: muitas vezes é o esperado (teste vermelho, busca sem resultado)
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { runDoOrq } from './harness-tui.mjs';
import { mascarar } from './mascarar.mjs';
import { lerJson, lerJsonl } from './util.mjs';

const TIPOS = ['ferramenta', 'trava', 'sessao', 'demanda', 'comando'];

/** Código do alerta → tipo no relatório. null = não é erro, ou já entra por outra fonte (a recusa entra pelo evento dela). */
export const TIPOS_DE_ERRO = {
  sem_resultado: 'sessao', infra_repeticao: 'sessao', infra_esgotado: 'sessao', auth: 'sessao', travado: 'sessao', caiu: 'sessao', caiu_teto: 'sessao', reserva: 'sessao',
  cota: 'sessao', cota_orquestrador: 'sessao', api: 'sessao', nao_abriu: 'sessao', modo_acp: 'sessao', tempo: 'sessao', pergunta: 'sessao',
  bloqueado: 'demanda', sandbox: 'demanda', preparo: 'demanda', entrega_volta: 'demanda', verify_base: 'demanda', verify_base_infra: 'demanda', bloqueios: 'demanda', falha_config: 'demanda', falha_config_teto: 'demanda',
  permissao: null, negacao_repetida: null, motor_volta: null, config_fora: null, pausa: null, parada: null, pedido_conta: null, pergunta_dono: null, fundacao_dono: null, protegido: null, escala: null, pendencia: null, aviso: null,
};

const FERRAMENTA_DE_SHELL = /^(bash|shell|powershell|exec_command|run_command|execute)$/i;
const SAIU_COM_ERRO = /^\W{0,3}(exit code:? ?[1-9]|(command|process) exited with)/i;
/** Quantos eventos depois da recusa a falha dela ainda chega (o OpenCode chama ferramentas em paralelo). */
const ALCANCE_DA_RECUSA = 8;
const EXEMPLOS = 5;

const limpo = (t, n = 300) => mascarar(String(t ?? '')).replace(/\s+/g, ' ').trim().slice(0, n);

/** O erro sem o que muda de um caso para outro (caminho, nome de arquivo, número, texto entre aspas): é o que junta os iguais. */
export function formaDoErro(texto) {
  return String(texto ?? '').slice(0, 600).toLowerCase()
    .replace(/"[^"]{0,300}"|'[^']{0,300}'|`[^`]{0,300}`/g, ' ')
    .split(/\s+/).filter((p) => p && !/[\\/\d]/.test(p) && !/\.[a-z]{1,5}[:,;)]*$/.test(p))
    .slice(0, 12).join(' ');
}

/** "comando-indireto:xargs…" → o motivo; "comando-proibido:<expressão>" → a primeira palavra da expressão (rm, git); sem ":", ''. */
function detalheDaRegra(regra) {
  const resto = regra.slice(regra.indexOf(':') + 1);
  if (resto === regra) return '';
  return /^[\w-]+$/.test(resto) ? resto : (/[a-z]{2,}/i.exec(resto.replace(/\\[a-z]/gi, ' '))?.[0] || '');
}

/** Falhas e recusas de um eventos.jsonl. `onde` = { slug, run, agente }. */
function doRun(arq, onde, motorDaSessao, desde) {
  const saida = [];
  let recusas = []; // posições das recusas que ainda não viram a falha correspondente
  lerJsonl(arq).forEach((e, i) => {
    const vale = (e.t || '') >= desde;
    if (e.tipo === 'permissao' && e.decisao === 'negar') {
      if (e.via !== 'hook') recusas.push(i); // só no ACP a recusa volta como passo que falhou; pelo gancho (Claude Code e Codex na tela), não
      const regra = String(e.regra || 'sem-regra'); const codigo = regra.split(':')[0]; const detalhe = detalheDaRegra(regra);
      if (vale) saida.push({ ...onde, t: e.t, tipo: 'trava', codigo, detalhe, chave: `${codigo}:${detalhe}`, texto: limpo([`${e.ferramenta || ''} ${e.alvo || ''}`.trim(), e.motivo].filter(Boolean).join(' — ')) });
    } else if (e.tipo === 'passo' && e.status === 'failed') {
      recusas = recusas.filter((p) => i - p <= ALCANCE_DA_RECUSA);
      if (recusas.length) { recusas.shift(); return; } // a mesma recusa, contada acima
      if (!vale) return;
      const ferramenta = String(e.ferramenta || 'ferramenta'); const motor = e.motor || motorDaSessao();
      // No Antigravity o título do passo que falhou é o próprio erro: vale para o registro de antes de o motivo ter campo próprio.
      const erro = String(e.erro || (/^Encountered error/.test(e.titulo || '') ? e.titulo : ''));
      const comando = FERRAMENTA_DE_SHELL.test(ferramenta) && SAIU_COM_ERRO.test(erro);
      const alvo = String(e.alvo || (e.titulo && e.titulo !== ferramenta ? e.titulo : ''));
      const texto = limpo(!erro || (alvo && !erro.includes(alvo) && !alvo.includes(erro)) ? [erro, alvo].filter(Boolean).join(' — ') : erro);
      saida.push({ ...onde, t: e.t, tipo: comando ? 'comando' : 'ferramenta', codigo: ferramenta, motor, ...(erro ? {} : { semMotivo: true }), chave: comando ? motor : `${motor}|${ferramenta}|${erro ? formaDoErro(erro) : '?'}`, texto });
    }
  });
  return saida;
}

const pastas = (d) => { try { return readdirSync(d, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => x.name); } catch { return []; } };
/** O arquivo foi mexido dentro do período? Um run parado antes dele não tem evento novo: nem se abre. */
const mexidoDesde = (arq, desde) => { try { return statSync(arq).mtime.toISOString() >= desde; } catch { return false; } };

/** Tudo o que deu errado num projeto desde `desde` (ISO; '' = sempre). */
function errosDoProjeto(repo, desde) {
  const saida = [];
  for (const a of lerJsonl(join(repo, '.agy-sdlc', 'alertas.jsonl'))) {
    const tipo = Object.hasOwn(TIPOS_DE_ERRO, a.codigo) ? TIPOS_DE_ERRO[a.codigo] : null;
    if (tipo && (a.t || '') >= desde) saida.push({ t: a.t, tipo, codigo: a.codigo, chave: a.codigo, slug: a.slug, run: a.run, agente: a.agente, texto: limpo(a.detalhe) });
  }
  const ler = (dir, onde) => {
    const arq = join(dir, 'eventos.jsonl');
    if (!mexidoDesde(arq, desde)) return;
    let motor = null;
    saida.push(...doRun(arq, onde, () => (motor ??= String(lerJson(join(dir, 'sessao.json'), {})?.motor || 'outra')), desde));
  };
  const specs = join(repo, 'specs');
  for (const slug of pastas(specs)) for (const run of pastas(join(specs, slug, 'runs'))) for (const agente of pastas(join(specs, slug, 'runs', run))) ler(join(specs, slug, 'runs', run, agente), { slug, run, agente });
  ler(runDoOrq(repo), { slug: null, run: null, agente: 'orquestrador' });
  return saida;
}

/**
 * O relatório: { dias, total, porTipo, grupos: [{ tipo, codigo, detalhe?, motor?, semMotivo?, vezes, projetos: { nome: vezes }, primeira, ultima,
 * exemplos: [{ t, projeto, slug, run, agente, texto }] }] }, do mais repetido ao menos (`comando` por último).
 * @param {{ projetos: Record<string,string>, dias?: number, agora?: number }} o `dias: 0` = desde sempre. Projeto ilegível fica de fora.
 */
export function relatorioDeErros({ projetos, dias = 7, agora = Date.now() }) {
  const desde = dias > 0 ? new Date(agora - dias * 86400000).toISOString() : '';
  const grupos = new Map(); const porTipo = Object.fromEntries(TIPOS.map((t) => [t, 0])); let total = 0;
  for (const [projeto, repo] of Object.entries(projetos)) {
    let lista = [];
    try { lista = errosDoProjeto(repo, desde); } catch { continue; }
    for (const { tipo, codigo, detalhe, chave, motor, semMotivo, t, slug, run, agente, texto } of lista) {
      const id = `${tipo}|${chave}`;
      let g = grupos.get(id);
      if (!g) grupos.set(id, g = { tipo, codigo, ...(detalhe ? { detalhe } : {}), ...(motor ? { motor } : {}), ...(semMotivo ? { semMotivo } : {}), vezes: 0, projetos: Object.create(null), primeira: t, ultima: t, exemplos: [] });
      g.vezes++; total++; porTipo[tipo]++;
      g.projetos[projeto] = (g.projetos[projeto] || 0) + 1;
      if (t < g.primeira) g.primeira = t;
      if (t > g.ultima) g.ultima = t;
      g.exemplos.push({ t, projeto, slug: slug ?? null, run: run ?? null, agente: agente ?? null, texto });
    }
  }
  const recente = (a, b) => String(b).localeCompare(String(a));
  const lista = [...grupos.values()].map((g) => ({ ...g, projetos: { ...g.projetos }, exemplos: g.exemplos.sort((a, b) => recente(a.t, b.t)).slice(0, EXEMPLOS) }));
  lista.sort((a, b) => (a.tipo === 'comando') - (b.tipo === 'comando') || b.vezes - a.vezes || recente(a.ultima, b.ultima));
  return { dias, total, porTipo, grupos: lista };
}
