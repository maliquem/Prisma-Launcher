# Plano 13b · Xbox e Microsoft Store — design

## Objetivo

Importar para a biblioteca os jogos instalados pelo app Xbox / Microsoft Store (UWP, MSIX e GDK/MSIXVC do
Game Pass para PC, inclusive em `XboxGames` de outro disco), com nome, arte local e um jeito de abrir que
funcione. Tempo de jogo medido como nas outras lojas. Sem login na conta Microsoft.

## De onde vêm os jogos

- **Registro do usuário**, `HKCU\Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\
  AppModel\Repository\Packages\<PackageFullName>`: um subchave por pacote registrado para a conta do Windows.
  - `PackageRootFolder`: a pasta do pacote. Para jogo GDK instalado em outro disco ela já é a
    `X:\XboxGames\<Jogo>\Content`; não é preciso varrer as pastas `XboxGames` (um jogo que está lá mas não
    está registrado não abre por `shell:AppsFolder`, então não serve à biblioteca).
  - `DisplayName`: literal ou `ms-resource:<chave>`. A referência vira
    `@{<FullName>?ms-resource://<Nome>/Resources/<chave>}` e é resolvida com `SHLoadIndirectString` (conferido
    no Windows real com a Calculadora).
  - As subchaves do pacote são os ids dos apps.
- Lê-se o mesmo `RegistryReader` das outras fontes, então os testes usam `FakeRegistry` e pastas temporárias.

## O que é jogo

Pacote cuja pasta tem `MicrosoftGame.config` (todo jogo GDK, que é o formato do Game Pass para PC) ou
`xboxservices.config` (UWP antigos com Xbox Live). O resto (apps, frameworks, pacotes de recurso, o próprio
app Xbox) fica de fora. Pacote sem app (DLC) também fica de fora.

## Identidade, nome e abertura

- `source_id` = nome de família (`Nome_Editor`, tirado do `PackageFullName`): não muda entre versões.
- App: o `Executable Id` do `MicrosoftGame.config` se for um dos apps do pacote; senão o primeiro app do
  registro; senão o `Application Id` do `AppxManifest.xml`.
- Nome: o do registro (resolvido); se não resolver, o `ShellVisuals DefaultDisplayName` do config quando é
  texto; por último o nome do pacote.
- Abrir: `LaunchSpec::Uri { "shell:AppsFolder\<família>!<app>" }`, pelo `ShellExecuteW` que já abre as URIs.
  É o que o menu Iniciar faz e funciona para UWP e GDK.

## Tempo de jogo

Nada novo: `install_dir` = `PackageRootFolder`, e o rastreador já acompanha o processo pela pasta. Para GDK em
outro disco o exe roda de dentro da `Content`. Se um jogo abrir por um exe fora da pasta, a pessoa troca para
"pelo nome do exe" na edição, como já é hoje.

## Arte local

Provedor `xbox_local` (como o `steam_local`, sem rede): acha a pasta pela família no registro (nunca por um
caminho vindo de fora) e lê
- Ícone: `Square480x480Logo`, `Square150x150Logo`, `StoreLogo` do config; ou `uap:VisualElements
  Square150x150Logo` do manifesto.
- Fundo: `SplashScreenImage` do config (1920×1080 no GDK).
- Arquivo exato ou a maior variante qualificada (`.scale-200`, `.targetsize-256`). Caminho com `..` ou
  absoluto é recusado.

Capa e logotipo vêm dos outros provedores pelo nome. O IGDB não procura por loja (ele guarda o id da Store,
que o pacote não tem) e o SteamGridDB também vai pelo nome. Entra em "Fonte da arte" como **Xbox (local)**.

## O que a pessoa vê

- Fonte **Xbox** no filtro, na página do jogo e na barra de status, como as outras.
- Boas-vindas, passo Lojas: linha "App Xbox: achado / não achado" (o pacote `Microsoft.GamingApp` registrado).
- Edição → Avançado: opção **Xbox (local)** em Fonte da arte.
- Nenhuma opção nova nas Configurações; nada em `src/desktop/settings/`.

As três seguem peças que já existem (mesmo padrão das outras lojas), então não pedem tela nova.

## Fora

- Jogos comprados e não instalados (Plano 15, exige login).
- Conquistas do Xbox (exige login).
- Varrer `XboxGames` sem registro.
