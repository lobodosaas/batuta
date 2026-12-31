# Procedimento: run

Estágio 3, o laço autônomo. Inicia (se preciso) e conduz a demanda pelo time: build em paralelo, review, e2e, document, aprovação do orquestrador. Diagnostica bloqueios e só escala pela lista fechada. A entrega é sempre `HUB entregar` (o hub faz o merge local ou o push e a PR, com os gates); o orquestrador não roda `git push`, `gh pr create` nem `gh pr merge`: isso é do dono. Convenções em `README.md` desta pasta.

Entrada: `<slug>`. Você é a persona `orquestrador` (`<raiz-do-plugin>/agents/orquestrador.md`). Leia a persona antes de começar e siga-a.

## 0. Quem conduz é o orquestrador do Estúdio
Confira a variável de ambiente `AGY_SDLC_DENTRO_ESTUDIO`.
- **Valor `1`:** você é o orquestrador do card do Estúdio. Siga para "Preparar".
- **Vazia:** você está fora do Estúdio. Rode `HUB estudio --detach`.
  - Se ele subir, rode `HUB orquestrar <slug>`, que escreve o pedido de `run <slug>` no orquestrador do card e o abre se preciso. Diga ao dono, em uma linha, que a demanda está sendo conduzida no card Orquestrador do Estúdio (com o link) e **pare**. Não conduza em paralelo, porque haveria dois orquestradores na mesma demanda.
  - Se o Estúdio não subir, ou se o dono pediu explicitamente para conduzir daqui, siga para "Preparar".

## Preparar
1. `HUB doctor`. Se não vier `ok: true`, pare e sugira o procedimento `setup`.
2. `HUB status <slug>`.
   - **Sem pipeline:** confira `Status: approved` no intent e na SPEC. Rode `HUB init <slug>` (adw `feature`; use `--adw hotfix` se a SPEC for um bugfix com teste de reprodução).
   - **Com pipeline:** retome do estado em que parou.
3. **Dentro do Estúdio:** não suba o painel; o Estúdio já mostra tudo. **Fora dele:** suba o painel destacado (`HUB painel`, procedimento `painel`), se ainda não estiver no ar, e mande ao dono o link que ele imprimir no campo `url` (traz o token `?t=`).

## Laço (até `concluido`, ou até um caso da lista fechada)
- **`laco: hub` no team.json:** o hub roda os estágios e te acorda com o resumo de estado só para decidir (`aguardando_aprovacao`, bloqueio de agente, thrash, `esgotado`). Não rode `HUB stage` à mão sem motivo (a trava do slug barra duplicata); trate o que ele trouxe pelos itens abaixo. Com `laco: orquestrador` (padrão), siga o laço normal.
- **`rodando`:** `rodando` é o estado da demanda, não prova de processo vivo: cada estágio seguinte precisa de um novo `HUB stage` (ver `estagio_rodando` no `HUB status`). `HUB stage <slug>` leva minutos e não pode prender o seu turno: rode destacado do seu turno (processo separado, saída num arquivo). Se o harness avisa o fim de um processo em segundo plano, esse aviso é o sinal principal: espere por ele e use `HUB despertar --em +30m --nota "ver stage <slug>"` só como rede de segurança. Sem esse aviso no harness, agende o despertador e encerre o turno: com o terminal aberto pelo Estúdio, ele te acorda no fim do estágio e `HUB despertar --em +30m --nota "ver stage <slug>"` é só a rede de segurança; fora do Estúdio, use `HUB despertar --em +5m --nota "ver stage <slug>"`. Ao acordar, confira `HUB status <slug>` e, se o estágio ainda roda, agende de novo. Terminado, leia `HUB status <slug>` e a última linha JSON da saída, mande ao dono uma linha de progresso e siga a tabela da persona. Sem polling.
- **Build integrado:** rode `HUB guardar`. Ele põe no GitHub privado do dono uma cópia do que está em andamento (branches `copia/...`), sem tocar na base. Se vier `ok: false`, siga a demanda e diga o motivo ao dono numa linha, uma vez. Com `autonomia: "manual"`, só quando ele pedir.
- **Demanda com gerente (`adw: enxame`):** um `HUB stage <slug>` roda todas as fases: o aceite, o build e a revisão do gerente de cada uma, e a junção na demanda-mãe. Demora mais que um build comum, e é assim mesmo. Quem cutuca e relança dev de fase é o gerente, não você. As fases aparecem como `<slug>--f1`, `<slug>--f2`...: os runs ficam em `specs/<slug>--<fase>/runs/`, e uma orientação só para uma delas vai em `specs/<slug>--<fase>/orientacao.md` (a de `specs/<slug>/orientacao.md` vale para todas). `bloqueado: fase(s) parada(s) no enxame` diz qual parou e por quê: corrija o que é seu e rode `HUB retomar <slug>` na demanda-mãe. As fases que já entraram não repetem.
- **Chegou um `[agy-sdlc · alerta …]` no meio do estágio:** trate na hora, pela seção "Alertas do time" da persona (`HUB controle`, `HUB parar` + `HUB retomar`). Não espere o estágio acabar para agir num agente bloqueado ou travado.
- **`aguardando_aprovacao`:** siga o procedimento `aprovar`. O gate confere os critérios da SPEC, o verify, segredos e a rubrica do reviewer (`specs/<slug>/rubrica-revisao.md`); não rode revisão de código extra por cima do review do hub.
  - Passou: grave `specs/<slug>/aprovacao.md` e rode `HUB approve <slug> --rubrica specs/<slug>/aprovacao.md`.
  - Não passou: grave os gaps num JSON `[{ "dono": "dev-N", "descricao": "...", "evidencia": "arquivo:linha" }]` e rode `HUB reject <slug> --gaps <arq>`. Problema em `docs/arquitetura/`, em ADR ou na suíte de aceite tem `"dono": "arquiteto"` ou `"qualidade"`: o hub manda a quem escreve ali, não ao dev.
- **`bloqueado` / `esgotado`:**
  1. Diagnostique pelo `motivo_estado` e pelos `specs/<slug>/runs/<estagio>-<n>/*/` (`eventos.jsonl`, `resultado.json`, `prompt.md`).
  2. Corrija o que é seu: SPEC ou tarefa dentro do intent, `orientacao.md`, `team.json`.
  3. Depois `HUB retomar <slug> [--mais-tentativas 2] --motivo "<o que mudou>"`.
  4. Segundo bloqueio igual, ou caso da lista fechada: `HUB alerta --tipo escala --slug <slug> --texto "<motivo>"` e uma mensagem consolidada ao dono.
  5. **Teto de rodadas de revisão** (motivo "teto de rodadas"): é do dono. Mande a checklist aberta numa mensagem só e pare; não rode `retomar`.
- **`concluido`:**
  1. Rode `HUB memoria <slug>` e grave `notes/entrega-<slug>.md` na memória do projeto (ai-memory, quando o harness tiver o MCP) com o `workspace` e o `project` que ele devolve (o `project` do `.ai-memory.toml` do repositório; sem o TOML ele cai no nome da pasta e traz um aviso: repasse ao dono; nunca grave sem `project`). Conteúdo: o que foi entregue, tentativas, gaps corrigidos, placar do e2e e a branch.
  2. Mostre ao dono o resumo: branch `feat/<slug>`, commits, placar, cronograma e `docs/progress.md`.
  3. Entrega (merge na base):
     - **Modo ausente ligado com merge** (`HUB ausente --status`): rode `HUB entregar <slug>`. O dono autorizou por escrito; o hub confere os gates (todos os estágios aprovados, revisão depois do último build) e nunca faz merge em `main`/`master`. Se os gates falharem, resolva o que falta ou pare com `HUB ausente --parar --motivo "..."`.
     - **dono presente, autonomia do plano** (padrão; `team.json → autonomia: "plano"`): a SPEC aprovada por ele autoriza o plano inteiro, inclusive o merge na base. Rode `HUB entregar <slug>` sem perguntar. Se a base for `main`/`master`, o hub recusa: deixe uma linha de pendência e siga.
     - **Código já integrado por fora** (PR do projeto, merge à mão): não repita o `entregar`. Já na base, o hub registra sozinho (`ja_na_base`). Numa branch/PR fora da base: `HUB entregar <slug> --fora <branch|commit|#PR> --motivo "..."` (o hub confere que a ponta está na ref; área protegida, pausa e parada são do dono).
     - **`autonomia: "manual"`:** a entrega é do dono. Peça a ele para usar Estúdio → Freios → **Entregar como dono** (ou rodar `entregar <slug> --confirmado` no terminal dele). A política nega a você `entregar --confirmado` em qualquer modo.
  4. A demanda acabou. Achado novo que não bloqueia vai para `docs/bugs.md` ou `sugestoes.json`: o orquestrador nunca abre demanda nova sozinho com ele. Bloqueante de verdade: no máximo uma demanda de correção (intent com a linha `Corrige: <slug>`), depois o OK do dono. Se o `init` devolver `precisa_do_dono` ("rodadas de ajustes em série"), pare e peça o OK.
  5. A PR que o hub abre na entrega (`HUB entregar` num remoto GitHub) já leva no corpo da PR a `rubrica-revisao.md`. Você não abre PR nem faz push: nem `gh pr create` nem `git push` (a política do hub nega); a entrega é só `HUB entregar`, que faz o push e a PR com a rubrica no corpo. Antes da entrega, a cópia do que está em andamento é `HUB guardar`.
  6. Siga para a próxima SPEC aprovada sem pedir licença (`HUB autonomia --status` lista o que falta), uma demanda por vez, respeitando o "Depende de" do intent.

## Nunca
- Editar código nos worktrees dos agentes (a política barra) ou o `pipeline.json`.
- Rodar `stage` em primeiro plano: o estágio leva minutos e mata o turno.
- Pedir ao dono licença para o loop normal (fail → build) ou para seguir à próxima etapa ou demanda do plano. SPEC aprovada é autorização para o plano inteiro; ele só é chamado pela lista fechada.
