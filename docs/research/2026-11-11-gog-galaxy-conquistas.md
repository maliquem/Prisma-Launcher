# Conquistas no banco local do GOG Galaxy

Data: 2026-11-11. Tarefa 10 do Plano 3.

## O que foi verificado

- `C:\ProgramData\GOG.com\Galaxy\storage\galaxy-2.0.db`: não existe. A pasta `C:\ProgramData\GOG.com` também não existe.
- Também não há `C:\Program Files (x86)\GOG Galaxy`, a chave de registro `HKLM\SOFTWARE\WOW6432Node\GOG.com` nem `%LOCALAPPDATA%\GOG.com`.
- Busca por `galaxy*.db` em `C:\ProgramData` e `AppData`: nada.

O GOG Galaxy não está instalado nesta máquina. Nenhum banco foi aberto.

## O que a pesquisa não pôde responder

- Tabelas e colunas com conquistas.
- Se a linha se liga ao jogo por `releaseKey` (`gog_{productId}`) contra `games.source_id`.
- Se há nome, descrição, ícone, hora de desbloqueio e raridade.

Nada disso foi inferido de memória: sem o arquivo não há como confirmar, e uma suposição aqui viraria código sem base.

## Decisão: NÃO ENTRA

A Tarefa 11 (conquistas do GOG) é pulada. A linha do GOG na spec, seção 5, foi movida para "Fora da v1", item 5, junto com as conquistas da Epic.

## Para retomar

Numa máquina com o Galaxy instalado e logado, abrir o `galaxy-2.0.db` só para leitura (`file:...?mode=ro`) e procurar tabelas e colunas com `achiev` e valores JSON com `unlock`. Se existirem nome, ícone e hora de desbloqueio por `releaseKey`, reavaliar a decisão na spec da camada de login.
