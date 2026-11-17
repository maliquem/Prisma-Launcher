# Plano 13: as outras telas de acordo com o guia de design

Revisão de todas as telas fora do overlay (o overlay está no Plano 11D), comparadas com
`docs/design/GUIA_DESIGN.md`. A revisão foi só pelo código, em 5 partes; nenhuma foto do app foi tirada. Os
relatórios completos, com regra, arquivo:linha, caso e correção mínima de cada item, estão em
`docs/design/auditoria-2026-11-17/`:

| Parte | Arquivo | A (erros) | B (consistência) | C (precisa de foto) |
|---|---|---|---|---|
| Biblioteca e barra superior/status | `biblioteca.md` | 14 | 13 | 6 |
| Página do jogo e diálogos de edição | `jogo-edicao.md` | 12 | 7 | 6 |
| Configurações, Emuladores, Boas-vindas, Conquistas | `config.md` | 14 | 15 | 5 |
| Amigos (janela) | `social.md` | 14 | 10 | 5 |
| Tela cheia / TV e abertura | `tv.md` | 14 | 7 | 9 |

Nos itens abaixo, `bib`, `jogo`, `cfg`, `soc` e `tv` indicam o arquivo do relatório, seguidos do número do item
(por exemplo, `tv A2`). Os itens que já estavam no §4 do guia não foram repetidos.

O que **não** muda, porque já foi aprovado (guia §2): as cores e a direção C, a Estante das Conquistas, o mock das
Conquistas na TV, o ritmo da abertura, o layout Playnite dos Emuladores e a janela de Amigos.

Conferido à mão antes de escrever o plano: `bib A1` (`Shell.tsx:158`, Ctrl+, sem `modalOpen()`), `cfg A6`
(`tokens.css:131`, `.mono` com `uppercase`), `soc A5` (`Requests.tsx:24-26`, convite some mesmo com falha) e
`tv A2` (`TvApp.tsx:84-91`, `open()` não fecha as telas por cima).

## Os problemas que se repetem em todas as telas

Muitos achados são o mesmo problema em vários lugares. Corrigir na peça comum resolve vários de uma vez.

1. **Foco invisível ou fraco.** O foco é marcado só por fundo ou por borda de 1px, com `outline: none`. Itens:
   `bib A2 A5`, `jogo A11`, `soc A9`, `cfg A8`, §4.7.
2. **Erro que parece vazio.** Quando uma carga falha, a tela mostra "vazio" ou fica em branco, sem "Tentar de novo".
   Itens: `bib A3`, `soc A3 A4`, `cfg A9`, `jogo A9`.
3. **Falha engolida.** Usa `.catch(() => {})` sem aviso e às vezes apaga o item mesmo assim. Itens: `soc A5 A11`,
   `bib A7`, `cfg A11`.
4. **Apagar sem confirmar nem desfazer.** Itens: `bib A4` (lista inteligente), `cfg A3 A4 A5` (emulador, pasta de
   ROMs, chave de API), `tv A4` (pedido de amizade).
5. **Esc ou B fora da camada de cima.** Itens:
   - `bib A1`: Ctrl+, abre Configurações com um diálogo aberto.
   - `bib A14`: Esc não sai da Busca avançada.
   - `cfg A1`: Esc na captura da tecla de falar sai das Configurações.
   - `jogo A6`: Esc no Baixar metadados fecha a edição inteira.
   - `tv A6`: B não faz nada enquanto a página carrega.
   - `tv A11`: B descarta o texto do teclado na tela.
6. **Avisos que somem.** Toast de erro some em 5–8s sem pausa, e erro e info só diferem pela cor. Itens: `bib A8`,
   `soc A12`.
7. **`aria-label` em `<span>` sem papel** e nomes repetidos. Itens: `bib A12 A13`, `jogo A3`, `soc A7 A8 A13`.
8. **Alvos menores que 24px.** Itens: `jogo A4`, `soc A10`, `bib A9 B13`, `cfg B6`.
9. **`--text-dim` abaixo de 4,5:1** em texto pequeno que importa. Itens: `bib A6`, `cfg A7`, `soc C3`, `jogo C4`.
10. **`.mono` em CAIXA ALTA** em caminhos, argumentos e scripts que o jogador digita e confere (`cfg A6`). Rótulos
    em CAIXA ALTA também ficaram gravados no i18n (`bib B2`, `cfg B13`).
11. **Botões, campos, caixas de seleção e ícones feitos à mão** em vez dos componentes da casa. Itens: `bib B1 B6
    B7`, `jogo B1 B2 A12`, `cfg B2 B3 B7 B14`, `soc B1 B2`, `tv B2 B3 B5`, §4.8 e §4.10.
12. **Cores, raios, sombras, durações e tamanhos de fonte literais.** Itens: `bib B5 B8 B9`, `cfg B4 B5`, `soc B4 B5
    B7 B9`, `tv B1 B6 B7`, `jogo B3`, §4.1–4.5 e §4.11.

## Erros que só aparecem numa tela (A, por ordem de gravidade)

- **TV**:
  - `tv A2`: buscar por cima de Configurações ou Amigos abre o jogo escondido atrás.
  - `tv A1`: "Biblioteca" do menu Start não navega.
  - `tv A3`: a lista de Amigos não rola até o foco.
  - Dicas da barra que mentem: `tv A4 A5 A7 A8 A9 A10 A14`.
  - `tv A12`: texto abaixo de 15/20px.
  - `tv A13`: o histórico de mensagens não rola pelo controle.
- **Configurações**:
  - `cfg A2`: o rascunho do emulador some sem aviso.
  - `cfg A10`: o filtro sem resultado deixa a tela incoerente.
  - `cfg A12`: o passo concluído das Boas-vindas só difere pela cor.
  - `cfg A13`: raridade com ponto decimal em PT.
  - `cfg A14`: plural fixo nas contagens.
- **Amigos**:
  - `soc A1`: não cabe em 560px.
  - `soc A2`: o foco não vai para o painel que abre.
  - `soc A6`: clique morto em amigo sem conversa.
  - `soc A14`: rolagem puxada ao fim.
- **Biblioteca**:
  - `bib A9`: o destaque gira sozinho sem pausa.
  - `bib A10`: menus "Ordem" sem setas.
  - `bib A11`: "Congelar em coleção" sem progresso.
- **Jogo e edição**:
  - `jogo A1`: a escolha de arte não é botão para o leitor de tela.
  - `jogo A2`: as abas da edição não têm setas.
  - `jogo A5`: texto de 9–11px.
  - `jogo A7`: HelpPopover sem foco.
  - `jogo A8`: desabilitado sem motivo.
  - `jogo A10`: dois botões primários na mesma aba.

## Plano

Ordem: primeiro as peças comuns, depois os erros de cada tela, por último a consistência. Fica para o fim o que
muda o visual aprovado.

1. **Peças comuns (base)**, em `src/ui`:
   - Foco: regra global `:focus-visible` com 2px `--primary` e offset de 2px. Tirar os `outline: none` sem
     substituto (problema 1).
   - Estado de erro: um componente com a mensagem e "Tentar de novo", usado no lugar do vazio quando `isError`
     (problema 2).
   - Toast:
     - aceitar uma ação ("Desfazer", "Tentar de novo");
     - o erro fica até ser fechado e pausa no hover/foco;
     - erro e info com ícone diferente, não só a cor (problemas 4 e 6).
   - `ConfirmDialog` sobre o `DialogFrame`, para apagar o que não volta (problema 4).
   - `--danger` em `tokens.css`, o mesmo do Plano 11D. Se o 11D já tiver criado, reaproveitar.
   - Pilha de camadas: `modalOpen()` em todos os atalhos globais. Esc e B só fecham a camada de cima (problema 5).
   - Teste: vitest do Toast com ação e do ConfirmDialog. Teste do atalho Ctrl+, com diálogo aberto.
2. **Falhas engolidas e apagar sem volta** (problemas 3 e 4): usar as peças do passo 1 em cada item listado. Não
   apagar da lista o que falhou no servidor.
3. **Erros da TV** (`tv A1–A14`):
   - `open()` fecha as telas por cima;
   - "Biblioteca" navega;
   - `data-sy` em Amigos;
   - fallback de `back` no `onAction`;
   - dicas só com ações que existem;
   - texto ≥ 15/20px.
   - Teste: os testes da TV cobram B em carregamento e a busca por cima de Configurações.
4. **Erros das outras telas**, pelos relatórios: `cfg A1–A14`, `soc A1–A14`, `bib A1–A14` e `jogo A1–A12`, menos o
   que o passo 1 já resolveu.
5. **Componentes da casa** (problema 11):
   - trocar `<button>`, campos, caixas de seleção, `title` e caracteres-ícone por `Button`, `.field`, `.check`,
     `Tooltip` e `ui/icons.tsx`;
   - mesmo visual, só a peça muda;
   - juntar os 6 "focáveis que reagem ao A" da TV (`tv B5`).
6. **Valores literais** (problema 12): cores, raios, sombras, durações e fontes vão para os tokens. Os painéis da
   TV seguem o tema claro (`tv B7`).
7. **Mudanças que alteram o visual aprovado.** *Precisam do seu ok:*
   - **`--text-dim` mais claro** no tema escuro e mais escuro no claro, até 4,5:1 (problema 9). Atinge todas as
     telas, um pouco.
   - **`.mono` sem CAIXA ALTA** em texto que o jogador digita ou confere: caminhos, argumentos e scripts. Rótulos de
     seção continuam em caixa alta. A caixa alta sai do i18n e vai para o CSS (problema 10).
   - **Borda dos campos** `--line` até 3:1 (`bib B10`): o guia pede, mas o visual aprovado usa uma borda bem
     discreta.
   - **Configurações com um botão cheio por área** (`cfg B1`): hoje são ~12 `solid` na mesma tela.
   - **Destaque "continuar jogando"** com botão de pausar e pontos maiores (`bib A9`).
8. **Conferência com fotos** (todos os itens C), pelo subagente `fotos-teste`:
   - janela em 1024px e 560px (Amigos), em PT e EN;
   - tema claro e escuro;
   - TV com controle;
   - zoom de 200%.
   Corrigir o que aparecer.
9. **Fechamento:**
   - riscar no §4 do guia o que foi resolvido e acrescentar as regras novas: ConfirmDialog, estado de erro e
     Toast com ação;
   - atualizar os manuais se algo visível mudar;
   - rodar tsc, vitest e `cargo test -j 2`.

## Onde fazer

- O passo 1 vem antes de tudo e mexe em `src/ui`, que todas as telas usam. Por isso é feito numa sessão só.
- Depois dele, os passos 2–6 dividem por área sem arquivo em comum: biblioteca, jogo/edição, configurações,
  Amigos e TV. Podem ser até 3 sessões locais ao mesmo tempo.
- `social.css` é usado pela janela de Amigos, pela TV e pelo overlay. Quem mexer nele avisa as outras sessões.
- O Plano 11D (overlay) também cria `--danger` e mexe em foco. Melhor juntar o branch do overlay antes do passo 1,
  ou o passo 1 cria `--danger` e o 11D reaproveita.
