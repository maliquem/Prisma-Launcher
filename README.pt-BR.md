<h1><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/logo.svg"><img src="docs/readme/logo-on-light.svg" alt="Prisma Launcher" height="64"></picture></h1>

[English](README.md) · **Português (Brasil)**

Um launcher de jogos para Windows que junta Steam, Epic Games, GOG, app Xbox, recomps, emuladores e jogos adicionados à mão numa biblioteca só — feito para a janela (mouse e teclado) e para a TV em tela cheia (controle). Ele integra diretamente com o **[Prisma](https://github.com/maliquem/Prisma)**, **que é essencial para o Launcher ter todas as funções**.

**[Baixar a última versão](https://github.com/maliquem/Prisma-Launcher/releases/latest)** · **[Guia: cada tela explicada](docs/guide/GUIA.md)** · **[Conhecer o Prisma (essencial)](https://github.com/maliquem/Prisma)**

[![Buy Me a Coffee at ko-fi.com](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/maliquem)

![Biblioteca em grade, com a faixa dos jogos recentes no alto](docs/readme/grade-pt.png)

## Por que o Prisma é essencial

O Prisma Launcher funciona sozinho para organizar a biblioteca, os emuladores/ROMs, metadados, conquistas, sessões, capturas, conversa e voz P2P em Amigos, tela cheia na TV e o overlay básico com navegador sem anúncios.

Porém, o **[Prisma](https://github.com/maliquem/Prisma)** (um utilitário separado para Windows) **é essencial para usar o conjunto completo de funções**. Sem o Prisma instalado e conectado, tudo o que está marcado como **`Depende do Prisma`** abaixo fica indisponível (a barra **PRISMA** e a aba do Prisma no overlay somem, a aba Principal do overlay mostra aviso no lugar dos controles de jogo, a aba **Saves** pede para baixar o Prisma e os **Arquivos P2P** / convites do Prisma ficam desativados). O próprio Launcher baixa o Prisma na tela de boas-vindas ou na aba Saves, conferindo assinatura ECDSA P-256 e SHA-256 antes de executar.

## Recursos

- **Todas as lojas e recomps numa biblioteca:** Steam, Epic Games, GOG, app Xbox, recomps (`recomp.json`, RecompLauncher, Quiver Launcher) e jogos `.exe` adicionados à mão ou por varredura de pasta — inclusive jogos comprados ainda não instalados (login Epic/GOG e chave Web API da Steam). Junta o mesmo jogo de várias lojas somando tempo e sessões. Modos Grade e Detalhe, faixa de destaques recentes, seleção múltipla, menu de contexto, busca (`/` e `Ctrl+F`), busca na página (`Ctrl+Shift+F`), listas dinâmicas, coleções fixas, tags, ocultos/ignorados, atalhos na área de trabalho, programas auxiliares (`.exe`) e scripts PowerShell globais e por jogo (`Antes de abrir`, `Depois de abrir`, `Ao fechar`).
- **Emuladores e ROMs:** perfis prontos para RetroArch, DuckStation, PCSX2, Dolphin e outros, detecção automática de emuladores instalados e cadastro de qualquer `.exe`. Emulador padrão por plataforma, varredura automática de pastas de ROMs (`Ao abrir`, `Uma vez por dia`, `Só manual`), detecção de vários discos com `.m3u` e seletor de disco ao iniciar.
- **Capas, textos e Análise manual:** busca arte e dados no IGDB (chaves próprias Twitch/IGDB ou proxy HTTPS opcional), SteamGridDB, Steam, GOG e Xbox na ordem de prioridade que você escolher, aceitando arte própria. Quando há dúvida, envia para a fila de **Análise manual** em vez de chutar.
- **Página do jogo e integrações web:** paleta adaptada das cores da capa, logo recortado, estatísticas, gráfico de 30 dias, barras e envio de tempo ao **How Long to Beat**, registro de estado no **Backloggd** (`Jogando`, `Jogado`, `Zerado`, etc.), melhorias/problemas do **PCGamingWiki** + badges técnicos (`DirectX`/`Vulkan`/`OpenGL`, HDR, Ultrawide, FPS livre, Controle) + atalhos para pastas de Config/Saves, além de ícones de links e busca no GameFAQs.
- **Conquistas:** Steam, Epic, GOG e **RetroAchievements** (hash de ROM/disco ou título para emuladores e recomps, estado Hardcore/Softcore ao vivo e marcação softcore). A aba **Conquistas** traz totais da coleção, filtros `Todos / 100% / Em progresso / Nenhuma`, destaque da conquista mais rara do jogo, filtros por item (`Todas`, `Desbloqueadas`, `Bloqueadas`, `Raras`) e atualização em segundo plano.
- **Sessões de jogo e estatísticas:** registro automático, detecção de tempo ausente (AFK — descontar ou exibir separado), inclusão/edição/exclusão manual com nota, linha do tempo por sessão com conquistas e capturas, sequências, recordes, meta semanal, mapa de calor por dia/hora, **Retrospectiva do ano** e exportação em CSV.
- **Capturas** *(Aprimorado pelo [Prisma](https://github.com/maliquem/Prisma))*: reúne fotos e vídeos da Steam, Barra de Jogo do Windows, **Prisma**, pasta extra e imagens oficiais ligadas às sessões sem copiar arquivos. *Com o Prisma conectado, os arquivos `Prisma_*` são organizados automaticamente numa pasta por jogo no idioma ativo (`Fotos` / `Vídeos` ou `Screenshots` / `Videos`).*
- **Amigos (Social P2P):** conversa criptografada ponto a ponto e grupos (até 8 pessoas), sem conta nem servidor de mensagens. Presença em tempo real, exibição da rota (`Direta`, `LAN`, VPN ou `Relay`), detecção automática de VPNs (ZeroTier, Tailscale, Radmin VPN, Hamachi, WireGuard, NetBird, OpenVPN, SoftEther), relay customizado ou modo **ZeroTier / só LAN (sem servidores n0)** e **Chamadas de voz** (até 8 pessoas, volume 0–200% por amigo, microfone aberto ou apertar para falar global sem bloquear a tecla no jogo, cancelamento de eco + supressão de ruído e HUD sobre o jogo). **Convites para jogar/compartilhar tela no chat `Dependem do Prisma`**.
- **Tela cheia com controle (Modo TV):** interface de sofá (também operável com mouse e teclado, ou aberta direto com `--fullscreen`) com reconhecimento de controles Xbox, PlayStation e Nintendo — incluindo suporte nativo a DualShock 4 / DualSense via HID Bluetooth — ícones correspondentes, sons sintetizados, gaveta do jogo, teclado na tela, telas completas para **Conquistas, Sessões, Saves, Capturas, Amigos e Arquivos P2P**, **navegador embutido para controle** e opção de abrir ao conectar um controle.
- **Overlay sobre o jogo** *(Base independente · Controles de jogo **`Dependem do Prisma`**)*: painel deslizante com desfoque (`Shift+Tab` ou segurar Guia/PS por 1 s) sobre jogos em janela/sem borda com sessão e AFK, conquistas, capturas, Amigos e navegador com bloqueador de anúncios **uBlock Origin Lite**. Também gerencia conflitos do overlay da Steam e Barra de Jogo do Windows. **Gravação, replay instantâneo, medidor/limite de FPS, som/equalizador, HDR/shaders, Fullscreenizer, Otimizar/plano de energia, perfis/mapeamento/ViGEm/teclado de controle, convites de transmissão e Arquivos P2P no overlay `Dependem do Prisma`.**
- **Ponte com o Prisma — Medidor, HDR, Shaders, Som e Controles** (**`Depende do Prisma`**): controles ao vivo sincronizados entre página do jogo, menu de contexto, modo TV e overlay, mais HUD de bateria, conexão USB/BT e taxa em Hz nos cabeçalhos:
  - **Medidor e limite de FPS:** modo compacto ou completo e trava automática/manual de FPS.
  - **HDR e Shaders:** Auto HDR (8/10 bits), NVIDIA RTX HDR, injeção de **HDR do Prisma** ao abrir o jogo, presets de shaders por jogo e troca ao vivo (com aviso de anti-cheat).
  - **Som e Equalizador:** volume por jogo, volume fixo, **equalizador por jogo** e escolha de entrada/saída.
  - **Controles:** perfis por jogo (`Base` padrão na TV), mapeamento teclado/mouse, ponte Xbox (ViGEm) e teclado virtual do Prisma.
  - **Replay, Gravação e Transmissão:** replay instantâneo em segundo plano, gravação de vídeo e convites para compartilhar tela inteira ou janela do jogo.
  - **Fullscreenizer e Otimizar:** tela cheia sem borda para jogos em janela / DirectX 9 (permitindo que o overlay anexe), fechamento de apps pesados e plano de energia automático.
- **Backup de saves no Google Drive** (**`Depende do Prisma`**): aba **Saves** dedicada no desktop e na TV (abrindo o Prisma em segundo plano automaticamente quando precisa) com backups `.zip` por slots ao fim da sessão, backup/restauração manual com slots automáticos *Antes de restaurar* + **Desfazer**, slots fixados que não expiram, convivência com **Steam Cloud**, resolução de conflito entre PCs antes de abrir e **17 emuladores suportados** como RetroArch, DuckStation, PCSX2, PPSSPP, Dolphin (GameCube + saves Wii), Cemu, Ryujinx e outros (além de save states com aviso de versão diferente — veja [o guia de Saves](docs/guide/GUIA.md#backup-de-saves-depende-do-prisma)).
- **Transferência de arquivos P2P** (**`Depende do Prisma`**): envio e download direto de arquivos e pastas entre PCs pareados no Prisma (funciona mesmo com o Social desligado), na janela Amigos, na barra do Prisma (**Compartilhar**), no modo TV e no overlay.
- **Bandeja, Temas e Distribuição:** menu rápido na bandeja (10 últimos jogos, até 20 favoritos, atalhos das lojas, status Social), temas Claro/Escuro/Sistema com a paleta Prisma de 6 cores (mudando o ícone na barra/bandeja), temas de 3 cores, tom neutro, ajuste automático de contraste e barras coloridas, `--minimized` / esconder na bandeja ao jogar, links `prisma-launcher://`, instalador por usuário ou portátil, updates assinados, chaves no Cofre do Windows, cópia automática `library.db.copia`, envio de bug higienizado e interface em Português (Brasil) e Inglês.

## Telas

![Página do jogo, com o logo, os números e a barra do Prisma](docs/readme/jogo-pt.png)

![Conquistas de um jogo](docs/readme/conquistas-pt.png)

![Aba Saves, com os slots de backup de cada jogo](docs/readme/saves-pt.png)

![Tela cheia, para jogar com controle na TV](docs/readme/tv-pt.png)

![Janela de Amigos, com a lista e uma conversa](docs/readme/amigos-pt.png)

As telas acima usam jogos e amigos de exemplo.

## Primeiros passos

Baixe o instalador na [página de versões](https://github.com/maliquem/Prisma-Launcher/releases/latest). O instalador ainda não tem assinatura de editor do Windows, por isso o SmartScreen pode avisar na primeira execução.

Na primeira vez, a tela de boas-vindas passa em 14 passos — incluindo o download verificado e a conexão com o **[Prisma](https://github.com/maliquem/Prisma)** (com checagem de assinatura e SHA-256) para deixar todos os recursos **`Depende do Prisma`** prontos para uso. Nada pesado roda antes de você clicar em **Ir para a biblioteca**.

O [guia](docs/guide/GUIA.md) explica cada tela: o que ela faz e o que ela não faz.

## Relatar um bug

O botão do inseto, na barra de baixo, abre um formulário. O launcher escreve a issue com a versão, os dados do PC e o fim do registro — sem nome de usuário, nome do PC nem caminhos de arquivo — e abre a página do GitHub para você conferir e enviar.

## Créditos

Dados do [PCGamingWiki](https://www.pcgamingwiki.com) (licença CC BY-NC-SA 3.0), do [IGDB](https://www.igdb.com), do [SteamGridDB](https://www.steamgriddb.com), do [How Long to Beat](https://howlongtobeat.com), do [Backloggd](https://www.backloggd.com) e do [RetroAchievements](https://retroachievements.org).

## Licença

[PolyForm Noncommercial 1.0.0](LICENSE). Você pode usar, alterar e compartilhar o Prisma Launcher para qualquer fim não comercial. Vender ou usar comercialmente precisa de permissão à parte da autora.
