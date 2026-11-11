# Prisma Launcher — design (v1)

Data: 2026-11-10
Estado: aprovado na conversa; aguardando revisão da spec escrita.

## 1. Objetivo

Um frontend de biblioteca de jogos no estilo do Playnite, mais leve, com interface em React (Tauri 2) e toda a lógica em Rust. Ele se integra ao **Prisma** (`K:\src\Prisma`), o utilitário Win32 em Rust da mesma autora, para tudo o que o Prisma já faz ou vai fazer: remote play (Compartilhar tela), medidor, perfil por jogo, limite de FPS, captura e replay.

Critérios de sucesso da v1:

- Importa sozinho os jogos instalados da Steam, Epic e GOG e aceita jogos manuais.
- Mostra capas, fundos e descrições, sem aplicar metadados errados em silêncio.
- Abre qualquer jogo e conta o tempo de jogo por sessão.
- Funciona completo sem o Prisma; com o Prisma aberto, ganha os botões dele.
- Tem dois modos de interface: desktop (mouse/teclado) e tela cheia (controle).
- Fica leve com 1000+ jogos (grade virtualizada, miniaturas geradas no Rust).

## 2. Escopo

### Dentro da v1

- Esqueleto do workspace, banco, importação, metadados, abrir jogos, tempo de jogo.
- Fontes: Steam, Epic, GOG, manual. Só jogos **instalados**.
- Metadados: loja de origem, SteamGridDB, IGDB.
- Conquistas: modelo e tela comuns; fonte Steam, e GOG se a pesquisa achar os dados locais (seção 5, "Conquistas").
- Capturas de tela: oficiais (metadados), do próprio jogador (Steam e Xbox Game Bar) e do Prisma (seção 5, "Capturas").
- Ponte com o Prisma (`prisma-link`), incluindo o lado servidor no repositório do Prisma.
- Interfaces desktop e tela cheia.
- Instalador, atualização assinada, guia do usuário em inglês e português.

### Fora da v1 (cada item terá spec própria)

1. Camada social: amigos, presença, convites (provavelmente sobre o pareamento iroh que o Prisma já usa, sem servidor de contas; a decidir na spec dela).
2. Emuladores e ROMs, com as conquistas do RetroAchievements no modelo de conquistas da v1.
3. Xbox / Microsoft Store.
4. Recomps e decomps (os recomps de PS1 da autora primeiro), com integração ao Quiver Launcher e ao Recomp Launcher, depois de pesquisar como eles guardam as listas.
5. Jogos possuídos e não instalados (exige login ou API em cada loja), junto com as conquistas da Epic e do GOG, que também exigem login.
6. Ordem de preferência de metadados configurável globalmente.
7. Proxy próprio para o IGDB.
8. How Long to Beat, opcional e desligado por padrão: duração estimada e porcentagem da campanha. Não há API oficial, então a spec dele decide como buscar os dados e o que fazer quando a página mudar.

### Direção visual

Esta spec define estrutura, comportamento e telas. A direção visual (tipografia, cores, layout fino, movimento) foi definida numa etapa separada com a skill `/ui`: veja `2026-11-11-direcao-visual-telemetria.md`. O núcleo Rust, a ponte e a camada `data/` não dependem dela.

## 3. Arquitetura

Abordagem escolhida: núcleo Rust independente do Tauri, com o Tauri como casca fina.

```
Prisma Launcher/
├─ Cargo.toml            workspace
├─ crates/
│  ├─ launcher-core/     núcleo, sem depender do Tauri
│  │  ├─ library/        modelo Game, banco SQLite, migrações
│  │  ├─ sources/        importadores (trait Source): steam, epic, gog, manual
│  │  ├─ metadata/       provedores (trait MetadataProvider): store, steamgriddb, igdb
│  │  ├─ launch/         abrir o jogo, acompanhar processos, tempo de jogo
│  │  └─ media/          cache de imagens e miniaturas
│  └─ prisma-link/       tipos do protocolo + cliente e servidor do pipe
├─ src-tauri/            comandos e eventos sobre o launcher-core
└─ src/                  React 19 + Vite
   ├─ data/              chamadas ao Rust, estado, cache (comum aos dois modos)
   ├─ desktop/           casca mouse/teclado
   └─ fullscreen/        casca controle
```

Regras de fronteira:

- `launcher-core` é dono de toda regra de negócio. Expõe uma API Rust (`Library::games()`, `Library::import(..)`, `Launcher::play(id)` etc.) e emite eventos por um canal (progresso de importação, metadados prontos, jogo abriu/fechou, Prisma conectou/desconectou). Não conhece Tauri nem React.
- `Source` e `MetadataProvider` são as duas únicas interfaces de extensão. Uma fonte ou provedor novo é um arquivo que implementa a trait mais uma linha no registro. Não há sistema de plugins de terceiros.
- `prisma-link` é o único código compartilhado com o Prisma, que o importa por git ou caminho local.
- `src-tauri` só converte comandos do React em chamadas ao núcleo e repassa eventos.
- As duas cascas React só falam com `data/`; nenhuma chama o Tauri direto.

## 4. Dados e importação

### Banco

SQLite em `%APPDATA%\Prisma Launcher\library.db`, via `rusqlite` com a feature `bundled`. Migrações numeradas rodam ao abrir; antes de cada migração o arquivo é copiado para `library.db.bak`.

Tabelas:

| Tabela | Conteúdo |
|---|---|
| `games` | `id`, `source`, `source_id`, `name`, `install_dir`, `launch`, `installed`, `hidden`, `favorite`, `added_at`, `last_played`. Único por `(source, source_id)`. |
| `game_overrides` | Edições do jogador (nome, capa, comando de abertura, provedor preferido por campo). A importação nunca escreve aqui. |
| `metadata` | Descrição, gêneros, datas, desenvolvedora, publicadora; cada campo com provedor e data. |
| `media` | Capa, fundo, logo, ícone: caminho no cache, hash, origem. |
| `play_sessions` | `game_id`, início, fim, duração. Tempo total = soma das sessões. |
| `tags`, `game_tags`, `collections`, `collection_games` | Organização do jogador. |

A interface sempre mostra o valor de `game_overrides` por cima do importado.

### Importação

Cada `Source` devolve `Vec<ImportedGame>` e não toca no banco. O núcleo concilia:

- novo `(source, source_id)` → insere;
- existente → atualiza campos importados, mantém edições;
- ausente da fonte → `installed = false`. **Nunca apaga** (preserva tempo de jogo e edições).

Leitura por fonte (somente leitura):

| Fonte | Leitura |
|---|---|
| Steam | Caminho do Steam no registro → `steamapps/libraryfolders.vdf` → `appmanifest_*.acf` de cada biblioteca |
| Epic | `*.item` (JSON) em `%ProgramData%\Epic\EpicGamesLauncher\Data\Manifests` |
| GOG | Chaves `GOG.com\Games` no registro (inclui exe e argumentos) |
| Manual | O jogador escolhe um .exe, ou uma pasta para varrer; cada executável encontrado é confirmado antes de entrar |

A leitura do registro passa por uma trait própria (`RegistryReader`), para testes com registro falso.

A importação roda ao abrir o app e pelo botão "Atualizar biblioteca", emite progresso por fonte, e a falha de uma fonte (ex.: Epic não instalado) não interrompe as outras; o erro aparece junto da fonte na interface.

## 5. Metadados e mídia

### Interface

`MetadataProvider` declara os campos que sabe preencher (texto, capa, fundo, logo, ícone) e oferece:

- `find(game) -> Vec<Candidate>` com grau de confiança;
- `fetch(candidate) -> Metadata`.

O provedor não grava nada; o núcleo decide e guarda.

### Identificação

1. Por ID da loja (exato): SteamGridDB `grids/steam/{appid}` e `grids/gog/{id}`; IGDB `external_games` filtrado por loja e ID.
2. Por nome (manuais e Epic): um candidato com confiança alta é aplicado; vários candidatos marcam o jogo como "precisa confirmar" e a interface mostra capa e ano de cada um para o jogador escolher. Nada ambíguo é aplicado sem confirmação.

### Preferência (fixa na v1, trocável por jogo na edição)

- Texto: IGDB → loja de origem (`store.steampowered.com/api/appdetails`, `api.gog.com/products/{id}`).
- Arte: arte local da Steam (`appcache/librarycache`, sem rede) → SteamGridDB → IGDB.

### Credenciais

IGDB (Client ID e segredo de um app Twitch do próprio jogador) e SteamGridDB (chave do próprio jogador) são opcionais, informados nas configurações com passo a passo e guardados no Cofre de Credenciais do Windows pelo crate `keyring`. Sem chaves, o app usa a loja de origem e a arte local da Steam.

### Rede

- Um cliente `reqwest` compartilhado.
- Uma fila por provedor; IGDB limitado a 4 requisições/s.
- Retentativa espaçada em 429 e 5xx.
- A busca roda em segundo plano depois da importação; a interface se preenche por eventos. Jogo sem arte mostra uma capa gerada a partir do nome.

### Cache

- Arquivos em `%LOCALAPPDATA%\Prisma Launcher\media\{game_id}\`, com o hash do conteúdo no nome.
- Na primeira vez o Rust gera a miniatura do tamanho da grade (crate `image`); a grade só carrega miniaturas.
- O React lê as imagens pelo protocolo de assets do Tauri, com escopo restrito a essa pasta.

### Conquistas

- Modelo comum a todas as fontes: por jogo, a lista de conquistas (id, nome, descrição, ícone bloqueado e desbloqueado, raridade quando a fonte informar) e, por conquista, se foi desbloqueada e quando. Tabelas `achievements` e `achievement_unlocks`, na migração V2.
- `AchievementSource` é uma terceira interface de extensão, no mesmo formato de `Source` e `MetadataProvider`: um arquivo por fonte e uma linha no registro.
- Steam: lê primeiro os arquivos locais da Steam (`appcache\stats\UserGameStatsSchema_{appid}.bin` com a lista e `UserGameStats_{conta}_{appid}.bin` com o progresso, ambos em KeyValues binário). Se os arquivos não existirem ou não forem legíveis, usa a API web da Steam com a chave e o SteamID do próprio jogador, guardados no Cofre de Credenciais como as outras chaves. O formato dos arquivos locais é confirmado numa etapa de pesquisa do plano.
- GOG: fica fora da v1. A pesquisa (`docs/research/2026-11-11-gog-galaxy-conquistas.md`) não pôde confirmar que o banco local do GOG Galaxy guarda as conquistas, porque o Galaxy não está instalado na máquina de desenvolvimento. As conquistas do GOG vão junto com as da Epic para a spec de login (item 5 de "Fora da v1").
- Atualização: ao abrir o app, ao fim de cada sessão do jogo e pelo botão "Atualizar". Uma conquista desbloqueada durante a sessão aparece na página do jogo quando a sessão termina.
- Os ícones vão para o cache de mídia, com miniatura gerada no Rust como as capas.

### Capturas

Quatro origens, mostradas juntas na página do jogo, cada uma com um selo:

| Origem | Onde | Como liga ao jogo |
|---|---|---|
| Oficiais | IGDB e loja da Steam (`appdetails`): os links vêm com os outros metadados; as imagens são baixadas na primeira vez que a página do jogo abre | Pelo id do jogo no provedor |
| Steam | `userdata\{conta}\760\remote\{appid}\screenshots` | Pela pasta do appid |
| Xbox Game Bar | Pasta de capturas do Windows (`Vídeos\Capturas` por padrão, lida do registro) | Pela data de modificação do arquivo, dentro de uma sessão do jogo (com folga de 60 s em cada ponta) |
| Prisma | Pasta de capturas do Prisma (a mesma para imagens e replays), informada pela ponte | Pela data de modificação do arquivo, como no Game Bar |

- As capturas do jogador não são copiadas: o launcher guarda só o caminho e gera a miniatura (pela miniatura do próprio Windows, que também cobre vídeo e JPEG XR). Abrir uma captura usa o visualizador do Windows; os replays (mp4) abrem no player padrão.
- Se dois jogos estavam abertos ao mesmo tempo, a captura aparece nos dois.
- Uma captura do Game Bar ou do Prisma tirada fora de uma sessão aberta pelo launcher não é ligada a nenhum jogo. Só a origem Steam, que tem pasta por appid, independe das sessões.

## 6. Abrir jogos e tempo de jogo

| Fonte | Como abre |
|---|---|
| Steam | `steam://rungameid/{appid}` |
| Epic | `com.epicgames.launcher://apps/{AppName}?action=launch&silent=true` |
| GOG | Exe e argumentos do registro |
| Manual | Exe, argumentos e pasta de trabalho definidos pelo jogador |

Qualquer jogo aceita um comando de abertura próprio em `game_overrides`.

Tempo de jogo:

- Depois de pedir a abertura, o launcher verifica a cada 2 s os processos cujo executável está dentro da `install_dir` do jogo.
- A sessão começa no primeiro processo encontrado; sem nenhum em 3 min, desiste e avisa.
- A sessão termina quando nenhum processo do jogo resta por 5 s.
- A sessão é gravada ao começar e atualizada a cada minuto; uma queda perde no máximo um minuto.
- Ao abrir um jogo o launcher vai para a bandeja (configurável). Fechar a janela durante um jogo também vai para a bandeja, porque a contagem precisa do processo vivo.
- Quando a sessão termina e foi o lançamento que mandou o launcher para a bandeja, a janela volta e vem à frente (com mais de um jogo acompanhado, no fim do último). Se a usuária mostrou ou escondeu a janela por outro caminho depois do lançamento (bandeja, X, diálogo), nada é forçado. A decisão é uma função pura na casca; sair do launcher não traz a janela de volta.
- Fechar a janela (X) fora de uma sessão de jogo segue a configuração `window.on_close`:
  - `ask` (padrão): a interface abre um diálogo com "Fechar o launcher", "Ir para a bandeja" e a caixa "Lembrar minha escolha". Lembrar grava `tray` ou `quit`.
  - `tray`: a janela vai para a bandeja.
  - `quit`: o launcher sai.
  A casca intercepta o pedido de fechar (`CloseRequested`); a decisão é uma função pura, e o diálogo chama os comandos `quit_launcher` e `hide_to_tray`. Se um jogo abrir enquanto o diálogo está na tela, "Fechar o launcher" vai para a bandeja em vez de sair.

## 7. Ponte com o Prisma (`prisma-link`)

O Prisma é **opcional**. Sem ele, o launcher é completo; com ele, ganha botões extras.

### Transporte

- Pipe nomeado `\\.\pipe\prisma-link-{SID do usuário}`. O Prisma é o servidor; a ACL libera só o SID do usuário (funciona com o Prisma elevado e o launcher sem privilégios).
- Mensagens JSON com prefixo de tamanho (u32 little-endian).
- O crate é síncrono, sem tokio: o Prisma atende numa thread simples, sem depender da feature `stream`.

### Protocolo

- Abertura: o cliente envia `Hello { protocol, app_version }`; o servidor responde `Capabilities { protocol, app_version, caps: [..] }`.
- A interface mostra só os botões das capacidades anunciadas. Capacidades e mensagens desconhecidas são ignoradas dos dois lados.

Mensagens da v1:

| Mensagem | Direção | Efeito |
|---|---|---|
| `GameStarted { pid, exe, name }` / `GameStopped { pid }` | launcher → Prisma | O Prisma pode aplicar perfil do jogo e plano de energia sem esperar a própria detecção |
| `OpenPage { meter \| share \| game_profile }` | launcher → Prisma | Traz o Prisma à frente na página |
| `ShareInvite` → `ShareInviteCode { code, link }` | ida e volta | O Prisma gera o convite do Compartilhar tela; o launcher mostra com botão de copiar |
| `SaveReplay` | launcher → Prisma | Salva os últimos segundos do replay |
| `CaptureDirs` → `CaptureDirs { shots, replays }` | ida e volta | O Prisma informa as pastas onde salva capturas e replays (capacidade `capture_dirs`); entra com o Plano 3, depois da ponte do Plano 2 |

### Conexão

O launcher tenta conectar ao abrir e a cada 10 s. Se o Prisma não estiver instalado (detectado pelo registro do protocolo `prisma://`), aparece um único botão "Conhecer o Prisma" que abre a página de releases.

### Trabalho no repositório do Prisma

O servidor do pipe e o tratamento dessas mensagens fazem parte desta spec, como etapa própria do plano, com commits no repositório do Prisma.

## 8. Interface

### Desktop

- Barra lateral de filtros: fonte, instalados, favoritos, tags, coleções, "precisa confirmar".
- Busca; grade de capas ou lista; ordenação por nome, último jogado, tempo de jogo.
- Página do jogo: fundo, Jogar, tempo de jogo e últimas sessões, metadados, barra do Prisma (só quando conectado).
- Janela de edição do jogo; fila de candidatos de metadados.
- Configurações: fontes, chaves, idioma, bandeja (`tray.on_launch`), o que o X faz (`window.on_close`: perguntar, bandeja ou sair; em Geral, ao lado da bandeja), Prisma.
- Grade virtualizada com `@tanstack/react-virtual`.

### Tela cheia

- Fileiras horizontais: Recentes, Favoritos, Todos, coleções. Tela do jogo. Configurações básicas.
- Foco espacial por gerenciador próprio; controle pela Gamepad API do WebView2. A abre, B volta, Y abre filtros, Start abre o menu.
- Entrada: botão no desktop, argumento `--fullscreen`, opção "abrir em tela cheia".

### Camada `data/`

- TanStack Query para o cache dos comandos Rust; eventos do núcleo invalidam o cache.
- Traduções em JSON nos 5 idiomas do Prisma (inglês, português do Brasil, espanhol, russo, chinês simplificado), com `t()` própria. Começa no idioma do Windows.

## 9. Erros e registro

- Cada módulo do núcleo tem seu tipo de erro (`thiserror`).
- Comandos Tauri devolvem `{ code, params }`; o React traduz.
- Falha de uma fonte ou provedor não interrompe os outros; a mensagem aparece junto do item.
- Log com `tracing` em `%LOCALAPPDATA%\Prisma Launcher\logs`, com rotação diária e os 7 arquivos mais recentes (o `tracing-appender` não rota por tamanho).

## 10. Testes

- Fontes: pastas de fixture (`libraryfolders.vdf`, `.acf`, `.item`) e `RegistryReader` falso.
- Provedores: respostas JSON gravadas; nenhum teste usa a rede.
- Conciliação da importação: inserir, atualizar, sumir, preservar edições.
- `prisma-link`: ida e volta de cada mensagem; servidor falso; versões de protocolo diferentes.
- React: Vitest em `data/` e no gerenciador de foco.
- Roteiro manual: importar e abrir um jogo real de cada loja, conferir tempo de jogo, conferir cada mensagem da ponte com o Prisma.

## 11. Distribuição e documentação

- Instalador NSIS do Tauri, publicado nos releases do GitHub. WebView2 já vem no Windows 11.
- Atualização pelo plugin updater do Tauri com assinatura; só aplica arquivo assinado pela chave do projeto.
- Dados: `%APPDATA%\Prisma Launcher` (banco) e `%LOCALAPPDATA%\Prisma Launcher` (mídia, logs).
- Guia do usuário em inglês e português, no formato do guia do Prisma (`docs/guide`).
