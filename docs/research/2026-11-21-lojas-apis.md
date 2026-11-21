# Pesquisa: APIs de lojas (Epic, GOG, Steam, Xbox) para launcher em Rust

Legenda: [CÓDIGO] = confirmado em código-fonte lido; [DOC] = confirmado em documentação; [INCERTO] = não confirmado.

## 1. Epic Games

### Login (authorizationCode)
- [CÓDIGO] Fonte: https://raw.githubusercontent.com/derrod/legendary/master/legendary/api/egs.py
- client_id: `34a02cf8f4414e29b15921876da36f9a`; client_secret: `daafbccc737745039dffe53d94fc76cf` (credenciais públicas do launcher da Epic usadas pelo Legendary, não são do usuário).
- Token: `POST https://account-public-service-prod03.ol.epicgames.com/account/api/oauth/token`, autenticação HTTP Basic com client_id/secret.
- Troca do código: `grant_type=authorization_code`, campo `code`, `token_type=eg1`.
- Refresh: `grant_type=refresh_token`, `refresh_token=<token>`, `token_type=eg1`.
- Validade: o Legendary guarda a resposta inteira; usa `expires_at` (UTC) e renova se faltar menos de 10 min (`legendary/core.py`, `_login`). Não lê `expires_in` [CÓDIGO].
- Cabeçalho: `Authorization: bearer <access_token>`. User-Agent: `UELauncher/{versão} Windows/10.0.19041.1.256.64bit` [CÓDIGO].
- URL de login (página que o usuário abre): [INCERTO] não estava nos arquivos lidos; o Legendary usa o fluxo de código via `legendary auth` (ver README do projeto).

### Biblioteca possuída
- [CÓDIGO] `GET https://library-service.live.use1a.on.epicgames.com/library/api/public/items?includeMetadata=true` e, nas páginas seguintes, `&cursor=<responseMetadata.nextCursor>`.
- Campos usados: `namespace`, `catalogItemId`, `appName`, `sandboxType` (ver `records` no JSON; nomes confirmados pelo código do Legendary).

### Título e DLC
- [CÓDIGO] `GET https://catalog-public-service-prod06.ol.epicgames.com/catalog/api/shared/namespace/{namespace}/bulk/items?id=<catalogItemId>&includeDLCDetails=true&includeMainGameDetails=true&country=US&locale=en-US`.
- DLC: [CÓDIGO parcial] o Legendary trata como DLC quando `game.is_dlc` é verdadeiro e agrupa pelo `metadata['mainGameItem']['id']`. A definição de `is_dlc` está em `legendary/models/game.py`, que não foi lido. Ou seja: o campo `mainGameItem` no item de catálogo indica DLC. [INCERTO] a regra exata.
- Itens "mods" são filtrados por `categories` com `path == 'mods'`.

### Conquistas (GraphQL da loja)
- [CÓDIGO] Endpoint: `POST https://launcher.store.epicgames.com/graphql` (body: `query` + `variables`, User-Agent `EpicGamesLauncher/{versão}`). Fonte: egs.py e legendary/models/gql.py.
- Id do jogo: `sandboxId` = **namespace** da biblioteca (não é productId).
- (a) Lista de conquistas: query `Achievement($sandboxId, $locale)`; caminho de resposta `Achievement.productAchievementsRecordBySandbox`; campos `achievements[].achievement` com `name`, `hidden`, `XP`, `tier`, `rarity`. Ícones e descrição: [INCERTO] não apareceram no trecho lido.
- (b) Desbloqueadas pelo jogador: query `PlayerAchievement($epicAccountId, $sandboxId)`; caminho `PlayerAchievement.playerAchievementGameRecordsBySandbox.records`; campos `playerAchievements[].playerAchievement` com `unlocked`, `progress`, `XP`, `unlockDate`, `achievementName`.
- Requer `epicAccountId` (account_id do token). Texto completo das queries: [INCERTO] o fetch só trouxe cabeçalhos e campos; o usuário deve copiar o texto de `legendary/models/gql.py` na íntegra.

## 2. GOG

### Login
- [CÓDIGO] Fonte: https://raw.githubusercontent.com/Heroic-Games-Launcher/heroic-gogdl/main/gogdl/auth.py
- client_id: `46899977096215655`; client_secret: `9d85c43b1482497dbbce61f6e4aa173a433796eeae2ca8c5f6129f2dc4de46d9` (público, da Galaxy).
- redirect_uri: `https://embed.gog.com/on_login_success?origin=client`.
- Troca do código: `GET https://auth.gog.com/token?client_id=…&client_secret=…&grant_type=authorization_code&redirect_uri=…&code=…` (o gogdl usa query string, não POST).
- Refresh: `…&grant_type=refresh_token&refresh_token=…` (+ `&without_new_session=1` opcional).
- Campos lidos: `refresh_token`, `expires_in`; o gogdl grava `loginTime`. `access_token` aparece ao usar Bearer [CÓDIGO em gogdl/api.py].
- User-Agent: `gogdl/{versão} (Heroic Games Launcher)`.
- URL de login `auth.gog.com/auth?…`: [INCERTO] não está no gogdl lido; de memória seria `…/auth?client_id=…&redirect_uri=…&response_type=code&layout=client2`. Confirmar antes de usar.
- user_id: [INCERTO] o gogdl lido não o extrai; a resposta do token deveria trazer (não confirmado).

### Jogos possuídos
- [CÓDIGO] `GET https://embed.gog.com/user/data/games` → chave `owned` (lista de ids numéricos). Sem paginação.
- [CÓDIGO] Detalhes: `GET https://api.gog.com/products/{id}?expand=…`; `GET https://embed.gog.com/account/gameDetails/{id}.json`.
- [CÓDIGO, Playnite] `GET https://www.gog.com/account/getFilteredProducts?hiddenFlag=0&mediaType=1&page={n}&sortBy=title` com paginação por `totalPages`. Também `https://www.gog.com/u/{userId}/games/stats?…&page={n}` (paginação por `pages`). Ambos dependem de cookies de sessão do site, não de Bearer.
- DLC: [INCERTO] não confirmado nos arquivos lidos.

### Conquistas
- [DOC] https://gogapidocs.readthedocs.io/en/latest/galaxy.html: `GET https://gameplay.gog.com/clients/{product_id}/users/{user_id}/achievements`. A doc usa `product_id` no caminho (no exemplo, `1437060567`). Para a maioria dos jogos, o clientId do jogo e o product_id coincidem: [INCERTO] confirmar.
- Campos documentados: `achievement_id`, `achievement_key`, `visible`, `name`, `description`, `image_url_unlocked`, `image_url_locked`, `date_unlocked`; resposta com `total_count`, `limit`, `page_token`, `items`. `rarity` NÃO aparece na doc.
- Autenticação: a doc não diz o tipo de token. [INCERTO] se o token da Galaxy serve (provavelmente sim, Bearer do `auth.gog.com/token`); não testado.
- clientId de jogo instalado (`goggame-<id>.info`) e de não instalado (`content-system.gog.com/products/{id}/os/windows/builds?generation=2`): [INCERTO] não lidos nos arquivos; o gogdl não traz essa lógica no trecho obtido.

## 3. Steam
- [DOC] https://partner.steamgames.com/doc/webapi/IPlayerService: `GET https://partner.steam-api.com/IPlayerService/GetOwnedGames/v1/`
- Parâmetros: `key` (chave Web API, obrigatória), `steamid` (SteamID64, obrigatório), `include_appinfo` (bool, obrigatório na doc: nome e ícone), `include_played_free_games` (bool, obrigatório na doc), `appids_filter` (opcional).
- `include_extended_appinfo`: [INCERTO] não aparece na doc consultada.
- Campos de resposta (`game_count`, `games[].appid`, `playtime_forever`, `img_icon_url`, `rtime_last_played`): [INCERTO] a doc consultada não os descreve; são os usados pela comunidade.
- Perfil privado: [DOC] a doc diz que retorna jogos "visíveis para você". Com a chave da própria conta, o comportamento para perfil privado [INCERTO]; a expectativa comum é que o resultado venha vazio se os detalhes forem privados.
- User-Agent: [INCERTO] não exigido pela doc.

## 4. Xbox / Microsoft Store
- Caminho: OAuth Microsoft (live.com) → user token Xbox (`user.auth.xboxlive.com`) → XSTS (`xsts.auth.xboxlive.com`) → titlehub. Fonte: https://docs.rs/crate/xal/latest/source/src/authenticator.rs (crate `xal`).
- Listagem de jogos e conquistas (titlehub): [INCERTO] não achei a doc; ver https://devdocs.xbox.com.
- client_id público: [INCERTO] há gists com ids de terceiros; não validados. Não usar sem confirmar.
- Custo: alto. Exige conta Xbox ligada à Microsoft e, para integração própria, registro de app no Azure; cada etapa tem token próprio.

## Limites desta pesquisa
- Não foi achado endpoint oficial de conquistas da Epic fora do GraphQL do Legendary. Os campos `unlockDate` e os textos completos das queries não foram lidos por inteiro.
- Não foi achado código do Heroic, Playnite ou SuccessStory com conquistas da Epic/GOG; as buscas só deram fóruns datados.
- Nenhuma chamada real foi feita; nenhuma credencial do usuário foi usada.

## Consultas GraphQL da Epic (Legendary, `models/gql.py`, copiadas)

```graphql
egl_game_achievements_query = '''
query Achievement($sandboxId: String!, $locale: String!) {
  Achievement {
    productAchievementsRecordBySandbox(sandboxId: $sandboxId, locale: $locale) {
      sandboxId
      totalAchievements
      totalProductXP
      achievementSets {
        achievementSetId
        isBase
        totalAchievements
        totalXP
      }
      platinumRarity {
        percent
      }
      achievements {
        achievement {
          name
          hidden
          isBase
          unlockedDisplayName
          lockedDisplayName
          unlockedDescription
          lockedDescription
          unlockedIconId
          lockedIconId
          XP
          flavorText
          unlockedIconLink
          lockedIconLink
          tier {
            name
            hexColor
            min
            max
          }
          rarity {
            percent
          }
        }
      }
    }
  }
}
'''

egl_game_achievements_user_query = '''
query PlayerAchievement($epicAccountId: String!, $sandboxId: String!) {
  PlayerAchievement {
    playerAchievementGameRecordsBySandbox(epicAccountId: $epicAccountId, sandboxId: $sandboxId) {
      records {
        totalXP
        totalUnlocked
        playerAwards {
          awardType
          unlockedDateTime
          achievementSetId
        }
        achievementSets {
          achievementSetId
          isBase
          totalUnlocked
          totalXP
        }
        playerAchievements {
          playerAchievement {
            sandboxId
            epicAccountId
            unlocked
            progress
            XP
            unlockDate
            achievementName
            isBase
            achievementSetId
          }
        }
      }
    }
  }
}
'''
```
