# RetroAchievements para emuladores e recomps (spec)

Data: 2026-11-21. Ramo `claude/retroachievements-444b12`, sai do `plano-4-interface`.

## Objetivo

Ela entra no RetroAchievements (RA) uma vez, dentro do launcher, e em cada jogo de **emulador** ou **recomp**
vê todas as conquistas e quais já tem. O jogo é achado **pelo título**, então o mesmo jogo como ROM no
emulador e como recomp cai no mesmo conjunto de conquistas. Vale para todo sistema que o RA aceita, inclusive
PS1 e PS2 (disco).

## Decisões dela (2026-11-21)

1. **Quando atualizar:** ao fechar o jogo (já é assim para as outras lojas: `SessionEnded` → busca) **e** ao
   abrir a página do jogo, se a última busca daquela execução tem mais de 10 min. Mais o botão Atualizar que já
   existe. Nada de busca durante a partida.
2. **Jogo ambíguo ou errado:** ela escolhe ou corrige **nos dois lugares**: na página do jogo (painel de
   conquistas) e na edição do jogo (aba nova Conquistas). O seletor é o mesmo componente.
3. **Login:** Configurações > Chaves, com usuário e chave da Web API (os campos que já existem), um botão
   **Testar** e o status "Conectado como …". Ela mesma digita; o launcher nunca vê a senha.

## Como o jogo é achado

Ordem, a primeira que decide vence:

1. **Escolha dela** (`game_overrides.ra.game`): um id, ou `0` = "sem conquistas". Vale sempre.
2. **Marca do recomp** (`recomp.json` com `"retroachievements": 11292`): id exato, para recomps cujo título
   no launcher não bate com o do site. Opcional.
3. **Hash**, quando há ROM ou disco legível: a lista do console (`API_GetGameList`, com `h=1`) traz os hashes de
   cada jogo. Hash achado = jogo confirmado, e vence um título diferente.
   - Cartucho: o que já existe (`rom_hash`, MD5 sem cabeçalho, N64 em z64).
   - Disco (PS1, PS2): MD5 do **nome do arquivo de boot + o próprio executável**, como o `disc.cpp` do
     Breath of Fire IV e a rcheevos. PS1: tamanho pelo cabeçalho `PS-X EXE` + 2048; PS2: tamanho do arquivo
     (até 32 MB). Lê `.cue/.bin`, `.iso`, `.bin`, `.img` e o primeiro disco de um `.m3u`. `.chd`, `.pbp`,
     `.zip`, `.7z` ficam só no título.
4. **Título:** o nome (o `original` do `recomp.json`, se houver) é normalizado e comparado com os títulos da
   lista do console, também normalizados (sem `™ ®`, pontuação, caixa, o prefixo `~Hack~` e afins; "The" no
   começo e `(USA)`/`[!]` não contam).
   - Um candidato só (ignorando `~Hack~`, `~Demo~`, `~Homebrew~`, `~Prototype~`, `~Unlicensed~` e
     `[Subset …]`): achou.
   - Vários: **ambíguo**. Nada é gravado até ela escolher (ou até o hash decidir).
   - Nenhum: **sem conquistas** para aquele jogo.

O console do jogo vem da plataforma resolvida (`platform::resolve`: edição dela, marca do recomp, pasta da
ROM, IGDB). A lista de sistemas **vem do site** (`API_GetConsoleIDs`, só sistemas de jogo, ativos). Só a
tradução de nomes ("PlayStation" → "PS1", "SNES/Super Famicom" → "SNES") é uma tabela local pequena; sistema
sem tradução casa pelo próprio nome.

Cache em disco (`<pasta de dados>/ra_cache/`): lista de sistemas e lista de jogos de cada console, 7 dias de
validade; se o site falha, usa o cache vencido. A lista pede só jogos com conquistas (`f=1`).

## O que o core entrega

- `RetroAchievements` (fonte `retroachievements` do `AchievementSource`) agora atende Emulador, Recomp e Manual
  (a plataforma decide). Mesma gravação de antes (`AchievementStore::save`), com data de desbloqueio e raridade.
- `Core::ra_status()`: testa usuário + chave (`API_GetUserProfile`): nome, pontos, quantos sistemas.
- `Core::ra_match(game_id)`: estado `matched | ambiguous | none | off`, jogo, método (`manual`, `mark`,
  `hash`, `title`) e candidatos.
- `Core::ra_search(game_id, texto)`: jogos do console dele (ou de todos) que contêm o texto.
- `Core::ra_set_game(game_id, Some(id) | Some(0) | None)`: grava/remove `ra.game` e refaz a busca do jogo.
- Comandos Tauri iguais, mais testes com respostas gravadas (sem rede).

## Telas (seguem `docs/design/GUIA_DESIGN.md`, checklist da seção 3)

- **Configurações > Chaves:** na linha do RA, o status ("Conectado como ana · 12.340 pts" / "Chave recusada")
  e o botão Testar. Texto da ajuda atualizado.
- **Página do jogo, painel Conquistas:**
  - achado: cabeçalho com a origem ("RetroAchievements · pelo título") e o link **Trocar jogo**;
  - ambíguo ou jogo de emulador/recomp sem achado: no lugar do painel, uma linha com **Escolher jogo no
    RetroAchievements** (só aparece se há login e plataforma que o RA aceita).
- **Edição do jogo, aba Conquistas:** o jogo atual (título, console, método), o seletor com busca e as opções
  **Automático** (apaga a escolha), **Sem conquistas** e **Escolher outro**.
- **Seletor (diálogo):** campo de busca, lista de jogos do console com ícone, título, nº de conquistas e
  pontos; confirma com Enter; Esc fecha.
- A TV (tela cheia) não ganha tela nova: ela já lê as conquistas gravadas.

## Fora do escopo

- Conquistas em tempo real, avisos de desbloqueio e hardcore (o recomp já avisa dentro do jogo).
- Placares (leaderboards), presença, fotos.
- Hash de `.chd`, `.pbp`, `.zip`/`.7z` e do DS (o RA faz o hash do DS por partes).
- Editar o repositório do Breath of Fire IV: a chave `"retroachievements"` do `recomp.json` fica anotada para
  os recomps usarem quando quiserem.

## Riscos

- O hash de PS2 segue a rcheevos, mas não foi conferido com um disco real; se não bater, cai no título.
- Títulos do RA mudam e há jogos com o mesmo nome em consoles diferentes (resolvido pelo console).
- A chave da Web API é pessoal; fica no cofre do Windows (`sys::Credentials`), como as outras.
