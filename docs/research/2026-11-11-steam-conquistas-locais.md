# Conquistas locais da Steam

Data: 2026-11-11. Tarefa 4 do Plano 3. Nenhum texto de jogo foi copiado: só nomes de chaves, tipos e estrutura.

## Método

Raiz da Steam pelo registro (`HKCU\Software\Valve\Steam\SteamPath`). Em `appcache\stats` há 2552 arquivos `UserGameStatsSchema_{appid}.bin` e um `UserGameStats_{accountid}_{appid}.bin` para cada um. Dois jogos instalados com conquistas foram despejados em árvore `tipo chave = valor` (appids 1096530 e 368340), e o formato foi medido em todos os 2552 schemas. Os arquivos foram só lidos.

## Schema: `UserGameStatsSchema_{appid}.bin`

Confirmado, com uma correção no `type`:

```
{appid}/
  stats/{statid}/
    type            string, não int: "4" ou "ACHIEVEMENTS" (mesmo significado)
    bits/{bit}/
      name          string (id da conquista)
      bit           opcional (string); quando existe, é igual à chave {bit}
      display/
        name/{lang}   mapa de idiomas (english, brazilian, ... e token)
        desc/{lang}   idem
        hidden        "0"/"1" como string, ou int32 0/1
        icon          string, hash + ".jpg"
        icon_gray     string, hash + ".jpg"
      progress, permission, groupid, ...  opcionais, ignorar
  version, gamename (opcional), groups (raro)
```

Pontos que o leitor deve respeitar:

- Uma estatística de conquistas é a que tem filho `bits`, não a que tem `type == 4`. Nos 2552 schemas o `type` dessas estatísticas é a string `"4"` (5791) ou `"ACHIEVEMENTS"` (1196). Estatísticas numéricas têm `type` `"1"`, `"2"`, `"3"`, `"INT"` ou `"FLOAT"` e não têm `bits`.
- `{bit}` vai de 0 a 31 (nenhum `bits` passou de 32 entradas). Pode haver buracos.
- `hidden` aparece como string na grande maioria (101591) e como int32 em parte (23716). Em 4 conquistas falta. Tratar ausente como `false`.
- `display/name` e `display/desc` são mapas de idioma em 121159 conquistas, mas são string simples em 4152. Tratar os dois casos.
- `icon` falta em 29 conquistas e `icon_gray` em algumas. Ambos podem faltar.
- O mapa de idiomas tem chave `token` (id de tradução, não é idioma). Preferência: idioma do app, depois `english`, depois a primeira chave que não seja `token`.
- 14 schemas não têm nenhuma estatística com `bits`: jogos com estatísticas e sem conquistas.

## Arquivo do usuário: `UserGameStats_{accountid}_{appid}.bin`

Confirmado, com detalhes a mais:

```
cache/
  crc, PendingChanges            int32
  {statid}/
    data                         int32 (máscara; ler como u32, pode vir negativo)
    AchievementTimes/{bit}       int32 (unix, segundos)
    dirtybits, state             às vezes presentes, ignorar
```

- `{statid}` e `{bit}` do usuário são os mesmos do schema.
- Desbloqueada = bit `{bit}` ligado em `data` e hora em `AchievementTimes/{bit}`. Em 12179 horas medidas, nenhuma estava com o bit desligado, e nas estatísticas conferidas a quantidade de bits ligados foi igual à de horas. Usar `AchievementTimes` como fonte da hora.
- Estatísticas numéricas também aparecem em `cache/{statid}` só com `data` (valor, não máscara). Só ler como máscara quando o schema diz que o `{statid}` tem `bits`.
- Em 3 horas o `{bit}` já não existe no schema (conquista removida pelo estúdio): ignorar.
- Estatística de conquistas sem desbloqueio pode ter só `data = 0` ou nem aparecer. Ausência = tudo bloqueado.

## URL do ícone

`https://cdn.akamai.steamstatic.com/steamcommunity/public/images/apps/{appid}/{icon}`, onde `{icon}` já inclui `.jpg`. Um HEAD num ícone real devolveu `200`, `image/jpeg`. O host `cdn.fastly.steamstatic.com` com o mesmo caminho também devolveu `200` (reserva). `icon_gray` segue o mesmo padrão. Sem ícone no schema: mostrar o placeholder.

## Contas

- `config\loginusers.vdf` é texto VDF: `"users" { "{steamid64}" { AccountName, PersonaName, RememberPassword, WantsOfflineMode, SkipOfflineModeWarning, AutoLogin, timestamp } }`.
- Neste arquivo não há a chave `MostRecent` (só uma conta). O código não pode depender dela. Ordem de escolha: `MostRecent == "1"` se existir; senão a conta com maior `timestamp`.
- O id no nome do arquivo de stats é `steamid64 - 76561197960265728`: confere com a conta de `loginusers.vdf`.
- Existem arquivos `UserGameStats_*` de dois ids diferentes no appcache, e mais pastas em `userdata`. Só vale o id da conta escolhida; ignorar os outros.

## O que quebra

- Jogo com estatísticas e sem conquistas: schema sem nenhum `bits`. Resultado: lista vazia, não erro.
- Jogo sem arquivo de usuário: nesta máquina todo schema tinha o arquivo (mínimo de 38 bytes, `cache` só com `crc` e `PendingChanges`). Mesmo assim, tratar ausência como tudo bloqueado.
- Schema ausente (jogo nunca visto pela Steam): sem conquistas, tentar de novo depois.
- Alguns schemas não têm `gamename`; não usar como nome do jogo.
- Strings podem trazer UTF-8 qualquer; o leitor lê com perda e nunca indexa além do fim.

## Efeito nas Tarefas 5 e 7

O leitor binário (Tarefa 5) não precisa de tipos novos: nestes arquivos só apareceram os tipos 0, 1 e 2 (mapa, string, int32). A Tarefa 7 deve achar a estatística de conquistas pelo filho `bits`, aceitar `hidden` e `display/name` nas duas formas e não exigir `type == 4`.
