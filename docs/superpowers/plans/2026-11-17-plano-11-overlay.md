# Plano 11 · Overlay: tarefas

Spec: `../specs/2026-11-17-plano-11-overlay-design.md`. Mock: `../specs/assets/2026-11-17-plano-11-overlay-mock.html`.
Build e testes com `-j 2`; saída longa em arquivo.

## Núcleo (crates/launcher-core)

1. **Toque no Guia** (`overlay/tap.rs`): `TapDetector::feed(held, now) -> bool`, verdadeiro só ao soltar antes de
   400 ms. Testes com instantes falsos: toque, segurar, soltar sem apertar.
2. **DirectX 9** (`overlay/gfx.rs`): `classify(modules) -> Option<&'static str>` (`d3d9.dll` sem `d3d11`/`d3d12` =
   `dx9`) e, no Windows, `modules_of(pid)` pelo ToolHelp. Testes do classificador.
3. **Migração V12**: `games.graphics_api TEXT`; `Db::set_graphics_api`/campo `graphics_api` em `Game`. Teste em
   banco na memória.
4. **Overlay da Steam** (`overlay/steam_overlay.rs`): edição cirúrgica do `localconfig.vdf` (só o valor de
   `OverlayAppEnable` do app, criando chave/bloco se faltar), `disable(...)` grava o diário e o 0, `restore(...)`
   devolve o valor de antes (ou tira a chave) e apaga o diário. Testes em pasta temporária: chave presente, ausente,
   app ausente, diário sobrevive, restaurar duas vezes não faz nada.
5. **Regras do overlay** (`overlay/mod.rs`): `overlay_games` (lista de ids na tabela `settings`), `is_on(game)`.

## Tauri (src-tauri)

6. **Win32** (`src-tauri/src/overlay_win.rs`): janela principal do pid (EnumWindows), monitor dela, primeiro plano
   (pid), `SetForegroundWindow`, `SHQueryUserNotificationState`, foto do monitor (GDI, reduzida, JPEG na pasta de
   cache) para o fundo borrado.
7. **Janela e estado** (`src-tauri/src/overlay.rs`): janela `overlay` (transparente, sem borda, sempre no topo, sem
   barra de tarefas), abrir/fechar com foco de volta, `navegador` sem capacidades, sessão atual (jogo, pid, overlay
   ligado), toque no Guia e `Ctrl+Shift+O` (plugin global-shortcut só durante o jogo), DX9 10 s depois de abrir,
   aviso de tela cheia exclusiva ao fechar o jogo, diário da Steam no lançamento e ao ver a Steam fechada.
   Comandos: `overlay_state`, `overlay_close`, `overlay_browser`, `overlay_browser_close`.

## Interface (src)

8. **Dados**: `src/data/overlay.ts` (comandos, eventos `overlay-open`/`overlay-close`, `useOverlayGames`).
9. **Janela do overlay** (`src/overlay/`): `pickRoot("overlay")`; barra de cima, abas Principal, Social, Prisma,
   Conquistas, Capturas, Navegador com volta; modo mouse/controle pela última entrada; foco espacial com o
   controle; animação 260/180 ms com o quadro borrado; B/Esc/fundo fecham. Principal com os blocos do mock;
   Prisma reaproveita a `PrismaBar`; Social, Conquistas e Capturas reaproveitam os componentes do desktop.
10. **Página do jogo**: toggle "Overlay do launcher" no desktop (PrismaBar/ações) e na TV (`GameOptions`), avisos
    de janela/borderless, Fullscreenizer ("Ligar os dois") e DX9.
11. **Testes TS**: `pickRoot`, abas com volta, modo de entrada, Prisma some sem o Prisma, blocos chamam o
    `prismaSet` certo, toggle e avisos.

## Fechamento

12. Manuais `docs/guide/GUIA.md` e `GUIDE.md`, seção "Overlay".
13. `tsc`, `vitest`, `cargo test -j 2`; lista do que conferir no app.
