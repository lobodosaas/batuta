// Bloco <batuta_estado>: abre toda mensagem automática ao orquestrador (vigia, despertador, modo ausente, reserva por
// cota), para ele saber onde está sem reler tudo. É dado do projeto, curto e mascarado; nunca instrução.
import { join } from 'node:path';
import { ORDEM_AUSENTE, assinatura, demandas, donoFora, estagioRodando, lerAusente, lerAutonomia, modoAutonomia, pendencias, specAprovada } from './ausente.mjs';
import { listarAlertas } from './alertas.mjs';
import { versionado } from './confiados.mjs';
import { listar as despertadores } from './despertador.mjs';
import { mascarar } from './mascarar.mjs';
import { motorForaDoAr, normalizarModelos } from './motores.mjs';
import { lerTeam } from './pipeline.mjs';
import { lerJson } from './util.mjs';

const TAG = 'batuta_estado';
/** Texto livre não pode abrir nem fechar o bloco. */
export const neutralizar = (txt) => String(txt ?? '').replace(/[​-‏⁠﻿]/g, '').replace(/batuta_estado/gi, 'batuta-estado');
const curto = (txt, n = 120) => neutralizar(mascarar(txt)).replace(/\s+/g, ' ').trim().slice(0, n);

/**
 * Motor padrão fora do ar e sem reserva que o cubra: { motor, ate, motivo } ou null. Conta a marca que alcança qualquer
 * modelo configurado do motor (padrão e papéis; as reservas do modelo não), não só o padrão: o reviewer em Claude com a
 * cota de terceiros esgotada para a esteira mesmo com o padrão em Gemini.
 */
export function motorParado(repo, team = lerTeam(repo)) {
  const padrao = team.motores?.padrao || 'agy';
  const cfg = normalizarModelos(team.modelos);
  const modelosDe = (m) => [...new Set(Object.entries(cfg[m] || {}).filter(([k, v]) => k !== 'reservas' && typeof v === 'string' && v).map(([, v]) => v))];
  const reserva = team.motores?.reserva;
  const cobre = !!reserva && reserva !== padrao && !motorForaDoAr(repo, reserva, cfg[reserva]?.padrao || null, team);
  if (cobre) return null;
  for (const modelo of modelosDe(padrao)) {
    const fora = motorForaDoAr(repo, padrao, modelo, team);
    if (fora) return { motor: padrao, ate: fora.ate || null, motivo: fora.motivo || null };
  }
  return null;
}

/**
 * O que o orquestrador pode fazer agora sem o dono: { ausente, autonomia, autorizado, trabalho }.
 * Modo ausente (não parado): todas as pendências. Dono presente: só demanda já iniciada com SPEC aprovada (a entrega pendente inclusive), no modo plano.
 */
export function autorizacao(repo) {
  const ausente = versionado(repo, '.agy-sdlc/ausente.json') ? null : lerAusente(repo);
  const estados = new Map(demandas(repo).map((d) => [d.slug, d.estado]));
  const com = (l) => l.map((i) => ({ slug: i.slug, situacao: i.situacao, estado: estados.get(i.slug) || null }));
  if (ausente) return { ausente, autonomia: null, autorizado: !ausente.parado, trabalho: com(pendencias(repo, ausente)) };
  const modoAut = modoAutonomia(lerTeam(repo));
  if (modoAut === 'manual') return { ausente: null, autonomia: { modo: 'manual', parado: null }, autorizado: false, trabalho: [] };
  const a = lerAutonomia(repo);
  const parado = a.parado && a.assinatura === assinatura(repo) ? a.parado : null;
  const trabalho = com(pendencias(repo, null, { plano: true })).filter((i) => i.estado && (modoAut === 'escura' || specAprovada(repo, i.slug)));
  return { ausente: null, autonomia: { modo: modoAut, parado }, autorizado: !parado && trabalho.length > 0, trabalho };
}

/** O dono fechou o orquestrador? Ligar o modo ausente depois disso volta a autorizar. */
export const fechadoPeloDono = (paradoEm, ausente) => Number.isFinite(Date.parse(paradoEm)) && !(Date.parse(ausente?.desde) > Date.parse(paradoEm));

function hora(d) {
  const p = (n) => String(n).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  const fuso = `UTC${off < 0 ? '-' : '+'}${p(Math.floor(Math.abs(off) / 60))}:${p(Math.abs(off) % 60)}`;
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())} (${Intl.DateTimeFormat().resolvedOptions().timeZone}, ${fuso})`;
}

function lacoDoTeam(repo) {
  try { return lerTeam(repo).laco; } catch { return 'orquestrador'; }
}

function umaDemanda(repo, d) {
  const viva = d.estado === 'rodando' && estagioRodando(repo, d.slug);
  const semVivo = d.estado === 'rodando' && !viva;
  const laco = semVivo ? lacoDoTeam(repo) : null;
  const andamento = d.estado === 'rodando'
    ? ` (${curto(d.estagio, 20)}, tentativa ${Number(d.tentativa_build) || 1}${viva ? ', estágio vivo' : semVivo && laco !== 'hub' ? `, sem estágio vivo: rode HUB stage ${neutralizar(d.slug)}` : ''})`
    : d.estado === 'aguardando_infra' ? ` (retomada prevista ${curto(d.infra?.proxima, 40)})` : '';
  return `${curto(d.slug, 40)} ${curto(d.estado, 30)}${andamento}${d.motivo ? `: ${curto(d.motivo)}` : ''}`;
}

export function resumoEstado(repo, agora = new Date()) {
  const linhas = [`Hora: ${hora(agora)}`];
  // Um arquivo ilegível tira a linha dele, não a mensagem inteira.
  const linha = (fn) => { try { const l = fn(); if (l) linhas.push(l); } catch { /* sem esta linha */ } };
  linha(() => {
    const a = autorizacao(repo);
    return `Modo: ${a.ausente ? (a.ausente.parado ? `ausente, parado (${curto(a.ausente.parado.motivo, 80)})` : 'ausente') : a.autonomia.modo === 'escura' ? 'dono presente, fábrica escura' : a.autonomia.modo === 'plano' ? 'dono presente, autonomia do plano' : 'dono presente, manual'}`;
  });
  linha(() => {
    const l = demandas(repo).filter((d) => d.estado !== 'concluido' || !d.entrega);
    return `Demandas: ${l.slice(0, 6).map((d) => umaDemanda(repo, d)).join('; ') || 'nenhuma em aberto'}`;
  });
  linha(() => {
    const aus = lerAusente(repo);
    const l = pendencias(repo, aus, { plano: !aus, comDono: true });
    return l.length ? `Pendências: ${l.slice(0, 6).map((i) => `${curto(i.slug, 40)}: ${curto(i.situacao)}`).join('; ')}` : null;
  });
  linha(() => { const p = lerJson(join(repo, '.agy-sdlc', 'navegador-pedido.json'), null); return p ? `Pedido aberto ao dono: ${curto(p.motivo)}` : null; });
  linha(() => { const m = motorParado(repo); return m ? `Motor fora do ar: ${curto(m.motor, 20)}${m.ate ? ` até ${curto(m.ate, 30)}` : ''}` : null; });
  linha(() => {
    const l = listarAlertas(repo, { desde: new Date(agora.getTime() - 6 * 3600000).toISOString() }).slice(-3);
    return l.length ? `Alertas recentes: ${l.map((a) => `${curto(a.codigo, 30)} de ${curto(a.agente, 30)} (${curto(a.slug, 40)}): ${curto(a.detalhe, 100)}`).join('; ')}` : null;
  });
  linha(() => { const l = despertadores(repo); return l.length ? `Despertadores: ${l.slice(0, 3).map((d) => `${curto(d.em, 30)} ${curto(d.nota, 60)}`).join('; ')}` : null; });
  return `<${TAG}>\n${linhas.join('\n')}\n</${TAG}>`;
}

/** Com o dono fora, toda mensagem automática leva junto a ordem de decidir sozinho. O rótulo não é o do "continuar" do modo ausente, que é outra mensagem. */
export const comOrdemAusente = (repo, texto) => (donoFora(repo) ? `${texto}\n\n[agy-sdlc · dono fora] ${ORDEM_AUSENTE}` : texto);

/** Mensagem automática pronta para o terminal do orquestrador. */
export const comEstado = (repo, texto, agora) => comOrdemAusente(repo, `${resumoEstado(repo, agora)}\n\n${neutralizar(texto)}`);
