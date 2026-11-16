# Plano 10B · Social: voz em grupo e indicador de voz

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Voz P2P em malha para até 8 pessoas, sobre a conexão do 10A, com anel de fala, mudo, caminho e latência, e o
indicador de voz semitransparente (`hud-voz`) que o overlay do Plano 11 vai reaproveitar.

**Architecture:** O módulo `voice` do `crates/social` capta com `cpal`, limpa com `webrtc-audio-processing` (se
compilar), codifica em Opus e manda datagramas QUIC a cada membro pela conexão do `Node`. A recepção tem um buffer de
jitter por pessoa e mistura as vozes na saída. O áudio fica atrás de traits, para os testes usarem captura e saída
falsas.

**Tech Stack:** `cpal`, `opus` (ou o binding que a Task 1 provar), `webrtc-audio-processing`, iroh datagrams, React e
Tauri.

**Spec:** `docs/superpowers/specs/2026-11-16-plano-10-social-design.md` §7 e §9. Depende do Plano 10A pronto.

## Global Constraints

- Opus a 48 kHz, mono, quadros de **20 ms** (960 amostras), bitrate de 32 kbps por padrão.
- No máximo **8** pessoas por chamada; a nona recebe "chamada cheia".
- O nível de voz sai para a interface cerca de **10 vezes por segundo**, normalizado de 0 a 1.
- Sem o cancelamento de eco compilando: a voz segue sem ele, com o aviso "Use fone de ouvido". Sem o Opus compilando:
  parar e chamar a autora.
- O indicador `hud-voz` começa desligado ("Mostrar quem fala por cima dos jogos"), deixa o clique passar e nunca pega
  o foco.
- Testes sem microfone, alto-falante ou rede de verdade. `cargo` com `-j 2`. Commits em português, sem atribuição.

## Review Focus

1. **Pacote fora de ordem ou perdido:** o buffer de jitter toca na ordem, preenche a falha com o PLC do Opus e não
   trava. → Task 3.
2. **Microfone desconectado no meio da chamada:** a chamada continua, a pessoa fica muda e vê um aviso. → Task 2.
3. **Membro cai sem `Leave`:** o bloco dele some em até 5 s, e a malha segue com os outros. → Task 5.
4. **Mudo:** nada sai pela rede, não só som em silêncio, e o anel dele fica apagado para os outros. → Task 5.
5. **Nona pessoa tentando entrar:** recebe "chamada cheia", e ninguém da chamada é derrubado. → Task 5.

---

### Task 1: Prova de que as bibliotecas compilam

**Files:** Modify `crates/social/Cargo.toml` (a feature `voz`, com `cpal`, `opus` e `webrtc-audio-processing`).
Create `crates/social/src/voice/mod.rs`, com um teste que codifica e decodifica 1 quadro de silêncio e passa um quadro
pelo processador de áudio.

- [ ] `cargo test -j 2 -p social --features voz voice::smoke`, com a saída num arquivo.
- [ ] Se o `webrtc-audio-processing` não compilar, tirar ele da feature, anotar o erro no plano e seguir sem
  cancelamento de eco. Se o Opus não compilar, **parar** e reportar à autora com o erro e as alternativas.
- [ ] Commit `voz: bibliotecas de áudio e prova de compilação`.
- **Resultado (2026-11-16):** `opus` 0.4 (`opusic-sys`, CMake) e `cpal` 0.18 compilam. `webrtc-audio-processing` 2.1
  (`bundled`) não: pede `meson` e, com ele, o `build.rs` passa a flag de GCC `-Wno-unused-parameter` ao `cl.exe`
  (`D8021`). Saiu da feature; a voz segue sem cancelamento de eco e com o aviso "Use fone de ouvido".

### Task 2: Captura e saída atrás de traits

**Files:** Create `crates/social/src/voice/device.rs`

**Interfaces:**
- Produces:
  - `pub trait AudioIn: Send { fn start(&mut self, on_frame: Box<dyn FnMut(&[f32]) + Send>) -> Result<(), VoiceError>; fn stop(&mut self); }`
  - `pub trait AudioOut: Send { fn start(&mut self, pull: Box<dyn FnMut(&mut [f32]) + Send>) -> Result<(), VoiceError>; fn stop(&mut self); }`
  - `CpalIn::new(device: Option<String>)` e `CpalOut::new(device: Option<String>)`, que reamostram para 48 kHz mono
  - `list_devices() -> (Vec<String>, Vec<String>)`
  - `FakeIn` (toca um vetor dado) e `FakeOut` (grava o que recebe)
  - `pub enum VoiceError { Device(String), Codec(String), Full, Net(String) }`
- [ ] **Teste:** `fake_in_delivers_20ms_frames` (3000 amostras → 3 quadros de 960 e sobra guardada). Com o dispositivo
  sumindo: `CpalIn` chama `on_error`, e o `VoiceError::Device` sobe como evento (sem teste de hardware).
- [ ] FAIL → implementar → PASS. Commit `voz: captura e saída de áudio`.

### Task 3: Codec, jitter e nível

**Files:** Create `crates/social/src/voice/codec.rs`, `jitter.rs`, `level.rs`

**Interfaces:**
- Produces:
  - `Encoder::new(bitrate) -> encode(&[f32;960]) -> Vec<u8>`; `Decoder::new() -> decode(Option<&[u8]>) -> [f32;960]`
    (`None` usa o PLC)
  - `JitterBuffer::new(target_ms: u32)`, `push(seq: u16, payload: Vec<u8>)`,
    `pop() -> Option<Option<Vec<u8>>>` (`Some(None)` = perdido, use o PLC; `None` = ainda enchendo)
  - `level(&[f32]) -> f32` (RMS em dB, de -60 a 0 dB mapeado para 0..1)
  - Pacote: `seq: u16 BE | payload Opus`
- [ ] **Testes:** `jitter_reorders` (pacotes 1, 3, 2 → saem 1, 2, 3); `jitter_reports_loss` (falta o 2 → `Some(None)`);
  `jitter_wraps_seq` (65535 → 0); `level_silence_is_zero`, `level_full_scale_is_one`; `codec_roundtrip_energy`.
- [ ] FAIL → implementar → PASS. Commit `voz: codec, buffer de jitter e nível de voz`.

### Task 4: Processamento de áudio (eco, ruído, ganho)

**Files:** Create `crates/social/src/voice/dsp.rs`

**Interfaces:**
- Produces: `pub trait Dsp: Send { fn capture(&mut self, frame: &mut [f32]); fn render(&mut self, frame: &[f32]); }`,
  `WebrtcDsp` (se a Task 1 passou), `NoDsp` e `pub fn has_echo_cancel() -> bool`.
- [ ] **Teste:** `no_dsp_is_passthrough`; com `WebrtcDsp`: `dsp_keeps_frame_len`.
- [ ] FAIL → implementar → PASS. Commit `voz: cancelamento de eco, ruído e ganho`.

### Task 5: Chamada em malha

**Files:** Create `crates/social/src/voice/call.rs`; modify `node.rs` (datagramas e caminho), `proto.rs` (`VoiceJoin { conv }`,
`VoiceLeave { conv }`, `VoiceRoster { conv, members }`, `VoiceFull { conv }`, `VoiceMute { conv, muted }`), `service.rs`

**Interfaces:**
- Produces:
  - `Social::voice_join(&self, conv)`, `voice_leave()`, `voice_mute(bool)`, `voice_deafen(bool)` e
    `voice_set_volume(node, f32)`
  - `SocialEvent::VoiceRoster { conv, members: [{ nodeId, muted, path: "direct"|"relay", rttMs }] }`
  - `SocialEvent::VoiceLevels { levels: [{ nodeId, level }] }`, no máximo 10 por segundo
  - `SocialEvent::VoiceError { code }`
- Mudo: não codifica nem envia. Membro sem pacote nem `Presence` por 5 s sai do roster.
- [ ] **Testes** (3 nós locais, `FakeIn` com tom de 440 Hz em A, `FakeOut` em B e C):
  `audio_reaches_all_members` (B e C recebem energia acima de um limiar); `muted_sends_nothing` (contador de datagramas
  = 0); `ninth_member_is_refused` (com o limite baixado a 2 por um parâmetro de teste → `VoiceFull`);
  `silent_member_dropped_after_5s` (`FakeClock`); `levels_are_throttled`.
- [ ] FAIL → implementar → PASS. Commit `voz: chamada em malha por datagramas QUIC`.

### Task 6: Tauri, tela de voz e configurações de áudio

**Files:** Modify `src-tauri/src/social.rs` (os comandos `social_voice_*` e `social_audio_devices`); create
`src/social/voice/VoicePane.tsx`, `VoiceTile.tsx`, `VoiceDock.tsx`, `useVoiceLevels.ts`; modify `FriendsPage.tsx`,
`src/tv/screens/Friends.tsx` e as Configurações (microfone, saída, volume por amigo, aperte para falar com tecla,
padrão voz contínua).

**Interfaces:**
- `useVoiceLevels()`: guarda os níveis num ref e escreve `--lvl` direto no estilo, sem re-render a cada evento.
- As telas seguem o mockup: grade com anel, mudo, "DIRETO · 18 MS"/"RELAY · 64 MS", "4 de 8", a barrinha "Em voz" no
  rodapé da lista e, na TV, o X para entrar e sair.
- [ ] **Testes:** `tile_shows_relay_label`; `levels_write_css_var_without_rerender` (contador de renders);
  `push_to_talk_toggles_mute`; `no_aec_shows_headphone_hint`.
- [ ] FAIL → implementar → PASS. Commit `voz: tela de voz, barrinha e configurações de áudio`.

### Task 7: Indicador de voz (`hud-voz`)

**Files:** Create `src/social/voice/VoiceHud.tsx`; modify `src/windows.tsx` (troca o placeholder) e
`src-tauri/src/social.rs` (`ensure_voice_hud(app, corner)`)

**Interfaces:**
- Janela `hud-voz`: transparente, sem borda, sempre no topo, `skip_taskbar`, `focusable(false)` e
  `set_ignore_cursor_events(true)`, no canto escolhido (padrão: superior esquerdo). Abre ao entrar na voz, se a opção
  estiver ligada, e fecha ao sair.
- `<VoiceHud/>`: uma fileira de bolinhas de 36 px, semitransparente (fundo `rgba(12,19,27,.55)`), com o anel do
  `useVoiceLevels`, o ícone de mudo e o nome de quem fala embaixo dele. O componente não depende da janela, para o
  Plano 11 montá-lo no overlay.
- Configuração: "Mostrar quem fala por cima dos jogos" (desligado) e o canto da tela.
- [ ] **Testes:** `hud_lights_speaker` (nível 0.8 → classe de falando); `hud_hidden_when_setting_off` (Rust: `ensure_voice_hud`
  não é chamada).
- [ ] FAIL → implementar → PASS. Commit `voz: indicador de quem fala por cima dos jogos`.

### Task 8: Conferência final

- [ ] `cargo test -j 2 --workspace --features social/voz`, `npx tsc --noEmit` e `npx vitest run`, cada saída num
  arquivo. Tudo PASS.
- [ ] Acrescentar a voz ao roteiro `docs/superpowers/plans/2026-11-16-plano-10-teste-manual.md`: eco com e sem fone,
  relay forçado e o indicador sobre um jogo em janela sem borda.
