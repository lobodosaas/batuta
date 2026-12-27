# Procedimento: estudio

Abre o Estúdio do time (localhost), a porta de entrada do agy-sdlc. O card Orquestrador roda o orquestrador no harness escolhido e os agentes aparecem como cards arrastáveis com fios ao vivo. Não abre sozinho: este procedimento abre, reabre, para ou cria um atalho na Área de Trabalho. Convenções em `README.md` desta pasta.

O hook de início de sessão garante um Estúdio por projeto, reaproveitando o que já está no ar, e passa o link a você. A regra é entregar esse link ao dono na primeira resposta.

Entrada `[--abrir] [--parar] [--atalho] [--port N]`:
- **Sem argumento ou `--abrir`:** rode `HUB estudio --detach <entrada>` e entregue o `url` do JSON. Com `--abrir`, o navegador abre direto.
- **`--parar`:** encerra o Estúdio do projeto, junto com o orquestrador que estiver no card.
- **`--atalho`:** cria `Estudio agy - <projeto>.cmd` na Área de Trabalho (Windows). Um duplo clique sobe o Estúdio e abre o navegador, para quem não usa terminal. Depois de atualizar o plugin, rode de novo, porque o atalho aponta para a versão atual.

Se o JSON disser que faltam dependências, rode `HUB doctor --fix`.

O link leva um token de acesso local, porque o terminal do orquestrador é um shell de verdade. Entregue só ao dono, nunca em arquivo, commit ou serviço externo.

Para desligar o início automático num projeto: `team.json` → `"estudio": { "auto": false }`.
