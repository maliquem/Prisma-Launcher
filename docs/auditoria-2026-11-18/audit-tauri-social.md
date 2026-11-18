# Auditoria src-tauri + crates/social (somente leitura)

Carga assumida: uma pessoa, um PC, social falando com vários amigos. Autenticidade das mensagens depende do peer id do QUIC (iroh ed25519); não há p256/sha2 no crate social (só no launcher-core).

## MUST

### 1. O handler de fechar atinge todas as janelas
- Onde: src-tauri/src/lib.rs:178-202; chamadores: overlay.rs:271-276 (`overlay_browser_close`), social.rs:324-328 (`close_voice_hud`)
- O que é: `on_window_event` trata só a janela amigos; todo outro CloseRequested roda `window::decide`, `prevent_close` e `apply` (lógica da janela principal).
- Problema: ao sair de uma chamada, `close_voice_hud` faz `w.close()`, o que dispara a lógica de fechar da principal: abre o diálogo "fechar o launcher?" (Ask), faz `app.exit(0)` (Quit) ou esconde a principal na bandeja. A HUD/navegador nunca fecha.
- Correção: depois do ramo amigos, `if win.label() != "main" { return; }`; ou usar `destroy()` nessas duas janelas.
- Severidade: must

## SHOULD

### 2. Mensagens "sent" sem confirmação são reenviadas para sempre
- Onde: crates/social/src/store.rs (~170 `remove_friend`, `queued_for`, `queued_peers`, `delete_conversation`); migrations.rs:124; service.rs:820 (`reconnect_all`, a cada 60 s)
- O que é: `remove_friend` apaga só `state='queued'`; `queued_*` incluem 'sent'. `delete_conversation` não apaga mensagens nem entregas (sem FK em `social_messages.conv`).
- Problema: bloquear/remover amigo ou sair de grupo com linhas 'sent' pendentes: o launcher continua conectando e reenviando o conteúdo ao ex-amigo/ex-membro a cada 60 s e a cada Presence.
- Correção: apagar `state IN ('queued','sent')` em `remove_friend` e `block`; apagar mensagens e entregas por conv em `delete_conversation`.
- Severidade: should

### 3. Campos de `Msg` sem limite de tamanho, sem limite de taxa por par
- Onde: service.rs:654-677
- Problema: só `text` tem teto (MAX_TEXT). `id`, `conv` e `voice` da presença aceitam até 256 KiB. Um amigo mal-intencionado manda ids únicos de 256 KiB sem parar e enche o SQLite (o mesmo da biblioteca).
- Correção: id <= 64 chars, conv já validada, `voice` curto; balde de fichas por par no `read_loop` ou no `per_peer`.
- Severidade: should

### 4. Filas e mapas por par só crescem
- Onde: service.rs:1208 (`per_peer`, canal ilimitado, mapa de workers nunca encolhe); node.rs (`conns`, `live` ganham entrada por desconhecido autenticado e nunca perdem)
- Problema: desconhecidos abrem conexões sem teto; memória e tarefas só sobem.
- Correção: canal limitado (descartar no cheio), remover entrada de `conns`/`live` ao fechar a conexão, teto de conexões de desconhecidos.
- Severidade: should

### 5. `Node::send` sem timeout em `send_on`
- Onde: node.rs ~140-170
- Problema: o Mutex do slot do par fica preso durante `open_uni` + escrita. Amigo que mantém a conexão e não aceita streams trava `send_text` (comando da UI) e `deliver` (que envia em sequência).
- Correção: `timeout(READ_WAIT, send_on(..))`, descartando a conexão no estouro.
- Severidade: should

### 6. `beat` da voz trava o laço de ticks
- Onde: voice/session.rs (`beat`, `tick_loop`)
- Problema: `beat` envia em sequência com `send_to`; `connect` tem timeout de 10 s. Membro que fechou o app sem sair da chamada: o beat seguinte tenta reconectar 10 s, os outros veem esse membro mudo > 5 s (SILENT_DROP_S) e a lista pisca; depois do atraso, `interval` em modo Burst dispara ~100 ticks de uma vez.
- Correção: enviar o beat por par em tarefas (como `voice_join`) com timeout de 2 s; `set_missed_tick_behavior(Skip)`.
- Severidade: should

### 7. `conversation(id)` carrega todas as conversas
- Onde: store.rs ~190
- Problema: chama `conversations()` (N+1 consultas). Usada por `co_member`, `is_member`, `others_in` a cada quadro recebido (VoiceMute a cada 2 s por membro, Typing) e segura o lock do banco compartilhado com a biblioteca.
- Correção: `WHERE id=?1`.
- Severidade: should

### 8. Jitter buffer sem teto com `next == None`
- Onde: voice/jitter.rs `push`
- Problema: o laço de teto só roda com `next` Some. Com a saída de áudio falha (sem saída), `mix`/`pop` não rodam e os datagramas de um membro enchem `slots` até 65536 entradas (~78 MB por membro).
- Correção: também limpar/aparar quando `next.is_none() && len > target*4`.
- Severidade: should

### 9. Vagas de pedido de amizade esgotáveis
- Onde: Gate, `pending_requests < MAX_PENDING_REQUESTS (20)`, sem TTL
- Problema: 20 identidades desconhecidas ocupam as vagas e bloqueiam pedidos reais até a pessoa responder.
- Correção: expirar pedidos pendentes (p.ex. 7 dias) ou recusar o mais antigo.
- Severidade: should (médio)

### 10. Updater com `pubkey: ""`
- Onde: src-tauri/tauri.conf.json (updater), capabilities (`updater:default`, `process:allow-restart`)
- Problema: `createUpdaterArtifacts` true com chave pública vazia: atualização não pode ser verificada (ou falha). Placeholder de release.
- Correção: preencher a chave pública antes de publicar.
- Severidade: should

## NICE

- Capability larga: capabilities/default.json dá as mesmas permissões às 5 janelas (main, avisos, hud-voz, overlay, amigos), todas com o mesmo bundle; um XSS no chat ou aviso chama qualquer comando (launch_game, test_script, set_autostart, set_credential). A CSP `default-src 'self'` mitiga. A janela do navegador (URL externa) corretamente fica fora. Correção: capability só com o necessário para avisos/hud/overlay.
- Corrida em `start`/`social_enable`: checa `hub.social` None, espera `Social::start`, depois grava; `start_if_enabled` e `social_enable` (ou troca de relay) simultâneos criam dois nós com a mesma identidade e o primeiro vaza. Correção: um `tokio::sync::Mutex` em volta.
- Conexões substituídas nunca fecham: conexão simultânea deixa uma QUIC duplicada (keepalive 5 s) com read_loop e datagram tasks durante a sessão; node.rs sobrescreve o slot e `live` sem `close()` na antiga.
- Id da mensagem é a PK sozinha (`social_messages.id`, `INSERT OR IGNORE`): em grupo, um membro pode adiantar uma `Msg` forjada com o id de outro membro para um terceiro e suprimir a verdadeira. Correção: PK (conv, sender, id).
- Paginação do histórico por `at` pula mensagens: `at < before` com `at.min(clock.now())` achata >50 mensagens de um amigo com relógio adiantado no mesmo segundo; ordem dentro do segundo é por hash do id.
- Relay vindo do par: `relay` do FriendRequest é guardado sem limite nem validação; link.rs aceita http e https (as configurações exigem https). A vítima conecta a um relay escolhido por um desconhecido (sondagem cega de LAN, roteamento por relay do atacante). Correção: limitar tamanho e exigir https.
- GroupMembers: em `on_group_members` a lista de um não-dono entra em união; qualquer membro adiciona ids sem consentimento e as mensagens do grupo vão a eles. Necessário para propagar; o dono já tem esse poder.
- `overlay_browser` aceita w e h u32 sem teto (inofensivo).
- Pedidos RequestSent são reenviados a cada 60 s para sempre, sem expiração.
- Typing e Presence sem limite de taxa: um amigo inunda os emits para a UI.
- TTL do código: pacote pkarr com ttl 600 s e CODE_TTL de 30 min. Não verificado se os relays respeitam; não confirmado.
- voice/device.rs: locks no callback de áudio (risco de glitch, baixo).

## Conferido e sem problema
- Escopo do asset protocol limitado à pasta de mídia (teste `asset_scope_covers_media_dir`).
- `browser_url` só http/https, com teste. `social_open_invite` usa lista `is_invite_link`. `social_open_friends` valida conv (alfanumérico/'-', <=128) e o link por `FriendLink::parse`.
- Tamanho do quadro checado antes de alocar (MAX_FRAME 256 KiB). Gate fecha na primeira frame e tem FIRST_WAIT de 10 s.
- Chaves/ids aleatórios por OsRng (iroh SecretKey) e blake3; chave de identidade vem do credential store e chave corrompida vira erro, não é trocada em silêncio.
- Mutexes de social.rs não atravessam await. Loop do tracker usa catch_unwind.
- voice/dsp.rs e voice/level.rs lidos: sem achados.

## Não lido
- crates/launcher-core (validação de set_art_file, add_manual_game, open_capture, test_script, prisma_set_exe, emulator_icon e demais comandos com caminho/exe, delegados ao core).
- Frontend src/ (XSS ao renderizar texto de amigo).
- crates/social/src/tests/*, final de store.rs (testes), config detalhada do updater e assinatura.
