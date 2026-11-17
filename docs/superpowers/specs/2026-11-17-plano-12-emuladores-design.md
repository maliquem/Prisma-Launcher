# Plano 12: emuladores e ROMs — design

Data: 2026-11-17. Ramo `claude/plano-12-emuladores-9ad3d9`, a partir de c93f2c7.
Escopo do roteiro: `docs/superpowers/plans/2026-11-16-roteiro-planos.md`, seção "Plano 12" (inclui as conquistas
do RetroAchievements no modelo de conquistas que já existe).
Mockup: `docs/superpowers/specs/assets/2026-11-17-emuladores-mock.html` (https://claude.ai/artifact/N1jFgCJh6rQbLjSK8bWD5Y).
Pesquisas (Playnite, RetroArch, standalones): pasta de notas da sessão, `pesquisa-*.md`.

## Pedido da autora (2026-11-17)

Spec e mockup aprovados em 2026-11-17, com um acréscimo: na lista de emuladores, o ícone do próprio emulador
(tirado do exe no PC dela) no lugar das iniciais.


- Um console pode ter vários emuladores. Uma **tela para configurar emuladores**, como a do Playnite: onde está o
  emulador e com quais parâmetros ele abre direto no jogo.
- No **RetroArch**, um perfil por core, com o nome "Core (Plataforma)". Os cores e parâmetros vêm prontos.
- Os **standalones** principais de cada plataforma também vêm prontos.
- **Adicionar jogos** ganha uma parte só para ROMs, separada da de exe: escolher a pasta, dizer a plataforma e o
  emulador padrão, e quando varrer de novo (toda vez que o launcher abrir ou uma vez por dia). ROMs novas entram
  sozinhas, com os metadados.
- Cada plataforma tem um **emulador padrão**. No Editar jogo dá para trocar o emulador daquele jogo ou acrescentar
  outras **ações** ("abrir no RetroArch com o core X", "abrir no Snes9x"); com várias, escolhe-se ao jogar.

## 1. Modelo

```
Emulador   ── nome, exe, predefinição (retroarch | duckstation | … | custom)
 └─ Perfil ── nome, plataformas, argumentos, extensões, pasta de trabalho, ligado
Plataforma ── perfil padrão
Pasta de ROMs ── caminho, plataforma (fixa ou "pelo nome da subpasta"), perfil (fixo ou o padrão), quando varrer
Jogo (fonte Emulator) ── ROM, plataforma, ações
```

Banco (migração nova):

- `emulators (id, name, preset, exe)`.
- `emulator_profiles (id, emulator_id, name, platforms JSON, args, extensions, workdir, enabled, preset_key)`.
  `preset_key` liga o perfil ao pronto de onde veio, para "Voltar ao pronto"; perfil próprio fica sem.
- `rom_folders (id, path, platform NULL = pelo nome da subpasta, profile_id NULL = padrão da plataforma,
  scan 'startup' | 'daily' | 'manual', last_scan)`.
- Padrão da plataforma: `settings` `emulator.default.<Plataforma>` = id do perfil.
- `games.platform` (coluna nova): a plataforma da importação; `platform::resolve` usa depois da edição manual e
  antes do IGDB. `ImportedGame` ganha `platform: Option<String>` (as lojas passam `None`).

## 2. Lançamento

- `LaunchSpec` ganha a variante `Emulator { rom: PathBuf, profile: Option<i64> }`. `None` = o perfil da pasta,
  senão o padrão da plataforma. É resolvida **na hora de jogar** (no Core, antes de `launch::start`) num
  `LaunchSpec::Exe`; por isso trocar o padrão da plataforma vale na hora para todos os jogos que o seguem, sem
  reimportar.
- Montagem: `exe` do emulador; argumentos do perfil com as variáveis trocadas e quebrados como hoje
  (`split_args`); pasta de trabalho do perfil (padrão `{emuDir}`).
- Variáveis: `{rom}` (caminho completo), `{romDir}`, `{romName}` (com extensão), `{romNameNoExt}`, `{emuDir}`.
  São as do Playnite com nomes curtos; `{ImagePath}` e as outras do Playnite também são aceitas, para colar
  perfis de lá.
- Acompanhamento: pela pasta do exe do emulador (o processo que roda é o emulador).
- Sem perfil possível (emulador apagado, exe sumido, plataforma sem padrão): erro `no_emulator` com a
  plataforma; a interface mostra "Nenhum emulador para GameCube" e leva à tela Plataformas.
- Ações: `ActionKind` ganha `Emulator`, com `profile_id` (coluna nova em `game_actions`) e argumentos extras
  opcionais, que vão depois dos do perfil. O resto das ações (várias, "de jogar", última usada, seta do Jogar)
  já existe e não muda. A ação da importação ("integração") é a `LaunchSpec::Emulator` do jogo.

## 3. Emuladores prontos

Tabela em código (`emulators/presets.rs`): por emulador, o padrão do nome do exe e os perfis com plataformas,
argumentos e extensões. Os argumentos vêm dos `emulator.yaml` do Playnite; os que nem o Playnite confirma
abrem só com `"{rom}"` e o guia avisa para conferir.

| Emulador | Exe | Perfis e argumentos |
|---|---|---|
| RetroArch | `retroarch.exe` | um por core (abaixo): `-L "{emuDir}\cores\<core>_libretro.dll" -f "{rom}"` |
| DuckStation | `duckstation-qt-*.exe` | PS1: `-batch -fullscreen "{rom}"` |
| PCSX2 | `pcsx2-qt*.exe` | PS2: `-fullscreen -slowboot -- "{rom}"` |
| PPSSPP | `PPSSPPWindows64.exe` | PSP: `"{rom}" --pause-menu-exit --fullscreen` |
| Dolphin | `Dolphin.exe` | GameCube e Wii: `--exec="{rom}" --batch` |
| Cemu | `cemu*.exe` | Wii U: `-g "{rom}" -f` |
| Ryujinx | `Ryujinx*.exe` | Switch: `--fullscreen "{rom}"` |
| Eden | `eden.exe` | Switch: `-f -g "{rom}"` |
| Azahar | `azahar.exe` | 3DS: `"{rom}"` |
| melonDS | `melonDS.exe` | DS: `"{rom}" -f` |
| mGBA | `mGBA.exe` | GB, GBC, GBA: `-f "{rom}"` |
| simple64 | `simple64-gui.exe` | N64: `--nogui "{rom}"` |
| Snes9x | `snes9x*.exe` | SNES: `"{rom}" -fullscreen` |
| bsnes | `bsnes.exe` | SNES: `--fullscreen "{rom}"` |
| Mesen | `Mesen.exe` | NES: `/fullscreen "{rom}"` |
| Flycast | `flycast.exe` | Dreamcast: `"{rom}"` |
| xemu | `xemu.exe` | Xbox: `-dvd_path "{rom}" -full-screen` |
| Xenia | `xenia*.exe` | Xbox 360: `"{rom}"` |

**Cores do RetroArch** (o recomendado de cada plataforma primeiro; perfil = nome do core e plataformas):
Mesen e Nestopia (NES), Snes9x e bsnes-mercury Accuracy (SNES), Gambatte e SameBoy (Game Boy, GBC), mGBA (GBA),
Mupen64Plus-Next (N64), melonDS e DeSmuME (DS), Citra (3DS), Dolphin (GameCube, Wii), Genesis Plus GX (Mega
Drive, Master System, Game Gear, Sega CD), PicoDrive (32X), Beetle Saturn e YabaSanshiro (Saturn), Flycast
(Dreamcast), PCSX ReARMed e Beetle PSX (PS1), LRPS2 (PS2), PPSSPP (PSP), Beetle PCE FAST (PC Engine e CD),
FinalBurn Neo e MAME 2003-Plus (Arcade, Neo Geo), NeoCD (Neo Geo CD), Beetle NeoPop (Neo Geo Pocket), Stella
(Atari 2600), ProSystem (7800), Handy (Lynx), Virtual Jaguar (Jaguar), Beetle WonderSwan, Beetle VB (Virtual
Boy), blueMSX (MSX), Gearcoleco (ColecoVision), FreeIntv (Intellivision). Nome do dll e extensões de cada um
vêm dos `.info` do libretro (tabela na pesquisa).

- Só os cores que existem em `cores\` ficam ligados; os outros aparecem apagados ("core não instalado").
- Opções do RetroArch, para todos os cores: tela cheia (`-f`, ligada) e config extra (`--appendconfig`).

## 4. Achar emuladores

- **Procurar instalados** (botão, e uma vez na primeira abertura da tela): olha o primeiro nível de
  `C:\RetroArch-Win64`, `%ProgramFiles%`, `%LOCALAPPDATA%\Programs`, `%APPDATA%\RetroArch`,
  `steamapps\common\RetroArch` das bibliotecas Steam já conhecidas, e as pastas de ROMs (emulador portátil ao
  lado). Casa o nome do exe com a tabela. O que achar entra como emulador com os perfis prontos; o que já
  existe não é duplicado. As raízes entram por parâmetro (os testes usam pasta temporária).
- **Adicionar**: escolher um da lista (vem com os perfis prontos) ou "Outro" (perfil vazio) e apontar o exe.
- Nada é lido do registro.

## 5. Pastas de ROMs e varredura

- Adicionar jogos ganha a aba **ROMs**, ao lado de Programa (.exe): pasta, plataforma (achada pelo nome da
  pasta, ou "pelo nome de cada subpasta"), emulador (padrão da plataforma ou um perfil fixo) e quando procurar
  ROMs novas (**Ao abrir o launcher**, **Uma vez por dia**, **Só quando eu pedir**). A lista mostra o que vai
  entrar antes de adicionar.
- Configurações → Emuladores → **Pastas de ROMs**: as pastas salvas, editar, remover, "Varrer todas agora".
- Agenda: na abertura, varre as `startup` e as `daily` com `last_scan` de mais de 24 h; com o launcher aberto
  (bandeja), confere as `daily` a cada hora. Varredura em segundo plano, pelo `import_all` que já existe (a
  fonte Emulator lê todas as pastas).
- **Arquivo que vira jogo:** extensão aceita por algum perfil da plataforma (ligado ou não; sem nenhum, a
  tabela de extensões dos prontos). Ficam fora: `.bin`/`.img` citados por um `.cue` da pasta, discos listados
  por um `.m3u` da pasta (o `.m3u` vira o jogo) e saves/estados (`.srm`, `.sav`, `.state*`).
- Plataforma "pelo nome da subpasta": o nome passa por `platform::alias` (`psx` → PS1, `snes` → SNES).
  Ganha apelidos novos: `megadrive`, `md`, `sms`, `gg`, `pce`, `tg16`, `ngp`, `ws`, `vb`, `2600`, `32x`,
  `segacd`, `3do`, `msx`, `coleco`.
- **O jogo:** `source = Emulator`; `source_id` = 16 hex do blake3 do caminho da ROM em minúsculas; `name` = o
  nome do arquivo sem extensão e sem os `(…)` e `[…]` do fim (`Chrono Trigger (USA) [!]` → `Chrono Trigger`);
  `install_dir` = a pasta da ROM; `launch` = `Emulator { rom, profile: o fixo da pasta ou None }`. ROM que sumiu
  vira "não instalado", como nas lojas.

## 6. Plataformas

Configurações → Emuladores → **Plataformas**: cada plataforma com jogos ou perfis, quantos jogos tem e o
perfil padrão (menu com os perfis ligados que aceitam a plataforma). Sem padrão escolhido, vale o primeiro
perfil ligado da plataforma, na ordem: standalone, depois core recomendado.

## 7. Arte e metadados

- A fila de metadados que já existe roda para os jogos novos, como para os outros.
- **IGDB:** a busca recebe a plataforma do jogo e prefere os resultados dela (evita o `Doom` de PC num `Doom`
  de SNES). Sem resultado na plataforma, o melhor por nome, como hoje.
- **SteamGridDB:** pelo nome, como nos jogos manuais.
- Capas do libretro-thumbnails e do ScreenScraper ficam para o Plano 16.

## 8. Conquistas do RetroAchievements

- **Credenciais:** a usuária digita usuário e chave da Web API (retroachievements.org → Settings → Keys) em
  Configurações → Chaves. Ficam no `Credentials`: `retroachievements.user` e `retroachievements.key`. Nenhum
  log registra a chave.
- **Fonte:** `RetroAchievements: AchievementSource`, `name() = "retroachievements"`, `handles()` = jogo da fonte
  Emulator com usuário e chave. `Http` comum, 250 ms entre pedidos.
- **Achar o jogo:** pelo hash da ROM, como o RA. Sistemas de cartucho: MD5 do arquivo; NES sem o cabeçalho
  iNES de 16 bytes; SNES sem o cabeçalho de 512 bytes quando existe; N64 convertido para a ordem `.z64`; dentro
  de `.zip`, o primeiro arquivo com extensão aceita. `API_GetGameList.php?i=<console>&h=1` uma vez por console
  e execução; o id achado fica em `settings` (`game.<id>.ra_game`).
- **Conquistas:** `API_GetGameInfoAndUserProgress.php?g=<id>&u=<usuário>` → `AchievementSet`: `api_name` = id da
  conquista; ícones `media.retroachievements.org/Badge/<BadgeName>.png` e `_lock.png`; raridade =
  `NumAwarded / NumDistinctPlayers × 100`; desbloqueio = `DateEarnedHardcore` ou `DateEarned` (UTC).
- Hash desconhecido no RA: `Ok(None)`. Rede ou chave recusada: `Err`, e o Core mantém o que estava salvo.
- **Sistemas de disco** (PS1, PS2, PSP, GameCube, Saturn, Sega CD, Dreamcast): o hash do RA lê setores do disco.
  Ficam sem conquistas nesta etapa; um plano futuro pode usar o `rcheevos`.

## 9. Interface

- **Configurações → Emuladores**: uma linha com "Configurar emuladores", que abre a página própria (como a
  das Configurações, no lugar da biblioteca) com as abas **Emuladores**, **Plataformas** e **Pastas de ROMs**
  do mockup. Cada emulador mostra o ícone do próprio exe (pelo `Thumbnailer` do shell, guardado na pasta de
  mídia); sem exe achado, as iniciais no lugar. Emuladores: lista à esquerda, à direita o exe e os perfis (abrem para editar; "Como vai abrir"
  mostra a linha montada com uma ROM de exemplo; "Voltar ao pronto", "Duplicar perfil", "+ Perfil próprio").
- **Adicionar jogos**: abas Programa (.exe) e ROMs (seção 5).
- **Editar jogo → Ações**: tipo novo "Emulador", com emulador, perfil e argumentos extras.
- **Jogar**: sem mudança; a seta já lista as ações.
- **Configurações → Chaves**: usuário e chave do RetroAchievements.
- Fonte "Emuladores" nos filtros e na boas-vindas (passo das lojas: "Emuladores e ROMs" abre a aba ROMs).
- Textos em pt-BR e en; guia (`docs/guide/GUIA.md` e `GUIDE.md`) com seção nova.

## 10. Testes

Fixtures em pasta temporária; nada de rede real, registro ou pastas da usuária.

- Prontos: todo perfil tem plataforma, extensões e `{rom}`; RetroArch gera perfis só dos dlls presentes.
- Procurar instalados: acha numa raiz falsa, não duplica.
- Varredura: plataforma pela pasta e pela subpasta; `.cue` esconde `.bin`; `.m3u` esconde discos; saves fora;
  nome limpo; pasta fixa × padrão.
- Agenda: `startup`, `daily` com e sem 24 h, `manual`.
- Lançamento: `LaunchSpec::Emulator` → `Exe` com variáveis trocadas; perfil da pasta × padrão × ação; troca do
  padrão vale sem reimportar; `no_emulator`.
- Migração e `reconcile` com a coluna `platform`; `resolve` usa a plataforma da importação.
- Hash RA: NES com e sem cabeçalho, SNES 512, N64 `.v64` → `.z64`, `.zip`.
- `RetroAchievements::fetch` com servidor HTTP local: achado, desconhecido, chave recusada.
- vitest: página de emuladores (lista, perfil, troca de padrão), aba ROMs, ação Emulador, campos de chave.

## Fora deste plano

Hash RA de sistemas de disco; "escolher o perfil ao jogar" numa mesma ação (várias ações cobrem); tela
cheia para configurar emuladores (a TV só joga); libretro-thumbnails e ScreenScraper; estados salvos pelo
launcher; baixar cores ou emuladores pelo launcher.
