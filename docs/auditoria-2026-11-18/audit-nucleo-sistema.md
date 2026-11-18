# Auditoria: nucleo e sistema (crates/launcher-core/src) - somente leitura

Nenhum achado "must" confirmado. Linhas sao as do inicio da funcao (worktree planos-15-18).

## SHOULD

### 1. Restore do overlay Steam nunca termina quando a chave ja esta ausente
- overlay/steam_overlay.rs:76 (`restore`), :182 (`set_app_value`)
- `set_app_value(.., None)` devolve None se a chave nao existe (`value?`); `restore` le None como "nao consegui gravar".
- Caso: `disable` grava o journal (before: None), depois a escrita do localconfig falha ou o launcher cai. A chave segue ausente; a entrada fica no journal para sempre, `pending()` fica true e `restore_steam_overlay` (lib.rs:2051, a cada tick de 2 s) reescreve o journal a cada 2 s.
- Correcao: em `restore`, se `before.is_none()` e `get_app_value` e None, contar como feito e remover a entrada.

### 2. localconfig.vdf e journal sem protecao contra corte/corrupcao
- steam_overlay.rs:39 (`write_atomic`), :32 (`read_journal`)
- `fs::write(tmp)` + `rename` sem `sync_all` e sem .bak; o arquivo guarda tempo de jogo/colecoes/favoritos da conta toda. Queda de energia pode deixar vazio.
- `read_journal` transforma JSON corrompido em journal vazio; o proximo `disable` o sobrescreve e perde as outras entradas pendentes (esses jogos ficam com overlay "0" para sempre).
- Correcao: `File::sync_all` antes do rename, manter `localconfig.vdf.bak`, e journal que nao le = erro (nao sobrescrever; mover para .corrupt).

### 3. PowerShellRunner trava se o script deixa filho segurando o pipe
- launch/scripts.rs:56 (`run`), joins em :92-93
- O timeout cobre so o laco `try_wait`. Depois de sair, `out.join()`/`err.join()` esperam EOF. Script com `Start-Process`/`cmd /c start` sem redirecionar, ou daemon, mantem o handle e o join fica eterno: o script "antes de iniciar" (60 s) trava `launch_game`; o de segundo plano vaza a thread.
- Correcao: apos a saida, `kill_tree` do pid do PowerShell antes do join, ou ler com prazo curto.

### 4. Jogo em pasta rasa nunca conta tempo de jogo
- launch/tracker.rs:112 (`trackable`, exige 2 componentes), :143 (`watch`); lib.rs:1925 (`launch_game`)
- Caso: manual `D:\Hades\Hades.exe` (install_dir `D:\Hades`, 1 componente) ou emulador `C:\RetroArch-Win64\retroarch.exe` (raiz padrao em emulators/find.rs): `watch` devolve false, sem sessao e sem tempo.
- Correcao: em `launch_game`, para `LaunchSpec::Exe` com pasta nao rastreavel, usar `Track::ExeName(nome_do_exe)`.

### 5. RetroAchievements: leitura e MD5 da ROM inteira em thread async
- achievements/retroachievements.rs:174 (`read_rom`), :192 (`fetch`); `refresh_achievements` lib.rs:774 e async (FuturesUnordered, sem spawn_blocking)
- `read_to_end` + MD5 de ROM de ate centenas de MB bloqueiam um worker do tokio. Console DS (18) esta em `console_id`, mas o RA faz hash do DS por partes: o MD5 do arquivo nunca bate, entao le a ROM a toa.
- Correcao: `spawn_blocking` para ler+hash; tirar DS (ou implementar o hash) e pular a leitura sem correspondencia.
- Extra (nice): o mutex `lists` fica preso durante chamadas HTTP; `u={user}` nao e codificado na URL.

### 6. Conquistas Steam: sem conta ativa o save apaga o desbloqueado
- achievements/steam.rs:109 (`web_api`), :142; `AchievementStore::save` troca os desbloqueios por inteiro
- Caso: `loginusers.vdf` ilegivel por um instante -> `unlocked` vazio -> save grava tudo como bloqueado e perde datas.
- Correcao: sem conta, devolver `Err`/`Ok(None)` em vez de conjunto vazio.

### 7. Epic: DLC/add-ons entram como jogos separados
- sources/epic.rs:44 (`read_item`)
- `.item` com `AppName` != `MainGameAppName` vira jogo proprio com o mesmo install dir. (Incerto: depende dos manifestos do usuario.)
- Correcao: pular quando `MainGameAppName` existe e difere de `AppName`.

### 8. Corrida disable x restore do overlay
- lib.rs:1925 (`launch_game`, spawn_blocking) e :2051 (`restore_steam_overlay`, tick) leem-modificam-gravam o mesmo journal e localconfig sem trava; um restore em andamento pode apagar a entrada recem adicionada. Baixa probabilidade.
- Correcao: um Mutex no Core em volta de `disable` e `restore` (inclui a janela entre `steam_running()` e a escrita).

## NICE

### 9. Discos de .m3u/.cue em subpastas viram jogos separados
- emulators/roms.rs:75 (`referenced`), :110 (`walk_once`)
- O conjunto de pulados so vale para arquivos da mesma pasta; entradas `Disc 1/disc.cue` usam `/` e `lower(dir.join(nome))` nao normaliza para `\`: nunca casam.
- Correcao: normalizar `/`->`\` e acumular o conjunto ao longo da varredura.

### 10. Lancar o mesmo jogo duas vezes
- lib.rs:1925: sem guarda; duplo clique roda o script pre e o exe duas vezes (so `watch` deduplica por id).
- Correcao: retornar cedo se o id ja esta rodando/observado.

### 11. close_companions nao fecha filho de stub
- lib.rs:2262: companheiro que sai e gera um filho: pid morto, checagem do exe falha, filho sobrevive.

### 12. hold_pad_base(false) perde o perfil anterior
- prisma.rs (`hold_pad_base`): `before.take()` antes do `ask`; se o ask estoura (~11 s), o perfil anterior se perde; mantem o mutex `pad_before` durante a espera. Correcao: so tirar apos sucesso.

### 13. Prisma.exe gravado direto no destino
- prisma_download.rs:179: `fs::write(&exe)`; queda deixa exe truncado. Correcao: gravar em .tmp e `rename`. (Assinatura+SHA-256 verificados em memoria antes: ok. Downgrade por replay exige controle do release.)

### 14. Dois refresh completos do sysinfo por tick
- lib.rs `restore_steam_overlay`/`steam_running` e `Tracker.tick`: cada um varre todos os processos a cada 2 s. Correcao: compartilhar um refresh por tick.

### Limite anotado
- `LaunchSpec::Uri` vai a `ShellExecuteW` com qualquer string; dados vem do usuario/lojas; risco baixo, nao e achado.

## Verificado e ok
kv_bin.rs (limites e profundidade), mp4.rs (limites), parse_iso_date, xbox attr, Http sem URL nos erros (sem chave em log), prisma_download (assinatura antes de gravar), `Games::reconcile` nao destrutivo, autostart com caminho entre aspas.

## NAO LIDO
sys/sony_pads.rs, pad_mouse.rs, game_window.rs, guide.rs, thumbs.rs, size.rs; platform.rs; prisma.rs apos linha 640 (serve_connection); emulators/presets.rs; edit/mod.rs apos linha 300; crates/launcher-core/tests/*; testes do tracker/recomp/xbox; src-tauri. Nao verifiquei em que thread roda scan_roms (import_library e sincrono; chamador nao conferido).
