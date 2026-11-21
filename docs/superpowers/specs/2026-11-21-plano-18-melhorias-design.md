# Plano 18 · Melhorias e problemas (PCGamingWiki, HDR e Shaders do Prisma)

Data: 2026-11-21. Roteiro: `docs/superpowers/plans/2026-11-16-roteiro-planos.md`, seção do Plano 18.
Ramo: `claude/plano-18-melhorias-b30e18` (já com `claude/prisma-hdr-launch` juntado e `prisma-link` na tag `v1.11.2`).

## 1. O que entra

1. **PCGamingWiki:** seção "Melhorias e problemas" na página do jogo, com os dados técnicos (API gráfica e
   outros) guardados no banco. O dado de DirectX alimenta o aviso DX9 do overlay (Plano 11).
2. **HDR do Prisma:** o jogo abre pelo Prisma quando ele usa o HDR do Prisma (feito no ramo do HDR), o launcher
   segue acompanhando (sessão, tempo, overlay) e a seção de melhorias mostra o HDR.
3. **Shaders do Prisma:** só a interface que dá para fazer hoje. O que o protocolo precisa trazer está no §9,
   para pedir no repositório do Prisma.

## 2. Decisões dela (2026-11-21)

| Assunto | Escolha |
|---|---|
| Acesso bloqueado pelo Cloudflare | Construir com aviso: a seção mostra só o link da página do jogo quando o site bloquear |
| Posição | Seção de largura total entre as colunas (Sessões/Sobre/Dados) e as Conquistas, com título numerado |
| Itens | Grupos que abrem, um por tipo, com contagem; só o primeiro vem aberto; cada item é uma linha com o link |
| Dados técnicos | Faixa de chips no topo da seção |

Fora do plano: a tela cheia/TV não ganha a seção (só a janela); o texto dos itens não é copiado nem traduzido
(só título e link); os Shaders em si (protocolo no Prisma).

## 3. O que se sabe do PCGamingWiki (conferido em 2026-11-21)

- **Cloudflare:** `www.pcgamingwiki.com` responde 403 com a página "Just a moment..." (desafio gerenciado) para
  `curl` e também para o navegador do app, em `api.php`, `api/appid.php` e páginas comuns. Só o `robots.txt`
  abriu. Não vamos contornar a verificação (é bloqueio de robô). Consequência: o acesso por programa pode não
  funcionar no PC dela. A seção precisa degradar bem (§7) e o acesso real é conferido por um teste manual
  (`PCGW_LIVE=1`, ignorado por padrão) no PC dela.
- **robots.txt:** `User-agent: *` com `Allow: /` e `Content-Signal: search=yes, ai-train=no, use=reference`. Os
  rastreadores de treino de IA estão barrados, e o launcher não treina nada: só consulta um jogo por vez, a pedido
  de quem abriu a página dele, e mostra título e link.
- **Licença:** o texto do PCGamingWiki é CC BY-NC-SA (pela memória; a página de direitos também está atrás do
  desafio, então fica para conferir no teste manual). Por isso guardamos só fatos (campos), títulos de seção e
  links, mostramos "Dados do PCGamingWiki" com link e não copiamos o corpo das seções.
- **API** (documentada, não conferida por resposta real; os nomes dos campos vêm da documentação das tabelas
  Cargo e são o ponto a conferir no teste manual):
  - `api.php?action=cargoquery&tables=Infobox_game&fields=_pageName=Page&where=Steam_AppID HOLDS "<id>"` acha a
    página pelo AppID da Steam; `GOGcom_ID HOLDS "<id>"` pelo da GOG; `_pageName="<Nome>"` pelo nome.
  - `tables=API&fields=Direct3D_versions,OpenGL_versions,Vulkan_versions,...&where=_pageName="<Página>"` traz a
    API gráfica.
  - `tables=Video&fields=Windowed,Borderless_fullscreen_windowed,Widescreen_resolution,Ultra_widescreen,HDR,
    High_frame_rate,...` e `tables=Input&fields=Controller_support,Full_controller_support,...`.
  - `action=parse&page=<Página>&prop=sections&format=json` lista as seções (`level`, `line`, `anchor`). É dela que
    saem os itens e os links (`https://www.pcgamingwiki.com/wiki/<Página>#<anchor>`).

## 4. Dados e cache

**Tabela nova `pcgw`** (migração nova, próxima versão livre; se outro plano pegar o mesmo número, resolve na
junção):

| coluna | tipo | |
|---|---|---|
| `game_id` | INTEGER PK, FK `games` ON DELETE CASCADE | |
| `state` | TEXT | `ok`, `not_found`, `blocked` (Cloudflare/403/503 HTML), `error` (rede) |
| `page` | TEXT | título da página no wiki (vazio se não achou) |
| `data` | TEXT | JSON do que foi lido (chips e itens), ver §5 |
| `fetched_at`, `retry_at` | INTEGER | segundos (relógio injetado) |

- **Quando busca:** ao abrir a página do jogo (comando `game_pcgw`), só se não há linha ou `retry_at` já passou.
  Devolve na hora o que está guardado e busca em segundo plano; ao terminar, emite `CoreEvent::PcgwChanged{game_id}`.
- **Prazos:** `ok` 7 dias; `not_found` 3 dias; `blocked` e `error` 24 h e 6 h (a resposta antiga continua
  guardada e à mostra). Botão "Tentar de novo" ignora o prazo, no máximo uma vez por minuto por jogo.
- **Espaçamento:** reaproveita o `Http` dos metadados (User-Agent `PrismaLauncher/<versão>`, ≥1 s entre pedidos).
  Uma consulta por jogo = no máximo 4 pedidos (achar página, API/Video/Input numa consulta, seções).
- **Quais jogos:** fontes Steam, GOG, Epic, Xbox e manual (Steam e GOG por ID, os outros pelo nome normalizado,
  só com correspondência exata de `metadata::normalize`; sem palpite). Emulador e recomp não consultam e a seção
  não aparece.
- **DirectX no banco:** `data.api` guarda as versões do wiki. Quando a coluna `games.graphics_api` está vazia, o
  PCGamingWiki a preenche com `dx9` se as únicas versões Direct3D listadas são 9 (e só 9); a detecção pelo
  processo (Plano 11) continua gravando depois e vence. O aviso DX9 do overlay lê a mesma coluna, então não
  muda nada na tela do overlay.
- **HDR do Prisma:** `launch_game` grava a anotação `hdr.prisma` (`1` abriu pelo Prisma, `0` o Prisma recusou)
  nas anotações do jogo (`Games::set_override`); a seção mostra "usa o HDR do Prisma" a partir dela.

## 5. O que sai do wiki

`data` (JSON, versionado com `v`):

```json
{"v":1,"api":["dx9"],"windowed":"true","borderless":"hackable","ultrawide":"true","hdr":"false","fps":"limited","controller":"full",
 "groups":{"improvements":[{"title":"Skip intro videos","anchor":"Skip_intro_videos"}],"fixed":[],"issues":[],"tweaks":[]}}
```

- Valores dos campos: `true`, `false`, `limited`, `hackable`, `unknown` (campo vazio ou ausente = `unknown`).
- **Chips** (ordem fixa): API gráfica (um chip por versão: DirectX 9/10/11/12, Vulkan, OpenGL), Janela, Sem borda,
  Ultrawide, HDR, FPS (livre / limitado), Controle (completo / parcial). Chip cheio = o wiki diz que tem; chip
  apagado e riscado = diz que não tem; `limited`/`hackable` = chip de aviso (com o texto "limitado"/"com ajuste");
  `unknown` = sem chip.
- **Grupos** (a partir das seções): Melhorias = filhas de "Essential improvements"; Correções = filhas de "Issues
  fixed"; Problemas conhecidos = filhas de "Issues unresolved"; Ajustes = filhas de "Video", "Input" e "Audio".
  Cada filha vira um item (título + âncora). Se o grupo existe sem filhas, vira um item só, o próprio título da
  seção. Máximo 40 itens por grupo (o resto some atrás de "Ver tudo no PCGamingWiki").
- Títulos em inglês do jeito que o wiki escreve; só os nomes dos grupos e dos chips são traduzidos (PT e EN).

## 6. Interface (segue `docs/design/GUIA_DESIGN.md`; checklist da §3 antes de entregar)

Componente `PcgwSection` em `src/desktop/game/`, na `page-body` depois de `.page-columns`, antes das Conquistas,
com `SectionTitle n="04"` (as Conquistas e as Capturas passam para 05 e 06). Mostra, de cima para baixo:

1. **Título** "Melhorias e problemas" e, à direita, o link "Abrir no PCGamingWiki" (botão `ghost`, abre no navegador
   do sistema com `openExternal`).
2. **Faixa de chips** (§5), linha que quebra em telas estreitas, `role="list"`.
3. **Cartões lado a lado** (empilham abaixo de 720 px): **HDR** (§8) e **Shaders** (§9).
4. **Grupos** como `<details>`: nome + contagem; o primeiro com itens vem aberto; cada item é um link (`<a>`)
   para a seção dele. Teclado: Tab percorre, Enter/Espaço abre o grupo, Enter no link abre.
5. **Rodapé** pequeno: "Dados do PCGamingWiki (CC BY-NC-SA)", com o link, e "atualizado há N dias".

**Estados:** carregando = `Skeleton`; sem dados do wiki (`not_found`) = frase "O PCGamingWiki ainda não tem esta
página" e botão "Buscar no PCGamingWiki" (pesquisa pelo nome); `blocked`/`error` = frase "O PCGamingWiki não
respondeu agora (o site pode estar protegido contra programas)", com o link da página (ou da busca) e botão
"Tentar de novo"; os cartões de HDR e de Shaders aparecem em qualquer estado, porque não dependem do wiki.
Movimento: o mesmo `fade`/`DUR.quick` da página; com redução de movimento, nada anima.
Cores só por tokens, chips com os mesmos tokens das etiquetas já usadas no `DataBlock`.

## 7. HDR: o que o launcher faz

- **Abrir** (já pronto no ramo): `launch_game` pergunta ao Prisma (`Request::LaunchGame`, capacidade `launch.hdr`)
  para jogos de `.exe`; `Done` = o Prisma abriu; `not_supported`, erro ou sem Prisma = abre como sempre.
- **Acompanhar:** o `Tracker` observa o processo por pasta/nome do `.exe`, não por quem o abriu, então sessão e
  tempo seguem do mesmo jeito. O overlay lê o processo em `running_games` e pela ponte do Prisma. A conferência
  é **teste**: um Prisma falso pelo pipe responde `Done`, o launcher não chama o shell, o processo aparece, vira
  `SessionStarted`, o tempo fecha na sessão e `running_games` lista o jogo (§11).
- **Anotação:** `hdr.prisma` (§4).
- **Cartão HDR** na seção:
  - linha "O wiki diz": HDR nativo / sem HDR / não informa (do chip `hdr`);
  - linha "Prisma": "Abre pelo Prisma com o HDR do Prisma" quando a anotação é `1`; "Este jogo não usa o HDR do
    Prisma" quando é `0`; nada quando ainda não abriu;
  - **sugestão** (uma frase só): HDR nativo → "O jogo tem HDR nativo: ligue o HDR do Windows (no Prisma, HDR ao
    abrir faz isso sozinho)"; sem HDR nativo e Prisma com `page.hdr` → "Sem HDR nativo: o HDR do Prisma pode
    adicionar (modos Automático e Manual, e o Analisar)"; Prisma não instalado → "O Prisma adiciona HDR a jogos
    sem HDR" com o botão "Conhecer o Prisma" (já existe, `prisma_learn_more`);
  - botão "Abrir HDR no Prisma" (`ghost`) com `Page::Hdr`, habilitado só com `page.hdr`; desabilitado mostra o motivo
    ("O Prisma não está aberto" / "Atualize o Prisma").
- O Prisma decide o modo (Automático, Manual) e roda o Analisar; o launcher não duplica nada disso.

## 8. Shaders: o que o launcher faz hoje

Cartão "Shaders do Prisma" na seção: texto "Passes e presets de shader são configurados no Prisma, por jogo."
e o botão "Abrir o Prisma" (abre o app, sem página específica). Quando o Prisma passar a anunciar `page.shaders`
(§9), o botão vira "Abrir Shaders no Prisma" com essa página, e o cartão mostra o preset do jogo. Enquanto isso, a
frase "Disponível numa versão futura do Prisma" aparece como motivo quando o Prisma conectado ainda não traz nada.
Sem Prisma: "Conhecer o Prisma".

## 9. O que o protocolo (`prisma-link`) precisa trazer para os Shaders

Para pedir no repositório do Prisma (o launcher não edita lá). Hoje o `v1.11.2` não tem nada de shader: só
`LaunchGame`/`launch.hdr`, as opções de HDR do Windows e `Page` sem página de shaders.

1. **Capacidades** (em `cap`): `shaders` (o Prisma lê e guarda preset por jogo), `shaders.set` (o launcher pode
   mudar) e `page.shaders` (abrir a página). `launch.shaders`: o Prisma abre o jogo para injetar os shaders antes
   do jogo criar a imagem.
2. **Página:** `Page::Shaders`, e `open_page` passa a mapeá-la para `page.shaders`.
3. **Lista de presets:** `Request::ShaderPresets` → `Reply::ShaderPresets { presets: Vec<ShaderPreset> }`, com
   `ShaderPreset { id: String, name: String, passes: Vec<String> }` (nomes dos passes em ordem, para o launcher
   mostrar "3 passes").
4. **Opção por jogo:** a resposta de `Options` ganha `shader_preset: Option<String>` (id; `None` = sem shader) e
   `shaders_on: bool`; e `OptionValue::ShaderPreset(Option<String>)` e `OptionValue::ShadersOn(bool)` em
   `SetOption`, no mesmo formato JSON das outras (`{"option":{"shader_preset":"crt"}}`). Vale na próxima abertura
   do jogo; o Prisma diz na resposta se aplicou na hora (`applied_now: bool`).
5. **Abrir o jogo:** `Request::LaunchGame` passa a responder `Done` também quando o jogo usa shaders (hoje só com
   o HDR do Prisma). `not_supported` continua significando "abra você mesmo". O launcher já chama `LaunchGame`
   para todo jogo de `.exe`; nenhuma mudança do lado dele além de ler `launch.shaders` para mostrar o estado.
6. **Evento:** `Event::ShadersChanged { exe: String }` quando o preset do jogo muda dentro do Prisma, para o
   cartão atualizar sem reabrir a página.
7. **Erros** (`Reply::Failed.code`): `not_supported` (jogo ou versão sem shader), `unknown_preset`, `needs_restart`
   (o jogo está aberto e só vale na próxima abertura).

Com isso o launcher só precisa: ler as capacidades, listar presets, mostrar e trocar o preset do jogo no cartão
e abrir a página. Estimativa do lado do launcher: um `Segmented`/lista no cartão, sem tela nova.

## 10. Peças do código

- `crates/launcher-core/src/metadata/pcgamingwiki.rs`: cliente (acha página, lê campos, lê seções), com `Http`
  injetado e URL base configurável (testes com `wiremock`). Detecta o desafio do Cloudflare (403/503 com HTML) como
  `Blocked`.
- `crates/launcher-core/src/library/pcgw.rs` + migração: leitura e gravação da tabela `pcgw`; preenchimento de
  `games.graphics_api` (§4).
- `Core::game_pcgw(id)`, `Core::refresh_pcgw(id, force)`, `CoreEvent::PcgwChanged`; comandos Tauri `game_pcgw` e
  `game_pcgw_refresh` em `src-tauri/src` e `src/data/api.ts`/`queries.ts`/`events.ts`/`types.ts`.
- `src/desktop/game/PcgwSection.tsx` (+ trechos no `game.css`), chaves nos dois JSON de idioma.
- `Core::launch_game`: grava `hdr.prisma`.
- Manuais: `docs/guide/GUIA.md` e `docs/guide/GUIDE.md` (e o do launcher, `src/data/guide.ts`), no mesmo commit.

## 11. Testes (sem rede, sem registro do Windows, sem pastas dela)

- Cliente: `wiremock` com respostas montadas na mão no formato documentado (achar por AppID, por GOG, por nome;
  campos; seções; página inexistente; 403 com HTML do Cloudflare = `Blocked`; rede caída = `Error`).
- Banco: migração, prazos (`ok`/`not_found`/`blocked`/`error`) com `FakeClock`, preenchimento de `graphics_api` só
  quando vazio, e a detecção pelo processo vencendo depois.
- Núcleo: `game_pcgw` devolve o guardado e emite `PcgwChanged`; jogos de emulador/recomp não consultam; botão
  "Tentar de novo" respeita o intervalo de 1 minuto.
- **HDR, ponta a ponta com um Prisma falso pelo pipe** (`prisma_pipe` único por teste): `launch_game` manda
  `LaunchGame` com o exe e os argumentos e não chama o shell; o processo aparece no `FakeProcesses`; `tick` emite
  `SessionStarted`; `running_games` inclui o jogo; ao fechar, a sessão grava o tempo; `hdr.prisma` = `1`.
  Contrapartida: o Prisma responde `not_supported` → o shell abre como sempre e `hdr.prisma` = `0`.
- Front: `PcgwSection` em cada estado (ok, vazio, bloqueado, carregando), chips, grupos que abrem, links, cartões
  de HDR e de Shaders (com e sem Prisma, com e sem capacidade).
- Manual, ignorado por padrão: `PCGW_LIVE=1` consulta o wiki de verdade para um AppID conhecido e imprime o que
  achou (confere nomes de campos, a licença e se o Cloudflare deixa passar do PC dela).

## 12. Riscos

- **Cloudflare:** pode derrubar toda a parte de dados (a seção cai no link). A migração e os cartões de HDR e de
  Shaders não dependem do wiki.
- **Nomes dos campos Cargo** vêm da documentação, não de resposta real; ficam num lugar só (`FIELDS` no cliente) e
  o teste manual mostra se algum veio vazio.
- **Conflitos na junção:** `GamePage.tsx`/`game.css` (Plano 17) e `migrations.rs` (Planos 15 e 16).
