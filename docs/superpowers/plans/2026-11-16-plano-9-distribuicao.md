# Plano 9: distribuição e pendências — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deixar o launcher pronto para o primeiro release público: instalador NSIS, atualização assinada,
guia do usuário, tela de boas-vindas, conquistas em paralelo com progresso, causa da corrupção do
`library.db` e as pendências dos roteiros anteriores.

**Spec:** `docs/superpowers/specs/2026-11-16-plano-9-distribuicao-design.md`.

**Tech Stack:** Rust (`crates/launcher-core`, `src-tauri`), Tauri 2 + plugins updater/process, React 19,
TypeScript, Vitest, wiremock, SQLite (rusqlite).

## Global Constraints

- Um commit por task, em português, sem linha de atribuição. Sem push, tag, release ou merge.
- Não mexer em `K:\src\Prisma` nem em `K:\src\Prisma-link` (ler pode). Não mexer nos arquivos da autora em
  `%APPDATA%\Prisma Launcher`: investigação só sobre cópias no scratchpad.
- Nenhum segredo no repositório. A chave privada do updater e a senha são da autora.
- Testes sem rede real, sem registro do Windows, sem pastas da autora. `cargo test -j 2`, `npx tsc --noEmit`,
  `npx vitest run`. Saída longa para arquivo.
- `package-lock.json` só entra no commit da task que adiciona pacote npm (Task 8).
- Todo texto visível passa por `t()`, com chave em `src/data/i18n/pt-BR.json` e `en.json`; a versão em inglês
  é feita pelo agente `tradutor` no fim de cada task de interface.
- Sem migração nova: as chaves novas vão para a tabela `settings` que já existe.

## Chaves de settings novas

| Chave | Valor | Quem lê |
|---|---|---|
| `welcome.done` | `true` | `App.tsx` |
| `updates.auto_check` | `true`/`false` (ausente = `true`) | `src/data/updates.ts` |
| `updates.last_check` | segundos desde 1970 | idem |
| `captures.extra_dir` | caminho | `Core::player_captures` |
| `startup.minimized` | `true`/`false` | Configurações; o `Run` guarda `--minimized` |

## Review Focus

- **Download do Prisma adulterado** (hash ou assinatura errados, tag v2): nada é aberto e o arquivo some.
  Testes na Task 7.
- **Duas instâncias / cópia com o app aberto:** checkpoint ao sair e o que a investigação achar. Task 1.
- **Conquistas em paralelo:** o `Mutex` do `Db` não pode ficar preso durante um `await`; uma falha não para as
  outras; o progresso chega a `total` mesmo com falhas. Task 2.
- **Boas-vindas fechada no meio:** cada passo grava na hora; reabrir mostra o que já foi escolhido. Task 10.
- **Atualização com a janela na bandeja:** não abre diálogo escondido. Task 8.

---

### Task 1: Corrupção do `library.db` — investigação e checkpoint ao sair

**Files:** `crates/launcher-core/src/library/db.rs`, `crates/launcher-core/src/library/tests.rs`,
`crates/launcher-core/src/lib.rs` (método `Core::close`), `src-tauri/src/lib.rs` (`RunEvent::Exit`),
spec (seção "Resultado").

- [ ] Copiar `library.db.corrompido` e `library.db.corrompido-*-wal/-shm` para o scratchpad. Rodar
  `PRAGMA integrity_check` (sqlite3 do rusqlite via um teste `#[ignore]` ou o `sqlite3.exe` se houver) e
  anotar tabelas, páginas e se o erro some sem o `-wal`.
- [ ] Listar todo lugar que abre o arquivo (`Db::open`, `backup`, `set_aside`) e conferir se o
  `tauri-plugin-single-instance` cobre `--fullscreen` e `tauri dev` com release aberto ao mesmo tempo.
- [ ] Teste que reproduz o caso da cópia: escreve em WAL, copia só o `.db`, escreve mais, restaura o `.db`
  velho ao lado do `-wal` novo e confere que `Db::open` põe de lado e recria (já deve passar desde 8e458ec);
  e outro que, depois de `Db::checkpoint()`, a cópia só do `.db` abre inteira.
- [ ] `Db::checkpoint()` = `PRAGMA wal_checkpoint(TRUNCATE)`; `Core::close()` chama; `RunEvent::Exit` chama
  depois de fechar as sessões. Erro só vai para o log.
- [ ] Escrever o resultado na spec, seção "Resultado": causa achada ou hipóteses descartadas e a que sobrou.
- [ ] `cargo test -j 2 -p launcher-core library`, commit "banco: checkpoint ao sair e resultado da investigação
  da corrupção".

### Task 2: Conquistas em paralelo com eventos de progresso

**Files:** `crates/launcher-core/src/lib.rs` (`refresh_achievements`, `download_achievement_icons`),
`crates/launcher-core/src/events.rs`, `src-tauri/src/state.rs` (repassa eventos), testes no núcleo.

- [ ] `CoreEvent::AchievementsProgress { done: u32, total: u32 }` e
  `AchievementsFinished { updated: u32, failed: u32 }` (serde camelCase como os outros).
- [ ] `refresh_achievements`: lista os jogos, emite `Progress {0,total}`, roda até 4 jogos ao mesmo tempo
  (`tokio::task::JoinSet` + `Semaphore`, sem crate nova); cada um emite `Progress` ao terminar, com ou sem
  erro. `AchievementsUpdated` por jogo alterado continua. No fim, `Finished`.
- [ ] Ícones de um jogo: até 8 ao mesmo tempo, mesmo esquema. Nada segura `db.with` através de `await`.
- [ ] Testes: wiremock com atraso de 200 ms por resposta e 8 jogos termina em menos da metade do tempo
  sequencial; um jogo com 500 ainda conta em `failed` e o último `Progress` tem `done == total`.
- [ ] `cargo test -j 2 -p launcher-core achievements`, commit "conquistas: atualização em paralelo com
  progresso".

### Task 3: Rodapé com o progresso das conquistas

**Files:** `src/data/events.ts` (ou onde os eventos do núcleo são ouvidos), `src/desktop/StatusBar.tsx`,
`src/desktop/StatusBar.test.tsx`, i18n.

- [ ] Ouvir `achievementsProgress`/`achievementsFinished`; o rodapé mostra "Conquistas 12/84" enquanto roda e
  some no `Finished`. Com `failed > 0`, um aviso curto "N jogos falharam".
- [ ] Teste vitest com eventos falsos. `tradutor` para o `en.json`.
- [ ] `npx vitest run src/desktop`, commit "rodapé: progresso das conquistas".

### Task 3b: Aba Conquistas

**Files:** `crates/launcher-core/src/achievements/mod.rs` (consulta dos destaques), `lib.rs`
(`Core::achievement_highlights`), `src-tauri/src/commands.rs`, `src/data/api.ts`, `src/data/types.ts`,
`src/desktop/TopBar.tsx`, `src/desktop/Shell.tsx`, `src/desktop/achievements/{AchievementsPage,GameAchievements}.tsx`
(+ testes, css com os tokens do Plano 5), i18n.

- [ ] `achievement_highlights(limit)` → `{ recent: [...], rarest: [...] }`, cada item com `gameId`, nome do
  jogo, `apiName`, nome, ícone, `rarity`, `unlockedAt`. Teste com banco em memória.
- [ ] Item "Conquistas" na barra do alto que troca a área principal pela página (não é filtro da biblioteca).
- [ ] Página: totais, últimas, mais raras, lista com filtros e ordem; clique abre a lista do jogo com Voltar
  e Abrir a página do jogo. Reaproveitar o componente de conquistas da página do jogo.
- [ ] Atualiza com `achievementsUpdated`. Testes vitest com API falsa. `tradutor`.
- [ ] Commit "aba Conquistas com todas as lojas".

### Task 4: Detecção das lojas

**Files:** `crates/launcher-core/src/sources/mod.rs` (função `detect_stores`), `lib.rs`
(`Core::detect_stores`), `src-tauri/src/commands.rs`, `src/data/api.ts`.

- [ ] `StoreScan { steam: Option<SteamFound { accounts: Vec<SteamAccount{id, name}>, active: Option<u32> }>,
  epic: bool, gog: bool }`. Steam por `steam_root` + `loginusers.vdf` (nome e `MostRecent`, reaproveitando
  o parser de `active_account`); Epic pela pasta de manifests que `EpicSource::new` já usa; GOG pelo
  registro que `GogSource` já lê.
- [ ] Testes com `FakeRegistry`/pastas temporárias: nenhuma loja, Steam com duas contas, Epic e GOG.
- [ ] Comando `detect_stores` e tipo no `api.ts`. Commit "lojas: detecção para a boas-vindas".

### Task 5: Pasta extra de capturas

**Files:** `crates/launcher-core/src/captures/mod.rs` (`CaptureOrigin::Folder`), `lib.rs`
(`player_captures` lê `captures.extra_dir`), `src/desktop/settings/General.tsx` (ou a aba que já mostra
captura), front que traduz a origem, i18n.

- [ ] Origem nova `Folder`; arquivos da pasta extra filtrados pelas sessões, como o Game Bar; pasta repetida
  entra uma vez.
- [ ] Configurações: campo com o caminho, **Escolher** (plugin-dialog `open({directory:true})`) e **Limpar**.
  Componente reaproveitado pela boas-vindas (Task 11).
- [ ] Testes: Rust com pasta temporária e sessão; vitest do campo. `tradutor`. Commit "capturas: pasta extra
  escolhida pela pessoa".

### Task 6: Abrir com o Windows e `--minimized`

**Files:** `crates/launcher-core/src/sys/autostart.rs` (trait `Autostart` com `get/set`, `WinAutostart`
via `winreg` em `HKCU\...\Run`, `MemoryAutostart` para testes), `src-tauri/src/state.rs`
(`wants_minimized`), `src-tauri/src/lib.rs` (não mostra a janela ao abrir com `--minimized`),
`commands.rs` (`get_autostart`/`set_autostart`), `General.tsx`, i18n.

- [ ] Valor `Prisma Launcher` = `"<exe atual>" [--minimized]`. `set(false)` apaga o valor.
- [ ] `--minimized`: janela começa escondida e o ícone da bandeja aparece; segunda instância mostra a janela
  (single-instance já faz).
- [ ] Configurações: "Abrir com o Windows" e, abaixo, "Abrir escondido na bandeja".
- [ ] Testes: `wants_minimized` como `wants_fullscreen`; `MemoryAutostart` com e sem `--minimized`; vitest.
- [ ] `tradutor`. Commit "abrir com o Windows, escondido na bandeja se quiser".

### Task 7: Baixar e conferir o Prisma

**Files:** `crates/launcher-core/src/prisma_download.rs`, `res/prisma-update-key.pub` (cópia dos 64 bytes de
`K:\src\Prisma\res\update-key.pub`), `Cargo.toml` (workspace: `p256` com `ecdsa`, `sha2`), `lib.rs`
(`Core::download_prisma`), `events.rs` (`PrismaDownloadProgress { got, total }`), `commands.rs`, `api.ts`.

- [ ] `latest(api_base)`: GET `{api_base}/repos/maliquem/Prisma/releases/latest` (User-Agent genérico
  `Prisma-Launcher`), acha `tag_name` e os assets `Prisma.exe` e `Prisma.exe.sig`. Tag fora de `v1.x.y` →
  `PrismaDownloadError::Incompatible`.
- [ ] Baixa os dois para `<data>/downloads/` (arquivo `.part`, renomeia no fim), emitindo progresso.
- [ ] `verify(bytes, sig, version, pubkey)`: SHA-256 em hex minúsculo, mensagem
  `"Prisma {version}\n{hash}"`, `VerifyingKey::from_encoded_point` com `0x04‖x‖y`, `Signature::from_slice`.
  Falhou → apaga e devolve `BadSignature`.
- [ ] Depois de conferido, abre o exe pelo `Shell` (`WinShell`/falso nos testes).
- [ ] Testes com wiremock e um par gerado no teste (`p256::ecdsa::SigningKey::random`), injetando a chave
  pública: sucesso abre o exe; assinatura errada, hash trocado e tag `v2.0.0` não abrem e não deixam arquivo.
  Um teste confere que `res/prisma-update-key.pub` tem 64 bytes.
- [ ] Commit "prisma: baixar do release oficial, conferir assinatura e abrir".

### Task 8: Atualização do launcher (plugin updater)

**Files:** `src-tauri/Cargo.toml` (`tauri-plugin-updater`, `tauri-plugin-process`), `src-tauri/src/lib.rs`,
`src-tauri/capabilities/default.json` (`updater:default`, `process:allow-restart`),
`src-tauri/tauri.conf.json` (`bundle.createUpdaterArtifacts`, `plugins.updater`), `package.json`
(`@tauri-apps/plugin-updater`, `@tauri-apps/plugin-process`), `src/data/updates.ts`,
`src/desktop/UpdateDialog.tsx`, `General.tsx`, `docs/RELEASE.md`, i18n.

- [ ] **Parar e pedir à autora** que rode `npx tauri signer generate -w %USERPROFILE%\.tauri\prisma-launcher.key`
  e mande o conteúdo do `.pub`. Só a chave pública entra em `plugins.updater.pubkey`. Endpoint
  `https://github.com/maliquem/Prisma-Launcher/releases/latest/download/latest.json`,
  `windows.installMode = "passive"`.
- [ ] `updates.ts`: `shouldCheck(now, settings)` (24 h, `auto_check`), `checkNow()` (wrapper do `check()`),
  `install(update, onProgress)` → `downloadAndInstall` + `relaunch()`.
- [ ] Na abertura: se `shouldCheck`, confere; com versão nova e `document.visibilityState === 'visible'`,
  abre `UpdateDialog`; senão guarda e abre no próximo `visibilitychange` visível.
- [ ] Configurações: "Procurar atualizações automaticamente" e "Procurar agora".
- [ ] `docs/RELEASE.md`: gerar a chave, guardar cópia, variáveis `TAURI_SIGNING_PRIVATE_KEY_PATH` e
  `..._PASSWORD`, subir versão em `tauri.conf.json`/`Cargo.toml`/`package.json`, build, o que subir no release
  (`*-setup.exe`, `*.sig`, `latest.json` com o formato do updater).
- [ ] Testes vitest com o plugin falso (`vi.mock`): `shouldCheck`, diálogo só visível, "Agora não".
- [ ] `tradutor`. Commit "atualização do launcher assinada pelo plugin updater" (inclui `package-lock.json`).

### Task 9: Instalador NSIS

**Files:** `src-tauri/tauri.conf.json`.

- [ ] `bundle.targets = ["nsis"]`, `bundle.windows.nsis = { installMode: "currentUser", languages:
  ["English", "PortugueseBR"], displayLanguageSelector: false }`, `publisher`, `shortDescription`,
  `licenseFile` se houver `LICENSE`.
- [ ] Conferir com `npx tauri build --help`/schema que as chaves são válidas (`npx tsc` não pega isso;
  `cargo check -j 2 -p prisma-launcher` lê o config). Não compilar release.
- [ ] Commit "instalador NSIS por usuário".

### Task 10: Boas-vindas — estrutura, idioma, comportamento e conquistas

**Files:** `src/desktop/welcome/Welcome.tsx`, `Steps.tsx`, `steps/Language.tsx`, `steps/Behavior.tsx`,
`steps/Achievements.tsx`, `Welcome.test.tsx`, `welcome.css` (tokens do Plano 5), `src/App.tsx`, `General.tsx`
(botão "Abrir a tela de boas-vindas"), i18n.

- [ ] `App.tsx`: sem `welcome.done`, mostra `Welcome` em vez de `Shell`/`TvApp`; ao terminar, segue
  o modo escolhido.
- [ ] Barra de passos, Voltar, Pular, Continuar, Pular tudo. Animação de entrada dos passos com os tokens de
  movimento (respeita `prefers-reduced-motion`).
- [ ] Idioma (de `LANGS`, troca na hora), Comportamento (abrir com o Windows, escondido, `window.on_close`,
  `ui.start_fullscreen`, `updates.auto_check`; reaproveita os controles das Configurações), Conquistas
  (liga a importação depois do scan).
- [ ] Testes: cada passo grava a chave certa; pular tudo marca `welcome.done`; reabrir pelas Configurações.
- [ ] `tradutor`. Commit "boas-vindas: estrutura, idioma, comportamento e conquistas".

### Task 11: Boas-vindas — Prisma, lojas, chaves, capturas e resumo

**Files:** `src/desktop/welcome/steps/{Prisma,Stores,Keys,Captures,Summary}.tsx`, testes, i18n.

- [ ] Prisma: instalado → versão; não → texto das funções e **Baixar e abrir o Prisma** com barra de
  progresso (`PrismaDownloadProgress`), erro legível e link para a página de releases.
- [ ] Lojas: `detect_stores`, chama `refresh_library` ao entrar, conta ativa da Steam, **Adicionar pasta**
  (`scan_folder`).
- [ ] Chaves: reaproveita os campos de `Keys.tsx` com o link de cada uma; gravar dispara a atualização de
  metadados que já existe.
- [ ] Capturas: componente da Task 5.
- [ ] Resumo: jogos por loja (da lista da biblioteca), avulsos, chaves gravadas, Prisma, e o que está
  rodando; **Ir para a biblioteca**.
- [ ] Testes com a API falsa. `tradutor`. Commit "boas-vindas: Prisma, lojas, chaves, capturas e resumo".

### Task 12: Guia do usuário

**Files:** `docs/guide/GUIDE.md`, `docs/guide/GUIA.md`, `src/data/guide.ts` (URL do guia por idioma),
`General.tsx` e rodapé da boas-vindas (botão **Guia**), i18n.

- [ ] Subagente Haiku escreve o GUIA.md (português) seguindo as seções da spec, a partir do código e das
  specs; outro escreve o GUIDE.md. `revisor-texto` confere os dois contra o código; eu corrijo só o que ele
  marcar.
- [ ] Botão **Guia** abre `https://github.com/maliquem/Prisma-Launcher/blob/main/docs/guide/{GUIA|GUIDE}.md`
  pelo opener.
- [ ] Commit "guia do usuário em português e inglês".

### Task 13: Roteiro da janela e verificação final

**Files:** `docs/superpowers/plans/2026-11-16-plano-9-roteiro.md`.

- [ ] Roteiro com: o que testar das Tasks 1 a 12 na janela; pendências do Plano 4 (itens 4, 5, 6, 8, 12,
  METADADOS 78/84) e do Plano 3 (comparação com a Steam, chaves, paleta). Primeiro passo: fechar o launcher e
  copiar `%APPDATA%\Prisma Launcher`; para ver a boas-vindas sem perder a biblioteca, apagar só a linha
  `welcome.done` da cópia em uso, ou usar o botão nas Configurações.
- [ ] `cargo test -j 2`, `npx tsc --noEmit`, `npx vitest run`, saída em arquivo. Tudo verde.
- [ ] Commit "roteiro do Plano 9". As falhas que a autora achar na janela viram tasks novas aqui.
