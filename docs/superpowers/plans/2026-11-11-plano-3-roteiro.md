# Plano 3: roteiro manual do núcleo de mídia

Data: 2026-11-11. Launcher na branch `plano-3-midia`. Não há interface ainda, então em vez de
`npm run tauri dev` usei uma sonda temporária (crate fora do repositório, não commitada) que depende de
`launcher-core` por caminho e chama o `Core` direto: `import_library`, `process_metadata`,
`backfill_palettes`, `refresh_achievements(None)`, `achievements`, `game_detail`, `captures` e
`prepare_captures`. Os nomes dos comandos do roteiro original (`get_achievements` etc.) correspondem a
essas funções do núcleo.

A sonda trabalhou numa cópia do `library.db` (com `-wal` e `-shm`) do launcher real, com mídia e logs
numa pasta temporária. A pasta de dados real não foi tocada (datas dos arquivos conferidas depois).
A chave da Web API da Steam não está configurada, como esperado: só arquivos locais e raridade pública.
Não abri jogo nem Prisma. Havia um Prisma aberto na máquina, e `prepare_captures` perguntou a ele pelas
pastas de captura, como previsto.

Biblioteca da cópia: 84 jogos (78 Steam, 6 Epic, nenhum GOG).

| # | Checagem | Resultado |
|---|---|---|
| 1 | `import_library` sobre a cópia | ✅ 84 jogos antes e depois, sem duplicar |
| 2 | `process_metadata` | ✅ Devolveu 0: a cópia já estava toda processada. Sem credenciais IGDB/SteamGridDB não foi exercitado o caminho que baixa arte nova |
| 3 | `backfill_palettes` | ✅ 95 linhas tratadas na primeira passada (mídia antiga sem paleta), 0 na segunda |
| 4 | `refresh_achievements(None)` | ✅ Terminou, 54 jogos mudaram na passada medida. Levou cerca de 15 min para 84 jogos, um por vez, pela rede (ver "Fica para depois") |
| 5 | Conquistas de 3 jogos Steam | ✅ UNSIGHTED 0/42; Solasta: Crown of the Magister 41/132; Owlboy 0/12. Os ícones (liberado e bloqueado) existem em disco para todos os itens, e todos têm raridade |
| 6 | Cobertura de conquistas | ✅ 69 dos 84 jogos têm conquistas guardadas |
| 7 | Totais e desbloqueios iguais aos do cliente Steam | não verificado — precisa da usuária: abrir a Steam e comparar 41/132 de Solasta e 0/42 de UNSIGHTED (e as raridades de uma conquista qualquer) |
| 8 | `game_detail`, paleta de 3 jogos com fundo | ✅ UNSIGHTED, Dagon e Lone Fungus: `palette` nula. Veja a observação abaixo |
| 9 | Paleta no conjunto | ✅ Dos 48 jogos com fundo, 12 têm paleta e 36 não (na tabela `media`: fundos 3 com cor e 45 vazios; capas 13 e 34), todos com arquivo existente |
| 10 | `captures` e `prepare_captures`, ELDEN RING | ✅ 8 capturas do jogador, `prepare` criou 8 miniaturas, as 8 existem na pasta de mídia |
| 11 | `captures` e `prepare_captures`, Deadly Premonition: The Director's Cut | ✅ 13 capturas, 13 miniaturas criadas e existentes. Nenhuma captura oficial (sem fontes oficiais configuradas) |
| 12 | Miniaturas fora da pasta real | ✅ Foram para `media\{id}\cap-*.jpg` da pasta temporária |
| 13 | Captura do Prisma durante sessão iniciada pelo launcher aparece em `captures` | não verificado — precisa da usuária: com o app completo, iniciar um jogo pelo launcher, tirar a captura no Prisma e ver se ela aparece em `get_captures` |
| 14 | Fechar o Prisma e ver a captura ainda listada, vinda do cache | não verificado — precisa da usuária: depois do item 13, fechar o Prisma e chamar `get_captures` de novo |

Observação sobre a paleta (item 8 e 9): só 25% da arte rende paleta. A regra exige três cores com croma
OKLCH de pelo menos 0,08, matizes separados por 30 graus e 2% dos pixels cada. Arte escura ou de poucas
cores cai em `null` de propósito (o resultado esperado pelo roteiro), mas a fração é alta. Vale a
interface ter um tema de reserva e, se a Plano 4 achar pouco, afrouxar `MIN_CHROMA` ou aceitar duas cores.

## Fica para depois

- Comparar com o cliente Steam (item 7) e os itens 13 e 14, que exigem a usuária e o Prisma com jogo.
- Atualizar conquistas de uma biblioteca grande leva cerca de 15 min, um jogo por vez, em primeiro
  plano. Na interface isso precisa rodar em segundo plano, com progresso e sem travar (já previsto pela
  marca `achievements_refreshing`).
- Credenciais IGDB e SteamGridDB ausentes: capturas oficiais e download de arte nova não foram vistos.
- Conquistas GOG: biblioteca sem jogos GOG, não exercitadas.
- Decidir se a regra da paleta fica como está (ver observação acima).
