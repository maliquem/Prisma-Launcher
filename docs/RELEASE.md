# Publicar uma versão do Prisma Launcher

O launcher se atualiza sozinho pelo plugin updater do Tauri. Cada versão publicada precisa vir assinada com a
chave privada do projeto; o launcher instalado só aceita o que essa chave assinou.

## Software de terceiros fora do instalador

O bloqueador de anúncios do navegador interno é o **uBlock Origin Lite** (GPLv3), do repositório
`uBlockOrigin/uBOL-home`. Ele **não vai no instalador nem no repositório**: o launcher o baixa na primeira vez que
o navegador abre com o bloqueador ligado, de uma versão fixa (`VERSION` e `SHA256` em
`crates/launcher-core/src/adblock.rs`), e só carrega o pacote cujo SHA-256 bate. Ele fica em
`%LOCALAPPDATA%\Prisma Launcher\adblock`, com o `LICENSE.txt` do pacote ao lado do código dele. Para trocar de
versão: pegue o `uBOLite_<versão>.chromium.zip` do lançamento, confira o SHA-256 que o GitHub mostra e atualize as
duas constantes.

## Uma vez só: a chave

1. Gere o par de chaves (a senha é pedida no terminal; guarde-a num gerenciador de senhas):

   ```powershell
   npx tauri signer generate -w "$env:USERPROFILE\.tauri\prisma-launcher.key"
   ```

2. Guarde uma cópia de `prisma-launcher.key` fora do PC (pendrive, cofre). **Sem ela, quem já instalou nunca mais
   recebe atualização** e precisa baixar o instalador à mão.
3. Copie o conteúdo de `prisma-launcher.key.pub` para `plugins.updater.pubkey` em `src-tauri/tauri.conf.json` e
   commite. A chave pública pode ir para o repositório; a privada e a senha nunca.

## A cada versão

1. Suba a versão nos três lugares, com o mesmo número:
   - `src-tauri/tauri.conf.json` (`version`)
   - `src-tauri/Cargo.toml` (`version`)
   - `package.json` (`version`)
2. No terminal da compilação, aponte para a chave e a senha:

   ```powershell
   $env:TAURI_SIGNING_PRIVATE_KEY = "$env:USERPROFILE\.tauri\prisma-launcher.key"
   $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = "<a senha>"
   ```

3. Compile:

   ```bash
   npm run tauri build
   ```

   Em `src-tauri/target/release/bundle/nsis/` saem `Prisma Launcher_<versão>_x64-setup.exe` e o `.sig` dele.
4. Monte o `latest.json` (o plugin lê este arquivo do último release):

   ```json
   {
     "version": "<versão>",
     "notes": "O que mudou, em uma ou duas linhas.",
     "pub_date": "2026-11-16T12:00:00Z",
     "platforms": {
       "windows-x86_64": {
         "signature": "<conteúdo do arquivo .sig>",
         "url": "https://github.com/maliquem/Prisma-Launcher/releases/download/v<versão>/Prisma.Launcher_<versão>_x64-setup.exe"
       }
     }
   }
   ```

   O GitHub troca espaços por pontos no nome do arquivo enviado; confira a URL do arquivo depois de subir.
5. Crie o release `v<versão>` no GitHub e envie o `-setup.exe`, o `.sig` e o `latest.json`. Marque como *latest*:
   o launcher procura em `releases/latest/download/latest.json`.
6. Num launcher com a versão anterior, use Configurações > Geral > Procurar agora e confira que o diálogo aparece e
   que a atualização instala e reabre.
