// Começar o orquestrador com qualquer IA direto no cartão, sem passar pelo painel Time.
import { existsSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { agyBin } from '../hub/lib/acp.mjs';
import { noPath } from '../hub/lib/adaptadores.mjs';
import { binDoHarness } from '../hub/lib/harness-tui.mjs';
import { lerJson } from '../hub/lib/util.mjs';
import { opencodeBin } from '../hub/lib/motores.mjs';
import { orquestradorDoTeam } from '../hub/lib/capacidades.mjs';
import { configOrq, MOTORES_ORQ_SUPORTADOS, NOME_HARNESS, niveisDoOrq } from './orq-config.mjs';

/** O team.json como está no disco: `lerTeam` completa com os modelos padrão do hub, e aqui só conta o que o dono escolheu. */
export const teamDoDono = (repo) => { try { return lerJson(join(repo, '.agy-sdlc', 'team.json'), {}) || {}; } catch { return {}; } };

/** Nome que a ferramenta dá ao modelo; sem o catálogo, o próprio id. */
export const nomeDoModelo = (nomes, motor, id) => (id ? nomes?.[motor]?.[id] || id : null);

/** Modelo e esforço com que o motor abriria: os da linha Orquestrador, se é o atual; senão, os que o dono pôs para esse motor no time. */
function configDoMotor(team, motor) {
  const atual = configOrq(team);
  if (atual.motor === motor) return { modelo: atual.modelo, esforco: atual.esforco };
  const m = team?.modelos?.[motor] && typeof team.modelos[motor] === 'object' ? team.modelos[motor] : {}; // sem escolha dele, fica o da ferramenta (não o padrão do hub)
  // OpenCode: o nível do time pode não existir no modelo; sem escolha na linha do orquestrador, vale o do próprio modelo.
  const esforco = motor === 'opencode' ? null : [m.esforcos?.padrao, team?.motores?.padrao === motor ? team?.esforco?.padrao : null].find((e) => niveisDoOrq(motor).includes(e)) || null;
  return { modelo: typeof m.padrao === 'string' ? m.padrao : null, esforco };
}

function instalado(motor) {
  try { const [bin] = motor === 'agy' ? agyBin() : motor === 'opencode' ? opencodeBin() : binDoHarness(motor); return isAbsolute(bin) ? existsSync(bin) : !!noPath(bin); } catch { return false; }
}

/** As IAs do cartão de início, na ordem fixa: [{ motor, nome, modelo, nomeModelo, esforco, instalado, atual }]. */
export function motoresDeInicio(repo, nomes = null, { temMotor = instalado } = {}) {
  const team = teamDoDono(repo); const atual = configOrq(team).motor;
  return MOTORES_ORQ_SUPORTADOS.map((motor) => {
    const c = configDoMotor(team, motor);
    return { motor, nome: NOME_HARNESS[motor], ...c, nomeModelo: nomeDoModelo(nomes, motor, c.modelo), instalado: temMotor(motor), atual: motor === atual };
  });
}

/**
 * A chave `orquestrador` do team.json com `motor` como principal, ou null se já é. A reserva continua; se era esse motor, o principal de antes
 * toma o lugar dela.
 */
export function orquestradorCom(team, motor, { temMotor = instalado } = {}) {
  if (!MOTORES_ORQ_SUPORTADOS.includes(motor)) throw new Error('motor do orquestrador inválido');
  const atual = configOrq(team);
  if (atual.motor === motor) return null;
  if (!temMotor(motor)) throw new Error(`${NOME_HARNESS[motor]} não está instalado nesta máquina`);
  const r = orquestradorDoTeam(team).reserva;
  const reserva = !r ? null : r.harness === motor ? { motor: atual.motor, ...(atual.modelo ? { modelo: atual.modelo } : {}) } : { motor: r.harness, ...(r.modelo ? { modelo: r.modelo } : {}) };
  const c = configDoMotor(team, motor);
  return { motor, ...(c.modelo ? { modelo: c.modelo } : {}), ...(c.esforco ? { esforco: c.esforco } : {}), reserva };
}
