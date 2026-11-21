# Plano 15 · Jogos comprados e não instalados — design

## Objetivo

Mostrar na biblioteca os jogos que a pessoa comprou na Steam, na Epic e na GOG e não instalou, marcados como
não instalados, com um botão que abre a loja para instalar. Incluir as conquistas da Epic e da GOG no modelo de
conquistas que já existe. Epic e GOG exigem login; a Steam usa a chave da Web API que as Configurações já têm.

## Decisões da usuária (2026-11-21)

1. **Lojas:** Steam, Epic e GOG. Xbox / Microsoft Store fica de fora (login da Microsoft em quatro etapas, sem
   client id público confirmado).
2. **Login:** janela do Prisma. Abre a página oficial da loja dentro do app; o Prisma pega o código do fim do
   fluxo e troca por token. A senha é digitada só na página da loja.
3. **Onde aparecem:** na biblioteca, junto dos outros, já marcados como não instalados (véu e ponto, que já
   existem). Na página do jogo, o botão vira **Instalar** e abre o app da loja.
4. **Quando atualiza:** ao abrir o app (no máximo uma vez a cada 6 h) e pelo botão **Atualizar lojas** nas
   Configurações.

## Como entra na biblioteca

A tabela `games` já tem `installed`. Um jogo comprado e não instalado é uma linha com `installed = 0` e
`(source, source_id)` iguais aos que a importação local usa quando o jogo for instalado:

- Steam: o `appid`. Epic: o `AppName` (é o `appName` da biblioteca da Epic). GOG: o `gameID` do registro (é o id do
  produto).

Assim, ao instalar, a importação local (`Games::reconcile`) acha a mesma linha, troca `launch` e volta
`installed = 1`, sem perder favoritos, metadados nem conquistas. Nada em `reconcile` muda.

`Games::add_owned(db, clock, source, &[OwnedGame])` é novo: insere só o que **não existe** (nunca mexe em
linha existente, instalada ou não) e devolve `OwnedReport { added: Vec<i64> }`. Não remove nada: jogo reembolsado
ou conta trocada deixa a linha; a pessoa oculta pela edição. Reembolso: nenhuma das três APIs que usamos
(Steam `GetOwnedGames`, Epic `library/api/public/items`, GOG `user/data/games`) tem campo de reembolso conhecido
na documentação do Legendary/gogdl e da Steam (sem chamada real). A loja só deixa de listar o jogo, e "sumiu da
lista" não prova reembolso: a lista da Epic é paginada com teto, a da GOG pode vir parcial (limite de pedidos) e
a Steam devolve vazio com perfil privado. Apagar por esse sinal perderia favoritos, notas e sessões, então não se
faz. Se a loja passar a informar o reembolso, tratar numa mudança à parte (ocultar a linha, nunca apagar).

`launch` da linha nova é a URI de instalar, para o `Game` não ficar sem lançamento válido:

| Loja | URI de instalar |
|------|-----------------|
| Steam | `steam://install/{appid}` |
| Epic | `com.epicgames.launcher://apps/{appName}?action=install` |
| GOG | `goggalaxy://openGameView/{id}` |

`install_uri(source, source_id) -> Option<String>` é uma função pura; o comando `install_game(id)` abre a URI pelo
`Shell::open_uri` e só aceita jogo com `installed = 0` das três lojas.

### O que é jogo

- **Steam:** `IPlayerService/GetOwnedGames/v1` (`include_appinfo=1&include_played_free_games=1`) devolve só jogos.
- **Epic:** itens da biblioteca com `sandboxType = PUBLIC`, cujo catálogo tem categoria `games` e **não** é DLC
  (`mainGameItem` ausente), nem `addons`, `mods` ou `digitalextras`. Namespace `ue` (Unreal/Fab) fica de fora.
- **GOG:** `embed.gog.com/user/data/games` dá os ids; o nome e o tipo vêm de `api.gog.com/products/{id}`
  (`game_type = game`; `dlc` e `pack` ficam de fora). Só se busca o id que a biblioteca ainda não tem.

## Login

Janela secundária do Tauri (`WebviewWindowBuilder`, `WebviewUrl::External`, rótulo `store-login`), como já existe
para o navegador do overlay. Um gancho `on_navigation` pega o fim do fluxo e **cancela** a navegação:

- **GOG:** `https://auth.gog.com/auth?client_id=46899977096215655&redirect_uri=https://embed.gog.com/on_login_success?origin=client&response_type=code&layout=client2`.
  O fim é a navegação para `embed.gog.com/on_login_success?...&code=XXXX`.
- **Epic:** `https://www.epicgames.com/id/login?redirectUrl=` + a página
  `https://www.epicgames.com/id/api/redirect?clientId=34a02cf8f4414e29b15921876da36f9a&responseType=code`. Essa
  página mostra `{"authorizationCode":"..."}`; um `initialization_script` (só nessa URL) lê o texto e navega para
  `https://prisma.invalid/epic?code=XXXX`, que o gancho pega.

O código vai para o núcleo (`store_login(store, code)`), que troca por token e grava no cofre.

- Tokens: **só o refresh token, o id da conta e o nome** em `epic.session` / `gog.session` (JSON pequeno; o
  Credential Manager aceita pouco por entrada). O access token fica em memória e é renovado quando falta menos de
  10 min. Cada renovação grava o refresh token novo. Uma trava (`tokio::Mutex`) impede dois refreshes ao mesmo tempo.
- Refresh recusado (`invalid_grant`) apaga a sessão e a loja volta a "Não conectada"; o erro pede para entrar de
  novo. Nunca registra token nem código em log.
- Os client ids/secrets são os públicos do launcher de cada loja (os mesmos do Legendary e do gogdl). Uso não
  oficial: as lojas podem mudar ou bloquear. Está no manual e aqui.
- A janela fecha sozinha ao capturar o código; se a pessoa a fechar antes, nada acontece (sem erro).

## Conquistas

Duas fontes novas atrás de `AchievementSource` (`name()` = `"epic"` / `"gog"`), registradas em `lib.rs` com as de
Steam e RetroAchievements. `handles(game)` = `source` da loja **e** loja conectada. Sem conexão, o jogo fica sem
conquistas dessa fonte (como hoje), sem erro.

- **Epic:** `POST https://launcher.store.epicgames.com/graphql` com as duas consultas do Legendary
  (`Achievement` e `PlayerAchievement`; ver `docs/research/2026-11-21-lojas-apis.md`). `sandboxId` = o
  **namespace** do jogo. Lista: nome/descrição bloqueado e desbloqueado, ícones, `hidden`, raridade em `percent`.
  Desbloqueio: `unlocked` e `unlockDate`. `Ok(None)` quando o jogo não tem conquistas.
- **GOG:** `GET https://gameplay.gog.com/clients/{id}/users/{userId}/achievements` (pagina por `page_token`).
  `achievement_key` = `api_name`, `name`, `description`, `image_url_unlocked/locked`, `visible` (oculta = não
  visible), `date_unlocked`; `rarity` entra se vier. 404 = `Ok(None)`.

O namespace da Epic e o `userId` da GOG não estão no `Game`. Uma tabela nova guarda o que cada jogo precisa:

```sql
CREATE TABLE store_links (source TEXT NOT NULL, source_id TEXT NOT NULL, extra TEXT NOT NULL,
                          PRIMARY KEY (source, source_id));
```

`extra` = namespace (Epic). Preenchida pela atualização das lojas, que vê todos os jogos comprados (os instalados
também); o jogo instalado sem a loja conectada fica sem conquistas, como hoje. (GOG usa o id do produto como id do
cliente: confirmado só pela documentação, ver Riscos.)

## Atualização

`Core::refresh_stores()` roda as três lojas em sequência (Steam, Epic, GOG), cada uma isolada: a falha de uma não
para as outras. Eventos novos: `StoresStarted`, `StoresFinished { added }` e `StoreFailed { store, code }`;
`LibraryChanged` se entrou jogo. Ao abrir o app (depois da importação local) roda se passaram 6 h da última
(`stores.last_run` em `settings`) e se há alguma loja conectada. A Steam conta como conectada quando há chave
da Web API **e** conta ativa. Depois de entrar jogo novo, a fila de metadados e de arte já existente cuida dele
(mesmo caminho dos jogos importados). Conquistas da Epic/GOG entram no fluxo `refresh_achievements` que já existe; ao fim do login e quando uma
atualização manual traz jogo novo, a busca de conquistas roda logo em seguida (não espera a próxima abertura).

Loja que para no meio (limite de pedidos da GOG ou da Epic): o que já foi classificado e os jogos achados são
gravados (`Owned.incomplete`), o `StoreFailed { rate_limited }` aparece e `stores.last_run` não avança, então a
próxima rodada continua de onde parou, sem pedir de novo o que já se sabe.

Códigos de erro: `not_connected`, `session_expired`, `private_profile` (Steam sem `games` na resposta),
`network`, `parse`, `rate_limited`.

## O que a pessoa vê

Tela mexida: **Configurações → Integrações**, grupo novo **Lojas**. Segue o guia (`Group`/`Row`, seção 2.9) e o
checklist da seção 3.

- Uma linha por loja:
  - **Steam:** dica "Usa a chave da Web API e a conta Steam deste PC." Sem chave: dica "Falta a chave da Web API
    (veja Chaves, acima)." com o botão desabilitado e o motivo em `title`. Sem botão de entrar.
  - **Epic** e **GOG:** estado "Conectada como Nome" ou "Não conectada"; botão **Entrar** (outline) que abre a
    janela de login; quando conectada, **Sair**. Sair apaga a sessão do cofre; os jogos ficam na biblioteca. Não
    pede confirmação: dá para entrar de novo, e nada se perde.
- Linha **Atualizar lojas** no fim do grupo: botão outline, "Última vez: há 2 h" na dica; durante a execução o
  botão vira "Atualizando…" com `aria-disabled` e a dica lista as lojas em andamento, como a linha de atualizar a
  biblioteca. Erro por loja aparece no toast (`errorText`) e, na linha da loja, em `.err-text` com `role="alert"`.
- **Página do jogo:** sem instalar, o **Jogar** some e o botão primário (`solid`) vira **Instalar** com
  `title` "Instalar na Epic"; abre o app da loja e mostra o toast "Abrindo a Epic…". O ponto "Não instalado" do
  Hero e o véu da capa já existem. Um jogo instalado não muda.
- **Biblioteca:** nada novo; o filtro **Instalados** e o cabeçalho "Não instalados" da lista já separam.
- **Conquistas:** a aba e os destaques já mostram qualquer fonte; as da Epic e da GOG entram como as da Steam.
- Textos novos nos dois JSON de idioma (PT e EN); sem hex, duração ou curva fora dos tokens; foco e Esc na janela de
  login ficam por conta do Windows (é uma janela de navegador, não um diálogo do app).

## Manuais

Os dois manuais (com imagens no launcher; sem imagens na página) ganham "Jogos comprados e não instalados" em PT e
EN: como entrar na Epic e na GOG, a chave da Steam, o botão Instalar, o aviso de uso não oficial, o que Sair faz.

## Testes

Sem rede, sem registro do Windows e sem as pastas da usuária:

- `Http` com servidor local (`wiremock`, já usado nos testes de metadados/conquistas) devolve JSON de exemplo:
  troca de código, refresh, páginas da biblioteca da Epic, `owned` e `products/{id}` da GOG, `GetOwnedGames`,
  respostas do GraphQL e de `gameplay.gog.com`.
- `MemoryCredentials` e `FakeClock`; `Shell` falso para `install_game`.
- `Games::add_owned`: insere, não toca existente, depois `reconcile` com o jogo instalado vira `installed = 1` na mesma
  linha.
- Filtro de DLC/mods/`ue`; Steam sem `games` vira `private_profile`; `invalid_grant` apaga a sessão; token novo grava
  o refresh novo; dois pedidos juntos fazem um refresh só.
- Interface: vitest da linha das lojas (estados), do botão Instalar e do mapa de erros.

## Riscos (ler antes de aceitar)

- **APIs não oficiais.** Epic e GOG não documentam o que usamos; podem mudar. Os formatos vêm do Legendary e do
  gogdl, **sem chamada real nesta sessão**; os testes usam JSON montado a partir deles. O roteiro manual desta
  entrega (conta real da usuária) é o que confirma. Itens a confirmar: página de login da GOG, `rarity` da GOG,
  `userId` no token da GOG, id do cliente de conquistas da GOG, regra exata de DLC da Epic.
- **Captura do código da Epic** depende de a página `id/api/redirect` continuar mostrando o JSON.
- **Termos de uso.** Usar o client id do launcher é o que Legendary e Heroic fazem, mas não é autorizado pela Epic.
- **Perfil da Steam privado** devolve lista vazia; o erro `private_profile` explica.

## Fora

Xbox/Microsoft Store; remover jogos reembolsados; comprar ou resgatar; DLC; instalar sem abrir o app da loja;
outras lojas (Ubisoft, EA, Itch, Amazon).
