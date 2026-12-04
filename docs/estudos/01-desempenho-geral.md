# Estudo 01: Desempenho geral (Startup, Grade/Detalhe e Loops Rust)

Meta: 1a capa < 300 ms (sem anim. de abertura), JS startup <= 600 KB decodificado, scroll Grade p95 <= 16.6 ms, busca p95 <= 25 ms, troca Detalhe p50 <= 12 ms, `Core::tick()` ocioso < 0.2 ms, `Db::open` < 5 ms, `tray` sem decode repetido.
Hoje (medido, 2026-12-04): startup 538.8 ms (1.22 MB JS decodificado, 540 ms Long Tasks), scroll p50 16.7 ms / p95 25.1 ms (73.8% quadros > 16.6 ms), busca p50 72.6 ms / p95 114.1 ms, troca Detalhe 20.55 ms (`mine`) / 28.2 ms (`game`, 15 IPCs), `Core::tick()` ocioso 17.633 ms, `Db::open` 24.367 ms, 10x `icon_rgba` 6.830 ms.
Conta do atraso:
- CPU ociosa (`Core::tick()`): 17.633 ms medidos = 3x `SysinfoProcesses::running()` (5.947 ms cada = 17.841 ms, ~100% explicado).
- Abertura DB (`Db::open`): 24.367 ms medidos = `Db::save_copy` (22.069 ms, 90.6%) + `PRAGMA quick_check(1)` (0.284 ms) + WAL/pragmas (~2.0 ms).
- Troca Detalhe modo `"game"` vs `"mine"`: 28.20 ms - 20.55 ms = +7.65 ms (cálculo OKLCH/contraste sem memo em `useGameColorStyle`).
- Startup / Busca / Scroll: 540 ms Long Tasks (~1.22 MB JS + `css` 275 KB); re-renders síncronos em `LibraryContext` + `GridView` (`useLayoutEffect` sem deps, `memo` quebrado em `CoverCard`, 2 `motion.div`/card).
Ficha: `docs/fichas/desempenho-geral.md`

## 1. Ambiente e comandos reproduzíveis

- Frontend: `npx vite preview --port 4174 --strictPort` + Chrome Headless (`1280x800`, `Network.clearBrowserCache`), mock `__TAURI_INTERNALS__` com 220 jogos variados (Promise síncrona/microtask). Script: `scratch/perf-study/fe/bench.mjs`, JSON bruto: `scratch/perf-study/fe/fe-baseline.json`.
- Rust (`--release`): binário isolado `prisma-perf-bench` usando `launcher-core` com DB sintético de 250 jogos (`376.832` bytes), 25 sessões extras e 10 PNGs 256x256, rodado pela fila (`fila-build.ps1 -Peso 2 -Sozinho`). Script: `scratch/perf-study/rust-bench/src/main.rs`.

## 2. Medido: Frontend (`dist/` atual, 220 jogos)

### Startup (`ui.anim_open = "false"`)

| Métrica | Valor medido | Observação |
|---|---:|---|
| 1a `.cover-card` visível (`anim_open=false`) | 538.8 ms | Com `anim_open="true"` (padrão): 2467.5 ms (`LogoMotion` espera `t+300`) |
| FCP (`first-contentful-paint`) | 988.0 ms | `domInteractive = 33.4 ms`, `loadEventEnd = 83.7 ms` |
| Long Tasks (> 50 ms) | 2 (540 ms total) | `132 ms` @ `411 ms` + `408 ms` @ `598.5 ms` |
| Recursos iniciais (32 arquivos) | 1.618.517 B decod. | 591.841 B transferido (`582.241 B` gzip/encoded) |
| Chunks JS (22 arquivos) | 1.215.965 B decod. | `App` 394.647 B, `Avatar` 249.639 B, `index` 240.071 B, `GameArt` 143.160 B, `ControllersHud` 50.139 B |
| CSS (1 arquivo, `cssCodeSplit: false`) | 274.628 B decod. | `style.css` único (`vite.config.ts:12`) inclui Desktop, TV, Overlay, Edição |
| Fontes `.woff2` (8 arquivos) | 127.364 B | Geist + Sora + JetBrains Mono |
| IPCs no startup | 67 chamadas | `get_setting`: 23, `plugin:event\|listen`: 27, `list_games`: 2 |

### Runtime (Grade, Detalhe e Busca)

| Cenário | Medido | Causa no código |
|---|---|---|
| Scroll Grade (220 jogos, 61 quadros `rAF`) | p50 `16.7 ms`, p95 `25.1 ms`, máx `25.1 ms` | `45/61` quadros (73.8%) > 16.6 ms; `GridView.tsx:129-131` (`useLayoutEffect` sem array de deps relê `offsetTop` em todo frame), `CoverCard.tsx:62,85` (2 `motion.div` + `layoutId` por card), `CoverCard.tsx:94` sem `decoding="async"` |
| Seleção `Ctrl+clique` na Grade (10x) | p50 `11.45 ms`, p95 `14.3 ms` | `GridView.tsx:148-179`: `onCardClick` depende de `selectedId`/`selectedIndex` e `onCardMenu` de `marked`, quebrando `memo` de `CoverCard` |
| Digitação na busca `TopBar` (10 teclas) | p50 `72.6 ms`, p95 `114.1 ms`, mín `50.5 ms` | `LibraryContext.tsx:182,186,268,282`: `api` (`useMemo`) depende de `state` completo; cada tecla re-renderiza todos os consumidores imediatamente antes de `useDeferredValue` |
| Detalhe: troca de jogo (`"mine"`, 10x) | p50 `20.55 ms`, p95 `63.2 ms` | Remonta `<GamePage key={selectedId} />` (`DetailView.tsx:74`) e dispara `15` IPCs por clique (incluindo `2x get_game`) |
| Detalhe: troca de jogo (`"game"`, 10x) | p50 `28.2 ms`, p95 `31.8 ms` | Soma `+7.65 ms` no p50: `useGameColorStyle` (`theme.ts:254-262`) recalcula `resolveGameVars` (OKLCH + contraste 30 passos) sem `useMemo` a cada render de `TopBar`, `GameList`, `DetailView` e `GamePage` |

## 3. Medido: Backend Rust (`--release`, 250 jogos)

| Operação | min (ms) | med (ms) | p95 (ms) | max (ms) | n | Observação |
|---|---:|---:|---:|---:|---:|---|
| `Db::open` (total na abertura) | 24.150 | 24.367 | 25.289 | 25.289 | 5 | Roda na thread de startup antes de `show_main` (`lib.rs:170,191`) |
| `PRAGMA quick_check(1)` | 0.282 | 0.284 | 0.326 | 0.326 | 5 | 1.2% do `Db::open` |
| `Db::save_copy` (`library.db.copia`) | 21.486 | 22.069 | 22.973 | 22.973 | 5 | **90.6%** do `Db::open` (`db.rs:93`: backup + segundo `quick_check` síncronos) |
| `Core::with_deps` (total) | — | 26.717 | — | — | 1 | Dominado por `Db::open` (`24.367 ms`) |
| `Core::list_games` (250 jogos) | 1.454 | 1.511 | 1.696 | 1.696 | 10 | Já vetorizado; `play_sessions` ainda sem índice em `started_at` |
| `Core::game_detail` (2 lojas, 25 sessões) | 1.073 | 1.124 | 1.195 | 1.195 | 10 | Rápido em 250 jogos; `MediaStore::best` 4x custa < 0.5 ms (baixa prioridade) |
| `Core::tick` ocioso (sem jogo aberto) | 16.695 | **17.633** | 19.188 | 19.188 | 10 | Roda a cada 2 s (`POLL_SECS`) |
| `SysinfoProcesses::running` (1 scan) | 4.973 | 5.947 | 8.365 | 8.365 | 10 | Chamado 3x por `Core::tick` (`restore_steam_overlay`, `sync_steam_global`, `Tracker::tick`) |
| 10x `media::icon_rgba(32)` (PNG 256px) | 6.620 | 6.830 | 7.611 | 7.611 | 10 | Sem cache em memória (`tray.rs:203-206`); `tray::refresh` também roda `list_games` em todo `TrayIconEvent::Enter` (`tray.rs:317`) |

## 4. Hipóteses ainda não medidas em runtime real

- `dist/` real em WebView2 com capas JPEG 300px e backgrounds originais em disco (no mock todas as capas foram PNGs 4x6 em `data:` URI; espera-se ganho adicional de `decoding="async"` e uso de thumb quando aplicável em capas reais).
- Efeito de dividir `en.json` (121.1 KB) / `pt-BR.json` (124.5 KB) via `import()` dinâmico no tempo da Long Task de `408 ms` no startup: medido nos bytes estáticos, ganho em ms a confirmar pós-edição.
- Polling de `prisma.rs:1652` (`EVENTS_POLL = 250 ms`), `guide.rs:90` (`16 ms` só para XInput) e `TvApp.tsx:310` (`prisma_pad_base` 500 ms) não apresentaram impacto alto em CPU no escopo deste bench; manter fora da ficha principal salvo se perfilamento futuro mostrar custo.

## 5. Resultado medido pós-otimização (`34f894e` + `4095b58`)

### Rust (`prisma-perf-bench` `--release` via `fila-build -Sozinho`)

| Operação | Antes (med) | Depois (med) | Variação |
|---|---:|---:|---:|
| `Core::tick` ocioso (mesmo com Steam aberta) | 17.633 ms | **0.095 ms** | **-99.5%** |
| `Db::open` (250 jogos) | 24.367 ms | **2.782 ms** | **-88.6%** |
| `Core::with_deps` | 26.717 ms | **4.755 ms** | **-82.2%** |
| Bandeja (`tray.rs`) | sem cache / hover direto | cache 32 ícones + throttle 5 s | validado em `tray.rs` (`48/48` ok) |

### Frontend (`fe-after3.json` sobre `dist/` final, 3 execuções limpas para startup)

| Métrica | Antes (Baseline) | Depois (`4095b58`) | Variação |
|---|---:|---:|---:|
| JS decodificado na abertura | 1.215.965 B (22 chunks) | **862.983 B** (58 chunks) | **-29.0%** (-353 KB) |
| Long Tasks abertura (total / máx) | 540 ms / 408 ms | **99 ms / 99 ms** (med 3x) | **-81.7% / -75.7%** |
| FCP (`ui.anim_open = "false"`) | 988 ms | **592 ms** (med 3x) | **-40.1%** |
| `domInteractive` | 33.4 ms | **13.4 ms** (med 3x) | **-59.9%** |
| 1a `.cover-card` (`anim_open = "false"`) | 538.8 ms (1x) | **563.2 ms** med (`540.9 ms` mín) | estável (58 chunks HTTP) |
| Seleção `Ctrl+clique` na Grade (p50 / p95) | 11.45 / 14.3 ms | **8.7 / 9.0 ms** | **-24.0% / -37.1%** |
| Busca `TopBar` (p50 / média / p95) | 72.6 / 73.79 / 114.1 ms | **29.45 / 37.84 / 119.4 ms** | **p50 -59.4% / média -48.7%** (`useMorph` no p95) |
| Scroll Grade 220 jogos (média / p95 / >16.6 ms) | 18.05 / 25.1 ms / 45 | **15.72 / 25.1 ms / 35** | **média -12.9%**, -10 quadros >16.6 ms (em `fe-after.json`: 23 a 120Hz `8.3 ms`, 33 a 60Hz `16.6 ms`, 5 >17 ms) |
| Troca no Detalhe (IPCs / troca) | 15 (`2x get_game`) | **12** (sem `2x get_game`, `prisma_status`, `overlay_everywhere`) | **-20%** |
| Troca no Detalhe (`"mine"` / `"game"` p50) | 20.55 / 28.2 ms | 24.7 / 34.05 ms (em `fe-after.json`: 19.9 / 23.35 ms) | estável com cache IPC + memo; `layoutId`/`useMorph` mantidos |
