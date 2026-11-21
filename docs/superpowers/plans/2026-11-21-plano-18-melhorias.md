# Plano 18 · Melhorias e problemas: plano de implementação

Spec: `docs/superpowers/specs/2026-11-21-plano-18-melhorias-design.md`. Build e teste Rust só pela fila
(`pwsh -NoProfile -File ~/.claude/scripts/fila-build.ps1 -Nome plano-18 cargo test --jobs 2 --package launcher-core ...`),
saída longa em arquivo. Um commit por tarefa, em português, sem autoria.

## T1 · Cliente do PCGamingWiki (`metadata/pcgamingwiki.rs`)
- `Pcgw::new(http, base_url)`; `lookup(&Game) -> Result<Option<Fetched>, PcgwError>`; `Fetched { page, data }`.
- Achar a página: Steam (`Steam_AppID HOLDS`), GOG (`GOGcom_ID HOLDS`), nome exato normalizado nas outras fontes.
- Ler campos (API, Video, Input) numa consulta cada e as seções (`action=parse&prop=sections`); montar `PcgwData` (§5 da spec).
- Cloudflare = 403/503 → `PcgwError::Blocked`; rede → `Error`. Nomes de campos numa constante `FIELDS`.
- Testes com `wiremock` (achar por AppID/GOG/nome, campos, seções, não achada, 403 HTML, rede).

## T2 · Banco (`library/pcgw.rs` + migração)
- Tabela `pcgw` (§4), `Pcgw::get/put`, prazos por estado com o relógio injetado, `fill_graphics_api` (só se vazio).
- Testes: migração, prazos, `dx9` só com Direct3D = 9, detecção pelo processo vence depois.

## T3 · Núcleo (`lib.rs`)
- `Core::game_pcgw(id) -> PcgwView` (guardado + `refreshing`), `Core::refresh_pcgw(id, force)` async,
  `CoreEvent::PcgwChanged`; só fontes elegíveis; "tentar de novo" com 1 min de intervalo.
- `launch_game` grava `hdr.prisma` (`1`/`0`).
- Testes: núcleo com `wiremock`; **HDR ponta a ponta** com Prisma falso pelo pipe (sessão, tempo, `running_games`,
  shell sem chamadas) e a volta ao jeito de sempre com `not_supported`.

## T4 · Tauri e dados do front
- Comandos `game_pcgw`, `game_pcgw_refresh`; evento `pcgwChanged`; `types.ts`, `api.ts`, `queries.ts`, `events.ts`.

## T5 · Interface (`PcgwSection.tsx`, `game.css`, i18n PT/EN)
- Seção na `GamePage` (n=04; Conquistas 05; Capturas 06), chips, cartões HDR e Shaders, grupos, estados, rodapé.
- Testes de componente em todos os estados; checklist da §3 do `GUIA_DESIGN.md`.

## T6 · Manuais
- `docs/guide/GUIA.md`, `docs/guide/GUIDE.md` e o do launcher (`src/data/guide.ts`), no mesmo commit da tela.

## T7 · Fechamento
- Testes Rust e do front passam sem rede; `/ponytail:ponytail-review`, corrigir tudo; relatório com as pastas criadas.
