# Plano 14: recomps — plano de implementação

Spec: `docs/superpowers/specs/2026-11-18-plano-14-recomps-design.md`. Testes com `cargo test -j 2`, `npx vitest run`,
`npx tsc --noEmit`. Sem rede, registro real nem pastas da autora.

1. **`SourceId::Recomp`** (`sources/mod.rs`: `as_str`, `display_name`, `parse`) e os `match` que listam fontes
   (`metadata/igdb.rs`, `metadata/steamgriddb.rs`, `platform.rs`). Front: union em `src/data/types.ts`, `SOURCES` em
   `desktop/library.ts`, `welcome/steps.tsx` se listar fontes, `source.recomp` em `en.json` e `pt-BR.json`.
2. **`sources/recomp.rs`**: `RecompSource { registry, app_data }` com os três leitores (`own`, `recomplauncher`,
   `quiver`), `scan` e `version(source_id)`. Testes com `FakeRegistry` e `tempdir`.
3. **Núcleo**: `CoreDeps.app_data` (Windows: `%APPDATA%`; testes: pasta temporária), a fonte na lista de `Core`,
   `recomp_mark`/`search_game`/`looks_like_recomp`/`platforms_by_game` valendo também para `Recomp`.
4. **Página do jogo**: `advanced.version` com a versão da fonte; `RecompMark.manual` (texto ou mapa por idioma) e
   `open_manual` usando a marca quando não há edição; comando `open_recomp_launcher(id)` (o exe do `LaunchSpec` sem
   argumentos, pelo `Shell`). Campo novo no resumo do jogo para o front saber se há manual e launcher. Testes no
   `core_tests.rs`.
5. **Front**: `ActionRow` com Abrir launcher e Manual pela regra nova; `api.ts` com o comando; textos em pt-BR e en;
   checklist da seção 3 do `GUIA_DESIGN.md`. Teste vitest da `ActionRow`.
6. **Guias**: `docs/guide/GUIA.md` e `GUIDE.md` (fonte Recomps, Abrir launcher, versão). Commit.
7. **Recomps da autora** (só com o ok dela): `recomp.json` com `manual` no BoF4 e no WA2, cópia no
   `tools/make_release.py` e em `package_files.txt`, nota no `GUIA_RECOMP_PS1.md`. Commit em cada repositório.
