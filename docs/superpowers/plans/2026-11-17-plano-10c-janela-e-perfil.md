# Plano 10C — Janela de Amigos e perfil

**Spec:** `docs/superpowers/specs/2026-11-17-plano-10c-janela-e-perfil-design.md`

Regras de sempre: testes sem rede real (iroh `RelayChoice::Disabled`), `-j 2`, textos em `pt-BR.json` com inglês do
`tradutor`, sem push nem merge.

## Tarefa 1 — Perfil no crate
- `proto.rs`: `Status` com `Busy` e `Invisible` (+ `Default = Online`); `Presence` com `note` e `name` em `serde(default)`.
- `service.rs`: `PresenceView { status, note }`; `SocialConfig { status, note, avatar }`; `set_status`, `set_idle`,
  `set_name` (async, manda a presença), `set_avatar(Option<String>) -> Result`; envio de `Frame::Avatar` uma vez por
  amigo por sessão; recebimento de `Avatar`, nome novo na `Presence` e `Invisible` = offline com fila entregue.
- `store.rs`: `Friend.avatar` em base64 no JSON.
- Testes: `invisible_shows_offline_but_gets_messages`, `idle_turns_online_into_away`, `name_change_reaches_friend`,
  `avatar_reaches_friend_and_bad_png_is_dropped`, `busy_and_note_reach_friend`.

## Tarefa 2 — Tauri
- Configurações `social.status`, `social.note`, `social.avatar` pelo `social_settings_set`/`get`.
- Ocioso: laço de 30 s com `GetLastInputInfo` (feature `Win32_UI_Input_KeyboardAndMouse`), sem contar com jogo aberto.
- Janela `amigos`: `social_open_friends(conv)`, X esconde, posição/tamanho lembrados; `social_notice_open` abre a janela
  no desktop.

## Tarefa 3 — Desktop
- `windows.tsx` → `FriendsWindow` (QueryClient próprio, `useSocial`, `PushToTalk`, `FriendsPage`).
- `social-open-conv` entre janelas; o `Shell` perde a página; o botão abre a janela.
- Perfil: cabeçalho + editor (`ProfileEditor`) com recorte da foto; nome sai de Configurações.
- Status/recado na lista e no cabeçalho da conversa; Ocupado silencia avisos.
- Testes vitest do editor, do status na lista e do botão.

## Tarefa 4 — Tela cheia
- Aba `friends` no Início; LB/RB troca de aba; Start continua abrindo Amigos.
- Status e recado pelo controle; nome pelo teclado.

## Tarefa 5 — Fecho
- Manual de teste (seção nova), revisão final (Opus), relatório.
