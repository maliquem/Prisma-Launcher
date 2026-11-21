# Plano 16 · Metadados: plano de implementação (2026-11-21)

Spec: `docs/superpowers/specs/2026-11-21-plano-16-metadados-design.md`. Build e teste Rust só pela fila
(`fila-build.ps1 -Nome plano-16 ... -j 2`); nada usa rede, registro ou pastas reais.

## Tarefas

1. **`metadata/order.rs`** — `SourceOrder` (`Kind::Text|Art`): `parse(&str)`, `to_setting()`, `load(db, kind)`,
   `rank(provider) -> usize`, `enabled(provider) -> bool`, `default(kind)`. Chaves `metadata.order.text|art`.
   Testes: padrão, `-`, desconhecido, faltante, vazio.
2. **Leitura segue a ordem** — `metadata/mod.rs` (`source_text`, `source_values_by_game`, `text_rank`) e
   `media/mod.rs` (`art_rank`, `best`, `list_thumbs`) passam a receber a `SourceOrder`. Remove
   `DEFAULT_TEXT_ORDER` e `DEFAULT_ART_ORDER`. Testes: ordem global, preferido do jogo ainda vence, usuário vence.
3. **Fila** — `process_game` e `backfill_art` pulam fonte desligada; `apply` descarta texto/arte/capturas de fonte
   desligada no respectivo tipo; `backfill_art` pergunta na ordem de arte. Testes com `Fake`.
4. **IGDB pelo proxy** — `Igdb::with_proxy(Arc<dyn Fn() -> Option<String>>)`; `query` escolhe chaves próprias >
   proxy > `NoCredentials`. Testes em `crates/launcher-core/tests/sgdb_igdb.rs` (wiremock).
5. **Fiação** — `build_providers` recebe o `Db` e monta o fechamento (`igdb.proxy_url`, senão `IGDB_PROXY_URL`);
   `set_setting` de `metadata.order.*` devolve à fila os jogos sem metadados. Testes em `core_tests.rs`.
6. **Worker** — `proxy/igdb-worker/` (`src/index.js`, `wrangler.toml`, `package.json` só com o script de teste,
   `README.md` com o passo a passo, `index.test.mjs` com `node --test`).
7. **Interface** — `src/data/sourceOrder.ts` (parse/serialize espelhando o núcleo), `settings/SourceOrder.tsx`
   (grupo em Integrações), `ProxySettings` em Avançado, dica nova na chave do IGDB, chaves PT/EN. Testes vitest.
8. **Manuais** — `docs/guide/GUIA.md` e `GUIDE.md`.
9. **Revisão** — `/ponytail:ponytail-review`, corrigir, relatório com o que ficou sem corrigir.

Cada tarefa fecha com commit em português; `git add` por caminho (nada de `package-lock.json` nem `.impeccable/`).
