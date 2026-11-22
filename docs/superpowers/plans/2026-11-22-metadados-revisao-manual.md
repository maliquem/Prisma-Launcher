# Metadados: análise manual em lista, match cruzado IGDB → SteamGridDB e lista de ignorados

**Objetivo:** parar de exigir uma escolha jogo a jogo. O launcher aceita sozinho o que tem certeza, cruza o IGDB com o
SteamGridDB nos jogos de emulador e junta as dúvidas numa lista de "Análise manual". A pessoa responde a lista de uma
vez e os metadados saem pelas preferências de fonte, sem a tabela de cada jogo.

**Pedido (2026-11-22):** a pessoa tem 10 jogos em dúvida. Ela quer responder "este jogo é o Tales of the Abyss?" com
sim ou não, ou escolher o certo, para todos de uma vez. O texto (título, data, descrição) vem do IGDB e a arte (capa,
banner, logo, fundo) vem do SteamGridDB, conforme a preferência que já existe. Um match de 100% é aceito direto.

## Como funciona hoje (base `plano-4-interface`, `7bb070a`)

- **Fila automática:** a `MetadataQueue` (`crates/launcher-core/src/metadata/queue.rs`, `process_game`) roda sozinha
  ao importar, ao atualizar as lojas e ao escanear ROMs (`src-tauri/src/state.rs`, `commands.rs`). Não há chave para
  desligá-la.
- **Quando aplica e quando pergunta** (`metadata/matching.rs`, `decide`):
  - aplica se o melhor candidato tem pelo menos 0,95 e o segundo fica abaixo de 0,90;
  - pede confirmação a partir de 0,60.
  - Por isso, no Tales of the Abyss, o IGDB de 2005 (PS2, 100%) e o de 2011 (3DS, 90%) travam a decisão.
- **Fontes:** cada uma busca sozinha pelo nome do arquivo. O SteamGridDB nunca usa o que o IGDB achou.
- **Preferências:** `metadata.order.text` (igdb > steam > gog) e `metadata.order.art`
  (steam_local > steamgriddb > igdb > xbox_local), em `metadata/order.rs`.
  - A lista do frontend (`src/desktop/edit/launchSpec.ts`) tem outra ordem e não tem "user" na arte. É preciso
    alinhar com a do Rust.
- **Confirmação:** a dúvida só aparece no filtro "Precisa confirmar" e no `CandidatesDialog`, um jogo por vez. Os
  comandos são `metadata_candidates` e `choose_candidate`.

## O que muda

### 1. Certeza de 100% aceita direto (`matching.rs`)
- **Regra nova, antes da do segundo colocado:** se **um único** candidato tem o nome normalizado igual ao do jogo e a
  plataforma igual (no IGDB, quando a plataforma do jogo é conhecida), ele é aplicado mesmo com outro candidato
  acima de 0,90.
- **Empate entre iguais** (dois com o mesmo nome e a mesma plataforma, como um remaster): continua sendo dúvida.
- **Testes:**
  - Tales of the Abyss, PS2 2005 a 1,0 contra 3DS 2011 a 0,9: aplica.
  - Dois "Tales of the Abyss" de PS2: dúvida.

### 2. Match cruzado nos jogos de emulador (`queue.rs`, `steamgriddb.rs`)
- Nos jogos de fonte `emulator`, o IGDB roda primeiro. Com o jogo do IGDB decidido (aplicado ou escolhido pela
  pessoa), o SteamGridDB busca pelo **nome que o IGDB devolveu**, não pelo nome do arquivo.
- **Escolha no SteamGridDB:**
  - Se a API do SteamGridDB achar por id do IGDB, usar isso primeiro (a spec confere na documentação da API).
  - Senão, aceitar o candidato com nome normalizado igual ao do IGDB. Se houver mais de um, desempatar pelo ano de
    lançamento.
  - Se ainda sobrar dúvida, o jogo vai para a Análise manual.
- O SteamGridDB não pede confirmação sozinho quando o IGDB já decidiu e o cruzamento achou um jogo.
- **Testes, com HTTP falso:**
  - O nome do IGDB difere do arquivo (`tales_abyss_disc1` → "Tales of the Abyss") e o SteamGridDB é achado pelo nome
    do IGDB.
  - Dois nomes iguais no SteamGridDB são desempatados pelo ano.
  - Sem match no SteamGridDB, o jogo vai para a análise.

### 3. Opção de não baixar metadados ao adicionar jogos
- Nova chave em Configurações › Metadados: **"Baixar metadados ao adicionar jogos"**, ligada por padrão, como é hoje.
- **Desligada:** os jogos novos não entram na fila automática e vão direto para a Análise manual. O botão "buscar de
  novo" da fila continua funcionando.
- A chave vale para todas as fontes, inclusive o scan de ROMs e o agendamento.

### 4. Lista "Análise manual"
- **Quem entra:** jogos em `needs_confirm`, jogos sem match (`none`) e jogos novos que não passaram pela fila (opção 3
  desligada).
- **Onde aparece:**
  - O filtro "Precisa confirmar" passa a se chamar "Análise manual", com o contador que já existe.
  - O painel da fila de metadados ganha o botão **"Revisar N jogos"**.
- **Revisão em sequência, um diálogo só,** com o progresso "3 de 10". Para cada jogo:
  - Mostra o nome do arquivo ou da entrada, a plataforma e o melhor palpite com capa, ano e fonte: **"Este jogo é
    Tales of the Abyss (2005 · PS2)?"**
  - **Sim** aceita e passa para o próximo.
  - **Não, escolher outro** abre a lista de candidatos (a mesma do `CandidatesDialog`) com um campo para buscar por
    outro nome.
  - **Pular** deixa o jogo na lista.
  - Teclado e controle: Enter = Sim, N = escolher outro, Esc fecha. O progresso fica salvo, porque cada resposta
    grava na hora.
- **Respostas:** cada "Sim" ou escolha grava a identidade do jogo (o candidato do IGDB nos jogos de emulador) e
  devolve o jogo à fila. A fila baixa texto e arte pelas preferências (`metadata.order.*`), com o cruzamento do item
  2. A pessoa não vê a tabela por jogo.
- **Fim da lista:** um resumo ("8 confirmados, 2 pulados") e a fila trabalhando em segundo plano.
- **Telas:** só na janela. A TV continua sem essa revisão.

### 5. "Não é jogo · Ignorar" (lista de ignorados)
- **Pedido (2026-11-22):** a importação da Steam trouxe programas que não são jogos nem emuladores, como o Special K,
  que apareceu na biblioteca pelo exe dele. A pessoa quer marcar "não é jogo" e nunca mais ver o programa, em
  nenhum scan.
- **Onde fica a ação:**
  - um quarto botão na revisão do item 4: **"Não é jogo · Ignorar"**;
  - um item no menu de botão direito do jogo, na janela, e na gaveta da TV (o menu aprovado em 2026-11-21 ganha
    essa linha perto de "Remover");
  - na janela, a ação pede confirmação com Desfazer, como manda o guia de design.
- **O que já existe:** o `Entries::remove` (`library/entries.rs`) já guarda os jogos de loja em `library.removed`,
  por fonte e id, para a importação não trazê-los de volta. O jogo manual e o de ROM não entram nessa lista.
- **O que muda:** criar a lista `library.ignored`. Cada item tem:
  - a fonte e o id;
  - o caminho do exe ou da ROM, normalizado;
  - o nome, para mostrar.
  Todo scan e toda importação (Steam, Epic, GOG, Xbox, ROMs, pastas de jogos avulsos e recomps) conferem essa lista
  antes de criar a entrada. O caminho bate com o mesmo exe vindo de outra fonte. Ignorar também remove a entrada,
  pelo mesmo caminho do `remove`.
- **Para desfazer:** em Configurações › Biblioteca, uma lista "Ignorados" com o botão "Voltar a mostrar". O item sai
  da lista e o próximo scan traz o programa de volta.
- **Steam:** conferir se a importação já sabe o tipo do app (jogo, ferramenta ou aplicativo, no `appinfo`). Se der,
  ferramentas e aplicativos deixam de entrar por padrão. Senão, fica só a lista de ignorados.
- **Testes:**
  - ignorar um jogo da Steam e importar de novo: ele não volta;
  - ignorar um exe e o mesmo exe chegar por outra fonte: não entra;
  - "Voltar a mostrar" faz o próximo scan trazer o programa de volta.

## Regras do projeto
- **Telas:** o diálogo novo e a chave seguem `docs/design/GUIA_DESIGN.md` e passam pelo checklist da seção 3. O
  diálogo usa `DialogFrame`, `Button` e a lista do `CandidatesDialog`, e mostra os estados carregando, vazio e erro.
- **Textos:** em `en.json` e `pt-BR.json`.
- **Manuais:** os dois (`docs/guide/GUIA.md` e `GUIDE.md`) explicam a Análise manual, a chave nova e o aceite de 100%.
- **Testes:** os do Rust usam HTTP falso, sem rede, registro ou pastas da pessoa. Builds pela fila com `-j 2`.
