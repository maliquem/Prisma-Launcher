# Plano: melhorias, pendências e integração Prisma × Prisma Launcher

Serve para: corrigir quebras da ponte com o Prisma, fechar pendências e integrar Fases 4–5 em 7 partes independentes.
Estado (2026-12-05): Partes 1–6 e Fase 5 (`cap::FILES`, `3da09a1`/`e41724e`) concluídas em `plano-4-interface`; Parte 7 (docs/guias/pré-release) em andamento.
Próximo passo: concluir Parte 7 (§7), aguardar resposta de `maliquem-prisma` (§4 da spec) e alinhar bloqueios externos + merge/push com a usuária.

## 0. Decisões tomadas (decisão dela, 2026-12-01) e fluxo entre sessões

- D1 (`pc` em Saves): nome do PC editável no `prisma-link` (`SaveConfig { pc? }`), gravado no Prisma e refletido no Launcher.
- D2 (grupos no Social): criar UI para convidar/remover membro em grupo já criado (reaproveitando `social_invite_group`/`social_remove_from_group` com regra de dono).
- D3 (bandeja, Plano 20): implementar o menu de `2026-11-21-plano-20-menu-bandeja.md` (10 recentes com ícone + Favoritos + Lojas, mantendo ações úteis atuais).
- D4 (voz e idiomas): cancelamento de ruído e eco (NS + AEC) na voz entra agora na Parte 4; os 3 idiomas extras (ES, RU, ZH-CN) ficam para depois.
- Regra de execução (decisão dela, 2026-12-01): cada parte (1 a 7) roda em sessão nova via skill `conversations` (`CreateConversation`, `projectId`, este arquivo + seção).
- Commits por parte concluída:
  - Parte 1: `Prisma` `3cf1fae` | `Prisma Launcher` `ed0a30a` (`plano-4-interface`).
  - Parte 2: `Prisma` `7b816b8`, `551d176` | `Prisma Launcher` `66adbde`, `da59403`.
  - Parte 3: `Prisma` `9d0f253`, `e9ba9be` | `Prisma Launcher` `5c104a8`, `00a6fcb`.
  - Parte 4: `Prisma Launcher` `f75da3d`, `85ab2a2`.
  - Parte 5: `Prisma Launcher` `7ba006e`, `a39fbae`.
  - Parte 6 + Fase 5 (`cap::FILES`): `Prisma Launcher` `13b03f3`, `10ef5f4`, `3da09a1`, `e41724e` (`Prisma` `ca27c19`, rev em `Cargo.toml:27`).
- Conexão Social (decisão dela, 2026-12-01):
  - `crates/social/src/route.rs` detecta 8 VPNs (9 padrões de adaptador: ZeroTier, Tailscale, Radmin, Hamachi, WireGuard, NetBird, OpenVPN/`tap-windows` e SoftEther), prioriza direto/VPN antes do relé e bloqueia redes em `SocialSettings.tsx`.
  - `crates/social/src/node.rs` aceitava 1 relay `https://`; aprovados para a Parte 4: múltiplos relays/fallback, descoberta sem n0 (só ZeroTier/LAN via mDNS ou IP salvo) e nome da rede/VPN (`Via`) na UI.
- Alinhamento com o Prisma (decisão dela, 2026-12-01):
  - Toda mudança em `K:\src\Prisma` e em `prisma-link` vai via `ai-memory` (`memory_message_send` de `default`/`"Prisma Launcher"` para `default`/`"maliquem-prisma"`, conferir inbox com `memory_message_list`/`pop`).
  - Sessões do Launcher não editam `K:\src\Prisma` sem alinhamento prévio.
- Fluxo por parte: ler este arquivo → executar só a parte atribuída → `/analise` + testes na fila → atualizar o estado da parte e o topo → encerrar para abrir a sessão nova da parte seguinte.

## 1. Parte 1 — Quebras imediatas da ponte Prisma × Launcher (`Prisma` + `Prisma Launcher`)

- Estado: concluída em 2026-12-01 (`Prisma` `bed30e3`, `3cf1fae`; `Prisma Launcher` em `plano-4-interface`; conferida com `cargo test`, `npm test` e capturas visuais desktop/TV em PT-BR e EN).
- Instalador do Prisma: remover trava `MAJOR = "1"` em `crates/launcher-core/src/prisma_download.rs:20,38-46` (Prisma já está em `v2.4.0`; manter ECDSA P-256 + SHA-256 + `MZ`; compatibilidade segue em `PROTOCOL = 1` do `Hello`). Teste unitário com tag `v2.4.0`.
- `funcs_off` real (Prisma `aed6b64`): em `K:\src\Prisma\crates\prisma-link\src\lib.rs`, adicionar `fail::DISABLED` (≠ `fail::NOT_SUPPORTED` = Steam ausente); em `K:\src\Prisma\src\link.rs`, alinhar `caps_with` com `funcs_off` e responder `fail::DISABLED` com Backup desligado.
- Aba Saves no Launcher: tratar `disabled` (e ausência de `cap::SAVES` por função desligada) em `src/data/savesBridge.ts`, `src/desktop/saves/parts.tsx` e `src/tv/screens/Saves.tsx` (linhas originais da Parte 1; `savesBridge.ts` refatorado na Parte 3).
- Nome do PC em Saves (D1): adicionar `pc: Option<String>` em `Request::SaveConfig` (`prisma-link`), persistir em `K:\src\Prisma\src\backup\saves.rs` e ligar `savesBridge.ts` (Desktop `SavesSettings.tsx` e TV `Settings.tsx`).
- Páginas na ponte: ligar `Page::GameProfile` → `Page::Games` e adicionar `Page::Backup` e `Page::Shaders` em `prisma-link` e `K:\src\Prisma\src\link.rs` (`:467-483` na época); remover shortcut de `savesBridge.ts`.
- Atualizar `rev` de `prisma-link` em `crates/launcher-core/Cargo.toml:27` após commit no Prisma (apontando para `file:///K:/src/Prisma` na rev `3cf1fae` via `# shortcut:` enquanto `K:\src\Prisma` aguarda `git push` para voltar ao URL do GitHub).
- Verificação: `cargo test` nos dois repos (pela fila), `npm test`, teste com Backup desligado no Prisma e mock de release `v2.4.0`.

## 2. Parte 2 — Aproveitar recursos já expostos no `prisma-link` (`Prisma` + `Prisma Launcher`)

- Estado: concluída em 2026-12-01 (`Prisma` `7b816b8`, `551d176`; `Prisma Launcher` `66adbde`, `da59403`; `prisma-link` apontou via `# shortcut:` para `file:///K:/src/Prisma` na rev `551d176` até o push do Prisma).
- Verificação (Parte 2): `cargo test --workspace` (910 ok, 0 falhas, 4 ignorados), `npx tsc --noEmit`, `npm test` (116 arquivos / 993 testes) e inspeção visual em Desktop, Overlay e TV (PT-BR e EN).
- `cap::GAMES` (`Request::Games`): enviar lista de jogos instalados das lojas a partir de `launcher-core` em lotes `< MAX_FRAME` após scan/mudança da biblioteca para alimentar `K:\src\Prisma\src\games.rs`.
- `cap::SOUND_EQ`: ler `eq_profiles` e `eq_profile` em `crates/launcher-core/src/prisma.rs:586` (hoje descartados por `..`), expor em `GameOptions` e na UI (Desktop `PrismaBar`, Overlay `PrismaPanel`, TV `GameOptions`).
- Estado de gravação ao vivo: adicionar `recording: bool` (e alvo) em `Reply::Options` no `prisma-link`/`Prisma/src/link.rs`; remover `useState(false)` local em `src/desktop/game/PrismaBar.tsx:276` e liberar gravação só do jogo (`cap::RECORD_WINDOW`) em `src/overlay/HomePanel.tsx:89`.
- Descoberta multi-PC de saves: adicionar `Request::SaveGames` / `Reply::SaveGames` em `prisma-link` + `K:\src\Prisma\src\backup\saves.rs` listando jogos/emuladores já presentes no Drive para um 2º PC descobrir sem religar um por um.
- Controles ao vivo (`cap::CONTROLLERS`, `PadBridge`, `PadMap`, `PadStop`, `Keyboard`): mostrar bateria/conexão/Hz no cabeçalho da TV e do Overlay e expor alternâncias rápidas.
- `LaunchGame` com `working_dir` opcional (`crates/launcher-core/src/lib.rs:2674`) e checagem de cap específica por `OptionValue` em `crates/launcher-core/src/prisma.rs:635-642`.
- Verificação: testes de protocolo em `prisma-link`, `cargo test` (fila), `npm test`.

## 3. Parte 3 — Orquestração de saves no Rust e fim do polling da ponte (`Prisma Launcher`)

- Estado: concluída em 2026-12-01 (`Prisma` `9d0f253`, `e9ba9be`; `Prisma Launcher` `5c104a8`, `00a6fcb` em `plano-4-interface`; `prisma-link` apontou via `# shortcut:` para `file:///K:/src/Prisma` na rev `e9ba9be` até o push do Prisma; revisado com `/analise`).
- Verificação (Parte 3): `cargo test --workspace` (915 ok, 0 falhas, 4 ignorados), `npx tsc --noEmit`, `npm test` (115 arquivos / 969 testes) e `npm run build` com `dist/assets/*.js` limpo de `savesSample`.
- Mover orquestração de `saves.launcher` de `src/data/savesBridge.ts` / `src/desktop/grid/useLaunch.ts` para `crates/launcher-core` (ligada a `Core::launch_game` e `launch/tracker.rs`):
  - Resolve atalho a frio `prisma-launcher://play/<id>` sem sync/backup (`src-tauri/src/commands.rs:591`).
  - Resolve `openedOutside` em jogos agrupados de múltiplas lojas (`src/desktop/grid/useLaunch.ts:73-77`).
  - Resolve `steam_appid` quando Steam é loja secundária da entrada (`src/data/savesBridge.ts:197`).
  - Elimina corridas de gravação multi-WebView em `settings["saves.launcher"]`.
- Remover `src/data/savesSample.ts` do bundle de produção (manter só em testes se ainda usado).
- Eliminar polling de 1,5 s com 3 RPCs sequenciais (`src/data/queries.ts:115-121`, `crates/launcher-core/src/prisma.rs:521-621`): usar `Request::Watch` + `Reply::OptionsChanged` + `rev`, cacheando `PowerPlans`/`PadProfiles` até mudança/reconexão.
- Trocar scan linear de `Games::list` em `game_with_exe` (`crates/launcher-core/src/lib.rs:434-441`) por índice exe → `game_id[]` e estreitar invalidação em `src/data/events.ts:114-116` para `[...keys.prismaOptions, gameId]`.
- Evitar bloqueio de `LauncherGuide`/`GameStarted` na thread única de `prisma-bridge` durante chamadas lentas (`SaveSlots`, `ShareInvite`): transformar `SaveSlots` em `SaveJob` assíncrono no Prisma ou usar timeout/canal separado sem derrubar o pipe principal.
- Verificação: testes unitários em `launcher-core` cobrindo launch a frio, jogo agrupado Steam secundária e reconexão do pipe; `npm test`.

## 4. Parte 4 — Auditoria pendente (27/11), confiabilidade e Social/Voz (`Prisma Launcher`)

- Estado: concluída em 2026-12-01 (`f75da3d`, `85ab2a2` em `plano-4-interface`; revisada com `/analise`; pendente só teste manual de PTT sem foco e áudio com ruído/eco entre 2 PCs).
- Verificação (Parte 4):
  - `cargo test -p social --features voz` (125 ok), `cargo test -p launcher-core --lib` (645 ok, 3 ignorados + `powershell_reads_body_env_and_exit_code` 1 ok) e `cargo test -p prisma-launcher` (43 ok).
  - `npx tsc --noEmit`, `npm test` (977 ok), `vite build` e inspeção visual Desktop/TV PT-BR/EN.
- Fechar os 3 itens abertos de `docs/auditoria-2026-11-27/ponytail-audit.md`:
  - #5: trocar `powershell.exe -Command -` em `crates/launcher-core/src/launch/scripts.rs` (`PowerShellRunner::run`) por `-EncodedCommand` (UTF-16LE base64) ou `.ps1` temporário (`-File`) + teste real de bloco com linha em branco.
  - #8 (D2): criar UI de gestão de membros em grupo já criado (convidar amigos e remover membro se dono), conectando `social_invite_group`/`social_remove_from_group` (`src-tauri/src/social.rs`, `src/data/social/api.ts`) com checklist do `GUIA_DESIGN.md`.
  - #17: envolver `backfill_palettes` (`crates/launcher-core/src/lib.rs:2361`) em transação única SQLite.
- Social/Rust:
  - Trocar `.lock().unwrap()` em `src-tauri/src/social.rs`, `crates/social/src/route.rs` e demais arquivos de `crates/social/` por `.unwrap_or_else(|e| e.into_inner())`.
  - Abortar task de polling `TauriPrisma::arm_for_game` (`src-tauri/src/social.rs:201-230`) ao cancelar/trocar convite ou fechar jogo; mover limite de 8 membros de `src/social/NewGroup.tsx:12` para `crates/social`.
- Push-to-Talk global: tirar dependência de foco de janela em `src/social/voice/usePushToTalk.ts:10` usando hook/atalho global no Rust para funcionar com o jogo em foco.
- Cancelamento de ruído e eco na voz (D4): implementar supressão de ruído (NS, ex.: `nnnoiseless` / RNNoise) e cancelamento de eco (AEC, ex.: `aec3` em Rust puro ou processamento WASAPI) compiláveis em MSVC, com opção nas Configurações de Voz.
- Social UI (`docs/design/GUIA_DESIGN.md:532-533`): banner offline "Sem conexão / Tentar agora" e arte do jogo do próprio usuário no tile de voz.
- Conexão Social (relays e VPNs, decisão dela 2026-12-01):
  - Aceitar lista de relays/fallback (além de 1 URL em `social.relay`) e adicionar descoberta sem `n0` (modo só ZeroTier/LAN via mDNS/descoberta local ou IP salvo).
  - Expor o nome da rede/VPN (`Via`: Direto/LAN, nome da VPN como ZeroTier, ou Relé) na UI de status do amigo.
- Verificação: `cargo test` (fila), `npm test`, conferência visual das telas de grupo/voz por subagente, teste manual de PTT sem foco e áudio com ruído/eco.

## 5. Parte 5 — Paridade TV × Desktop × Overlay e Guia de Design (`Prisma Launcher`)

- Estado: concluída em 2026-12-01 (`7ba006e`, `a39fbae` em `plano-4-interface`; revisada com `/analise`).
- Verificação (Parte 5): `npx tsc --noEmit`, `npm test` (116 arquivos / 995 testes, incl. `transitions.test.ts` e `i18n.test.ts`), `npm run build` e conferência visual Desktop (`1024×640` e `1440×900`, claro/escuro), Overlay e TV (`1280×720` e `1920×1080`) em PT-BR e EN.
- Extrair módulo compartilhado `src/data/prismaOptions.ts` (`FPS`, volumes, modos HDR, EQ, mapeamento de caps e dispositivo padrão) consumido por `PrismaBar.tsx`, `PrismaPanel.tsx` e `tv/screens/GameOptions.tsx`.
- TV `src/tv/screens/GameOptions.tsx`: incluir `{ value: "", label: t("prisma.deviceDefault") }` na Saída de Áudio (`:261-270`) e adicionar Entrada de Áudio, Equalizador, Plano de Energia, Perfil de Controle e Replay/Salvar Replay.
- TV `src/tv/screens/Saves.tsx` e `Settings.tsx`: alinhar teto de slots `1–1000` (`Settings.tsx:127`), adicionar configuração por jogo (slots, pasta, modo Steam, desligar), seção de Emuladores (`EmuSaves`) e adicionar jogo manual.
- Fechar itens realmente abertos de `docs/design/GUIA_DESIGN.md` §4 (`.pill` no Social, 6 focáveis da TV, `<button>` em `PrismaBar.tsx`, `Row` sem `htmlFor`, literais `✕/●/○/⇧`, `LogoMotion.tsx`, `Achievements.tsx`) e limpar os já resolvidos (`overlay.css`).
- Verificação: `npx tsc`, `npm test` (inclui `transitions.test.ts` e `i18n.test.ts`) + conferência visual por subagente (`flash`/`flash_lite`) em PT/EN, janela 1024×640 e grande, TV e Overlay.

## 6. Parte 6 — Polimento de UX, Emuladores, Bandeja e Integração Futura (`Prisma Launcher`)

- Estado: concluída (2026-12-01; `Prisma Launcher` `13b03f3`, `10ef5f4` em `plano-4-interface`).
- Atalho do overlay ao vivo (concluído): `src-tauri/src/overlay.rs` (`sync_shortcut_with`, `set_shortcut_with`, `update_shortcut` + trava antes de ler `desired_shortcut`) e `src-tauri/src/commands.rs:set_setting` aplicam/removem o atalho global ao vivo sem reinício, mantendo o antigo se falhar.
- Persistência da ordenação (concluído): `src/desktop/LibraryContext.tsx` (`ui.library_sort`, fallback seguro em `parseSort` para `DEFAULT_SORT`), `src/desktop/TopBar.tsx` e `src/desktop/AdvancedSearch.tsx` mantêm ordenação escolhida separada dos overrides temporários (*Recentes*/listas).
- Dolphin Wii saves (concluído):
  - `crates/launcher-core/src/emulators/saves.rs` (`is_dolphin_user_dir`, `is_dolphin_save_rel`, `collect_dolphin_saves`, `is_existing_reparse_or_symlink`) + `crates/launcher-core/src/saves.rs` (`StageDir`, `sync_dolphin_back`).
  - Cobre `GC` e `Wii\title` excluindo `00000001`, `content`, `tmp`, `Cache`/`Config`/`Load`/`StateSaves`, temporários e junções/symlinks.
- Bandeja D3 (concluído; `docs/superpowers/plans/2026-11-21-plano-20-menu-bandeja.md` atualizado):
  - `src-tauri/src/tray.rs` monta até 10 recentes com `IconMenuItem` 32×32 (`media/cache.rs:icon_rgba`), submenus `Favoritos` e `Lojas` (`sources/clients.rs`), alternância de tela cheia (`tray_refresh` após `setFullscreen`), `Abrir`, `Status no Social`, `Configurações` e `Sair`.
  - Manuais PT/EN permanecem na Parte 7.
- Spec Fases 4 e 5 + Fase 5 implementada (`3da09a1`, `e41724e`):
  - `docs/superpowers/specs/2026-12-01-integracao-prisma-fases-4-5.md` documenta contratos verificados no Prisma (`3a4b2fb`, vigente em `ca27c19`) e convivência dos popups de Lembretes com TV/Overlay.
  - Pedidos dos 4 ganchos (§4) enviados via `ai-memory` (`01a246c9-bddf-7a80-ba63-4bc99e982768`) para `maliquem-prisma` (em `2026-12-05`: `pending`, inbox vazia).
  - Fase 5 (`cap::FILES`) integrada na ponte (`Cargo.toml:27` rev `ca27c19`, `prisma.rs`, `events.rs`, `commands.rs`).
  - Telas com `cap::FILES`: Desktop (`PrismaBar`, `FriendsPage`/`PrismaFilesPanel`), Overlay (`HomePanel`, aba Social) e TV (`Friends`, `Settings`), com build de teste em `target\release\prisma-launcher.exe`.
- Verificação (após `/analise` da Parte 6; antes da Parte 7):
  - `cargo test --workspace -- --test-threads=4` via fila (`launcher-core`: 776 ok / 4 ignorados; `prisma-launcher`: 47 ok; `social`: 125 ok; sem `--test-threads=4`, `-p social` teve timeouts pontuais de 5 s em testes locais de rede).
  - `npx tsc --noEmit` (ok), `npm test` (116 arquivos / 997 testes ok na Parte 6; reexecutado na Parte 7) e `npm run build` (503 ms via Vite/tsc).
  - Conferência interativa da bandeja/lojas/atalho global no Windows segue para teste manual da usuária.

## 7. Parte 7 — Higiene de planos/docs, pré-release e roteiros manuais

- Reconciliar docs pela skill `documento`:
  - Atualizar `2026-11-16-roteiro-planos.md`, `2026-11-17-plano-11-overlay-design.md` (Guia segurar 1 s / `Shift+Tab`), `docs/guide/GUIA.md` e `docs/guide/GUIDE.md` (limites de slots, bandeja, grupos e voz; consistência de Arquivos P2P e saves Wii).
  - Registrar no índice os recursos sem plano (Saves, Portátil/Mídia, uBOL, TV Browser, Social VPN/Vitrine) e rodar `python -I ~/.claude/scripts/indice-docs.py gerar`.
- Bloqueios externos pré-release (dependem da usuária):
  - Gerar chave de assinatura e preencher `plugins.updater.pubkey` (`src-tauri/tauri.conf.json:58`, `docs/RELEASE.md`).
  - Publicar `proxy/igdb-worker` e preencher `IGDB_PROXY_URL` (`crates/launcher-core/src/lib.rs:658`).
  - Publicar redirecionador `prismashare.github.io/c/#` (criar org `prismashare` no GitHub + rodar `tools/publish-share-page.ps1`, Prisma Fase 1). *(Decisão 2026-12-06: relay do Social mantém n0 público padrão para teste com aviso na UI.)*
  - Atualizar `recomp.json` nos repos externos de BoF4 e WA2 (Plano 14 Task 7).
- Roteiros manuais pendentes + limpeza final:
  - Conferir Gamepad IDs reais, contas reais Epic/GOG/Steam (`2026-11-21-roteiro-contas-reais-lojas.md`), envio real HLTB, Social 2 PCs (`2026-11-16-plano-10-teste-manual.md`), bandeja/lojas/atalho global e instalador NSIS + auto-update (`2026-11-16-plano-9-roteiro.md`).
  - Worktrees `.claude/worktrees/exciting-matsumoto-d5cda8` e `prisma-launcher-planos-15-18-facded` já não existem no disco; limpeza restante (builds/branches antigos) só após merge, `git push` e aprovação explícita da build pela usuária.

## Para depois (fora desta leva, decisão dela 2026-12-01)

- Idiomas extras `es.json`, `ru.json` e `zh-CN.json` em `src/data/i18n/` (espelhando o Prisma).
