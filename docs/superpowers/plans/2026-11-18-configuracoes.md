# Plano: Configurações em página única com índice (2026-11-18)

Spec: `docs/superpowers/specs/2026-11-18-configuracoes-design.md`. Branch `claude/config-reforma-38ff55`.

1. **Peças** (`src/desktop/settings/layout.tsx`): contexto da busca, `Category` (section + h2 numerado), `Group`
   (rótulo mono), `Opt` (linha que some com a busca) e `matches()` sem acento.
2. **Página** (`SettingsPage.tsx`): índice fixo com busca, lista numerada, acompanhamento da rolagem, setas,
   Ctrl+F, Esc da busca, estado "nada encontrado"; subpágina Emuladores como antes.
3. **Seções** reagrupadas: `General`, `Appearance`, `Library`, `PrismaSettings` + `Keys` (Integrações, chaves por
   serviço), `SocialSettings` (relay vai para `Advanced`), `Scripts` dentro de `Advanced`; `Choice`, `Autostart`,
   `CapturesFolder` e `VoiceSettings` viram linhas.
4. **CSS** (`settings.css`): grade da página, índice, linhas; tirar as regras que sobrarem.
5. **i18n**: nomes de grupo, Integrações, Avançado, busca; rótulos em caixa alta que entram na tela passam a frase
   normal (PT e EN).
6. **Testes**: ajustar `Settings.test.tsx`/`SocialSettings.test.tsx`; novos para índice (setas, aria-current),
   busca (filtra, nada encontrado, Esc limpa, Ctrl+F) e "nenhuma opção perdida".
7. **Docs**: guia §2 (tela aprovada), manuais `GUIA.md`/`GUIDE.md` com a nova arrumação.
8. `npx tsc --noEmit`, `npx vitest run`, `cargo test -j 2`; commit.
