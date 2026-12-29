// Acorda o orquestrador quando o estágio termina, para harness sem aviso de fim de processo em segundo plano.
// Lê os eventos novos (o mesmo leitor da casca do laço), espera o estágio encerrar e o terminal aceitar a mensagem,
// junta os fins acumulados numa mensagem só e registra `orquestrador_acordado_estagio`.
import { join } from 'node:path';
import { capacidade } from '../hub/lib/capacidades.mjs';
import { lerParada, paradaBloqueiaReligar } from '../hub/lib/freios.mjs';
import * as despertador from '../hub/lib/despertador.mjs';
import { lerJson } from '../hub/lib/util.mjs';
import { criarLeitorEventos } from './laco-casca.mjs';
import { ultimoTurnoCodex } from './orq-api-erro.mjs';

export const INTERVALO_PADRAO_MS = 1000; // recusado: tenta de novo em até 5 s
export const TENTATIVAS_ENVIO = 2; // primeira falha tenta de novo; a segunda desiste (o despertador é a rede)
export const MOTIVO_MAX = 200;
export const ESPERA_TASK_STARTED_MS = 10000;

const msDe = (v) => {
  if (typeof v === 'number') return v < 1e12 ? v * 1000 : v;
  if (typeof v === 'string') return Date.parse(v);
  return NaN;
};
const textoDoRollout = (lerRollout) => {
  try { return typeof lerRollout === 'function' ? lerRollout() : lerRollout; } catch { return null; }
};

/** O último evento de turno do rollout do Codex diz que o turno acabou? Outro harness ou rollout ausente/ilegível: não. */
export function turnoCodexEncerrado(harness, lerRollout) {
  const h = typeof harness === 'function' ? harness() : harness;
  if ((h || 'claude') !== 'codex') return false;
  const texto = textoDoRollout(lerRollout);
  if (!texto) return false;
  let turno; try { turno = ultimoTurnoCodex(texto); } catch { return false; }
  return turno?.tipo === 'task_complete' || turno?.tipo === 'turn_aborted';
}

/** Apareceu um `task_started` no rollout do Codex depois de `desde` (ms)? */
export function taskStartedDepois(lerRollout, desde) {
  const texto = textoDoRollout(lerRollout);
  if (!texto || !Number.isFinite(desde)) return false;
  for (const linha of String(texto).split('\n')) {
    const s = linha.trim();
    if (!s) continue;
    let e; try { e = JSON.parse(s); } catch { continue; }
    if (e?.type !== 'event_msg' || e?.payload?.type !== 'task_started') continue;
    const t = e.payload?.completed_at != null ? msDe(e.payload.completed_at) : msDe(e.timestamp ?? e.payload?.timestamp);
    if (Number.isFinite(t) && t > desde) return true;
  }
  return false;
}

/** Texto de um fim de estágio; motivo em uma linha, no máximo 200 caracteres, quando não foi pass. */
export function textoFimEstagio(evento) {
  const estagio = evento?.estagio ?? '';
  const slug = evento?.slug ?? '';
  const resultado = evento?.resultado ?? '';
  const base = `[agy-sdlc · estágio] O estágio ${estagio} de ${slug} terminou: ${resultado}.`;
  const motivo = String(evento?.motivo ?? '').replace(/\s+/g, ' ').trim().slice(0, MOTIVO_MAX);
  const comMotivo = resultado !== 'pass' && motivo ? `${base} Motivo: ${motivo}.` : base;
  return `${comMotivo} Confira HUB status ${slug} e siga o laço.`;
}

/**
 * Fim do produto ou do arquiteto na fase de plano (`plano stories|conferir --rodar`). Pelo canal do hub a chamada volta na hora, e sem
 * este aviso o orquestrador adivinhava a duração num despertador: sobravam um ou dois minutos parados a cada passo.
 */
export const FIM_DO_PLANO = ['stories_produto', 'plano_conferido'];
export function textoFimDoPlano(evento) {
  const slug = evento?.slug ?? '';
  const erro = String(evento?.erro ?? '').replace(/\s+/g, ' ').trim().slice(0, MOTIVO_MAX);
  const fim = evento?.tipo === 'stories_produto'
    ? (evento.ok ? `O produto escreveu as stories de ${slug}.` : `O produto não entregou as stories de ${slug}.`)
    : evento?.pulado ? `A conferência do plano de ${slug} foi pulada: o projeto não tem docs/arquitetura/arquitetura.json e o arquiteto não leu o plano.${evento.conflitos ? ` O hub achou ${evento.conflitos} conflito(s).` : ''}`
    : (evento?.ok ? `O arquiteto aprovou o plano de ${slug}.` : `A conferência do plano de ${slug} não passou${evento?.conflitos ? `: ${evento.conflitos} conflito(s)` : ''}.`);
  return `[agy-sdlc · plano] ${fim}${erro ? ` Motivo: ${erro}.` : ''} Leia com hub_plano (acao "resultado") e siga o procedimento de plano.`;
}

const assinaturaDemanda = (p) => JSON.stringify({
  estado: p?.estado ?? null,
  estagio: p?.estagio ?? null,
  tentativa_build: p?.tentativa_build ?? null,
  historico: Array.isArray(p?.historico) ? p.historico.length : null,
  motivo: p?.motivo ?? null,
  entrega: p?.entrega ? 1 : 0,
});

/**
 * Dependências injetáveis (como em criarRetomadaApi): relógio, leitor de eventos, acordar, recusa, harness, team,
 * estágio vivo e a leitura da demanda (`estagioRodando` falso = estágio encerrado; `recusa()` null = pode colar).
 * `vivo`/`paradoPeloDono`/`paradaBloqueia` dizem se o terminal pode receber a acordada; fechado, parado pelo dono ou
 * parada que bloqueia descarta a fila (o vigia e o despertador continuam cuidando).
 */
export function criarFimEstagio({
  repo = null,
  relogio = Date.now,
  lerEventos = null,
  acordar = async () => {},
  recusa = () => null,
  harness = 'claude',
  lerRollout = () => null,
  team = {},
  estagioVivo = () => false,
  demanda = (slug) => { try { return repo ? lerJson(join(repo, 'specs', slug, 'pipeline.json'), null) : null; } catch { return null; } },
  vivo = () => true,
  paradoPeloDono = () => false,
  paradaBloqueia = null,
  registrar = () => {},
  limparDespertadores = null,
  intervaloMs = INTERVALO_PADRAO_MS,
} = {}) {
  const fila = new Map(); // slug -> { evento, encerrado, snapshot, tentativas }
  const planos = new Map(); // slug -> { evento, tentativas }: ainda não há demanda aberta nem trava a esperar
  let timer = null; let emTick = false; let parado = false; let ultimoEnvioEm = null;
  const leitor = typeof lerEventos === 'function' ? null : criarLeitorEventos(repo);
  const lerNovos = typeof lerEventos === 'function' ? lerEventos : () => leitor.olhar();
  const valor = (x) => (typeof x === 'function' ? x() : x);
  const bloqueiaParada = paradaBloqueia || (() => (repo ? paradaBloqueiaReligar(lerParada(repo)) : false));
  const lerDemanda = (slug) => { try { const p = typeof demanda === 'function' ? demanda(slug) : null; return p && typeof p === 'object' ? p : null; } catch { return null; } };
  const estaRodando = (slug) => { try { return !!estagioVivo(slug); } catch { return false; } };
  /** Os despertadores que só esperavam este fim: marcados com o trabalho em curso (`espera`) e antes de ele acabar. */
  const esperavam = (slug, de, evento) => {
    try { return repo ? despertador.listar(repo).filter((d) => d.espera?.slug === slug && d.espera.de === de && !(Date.parse(d.criado) > Date.parse(evento?.t))) : []; } catch { return []; }
  };
  const tirar = (lista) => { try { if (repo && lista.length) despertador.remover(repo, lista.map((d) => d.id)); } catch { /* arquivo em uso: o próprio despertador resolve */ } };
  const tirarDespertadores = (slugs) => {
    if (!slugs.length) return;
    try {
      if (typeof limparDespertadores === 'function') { limparDespertadores(slugs); return; }
      if (!repo) return;
      const alvo = new Set(slugs);
      const ids = despertador.listar(repo).filter((d) => {
        const nota = String(d?.nota ?? '').trim();
        for (const slug of alvo) if (nota === `ver stage ${slug}` || nota === `ver plano ${slug}`) return true;
        return false;
      }).map((d) => d.id);
      if (ids.length) despertador.remover(repo, ids);
    } catch { /* despertadores.json em uso: a próxima entrega ou o próprio despertador resolve */ }
  };

  async function tocar() {
    if (emTick || parado) return null;
    emTick = true;
    try {
      let novos = [];
      try { novos = lerNovos() || []; } catch { novos = []; }
      const t = valor(team) || {};
      const h = valor(harness) || 'claude';
      const temAviso = capacidade(h, 'aviso_fim_segundo_plano') === true;
      if (t.laco !== 'hub' && !temAviso) {
        for (const ev of novos) {
          if (!ev || ev.tipo !== 'estagio' || !ev.slug || ev.estagio === 'aprovar') continue;
          const p = lerDemanda(ev.slug);
          if (!p || p.fase_de) continue;
          const rodando = estaRodando(ev.slug);
          fila.set(ev.slug, { evento: ev, encerrado: !rodando, snapshot: rodando ? null : assinaturaDemanda(p), tentativas: 0 });
        }
      }
      // O laço do hub não cuida do plano: aqui o aviso vale nos dois modos.
      if (!temAviso) for (const ev of novos) if (ev?.slug && FIM_DO_PLANO.includes(ev.tipo)) planos.set(ev.slug, { evento: ev, tentativas: 0 });
      if (!fila.size && !planos.size) return null;

      let bloq = true;
      try { bloq = !valor(vivo) || !!valor(paradoPeloDono) || !!bloqueiaParada(); } catch { bloq = true; }
      if (bloq) { fila.clear(); planos.clear(); return 'descartado'; }

      const prontos = [];
      for (const [slug, item] of [...fila.entries()]) {
        const rodando = estaRodando(slug);
        if (item.encerrado) {
          if (rodando) { fila.delete(slug); tirar(esperavam(slug, 'estagio', item.evento)); continue; } // estágio novo da mesma demanda já começou: o orquestrador seguiu
          const p = lerDemanda(slug);
          if (!p || p.fase_de || assinaturaDemanda(p) !== item.snapshot) { fila.delete(slug); continue; }
          prontos.push([slug, item]);
        } else {
          if (rodando) continue; // ainda é o estágio que gerou o evento, terminando de soltar a trava
          const p = lerDemanda(slug);
          if (!p || p.fase_de) { fila.delete(slug); continue; }
          item.encerrado = true;
          item.snapshot = assinaturaDemanda(p);
          prontos.push([slug, item]);
        }
      }
      const doPlano = [...planos.entries()];
      if (!prontos.length && !doPlano.length) return null;

      // Depois de enviar ao Codex, o próximo fim espera ele gravar task_started (ou 10 s), para não colar por cima.
      if (h === 'codex' && ultimoEnvioEm !== null && relogio() - ultimoEnvioEm < ESPERA_TASK_STARTED_MS && !taskStartedDepois(lerRollout, ultimoEnvioEm)) return 'aguardando';

      let r; try { r = recusa(); } catch { r = 'erro'; }
      if (r === 'ocupado' && turnoCodexEncerrado(h, lerRollout)) {
        // "esc to interrupt" velho na tela: o turno já acabou no rollout; confere o resto (pergunta, teto) sem o ocupado.
        try { r = recusa({ ignorarOcupado: true }); } catch { r = 'erro'; }
      }
      if (r) return 'recusado'; // fica na fila; o relógio tenta de novo em até 5 s

      const slugs = [...prontos, ...doPlano].map(([slug]) => slug);
      const resolvidos = [...prontos.map(([slug, item]) => esperavam(slug, 'estagio', item.evento)), ...doPlano.map(([slug, item]) => esperavam(slug, 'plano', item.evento))].flat();
      const anotados = resolvidos.filter((d) => !/^ver (?:stage|plano) \S+$/i.test(d.nota)).map((d) => `Despertador retirado, porque era para esperar isto. A nota dele: ${d.nota}`);
      const texto = [...prontos.map(([, item]) => textoFimEstagio(item.evento)), ...doPlano.map(([, item]) => textoFimDoPlano(item.evento)), ...anotados].join('\n');
      const envioEm = relogio();
      try {
        const envio = await acordar(texto);
        if (envio === false) throw new Error('envio não aceito');
        ultimoEnvioEm = envioEm;
        for (const [slug, item] of prontos) if (fila.get(slug) === item) fila.delete(slug);
        for (const [slug, item] of doPlano) if (planos.get(slug) === item) planos.delete(slug);
        tirarDespertadores(slugs); tirar(resolvidos);
        try { registrar({ t: new Date(relogio()).toISOString(), tipo: 'orquestrador_acordado_estagio', slugs, resultado: 'enviado' }); } catch { /* sem eventos */ }
        return 'enviado';
      } catch (e) {
        const desistiram = [];
        for (const [slug, item] of prontos) {
          item.tentativas += 1;
          if (item.tentativas >= TENTATIVAS_ENVIO) { if (fila.get(slug) === item) fila.delete(slug); desistiram.push(slug); }
        }
        for (const [slug, item] of doPlano) if (++item.tentativas >= TENTATIVAS_ENVIO) { if (planos.get(slug) === item) planos.delete(slug); desistiram.push(slug); }
        if (desistiram.length) {
          try {
            registrar({
              t: new Date(relogio()).toISOString(), tipo: 'orquestrador_acordado_estagio', slugs: desistiram, resultado: 'falhou',
              motivo: String(e?.message || e).replace(/\s+/g, ' ').slice(0, MOTIVO_MAX),
            });
          } catch { /* sem eventos */ }
        }
        return 'falhou';
      }
    } finally { emTick = false; }
  }

  return {
    tocar,
    iniciar() {
      leitor?.iniciar();
      if (timer) return;
      timer = setInterval(() => { tocar().catch(() => {}); }, intervaloMs); timer.unref?.();
    },
    parar() { parado = true; if (timer) { clearInterval(timer); timer = null; } },
    intervalo: intervaloMs,
  };
}
