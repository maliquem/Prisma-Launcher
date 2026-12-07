<h1><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/logo.svg"><img src="docs/readme/logo-on-light.svg" alt="Prisma Launcher" height="64"></picture></h1>

[English](README.md) · **Português (Brasil)**

Um launcher de jogos para Windows que junta numa biblioteca só os jogos da Steam, da Epic Games, da GOG, do app Xbox, os recomps, os emuladores e os jogos adicionados à mão — feito tanto para a janela (mouse e teclado) quanto para a TV em tela cheia (controle). Ele conversa diretamente com o **[Prisma](https://github.com/maliquem/Prisma)**, **que é essencial para o Launcher ter todas as funções** (medidor de FPS, HDR, shaders, equalizador, replay/gravação, backup de saves no Google Drive e arquivos P2P).

**[Baixar a última versão](https://github.com/maliquem/Prisma-Launcher/releases/latest)** · **[Guia: cada tela explicada](docs/guide/GUIA.md)** · **[Conhecer o Prisma (essencial)](https://github.com/maliquem/Prisma)**

[![Buy Me a Coffee at ko-fi.com](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/maliquem)

![Biblioteca em grade, com a faixa dos jogos recentes no alto](docs/readme/grade-pt.png)

## Por que o Prisma é essencial

O Prisma Launcher funciona sozinho para organizar a biblioteca, os emuladores/ROMs, metadados, conquistas, sessões, capturas, conversa/voz P2P em Amigos, tela cheia na TV e o overlay básico com navegador sem anúncios.

Porém, instalar o **[Prisma](https://github.com/maliquem/Prisma)** (um utilitário separado de 13 MB para Windows) **é essencial para usar todas as funções do Launcher**. Sem o Prisma instalado e conectado, tudo o que está marcado como **`Depende do Prisma`** abaixo fica indisponível (a barra **PRISMA** não aparece na página do jogo, o **Backup de saves** pede para instalar o Prisma e os controles de desempenho/gravação no overlay e **Arquivos P2P** ficam desativados).

## Recursos

- **Todas as lojas e recomps numa biblioteca:** Steam, Epic Games, GOG, app Xbox, recomps (`recomp.json`, RecompLauncher, Quiver Launcher) e jogos adicionados à mão por `.exe` ou varredura de pasta — inclusive jogos comprados e ainda não instalados (login Epic/GOG e chave Web API da Steam). Junta o mesmo jogo de lojas diferentes numa entrada só somando tempo e sessões. Modos Grade e Detalhe, faixa de destaques recentes, seleção múltipla, menu de contexto, busca (`/` e `Ctrl+F`), busca na página (`Ctrl+Shift+F`), listas dinâmicas salvas, coleções fixas, tags, ocultos/ignorados, atalhos na área de trabalho, programas auxiliares (`.exe`) e scripts PowerShell globais e por jogo (`Antes de abrir`, `Depois de abrir`, `Ao fechar`).
- **Emuladores e ROMs:** perfis prontos para RetroArch, DuckStation, PCSX2, Dolphin e outros, detecção automática de emuladores instalados e cadastro de qualquer `.exe`. Emulador padrão por plataforma, varredura automática de pastas de ROMs (`Ao abrir`, `Uma vez por dia`, `Só manual`), detecção de vários discos com playlists `.m3u` e seletor de disco ao iniciar.
- **Capas, textos e Análise manual:** baixa capas, fundos, logos, capturas, gêneros, datas e descrições do IGDB (com chave própria Twitch/IGDB ou proxy HTTPS opcional), SteamGridDB, Steam, GOG e Xbox na ordem de prioridade que você escolher, aceitando arte personalizada. Quando a busca tem dúvida, não chuta: envia para a fila de **Análise manual**.
- **Página do jogo e integrações de PC:** paleta adaptada das cores da capa, logo recortado, estatísticas, gráfico de 30 dias, barras e envio automático de tempo para o **How Long to Beat**, registro de estado no **Backloggd** (`Playing`, `Played`, `Completed`, etc.), correções/problemas conhecidos do **PCGamingWiki** + badges técnicos (`DirectX`/`Vulkan`/`OpenGL`, HDR, Ultrawide, FPS livre, Controle) + atalhos para as pastas de Config/Saves, além de ícones de links e busca rápida no GameFAQs.
- **Conquistas:** Steam, Epic, GOG e **RetroAchievements** (casamento por hash de ROM/disco ou título para emuladores e recomps, detecção do modo Hardcore/Softcore no emulador e marcação de conquistas softcore). Aba **Conquistas** com últimas desbloqueadas, mais raras, filtro de 100%/em progresso e atualização em segundo plano.
- **Sessões de jogo e estatísticas:** registro automático de sessões, detecção de tempo ausente (AFK — descontar do tempo ou mostrar separado), inclusão/edição/exclusão manual com nota, linha do tempo por sessão marcada com conquistas e capturas, sequências (streak), recordes, meta semanal, mapa de calor por dia/hora, **Retrospectiva do ano** e exportação em CSV.
- **Capturas** *(Aprimorado pelo [Prisma](https://github.com/maliquem/Prisma))*: reúne fotos e vídeos da Steam, da Barra de Jogo do Windows, do **Prisma**, de uma pasta extra escolhida e das imagens oficiais, ligando tudo às sessões sem copiar arquivos. *Com o Prisma, as capturas feitas por ele também podem ser organizadas numa pasta por jogo (`Fotos` / `Vídeos`).*
- **Amigos (Social P2P):** conversa criptografada ponto a ponto e grupos (até 8 pessoas), sem conta e sem servidor guardando mensagens. Convites para jogar, presença em tempo real, exibição da rota (`Direta`, `LAN`, VPN ou `Relay`), detecção automática de VPNs (ZeroTier, Tailscale, Radmin VPN, Hamachi, WireGuard, NetBird, OpenVPN, SoftEther), suporte a relay customizado ou modo **ZeroTier / só LAN (sem servidores n0)** e **Chamadas de voz** (até 8 pessoas, volume de 0% a 200% por amigo, microfone aberto ou apertar para falar global sem bloquear a tecla no jogo, cancelamento de eco + supressão de ruído e HUD sobre o jogo).
- **Tela cheia com controle (Modo TV):** interface pensada para o sofá com reconhecimento automático de controles Xbox, PlayStation e Nintendo e ícones correspondentes, sons sintetizados na interface, gaveta de ações do jogo, teclado virtual na tela, **navegador embutido operado pelo controle** e opção de abrir sozinho ao conectar um controle.
- **Overlay sobre o jogo** *(Base independente · Controles de desempenho/mídia **Dependem do Prisma**)*: painel deslizante com desfoque (`Shift+Tab` ou segurar Guia/PS por 1 s) sobre jogos em janela ou sem borda, com sessão e AFK, conquistas, capturas, Amigos (chat e voz) e navegador com bloqueador de anúncios **uBlock Origin Lite**. Também lida com o overlay da Steam e a Barra de Jogo do Windows. **Gravação, replay instantâneo, medidor/limite de FPS, som/equalizador, HDR/shaders e Fullscreenizer no overlay dependem do [Prisma](https://github.com/maliquem/Prisma).**
- **Ponte com o Prisma — Medidor, HDR, Shaders, Som e Transmissão** (**`Depende do Prisma`**): controles em tempo real sincronizados entre a página do jogo, o menu de contexto, a tela cheia e o overlay:
  - **Medidor e limite de FPS:** modo compacto ou completo e trava automática/manual de quadros.
  - **HDR e Shaders:** Auto HDR (8/10 bits), NVIDIA RTX HDR, injeção de **HDR do Prisma** ao abrir o jogo, presets de shaders por jogo e troca ao vivo (com aviso em jogos com anti-cheat).
  - **Som e Equalizador:** volume por jogo, volume fixo, **equalizador por jogo** e seleção de dispositivos de entrada/saída.
  - **Perfil do controle:** alternar ou criar perfis do Prisma por jogo.
  - **Replay e Gravação:** buffer de replay instantâneo em segundo plano e gravação manual de vídeo.
  - **Compartilhar tela:** gerar código/link de convite da tela inteira ou só do jogo.
  - **Fullscreenizer e Otimizar:** tela cheia sem borda para jogos em janela / DirectX 9 (liberando o overlay), encerramento de programas pesados e plano de energia automático.
- **Backup de saves no Google Drive** (**`Depende do Prisma`**): envia pastas de saves em `.zip` por slots para o seu Google Drive ao fim da sessão, backup/restauração manual com slots automáticos *Antes de restaurar* e **Desfazer**, slots fixados que não expiram, convivência com **Steam Cloud** (*Junto com o backup* ou *Só o launcher*), resolução de conflito entre PCs antes de abrir e **17 emuladores suportados** (DuckStation, PCSX2, PPSSPP, Dolphin Memory Card + saves Wii, Cemu, Ryujinx, Eden, Azahar, Snes9x, Mesen, Flycast, Xenia, RetroArch, melonDS, mGBA, bsnes e simple64 — incluindo save states com aviso de versão diferente).
- **Transferência de arquivos P2P** (**`Depende do Prisma`**): envio e download direto de arquivos e pastas entre PCs pareados no Prisma (funciona mesmo com o Social do launcher desligado), integrado à janela Amigos, à barra do Prisma (**Compartilhar**), ao modo TV e ao overlay.
- **Bandeja, Temas e Distribuição:** menu rápido na bandeja (10 últimos jogos jogados, até 20 favoritos, atalhos das lojas, status Social), temas Claro/Escuro/Sistema com a paleta Prisma de 6 cores (mudando o ícone na barra/bandeja por cor) e cores próprias, instalador por usuário (sem administrador) ou modo portátil, atualizações automáticas assinadas, chaves salvas no Cofre do Windows, envio de bug higienizado e interface em Português (Brasil) e Inglês.

## Telas

![Página do jogo, com o logo, os números e a barra do Prisma](docs/readme/jogo-pt.png)

![Conquistas de um jogo](docs/readme/conquistas-pt.png)

![Aba Saves, com os slots de backup de cada jogo](docs/readme/saves-pt.png)

![Tela cheia, para jogar com controle na TV](docs/readme/tv-pt.png)

![Janela de Amigos, com a lista e uma conversa](docs/readme/amigos-pt.png)

As telas acima usam jogos e amigos de exemplo.

## Primeiros passos

Baixe o instalador na [página de versões](https://github.com/maliquem/Prisma-Launcher/releases/latest). O instalador ainda não tem assinatura de editor do Windows, por isso o SmartScreen pode avisar na primeira execução.

Instale também o **[Prisma](https://github.com/maliquem/Prisma)** junto com o launcher para liberar todos os recursos (Backup de saves, Arquivos P2P, HDR/shaders, equalizador, medidor de FPS, gravação/replay, compartilhamento de tela e Fullscreenizer).

Na primeira vez, a tela de boas-vindas passa em 14 passos pelo idioma, pela instalação, pelas lojas, pelos emuladores, pelo Prisma, pelo overlay, pelo social e pela tela cheia. Cada escolha é a mesma das Configurações, e nada pesado roda antes de você clicar em **Ir para a biblioteca**.

O [guia](docs/guide/GUIA.md) explica cada tela: o que ela faz e o que ela não faz.

## Relatar um bug

O botão do inseto, na barra de baixo, abre um formulário. O launcher escreve a issue com a versão, os dados do PC e o fim do registro, sem nome de usuário, nome do PC nem caminhos de arquivo, e abre a página do GitHub para você conferir e enviar.

## Créditos

Dados do [PCGamingWiki](https://www.pcgamingwiki.com) (licença CC BY-NC-SA 3.0), do [IGDB](https://www.igdb.com), do [SteamGridDB](https://www.steamgriddb.com), do [How Long to Beat](https://howlongtobeat.com), do [Backloggd](https://www.backloggd.com) e do [RetroAchievements](https://retroachievements.org).

## Licença

[PolyForm Noncommercial 1.0.0](LICENSE). Você pode usar, alterar e compartilhar o Prisma Launcher para qualquer fim não comercial. Vender ou usar comercialmente precisa de permissão à parte da autora.
