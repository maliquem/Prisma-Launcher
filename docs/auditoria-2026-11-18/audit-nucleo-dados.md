# Auditoria: núcleo de dados (library, metadata, media)

Só leitura. Caminhos relativos a `K:\src\Prisma Launcher\crates\launcher-core\src`.
Não achei: SQL montado com texto vindo de fora (os `format!` de SQL só juntam constantes), segredo em código ou em log (os erros de rede usam `without_url()`), `unwrap`/`expect` em dado externo fora de testes. Migrações V1 a V13 rodam numa transação só, com backup antes.

## MUST

### 1. Jogo vira `Done` só com arte local, sem texto, quando a rede cai
- `metadata/queue.rs:162-205` (`process_game`)
- O que é: `applied` fica `true` se qualquer provedor gravou algo, e `retry_later` só vale quando nada foi aplicado.
- Caso concreto: primeira atualização sem internet. Para um jogo da Steam, `steam_local` lê a capa do disco e grava, então `applied = true`. IGDB e loja da Steam dão `Network`, então `retry_later = true`, mas o ramo `if applied` vem antes. O jogo vira `Done` sem descrição, gêneros, data nem desenvolvedora. A fila só olha `Pending` (`queue.rs:138`), `backfill_art` só cuida de arte e `requeue_without_metadata` só mexe em `none`. O texto nunca mais é buscado.
- Correção: contar separadamente se algum texto foi gravado (`apply` já sabe: `fetched.text` não vazio). Se `retry_later` (sem contar `NoCredentials`) e nenhum texto foi gravado, devolver `Ok(applied)` sem trocar o estado, e o jogo continua `Pending`. Reaplicar é idempotente, porque o arquivo tem nome de hash e a gravação é upsert. Ressalva: com `NoCredentials` o jogo ficaria `Pending` para sempre. Por isso `NoCredentials` não entra nessa condição.
- Teste que falta: dois provedores, o de arte local aplica e o de texto devolve `Network`. Esperado: continua `Pending`.

### 2. `backfill_art` marca o provedor como "já perguntado" mesmo quando o download da arte falhou
- `metadata/queue.rs:338-357` junto com `store_art` (`queue.rs:252-292`)
- O que é: `store_art` engole falha de download e de gravação e devolve `Ok(false)`. O laço de `backfill_art` marca `art_attempts` para cada tipo de `quero`, tenha ou não gravado.
- Caso concreto: o SteamGridDB responde com a URL da capa, o Wi-Fi cai no download (ou o arquivo passa de 20 s, que é o timeout total em `http.rs:14`, e acaba em `Network` depois de 3 tentativas). `store_art` devolve `false` e `art_attempts` grava `(jogo, cover, steamgriddb)`. O comentário da própria função promete que falha passageira não marca nada, mas a marca vale para sempre: "o launcher desiste e espera a escolha manual".
- Correção: marcar só se o provedor não trouxe esse tipo (`fetched.art` sem ele) ou se a gravação deu certo. Quando falhou, só marcar se o erro for definitivo (`Http(4xx)`, formato inválido). Para isso, `store_art` precisa devolver o erro em vez de `bool`, ou um enum `{Stored, Transient, Permanent}`.
- Teste que falta: provedor devolve a URL e o servidor responde 500 ou derruba a conexão. Esperado: `asked` continua vazio.

## SHOULD

### 3. `steam_local` e `xbox_local` ficam marcados como perguntados quando o arquivo ainda não existe
- `metadata/queue.rs:338-357` e `metadata/steam_local.rs:100-130`
- Caso concreto: instalação nova da Steam. O cliente só baixa o `librarycache` de cada jogo quando o usuário o vê na biblioteca da Steam. Na primeira atualização, `fetch` devolve `art` vazio. `backfill_art` marca os 4 tipos de `steam_local` para todos os jogos da Steam. Quando a Steam baixar a arte, o launcher nunca a lê.
- Correção: em `backfill_art`, não marcar quando `provider.name()` está em `LOCAL_ART_PROVIDERS` e o tipo não veio. Re-perguntar custa só alguns `is_file` por jogo, sem rede.

### 4. `Retry-After` sem teto trava a fila inteira
- `metadata/queue.rs:68-71` (`with_retry`)
- Caso concreto: um 429 com `Retry-After: 3600` faz `tokio::time::sleep(3600 s)` dentro de `process_game`. A atualização inteira fica parada (`refreshing` não é solto) por uma hora, e o botão de atualizar não faz nada nesse tempo.
- Correção: `retry_after.map_or(backoff, |s| Duration::from_secs(s.min(30)))`. Passando disso, devolver o erro, que já é transitório e deixa o jogo `Pending`.

### 5. `DELETE` de termos órfãos varre `game_terms` inteira, sem índice em `term_id`
- `library/edit.rs:101-105` (`Terms::set`), esquema em `library/migrations.rs` V10 (`game_terms` só tem a PK `(game_id, field, term_id)`)
- Caso concreto: biblioteca de ~5000 jogos, uns 4000 termos (desenvolvedoras, publicadoras, gêneros) e ~30 mil linhas em `game_terms`. Cada `Terms::set` roda `NOT EXISTS (SELECT 1 FROM game_terms WHERE term_id = terms.id)`, que sem índice em `term_id` são ~4000 × 30 mil comparações. `save_game_edit` (`lib.rs:1376`) chama `Terms::set` uma vez por campo editado, e tudo isso com o mutex do banco preso, então a interface trava. Não rodei para medir; o SQLite pode montar índice automático, mas não conto com isso. O mesmo vale para a checagem de FK ao apagar termo órfão (`game_terms.term_id` e `game_tags.tag_id`, `tags` em `organize.rs:201`).
- Correção: migração V14 com `CREATE INDEX game_terms_term ON game_terms(term_id); CREATE INDEX game_tags_tag ON game_tags(tag_id);`. Opcional: só limpar os órfãos uma vez ao fim do salvamento, em vez de uma por campo.

### 6. `MetadataStore::text` faz 5 varreduras da biblioteca inteira para um jogo só
- `metadata/mod.rs:208-219` e `222-249` (`edited_values`); chamado em `lib.rs:1323` (`game_detail`)
- Caso concreto: abrir os detalhes de um jogo roda 5 vezes `SELECT ... FROM game_overrides WHERE key = ?` (a PK é `(game_id, key)`, então varre a tabela toda) e, para gêneros, desenvolvedora e publicadora, um `group_concat` correlacionado para cada jogo editado de toda a biblioteca. Depois descarta tudo menos a linha de `game_id`.
- Correção: dar um parâmetro opcional `game_id` a `edited_values` (`AND o.game_id = ?2`). `list_games` continua passando `None`.

### 7. Arquivo temporário com nome fixo: gravação concorrente pode deixar arte truncada para sempre
- `media/cache.rs:151-159` (`write_if_missing`)
- Caso concreto: `tmp = path.with_extension("tmp")`. Duas gravações do mesmo conteúdo no mesmo jogo ao mesmo tempo (atualização em segundo plano em `process_pending` e o usuário aplicando a mesma arte em `choose` ou `set_art_url`) escrevem no mesmo `.tmp`. A segunda trunca o arquivo enquanto a primeira renomeia. O arquivo final, nomeado pelo hash do conteúdo completo, fica pela metade, e `path.is_file()` nunca o reescreve. A capa fica quebrada e o hash dá a falsa impressão de que está certa. A janela é estreita, mas o efeito é permanente.
- Correção: nome temporário único, por exemplo `format!("{name}.{pid}.{contador}.tmp")`, ou `tempfile::NamedTempFile::persist` na mesma pasta.

## NICE

### 8. `reconcile` é O(n²) na etapa de "sumiram"
- `library/games.rs:281` (`seen: Vec<&str>` com `contains` dentro do laço de `present`)
- Caso concreto: 5000 jogos de uma fonte dão ~25 milhões de comparações de string por importação, com o banco travado. Hoje são dezenas de milissegundos, mas é trivial de evitar.
- Correção: `seen` como `HashSet<&str>`.

### 9. Chave inválida (401/403) é tratada como falha definitiva no `find`, e o backfill repete a consulta a cada atualização
- `metadata/queue.rs:94-101` (`is_transient`), `queue.rs:366-380` (`art_of`)
- Caso concreto: chave do SteamGridDB revogada. Cada atualização faz 1 requisição por jogo da Steam (5000), sem espaçamento, porque o SteamGridDB divide o `Http` com `Duration::ZERO` (`lib.rs:653`), e 5000 linhas de aviso no log. Na fila principal, 401 sem outro provedor vira `None` permanente, e só uma chave nova (`set_credential`) devolve o jogo à fila.
- Correção: em `with_retry`/`is_transient`, tratar `Http(401 | 403)` como `NoCredentials` (transitório, silencioso, sem rede nas chamadas seguintes). Ou dar ao `SteamGridDb` um `Http` com 250 ms de intervalo, como o IGDB.

### 10. `Sessions::recent` não tem nenhum chamador
- `library/sessions.rs:60-76`
- Busquei em `crates`, `src-tauri/src` e testes: zero usos. `window` (`sessions.rs:80`) substituiu essa função.
- Correção: apagar.

### 11. Arte antiga nunca sai do disco
- `media/cache.rs:47-103`; não há `remove_file` em `media/`
- Caso concreto: o nome do arquivo é o hash do conteúdo. Cada vez que o usuário troca a capa (ou o provedor muda a imagem), o arquivo anterior fica órfão em `<raiz>/<id>/`, junto com `thumb-*.jpg`. Cresce sem limite, mas só com ação do usuário.
- Correção: ao regravar `MediaStore::save`, apagar o `path`/`thumb_path` anteriores se nenhuma outra linha de `media` os referencia.

### 12. Capa que o `image` não decodifica some da grade, mas aparece nos detalhes
- `media/mod.rs:219-223` (`list_thumbs`): a capa usa só `thumb`, que é `None` quando `make_thumb` falha. O ícone usa `thumb.unwrap_or(path)`. `best()` (detalhes) devolve o `path`.
- Correção: `entry.0 = Some(PathBuf::from(thumb.unwrap_or(path)))`, como o ícone.

### 13. `quick_check` inteiro a cada abertura
- `library/db.rs:36` e `117-123`
- `quick_check` lê o banco todo, e o mesmo arquivo guarda as tabelas `social_*` (mensagens, avatares em BLOB). O tempo de abertura cresce com o histórico de conversas. Hoje não é problema; vira quando o histórico passa de algumas centenas de MB.

## O que não li

- `crates/launcher-core/tests/*.rs` (`steam.rs`, `stores.rs`, `sgdb_igdb.rs`, `epic_gog.rs`, `steam_achievements.rs`, `retroachievements.rs`) e os fixtures: só vi os nomes. `library/tests.rs` e os testes de `queue.rs` só pelos nomes e por trechos. `media/palette.rs` e `media/mod.rs`, só o código de produção.
- Fora da área e só consultado por chamador: `lib.rs` (`import_library`, `save_game_edit`, `store_user_art`, `list_games`, `game_detail`), `src-tauri/src/state.rs` (`spawn_refresh`), `sources/import.rs`, `platform.rs`. Não auditei esses caminhos.
- Não verifiquei em execução nada que dependa de desempenho (itens 5, 6, 8) nem o plano real de consulta do SQLite.
- O HTML dentro de `description.full` da GOG e de `short_description` da Steam não é tratado aqui; não olhei se a interface o escapa.
