# Roteiro da janela: Plano 9

Testar na janela nativa (`npm run tauri dev`). Marcar cada linha com ✅ ou ❌ e uma nota curta. O que falhar
vira task nova no plano.

## Antes de tudo

1. Fechar o launcher (inclusive o ícone da bandeja).
2. Copiar a pasta `%APPDATA%\Prisma Launcher` inteira para outro lugar. É o backup da biblioteca.
3. Para ver a boas-vindas sem perder a biblioteca: Configurações → Geral → **Abrir a tela de boas-vindas**.
   Outra forma: apagar só a linha `welcome.done` da tabela de settings no `library.db` com o launcher fechado.

## Checagens

| # | Checagem | Resultado |
|---|---|---|
| 1 | Banco: fechar pelo menu da bandeja (Sair) e conferir que `library.db-wal` some ou fica com 0 bytes | |
| 2 | Conquistas: Atualizar conquistas termina bem mais rápido que os ~15 min de antes | |
| 3 | Rodapé mostra "Conquistas N/T" enquanto atualiza e some no fim; com falha, "Conquistas com falha: N" | |
| 3b | Aba Conquistas no alto: totais, últimas, mais raras, filtros; clicar abre a lista do jogo com Voltar | |
| 4 | Boas-vindas → Lojas: mostra Steam (e a conta ativa, se houver mais de uma), Epic e GOG que existirem | |
| 5 | Configurações → pasta extra de capturas: Escolher e Limpar; prints dessa pasta aparecem no jogo da sessão | |
| 6 | Abrir com o Windows: ligar, reiniciar o PC e ver o launcher abrir; com "escondido", só o ícone da bandeja | |
| 7 | Boas-vindas → Prisma (com o Prisma desinstalado ou renomeado): Baixar e abrir, barra de progresso, Prisma abre | |
| 8 | Configurações → Procurar agora: sem release publicado mostra erro ou "já está na versão mais nova" sem travar | |
| 9 | Instalador: só depois do primeiro release (ver `docs/RELEASE.md`); instala sem pedir administrador | |
| 10 | Boas-vindas: Idioma troca na hora; Comportamento grava as escolhas; Pular tudo e Pular funcionam | |
| 11 | Boas-vindas: Chaves com link para a página de cada uma; Capturas; Resumo com jogos por loja; Ir para a biblioteca | |
| 12 | Botão **Guia** (Configurações e rodapé da boas-vindas) abre o guia no GitHub no idioma da interface | |

O 12 só abre a página certa depois que o branch chegar ao `main` no GitHub.

## Atualização do launcher (Task 8)

A atualização só funciona depois que a chave existir:

1. Gerar a chave e guardar a cópia, como em `docs/RELEASE.md`.
2. Pôr o conteúdo do `.pub` em `plugins.updater.pubkey` no `src-tauri/tauri.conf.json`. Hoje está vazio, e o
   build de release não assina sem isso.
3. Teste completo: instalar a versão 0.1.0, publicar uma 0.1.1, abrir a 0.1.0 e ver o diálogo, Atualizar agora,
   o launcher reabre na 0.1.1.

## Pendências de planos anteriores

Plano 4 (`2026-11-11-plano-4-roteiro.md`):

- Item 4: imagens da página do jogo Steam (herói, conquistas, capturas) não carregavam na rodada 2.
- Item 5: Jogar → janela vai para a bandeja → fechar o jogo → janela volta e a sessão aparece.
- Item 6: cor do jogo com 3 cores, 2 e nenhuma.
- Item 8: editar o nome e "usar o nome original".
- Item 12: fechar o Prisma → a barra some e o rodapé mostra DESCONECTADO.
- Rodapé com METADADOS 78/84: ver se fecha depois de Atualizar biblioteca com a chave da SteamGridDB.

Plano 3 (`2026-11-11-plano-3-roteiro.md`):

- Comparar conquistas e tempo de jogo com o cliente Steam.
- Com as chaves IGDB e SteamGridDB gravadas: capturas oficiais e arte nova aparecem.
- Decidir se a regra da paleta fica como está.
