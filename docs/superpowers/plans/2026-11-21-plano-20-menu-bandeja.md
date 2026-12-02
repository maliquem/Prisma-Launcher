# Plano 20: menu de botão direito no ícone da bandeja

Status: **implementado na Parte 6** (2026-12-01, decisão D3; ver `2026-12-01-plano-melhorias-e-integracao.md` §6; manuais PT/EN ficam para a Parte 7 conforme o plano).

**Objetivo:** o botão direito no ícone da bandeja abre um menu no estilo do Playnite, que hoje só tem "Abrir" e
"Sair". O menu deixa jogar os últimos jogos e os favoritos, ir para a tela cheia e abrir as lojas sem abrir a janela.

**Referência:** foto da bandeja do Playnite, enviada pela usuária. De cima para baixo ela tem:
1. os 10 últimos jogos, com ícone;
2. o submenu "Favorites";
3. "Open Playnite", "Switch to Fullscreen Mode" e o submenu "3rd Party Clients";
4. "Exit".

Os grupos são separados por linhas.

## Hoje

- `src-tauri/src/tray.rs`, em `create()`, monta o menu fixo "Abrir" e "Sair" com o texto em português direto no
  código. O clique esquerdo abre a janela.
- Para jogar, `commands::play_link` já chama `commands::launch_game(app, state, id, None)` sem a janela.
  O menu usa esse mesmo caminho.
- `--fullscreen` faz `lib.rs` emitir `enter-fullscreen`. O item de tela cheia usa esse mesmo evento, chamando
  `show_main()` antes.
- `LauncherCore::list_games()` traz `last_played`, `favorite` e `hidden`.

## O menu

1. **Últimos jogos:** até 10 jogos por `last_played`, do mais recente para o mais antigo.
   - Ficam de fora os ocultos e os que nunca foram jogados.
   - Cada item mostra o ícone do jogo, quando houver, e um clique joga.
2. **Favoritos ▸:** submenu com os favoritos que não estão ocultos, em ordem alfabética, até 20.
   - Sem favoritos, o item aparece desativado.
3. Separador.
4. **Abrir Prisma Launcher:** faz o mesmo que o clique esquerdo.
5. **Mudar para tela cheia:** chama `show_main()` e emite `enter-fullscreen`. Quando a tela cheia já está aberta, o
   item vira **Sair da tela cheia**.
6. **Lojas ▸:** abre o cliente de cada loja instalada no PC (Steam, GOG Galaxy, Epic, Xbox, EA, Ubisoft, Battle.net).
   - Só aparecem os clientes que existem no PC.
   - Os caminhos vêm do que `sources/` já detecta.
7. Separador.
8. **Sair:** igual ao de hoje, salvando os amigos antes.

Ideias a mais, que a usuária decide antes de implementar:
- **Jogando agora: <jogo> › Encerrar**, que aparece só durante uma sessão e usa `launch::kill_tree`.
- **Amigos**, que abre a janela de Amigos.

## Regras

- **Jogo em várias lojas sem loja padrão** (item 10 do Plano 19): o clique abre a janela com a escolha da loja, em vez
  de escolher sozinho.
- **O menu é refeito com `tray.set_menu()`** quando:
  - um jogo é aberto ou fechado (muda `last_played`);
  - um favorito ou um jogo oculto muda;
  - uma importação termina;
  - o idioma muda.
- **Os textos seguem o idioma do launcher** (PT/EN), não mais fixos em português.
- **Ícones:**
  - usar `IconMenuItem` com a imagem do jogo que já está no cache de mídia, reduzida para 32 px;
  - conferir se `tauri` tem a feature `image-png` ou `image-ico` antes de usar `Image::from_path`;
  - se o ícone falhar, o jogo entra no menu sem ícone e não quebra o menu.

## Tarefas

1. **Modelo do menu (concluída):** `menu_nodes` em `src-tauri/src/tray.rs` com testes cobrindo até 10 recentes (ocultos, desinstalados e nunca jogados fora), escaping de `&`, `Favoritos` alfabético até 20 e desativado quando vazio, submenu `Lojas`, alternância `Tela cheia`/`Sair da tela cheia`, `Status no Social`, `Configurações`, `Sair` e textos PT/EN.
2. **Montar o menu Tauri (concluída):** `build_item`/`build_menu` usa `IconMenuItem` (32×32 RGBA via `launcher_core::media::icon_rgba`, sem quebrar se faltar/falhar), `MenuItem`, `CheckMenuItem`, `Submenu` e `PredefinedMenuItem::separator`; `on_menu` trata `play:<id>`, `store:<loja>`, `open`, `fullscreen` (`enter-fullscreen`/`exit-fullscreen` + `src/data/screenMode.tsx`), `status:<st>`, `settings` e `quit`.
3. **Refazer o menu (concluída):** `tray::refresh` roda nos eventos de sessão/biblioteca, troca de idioma (`set_setting`), `set_favorite`, `set_hidden`, editar/juntar/separar jogo, status social e hover no ícone (`TrayIconEvent::Enter`).
4. **Lojas ▸ (concluída):** `crates/launcher-core/src/sources/clients.rs` (`detect_clients`, `Core::store_clients`, `Core::open_store_client`) detecta Steam, GOG Galaxy, Epic Games, Xbox, EA App, Ubisoft Connect e Battle.net e abre o cliente detectado.
5. **Manuais PT/EN (pendente da Parte 7):** atualização da seção da bandeja em `docs/guide/GUIA.md` e `docs/guide/GUIDE.md` agrupada na Parte 7 de `2026-12-01-plano-melhorias-e-integracao.md`.
6. **Conferência:** testes Rust e front pela fila na Parte 6.
