# Guia do Prisma Launcher

[English](GUIDE.md)

O Prisma Launcher é um programa para Windows que junta, num lugar só, os jogos da Steam, da Epic Games, da GOG, do app Xbox, os recomps instalados e os jogos que você adiciona à mão. Ele também conversa com o Prisma, o app que fica por cima do jogo.

Este guia explica cada tela: o que ela faz e o que ela não faz. O launcher está disponível em português (Brasil) e em inglês.

## Instalar e atualizar

O instalador é por usuário. Ele não pede permissão de administrador e instala o launcher dentro da sua conta, na pasta `Programs` que fica em `%LOCALAPPDATA%`. O instalador aparece em inglês ou em português, conforme o idioma do Windows.

O instalador ainda não tem assinatura de editor. Por isso, o Windows pode mostrar um aviso de editor desconhecido. Continue só se você baixou o instalador da página oficial do projeto.

### Atualizações

Ao abrir, o launcher procura uma versão nova, no máximo uma vez por dia. Se achar, mostra o que mudou e oferece **Atualizar agora** ou **Agora não**. Ao atualizar, o launcher baixa a versão nova, instala e reabre sozinho. Se o launcher estiver escondido na bandeja, ele guarda a pergunta e a mostra quando a janela aparecer.

- Para desligar a busca diária, use **Procurar atualizações automaticamente** em Configurações > Geral. Também dá para desligar na tela de boas-vindas.
- Para procurar na hora, use **Procurar agora** em Configurações > Geral.
- Atualizar não mexe nos seus dados. Biblioteca, imagens, conquistas e chaves continuam como estavam.

### Desinstalar

Desinstalar o launcher não apaga seus dados. A biblioteca, as imagens, os logs e as chaves ficam guardados. Para apagar tudo, veja [Onde ficam os dados](#onde-ficam-os-dados).

### Portátil ou instalado

Em Configurações > Geral > **Instalação e dados**, **Modo** escolhe onde o launcher guarda tudo:

- **Instalado** (padrão): os dados ficam no AppData do Windows, como em [Onde ficam os dados](#onde-ficam-os-dados). Se o launcher estiver solto numa pasta (baixado sem o instalador), escolher **Instalado** copia o launcher para `%LOCALAPPDATA%\Programs\Prisma Launcher`, cria os atalhos marcados (**Menu Iniciar** e **Área de Trabalho**) e o põe em **Aplicativos instalados** do Windows, de onde ele se desinstala sem apagar os seus dados.
- **Portátil**: tudo (biblioteca, configurações, mídias, caches e logs) vai para a pasta `data`, ao lado do launcher, para levar num pendrive. O launcher sabe que é portátil pelo arquivo `portable` ao lado dele.

**Aplicar e reabrir** pede confirmação, fecha o launcher e abre de novo já no modo novo. Os arquivos são copiados, conferidos e só então apagados da pasta antiga. Se algo falhar no meio (disco cheio, pasta sem permissão), nada é apagado: o launcher abre com os dados onde estavam, avisa em **Instalação e dados** e tenta de novo na próxima abertura.

**Pasta das mídias** escolhe onde ficam as capas, os fundos, os logos e os ícones baixados: **AppData** (padrão no modo instalado), **Pasta do launcher** (`data\media`, padrão no portátil) ou **Outra pasta**. Antes de mover, a tela mostra quanto as mídias ocupam, quantos jogos têm mídia, a média por jogo e o espaço livre no disco de destino; se for para outro disco e não couber, **Mover e reabrir** fica bloqueado. **Outra pasta** precisa estar vazia ou ainda não existir. Com o launcher instalado pelo instalador, **Pasta do launcher** não aparece, porque cairia dentro da pasta dos dados. A mudança segue as mesmas regras: copia, confere, apaga a antiga e reabre.

## Boas-vindas

A tela de boas-vindas abre na primeira vez, no lugar da biblioteca. Ela abre só na janela, não na tela cheia. À esquerda fica um trilho com os 14 passos, em quatro grupos, e a contagem **Passo N de 14**. Clique em qualquer passo do trilho para ir até ele. Os passos que você já viu ganham um visto.

- **Voltar** volta um passo. **Continuar** avança. **Pular** deixa o passo como está e segue em frente.
- **Pular tudo** vai direto ao resumo.
- **Guia** abre este guia.
- Cada escolha vale na hora e é a mesma opção de Configurações.
- Nada pesado roda antes do fim. A procura dos jogos das lojas e das ROMs, os metadados e as conquistas só começam quando você clica em **Ir para a biblioteca**, e rodam em segundo plano.
- Se você fechar no meio, a tela volta no mesmo passo na próxima abertura.
- Para abrir a tela de boas-vindas de novo, use o modo janela: Configurações > Geral > **Abrir a tela de boas-vindas**.

### Começo

- **1 Idioma**: escolha o idioma do launcher.
- **2 Instalação**: escolha entre instalar o launcher no Windows ou usar o modo portátil. A troca copia os dados, reabre o launcher e volta a este passo.
- **3 Pastas**: escolha onde ficam as mídias dos jogos (AppData do Windows, a pasta do launcher ou outra pasta) e a pasta de capturas.
- **4 Prisma**: mostra se o Prisma está instalado e o que ele faz. Se não estiver, dá para baixar e abrir por aqui: o launcher baixa o instalador oficial mais recente no GitHub, confere a assinatura digital ECDSA e o hash SHA-256 e só então abre o arquivo. Se a conferência falhar, nada é aberto.

### Biblioteca

- **5 Lojas**: procura a Steam, a Epic, a GOG e o app Xbox achados no PC. Para entrar na conta da Epic e da GOG, digite a senha na janela da própria loja, como em Configurações. Cada loja pergunta **Todos os jogos da conta** ou **Só os instalados**; escolha antes de entrar, se quiser só os instalados. Do app Xbox entram os jogos instalados para a sua conta do Windows, sem login. Também dá para adicionar jogos avulsos.
- **6 Emuladores**: mostra os emuladores achados no PC; **Adicionar** põe um deles na lista. Você escolhe as pastas das ROMs, o emulador padrão de cada plataforma e pode adicionar outro emulador pelo arquivo .exe.
- **7 Metadados**: baixa os dados de todos os jogos ou só dos instalados. As chaves de API são opcionais.
- **8 Serviços**: HowLongToBeat e Backloggd são opcionais. O PCGamingWiki não precisa de chave.

### Recursos

- **9 Overlay**: deixa o overlay do launcher como padrão. Ele desliga os overlays das lojas onde der: a Steam sozinha, e as outras com o passo a passo. Também dá para desligar a Barra de Jogo do Windows, e o passo mostra o atalho de teclado.
- **10 Social**: ligado ou desligado. Ligar pede um nome. A tela mostra como funciona: conversa direta de PC para PC, criptografada; conexão direta e VPN primeiro, relé por último. Ligado, mostra também as redes da conexão e o relé.
- **11 Tela cheia e controle**: começar em tela cheia, abrir a tela cheia ao ligar um controle, sons da interface e o estilo dos botões.
- **12 Comportamento**: abrir com o Windows, procurar atualizações, bloquear anúncios no navegador do overlay e o que fazer ao fechar a janela.

### Fim

- **13 Conquistas**: só avisa. As conquistas vêm sozinhas depois da procura dos jogos.
- **14 Resumo**: "Tudo pronto" mostra cada escolha numa linha, com **Mudar**, que volta ao passo dela. O botão **Ir para a biblioteca** fecha a tela e começa as buscas.

## Biblioteca

A biblioteca é a tela principal. Ela mostra todos os jogos, com os filtros e a ordem que você escolher. A barra de cima tem as abas Biblioteca, Recentes, Favoritos, Conquistas e Amigos.

### A barra de cima e a janela

A barra de cima também é a barra da janela: os botões **Minimizar**, **Maximizar** (ou **Restaurar**) e **Fechar** ficam no canto direito. Para mover a janela, arraste pelo espaço vazio da barra; um duplo clique nele maximiza ou restaura. Arrastar a janela até a borda da tela encaixa ela, como em qualquer janela do Windows, e as bordas continuam redimensionando. Quando outra janela está na frente, a marca e os botões ficam apagados.

Com a janela estreita, a barra se ajusta para caber: abaixo de 1520 pixels de largura a busca fica menor e a marca mostra só o símbolo; abaixo de 1280 pixels as abas mostram só os ícones. Pare o mouse sobre um ícone para ver o nome.

Os avisos que aparecem no canto da tela somem sozinhos: os comuns em 5 segundos, os de erro e os que têm um botão (como **Desfazer**) em 10. Com o mouse em cima, o aviso espera. O mesmo aviso repetido não se empilha: o que já está na tela recomeça a contar.

A janela de Amigos tem uma faixa fina em cima com os mesmos três botões. Fechar ali só esconde a janela; os amigos continuam conectados. Se a conexão com a rede do Social cair, uma faixa no topo avisa e traz o botão **Tentar agora**.

Cada amigo ou participante mostra o caminho da ligação (**Via**: **Direto**, **LAN**, nome da VPN ou **Relé**). Na conversa com um amigo, **Mais opções** (os três pontos no canto de cima) traz **Endereços diretos (IP)** (para informar `IP:porta` na LAN ou VPN sem depender de relay), **Remover amigo** e **Bloquear**. Grupos aceitam **até 8 membros** no total (quem cria mais até 7 amigos): o botão **Membros (N)** lista os participantes, marca o **Dono** e o **Via** de cada um, e só o **Dono** pode **Convidar** outros amigos ou **Remover** membros (com confirmação). **Mais opções** no grupo traz **Sair do grupo** (também com confirmação). Remover guarda a conversa; para voltar, um dos dois manda um pedido novo. Quem foi bloqueado não consegue mais mandar mensagens nem pedidos de amizade.

### A barra de baixo e a fila de metadados

Na barra de baixo, o contador **Metadados 312/2.299** diz quantos jogos já tiveram os metadados buscados. Clique nele para abrir a fila: **Anteriores** (os últimos 5, com o resultado de cada um: **Baixado**, **Sem dados**, **A confirmar** ou **Erro**), **Agora** (o jogo que está sendo buscado) e **Próximos** (os 5 seguintes, com a conta de quantos ainda esperam). Cada jogo aparece com o nome e uma capa pequena. Com a fila parada, a lista mostra **Nada na fila.** Se a fila não carregar, o painel avisa e oferece **Tentar de novo**. Esc ou um clique fora fecham o painel. Com jogos esperando a sua resposta, o painel mostra no topo o botão **Revisar N jogos**, que abre a [Análise manual](#análise-manual).

No canto direito da barra de baixo ficam dois botões de ícone (na tela cheia não aparecem). O do **inseto** (**Relatar um bug**) abre um formulário: escolha **Onde foi o problema**, conte **o que aconteceu** (obrigatório), os **passos para repetir** (opcional) e, se tiver uma foto, marque a caixa para lembrar de colá-la na página. **Abrir no GitHub** abre no navegador a página de nova issue já escrita, com a versão, dados do PC e o fim do registro do launcher, sem nome de usuário, nome do PC nem caminhos de arquivo. Nada é enviado até você confirmar lá, e a página do GitHub é pública. Se o texto for grande demais para o endereço, ele é cortado e o relatório inteiro vai para a área de transferência, para colar na página (Ctrl+V). O da **xícara** (**Apoiar no Ko-fi**) abre a página do Ko-fi do autor.

O launcher abre sempre no meio da tela.

### Análise manual

Quando a busca não tem certeza de qual é o jogo, ela não chuta: o jogo vai para a **Análise manual**. Entram nela os jogos **a confirmar**, os que ficaram **sem metadados** e os que entraram com **Baixar metadados ao adicionar jogos** desligado (Configurações › Integrações › Metadados). O filtro **Análise manual** (em **Filtros** e em **Mais filtros**) mostra só eles.

- Um resultado com o mesmo nome e a mesma plataforma do jogo (100%) é aceito direto, mesmo com outros parecidos logo abaixo. Dois resultados iguais a 100% ainda pedem a sua resposta.
- Nos jogos de emulador, o IGDB busca primeiro e diz qual é o jogo; o SteamGridDB procura a arte pelo nome que o IGDB achou, e não pelo nome do arquivo, desempatando pelo ano. Se o SteamGridDB não tem um jogo com esse nome, o jogo vai para a Análise manual.

**Revisar N jogos**, no painel da fila, abre a revisão: um jogo de cada vez, com a contagem (**3 de 10**), o nome que ele tem na biblioteca e a pergunta **Este jogo é X (ano · plataforma · fonte)?**, com a capa do palpite.

- **Sim** (**Enter**) confirma. O jogo volta para a fila e baixa texto e arte pelas suas preferências de fonte.
- **Não, escolher outro** (**N**) mostra os outros resultados e uma busca por outro nome. Clicar num resultado confirma esse.
- **Pular** deixa o jogo na Análise manual para depois.
- **Não é jogo · Ignorar** tira o item da biblioteca e o põe nos [Ignorados](#03-biblioteca). O aviso que aparece tem **Desfazer**.
- Cada resposta é gravada na hora: fechar no meio (**Esc**) não perde o que já foi respondido. No fim, um resumo diz quantos foram confirmados, pulados e ignorados.

A Análise manual existe só na janela, não na tela cheia.

### Grade e Detalhe

O seletor **Grade**/**Detalhe** na barra de cima alterna entre dois jeitos de ver os jogos. Você também escolhe o modo em Configurações > Biblioteca.

- **Grade**: capas em cartões. Quando há jogos jogados recentemente, a faixa de destaque fica no alto e passa sozinha pelos últimos jogos (sem título: o logo do jogo, os dados, a última sessão e os números **Conquistas** e **Tempo total** já dizem o que é); o botão de pausa ao lado dos pontinhos para a troca. Cada cartão mostra se o jogo está **INSTALADO** ou **NÃO INSTALADO**, e tem **JOGAR** e **Detalhes**. O tamanho das capas muda no controle **Tamanho das capas**.
- **Detalhe**: uma lista à esquerda, com os grupos **INSTALADOS** e **NÃO INSTALADOS**, e os detalhes do jogo selecionado à direita. A largura da lista pode ser ajustada arrastando a borda dela (ou com as setas, com a borda selecionada); o mesmo vale para a coluna da esquerda de Conquistas e de Amigos.

Um jogo que não está instalado não abre: o botão **JOGAR** fica desativado. Se o jogo tiver mais de uma forma de abrir, como uma ação da loja, o botão mostra um menu para você escolher.

Se a biblioteca estiver vazia, a tela diz isso e oferece **Adicionar jogo** e **Atualizar biblioteca**.

### Menu do botão direito

Clique com o botão direito num jogo (cartão da Grade, linha do Detalhe, faixa de destaque ou topo da página do jogo) para abrir o menu dele. Pelo teclado, a tecla **Menu** ou **Shift+F10** abre o mesmo menu no jogo selecionado. As setas andam, **→** abre um submenu, **←** e **Esc** voltam, **Tab** fecha.

- **Jogar** (ou **Instalar**) e **Jogar por loja**, quando o jogo está instalado em mais de uma loja.
- **Prisma**: os ajustes do Prisma para o jogo (medidor, limite de FPS, HDR com o modo e o HDR próprio do jogo, shaders com o preset, controle, som, compartilhar, replay, Fullscreenizer, otimizar). Com o Prisma fechado, o item avisa que é preciso abri-lo.
- **Links** (loja, PCGamingWiki, HowLongToBeat, Backloggd, RetroAchievements, só os que o jogo tem), **Ir para** (conquistas, sessões, capturas) e **Copiar nome**.
- **Abrir pasta** (instalação, capturas, saves), **Criar atalho na área de trabalho** (o atalho abre o jogo pelo launcher) e **Calcular tamanho da instalação**.
- **Favoritar**, **Esconder este jogo**, **Adicionar à coleção** (com **Nova coleção…**) e **Estado no Backloggd**, com a conta ligada.
- **Editar…** (**F3**), **Metadados** (baixar os que faltam, baixar tudo de novo, escolher outro jogo) e **Trocar arte**.
- **Desinstalar…** abre a desinstalação na loja (Steam, GOG) ou o desinstalador do recomp. **Remover da biblioteca…** tira o jogo da lista sem apagar nada do disco, e ele não volta ao atualizar as lojas. Os dois pedem confirmação.
- **Não é jogo · Ignorar…**, para ferramentas, instaladores e programas que entraram como jogo: pede confirmação, tira o item da biblioteca e o põe nos **Ignorados** (Configurações › Biblioteca). Ele não volta ao atualizar as lojas, e o mesmo exe ou ROM não entra por outra fonte (a pasta de recomps ou de ROMs, por exemplo). O aviso tem **Desfazer**. Um jogo que você adicionar à mão com **Adicionar jogo** sempre entra.

Item que não vale para o jogo não aparece; item bloqueado fica apagado e diz por quê. Na Grade, **Ctrl+clique** marca vários jogos e **Shift+clique** marca um intervalo; o botão direito num jogo marcado abre o menu do grupo (favoritar, esconder, coleção, estado, baixar metadados, remover). **Esc** desmarca.

Na tela cheia, **Select** abre o mesmo menu numa gaveta à direita, para o jogo focado ou o da página aberta. Submenus, confirmações e os ajustes do Prisma abrem dentro da gaveta; **B** volta um passo e **Select** fecha. Copiar nome, pastas, atalho, arte e a escolha de outro jogo nos metadados ficam só na janela. As conquistas, na página do jogo, ficam no bloco **Conquistas**.

### Adicionar jogo

O diálogo **Adicionar jogo** tem duas abas: **Programa** e **ROMs**.

Na aba **Programa**, você escolhe um executável com **ESCOLHER EXECUTÁVEL** ou varre uma pasta com **VARRER UMA PASTA**. Na varredura, marque os executáveis que são jogos e clique em **ADICIONAR**. O nome é opcional.

Na aba **ROMs**, escolha a pasta com **ESCOLHER PASTA**, a **Plataforma**, o **Emulador** e **Quando varrer de novo**. A prévia lista as ROMs que vão entrar, com nome, arquivo e plataforma. O botão **ADICIONAR 12 ROMS** (com o número de ROMs) cadastra a pasta e importa as ROMs. A pasta fica cadastrada, e ROMs novas entram sozinhas no momento escolhido.

Um jogo com mais de um disco, como `Jogo (Disc 1).chd` e `Jogo (Disc 2).chd` (também `Disk`, `CD`, `Disco` e `Disc 1 of 2`), aparece como um jogo só, e a prévia o conta uma vez. Se a pasta tiver uma lista `.m3u` dele, o launcher usa essa lista. Se não tiver, ele cria uma na pasta de dados dele, nunca na das suas ROMs, e abre o jogo por ela quando o emulador aceita `.m3u` (RetroArch, DuckStation e outros). Senão, abre o disco escolhido. Jogos que já estavam na biblioteca com uma entrada por disco são juntados na entrada do disco 1, com tempo de jogo, sessões, conquistas e edições.

Ao jogar um jogo de vários discos, o Prisma pergunta **Começar em qual disco?**, com o **Disco 1** já selecionado: Enter (ou A no controle) começa por ele, e Esc (ou B) desiste. Vale para o botão **JOGAR**, o menu do jogo, **Continuar jogando** e a tela cheia. A lista `.m3u` começa no disco escolhido e segue com os outros, então o emulador ainda troca de disco durante o jogo. Num emulador que não aceita `.m3u`, o Prisma abre direto o arquivo do disco escolhido. Uma ação que não abre os discos, como um manual ou um link, não pergunta. O atalho da área de trabalho não pergunta e abre o disco 1.

### Recomps

A fonte **Recomps** entra sozinha na importação, sem nada para configurar. Ela traz os recomps que gravam a entrada em Aplicativos instalados do Windows e deixam um `recomp.json` na pasta, como Wyrmbreath IV e Savage Arms 2, e os jogos instalados pelo RecompLauncher e pelo Quiver Launcher. **JOGAR** abre o jogo pelo launcher do recomp; nos jogos do Quiver, abre o programa do jogo direto. Um recomp desinstalado some da lista na próxima importação.

### Busca

- O campo de busca, sempre visível na barra de cima, procura pelo nome do jogo. Os atalhos são `/` e `Ctrl+F`.
- **Procurar na página**: `Ctrl+Shift+F` abre uma barra no canto que marca no texto da tela tudo o que combina com o que você digitou; **Enter** vai para a próxima ocorrência, **Shift+Enter** para a anterior e **Esc** fecha.
- Em bibliotecas grandes, nas grades e nas listas, **Home** e **End** vão ao primeiro e ao último jogo, e **Page Up** e **Page Down** andam uma página; o foco acompanha e a lista rola junto.
- O Prisma abre maximizado a cada início.
- **Busca avançada** procura por nome, desenvolvedora ou gênero. Ela tem:
  - **Mostrar**: Todos, Instalados ou Favoritos.
  - **Ordem**: Último jogado, Mais jogado, Adicionados ou A a Z.
  - **Mais filtros**: tempo jogado, ano, jogado nos últimos dias, já jogado, só instalados, análise manual e mostrar ocultos.
  - **Salvar como lista** guarda a busca atual como lista. Use **Salvar lista** para atualizar uma lista que você já criou.
  - **Congelar em coleção** cria uma coleção com os jogos que aparecem agora. Depois disso, a coleção não muda sozinha.

### Filtros

**Filtros** abre um menu com os grupos **Fonte**, **Estado** (Instalados, Favoritos e Ocultos), **Tags** (com o modo **Qualquer uma** ou **Todas**), **Coleções**, **Plataforma**, **Gênero** e **Análise manual** (os jogos que esperam a sua resposta, veja [Análise manual](#análise-manual)). **Limpar tudo** tira todos os filtros de uma vez.

A ordem fica no alto da biblioteca, ao lado de **Ordem:**. As opções são nome, último jogado, mais horas, adicionado, nas duas direções.

### Listas e coleções

- **Listas** são as buscas salvas. Elas mostram os jogos que combinam com a busca no momento em que você as abre.
- **Coleções** são listas fixas, criadas com **Congelar em coleção** ou vazias, com **Nova coleção**. Você cria, renomeia e apaga coleções na aba **Geral** de **Editar jogo**.

### Ocultos

Um jogo pode ser marcado como **Oculto** na tela de edição. Ele sai da biblioteca normal e aparece só com o filtro **Ocultos** ou com a opção **Mostrar ocultos**.

## Página do jogo

Clique em um jogo na biblioteca para abrir a página dele. **VOLTAR** volta para a biblioteca.

- **Topo (a faixa do jogo)**: o logo do jogo (ou o nome, se não houver logo) enche a largura da faixa. Abaixo vêm os dados numa linha só (ano, estúdio, gêneros e loja, que terminam em reticências se faltar espaço) e a **ÚLTIMA SESSÃO**, com o dia e o tempo da última vez que você jogou; o ponto fica na cor de destaque quando o jogo está instalado. À direita ficam os números **Conquistas** (desbloqueadas/total, com a estrela quando você tem todas; somem se o jogo não tem conquistas) e **Tempo total**.
- **Botões**: **JOGAR** (ou **INSTALAR**), **Editar**, **Saves** e **Favorito** ficam à vista. **Saves** (menos nos jogos de emulador) abre a aba Saves já no jogo, como **Ir para > Backup de saves** (com o backup desligado, pergunta se liga). O botão **⋯ Mais ações** abre um menu com o resto: **MANUAL**, quando o jogo tem manual (nos recomps, no idioma do launcher, ou em inglês), **INSTALAR** (à vista, no lugar de **JOGAR**), nos jogos comprados e não instalados da Steam, da Epic ou da GOG (no lugar de **JOGAR**: abre a instalação no app da loja e mostra o aviso **Abrindo a Epic…**, por exemplo), **ABRIR LAUNCHER**, nos recomps, para abrir o launcher do recomp sem iniciar o jogo (é lá que ficam o Update e as opções dele), e **ESCOLHER METADADOS**, para trocar as informações do jogo. Com o Backloggd ligado e a conta ligada, o menu também traz os estados do **Backloggd**, para marcar o jogo como **Jogado**, **Zerado**, **Aposentado**, **Na estante** ou **Abandonado** na sua conta, e **Abrir no Backloggd** quando o jogo já foi achado no site.
- **Estatísticas**: tempo total, sessões, média por sessão, conquistas e a data em que o jogo foi adicionado.
- **Campanha · How Long to Beat**: seção da página, depois das sessões, com a duração da **História**, da **História + extras** e do **Completista** em barras e a parte que você já jogou marcada em cima. Embaixo ficam quanto você jogou da história, o link **Abrir no How Long to Beat** e a data da cópia guardada. Com o How Long to Beat desligado, a seção avisa e leva às Configurações; sem correspondência segura no site, diz que não há a duração do jogo. Na tela cheia a duração aparece como **História**, na linha do jogo.
- **SESSÕES · 30 DIAS**: um gráfico com o tempo jogado em cada dia dos últimos 30. Passe o mouse sobre uma barra para ver o dia e o tempo. O botão **Ver sessões** abre o diálogo com todas as sessões do jogo, e clicar em **Tempo total** também. Veja [Sessões de jogo](#sessões-de-jogo).
- **SOBRE e DADOS**: estúdio, lançamento, fonte, plataforma, gênero, nota, tags e pasta de instalação. Os **Links** do jogo são a primeira linha de **DADOS**, cada um só com o ícone do site (Steam, PlayStation Store, Xbox, Nintendo, GOG, Epic, itch.io, Twitch, YouTube, X, Reddit, Discord, Wikipedia, Fandom e GameFAQs; os outros sites mostram a inicial): passe o mouse ou chegue com Tab para o ícone crescer, pegar a cor do site e mostrar o nome em cima; clique para abrir no navegador. O nome é o que você deu ao link na edição; sem nome, o launcher usa o do site. Nos jogos de PC, entram também os links do quadro do PCGamingWiki (site oficial, Steam, Wikipedia, StrategyWiki, HowLongToBeat, IGDB, GOG Database, Lutris, MobyGames e WineHQ, só os que a página tem), de sites que o jogo ainda não tem; eles aparecem sozinhos e não entram na lista da edição. Todo jogo ganha também, no fim da fileira, a placa do **GameFAQs**, que abre a busca do site pelo nome do jogo; ela aparece sozinha, não entra na lista da edição e não se repete se o jogo já tiver um link do GameFAQs (fica o seu). Na tela cheia, o bloco **Dados** vem depois de **Sobre o jogo**: os links viram uma fileira de placas, o direcional passa de uma em uma, o nome e o endereço aparecem embaixo e **B** volta. **A** abre o site no navegador do próprio Prisma, que ocupa a tela e se usa pelo controle: o analógico esquerdo move o cursor, **A** clica, o analógico direito rola a página, **LB** e **RB** voltam e avançam a página e **B** fecha o navegador e volta à placa. A barra de cima mostra o endereço e tem voltar, avançar, recarregar e fechar; o cursor chega nela, e para baixo dela o controle volta à página. Pelo controle ainda não dá para digitar na página. A página não tem acesso ao launcher, e na janela normal os links continuam abrindo no navegador do Windows; o resto de **Dados** fica só para ler (as pastas aparecem, mas não abrem o Explorer). Nos jogos de PC, **DADOS** também traz o que o PCGamingWiki informa: a versão do **DirectX** (ou Vulkan e OpenGL), se o jogo aceita **Janela**, **Sem bordas**, **Ultrawide**, **HDR**, **FPS livre** e **Controle**, e onde ficam os arquivos de configuração (**Config**) e os saves (**Saves**) no Windows. O caminho vem como o wiki escreve (`%APPDATA%`, `<user-id>`); `<path-to-game>` já aparece como a pasta do jogo. Quando o caminho é de uma loja, o nome dela vem antes. Clique na pasta de instalação, em **Config** ou em **Saves** para abrir a pasta no Explorer; `<user-id>` é o ID da sua conta da Steam, e se a pasta não existir no seu PC o launcher avisa. O que o wiki não informa não aparece.
- **Metadados**: mostra se as informações do jogo estão **confirmados**, **buscando**, **precisa confirmar** ou **sem metadados**.
- **Barra do Prisma**: aparece quando o Prisma está instalado e conectado. Veja [O Prisma no launcher](#o-prisma-no-launcher).
- **MELHORIAS E PROBLEMAS**: o que o PCGamingWiki diz do jogo. Veja [Melhorias e problemas](#melhorias-e-problemas).
- **CONQUISTAS** e **CAPTURAS**: cada uma com a sua lista. Veja [Conquistas e capturas](#conquistas-e-capturas).

Se a capa do jogo não tiver cores suficientes para a paleta, a página mostra **ARTE SEM COR SUFICIENTE · USANDO SUA PALETA**. Nesse caso, as cores são as suas.

Se o jogo tiver metadados errados, use **ESCOLHER METADADOS**. A lista mostra os candidatos com o pedido **Qual destes é o jogo?**. A escolha vale para o texto e para as imagens do jogo.

### O mesmo jogo em várias lojas

Um jogo que você tem em mais de uma loja (Steam, Epic, GOG ou Xbox) aparece uma vez só na biblioteca, na busca, nas coleções e nas contagens. O tempo e as sessões somam as das lojas, e a página mostra todas as lojas na linha do jogo e em **Fonte**. O launcher junta sozinho os jogos com a mesma página no PCGamingWiki ou com o mesmo nome; remasterizações, edições e demos têm nome diferente e ficam separados, e um jogo oculto também fica de fora.

Ao clicar em **JOGAR**, o launcher pergunta **Jogar em qual loja?** quando o jogo está instalado em mais de uma. Instalado em uma só, abre direto nela. Em nenhuma, o botão vira **INSTALAR** e pergunta **Instalar em qual loja?**. **Esc** ou **Cancelar** desiste. Para não perguntar mais, escolha a loja padrão em **Editar jogo > Lojas**.

### Melhorias e problemas

Em jogos de PC (Steam, GOG, Epic, Xbox e os que você adicionou), a seção **MELHORIAS E PROBLEMAS** busca no [PCGamingWiki](https://www.pcgamingwiki.com) o que o wiki sabe do jogo. Emuladores e recomps não têm a seção.

- Os dados técnicos e as pastas de configuração e saves ficam em **DADOS** (veja acima).
- Os grupos **Melhorias essenciais**, **Problemas corrigidos**, **Problemas conhecidos** e **Ajustes de vídeo, controle e som**. Clique num grupo para abrir a lista e num item para ler no navegador. O launcher mostra só os títulos; o texto fica no wiki.
- **Abrir no PCGamingWiki** abre a página do jogo. Se o jogo não tem página, o botão vira **Buscar no PCGamingWiki**.
- O HDR e os shaders do Prisma ficam nas opções do Prisma, no item **HDR E SHADERS** da barra (veja abaixo).
- Os dados ficam guardados no PC. Ao abrir a página do jogo, na janela ou na tela cheia, o launcher só consulta o wiki de novo se a última resposta tiver mais de uma semana. O launcher consulta o wiki por um navegador embutido e escondido, que passa sozinho pela proteção do site. Às vezes a proteção pede um clique: a seção mostra **Verificar**, que abre uma janela pequena do wiki; marque a caixa e a janela some sozinha, e a seção se atualiza. Isso só acontece quando você abre a página do jogo, nunca em segundo plano. Se o wiki barrar o pedido, a seção avisa e deixa abrir a página no navegador; **Tentar de novo** pede outra vez. Se o wiki diz que o jogo só roda em DirectX 9, o aviso do overlay para esse jogo aparece sem você precisar abri-lo antes.

Dados do PCGamingWiki, licença CC BY-NC-SA 3.0.

## Editar jogo

Clique em **Editar** na página do jogo. A tela tem as abas **Geral**, **Avançado**, **Mídia**, **Links**, **Instalação**, **Lojas**, **Ações** e **Scripts**. Jogos de emulador e recomps têm também a aba **Conquistas**. Uma aba com erro mostra **Esta aba tem erro**. Ao sair com alterações não salvas, o launcher pergunta **Descartar alterações?**, com as opções **Continuar editando** e **Descartar**.

O que você muda aqui vale só para este jogo. **Salvar** grava e fecha a tela; **Aplicar** grava do mesmo jeito (com a mesma conferência dos campos) e deixa a tela aberta, para você continuar editando. **Aplicar** só fica ativo quando há algo para gravar, e depois dele **Cancelar** fecha sem perguntar nada. **Ctrl+S** também aplica.

### Geral

- **Nome**: vem dos metadados (da fonte de texto do jogo, por exemplo o IGDB), então o título completo substitui nomes cortados ou com sobras como "UNDUB". Se você mudar o nome aqui, a sua edição fica e os metadados que chegarem depois não a trocam; só **BAIXAR METADADOS**, com o nome marcado, troca de novo. **VOLTAR AO ORIGINAL** devolve o nome da fonte. O nome só muda o que aparece no launcher: a loja, o emulador e a busca de dados continuam achando o jogo pelo nome original. **Nome de ordenação** segue o nome, a menos que você o defina.
- **Nome de ordenação**, **Data de lançamento**, **Tags**, a **Descrição** e os campos de classificação, como **Plataforma**, **Série**, **Gêneros**, **Desenvolvedoras** e **Publicadoras**.
- **Descrição** tem formatação básica: negrito, itálico, título, lista e link (somente endereços http ou https). **PRÉVIA** mostra como o texto vai aparecer.
- **Coleções**: marque as coleções em que o jogo está. **Nova coleção** cria uma.
- **BAIXAR METADADOS** busca de novo as informações do jogo. Você vê o campo, o valor atual e o valor novo, e escolhe o que aplicar com **APLICAR**.
- **VOLTAR AO ORIGINAL** restaura os campos para o que veio da loja ou da busca. Cada campo também tem o seu botão de volta ao original.

### Avançado

- **Favorito** e **Oculto**.
- **Fonte do texto** e **Fonte da arte** escolhem de onde vêm as informações: **Automática**, IGDB, Steam, GOG, Steam (local), Xbox (local) ou SteamGridDB. A escolha do jogo vale por cima da ordem global de **Configurações > Integrações > Fontes de metadados**.
- **Sincronizar tempo de jogo e última vez com a Steam**: desligado, o launcher conta só as sessões abertas por ele.
- Tempo de jogo, versão, notas e manual do jogo. Nos recomps, a versão vem do launcher do recomp; o que você escrever aqui vale no lugar dela.

### Mídia

Troque o **Ícone**, a **Capa**, o **Fundo**, o **Logo** ou o **Banner** do jogo (o banner horizontal aparece nos cartões largos da tela cheia). Cada imagem pode vir de um **ARQUIVO** do seu PC, de uma **URL** ou de uma **BUSCAR** nas fontes de imagem. **REMOVER** tira a imagem. As imagens trocam na hora, sem precisar de **SALVAR**.

**ABRIR PASTA DE METADADOS** abre a pasta onde o launcher guarda as imagens baixadas.

### Links

Adicione links do jogo, como a página da loja ou um manual. Cada link tem um nome e um endereço; na página do jogo ele aparece como o ícone do site. Você pode subir, descer e remover links. Para remover um link pelo editor, apague o endereço.

### Instalação

- **Pasta de instalação**: **ESCOLHER** informa a pasta onde o jogo está.
- **Instalado**: sem **Substituir**, vale o que a biblioteca informa. Com **Substituir**, você define manualmente se o jogo está instalado.
- **Tamanho**: **CALCULAR** mede o tamanho da pasta de instalação. Pode demorar em jogos grandes.

### Lojas

As mudanças desta aba valem na hora, sem salvar.

- **Lojas deste jogo**: as lojas em que o jogo está, com **Instalado** ou **Não instalado**. Desmarque uma loja para o **JOGAR** não usá-la. A última loja ligada não desliga. **Separar** tira a loja da entrada, e ela volta a ser um jogo à parte, que o launcher não junta de novo sozinho.
- **Loja padrão do Jogar**: **Perguntar** ou uma das lojas ligadas. Com uma loja padrão, o **JOGAR** abre direto nela.
- **Juntar com outro jogo**: busque o mesmo jogo de outra loja pelo nome e clique em **Juntar**. Use para os jogos que o launcher não juntou sozinho.

Nada se perde ao juntar ou separar: cada loja guarda o próprio tempo, sessões, notas, conquistas, coleções e edições.

### Ações

- **Comando de abertura**: **URI** ou **Executável**. No executável, informe o **Caminho do .exe** completo, que termina em `.exe`. **Argumentos** e uma **Pasta de trabalho** são opcionais. A tela avisa quando o caminho está incompleto ou não termina em `.exe`.
- **Jogos de ROM** mostram a ROM e a plataforma no lugar do comando de abertura da loja.
- **Discos**: num jogo de vários discos, a lista **Disco 1**, **Disco 2**… com o caminho de cada um. **ADICIONAR DISCO** escolhe outro arquivo, as setas mudam a ordem e o **✕** tira um disco (o último fica). A ordem é a da troca de disco no emulador, e o primeiro da lista é o que abre por padrão. Jogos de um disco só não mostram essa lista.

Ações são os jeitos de abrir o jogo além do principal. Elas aparecem no menu do botão **JOGAR** quando há mais de uma.

- **Ação da loja**: inclua a ação de jogar da loja, se o jogo tiver uma.
- **ADICIONAR AÇÃO**: cada ação tem nome, tipo (**Arquivo**, **URL** ou **Emulador**) e caminho ou endereço. Na ação **Emulador**, informe a **ROM da ação** (vazia usa a ROM do jogo), o **Emulador da ação** (um perfil, ou o padrão da plataforma) e os **Argumentos extras**. Marque **Ação de jogar** para indicar a ação que abre o jogo.
- **Rastreio**: como o launcher descobre que o jogo está aberto. As opções são **Padrão (pasta de instalação)**, **Pasta (pasta de trabalho)**, **Processo (nome do .exe)** e **Nenhum**.
- **.exe companheiros**: programas que abrem junto com o jogo, na ordem da lista. Marque **Fechar ao sair do jogo** para o launcher fechá-los quando o jogo fechar. Com o rastreio **Nenhum**, o launcher não sabe quando o jogo fecha, então não fecha os companheiros.

### Scripts

Scripts são pequenos programas em PowerShell que rodam ao jogar. Há três momentos: **Antes de iniciar**, **Depois de iniciar** e **Depois de sair**. Marque **Rodar também o script global** para usar também o script de todos os jogos, que fica em Configurações > Avançado.

A ordem ao jogar é esta:

1. O script **Antes de iniciar** (o global, se marcado, e depois o do jogo).
2. Os .exe companheiros, em ordem, sem esperar.
3. A ação escolhida.
4. O script **Depois de iniciar**, sem esperar.

Ao fechar o jogo, rodam o script **Depois de sair** e o fechamento dos companheiros marcados.

Se o **Antes de iniciar** falhar ou passar de 60 segundos, o jogo não abre. Use **TESTAR SCRIPT** antes de confiar num script. O teste mostra o código de saída e a saída do script.

## Conquistas e capturas

### Conquistas

A Steam, a Epic, a GOG e o RetroAchievements trazem conquistas. A Epic e a GOG pedem que você entre na loja, em **Configurações > Integrações > Lojas**.

O RetroAchievements vale para os jogos de emulador (ROM ou disco) e para os recomps, em todo sistema que o site aceita. O launcher acha o jogo pelo **título**: o mesmo jogo como recomp e como ROM no emulador cai nas mesmas conquistas. Quando a ROM ou o disco existe, ele confere pelo arquivo (hash). Para PS1 e PS2 ele lê o disco e o executável de boot; ROMs dentro de `.zip` ou `.7z` e imagens muito grandes ficam só com o título. Ele precisa de usuário e chave, em **Configurações > Chaves de API**; o botão **Testar** mostra **Conectado como …** com os seus pontos.

Na página do jogo, sob o título **CONQUISTAS**, uma linha diz como o jogo foi achado (pelo título, pelo arquivo, escolhido por você). O progresso é buscado de novo ao fechar o jogo e ao abrir a página, se a última busca tiver mais de 10 minutos; o botão de atualizar continua valendo. Se o jogo existe no site mas ainda não tem conquistas, a página avisa e mantém **Trocar jogo**. Jogos de Neo Geo são procurados na lista de Arcade do site.

Para jogo de emulador com conjunto no RetroAchievements, logo abaixo há um selo que diz como as conquistas vão valer: **Hardcore** (o modo hardcore está ligado no emulador), **Softcore** (está desligado) ou **Conquistas desligadas no emulador**, cada um com uma linha que explica. O launcher só lê a configuração do emulador (RetroArch, DuckStation e PCSX2, na pasta do exe no modo portátil ou na pasta padrão); em outro emulador, sem achar o arquivo, ou em jogo que não abre por emulador, o selo não aparece. O mesmo selo aparece na tela de Conquistas da janela e na tela cheia. Ele mostra a configuração de agora: se você mudar no emulador, ele se ajusta ao reabrir a página.

Cada conquista de RetroAchievements que você desbloqueou só em softcore (sem o modo hardcore) leva uma pequena marca **Softcore** ao lado da data, na janela e na tela cheia; as ganhas em hardcore ficam sem marca. A marca vem do próprio site e se atualiza na próxima busca das conquistas.

Se houver mais de um jogo com o mesmo nome, ou nenhum, a página mostra **Escolher jogo no RetroAchievements**. **Trocar jogo** corrige um jogo errado. O mesmo está na aba **Conquistas** de **Editar jogo**: **Automático**, **Sem conquistas** ou **Escolher outro**. A escolha vale na hora, sem salvar; sem conexão, as conquistas antigas ficam e um aviso pede para tentar de novo. Um recomp pode indicar o número do jogo no `recomp.json`, com a chave `"retroachievements": 1234`.

A aba **Conquistas**, na barra de cima, junta as conquistas de todos os jogos:

- **Topo**: DESBLOQUEADAS (total), JOGOS EM 100%, JOGOS COM CONQUISTAS e MÉDIA DE CONCLUSÃO.
- **ÚLTIMAS DESBLOQUEADAS**: as conquistas mais recentes, de qualquer jogo.
- **MAIS RARAS**: as conquistas desbloqueadas que poucos jogadores têm.
- **JOGOS**: a lista de jogos com capa, barra de progresso e a conta de conquistas. Os filtros são **Todos**, **100%**, **Em andamento** e **Nenhuma**. Arraste a borda da coluna para deixá-la mais larga.
- Clicar num jogo abre a lista completa das conquistas dele, com **Voltar** e **Abrir a página do jogo**.

As conquistas se atualizam sozinhas. Ao abrir, o Prisma busca só os jogos novos e os que você jogou desde a última busca; um jogo fechado no Prisma se atualiza na hora. Todos os jogos são buscados de novo no máximo uma vez a cada 24 horas, quando o Prisma abre ou atualiza a biblioteca (isso traz a raridade e as mudanças das lojas), e também depois de você entrar numa loja, trocar o idioma ou salvar uma chave da Steam ou do RetroAchievements (nestes dois últimos casos, na próxima vez que ele abrir ou atualizar a biblioteca). Para buscar todos agora, use **Configurações > Biblioteca > Atualizar conquistas**. A busca roda em segundo plano, e as conquistas aparecem aos poucos. Se um jogo falhar, os outros continuam, e o rodapé mostra quantos falharam. Os detalhes da falha vão para o log.

Conquistas ocultas aparecem como **Conquista oculta**.

O launcher só mostra o que a loja informa. Ele não desbloqueia nada.

### Capturas

A página do jogo mostra as capturas do jogo. O botão **VER TODAS** abre a lista completa. Os filtros são **TODAS**, **MINHAS** e **OFICIAIS**.

As origens são estas:

- **Steam**, **Barra de Jogo do Windows** e **Prisma**: são as suas capturas. Só aparecem as capturas gravadas durante as sessões do jogo, com uma pequena folga antes e depois de cada sessão. Num jogo que você tem em mais de uma loja, valem as sessões de todas elas.
- **PASTA**: capturas da pasta extra que você escolheu.
- **OFICIAL**: imagens que o launcher baixa das informações do jogo, quando o banco de dados de jogos tem essas imagens.

O launcher não copia as suas capturas. Ele guarda só o caminho do arquivo. Se você mover para fora dessas pastas ou apagar o arquivo pelo Windows, ele some da lista.

#### Uma pasta para cada jogo

As fotos e os vídeos que o Prisma grava num jogo aberto pelo launcher ficam numa pasta do jogo, dentro da pasta de capturas escolhida no Prisma:

- `pasta de capturas\Nome do jogo\Fotos`
- `pasta de capturas\Nome do jogo\Vídeos`

Com o Prisma atual, ele mesmo já grava ali, na hora, com as subpastas no idioma do Prisma (`Screenshots` e `Videos` em inglês), e o launcher não move nada.

Com um Prisma mais antigo, quem guarda é o launcher, quando o jogo fecha, com as subpastas no idioma do launcher (`Screenshots` e `Videos` em inglês). Caracteres que o Windows não aceita saem do nome (`:` vira ` -`).

- O launcher precisa estar aberto quando o jogo fecha.
- Capturas que já estavam soltas na pasta continuam lá e continuam aparecendo.
- Ficam soltas, e continuam aparecendo: fotos salvas depois que o jogo fechou e capturas feitas com outro jogo aberto ao mesmo tempo.
- Só os arquivos do Prisma (`Prisma_…`) são movidos. Os da Steam, da Barra de Jogo e da pasta extra ficam onde estão.
- Se você mudar o nome de um jogo, as próximas capturas vão para a pasta com o nome novo. As antigas continuam aparecendo.

No visualizador, **Anterior** e **Próxima** passam pelas capturas. **ABRIR NO WINDOWS** abre o arquivo no programa padrão do Windows. Vídeos mostram a duração.

## Sessões de jogo

O launcher anota cada vez que você joga um jogo aberto por ele: a data, a hora em que começou, a hora em que terminou e quanto tempo durou. Tudo fica no seu PC.

### Registro automático

- Ao abrir o jogo pelo launcher, começa uma sessão. Ela termina pouco depois de o jogo fechar.
- Se o launcher fechar com o jogo ainda aberto, a sessão é encerrada na última vez em que o launcher a viu.
- O tempo jogado é o tempo em que o jogo ficou aberto, menos o tempo ausente (AFK) quando ele é descontado. Veja [Detectar AFK](#detectar-afk).

### Na página do jogo

- **SESSÕES · 30 DIAS**: um gráfico com o tempo jogado em cada dia dos últimos 30. Passe o mouse sobre uma barra para ver o dia e o tempo. Se não houve sessão no mês, a seção diz **Nenhuma sessão nos últimos 30 dias.** A seção só aparece em jogos que já têm alguma sessão.
- **Ver sessões** abre o diálogo de sessões do jogo. Clicar em **Tempo total** na faixa do jogo abre o mesmo diálogo.

### Diálogo de sessões do jogo

O título é **Sessões · nome do jogo**. O diálogo mostra o que a aba Sessões mostra, só para aquele jogo: período, números, gráfico, lista e linha do tempo da sessão escolhida. No rodapé:

- **Abrir na aba Sessões** leva para a aba com o jogo já escolhido.
- **Fechar** fecha o diálogo.
- **Exportar CSV…** salva as sessões do período que está na tela.

### Aba Sessões

**Sessões** é o item da barra de cima, depois de **Conquistas**.

- **Jogos** (coluna da esquerda): o campo **Buscar jogo**, **Todos os jogos** no topo, depois **No período** com o tempo de cada jogo e uma barra na cor dele, e **Fora do período** com os outros jogos que têm sessões. Ao buscar, aparecem também os jogos da biblioteca sem sessão. Se nenhum jogo bater com a busca, a lista diz **Nenhum jogo encontrado.**
- **Período**: **Semana**, **Mês**, **3 meses**, **6 meses**, **1 ano**, **Tudo** e **Personalizado**. No personalizado aparecem os campos **De** e **Até**.
- **Números**: **Jogado**, **Sessões**, **Média por sessão**, **Dias jogados** e o tempo ausente (**Ausente (AFK)**, ou **AFK descontado** quando ele sai do tempo jogado).
- **Principal (HLTB)**: com um jogo que tem a duração do How Long to Beat, aparece junto dos números. Mostra a porcentagem da história que você já jogou, quantas horas faltam e, quando você já passou da duração, **passou das … h**. Usa o tempo jogado no modo de AFK que você escolheu.
- **Gráfico**: o tempo jogado em cada intervalo do período. Passe o mouse para ver o intervalo e o tempo. Em **Todos os jogos**, cada barra mostra os jogos empilhados, cada um na sua cor, e aparece a lista **Por jogo**.
- **Lista**: as sessões do período, com data, início, fim, jogado e AFK. **Mostrar mais** carrega o resto. Sessão feita à mão tem a marca **MANUAL**. Clicar numa linha escolhe a sessão e mostra a linha do tempo dela.
- **Linha do tempo**: os trechos jogados e os trechos ausentes da sessão escolhida, com a hora de cada um. As capturas e as conquistas feitas nessa sessão aparecem como marcas acima da barra. Clique numa marca para abrir a captura ou a conquista. Sessão em andamento termina em **agora**.
- **Exportar CSV…** exporta o que está filtrado na tela (jogo e período).

Na aba Sessões (em **Todos os jogos** ou com um jogo escolhido) e no diálogo do jogo também aparecem as sugestões, abaixo da lista:

- **Sequência**: quantos dias seguidos você jogou, com o recorde.
- **Recordes**: **Sessão mais longa**, **Dia com mais horas** e **Mês mais jogado**.
- **Meta da semana**: se você define quantas horas quer jogar por semana, mostra o quanto já jogou e quanto falta até domingo. Clique em **Definir meta** ou **Alterar meta** para mudar. Deixe o campo vazio para tirar a meta.
- **Quando você joga**: um mapa de calor com o dia da semana e a hora. Passe o mouse sobre um quadrinho para ver o tempo dele.

**Retrospectiva**: o botão **Retrospectiva** (com o ano) fica no título de **Todos os jogos**. Ela abre uma página com o total do ano, a frase com sessões, jogos, dias, o mês e a hora em que você mais jogou, os 5 jogos mais jogados, e os recordes do ano: sessão mais longa, maior sequência, conquistas, jogos novos e tempo ausente. Se você jogou em anos anteriores, escolha o ano nos botões no alto. **← Sessões** volta à aba.

### Adicionar, editar e apagar sessão

- **Adicionar sessão**: botão na lista de sessões de um jogo. Informe **Data**, **Início** e **Fim**. Marque **Termina no dia seguinte** se a sessão passou da meia-noite. **Nota (opcional)** é um texto curto que aparece embaixo da linha do tempo.
- **Editar sessão**: botão na sessão escolhida. Abre o mesmo diálogo, já preenchido.
- **Apagar**: botão na sessão escolhida. Antes, o launcher pergunta **Apagar sessão?**. O tempo da sessão sai do total jogado.
- O launcher não aceita sessão com fim antes do início, que passe por cima de outra sessão do mesmo jogo, ou que termine no futuro. Ele mostra o motivo embaixo do campo.

### Detectar AFK

O AFK é o tempo em que você não está mexendo no PC com o jogo aberto (está fora do teclado, do mouse e do controle). Ajuste em **Configurações > Biblioteca**, no grupo **Sessões de jogo**:

- **Detectar quando você fica ausente (AFK)**: ligado por padrão.
- **Considerar ausente depois de**: 5, 10 (padrão), 15 ou 30 minutos. O trecho ausente começa na última vez em que você mexeu.
- **Tempo ausente**: **Descontar** (padrão) tira o AFK do tempo jogado e dos gráficos. **Mostrar à parte** mantém o tempo de relógio e mostra o AFK separado. Nada se perde: a troca vale também para o que já foi registrado.
- **Contar como ausente com o jogo fora da frente**: desligado por padrão. Ligado, se você trocar para outra janela (navegador, Discord), o tempo ali também conta como ausente.

Limitação: controles que só funcionam pelo DirectInput não são percebidos pelo launcher. Se você joga com eles, desligue o AFK. Sessões antigas, feitas antes dessa função, não têm AFK.

### Exportar CSV

- **Um jogo**: **Exportar CSV…** no diálogo de sessões do jogo ou na aba Sessões, com o jogo escolhido. O arquivo se chama `nome-do-jogo-sessoes.csv`.
- **Um período**: na aba Sessões, em **Todos os jogos**, o arquivo leva o período no nome (`sessoes-<período>.csv`); com **Tudo**, sai como `sessoes-prisma-AAAA-MM-DD.csv`. Com um jogo escolhido, leva o nome do jogo.
- **Tudo**: em **Configurações > Biblioteca**, no grupo **Sessões de jogo**, o botão **Exportar CSV…** da linha **Exportar sessões de todos os jogos**. O arquivo se chama `sessoes-prisma-AAAA-MM-DD.csv`.

O CSV usa ponto e vírgula (;) e tem as colunas jogo, plataforma, data, início, fim, duração, ausente, jogado, manual e nota. Ele abre direto no Excel e no Planilhas Google. Depois de salvar, uma mensagem mostra o caminho do arquivo, com o botão **Abrir pasta**.

### Na tela cheia

**Sessões** é uma seção do topo, entre **Conquistas** e **Capturas**.

- **Jogos** (coluna da esquerda): **Todos os jogos** e os jogos com sessão no período, com o tempo de cada um. **A** escolhe. Embaixo fica **Retrospectiva** (com o ano).
- **Período**: **Y** passa por **Semana**, **Mês**, **3 meses**, **6 meses**, **1 ano** e **Tudo**; as pílulas também podem ser escolhidas com **A**. **Personalizado** abre uma gaveta com **De** e **Até**: esquerda e direita mudam a data de dia em dia, e **B** fecha.
- **Números e gráfico**: **Jogado**, **Sessões**, **Média por sessão** e o tempo ausente, com o gráfico do período.
- **Sessões**: cada linha traz a data, o início e o fim, uma linha do tempo pequena (os trechos ausentes aparecem riscados) e o tempo jogado. **A** abre a sessão com a linha do tempo grande; **B** volta. **Mostrar mais** carrega o resto.
- **X** exporta o que está na tela (jogo e período) para a pasta **Documentos\Prisma Launcher** e mostra um aviso com o caminho do arquivo.
- **Retrospectiva**: o direcional rola a página. Com sessões em mais de um ano, escolha o ano nas pílulas do alto. **B** volta.

Na página do jogo, o bloco **Sessões** mostra o tempo total, quantas sessões há e os últimos 30 dias. **A** abre a tela de Sessões já nesse jogo, e **B** volta ao bloco.

Em **Configurações**, na seção **Biblioteca** da tela cheia, ficam as quatro opções de [Detectar AFK](#detectar-afk) e **Exportar sessões de todos os jogos**, que grava o CSV em **Documentos\Prisma Launcher**.

Adicionar, editar e apagar sessões, as sugestões, a lista **Por jogo** e abrir capturas e conquistas pela linha do tempo ficam só na janela.

## Emuladores e ROMs

Os emuladores ficam em **Configurações > Emuladores**, no botão **Gerenciar emuladores**. **Esc** ou **Voltar** retorna às configurações. A tela tem três abas: **Emuladores**, **Plataformas** e **Pastas de ROMs**.

### Emuladores

- **ADICIONAR EMULADOR** pede o executável. Os conhecidos, como RetroArch, Dolphin e PCSX2, já vêm com perfis prontos. Outro `.exe` vira um emulador com um perfil que só passa a ROM (`{rom}`); ajuste plataformas e extensões nele.
- **PROCURAR INSTALADOS** procura emuladores conhecidos nas pastas da biblioteca. Cada um achado tem **ADICIONAR**.
- A lista mostra o ícone do próprio executável do emulador. Se o `.exe` não existir mais, mostra as iniciais do nome.

Cada emulador tem perfis. No RetroArch, cada core é um perfil, com o nome "Core (Plataforma)". Cada perfil tem:

- **Ativo**, **Nome**, **Plataformas** e **Extensões**.
- **Argumentos**, com os botões **Inserir** para as variáveis `{rom}`, `{romDir}`, `{romName}`, `{romNameNoExt}` e `{emuDir}`.
- **Pasta de trabalho** e **Prévia da linha de comando**.

**DUPLICAR** copia o perfil, e **REMOVER PERFIL** apaga o perfil. As mudanças só valem depois de **SALVAR**. **DESCARTAR** desfaz o que você mudou.

**TROCAR EXECUTÁVEL** aponta o emulador para outro executável. **REMOVER EMULADOR** tira o emulador da lista.

### Plataformas

A tabela mostra cada plataforma, o número de **Jogos** e o **Emulador padrão**. O emulador padrão é o perfil que abre os jogos daquela plataforma quando o jogo não escolhe um. **Automático** usa o primeiro perfil ativo que aceita a plataforma, com os emuladores avulsos antes do RetroArch.

### Pastas de ROMs

Cada pasta tem:

- **Plataforma**, ou **Pelo nome da subpasta**: nesse caso, cada subpasta vira uma plataforma pelo nome, como SNES ou Mega Drive.
- **Emulador**, ou **Padrão da plataforma**.
- **Varredura**: **Ao abrir**, **Uma vez por dia** ou **Só manual**. A pasta mostra também a **Última varredura**.
- Botões para varrer a pasta agora e para removê-la.

**ADICIONAR PASTA** cadastra uma pasta nova, e **VARRER TODAS** varre todas de uma vez. ROMs que saírem da pasta ficam como não instaladas.

## O Prisma no launcher

O Prisma é um app separado, instalado à parte. O launcher se conecta a ele para mostrar e controlar as funções do Prisma no jogo. Sem o Prisma instalado e conectado, a barra do Prisma não aparece na página do jogo.

Em **Configurações > Integrações** você vê o estado:

- **Prisma não instalado**: o botão **Conhecer o Prisma** leva à página do Prisma.
- **Prisma instalado, desconectado**: o Prisma está no PC, mas o launcher não consegue falar com ele. Abra o Prisma e confira se ele está rodando.
- **Conectado ao Prisma** e a versão: tudo certo.

A lista **Recursos** mostra o que o Prisma informou que consegue fazer.

### A barra do Prisma

Na página de um jogo, a barra do Prisma tem estes itens:

- **MEDIDOR**: mostra o desempenho por cima do jogo. Dá para escolher o modo **Compacto** ou **Completo**, abrir o medidor junto com o jogo, e definir o limite de FPS como **Automático**, **Manual** ou **Desligado**.
- **HDR E SHADERS**: a seção **HDR** tem **HDR ao abrir o jogo**, **Auto HDR** (**Ligado**, **Desligado** ou **Windows decide**), o **Modo** (**Padrão do Windows**, **Desligado**, **Auto HDR (8 bits)**, **Auto HDR (10 bits)**, **RTX HDR (NVIDIA)** e **HDR do Prisma**) e o **HDR próprio do jogo** (**Detectar**, **Tem** ou **Não tem**; **Detectar** apaga o que o Prisma tinha detectado). O **RTX HDR** só aparece com placa NVIDIA e só funciona com o Prisma aberto como administrador, porque é o driver NVIDIA que exige; sem isso, o aviso diz o motivo. Embaixo, uma linha mostra o que o PCGamingWiki diz do HDR do jogo. A seção **Shaders** liga os shaders do jogo (**Shaders ligados**) e escolhe o **Preset** pelo nome: os seus vêm primeiro e os da biblioteca levam o nome da pasta; **Nenhum** tira os passes. Jogo com anticheat não aceita shaders, e o aviso diz o motivo. A etiqueta **ajustado** aparece quando o jogo foge do padrão. Com o **HDR do Prisma**, o Prisma abre o jogo para o HDR entrar a tempo, e o launcher segue contando a sessão, o tempo jogado e o overlay como sempre. **Ajustar no Prisma** abre o perfil do jogo lá, para montar uma cadeia de shaders própria. Essas linhas aparecem só com um Prisma que as traz; com um mais antigo, o ajuste continua só no Prisma. O HDR vale quando o jogo abrir de novo; os shaders mudam com o jogo aberto. A TV e o overlay têm as mesmas opções.
- **CONTROLE**: escolha o perfil do controle para este jogo, ou crie um **Novo perfil**.
- **SOM**: o **Volume** do jogo, o **Equalizador** (quando o Prisma anuncia suporte), **Volume fixo do jogo** e a **Entrada** e **Saída** de áudio. **Padrão do Windows** usa o dispositivo escolhido no sistema.
- **COMPARTILHAR**: escolha **Tela inteira** ou **Só o jogo** e gere um convite com **Gerar convite**. O convite traz um **Código** e um **Link**, que você copia com **COPIAR**. O convite pode levar até 30 segundos para ficar pronto. Em um Prisma com **Arquivos P2P**, o mesmo menu traz **Enviar arquivo** e **Arquivos P2P** (que também ganha um atalho na barra quando há transferência em curso ou computador conectado).
- **REPLAY**: guarda os últimos segundos de jogo em segundo plano. Você escolhe a **Duração** e a **Área**, e salva com **Salvar replay**. Também dá para gravar com **Começar gravação** e **Parar gravação**. Para gravar só o jogo, abra o jogo primeiro.
- **FULLSCREENIZER**: tela cheia sem bordas para jogos em janela.
- **OTIMIZAR**: fecha o que pesa e ajusta o plano de energia, em **Energia**, com **Automático** como padrão.

Para usar as opções num jogo, clique em **Habilitar** na barra. O launcher procura o executável do jogo na pasta dele. Se houver mais de um, pergunta qual é. Se não achar nenhum, abra o jogo uma vez pelo launcher e tente de novo.

As opções são as mesmas em todas as telas: o que você muda na barra, no menu do botão direito, na tela cheia ou no overlay aparece nas outras na hora. O que você muda no próprio Prisma aparece na hora. Com um Prisma mais antigo, aparece quando você volta para o launcher; no overlay, em poucos segundos.

### Backup de saves (depende do Prisma)

O backup é feito pelo Prisma; o launcher só pede. Sem o Prisma instalado, a aba **Saves** mostra **Baixar o Prisma**. Se a função **Backup** estiver desligada nas configurações do Prisma, a aba mostra um aviso com o botão **Abrir o Prisma**. Com uma versão do Prisma sem o backup de saves, ela mostra **Atualize o Prisma**, com a versão instalada, e **Baixar o Prisma novo**; se o Prisma e o launcher falam versões diferentes da conexão, o aviso pede para atualizar os dois, e o launcher não manda nenhum pedido ao Prisma até lá. Sem a conta do Google ligada no Prisma, ela mostra **Entrar pelo Prisma**, que abre o Prisma na página Backup (com o Prisma já aberto, a janela dele vem para a frente).

- O Prisma guarda a pasta do save de cada jogo no seu Google Drive, na pasta **Game Saves**, em slots (um .zip por backup), no fim de cada sessão, em qualquer modo do Steam Cloud. O login do Google é feito no Prisma; o launcher nunca pede senha.
- A aba **Saves** lista os jogos de PC e os emuladores com backup. Cada jogo mostra os slots com data, hora e o PC de onde vieram. **Restaurar** pede confirmação, e o save de antes vira o slot **Antes de restaurar**, que não entra na conta dos slots normais e tem seu próprio limite separado igual ao do jogo (slots fixados com **Fixar** nunca contam nem expiram). O aviso tem **Desfazer**. **Fazer backup agora** sobe um slot na hora. Com o jogo aberto, **Restaurar** fica cinza: feche o jogo antes.
- **Baixar .zip** (a seta na linha do slot) copia o .zip daquele slot para uma pasta que você escolhe, e o aviso mostra onde ele ficou. Nada é gravado por cima: se o nome já existe, o novo ganha (2), (3)... Baixar não mexe no save nem nos slots. Fica só na janela.
- Para ligar o backup de um jogo, use **Ligar o backup** na aba Saves ou, no menu do jogo (botão direito na grade ou na página dele), **Ir para > Backup de saves** (ou o botão **Saves** da página do jogo): com o backup ligado, a aba abre já no jogo; desligado, abre a pergunta de ligar.
- **Editar**, em cada slot, dá um nome a ele (sem nome, aparece a data e a hora) e marca **Fixar este slot**. O slot fixo nunca é sobrescrito e não conta no limite: com 10 slots, os 10 continuam girando e o fixo fica. Pode fixar quantos quiser, e o nome vale em todos os PCs. Os fixos ficam no topo da lista, em ordem alfabética; os outros vêm do mais novo para o mais velho. Na tela cheia, Y fixa ou solta o slot em foco.
- A pasta do save vem do PCGamingWiki. Se ele não tiver a pasta, escolha à mão com **Escolher a pasta…**.
- Em **Configurações > Saves**: **Slots por jogo** (10 por padrão, de 1 a 1000, nos botões **−** e **+**; cada jogo pode ter o seu em **Configurar**), **Sincronizar antes de abrir o jogo** e **Steam Cloud nos jogos da Steam**, com dois modos (o geral, e cada jogo pode ter o seu em **Configurar**):
  - **Junto com o backup** (padrão): o Steam Cloud fica ligado e a Steam sincroniza entre os PCs; o backup só guarda as versões e nunca troca o seu save sozinho. Para restaurar, feche a Steam: o Steam Cloud do jogo desliga, e o Prisma religa na próxima vez que a Steam estiver fechada; aí a Steam sobe o save restaurado como o mais novo. Com a Steam aberta, o aviso pede para fechá-la e tem **Tentar de novo**.
  - Se o Steam Cloud guarda arquivos que o save restaurado não tem (um save criado depois do slot), a Steam os traz de volta ao abrir o jogo. O Launcher avisa quais são e oferece **Passar para Só o Launcher**; o mesmo aviso aparece quando uma troca religa o Steam Cloud (voltar a **Junto com o backup** ou desligar o backup do jogo); ao desligar, a oferta é **Manter o backup em Só o Launcher**, que religa o backup do jogo nesse modo.
  - **Só o Launcher**: o Steam Cloud fica desligado. Antes de abrir, vale o save mais novo, o do Drive ou o deste PC; ao fechar, sobe o backup.
  - Jogos que não são da Steam funcionam sempre como **Só o Launcher**.
- Em **Só o Launcher**, com **Sincronizar antes de abrir o jogo** ligado, o launcher confere o Drive antes de abrir o jogo. Se o save mais novo é de outro PC, ele baixa e avisa. Se o save mudou neste PC e no outro, pergunta **Qual save manter?**: **Este PC** (com a hora em que mudou) sobe o seu como slot novo, e o outro PC (com a hora do slot dele) restaura aquele slot; o que você não escolher continua guardado num slot. Esc, ou B na tela cheia (lá a escolha é uma gaveta), desiste e o jogo não abre. Se o Drive não responder, o aviso diz o motivo e o jogo abre assim mesmo.
- Ao fechar o jogo, o launcher pede o backup. Vale também para o jogo aberto fora do launcher (pela loja ou por um atalho), se o launcher estiver aberto e já tiver lido a aba Saves; aí não há a conferência de antes de abrir.
- Emuladores: em **Configurações > Emuladores**, cada emulador tem **Backup de saves**, com **Saves** e **Save states**. **Escolher outra pasta…** troca a pasta que vai para o Drive. Na aba **Saves**, ao clicar no emulador, **Enviar agora** sobe os arquivos na hora. Save state pode não abrir em outra versão do emulador: quando o mais novo veio de outro PC com outra versão, a tela avisa qual, e o aviso aparece de novo ao abrir um jogo desse emulador (o memory card abre normal).
- Com **Sincronizar antes de abrir o jogo** ligado, ao abrir um jogo de emulador com backup o launcher baixa antes os arquivos mais novos do Drive; se o Drive não responder, avisa e abre assim mesmo. Ao fechar, sobe o que mudou. O backup de emulador funciona com DuckStation, PCSX2, PPSSPP, Dolphin, Cemu, Ryujinx, Eden, Azahar, Snes9x, Mesen, Flycast, Xenia, RetroArch, melonDS, mGBA, bsnes e simple64. O launcher acha a pasta sozinho, também no modo portátil e quando você mudou a pasta nas configurações do emulador. No Dolphin, o backup de **Saves** inclui memory cards do GameCube e saves do Wii (deixando caches e pastas de sistema/temporárias de fora); os save states continuam indo separado quando **Save states** está ligado. No RetroArch, se a pasta de saves estiver vazia (saves ao lado da ROM), não há uma pasta para guardar. No melonDS, no mGBA e no bsnes, a pasta vem das configurações deles; sem pasta de saves definida (save ao lado de cada ROM), e sempre no simple64, a tela pede **Escolher a pasta…** antes de ligar. O xemu ainda não tem backup: o save fica dentro da imagem do disco. Cemu, Ryujinx, Eden e Xenia não têm save state; no Snes9x e no Flycast os states ficam na mesma pasta dos saves e já vão com eles. A lista de arquivos do emulador é a da pasta deste PC.
- Com o Prisma fechado, o launcher o abre em segundo plano quando precisa. Enquanto nenhum jogo ou emulador tem backup, ele não abre o Prisma só para mostrar a aba vazia. Se o Prisma não abrir, a aba **Saves** mostra os jogos com o aviso de Prisma fechado.
- Na tela cheia, a aba **Saves** do Início (LB/RB) mostra quantos jogos têm backup, os slots e o espaço no Drive, e lista os jogos de PC e os emuladores com backup. A num jogo abre os slots dele (B volta à aba), X faz o backup do jogo em foco e Select abre o menu do jogo; A num emulador envia os arquivos dele agora; quando o save state mais novo veio de outra versão do emulador, o aviso aparece embaixo dele.
- Na tela cheia, a página do jogo tem o bloco **Saves**: A abre os slots, A restaura (a gaveta começa em **Cancelar**; com o jogo aberto, não restaura), X faz o backup agora, Y fixa ou solta e Select dá nome ao slot pelo teclado na tela. Sem a pasta do save, **Escolher a pasta…** abre o seletor de pasta do Windows. Em **Configurações > Saves** ficam a conta (abre o Prisma), o nome deste PC (pelo teclado na tela), os slots por jogo (em passos predefinidos de 1 a 1000 — 1, 2, 3, 5, 10, 15, 20, 30, 50, 100, 200, 500 e 1000 — mantendo qualquer valor específico definido no desktop), o sincronizar antes de abrir e o modo do Steam Cloud.

### O que o launcher não faz com o Prisma

- Ele não instala o Prisma. A instalação é feita pela tela do próprio Prisma, que você abre pela boas-vindas ou pelo botão de download.
- Ele não atualiza o Prisma. Se uma função da barra precisar de uma versão mais nova, a barra avisa **Chega numa versão nova do Prisma.**

### Arquivos P2P (depende do Prisma)

Quando o Prisma está conectado com suporte a **Arquivos P2P**, você pode ligar ou desligar o compartilhamento direto entre computadores pareados ou na sessão de tela:

- **Desktop (Amigos e Barra do Prisma)**: na janela **Amigos** (mesmo com o Social desligado) e em **Compartilhar** na Barra do Prisma (**Enviar arquivo**, **Arquivos P2P** e atalho rápido quando há transferência ou par online), adicione arquivos ou pastas locais, remova itens deste PC, escolha a **Pasta de destino** (**Padrão do Prisma** ou uma pasta sua), acompanhe transferências em curso e baixe itens dos pares autorizados. Os computadores pareados no Prisma e os amigos do Social são listas separadas; pares sem permissão exibem um atalho para liberar o acesso na aba Compartilhar do Prisma.
- **Overlay**: durante o jogo não há seletores de arquivos ou pastas do Windows — a aba **Principal** mostra um cartão rápido só quando existem transferências ativas (até 3, com cancelar) ou arquivos disponíveis de pares online autorizados (até 4); a aba **Social** exibe o painel **Arquivos P2P** completo para leitura, cancelamento e download direto para a pasta padrão do Prisma (sem o botão de abrir o Prisma por cima do jogo).
- **Tela cheia (TV)**: ligue ou desligue o serviço em **Configurações › Prisma › Arquivos P2P**; acompanhe transferências (cancelando as que estiverem ativas) e baixe itens dos computadores pareados para a pasta padrão do Prisma em **Amigos › Arquivos P2P** (focado em controle, sem seletores de arquivo nem envio de itens deste PC).

## Tela cheia e controle

O launcher tem um modo de tela cheia, pensado para usar com controle, na sala ou no sofá. Entre nele pelo botão **Tela cheia**, na barra de cima. Também dá para abrir o launcher direto nesse modo:

- Em **Configurações > Geral**, em **Ao abrir o launcher**, escolha **Abrir em tela cheia**.
- Ou abra o launcher com o argumento `--fullscreen`.
- Ou ligue **Abrir a tela cheia quando um controle conectar** (veja **Controle, sons e ícones**).

### Telas

- **Início**: mostra a faixa de destaque, com o banner horizontal de cada jogo (o do SteamGridDB, baixado em segundo plano). Sem banner, o cartão usa a capa. Sob o banner ficam o logo, os dados, a última sessão e os números **Conquistas** e **Tempo total**.
- **Biblioteca**: todos os jogos, com busca, filtros e listas.
- **Coleções**: as suas coleções.
- **Sessões**: o tempo jogado por período e cada sessão. Veja [Na tela cheia](#na-tela-cheia).
- **Saves**: os jogos e emuladores com backup. Veja [Backup de saves](#backup-de-saves-depende-do-prisma).
- **Capturas**: as capturas do jogo.

Ao abrir um jogo, o topo traz o logo, os dados, a última sessão e os números **Conquistas** e **Tempo total** (o cartão **Seu jogo** deixou de repetir o tempo e as conquistas). Você vê **Jogar**, **Detalhes**, as **Opções do jogo** (com o Prisma aberto), as **Conquistas**, as **Sessões**, as **Capturas**, **Sobre o jogo** e **Editar jogo**. As opções do jogo valem só para ele e precisam do Prisma aberto. No fim delas ficam as seções **HDR** e **Shaders**, as mesmas da barra do Prisma na janela, com **Ajustar no Prisma**.

Num jogo que está em mais de uma loja, **Jogar** abre uma gaveta com as lojas: **A** escolhe e **B** volta sem abrir. A tela **Editar jogo** tem a seção **Lojas**, para desligar uma loja e escolher a padrão; separar e juntar ficam no **Editar jogo** da janela.

### Controles

| Ação | Controle | Teclado |
| --- | --- | --- |
| Mover | Direcional ou analógico | Setas |
| Confirmar | Botão sul (no Nintendo, o leste) | Enter ou Espaço |
| Voltar | Botão leste (no Nintendo, o sul) | Backspace ou Esc |
| Detalhes | Botão oeste (X no Xbox, Quadrado no PlayStation, Y no Nintendo) | X |
| Filtros | Botão norte (Y no Xbox, Triângulo no PlayStation, X no Nintendo) | Y |
| Menu | Start | M |
| Menu do jogo | Select (View no Xbox, Share/Create no PlayStation, − no Nintendo) | V |
| Seção anterior ou próxima | LB e RB | Q e E |
| Entrar na tela cheia | Segure o Guia (Xbox) ou o PS por 1 segundo | — |
| Sair da tela cheia | Segure o Guia ou o PS por 1 segundo | Segure Esc por 1 segundo |

Controles Xbox, PlayStation e Nintendo são reconhecidos pelo fabricante. Outros controles usam o layout do Xbox.

O mouse também funciona: passe o mouse sobre um item para destacá-lo e clique para escolher, como o botão A. A roda anda pela tela como o direcional (com Shift, para os lados). As abas de cima, os filtros das conquistas e os botões LB e RB ao lado deles respondem ao clique. Os botões da barra de dicas embaixo também são clicáveis e fazem o mesmo que o botão do controle; no par LB/RB, cada ícone é o seu botão. Os ícones continuam os do controle. O mouse parado não tira o destaque de onde o controle o deixou.

Com o Prisma aberto, o controle usa o perfil **Base** enquanto a tela cheia está aberta: ele chega ao launcher só como controle, sem virar teclado e mouse, e cada botão conta uma vez. Ao sair da tela cheia ou fechar o launcher, o controle volta ao perfil de antes. Um controle com perfil próprio nos Controles do Prisma fica no perfil dele.

O controle só responde quando a janela do launcher está em foco. No Xbox, o Windows abre a Game Bar com o botão Guia: para o launcher recebê-lo sozinho, desligue **Abrir a Xbox Game Bar com este botão no controle** em **Configurações do Windows > Jogos > Game Bar**, ou marque **Desligar a Barra de Jogo do Windows** em **Configurações > Geral > Overlay**.

### Controle, sons e ícones

As três opções ficam em **Configurações > Geral**, no grupo **Tela cheia e controle**, e na seção **Tela cheia e controle** das Configurações da tela cheia.

- **Abrir a tela cheia quando um controle conectar** (desligada por padrão): ligue o controle com o launcher na janela e ele passa para a tela cheia em um ou dois segundos. Vale para controles Xbox, DualShock 4 e DualSense. Um controle que já estava ligado quando o launcher abriu não conta, e apertar botões também não. Nada acontece com o launcher minimizado ou na bandeja, com um diálogo aberto, com um jogo aberto pelo launcher ou com outro programa em tela cheia na frente (jogo com ou sem bordas, vídeo, apresentação), nos 5 segundos depois de sair da tela cheia, nem antes de terminar as boas-vindas. Controles virtuais, como os criados pelo Prisma, também contam quando aparecem.
- **Efeitos de som** (ligados por padrão): sons curtos ao mover o foco, confirmar, voltar, abrir e fechar menus e gavetas, e um som diferente nos avisos de erro. Só na tela cheia. **Volume dos efeitos** vai de 0 a 100% (padrão 60%) e **Ouvir** toca um exemplo.
- **Ícones dos botões**: **Automático** (padrão) segue o último controle usado (Xbox mostra os ícones do Xbox; DualShock e DualSense, os do PlayStation); **Xbox** e **PlayStation** fixam o desenho. A escolha vale para as barras de dicas, os ícones na tela, as dicas que citam botões e o overlay, e não muda o que cada botão faz. Na janela, onde não há controle em uso, o automático mostra os do Xbox.

### Menu

O menu, aberto com Start ou M, tem **Buscar**, **Biblioteca**, **Configurações**, **Voltar ao desktop** e **Sair do Prisma**. Esta última opção fecha o launcher.

Algumas coisas só funcionam no desktop: as chaves de API, a paleta personalizada e as abas Mídia, Ações e Scripts de Editar jogo. Nesses casos, a tela avisa **Abra no desktop**.

## Overlay

O overlay abre por cima do jogo, no monitor dele: o jogo fica borrado ao fundo e o overlay entra com uma animação curta. Ele é igual no desktop e na tela cheia, e funciona com mouse, teclado e controle. Com o controle, os ícones dos botões aparecem; com mouse ou teclado, as teclas. Mover o cursor com o analógico conta como controle, e os ícones só trocam quando você pega de fato o mouse ou o teclado.

### Ligar

- Na página do jogo, ligue **Overlay do launcher**. Na tela cheia, a chave fica nas **Opções do jogo**. Vale só para aquele jogo e não precisa do Prisma. Para ligar em todos de uma vez, use **Overlay do Prisma em todos os jogos** em **Configurações > Geral > Overlay**; com ela marcada, a chave de cada jogo fica ligada e presa.
- O jogo precisa estar em janela ou em janela sem bordas. Em tela cheia exclusiva o overlay não abre, e o launcher avisa quando o jogo fecha. Com o Prisma, o botão **Ligar os dois** liga o overlay e o Fullscreenizer juntos.
- Jogos em DirectX 9 ganham um aviso. Eles quase nunca têm modo janela sem bordas: para o overlay funcionar, jogue no modo janela e use o Fullscreenizer do Prisma para maximizar.

### Abrir e fechar

| Ação | Controle | Teclado |
| --- | --- | --- |
| Abrir | Segurar o Guia (Xbox) ou o PS por 1 segundo | Shift+Tab (padrão; dá para trocar) |
| Fechar pelo Guia | Apertar o Guia ou o PS de novo | O mesmo atalho de abrir |
| Fechar | Botão leste (no Nintendo, o sul) | Esc |
| Aba anterior ou próxima | LB e RB | Q e E |
| Salvar replay | Botão norte | R |
| Andar pelas opções | Direcional | Setas e Tab |
| Mover o cursor e clicar | Analógico esquerdo e A | Mouse |
| Rolar | Analógico direito | Roda do mouse |

As abas dão a volta: depois da última vem a primeira. Só LB e RB trocam de aba; o direcional anda pelas opções da aba aberta. Depois de mexer o analógico esquerdo, o A clica onde o cursor está; ao apertar o direcional, o A volta a escolher a opção destacada. Nas listas, A abre as opções, o direcional escolhe, A confirma e B fecha sem mudar (no teclado: Enter, setas e Esc). Clicar fora do overlay também fecha, e o Alt+Tab para outro programa fecha o overlay sozinho.

### Abas

- **Principal**: iniciar uma gravação, salvar um replay, criar um convite para compartilhar a tela, ligar ou desligar o medidor, o limite de FPS, o volume do jogo e o dispositivo de saída. Ao lado ficam a sessão, as conquistas, os amigos online e, quando há transferências ativas ou pares online com arquivos, o cartão rápido de **Arquivos P2P**. O cartão **Sessão** mostra o tempo jogado, o dia e a hora em que a sessão começou e um selo: **Jogando** ou **AFK há N min**. No modo **Descontar**, o contador para enquanto você está ausente, e uma linha diz quantos minutos ficaram de fora; no modo **Mostrar à parte**, ele continua correndo, e a linha diz quanto do tempo foi ausente. Com a detecção de AFK desligada, o selo e a linha somem. Os blocos aparecem ou somem conforme o Prisma suporta cada função. Gravar, replay, convite, medidor, FPS e som precisam do Prisma.
- **Social**: os amigos, as conversas e o painel de **Arquivos P2P** (sem seletores nativos de pasta/arquivo durante o jogo).
- **Prisma**: as opções do Prisma para o jogo em cinco cartões: **Desempenho** (medidor, limite de FPS, FPS máximo e energia), **Som** (saída, entrada, volume fixo e equalizador), **HDR e shaders** (HDR ao abrir o jogo, Auto HDR, Modo, HDR próprio do jogo, shaders e **Ajustar no Prisma**, que abre o perfil do jogo no Prisma sem fechar o jogo), **Imagem e controle** (Fullscreenizer, Otimizar e perfil do controle) e **Replay**. A etiqueta **AGORA** marca o que vale com o jogo aberto; **AO ABRIR**, o que vale na próxima vez que o jogo abrir. O FPS máximo muda com o direcional para os lados e só fica ligado com o limite em **Manual**. Some quando o Prisma está fechado.
- **Conquistas** e **Capturas**: as do jogo.
- **Navegador**: os favoritos (PCGamingWiki, GameFAQs, Fandom, StrategyWiki, IGN, HowLongToBeat e Speedrun.com) já abrem a busca do site com o nome do jogo. Também dá para digitar um endereço. As páginas abrem como no computador. No controle, o analógico esquerdo move o cursor, A clica, o analógico direito rola, B volta uma página e LB e RB trocam de aba. A página não tem acesso ao launcher e fecha junto com o overlay. Os anúncios são bloqueados pelo uBlock Origin Lite (opção em **Configurações**).

### Steam e Game Bar

- O overlay da Steam também usa o botão Guia. Se a Steam estiver fechada quando você abre o jogo pelo launcher, ele desliga o overlay da Steam só para aquele jogo e o religa quando a Steam fechar. Se você abrir o mesmo jogo pela própria Steam antes disso, o overlay dela continua desligado.
- Com a Steam já aberta, o launcher não mexe nela: na primeira vez, uma faixa explica como desligar o overlay da Steam só naquele jogo, em **Propriedades do jogo > Geral**.
- Para desligar na hora, feche o jogo e, com o overlay do launcher ligado, use **Reiniciar a Steam e desligar** na página do jogo. O botão pede confirmação, porque fecha a Steam e para os downloads em andamento; depois desliga o overlay da Steam naquele jogo e abre a Steam de novo. Com o jogo aberto, ele recusa. O overlay da Steam volta na próxima vez que a Steam fechar.
- No Xbox, se a Game Bar abrir junto, desligue **Abrir a Xbox Game Bar com este botão no controle** em **Configurações do Windows > Jogos > Game Bar**, ou marque **Desligar a Barra de Jogo do Windows** em **Configurações > Geral > Overlay**.
- Um toque rápido no Guia continua sendo do menu radial do Prisma; o overlay só abre segurando. Com o Prisma atual, segurar o Guia é só do launcher (o Prisma não faz nada ao segurar), e com o overlay aberto o Guia é todo do launcher: o radial não abre por cima dele.
- Para desligar o overlay da Steam de vez em todos os jogos, use **Overlay do Prisma em todos os jogos** (veja **Configurações > Geral > Overlay**).

## Configurações e chaves de API

A página de Configurações tem tudo numa tela só. À esquerda ficam o botão **VOLTAR**, o título, o campo **Buscar** e o índice de 7 categorias, numeradas de 01 a 07. O índice acompanha a rolagem. Clique numa categoria, ou aperte Enter sobre ela, para ir até ela. As setas ↑ e ↓, Home e End andam pelo índice, e Enter leva à categoria escolhida. **Ctrl+F** leva o cursor até o campo **Buscar**. A busca filtra as opções enquanto você digita, e **Esc** limpa a busca. Se nada bater, aparece "Nada encontrado para …" com o botão **Limpar busca**.

### 01 Geral

- **Idioma**: português (Brasil) ou inglês. A troca é imediata.

**Abrir e fechar**

- **Ao abrir o launcher**: **Abrir na janela** ou **Abrir em tela cheia**.
- **Abrir com o Windows** e **Abrir escondido na bandeja**.
- **Ao fechar a janela**: **Perguntar**, **Ir para a bandeja** ou **Fechar o launcher**. Ao aparecer a pergunta, a opção **Lembrar minha escolha** guarda a resposta. Dá para mudar depois nesta mesma seção.
- **Menu da bandeja**: clique com o botão direito no ícone da bandeja para ver os **últimos 10 jogos jogados** (instalados e não ocultos, com ícone; um clique inicia o jogo), **Favoritos** (submenu em ordem alfabética com até 20 favoritos não ocultos, desativado se vazio), **Abrir**, **Tela cheia** (muda para **Sair da tela cheia** quando ativo), **Lojas** (submenu com os clientes instalados neste PC: Steam, GOG Galaxy, Epic Games, Xbox, EA App, Ubisoft Connect e Battle.net), **Status no Social** (**Online**, **Ausente**, **Invisível**, além de **Ocupado** quando ativo; só aparece com o Social ligado), **Configurações** e **Sair**. O clique esquerdo abre a janela.
- **Ao iniciar o jogo, mandar o launcher para a bandeja**: a janela some da barra de tarefas enquanto você joga, e volta quando o jogo fecha.
- **Bloquear anúncios no navegador** (grupo **Navegador**, ligado por padrão): o navegador do próprio Prisma (links de **Dados** na tela cheia e aba **Navegador** do overlay) usa o uBlock Origin Lite para esconder anúncios. Na primeira vez que o navegador abre com o bloqueador ligado, o launcher baixa a extensão (cerca de 9 MB, uma versão fixa conferida por hash); nessa primeira vez a página demora alguns segundos a mais. Se o download falhar, o navegador abre sem bloqueador (e sem os logins, que ficam no perfil com bloqueador) e tenta de novo em alguns minutos. Mudar a opção vale na próxima vez que o navegador abrir, e com ela desligada o navegador usa um perfil separado (logins feitos num não aparecem no outro). Quem já tinha entrado em sites no navegador do Prisma precisa entrar de novo uma vez. Na tela cheia a opção fica em **Configurações > Geral**.
- **Overlay do Prisma em todos os jogos** (grupo **Overlay**, desligado por padrão): liga o overlay do Prisma em todos os jogos e desliga de vez o das lojas. O overlay geral da Steam é desligado sozinho em todas as contas do PC, assim que a Steam estiver fechada; com ela aberta, a linha **Steam** mostra **Reiniciar a Steam**, que pede confirmação (fecha a Steam e para os downloads) e desliga na hora. Epic Games, GOG Galaxy, Discord e NVIDIA App não deixam o launcher mexer: cada um mostra **Precisa de você** com o caminho para desligar lá. Loja que não está no PC mostra **Nada a fazer**. **Restaurar os overlays das lojas** (ou desmarcar a opção) devolve o overlay da Steam como era e deixa o do Prisma ligado só nos jogos que você ligou um a um.
- **Desligar a Barra de Jogo do Windows** (grupo **Overlay**): desliga a gravação em segundo plano, a abertura pelo botão do controle e o atalho Win+G, só na sua conta do Windows. O Win+G para depois de sair e entrar no Windows. Desmarcar põe tudo como era.
- **Atalho do overlay** (grupo **Overlay**): o padrão é Shift+Tab. Clique em **Trocar** e aperte a combinação nova (precisa de Ctrl, Alt ou Shift junto com outra tecla). **Esc** desiste. Se outro programa já usa a combinação, o launcher avisa e o atalho antigo continua.

**Tela cheia e controle**

- **Abrir a tela cheia quando um controle conectar**, **Efeitos de som** (com **Ouvir** e **Volume dos efeitos**) e **Ícones dos botões**. Veja [Controle, sons e ícones](#controle-sons-e-ícones).

**Atualizações**

- **Procurar atualizações automaticamente**: a busca diária. Também dá para desligar na tela de boas-vindas.
- **Versão nova**: o botão **Procurar agora** procura uma versão nova na hora.

**Ajuda**

- **Primeiros passos**: os botões **Abrir a tela de boas-vindas** e **Guia**. O **Guia** abre este guia no GitHub, no idioma que você escolheu.

### 02 Aparência

**Tema e cores**

- **Tema**: **Sistema**, **Claro** ou **Escuro**.
- **Paleta**: **Prisma**, **Vermelho**, **Laranja**, **Amarelo**, **Verde**, **Azul**, **Roxo** ou **Personalizada**. Nas seis cores, o ícone do launcher na barra de tarefas e na bandeja também fica daquela cor; com **Prisma** ou **Personalizada** ele volta para a gema de seis cores. A personalizada tem a **Cor primária**, a **Cor secundária** e a **Cor terciária**. Se uma cor não tiver contraste suficiente, o launcher mostra a cor ajustada.
- **Tom dos neutros**: **Neutro**, **Quente** ou **Frio**.

**Cor do jogo**

- **Cor do jogo**: **As minhas cores** ou **A paleta do jogo**. Com a segunda opção, a página do jogo usa as cores da capa.
- **Colorir as barras com a cor do jogo**: a lista do modo Detalhe e a barra de cima também mudam de cor. Só vale com a paleta do jogo.

**Movimento**

- **Animação de abertura** e **Animações ao entrar e sair da tela cheia**: ao abrir o launcher, o hexágono colorido do Prisma se abre em leque e o nome aparece embaixo; ao entrar na tela cheia uma das cores toma o hexágono, e ao sair as cores voltam. Desligadas, a tela troca na hora. Com os efeitos de animação do Windows desligados, elas não tocam.

### 03 Biblioteca

**Exibição**

- **Modo da biblioteca**: **Grade** ou **Detalhe**. O seletor **Grade**/**Detalhe** na barra de cima também troca o modo.

**Atualizar**

- **Jogos das lojas**: o botão **Atualizar biblioteca** procura jogos novos nas lojas conectadas.
- **Conquistas**: o botão **Atualizar conquistas** busca as conquistas de todos os jogos, em segundo plano.

**Capturas**

- **Pasta extra de capturas**: escolha ou limpe a pasta extra. Veja [Capturas](#capturas).

**Sessões de jogo**

- **Detectar quando você fica ausente (AFK)**, o limite (5, 10, 15 ou 30 minutos), o **Tempo ausente** (**Descontar** ou **Mostrar à parte**) e **Contar como ausente com o jogo fora da frente**. Veja [Detectar AFK](#detectar-afk).
- **Exportar sessões de todos os jogos**: o botão **Exportar CSV…** grava um arquivo com todas as sessões. Veja [Exportar CSV](#exportar-csv).

**Ignorados**

- A lista do que você marcou como **Não é jogo**, com a loja e o caminho de cada item. **Voltar a mostrar** tira o item da lista, e ele volta na próxima atualização da biblioteca (o jogo adicionado à mão volta na hora). Um jogo comprado e não instalado da Epic ou da GOG volta na próxima atualização das lojas; para não esperar, use **Atualizar agora** em **05 Integrações**, em **Lojas**.
- A importação da Steam não sabe se um item é ferramenta, servidor dedicado ou jogo: ela só lê os arquivos de instalação. Por isso ferramentas da Steam podem aparecer; ignore-as uma vez e elas não voltam.

### 04 Emuladores

- **Gerenciar emuladores**: abre a tela de emuladores, com os emuladores, as plataformas e as pastas de ROMs. Veja [Emuladores e ROMs](#emuladores-e-roms).

### 05 Integrações

**Prisma**

Mostra o estado da conexão com o Prisma e os recursos que ele informou. Se o Prisma não estiver instalado, aparece o botão **Conhecer o Prisma**. Veja [O Prisma no launcher](#o-prisma-no-launcher).

**Lojas**

Aqui você entra na Epic Games e na GOG para o Prisma listar os jogos que você comprou e ainda não instalou, e para trazer as conquistas dessas lojas.

- **Todos os jogos da conta** ou **Só os instalados**: cada loja (Steam, Epic e GOG) tem a sua escolha. O padrão é **Todos os jogos da conta**. Em **Só os instalados**, os jogos comprados e não instalados somem da biblioteca e o launcher deixa de buscá-los. Nada é apagado: tempo, sessões, notas e edições ficam guardados, e voltar para **Todos os jogos da conta** traz tudo de volta na hora e busca de novo os que faltarem. Um jogo que você tem em mais de uma loja continua na biblioteca enquanto alguma das lojas dele estiver instalada ou em **Todos os jogos da conta**.

- **Entrar** abre uma janela do Prisma com a página da loja. Você digita a senha lá: o Prisma nunca vê a senha e guarda só um código de acesso no cofre do Windows. Depois de entrar, a linha mostra **Conectada como** e o nome da conta. Fechar a janela sem entrar não muda nada.
- **Sair** desconecta a loja. Os jogos que já entraram continuam na biblioteca.
- A **Steam** não tem botão de entrar: ela usa a conta Steam ativa neste PC e a chave da Web API, em **Chaves de API**. O perfil de jogos da Steam precisa estar público.
- **Atualizar agora** busca os jogos comprados de novo. O Prisma também atualiza sozinho ao abrir, se passaram 6 horas desde a última vez. O botão fica desligado enquanto nenhuma loja estiver conectada.
- Se a sessão de uma loja vencer, a linha avisa e você entra de novo.
- Um jogo comprado que você instalar aparece como instalado na biblioteca na próxima atualização, sem repetir.

#### Metadados

- **Baixar metadados ao adicionar jogos**: ligado por padrão. Desligado, os jogos novos (de qualquer fonte) não entram na fila e vão direto para a [Análise manual](#análise-manual). Os botões abaixo e **Baixar metadados** de cada jogo continuam funcionando.
- **Baixar automaticamente de**: **Todos os jogos** (padrão) ou **Só os instalados**, cada um com quantos jogos cobre. Com **Só os instalados**, a fila busca só os jogos instalados; os outros recebem metadados quando você abre a página deles ou quando são instalados. Poupa disco e rede em bibliotecas grandes. Voltar para **Todos os jogos** busca os que tinham ficado de fora.

Dois botões para refazer a busca:

- **Buscar de novo os que faltaram** põe na fila os jogos **da biblioteca** (os que a grade mostra, respeitando "só os instalados" de cada loja e sem os ocultos) que ficaram **sem metadados** e roda a busca agora, começando por eles. Os jogos que já têm dados não mudam. O aviso diz quantos entraram na fila.
- **Apagar todos os metadados** pede confirmação, apaga os textos e as artes baixados dos provedores e busca tudo de novo. Ficam seus jogos, o tempo jogado, as sessões, as notas, as edições feitas em **Editar**, a arte que você escolheu e as preferências de fonte. A escolha do jogo certo feita em **ESCOLHER METADADOS** também fica: depois de apagar, a busca volta direto no jogo que você escolheu, sem perguntar de novo. A busca usa a internet e pode levar um tempo; acompanhe pelo contador na barra de baixo.

#### Fontes de metadados

Escolhe qual fonte vence quando mais de uma tem a informação. Há duas listas: **Texto** (descrição, notas, gêneros e datas) e **Arte** (capa, fundo, ícone e capturas). A fonte de cima vence.

- A caixa de cada fonte liga ou desliga: uma fonte desligada não é consultada e o que ela traria não é guardado. O que já estava guardado fica como reserva, atrás das fontes ligadas.
- As setas **Subir** e **Descer** mudam a posição, e o leitor de tela anuncia a nova. A mudança vale na hora.
- **Restaurar ordem padrão** volta ao padrão: texto IGDB, Steam, GOG; arte Steam (arquivos locais), SteamGridDB, IGDB, Xbox (local).
- A arte que você colocou e a fonte escolhida em cada jogo (**Fonte do texto**, **Fonte da arte**) valem por cima da ordem.
- Mudar a ordem não busca nada de novo: só muda qual informação já guardada aparece. Ligar uma fonte devolve à fila os jogos sem metadados.
- Desligar **Steam** no **Texto** também deixa de trazer as capturas da loja Steam.

**How Long to Beat**

Desligado por padrão. Ligado, o launcher faz duas coisas: mostra a duração estimada da campanha de cada jogo (buscada só quando você abre a página dele, e guardada por 30 dias) e envia ao seu perfil do How Long to Beat cada sessão de jogo que o launcher mede, somando ao tempo jogado do jogo.

- **Conta**: **Entrar** abre a página de login do site numa janela do launcher. Você digita usuário e senha e resolve o captcha lá; o launcher não vê a senha, só guarda a sessão no Gerenciador de Credenciais do Windows. **Sair** apaga a sessão; as sessões que esperavam na fila ficam guardadas para quando você entrar de novo. Com **Entre de novo**, o botão **Entrar** volta a aparecer.
- **Estado**: **Tudo certo**, quantas sessões esperam na fila, **Entre de novo** (a sessão do site venceu) ou aviso de que o site mudou. As sessões nunca se perdem: ficam na fila e saem quando der. Sessões com menos de 1 minuto não são enviadas. **Enviar agora** esvazia a fila na hora; **Tentar de novo** retoma o envio depois de uma mudança do site.
- **Limpar dados do HLTB**: apaga os tempos guardados e a fila. A conta continua ligada.
- Só entram jogos cujo nome bate com segurança com o do site; os duvidosos ficam de fora, para não lançar tempo no jogo errado.
- **Atenção**: o site não tem API oficial e os termos dele restringem acesso automático. O envio imita o que o próprio site faz e pode parar de funcionar quando o site mudar. Na primeira vez, confira no seu perfil se o tempo lançado ficou certo.

**Backloggd**

Desligado por padrão. Ao ligar, o launcher mostra um aviso de risco e só liga se você confirmar. Ligado, ele registra na sua conta do Backloggd **Jogando** quando você abre um jogo pelo launcher, e **Jogado** com o estado que você escolher no botão **Backloggd** da página do jogo. O tempo jogado não vai para o Backloggd.

- **Conta**: **Entrar** abre a página de entrar do site numa janela do launcher. Você digita a conta lá; o launcher não vê a senha, só guarda a sessão no Gerenciador de Credenciais do Windows. **Sair** apaga a sessão; os registros na fila ficam guardados.
- **Estado**: **Tudo certo**, quantos registros esperam na fila, **Entre de novo** (a sessão do site venceu), aviso de que faltam as chaves do IGDB ou de que o site mudou. **Tentar de novo** retoma o envio.
- O jogo é achado pelo IGDB (pela loja, senão pelo nome com correspondência segura) e conferido no site pelo nome. Por isso a integração precisa das chaves do IGDB em **Chaves de API**. Jogos sem correspondência segura ficam de fora, para não marcar o jogo errado.
- Antes de escrever, o launcher lê o que a sua conta já tem: um jogo que já está em **Jogando** não é tocado. Depois de escrever, ele confere. Se o registro não aparecer, ele é descartado e o estado avisa que o site mudou, para nunca desfazer o que você marcou.
- **Limpar dados do Backloggd**: apaga os jogos achados e a fila. A conta continua ligada.
- **Atenção**: o Backloggd não tem API e o robots.txt dele proíbe acesso automático às páginas de registro. O launcher imita o que o site faz com o seu login; o Backloggd pode encerrar a sua conta, e o envio pode parar de funcionar ou sair errado quando o site mudar. Na primeira vez, confira no seu perfil do Backloggd se o jogo aparece como **Playing** ou com o estado que você escolheu.

#### Chaves de API

As chaves são guardadas no Gerenciador de Credenciais do Windows, o cofre de senhas do próprio Windows. Depois de salvas, elas não aparecem de novo na tela: só dá para colar uma chave nova ou remover a atual.

- **Salvar** guarda a chave. **Remover** apaga a chave.
- **IGDB sem chaves**: sem as chaves do IGDB, o launcher só consulta o IGDB por um proxy, informado em **Avançado > Proxy do IGDB**. Com as chaves, ele usa as suas e não passa pelo proxy.
- **Como obter** mostra o passo a passo e o link para cada chave.
- **RetroAchievements: usuário** e **RetroAchievements: chave da Web API** são usados pelas conquistas dos jogos de emulador e dos recomps. **Testar** confirma o login e diz se a chave foi recusada ou se faltou conexão.
- Os links levam às páginas oficiais: a página de chaves da SteamGridDB, o console da Twitch para IGDB, e a página de chaves da Web API da Steam. O link do RetroAchievements leva à página de configurações do retroachievements.org.

### 06 Social

**Presença**

- **Mostrar o que estou jogando**: liga ou desliga para os amigos verem o jogo que você está jogando.

**Redes da conexão**

- O launcher fala com os amigos primeiro pela ligação **Direto** (rede local e internet) e pelas VPNs instaladas no PC (ZeroTier, Tailscale, Radmin VPN, Hamachi, WireGuard, NetBird, OpenVPN e SoftEther, que aparecem sozinhas na lista). O **Relé** fica por último: só entra quando não há outro caminho. A etiqueta à direita mostra a ordem: **1º**, **Último recurso** ou **Fora**.
- Desmarque uma rede para nunca falar com amigos por ela. Seus amigos ficam sabendo e também deixam de usá-la com você. Uma VPN desmarcada que foi desinstalada continua na lista ("Não está neste PC") para você poder liberar de novo.
- Com todas as redes desmarcadas, nada chega aos amigos nem vem deles; um aviso lembra disso.
- Na tela cheia, cada rede é uma opção de ligar e desligar em **Configurações › Social**.

**Avisos**

- **Avisos**: escolha quais avisos aparecem: **Mensagens**, **Pedidos de amizade**, **Convites para jogar**, **Convites de grupo** e **Amigos que entram ou começam a jogar**.
- **Não perturbe**: nenhum aviso aparece enquanto estiver ligado.

**Voz**

**Voz** e **Desligar** só aparecem com o social ligado (chamadas aceitam **até 8 pessoas**, exibindo caminho `Via · ms` e capa do jogo). Com ele desligado, a categoria avisa que o social está desligado e mostra só **Presença** e **Avisos**.

- **Microfone** e **Saída de som**: escolha os dispositivos. O padrão é o do Windows.
- **Modo do microfone**: **Voz contínua** ou **Aperte para falar**. No modo **Aperte para falar**, escolha a **Tecla de falar**: o atalho é global (**funciona mesmo com o jogo em foco, sem bloquear a tecla no jogo**) e pausa automaticamente ao digitar dentro do launcher.
- **Cancelamento de eco (AEC)** e **Supressão de ruído**: ligados por padrão para evitar eco das caixas de som e reduzir ruído contínuo de ventoinha, teclado e ambiente. Sem AEC ativo ou disponível, um aviso recomenda o uso de fone de ouvido.
- **Volume de cada amigo**: ajuste de **0% a 200%** (de 5 em 5%) para cada amigo.
- **Mostrar quem fala por cima dos jogos**: com ela ligada, escolha o **Canto da tela** (**Superior esquerdo**, **Superior direito**, **Inferior esquerdo** ou **Inferior direito**) em que o aviso aparece.

**Desligar**

- **Desligar o social**: o botão **Desligar** deixa você offline para os amigos. A lista e as conversas continuam guardadas.

### 07 Avançado

#### Scripts globais

Os scripts globais rodam em todo jogo, antes do script do próprio jogo, quando o jogo permite. Eles seguem as mesmas três etapas da aba **Scripts** do jogo. Veja [Editar jogo](#editar-jogo).

**Relay do Social**

- **Relay**: **Padrão (n0, público para teste)**, **Próprio** ou **Só ZeroTier / LAN (sem servidores n0)**.
  - Com **Próprio**, cole **um ou vários endereços `https://`** em **Endereço do relay** (um por linha ou separados por vírgula ou ponto e vírgula; se o primeiro falhar, tenta o próximo) e clique em **Salvar** (ou aperte **Ctrl+Enter**).
  - Com **Só ZeroTier / LAN (sem servidores n0)**, encontra amigos na LAN ou VPN via mDNS e IPs salvos (**Endereços diretos (IP)**), sem falar com os servidores da n0; quando há endereços locais/VPN detectados, aparece abaixo **Seus endereços locais** para compartilhar com um amigo caso a descoberta automática não alcance a VPN.
- Aviso fixo, sempre visível: o relay padrão da n0 é público para testes e costuma ser lento; para uso contínuo, você e seu grupo devem procurar um relay próprio ou uma VPN e configurar todo mundo no mesmo local (todos os amigos precisam usar o mesmo relay ou estar na mesma rede).

**Proxy do IGDB**

- **Endereço do proxy**: um proxy deixa usar o IGDB sem chaves próprias. Cole o endereço (precisa começar com `https://`) e clique em **Salvar** (ou aperte Enter). Vazio desliga o proxy. Só vale quando você não salvou chaves próprias do IGDB.

## Onde ficam os dados

Os dados ficam em três lugares. Para apagar tudo, feche o launcher antes e apague as pastas abaixo, depois remova as entradas do launcher no Gerenciador de Credenciais do Windows.

- **Biblioteca**: `%APPDATA%\Prisma Launcher\library.db`. Ela guarda os jogos, o tempo jogado, as listas e as coleções. Ao lado fica `library.db.copia`, a cópia de segurança que o launcher grava ao abrir, de hora em hora e ao fechar.
- **Imagens e dados de mídia**: `%LOCALAPPDATA%\Prisma Launcher\media`. Ali ficam as capas, os fundos, os ícones, os logos e os banners baixados.
- **Logs**: `%LOCALAPPDATA%\Prisma Launcher\logs`. São os registros do launcher. Se algo der errado e você precisar de ajuda, eles mostram o que aconteceu.
- **Downloads do Prisma**: `%LOCALAPPDATA%\Prisma Launcher\downloads`. Ali fica o instalador do Prisma baixado pela tela de boas-vindas.
- **Chaves de API**: no Gerenciador de Credenciais do Windows, uma entrada por chave, todas com **Prisma Launcher** no nome.

No modo portátil, tudo isso fica na pasta `data` ao lado do launcher, menos as chaves de API. Se você escolheu outra pasta para as mídias, as imagens ficam lá. Veja [Portátil ou instalado](#portátil-ou-instalado).

Não apague o `library.db` com o launcher aberto. Se precisar copiar a pasta de dados, feche o launcher antes.

## Problemas comuns

### O jogo não abre

- Confira se o jogo está instalado. Um jogo marcado como **NÃO INSTALADO** não abre. Para corrigir, veja a aba **Instalação** em [Editar jogo](#editar-jogo).
- Se o jogo tiver um script **Antes de iniciar**, ele pode estar impedindo a abertura. Teste o script na aba **Scripts** e confira o código de saída. Se o script passar de 60 segundos, o jogo não abre.
- Se o launcher mostrar **Não foi possível abrir o jogo**, confira o **Comando de abertura** na aba **Ações** de [Editar jogo](#editar-jogo).
- Se aparecer **{nome do jogo} demorou para abrir**, o launcher desistiu de esperar o jogo aparecer. Tente de novo. Se o jogo abre por outro caminho, confira também o **Comando de abertura**.

### O jogo de ROM não abre

- Se o launcher mostrar **Nenhum emulador configurado para {plataforma}**, não há emulador com perfil para essa plataforma. Cadastre um emulador com um perfil para ela em **Gerenciar emuladores**, ou escolha o **Emulador padrão** da plataforma na aba **Plataformas**.
- Confira se o executável do emulador ainda existe. Se ele foi movido ou apagado, use **TROCAR EXECUTÁVEL** na aba **Emuladores**.

### O jogo não aparece na biblioteca

- Clique em **Atualizar biblioteca** em Configurações > Biblioteca.
- Confira se a loja está instalada e se o jogo aparece nela. Jogos avulsos entram pela opção **Adicionar jogo**.
- Se o launcher não consegue ler a lista do que você removeu ou ignorou (por exemplo, depois de voltar para uma versão antiga), nenhum jogo novo entra sozinho, para o que você tirou não voltar. Os jogos que já estão continuam sendo atualizados, e **Adicionar jogo** › **Programa** continua funcionando. Instale a versão mais nova do launcher.

### Jogo sem capa, sem texto ou com dados errados

- Se a página mostra **sem metadados** ou **precisa confirmar**, clique em **ESCOLHER METADADOS** e escolha o jogo certo. Para vários jogos de uma vez, use **Revisar N jogos** no painel da fila (veja [Análise manual](#análise-manual)).

- Se nada aparece, confira a conexão e as chaves de API em Configurações > Integrações. Depois, em **Editar**, use **BAIXAR METADADOS**.
- Para voltar ao que veio da loja, use **VOLTAR AO ORIGINAL**.

### Um aviso de arquivo da biblioteca estragado

Ao abrir, o launcher confere a biblioteca. Se ela estiver estragada, ele tenta não perder nada, nesta ordem:

- **Arquivo temporário estragado**: o launcher tira do caminho só o arquivo temporário (`library.db-wal`) e a biblioteca abre inteira. O que mudou na última vez que o launcher fechou sem salvar pode faltar.
- **Biblioteca estragada**: o launcher volta à cópia de segurança `library.db.copia`, que ele grava sozinho ao abrir, de hora em hora e ao fechar. O que mudou desde então pode faltar.
- **Biblioteca sumida**: se o `library.db` não estiver na pasta, o launcher também volta à cópia de segurança.
- **Sem cópia boa**: o launcher cria uma biblioteca nova. Rode **Atualizar biblioteca** para trazer os jogos das lojas de novo. Jogos avulsos, listas e coleções podem precisar ser adicionados de novo.

Em todos os casos, o aviso mostra onde o arquivo estragado ficou, com um nome como `library.db.corrompido-` seguido de números, na mesma pasta de dados, se você quiser conferi-lo.

Para evitar isso, feche o launcher antes de copiar a pasta de dados. Ao restaurar uma cópia da pasta, apague antes os arquivos `library.db-wal` e `library.db-shm` que estiverem lá: eles são da biblioteca de antes e estragam a restaurada. Se o arquivo só estiver travado por outro programa, como um antivírus ou um backup, o launcher não o troca: ele mostra um erro, e basta abrir de novo depois.

### A mensagem diz que o banco foi criado por uma versão mais nova

Atualize o launcher. O banco não foi alterado.

### O Prisma aparece como desconectado

- Abra o Prisma e confira se ele está rodando.
- Feche e abra o launcher de novo.

### O download do Prisma falhou

- Se a mensagem fala em assinatura ou hash, o arquivo baixado não passou na conferência de segurança e foi descartado. Nada foi aberto. Tente de novo mais tarde ou baixe direto da página oficial de versões do Prisma.

### O Windows avisa que o editor é desconhecido

Isso acontece porque o instalador ainda não tem assinatura de editor. Veja [Instalar e atualizar](#instalar-e-atualizar).

### A atualização não aparece

- Confira se **Procurar atualizações automaticamente** está ligado em Configurações > Geral.
- A busca é feita no máximo uma vez por dia. Se não houver internet, nada aparece na tela e a busca automática tenta de novo no dia seguinte. Use **Procurar agora** para tentar na hora.

### As conquistas demoram ou faltam jogos

- A busca roda em segundo plano e pode levar alguns minutos. Acompanhe o rodapé.
- Se o rodapé mostrar **Conquistas com falha**, a busca terminou com erros em alguns jogos. Os outros jogos foram atualizados. Os detalhes estão nos logs.
- Se uma loja falhar ao importar, o rodapé mostra o nome dela com um sinal de aviso. Clique nele para tentar de novo.
- Sem nenhum jogo com conquistas, a aba **Conquistas** tem o botão **Abrir Configurações**, que leva até a busca.

### As capturas não aparecem

- Confira se a captura foi gravada durante uma sessão do jogo. Capturas de fora das sessões não aparecem na página dele.
- Se a captura está numa pasta extra, confira se ela está escolhida em Configurações > Biblioteca.
- Capturas movidas ou apagadas pelo Windows somem da lista.

### O controle não responde na tela cheia

- Confira se a janela do launcher está em foco. O controle só responde com a janela ativa.
- Para sair da tela cheia com o teclado, segure Esc por 1 segundo.
