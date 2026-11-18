# Plano 14: recomps e decomps — design

Data: 2026-11-18. Ramo `claude/plano-14-recomps-50aa72`, a partir de 6d43595.
Escopo do roteiro: `docs/superpowers/plans/2026-11-16-roteiro-planos.md`, seção "Plano 14": "Os recomps de PS1 da
autora primeiro, integrados ao Quiver Launcher e ao Recomp Launcher". A spec geral (2026-11-10) acrescenta: "depois de
pesquisar como eles guardam as listas".
Pesquisas: pasta de notas da sessão, `plano-14-launchers-externos.md` e `plano-14-recomps-instalacao.md`.

## 0. O que existe hoje

**Recomps da autora (BoF4 = Wyrmbreath IV, WA2 = Savage Arms 2).** O pacote público instala numa pasta escolhida e o
launcher do recomp grava, ao instalar, a entrada de Aplicativos instalados:
`HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\<WyrmbreathIV>` com `DisplayName`, `DisplayVersion`,
`InstallLocation`, `UninstallString = "<pasta>\WyrmbreathIV_Launcher.exe" --uninstall`, `URLInfoAbout` (página do
GitHub) e `Publisher = Maliquem`. O launcher aceita `--play`: abre o jogo direto quando o setup está feito e o disco
confere; senão fica na tela dele. Enquanto o jogo roda, o launcher fica escondido e só fecha quando o jogo fecha.
O Update mora no launcher (`releases/latest` do GitHub, assinado). O manual com imagens está no launcher; o sem imagens
está na página do GitHub (`README.md` em inglês, `MANUAL.pt-BR.md`). FM2 ainda não tem launcher nem pacote.
O guia (seção 12) já manda pôr `recomp.json` (`{"platform": "PS1", "original": "..."}`) no pacote, e o Prisma já lê
esse arquivo para jogos manuais (`platform.rs`, `recomp_mark`). Hoje nenhum pacote leva o arquivo.

**RecompLauncher** (elripalda/RecompLauncher, instalado neste PC). Lista em `%APPDATA%\com.recomplauncher.app\library.json`,
chave `installed`: `id → {name, repo, version, path, exe, ...}`. O exe do launcher vem da entrada
`Uninstall\RecompLauncher` (`InstallLocation` + `MainBinaryName`). Abre um jogo com `recomplauncher.exe --play <id>`
(é o que os atalhos dele usam).

**Quiver Launcher** (tgeorgiadis/quiver-launcher, não instalado aqui). Dados em `%APPDATA%\com.quiverlauncher.app\`:
`installs.json` (`id → {version, folder, dir?, executables[], program?}`), `library.json` (lista com
`overrides.name`), `catalog.json` (`id → {name, ...}`) e `apps-folder.json` (`{path}`; sem ele, `<dados>\apps`).
Não tem linha de comando nem protocolo para abrir um jogo por id. O formato foi lido no código dele, não num PC.

## 1. Como o Prisma acha e importa

Uma fonte nova, **Recomps** (`SourceId::Recomp`, gravada como `recomp`), com três leitores. Cada um que não acha nada
fica quieto e a fonte nunca dá `NotInstalled`: lista vazia deixa a conciliação marcar como ausentes os desinstalados,
sem aviso de falha no rodapé.

| Leitor | Onde lê | `source_id` | Pasta do jogo |
|---|---|---|---|
| Recomps da autora | entradas de `HKCU\...\Uninstall` cuja `InstallLocation` tem `recomp.json` | `own:<subchave>` | `InstallLocation` |
| RecompLauncher | `library.json`, chave `installed` | `recomplauncher:<id>` | `path` |
| Quiver | `installs.json` | `quiver:<id>` | `dir`, ou a pasta dos apps + `folder` |

- O `recomp.json` é a marca: qualquer recomp que grave a entrada no Uninstall e ponha o arquivo na pasta aparece, sem
  lista fixa de jogos no Prisma.
- Nome: `DisplayName`; no RecompLauncher, `name`; no Quiver, `overrides.name` do `library.json`, depois `name` do
  `catalog.json`, depois o `folder`.
- Pastas de dados (`%APPDATA%`) entram pelo `CoreDeps` (campo novo `app_data`), como já é feito com as pastas da Epic;
  os testes usam pasta temporária e registro falso.
- Plataforma e busca de metadados: o que hoje vale para jogo manual com `recomp.json` passa a valer também para a
  fonte Recomps (PS1 e busca pelo `original`). Sem marca, a regra "Recomp no nome usa a primeira plataforma do IGDB"
  vale para os três.
- Jogo que a pessoa já tinha adicionado à mão continua como está (não junto os dois); ela esconde um se quiser.

## 2. Como abre

| Leitor | Jogar | Tempo de jogo |
|---|---|---|
| Recomps da autora | `<Launcher>.exe --play`, pasta de trabalho = `InstallLocation` | pela pasta (o launcher e o jogo estão nela) |
| RecompLauncher | `recomplauncher.exe --play <id>` | pela pasta do jogo (`path`), que é onde o jogo roda |
| Quiver | o programa direto (`program`, ou o primeiro de `executables` na pasta) | pela pasta |

O exe do launcher da autora sai do primeiro termo do `UninstallString` (já existe `split_args`). No Quiver não há como
pedir a ele que abra o jogo, então o Prisma abre o programa; as opções de lançamento do Quiver (Wine, argumentos) não
valem por aqui. Tudo usa `LaunchSpec::Exe`, sem variante nova.

## 3. O que mostra

Na página do jogo, só para a fonte Recomps:

- **Versão**: preenche a linha "Versão" que já existe (hoje só a edição da pessoa a preenche). Vem da fonte, lida na
  hora de abrir a página para não ficar velha depois de um Update: `DisplayVersion` (autora), `version` do
  `library.json` (RecompLauncher) ou do `installs.json` (Quiver). A edição da pessoa continua ganhando.
- **Abrir launcher** (botão contornado, ao lado de Manual): abre o launcher sem `--play`, onde estão o Update, as
  opções e o manual com imagens. Aparece para a autora e para o RecompLauncher; no Quiver não (não há como abri-lo
  num jogo). O Prisma não confere atualizações na rede: quem faz isso é o launcher de cada um.
- **Manual**: o botão que já existe passa a aparecer também quando o `recomp.json` traz `manual`. Abre a página do
  manual no idioma do Prisma (`pt-BR` ou `en`, o que houver; sem o do idioma, o inglês). A edição da pessoa continua
  ganhando.
- Rótulo da fonte: "Recomps" nos filtros, no bloco de dados e no Hero (i18n `source.recomp`).

Configurações: nada novo. A fonte entra junto com as outras na importação.
TV: o Jogar funciona igual; os botões novos ficam só na janela (a TV não tem Manual hoje).

## 4. O que muda fora do Prisma (precisa do ok da autora)

**Recomps da autora (BoF4 e WA2; FM2 quando tiver launcher):**
- `tools/make_release.py` copia `recomp.json` da raiz do repositório para o pacote, ao lado do launcher, e o põe em
  `package_files.txt`. Conteúdo, por exemplo no BoF4:
  `{"platform": "PS1", "original": "Breath of Fire IV", "manual": {"en": "https://github.com/maliquem/Wyrmbreath-IV#readme", "pt-BR": "https://github.com/maliquem/Wyrmbreath-IV/blob/main/MANUAL.pt-BR.md"}}`.
- Guia `GUIA_RECOMP_PS1.md`, seção 12: a marca ganha o campo `manual` e a nota de que o Prisma acha o recomp pela
  entrada de Aplicativos instalados.
- Não muda o launcher dos recomps: `--play`, a entrada no Uninstall e o Update já existem.

**RecompLauncher e Quiver:** nada muda neles; o Prisma só lê os arquivos deles, sem escrever.

**Fica para depois (não está neste plano):** publicar os recomps da autora nesses dois launchers (`recomplauncher.json`
no zip da release e pedido ao catálogo; feed JSON ou lista para o Quiver). É distribuição dos recomps, não do Prisma.

## 5. Testes

Sem rede, registro real nem pastas da autora: `FakeRegistry` com entradas de Uninstall, `tempdir` com `recomp.json`,
`library.json` do RecompLauncher e `installs.json`/`library.json`/`catalog.json`/`apps-folder.json` do Quiver.
Casos: cada leitor importa e monta o `LaunchSpec`; entrada sem `recomp.json`, sem exe ou com JSON quebrado é pulada;
nome do Quiver pela ordem; versão da página pela fonte e edição ganhando; manual pelo idioma com volta ao inglês;
plataforma PS1 e busca pelo `original` para a fonte nova. No front: botões Abrir launcher e Manual na `ActionRow`.

## 6. Riscos e limites

- O formato do Quiver vem do código dele; sem uma instalação para conferir, um campo renomeado faz o leitor achar
  zero jogos (sem erro para a pessoa).
- Modo portátil do RecompLauncher e do Quiver (dados ao lado do exe) não é lido.
- Um recomp da autora que ainda não tem `recomp.json` no pacote só aparece depois do Update que o trouxer.
