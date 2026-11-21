# Plano 19 · Melhorias: plano de implementação

Ramo base: `plano-4-interface` (5622239). Banco na V16; migração nova vira V17+. Build e teste Rust só pela fila,
`--jobs 2` e `--package`:
`pwsh -NoProfile -File ~/.claude/scripts/fila-build.ps1 -Nome <sessão> cargo test --jobs 2 --package launcher-core`.
Saída longa em arquivo. Um commit por tarefa, em português, sem autoria. Sem push, release ou tag. Não commitar
`package-lock.json` nem `.impeccable/`. Testes sem rede real, sem registro e sem pastas do usuário.

Telas novas ou mexidas (itens 2, 3 e 5) seguem `docs/design/GUIA_DESIGN.md` e passam pelo checklist da §3. Quem muda
o que o jogador vê atualiza no mesmo commit `docs/guide/GUIA.md`, `docs/guide/GUIDE.md`, `src/data/guide.ts` e os
dois JSON de idioma (`src/data/i18n/pt-BR.json`, `en.json`).

## Item 1 · Logotipo vazio no topo da página do jogo
- Sintoma: em janela, o `h1.hero-title` (128 px) fica vazio; nem o logo nem o nome aparecem (ex.: Tomba! Special
  Edition, que tem logo baixado). Então `showLogo` é verdadeiro e a imagem entra mas não se vê.
- Toca: `src/desktop/game/Hero.tsx:43-49,116-118`, `src/ui/useTrimmedLogo.ts` (recorte por alfa, cache de blob
  URL por sessão), `src/desktop/game/game.css:234-257`; também usa o hook `src/desktop/grid/ContinueStrip.tsx:43`.
- Achar a causa com o arquivo real do Tomba (local, `art` da biblioteca dela, só leitura) antes de mexer; corrigir na
  peça comum. Teste do caminho "imagem carregou e precisa aparecer" (hoje `GamePage.test.tsx:562` só cobre erro).

## Item 2 · HDR e shaders do Prisma junto das opções do Prisma
- Hoje: cartões `HdrCard`/`ShadersCard` em `src/desktop/game/PcgwSection.tsx:26,59`; opções do Prisma por jogo em
  `src/desktop/game/PrismaBar.tsx` (já tem "HDR ao abrir" `hdr.on_launch` e "Auto HDR" `hdr.auto`), na TV em
  `src/tv/screens/GameOptions.tsx` (~209-224) e no overlay `src/overlay/PrismaPanel.tsx`.
- prisma-link na v1.11.2 (conferido também no master do Prisma): aceita `set_option` `auto_hdr`, `hdr_on_launch`,
  `launch_game` (`launch.hdr`, só quando a escolha do jogo no Prisma já é "HDR do Prisma") e
  `open_page game_profile`. **Não aceita**: modo HDR por jogo (Padrão/Auto/HDR do Prisma), marca "HDR próprio do
  jogo", shaders (liga/desliga, preset) nem lista de presets. Isso fica na aba HDR e nos perfis do próprio Prisma.
- Entrega possível sem mudar o Prisma: tirar os cartões soltos da `PcgwSection` e pôr uma seção "HDR" e uma
  "Shaders" dentro das opções do Prisma (janela e TV), no formato da foto (rótulo à esquerda, controle à direita,
  etiqueta "ajustado" quando o jogo foge do padrão): HDR ao abrir e Auto HDR (já funcionam), o que o wiki diz do HDR
  do jogo (só leitura) e, para Modo, HDR próprio e shaders, um botão "Ajustar no Prisma" (`game_profile`) com o motivo.
  Nada de controle que finge gravar.
- Controle completo (Modo, HDR próprio, shader liga/preset) exige estender o prisma-link no Prisma; decisão dela.

## Item 3 · Fila de metadados ao clicar no contador
- Hoje: `src/desktop/StatusBar.tsx:62-67` só conta `metadataState !== "pending"`. A fila
  (`crates/launcher-core/src/metadata/queue.rs`, `process_pending` :143) não guarda o jogo atual.
- Fazer: a fila guarda o atual e os últimos 5 feitos (com o resultado); os próximos 5 saem dos pendentes na ordem em
  que o laço os pega. Comando Tauri que devolve isso + evento ao trocar de jogo. Clique no contador abre um popover
  (peças da §1.10) com anteriores, atual e próximos, estados vazio/erro.

## Item 4 · RetroAchievements: hardcore ou softcore
- Hoje não há leitura da config dos emuladores (`crates/launcher-core/src/emulators/`); RA só guarda
  `date_earned_hardcore` (`achievements/retroachievements.rs:242`).
- Fazer: ler, do emulador do perfil do jogo, se o hardcore está ligado (RetroArch `retroarch.cfg`
  `cheevos_hardcore_mode_enable`; DuckStation `settings.ini` `[Cheevos] ChallengeMode`; PCSX2 `PCSX2.ini`
  `[Achievements] ChallengeMode`; outros: "não sei"). Mostrar na página do jogo e na TV, na área de conquistas, se
  vai valer como hardcore, softcore ou desconhecido. Parsers testados com arquivos de exemplo no teste.

## Item 5 · Banners horizontais na tela cheia
- Hoje: `src/tv/screens/Home.tsx:82` usa a capa 2:3 em todos os cartões; `tv.css:471-488` corta.
  `ArtKind` (`crates/launcher-core/src/metadata/mod.rs:99`) só tem Cover/Background/Logo/Icon; `media.kind` é TEXT
  sem CHECK (sem migração).
- Fazer: `ArtKind::Banner` pedido ao SteamGridDB em `/grids/game/{id}?dimensions=460x215,920x430`, preferindo
  460×215 ("para ocupar menos espaço"); entra na fila de arte do jeito das outras (cada provedor uma vez por jogo e
  tipo); a TV usa o banner nos cartões largos e cai na capa quando não houver. Testes com `wiremock`.

## Item 6 · Sair da tela cheia segurando o Guia
- Hoje: `src/data/screenMode.tsx:13-14` (`GUIDE_ENTER_MS = 1000`, `GUIDE_EXIT_MS = 2000`, :84-98); também
  `onExitHold` em `src/tv/TvApp.tsx:141` e `src/tv/input/useInput.ts:100`. O toque curto (< 400 ms,
  `overlay/tap.rs`) abre o Prisma e não pode mudar.
- Fazer: sair com o mesmo tempo de entrar, num caminho só; conferir que funciona com o Guia (XInput e Sony). Teste.

## Item 7 · Configurações › Metadados
- Hoje não há grupo Metadados; fontes ficam em Integrações (`src/desktop/settings/PrismaSettings.tsx:76-88`).
  Não existe comando para apagar; reenfileirar só por `Games::requeue_without_metadata`
  (`library/games.rs:483`).
- Fazer: grupo "Metadados" com "Apagar todos os metadados" (DialogFrame de confirmação; apaga textos e artes
  baixadas, mantém jogos, tempo, sessões, notas, edições manuais e saves) e "Buscar de novo os que faltaram"
  (`none` → `pending` e dispara a fila). Comandos novos no núcleo e no Tauri, testes Rust.

## Item 8 · Lojas: só instalados ou todos os jogos da conta
- Hoje: Steam, GOG e Epic trazem todos os comprados (`sources/stores/api.rs:38-82` → `Games::add_owned`,
  `library/games.rs:337-363`); não há filtro. Ajuste por loja em `src/desktop/settings/Stores.tsx:20`.
- Fazer: por loja, "só os instalados" ou "todos os jogos da conta" (guardado em `Settings`, sem migração). Fica em
  Configurações › Integrações › Lojas e é perguntado na tela de boas-vindas quando a loja é ligada. Trocar para "só
  instalados" esconde os comprados não instalados sem apagar nada do jogador (tempo, notas, edições).

## Item 9 · Tela de boas-vindas revisada
- Hoje: `src/desktop/welcome/` (`Welcome.tsx:17`, passos em `steps.tsx:249-258`): idioma, Prisma, lojas (só
  detecta, `steps.tsx:149-192`), chaves (`settings/Keys.tsx`: SteamGridDB, IGDB, Steam Web API, RetroAchievements),
  capturas, comportamento, conquistas, resumo. Faltam: login das lojas, a pergunta do item 8, HLTB, Backloggd e
  PCGamingWiki (sem chave; basta dizer o que faz). Sem tela na TV.
- Fazer: cobrir todas as integrações, reaproveitando os componentes de Configurações (`Stores`, `Hltb`, `Backloggd`)
  em vez de duplicar; tudo pulável.

## Item 10 · Mesmo jogo em várias lojas vira uma entrada só
- Hoje não há fusão: `games` tem `UNIQUE(source, source_id)` (`migrations.rs:14`); `add_owned` só olha essa chave;
  `store_links` (`migrations.rs:157,170`, `games.rs:83-107`) guarda só dados extra da loja, não liga jogos.
  `launch_game` (`lib.rs:2049`) usa a ação da própria linha; Editar não tem nada de lojas.
- Fazer (migração V17): agrupar as linhas do mesmo jogo (ID externo comum quando houver, senão nome normalizado; o
  usuário pode separar ou juntar à mão em Editar); a biblioteca mostra uma entrada com tempo, sessões e conquistas
  somados. Jogar pergunta em qual loja abrir (janela e TV, com o controle); em Editar, desligar uma loja e escolher a
  padrão, e com a padrão escolhida ele para de perguntar. Nada se perde ao juntar ou separar.

## Item 11 · Relatório de bug nos moldes do Prisma
- O Prisma (v1.11.2, `src/pages/report.rs`, `src/report.rs`) preenche um formulário (área, o que aconteceu, passos,
  foto opcional), junta versão, máquina e o fim do log com nomes de usuário, PC e caminhos apagados (`scrub`) e abre
  no navegador `https://github.com/{REPO}/issues/new?title=…&body=…` (corta o texto se passar do limite da URL). O
  envio direto usa um GitHub App do Prisma com device flow: o launcher não tem, então fica só o caminho do navegador.
- Fazer igual no launcher, com `REPO = maliquem/Prisma-Launcher` (já citado no código), o log do launcher e o aviso
  de que a página do GitHub é pública. Formulário em `DialogFrame`.

## Item 12 · Botões de bug e Ko-fi no canto inferior direito
- Ko-fi: `https://ko-fi.com/maliquem` (README do Prisma). Os dois botões de ícone no canto inferior direito da janela
  (barra de status), com `aria-label`. Na tela cheia não aparecem (decisão padrão; ela pode pedir).

## Item 13 · Janela abre no meio da tela
- `src-tauri`: centralizar na abertura em vez de abrir onde o mouse está; se a janela guarda a última posição,
  conferir que o centro só vale quando não há posição guardada válida (ou sempre, se ela não guardar).

## Itens 14 e 15 · Foto de perfil em Amigos (janela e tela cheia)
- Janela Amigos: o avatar mostra o ícone de imagem quebrada sobre o fundo laranja ("Foto não carrega. modo
  Desktop"). TV, lista AMIGOS: também não carrega e vira uma elipse larga ("fica esticado").
- Achar a causa de carregamento uma vez (URL, protocolo de asset ou CSP de `src-tauri/tauri.conf.json`; o item 1 já
  mexeu na CSP) e corrigir na peça comum; na TV, avatar 1:1 com `object-fit: cover` e o círculo certo.

## Item 16 · Engrenagem no botão de configurações
- Barra de cima da janela, à direita do botão de tela cheia: trocar o ícone de sol/brilho por uma engrenagem
  (`src/ui/icons`).

## Item 17 · Mouse e teclado na tela cheia
- "no modo tela cheia tem que deixar usar mouse e teclado tbm. Mas não precisa trocar os icones. So controlar e
  apertar os botões que são de controle com o mouse". Na TV: passar o mouse move o foco, clicar ativa; teclado com
  setas, Enter, Esc/Backspace (volta); as dicas de botões do controle continuam iguais e ficam clicáveis, disparando a
  mesma ação. Toca a navegação de foco inteira (`src/tv/input/`), a barra de dicas e as telas da TV.

## Item 18 · Novo formato da faixa de destaque (janela e tela cheia)
- "Vamos mudar os cards, pra ficar nesse formato. Tanto no desktop, quanto na tela cheia. -Logo vai ser
  redimensionado dinamicamente para caber nesse espaço. (Independente do tamanho da imagem. Pode ficar maior ou menor
  que a imagem original. o importante é cabe no espaço.) -Adicionar o número de conquistas do jogo. E tempo total
  (Ignore o fundo diferente, fiz colando em cima) -Faça um mockup antes".
- Mockup aprovado em 2026-11-21 (356b5d8): `docs/superpowers/specs/assets/2026-11-21-faixa-destaque-mock.html`.
- Layout aprovado: o logo enche a largura da linha de dados até a altura máxima (`width:100%`, `height:auto`,
  `max-height`), sem rótulo "Continuar jogando"; uma linha mono com os dados e a última sessão; Jogar, Editar e a
  estrela; os números "Conquistas" (some sem conquistas) e "Tempo total" sem fundo próprio; na janela a faixa
  acompanha a altura do logo.
- Telas: `src/desktop/game/Hero.tsx` + `ActionRow.tsx`, `src/desktop/grid/ContinueStrip.tsx`, o herói de
  `src/tv/screens/Home.tsx` e o topo de `src/tv/screens/GamePage.tsx`. Usa `GameSummary.achievements` e
  `playtimeSecs`, que já existem. Encosta no item 1 (logo, já juntado), no item 4 (conquistas do RA, D) e no item 17
  (TV, I): abre depois de D juntada e antes da I.

## Item 19 · Menu de botão direito no jogo selecionado
- "precisamos de um menu no jogo selecionado de botão direito dentro do launcher. na imagem tem umas opções. Outras
  que pensei, remover, baixar metadados faltando, todas as opções do primas: medidor, hdr, shader, controle, som,
  compartilhar etc. Vc pode dar mais ideias tbm". Referência: menu estilo Playnite (Play, Links, pasta de instalação,
  atalho, tamanho, favoritos, esconder, editar, categoria, estado de conclusão).
- Mockup para aprovação: `docs/superpowers/specs/assets/2026-11-21-menu-contexto-mock.html`. Cada item marcado como
  "da foto", "você pediu" ou "sugestão"; ela escolhe o que fica.
- Regras: abre na grade, no Detalhe e na faixa; também por `Menu` ou `Shift+F10`; vira perto das bordas; `Popover` +
  `role="menu"` (guia 1.10.5); cada ação chama o código que já existe; opções do Prisma pelo mesmo caminho da barra do
  Prisma e só o que o protocolo aceita (HDR e shaders depois do item 2).
- Em aberto: a gaveta do Y na TV ganha as mesmas opções?
- Modelo: Opus 5.5 alto (cruza lojas, Prisma e comandos novos no Tauri: pastas, atalho, desinstalar, remover).

## Divisão em sessões filhas (no máximo 3 locais ao mesmo tempo)
| Sessão | Itens | Modelo | Motivo |
|---|---|---|---|
| A | 1 e 2 | Opus 5.5 alto | bug difícil de achar; item 2 cruza janela, TV, overlay e núcleo |
| B | 5 e 6 | Sonnet 5.5 alto | segue o padrão da fila de arte; ajuste pequeno de tempo |
| C | 3 e 7 | Sonnet 5.5 alto | fila de metadados e configurações, escopo claro |
| D | 4 | Sonnet 5.5 alto | parsers de config; abre quando B terminar |
| E | 8 e 9 | Sonnet 5.5 alto | lojas e boas-vindas; abre depois de C juntada (Configurações e `games.rs`) |
| F | 10 | Opus 5.5 alto | cruza biblioteca, launch, edição e TV; abre depois de A e C juntadas |
| G | 11, 12 e 13 | Sonnet 5.5 alto | pequenos, seguem padrão; abre depois de C juntada (barra de status) |
| H | 14, 15 e 16 | Sonnet 5.5 alto | correção de escopo claro; não toca a navegação da TV |
| I | 17 | Opus 5.5 alto | navegação de foco da TV inteira; abre depois de B, F e J juntadas (Guia, escolha de loja e faixa na TV) |
| J | 18 | Opus 5.5 alto | layout que a janela e a TV dividem (quatro telas); mockup aprovado (356b5d8); abre depois de D e F juntadas (as duas mexem na página do jogo da TV, no Início da TV e na fila de botões) |

Arquivos comuns (`i18n/*.json`, manuais, `types.ts`, `api.ts`, `commands.rs`, `lib.rs`) a sessão principal
resolve na junção. Cada filha da segunda leva parte do ramo da principal já com as que tocam os mesmos
arquivos juntadas, para duas filhas nunca mexerem no mesmo arquivo ao mesmo tempo. Só a F tem migração (V17).

## Fechamento
- Cada filha: testes Rust e vitest, `tsc` limpo, `/ponytail:ponytail-review` rodado pela própria filha, no modelo dela, e correção de tudo;
  relatório com as pastas criadas.
- Principal: junta em `plano-4-interface`, roda tudo de novo e a build `npx tauri build --no-bundle` pela fila;
  ela aprova a build.
