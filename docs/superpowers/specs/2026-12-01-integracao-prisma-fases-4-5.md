# Spec: Integração Prisma Fases 4 (Lembretes) e 5 (`cap::FILES`) no Prisma Launcher

Serve para: definir onde `cap::FILES` (Fase 5) se encaixa no Launcher, como os popups de Lembretes (Fase 4) convivem com Overlay/TV e o que alinhar com `maliquem-prisma`.
Estado (2026-12-01): Prisma fechou Fases 4 e 5 em `master` (`3a4b2fb`); Launcher segue em `prisma-link` rev `e9ba9be` (`crates/launcher-core/Cargo.toml:28`); só especificação (sem código de UI nesta etapa).
Próximo passo: enviar os ganchos da seção 4 via `ai-memory` para `maliquem-prisma` antes de implementar a integração no Launcher.
Referências: `K:\src\Prisma\crates\prisma-link\src\lib.rs`, `K:\src\Prisma\crates\prisma-link\src\proto.rs`, `K:\src\Prisma\docs\PLANO_ARQUIVOS_P2P.md`, `K:\src\Prisma\src\stream\files.rs`, `K:\src\Prisma\src\reminders\notify.rs`.

## 1. Contrato verificado no Prisma (`3a4b2fb`)

- Capacidade nova em `prisma-link`: `cap::FILES = "files"` (anunciada quando `Page::Share` ligada em `funcs_off` e compilado com feature `stream`).
- Pedidos novos (`Request`): `FilesStatus`, `FilesSetActive { on }`, `FilesAdd { paths }`, `FilesRemove { id }`, `FilesDownload { peer_id, share_id, dest }`, `FilesCancel { transfer_id }`.
- Respostas e evento (`Reply`): `FilesStatus { active, peers: Vec<FilePeer>, transfers: Vec<FileTransfer> }` (truncado para caber em `MAX_FRAME` via `files_status_fitted`), `FileTransferStarted { transfer_id }`, `FilesChanged` (push via `Request::Watch`).
- Tipos: `FileItem { id, name, is_dir, bytes, file_count }`, `FilePeer { id, name, online, in_session, role, route, allowed, items }`, `FileTransfer { id, peer_id, share_id, name, upload, state, done_bytes, total_bytes, rate_bps, dest, error }`, `FileTransferState` (`Queued | Running | Done | Failed | Canceled | Unknown`).
- `FilesStatus.peers[0]` já traz o próprio PC (`id: "local"`, `role: "Este PC"`, `items: local_items`); em seguida vêm pares online, visitantes da sala de tela e pares offline de `aparelhos.tsv`.
- Lembretes (Fase 4, `src/reminders/notify.rs`): janelas Win32 em camadas `PrismaLembrete` (`WS_EX_TOPMOST` com `always_on_top || fse_priority`, `SW_SHOWNOACTIVATE` padrão, `AttachThreadInput` + `SetForegroundWindow` quando `fse_priority && is_fullscreen_active()`).
- Sem contrato em `prisma-link` hoje para Lembretes (não há `cap::REMINDERS`, nem eventos/pedidos de popup).

## 2. Encaixe futuro de `cap::FILES` no Prisma Launcher

- Ponte em `crates/launcher-core`:
  - Avançar `rev` de `prisma-link` em `crates/launcher-core/Cargo.toml:28` de `e9ba9be` para `3a4b2fb` (ou commit posterior alinhado).
  - Tratar `Reply::FilesChanged` em `flush_events` (`crates/launcher-core/src/prisma.rs:1578`) emitindo `CoreEvent::PrismaFilesChanged` para invalidar consultas sem polling.
  - Expor métodos `prisma_files_status`, `prisma_files_set_active`, `prisma_files_add`, `prisma_files_remove`, `prisma_files_download`, `prisma_files_cancel` + comandos Tauri equivalentes.
  - Limite conhecido: `aparelhos.tsv` do Prisma (pareamento de tela/arquivos) e amigos de `crates/social` (códigos/chats) são grafos separados; a UI não deve prometer envio direto para amigo do Social sem pareamento/sessão no Prisma.

| Superfície | Papel com `cap::FILES` | Observação de UX / restrição |
|---|---|---|
| Social (janela de Amigos) | Painel colapsável/aba "Arquivos P2P" quando `caps` tem `files`: ligar serviço, listar `"local"` + pares (`route`, `allowed`), adicionar/remover arquivos/pastas, baixar/cancelar | Usa diálogo nativo (`tauri-plugin-dialog`) para adicionar arquivos e escolher `dest` opcional; reutiliza fila de convite/sessão quando em chamada |
| Desktop (página do jogo / Barra do Prisma) | Indicador rápido de transferências ativas ou botão "Enviar arquivo na sessão" quando há sessão/pares online | Não duplicar árvore completa; abrir seção Arquivos do Social ou modal compacto |
| Overlay (em jogo) | Aba Social/Principal: mostrar transferências em curso (progresso, cancelar) e permitir baixar item compartilhado por participante da sessão para `dest` padrão | Sem diálogo modal do Windows por cima do jogo (não usar `pick` nativo dentro do jogo); controle apenas navega itens e aciona Baixar/Cancelar |
| TV (tela cheia) | Cartão na área Social/Configurações: ligar/desligar serviço e acompanhar/baixar/cancelar itens de pares para `dest` padrão | Sem seletor de arquivo desktop por padrão em controle; manter foco 100% em lista e botões A/B |

## 3. Convivência dos Lembretes (Fase 4) com Overlay e TV

| Cenário no Prisma | Conflito verificado no código | Mitigação / regra desejada |
|---|---|---|
| TV em tela cheia + Lembrete `fse_priority = true` | `is_fullscreen_active()` (`notify.rs:74-82`) testa `covers_monitor(fg)` e dá `true` para a janela TV do Launcher; `apply_z_order` chama `SetForegroundWindow` e rouba o foco da TV para popup que só responde ao mouse | Quando TV estiver aberta/em foco, não roubar foco via `AttachThreadInput`/`SetForegroundWindow`; manter toast discreto ou aviso no Launcher |
| Overlay em jogo + Lembrete `always_on_top = true` | `PrismaLembrete` usa `HWND_TOPMOST` nos 5 cantos (`NotifPos`); pode cobrir o Overlay ou `Toast` e não aceita clique/fechamento pelo controle no `overlay` | Evitar roubo de foco com Overlay aberto; idealmente encaminhar ou permitir Adiar/Concluir pelo controle |
| Som WASAPI dos Lembretes (`sound.rs`) | Toca em paralelo com áudio do jogo e voz do `crates/social` | Manter independente por padrão (alerta intencional), sem mutar chamada |

## 4. Ganchos extras para alinhar via `ai-memory` com `maliquem-prisma`

- `cap::FILES` — permissão por par: `stream::files::allow_peer(peer_id)` já existe em `K:\src\Prisma\src\stream\files.rs:54`, mas não tem `Request::FilesAllowPeer { peer_id }` em `prisma-link`; sem ele, par com `allowed == false` precisa ir ao Prisma (`Page::Share`).
- `cap::FILES` — pasta de destino: `Reply::FilesStatus` não informa `cfg.files_dest` nem há pedido para alterá-la pelo Launcher (hoje só `FilesDownload { dest: Some(...) }` sobrescreve por item).
- `cap::FILES` — listagem de subpastas (opcional): `ALPN_FILES` já tem `ListDir` -> `DirManifest` entre pares, mas `prisma-link` só expõe itens raiz em `FilePeer.items` e download do item inteiro.
- Lembretes × TV/Overlay — supressão de roubo de foco / espelhamento (opcional): alinhar se `Request::LauncherGuide` ganha campo (ex.: `tv_open: bool` / `suppress_fse: bool`) ou nova capacidade `cap::REMINDERS` para (a) suprimir `SetForegroundWindow` FSE quando TV/Overlay estiverem em uso e (b) opcionalmente espelhar notificação ativa com ações `Confirm`/`Snooze` pelo controle.
