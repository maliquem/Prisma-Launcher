# Auditoria da interface (src/) - Prisma Launcher

Somente leitura. Carga assumida: 1 usuária, até ~5000 jogos, desktop + TV. Linhas aproximadas (~).

## SHOULD (bugs e lentidão reais)

### 1. Slider de volume perde o último valor
- Arquivos: src/desktop/game/PrismaBar.tsx ~L250-256, src/overlay/PrismaPanel.tsx ~L147-150, src/overlay/HomePanel.tsx ~L67-70
- O que é: `setTimeout(250) -> game({volume}).then(() => setVolume(null))`.
- Problema: arrasta para 50, a chamada sai, arrasta para 60 durante o voo; a resposta zera o estado e o cleanup do efeito cancela o timer do 60. O 60 nunca é enviado e o slider volta.
- Correção: `.then(() => setVolume(v => v === volume ? null : v))`.

### 2. Cada evento do núcleo invalida a lista inteira de jogos
- Arquivo: src/data/events.ts ~L19-45 (metadataUpdated, sessionEnded, achievementsUpdated, needsConfirmation chamam inv(keys.games)).
- Problema: uma varredura de metadados/conquistas em 5000 jogos gera refetch contínuo de 5000 linhas, reordenação e re-render da biblioteca.
- Correção: agrupar invalidações (trailing ~500 ms).

### 3. Home da TV renderiza todos os jogos sem virtualizar
- Arquivos: src/tv/screens/Home.tsx (seção da biblioteca, linhas de 7 com TvCard + img), src/tv/focus/Focus.tsx (`candidates()`/`inView`/`move`).
- Problema: com 5000 jogos são ~5000 cards e imagens; cada toque do direcional roda querySelectorAll + getBoundingClientRect em todos (dezenas de ms).
- Correção: renderizar só as linhas perto do foco (ou no mínimo `loading="lazy"` + `content-visibility`, e limitar linhas).

### 4. Ordenar/filtrar a biblioteca é caro por tecla
- Arquivo: src/desktop/library.ts compare() ~L170-185, visibleGames, matchRules; src/desktop/LibraryContext.tsx (setSearch sem debounce).
- Problema: o comparador chama normalize + localeCompare por comparação; na ordem padrão (última jogada) milhares de jogos nunca jogados empatam e caem no desempate por nome. Medido em node: ~80 ms para ordenar 5000 nomes contra ~9 ms com chave pré-calculada e Intl.Collator. matchRules normaliza nome, desenvolvedora e gêneros por jogo a cada tecla.
- Correção: cache de chave normalizada por jogo (Map por id) e um único Intl.Collator; `useDeferredValue` na busca.

### 5. AddGameDialog varre o disco a cada tecla
- Arquivo: src/desktop/edit/AddGameDialog.tsx ~L26-38 (RomsPanel).
- Problema: `api.previewRoms` roda a cada tecla do caminho; digitar `D:\ROMs\SNES` à mão dispara ~12 varreduras recursivas (o flag `live` descarta o resultado, o backend roda igual).
- Correção: debounce ~400 ms.

### 6. Falhas silenciosas em favoritar e redimensionar
- Arquivos: src/desktop/game/ActionRow.tsx ~L98 (`favorite.mutate` sem onError), src/tv/screens/GamePage.tsx ~L191, src/ui/ResizeHandle.tsx ~L15 (`setSetting.mutate` sem onError).
- Correção: passar onError e mostrar toast.

### 7. Salvar do GameEditDialog não é atômico e permite duplo envio
- Arquivo: src/desktop/edit/game/GameEditDialog.tsx ~L90-110.
- Problema: override, depois patch, depois artes em laço; `pendingArt` não é limpo a cada sucesso. Se a 2ª arte falha, tentar de novo rebaixa as que já foram aplicadas. O botão só desabilita por `save.isPending`.
- Correção: remover cada arte de pendingArt após sucesso; desabilitar durante todo o envio.

### 8. Sem como remover/bloquear amigo ou sair de grupo
- Arquivos: src-tauri/src/lib.rs ~L301-313 registra social_remove, social_block, social_leave_group etc.; src/data/social/api.ts tem os wrappers, mas nenhuma UI os usa e não há chaves i18n.
- Problema: amiga que manda spam não pode ser bloqueada pela interface.
- Correção: ação "Remover/Bloquear" no perfil do amigo e "Sair" no grupo, com texto nos dois idiomas.

## NICE

### 9. ResizeHandle volta e avança
- src/ui/ResizeHandle.tsx ~L9-17, L45-51. Ao soltar, `dragging` vira null e a largura volta ao valor salvo antigo até o refetch; a coluna pula. Correção: setQueryData otimista ou manter a largura arrastada até o valor salvo mudar.

### 10. Chaves React duplicadas em links
- src/desktop/game/DataBlock.tsx ~L102 usa `key={l.url}`; a validação de edição aceita dois links com a mesma URL. Correção: incluir o índice.

### 11. MetadataDownload: JSON.parse sem try/catch
- src/desktop/edit/game/MetadataDownload.tsx `value()` ~L25-30 faz `JSON.parse(row.incoming)` para links sem proteção (o `show()` protege). JSON malformado faz o Aplicar falhar em silêncio. Correção: try/catch.

### 12. Rótulo de linha da TV
- src/tv/screens/Home.tsx ~L240: `part[0].name[0]` dá "undefined" com nome vazio e parte um emoji; com a ordem padrão as letras não significam nada.

### 13. Esc segurado e janela perde foco
- src/tv/input/useInput.ts ~L95-105: o keyup se perde, `escTimer` fica não nulo e o próximo Esc se comporta mal.

### 14. Tamanho da capa e largura da barra lateral se perdem ao sair dentro do debounce
- src/desktop/grid/GridView.tsx (useCoverSize, timer de 300 ms limpo ao desmontar).

### 15. Clique no fundo do diálogo fecha após arrastar seleção de texto
- src/ui/DialogFrame.tsx. Diálogos com rascunho têm o aviso de descarte; AddGameDialog não tem.

### 16. Toasts de erro nunca somem e não têm limite
- src/ui/Toast.tsx.

### 17. Overlay refaz todas as consultas a cada abertura
- src/overlay/OverlayWindow.tsx ~L100 `void qc.invalidateQueries()`.

## Duplicatas (qual manter)
- `save` em src/desktop/LibraryContext.tsx ~L150-165 é idêntico a src/desktop/settings/useSave.ts. Manter useSave.ts e usá-lo no LibraryContext.
- fpsParse/fpsValue: src/overlay/HomePanel.tsx L19-20 e src/tv/screens/GameOptions.tsx L18-19. Manter um em src/ui ou data.
- REPLAY_SECS/RESOLUTIONS: src/desktop/game/PrismaBar.tsx L36-37 e src/overlay/PrismaPanel.tsx L16-17. Manter o de PrismaBar e exportar.
- SOURCES: manter src/desktop/library.ts L73; remover a cópia de src/desktop/welcome/steps.tsx L207.
- `focusables`: src/overlay/nav.ts e src/ui/focusTrap.ts (conferir se os seletores diferem antes de unir).
- `eff`: src/desktop/edit/game/useEditDraft.ts L96 e src/desktop/game/DataBlock.tsx L18.
- Ícones CheckIcon, PadIcon, PlusIcon: src/social/icons.tsx vs src/ui/icons.tsx (PlusIcon também em TopBar.tsx). Manter src/ui/icons.tsx.
- NAME_MAX: src/social/ProfileEditor.tsx e src/tv/screens/Friends.tsx.

## Código morto (grep em src, src-tauri, crates e testes: sem uso)
- src/data/i18n/index.ts `useLang`
- src/data/social/voice.ts `voiceMuted`
- src/data/theme.ts `roleContrast`
- src/desktop/library.ts `continueGame` (só library.test.ts usa; `recentlyPlayed` o substituiu)
- src/data/social/api.ts: socialRemove, socialBlock, socialInviteGroup, socialRemoveFromGroup, socialLeaveGroup (ver achado 8 antes de apagar)

## Verificado e sem problema
- sanitizeHtml (allowlist) e os 3 usos de dangerouslySetInnerHTML (DescriptionEditor, About, AddFriend): seguros. Mensagens de amigos em MessageList/InviteCard renderizadas como texto.
- Nome do arquivo da miniatura `thumb-{hash}.jpg` (media/cache.rs:59): sem achado de imagem velha.

## Não lido / só amostrado
src/desktop/settings (Library, General, SocialSettings, VoiceSettings, CapturesFolder), desktop/game (Captures, Hero, CaptureViewer), tv/screens (Friends, Achievements, Settings, GameOptions, Edit a fundo), social/voice e notify, data/theme.ts, maioria dos testes. O lado Rust só foi amostrado. Nada foi executado; o benchmark de ordenação foi um script solto em node fora do repositório.
