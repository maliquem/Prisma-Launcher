# PCGamingWiki pelo navegador do launcher (WebView2)

**Objetivo:** a seção **MELHORIAS E PROBLEMAS** volta a ter dados. Hoje toda consulta ao PCGamingWiki recebe 403
"Just a moment..." do Cloudflare (testado em 2026-11-22, com e sem User-Agent de navegador). Fazer login no wiki
não resolve, porque o bloqueio vem antes do site.

**Ideia:** fazer as mesmas consultas por dentro de uma janela WebView2 escondida. O WebView2 é o Edge que o Tauri
já usa. Para o Cloudflare ele é um navegador de verdade, então resolve sozinho o desafio "Just a moment" e guarda o
cookie `cf_clearance`. Se o Cloudflare pedir a caixa de verificação, quem clica é a pessoa, numa janela visível. O
launcher nunca tenta resolver a verificação sozinho.

## Como é hoje
- `PcgwClient` (`crates/launcher-core/src/metadata/pcgamingwiki.rs`) faz três tipos de GET em `/w/api.php` (busca
  da página, Cargo e seções) com `Http::get_json` (reqwest, 1 por segundo). O 403/503 vira `PcgwError::Blocked`.
- O cliente nasce em `lib.rs:838`. O `set_pcgw_base_url` (`lib.rs:848`) é o gancho dos testes.
- `Core::refresh_pcgw(id, force)` grava o resultado. A `PcgwSection.tsx` mostra `blocked` como "o site recusou" e
  oferece o link.

## Fase 0: prova (antes de qualquer código definitivo)
- Um comando de depuração no `src-tauri`, `pcgw_probe`, só em debug:
  - abre a janela escondida em `https://www.pcgamingwiki.com/w/api.php?action=query&meta=siteinfo&format=json`;
  - espera até 20 s e devolve o título e os primeiros 200 caracteres da página.
- Ela roda o comando na build de depuração e confere três coisas:
  1. a janela escondida passa do "Just a moment";
  2. passa logo de cara ou só depois de um clique;
  3. o cookie dura entre aberturas do launcher.
- **Se o WebView2 escondido não passar nem com o clique, o plano para aqui.** Nesse caso fica o link para a página,
  como hoje, e a seção explica o motivo.

## Fase 1: buscador por trás de uma interface
- **No `launcher-core`:**
  - trocar o `Arc<Http>` do `PcgwClient` por `Arc<dyn PcgwFetch>`, com
    `trait PcgwFetch: Send + Sync { async fn get_json(&self, url: &str) -> Result<Value, ProviderError>; }`
    (`async_trait` se o crate já usar, ou uma `BoxFuture`);
  - o `Http` atual implementa esse trait;
  - os testes continuam com HTTP falso;
  - `Core` ganha `set_pcgw_fetch(Arc<dyn PcgwFetch>)`.
- **No `src-tauri`, o `WebviewFetch`:**
  - **Janela:** uma `WebviewWindow` rótulo `pcgw`, `visible(false)`, criada na primeira consulta e reaproveitada. Ela
    usa o mesmo perfil do WebView2 do app, então os cookies ficam. Fecha depois de 5 min sem uso.
  - **Consulta:**
    1. navega para `https://www.pcgamingwiki.com/` se ainda não está no site;
    2. espera o título deixar de ser "Just a moment...", com 15 s de prazo;
    3. faz `fetch('/w/api.php?…')` dentro da página, na mesma origem e com o cookie, por `eval` de um script;
    4. o script devolve o texto ao Rust por um comando `pcgw_reply { id, status, body }`.
  - **Permissão:** uma capacidade nova `src-tauri/capabilities/pcgw.json` com
    `remote.urls: ["https://www.pcgamingwiki.com/*"]`, só para a janela `pcgw`, e que permite **só** o comando
    `pcgw_reply`. Nenhum outro comando do app fica acessível ao site.
  - **Fila:** uma consulta por vez, 1 por segundo, como hoje.
    - Cada pedido tem um id e prazo de 20 s.
    - O status 403/503 ou o prazo estourado vira `ProviderError::Http(403)`, e daí `Blocked`, como já existe.
- **Plano B, se o `remote` da capacidade não funcionar:** no Windows, `with_webview` com
  `ICoreWebView2::ExecuteScript`, que devolve o resultado do script em JSON sem precisar de comando. Fica decidido na
  Fase 0.

## Fase 2: verificação com a pessoa
- A consulta que a pessoa pediu (abrir a seção ou "Tentar de novo") pode bater na caixa de verificação, quando o
  título continua "Just a moment" e há um iframe do Turnstile. Nesse caso o estado vira `verify`, um estado novo,
  no lugar de `blocked`.
- A seção mostra "O PCGamingWiki pediu uma verificação" e o botão **Verificar**.
  - O botão mostra a janela `pcgw`: pequena, centrada, com o título "Verificação do PCGamingWiki".
  - Quando o título da página muda, a janela se esconde sozinha e a consulta continua.
- A fila automática e a agenda **nunca** mostram a janela. Elas gravam `blocked` e tentam de novo mais tarde, com os
  prazos que já existem.
- A TV não tem a seção, então não muda.

## Telas e textos
- O estado `verify` e o botão seguem `docs/design/GUIA_DESIGN.md` e passam pelo checklist da seção 3.
- A janela de verificação é a do próprio site; só o título e o tamanho são do Prisma.
- Textos em `en.json` e `pt-BR.json`.
- **Manuais** (`docs/guide/GUIA.md`, `GUIDE.md`): trocar "funciona sozinho" por uma explicação do navegador
  embutido e da verificação ocasional. Manter a licença CC BY-NC-SA 3.0.

## Testes
- **Rust:**
  - `PcgwClient` com um `PcgwFetch` falso: 403 vira `Blocked`, prazo estourado vira `Blocked` e o caminho feliz
    continua igual;
  - o estado `verify` gravado e lido.
- **Front:** a seção com `verify` mostra o botão, e o clique chama o comando que mostra a janela.
- **WebView:** não tem teste automático, por precisar de rede real e do Cloudflare. Fica a Fase 0 e um roteiro
  manual no relatório da sessão.

## Riscos
- O Cloudflare pode endurecer e passar a pedir a caixa sempre. Aí a seção pede verificação toda vez que o cookie
  vencer, sem quebrar o resto.
- O PCGamingWiki pôs o Cloudflare de propósito. Por isso o ritmo fica em 1 consulta por segundo, só os jogos de PC,
  e o resultado fica guardado com os prazos atuais, sem varrer a biblioteca inteira de uma vez.

## Execução
- Uma sessão filha **Opus alto**: mexe com WebView, permissões remotas do Tauri e concorrência, e o teste é difícil.
- A sessão para depois da Fase 0 e espera o resultado do teste da usuária antes das Fases 1 e 2.
