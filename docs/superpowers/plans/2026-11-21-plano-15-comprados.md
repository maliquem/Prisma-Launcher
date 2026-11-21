# Plano 15 · Jogos comprados e não instalados — plano de implementação

Spec: `docs/superpowers/specs/2026-11-21-plano-15-comprados-design.md`. Pesquisa das APIs:
`docs/research/2026-11-21-lojas-apis.md`. Todo build/teste Rust pela fila:
`pwsh -NoProfile -File ~/.claude/scripts/fila-build.ps1 -Nome plano-15 cargo test -j 2 -p launcher-core ...`.

## Tarefa 1 · Base do banco e do `Http`

- `library/migrations.rs`: `V15` cria `store_links(source, source_id, extra)`; `SCHEMA_VERSION = 15`. (Os planos 16–18
  também mexem aqui: quem juntar renumera.)
- `library/games.rs`: `Games::add_owned(db, clock, source, &[OwnedGame])` (insere só o que não existe) e
  `StoreLinks::{set_many, get}`.
- `metadata/http.rs`: `post_form` (formulário, cabeçalhos livres) e `post_json`.
- Testes: `add_owned` insere / não toca existente / depois `reconcile` volta `installed = 1` na mesma linha;
  `store_links` ida e volta; migração de um banco V14.

## Tarefa 2 · `stores/` (núcleo)

- `stores/mod.rs`: `OwnedGame`, `Owned { games, links }`, `StoreError` + `code()`, `install_uri`, `StoreId` (Epic, Gog).
- `stores/steam.rs`: `SteamOwned` (`GetOwnedGames`); `private_profile` quando falta `games`; sem chave/conta =
  `NotConnected`.
- `stores/epic.rs`: `EpicStore` (login por código, refresh com trava, sessão no cofre `epic.session`, biblioteca com
  cursor, catálogo por namespace, filtro de DLC/`ue`), `EpicAchievements` (`AchievementSource`).
- `stores/gog.rs`: `GogStore` (login, refresh, `owned` + `products/{id}` só dos ids novos), `GogAchievements`.
- Testes de integração em `crates/launcher-core/tests/stores_*.rs` com `wiremock` (sem rede real).

## Tarefa 3 · `Core`

- `lib.rs`: constrói as lojas, registra `EpicAchievements`/`GogAchievements`; `refresh_stores()`,
  `store_status()`, `store_login(store, code)`, `store_logout(store)`, `install_game(id)`; eventos
  `StoresStarted`, `StoresFinished { added }`, `StoreFailed { store, code }`; `stores.last_run` em `settings` e
  `refresh_stores_if_due()` (6 h) chamado depois da importação inicial.
- Testes em `core_tests.rs`/`tests/`: uma loja falhando não para as outras, `LibraryChanged` só se entrou jogo,
  `install_game` recusa jogo instalado e fonte sem URI, `Shell` falso recebe a URI certa.

## Tarefa 4 · Tauri

- `src-tauri/src/store_login.rs`: abre a janela `store-login` (`WebviewUrl::External`), `on_navigation` captura o
  código (GOG: `on_login_success?...code=`; Epic: script de inicialização navega para `prisma.invalid/epic?code=`),
  cancela a navegação, fecha a janela e chama `core.store_login`. Janela fechada sem código: nada acontece.
- Comandos: `store_status`, `store_login_begin`, `store_logout`, `refresh_stores`, `install_game`; registrados em
  `lib.rs`; `refresh_stores_if_due` no arranque.
- Capacidades: nenhuma nova para a janela externa (sem IPC); conferir `capabilities/*.json`.

## Tarefa 5 · Interface

- `src/data/types.ts`, `api.ts`, `queries.ts`, `events.ts`: tipos `StoreStatus`, chamadas e invalidação com os eventos.
- `src/desktop/settings/Stores.tsx` (grupo **Lojas** em Integrações) + testes vitest; `useConfirm` não é usado (Sair
  é reversível).
- `src/desktop/game/ActionRow.tsx`: **Instalar** quando `!installed` e a fonte é Steam/Epic/GOG.
- `i18n` PT e EN (`settings.stores.*`, `page.install*`); `errorText` aprende os códigos novos.
- Checklist da seção 3 do guia: tokens, `Button`, estados (carregando/vazio/erro/desabilitado), Tab/foco, PT e EN
  na janela mínima, reduced motion.

## Tarefa 6 · Manuais e guia

- Os dois manuais (PT e EN, com e sem imagens) ganham a seção; `docs/design/GUIA_DESIGN.md` seção 2 ganha uma
  linha para as Lojas nas Configurações; roteiro manual `docs/manual/…` com a conta real da usuária (o que confirma
  as APIs não oficiais).

## Tarefa 7 · Revisão

`/ponytail:ponytail-review`; corrigir tudo; `cargo test -j 2 --workspace`, `npm test`, `npm run build`,
`cargo clippy`; commits em português por tarefa; relatório com as pastas criadas.
