# Spec: Integração Prisma Fases 4 (Lembretes) e 5 (`cap::FILES`) no Prisma Launcher

Serve para: registrar o contrato verificado de `cap::FILES` (Fase 5) e Lembretes (Fase 4) do Prisma, o encaixe implementado no Launcher e os ganchos pendentes no `maliquem-prisma`.
Estado (2026-12-05): Fase 5 (`cap::FILES`) implementada no Launcher (`3da09a1`, `e41724e`, `prisma-link` `ca27c19`); pedido dos 4 ganchos (§4) enviado via `ai-memory` (`01a246c9-bddf-7a80-ba63-4bc99e982768`) ao `maliquem-prisma`, aguardando resposta.
Próximo passo: aguardar resposta de `maliquem-prisma` e aplicar ganchos opcionais da §4 (allow/dest/listdir/suprimir lembretes FSE) quando `prisma-link` avançar.
Referências: `K:\src\Prisma\crates\prisma-link\src\lib.rs`, `K:\src\Prisma\crates\prisma-link\src\proto.rs`, `K:\src\Prisma\docs\PLANO_ARQUIVOS_P2P.md`, `K:\src\Prisma\src\stream\files.rs`, `K:\src\Prisma\src\reminders\notify.rs`.

## 1. Contrato verificado no Prisma (`3a4b2fb`, vigente em `ca27c19`)

- Capacidade nova em `prisma-link`: `cap::FILES = "files"` (anunciada quando `Page::Share` ligada em `funcs_off` e compilado com feature `stream`).
- Pedidos novos (`Request`): `FilesStatus`, `FilesSetActive { on }`, `FilesAdd { paths }`, `FilesRemove { id }`, `FilesDownload { peer_id, share_id, dest }`, `FilesCancel { transfer_id }`.
- Respostas e evento (`Reply`): `FilesStatus { active, peers: Vec<FilePeer>, transfers: Vec<FileTransfer> }` (truncado para caber em `MAX_FRAME` via `files_status_fitted`), `FileTransferStarted { transfer_id }`, `FilesChanged` (push via `Request::Watch`).
- Tipos em `prisma-link`:
  - `FileItem { id, name, is_dir, bytes, file_count }` e `FilePeer { id, name, online, in_session, role, route, allowed, items }`.
  - `FileTransfer { id, peer_id, share_id, name, upload, state, done_bytes, total_bytes, rate_bps, dest, error }` e `FileTransferState` (`Queued | Running | Done | Failed | Canceled | Unknown`).
- `FilesStatus.peers[0]` já traz o próprio PC (`id: "local"`, `role: "Este PC"`, `items: local_items`); em seguida vêm pares online, visitantes da sala de tela e pares offline de `aparelhos.tsv`.
- Lembretes (Fase 4, `src/reminders/notify.rs`): janelas Win32 em camadas `PrismaLembrete` (`WS_EX_TOPMOST` com `always_on_top || fse_priority`, `SW_SHOWNOACTIVATE` padrão, `AttachThreadInput` + `SetForegroundWindow` quando `fse_priority && is_fullscreen_active()`).
- Sem contrato em `prisma-link` hoje para Lembretes (não há `cap::REMINDERS`, nem eventos/pedidos de popup).

## 2. Encaixe implementado de `cap::FILES` no Prisma Launcher (`3da09a1`, `e41724e`)

- Ponte em `crates/launcher-core`:
  - `prisma-link` em `crates/launcher-core/Cargo.toml:27` atualizado para rev `ca27c19` (`Prisma` v2.5.3; superando `e9ba9be` e `3a4b2fb`).
  - `flush_events` em `crates/launcher-core/src/prisma.rs:1766` trata `Reply::FilesChanged` emitindo `CoreEvent::PrismaFilesChanged` (`events.rs`).
  - `PrismaBridge` (`prisma.rs`), `LauncherCore` (`lib.rs`) e `src-tauri/src/commands.rs` expõem `prisma_files_status`, `prisma_files_set_active`, `prisma_files_add`, `prisma_files_remove`, `prisma_files_download` e `prisma_files_cancel`.
  - Limite conhecido: `aparelhos.tsv` do Prisma (pareamento de tela/arquivos) e amigos de `crates/social` (códigos/chats) são grafos separados; a UI não promete envio direto para amigo do Social sem pareamento/sessão no Prisma.

| Superfície | Papel implementado com `cap::FILES` | Observação de UX / restrição |
|---|---|---|
| Social (`FriendsPage` / `PrismaFilesPanel`) | Aba/painel "Arquivos P2P" disponível mesmo com Social desligado quando `caps` tem `files`: liga serviço, lista `"local"` + pares (`route`, `allowed`), adiciona/remove itens, escolhe pasta de destino, baixa e cancela | Usa diálogo nativo (`tauri-plugin-dialog`) para adicionar arquivos/pastas e escolher `dest` opcional; par bloqueado tem atalho para abrir o Compartilhar do Prisma |
| Desktop (`PrismaBar`) | Em **Compartilhar**: **Enviar arquivo** e **Arquivos P2P**, além de atalho rápido na barra quando há transferência em curso ou par online | Abre a visão de Arquivos sem duplicar árvore na barra |
| Overlay (`HomePanel` / `Social`) | Aba Principal traz cartão rápido só com transferências ativas (até 3, cancelar) ou itens baixáveis de pares online permitidos (até 4); aba Social embute `PrismaFilesPanel` sem diálogo nativo/pasta | Sem diálogo modal do Windows por cima do jogo; download vai para pasta padrão do Prisma |
| TV (`Friends` / `Settings`) | **Configurações > Prisma > Arquivos P2P** liga/desliga; **Amigos > Arquivos P2P** lista pares remotos e transferências ativas para baixar/cancelar no padrão do Prisma | Sem seletor de arquivo desktop nem item `"local"` por padrão em controle; foco 100% em lista e botões A/B |

## 3. Convivência dos Lembretes (Fase 4) com Overlay e TV

| Cenário no Prisma | Conflito verificado no código | Mitigação / regra desejada |
|---|---|---|
| TV em tela cheia + Lembrete `fse_priority = true` | `is_fullscreen_active()` (`notify.rs:74-82`) testa `covers_monitor(fg)` e dá `true` para a janela TV do Launcher; `apply_z_order` chama `SetForegroundWindow` e rouba o foco da TV para popup que só responde ao mouse | Quando TV estiver aberta/em foco, não roubar foco via `AttachThreadInput`/`SetForegroundWindow`; manter toast discreto ou aviso no Launcher |
| Overlay em jogo + Lembrete `always_on_top = true` | `PrismaLembrete` usa `HWND_TOPMOST` nos 5 cantos (`NotifPos`); pode cobrir o Overlay ou `Toast` e não aceita clique/fechamento pelo controle no `overlay` | Evitar roubo de foco com Overlay aberto; idealmente encaminhar ou permitir Adiar/Concluir pelo controle |
| Som WASAPI dos Lembretes (`sound.rs`) | Toca em paralelo com áudio do jogo e voz do `crates/social` | Manter independente por padrão (alerta intencional), sem mutar chamada |

## 4. Ganchos extras enviados via `ai-memory` para `maliquem-prisma`

- Mensagem `01a246c9-bddf-7a80-ba63-4bc99e982768` enviada de `default`/`"Prisma Launcher"` para `default`/`"maliquem-prisma"` (estado em 2026-12-05: `pending`, sem resposta ainda na caixa de entrada).
- `cap::FILES` — permissão por par: `stream::files::allow_peer(peer_id)` existe em `K:\src\Prisma\src\stream\files.rs:54`, sem `Request::FilesAllowPeer { peer_id }` em `prisma-link`; hoje par com `allowed == false` precisa liberar no Prisma (`Page::Share`).
- `cap::FILES` — pasta de destino: `Reply::FilesStatus` não informa `cfg.files_dest` nem há pedido para alterá-la pelo Launcher (hoje só `FilesDownload { dest: Some(...) }` sobrescreve por item).
- `cap::FILES` — listagem de subpastas (opcional): `ALPN_FILES` já tem `ListDir` -> `DirManifest`, mas `prisma-link` só expõe itens raiz em `FilePeer.items` e download do item inteiro.
- Lembretes × TV/Overlay — supressão de roubo de foco / espelhamento (opcional): alinhar `Request::LauncherGuide` (ex.: `tv_open` / `suppress_fse`) ou `cap::REMINDERS` para suprimir `SetForegroundWindow` FSE com TV/Overlay abertos e opcionalmente espelhar `Confirm`/`Snooze` no controle.
