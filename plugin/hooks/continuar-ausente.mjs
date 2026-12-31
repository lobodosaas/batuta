// Stop: o orquestrador do Estúdio não para enquanto houver trabalho que o dono já autorizou.
// Dois modos:
//   - ausente (.agy-sdlc/ausente.json): o dono saiu; planeja intents aprovados e entrega se o merge foi liberado;
//   - autonomia do plano (padrão, team.json → "autonomia": "plano"): o dono está presente, mas a SPEC aprovada
//     já autoriza o plano inteiro (estágios, aprovação, entrega na base que não é main/master, próxima SPEC aprovada).
// Quando ele vai encerrar o turno, este hook olha as demandas; se falta algo, bloqueia a parada e
// devolve a próxima ação (é o "responder para si mesmo"). Para de insistir quando:
//   - não há pendência, ou um estágio está rodando em segundo plano (a notificação dele acorda o Claude);
//   - o orquestrador desistiu com `HUB ausente --parar` / `HUB autonomia --parar`;
//   - um estágio de outra demanda está rodando e ele já foi cobrado uma vez neste ponto (esperar o time não é girar em falso);
//   - a assinatura do progresso não muda há `limite_voltas` paradas seguidas (girando em falso).
// Só age na sessão do card Orquestrador (AGY_SDLC_DENTRO_ESTUDIO=1).
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lerEntrada, raizAdotada } from './comum.mjs';
import { versionado } from '../hub/lib/confiados.mjs';
import { ORDEM_AUSENTE, assinatura, demandas, deveAcordar, estagioRodando, gravarAusente, gravarAutonomia, lerAusente, lerAutonomia, modoAutonomia, pendencias, retomarAusente } from '../hub/lib/ausente.mjs';
import { lerJson } from '../hub/lib/util.mjs';
import { TEXTO_LIVRE, modoLivre } from '../hub/lib/politica-orq.mjs';

if (process.env.AGY_SDLC_DENTRO_ESTUDIO !== '1') process.exit(0);
const ent = lerEntrada();
const raiz = raizAdotada(ent.cwd);
if (!raiz) process.exit(0);

// ausente.json versionado veio pelo repositório: não vale nesta máquina.
const aus = versionado(raiz, '.agy-sdlc/ausente.json') ? null : lerAusente(raiz);
let plano = false;
let a = aus;
let gravar = (x) => gravarAusente(raiz, x);
if (aus) {
  // Parado: volta a valer quando o projeto andou ou chegou a hora marcada (o Estúdio também acorda sozinho).
  if (aus.parado) {
    const w = deveAcordar(raiz, aus);
    if (!w) process.exit(0);
    retomarAusente(raiz, aus, w);
  }
} else {
  const team = lerJson(join(raiz, '.agy-sdlc', 'team.json'), {});
  if (modoAutonomia(team) === 'manual') process.exit(0);
  plano = true;
  a = lerAutonomia(raiz);
  gravar = (x) => gravarAutonomia(raiz, x);
  // Parou (escalou ao dono ou girou em falso): volta a valer quando o progresso muda.
  if (a.parado) {
    if (assinatura(raiz) === a.assinatura) process.exit(0);
    a.parado = null; a.voltas = 0;
  }
}

const itens = pendencias(raiz, aus, { plano });
if (!itens.length) process.exit(0);

const sig = assinatura(raiz);
a.voltas = sig === a.assinatura ? (a.voltas || 0) + 1 : 0;
a.assinatura = sig;
// Só resta esperar o hub repetir (ambiente fora do ar): pede o despertador uma vez e deixa parar. Insistir fazia o orquestrador
// girar em falso, porque a instrução é justamente não agir. Não é desistência: `parado` fica vazio.
if (a.voltas >= 1 && itens.every((i) => i.espera)) { gravar(a); process.exit(0); }
// O time trabalha numa demanda e a pendência é de outra, que muitas vezes só pode esperar: cobra uma vez e deixa parar. O fim do estágio o
// acorda. Sem isto, oito respostas "aguardando" em segundos viravam desistência. A conta fica em 1 para só valer depois que o estágio acabar.
if (a.voltas >= 1 && demandas(raiz).some((d) => estagioRodando(raiz, d.slug))) { a.voltas = 1; gravar(a); process.exit(0); }
if (a.voltas >= (a.limite_voltas || 8)) {
  a.parado = { quando: new Date().toISOString(), motivo: `sem progresso em ${a.voltas} paradas seguidas`, assinatura: sig };
  gravar(a);
  process.stdout.write(JSON.stringify({ systemMessage: `[agy-sdlc] ${plano ? 'autonomia do plano' : 'modo ausente'}: sem progresso em ${a.voltas} paradas seguidas; o orquestrador parou. Pendências: ${itens.map((i) => `${i.slug} (${i.situacao})`).join('; ')}` }));
  process.exit(0);
}
gravar(a);

const hub = join(dirname(fileURLToPath(import.meta.url)), '..', 'hub', 'agy-hub.mjs');
const passos = itens.map((i) => `- ${i.slug}: ${i.situacao} → ${i.instrucao.replace(/HUB /g, `node "${hub}" `)}`).join('\n');
const reason = plano
  ? `[agy-sdlc · autonomia do plano] O dono aprovou a SPEC: isso autoriza conduzir o plano inteiro. Não pergunte se pode prosseguir e não espere confirmação entre etapas; siga e mande no máximo uma linha de progresso.
Ainda falta:
${passos}
Regras: nada sai sem revisão; merge só por "entregar" (o hub confere os gates, e main/master só com a liberação do dono); nunca push forçado, nunca apagar dados.
Escale só pela lista fechada (credencial, acesso, cota, regra de negócio ambígua, escopo novo, esgotado depois de replanejar): uma mensagem consolidada e node "${hub}" autonomia --parar --motivo "<por quê>".`
  : `[agy-sdlc · modo ausente desde ${aus.desde}] ${ORDEM_AUSENTE}
Ainda falta:
${passos}
Regras: nada sai sem revisão; merge só por "entregar" (o hub confere os gates e nunca vai para main/master${aus.permitir_main ? ', a não ser que o dono tenha liberado' : ''}); nunca push forçado, nunca apagar dados.
Se estiver realmente travado (perigo, segredo, cota, falta de acesso), rode node "${hub}" ausente --parar --motivo "<por quê>", mande uma PushNotification ao dono e pare.`;
process.stdout.write(JSON.stringify({ decision: 'block', reason: modoLivre(raiz) ? `${reason}\n${TEXTO_LIVRE}` : reason }));
