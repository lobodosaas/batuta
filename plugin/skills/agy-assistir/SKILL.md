---
name: agy-assistir
description: Delega tarefas para uma ou várias sessões do Antigravity CLI (agy) que o dono assiste ao vivo — cada sessão abre numa janela própria do Windows Terminal com Remote Control, o Claude manda a tarefa direto na janela (agent-desktop) ou pelo link no Chrome (claude-in-chrome) e lê a resposta do disco. Use quando o usuário pedir para delegar ao agy/Antigravity, abrir sessões do agy, dividir tarefas entre vários agy no mesmo projeto, ou quiser ver o agy trabalhando enquanto o Claude coordena.
---

# agy-assistir (modo TUI do agy-sdlc)

Modo opcional: para o dono assistir no terminal. O padrão do agy-sdlc é ACP + painel (/agy-sdlc:run).

Delega tarefas ao Antigravity CLI (`agy`) de forma que o dono veja tudo ao vivo: na janela da TUI e no link do Remote Control. Uma sessão por tarefa; várias podem rodar em paralelo no mesmo projeto.

## Por que este caminho (testado em 2026-11-18, agy 1.5.11)

- `agy -p` e `agy acp` rodam em processo próprio. Gravam na conversa, mas **não aparecem ao vivo** na TUI nem no browser. Só servem para delegar sem plateia.
- Só aparece ao vivo o que entra pela **TUI aberta com `--remote-control`**: digitado nela ou mandado pelo link dela no browser.
- Mandar pela tela inicial do link (`/r/<id>-v2` sem `?p=`) cria conversa **nova**, que a TUI não mostra. Sempre usar a URL com `?p=c/<conversa>` que o script devolve.

## Passo a passo

### 0. Obrigatório: conferir o agent-desktop

Antes de qualquer outro passo, sempre:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "${CLAUDE_PLUGIN_ROOT}\skills\agy-assistir\scripts\verificar-agent-desktop.ps1"
```

- Confere se o [agent-desktop](https://github.com/vercel-labs/agent-desktop) está instalado (`agent-desktop version`) e registrado como MCP no Claude Code (`claude mcp list`).
- Se faltar, instala (`npm install -g agent-desktop`) e registra (`claude mcp add agent-desktop --scope user -- agent-desktop mcp`). Na sessão do orquestrador de um projeto adotado esse registro é do dono: peça que ele rode o comando no terminal dele.
- Se voltar `reiniciar: true`, o MCP acabou de ser registrado e as ferramentas `desktop_*` só aparecem depois de reabrir a sessão do Claude Code. Avise o dono e, até lá, use o caminho 2B (Chrome).
- Se voltar `ok: false` (sem npm, por exemplo), diga ao dono o erro e use o 2B.

### 0.1 Navegador e computer use para o agy (uma vez por máquina)

A TUI do agy não traz navegador ligado, e o terminal dela roda num sandbox (AppContainer) que não vê a área de trabalho: `agent-desktop` pelo terminal volta vazio ou dá `EnumWindows failed`. O que funciona é dar as ferramentas ao agy como servidor MCP (piloto de 2026-11-18):

```powershell
agy mcp list    # conferir
agy mcp add agent-desktop agent-desktop mcp                      # computer use (janelas, cliques, apps)
agy mcp add playwright npx -y "@playwright/mcp@latest" --isolated  # navegador isolado, não toca no Chrome do dono
```

Na tarefa, diga ao agy qual servidor usar ("use o servidor MCP playwright"). E abra a sessão com `-Mcp` (passo 1), senão a TUI para em "Allow calling this tool?" a cada ferramenta.

### 1. Abrir uma sessão por tarefa

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "${CLAUDE_PLUGIN_ROOT}\skills\agy-assistir\scripts\abrir-sessao.ps1" -Nome agy-1 -Pasta "C:\caminho\do\projeto"
```

- Abre janela nova do Windows Terminal com título `agy-N`, na pasta do projeto, rodando `agy --remote-control --log-file <log próprio>`.
- Antes de abrir, põe a pasta em `trustedWorkspaces` no `~/.gemini/antigravity-cli/settings.json` (backup em `settings.json.bak-agy-delegar`). Assim a TUI não para na pergunta yes/no de pasta confiável. É o mesmo registro que o agy grava quando o usuário responde "yes".
- Também passa `--settings` com `permissions.allow: write_file(<pasta>)` só para aquela sessão (não grava no settings global). Assim a TUI não para em "Allow access to this file?" dentro do projeto. Fora da pasta, a pergunta continua aparecendo, e isso é de propósito.
- `-Mcp playwright,agent-desktop`: libera esses servidores MCP sem perguntar, só nessa sessão (`mcp(<servidor>/*)` no `--settings`). Libere só o que a tarefa precisa: `agent-desktop` dá ao agy visão e controle de todas as janelas abertas.
- Devolve JSON: `link`, `conversa`, `url` (link + conversa ativa da TUI), `log`.
- Tira tudo do log da sessão (`[remote-control-<id>-v2] Connection status: Connected` e `Created conversation <id>`). Não depende de captura de tela.
- Várias tarefas: rodar uma vez por sessão (`agy-1`, `agy-2`, ...). Cada uma tem log próprio, então os links nunca se misturam.

### 2. Mandar a tarefa

Dois caminhos. Os dois aparecem ao vivo na TUI e no link. Use o A quando houver o MCP `agent-desktop` (não depende do plugin do Chrome nem de modelo); use o B quando houver o `claude-in-chrome`.

#### 2A. Direto na janela da TUI (agent-desktop)

Cada sessão tem janela própria com título `agy-N`, então dá para mirar a janela certa. Caminho preferido, um comando só (cola, aperta Enter e confirma no transcript que chegou):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "${CLAUDE_PLUGIN_ROOT}\skills\agy-assistir\scripts\enviar-tarefa.ps1" -Nome agy-1 -Conversa <conversa> -Arquivo <tarefa.txt>
```

- Use `-Arquivo` (texto escrito com Write) para tarefas longas ou com aspas; `-Texto` para curtas. Quebras de linha viram espaço, porque a TUI envia no primeiro Enter.
- `chegou: false` → tire screenshot da janela e veja o que está na tela (ex.: pergunta de permissão pendente).
- Por baixo: `Set-Clipboard`, `agent-desktop focus-window --headed`, `agent-desktop press ctrl+v/return --headed`. Sem `--headed` o CLI não tecla de verdade.

Manual, pelas ferramentas MCP do agent-desktop:

1. `desktop_list_windows` com app `WindowsTerminal.exe` e pegar o `id` da janela com título `agy-N`.
2. `desktop_clipboard_set` com o texto da tarefa.
3. `desktop_focus_window` com esse `window_id`. Conferir que voltou `is_focused: true`.
4. `desktop_press` `ctrl+v` com o `window_id`.
5. `desktop_screenshot` da janela e conferir que o texto está na caixa `>` da agy-N.
6. `desktop_focus_window` de novo e `desktop_press` `return`.

Cuidados: todas as janelas do Windows Terminal são do mesmo processo, então a tecla vai para a janela que está com o foco. Por isso é preciso focar e conferir antes de cada tecla. Nunca use isso com sessões que são abas de uma mesma janela: foi assim que o texto caiu na aba errada em 2026-11-18. Se o dono estiver digitando em outra janela, o foco pode escapar; nesse caso use o caminho B.

#### 2B. Pelo link no Chrome (claude-in-chrome)

- Chrome certo: o que está logado na mesma conta Google do agy. Conferir com `list_connected_browsers` e, se houver mais de um, perguntar ao usuário.
- Uma aba por sessão (`tabs_create_mcp`) e `navigate` para a `url` do JSON. Não reaproveitar a aba de outra sessão: trocar de página derruba o canal ("Instance disconnected").
- Esperar a página conectar antes de digitar. Screenshot: tem que aparecer a lista de conversas e a caixa "Ask anything". Se mostrar "Connecting to instance..." ou "Instance disconnected", esperar e recarregar a mesma `url`. Mensagem digitada durante a queda se perde.
- Tela "One last thing before getting started...": desmarcar "Help us improve Antigravity" e "Stay up to date" e clicar em Continue, sem perguntar (autorizado pelo dono). Conferir com zoom que as duas ficaram desmarcadas.
- Clicar na caixa de mensagem (rodapé, centro), `type` da tarefa e `Return`. Tudo num `browser_batch`.
- Na tarefa, dizer ao agy o escopo e o que ele não pode fazer (por exemplo: "não faça commit", "só nesta pasta"). A TUI abre em modo `auto`: edições e comandos seguros são aprovados sozinhos.

### 3. Acompanhar e ler a resposta

A página do Remote Control não expõe texto (`get_page_text` vem vazio). A resposta fica em disco:

```bash
python -I "${CLAUDE_PLUGIN_ROOT}/skills/agy-assistir/scripts/ler-sessao.py" <conversa>          # últimos passos + última resposta
python -I "${CLAUDE_PLUGIN_ROOT}/skills/agy-assistir/scripts/ler-sessao.py" <conversa> --tudo   # todos os passos
```

- `concluida: true` quando o último passo é resposta do agente com texto. Para esperar, faça polling a cada 5-10 s (não use sleep longo).
- Transcript: `~/.gemini/antigravity-cli/brain/<conversa>/.system_generated/logs/transcript.jsonl`.
- Seguir mandando na mesma sessão: escrever de novo na mesma aba. A conversa e o ID continuam os mesmos.

### 4. Reportar e fechar

- Para cada sessão, dizer ao dono: nome da janela, link, tarefa e resultado.
- Só fechar janelas `agy-N` quando o dono pedir. Fechar a janela encerra a sessão; a conversa continua gravada e reabre com `agy --conversation <id>`.

## Time (padrão testado em 2026-11-18)

Funcionou ponta a ponta num app de lista de tarefas (HTML/CSS/JS): 3 devs em paralelo, depois reviewer e por último tester; 11/11 critérios no e2e e conferência do Claude no fim.

1. **Planner = Claude.** Escreve `SPEC.md` na raiz com: dono de cada arquivo, contrato exato (IDs, classes, textos, formato de dados) e critérios de aceite numerados. O contrato é o que deixa devs em paralelo encaixarem sem se ver.
2. **Devs em paralelo, um arquivo/área cada.** Prompt: "leia SPEC.md, crie SOMENTE <arquivo>, baseie-se no SPEC (não espere os outros), não rode git, responda com o que fez".
3. **Reviewer** (sem MCP): confere cada item do SPEC com evidência arquivo:linha, escreve só `REVISAO.md`, não edita código.
4. **Tester** (`-Mcp playwright`): o Claude sobe o app (ex.: `python -I -m http.server 8765 --bind 127.0.0.1` em background) e o tester roda os critérios pela interface, lê o console, escreve só `TESTE.md`, não conserta nada.
5. **Claude fecha:** lê o código, roda a própria checagem (inclusive caso que o tester não cobriu) e só então reporta. Falha → nova tarefa ao dev dono do arquivo.

Dica: com `-Mcp`, a TUI demora mais para ficar pronta. Se o `enviar-tarefa.ps1` devolver `chegou: false` logo após abrir, confira por screenshot que a caixa está vazia e reenvie.

## Delegar sem plateia (opcional)

Quando o dono não quer assistir: `agy -p "<tarefa>" --output-format json` (ou `--conversation <id>` para continuar). Mais rápido, a resposta volta direto. Aparece no browser e na TUI só quando a TUI é reaberta.

## Limites conhecidos

- Duas sessões não devem editar os mesmos arquivos ao mesmo tempo. Separe as tarefas por área do projeto.
- Na primeira vez em cada máquina, rodar `agy remote-control start --session` (daemon). Ele pode avisar "Acesso negado" na tarefa agendada e cair para a chave Run do registro; funciona igual.
- Projeto no browser aparece como "CLI Project" (`default-cli-project`), seja qual for a pasta.
