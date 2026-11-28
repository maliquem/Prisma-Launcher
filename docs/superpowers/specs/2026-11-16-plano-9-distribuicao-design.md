# Plano 9: distribuição e pendências — design

Data: 2026-11-16. Ramo `claude/plano-9-distribuicao-28b10e`, a partir de bae3112 (Planos 1 a 8).
Escopo do roteiro: `docs/superpowers/plans/2026-11-16-roteiro-planos.md`, seção "Plano 9".

## Decisões da autora (2026-11-16)

- A tela de boas-vindas leva as quatro sugestões abertas que não dependem de hardware: **resumo final**,
  **importar conquistas**, **atualizações automáticas** e **pasta das capturas**. Testar o controle e escolher
  os ícones fica fora (precisa de controles reais; a tela cheia já segue o último controle usado).
- **Prisma:** o launcher baixa o `Prisma.exe` do último release v1.x, confere a assinatura e o SHA-256 e abre o
  Prisma. Quem instala é a tela de boas-vindas do próprio Prisma, como hoje. O launcher não copia nada para
  Program Files.
- **Atualização do launcher:** confere uma vez por dia; com a janela aberta, pergunta se quer atualizar; na
  bandeja, não interrompe. Pode ser desligada nas Configurações e na boas-vindas.
- **Repositório:** `maliquem/Prisma-Launcher` (ainda não existe; a autora cria). As atualizações vêm de
  `https://github.com/maliquem/Prisma-Launcher/releases/latest/download/latest.json`.

## 1. Instalador NSIS

- `bundle.targets = ["nsis"]`, `installMode = "currentUser"`: instala em `%LOCALAPPDATA%\Programs`, sem pedir
  administrador, e a atualização também não pede.
- Idiomas do instalador: inglês e português do Brasil, escolhidos pelo sistema.
- WebView2: o padrão do Tauri (baixa o bootstrapper se faltar).
- Desinstalar não apaga `%APPDATA%\Prisma Launcher` (biblioteca) nem `%LOCALAPPDATA%\Prisma Launcher` (mídia, logs) nem o Credential Manager.
  O guia explica onde ficam, para quem quiser limpar.
- A primeira execução depois de instalar abre a boas-vindas (seção 4), porque `welcome.done` ainda não existe.

## 2. Atualização assinada

- Plugins `tauri-plugin-updater` e `tauri-plugin-process` (para reiniciar). `bundle.createUpdaterArtifacts = true`.
- `plugins.updater.pubkey` recebe a chave pública que a autora gera com
  `npx tauri signer generate -w %USERPROFILE%\.tauri\prisma-launcher.key`. A chave privada e a senha nunca vão
  para o repositório; o build de release lê `TAURI_SIGNING_PRIVATE_KEY_PATH` e
  `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` do ambiente da autora.
- `windows.installMode = "passive"`: barra de progresso do NSIS, sem perguntas.
- Quando conferir: na abertura, se `updates.auto_check` não for `false` e `updates.last_check` tiver mais de
  24 h. Erro de rede é silencioso (só log).
- Com versão nova e a janela visível: diálogo com versão, notas do release, **Atualizar** e **Agora não**.
  "Atualizar" baixa com progresso, instala e reinicia. Janela escondida (bandeja): guarda a resposta e pergunta
  quando a janela aparecer.
- Configurações > Geral ganha "Procurar atualizações automaticamente" e um botão "Procurar agora", que mostra
  "você está na versão mais nova" quando for o caso.
- Publicar um release: `docs/RELEASE.md`, passo a passo (versão nos três arquivos, `npm run tauri build` com as
  variáveis da chave, subir o `.exe`, o `.sig` e o `latest.json` no release do GitHub). Quem faz é a autora.

## 3. Guia do usuário

- `docs/guide/GUIDE.md` (inglês) e `docs/guide/GUIA.md` (português), sem imagens, no estilo do guia do Prisma:
  o que cada tela faz e o que não faz. Escrito por um subagente Haiku e conferido pelo `revisor-texto` contra o
  código.
- Seções: instalar e atualizar; boas-vindas; biblioteca (grade, detalhe, busca, filtros, listas); página do
  jogo; editar jogo; conquistas e capturas; o Prisma no launcher; tela cheia e controle; configurações e chaves;
  onde ficam os dados; problemas comuns.
- O launcher abre o guia do idioma atual no GitHub pelo botão **Guia** nas Configurações e no rodapé da
  boas-vindas.

## 4. Tela de boas-vindas

Abre no lugar da biblioteca quando `welcome.done` não é `true`, inclusive se o launcher foi aberto em tela
cheia (a boas-vindas é só desktop; ao terminar, respeita o modo escolhido). Configurações > Geral tem
"Abrir a tela de boas-vindas". Um passo por vez, com barra de passos no alto, **Voltar**, **Pular** e
**Continuar**; **Pular tudo** marca `welcome.done` e vai à biblioteca. Cada passo grava na hora, então fechar
no meio não perde o que foi feito.

1. **Idioma.** Já vem o idioma detectado (`detectLang`). A lista sai de `LANGS`. Trocar muda a tela na hora.
2. **Prisma.** Instalado (`PrismaStatus.installed`): mostra a versão, quando a ponte estiver conectada, e segue.
   Não instalado: explica o Prisma e as funções que ele traz (Medidor, HDR, Som, Fullscreenizer, Otimizar,
   Replay, Compartilhar e controle) e oferece **Baixar e abrir o Prisma**. O núcleo:
   - pede `https://api.github.com/repos/maliquem/Prisma/releases/latest`; o tag precisa ser `v1.x.y` (a ponte é
     prisma-link v1). Major diferente: recusa e oferece abrir a página de releases;
   - baixa `Prisma.exe` e `Prisma.exe.sig` para `%LOCALAPPDATA%\Prisma Launcher\downloads\`, com progresso;
   - calcula o SHA-256 e confere a assinatura ECDSA P-256 (64 bytes, r‖s) da mensagem
     `"Prisma {versão}\n{sha256 em hex minúsculo}"` com a chave pública do Prisma (a mesma de
     `res/update-key.pub` no repositório do Prisma, copiada para cá; é pública). Falhou: apaga o arquivo e mostra
     o erro, sem abrir nada;
   - abre o `Prisma.exe` baixado. A boas-vindas do Prisma faz a instalação. O launcher mostra "Siga a instalação
     na janela do Prisma" e atualiza o status quando o Prisma aparece.
3. **Lojas.** O núcleo detecta Steam (raiz e contas; mostra a ativa quando houver mais de uma), Epic e GOG e
   mostra o que achou. O scan (`refresh_library`) começa sozinho ao entrar no passo, com o progresso de
   importação que já existe. **Adicionar pasta** usa o `scan_folder` atual para jogos avulsos.
4. **Chaves de API.** IGDB (Client ID e Client Secret da Twitch) e SteamGridDB: um link para a página de cada
   uma, um campo para colar, gravação no Credential Manager pelo `set_credential` atual. Ao gravar uma chave,
   o launcher roda de novo os metadados e a arte em segundo plano.
5. **Capturas.** Mostra as pastas que o launcher já lê (Steam, Game Bar, Prisma) e deixa escolher **uma pasta
   extra** (por exemplo NVIDIA ou OBS), gravada em `captures.extra_dir`. Arquivos dela entram na página do jogo
   como as do Game Bar: filtrados pelas sessões do jogo, origem "Pasta".
6. **Comportamento.** Abrir com o Windows (e, se sim, abrir escondido na bandeja), o que o botão fechar faz
   (`window.on_close`), abrir em desktop ou em tela cheia (`ui.start_fullscreen`) e procurar atualizações
   automaticamente (`updates.auto_check`). Abrir com o Windows é o valor `Prisma Launcher` em
   `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, com `--minimized` quando for para a bandeja; as
   Configurações ganham as mesmas duas opções.
7. **Conquistas.** "Importar as conquistas agora", com o aviso de que roda em segundo plano e pode levar alguns
   minutos. Sim: dispara a atualização de conquistas (seção 5) depois do scan.
8. **Resumo.** Jogos por loja, jogos avulsos, chaves gravadas, Prisma, e o que ainda está rodando (metadados,
   conquistas). **Ir para a biblioteca** marca `welcome.done` e abre a biblioteca, que continua carregando.

## 5. Conquistas em segundo plano, com progresso

Hoje `Core::refresh_achievements` passa jogo a jogo, e cada jogo faz a lista, a raridade (outra requisição) e os
ícones um por um. Por isso 84 jogos levam uns 15 min.

- Até **4 jogos ao mesmo tempo** e, dentro de cada jogo, até **8 ícones ao mesmo tempo**. Gravação no banco
  continua serializada pelo `Mutex` do `Db`.
- Evento novo `CoreEvent::AchievementsProgress { done, total }`, emitido a cada jogo terminado, e
  `AchievementsFinished { updated, failed }` no fim. O rodapé mostra "Conquistas 12/84" e some no fim.
- Falha de um jogo não para os outros; conta em `failed` e vai para o log.
- Meta: a mesma biblioteca em menos de um terço do tempo. Medida na janela pela autora (o teste automático
  não usa rede real; usa wiremock com atraso para provar que roda em paralelo).

## 6. Corrupção do `library.db`

O que se sabe: na rodada 1 do Plano 4 o banco apareceu com páginas de referência dupla depois de duas execuções
em dev, sem erro no log. 8e458ec explicou a recaída (um `-wal` órfão aplicado num banco trocado) e passou a
tirar o banco do caminho junto com `-wal` e `-shm`. A causa da primeira vez segue aberta. A cópia ruim
continua em `%APPDATA%\Prisma Launcher\library.db.corrompido`.

Investigação (só sobre cópias, nunca sobre os arquivos dela):
- `PRAGMA integrity_check` e o mapa de páginas da cópia: quais tabelas, se as páginas duplicadas batem com a
  ordem de escrita da importação.
- Procurar quem mais abre o arquivo: outra instância (dev e release juntos, `--fullscreen` em segundo
  processo), cópia da pasta com o app aberto (o roteiro do Plano 4 manda copiar `%APPDATA%` inteiro, e a cópia
  pega o `.db` sem o `-wal`), backup antes de migrar.
- Reproduzir com um teste que copia o banco no meio de escritas WAL e restaura sem o `-wal`.

Correção mínima, qualquer que seja a causa: ao sair, `PRAGMA wal_checkpoint(TRUNCATE)`, para a pasta copiada com
o app fechado estar sempre inteira; e o roteiro de teste passa a mandar fechar o launcher antes de copiar. Se a
investigação achar outra causa, ela é corrigida e ganha teste. O resultado fica registrado no fim deste
arquivo, numa seção "Resultado".

## 7. Pendências dos roteiros 3, 4 e 5

Ficam no Plano 9 (conferir na janela; consertar o que falhar):
- Plano 4, item 4: imagens pelo protocolo asset (herói e capturas em branco) e seção de conquistas sumida.
- Plano 4, itens 5, 8 e 12 (lançar e voltar da bandeja, voltar ao nome original, Prisma fechado) e item 6
  (jogo com 3 cores e sem cor).
- "METADADOS 78/84": quais 6 jogos ficam sem metadados e por quê.
- Plano 3: conferir o resultado contra a Steam, credenciais IGDB/SteamGridDB e a regra da paleta.

Um roteiro novo, `docs/superpowers/plans/2026-11-16-plano-9-roteiro.md`, junta esses itens com o que testar
das seções 1 a 6. O que a autora marcar como falho vira correção neste plano.

Ficam fora (já têm plano próprio): conquistas do GOG, da Epic e RetroAchievements (depois da v1), ROMs e
emuladores (Plano 12), How Long to Beat (Plano 17), tamanho no disco e notícias.

## 8. Aba Conquistas

Pedido da autora em 2026-11-16, durante a execução. Uma aba nova na barra do alto, ao lado de Biblioteca,
Recentes e Favoritos (a aba Social do Plano 10 entra ao lado dela), que junta as conquistas de todas as lojas.
Hoje só a Steam traz conquistas; GOG, Epic e RetroAchievements entram depois pela mesma tabela
`achievements`, sem mudar a aba.

- **Topo:** totais (conquistas desbloqueadas, jogos com 100% e a média de conclusão dos jogos com conquistas).
- **Últimas desbloqueadas:** faixa com as mais recentes de todos os jogos (ícone, nome, jogo, data).
- **Mais raras:** as desbloqueadas com a menor porcentagem global.
- **Jogos:** lista com capa, nome, loja, barra de progresso e `x/y`; filtros **Todos**, **100%**,
  **Em andamento** e **Nenhuma**; ordem por porcentagem, nome ou última conquista.
- **Clique num jogo:** a lista completa das conquistas daquele jogo dentro da própria aba (o mesmo componente
  da página do jogo), com **Voltar** e **Abrir a página do jogo**.
- Núcleo: um comando `achievement_highlights` devolve as últimas e as mais raras de uma vez (uma consulta
  cada, com nome do jogo). Totais e lista saem de `list_games`, que já traz `achievements { unlocked, total }`.
- Na tela cheia, a aba fica para depois.

## Fora do escopo

- Teste de controle e escolha de ícones na boas-vindas.
- Assinatura de código (Authenticode) do instalador: o Windows vai avisar de editor desconhecido, como no Prisma.
  O guia explica.
- Publicar release, criar tag ou repositório no GitHub: a autora faz.
- Instalar o Prisma sem a tela dele, ou atualizar o Prisma pelo launcher.

## Testes

- Rust: download e conferência do Prisma com wiremock e um par de chaves de teste (assinatura certa, errada,
  hash trocado, major 2); detecção das lojas com pastas temporárias e `RegistryReader` falso; conquistas em
  paralelo com wiremock e atraso; ordem dos eventos de progresso; checkpoint ao fechar; reprodução da
  corrupção, se houver.
- Front (vitest): cada passo da boas-vindas grava a chave certa; pular tudo; reabrir pelas Configurações;
  rodapé de conquistas; diálogo de atualização com o plugin falso.
- Nada usa a rede real, o registro do Windows nem as pastas da autora. O valor no `Run` passa por uma trait
  com versão em memória nos testes.

## Resultado da investigação da corrupção (Task 1, 2026-11-16)

- A cópia ruim (`%APPDATA%\Prisma Launcher\library.db.corrompido`, 11/11 15:40) tem `user_version = 2`, mas o
  código daquela hora já migrava para a V3 (5d88c8e, 13:20). A V3 só existia no `-wal`: o arquivo é um `.db`
  separado do `-wal` dele.
- `integrity_check` mostra o padrão de páginas de dois momentos misturados: "2nd reference to page", "rowid
  out of order" e dezenas de páginas "never used" em `games` e nas tabelas vizinhas. É o que sai quando o
  `.db` é copiado durante um checkpoint ou quando um `-wal` de outro momento é aplicado sobre ele.
- O roteiro do Plano 4 mandava copiar a pasta inteira antes de abrir o app e restaurar o backup depois, com
  sessões de `tauri dev` reiniciando no meio. Nenhum código do launcher abre o arquivo por outro caminho: só
  `Db::open` (uma conexão atrás de `Mutex`), o `backup` pela API de backup do SQLite e o `set_aside`.
- Conclusão: a causa mais provável é cópia ou restauração do `.db` sem o `-wal` correspondente (ou com um
  `-wal` de outro momento), não um defeito do launcher. Não foi possível reproduzir byte a byte.
- Correção: ao sair, `Db::checkpoint()` (`wal_checkpoint(TRUNCATE)`) deixa o `.db` completo e o `-wal`
  vazio; teste `checkpoint_leaves_db_complete_without_wal`. Os roteiros mandam fechar o launcher antes de
  copiar e copiar/restaurar `.db`, `-wal` e `-shm` juntos. O `quick_check` na abertura (8e458ec) continua
  como rede de segurança.

## Causa achada (2026-11-28)

- Cópia de 11/11 (`library.db.corrompido`): a raiz de `games` (página 2) aponta para as páginas 24 e 25, que no
  mesmo arquivo são as raízes de `achievement_unlocks` e do índice dela. São páginas de dois bancos diferentes
  (um criado de uma vez com V1+V2, outro que cresceu em V1 antes da V2), não de dois momentos do mesmo banco.
- Mistura de dois bancos só sai de um `-wal` de um banco aplicado sobre o `.db` de outro: o SQLite não liga o
  `-wal` ao `.db` (o salt fica no próprio `-wal`) e aplica qualquer `library.db-wal` que achar ao lado.
- Como o `-wal` órfão aparece: o launcher morto sem fechar (dev reiniciando, desligamento) deixa o `-wal`; restaurar
  a pasta de backup por cima não apaga esse `-wal`. Nenhum caminho do launcher troca o `.db` deixando o `-wal`
  (`set_aside` leva os dois desde 8e458ec; `storage::move_data` move todo `library.db*` junto e para em conflito).
- Segundo defeito, no próprio conserto de 8e458ec: a conexão que rodava o `quick_check` fazia checkpoint ao
  fechar e gravava o `-wal` órfão dentro do `.db` bom, que então também ia embora. O `-wal` de 11/11 16:15
  guardado em 13/11 (`library.db.corrompido-1794581351-wal`) é esse caso.
- Correção (`db.rs`): `SQLITE_DBCONFIG_NO_CKPT_ON_CLOSE` até a conferência passar; banco reprovado tira primeiro
  o `-wal`/`-shm` e confere o `.db` sozinho (`recover`). Se ele passa, fica (`library.recovered_kind = wal`).
- Rede de segurança: `library.db.copia` pela API de backup na abertura, de hora em hora e na saída
  (`Db::save_copy`), gravada em `.tmp` e conferida com `quick_check` antes de trocar a anterior (`checked_backup`).
  `.db` estragado volta dela (`copy`), `.db` sumido também (`missing`); sem cópia boa, biblioteca nova (`new`).
  A interface mostra um aviso para cada caso.
- `quick_check` a cada abertura (antes: fechamento sujo ou semanal): 23 ms na biblioteca dela (2,9 MB); um banco
  estragado usado por dias faria a volta à cópia perder esses dias.
- Testes: `orphan_wal_of_another_db_is_set_aside_and_the_db_kept` reproduz a corrupção (o `-wal` de outro banco
  ao lado de um `.db` bom reprova no `quick_check`) e prova que o banco fica; `broken_db_is_restored_from_the_copy`;
  `save_copy_writes_a_checked_copy`.
