# Changelog

Formato: [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/). Versões: [SemVer](https://semver.org/lang/pt-BR/). Cada versão tem uma tag `vX.Y.Z` na `main`.

## [Não lançado]

### Adicionado
- **O orquestrador no OpenCode também tem nível de esforço.** O painel Time mostrava "fixo" mesmo em modelo que aceita até max. Agora oferece os níveis do modelo escolhido. Trocar o modelo ou o nível passa a valer também na conversa retomada, que antes ficava no modelo com que nasceu. A lista começa pelos modelos do OpenCode, e o painel ficou mais largo para não cortar o nome.
- **A lista de modelos mostra até onde vai o thinking de cada um.** No painel Time, o modelo aparece como "GPT-6.3 Astra · até max", ou "thinking fixo" quando não há níveis. Quando dois Estúdios abriam juntos, a leitura do OpenCode podia falhar, e a lista ficava sem nomes e com os mesmos níveis para todos; agora o Estúdio tenta de novo e não guarda a lista incompleta.
- **Modo livre: o dono deixa o orquestrador mexer no código.** Quando uma demanda entrava na base e outra precisava recebê-la, com conflito, nenhum papel podia fazer a junção, e o orquestrador pedia ao dono para colar comandos. Agora há um liga e desliga na barra de cima do Estúdio, no painel Time ou por `autonomia --livre sim`: ligado, ele escreve no código, nos testes e nas pastas do time e resolve sozinho. A revisão antes da entrega continua. Push, segredos, freios e o próprio botão seguem com o dono. Vem desligado.
- **O orquestrador guarda no GitHub o que está em andamento.** Ele era barrado e pedia ao dono para colar um `git push`; até lá, o código ficava só no PC. Agora `agy-hub guardar` envia uma cópia para branches `copia/...`, só em repositório privado do dono. Não mexe na `main`, não sobrescreve cópia antiga e deixa de fora a parte que tiver chave secreta. O `git push` direto segue barrado.
- **Página Erros no portal.** Junta o que deu problema em todos os projetos da máquina e mostra do mais repetido ao menos repetido: ferramenta que falhou, trava que barrou, IA que caiu ou não abriu, trabalho que parou. Cada item abre com os projetos, os casos mais recentes e o motivo. O comando `agy-hub erros` devolve o mesmo para um projeto; `--todos` é só do dono.
- **A prova automática de projeto novo confere mais.** Além dos testes do app, o `adopt` inclui os tipos do TypeScript mesmo sem script de typecheck, e os testes Deno de `supabase/tests`. Antes, erro desses dois tipos passava pelo build e pela revisão e só aparecia na aprovação. Projeto já adotado não muda sozinho.
- **Projeto novo já nasce com a IA que você escolheu.** Um arquivo desta máquina, `~/.agy-sdlc/padrao-time.json`, guarda a ferramenta e o modelo de cada papel, e todo projeto adotado dali em diante recebe essa escolha. Projeto que já existe não muda. Sem o arquivo, vale o padrão de fábrica.
- **Celular Android e APK para o time inteiro, em qualquer IA.** Em projeto Android basta ligar o cabo: o hub mantém o servidor do `adb` aberto (a sandbox do Codex não vê o USB), diz a dev, testador, qualidade e reviewer que aparelho há e como usá-lo, e deixa todos gerarem e instalarem o APK. O acesso é total, inclusive desinstalar e limpar. O testador prova no celular o critério de tela que o navegador não alcança. Orquestrador sem terminal (OpenCode, Antigravity) passa a tarefa ao time.
- **O orquestrador volta sozinho.** Se estava aberto quando o Estúdio reiniciou (atualização, PC reiniciado), reabre na mesma conversa, sem mandar mensagem. O que o dono fechou fica fechado.
- **Começar o orquestrador com qualquer IA, num clique.** O cartão mostra Claude Code, Codex, Antigravity e OpenCode, cada um com o modelo que o dono escolheu. Antes a troca era só no painel Time.
- **Os modelos aparecem com o nome que a ferramenta mostra.** "DeepSeek V4.1 Flash 1214" no lugar de `opencode-go/deepseek-v4.1-flash`, no painel Time, nos cards e na troca de modelo. A lista e os níveis de esforço do OpenCode 2.6 voltam a ser lidos dele, e a do Claude Code traz os modelos com versão.
- **O testador alcança a API de que o app depende.** O navegador dele só chegava ao app. O dono lista os endereços em `e2e.origens` do `team.json` (https, sem curinga).
- **O dono pode liberar a entrega em `main`.** `autonomia --modo escura --permitir-main`, no terminal dele; `--sem-main` desfaz. Sem isso, nada muda: a fábrica não entrega em `main` nem `master`. Com a liberação, a entrega em repositório do GitHub é só por PR.
- **O gerente entra em demanda grande.** Ele só trabalhava em demanda dividida em fases paralelas, e nada criava essas fases: o hub não as gerava, e o procedimento proibia escrever a SPEC à mão. Agora o plano marcado como `enxame` dá a cada fase um time e um gerente, com o teste de aceite dela, e o hub avisa o orquestrador quando as fases de um plano comum poderiam andar juntas. Na tela, a qualidade e o produto aparecem dentro da fase.
- **Na fundação, o time pode decidir as divergências sozinho.** O botão **Deixar o time decidir** põe produto, arquiteto e qualidade para votar em cada ponto; o hub apura e anota em `docs/fundacao/debate.md` quem votou em quê e por quê. Só o dono liga isso, e a aprovação final continua dele.
- **OpenCode 2 como orquestrador.** No painel Time dá para escolher o OpenCode para o orquestrador e para a reserva. Ele abre no card sem shell: fala com o hub pelas ferramentas do canal, lê e procura arquivos do projeto e grava só onde o papel deixa. Cada ação pede permissão ao Estúdio antes de rodar, e a resposta vem da mesma política do Claude Code e do Codex. Se alguém liberar uma ação por fora (na tela do OpenCode ou pela API dele), o orquestrador fecha e avisa. Ele não grava na pasta do hub (`.agy-sdlc/`) e usa só o canal do hub como servidor MCP, sem o navegador do projeto. No Linux a senha do servidor do OpenCode não fica mais no ambiente dos processos, onde outro processo do mesmo usuário a lia: vai por um descritor e o processo fica fechado para leitura. Isso pede um compilador C (`cc`, `gcc` ou `clang`); sem ele o orquestrador OpenCode não abre.
- **O orquestrador pode usar os MCPs que o dono liberar.** Em `team.json`, `mcp.orquestrador` lista os servidores remotos (por URL) que o orquestrador recebe além do canal do hub, como a memória do projeto e o gerenciador de issues. Vale para Claude Code, Codex e OpenCode. Servidor local, endereço desta máquina e os nomes `batuta` e `navegador` não entram por essa lista. O dono confere o endereço de cada servidor com `mcp --aprovar-orquestrador` e aprova um por um (`mcp --aprovar-orquestrador <nome> --marca <marca>`); se o endereço mudar depois, o servidor sai até nova aprovação.

### Corrigido
- **Recomeçar do zero não desfaz mais a junção com a base.** Depois de reprovações seguidas o hub voltava a um ponto antigo e juntava a base de novo; com conflito, a junção já feita se perdia e a demanda bloqueava. Agora ele volta ao que estava pronto e segue pela correção.
- **Código só vai para o GitHub de verdade.** A entrega e a cópia conferiam o nome `github.com` em qualquer ponto do endereço, e `https://outro-servidor/github.com/dono/repo` passava. Agora o servidor tem de ser o próprio GitHub.
- **Com o dono fora, o orquestrador decide a dúvida em vez de esperar.** No OpenCode a instrução mandava perguntar e parar, sem exceção. Agora toda mensagem automática leva a ordem de decidir pelo que é mais fácil de desfazer e registrar, e a decisão chega ao time pela orientação da demanda.
- **O OpenCode como orquestrador consegue ler o manual do Batuta.** Ele pede licença para a pasta antes de ler o arquivo, e esse pedido era barrado: trabalhava sem os procedimentos nem o modelo do plano. Só a leitura foi liberada, e só nessas pastas.
- **O modo ausente não desiste mais enquanto o time trabalha.** Com um estágio rodando, o que falta em outro pedido é cobrado uma vez. Antes, oito respostas "aguardando" em poucos segundos contavam como falta de progresso.
- **Dá para planejar o próximo pedido com outro rodando.** O plano e `docs/decisions.md` eram barrados como se fossem código do produto.
- **Plano sem as caixas do contrato é completado na hora.** O erro só aparecia na aprovação, com a demanda pronta.
- **README sem exemplo não reprova mais projeto sem tela.** O testador só roda o exemplo se houver um. E o revisor pode dizer que um achado do testador está fora da SPEC: vira sugestão ao dono e não volta ao dev.
- **O agente não é mais barrado ao usar a própria pasta de rascunho.** Cada agente ganha a sua, fora do projeto, onde grava, lê e apaga; no Claude Code ela vira a pasta que ele mesmo manda o modelo usar. O rascunho de outra sessão e apagar qualquer coisa fora dela seguem barrados.
- **O revisor guarda saída no rascunho.** `git diff > arquivo` era barrado porque ele só lê. No código e fora do rascunho, continua sem gravar.
- **O testador roda o aceite e anota o resultado no mesmo comando.** Parênteses, `nohup`, `nice`, `--outputFile` e `echo $? >> log` faziam a trava achar que ele mexia nos testes.
- **Ler o plano junto com outros arquivos passa também em laço `for`, com `sed` ou com `{a,b}`.** Gravar nele segue só pelo hub.
- **Três comandos que passavam pela trava sem ela ver foram fechados.** `find … -delete`, `git diff --output=` no plano e `jest --outputFile=` dentro da pasta do aceite.
- **Ferramenta que falha no Claude Code agora fica registrada.** Ele avisa a falha num evento próprio, que o hub não escutava: nenhuma aparecia no card nem no histórico. Vale para o time e para o orquestrador.
- **O registro guarda por que a ferramenta falhou.** No OpenCode ficava só o nome (`read`, `edit`), sem o motivo nem o arquivo. A recusa da trava também passa a guardar o motivo, quando há um.
- **O `adopt` não escolhe mais o gerenciador de pacotes por um lockfile velho.** Com `bun.lock` e `package-lock.json` no projeto, vale o que mudou por último no git. Pelo antigo, o preparo do worktree falhava na primeira demanda.
- **O testador no Antigravity 1.6.5 não trava mais ao abrir o app.** Essa versão pergunta "Allow access to this URL?" mesmo com o Playwright liberado. O endereço do app do teste, e os que o dono lista em `e2e.origens`, já vão liberados, com a porta; qualquer outro o hub recusa e explica ao agente.
- **Recusa no Antigravity 1.6.5 não deixa mais o agente parado.** O log dele deixou de registrar a recusa por Esc, e o hub achava que a pergunta seguia aberta, até para comando proibido.
- **Trocar a ferramenta de um agente parado numa pergunta vale na hora.** O pedido ficava na fila, atrás de mensagens que não podiam ser entregues, e o hub respondia "ok". A mensagem que vai esperar agora diz que espera.
- **Trocar a ferramenta do testador não derruba mais o app do teste.** A limpeza do fim da sessão encerrava o app junto com o que o agente deixou aberto.
- **O card mostra a sessão relançada.** Ele ficava preso à que acabou, com "sessão encerrada", enquanto a nova esperava uma resposta.
- **A tela de MCPs entende a configuração do OpenCode 2.** Mostrava `servers` e `timeout` como se fossem servidores e não via os de verdade. Adicionar e remover também passam a mexer no lugar certo.
- **Caminho com espaço escrito com barra (`Área\ de\ trabalho`) não é mais lido pela metade.** O agente era barrado ao abrir arquivo do próprio projeto, como o log de testes que o hub manda ler.
- **O testador não desiste mais do shell por uma recusa.** O `saude` que o pedido manda rodar era barrado junto de outro comando, e o aviso dizia que o shell só servia para leitura, quando a suíte de testes é liberada.
- **O teste no app não trava mais a fase por critério que a tela não alcança.** O pedido ao testador exigia tudo pela interface, mesmo o que o plano prova por teste (GPS, regra sem tela, app atrás de login). Agora ele roda o teste desses e diz que foi por execução; o que é de tela segue só pela tela.
- **O testador guarda o log do Jest com prazo e opções comuns.** `timeout 500 npx jest --runInBand` era barrado; as opções que gravam ou carregam arquivo seguem barradas.
- **Agente em OpenCode não abre mais os seus MCPs pessoais.** O OpenCode 2 mudou onde guarda os servidores e passou a ignorar o desligamento que o Batuta mandava. Cada agente subia todos, sem poder usar nenhum, e gastava centenas de MB à toa.
- **A qualidade não é mais barrada ao gravar o próprio teste.** Código como `=>(` dentro do arquivo, ou entre aspas, era lido como comando do shell. O que o shell roda de verdade segue barrado.
- **Qualidade, produto e arquiteto aparecem na lista de sessões enquanto trabalham.** Eles trabalham no card fixo do time, e a lista só olhava os outros. Por OpenCode e Antigravity, o card dizia "parado" durante o aceite inteiro.
- **As horas nos cards seguem o relógio da máquina.** Saíam em UTC, três horas a mais no Brasil.
- **No terminal do Codex, `HUB status` não diz mais que o estágio parou enquanto ele roda.** A sandbox do Codex não enxerga os processos de fora, e o hub sugeria iniciar de novo o que já estava rodando.
- **`hub_plano resultado` mostra também o que rodou pelo terminal.** Antes o aviso de fim mandava ler ali e a resposta era que nada tinha rodado.
- **Conferência de plano pulada não aparece mais como aprovação do arquiteto.** Sem `arquitetura.json`, o aviso diz que ela foi pulada.
- **O despertador que só esperava um estágio sai quando o aviso do fim chega.** Só saía se a nota fosse exatamente `ver stage <slug>`; agora vale qualquer texto, e o que ele anotou vai no aviso.
- **O `doctor` não diz mais que o OpenCode não está instalado quando ele só não consegue abrir.** Mostra o erro de verdade e, na sandbox do Codex, reconhece o programa.
- **Teste de aceite que passa no Jest não é mais lido como falha.** O hub procurava o nome do arquivo na saída, e o Jest cita também os que passaram: o teste de regressão era reprovado, e um teste novo que já nascia verde contava como vermelho. Agora vale o `PASS`/`FAIL` de cada arquivo.
- **A conversa do orquestrador reaberta fora do Estúdio não é mais travada.** Aberta em outro terminal, ela repetia as configurações do Estúdio e seguia barrando comandos do dono. Agora a trava só age dentro do Estúdio.
- **Guardar um valor numa variável não barra mais o comando seguinte.** `z=caminho; comando` era lido como variável na frente do comando. Seguem barradas `VAR=x comando`, as que mudam a execução (`PATH`, `PAGER`, `GIT_*`...) e a variável usada no próprio comando.
- **Os agentes não são mais barrados em leitura comum.** O reviewer abre o worktree que fica ao lado do projeto. Claude Code e OpenCode leem a saída longa que eles mesmos guardaram (no OpenCode, a recusa derrubava a sessão). Ler o plano junto de outro comando, `>` dentro de aspas, log da suíte de aceite na pasta do tester e `git merge-base` passam. De 1.174 pedidos reais, os barrados caíram de 95 para 35.
- **Gravação por `node -e`, `python3 -` e `git diff --output` conta como gravação.** O reviewer e a pasta da suíte de aceite estavam sem essa trava.
- **A proteção do orquestrador julga cada comando, não a linha inteira.** Numa linha com vários comandos, um pedaço de leitura era barrado pelo que estava ao lado, ou por um `>` dentro de aspas. De 937 comandos reais de orquestradores, os barrados caíram de 44 para 11. Quando algo do shell pode passar de um comando ao outro (variável, alias, função, laço), vale a linha inteira, como antes.
- **A tela não congela mais quando o Estúdio reinicia.** O portal respondia 503 por um instante e a página desistia de reconectar: o terminal seguia, mas os cards ficavam com o estado antigo.
- **Os agentes aparecem na tela sem clicar em Reorganizar.** A coluna dos devs nascia dentro do card do orquestrador, e a demanda nova herdava lugares da anterior. A tela também afasta sozinha quando eles ficariam fora da vista.
- **Demanda que começa depois da sua escolha aparece na hora.** Abrir uma demanda na mão prendia a tela nela por 15 minutos, mesmo com outra começando.
- **Ler `intent/` ou o `pipeline.json` ao lado de outro comando não é mais negado.** A regra juntava partes sem relação (`git log --grep="Merge"; head intent/x.md`); agora vale o que cada parte faz, e na dúvida segue negando.
- **`jq '{a,b}'`, `grep 'a|b'` e `sed -n '10,14p'` leem a `.agy-sdlc` e o `VISION.md`.** O separador de dentro das aspas não divide mais o comando. Opção com aspas no meio (`rg --p"re"`), que executava um programa, agora é negada.
- **O esforço do Codex vai pelo caminho novo dele.** O 0.180 avisa que `-c model_reasoning_effort` está de saída; agora é um perfil por nível. Codex mais velho segue no antigo.
- **Mensagem para o Codex não some com a janela de avisos aberta.** O Estúdio a fecha antes de enviar.
- **Antigravity como orquestrador grava o modelo com o nível.** O painel Time oferecia só o modelo base, sem o nível que o agy exige.
- **Pedido já entregue não volta como trabalho.** Intent com `Status: delivered`, `cancelled` ou `superseded` aparecia como rascunho, e na fábrica escura seria refeito.
- **O navegador do time abre em desktop com Wayland.** A tela virtual herdava `WAYLAND_DISPLAY`, e o x11vnc saía na hora.
- **O doctor acusa o plugin `agy-sdlc` desligado no agy.** O time abria sem persona e nada dizia por quê; `doctor --fix` religa.
- **A base local não fica mais para trás do GitHub em silêncio.** O que o hub e o orquestrador deixam na pasta (planejamento, histórico) não barra mais a atualização, e ela também roda antes de cada demanda nova. Quando não dá, o motivo aparece na entrega e na abertura.
- **Cada teste de tela usa uma porta só dele.** Duas demandas usavam a mesma, e com ela ocupada o testador abria o app errado ou um que sumia no meio do teste.
- **Demandas em paralelo não ficam mais paradas esperando o orquestrador.** O limite de 6 avisos em 10 minutos também contava o fim de cada estágio.
- **Mensagem para o OpenCode no comando entra na hora.** O Estúdio esperava 90 segundos a tela dele parar, e ela tem animação. Depois de cada turno, ainda o dava como ocupado por até 1 minuto.
- **A decisão que o orquestrador anota não trava mais a próxima entrega.** O hub commita `docs/decisions.md` na base ao abrir e ao entregar a demanda.
- **Demandas em paralelo não brigam mais pelo histórico.** Progresso, decisões, erros e cronograma juntam os dois lados na entrega.
- **Na entrega por PR, a base local acompanha o GitHub mesmo com arquivo solto na pasta.** Antes ela ficava velha, e a demanda seguinte nascia dela. O arquivo do dono não é tocado.
- **Com o OpenCode no comando, o time abre como com os outros.** O OpenCode repassava ao hub o que era só dele: a biblioteca de isolamento, que impede o Codex e o navegador de abrirem a caixa isolada, e a configuração com o canal do orquestrador.
- **Em demanda com gerente, o teste de aceite vale como o hub o provou na fase.** Mudança feita nele depois disso é acusada na conferência, e o dev pode contestá-lo também na demanda-mãe.
- **Sugestão do revisor com a palavra "dos" não reprova mais a demanda.** O hub procurava a sigla DoS sem diferenciar maiúsculas e a confundia com o "dos" do português.
- **Em demanda com gerente, o teste de aceite que a revisão final reprova volta à qualidade.** A demanda-mãe não tinha essa etapa, e o conserto caía no dev, que não pode mexer nele.
- **Com o agy no comando, o time inteiro abre.** O hub herdava a pasta pessoal isolada do agy, e o OpenCode não era encontrado.
- **A orientação do orquestrador chega às fases e ao gerente.** A que ele escrevia na demanda-mãe não era lida por ninguém.
- **O número da caixa de entrada conta só o que espera você.** Sugestões, amostras de entrega e resumos somavam junto, e a bolinha vermelha nunca apagava. Agora ficam no fim da lista, com o título "Opcional".
- **O gerente e o revisor não reprovam mais o que o hub e a qualidade põem na branch.** A SPEC da fase e o teste de aceite eram lidos como arquivo fora do pedido.
- **Na fábrica escura e no modo ausente, o plano passa pelo produto e pelo arquiteto.** A instrução ainda mandava escrever a SPEC à mão.
- **O orquestrador sem shell aprova pelo plano.** Ele editava a SPEC gerada para pôr o `approved`; agora o hub recusa e diz onde marcar.
- **Codex, agy e OpenCode no comando não ficam parados na fase de plano.** O hub já os acordava no fim de cada estágio; agora também quando o produto entrega as stories e quando o arquiteto termina a conferência.
- **A recusa do plano sem ADR diz que falta o nome do arquivo.** O texto falava em "arquivo em docs/adr/", e a pasta era o que vinha.
- **Falha de ambiente não prende mais a demanda.** O hub perguntava pela saúde do app antes de repetir o estágio, mas o app só fica de pé no e2e: a espera nunca acabava, até bloquear. Agora repete, até 3 vezes, e só espera a máquina livre quando o estágio roda a suíte.
- **O gerente consegue acompanhar a fase quando o Batuta ou o projeto fica numa pasta com espaço no nome** (como `Área de trabalho`). O comando dele era negado, e a fase seguia sem ninguém para cutucar dev parado. O comando de saúde do app, do testador, tinha a mesma falha e nem trazia o caminho.
- **A demanda com gerente é entregue sem conflito falso.** O hub não reconhecia como dele a SPEC e as tarefas que grava para cada fase.
- **O documentador recebe os registros de cada fase.** Na demanda com gerente ele só via os da demanda-mãe, não achava o build e parava.
- **O procedimento diz como conduzir uma demanda com gerente**, onde ficam os registros de cada fase e como retomar quando uma para.
- **A prova do teste de aceite não congela mais o hub.** Ela instala dependências e roda a suíte; com várias fases no mesmo processo, os outros agentes ficavam sem resposta até ela acabar.
- **`docs/bugs.md` do projeto não registra mais queda que não houve.** Um agente que tinha um comando negado, corrigia e entregava na mesma conversa aparecia como se tivesse caído.
- **A qualidade recebe a pasta dos testes por extenso.** No OpenCode ela gravava na cópia errada do projeto, era negada e refazia.
- **O arquiteto não deixa passar plano com tarefa escondida.** O texto dentro da marca de aprovação da fase não entrava na conferência.
- **A revisão devolve cada problema a quem pode escrever o arquivo.** Um problema em `docs/arquitetura/`, nas ADRs ou na suíte de aceite ia para o dev, que é proibido de mexer ali: ele bloqueava e a demanda parava. Agora vai ao arquiteto ou à qualidade, o hub confere de novo e volta à revisão, sem acordar o dev à toa.
- **O hub confere a entrega do arquiteto na hora.** JSON inválido ou mudado sem ADR só aparecia no build, de novo na mão do dev. Agora volta ao arquiteto, até 3 rodadas.
- **Recomeçar do zero não apaga mais a decisão do arquiteto nem o teste da qualidade.** Só o código do dev vai fora, e reprovação que não era dele não conta para isso.
- **A SPEC lista a tarefa do arquiteto.** Ela só trazia as dos devs, e a revisão reprovava a mudança na arquitetura como fora do pedido.
- **A orientação do orquestrador chega ao dev que retoma a conversa.** Só a sessão nova a recebia.
- **Abrir o Codex não depende mais de um Enter dar certo.** Quando ele chegava com a tela ainda sendo desenhada, o texto ficava parado na caixa e o hub esperava 90 segundos para tentar de novo.
- **Função ou tela nova não vira mais mudança de arquitetura.** O arquiteto desenhava um módulo por arquivo e pedia uma ADR a cada função, e mexer na arquitetura sempre espera o dono. A fundação agora pede módulos por camada ou área e recusa um por arquivo, e o arquiteto sabe o que é (e o que não é) mudança de estrutura.
- **O produto pode usar a prova `regressao`.** O plano aceitava os três tipos, mas a entrega das stories só aceitava `teste` e `tela`: em projeto com código, o critério de "continua igual" era recusado.
- **A conferência do arquiteto só vale com veredito dado, sobre o texto que ele leu.** Marcar as fases do plano como aprovadas não pede outra conferência, e o laço abre a demanda assim que ela é feita.
- **A parada geral, a pausa e os limites do dia valem também para o produto e o arquiteto na fase de plano.**
- **`doctor --repo` confere o projeto pedido**, não a pasta de onde o comando foi chamado.
- **O orquestrador sem shell (agy e OpenCode) consegue conduzir uma função nova.** Ele não tinha como chamar o produto, gerar a SPEC nem pedir a conferência do arquiteto. A ferramenta nova `hub_plano` faz os três.
- **O arquiteto confere todo plano de função nova.** O procedimento mandava, mas nada cobrava, e o orquestrador ia do plano direto para a obra. Em projeto com `arquitetura.json`, o `init` de `feature` e `enxame` agora recusa plano que o arquiteto não conferiu, ou que mudou depois da conferência.
- **A fundação não protege mais o código inteiro.** O arquiteto listava `src/**` e os testes como área protegida, e aí toda entrega parava esperando o dono. O hub agora recusa área que cobre o código em que o time trabalha e explica ao papel o que ela causa.
- **Um agente não lê mais arquivo de fora do projeto pelo shell.** A ferramenta de leitura já era limitada, mas `cat ~/outro-projeto/.env` passava, e o Codex lê quase tudo assim. Agora vale a mesma área nos dois caminhos.
- **Os agentes não alcançam mais os segredos da pasta do hub por curinga ou busca** (`cat ~/.agy-sdlc/m*`, `grep -r`): na pasta do hub na casa do usuário só passa arquivo com o caminho por extenso, e os que guardam token ou chave seguem negados.
- **"Aguardando você" só acende quando há algo seu.** Acendia sempre que o orquestrador ficava quieto, até com a caixa de entrada vazia. Agora precisa haver demanda em aberto, algo do dono parado ou uma pergunta na última fala dele.
- **Servidor MCP adicionado no menu Apps fica só no Batuta.** Antes ia para a configuração geral do Claude Code, do agy e do OpenCode e aparecia fora dele. Quem quiser pode marcar também um motor. Os que já estavam nos motores continuam lá. Papel no agy que usa um servidor só do Batuta roda sem terminal, porque o terminal do agy só lê a lista geral.
- **O hub percebe na hora que o Codex e o Claude Code terminaram.** Ele lia a tela do terminal, onde o aviso antigo de "trabalhando" às vezes ficava no fim do texto, e o estágio só andava com a cutucada, 8 minutos depois. Agora vale o aviso de fim de turno que os dois mandam.
- **Produto, arquiteto e qualidade aparecem trabalhando no card.** Na fundação e no plano eles rodavam sem terminal e o card dizia "parado". Agora Claude Code e Codex abrem no terminal do card do papel, como nas demandas. Com agy e OpenCode o card mostra que está trabalhando, sem terminal.
- **O Batuta não interfere mais nas conversas do Claude Code fora do Estúdio.** O plugin tratava qualquer conversa aberta na pasta de um projeto como se fosse a do orquestrador: injetava as regras do time, abria o Estúdio e negava comandos do dono, como o `git push`. Agora regras e travas valem só no card Orquestrador. O Estúdio deixa de abrir sozinho: use `/agy-sdlc:estudio` (`estudio.auto` do `team.json` não tem mais efeito).
- **O terminal de um agente aparece inteiro no card.** A gravação era redesenhada na largura do card, menor que a do terminal em que o agente trabalhou: o texto saía cortado, com letras empilhadas na borda. Agora cada trecho é desenhado na largura em que foi feito e só depois se ajusta ao card.
- **O Codex tem o próprio avatar na lista de sessões.** Aparecia com o do hub.
- **Uma revisão aprovada não vira mais reprovação por um item sem status.** O hub aceitava a entrega e depois contava o item como falha: o dev perdia uma tentativa mexendo em código certo. Agora a entrega volta na hora ao reviewer, dizendo qual item.
- **O orquestrador pode encerrar o turno enquanto o hub espera para repetir um estágio.** O aviso mandava não agir e, ao mesmo tempo, não o deixava parar.
- **O alerta de sessão que não abriu não culpa mais o agy** quando o motor é outro.
- **O Codex 0.180 abre no terminal.** Ele passou a perguntar como abrir a pasta e só avisa que os hooks estão ativos depois da primeira mensagem: o hub esperava 90 segundos, três vezes, e desistia. Agora o hub abre a pasta restrita, manda um aceno que não pede nada e só então a tarefa. Sem os hooks, a sessão continua não recebendo a tarefa.
- **O Codex sem terminal (ACP) entrega pelo canal do hub e sabe como gravar.** O pedido de permissão das ferramentas chegava sem nome e era negado, e ele desistia ao ver a pasta só para leitura.
- **O dev de uma demanda de bug sabe que o teste de reprodução está congelado.** A tarefa listava o arquivo como dele e nada dizia que mexer ali reprova o build: a primeira tentativa se perdia.
- **O Estúdio reconhece os menus do Claude Code.** Com uma pergunta aberta o card dizia "monitorando", e uma mensagem automática podia responder no seu lugar.
- **O agy no terminal não fica mais parado pedindo permissão.** O hub não percebia o pedido: o agente esperava 8 minutos e o Enter da cutucada aprovava o comando sem ninguém conferir. Agora a política do hub decide na hora, a mesma do modo ACP. Com pedido aberto, nenhum texto automático entra no terminal.
- **O e2e reconhece os comandos que o tester rodou no terminal do agy.** Ele rodava a suíte e o estágio voltava com "e2e sem execução".
- **O tester pode rodar a suíte de aceite e guardar o log.** Um comando que citava a pasta de aceite e gravava em outro lugar era negado, com um texto que mandava usar o navegador. Agora vale o destino da gravação.
- **O dev pode devolver o teste de reprodução errado.** O teste ficava congelado mesmo quando o próprio verify o reprovava, e a demanda travava no build. Agora volta à reprodução, no máximo duas vezes, sem gastar tentativa.
- **A suíte de aceite roda com `{arquivos}` no comando.** O texto ia ao pé da letra para o shell. Caminho de teste que não existe virou erro de configuração, não falha do dev.
- **Um teste de aceite certo não é mais recusado por citar um erro de import na mensagem.**
- **O agente não perde mais as ferramentas do hub** quando o hub de uma tentativa anterior morreu no meio. E, quando a lista vem vazia, o servidor diz por quê.
- **Persona que o agy não acha para na hora, com o conserto.** O hub esperava 90 segundos por tentativa e repetia. O `doctor` pergunta ao próprio agy quais personas ele vê.
- **Conversa do orquestrador reaberta à mão continua sob a política do hub**, em vez de ter todas as ferramentas negadas.
- **O hub avisa quando o projeto fica sem `verify.cmd`**: sem ele, o build integra sem rodar teste nenhum.
- **A política lê todas as formas de gravar pelo shell** (`1>`, `&>`, `>|` e as do zsh) para o reviewer, a arquitetura e o aceite. `git log --format` deixou de ser confundido com o comando que formata disco.
- **A senha da conta de teste não fica nos arquivos do e2e**, nem dentro do trace.
- **Tela:** a sugestão de plugin do Claude Code não deixa mais o card vermelho, a última entrega mostra o motor que a fez e as edições do `team.json` fora do painel viram um item só na caixa.
- **O orquestrador podia escrever na pasta do hub na casa do usuário** (`~/.agy-sdlc`), onde ficam os tokens, as aprovações do dono e o registro de projetos. A escrita ali agora é negada, também por atalho ou com `wt_dir` apontado para lá.
- **Cadastrar ou tirar servidor MCP (`mcp --adicionar`, `mcp --remover`) passou a ser só do dono.** O orquestrador segue listando e liberando servidor para os papéis.
- **O cadastro de servidores MCP ficou fechado ao orquestrador por todos os caminhos.** Além do hub: o CLI de cada motor (`claude|agy|opencode|codex mcp add/remove`), a rota `/api/mcps` do Estúdio e os arquivos de configuração dos motores, com as pastas que os guardam. O shell lê `~`, `$HOME` e `cd` sem destino como a casa do usuário.
- **Atalho (symlink) com `..` não engana mais a proteção da pasta do hub.** O caminho é conferido como o sistema o anda, pela ferramenta de arquivo e pelo shell.
- **A faxina do portal encerrava programas abertos por você.** A cada dois minutos o portal encerrava todo processo que rodasse dentro da pasta de um projeto com o Estúdio parado: teste rodando, editor, sessão de IA, servidor aberto à mão. Agora só encerra o que perdeu quem o abriu (sobra de um Estúdio que parou). O que você ou outra ferramenta abriu e segue aberto fica. `AGY_SDLC_ORFAOS=0` continua desligando a faxina.
- **O time roda no OpenCode 2.** O `opencode acp` da versão 2 não aceita `--port` nem `--hostname` e o agente não abria. O hub agora abre sem o servidor nesse caso e escolhe o modelo pela opção da sessão.
- **Arquivo com texto de patch não engana mais a política.** Um arquivo cujo conteúdo trazia `*** Add File: docs/x` era conferido como se o destino fosse `docs/x`, e a escrita no caminho real passava. Vale para Claude Code e Codex.
- **Projeto que já tinha uma pasta `specs/` de outra ferramenta abre no Estúdio.** Um `pipeline.json` em outro formato (com `stages` e `state`) ou um link simbólico quebrado dentro de `specs/` derrubava a tela: o projeto aparecia sem nome e sem o card do orquestrador. O hub, o Estúdio, o painel e a caixa agora pulam esses arquivos, e o `init` recusa um slug cujo `pipeline.json` é de outra ferramenta, sem sobrescrever.

## [0.61.2] - 2026-12-19

### Corrigido
- **O botão de iniciar mostra o orquestrador certo.** Com Codex ou Antigravity escolhido no painel Time, o card dizia "Iniciar orquestrador (Claude Code)" e oferecia os perfis do Claude. Agora mostra o programa que vai abrir, e os perfis só aparecem no Claude Code. Salvar o painel atualiza o card na hora.
- **Trocar o idioma não quebra mais o botão de iniciar.** Ele virava um texto sem ação até recarregar a página. Os outros textos do card também mudam de idioma na hora.
- **A caixa "começar uma conversa nova" volta a marcar** com o zoom do palco diferente de 100%.
- **O card não mostra mais dois níveis de esforço** para o mesmo agente do Antigravity.

## [0.61.1] - 2026-12-19

### Corrigido
- **O orquestrador continua assim que o estágio termina, também no Codex e no Antigravity.** Antes, sem o aviso que o Claude Code dá, ele ficava parado até o despertador: 5 minutos no Codex e 30 no Antigravity. Agora o Estúdio o avisa, uma vez por estágio, e o despertador vira só a rede de segurança.
- **Demanda de bug com decisão de arquitetura passa na aprovação.** O hub procurava o trabalho do arquiteto a partir do ponto errado, não marcava a tarefa dele e barrava a demanda no fim.
- **As stories e o plano ficam no git.** As stories entram na base junto com a SPEC. Na entrega com merge local, o hub também commita o plano já marcado. Na entrega pelo GitHub, o plano continua fora do git.
- **A SPEC gerada não repete o título das seções.**
- **A trava dos arquivos do dono reconhece a escrita com `>|`.**

## [0.61.0] - 2026-12-19

### Adicionado
- **Reserva do orquestrador no painel Time.** Você escolhe outro harness (Claude Code, Codex ou Antigravity) e o modelo dele para assumir quando a cota do principal acabar. O perfil reserva do Claude continua existindo e vale primeiro.
- **Troca automática quando a cota acaba.** O Estúdio abre a reserva numa conversa nova, com o resumo do projeto, e ela continua o trabalho. Quando a cota volta, ele retorna ao principal na conversa de antes. A troca espera o estágio em andamento terminar e não altera o seu `team.json`. O card mostra "· reserva", e você recebe um alerta, também quando a reserva não abre.
- **Nova tentativa após erro de API no Codex e no Antigravity.** Um turno que morre por queda da API é retomado sozinho, no máximo 3 vezes por hora, como já acontecia no Claude. Cota, login e pedido inválido não são repetidos.

### Corrigido
- **Cota e doctor olham o orquestrador certo.** O painel gravava `orquestrador.motor`, e o hub lia `orquestrador.harness`: com Codex ou Antigravity, a cota e o doctor continuavam tratando o Claude como orquestrador. O nome antigo segue aceito na leitura.
- **Salvar o painel Time não apaga mais a reserva** gravada no `team.json`.
- **A cota é percebida em sessão longa.** Depois de muito uso, o Estúdio deixava de ver o aviso de cota. Um aviso antigo, redesenhado ao reabrir a conversa, também não dispara mais a troca.

## [0.60.1] - 2026-12-18

### Adicionado
- **Antigravity como orquestrador no Estúdio.** O card abre o Antigravity com a persona do orquestrador, só com leitura e as ferramentas do hub, e retoma a conversa depois de reiniciar.
- **Adoção de projeto existente mais completa.** O `adopt` reconhece node:test, Jest, Vitest, Mocha e pytest e já preenche o comando dos testes de aceite. Em projeto node:test sem `package.json`, sugere também o `verify`.

### Corrigido
- **O time agy entrega quando o orquestrador é o Codex com sandbox.** Dentro da sandbox, o agy chama as ferramentas por outro nome, e o hub recusava a entrega com `sem_resultado`. O hub agora aceita os dois nomes, e cada agente pode gravar o próprio arquivo de resultado. O agy do time também não se atualiza mais sozinho no meio do trabalho.
- **O tester tem navegador com o Codex em sandbox.** O cache do npm ficava só leitura, e o Playwright nem abria. O Codex agora usa um cache próprio do projeto, separado do seu.
- **O despertador acorda o Codex.** Com o Estúdio aberto no navegador, uma resposta automática do terminal contava como alguém digitando e segurava os avisos por até 30 minutos. A demanda ficava parada entre um estágio e outro.
- **O status diz se há um estágio rodando de verdade.** `rodando` é o estado da demanda, e o orquestrador podia esperar um estágio que ninguém tinha iniciado. O `status` agora mostra `estagio_rodando` e o próximo passo.
- **Teste de aceite sem espera por tempo fixo.** Com a máquina ocupada, um teste que esperava um tempo fixo reprovava o build de um código certo. O papel qualidade agora escreve testes que esperam pela condição.
- **Plano com arquivos separados por vírgula.** O hub lia a lista inteira como um arquivo só, não marcava a tarefa como feita e barrava a demanda na aprovação final. Agora aceita espaço ou vírgula, e avisa já na revisão quando uma tarefa não casa com nenhum commit.
- **Demanda com decisão de arquitetura.** A tarefa do arquiteto nunca era marcada como feita, e a aprovação final barrava toda demanda com ADR. O hub agora reconhece o commit do arquiteto.
- **Personas do agy com YAML válido.** Cinco personas tinham `[**]` sem aspas, e o agy podia recusar o dev com `unknown agent`. O doctor agora confere a cópia instalada, e o `doctor --fix` a atualiza mesmo sem mudança de versão.
- **Plano com teste de aceite e sem comando configurado.** O `init` recusa antes do build e diz o que preencher. Antes, o aceite era pulado e o dev ficava sem saída.
- **Teste de aceite que já existia.** Só o teste novo ou alterado precisa falhar antes do código. Os que não mudaram precisam continuar passando. Mover um teste inteiro para outro arquivo não conta mais como teste apagado.
- **Codex como orquestrador no Ubuntu 24.04.** O sistema bloqueia por padrão a sandbox do Codex, e ele não conseguia nem ler o projeto. O hub detecta o caso, usa a própria política como trava e avisa no card. O doctor mostra o perfil AppArmor para quem quiser a sandbox do sistema.
- **Login do Codex compartilhado.** O hub guardava cópias separadas do login para o time e para o orquestrador, e a renovação de uma derrubava as outras. Agora todas usam o mesmo arquivo. Quando o login vence, o Estúdio avisa e diz como refazer.
- **Codex não para mais no aviso de atualização.** O menu "Update available" travava o orquestrador na abertura. O hub agora o desliga, como já fazia nos outros harnesses.
- **Codex com sandbox usa as ferramentas do hub.** O Codex pedia aprovação para cada ferramenta e a recusava em seguida, então nem o intent era gravado. Quem decide agora é só a política do hub.
- **`ausente status` não liga mais o modo ausente.** Sem os traços, o comando ignorava a palavra e ligava o modo com merge automático. `ausente`, `presente` e `autonomia` agora recusam argumento solto e mostram a forma certa.
- **A recusa da política diz o motivo.** O agente recebia um texto genérico e podia desistir de algo permitido. Agora o motivo específico vem primeiro.

## [0.60.0] - 2026-12-16

### Adicionado
- **Orquestrador em qualquer harness.** No painel Time você escolhe quem orquestra: Claude Code, Codex ou Antigravity, cada um com modelo e esforço. O time continua misto, um motor por papel. Trocar o harness abre uma conversa nova, com aviso.
- **A mesma trava para o orquestrador e para o time.** O orquestrador agora passa pela política do hub em cada ação, como os agentes. O Claude deixou de subir sem permissão. Ele não escreve código, nem pelo terminal (`echo > src/…`, `cp`, `sed -i`). Não grava a visão, a arquitetura nem as ADRs. Push e PR são do dono: a entrega é sempre pelo `HUB entregar`. Ferramenta que a política não reconhece é negada.
- **Canal MCP do orquestrador.** Todas as ações do hub e as escritas de planejamento (intent, SPEC, tarefas, orientação, plano) viraram ferramentas MCP com token próprio. O token fica só na config do servidor e nunca chega aos agentes. É o caminho do Antigravity, que trabalha sem terminal e sem escrita direta.
- **Antigravity como orquestrador (parte do hub).** Persona com só leitura e as ferramentas do hub, provada num teste real no agy 1.5.32. O doctor avisa quando a versão do agy muda.
- **Capacidades por harness e teste de segurança.** Uma tabela única diz o que cada harness tem (hook, sandbox, MCP, se pode orquestrar). O doctor confere a escolha. O `scripts/smoke-orquestrador.mjs` prova, com o harness real, que as ações proibidas são negadas, e guarda a versão aprovada.
- **Cota do orquestrador.** O hub decide entre o motor reserva e esperar a cota voltar, agenda o despertar e avisa o dono.

### Corrigido
- **Pergunta adiada ao dono vira pergunta de verdade.** Ponto que o debate da fundação deixava "para o dono decidir" agora vira pergunta formal com resposta livre, e a resposta chega às ADRs.
- **Base limpa na entrega.** Os arquivos de execução do hub entram no `.gitignore`, e projetos antigos recebem as entradas novas no próximo `init`. Planejamento editado na base durante a demanda vai junto no merge, em vez de barrar a entrega. Em `main` ou `master` o hub nunca commita sozinho.
- **Doctor sem exigir plugin de terceiro.** O plugin mattpocock passa a ser opcional e recomendado.
- **Agente do time não grava na pasta de controle do hub.** Um `team.json` alterado num worktree não chega mais à branch.

## [0.59.0] - 2026-12-16

### Adicionado
- **Time visível no Estúdio.** Cada papel do time tem um card fixo desde a abertura do projeto, com estado, motor, modelo, limites de escrita e a última entrega. Produto e arquiteto ganharam o botão **Conversar**: o Estúdio abre uma sessão do papel com o estado atual do projeto e ela fecha quando você encerra. A qualidade não conversa, porque quem julga chega sem história.
- **Orquestrador sem amarra ao Claude Code.** O passo a passo de cada comando agora vive em `plugin/procedimentos/`, escrito sem ferramenta de nenhum harness. Os comandos `/agy-sdlc:*` só apontam para eles. Novo comando `HUB alerta`, que avisa o dono em qualquer harness. É o primeiro passo para escolher Codex ou Antigravity como orquestrador.
- **Config do time por botão.** Quando o orquestrador preenche o `team.json`, a caixa do dono mostra o diff e o botão "Revisar e commitar a configuração do time". Também dá para usar `HUB team --commitar`. Ninguém precisa mais digitar git.
- **Arquivos gerados liberados.** Lockfile, snapshot e código gerado podem ser escritos pelos papéis que constroem, com a lista em `limites.gerados` no `team.json`, uma chave do dono.

### Corrigido
- **Áreas protegidas que não protegiam.** A seção "Áreas protegidas" da visão escrita pela fundação, com caminho entre crases e explicação ao lado, não era lida, e nenhuma área ficava protegida. Agora esse formato vale, e o que não vira caminho aparece como aviso na aprovação da fundação, no `HUB freios` e no doctor.
- **Testes por story em qualquer projeto.** Em projeto que não é Node (Python, Go, ou testes fora de `tests/`), o verify do dev podia passar sem rodar nada. Agora roda o aceite da story e das anteriores, ou o verify completo.
- **Teste de aceite que falha pelo motivo errado.** Import quebrado, erro de sintaxe ou de coleta não valem mais como vermelho. Módulo do produto que a story ainda vai criar continua valendo. Quando o hub não sabe ler o executor, o produto confirma com o trecho da saída.
- **Erro de configuração não gasta tentativa do dev.** Comando de aceite que não roda e arquivo da SPEC fora da lista da tarefa voltam ao orquestrador, sem consumir as tentativas de build.
- **Crash é sempre gap.** Derrubar o servidor por uma requisição de fora, exceção não tratada e vazamento de segredo não podem mais sair da revisão como sugestão. O hub promove a gap se a lente errar.
- **Negação repetida de escrita.** A mesma negação de limite de escrita três vezes na demanda vira pendência do dono e não conta no freio. Comando negado (como `git push`) não para a demanda.
- **Fundação no modo ausente.** Pergunta da fundação sem resposta fica com o dono: o orquestrador não decide por ele e não gira em falso.
- **Orquestrador reaberto por engano.** Logo depois de o dono fechar o orquestrador, o vigia podia reabri-lo, porque o terminal que estava fechando ainda contava como vivo.

## [0.58.9] - 2026-12-15

### Corrigido
- **O freio de bloqueios seguidos só conta o que é da demanda.** Bloqueios causados por cota do motor, infraestrutura, ambiente ou agente que caiu sem resultado não entram mais na conta. Uma demanda retomada, ou que começou um estágio de novo, sai da sequência. O limite agora é configurável no `team.json`, em `freios.bloqueios_seguidos` (o padrão continua 3).
- **A TUI não é mais dada como encerrada por engano no Windows.** Com várias TUIs abertas, o terminal às vezes anunciava o fim sem código de saída (erro "AttachConsole failed" do node-pty) enquanto o agente seguia trabalhando. Agora o Estúdio confere o processo: se ele ainda está vivo, o terminal continua aberto até o processo sair de verdade.

## [0.58.8] - 2026-12-15

### Corrigido
- **A entrega confere de quem é o remoto antes de push e PR.** Num clone de projeto de terceiros, o `entregar` tentava push e PR no repositório original. Agora o hub confere pelo `gh` se o remoto é do usuário ou de uma organização e se ele tem permissão de escrita. Se não for, ou se não der para conferir, a entrega fica no merge local, com aviso e o evento `remoto_nao_permitido`. O `gh pr create` não cria fork, e o `adopt` avisa quando o origin é de terceiros. Um remoto que não é do usuário só é liberado pelo campo `entrega.remoto_permitido` do `team.json`.
- **Planejamento solto na base não trava mais o merge local.** Uma cópia não rastreada, byte a byte igual à da branch (intent, SPEC, orientação ou tarefas), é removida antes do merge. Se o conteúdo for diferente, a entrega para e explica o motivo.
- **`test.js` na raiz conta como teste.** O TDD conferido e a trava de teste reconhecem `test`, `tests` e `spec` (js, mjs, cjs, ts) na raiz, e também os globs do campo novo `testes` do `team.json`.
- **O vermelho do aceite é conferido teste a teste.** Com `node --test`, cada teste novo precisa falhar na base, e um teste que já passa não fica mais escondido no arquivo. Com outro runner, a conferência continua por arquivo e registra o evento `aceite_por_arquivo`.
- **Os títulos da SPEC não saem mais colados ao texto.**

## [0.58.7] - 2026-12-15

### Adicionado
- **Prova de regressão no aceite (`data-prova="regressao"`).** Em projeto existente, um critério de preservação já passa na base. O arquivo de teste com "regressao" no nome precisa passar na base, não falhar, e continua exigido no verde do fim do build. Story só com regressão é recusada, porque cada story precisa de um critério que nasça vermelho.
- **E2e de biblioteca (sem `run.cmd`).** Sem app para subir, o e2e vira conferência por execução: o tester roda a suíte de aceite e o exemplo de uso do README, sem navegador.
- **O adopt avisa quando o lint do projeto pode quebrar.** Os arquivos do Batuta (docs, intent, VISION) podem entrar no lint ou nos testes. A saída sugere o ignore de xo, eslint e prettier, sem alterar o projeto.

- **Guia de migração do sdlc (`docs/migracao-do-sdlc.md`).** Lista o que foi portado do plugin sdlc antigo e o que ficou de fora, com o motivo. Traz também o passo a passo para mover um projeto para o Batuta e as diferenças que pegam de surpresa. O sdlc está descontinuado e o Batuta é o sucessor.

### Corrigido
- **Linguagem do `arquitetura.json` validada.** Só aceita js, ts, py, go, rb, java, rust ou outra, com apelidos como javascript e typescript. Antes, um texto descritivo era aceito e a checagem de arquitetura era pulada sem aviso. Agora a checagem pulada gera o evento `arquitetura_pulada`.
- **Negação de permissão que encerrava a sessão do agente.** O hub registra `sessao_encerrada_por_negacao` e retoma a sessão com a explicação da negação, em vez de tratar como queda técnica.
- **Sobras do e2e.** Os arquivos novos que o e2e criou na raiz da integração, como um `contraste.json`, também vão para o run do tester.
- **Data de fim no cronograma de demanda com fases.** Antes ficava o fim da fase 1. Agora vale o último evento terminal da demanda.
- **Causa da queda no document.** O prompt recebe os últimos eventos de cada agente que caiu e a regra de citar a causa registrada, sem supor.
- **E2e com o opencode contado como "sem execução".** O comando de teste que aparece numa permissão de shell permitida, ou no título do passo, agora conta como execução.

## [0.58.6] - 2026-12-15

### Adicionado
- **`agy-hub memoria <slug>`.** Devolve o projeto e o workspace do ai-memory a partir do `.ai-memory.toml` do repositório, para a nota de entrega cair no projeto certo. Sem o arquivo, usa o nome da pasta e avisa.
- **O orquestrador volta sozinho depois de "API Error: Connection lost".** Quando a transcrição para numa resposta do assistente com erro da API, o Estúdio manda um "continue de onde parou". Isso vale uma vez por erro, com teto de 3 por hora, e gera o evento `orquestrador_retomado_api`. O Estúdio não interrompe se o terminal estiver ocupado ou o dono estiver digitando.

### Corrigido
- **Artefatos do e2e soltos na integração.** Os vídeos, traces, `test-results/` e screenshots do tester agora vão para o run do tester. Lixo de comando (como um arquivo `=22.18`) vai para `runs/<run>/sobras/`. Antes ficavam na raiz e travavam o aceite da fase seguinte. Nada é apagado.
- **E2e com a saída redirecionada não contava como execução.** Um passo de shell que roda a suíte com `>` ou `| tee` agora conta. Também entram `go test`, `cargo test`, `pnpm test` e `yarn test`.
- **Arquivos de planejamento quebravam a entrega.** O `init` agora commita na base o intent, a SPEC, as tarefas e a orientação da demanda. Antes eles ficavam soltos na base e o merge da entrega falhava. Quando a base não é a branch atual, o hub avisa.
- **O cronograma mostrava como bloqueada uma demanda já concluída.** Aprovação e entrega agora fecham a demanda no cronograma, com data de fim.
- **O document afirmava lentes de revisão que não rodaram.** O prompt recebe, por fase, as lentes que rodaram e o veredito de cada uma, com a regra de não afirmar uma lente que não aparece. A revisão agora registra `revisao_lente` para todas as lentes.
- **A recusa do `entregar` por "SPEC não aprovada" não dizia o que fazer.** Agora explica o que falta e como resolver. Um plano com todas as fases aprovadas e o hash do hub intacto também vale como autorização.
- **Na fundação, um pedido entre papéis virava decisão.** Uma posição que só pede algo a outro papel ("solicitar ao produto…") agora vira pendência para o estágio de visão desse papel.

## [0.58.5] - 2026-12-15

### Adicionado
- **`agy-hub retomar <slug> --refazer-revisao [--motivo]`.** Comando do dono para quando uma revisão reprova por defeito do hub. Ele descarta os gaps pendentes daquela revisão (evento `gaps_descartados`), devolve a tentativa de build e volta a demanda ao review, sem passar pelos devs. Só vale em build logo depois da reprovação, com a integração no mesmo commit revisado.

### Corrigido
- **As lentes de revisão não sabiam a fase.** Em demanda com fases, a lente de testes cobrava testes das fases seguintes e reprovava a fase atual. Agora as lentes recebem:
  - a fase, os critérios dela e a orientação do dono;
  - a regra de que o que é de fase futura não conta como gap;
  - a lista real de arquivos por dono, que antes vinha quebrada.
- **Suíte de aceite verde com 0 testes.** A suíte rodava com o diretório de trabalho na pasta da qualidade, e o glob relativo à raiz não achava nada. Agora ela roda na raiz, e uma suíte que não executa nenhum teste reprova com motivo claro.
- **Diagnóstico do build.** Os logs da integração ficam em `runs/build-N/integracao/`. O evento da reprovação passa a trazer os gaps e o motivo inteiro, sem cortar em 120 caracteres.
- **Gap sem dono ia para todos os devs.** Uma falha da integração agora vai para o dono do arquivo, achado pelo autor do commit, pelo plano ou por "Arquivos seus". Sem dono único, segue para todos com o aviso "pode não ser seu".

## [0.58.4] - 2026-12-15

### Adicionado
- **`agy-hub descartar <slug>`.** Comando do dono para descartar o run de uma demanda e voltar ao ponto antes do `init`.
  - Para os processos e fecha as TUIs.
  - Remove os worktrees e as branches da demanda, dos devs e das fases.
  - Move o estado para `.agy-sdlc/descartados/<slug>-<data>/`, tira a marca do hash do plano e as de preparo, e registra o evento `descartado`.
  - Mantém o intent aprovado, o plano e a `orientacao.md`.
  - Recusa demanda já entregue.

### Corrigido
- **Stories que já nascem verdes na ordem.** O produto escrevia stories cujos critérios passariam com o código das stories anteriores (por exemplo, consultar cliques depois de contar). O estágio aceite exige o vermelho na base de cada fase, então essas fases travavam. Agora o produto precisa dar a cada story pelo menos um critério que falhe no código das anteriores, e a conferência do arquiteto devolve o conflito `story-sem-vermelho`.
- **Barreira de fase só no commit da tentativa.** O arquivo de fase futura que uma tentativa anterior já tinha levado para a integração ficava lá. Agora a barreira olha o diff da fase inteira na integração, do commit em que a fase começou até o HEAD. Remoção nunca é barrada, e o gap diz exatamente o que remover.
- **Vermelho do aceite em projeto sem código.** Na primeira story, a base não tem app. O pedido ao papel qualidade agora explica que a falha pela ausência do ponto de entrada conta como vermelho. O teste carrega o produto por import dinâmico e fala com o app real, sem stub. O evento `aceite_vermelho` traz `base_vazia: true`.

## [0.58.3] - 2026-12-14

### Corrigido
- **O texto das tarefas chegava mutilado ao dev.** Ao ler o plano, o hub apagava todo `<code>` do texto da tarefa, e com ele os nomes de pacote, rota, script e arquivo. O dev recebia frases como "criar package.json (dependência ; scripts , …)". Agora saem só a caixa de status e a evidência. O resto do `<code>` vira crase no prompt e na SPEC.
- **O dev saía da fase dele sem barreira.** O prompt listava as tarefas do dev em todas as fases, e ele implementava na fase 1 o que era das fases 3 a 5. Isso quebrava a prova de vermelho das stories seguintes. Agora:
  - numa demanda com fases, o prompt traz só as tarefas da fase atual;
  - no commit, um arquivo que só tarefas de fases futuras pedem vira gap ao dev: "arquivo de fase futura".
- **O worktree ficava sem dependências em projeto que nasce vazio.** O `preparar` rodava uma vez por worktree. Agora a marca guarda uma impressão dos arquivos de dependência (package.json, lockfiles, requirements, pyproject, go.sum). O hub prepara de novo quando ela muda: antes de cada dev, na integração antes do verify e do aceite, e na prova do vermelho. Um worktree com marca antiga e com dependências hoje é preparado mais uma vez.

## [0.58.2] - 2026-12-14

### Corrigido
- **O orquestrador travava na TUI do Estúdio ao perguntar ao dono.** O diálogo do AskUserQuestion prendia a sessão: o texto enviado pelo Estúdio se perdia dentro dele, e a sessão retomada continuava parada. No Estúdio, o hook agora nega a ferramenta e manda escrever a pergunta no texto da resposta, com as opções numeradas e a recomendação. O evento `pergunta_orquestrador` e o alerta ao dono continuam. A persona do orquestrador, o `/agy-sdlc:intent` e o `/agy-sdlc:fundacao` dizem o mesmo.
- **O produto e o arquiteto não tinham como rodar no plano.** O `plano stories` e o `plano conferir` só devolviam o pedido ao papel. Com `--rodar`, o hub roda o papel pelo time:
  - `plano stories <slug> --rodar`: o produto escreve as stories e os aceites em `specs/<slug>/stories/`.
  - `plano conferir <slug> --rodar`: o arquiteto confere o plano. Os conflitos dele são somados aos da checagem determinística.
- **A fundação aprovada passa a ser commitada.** `VISION.md`, `docs/fundacao/`, `docs/arquitetura/` e `docs/adr/` entram na base com a mensagem "docs: fundação aprovada pelo dono". Sem isso, os worktrees dos devs não tinham a visão nem a arquitetura. O `.agy-sdlc/fundacao.json` é estado local e vai para o `.gitignore`.
- **ADR com o nome errado.** O prompt do arquiteto citava o arquivo de exemplo do Batuta, e a primeira ADR do projeto saía com esse nome. Agora as ADRs são numeradas a partir do próximo número livre, com o nome tirado da decisão.

### Mudado
- **Perguntas da fundação aceitam mais de uma opção** (`fundacao --responder Q2=O1+O2`, e caixas de marcar no Estúdio). Cada opção escolhida vira uma decisão, para quando as opções se completam em vez de se excluírem.

## [0.58.1] - 2026-12-14

### Corrigido
- **A fundação derrubava o Estúdio inteiro no Linux.** No fim da sessão, o hub limpa os processos que o agente deixou rodando na pasta, e na fundação essa pasta é a raiz do projeto. Quando o primeiro papel terminava, a limpeza dava SIGKILL no Estúdio, no orquestrador, no próprio hub e nos outros agentes, sem deixar erro. Agora:
  - a fundação roda em pasta dividida;
  - agentes que trabalham juntos na mesma pasta não limpam os processos uns dos outros;
  - a limpeza poupa a cadeia de processos pais, o Estúdio, o portal e qualquer outro `agy-hub.mjs`;
  - a limpeza recusa rodar na raiz de um projeto adotado e registra um aviso no lugar.
- **`database is locked` ao abrir vários OpenCode juntos.** A abertura agora tenta de novo até 3 vezes, com espera crescente, e registra o evento `nova_tentativa`.
- **A fundação não fica mais presa em "rodando".** Se o hub vai sair com agente pendente, ele grava `fundacao_queda` e conta a tentativa como falha do estágio. O `fundacao --rodar` devolve o motivo em JSON.

## [0.58.0] - 2026-12-14

### Adicionado
- Etapa 5, onda 4 — rubrica com evidência por papel:
  - **Três linhas novas na rubrica de entrega**, lidas do registro de eventos:
    - aceite: placar e comando;
    - arquitetura: resultado da checagem e veredito do arquiteto;
    - suíte central: placar da suíte de aceite inteira.
  - **O approve recusa sem as três** e diz o item que falta. O orquestrador continua sem rodar revisão nova.
  - **"Não se aplica" conta como presente**, sempre com o motivo. Vale para hotfix, bug e docs, projeto sem `arquitetura.json`, `team.json` sem `qualidade`, ou demanda aberta antes do estágio `aceite`. Projetos antigos não travam.
  - **Falta de verdade** é quando a demanda deveria ter a evidência e não tem. Por exemplo: existe `arquitetura.json` e não há checagem da demanda; a última checagem terminou em violação; ou a lente do arquiteto rodou sem veredito.
  - **No Estúdio**, a demanda mostra a seção "Rubrica de entrega" com quem aprovou cada linha (hub, arquiteto, produto). Ela lê de `GET /api/revisao/rubrica`.
  - **Eventos novos:**
    - a revisão grava `revisao_lente` com o veredito da lente de arquitetura;
    - `suite_aceite` passa a trazer `comando` e `placar`.

## [0.57.0] - 2026-12-14

### Adicionado
- Etapa 5, onda 3 — contrato de pronto por story:
  - **Stories escritas pelo produto.** Em demanda `feature` ou `enxame`, cada fase do plano é uma story. Cada critério de aceite declara como vai ser provado: `data-prova="teste"` (teste de aceite automatizado) ou `"tela"` (conferência do tester).
    - `plano gerar` recusa story sem aceite e aceite sem forma de prova, citando a fase. O `init` faz a mesma checagem, mesmo que o plano tenha perdido a marca do tipo.
    - A SPEC lista, por story, os critérios e a forma de prova.
    - O novo `agy-hub plano stories <slug>` devolve o pedido ao papel produto. O orquestrador continua dono das tarefas, dos donos de arquivo e do verify.
  - **Aceite executável antes do build.** Com `qualidade.pasta` e `qualidade.cmd` no `team.json`, feature e enxame ganham o estágio `aceite` antes do build.
    - O papel qualidade escreve os testes de aceite da story na suíte central.
    - O hub prova que cada teste novo falha no commit da base, num worktree limpo. Teste que nasce verde volta à qualidade.
    - O papel produto lê cada teste contra o critério e aprova ou devolve.
    - No fim do build, os testes de aceite da story precisam estar verdes antes da revisão.
    - Sem `qualidade` no `team.json`, o estágio é pulado e fica registrado o evento `aceite_pulado`.
  - **O dev não mexe no aceite.** A regra `aceite-protegido` nega escrita na pasta da suíte de aceite a qualquer papel que não seja o qualidade, inclusive por shell. Teste de aceite errado: o dev reporta bloqueio e a correção volta ao qualidade.
  - **TDD conferido no build.** Dev cujo diff muda código de produto sem teste novo ou alterado reprova. A exceção é a tarefa marcada no plano com `data-sem-teste="motivo"`; motivo vazio é recusado.
  - **Trava contra teste enfraquecido (portada do test-guard do sdlc).** Viram gap com `arquivo:linha`, antes da revisão:
    - teste removido;
    - `skip` ou `only` novo;
    - asserção que sempre passa;
    - asserção apagada sem substituta.
  - **Suíte de aceite inteira na integração de cada story**, além do verify do projeto, sob a trava de verify. Roda também quando o verify instável aprova o build. Quando um aceite antigo quebra, o gap cita a story que criou o teste e o commit que o quebrou.

## [0.56.0] - 2026-12-14

### Adicionado
- Etapa 5, onda 2 — fundação e arquitetura como lei:
  - **Fundação do projeto (`/agy-sdlc:fundacao` e botão Fundação no Estúdio).** Um debate estruturado entre os papéis produto, arquiteto e qualidade, com teto de duas rodadas. Na rodada 1 cada papel escreve a sua posição sem ver a dos outros. Na rodada 2 cada um lê as outras e escreve objeções, que só valem com alternativa. O que convergiu vira decisão. O que divergiu chega ao dono como pergunta fechada, com a recomendação de cada papel.
    - Saídas: `docs/fundacao/visao-proposta.md`, com as sete seções da visão e cada seção escrita pelo papel dono; `docs/arquitetura/arquitetura.json`, validado pelo hub no formato da ADR 0001; uma ADR por decisão estrutural.
    - Em projeto existente, o arquiteto desenha a arquitetura que já existe e lista os desvios como backlog, sem refatorar nada.
    - Só o dono grava a visão. Ele edita a proposta no Estúdio e aprova, e o hub copia o texto para `VISION.md`.
  - **Gate da fundação.** O `team.json` ganha `fundacao: "exigir" | "avisar"`.
    - Com `exigir`, o `init` de demanda `feature` ou `enxame` recusa enquanto a fundação não estiver aprovada, e diz o motivo.
    - O `adopt` grava `exigir` em projeto novo e `avisar` em projeto que já tem código.
    - Projeto adotado antes desta versão fica em `avisar`.
  - **Arquitetura como lei.** Na integração, o hub confere os imports JS/TS novos do diff (`import`, `export from`, `import()` e `require()` com caminho relativo) contra as dependências permitidas em `arquitetura.json`, com tudo o mais negado por padrão. Cada violação volta ao dev como gap com `arquivo:linha`, o módulo de origem e o de destino. Mudar o JSON sem uma ADR no mesmo diff também vira gap.
  - **Lente de arquitetura com o arquiteto.** Na revisão, o papel arquiteto recebe a seção Arquitetura da visão, o JSON e as ADRs, e cobre o que a checagem não alcança.
  - **Plano conferido antes do gate.** O novo `agy-hub plano conferir <slug>` confere o plano contra a arquitetura antes de o dono ver. Se o plano declara uma ADR, a demanda ganha o estágio `arquitetura` antes do build: o arquiteto escreve a ADR e o JSON novo.

### Mudado
- `docs/arquitetura/**` entra nos caminhos sempre protegidos. Fora do arquiteto, a regra `arquitetura-protegida` nega a escrita, inclusive por shell.

## [0.55.0] - 2026-12-14

### Adicionado
- Etapa 5, onda 1 — time técnico:
  - **Identidade por papel com limite imposto pelo hub.** Cada persona (`plugin/agy-plugin/agents/sdlc-*.md` e o orquestrador) abre com seis seções fixas: Profissão e finalidade, Artefato, Decide e veta, Limite, Régua e Passagem. O frontmatter declara `escreve:` e `nunca:` (globs). A política nega escrita por ferramenta de arquivo fora desse limite com a regra `limite-do-papel`, somada aos freios que já existiam (que vencem, inclusive `plano-protegido`), e explica o limite ao agente. Um teste de formato garante as seis seções e o par entre o Limite escrito e o frontmatter.
  - **Papéis `produto`, `arquiteto` e `qualidade`.** Entram no hub, no `team.json` (motor, modelo e MCP), no doctor, no painel Time e no Estúdio, a partir de uma fonte única de papéis (`plugin/hub/lib/papeis.mjs`), sem lista fixa espalhada. Têm personas próprias, contratos de `resultado.json` no CONTRATO e entregam pelo canal. O doctor avisa quando arquiteto ou qualidade usam o mesmo motor e modelo do dev. Ainda não entram em nenhum estágio; isso vem nas próximas ondas.
  - **ADR 0001 (spike do Archify).** A lei da arquitetura será um JSON próprio mínimo em `docs/arquitetura/arquitetura.json` (módulos, caminhos e dependências permitidas, com tudo o mais negado por padrão). O Archify v3.3.5 fica para o desenho e como motor opcional de checagem em JS/TS.

### Mudado
- O orquestrador só conduz: as decisões de fronteira de módulo, domínio e ADR passam ao arquiteto (gatilhos `codebase-design` e `domain-modeling` saem da persona dele).
- A pasta `docs/arquitetura/**` e as ADRs ficam fora do limite do dev, do gerente e do document.

## [0.54.7] - 2026-12-13

### Corrigido
- Pergunta do orquestrador não trava mais em silêncio: quando o card Orquestrador abre um `AskUserQuestion`, o hook grava o evento `pergunta_orquestrador` (perguntas e opções, truncadas) e dispara o alerta novo `pergunta_dono`, uma vez por pergunta. O hook só avisa; no modo ausente continua negando a pergunta como antes.
- `parar` numa demanda em `aguardando_infra` agora a leva a `bloqueado` (como o contrato já dizia). Antes a retomada automática de infra religava a demanda parada e rodava build e verify de novo contra a decisão do orquestrador ou do dono.

## [0.54.6] - 2026-12-13

### Corrigido
- Testes pesados dos agentes respeitam a trava de verify da máquina: enquanto um verify do hub roda, comando de teste ou typecheck que usa a máquina toda (`vitest`, `jest`, `npm test`, `test:coverage`, `playwright test`, `node --test`, `tsc --noEmit`, `verify*.sh`, inclusive em laço) é negado com a regra `teste-pesado-trava-ocupada` e uma explicação ao agente: espere ~N min ou rode só o arquivo com `--maxWorkers=1`. Comando limitado a 1-2 workers, git e leituras seguem liberados. Antes, o laço de testes de um dev derrubava por timeout o verify da integração de outra demanda.

## [0.54.5] - 2026-12-13

### Corrigido
- Queda de infra nomeia o motor real do papel e o modelo (`opencode (openai/gpt-6-sol) caiu…`), não mais "agy". Falha de autenticação (token vencido, `HTTP 401`, `not logged in`…) não relança o agente: o estágio para com `infra:` e diz o login a refazer (`opencode auth login` com o provedor do modelo, `claude /login`, `codex login`, login do agy); evento `infra` com `fase:"auth"` e alerta `auth`.
- Verify que falha por máquina carregada: timeouts assíncronos da Testing Library (`findBy*`/`waitFor` com "Unable to find an element", `Timed out in waitFor`, `exceeded timeout`) contam como carga e vão para o rerun de infra em vez de virar correção de código.
- Pedido negado pela política agora chega explicado ao agente: regra, motivo e o que o papel pode fazer (ex.: tester → ferramentas do MCP playwright), uma vez por regra por execução (evento `negacao_explicada`). Nas TUIs Claude/Codex o texto vai no motivo do hook.
- e2e só passa se o tester executou o app: sem nenhuma chamada real de ferramenta de teste (MCP do navegador ou comando de teste liberado) no run, o estágio dá `erro` ("e2e sem execução", evento `e2e_sem_execucao`) e a demanda fica parada para relançar o e2e, sem voltar ao build.
- Comandos git só de leitura no worktree da demanda (`git diff a...b`, `git log`, `git show`…) deixaram de ser negados como `plano-protegido`: o `...` de um range não conta mais como `..` de travessia. O gerente também lista branches (`git branch --show-current`, `-a`…).
- Retomada da TUI: o pedido ao Estúdio repete quando a conexão keep-alive já fechou (`fetch failed`), em vez de abrir conversa nova; o teste A6 deixou de falhar sob carga.

## [0.54.4] - 2026-12-12

### Corrigido
- Retomar junta a base que andou: ao retomar uma demanda bloqueada, se a branch base recebeu commits depois que ela começou (por exemplo, a correção de um teste instável), o hub faz o merge da base na integração antes de rodar de novo; o verify roda no commit novo. Na mãe de enxame, as fases ainda não integradas também recebem a mãe atualizada. Conflito: a demanda continua parada e o motivo lista os arquivos (`codigo: conflito_base`). Depois da revisão (e2e em diante) quem junta a base continua sendo o `entregar`.
- Teste do batedor deixou de depender da data do calendário.

## [0.54.3] - 2026-12-10

### Corrigido
- Verify da base depois do merge: uma falha por carga em arquivos que a demanda não tocou não pausa mais as entregas. O hub aplica a mesma regra de carga do verify das fases, roda de novo e avisa com o alerta `verify_base_infra`.

## [0.54.2] - 2026-12-10

### Corrigido
- TUI dos agentes: uma leitura lenta da tela não derruba mais a sessão. Antes, o hub achava que o terminal tinha caído e tentava abrir outro com o mesmo id ("terminal já está rodando"); agora reaproveita o terminal vivo ou espera o antigo fechar antes de reabrir a conversa.
- Entrega por fora reconhece squash merge: `entregar --fora` e a detecção automática aceitam a demanda quando mesclá-la na ref não muda nada, e recusam dizendo quais arquivos diferem.

## [0.54.1] - 2026-12-10

### Adicionado
- `verify.pastas` no `team.json`: quando todos os arquivos que uma fase mudou caem numa pasta declarada, o verify da integração da fase roda só o comando daquela pasta. A demanda mãe e a entrega continuam com o verify completo.
- `agy-hub entregar <slug> --fora <ref> --motivo "..."`: registra que a demanda já foi entregue por outro caminho (branch, commit ou PR). O hub só aceita se confirmar que o código da demanda está na ref.

### Corrigido
- Verifies pesados rodam um por vez na máquina de verdade: quem espera não desiste mais depois de 15 minutos nem toma a vez de um verify longo.
- Falha de verify chega ao dev com o caminho do log, os arquivos e as linhas que falharam (vitest, jest, tsc, eslint), em vez de um item sem arquivo.
- Timeout de worker em teste que ninguém tocou conta como ambiente: o hub roda de novo sozinho e não manda o dev corrigir.
- A sonda de ambiente espera a máquina desafogar antes de contar uma tentativa, e a demanda mãe do enxame retoma sem sondar o app.
- Demanda concluída cujo código já está na base deixa de aparecer como "falta entregar" no modo autônomo e no Estúdio.

## [0.54.0] - 2026-12-09

### Adicionado
- **Claude Code e Codex na TUI real do card (E6).** Os agentes nesses motores, inclusive o gerente do enxame, rodam a interface do próprio harness no card do Estúdio, como o agy. A permissão continua com o hub: um hook consulta a mesma política do modo ACP antes de cada ferramenta, e a sessão só recebe a tarefa depois que esse hook responde. O painel Time ganhou "Como cada motor roda" (automático, TUI ou ACP por motor); o automático usa a TUI com o Estúdio no ar.

### Corrigido
- Preparar o worktree (`npm ci`) e rodar o verify não travam mais o hub: as sessões que já estão abertas continuam respondendo, em vez de caírem juntas com "timeout initialize".
- No painel Time, os campos do enxame não aparecem mais em vermelho enquanto carregam.

## [0.53.0] - 2026-12-09

### Adicionado
- **Enxame e autonomia pelo painel Time.** O painel ganhou a seção Enxame (fases em paralelo, devs por fase e total de agentes do projeto, com aviso quando a conta não fecha com os tetos) e a seção Autonomia (manual, plano ou fábrica escura, e retomadas automáticas). Nada disso precisa mais ser editado à mão no `team.json`.
- **Enxame visível no Estúdio.** Cada fase aparece numa moldura com nome, estado e dependências; o gerente fica em destaque como líder e os devs aparecem desde a preparação do worktree.

### Corrigido
- Conflito entre devs da mesma fase não trava mais a fase: o dev recomeça em cima da integração e refaz a parte dele, em vez de o build repetir sem rodar ninguém.
- Dev bloqueado não derruba a fase: o resto é integrado e o gerente destrava na integração; se não der, a fase pede replanejamento sem perder o trabalho feito.
- Arquivo alterado no checkout ou pelo preparo do worktree não entra mais nos commits do hub, do dev ou do gerente.
- O hub commita sozinho o `team.json` salvo pelo painel na entrega local, sem pedir comando ao dono.
- `agy-hub autonomia --modo` troca só o modo e mantém as retomadas e os externos.
- O card do gerente do enxame aparece no Estúdio, e os campos de teto de agentes ficaram legíveis.

## [0.52.0] - 2026-12-08

### Adicionado
- **Enxame com gerente (E4).** Uma demanda grande se divide em fases na SPEC (`## Fases`, com dependências e arquivos). Cada fase ganha branch, worktrees e um time de até 5 devs (`enxame.devs_por_fase`), e fases independentes rodam ao mesmo tempo (`enxame.max_fases`, padrão 3), dentro dos tetos de agentes e por motor.
- **Papel gerente.** Um por fase: cutuca e relança quem parou, resolve conflito de merge só nos arquivos em conflito e revisa o código do time antes da revisão da demanda. Não edita SPEC, tarefas nem testes de outra fase, não aprova e não entrega.
- Fase pronta entra na demanda-mãe com verify; com todas integradas, a mãe segue revisão com lentes, e2e, document, aprovação e entrega.

### Corrigido
- O guarda dos comandos do dono não é mais contornável por truques de shell (aspas no meio da palavra, variáveis, `eval`, pipe para shell) e não bloqueia comandos normais do orquestrador. As operações do dono também são conferidas dentro do hub, e o orquestrador não grava nem roda script que tente se passar pelo dono.

## [0.51.0] - 2026-12-08

### Adicionado
- **Fábrica escura (E1).** Com `autonomia: "escura"`, o orquestrador aprova intent e SPEC, a esteira retoma sozinha bloqueio, esgotamento e falta de progresso (com teto por demanda) e entrega em `dev` quando checks, revisor e aprovação passam. `main` e áreas protegidas continuam com o dono. Pedidos externos (batedor, gatilho, webhook) só entram com `autonomia.externos`, que é do dono.
- **Verify confiável.** Uma trava por máquina impede suítes disputando CPU. Teste que cai por timeout roda de novo sozinho uma vez. Falha só em teste que o dev não tocou e que passa sozinho vira infra, não reprovação. Nenhum teste é pulado.
- **Agente sem `resultado.json` não trava a demanda.** O hub cutuca a sessão e relança com a conversa retomada antes de contar como infra.
- **Conta de teste do e2e.** O dono configura `e2e.conta` (nomes de variáveis `E2E_`/`TEST_`, nunca o segredo no git); tester sem login vira pedido ao dono, não bloqueio.
- **Claude Code e Codex como motores (E2).** Qualquer papel pode usar `claude` ou `codex` pelos adaptadores ACP oficiais, com a assinatura do dono. O hub força o modo que pede permissão, isola as configurações pessoais (`settingSources: []`, `CODEX_HOME` só com o login), escolhe modelo e esforço por papel e limita agentes por motor (`limites.agentes_por_motor`). Cota esgotada passa ao motor reserva.
- **Trocar token pelo painel (E3).** Portal e Estúdio ganham "Trocar token": o antigo para de valer na hora, inclusive em conexões abertas.
- **Reason Network como app padrão.** O doctor mostra a rede de agentes (daemon, MCP, time) e o setup explica a instalação, inclusive com relay próprio. O Batuta nunca instala nem faz login sozinho.

### Mudado
- O freio "3 demandas bloqueadas" agora avisa em vez de parar a fábrica (`freios.bloqueios: "pausa"` mantém o comportamento antigo).

### Corrigido
- A política de comandos avalia comandos em lista (`argv`) e scripts dentro de `bash -lc`, `cmd /c` e `powershell -Command`.
- O doctor só executa binários de caminho absoluto, sem shell, configurados na pasta do hub.

## [0.50.1] - 2026-12-08

### Corrigido
- Os testes que conferiam SPECs reais agora leem cópias mínimas em `tests/fixtures`. Com isso, a suíte fica verde também no repositório público.

## [0.50.0] - 2026-12-08

### Adicionado
- **O dev corrige com memória (F4).** A rodada de correção reabre a conversa do dev e do reviewer da rodada anterior, cada um só com os próprios itens. Nenhum processo fica vivo entre a entrega e o veredito.
- **Marcas no plano (F5b).**
  - O hub marca cada caixa do `plano.html` com a evidência: arquivo:linha, run ou comando.
  - Uma demanda grande anda fase por fase.
  - O plano fica protegido: o `approve` recusa um plano alterado fora do hub.
  - O Estúdio ganha um botão "Plano", que abre o plano isolado.
- **Volta seletiva (F6).** Depois de uma correção, a esteira repete só os estágios que o diff pode ter afetado. Os outros ficam presos ao commit que aprovaram. Na dúvida, repete.
- **Tipos de demanda (F7).**
  - Um bug só passa com prova do hub de que o teste falhava antes e passa depois.
  - Uma demanda de documentação não sobe o app.
  - A opção `e2e.navegador_visivel` mostra o navegador do tester no desktop.
  - O tester testa o próprio Estúdio com token, numa instância só de leitura.
- **Laço no hub (F8).** Com `laco: hub`, o hub roda o próximo estágio sozinho e só acorda o orquestrador quando há uma decisão a tomar.
- **Vagas (F9).** Várias demandas andam ao mesmo tempo quando os arquivos não se cruzam (`max_demandas`, `max_agentes`). Terminar tem prioridade sobre começar.

### Corrigido
- O hub espera o processo do agente sair de verdade ao encerrar, sem deixar processo órfão.
- Um bloqueio de ambiente no review retoma sem sondar o app.
- Erro de infraestrutura não conta mais como erro de ambiente.
- Agentes não conseguem rodar o hub nem escrever nos arquivos de estado da demanda pelo shell.

## [0.49.0] - 2026-12-07

### Adicionado
- **Ambiente não é defeito.** Falha de ambiente (app caiu, cota, rede) vira `aguardando_infra`: o hub retoma sozinho com teto (`infra.max_retomadas`, `infra.max_sondas`) e alerta ao esgotar, sem gastar rodada de código. O e2e vigia o app (sentinela), sobe de novo o app que morreu e avisa o tester com a hora da queda. Novo `agy-hub saude`.
- **Plano vira rubrica (F5a).** `agy-hub plano` lê o plano HTML (fases, itens, evidência por item) e gera SPEC e tarefas; o plano fica protegido e o status das fases acompanha a esteira.
- **Verify mais rápido sem perder garantia.** O verify do dev roda só os testes afetados (por import e por citação de caminho; na dúvida, roda mais); a suíte completa roda sempre na integração; aprovação, entrega e base reaproveitam o verify quando o commit é o mesmo e a árvore está limpa. Testes lentos marcados com `[estúdio real]`. Métrica `verify_por_estagio`.
- `.gitattributes` com `merge=union` para os docs de histórico, sem conflito entre demandas em paralelo.

### Corrigido
- Reviewer que reprova com gaps e marca `bloqueado` vira reprovação com checklist, não agente bloqueado.
- O dev só commita os arquivos da lista da tarefa (vale no índice, em renomeação e com anotação entre parênteses); falha em arquivo de outro dono não é bloqueio do dev.
- Shell do tester por lista de permissão: escrita só na `tmp` do run, git só leitura, sem `~`, `cd`, expansões nem ferramentas que escrevem.
- Checagem de saúde só em localhost e sem seguir redirect.

## [0.48.0] - 2026-12-07

### Adicionado
- **Worktree livre para o dev.** Nova ferramenta `remover_arquivos` no canal do hub (só para o dev, dentro do próprio worktree, item a item com nova conferência); `curl`/`wget` liberados só para a rede local, sem gravar fora do worktree; `docker compose` só com `team.json → docker: true`; criar link (`mklink`, `ln -s`, junction) é negado a todo agente; sessões rodam com `CI=true` e `npm_config_yes=true`.

### Corrigido
- **Refazer não joga trabalho fora.** Só refaz com reprovações sem convergência (a checklist que encolhe nunca refaz) e volta à ponta atual da base, preservando o que a revisão aprovou e merges da base.
- **Contador de ambiente** só conta falha (fail/erro) e zera quando o estágio passa.
- **e2e por linha de comando:** o tester ganha a pasta `runDir/tmp`; critério não executado por ambiente não vira falha de código nem volta ao build.
- **Revisão contra a base remota** (`origin/<base>`), e o `entregar` atualiza a base local depois do merge no GitHub.
- **Botão "Entregar como dono"** do Estúdio funciona (sem `confirm()`), mostra o resultado e registra evento.
- **Falta de credencial do git** no `entregar` vira instrução: `gh auth setup-git`.

## [0.47.0] - 2026-12-07

### Adicionado
- **Canal de entrega do hub.** O agente entrega o resultado chamando a ferramenta `entregar_resultado` de um servidor MCP do hub (`batuta`), em vez de gravar um arquivo fora da pasta dele. O hub valida na hora e devolve o erro ao próprio agente, que corrige no mesmo turno; regra de projeto, hook ou .gitignore deixam de barrar a entrega. `reportar_bloqueio` registra o motivo e o tipo (spec, ambiente, acesso).
- Vale para toda sessão ACP (agy e OpenCode) e para a TUI do agy. Ordem de leitura: canal → bloco json da resposta → arquivo. Chave `team.json → canal` (padrão ligado). Métricas contam entregas por via e motor.

### Corrigido
- Resumo do dia do batedor mede a idade pela data, não pela hora do arquivo (o teste quebrava sozinho com a virada do dia).

## [0.46.1] - 2026-12-05

### Corrigido
- **Ambiente não gasta tentativa.** Verify cujas falhas passam isoladas vira "verify instável" e o build segue; repetição de infra, agente sem resultado e permissão negada pela política não contam para `max_tentativas_build` (limite próprio `max_tentativas_ambiente`, padrão 5, que bloqueia, nunca esgota). A primeira reprovação da revisão sempre volta aos devs com a checklist.
- **Gap de verify com nome.** O gap e o motivo trazem até 5 testes que falharam (nome, primeira linha do erro e arquivo); o thrash compara esses nomes.
- **Verify e app do e2e sem as variáveis do Estúdio** (`AGY_SDLC_DENTRO_ESTUDIO` e afins), que faziam testes de hook falharem só dentro da esteira.
- **Entrega não volta ao build por teste instável:** reverifica isolados só os arquivos que falharam; passou, segue e registra.
- **Orientação para todos:** `specs/<slug>/orientacao.md` chega também ao tester, ao reviewer e ao document; o tester sabe que curl/wget são negados e que deve usar o Playwright.
- **Emenda da SPEC entra na branch:** o approve leva SPEC, tarefas e orientação atuais para o commit final.
- **Testes sem corrida de porta:** servidores de teste escutam na porta 0 (nem corrida entre suítes nem faixa reservada do Windows).
- `adopt` ignora `.agy-sdlc/team-origem.json` e `.agy-sdlc/autonomia.json`; `planejar-spec` exige listar os consumidores quando a SPEC muda um contrato de saída.

## [0.46.0] - 2026-12-05

### Adicionado
- **planf3 no próprio plugin** (`agy-sdlc:planf3`, MIT, crédito a disler/planf3). Em projeto adotado, o plano vive em `docs/planos/<slug>/plano.html`; `agy-hub plano caminho <slug>` devolve o mesmo caminho. Imagens desligadas por padrão (`team.json → planos.imagens: false`); a skill nunca marca caixa, quem executa é o time.
- **Skills do Matt Pocock obrigatórias.** O `doctor` exige `mattpocock-skills` e a planf3; `doctor --fix` instala o plugin oficial. Aviso quando há outra planf3 solta em `~/.claude/skills`.
- **`adopt` prepara a documentação dos agentes:** `docs/planos/`, `docs/adr/`, `docs/agents/issue-tracker.md`, `docs/agents/domain.md` e o bloco `## Agent skills` no `CLAUDE.md` ou `AGENTS.md`, mostrando o rascunho antes. O "Novo projeto" do portal leva tudo no commit da adoção.
- **Orquestrador engenheiro e arquiteto:** a persona ganhou "Como você decide" (menor mudança, fatias verticais, prova antes de opinião, parar no critério, bloqueio × melhoria, ADR curto) e "Gatilhos de skill" (grilling, domain-modeling, codebase-design, research, prototype, diagnosing-bugs, writing-for-agents, code-review, planf3).
- **Lado agy:** `tdd` com um teste por vez e fatia vertical; nova `reproduzir-bug` (teste que falha antes da correção); `revisar-spec` com os eixos padrões do projeto e conformidade com a spec.

## [0.45.2] - 2026-12-05

### Corrigido
- **Devs no OpenCode voltam a gravar arquivos.** O OpenCode 1.19 manda o caminho do arquivo relativo à pasta do agente; o hub o resolvia contra a raiz do repositório e negava toda escrita do dev ("escrita fora da área do papel"). Agora o caminho relativo resolve contra a pasta de trabalho da sessão; o que escapa dela continua negado.
- **Bloqueio com o motivo certo.** Quando um agente termina bloqueado ou sem resultado, o motivo da demanda cita a última permissão que o hub negou (regra e caminho), em vez de só "nenhum arquivo foi alterado".

## [0.45.1] - 2026-12-04

### Corrigido
- **Revisão objetiva, sem laço.** A primeira rodada vira uma checklist numerada (K1, K2…) com dono, arquivo:linha e o esperado; nas seguintes o reviewer só confere a checklist e o que mudou, e achado novo fora disso vira sugestão. No máximo 3 rodadas (`revisao.max_rodadas`): esgotou, a demanda vai para a sua caixa e só você libera mais. A rubrica fica em `specs/<slug>/rubrica-revisao.md` e entra no corpo da PR.
- **Resultado do agente sem depender de gravar o arquivo.** Se uma regra do projeto (por exemplo o Reversa) impede o agente de gravar o `resultado.json`, o hub aceita o mesmo JSON no fim da resposta. Recusa sem resultado para na hora, em vez de repetir como infraestrutura.
- **Orquestrador sem rodadas extras.** O gate final confere a rubrica; o que não bloqueia vai para o backlog e não abre demanda. Ajustes em série sobre uma demanda recém-concluída (`Corrige: <slug>`) avisam você na caixa.
- O orquestrador não altera nem apaga o estado da revisão e do pipeline, nem pelo editor nem pelo shell.

## [0.45.0] - 2026-12-04

### Adicionado
- **Sala de jogos na Fábrica.** Quem termina não fica parado na mesa: depois do confete, levanta e vai jogar sinuca, ping-pong ou totó em dupla (torcida e banco quando a sala enche). Quando a demanda termina, todos saem pela porta; se ela reabrir, quem ia embora volta.
- **Dev espera o veredito.** O dev que entregou fica na mesa com a ampulheta, "aguardando revisão", e só vai jogar depois que a revisão aprova. Se ela devolver trabalho para ele, volta a trabalhar.
- **Painel Time explicado.** Cada campo de revisão e de motor reserva ganhou uma explicação curta: o enxame é só da revisão (nunca do build), lentes e limites ficam desabilitados quando não contam.

## [0.44.0] - 2026-12-04

### Adicionado
- **Fábrica em qualquer ângulo.** Gire e incline o escritório com o botão direito (ou Alt + arrastar), com dois dedos no celular, com as teclas Q/E, R/F e H ou com os botões ↺ ↻ ⇡ ⇣ ⌂. A parede que fica na frente some, os monitores e placas acompanham o ângulo e o "Enquadrar" funciona em qualquer vista. O ângulo fica salvo por projeto.
- **Bonecos mais humanos.** Proporção de adulto, cotovelo e joelho, mãos e sapatos, rosto que pisca, 8 cabelos e barba, roupa detalhada por papel e sombra no chão. Sentam de verdade, digitam com o antebraço e andam com o joelho. O mascote do orquestrador continua igual ao do site, com animação nova.
- **Alertas de motor.** Quando o hub cai para o motor reserva, a caixa avisa qual agente, etapa, de qual motor e modelo para qual e por quê (inclusive o ajuste de esforço). Avisa também quando o motor principal volta. Mudança de motor, modelo ou esforço feita fora do painel Time vira alerta com o antes e o depois.

### Corrigido
- **O reserva segue o que você configurou.** Ao trocar de motor, o hub relê o `team.json` e usa o modelo e o esforço do papel naquele motor.
- **Cota por família de modelo.** A cota esgotada dos modelos Claude no agy não tira mais o Gemini do agy do ar.
- **"Abrir" da caixa de entrada.** Abre o item no lugar, sem recarregar: demanda bloqueada com o motivo e os botões Retomar e Orientar o orquestrador; sugestão da revisão com Virar intent e Descartar; Batedor e Freios na seção certa. O Retomar respeita a parada e avisa da pausa.
- **Modais fecham com clique fora e com Esc**, no Estúdio e no portal. Com alteração não salva, aparece "Descartar alterações?".

## [0.43.0] - 2026-12-04

### Alterado
- **A Fábrica virou um escritório virtual.** Recepção com a fila, baias dos devs, rack do hub, sala de revisão, bancada de testes, biblioteca de docs, sala de vidro do orquestrador, expedição e mesa de suporte. Sai o tema musical do palco.
  - O orquestrador é o mascote do Claude Code em voxel; dev, reviewer, tester e document são pessoas com cabelo, pele e roupa por papel, com pose por estado (digitando, pensando, bloqueado, esperando você, entregou, falhou).

### Adicionado
- **Monitor de cada mesa com os últimos passos reais do agente** (ferramenta e arquivo, falha, permissão negada, cutucada, relançamento), sem argumentos nem tokens.
- **Trilha das etapas** na parede e na faixa de baixo, com resultado e tentativa de cada uma.
- **Cartão do agente ampliado:** rodada do build, passos, permissões negadas, cutucadas, relançamentos, resultado e últimos passos.
- Ícone de bloqueio pelo motivo (cota, permissão, pergunta, infraestrutura), motivo do "esperando você", fila com o nome das demandas e freios (pausa, dreno, área protegida) na recepção e no rack.
- Confete na entrega e fumaça na falha, só na troca de estado; somem com "menos movimento".

## [0.42.0] - 2026-12-04

### Adicionado
- **Visão do projeto.** `VISION.md` na raiz, com objetivos, usuários, princípios, arquitetura, fora do escopo, barra de qualidade e áreas protegidas. O Estúdio tem um editor com prévia das seções, e o `adopt` cria o modelo.
  - As áreas protegidas da visão somam às dos freios; temas como auth, pagamentos e migrações viram padrões de arquivo.
  - O plano confere o intent contra a visão, e a lente de arquitetura da revisão recebe a seção Arquitetura.
- **Batedor nível 1, desligado por padrão.** Um agente só de leitura percorre o projeto por áreas (segurança, testes, arquitetura, desempenho, bugs, experiência, documentação, dependências) e propõe trabalho como **intents em rascunho**. Nada roda sem você aprovar.
  - Liga em `team.json` → `batedor`. Roda quando a fila de intents fica curta e o intervalo vence, nunca em pausa, parada ou dreno, e conta nos limites do dia.
  - Achado sem evidência `arquivo:linha` real cai. O que você recusa não volta, nem com outro título.
  - Botão "Rodar batedor" e cartão com a última rodada no Estúdio.
- **Conferência por amostragem.** Parte das entregas automáticas (e toda entrega que tocou área protegida) vira item na caixa para você conferir: "Tudo certo" ou "Achei um problema", que vira intent em rascunho.
- **Resumo do dia** em `.agy-sdlc/resumos/`, com entregas, reprovações, lições novas e o que espera você; vai à caixa e ao aviso.

### Alterado
- **Intent que não foi escrito por você só roda com o seu "Aprovar".** Rascunhos do batedor, gatilhos e sugestões da revisão aparecem em "Rascunhos esperando você", no Estúdio e na caixa. O orquestrador não consegue aprovar nenhum deles.
  - Intent aprovado fora do Estúdio (editando o arquivo ou pelo chat) aparece como "aprovado fora do Estúdio: confirme" e espera você, sem travar o modo ausente. No terminal, `agy-hub intent --aprovar <slug>` (só o dono).

## [0.41.0] - 2026-12-03

### Adicionado
- **Freios: limites que o código aplica, não o agente.**
  - **Áreas protegidas.** Entrega que toca área protegida só sai com você: no modo ausente e na autonomia do plano, o merge automático para. Configure em `team.json` → `protegidos`. `.agy-sdlc/`, `.claude/`, `CLAUDE.md`, `AGENTS.md` e licenças ficam sempre protegidos, em qualquer pasta. Renomear para fora da pasta e trocar maiúsculas não escapam.
  - **Limites do dia** em `team.json` → `limites` (demandas iniciadas, entregas automáticas, sessões e horas de agente; 0 = sem limite). Limite atingido pausa: nada novo começa, o que roda termina, e a pausa some na virada do dia. Três demandas seguidas bloqueadas ou esgotadas também pausam, e aí só você retoma.
  - **Parada com dreno.** "Terminar o que está em andamento e parar" no Estúdio e "Parar tudo" no portal: nada novo começa, o que roda termina, e então o Estúdio para. Prazo opcional; vencido, vira parada imediata e você é avisado do que ficou no meio.
  - **Verify na base depois da entrega.** Falhou: alerta, pausa das entregas automáticas e intent de correção em rascunho.
  - **Aviso de sobreposição** quando uma demanda nova toca arquivos de outra aberta.
  - **Painel Freios no Estúdio**, com protegidos, uso do dia contra cada limite, pausa, parada e o botão "Entregar como dono".
- **O vigia avisa quando o time pausa** por limite e respeita a parada com dreno: religa o Estúdio que cair no meio do dreno e só abre o orquestrador para terminar o que está em andamento. A pausa também aparece na caixa de entrada.

### Alterado
- **Só o dono libera.** Hooks impedem o orquestrador de usar `entregar --confirmado`, retomar a pausa geral, mudar limites, protegidos ou autonomia e mexer nos arquivos de controle de `.agy-sdlc`. Um comando que mexe em `.agy-sdlc` fora dos worktrees só passa com leitores conhecidos ou o próprio hub. Não é sandbox: o CONTRATO lista o que ainda escapa.

### Corrigido
- **Parar uma demanda no Linux encerra também o agente**, que antes ficava órfão. Processos seus abertos na pasta da demanda não são encerrados, só avisados.
- **Os testes não leem mais os projetos reais** de quem roda a suíte.

## [0.40.0] - 2026-12-03

### Adicionado
- **Caixa de entrada única no portal.** Uma lista só com tudo o que espera você, em todos os projetos, inclusive os desligados: pedido do navegador, demanda bloqueada ou esgotada, pergunta de agente, cota sem motor reserva, entrega em área protegida, SPEC ou intent por aprovar e achados do vigia.
  - Contador no topo, ordem por gravidade e idade. **Visto** tira do contador; o item só some quando a condição some.
  - **Abrir** liga o Estúdio do projeto, se preciso, e cai na demanda certa.
  - O Estúdio ganha o mesmo painel, filtrado no projeto.
  - Push sem duplicar o vigia: o que o vigia já avisa fica com ele; a caixa avisa pergunta de agente e cota sem reserva depois da mesma espera, e só quando o orquestrador está livre.
  - Textos mascarados e mostrados como texto puro.

### Alterado
- **Idioma padrão segue o navegador** (português, inglês ou espanhol) no portal e no Estúdio quando você ainda não escolheu.

## [0.39.0] - 2026-12-03

### Adicionado
- **Passagem de bastão entre sessões.** Quando a mesma tarefa recomeça em outra sessão (troca de motor por cota, troca pedida por você ou repetição por falha de infraestrutura), a sessão nova recebe um resumo do que a anterior fez: de onde veio e por quê, arquivos alterados, últimos passos e a última fala do agente. Sem modelo, até 6.000 caracteres, com segredos mascarados.
  - A sessão nova confere o diff antes de editar e não refaz o que já está pronto.
  - Se nada foi feito, o prompt fica como antes.

### Corrigido
- **Troca de motor pedida na TUI não se repete** na sessão seguinte, e a mensagem do mesmo lote chega uma vez só.
- **Mensagem sua enviada enquanto a sessão abre não se perde.**
- **Git lento não vira lista errada na passagem.** Cada operação tem um prazo único de 60 s (`AGY_SDLC_GIT_TIMEOUT_MS`); esgotado, a sessão segue com o prompt original.
- **Estúdio que não consegue gravar o próprio registro fecha**, em vez de ficar vivo sem dono. No Windows, a gravação tenta de novo quando o arquivo está em uso.
- **O portal, ao fechar, não religa mais nenhum Estúdio** que estava na fila do vigia.

## [0.38.0] - 2026-12-03

### Adicionado
- **Vigia da esteira no portal.** A cada 2 minutos o portal confere cada projeto e tenta destravar sozinho antes de chamar você. É código fixo, sem modelo e sem gastar cota.
  - Estúdio que caiu é religado. Depois de um reinício da VPS, os projetos que estavam ligados voltam sozinhos. Quando você para um projeto, ele fica parado.
  - Orquestrador parado com demanda em andamento é acordado com um resumo do estado, se o modo ausente ou a autonomia do plano permitir. Com você presente e sem autonomia, o vigia só avisa.
  - O que espera por você há mais de 15 minutos (pedido do navegador, demanda bloqueada, intent ou SPEC por aprovar) gera aviso, repetido a cada 4 horas enquanto durar.
  - Cada card do portal mostra o selo do vigia (em dia, agindo, avisou) e um painel com os últimos registros.
- **Avisos fora do Estúdio.** Web Push no celular ou no computador, pelo botão "Ativar avisos neste aparelho" do portal, e webhook opcional para integrar outro sistema ou um aplicativo futuro. O aviso nunca leva token nem segredo.
- **Despertador do orquestrador.** `agy-hub despertar --em +20m --nota "..."` agenda uma retomada. Em vez de ficar esperando, o orquestrador agenda e encerra o turno.
- **Textos em inglês, português e espanhol** para o vigia, os avisos e o despertador. Cada aparelho recebe o aviso no idioma em que foi ativado.

### Corrigido
- **A máscara de segredos não come mais o parêntese final** quando o segredo está no fim de um trecho entre parênteses.

## [0.37.0] - 2026-12-02

### Adicionado
- **Revisor cruzado.** Sem motor fixo para o reviewer, o hub escolhe um motor instalado, fora da pausa de cota e diferente do que construiu: o código de um modelo é revisado por outro. Se esse motor falhar, a revisão é refeita no de sempre. No diálogo **Time**, o reviewer ganha a opção **Automático** (`team.json` → `revisao.cruzada`).
- **Enxame de revisão.** Em demandas grandes (mais de 400 linhas ou 15 arquivos, sem contar SPEC, intent e lockfiles), além do reviewer de conformidade rodam em paralelo lentes de arquitetura, testes e segurança. Os gaps são unidos sem duplicados e uma lente com gap reprova tudo. Na Fábrica 3D, cada lente aparece na estação Revisão (`revisao.enxame`: `auto`, `sempre` ou `nunca`).
- **Sugestões da revisão.** O que não bloqueia vai para `specs/<slug>/sugestoes.json`, e no Estúdio cada sugestão pode virar um intent em rascunho.

### Alterado
- **A entrega só leva o commit revisado.** Depois da revisão só pode entrar texto e imagem em `docs/` (md, txt, png, jpg, gif, webp, mmd, pdf); código, executável, link ou submódulo novo devolve a demanda ao review. Na terceira volta, a demanda bloqueia com o alerta `entrega_volta`.
- **Entrega por GitHub conferida.** O merge da PR usa o commit exato que foi conferido (`--match-head-commit`); se a PR mudou, a entrega para.
- **Nada é descartado na entrega.** Mudança não commitada na pasta de integração é guardada em patch em `specs/<slug>/runs/` antes de qualquer restauração; sem cópia, a entrega para.
- **Revisão mal formatada reprova**, em vez de passar.

### Corrigido
- Entrega bloqueada por conflito ou tempo do verify ficava presa ao retomar; agora volta a concluída e o merge sem verify é desfeito.
- Salvar o diálogo **Time** antes de a lista de modelos carregar gravava linhas vazias.

## [0.36.0] - 2026-12-02

### Adicionado
- **Lições do projeto.** O reviewer e o tester podem anotar regras gerais que aprenderam numa demanda ("o módulo de lógica nunca altera a lista recebida"). Elas entram como notas no prompt do dev, do reviewer e do tester das próximas demandas, no máximo 20 (`team.json` → `licoes`).
  - Ficam em `.agy-sdlc/licoes.json`, local e fora do git. `licoes.ativo: false` desliga.
  - O orquestrador também ensina ao reprovar: `reject <slug> --gaps` aceita `{ "gaps": [...], "licoes": [...] }`.
  - Botão **Lições** no Estúdio: lista o que o time aprendeu, de onde veio e quantas vezes repetiu, com a opção de esquecer.

### Atualizar
- Em projeto já adotado, rode `adopt` de novo para o `.gitignore` ganhar a linha de `.agy-sdlc/licoes.json`.

## [0.35.0] - 2026-12-02

### Adicionado
- **Modo Fábrica 3D no Estúdio.** O botão **Fluxo | Fábrica**, no topo, troca os cards por um galpão em 3D. Cada agente aparece na estação da etapa em que está: entrada, build, integração, revisão, E2E, docs, aprovação, entrega ou conserto.
  - Cada boneco mostra pela pose, pela cor e pelo símbolo se está trabalhando, pensando, esperando você, bloqueado, com falha, pronto ou ocioso. Âmbar é só de quem espera você.
  - A placa mostra a ação atual ("Editar src/app.js", "Rodar npm test"). Argumento de comando, token e senha nunca aparecem.
  - As caixas andam com sentido: do dev à esteira, da esteira à revisão, de volta ao dono do erro e, depois da aprovação, para o caminhão.
  - Clique num boneco para abrir o agente no inspetor. Teclado, leitor de tela e movimento reduzido são atendidos, e funciona no celular.
  - Só visualização: não muda como o time trabalha. O 3D só é baixado por quem escolhe Fábrica; sem WebGL, o Fluxo continua na tela.
- **Textos em inglês, português e espanhol** para o modo novo.

### Alterado
- **Pontos de encaixe internos.** Rotas e telas novas do Estúdio e do portal passam a entrar em arquivos próprios. Nada muda no uso.
- **Avatares da lateral só animam quando o agente trabalha.** Com o time parado, a página do Estúdio quase não usa processador, no Fluxo e na Fábrica.
- **Nova dependência do Estúdio:** `three` 0.187.0, instalada sozinha na primeira abertura depois de atualizar.

## [0.34.0] - 2026-12-02

### Alterado
- **Navegador do projeto com o Google Chrome oficial.** Quando o pacote `google-chrome-stable` está instalado, o Estúdio usa ele no lugar do Chromium do Playwright: some a faixa "Chrome for Testing", e o login do Google e os sites aceitam melhor. O pacote se atualiza pelo `apt` e traz o perfil AppArmor do Ubuntu. O doctor avisa quando falta, e a seção 1b do `docs/instalacao-vps.md` mostra a instalação. Os perfis existentes continuam com os logins.

## [0.33.3] - 2026-12-02

### Corrigido
- **Copiar e colar no Navegador do projeto.** Com você no controle (Assumir), Ctrl+V (ou Cmd+V) cola no Chrome do projeto o texto do seu computador, e o que você copia lá chega à sua área de transferência. Se o navegador não deixar ler a área de transferência, o botão **Colar texto** abre um campo oculto para colar e tecle Enter (bom para chaves de API).
- **Navegador do projeto em alemão.** A VPS fica fora do Brasil e os sites respondiam no idioma do país do IP. O Chrome do projeto agora sobe em português do Brasil e no fuso de Brasília (`team.json → estudio.navegador.idioma` e `.fuso` trocam). Vale ao religar o navegador. O IP continua o da VPS, então avisos de cookies europeus podem aparecer.

## [0.33.2] - 2026-12-02

### Corrigido
- **Apagar um projeto deixava o navegador dele para trás.** O portal agora desliga o Chrome do projeto e apaga o perfil com os logins salvos junto com a pasta. A prévia antes de apagar avisa quando o projeto tem navegador.

## [0.33.1] - 2026-12-02

### Corrigido
- **Navegador caía e ficava em "conexão perdida".** Com o diálogo aberto, a tela agora reconecta sozinha em 2 s se o navegador do projeto continua ligado.

## [0.33.0] - 2026-12-02

### Adicionado
- **Navegador: borda enquanto o orquestrador age.** A tela do Navegador ganha uma borda âmbar quando o orquestrador está usando o Chrome, e o status passa a "Orquestrador agindo…". Assim você sabe quando não mexer.
- **Navegador: histórico das ações.** Ao lado da tela, a lista do que o orquestrador fez (hora, ação, alvo), lida da conversa dele. Texto digitado, valores de formulário e scripts nunca aparecem, e as URLs saem sem query nem fragmento.
- **Navegador: o orquestrador pede o controle.** `agy-hub navegador --pedir "<motivo>"` avisa você no Estúdio, abre o Navegador com a faixa do pedido e o botão Assumir em destaque, e espera até você clicar em Devolver. `--aguardar` continua esperando e `--cancelar` desiste. A regra 8 do orquestrador passou a usar isso para senha, 2FA e captcha.

## [0.32.0] - 2026-12-02

### Adicionado
- **Apps, fase 2: login OAuth e MCP por papel do time.**
  - **Verificar conexões** testa cada servidor no Claude Code e no OpenCode, marca os que precisam de login e mostra como autenticar em cada motor; o token fica no motor.
  - A coluna **Papéis do time** libera um servidor para dev, reviewer, tester ou document (`team.json → mcp`). O hub passa a aceitar qualquer MCP que um motor conheça: monta a definição com os valores para a sessão do agente, e a política de permissão segue valendo.
  - CLI: `agy-hub mcp --saude` e `mcp --papeis <nome> --lista dev,tester`.

## [0.31.1] - 2026-12-02

### Corrigido
- **Apps: adicionar no Claude Code com env ou headers falhava.** Os flags `-e` e `-H` do `claude mcp add` aceitam vários valores e engoliam o nome do servidor; agora o nome vem antes. Remover um servidor que o Claude não tem conta como ok.

## [0.31.0] - 2026-12-02

### Adicionado
- **Apps (MCP) no Estúdio.** Um botão no topo abre a tabela de cada servidor MCP em cada motor (Claude Code, agy, OpenCode), mostrando quando ele está desligado. O formulário adiciona um servidor stdio (comando, argumentos e env) ou http (URL e headers) nos motores marcados, e Remover tira de todos. Claude e agy são configurados pelos próprios CLIs, sem shell; o OpenCode pela chave `mcp` do `opencode.json`. Os valores de env e headers nunca voltam à página. CLI: `agy-hub mcp --listar | --adicionar '<json>' | --remover <nome> [--motores ...]`.

## [0.30.0] - 2026-12-02

### Adicionado
- **Navegador do projeto na VPS.** Novo botão Navegador no Estúdio, que só aparece no Linux sem tela. Ele liga um Chrome do projeto com os logins salvos (Xvfb, openbox, x11vnc e perfil em `~/.agy-sdlc/navegadores/<projeto>`). Você assiste ao vivo pelo noVNC, clica em **Assumir** para digitar senha ou 2FA e em **Devolver** para voltar a só ver. O orquestrador opera pelo MCP `navegador` (Playwright no CDP do projeto); os agentes do time não recebem esse navegador. O VNC usa um socket unix e o CDP escuta só em 127.0.0.1. CLI: `agy-hub navegador --subir|--parar|--estado`. O `doctor` confere as dependências, e a instalação, com o perfil AppArmor que mantém o sandbox do Chrome, está em `docs/instalacao-vps.md`.

## [0.29.0] - 2026-12-02

### Adicionado
- **Base e projeto em andamento no "Novo projeto" do portal.** Depois da chave, o portal lê as branches do repositório e você escolhe a base das demandas. Sem `dev`/`develop`, num repositório com histórico, ele sugere "Projeto em andamento": adota na branch padrão com `--ignorar-local` e não commita nada, em vez de criar uma `dev` local. Também pela CLI: `agy-hub novo --continuar --base <b> --andamento` e `--branches`.

## [0.28.3] - 2026-12-02

### Corrigido
- **Copiar no terminal do Estúdio.** O Claude Code liga o mouse do terminal e copia a própria seleção por OSC 52, que o terminal do Estúdio ignorava; agora o texto vai para a área de transferência. Botão direito sobre uma seleção (Shift+arrastar) também copia.

## [0.28.2] - 2026-12-01

### Corrigido
- **Janela de terminal abrindo a cada 60 s no Windows.** O Estúdio roda sem console e chamava o git e o taskkill sem esconder a janela; agora toda chamada de processo filho usa `windowsHide`, e um teste falha se aparecer uma sem.

## [0.28.1] - 2026-11-28

### Alterado
- **Portal com a marca Batuta.** A lista de projetos mostra a batuta soltando notas no lugar dos três logos, e o título e o ícone da aba passaram a dizer Batuta.

## [0.28.0] - 2026-11-28

### Adicionado
- **Marca Batuta no Estúdio.** O topo mostra a batuta em pixel, que marca o tempo e solta notas, e o nome Batuta no lugar dos três logos; o ícone da aba também mudou.
- **Dica própria nos botões de ícone.** Passar o mouse ou focar pelo teclado mostra o nome do menu numa etiqueta, sem o tooltip padrão do navegador.
- **Avatares em pixel.** As sessões aparecem com os personagens do site: o mascote do Claude Code no orquestrador, o arco do Antigravity nos agentes agy, o bloco do OpenCode e a batuta no hub. Cada um olha para os lados, pisca e faz movimentos sorteados; trabalhando, balança mais rápido. São desenhados no navegador, então a dependência `@dicebear` saiu.
- **Notas nos fios.** A mensagem em trânsito entre duas sessões virou notas musicais correndo pelo fio, no lugar da bolinha.
- **Notas musicais com código.** Ao ligar o som ou voltar para a lista de projetos, notas e símbolos de código saltam do botão. Respeita a preferência de movimento reduzido.

### Alterado
- **Métricas e Time só com ícone.** Os botões do topo (máquina, métricas, time e som) perderam a borda e o fundo.

### Corrigido
- **Atividade longa do orquestrador ainda ocupava o topo.** O indicador "ao vivo" agora tem no máximo 300 px.

## [0.27.0] - 2026-11-27

Lançamento público como **Batuta**, com as correções da auditoria de segurança.

### Adicionado
- **Site do Batuta.** Página estática bilíngue (inglês padrão, português no seletor do topo) em `site/`: palco com cortina e som, Como funciona, Recursos, Instalar, Roadmap, Changelog, Contribuir, Segurança e Licença.
- **Repositório público.** Licença MIT, guia de contribuição, README em inglês e `scripts/exportar-publico.mjs`, que exporta a árvore e barra vazamento de dado pessoal.
- **Painel do orquestrador no Estúdio.** Ao selecionar o orquestrador, as abas mostram Pendências, Sua vez (intents e SPECs em rascunho, entregas que esperam o seu OK), Alertas dos agentes e Decisões de `docs/decisions.md`.
- **`agy-hub confiar`.** Confirma um projeto clonado para que o plugin passe a agir nele.

### Corrigido
- **Projeto clonado agia sozinho.** Um repositório de terceiros com `.agy-sdlc/` subia o Estúdio e seguia modo ausente ou plano aprovado sem você confirmar. Agora só age em projeto que você adotou ou confirmou, e ignora `ausente.json` e token versionados no git.
- **Token do Estúdio legível pelos agentes.** A política de permissão nega leitura do registro do Estúdio e do portal e chamadas às rotas do orquestrador; os arquivos ficam com permissão 0600.
- **Status forjado com separador de linha Unicode.** `Status: approved` vale só na primeira linha `Status:` e linhas com U+2028/2029/0085 são rejeitadas; o texto externo dos gatilhos é limpo.
- **Brechas na lista de comandos negados.** `git -C ... push`, `rm` e `del` em qualquer forma e interpretador inline com rede, processo ou apagar passam a ser negados.
- **Pedido `GET //` derrubava o Estúdio e o portal.** Agora responde 400.
- **Painel local sem token.** `agy-hub painel` imprime o link com token, confere o Host e escapa todo texto na página (CSP com nonce).
- **Topo do Estúdio quebrava com nomes longos.** Projeto, demanda e atividade encurtam com reticências, com o texto inteiro no `title`.

## [0.26.2] - 2026-11-26

### Corrigido
- **Aba aberta ficava na versão antiga.** Quando o Estúdio reiniciava numa versão nova, a página aberta continuava com os arquivos velhos (por exemplo, a caixa do painel lateral que já tinha saído e sem os botões novos). Agora a página percebe a troca de versão, avisa e se recarrega sozinha.

## [0.26.1] - 2026-11-26

### Adicionado
- **Gatilhos em todos os projetos.** `gatilho github --todos` olha as issues de todos os projetos registrados, e `gatilho agendar` instala um único agendamento para a máquina (systemd de usuário no Linux, Agendador de Tarefas no Windows). Projeto adotado depois entra sozinho e atualizar o plugin não pede reinstalar nada. Para tirar um projeto: `team.json → gatilhos.github: false`.

## [0.26.0] - 2026-11-26

Confiança no trabalho dos agentes, a partir da palestra "All Code Is Slop (Except Mine)", de Lauren Tan: a verificação é o passo mais importante, e regra que importa vira checagem, não texto.

### Adicionado
- **Adiamento barrado no build.** Comentário novo com TODO, FIXME, XXX ou HACK no código (fora de markdown) reprova o build do dev, com `arquivo:linha`. O agente estima mal o próprio tempo e deixa para depois o que levaria minutos. Desliga com `team.json → barrar_adiamentos: false`.
- **Base verificada de novo na entrega.** Antes do merge, o hub junta a base atual (outra demanda pode ter entrado) e roda o `verify` de novo. Se quebrar, a demanda volta ao build com o erro. Se der conflito, ela fica bloqueada com os arquivos. Desliga com `reverificar_na_entrega: false`.
- **Recomeço do zero.** Depois de 2 reprovações seguidas (review, e2e ou aprovação), o build descarta o código da demanda e recomeça do commit inicial, com um prompt que pede uma solução nova e mais simples (`refazer_apos`, padrão 2; 0 desliga). A mesma falha duas vezes recomeça uma vez antes de bloquear.
- **Métricas de confiança.** Botão "Métricas" no Estúdio e `agy-hub metricas`: aprovadas de primeira, builds por demanda, mediana de horas do pedido à entrega e taxa de reversão na base, com uma linha por demanda.
- **Gatilhos externos.** `agy-hub gatilho github` (issues com o rótulo `agy-sdlc`), `gatilho texto` (cron, alerta) e `POST /api/gatilho` (webhook) criam intent em rascunho, com o texto de fora marcado como dado. Nada roda até você aprovar. Guia em `docs/instalacao-vps.md`, seção 5b.

### Alterado
- Personas:
  - dev: "faça agora" e "não copie gambiarra";
  - reviewer: reprova padrão ruim que será copiado e trabalho adiado;
  - document: ajuste pontual não vira decisão;
  - orquestrador: problema que volta vira teste ou lint, e ajuste pontual não vira regra.

## [0.25.0] - 2026-11-25

### Adicionado
- **Assumir um agente.** Botão "Assumir" no card (e no painel) de um agente trabalhando: o hub para de cutucar, de cobrar o resultado e de contar o tempo máximo daquele agente. Você controla pelo terminal do card: Esc, outro modelo (`/model` no agy, Ctrl+P no OpenCode), conversa.
  - Quando o agente gravar o `resultado.json`, o estágio segue sozinho e o orquestrador recebe como sempre.
  - "Devolver" entrega de volta ao hub, que volta a vigiar.
  - O card assumido fica com borda azul e o status "você no controle"; o orquestrador não mexe nele.

## [0.24.1] - 2026-11-25

### Corrigido
- A logo do card acompanha o motor do agente: depois da troca (cota → reserva, ou Trocar motor), o card do dev mostra a logo do OpenCode, não a do Antigravity.

## [0.24.0] - 2026-11-25

### Adicionado
- **O modo ausente volta sozinho.** Parado, ele não dependia de ninguém para continuar parado: agora o Estúdio confere a cada minuto e acorda o orquestrador quando
  - chega a hora marcada: `ausente --parar --motivo "..." --retomar-em +80m` (ou `17:15`, ou data ISO), por exemplo o reset da cota;
  - o projeto anda (você aprovou um intent, uma demanda mudou de estado);
  - há pendência e passaram 30 min (no máximo 6 vezes seguidas sem progresso).
  - Sem pendência (tudo entregue, ou esperando você aprovar algo), ele não acorda.
- **Caixa de mensagem nos cards de agente sem terminal (ACP)**, com anexos. A mensagem entra no próximo turno do agente.

### Alterado
- O painel lateral do agente perdeu a caixa de texto (agora repetida): ficam Cutucar, Relançar e Trocar motor.

### Corrigido
- **Troca de motor no Windows deixava o agy vivo.** Fechar o terminal não encerrava o processo do agy (nem os MCPs filhos dele). Agora a árvore inteira é encerrada.
- **O card não mostrava o OpenCode depois da troca.** O card ficava em "erro" pelo erro da sessão anterior (cota) e o terminal antigo do agy, ainda vivo, impedia o OpenCode de aparecer. Agora o card considera só a sessão atual e abre o OpenCode limpo, no lugar do agy.

## [0.23.0] - 2026-11-25

### Adicionado
- **Trocar o motor de um agente no meio da tarefa.** No painel do agente (Estúdio), escolha o motor (agy ou OpenCode) e, se quiser, o modelo, e clique em Trocar motor: a mesma tarefa recomeça numa sessão nova no escolhido. O orquestrador faz o mesmo com `agy-hub controle <slug> <agente> trocar --motor opencode [--modelo X]`.

### Corrigido
- **Cota esgotada travava o agente.** O aviso do agy ("Individual quota reached ... Resets in 1h17m43s") não era reconhecido: o hub cutucava a cada 8 min e relançava a sessão, sem sair do lugar. Agora a sessão encerra na hora e a tarefa vai ao motor reserva (Time → Motor reserva). O motor esgotado fica de fora até o reset que ele anunciou, não só 30 min.
  - Sem motor reserva, o orquestrador recebe o alerta `cota`, com a hora em que a cota volta e o comando para trocar o motor.
- Uma sessão nova do mesmo agente não relê os pedidos (mensagem, troca) que a anterior já atendeu.

## [0.22.0] - 2026-11-25

### Adicionado
- **Anexos na caixa de mensagem.** Imagem ou qualquer arquivo (PDF, CSV, planilha, zip, código), até 25 MB cada, pelo botão de clipe, colando (Ctrl+V) ou arrastando para a caixa.
  - Cada anexo vira uma etiqueta acima da caixa (miniatura na imagem, extensão nos outros), com × para tirar; Backspace com o texto vazio tira o último.
  - No Enter, os caminhos vão entre aspas junto com o texto, numa mensagem só. Dá para mandar só anexos.
  - Os arquivos ficam em `.agy-sdlc/anexos/`, com o nome original limpo (sem pasta, sem acento). A pasta tem o próprio `.gitignore`: nunca entra em commit, nem nos projetos adotados antes desta versão.

## [0.21.0] - 2026-11-25

### Adicionado
- **Caixa de mensagem sob cada terminal do Estúdio.** Escrever na caixa acontece no navegador, sem atraso, e o Enter manda a mensagem inteira de uma vez (colagem seguida de Enter). Numa VPS longe (cerca de 250 ms de ida e volta), digitar direto no terminal esperava a volta de cada tecla; com a caixa, essa espera acontece uma vez por mensagem.
  - Shift+Enter quebra linha.
  - Com a caixa vazia, Enter, Esc, setas, Tab e Ctrl+C vão direto ao terminal (menus e interrupção). Esc vai ao terminal sempre.
  - Imagem colada na caixa vai pelo mesmo caminho do terminal.
  - O terminal continua aceitando digitação direta.

## [0.20.2] - 2026-11-25

### Corrigido
- **e2e sem Google Chrome (VPS).** O Playwright MCP procura o Chrome estável (`/opt/google/chrome`) por padrão; numa máquina só com o Chromium do Playwright, a primeira ação do tester falhava ("Chromium distribution 'chrome' is not found"). Sem Chrome instalado, o hub e o `doctor` passam `--browser chromium`. O `doctor` também confere se o Chromium está baixado e, com `--fix`, baixa.
- **Coautor nos commits do orquestrador.** O Claude Code acrescenta `Co-Authored-By` por padrão. O `doctor` confere `attribution.commit = ""` em `~/.claude/settings.json` e, com `--fix`, grava.
- **Portal dava um Estúdio vivo como parado.** A checagem tinha 1,5 s; um Estúdio ocupado estourava o prazo e o portal respondia 503 e, pior, a varredura de órfãos podia encerrar os agentes dele. Agora processo vivo que só demora conta como ocupado; parado é conexão recusada ou processo morto. O proxy guarda o "no ar" por 5 s, em vez de checar a cada pedido.
- Testes do portal sem prazo fixo frágil (falhavam cerca de 1 em 6 execuções).

## [0.20.1] - 2026-11-24

### Alterado
- **Portal com acabamento mais fino:**
  - barra do topo translúcida e fixa, com o conteúdo passando por baixo;
  - botões reagem no toque (leve compressão);
  - o menu ⋯ nasce do botão que o abriu;
  - as janelas aparecem como um material (desfoque e escala), com o fundo recuando para dar foco;
  - o aviso entra e sai pelo mesmo caminho;
  - os cards têm uma leve elevação ao passar o mouse;
  - os números dos indicadores têm largura fixa;
  - o hash e o tempo do último commit nunca são cortados (só a mensagem, com o texto completo no título);
  - o portal respeita "reduzir movimento", "reduzir transparência" e "mais contraste".

### Corrigido
- A janela "Novo projeto" mostrava, já no começo, o passo da chave e o botão "Já adicionei". O estilo dos componentes vencia o atributo `hidden`.

## [0.20.0] - 2026-11-24

### Adicionado
- **De quem é a vez (F3).** O pipeline em "aguardando aprovação" é o gate do orquestrador, e não pedia nada ao dono, o que confundia. Agora o Estúdio distingue:
  - "orquestrador revisando", enquanto o gate é dele;
  - **"Aguardando você"**, quando o orquestrador para no prompt esperando resposta: OK de push/PR, uma pergunta ou o plano. Nesse caso aparece um botão roxo no topo, que leva ao terminal dele, com notificação e som.
  - O portal mostra "aguardando você", "agentes trabalhando" ou "orquestrador trabalhando" em cada projeto, e coloca primeiro os que esperam você. Fica disponível em `GET /api/vez`.
- **Cota por projeto (R1, Linux com systemd).** Cada Estúdio sobe numa unidade própria (`agy-projeto-<nome>`) com `MemoryMax` (padrão 16G), `CPUQuota` (600%) e `TasksMax` (4096). Os valores mudam em `team.json → estudio.limites { memoria, cpu, tarefas }` ou em `AGY_SDLC_LIMITE_*`. Um build pesado não derruba os outros projetos, e **Parar** encerra a árvore inteira: orquestrador, agentes e apps de e2e. `AGY_SDLC_SYSTEMD=0` volta ao modo antigo.
- **Varredura de órfãos (R3, Linux).** A cada 2 min, o portal encerra processos que sobraram dentro de um projeto parado (pasta ou worktrees) e registra no log. Shells (bash, tmux, ssh) nunca entram. `AGY_SDLC_ORFAOS=0` desliga.

## [0.19.1] - 2026-11-24

### Corrigido
- Monitor da máquina: o próprio `ps` usado na medição aparecia no topo da lista de processos.

## [0.19.0] - 2026-11-24

### Adicionado
- **Portal com cara de produto:**
  - cabeçalho com os logos;
  - cards de projeto com repositório no GitHub (com link), branch e base, último commit, demanda e porta;
  - botões com ícones e janelas para Novo projeto, Ajuda e Apagar.
- **Apagar projeto (menu ⋯):**
  - antes de apagar, mostra os commits fora do GitHub e os arquivos sem commit;
  - exige digitar o nome do projeto;
  - para o Estúdio e apaga a pasta, os worktrees e a chave SSH do projeto;
  - só apaga dentro da pasta de projetos; o repositório no GitHub fica.
- **Uso do servidor no portal:** CPU, memória, disco e carga, mais o painel "Processos" no estilo htop, com núcleos, memória, swap, disco e os processos que mais consomem.
- **Monitor da máquina no Estúdio:** um ícone no topo abre o mesmo painel no estilo htop, que se atualiza a cada 2 s.
- **Ajuda no portal:** como criar um projeto e como cadastrar a deploy key no GitHub.

### Alterado
- O topo do Estúdio mostra os logos do Claude, do Antigravity e do OpenCode, sem o nome.

### Corrigido
- **Painel Team preso em "carregando modelos".** A lista de modelos (`agy models` e `opencode models`) rodava de forma síncrona e travava o servidor do Estúdio na primeira abertura. Agora roda em segundo plano e já fica pronta quando o Estúdio sobe.
- **Texto perdido no terminal do orquestrador.** Uma rajada de teclas (ditado, automação, digitação rápida) perdia trechos dentro do Claude Code. O caminho navegador → portal → Estúdio → terminal foi medido sem perdas: 3.000 de 3.000 teclas. A correção é que agora o Estúdio entrega rajadas como colagem (*bracketed paste*). Teclas de controle continuam saindo na hora e na ordem.

## [0.18.0] - 2026-11-24

### Adicionado
- **Novo projeto pelo portal.** O botão "+ Novo projeto" pede nome e origem.
  - **GitHub:** o portal gera uma chave SSH só do projeto (`~/.ssh/agy_<nome>`, Host `github-agy-<nome>`) e mostra a parte pública com o link de Deploy keys. Depois de você colar a chave com "Allow write access", ele clona, usa `dev`/`develop` do remoto como base (ou cria `dev`), adota o agy-sdlc, commita a adoção e abre o Estúdio. Nenhum token do GitHub fica no servidor.
  - **Vazio:** cria `main` e `dev`, adota e abre.
  - O clone roda num processo separado (`agy-hub novo`), e o portal não trava. Uma chave ainda não aceita dá uma mensagem clara.
- **Parada de Estúdios ociosos.** O portal para o Estúdio que está ocioso há `AGY_SDLC_OCIOSO_MIN` minutos (padrão 60; 0 desliga). Ocioso é: sem página aberta, sem demanda rodando ou aguardando aprovação, sem modo ausente e sem saída nos terminais nos últimos 2 min. O Estúdio informa isso em `/api/ocioso`.
- **Projeto parado:** abrir `/<nome>/` mostra o botão "Ligar e abrir".

### Corrigido
- O portal só redesenha a lista quando algo muda. Antes, o redesenho a cada 5 s podia engolir o clique em Abrir.
- Guia da VPS: o serviço do portal com `KillMode=process`. Sem isso, reiniciar o portal derrubava os Estúdios que ele ligou.

## [0.17.0] - 2026-11-24

### Adicionado
- **Portal de projetos (`agy-hub portal`).** Um endereço só para todos os projetos: `/` lista os projetos com o estado da demanda mais recente e os botões Abrir, Ligar e Parar; `/<nome>/` abre o Estúdio do projeto. O portal encaminha a página, a API, o SSE e o terminal (WebSocket). O portal tem token próprio, e cada Estúdio continua exigindo o dele. O nome do projeto é a pasta em minúsculas, sem acento, ou `team.json → estudio.nome`. Entram os projetos cujo Estúdio já subiu uma vez e as pastas de `AGY_SDLC_PROJETOS`. Na VPS, o túnel passa a apontar para o portal, e o domínio não muda mais quando entra um projeto novo.

### Alterado
- **Estúdio funciona atrás de um prefixo.** A página usa caminhos relativos, e o token e as preferências guardados no navegador são separados por projeto. Atrás do portal, o cabeçalho mostra "← Projetos". O Estúdio aceita a origem do portal (porta 4700 ou `AGY_SDLC_PORTAL_PORTA`).

## [0.16.0] - 2026-11-24

### Adicionado
- **Gravação do e2e.** O tester grava vídeo (`.webm`, com um capítulo por critério) e trace do Playwright em cada e2e. O hub guarda os dois em `runs/e2e-N/tester/playwright-mcp/` e empacota o trace em `trace.zip`. No Estúdio, a aba Resultado do card do tester mostra o vídeo e o link do trace, que abre em trace.playwright.dev ou com `npx playwright show-trace`. O MCP playwright roda com `--caps devtools`; o `doctor --fix` atualiza o registro no agy e mantém a versão fixada.

### Alterado
- **Falha de infra repete o estágio, em vez de voltar ao build.** Antes, um agente que terminava sem `resultado.json` (caiu, travou, baixou o navegador no meio) contava como reprovação: o dev refazia um código correto e a demanda gastava uma tentativa. Agora o hub repete o mesmo agente numa pasta de run nova (`e2e-1b`…) até `team.json → max_repeticoes_infra` vezes (padrão 2), sem contar tentativa. Se esgotar, o estado fica `bloqueado` com o motivo `infra: …` e chega o alerta `infra_esgotado`. Cada repetição aparece em `.agy-sdlc/eventos.jsonl` (`tipo: infra`) e gera o alerta `infra_repeticao`.

## [0.15.4] - 2026-11-24

### Corrigido
- **Estúdio atrás de túnel (VPS + Cloudflare Access).** O terminal não abria e nada aceitava digitação: a página em `https` tentava `ws://`, que o navegador bloqueia, e o servidor só aceitava origem `127.0.0.1`/`localhost`. Agora o terminal usa `wss://` quando a página é `https`. A origem pública entra em `AGY_SDLC_ESTUDIO_ORIGENS` (separadas por vírgula) ou em `team.json → estudio.origens`; só `https`, com origem exata. O token continua obrigatório.

## [0.15.3] - 2026-11-24

### Corrigido
- **Estágio morto por falta de RAM.** O Claude Code encerra os shells em segundo plano quando a memória aperta, e o estágio do hub roda num deles. No Prumo isso matou o build 3 vezes, e o modo ausente parou à espera do dono. Agora o Estúdio abre o orquestrador com `CLAUDE_CODE_DISABLE_BG_SHELL_PRESSURE_REAP=1`.

## [0.15.2] - 2026-11-23

### Corrigido
- **Linux: limpeza de processos esquecidos.** O hub encerrava só o processo raiz, e os filhos (por exemplo, o servidor que um smoke subiu) continuavam vivos segurando o worktree. Agora ele encerra a árvore inteira, como o `taskkill /T` já fazia no Windows.
- **Linux: terminal do Estúdio que não fechava.** Parar um terminal mandava só SIGHUP, que um programa travado ignora (o agy esperando login, por exemplo). Agora, se o processo continua vivo 2 s depois, recebe SIGKILL.
- **Testes:** os testes que sobem o Estúdio no próprio processo usam o agy falso. Antes eles abriam o agy real, que sem login travava a suíte. A suíte passa no Ubuntu 24.04 (62 de 62), validada na VPS de trabalho.

## [0.15.1] - 2026-11-23

### Corrigido
- **Demanda esgotada parava o orquestrador.** O hook Stop não contava o estado `esgotado` como pendência, então o orquestrador podia encerrar o turno sem tentar de novo. Agora a pendência pede diagnóstico e uma de duas saídas: retomar com `--mais-tentativas 2` ou escalar. Enquanto isso, nenhuma outra demanda começa.
- **O motivo da falha do verify sumia.** O gap guardava só as últimas 30 linhas da saída, e o nome do teste que falhou (por exemplo, `panicked at tests/login.rs:42`) ficava de fora. Agora o gap traz também as linhas de falha do meio da saída. A saída inteira vai para `runs/<build>/integracao/verify.log` e para `runs/<build>/dev-N/verify.log`.

## [0.15.0] - 2026-11-23

### Adicionado
- **Autonomia do plano** (padrão, `team.json → autonomia: "plano"`). A SPEC que o dono aprovou autoriza o plano inteiro, mesmo com ele presente. O orquestrador:
  - conduz os estágios e entrega na base de integração com `HUB entregar <slug>`, sem `--confirmado` e nunca em `main`/`master`;
  - segue para a próxima SPEC aprovada, uma demanda por vez, sem perguntar se pode prosseguir.
- O hook Stop do card Orquestrador vale nesse modo também: com trabalho autorizado pendente, ele devolve a próxima ação em vez de deixar o turno acabar numa pergunta.
- `HUB autonomia [--status | --parar --motivo "..." | --modo plano|manual]`. O `--parar` é para escalar pela lista fechada; o hook volta a valer quando o progresso muda. `autonomia: "manual"` mantém o fluxo antigo (pergunta antes de entregar).

### Mantido
- SPEC em rascunho e intent novo continuam sendo gate do dono quando ele está presente (no modo ausente, o orquestrador aprova a SPEC, como na 0.14.1).

## [0.14.2] - 2026-11-22

### Corrigido
- **Reiniciar o Estúdio mudava a porta.** Sem `--port`, ele pegava a primeira porta livre a partir da 4710. Com dois projetos reiniciados juntos, as portas trocavam e o link salvo abria o projeto errado. Agora ele volta à porta do registro anterior (`estudio-servidor.json`) quando ela está livre.

## [0.14.1] - 2026-11-22

### Corrigido
- **Modo ausente parava para pedir aprovação de SPEC.** O hook só enxergava demandas com `pipeline.json`; intent aprovado com SPEC por escrever ou em rascunho ficava invisível, e o orquestrador encerrava o turno perguntando. Agora esses intents viram pendência:
  - sem SPEC ou em `draft`: o orquestrador escreve ou revisa, aprova ele mesmo (`Status: approved (modo ausente, orquestrador)`) e registra em `docs/decisions.md`;
  - SPEC aprovada: `init` e o laço do `run`, uma demanda por vez, respeitando as dependências do intent.
- Intent em `draft` continua sendo do dono, e merge em `main`/`master` continua exigindo `--permitir-main`.

## [0.14.0] - 2026-11-21

### Adicionado
- **Esforço de raciocínio por papel.** O painel Time ganhou a coluna Esforço, que mostra só os níveis do modelo da linha. Exemplos: glm-5.3-flash tem low, high e max; gemini-4-hydrogen vai de low a xhigh; deepseek-v4-pro tem high e max. Modelo sem níveis aparece como "fixo". O valor fica em `team.json → esforco` e vale nos dois motores:
  - agy por ACP: o nível vai no id do modelo;
  - agy na TUI: `--model <base> --effort <nível>`;
  - OpenCode: `set_config_option effort`.
- **Nível mais próximo.** Se o modelo em uso não tiver o nível pedido (por exemplo, quando o motor reserva assume), o hub usa o nível mais próximo; no empate, o menor. Isso fica registrado no evento `esforco-ajustado`.
- **Esforço do orquestrador** no painel Time (`estudio.esforco_orq`). O Claude Code abre com `--effort`, e o painel de início mostra o nível.
- O subtítulo do card mostra modelo e nível (por exemplo, "glm-5.3-flash · max"), e o log da sessão registra o esforço aplicado.

### Corrigido
- Vários devs do agy abrindo juntos às vezes falhavam ao marcar a pasta como confiável. No Windows, a gravação do settings do agy dá erro se outro processo está lendo o arquivo naquele instante; agora ela tenta de novo.

### Mudado
- No painel Time, a coluna Modelo do agy lista o modelo base ("gemini-4-hydrogen"), e o nível fica na coluna Esforço. Os `team.json` antigos continuam valendo.

## [0.13.1] - 2026-11-21

### Corrigido
- **A lateral mostra só a demanda atual.** Na 0.13.0, as outras demandas ativas (por exemplo, uma bloqueada) continuavam listadas abaixo do seletor. Agora todas ficam só no painel ao lado. Sem demanda escolhida, o seletor mostra a mais recente.

## [0.13.0] - 2026-11-21

### Mudado
- **Demandas na lateral viraram um seletor.** A lateral mostra a demanda atual (com o estado em badge e o total) e só as outras ainda ativas; as concluídas saem da lateral e sobra espaço para os agentes. Clicar no seletor abre um painel ao lado com todas as demandas, separadas em "Em andamento" e "Concluídas", com data, badge colorido por estado e filtro por nome. Fecha com Esc ou clique fora.

## [0.12.3] - 2026-11-21

### Corrigido
- **Terminais do Estúdio em preto e branco** (Claude Code e agy). Quando o Estúdio era aberto por um shell com `NO_COLOR` (como o de um agente que reinicia o Estúdio), os terminais herdavam a variável e desligavam as cores. Agora os terminais sempre recebem `TERM=xterm-256color` e `COLORTERM=truecolor`, sem `NO_COLOR`/`FORCE_COLOR`.

## [0.12.2] - 2026-11-21

### Corrigido
- **O orquestrador do Estúdio abria o painel antigo** (`http://127.0.0.1:4700`) a cada demanda. O painel é para quem conduz fora do Estúdio; dentro dele, o Estúdio já mostra os agentes, os estágios e o histórico.

## [0.12.1] - 2026-11-21

### Corrigido
- **Shift+Enter nos terminais do Estúdio enviava a mensagem** em vez de quebrar a linha (só Alt+Enter funcionava). Agora Shift+Enter manda a nova linha que o Claude Code e o agy entendem.

## [0.12.0] - 2026-11-21

O orquestrador pode rodar com outro LLM (GLM, DeepSeek, Qwen, MiniMax, OpenCode Go) e assume um deles sozinho quando a cota do Claude acaba.

### Adicionado
- **Perfis de LLM do orquestrador**, lidos do claude-kit (`~/.claude-kit/profiles.json` e `secrets.env`), os mesmos dos atalhos `ccd`, `glm`, `cqwen`. O card do orquestrador parado mostra "Iniciar" e "com GLM", "com DeepSeek", "com Claude"…; a troca continua a mesma conversa (ou começa outra, se marcado).
- **Botão ■ no card do orquestrador** para pará-lo (segundo clique confirma).
- **Orquestrador reserva** (painel Time): com a cota do Claude esgotada, o Estúdio reinicia o orquestrador no perfil escolhido, na mesma conversa, manda continuar e avisa. No máximo uma troca a cada 30 min.
- O card mostra o perfil em uso ("Claude Code · GLM").

### Corrigido
- O orquestrador herdava as variáveis `ANTHROPIC_*` do terminal que abriu o Estúdio (podia rodar com outro provedor sem você saber). Agora o ambiente é limpo a cada início.
- Voltar ao Claude original numa conversa que rodou em outro perfil dava "issue with the selected model": o Claude Code reaproveita o modelo gravado na sessão. O Claude original agora abre com `--model` explícito.

## [0.11.3] - 2026-11-20

### Corrigido
- **A lista "Sessões" da lateral mostrava agentes que já tinham terminado.** Agora ela segue o palco: ficam o orquestrador, o Hub e os agentes trabalhando ou que precisam de atenção. Os encerrados ficam a um clique, no item "N encerradas · mostrar" (ou no botão "Mostrar encerradas").

## [0.11.2] - 2026-11-20

### Corrigido
- **Ctrl+V nos terminais do Estúdio não colava.** O xterm mandava `^V` ao programa em vez de deixar o navegador colar; por isso a imagem colada não subia e o texto ditado (Wispr Flow, que cola com Ctrl+V) não entrava. Agora Ctrl+V (e Ctrl+Shift+V) cola de verdade: texto vai ao terminal, imagem vira arquivo no projeto.
- **Ctrl+C com texto selecionado copia** (sem seleção continua interrompendo).
- **Seleção caía na linha de cima com zoom diferente de 100%.** O xterm media o mouse sem contar a escala do palco; o Estúdio corrige as coordenadas antes.

## [0.11.1] - 2026-11-20

### Corrigido
- **`adopt --ignorar-local` deixava arquivos pendentes no `git status`** (`.agy-sdlc/team.json`, `intent/TEMPLATE.md`, `docs/*.md`). Agora `.agy-sdlc/` e `intent/TEMPLATE.md` vão para o `.git/info/exclude`, e os `docs/*.md` não são criados: o `info/exclude` vale para todos os worktrees, e ignorá-los tiraria a documentação do commit da demanda. Quem cria e commita os docs é o agente document, na branch da demanda (o prompt dele agora diz para criar o arquivo quando faltar).

## [0.11.0] - 2026-11-20

O OpenCode cobre o time inteiro, e assume quando a cota do motor do papel acaba.

### Adicionado
- **Motor reserva.** `team.json` → `motores.reserva` (ou o painel Time). Se a API do motor do papel falhar mesmo depois das tentativas (cota esgotada, 429, 5xx), a mesma tarefa roda de novo no reserva, numa sessão nova, e o orquestrador recebe um alerta. O motor original fica 30 min de fora: as próximas sessões já abrem no reserva.
- **Time inteiro no OpenCode, validado de verdade:** devs em paralelo (cada um no seu worktree), reviewer, tester com navegador (Playwright MCP) e document. Num projeto de teste a demanda passou por build, review, e2e 3/3 e documentação em cerca de 3 min.
- **Navegador do tester preso ao app em teste.** O Playwright MCP do papel abre com `--allowed-origins` (a origem do `run`, em 127.0.0.1 e localhost). Vale para qualquer motor; no OpenCode o pedido de permissão do MCP chega sem a URL, então a trava fica no próprio MCP.
- `doctor` exige o OpenCode também quando ele é o motor reserva.

## [0.10.0] - 2026-11-20

A sessão do OpenCode aparece no card com a TUI real dele.

### Adicionado
- **TUI real do OpenCode no card.** O hub sobe o `opencode acp` com um servidor local (127.0.0.1, porta própria e senha aleatória) e o card abre `opencode attach` na mesma sessão. Você vê o OpenCode trabalhando como no terminal, e o hub continua decidindo as permissões. A senha fica num arquivo da pasta do run que o navegador nunca recebe; sem ela o servidor responde 401.
- **Reabrir a conversa do OpenCode.** Depois que a sessão termina, o card volta aos eventos com o botão "Abrir TUI", que reabre a conversa com `opencode --session`, já com a configuração do time.

### Corrigido
- **Agentes do OpenCode herdavam as instruções pessoais do usuário** (`~/.claude/CLAUDE.md` e skills externas): o reviewer chegou a responder no estilo pessoal. Agora o OpenCode do time abre sem elas; o `AGENTS.md` do projeto continua valendo.
- A tela salva de uma sessão do OpenCode reaparecia embaralhada depois do fim (TUI de tela cheia); o card volta aos eventos.
- A trava do `trustedWorkspaces` do agy desistia sem marcar a pasta quando lia o arquivo pela metade; agora tenta de novo por até 30 s.
- Testes do Estúdio escolhiam portas reservadas pelo Windows (EACCES) de vez em quando.

## [0.9.0] - 2026-11-20

O time pode misturar motores: cada papel escolhe o agy (Gemini) ou o OpenCode, e o modelo.

### Adicionado
- **OpenCode como motor do time.** O hub abre o `opencode acp` pelo mesmo protocolo do agy: mesmos eventos no card, alertas, retomada e escolha de modelo. Comando, edição e rede passam pela política do hub; pasta fora do projeto o próprio OpenCode nega. A persona do papel vai no começo da tarefa.
- **Motor e modelo por papel** no `team.json` (`motores`, `modelos.agy`, `modelos.opencode`). O padrão do OpenCode é `opencode-go/glm-5.3-flash`. O formato antigo de `modelos` continua valendo, como modelos do agy.
- **Painel "Time" no Estúdio.** Botão na barra de topo: motor e modelo de cada papel, com as listas tiradas de `agy models` e `opencode models`. Grava no `team.json` e vale da próxima sessão em diante.
- **Logo do OpenCode** nos cards, na lista de sessões e nas notificações.
- **`doctor`** confere o OpenCode (obrigatório só quando algum papel usa) e se os modelos escolhidos estão disponíveis.

### Corrigido
- A política do hub não reconhecia o campo `filePath` (usado pelo OpenCode) como caminho de arquivo.

## [0.8.0] - 2026-11-20

O palco mostra só o que importa agora, e o que o orquestrador está fazendo.

### Adicionado
- **Sessões encerradas saem do palco.** Ficam o orquestrador, o Hub e os agentes trabalhando ou que precisam de atenção (erro, bloqueio, reprovação). Os que terminaram bem continuam na lista "Sessões" da lateral e no inspetor. O botão "Mostrar encerradas" traz todos de volta.
- **Colar ou arrastar imagem nos terminais.** O navegador só repassa texto ao terminal, então a imagem colada (Ctrl+V) ou arrastada sobre um card é salva em `.agy-sdlc/imagens/` e o caminho vai para o prompt; o Claude Code e o agy leem a imagem por ele. Aceita PNG, JPEG, GIF e WebP até 15 MB.
- **O que o orquestrador está executando.** O Estúdio lê a última ação na conversa dele (ferramenta e descrição, por exemplo "Bash: Esperar a varredura") e mostra no card e na barra de topo, também quando ele trabalha fora de uma demanda.

### Corrigido
- **A limpeza de processos esquecidos não encerrava nada em dois casos.**
  - Um processo qualquer da máquina com caractere de controle na linha de comando fazia a lista do PowerShell 5.1 virar JSON inválido. Agora esses caracteres são trocados antes de ler a lista.
  - A regra da 0.7.2 pulava tudo o que descende do Claude Code, inclusive os agentes no modo ACP e o app do e2e, que o hub abre a partir do orquestrador. Agora só fica de fora o que chega ao Claude sem passar pelo hub nem pelo agy (as ferramentas do próprio orquestrador).
- Orquestrador trabalhando aparecia como "monitorando": o Claude Code só redesenha o que muda, e o texto "esc to interrupt" quase nunca aparecia no trecho lido. Agora conta como ocupado quando o terminal escreveu algo nos últimos 4 s (o spinner atualiza sem parar enquanto ele trabalha).

## [0.7.4] - 2026-11-20

O Estúdio mostra o que está acontecendo de fato.

### Corrigido
- O card do orquestrador mostrava "entregou" enquanto ele trabalhava. Agora o status vem do terminal dele: "trabalhando" quando o Claude está processando, "monitorando" quando está aberto e quieto, "parado" quando o terminal está fechado. Vale também para os agentes: terminal processando é "trabalhando".
- Demanda aprovada com o merge ainda pendente (modo ausente) aparecia como "concluído". Agora conta como viva, na etapa "entrega": o selo do topo mostra "aprovada · entregando (merge)" e o indicador "Ao vivo" leva até ela.
- A lista de demandas e o grafo informam se a demanda já foi entregue.

## [0.7.3] - 2026-11-20

Retorno do Estúdio: o que está rodando fica sempre visível.

### Adicionado
- **Seguir a demanda viva.** Se a tela mostra uma demanda parada e outra está rodando, o Estúdio troca sozinho e avisa. Uma escolha manual na lista vale por 15 min.
- **Indicador "Ao vivo: <demanda> · <etapa>"** na barra de topo, quando a demanda rodando não é a que está na tela. Clicar leva até ela.

### Corrigido
- **Reiniciar o Estúdio não troca mais o link.** O token anterior é reaproveitado, e a aba aberta reconecta sozinha em vez de ficar em "reconectando…". `agy-hub estudio --novo-token` troca o link quando for preciso.
- **Alertas falsos de `sandbox`.** Agora só disparam quando um comando falha com acesso negado, não quando o agente cita a palavra num texto.

## [0.7.2] - 2026-11-20

### Corrigido
- A limpeza de processos esquecidos agora cobre também o worktree de integração, onde rodam o review, o e2e e o document. Ela roda antes de cada um desses estágios, e o e2e limpa de novo depois de derrubar o app, porque os filhos do `next dev` sobrevivem ao shell. No Prumo, o reviewer bateu em "acesso negado" por uma sobra do estágio anterior.
- Processos do orquestrador (descendentes do Claude Code) nunca são encerrados: ele também confere o trabalho na integração.

## [0.7.1] - 2026-11-20

Correções da retomada do Prumo.

### Corrigido
- **"Acesso negado" (EPERM) nos worktrees.** A causa era um processo que o agente subiu em segundo plano e não encerrou (`npm run smoke` com `next start` vivo dentro do worktree), segurando arquivos abertos. Não era o sandbox do agy. Agora o hub encerra os processos rodando de dentro do worktree ao fim de cada sessão (TUI e ACP), antes de cada dev começar e no `parar`. Fica registrado como evento `limpeza`.
- **Estágio que não fechava com a status line do agy.** O worker não reconhecia o fim do turno: os links (OSC 8) e a status line ocupavam o trecho de tela que ele lia. Agora ele limpa a tela e decide pela conversa do agente (turno encerrado) e pela ausência de trabalho em andamento na tela.
- **Alerta colado sem Enter.** O texto ficava na caixa de digitação do orquestrador. Agora o Estúdio confere se a mensagem saiu e repete o Enter quando precisa.
- A trava da lista de pastas confiáveis espera mais (até ~10 s) com a máquina carregada.

## [0.7.0] - 2026-11-20

O `/agy-sdlc:adopt` configura sozinho projetos novos e já em andamento.

### Adicionado
- Detecção do projeto (`plugin/hub/lib/detectar.mjs`), com a evidência de cada escolha:
  - `pr_base`: branch de integração com worktree aberto > `dev`/`develop`/`staging` > branch padrão do remoto, com aviso se cair em `main`/`master`;
  - `verify`: scripts `typecheck` + `test` do projeto (senão `build`; pytest, cargo e go também);
  - `run` do e2e: Next (health em `/login` se existir), Vite, script `dev` ou HTML estático;
  - `wt_dir`: worktrees fora do repo quando o `tsconfig`, o vitest/jest ou o eslint varrem tudo;
  - `preparar`: instala as dependências de verdade pelo lockfile, roda o script de banco do projeto (`db:prepare` etc.) ou o Prisma, e copia o `.env` do worktree da base.
- `agy-hub adopt --simular`: mostra a proposta sem gravar nada.
- `agy-hub adopt --ignorar-local`: ignora os arquivos do plugin pelo `.git/info/exclude`, sem mudar arquivo versionado do projeto.
- `/agy-sdlc:adopt` simula, mostra a proposta e só pergunta a branch base.

### Validado
- Simulação no Prumo (só leitura) reproduziu o `team.json` feito à mão: base `integ/paridade`, worktrees fora do repo, verify, e2e em `/login`, `npm ci` + `npm run db:prepare` e o `.env` da integração.

### Corrigido
- Leitura de `tsconfig.json` com comentários não confunde mais `"**/*.ts"` com início de comentário.

## [0.6.0] - 2026-11-19

O orquestrador passa a saber, na hora, tudo o que acontece com o time, e pode agir no meio do estágio. Inclui as correções vistas no primeiro build real no Prumo.

### Adicionado
- **Alertas do time:** cada evento que pede decisão vira um alerta, gravado em `.agy-sdlc/alertas.jsonl` e entregue na hora no terminal do card Orquestrador. Os alertas que chegam juntos viram uma mensagem só; se ele estiver parado, o alerta o acorda, e no modo ausente o Estúdio abre o orquestrador se ele estiver fechado. Também aparece como notificação na tela. Códigos:
  - `bloqueado`, `sandbox` (EPERM/acesso negado), `pergunta` (TUI parada), `permissao` (negadas repetidas), `travado`, `sem_resultado`;
  - `caiu_teto`, `api`, `nao_abriu`, `preparo`, `tempo`;
  - informativos: `caiu`, `modo_acp`.
  
  O mapa com a ação de cada código está no CONTRATO.md.
- `agy-hub controle <slug> <agente> tela|mensagem|cutucar|relancar`: agir num agente no meio do estágio.
- `agy-hub parar <slug> --motivo`: encerra o estágio em andamento (hub e agentes) e deixa a demanda pronta para `retomar`.
- `agy-hub alertas [slug]`: histórico dos alertas.
- Persona do orquestrador e `/agy-sdlc:run`: tratar alertas na hora, sem esperar o estágio acabar.

### Corrigido
- Dev caía no modo ACP (sem tela) quando o Estúdio demorava a responder com vários devs abrindo juntos. Agora o hub espera até 5 s e tenta 3 vezes antes de concluir que o Estúdio está fora.
- Devs abrindo em paralelo apagavam a pasta confiável um do outro no `settings.json` do agy, e a sessão parava em "Do you trust the contents of this project?". Agora a gravação é serializada por uma trava e conferida depois.
- Documentado: `preparar.links` não serve para `node_modules` (sandbox do agy e Turbopack recusam o link); instale no `cmd`.
- O botão "Abrir TUI" aparecia com a sessão ainda rodando e abria um segundo agy na mesma conversa. Agora só aparece depois que a sessão termina, e marca a pasta como confiável antes de abrir.

### Adicionado
- README: "Guia rápido de uso", com os passos por máquina, por projeto (novo ou em andamento), no dia a dia e para atualizar.

## [0.5.0] - 2026-11-19

Projetos já em andamento (primeiro caso: o Prumo).

### Adicionado
- `team.json` → `wt_dir`: worktrees do time fora do repo, para projetos que varrem tudo (`tsc` com `**/*.ts`, `vitest`, `eslint`). O guard do orquestrador também barra edição nessa pasta, e o Estúdio abre terminais nela.
- `team.json` → `preparar`: cada worktree novo é preparado uma vez antes do agente começar. Faz links (junction/symlink) para pastas como `node_modules`, copia arquivos como `.env` e roda um comando (banco, seed). Falha no preparo vira erro de infraestrutura, não gap do dev.
- `agy-hub limpar <slug>`: remove os worktrees de uma demanda entregue, desfazendo antes os links do preparo, para não apagar o destino (por exemplo o `node_modules` da integração do projeto).
- README: seção "Projetos já em andamento".

### Validado
- Caminho com espaço ("Meus Projetos"), worktrees fora do repo, preparo e entrega na branch de integração: teste automático.
- No Prumo real: preparo em 13 s (link do `node_modules` da integração, `.env`, `db push` e seed) e verify com 837 testes passando, sem sujar o git.

## [0.4.0] - 2026-11-19

### Adicionado
- Modo ausente (`/agy-sdlc:ausente`, `/agy-sdlc:presente` e botão "Away mode" no Estúdio): o orquestrador segue sozinho; um hook de parada devolve a próxima ação e outro nega perguntas (decisões vão para `docs/decisions.md`). Para depois de 8 paradas sem progresso. Ligar e desligar pelo botão pede confirmação.
- `agy-hub entregar <slug>`: merge da demanda na base depois dos gates (estágios aprovados, revisão depois do último build). GitHub: PR e merge; sem remote: merge local. Nunca em main/master sem liberação.
- Sessão do orquestrador com id fixo por projeto: depois de uma queda, o card retoma a mesma conversa e, no modo ausente, continua sozinho.
- Zoom (botões, Ctrl + roda, ajustar), arrastar o fundo para mover o ambiente e fixar cards (não movem nem com Reorganizar).
- Modelo e esforço por papel nas sessões do agy (`--model`/`--effort`; `team.json` → `modelos`, `esforco`).
- Status line nas sessões do agy (contexto, modelo · esforço, cota, modo), instalada pelo `doctor --fix`.

### Corrigido
- Trava de estágio de antes de religar o PC não bloqueia mais (pid reaproveitado pelo Windows).
- Card do Hub trabalhando virava um bloco de degradê.

### Validado com agy real
- Demanda conduzida no modo ausente: o e2e reprovou (6/7), o time corrigiu sozinho, queda forçada no meio do e2e, retomada pela sessão nomeada e merge automático na `dev` (e2e 7/7).

## [0.3.0] - 2026-11-19

### Adicionado
- Ajuda por papel: ícone `?` na barra de cada card explica o que o orquestrador, os devs, o reviewer, o tester, o document e o Hub fazem (en/pt/es).
- Rótulos "Project" e "Demand" na barra de topo.
- `npm run notas X.Y.Z` extrai do CHANGELOG as notas da release; passo da release no README.

### Alterado
- Pipeline do rodapé como trilha de etapas: ✓ nas feitas, ponto pulsando na atual, linha que fica verde conforme avança.
- Lista de demandas sem cara de botão; legenda no pé da lateral; botões de recolher as laterais só com o ícone.

## [0.2.0] - 2026-11-19

### Adicionado
- Estúdio (ClaudeGravity) em inglês, português e espanhol, com seletor na barra de topo. Inglês é o padrão; a escolha fica salva no navegador.
- Avatares das sessões (DiceBear "gaze", CC0), gerados localmente, com movimento aleatório por sessão e ritmo que segue o estado (trabalhando, normal, entregue).
- Lateral recolhida mostra só os avatares, clicáveis.
- `npm run versao X.Y.Z` sobe a versão em todos os pacotes; um teste falha se as versões divergirem.

### Corrigido
- Instalação limpa pelo marketplace: o Estúdio instala as próprias dependências na primeira sessão, e o hook instrui o Claude a entregar o link.
- `init` quebrava quando a SPEC já estava commitada na base (diferença só de fim de linha, CRLF × LF).
- O verify de cada dev em worktree isolado não reprova mais o build; quem decide é o verify da integração.

### Alterado
- Visual mais sóbrio: sem degradês, brilhos ou bordas animadas; cores das marcas só onde informam.
- Barras do fluxo e do pipeline sem moldura.

### Validado com agy real
- Ciclo de revisão: o reviewer reprovou um erro plantado (plural do contador), só o dev dono refez e a segunda revisão aprovou.

## [0.1.0] - 2026-11-19

Primeira versão: hub com ACP e TUI, pipeline build → review → e2e → document → aprovar, personas do agy, plugin do Claude (orquestrador autônomo) e o Estúdio com terminais reais por sessão.

