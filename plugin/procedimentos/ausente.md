# Procedimento: ausente

Modo ausente: o dono vai sair da tela. O orquestrador segue sozinho, sem perguntar, e faz o merge na base quando a demanda passar em todos os gates (nunca em main/master). Convenções em `README.md` desta pasta.

Entrada: `[--sem-merge] [--permitir-main]`.

1. Rode `HUB ausente <entrada>`. Isso grava `.agy-sdlc/ausente.json`, que é a autorização escrita do dono.
2. Responda em até 4 linhas:
   - o modo está ligado desde quando;
   - merge automático: ligado ou desligado, e em qual base (a do `pipeline.json` de cada demanda, ou o `pr_base` do `team.json`). `main`/`master` só com `--permitir-main`;
   - as pendências que o hub listou, uma por linha.
3. Se houver pendência e você estiver no card Orquestrador do Estúdio (`AGY_SDLC_DENTRO_ESTUDIO=1`), comece agora pela primeira, seguindo o procedimento `run` para o slug. Fora do Estúdio, mande com `HUB orquestrar <slug>`.

Enquanto o modo estiver ligado, o plugin:
- não deixa o orquestrador parar com trabalho pendente (devolve a próxima ação);
- nega perguntas ao dono (decida pelo caminho seguro e registre em `docs/decisions.md`);
- põe a ordem de decidir sozinho em cada mensagem automática do Estúdio (é como OpenCode, Codex e Antigravity a recebem);
- com um estágio rodando, cobra o que falta uma vez e deixa você esperar: o fim do estágio te acorda;
- trata intent aprovado sem pipeline como pendência: o orquestrador escreve ou revisa a SPEC, aprova ele mesmo, roda `init` e conduz a demanda, uma por vez.

**Dúvida que o intent deixou em aberto é sua.** Escolha o que for mais seguro e fácil de desfazer, grave em `specs/<slug>/orientacao.md` como decisão provisória (o produto, os devs, o reviewer e o tester leem) e registre em `docs/decisions.md`. Não escreva a decisão no intent: arquivo versionado alterado na base barra a entrega. Um pedido que espera o dono não segura os outros.

Escala ao dono no modo ausente: perigo, segredo, cota, falta de acesso, teto de rodadas de revisão e rodadas em série. Nesses casos: `HUB alerta --tipo escala --texto "<motivo>"`, `HUB ausente --parar --motivo "<motivo>"` e pare. Fundação com pergunta fechada sem resposta vira pendência do dono; nenhum papel decide a divergência no lugar dele.

Para voltar: procedimento `presente`.
