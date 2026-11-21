# Migração da interface de Tauri para GPUI (gpui-kit): roteiro por etapas

> **Suspenso em 2026-11-21:** a migração não vai acontecer por enquanto. O app em Tauri continua leve o bastante,
> e o ganho não paga o trabalho. Este roteiro fica guardado caso o peso volte a incomodar. Se voltar, refaça os
> prazos: eles estão em tempo de uma pessoa programando, e o app inteiro saiu em 9 dias de trabalho com agentes.

> Roteiro mestre. Cada etapa vira um plano detalhado próprio (skill `superpowers:writing-plans`) na hora de
> executar, com tarefas, testes e commits. Nada aqui foi decidido como "vamos migrar": é o plano para quando a
> decisão sair.

**Objetivo:** trocar a interface React/WebView2 por uma interface nativa em Rust (GPUI + gpui-kit 0.10), sem
mudar o que o jogador vê além do que for aprovado nas decisões abaixo, reaproveitando `launcher-core` e `social`.

**Estratégia:** um app novo (`crates/prisma-ui`) cresce ao lado do atual. O launcher em Tauri continua sendo o
que se publica até a paridade; ele serve de referência viva para cada tela (comparação por foto e por ficha).
A troca é uma só, no fim (Etapa 10). Não dá para migrar janela por janela dentro do mesmo processo: o GPUI é
dono da janela e não convive com o Tauri.

**Base medida:** teste do gpui-kit no branch `claude/cranky-einstein-b05a05` (`spikes/gpui-grade/RELATORIO.md`).

## Tamanho do que muda

| Parte | Arquivos (sem teste) | Linhas TS/TSX | CSS | Testes |
|---|---|---|---|---|
| `src/desktop` (janela) | 86 | 12.125 | 4.192 | 22 |
| `src/tv` (tela cheia) | 25 | 3.893 | 1.569 | 16 |
| `src/overlay` (dentro do jogo) | 9 | 1.431 | 1.078 | 3 |
| `src/social` | 27 | 1.959 | 570 | 6 |
| `src/ui` (peças comuns) | 25 | 1.477 | 880 | 7 |
| `src/data` (API, consultas, i18n, lógica) | 27 | 3.231 | 0 | 13 |
| `src-tauri` (cola) | 9 | 3.400 (Rust) | — | — |

- 125 comandos Tauri: 83 em `commands.rs`, 35 em `social.rs`, 7 em `overlay.rs`. Metade são uma linha que chama
  o núcleo; os grossos são `social_settings_set`, `social_open_friends`, `overlay_browser` e `launch_game`.
- 16 eventos do Rust para a tela (`core-event`, `social-event`, `overlay-*`, `sony-pad`, `pad-guide`, …).
- Janelas: principal, `overlay` (transparente, sempre no topo, no monitor do jogo), `navegador` (página externa),
  `avisos` (transparente, sem foco), `hud-voz` (transparente e o clique passa através), `amigos`.
- Sistema: bandeja, instância única, link `prisma-launcher://`, atalho Shift+Tab durante o jogo, início com o
  Windows (próprio), atualizador (chave pública ainda vazia), instalador NSIS.
- Zero `<video>`, `<canvas>`, `<iframe>`, `localStorage`, arrastar e soltar. Isso facilita.

## Dificuldade por parte

| Parte | Dificuldade | Por quê |
|---|---|---|
| Lógica pura (`focus/engine.ts`, `pad.ts`, `nav.ts`, `color.ts`, `theme.ts`, `format.ts`, `activity.ts`, `notify/rules.ts`, `feed.ts`, `grid/layout.ts`, `library.ts`) | Baixa | Tradução direta com os mesmos casos de teste |
| i18n (pt-BR e en, ~1.170 chaves) | Baixa | Os mesmos JSON, com um carregador de ~50 linhas |
| Comandos (125) | Baixa a média | Viram funções; o trabalho é tirar a lógica que está dentro de `src-tauri` |
| Consultas e eventos (`react-query` em 22 arquivos, `events.ts`) | Média | Viram modelos (`Entity`) com `cx.notify` e tarefas em segundo plano |
| Peças comuns (`src/ui`, 25) | Média | São o molde de todas as telas: precisam sair certas antes do resto |
| Telas de formulário (Configurações, Emuladores, Boas-vindas) | Média | Muitas, mas repetitivas |
| Biblioteca, detalhe, página do jogo (`game.css` 1.002, `PrismaBar` 749) | Média a alta | Muito CSS e animação; lista virtual com medição |
| Diálogo de edição (`edit`, 25 arquivos, 27 `AnimatePresence`) | Alta | `DescriptionEditor` é editor rico com `contentEditable` |
| Descrição da loja (`About.tsx`, HTML saneado) | Alta | Precisa de um leitor de HTML; não testado no gpui-kit |
| Conquistas "Estante" | Média | `backdrop-filter`, máscara e gradientes |
| Social (conversas, lista, avisos, perfil, QR) | Média | QR vem em SVG do Rust; dá para desenhar como quadrados |
| Modo TV (telas 2.540 linhas, foco espacial, controle) | Alta | Foco espacial e leitura do controle feitos do zero |
| Overlay dentro do jogo + navegador | Muito alta | Janela transparente sobre jogo em DirectX; o GPUI não tem "clique passa através" |
| Bandeja, instância única, atalho, link, atualizador | Média | Cada um tem uma crate pronta, mas é ligação nova |
| Efeitos de desfoque (troca de página, véu da abertura, overlay) | Sem equivalente | O GPUI só desfoca a janela inteira (Blurred/Mica) |

## Quem faz o quê

- **Opus 5.5 (sessão principal e filhas, regra global):** as provas da Etapa 0, a arquitetura, as **telas-molde**
  que os modelos baratos copiam, as partes "alta" e "muito alta", a junção dos branches e a revisão
  `/ponytail:ponytail-review` no Alto ao fim de cada etapa.
- **Sonnet 5.5** (`general-purpose` com `model: "sonnet"`): portar telas seguindo a tela-molde e a ficha;
  modelos de dados; `tradutor` para textos novos; `revisor-texto` para os manuais.
- **Haiku 5.5:** `inventario` monta a ficha de cada tela antes de portar; `general-purpose` com `model: "haiku"`
  porta a lógica pura (com os casos de teste já prontos) e as seções de formulário simples depois que existe
  uma seção-molde; `rodar-testes`, `fotos-teste` (compara a tela nova com a antiga), `leitor-logs`, `mapa-funcoes`
  e o rascunho dos manuais.
- Onde o Haiku **não** entra: código GPUI sem molde, janelas, foco, overlay, animação. Ele conhece pouco o GPUI e
  a API muda entre versões; o retrabalho custaria mais que o Sonnet.

### O que garante que a tela nova ficou igual

Não existe "API que confere" para tela. A conferência é em três camadas:

1. **Ficha da tela** (Haiku `inventario`, antes de portar): estados, textos (chaves i18n), comandos chamados,
   eventos ouvidos, animações, atalhos de teclado e controle, acessibilidade. Fica em `docs/migracao/fichas/`.
2. **Testes de comportamento** com `#[gpui_kit::test]` (feature `test-support`): clicar, digitar, rolar e achar
   por id, em janela sem tela. Cada item da ficha vira um teste.
3. **Foto lado a lado** (`fotos-teste`): a mesma tela, no mesmo estado, no Tauri e no GPUI, e a lista do que
   difere. A foto sem tela do gpui-kit não funciona no Windows, então a captura é da janela real.

Lógica pura: os testes do Vitest viram a lista de casos e o Rust tem que passar nos mesmos. O
`rust-anything` (ver Ferramentas) automatiza isso gravando entradas e saídas do original.

### Molde de cada tela (vale para as Etapas 5 a 8)

1. Haiku `inventario`: a ficha da tela.
2. Sonnet: porta a tela seguindo a tela-molde e a ficha, e escreve os testes da ficha.
3. Haiku `rodar-testes`, depois `fotos-teste` lado a lado.
4. Sonnet corrige o que a foto e os testes apontaram. O Opus olha só o que ficou marcado.
5. Checklist da seção 3 do `docs/design/GUIA_DESIGN.md`.

## Regras que valem para todas as etapas

- Rust e cargo com `-j 2`. Nunca enviar para o GitHub, nem release, nem tag.
- Commits em português, sem atribuição. `git add` só dos caminhos nomeados; nunca `package-lock.json` nem
  `.impeccable/`.
- Testes sem rede real, sem registro do Windows e sem pastas do usuário.
- Fotos só pelo `fotos-teste`. No máximo 3 sessões filhas locais ao mesmo tempo.
- Toda tela nova segue o `GUIA_DESIGN.md`. Se algo que o jogador vê mudar, os dois manuais (`docs/guide/GUIA.md`
  e `GUIDE.md`) mudam no mesmo commit.
- Fontes em TTF com nome de família único (lição do teste: a Sora caiu em Segoe UI sem aviso).
- gpui-kit preso em `=0.10.x` durante toda a migração; subir de versão é uma tarefa à parte.

## Etapas

### Etapa 0 · Provas que podem barrar a migração (Opus, ~1 semana)
Cada prova é um binário pequeno em `spikes/`. Se uma falhar sem saída aceitável, a migração para aqui.
- **Overlay sobre jogo:** janela GPUI transparente, sempre no topo, sobre um jogo DirectX 11 e 12 em tela
  cheia sem borda, com o clique passando através (`WS_EX_TRANSPARENT | WS_EX_LAYERED` pelo HWND).
- **Texto em português:** acentos com tecla morta no ABNT2 (´ + a = á), ç, colar, desfazer, e o IME do japonês
  no `Input` e no `Textarea` do gpui-kit.
- **HTML das lojas:** as descrições reais da Steam, GOG e Epic no `TextView` (que diz ler HTML), comparadas com a
  tela atual.
- **Laço do sistema:** bandeja (`tray-icon`), instância única com repasse do link `prisma-launcher://`, atalho
  global (`global-hotkey`) e controle (`PadState` do núcleo) entregando eventos ao laço do GPUI.
- **Leitor de tela:** Narrador lendo botões e listas (o gpui-kit diz usar AccessKit).
- Entrega: `spikes/provas-gpui/RELATORIO.md` com passou ou falhou em cada uma.

### Etapa 1 · Tirar a lógica de dentro do Tauri (Opus filha + Sonnet, 1 a 2 semanas)
- Crate nova `crates/app` com o estado do app (`state.rs`), as regras de janela, os comandos grossos e os eventos
  como um trait `UiSink`. Os comandos viram métodos comuns.
- O `src-tauri` passa a ser só a cola de `crates/app`. O app atual continua funcionando igual: todos os testes
  atuais têm que passar sem mudança.
- Sonnet move os comandos finos; Opus faz `social_settings_set`, `launch_game`, `overlay` e as regras de fechar.

### Etapa 2 · Base do app novo e peças comuns (Opus, 2 a 3 semanas)
- `crates/prisma-ui`: janela com a barra de título própria, tema com os tokens de `src/ui/tokens.css` e os presets
  de `data/theme.ts`, as fontes, o carregador i18n lendo os mesmos JSON e os ícones de `ui/icons.tsx` como SVG.
- As 25 peças de `src/ui` sobre o gpui-kit: botão, pílula, popover, diálogo de confirmação, aviso, campo e
  seletor. Estas são as **peças-molde**: o resto do projeto copia o jeito delas.
- Uma tela-molde completa: a grade da biblioteca, partindo do teste do gpui-kit.

### Etapa 3 · Lógica pura (Haiku, revisão Sonnet, ~1 semana; corre junto com a Etapa 2)
- Portar os módulos da tabela de dificuldade com os mesmos casos dos testes do Vitest.
- Um módulo por tarefa, cada um com o teste antes do código.

### Etapa 4 · Dados e eventos (Sonnet, revisão Opus, 1 a 2 semanas)
- `data/queries.ts` (393 linhas) e `data/social/queries.ts` viram modelos `Entity` que carregam em segundo plano
  e avisam a tela com `cx.notify`.
- Os 16 eventos viram chamadas do `UiSink` da Etapa 1.

### Etapa 5 · Telas da janela (Sonnet com o molde, Opus nas difíceis, 8 a 10 semanas)
Ordem, da que mais ensina para a que mais depende das outras:
1. Biblioteca, grade e detalhe (a tela-molde já existe).
2. Página do jogo e `PrismaBar` (Sonnet; animações difíceis com o Opus).
3. Conquistas "Estante".
4. Configurações em página única e Emuladores. O Sonnet faz uma seção-molde e o Haiku faz as seções simples.
5. Boas-vindas (Haiku com molde).
6. Diálogo de edição (Sonnet). O editor de descrição fica com o Opus, conforme a decisão 1.

### Etapa 6 · Social (Sonnet, janelas com Opus, ~3 semanas)
- Lista de amigos, conversas e menu, perfil, adicionar amigo com QR, janela de Amigos.
- Janelas `avisos` (sem foco) e `hud-voz` (o clique passa através, mesma técnica da Etapa 0).

### Etapa 7 · Tela cheia / TV (Opus no foco e no controle, Sonnet nas telas, 4 a 6 semanas)
- Foco espacial portado de `tv/focus/engine.ts` (feixe, distância e folga lateral) mais os contêineres de
  rolagem de `Focus.tsx`.
- Leitura do controle pelo núcleo (XInput e Sony), com o mapa de `pad.ts` e a troca confirmar/voltar da Nintendo.
- Telas de `tv/screens`, sobreposições, glifos, abertura e transições (`LogoMotion`).

### Etapa 8 · Overlay dentro do jogo (Opus, 2 a 3 semanas)
- A janela da prova da Etapa 0, agora com os painéis de `src/overlay`, a navegação de `overlay/nav.ts` e o
  Shift+Tab.
- O `navegador` vira uma janela `wry` própria, que mostra só a página externa, ou abre o navegador do sistema
  (decisão 4).

### Etapa 9 · Sistema e instalador (Sonnet, revisão Opus, 1 a 2 semanas)
- Bandeja, instância única, link, início com o Windows e as regras do X.
- Atualizador próprio que lê o mesmo `latest.json`, com chave pública de verdade.
- Instalador NSIS com o mesmo `currentUser`, pt-BR e en.

### Etapa 10 · Paridade e troca (Opus, Haiku nas conferências, ~2 semanas)
- Cada ficha conferida: testes verdes e foto lado a lado sem diferença não aprovada.
- Medir de novo com `spikes/gpui-grade/medir.py`: abertura, memória e quadros ao rolar.
- Manuais atualizados (rascunho Haiku, `revisor-texto` Sonnet).
- Apagar `src/`, `src-tauri/`, `package.json`, `vite.config.ts` e o Vitest num commit só.
- Revisão final no Opus Alto; depois, uma revisão do Fable 5.2.

**Total:** cerca de 26 a 35 semanas de trabalho. As Etapas 2 e 3 correm juntas, e as Etapas 5, 6 e 7 podem
correr em até 3 sessões ao mesmo tempo depois da Etapa 4. No calendário, isso fica perto de 4 a 5 meses. O
gargalo não é a velocidade dos agentes, e sim a conferência visual e as revisões.

## Decisões em aberto (são dela, antes da Etapa 5)

1. **Editor de descrição:** hoje é rico (negrito, listas, links) sobre HTML. Opções: um editor de Markdown com
   prévia, ou só texto simples. As duas mudam o que o jogador vê.
2. **Desfoques:** a troca de página com desfoque de 3 px, o véu borrado da abertura e o fundo desfocado do
   overlay e das conquistas não têm equivalente. Proposta: trocar por escurecer e esmaecer, e atualizar o guia de
   design.
3. **Quanto tempo com dois apps:** novidades do roteiro (Planos 15 a 20) entram no app velho, no novo ou
   esperam? Entrar nos dois dobra o trabalho.
4. **Navegador do overlay:** uma janela `wry` própria ou o navegador do sistema.

## Ferramentas

**Já temos e entram no plano:**
- `superpowers:writing-plans` (um plano por etapa).
- `superpowers:subagent-driven-development` (executar cada etapa).
- `superpowers:test-driven-development`.
- `rust-cli-skills:rust-design`, `rust-concurrency`, `rust-testing` e `rust-performance`.
- `/ponytail:ponytail-review` ao fim de cada etapa.
- `impeccable` para criticar as telas novas contra o guia.
- MCP `ripwire` para mapear quem chama quem antes de mexer.
- `Workflow` para espalhar as fichas da Etapa 5 em paralelo, quando ela pedir.

**Instalado em 2026-11-20:**
- **Skills do gpui-kit:** `gpui-kit` e `gpui-kit-design-guides`, em `~/.claude/skills`. Todo agente que escreve
  código GPUI carrega a `gpui-kit` antes de começar. Quem decide tela carrega também a `gpui-kit-design-guides`,
  mas o `GUIA_DESIGN.md` do Prisma vale mais que ela quando os dois discordam.
- **Documentação do gpui-kit para agentes:** `docs/gpui-kit/llms-full.txt`, lida por busca.

**Não temos; você decide se instala:**
- **`rust-anything`:** CLI que grava entradas e saídas do código TS e confere o Rust contra elas. Opcional, só
  para a Etapa 3. Os testes do Vitest já servem como casos; vale se algum módulo não tiver testes bons.
- Não achei MCP próprio do GPUI. O catálogo de plugins não tem nada de GPUI.
