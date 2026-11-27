# Auditoria ponytail: Prisma Launcher (branch plano-4-interface, 2026-11-27)

Só leitura: nenhum arquivo nem o git foi alterado, nada foi compilado nem rodado. Caminhos relativos a `K:\src\Prisma Launcher`.

**O que este repositório faz:** é um launcher de jogos para Windows (Tauri 2). Junta numa biblioteca os jogos de Steam,
Epic, GOG, Xbox, emuladores e recomps, busca capa e textos na internet (IGDB, SteamGridDB, loja Steam, PCGamingWiki,
HLTB), conta horas e conquistas, tem modo TV com controle, overlay dentro do jogo e uma parte social (amigos, chat e voz
de ponta a ponta, sem servidor próprio).

**Carga que assumi:** uma pessoa num PC, biblioteca de até ~5 mil jogos, alguns amigos. Tudo que chega de outro par na
parte social é tratado como entrada não confiável (qualquer um que veja o QR ou o link sabe o seu id).

Vocabulário: *par* = outro launcher conectado ao seu pela rede. *Quadro* = uma mensagem do protocolo social.
*Transação* = um bloco de escritas no banco que entra inteiro ou não entra. *429* = resposta "pedidos demais" de um site.

---

## Must fix

1. **Listas inteligentes "jogado nos últimos N dias" somem na TV** (`src/tv/screens/Home.tsx:262` e `:267`)
   - **O que é:** a Home da TV monta uma fileira para cada lista inteligente, filtrando com `matchRules(g, regra, now)`.
   - **Problema:** passa `Date.now()`, que está em milissegundos; `matchRules` (`src/desktop/library.ts:267-292`) espera
     segundos, como `lastPlayed`. Uma lista "jogados na semana" dá `1,8e12 - 1,8e9 > 604800` para todo jogo: a fileira
     fica vazia e some. No desktop a mesma lista funciona, porque lá o padrão é `Date.now() / 1000` (`library.ts:305`).
   - **Correção:** `const now = Date.now() / 1000;` na linha 262, e um teste em `Home.test.tsx` com uma lista
     `playedWithinDays`.
   - **Se pular:** quem usa a tela cheia nunca vê essas listas, sem erro nenhum na tela.

2. **Um desconhecido pode inundar o launcher de quadros** (`crates/social/src/node.rs:393-400`, `crates/social/src/service.rs:196-247`)
   - **O que é:** cada quadro que chega passa por um filtro (`SocialGate::allow`) antes do limite de ritmo por pessoa
     (`per_peer`, `service.rs:1261`).
   - **Problema:** só o *primeiro* quadro barrado fecha a conexão. Quem não é amigo manda um `FriendRequest` (passa, se
     há menos de 20 pedidos) e depois milhares de quadros pequenos. Cada um consulta o banco sob a trava única do banco
     (a mesma da biblioteca e da interface), e um `FriendRequest` repetido chama `store.friends()`, que carrega todos os
     amigos com a foto (até 96 KB cada) só para contar pedidos. Cada quadro barrado ainda grava um `warn` no log.
   - **Correção:** em `read_frames`, fechar a conexão em qualquer quadro barrado de quem não é amigo (não só no
     primeiro) e pôr um balde simples por conexão antes do filtro (ex.: 20/s, rajada 60, estourou = fecha). Em
     `pending_requests`, contar com `SELECT COUNT(*) ... WHERE state = 'requestReceived'`, sem as fotos.
   - **Se pular:** qualquer pessoa que viu seu QR trava a interface e enche o log, sem nunca ser aceita.

## Should fix

3. **Nota da Steam perdida para sempre quando a loja responde 429** (`crates/launcher-core/src/metadata/store_steam.rs:31-43`, `crates/launcher-core/src/lib.rs:755` e `:457`)
   - **O que é:** para cada jogo da Steam, o provedor da loja faz `appdetails` e logo depois `appreviews` (nota da comunidade).
   - **Problema:** os dois usam um `Http` com intervalo zero (`Http::new(Duration::ZERO)`, o mesmo da GOG Store), então
     saem colados; a loja da Steam corta em torno de 200 pedidos em 5 minutos. Um erro em `appreviews` vira `None` e o
     jogo é gravado como `Done` sem nota: nunca mais é buscado.
   - **Correção:** dar a SteamStore e GogStore um `Http` com intervalo (ex.: 1,5 s), como os outros provedores, e
     devolver erro (não `None`) quando a falha das avaliações é 429 ou rede, para o jogo ficar `Pending`.
   - **Se pular:** parte da biblioteca fica sem nota da comunidade e a Steam pode bloquear o IP por um tempo.

4. **Capturas de jogo agrupado só aparecem se ele foi jogado pela loja principal** (`crates/launcher-core/src/lib.rs:1313` e `:1270`)
   - **O que é:** `player_captures` liga fotos e vídeos às sessões de jogo; `organize_captures` arruma as fotos do Prisma
     no fim da sessão.
   - **Problema:** as duas usam `Sessions::windows(db, id)` só do id pedido. Mas a página do jogo junta as sessões de
     todas as lojas da entrada (`entry_sessions`, `lib.rs:1622`), e o jogo é lançado pela linha da loja escolhida
     (`launch/tracker.rs` abre a sessão nesse id). Jogo Steam+GOG jogado pela GOG: a página mostra as horas, mas a aba de
     capturas fica vazia. A pasta de capturas da Steam também só entra se a linha principal for da Steam (`lib.rs:1301`).
   - **Correção:** em `player_captures`, juntar as janelas de todas as linhas de `entry_rows(id)` (já existe,
     `lib.rs:2169`), e usar o mesmo em `organize_captures`.
   - **Se pular:** fotos "somem" em todo jogo que tem mais de uma loja.

5. **Script PowerShell com linha em branco dentro de um bloco quebra** (`crates/launcher-core/src/launch/scripts.rs:67-84`)
   - **O que é:** os scripts "antes/depois de abrir" vão pela entrada padrão para `powershell.exe -Command -`.
   - **Problema:** nesse modo o PowerShell lê linha a linha como no console, e uma linha vazia encerra o bloco aberto. Um
     script com `if ($x) {`, uma linha vazia e o resto do bloco dá "Missing closing '}'" e roda as linhas seguintes
     soltas; um "antes de abrir" assim falha e o jogo não abre. (Comportamento conhecido do `-Command -`; confirmar com
     uma execução antes de mexer. O único teste real está `#[ignore]` e não tem bloco.)
   - **Correção:** passar o corpo por `-EncodedCommand` (UTF-16LE em base64; já há um `base64` em `stores/mod.rs`) ou
     gravar um `.ps1` temporário e usar `-File`. Acrescentar ao teste ignorado um corpo com bloco e linha vazia.
   - **Se pular:** scripts normais, com linhas em branco para legibilidade, falham de jeito confuso.

6. **Escritas do chat sem transação** (`crates/social/src/store.rs:170-182` e `:226-247`; também `:140`, `:207`, `:306`)
   - **O que é:** `upsert_conversation` apaga os membros e insere de novo; `insert_message` grava a mensagem e depois uma
     linha de entrega por destinatário. `Db::with` (`crates/launcher-core/src/library/db.rs:83`) não abre transação.
   - **Problema:** uma falha no meio (disco cheio, `SQLITE_BUSY`, queda do app) deixa um grupo sem membros (todos os
     quadros dele passam a ser barrados) ou uma mensagem sem destinatário (nunca é enviada, mas aparece na conversa
     como se tivesse ido). Cada comando ainda faz um commit separado.
   - **Correção:** abrir `c.unchecked_transaction()?` no começo desses closures e `commit()` no fim.
   - **Se pular:** perda rara e silenciosa, sem como recuperar.

7. **Mensagem de grupo reenviada para sempre a quem saiu** (`crates/social/src/service.rs:728-734` (GroupLeave), `:640-650`)
   - **O que é:** cada mensagem de grupo guarda uma linha de entrega por membro até chegar o recibo (`Ack`).
   - **Problema:** quando B sai do grupo, as linhas de entrega de B ficam. A cada minuto o launcher disca para B e a cada
     presença reenvia; B não tem mais o grupo, não responde com `Ack`, e a entrega nunca fecha.
   - **Correção:** ao tratar `GroupLeave`, apagar `social_delivery` de B para as mensagens daquele grupo (um `DELETE`
     com subconsulta em `social_messages`).
   - **Se pular:** tráfego e discagens inúteis sem fim, e "enviando" que nunca confirma.

8. **Membro comum pode pôr qualquer id no grupo; convite e remoção de membro não têm tela** (`crates/social/src/service.rs:1122`, `:1030-1085`; `src-tauri/src/social.rs:493-505`; `src/data/social/api.ts:57-62`)
   - **O que é:** `on_group_members` aceita a lista do dono inteira; de qualquer outro membro, *soma* os ids que vierem.
   - **Problema:** um par modificado manda `GroupMembers` com um id estranho X, e todos passam a mandar as mensagens e a
     voz do grupo a X, sem o dono decidir. Ao mesmo tempo, `invite_to_group` e `remove_from_group` (Rust, comandos Tauri
     e wrappers TS) não são chamados por nenhuma tela: o grupo só nasce pronto em `create_group`.
   - **Correção:** apagar convite e remoção de membro (núcleo, os dois comandos e os dois wrappers) e, de quem não é
     dono, aceitar só o próprio remetente se anunciando. Se a tela de convidar vier depois, volta com a regra do dono.
   - **Se pular:** um amigo com app alterado inclui terceiros na conversa; e ~80 linhas sem uso seguem sendo mantidas.

9. **Sair da chamada e salvar o status esperam amigo por amigo** (`crates/social/src/voice/session.rs:157-172`, `crates/social/src/service.rs:819-826`)
   - **O que é:** `voice_leave` e `broadcast_presence` avisam cada par em sequência, com `await` em cada envio.
   - **Problema:** chamada de 7 pessoas com a rede caída: "sair" espera até 7 x 2 s = 14 s; salvar nome ou status espera
     até 10 s por amigo travado. `beat` já faz certo (uma tarefa por par).
   - **Correção:** `futures::future::join_all` dos envios, com o mesmo limite de tempo.
   - **Se pular:** botões que parecem congelados e saída lenta do app.

10. **Convite de jogo pode sair com o link do jogo errado** (`crates/social/src/service.rs:1222`, `src-tauri/src/social.rs:200-228`)
    - **O que é:** convidar arma o Prisma e abre uma tarefa que procura o link por até 10 min; o cartão fica em
      `pending_invite` (uma vaga só).
    - **Problema:** convite do jogo A na conversa X e, antes do link sair, do jogo B na conversa Y. A vaga passa a ser de
      B; a tarefa de A acha o link de A e o anexa ao cartão de B, que vai para Y. O cartão de A fica "preparando" para
      sempre, e as tarefas antigas seguem vivas.
    - **Correção:** guardar o `game_key` junto de `pending_invite` e só aceitar o link do mesmo jogo.
    - **Se pular:** amigo recebe o convite do jogo errado.

11. **Relay inválido cai calado nos relays públicos** (`src-tauri/src/social.rs:95-100` e `:942`)
    - **O que é:** a configuração aceita relay próprio se começar com `https://`; na subida, `relay_choice` faz `parse`.
    - **Problema:** `https://` sozinho ou com espaço passa na checagem, é gravado, e o `parse` falha na subida:
      `unwrap_or(RelayChoice::N0)` usa os relays públicos sem avisar.
    - **Correção:** na hora de salvar, validar com o mesmo `parse` e devolver `invalid_argument`.
    - **Se pular:** a pessoa acha que usa o relay dela e não usa; amigos em relays diferentes não se acham.

12. **Sem rede ou com chave errada, a fila de metadados insiste jogo por jogo** (`crates/launcher-core/src/metadata/queue.rs:217-248` e `:407-438`; `crates/launcher-core/src/metadata/igdb.rs:130-180`)
    - **O que é:** a fila passa por todos os jogos pendentes e, em cada provedor, tenta 3 vezes (espera 1 s e 2 s).
    - **Problema:** sem internet, 5 mil jogos x ~3 provedores x 3 s = horas "trabalhando", e tudo recomeça na próxima
      abertura. Com client secret do IGDB errado, cada jogo pede o token de novo e é marcado sem dados (`None`); o
      SteamGridDB já lembra a chave recusada (`metadata/steamgriddb.rs:40-58`), o IGDB não.
    - **Correção:** depois de N falhas passageiras seguidas, pular aquele provedor no resto da rodada; no IGDB, tratar
      400/401/403 do token como "sem credencial" e lembrar o par recusado, como o SteamGridDB.
    - **Se pular:** horas de tráfego inútil offline e a biblioteca inteira marcada "sem metadados" por uma chave errada.

13. **Raridade das conquistas da Steam buscada de novo a cada abertura** (`crates/launcher-core/src/achievements/steam.rs:205-225`, chamado por `src-tauri/src/state.rs:363`)
    - **O que é:** ao atualizar conquistas, cada jogo pede também a porcentagem global de cada conquista.
    - **Problema:** ~1,5 mil jogos com conquistas = 1,5 mil pedidos a cada início, sem guardar data.
    - **Correção:** só buscar quando a raridade está vazia ou tem mais de 7 dias.
    - **Se pular:** minutos de rede a cada abertura e risco de 429 da Steam.

14. **Logos recortados nunca saem da memória** (`src/ui/useTrimmedLogo.ts:50-100`)
    - **O que é:** cada logo é recortado num canvas e guardado como PNG (Blob) em dois `Map` do módulo.
    - **Problema:** nada chama `URL.revokeObjectURL` nem limita os `Map`. Na TV, cada jogo em foco com logo novo deixa um
      PNG guardado; horas navegando numa biblioteca grande somam centenas de MB no WebView2.
    - **Correção:** limitar a ~100 entradas e, ao tirar a mais antiga, chamar `URL.revokeObjectURL`.
    - **Se pular:** a memória cresce sem limite em sessões longas de TV.

15. **O overlay relê tudo a cada abertura** (`src/overlay/OverlayWindow.tsx:103`)
    - **O que é:** no evento `overlay-open`, `qc.invalidateQueries()` sem filtro.
    - **Problema:** no meio do jogo, ao abrir o overlay, saem de uma vez todas as consultas em cache (jogo, conquistas,
      opções do Prisma, amigos...), algumas lentas. Já estava no item 17 da auditoria de 2026-11-18.
    - **Correção:** invalidar só as chaves do jogo atual (`keys.game(id)`, `keys.achievements(id)`, `keys.prismaOptions`).
    - **Se pular:** pico de CPU e disco justo enquanto se joga.

## Nice to have

16. **GOG e Epic repetem ids que dão 404 a cada 6 h** (`crates/launcher-core/src/stores/gog.rs:186-220`, `crates/launcher-core/src/stores/epic.rs:245-310`)
    - **O que é:** a lista de jogos possuídos busca detalhes de cada id ainda sem link.
    - **Problema:** produto retirado devolve 404 e é pulado sem gravar nada, então é pedido de novo para sempre; um erro
      de rede não interrompe o laço e cada id espera o tempo limite.
    - **Correção:** gravar "sem produto" no 404 e sair do laço no primeiro erro de rede.
    - **Se pular:** pedidos repetidos e atualização lenta quando a rede falha.

17. **Muitos commits pequenos no banco** (`crates/launcher-core/src/lib.rs:2135`, `crates/launcher-core/src/library/db.rs:36` e `:117`)
    - **O que é:** "refazer metadados" grava um id por vez; o banco roda `quick_check` inteiro a cada abertura.
    - **Problema:** 5 mil jogos = 5 mil gravações em disco; o `quick_check` cresce com a biblioteca (item 13 da
      auditoria antiga, ainda vale).
    - **Correção:** uma transação em volta do laço; `quick_check` só depois de fechamento sujo ou uma vez por semana.
    - **Se pular:** minutos de espera em disco lento.

18. **Contagem de coleções carrega a biblioteca inteira** (`crates/launcher-core/src/lib.rs:3322`, `src/tv/screens/Home.tsx:273`)
    - **O que é:** `list_collections` chama `list_games` completo e conta com `.contains`; na TV, cada coleção refiltra
      todos os jogos.
    - **Problema:** O(coleções x jogos) em cada atualização (inclusive a cada lote de metadados).
    - **Correção:** `COUNT` em SQL nas tabelas de pertencimento; na TV, um passe só montando `Map<coleção, jogos>`.
    - **Se pular:** telas de coleções mais lentas com bibliotecas grandes.

19. **Código sem uso** (`crates/social/src/service.rs:860`, `crates/social/src/proto.rs:33`, `crates/social/src/code.rs:84-111`, `crates/social/src/node.rs:73-74`)
    - **O que é:** `Social::is_online` e `Frame::Hello` não têm chamador nem quem envie (só o teste de ida e volta);
      `MemoryDirectory` e os contadores `opened`/`dgram_sent`/`dgram_recv` só servem aos testes, mas vão no app.
    - **Problema:** nenhum erro; só código a ler e contadores atômicos somados a cada pacote de voz.
    - **Correção:** apagar `is_online` e `Hello`; `#[cfg(test)]` no diretório de memória e nos contadores.
    - **Se pular:** manutenção extra.

20. **Lista de "removidos" e "ignorados" ilegível vira vazia e é sobrescrita** (`crates/launcher-core/src/library/entries.rs:26-32`, `crates/launcher-core/src/library/ignored.rs:41-56`)
    - **O que é:** as duas listas ficam em JSON na tabela `settings`; o erro de leitura vira lista vazia (`.ok()`).
    - **Problema:** se o formato mudar numa versão futura e o app voltar para esta (ou o valor corromper), a próxima
      remoção grava só o item novo e os jogos removidos de propósito voltam na próxima importação.
    - **Correção:** em erro de leitura, logar e devolver erro na escrita em vez de gravar por cima.
    - **Se pular:** perda silenciosa, pouco provável.

Deixei de fora 11 achados menores (ex.: `VoiceMute`/`VoiceFull` aceitos de quem não entrou na chamada, amizade
"fantasma" quando o aviso de remoção se perde, casamento por nome que aceita sequência errada, imagem decodificada na
thread assíncrona, `Hltb::ensure` rodando o esquema toda vez, `startCoreEvents` sem desfazer em falha, tags que diferem
só em maiúsculas, `Http::page` sem teto de tamanho, uma linha ilegível que derruba `Games::list`, caminho não-UTF-8 que
derruba a importação de uma fonte inteira, `merge_discs` consultando por jogo).

Conferido e limpo: assinatura do download do Prisma (`prisma_download.rs`: chave embutida, versão na mensagem assinada,
temporário + rename, testado); escopo do protocolo `asset:` (aberto em tempo de execução para a pasta de mídia movida);
`open_capture`/`capture_preview` só abrem arquivo listado; links `prisma-launcher://` com parse testado; SQL sem
injeção (todo `format!` usa constantes); migrações em transação com `.bak`; quadros sociais com teto de 256 KB antes de
alocar; autenticação do par pelo TLS do iroh; código de amigo gerado por CSPRNG; `dangerouslySetInnerHTML` com
sanitizador que só deixa links http(s); listeners do Tauri desfeitos; tipos TS batem com o serde.

---

**Verdict:** saudável no geral; corrigir primeiro o 1 (uma linha) e o 2 (desconhecido trava o launcher), depois 3 e 4.

**Lean:** -~100 linhas, -0 dependências possíveis (convite/remoção de grupo sem tela, `is_online`, `Frame::Hello`).

**Not checked:** nada foi compilado nem rodado (o item 5 precisa de uma execução para confirmar). Li só por amostra
ou não li: `src-tauri/src/overlay.rs`, `tray.rs`, `pcgw.rs` e boa parte de `commands.rs`; `crates/launcher-core/src/sys/`
(pad_mouse, sony_pads, thumbs), `overlay/steam_overlay.rs`, `adblock.rs`, `emulators/mod.rs|presets.rs|find.rs`,
`metadata/mod.rs|order.rs|steam_local.rs|xbox_local.rs|store_gog.rs`, `backloggd/`, `hltb/glue.rs`,
`sources/recomp.rs|manual.rs|gog.rs`, partes de `igdb.rs` e `pcgamingwiki.rs`; front: `src/desktop/settings`,
`desktop/welcome`, `social/voice`, `social/notify`, a maior parte de `tv/screens` e `tv/overlays`, `ui/ContextMenu` e
`ui/Popover`; `proxy/igdb-worker` (60 linhas) só pela configuração. O `pubkey` vazio do updater
(`src-tauri/tauri.conf.json`) é passo pendente da autora antes do primeiro release, já registrado em `docs/RELEASE.md`
(falha fechado: sem chave, nada é instalado). A suspeita do volume do `PrismaBar` (`src/desktop/game/PrismaBar.tsx:271`)
não foi confirmada.
