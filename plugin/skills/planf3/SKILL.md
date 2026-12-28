---
name: planf3
description: Cria e mantém planos de engenharia em uma página HTML. Use para planejar, revisar, atualizar referências ou gerar imagens de uma demanda.
argument-hint: "[pedido] [questionable]"
---

# Planf3 — plano HTML

## Variáveis e destino

- `USER_PROMPT`: `$1`; se ausente, peça o pedido antes de prosseguir. `QUESTIONABLE`: `$2`, padrão `false`.
- Projeto adotado quando há `.agy-sdlc/team.json` na raiz. Resolva o slug com `agy-hub plano caminho <slug>` e use o mesmo caminho devolvido pelo hub.
- Em projeto adotado: `PLAN_FILE = docs/planos/<slug>/plano.html`; imagens em `docs/planos/<slug>/img/`, referenciadas como `<img src="img/<arquivo>.png">`.
- Fora de projeto adotado: `PLAN_FILE = specs/<slug>.html`.
- Leia `.agy-sdlc/team.json`: `planos.imagens` controla geração de imagens e, ausente, vale `false`.

## Regras de autoria

- Analise o pedido e explore o código, padrões, arquitetura e specs anteriores. Faça um único HTML autocontido, substitua cada `{{PLACEHOLDER}}` e remova marcadores `<!-- repeat -->`.
- **Um dono por arquivo.** Nenhum arquivo aparece em duas tarefas; junte tarefas quando necessário.
- **Contrato literal.** Escreva literalmente todo contrato que cruza fronteiras entre tarefas. Em cada item `<li data-id>`, mantenha `<code class="status">[]</code>` e seu próprio `<span class="evid" data-run="">` dentro do `<li>`, logo após o status.
- **Critério testável.** Cada critério de aceite tem ação e resultado observável. Critério que só o navegador confirma leva `data-por="e2e"` no `<li>` (A de tela): o tester o marca no e2e; os demais A são marcados pelo reviewer, com arquivo:linha. Quem marca nunca é o dono do item; as caixas são do hub e o `plano.html` não é editado à mão depois do `init`.
- **Stories do produto (demanda feature ou enxame).** Cada fase é uma story escrita pelo papel produto (`agy-hub plano stories <slug> --rodar`: o hub roda o produto). Todo `<li data-tipo="aceite">` dela declara a forma de prova em `data-prova="teste"` (teste de aceite automatizado) `data-prova="tela"` (conferência do tester na tela; o A de tela também leva `data-por="e2e"`) ou `data-prova="regressao"` (critério de preservação que já passa na base, como "os defaults continuam iguais": o teste dele fica em arquivo com "regressao" no nome, passa na base e continua verde no build; story só com regressão é recusada, cada story precisa de ao menos um critério que nasça vermelho). Fase sem aceite ou aceite sem `data-prova` é recusado no `plano gerar`. Toda fase de plano feature ou enxame é story (`data-story="título"` na fase é opcional, só o título); bug, docs e hotfix seguem livres.
- **Escopo do intent.** O que estiver fora do intent fica em “Não fazer”. É obrigatório conferir a visão em `VISION.md` antes de definir a solução; pare para esclarecer qualquer conflito com Objetivos, Fora do escopo ou Arquitetura.
- **Paralelo só se compensa.** Use 1–4 devs e junte tarefas pequenas.
- **Fases que andam juntas.** `data-tipo-demanda="enxame"` dá a cada fase um time e um gerente. Use com 3 ou mais fases independentes, ou 2 com mais de um dev em cada. Nele o limite de 1–4 devs vale por fase, os donos recomeçam do `dev-1` em cada uma, e fase que usa código que outra entrega leva `data-depende="N"` (a ADR do arquiteto sai antes de todas e não é dependência). O mesmo arquivo em duas fases só quando não há como separar: o gerente resolve o conflito.
- **Área protegida avisa antes.** Informe que a entrega precisa do dono para arquivos protegidos.
- **Verify real.** Defina o verify do projeto, incluindo testes/build aplicáveis.
- **Consumidores do contrato com dono.** Liste consumidores desses contratos e o dono de cada consumidor.
- O modelo HTML pode manter a estrutura da referência `disler/planf3`; traduza o texto do plano para pt-br.
- Preserve identidade visual profissional e mínima entre CSS e imagens. Cada imagem ilustra uma ou duas ideias, com menos de 10 conjuntos de palavras.
- Mantenha o cabeçalho de metadados (`created`, `modified`, `commits`, `agent`, `session`, referências): listas recebem apenas novos valores anexados; nunca remova nem substitua valores. `created` é fixo.
- Se `QUESTIONABLE` for verdadeiro, exponha dúvidas, premissas e riscos numa seção expansível; não decida em silêncio.
- O plano permite que outra pessoa implemente: inclua arquivos relevantes, fases ordenadas, ações específicas, estratégia de teste e comandos de validação.
- Demanda pequena recebe plano curto: 1 fase, 1 dev, até 6 critérios e sem imagem.
- Na criação, mantenha sempre os slots de imagem comentados com o assunto pretendido. Com `planos.imagens: false` ou ausente, deixe-os comentados e não execute o workflow de imagem; com `true`, o workflow pode preencher esses mesmos slots.
- Com `planos.imagens: true`, o workflow requer `uv` e `OPENAI_API_KEY`. Sem chave, deixe o plano sem diagramas e registre essa ausência numa linha; não exponha o valor da chave.
- O workflow `entregue-ao-hub` substitui Build Plan: o time executa pelo agy-hub, que atualiza estados e marca caixas. A skill nunca marca caixa.

## Escolha do workflow

Leia e siga um workflow por inteiro antes de agir:

| Pedido | Workflow |
| --- | --- |
| Planejar trabalho novo sem plano existente | `workflows/create-plan.md` |
| Alterar ou estender plano existente | `workflows/update-plan.md` |
| Atualizar metadados ou referências recíprocas | `workflows/update-references.md` |
| Gerar, preencher ou substituir imagens | `workflows/image-generation.md` (subworkflow) |
| Implementar plano aprovado | `workflows/entregue-ao-hub.md` |

Não existe workflow `build-plan.md`: execução e marcação de caixas pertencem ao hub.

## Escolha do modelo

Use `modelos/curto.html` para até 1 dev e cerca de 300 linhas de mudança. Use `modelos/faseado.html` para o restante. Substitua os exemplos mantendo os marcadores do contrato do plano.

## Modelo HTML

Produza HTML completo, com `<html lang="pt-BR">`, `<meta charset="UTF-8">`, um bloco `<style>` e sem CSS ou scripts externos. Inclua:

- Cabeçalho com título e metadados expansíveis.
- Objetivo, problema e solução, com slots de imagem comentados em todos os planos, inclusive quando a geração está desabilitada.
- Arquivos existentes/novos e justificativa.
- Fases e tarefas ordenadas, iniciadas com `[ ]`; a tarefa final de cada fase é estratégia de teste com comandos e o que provam.
- Validação global; dúvidas expansíveis somente quando `QUESTIONABLE` for verdadeiro; notas e histórico de alterações append-only.
- CSS para leitura confortável, responsividade e identidade visual coerente com as imagens.

O hub é a fonte dos estados: não altere caixas do plano durante a execução. Preserve conteúdo e metadados ao atualizar; registre alterações no histórico.
