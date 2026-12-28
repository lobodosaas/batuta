# Procedimento: intent

Estágio 1. Entrevista o dono e grava `intent/<slug>.md` (problema, resultado, fora do escopo, restrições, critério de pronto). Gate humano: `Status: approved`. Nunca planeja nem implementa. Convenções em `README.md` desta pasta.

Entrada: `<slug> [descrição livre da demanda]`. O slug é a primeira palavra: kebab-case, `a-z0-9-`, no máximo 40 caracteres.

1. Leia o que já existe para não perguntar o óbvio: README, `docs/progress.md`, `intent/` anteriores e o código principal se for pequeno.
2. **Entrevista curta (grilling).** A técnica: desafie o pedido até ele ficar sem ambiguidade. Uma decisão por pergunta; cada pergunta traz as opções numeradas e a sua recomendação; o que o repo responde, responda você e diga a premissa assumida; aponte contradição entre o pedido e o que já existe. Pergunta ao dono vai no texto da resposta; pare o turno até ele responder. No máximo 4 perguntas por rodada e 2 rodadas. Pergunte só o que muda o plano:
   - qual é o resultado visível;
   - o que fica fora;
   - restrições de stack e dados;
   - como saber que ficou pronto;
   - se o app tem login: qual conta de teste o tester usa (ou o seed do projeto). Só o NOME das variáveis de ambiente, nunca a senha; anote em Restrições e, se faltar, peça ao dono: ele configura com `agy-hub conta-e2e` no terminal dele (o comando é do dono; você só lê com `HUB conta-e2e --status`).
3. Grave `intent/<slug>.md` a partir de `intent/TEMPLATE.md`, com `Status: draft`. Pedido que já entrou na base por fora, foi cancelado ou substituído leva `Status: delivered`, `cancelled` ou `superseded`: não volta como trabalho.
4. Mostre o intent ao dono e peça a aprovação. Só ele muda para `Status: approved`, ou diz "aprovado" e você grava.
5. Aprovado: próximo passo é o procedimento `plan` para este slug.
