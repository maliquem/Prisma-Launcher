# Pesquisa técnica: amigos, voz P2P, overlay e controles (launcher Tauri 2 + iroh)

Data da pesquisa: 2026-11-16. Pesquisa feita por buscas na web (resultados de busca, não de páginas completas, exceto onde indicado). Onde a fonte não confirmou um dado, está marcado como **não verificado**. Antes de pinar versão ou depender de limite, confirmar no crates.io, docs.rs ou na página de preço.

## Resumo das conclusões

1. **Amigos sem conta:** o NodeId (chave pública) serve como código de amigo e a autenticação das conexões já é por chave. A descoberta por NodeId, por padrão, passa pela infraestrutura da n0 (DNS/pkarr em dns.iroh.link). Os relays públicos da n0 são **explicitamente não recomendados para produção**. Para produção: relay compartilhado pago (Shared Relays, plano Pro) ou relay próprio (código aberto). Presença: iroh-gossip. Mensagem para amigo offline: **não há solução sem alguém online**; exige um peer sempre ligado (amigo com nó always-on ou o próprio jogador com um nó em segundo plano).
2. **Voz P2P:** o caminho mais curto já existe na própria n0: **callme** (iroh-roq + Opus + cpal). É experimental. Alternativa mais controlável: QUIC datagrams do iroh (ou quinn) + `opus-codec` + `cpal` + jitter buffer próprio. Para AEC, `webrtc-audio-processing` (wrapper de C++) é o mais maduro; há opções Rust puras (`aec3`, `sonora-aec3`), mas são novas.
3. **Voz em grupo sem servidor:** em áudio (Opus ~24–32 kbps) a banda não é o limite. Cada stream com cabeçalhos custa ~45–50 kbps (cálculo próprio), então malha de 6 pessoas dá ~240 kbps de upload por pessoa. O limite prático é a quantidade de conexões NAT (N×(N-1)/2) e o custo de decodificar N fluxos. Recomendo malha até ~6–8 em voz; acima disso, um peer como mixer. A regra "4–5 participantes" das fontes vem de **vídeo** e não se aplica bem a voz.
4. **Overlay:** Steam, Discord e NVIDIA injetam DLL e fazem hook em `Present` (DXGI/D3D). Isso é o que anti-cheats (EAC, Vanguard, Javelin) bloqueiam ou punem. **Não recomendo injeção.** Caminho viável: janela WebView2 transparente, sem bordas, sempre no topo, em modo janela sem borda. Não funciona sobre tela cheia exclusiva.
5. **Navegador no overlay:** o WebView2 já é Chromium completo; é a melhor opção. Servo está em 0.x (pré-1.0) e Blitz é alpha e não executa JavaScript de forma completa; nenhum deles é hoje um navegador de uso geral embutível.
6. **Controles:** ícones **Kenney Input Prompts** são CC0 (uso comercial livre, sem atribuição obrigatória). Detecção de marca pela Gamepad API do WebView2 é **pouco confiável**: o `id` muda entre plataformas e não há spec. Usar o último dispositivo que enviou input e um mapeamento próprio por vendor ID (USB), com fallback genérico.

---

## 1. Amigos sem conta, descoberta e presença (iroh)

### Versões (crates.io / docs.rs)
- **iroh 1.0.3** é a versão mais recente encontrada em docs.rs (página `docs.rs/crate/iroh/latest`). O anúncio do 1.0 diz que endpoints v1 se falam entre versões menores e linguagens. Fonte: https://iroh.computer/blog/v1 e https://docs.rs/crate/iroh/latest
- Release candidates: 1.0.0-rc.0 e 1.0.0-rc.1 (https://iroh.computer/blog/iroh-1-0-0-rc-1). Correções: 1.0.1 (https://iroh.computer/blog/iroh-1-0-1).
- **iroh-gossip**: não consegui confirmar a versão mais recente. Uma página indica 0.35 (iroh.computer/proto/iroh-gossip) e um crate de terceiros depende de 0.90. Verificar no crates.io antes de pinar. Dependem da mesma linha do iroh 1.x.
- **iroh-dns / pkarr**: a descoberta por DNS vem de https://iroh.computer/blog/iroh-dns

### NodeId como código de amigo
- O NodeId é a chave pública do endpoint. As conexões iroh são autenticadas pela chave, então quem conecta prova a posse dela. Isso permite usar o NodeId como "código de amigo" (colar texto ou QR).
- **Achar o amigo pelo NodeId**: ao discar um NodeId desconhecido, o nó faz consulta DNS. O domínio padrão é `dns.iroh.link` (servidor da n0). O nó publica um pacote pkarr assinado com NodeId e URL de relay no servidor pkarr (`https://dns.iroh.link/pkarr`; staging em `staging-dns.iroh.link`). Fontes: https://docs.iroh.computer/concepts/discovery.md (link obtido em busca) e https://iroh.computer/blog/iroh-dns
- **Dependência da n0**: por padrão, a descoberta usa infraestrutura da n0. Isso é aceitável para desenvolvimento. Para produção sem servidor próprio, o certo é ter um servidor pkarr/DNS próprio ou aceitar a dependência. Há menção de publicação via DHT BitTorrent (pkarr); **não verificado** se o iroh atual usa isso por padrão.

### Relays públicos da n0: podem ir para produção?
- Documentação (https://docs.iroh.computer/iroh-services/relays/public): os relays públicos são para **desenvolvimento e teste**; a n0 recomenda **não** usá-los em produção. Há um guia antigo que diz que é aceitável se o desempenho for bom; a documentação mais nova contradiz esse guia.
- Limites: não publicados; são ajustados conforme necessário (https://docs.iroh.computer/relays/rate-limiting). Não há promessa de uptime (afirmação de terceiro, não verificada no site da n0).
- **Shared Relays** (https://docs.iroh.computer/iroh-services/relays/shared): relays multi-tenant da n0 com limites mais altos e autenticação por API key, incluídos no plano **Pro** (com teste de 30 dias). Um post do blog (https://iroh.computer/blog/shared-relays) traz uma tabela; leitura aproximada: 100 GB incluídos, US$ 0,09/GB de excedente e 10.000 conexões simultâneas. **Alinhamento da tabela não confirmado; conferir a página de preço atual.** Preço-base do Pro: não encontrado.
- **Managed relays dedicados**: menção de US$ 199/mês por região (https://docs.iroh.computer/iroh-services/relays/managed). Não confirmado na página atual.
- **Relay próprio**: o código do relay é aberto (https://docs.iroh.computer/add-a-relay, https://docs.iroh.computer/deployment/managing-relays). Custo: uma VPS pequena com tráfego de UDP/TLS.
- Limites de gasto: quando o teto de uso é atingido, o serviço volta no próximo ciclo (https://docs.iroh.computer/iroh-services/billing/control-costs). Ou seja, há risco de pausa.

### Presença (online / jogando)
- Caminho natural: **iroh-gossip** com um tópico por grupo de amigos ou um tópico por par, e mensagens de presença periódicas (`online`, `jogando: <jogo>`) assinadas pelo NodeId. Sem servidor central, a presença só vale enquanto houver pelo menos um caminho entre os peers.
- Alternativa mais simples para o caso 1:1: conexão QUIC aberta por amigo com heartbeat. Mais caro em conexões com muitos amigos.
- **Não verificado**: se gossip tem limites de tamanho de mensagem ou de fanout nas versões atuais. Conferir docs.rs do iroh-gossip.

### Mensagens para amigo offline: sem servidor
- **Não há como entregar sem alguém online.** Um peer só recebe se estiver ligado. Opções:
  1. **Store-and-forward por amigo em comum**: quem está online guarda a mensagem cifrada para o destinatário e entrega quando ele aparecer. Exige rede de confiança e tamanho de fila limitado.
  2. **Nó sempre ligado** (de um amigo ou do próprio jogador em outro PC/NAS) que funciona como caixa de correio. Isso é um servidor, ainda que pessoal.
  3. **iroh-docs / iroh-willow** (sincronização de documentos entre peers): sincroniza quando ambos estão online; útil para histórico, não para entrega imediata. Versões não verificadas nesta pesquisa.
- Recomendação: mensagens offline só com opção 2 ou 1, com aviso ao usuário de que pode atrasar.

---

## 2. Chat de voz P2P em Rust

### Caminhos
| Caminho | Prós | Contras |
|---|---|---|
| **callme** (n0-computer) com iroh-roq | Já é o exemplo de voz do ecossistema iroh; cpal + Opus; CLI e GUI (egui) | Experimental; usa RoQ (draft IETF, versão 0.1.0 de 2025-02-26, repositório parado desde março de 2025) |
| **iroh (QUIC datagrams) + opus-codec + cpal** | Menos camadas; uma só conexão já com criptografia e hole punching | Jitter buffer, RTP-like e sincronia ficam por nossa conta |
| **str0m** (WebRTC sans-IO) | WebRTC padrão; ICE/DTLS/SRTP prontos; AEC via Opus/APM externo | Precisa de ICE/STUN próprio, que o iroh já resolve; duplicação de trabalho |
| **webrtc-rs** | Implementação WebRTC pura Rust | Não consegui verificar atividade e versão atual nesta pesquisa |
| **iroh-live** (n0) | Live de áudio e vídeo com MoQ | Experimental e focado em vídeo |

- **callme**: https://github.com/n0-computer/callme (usa iroh-roq, cpal, Opus; alvo Linux/macOS/Windows e Android). Doc: https://docs.iroh.computer/protocols/streaming
- **iroh-roq**: versão 0.1.0 (2025-02-26), descrita como RTP over QUIC segundo o draft IETF `avtcore-rtp-over-quic` (versão -14 marcada como Experimental). Fonte: https://docs.rs/crate/iroh-roq/0.1.0 e https://datatracker.ietf.org/doc/html/draft-ietf-avtcore-rtp-over-quic
- **iroh-live**: https://github.com/n0-computer/iroh-live
- **str0m**: versão 0.21.0 vista na página `docs.rs/crate/str0m/latest` (snapshot; confirmar no crates.io). Sans-IO: não faz I/O nem threads. Fonte: https://docs.rs/str0m
- Versões de crates de áudio:
  - **cpal 0.18.2** (mais recente em docs.rs). Suporte a WASAPI, ASIO (requer SDK via `CPAL_ASIO_DIR`). Fonte: https://docs.rs/crate/cpal/latest
  - **opus-codec 0.1.2** (2025-12-20), wrapper seguro com libopus 1.5.2 embutido e opção de libopus do sistema. Fonte: https://docs.rs/crate/opus-codec/0.1.2
  - **audiopus_sys 0.2.2** (libopus 1.3, mais antigo). Fonte: https://docs.rs/crate/audiopus_sys/latest
  - **opus-rs 0.1.29**: Opus em Rust puro, portado do libopus 1.6 (benchmarks de 2026-04-23). Fonte: https://docs.rs/crate/opus-rs/0.1.29
  - **opus-head-sys** (xnorpx/rust-opus): acompanha o master do Opus. Fonte: https://github.com/xnorpx/rust-opus

### Cancelamento de eco (AEC)
- **webrtc-audio-processing 2.0.4**: wrapper do módulo AudioProcessing do WebRTC (C++), repassado pelo PulseAudio. Maduro, mas traz dependência C++. Fonte: https://docs.rs/crate/webrtc-audio-processing/2.0.4/source/src/lib.rs
- **aec3 0.4.0**: port Rust do AEC3 do WebRTC (crate separado). Fonte: https://docs.rs/crate/aec3/0.4.0
- **sonora-aec3 0.1.0**: port Rust do AEC3, parte do `sonora`. Fonte: https://docs.rs/crate/sonora-aec3/0.1.0
- Recomendação: começar com `webrtc-audio-processing` (menos risco de bug), e avaliar `sonora-aec3` depois se a dependência C++ atrapalhar o build no Windows.

### Pipeline típico (1:1 e malha)
1. Captura: cpal (WASAPI), 48 kHz, mono, quadros de 20 ms (ou 40 ms para reduzir overhead).
2. AEC + supressão de ruído (APM) na captura, com referência do áudio de saída.
3. Codificação Opus (VoIP, 24–32 kbps, FEC ligado).
4. Transporte: QUIC datagram do iroh (ou stream dedicada de baixa latência). Preferir datagram: sem retransmissão.
5. Jitter buffer adaptativo no receptor (30–80 ms) e perda de pacote tratada pelo PLC do Opus.
6. Saída: cpal, com mixagem em float.

Recomendação de caminho: **iroh + QUIC datagrams + opus-codec + cpal + webrtc-audio-processing**, copiando a estrutura de callme sem depender do RoQ experimental. Se o time preferir pronto, usar callme como base.

### Apps reais de referência
- **callme** (Rust, iroh): https://github.com/n0-computer/callme
- **iroh-live**: https://github.com/n0-computer/iroh-live
- Não encontrei apps Rust P2P de voz em produção amplamente usados nesta pesquisa; a referência de voz em produção é a própria arquitetura de servidores (Discord), não P2P.

---

## 3. Voz em grupo sem servidor

### Cálculo de banda (cálculo próprio, não vem de fonte)
- Opus em VoIP: 24–32 kbps de payload (Xiph recomenda ~24 kb/s para fullband; https://wiki.xiph.org/Opus_Recommended_Settings; Vivox usa 32 kbit/s por padrão, https://docs.unity.com/ugs/en-us/manual/vivox-unity/manual/Unity/developer-guide/troubleshooting/codec-comparison-unity).
- Overhead: quadros de 20 ms = 50 pacotes/s. Cabeçalhos IPv4 (20) + UDP (8) + RTP (12) = 40 bytes/pacote, ou seja ~16 kbps extras. Com QUIC, algo como +20–30 bytes/pacote, então ~16–20 kbps. Com quadros de 40 ms, o overhead cai pela metade.
- Por stream: ~40–50 kbps (32 kbps de payload + cabeçalhos).

| Participantes (N) | Upload por pessoa em malha (N−1 streams a ~48 kbps) |
|---|---|
| 3 | ~96 kbps |
| 4 | ~144 kbps |
| 6 | ~240 kbps |
| 8 | ~336 kbps |
| 10 | ~432 kbps |

Conexões: N×(N−1)/2 pares, por exemplo 10 pessoas = 45 conexões NAT/QUIC para manter. Isso é o limite mais real, não a banda.

### CPU
- Codificar uma vez e enviar a mesma carga para N−1 destinos é barato. Decodificar N−1 fluxos Opus é barato (ordem de frações de porcento de um núcleo por fluxo em voz). Mixagem é trivial. **Estimativa própria, não medida.**

### Mesh vs. SFU vs. mixer
- As fontes encontradas (quase todas blogs de fornecedores de SFU) dizem que malha fica impraticável por volta de 4–5 pessoas e que SFU é o padrão acima disso. Essa regra é sobre **vídeo**. Ex.: https://www.forasoft.com/learn/video-streaming/articles-streaming/sfu-mcu-mesh-topologies e https://antmedia.io/webrtc-network-topology/ (dado de "degradação de 40%" é marketing, não medição).
- Para **voz**, o limite prático é maior: ~6–8 pessoas em malha.
- **Mixer em um peer** (sem SFU de servidor): um participante recebe N−1 streams, faz mixagem e devolve uma stream mixada por ouvinte (exclui o próprio áudio). Upload do mixer: (N−1) × 48 kbps; cada ouvinte: 1 stream de entrada e 1 de saída. Limite da máquina do mixer: upload e conexões. Requer troca de papel se o mixer sair.
- Recomendação: malha para até ~6 pessoas; acima disso, mixer com troca de papel e aviso. Opção mais robusta é um relay pago (Shared Relay não faz mixagem; só transporte).

---

## 4. Overlay dentro do jogo no Windows

### Como Steam, Discord e NVIDIA fazem (fontes de terceiros, não de fornecedor)
- Steam e Discord: injetam DLL no processo do jogo e fazem hook da API gráfica, normalmente `Present` do DXGI (fonte: discussão de usuário e fórum CodeWeavers; não há documentação oficial da Valve nesta pesquisa). Steamworks: https://partner.steamgames.com (não consultado diretamente).
- Técnica geral de hook de `Present`: cria swap chain fictício, lê a vtable e troca a entrada de `Present` por uma função própria, que desenha e chama a original (exemplo: Guided Hacking D3D11 hook, https://github.com/guidedhacking/gh_d3d11_hook).
- NVIDIA: camada no driver e serviços em segundo plano que se conectam ao jogo (macmyths/geekchamp, sem detalhe técnico; https://macmyths.com/how-to-enable-or-disable-nvidia-in-game-overlay/). Não confirmei se é hook de `Present` ou outro caminho.
- Crates Rust de overlay por injeção (ImGui em D3D11/12): `hudhook` (https://veeenu.github.io/hudhook) e `RenderHook` (https://github.com/j0cb/RenderHook). São técnica de injeção, com o mesmo risco de anti-cheat.

### Riscos com anti-cheat (dados fracos)
- Relatos de usuários e fóruns: EAC bloqueia overlays de terceiros; Javelin (EA) bloqueia overlay do Steam em Apex em alguns casos; utilitários como Afterburner são vistos como cheat. Nenhum documento oficial de política de EAC/Vanguard para overlay foi encontrado. Fontes: https://forums.ea.com/discussions/apex-legends-technical-issues-en/does-apex-legends-not-like-overlays/5204296/replies/5204303 e https://forums.unrealengine.com/t/whitelisting-a-third-party-accessibility-overlay-with-eac-where-do-i-even-start/2710123 (sem resposta oficial).
- Um tool de Rocket League removeu recursos de overlay por causa do EAC (https://www.trophi.ai/post/easy-anti-cheat-is-coming-to-rocket-league-in-april-2026-what-ranked-players-need-to-know).
- Conclusão: **injeção é inaceitável para o produto** (risco de ban do jogador, que é o usuário do launcher).

### Janela transparente sempre no topo (WebView2 / Tauri 2)
- Viável em modo janela sem borda ou tela cheia sem bordas. Não funciona em tela cheia exclusiva.
- Tauri 2: `transparent: true`, `decorations: false`, `alwaysOnTop: true`, e `set_ignore_cursor_events` alternado por polling do cursor. Não há hit-test por região no Tauri (relatado por desenvolvedor de overlay: https://dev.to/manasightgg/why-i-chose-tauri-v2-for-a-desktop-overlay-in-2026-597h). Padrão observado: CodeWalkers (https://deepwiki.com/you-want/CodeWalkers/2.1.1-window-and-click-through-logic).
- Limitações relatadas:
  - Com `set_ignore_cursor_events`, a janela não recebe drag-and-drop do SO (https://dev.to/devrayat000/building-a-transparent-drag-and-drop-shelf-for-windows-with-tauri-the-engineering-war-stories-3c8c).
  - O WebView2 só registra o drop target depois de exibir e compor a janela; a solução citada foi começar visível fora da tela.
  - Foco pode ser roubado ao clicar no overlay; exige flags específicas de janela no Windows.
- Plugin de polígono para clique: https://rust-digger.code-maven.com/src/tauri-plugin-polygon-0.1.2/README.md (só para tela cheia transparente).
- Não encontrei crate Rust que faça overlay seguro sem injeção como produto pronto. A construção é feita com a própria janela Tauri.

### WebView2 como overlay
- Sim, é viável: a janela transparente do Tauri é um WebView2. A limitação é o clique (ver acima), não a renderização.

---

## 5. Navegador dentro do overlay

- **WebView2** (Chromium) já está no launcher e é um navegador completo, com JavaScript, CSS e cookies. Para um navegador dentro do overlay, o caminho é um segundo WebView2 (webview filho), o que o Tauri 2 suporta como recurso não estável (verificar a flag `unstable` na versão atual).
- **Servo**: crate `servo` 0.1.0 publicado em crates.io em 2026-04-13. API de embedding com ServoBuilder, WebView e leitura de pixels. Explicitamente pré-1.0. Fonte: https://machineherald-io.pages.dev/article/2026-04/14-servo-reaches-cratesio-with-v010-giving-rust-developers-an-embeddable-browser-engine-with-long-term-support (fonte secundária). Wikipedia informa 0.4.0 como estável em 2026-07-31 (https://en.wikipedia.org/wiki/Servo_(software)); não verificado no crates.io. Verso foi descrito como parado (https://www.youngju.dev/blog/2026-07-17-servo-embedding-crates-io-verso-archived.en). O demo servoshell não será publicado em crates.io.
- **Blitz** (DioxusLabs): renderizador HTML/CSS (Stylo, Taffy, Vello, AccessKit). Versões em 2026 são alpha (blitz-html 0.3.0-alpha.4, 2026-05-17, https://lib.rs/crates/blitz-html). README mais antigo diz pre-alpha. Não é um navegador com JavaScript completo. Fontes: https://github.com/DioxusLabs/blitz, https://docs.rs/crate/dioxus-native/0.8.0-alpha.0
- Conclusão: para navegador no overlay, **WebView2 é a escolha**. Servo é candidato futuro, mas ainda não é estável. Blitz não serve para navegar na web.

---

## 6. Ícones de controle e detecção de tipo de controle

### Ícones
- **Kenney Input Prompts**: licença CC0 (domínio público, uso comercial livre, sem atribuição obrigatória). Pacote principal: Xbox 360, Xbox One/Series, PlayStation 1–5, Nintendo Switch e Switch 2, mais de 1.280 ícones em bitmap e vetor. https://kenney.nl/assets/input-prompts e https://kenney-assets.itch.io/input-prompts
- **Versão pixel 16×16**: também CC0. https://kenney.nl/assets/input-prompts-pixel-16
- Versão: o changelog do kenney.nl mostra 1.4a, e um repost aponta 1.5. Conferir a página de download. O OpenGameArt tem uma cópia antiga (1.4) sem PlayStation. Usar sempre kenney.nl.

### Detecção pela Gamepad API (WebView2 = Chromium)
- A spec não define o formato de `gamepad.id`; o Chromium pode mudar o texto. Não há garantia de vendor/product em todos os casos. Fonte: discussão W3C citada em busca (https://lists.w3.org/Archives/Public/public-webapps-github/2020Jun/0361.html), e um gist antigo de comparação de navegadores (https://gist.github.com/Enichan/de1618d2c481523bd0c1123800bfe747).
- Padrões observados em fontes (não verificados nesta sessão):
  - Controles XInput (Xbox) aparecem com `XInput` no id.
  - Controles HID aparecem com nome seguido de `Vendor: xxxx Product: yyyy`.
  - Xbox Series: USB 045e:0b12 (kernel xpad, https://codebrowser.dev/linux/linux/drivers/input/joystick/xpad.c.html).
- IDs USB de fabricantes (conhecimento geral, não verificado nas fontes desta pesquisa): Microsoft 045e, Sony 054c, Nintendo 057e.
- Recomendação prática:
  1. Pegar o último gamepad que enviou input (`buttons[i].pressed` ou `axes` mudando).
  2. Mapear pelo id: contém `054c` ou "Sony/DualShock/DualSense" → PlayStation; `057e` ou "Nintendo/Switch/Pro" → Nintendo; `045e`/"XInput"/"Xbox" → Xbox; senão, genérico.
  3. Trocar o ícone pelo último input, não pela detecção inicial; a detecção só define o padrão.
- Alternativa no lado Rust: **gilrs** (versão 0.11.x). Usa WGI por padrão no Windows, com feature `xinput` como alternativa. Nomes de botão unificados (`South` = A / X). Detecção de marca pelo nome, não confirmada. Fonte: https://docs.rs/crate/gilrs/0.11.2/source/README.md
- Teste obrigatório: o launcher tem de ser testado com controle real (Xbox, DualSense, Switch Pro) no WebView2, porque o id varia por driver.

---

## Lacunas e próximos passos

- Confirmar no crates.io: versões de iroh-gossip, str0m, webrtc-rs e aec3.
- Conferir a tabela de preço do Shared Relays e do plano Pro na página oficial.
- Testar o id da Gamepad API no WebView2 com 3 controles reais.
- Decidir se a presença usa gossip (um tópico por grupo) ou conexões dedicadas por amigo; testar com 20+ amigos.
- Ler o código de callme para confirmar o uso de datagram vs. stream.
- Verificar política de overlay do EAC/Vanguard na documentação oficial (Epic, Riot), não em fóruns.

## Fontes principais (URL)

- https://docs.iroh.computer/iroh-services/relays/public
- https://docs.iroh.computer/relays/rate-limiting
- https://docs.iroh.computer/iroh-services/relays/shared
- https://docs.iroh.computer/iroh-services/billing/control-costs
- https://docs.iroh.computer/concepts/discovery.md
- https://iroh.computer/blog/v1
- https://iroh.computer/blog/iroh-dns
- https://iroh.computer/blog/shared-relays
- https://docs.rs/crate/iroh/latest
- https://docs.iroh.computer/protocols/streaming
- https://github.com/n0-computer/callme
- https://github.com/n0-computer/iroh-live
- https://docs.rs/crate/iroh-roq/0.1.0
- https://docs.rs/str0m
- https://docs.rs/crate/webrtc-audio-processing/2.0.4/source/src/lib.rs
- https://docs.rs/crate/aec3/0.4.0
- https://docs.rs/crate/sonora-aec3/0.1.0
- https://docs.rs/crate/cpal/latest
- https://docs.rs/crate/opus-codec/0.1.2
- https://docs.rs/crate/opus-rs/0.1.29
- https://wiki.xiph.org/Opus_Recommended_Settings
- https://antmedia.io/webrtc-network-topology/ (fornecedor, usar com cautela)
- https://dev.to/manasightgg/why-i-chose-tauri-v2-for-a-desktop-overlay-in-2026-597h
- https://dev.to/devrayat000/building-a-transparent-drag-and-drop-shelf-for-windows-with-tauri-the-engineering-war-stories-3c8c
- https://deepwiki.com/you-want/CodeWalkers/2.1.1-window-and-click-through-logic
- https://github.com/guidedhacking/gh_d3d11_hook
- https://veeenu.github.io/hudhook
- https://www.trophi.ai/post/easy-anti-cheat-is-coming-to-rocket-league-in-april-2026-what-ranked-players-need-to-know
- https://github.com/DioxusLabs/blitz
- https://lib.rs/crates/blitz-html
- https://en.wikipedia.org/wiki/Servo_(software)
- https://kenney.nl/assets/input-prompts
- https://kenney-assets.itch.io/input-prompts
- https://docs.rs/crate/gilrs/0.11.2/source/README.md
