// SessionStart: na sessão do Estúdio, injeta as regras do agy-sdlc e o estado do projeto (ausente, autonomia do plano).
// Conversa do dono fora do Estúdio não recebe regra nenhuma, e nada sobe sozinho por causa dela.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lerEntrada, raizAdotada, sessaoDoEstudio } from './comum.mjs';
import { lerAusente } from '../hub/lib/ausente.mjs';
import { lerJson } from '../hub/lib/util.mjs';
import { confiado, versionado } from '../hub/lib/confiados.mjs';
import { textoDoCelular } from '../hub/lib/celular.mjs';
import { TEXTO_LIVRE, modoLivre } from '../hub/lib/politica-orq.mjs';

if (!sessaoDoEstudio()) process.exit(0);
const ent = lerEntrada();
const raiz = raizAdotada(ent.cwd);
if (!raiz) process.exit(0);

const plugin = join(dirname(fileURLToPath(import.meta.url)), '..');
const hub = join(plugin, 'hub', 'agy-hub.mjs');
const regras = readFileSync(join(plugin, 'regras-agy-sdlc.md'), 'utf8');
// Projeto que o dono ainda não confirmou nesta máquina (ex.: acabou de clonar): o .agy-sdlc/ veio no repositório e
// o Claude Code não pede confiança por ele. Nada sobe sozinho e nenhum estado do repo (ausente, autonomia) vale.
const confirmado = confiado(raiz);

const linhaEstudio = confirmado
  ? 'Esta sessão roda dentro do Estúdio do time (card Orquestrador): o usuário acompanha os agentes pelos cards ao lado. Não repita o link do Estúdio.'
  : `ATENÇÃO: este projeto tem .agy-sdlc/ mas ainda não foi confirmado pelo usuário nesta máquina (pode ter vindo num clone). Modo ausente e autonomia do plano gravados no repositório NÃO valem. Não rode comandos do hub nem do team.json (verify, run, orquestrador_cmd) por conta própria. Diga ao usuário, em uma linha, que antes de usar o agy-sdlc aqui ele deve revisar .agy-sdlc/team.json e confirmar com /agy-sdlc:estudio (ou node "${hub}" confiar).`;

// Modo ausente (o dono saiu da tela). A autorização de merge vem dele, gravada no arquivo pelo comando
// /agy-sdlc:ausente ou pelo botão do Estúdio; é a confirmação explícita que a regra global de git pede.
// ausente.json versionado veio de outra máquina pelo repositório: não é autorização do dono daqui.
const aus = confirmado && !versionado(raiz, '.agy-sdlc/ausente.json') ? lerAusente(raiz) : null;
const linhaAusente = aus && !aus.parado
  ? `\nMODO AUSENTE LIGADO desde ${aus.desde}: o dono não está na tela. Conduza tudo sozinho, sem perguntar; decisões vão para docs/decisions.md. Intent com Status approved é trabalho autorizado: escreva ou revise a SPEC, aprove você mesmo (Status: approved (modo ausente, orquestrador)) e rode init + run, uma demanda por vez, respeitando as dependências. Não termine o turno com pergunta. ${aus.merge ? `O dono AUTORIZOU por escrito o merge automático: quando uma demanda concluir, rode node "${hub}" entregar <slug> (o hub confere todos os gates: estágios aprovados, revisão depois do último build; e nunca faz merge em main/master${aus.permitir_main ? ', exceto porque ele liberou' : ''}). Não faça merge de outro jeito. Código da demanda que já entrou por fora (PR do projeto, merge à mão): não repita o entregar; já na base o hub registra sozinho, numa branch ou PR fora da base rode node "${hub}" entregar <slug> --fora <branch|commit|#PR> --motivo "...".` : 'Merge automático DESLIGADO: deixe a demanda concluída para o dono entregar.'} Pare só com perigo, segredo, cota ou falta de acesso: rode node "${hub}" ausente --parar --motivo "..." e mande uma PushNotification.`
  : '';
const linhaPlano = confirmado && !aus && lerJson(join(raiz, '.agy-sdlc', 'team.json'), {})?.autonomia !== 'manual'
  ? `\nAUTONOMIA DO PLANO: SPEC com Status approved é autorização do dono para o plano inteiro. Conduza os estágios, entregue na base com node "${hub}" entregar <slug> (nunca main/master) e siga para a próxima SPEC aprovada, sem perguntar se pode prosseguir. Código já integrado por fora numa branch ou PR: node "${hub}" entregar <slug> --fora <ref> --motivo "..." (já na base, o hub registra sozinho). Escale só pela lista fechada, numa mensagem consolidada, e rode node "${hub}" autonomia --parar --motivo "...".`
  : '';
const ctx = `${regras}\nHub do agy-sdlc: node "${hub}" <cmd> (status, init, stage, approve, reject, retomar, entregar, autonomia, ausente, presente, estudio, painel, cronograma, memoria, doctor).\nProjeto adotado: ${raiz}\n${linhaEstudio}${linhaAusente}${linhaPlano}${modoLivre(raiz) ? `\n${TEXTO_LIVRE}` : ''}\n${confirmado ? textoDoCelular({ repo: raiz, papel: 'orquestrador' }) : ''}`;
process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: ctx } }));
