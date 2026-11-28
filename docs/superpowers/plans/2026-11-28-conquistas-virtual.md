# Ficha conquistas-virtual (estudo: seção "Estudo" abaixo)
Meta: abrir Conquistas com 666 itens bem abaixo de hoje | hoje (só a tela, banco): desktop 610–990 ms, TV 210–470 ms | app inteiro (otim-b): 1574 / 699 ms
Cena: 1 jogo, 666 conquistas, ícones 64 px sintéticos, Chrome headless 1920x1080, build de produção
Medir: `PERF_OUT=<pasta> npx vite build --config perf-ach/vite.perf.ts` (pela fila); `node perf-ach/medir.mjs <pasta> "v=desk" 3` e `"v=tv"`; fases: `node perf-ach/trace.mjs <pasta> "v=desk"`
Conta desktop (669 ms): script React 313 + pintura 175 + layout 151 + estilo 75 + pré-pintura/camadas 72 + GC 19; não explicado ~0 (tudo dentro de RunTask 659)
Conta TV (375 ms): script 184 + layout 92 + eventos 33 + estilo 18 + pré-pintura 18 + GC 18; não explicado ~12
Todos os custos são proporcionais aos 666 blocos no DOM; ~30 visíveis por vez.
Ganho somado esperado: ~90% do custo da abertura e dos filtros (só ~40–60 blocos montados)

1. [x] Desktop: virtualizar `.achp-tiles` por fileira (`useVirtualizer`, rolagem em `.achp-main`, `scrollMargin`, colunas pela largura, altura medida) | por que ganha: 666 → ~50 blocos | espera: abrir < 150 ms | testa sem build completo: banco perf-ach | deu: abrir 582–1053 → 46–135 ms, 666 → 28 blocos; filtros/ordem 85–350 → 16–34 ms
2. [x] Desktop: entrada animada só nos blocos da primeira tela e na troca de filtro/ordem; fileira montada ao rolar entra sem animação | espera: igual | testa: banco + vitest | deu: fotos antes/depois iguais; reabrir com cache 467–572 → 24–38 ms
3. [x] Desktop: `target` (Ir para › conquista) rola até a fileira antes de focar | testa: vitest | deu: ok (teste a59 de 60; jsdom precisa de scrollHeight, senão o virtualizador prende em 0)
4. [x] TV: virtualizar `.tv-atiles` (4 colunas, 236 px + 24 px), item focado sempre montado (`rangeExtractor`), passo do foco chega ao último item | espera: abrir < 120 ms | testa: banco (`toEnd` chega ao último) + vitest | deu: abrir 278–290 → 30–104 ms, 666 → 24 blocos; até o fim 166 passos em 1,4 s, chega a a662; fileira 0 sempre montada (filtro lá embaixo)
5. [x] staleTime global: medido, não aplicar (ver Estudo) | deu: não aplicado
6. [x] Testes: foco da TV chega ao último item; filtro com lista virtualizada (desktop e TV) | deu: 4 testes novos; Shell.test dá tamanho ao jsdom na aba Conquistas
Barreira: 2 resultados longe do esperado, ou erro que volta → parar e voltar ao estudo

## Estudo (2026-11-28, banco perf-ach, fora do git)
- Antes, desktop (3 rodadas): abrir 613/824/788 ms; filtro Bloqueadas 81–111; Todas 276–373; ordem Raridade 311–377; rolar p95 9,4–11,8 ms.
- Antes, TV: abrir 467/219/208 ms; 30 passos para baixo 128–150 ms; até o fim 136 passos em 1,9–2,5 s; filtros 15–89 ms.
- staleTime global 30 s (3 rodadas cada): reabrir a tela com cache quente 469–671 ms contra 471–512 ms com 0; poupa 3 IPC (`get_achievements`, `get_game`, `achievement_highlights`), mas o dado repetido não re-renderiza (structural sharing) e o IPC corre em segundo plano com o cache na tela. Sem ganho medido: não aplicar. O custo no Rust dessas 3 consultas não foi medido.
- Depois (mesma corrida, alternado com o antes, `-Sozinho`): desktop abrir 135/46/71 ms (antes 582/1053/880); TV 104/30/38 (antes 288/290/278).
- Custo novo: rolar o desktop monta fileiras no caminho: p95 12,4–15 ms, pior quadro 18–28 ms (antes 8,7–12,4 / 9–17). Fica abaixo de 16,7 ms no p95; se incomodar, medir `overscan` maior.
- Armadilhas herdadas (otim-b): `content-visibility: auto` e `loading="lazy"` com tamanho em % pioram a rolagem; não usar.
