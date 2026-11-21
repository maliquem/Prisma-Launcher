# Plano: RetroAchievements para emuladores e recomps

Spec: `docs/superpowers/specs/2026-11-21-retroachievements-design.md`. Commits em português, sem `package-lock.json`.
Build e teste Rust só pela fila (`-Nome retroach`, `-j 2`).

## Tarefas

1. **Hash de disco** (`crates/launcher-core/src/achievements/disc.rs`)
   - `disc_hash(path, kind) -> Option<String>`: abre `.cue` (primeira faixa), `.m3u` (primeiro disco), `.iso/.bin/.img`;
     detecta o setor (2048, ou 2352 com 16/24 de deslocamento) pelo `CD001`; lê `SYSTEM.CNF` (`BOOT`/`BOOT2`),
     acha o executável na raiz e faz MD5 de nome + conteúdo. PS1: tamanho do cabeçalho `PS-X EXE` + 2048; PS2:
     tamanho do arquivo (até 32 MB).
   - Testes: imagem ISO montada em memória (PS1 e PS2, `.iso`, `.bin` de 2352 e `.cue`).
2. **Cliente do RA** (`retroachievements.rs`, reescrita)
   - Lista de sistemas e de jogos com cache em disco (7 dias, usa o vencido se a rede falha); tradução de nomes do RA.
   - Casamento: escolha dela > marca do recomp > hash > título (regras da spec); estados e candidatos.
   - `fetch` usa o casamento; `handles` aceita Emulador, Recomp e Manual.
   - Testes (`tests/retroachievements.rs`): respostas gravadas em `tests/fixtures/ra/` com wiremock: título único,
     ambíguo, hash vence título, `~Hack~` ignorado, escolha dela, marca do recomp, "sem conquistas", console
     desconhecido, cache (uma chamada só) e cache vencido com rede fora.
3. **Core e comandos**
   - `ra.game` em `override_key_known`; `RecompMark.retroachievements`.
   - `Core::ra_status`, `ra_match`, `ra_search`, `ra_set_game`; a fonte recebe `Db`, pasta de cache e o `Resolver` de plataforma.
   - Comandos Tauri e tipos/`api.ts`; testes do core com `FakeCredentials`/wiremock.
4. **Front**
   - `RaPicker` (diálogo com busca), `RaStatus` em Configurações > Chaves, painel do jogo (origem, Trocar jogo,
     Escolher jogo), aba Conquistas na edição; busca de novo ao abrir a página (10 min).
   - i18n pt-BR e en; testes de componente. Checklist da seção 3 do `GUIA_DESIGN.md`.
5. **Manuais** (`docs/guide/GUIA.md` e `GUIDE.md`): seção RetroAchievements, no mesmo commit da tela.
6. **Revisão** `/ponytail:ponytail-review`: corrigir, listar o que ficou.

## Ordem

1 → 2 → 3 (core fechado e testado) → 4 + 5 → 6. Um commit por tarefa.
