# Procedimentos do orquestrador

Passo a passo de cada comando do agy-sdlc, escrito sem ferramenta de nenhum harness. Claude Code, Codex e Antigravity seguem os mesmos arquivos; o que muda é só o invólucro de uma linha de cada harness (no Claude Code, `plugin/commands/<nome>.md`).

| Procedimento | Quando |
|---|---|
| `intent.md` | entrevistar o dono e gravar `intent/<slug>.md` |
| `plan.md` | intent aprovado → plano, SPEC e tarefas |
| `run.md` | conduzir a demanda até `concluido` |
| `aprovar.md` | gate final antes de `approve`/`reject` |
| `fundacao.md` | fundação do projeto (uma vez) |
| `ausente.md` / `presente.md` | o dono sai / volta |
| `status.md` | estado das demandas |
| `adopt.md` / `setup.md` | adotar o projeto / preparar a máquina |
| `estudio.md` / `painel.md` | abrir o Estúdio / o painel |

## Antigravity (só ferramentas MCP)

O orquestrador no Antigravity não tem shell nem escrita direta (persona `sdlc-orquestrador`, `tools: [read_file]`): tudo passa pelo canal MCP `batuta`. Onde o procedimento diz uma coisa, ele faz a outra (a tabela completa `HUB <cmd>` → ferramenta está na persona):

| O procedimento diz | No Antigravity |
|---|---|
| `HUB <cmd> ...` | a ferramenta `hub_<cmd>` (`hub_status`, `hub_init`, `hub_stage`, `hub_approve`, `hub_reject`, `hub_retomar`, `hub_entregar`, `hub_guardar`, `hub_despertar`, `hub_alerta`...) |
| `HUB plano stories\|conferir <slug> --rodar` | `hub_plano` com a `acao`; volta na hora, e `acao: resultado` devolve a resposta |
| `HUB approve --rubrica specs/<slug>/aprovacao.md` | `escrever_aprovacao`, depois `hub_approve` com `rubrica: true` |
| `HUB reject --gaps <arquivo>` | `hub_reject` com a lista de gaps no argumento |
| gravar `intent/<slug>.md`, `SPEC.md`, `tarefas/dev-N.md`, `orientacao.md`, plano | `escrever_intent`, `escrever_spec`, `escrever_tarefa`, `escrever_orientacao`, `escrever_plano` |
| `git -C W diff --stat <base>...HEAD` e `git diff` | `diff_demanda` (`estatistica: true`, ou `caminho` para um arquivo) |
| `git log`, eventos, logs de estágio | `log_demanda` |
| resultado do verify | `ler_verify` |
| ler um arquivo (`cat`, `Read`) | `read_file` ou `ler_arquivo` |
| esperar o estágio | `hub_stage` volta na hora; `hub_despertar` e encerre o turno |

`adopt`, `setup`, `estudio` e `painel` mexem na máquina por shell: são do dono (ou de um orquestrador Claude/Codex), não do Antigravity. O que o hub nega pelo canal é definitivo.

## Convenções (valem em todos)

- `HUB` = `node "<raiz-do-plugin>/hub/agy-hub.mjs"`. `<raiz-do-plugin>` é a pasta `plugin/` do agy-sdlc (no Claude Code, `${CLAUDE_PLUGIN_ROOT}`). Uma linha JSON por saída.
- **Pergunta ao dono vai no texto da resposta**, com as opções numeradas e a sua recomendação; encerre o turno e espere. Não existe diálogo de pergunta: o que o dono digita no terminal do Estúdio é a resposta.
- **Aviso ao dono** (escala, pendência, parada, fim): `HUB alerta --tipo escala|pendencia|aviso --texto "..." [--slug <slug>]`. Grava em `.agy-sdlc/alertas.jsonl` e avisa os canais do dono (push e webhook). Depois escreva a mensagem consolidada no texto da resposta.
- **Esperar sem prender o turno** (estágio, cota, horário): `HUB despertar --em +20m|17:15 --nota "..."` e encerre o turno; o Estúdio te acorda na hora. Estágio (`HUB stage`) leva minutos: nunca em primeiro plano. Com `laco: hub` no `team.json` o hub já roda o estágio destacado e te acorda só para decidir; com `laco: orquestrador`, rode o `stage` destacado do seu turno e siga a regra de espera do procedimento `run` (aviso de fim do harness como sinal principal; `despertar` de +30m como rede de segurança, ou +5m se o harness não avisa).
- **Técnicas** (entrevistar, planejar, diagnosticar): estão escritas dentro de cada procedimento. Nenhum procedimento depende de plugin de terceiro.
- Código do produto nunca é seu: o que for problema volta ao time por `reject --gaps` ou `orientacao.md`.
