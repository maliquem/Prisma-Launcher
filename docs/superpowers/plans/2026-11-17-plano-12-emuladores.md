# Plano 12 · Emuladores e ROMs — tarefas

Spec: `docs/superpowers/specs/2026-11-17-plano-12-emuladores-design.md` (aprovada em 2026-11-17).
Regras: testes sem rede, sem registro e sem pastas do usuário (fixtures em pasta temporária); `cargo test -j 2`;
só `src/data` importa `@tauri-apps`; mudou o que o jogador vê, `docs/guide/GUIA.md` e `GUIDE.md` no mesmo commit.

## 1. Fonte Emulador e plataforma do jogo
- `SourceId::Emulator` ("emulator", "Emuladores"); `ImportedGame.platform: Option<String>` (lojas passam `None`).
- Migração V12: `games.platform`, `emulators`, `emulator_profiles`, `rom_folders`, `game_actions.profile_id`.
- `Games::reconcile` grava e compara `platform`; `platform::resolve` usa a plataforma da importação depois da
  edição manual e antes do IGDB.
- Testes: migração cria as tabelas; reconcile grava a plataforma; resolve prefere a edição e depois a importação.

## 2. Presets e cadastro
- `emulators/presets.rs`: standalones da §3 e cores do RetroArch (dll, plataformas, extensões).
- `emulators/store.rs`: CRUD de emuladores e perfis, padrão por plataforma (`emulator.default.<Plataforma>`),
  fallback (primeiro perfil ativo, standalone antes de core).
- Testes: perfil "Core (Plataforma)", só cores com dll ficam ativos, fallback.

## 3. Achar instalados e ícones
- Varredura do primeiro nível das raízes passadas como parâmetro; sem duplicar exe já cadastrado.
- Ícone do exe pelo `Thumbnailer`, gravado na pasta de mídia; sem ícone, iniciais na interface.
- Testes com pasta temporária e thumbnailer falso.

## 4. Varredura de ROMs
- Regras de arquivo da §5 (extensões aceitas, `.cue`/`.m3u`, saves fora), nome limpo, source_id por blake3.
- `EmulatorSource` lê `rom_folders` e entra no `import_all`.
- Testes com árvore de ROMs falsa.

## 5. Jogar
- `LaunchSpec::Emulator { rom, profile }` resolvido no núcleo em `Exe` com as variáveis da §2; erro `no_emulator`.
- `ActionKind::Emulator` com `profile_id`; rastreio pela pasta do exe do emulador.
- Testes de resolução das variáveis e do perfil (jogo, pasta, padrão).

## 6. Agenda
- Ao abrir: pastas "ao abrir" e diárias com mais de 24 h; checagem de hora em hora; `last_scan` atualizado.
- Teste com `FakeClock`.

## 7. Metadados
- IGDB prefere o lançamento na plataforma do jogo.

## 8. RetroAchievements
- Hash (MD5; NES sem cabeçalho iNES; SNES sem 512 bytes; N64 em ordem z64; primeiro arquivo do zip).
- Fonte `retroachievements` com credenciais `retroachievements.user` / `.key`; cache `game.<id>.ra_game`.
- Testes de hash com bytes fixos e de parse com JSON de fixture.

## 9. Comandos Tauri e `src/data`
- Listar/salvar emuladores, perfis, padrões e pastas; achar instalados; varrer agora; ícone.

## 10. Interface
- Configurações → Configurar emuladores (Emuladores / Plataformas / Pastas de ROMs).
- Adicionar jogos com abas Programa / ROMs; Editar jogo → Ações tipo Emulador; campos do RA em Chaves;
  fonte "Emuladores" nos filtros e na boas-vindas.

## 11. Textos e guias
- pt-BR e en; seção no GUIA.md e GUIDE.md; tsc + vitest + cargo test.
