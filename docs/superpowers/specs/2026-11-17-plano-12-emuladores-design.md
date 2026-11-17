# Plano 12: emuladores e ROMs — design

Data: 2026-11-17. Ramo `claude/plano-12-emuladores-9ad3d9`, a partir de c93f2c7.
Escopo do roteiro: `docs/superpowers/plans/2026-11-16-roteiro-planos.md`, seção "Plano 12" (inclui as conquistas
do RetroAchievements no modelo de conquistas que já existe).

## Resumo

Uma fonte nova, `SourceId::Emulator` (`"emulator"`), transforma cada ROM das pastas que a usuária escolheu em um
jogo da biblioteca. O jogo abre com um `LaunchSpec::Exe` que chama o emulador certo (com o core, no RetroArch).
A plataforma vem da importação. Arte e metadados usam o IGDB e o SteamGridDB que já existem, buscando pelo nome
limpo da ROM e pela plataforma. As conquistas vêm do RetroAchievements, como mais uma `AchievementSource`.

## 1. Emuladores que entram primeiro

| Id | Emulador | Plataformas | Linha de comando |
|---|---|---|---|
| `retroarch` | RetroArch | todas da tabela da seção 3 | `retroarch.exe -L cores\<core>_libretro.dll "<rom>"` |
| `duckstation` | DuckStation | PS1 | `duckstation-qt-*.exe -batch -fullscreen -- "<rom>"` |
| `pcsx2` | PCSX2 (Qt) | PS2 | `pcsx2-qt*.exe -batch -fullscreen -- "<rom>"` |
| `ppsspp` | PPSSPP | PSP | `PPSSPPWindows64.exe --fullscreen "<rom>"` |
| `dolphin` | Dolphin | GameCube, Wii | `Dolphin.exe -b -e "<rom>"` |

Os cinco cobrem os sistemas mais usados e todos têm linha de comando estável para abrir um jogo direto.
Ficam para depois: Cemu, Ryujinx/yuzu e derivados, Xemu, RPCS3, Citra/Lime3DS, melonDS, mGBA standalone.
A tabela fica em código (`emulators.rs`), uma linha por emulador; acrescentar outro é uma linha nova.

**Qual emulador abre cada plataforma:** o standalone da plataforma, se foi achado; senão o RetroArch com o
primeiro core da lista da plataforma que existir em `cores\`. A usuária pode trocar por plataforma nas
Configurações (`emulator.platform.<PS1>` = id do emulador). Plataforma sem emulador possível: a ROM entra na
biblioteca, mas o botão Jogar mostra "Nenhum emulador para PS2" e leva às Configurações.

## 2. Como o launcher acha emuladores e pastas de ROMs

**Emuladores**, nesta ordem, sem tocar no registro:

1. Os que a usuária apontou à mão nas Configurações (`emulator.path.<id>` = caminho do exe). Sempre vencem.
2. Busca automática em lugares conhecidos, só no primeiro nível de cada um: `C:\RetroArch-Win64`,
   `%ProgramFiles%\<Emulador>`, `%LOCALAPPDATA%\Programs\<Emulador>`, `%APPDATA%\RetroArch`, a pasta
   `steamapps\common\RetroArch` das bibliotecas Steam já conhecidas (RetroArch da Steam), e as pastas de ROMs
   (muita gente guarda o emulador portátil ao lado). Cada emulador conhece o nome do seu exe (com curinga:
   `duckstation-qt-*.exe`).

O resultado (`EmulatorScan`: id, exe, cores achados) é lido a cada importação; nada é gravado no banco além
dos caminhos manuais. Os testes usam uma pasta temporária como raiz; a lista de raízes entra por parâmetro.

**Pastas de ROMs:** só as que a usuária adiciona nas Configurações (`roms.folders`, lista JSON). Nada é varrido
sem ela pedir. Cada pasta é lida até a profundidade 3.

## 3. Como cada ROM vira um jogo

**Plataforma de cada arquivo**, nesta ordem:

1. O nome de uma pasta no caminho (da ROM até a pasta de ROMs), passado por `platform::alias`: `psx\`, `snes\`,
   `Mega Drive\`. É o jeito comum de organizar e resolve as extensões ambíguas.
2. A extensão, quando só uma plataforma a usa: `.nes` NES, `.sfc .smc` SNES, `.gb` Game Boy, `.gbc` GBC,
   `.gba` GBA, `.n64 .z64 .v64` N64, `.md .gen .smd` Mega Drive, `.nds` DS, `.cso` PSP, `.rvz .gcz` GameCube,
   `.wbfs` Wii.
3. Sem nenhum dos dois (`.iso`, `.chd`, `.cue`, `.zip`, `.7z` numa pasta sem nome de plataforma): ignorado.
   O guia explica que basta uma subpasta com o nome do sistema.

**Arquivos que não viram jogo:** `.bin` e `.img` que algum `.cue` da mesma pasta cita, faixas de áudio, e os
discos que um `.m3u` da mesma pasta lista (o `.m3u` vira o jogo; jogos com vários discos ficam um só).
Imagens, `.sav`, `.srm`, `.state` e similares nunca entram (só as extensões conhecidas entram).

**O jogo importado:**

- `source = Emulator`; `source_id` = os 16 primeiros hex do blake3 do caminho da ROM em minúsculas (igual ao
  manual), então mover a ROM de pasta cria um jogo novo e o antigo vira "não instalado", como nas lojas.
- `name` = o nome do arquivo sem extensão e sem as marcas entre `()` e `[]` no fim (`Chrono Trigger (USA) [!]`
  → `Chrono Trigger`). `(Disc 1)` some junto.
- `install_dir` = a pasta do exe do emulador, para o acompanhamento por pasta que já existe contar o tempo de
  jogo (o processo que roda é o emulador, não a ROM).
- `launch` = `LaunchSpec::Exe { path: exe do emulador, args: a linha da seção 1, workdir: pasta do emulador }`.
  Nada muda em `launch/`: o emulador é só mais um exe.
- Plataforma: `ImportedGame` ganha `platform: Option<String>` (as outras fontes passam `None`), gravado numa
  coluna nova `games.platform` (migração). `platform::resolve` usa essa coluna depois da edição manual e antes
  do IGDB, e a lista do IGDB não a substitui.

Trocar o emulador de uma plataforma nas Configurações reimporta a fonte, e o `launch` dos jogos muda junto.

## 4. Arte e metadados

- A fila de metadados que já existe roda para os jogos da fonte nova sem mudança no fluxo.
- **IGDB:** a busca pelo nome recebe a plataforma do jogo e prefere os resultados que saíram nela (evita que
  `Doom` de SNES case com o `Doom` de PC). Sem resultado na plataforma, usa o melhor por nome, como hoje.
- **SteamGridDB:** busca pelo nome, como para os jogos manuais; ele já tem capas e logos de muitos jogos de
  console.
- Fica para o Plano 16 (Metadados): capas do libretro-thumbnails e do ScreenScraper.

## 5. Conquistas do RetroAchievements

**Credenciais:** a usuária digita o usuário e a chave da Web API dela (retroachievements.org → Configurações →
Keys) na tela de chaves das Configurações, ao lado da chave da Steam Web API. Ficam no `Credentials` que já
existe, nas chaves `retroachievements.user` e `retroachievements.key`. Nenhum log registra a chave.

**Fonte:** `RetroAchievements: AchievementSource`, `name() = "retroachievements"`, `handles()` = jogo da fonte
Emulator com usuário e chave preenchidos. Usa o `Http` comum, com espaçamento de 250 ms.

**Achar o jogo no RetroAchievements:** pelo hash da ROM, como o próprio RetroAchievements faz.

1. Calcula o hash da ROM pelas regras do RA para os sistemas de cartucho: MD5 do arquivo todo, tirando o
   cabeçalho iNES de 16 bytes no NES e o cabeçalho de 512 bytes do SNES quando existe; o N64 é convertido para
   a ordem `.z64` antes. Dentro de `.zip`, o primeiro arquivo com extensão conhecida.
2. Pede `API_GetGameList.php?i=<console>&h=1` uma vez por console e por execução, e acha o id do jogo pelo hash.
3. Guarda o id achado em `settings` (`game.<id>.ra_game`), para não recalcular o hash a cada atualização.
4. Pede `API_GetGameInfoAndUserProgress.php?g=<id>&u=<usuário>` e converte para `AchievementSet`:
   `api_name` = o id da conquista, ícones `media.retroachievements.org/Badge/<BadgeName>.png` e `_lock.png`,
   raridade = `NumAwarded / NumDistinctPlayers × 100`, desbloqueio = `DateEarnedHardcore` ou `DateEarned`
   (UTC), `hidden = false`.

Jogo sem hash conhecido no RA: `Ok(None)` (sem conquistas). Erro de rede ou chave recusada: `Err`, e o Core
mantém o que já estava salvo, como na Steam.

**Sistemas de disco** (PS1, PS2, PSP, GameCube, Saturn, Mega CD): o hash do RA lê setores do disco e é bem mais
complexo. Ficam fora desta etapa: esses jogos aparecem sem conquistas. Um plano futuro pode usar o `rcheevos`.

## 6. Interface

- **Configurações → Emuladores e ROMs** (seção nova, desktop): lista dos emuladores achados com o caminho e um
  botão para apontar o exe à mão; lista das pastas de ROMs com Adicionar e Remover; por plataforma com ROMs,
  qual emulador abre (menu). Mudar qualquer coisa reimporta a fonte Emulator.
- **Configurações → Chaves:** campos de usuário e chave do RetroAchievements.
- **Filtro de fonte, ícone e nome:** a fonte aparece como "Emuladores" (`display_name`), com um ícone de controle.
- **Boas-vindas:** passo de lojas ganha "Emuladores e ROMs", que abre o seletor de pasta de ROMs.
- A tela cheia não muda: os jogos entram na lista como os outros.
- Guia (`docs/guide/GUIA.md` e `GUIDE.md`): seção nova sobre emuladores, pastas de ROMs e RetroAchievements.

## 7. Testes

Todos com fixtures em pasta temporária, sem rede, registro ou pastas reais:

- Varredura: plataforma pela pasta e pela extensão; `.cue` esconde os `.bin`; `.m3u` esconde os discos; nome
  limpo; extensões estranhas ignoradas.
- Emuladores: achados numa raiz falsa, caminho manual vence, escolha standalone × RetroArch com core existente.
- `LaunchSpec` montado para cada emulador.
- Plataforma: a coluna nova passa pelo `reconcile` e pelo `resolve`.
- Hash RA: NES com e sem cabeçalho, SNES com cabeçalho de 512, N64 `.v64` → `.z64`, ROM em `.zip`.
- `RetroAchievements::fetch` com servidor HTTP local (como os testes da Steam Web API): hash achado, hash
  desconhecido, chave recusada.
- Interface: vitest da seção nova das Configurações e dos campos de chave.

## Fora deste plano

Hash de sistemas de disco; emuladores além dos cinco; libretro-thumbnails e ScreenScraper; conquistas em tempo
real durante o jogo (o RetroArch já mostra as dele); salvar estados pelo launcher; controle de cores por jogo.
