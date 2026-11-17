# Prisma Launcher: Plano 5, parte B — tela "Editar jogo"

Data: 2026-11-13. A parte A é o visual (`2026-11-13-plano-5-visual-design.md`), e esta tela já nasce nele. A lista de
campos e as decisões da autora estão em `2026-11-13-edicao-jogo-requisitos.md`, que vale como parte desta spec. O que
está fixado lá não se repete aqui. O levantamento do código de hoje está resumido na seção 2.

## 1. Decisões da autora

As oito da seção "Decisões da usuária" dos requisitos, mais estas, respondidas em 2026-11-13:

| Tema | Decisão |
|---|---|
| HDR | Caixa por jogo, guardada no launcher. Ao abrir o jogo, o launcher manda `hdr` no aviso de início para o Prisma. O Prisma só passa a usar isso quando for atualizado, e esse trabalho fica fora deste plano |
| Nota da crítica fora da Steam | Usa a nota média da crítica do IGDB como reserva. A tela mostra a fonte ("Metacritic" ou "IGDB") |
| Tempo editado | Depois de editado, o tempo soma a partir do valor editado (40 h + as sessões novas). A contagem de partidas segue a mesma regra. A última partida é atualizada quando a pessoa joga |
| Formato da tela | Diálogo grande, por cima do app, com abas |

## 2. O que existe hoje (levantamento)

- O banco é SQLite (`crates/launcher-core/src/library/migrations.rs`), na versão 4 (5 depois da parte A). As edições ficam em
  `game_overrides(game_id, key, value)`, com chaves validadas em `check_override` (`lib.rs`). Hoje elas são `name`,
  `launch`, `pref.text` e `pref.art`.
- Os metadados de texto ficam em `metadata(game_id, field, provider, value)`, nos campos description, genres,
  release_date, developer e publisher. Os provedores são igdb, steam (appdetails), gog, steamgriddb e steam_local. As
  chaves de API ficam no Credential Manager.
- A arte fica em `media(game_id, kind, provider, ...)`, com os tipos cover, background, logo e icon, mais a miniatura e
  a paleta. Não dá para mandar arte por arquivo nem remover.
- O tempo jogado é a soma de `play_sessions`. A última partida está em `games.last_played`. A contagem de partidas é
  o número de linhas.
- O lançamento usa `LaunchSpec` (Uri ou Exe) e passa por `Core::launch_game`. O fim do jogo é detectado em
  `Tracker::tick`, pela pasta de instalação.
- Não existem scripts, HDR, notas, links, ações múltiplas, edição de texto nem salvamento em lote.

## 3. Objetivos, não objetivos e o que seria falhar

**Objetivos**
- Uma tela "Editar jogo" com as abas Geral, Avançado, Mídia, Links, Instalação, Ações e Scripts. Ela substitui o
  `EditDialog` de hoje e cobre tudo o que ele faz.
- Tudo é salvo de uma vez, numa transação, ao clicar em Salvar. Cancelar não grava nada.
- "Baixar metadados" das fontes Steam, SteamGridDB e IGDB, com escolha campo a campo.
- Os scripts, os `.exe` companheiros e as ações rodam de verdade ao jogar.
- A página do jogo mostra o que foi editado.

**Não objetivos**
- ROMs e emuladores (fica para um plano próprio).
- A leitura do HDR dentro do Prisma.
- A edição de sessões uma a uma. Só o total, a contagem e a última partida.
- Sincronizar edições com as lojas.

**O que seria falhar mesmo funcionando**
- Perder edição: um campo editado que volta ao valor da loja depois de um "baixar metadados" automático, uma nova
  sessão ou uma reimportação.
- Um script ou `.exe` companheiro que trava o lançamento sem aviso, ou um `.exe` marcado para fechar que fica aberto.
- Descrição com HTML vindo da loja que executa script na página do jogo.
- Salvar metade: um erro no meio do salvamento deixa parte gravada.

## 4. Regra geral dos valores

Cada campo tem um **valor da fonte** (metadados, loja ou medição) e, opcionalmente, um **valor editado**. O editado
sempre vence e nunca é apagado por processos automáticos. Cada campo editado mostra, ao lado, um botão "Voltar ao
original", que remove a edição. É o mesmo padrão do "USAR O NOME ORIGINAL" que já existe.

## 5. Dados (migração V10; a V9 é `smart_lists`, do Plano 6 D)

```sql
ALTER TABLE games ADD COLUMN modified_at INTEGER;
CREATE TABLE terms (id INTEGER PRIMARY KEY, field TEXT NOT NULL, name TEXT NOT NULL, UNIQUE(field, name));
CREATE TABLE game_terms (game_id INTEGER NOT NULL REFERENCES games(id), field TEXT NOT NULL,
  term_id INTEGER NOT NULL REFERENCES terms(id), ord INTEGER NOT NULL, PRIMARY KEY(game_id, field, term_id));
CREATE TABLE game_links (game_id INTEGER NOT NULL REFERENCES games(id), ord INTEGER NOT NULL,
  name TEXT NOT NULL, url TEXT NOT NULL, PRIMARY KEY(game_id, ord));
CREATE TABLE game_actions (id INTEGER PRIMARY KEY, game_id INTEGER NOT NULL REFERENCES games(id), ord INTEGER NOT NULL,
  name TEXT NOT NULL, is_play INTEGER NOT NULL, kind TEXT NOT NULL, tracking TEXT NOT NULL,
  path TEXT NOT NULL, args TEXT NOT NULL DEFAULT '', workdir TEXT NOT NULL DEFAULT '');
CREATE TABLE game_companions (game_id INTEGER NOT NULL REFERENCES games(id), ord INTEGER NOT NULL,
  path TEXT NOT NULL, args TEXT NOT NULL DEFAULT '', close_on_exit INTEGER NOT NULL, PRIMARY KEY(game_id, ord));
CREATE TABLE game_scripts (game_id INTEGER NOT NULL REFERENCES games(id), stage TEXT NOT NULL,
  body TEXT NOT NULL, run_global INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(game_id, stage));
CREATE TABLE companion_runs (game_id INTEGER NOT NULL REFERENCES games(id), pid INTEGER NOT NULL,
  exe TEXT NOT NULL, started_at INTEGER NOT NULL, PRIMARY KEY(game_id, pid));
```

- **Listas (`terms`):** os campos `platform`, `series`, `age_rating`, `genres`, `region`, `developers`, `origin`,
  `publishers`, `completion`, `categories` e `features`. As listas de um valor usam a mesma tabela, com no máximo uma
  linha. O botão "+" cria o termo na hora. Termos sem jogo são removidos, como as tags órfãs de hoje.
  - `completion` já nasce com os termos Não jogado, Jogando, Pausado, Concluído, 100%, Abandonado e Planejado. O
    padrão é "Não jogado".
  - Gêneros, desenvolvedoras e publicadoras **da fonte** continuam em `metadata`. Quando o jogo tem o override
    `terms.<campo>` = `1`, valem os `game_terms` (inclusive vazio). Sem ele, vale a fonte.
  - As tags e as coleções continuam nas tabelas de hoje.
- **Overrides novos** (todos validados em `check_override`): `sort_name`, `release_date` (ISO `AAAA-MM-DD`),
  `description` (HTML saneado), `user_score`, `critic_score`, `community_score` (inteiros de 0 a 100), `version`,
  `notes`, `manual` (caminho), `install_dir`, `installed` (`0`/`1`, só com a caixa "Substituir estado de instalação"
  marcada), `install_size` (bytes), `hdr` (`0`/`1`), `actions.include_integration` (`0`/`1`, padrão `1`),
  `stats.playtime`, `stats.sessions` e `stats.last_played`, mais os marcadores `terms.<campo>`.
- **Tempo editado:** `stats.playtime` guarda `{"secs": N, "since": T}`. O tempo mostrado é N mais a soma das sessões
  iniciadas depois de T. `stats.sessions` segue a mesma regra, com `{"count": N, "since": T}`. `stats.last_played` só
  troca o valor enquanto não houver sessão mais nova que ele.
- **Notas da fonte:** `metadata` ganha os campos `critic_score`, `critic_source` (`metacritic`|`igdb`) e
  `community_score`.
- **`modified_at`:** é gravado em todo salvamento da tela. "Modificado" é só para leitura.
- **Mais overrides:** `added_at` (unix, editável em "Adicionado"), `actions.last` (id da ação usada por último ou
  `integration`) e `art.hidden.<kind>` (`1` esconde a arte da loja daquele tipo).
- **Colunas que a tela grava direto:** `favorite` e `hidden`, como hoje. `install_dir`, `installed`, `last_played` e
  `added_at` continuam sendo da importação e do tracker. A edição vai para overrides, para a reimportação não apagar.
- **Valor efetivo num lugar só:** uma função do núcleo (`Games::effective`, ou equivalente no ponto em que `Game` é
  montado hoje) aplica os overrides de `install_dir`, `installed`, `added_at`, `last_played`, `sort_name` e `stats.*`.
  A lista, a página, o tracker e o lançamento passam todos por ela. O override `installed` existir **é** a caixa
  "Substituir estado de instalação" marcada; desmarcar remove o override.
- **Origem:** é uma lista de um valor (`terms`, campo `origin`). Sem edição, mostra o nome da fonte (Steam, Epic, GOG,
  Manual). "Biblioteca" é a fonte técnica (`games.source`), só para leitura.
- **Tempo editado, detalhes:** o T é o momento do Salvar. Uma nova edição substitui a anterior (novo N e novo T). A
  soma é feita na camada de leitura (a mesma consulta que hoje soma `play_sessions`); o tracker não muda.
- **Companheiros abertos:** a tabela `companion_runs(game_id, pid, exe, started_at)` (também na V10) guarda os que
  estão abertos. Assim eles são fechados mesmo se o launcher reiniciar no meio. Ao fechar a sessão, inclusive na
  recuperação de sessões ao abrir o app, o launcher fecha os marcados. Antes de fechar, confere que o processo com
  aquele pid ainda tem o mesmo `exe`, para não matar outro programa que herdou o pid. Depois apaga a linha.

## 6. Comandos novos (Tauri)

| Comando | Faz |
|---|---|
| `get_game_edit(id) -> GameEdit` | Lê tudo o que a tela mostra, com o valor da fonte e o editado de cada campo |
| `save_game_edit(id, patch: GameEditPatch)` | Grava numa transação só os campos presentes no patch; um campo com `null` volta ao original |
| `list_terms(field) -> string[]` | Sugestões para as listas |
| `set_art_file(id, kind, path)`, `set_art_url(id, kind, url)`, `remove_art(id, kind)` | Arte do usuário (provedor `user`, prioridade máxima). Refaz a miniatura e a paleta |
| `search_art(id, kind) -> ArtCandidate[]` | Busca no SteamGridDB (com a chave salva) |
| `art_info(path) -> {width, height}` | Mostra a resolução |
| `open_media_folder(id)` | Abre `media/<id>` no Explorer |
| `measure_install_size(id) -> u64` | Calcula o tamanho em segundo plano, cancelável ao fechar a tela |
| `fetch_metadata_preview(id, sources) -> MetadataPreview` | Busca nas fontes escolhidas sem gravar |
| `test_script(id, stage, body) -> ScriptRun` | Roda o script e devolve o código de saída e a saída (até 64 KB) |

O provedor `user` entra no topo de `ART_PROVIDERS` (`lib.rs`). A arte do usuário sempre vence; `pref.art` só
ordena as fontes da loja entre si. `remove_art` apaga a arte do usuário daquele tipo, se houver. Se não houver,
grava `art.hidden.<kind>`, que esconde a da loja (e "Voltar ao original" desfaz).

A arte do usuário entra por arquivo, URL ou busca e vai para a pasta de mídia de sempre. Na pré-visualização, os
mesmos botões de hoje valem para ícone, capa e fundo. A resolução sai em vermelho quando fica abaixo da esperada (ícone
512x512, capa 600x900, fundo 1920x620). O campo "URL da imagem de fundo" é o mesmo `set_art_url`.

## 7. Baixar metadados

- Abre um segundo diálogo. Ele mostra as fontes Steam (só jogos da Steam), SteamGridDB (só arte) e IGDB, cada uma com
  uma caixa. Primeiro, cada fonte acha o jogo: usa o candidato confirmado; se não houver, abre a escolha de
  candidatos que já existe.
- Depois aparece uma tabela: campo, valor atual e valor novo (com a fonte), e uma caixa por linha. A caixa já vem
  marcada quando o valor atual está vazio, e desmarcada quando há valor editado. "Aplicar" leva os valores marcados
  para a tela de edição como edições; eles só vão para o banco quando a pessoa clica em Salvar.
- O que cada fonte traz:
  - **Steam:** descrição, data, gêneros, desenvolvedoras, publicadoras, recursos (categorias da loja), classificação
    indicativa, nota do Metacritic (`metacritic.score` do appdetails) e nota da comunidade, que é a % de avaliações
    positivas, arredondada:
    `store.steampowered.com/appreviews/<appid>?json=1&language=all&purchase_type=all&num_per_page=0`,
    `round(100 * total_positive / total_reviews)`, vazia com menos de 10 avaliações.
  - **IGDB:** descrição, data, gêneros, desenvolvedoras, publicadoras, plataformas, série (`collection`),
    classificação indicativa, links (`websites`) e nota da crítica (`aggregated_rating`, arredondada), usada só
    quando a Steam não trouxe a nota do Metacritic.
  - **SteamGridDB:** ícone, capa, fundo e logo.
- O processo automático de hoje (`MetadataQueue`) também passa a gravar as notas em `metadata`, mas nunca toca em
  valores editados.

## 8. Descrição

- Um segmentado alterna entre "Formatado" e "HTML". "Formatado" é um editor `contenteditable` com uma barra de
  ferramentas: negrito, itálico, título, lista, link e limpar formatação. "HTML" é um campo de texto em mono.
  Alternar converte o conteúdo sem perder nada.
- Um botão "Prévia" mostra o texto como ele vai aparecer na página do jogo.
- **Saneamento:** um saneador por lista de permissões (`p`, `br`, `b`, `strong`, `i`, `em`, `u`, `h2`, `h3`, `ul`,
  `ol`, `li`, `a[href^=http]`; `img` saiu na auditoria de 2026-11-16, porque a CSP bloqueia imagem das lojas) roda ao salvar e ao mostrar na página do jogo. Isso vale também para
  o HTML que vem das lojas. Links abrem no navegador do sistema. O saneador é uma função TypeScript (`DOMParser` com
  lista de permissões, sem dependência nova). Toda descrição é mostrada só no webview, então ele roda ali: ao salvar
  (antes de mandar para o núcleo) e ao mostrar.

## 9. Lançamento: ações, `.exe` companheiros, scripts e HDR

**Ações**
- A ação da integração (o `LaunchSpec` de hoje, com o override `launch`) aparece como a primeira ação, "Jogar (loja)",
  quando `actions.include_integration` está ligado.
- As ações do usuário têm os tipos Arquivo e URL e o rastreio Padrão (pasta de instalação), Pasta (pasta de trabalho
  da ação), Processo (pelo nome do `.exe` da ação) ou Nenhum.
- Com uma ação de jogar, o Jogar abre essa. Com mais de uma, o Jogar mostra um menu para escolher. A ação usada por
  último fica como padrão.

**Ordem ao jogar**
1. O script "antes de iniciar": primeiro o global, se a caixa estiver marcada, depois o do jogo.
2. Os `.exe` companheiros, em ordem, sem esperar.
3. A ação escolhida.
4. O script "depois de iniciar" (sem esperar).
5. Quando o tracker fecha a sessão: o script "depois de sair" e o fechamento dos companheiros marcados.

**Scripts**
- Rodam em PowerShell (`powershell.exe -NoProfile -ExecutionPolicy Bypass -Command -`, com o corpo pela entrada
  padrão), recebendo as variáveis `PRISMA_GAME_ID`, `PRISMA_GAME_NAME`, `PRISMA_INSTALL_DIR` e `PRISMA_STAGE`.
- O "antes de iniciar" tem limite de 60 s. Se falhar (código diferente de 0 ou tempo esgotado), o jogo **não** abre e
  aparece um aviso com a saída. Os outros scripts só registram falhas no log.
- O comando `launch_game` roda essa sequência fora da thread principal (`spawn_blocking`). Enquanto isso, o botão
  Jogar mostra "Preparando…". A falha do script volta como erro do comando, e o aviso usa o toast de erro que já
  existe.
- O rastreio "Processo" muda o `Tracker`. O jeito de achar o processo vira um enum (`Track::Folder(path)`, que é o
  comportamento de hoje, `Track::ExeName(name)` ou `Track::None`), escolhido pela ação usada.
- Os scripts globais ficam nas configurações (`scripts.global.pre`, `scripts.global.post_start` e
  `scripts.global.post_exit`), numa seção "Scripts" nova. O botão "Ajuda" mostra as variáveis e a ordem acima.

**Companheiros**
- O launcher guarda o pid de cada um que abriu. Para os marcados, o fechamento usa `taskkill /T /PID` (a árvore).
  Se o companheiro já tiver fechado, nada acontece.
- Se o tracker não acompanhar o jogo (rastreio Nenhum ou pasta ampla demais), os companheiros marcados não são
  fechados, e a tela avisa isso ao lado da caixa.

**HDR**
- O aviso de início para o Prisma ganha o campo `hdr: bool`. Ele entra em `GameSignal::Started` e em
  `Request::GameStarted` (`crates/launcher-core/src/prisma.rs`), com `#[serde(default)]`, sem mudar a versão do
  protocolo. O Prisma de hoje ignora campos que não conhece; conferir isso no teste de serialização. A página "HDR" do
  Prisma continua acessível pela barra do Prisma, como hoje.

## 10. A tela (visual Noite editorial)

- O diálogo tem 1100x720, cabendo na janela com 24px de margem (na janela mínima de 1024x640, ocupa tudo menos a
  margem). As abas ficam no topo, com sublinhado deslizante. A barra fixa embaixo tem "Baixar metadados" à esquerda e
  Cancelar e Salvar à direita. "Abrir pasta de metadados" fica na aba Mídia, e "Ajuda" nas abas Ações e Scripts.
- A troca de aba usa o deslize de página da parte A (8px, desfoque de 3px, 250ms). As listas de links, ações e
  companheiros reordenam com animação (`layout`). Itens novos entram com escala e itens removidos saem em 150ms.
- Uma aba com erro de validação ganha um ponto na terciária. Salvar com erro leva à primeira aba com erro, e o campo
  treme.
- Fechar com alterações não salvas pergunta "Descartar alterações?", dentro do próprio diálogo.
- O que estava no `EditDialog` de hoje vai para estes lugares:
  - nome e "usar o nome original": Geral;
  - lançamento: a ação da integração, em Ações;
  - `pref.text` e `pref.art` ("fonte preferida"): Avançado;
  - favorito e oculto: Avançado;
  - tags e coleções: Geral.
- Ajustes de layout dos campos:
  - O tempo jogado tem três campos (h, min, s), com o texto derivado ao lado ("Não jogado" quando é 0).
  - As notas são campos numéricos de 0 a 100. A crítica mostra a fonte em texto apagado.
  - "ID no banco" é o `id` inteiro do jogo (não há UUID). "Biblioteca" é a fonte (`source`). "ID do jogo" é o
    `source_id`. Os três são só para leitura.

## 11. Na página do jogo

- **Dados:** plataforma, série, região, status de conclusão, versão, as três notas e o tamanho.
- **Links:** viram uma linha de chips em pílula que abrem no navegador.
- **Manual:** com manual, a linha de ação ganha o botão "Manual".
- **Recursos e categorias:** aparecem como chips no Sobre.
- **Valores:** gêneros, desenvolvedoras, publicadoras, data e descrição mostram o valor efetivo (o editado, se houver).
- **Nome de ordenação:** passa a valer na ordem por nome.

## 12. Restrições

- Nenhuma dependência nova de UI. As dimensões da imagem e a miniatura usam a mesma biblioteca de imagem que o núcleo
  já usa para miniaturas e paleta. Nada de `K:\src\Prisma` nem `K:\src\Prisma-link`.
- Testes: `cargo test -p launcher-core`, `cargo test -p prisma-launcher` e `npm test`. As chamadas HTTP são testadas
  com `wiremock` e fixtures, como os provedores de hoje.
- A migração V10 faz o backup automático de sempre.

## 13. Abordagens consideradas

1. **Overrides para valores simples e tabelas próprias para listas, links, ações, companheiros e scripts**
   *(escolhida).* Segue o padrão de hoje e mantém cada coisa consultável.
2. **Um JSON único por jogo com todas as edições.** É mais simples de gravar, mas não serve para filtrar ou sugerir
   termos, e a ordem por nome de ordenação fica cara.
3. **Uma tabela genérica para tudo (EAV).** É flexível, mas perde a validação por tipo e complica ações e scripts.

## 14. Fica para o construtor

- Os nomes dos tipos Rust e TS, desde que `GameEdit` e `GameEditPatch` espelhem as seções desta spec.
- O formato exato da tabela de comparação do "Baixar metadados".
- O desenho do editor formatado, dentro do visual da parte A.

## 15. Chamadas minhas para a autora conferir

1. Scripts em PowerShell, e o "antes de iniciar" que falha cancela o jogo.
2. Com mais de uma ação de jogar, o Jogar abre um menu.
3. Os valores escolhidos em "Baixar metadados" só vão para o banco no Salvar.
4. A lista inicial do status de conclusão.
5. A nota da comunidade fica vazia com menos de 10 avaliações na Steam.
6. Os campos novos aparecem na página do jogo (seção 11).
7. "ID no banco" mostra o número interno do jogo; não crio um UUID só para exibir.
8. Os `.exe` companheiros abertos ficam gravados no banco, para serem fechados mesmo se o launcher reiniciar.
