# Roteiro e índice de planos e recursos do Prisma Launcher

Serve para: índice mestre dos planos (1–20 e extras), dos recursos sem plano próprio e das pendências para entrega.
Estado (2026-12-05): Planos 1–20, planos extras, ficha de desempenho e Partes 1–6 / Fase 5 implementados em `plano-4-interface` (até `e41724e`); Parte 7 em andamento.
Próximo passo: concluir Parte 7 (`2026-12-01-plano-melhorias-e-integracao.md`), alinhar bloqueios externos com a usuária (§4) e fechar merge/push.
Referências base: `docs/research/2026-11-16-social-voz-overlay.md`, `spikes/gpui-grade/RELATORIO.md` (ramo `claude/cranky-einstein-b05a05`; Tauri teve quadro de 33 ms ao decodificar capas) e `docs/RELEASE.md`.

## 1. Planos originais (1–20) e estado

Observação de numeração: o índice original chamava "Plano 20" de Otimização de velocidade; posteriormente `2026-11-21-plano-20-menu-bandeja.md` recebeu o mesmo número 20 para o menu da bandeja. Ambos foram concluídos.

| Plano | Tema / arquivos | Estado (2026-12-05) | Notas principais preservadas |
|---|---|---|---|
| 1–6 | Núcleo, Ponte Prisma, Mídia, Desktop, Visual, Busca (`plano-1..6-*.md`) | Concluídos | Base SQLite, ponte `prisma-link`, cache/tema, interface desktop e busca avançada |
| 7 | Editar jogo (`2026-11-13-plano-5b-edicao.md`, migração V10) | Concluído | Abas Geral, Avançado, Mídia, Links, Instalação, Ações, Scripts; `platform` nos termos |
| 8 | Tela cheia / TV (`2026-11-16-plano-8-tela-cheia.md`) | Concluído | Paridade desktop só com controle; Kenney CC0 (MS `045e`, Sony `054c`, Nintendo `057e`); falta validar IDs em controles reais |
| 9 | Distribuição, Boas-vindas e pendências (`2026-11-16-plano-9-distribuicao.md`) | Implementado; release pendente | Welcome 14 passos (`LANGS`, Prisma assinado, lojas, APIs), conquistas em 2º plano (antes ~15 min p/ 84 jogos), correção `library.db` (`-wal` em `0f1bc68`); falta `pubkey` updater + testar NSIS |
| 10 | Social P2P e Voz (`plano-10a`, `10b`, `10c`) | Implementado; teste 2 PCs pendente | Sem conta (`NodeId` iroh + gossip + fila offline), convites Prisma, voz QUIC/`opus`/`cpal`/`sonora` AEC/NS (~240 kbps em 6 pessoas), limite 8; padrão mantém n0 público com aviso de teste/lentidão e orientação de relay/VPN do grupo (2026-12-06); falta `prismashare` |
| 11 | Overlay + Botão Guia (`plano-11`, `plano-11d`, `specs/2026-11-17-plano-11-overlay-design.md`) | Implementado | WebView2 transparente sem DLL/`Present`; segurar Guia 1 s (`GuideHold`) + `Shift+Tab` (`overlay.shortcut`); DX9 aviso + Fullscreenizer; `OverlayAppEnable` com diário Steam |
| 12 | Emuladores e ROMs (`2026-11-17-plano-12-emuladores.md`) | Concluído | Detecção de emuladores, ROMs, perfis e conquistas RetroAchievements |
| 13 | Xbox, Telas TV e Guia (`2026-11-18-plano-13b-xbox.md`, `plano-13-telas-guia.md`) | Concluído | Jogos instalados no app Xbox sem login (`2026-11-18-plano-13b-xbox-design.md`); não instalados no Plano 15 |
| 14 | Recomps e decomps (`2026-11-18-plano-14-recomps.md`) | Implementado; falta `recomp.json` | Recomp/Quiver Launcher integrado; pendente atualizar `recomp.json` nos repos externos de BoF4 e WA2 |
| 15 | Jogos comprados e não instalados (`2026-11-21-plano-15-comprados.md`) | Implementado; falta teste real | Login Steam/Epic/GOG + conquistas Epic/GOG; pendente `2026-11-21-roteiro-contas-reais-lojas.md` |
| 16 | Metadados (`2026-11-21-plano-16-metadados.md`) | Implementado; falta proxy | Ordem global de fontes e cliente de proxy IGDB (`proxy/igdb-worker`); pendente publicar worker e definir `IGDB_PROXY_URL` |
| 17 | HowLongToBeat e Backloggd (`2026-11-21-plano-17-hltb.md`, specs `17-hltb` / `17-backloggd`) | Implementado; falta envio real | Opcional/desligado por padrão; envio automático de sessões sem AFK; Backloggd casa por IGDB id |
| 18 | PCGamingWiki, HDR e Shaders (`2026-11-21-plano-18-melhorias.md`, `22-pcgw-webview.md`) | Concluído | API `api.php` Cargo + cache + WebView fallback; grava DX em `games.graphics_api`; HDR (`launch.hdr`/`LaunchGame`) + Shaders nas Partes 2 e 5 |
| 19 | Efeitos de som + melhorias (`2026-11-21-plano-19-melhorias.md`) | Concluído | Biblioteca CC0 ligada por padrão com desligar em Configurações; melhorias desktop/TV |
| 20 (bandeja) | Menu da bandeja Playnite (`2026-11-21-plano-20-menu-bandeja.md`) | Concluído (Parte 6) | 10 recentes c/ ícone 32×32, 20 favoritos, Lojas detectadas, Tela cheia, Status Social, Abrir, Configs, Sair |
| 20 (velocidade) | Otimização de velocidade (`docs/fichas/desempenho-geral.md`) | Concluído (`ab29bf0`) | Baseline medido + correções (`4095b58`, `34f894e`, `ab29bf0`); memória não é o foco; referência `spikes/gpui-grade/RELATORIO.md` |

## 2. Planos e specs adicionais registrados no índice

- `docs/superpowers/plans/2026-11-18-configuracoes.md` (+ spec): reorganização de Configurações em 7 categorias (`concluído`).
- `docs/superpowers/plans/2026-11-21-retroachievements.md` (+ spec): integração RetroAchievements em desktop, TV e overlay (`concluído`).
- `docs/superpowers/plans/2026-11-22-metadados-revisao-manual.md`: fila consultável + fluxo **Análise manual** de correspondências (`concluído`).
- `docs/superpowers/plans/2026-11-22-pcgw-webview.md`: abertura de links PCGamingWiki no navegador interno (`concluído`).
- `docs/superpowers/plans/2026-11-27-sessoes.md` (+ spec): V18, sessões manuais/automáticas, AFK, retrospectiva anual e exportação CSV (`concluído`).
- `docs/superpowers/plans/2026-11-28-conquistas-virtual.md`: virtualização da grade de conquistas (666 itens: 582–1053 ms → 46–135 ms) e busca incremental (`concluído`).
- `docs/superpowers/plans/2026-11-20-migracao-gpui.md`: migração GPUI (`suspenso em 2026-11-21`; mantido só para referência caso o peso do WebView2 volte a incomodar).
- `docs/superpowers/plans/2026-12-01-plano-melhorias-e-integracao.md` + `docs/superpowers/specs/2026-12-01-integracao-prisma-fases-4-5.md`:
  Partes 1–6 + Fase 5 (`cap::FILES`) concluídas em `plano-4-interface`; Parte 7 em andamento e 4 ganchos (§4) enviados a `maliquem-prisma` (`01a246c9-bddf-7a80-ba63-4bc99e982768`).

## 3. Recursos implementados sem plano próprio

- **Backup de Saves (PC + emuladores + multi-PC):**
  - Código: `crates/launcher-core/src/saves.rs`, `crates/launcher-core/src/emulators/saves.rs` (17+ emuladores, incl. Dolphin `GC` + `Wii\title`), `src/data/saves.ts`, `src/data/savesBridge.ts`, `src/desktop/saves/`, `src/tv/screens/Saves.tsx`.
  - Referências: `docs/superpowers/specs/assets/2026-11-28-backup-saves-mock.html`, commits `bc00079`, `50e1bf6`, `91cc84c`, `792b561`, `66adbde`, `5c104a8`, `13b03f3`.
- **Modo Portátil / Instalado, Pasta de Mídias e Alcance de Metadados:**
  - Código: `crates/launcher-core/src/storage.rs`, `crates/launcher-core/src/sys/install.rs`, `src-tauri/src/install.rs`, `src/desktop/settings/Storage.tsx`, `src/desktop/settings/Metadata.tsx` (`8fe146d`).
  - Regras: marcador `portable` usa `data\` ao lado do `.exe`; cópia segura + conferência antes de apagar origem; `metadata.scope` permite buscar só instalados.
- **Bloqueador de anúncios uBlock Origin Lite (uBOL):**
  - Código: `crates/launcher-core/src/adblock.rs`, `src-tauri/src/overlay.rs` (`browser.adblock`, `00736c7`).
  - Regras: download sob demanda verificado por SHA-256 fora do instalador (GPLv3), com pastas separadas `navegador` e `navegador-limpo`.
- **Navegador na TV (tela cheia):**
  - Código: `src/tv/overlays/Browser.tsx`, `src/tv/screens/GameData.tsx`, `src-tauri/src/overlay.rs` (`074fb5b`, `47555ec`, `7ba006e`).
  - Regras: janela `navegador` sem capacidades acoplada à TV; `pad_mouse` mapeia analógicos para cursor/rolagem, A clique, LB/RB histórico e B fecha.
- **Social: Roteamento VPN/LAN e Direção Visual Vitrine:**
  - Código: `crates/social/src/route.rs` (8 VPNs em 9 padrões de adaptador, redes bloqueadas, direto/VPN antes de relé) e `crates/social/src/node.rs` (relays fallback, só ZeroTier/LAN via mDNS/IPs).
  - Interface: `src/desktop/settings/SocialSettings.tsx` e tema Vitrine (`fc0ea59`, `25555ae`, `b16f5ed`, `f75da3d`).

## 4. Bloqueios externos, testes manuais e "Para depois"

- **Bloqueios externos pré-release (dependem da usuária):**
  - Preencher `plugins.updater.pubkey` (`src-tauri/tauri.conf.json:58`, instruções em `docs/RELEASE.md`).
  - Publicar `proxy/igdb-worker` e preencher `IGDB_PROXY_URL` (`crates/launcher-core/src/lib.rs:658`).
  - Publicar redirecionador `prismashare.github.io/c/#` (`K:\src\Prisma\tools\publish-share-page.ps1`). *(Decisão 2026-12-06: relay do Social mantém n0 público padrão para teste com aviso de lentidão e orientação para o grupo configurar relay próprio ou VPN em comum.)*
  - Atualizar `recomp.json` nos repositórios externos de BoF4 e WA2 (Plano 14 Task 7).
  - Aguardar retorno via `ai-memory` de `maliquem-prisma` (`01a246c9-bddf-7a80-ba63-4bc99e982768`) sobre os 4 ganchos da §4 (allow/dest/listdir/lembretes FSE).
- **Roteiros manuais pendentes:**
  - `docs/superpowers/plans/2026-11-11-plano-2-roteiro.md`, `3-roteiro.md`, `4-roteiro.md`, `2026-11-16-plano-9-roteiro.md`, `2026-11-16-plano-10-teste-manual.md` e `docs/research/2026-11-21-roteiro-contas-reais-lojas.md`.
  - Gamepad IDs reais (Xbox/Sony/Nintendo), envio real HLTB/Backloggd, bandeja/lojas/atalho global no Windows e conferência da build `target\release\prisma-launcher.exe`.
  - Worktrees `.claude/worktrees/exciting-matsumoto-d5cda8` e `prisma-launcher-planos-15-18-facded` já foram removidos; limpeza restante de builds/branches só após merge, `git push` e aprovação explícita da build pela usuária.
- **Para depois (`decisão 2026-12-01`):**
  - Traduções `es.json`, `ru.json` e `zh-CN.json` em `src/data/i18n/` (espelhando o Prisma).
