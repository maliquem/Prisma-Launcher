# Roteiro manual: lojas com contas reais (Plano 15)

Os testes automáticos usam lojas falsas. As APIs da Epic e da GOG que o Prisma usa não são documentadas (são as dos
clientes Legendary e gogdl), então só este roteiro, com contas de verdade, confirma que elas ainda respondem como o
código espera. Ver `docs/research/2026-11-21-lojas-apis.md` para os endereços e os riscos.

Faça com o app em modo de desenvolvimento ou instalado. Anote o que falhar com o código do erro que aparece na linha da loja.

## Steam
1. Em **Configurações > Integrações > Chaves de API**, salve a chave da Web API da Steam. Perfil de jogos da Steam público.
2. Em **Lojas**, a Steam diz **Conectada**. Clique **Atualizar agora**.
3. Esperado: jogos comprados e não instalados aparecem na biblioteca como não instalados; os instalados não duplicam.
4. Deixe o perfil de jogos privado e atualize: aparece o erro de perfil privado, sem apagar jogos.

## Epic
1. **Lojas > Epic Games > Entrar**. Entre na conta (com 2FA, se tiver). A janela fecha sozinha e a linha mostra **Conectada como** o nome.
2. Esperado: jogos da conta (sem DLC e sem lixo da loja) entram como não instalados. Confira a contagem contra a biblioteca da Epic.
3. **Instalar** na página de um jogo abre o app da Epic na tela de instalação.
4. Instale um jogo pela Epic e atualize: o mesmo item vira instalado, sem duplicar.
5. Conquistas: abra um jogo da Epic com conquistas; elas aparecem com o progresso certo.
6. **Sair**: a linha volta a **Não conectada**; os jogos ficam.
7. Feche a janela de login no meio: nada muda e não aparece erro.

## GOG
1. **Lojas > GOG > Entrar**, entre e confirme **Conectada como** o nome.
2. Esperado: jogos comprados e não instalados entram; os do GOG Galaxy já instalados não duplicam.
3. **Instalar** abre o GOG Galaxy na página do jogo.
4. Conquistas de um jogo da GOG aparecem.
5. **Sair** e fechar a janela no meio se comportam como na Epic.

## Sessão vencida
1. Com a Epic conectada, apague a sessão (ou espere o token vencer) e clique **Atualizar agora**.
2. Esperado: a linha avisa que a sessão venceu e passa a **Não conectada**.

## O que conferir nas lojas (riscos conhecidos)
- A página de login da GOG ainda termina em `on_login_success` com `code` na URL.
- A página de redirecionamento da Epic ainda mostra `authorizationCode` em JSON.
- O token da GOG traz o `user_id`; a raridade das conquistas vem preenchida.
- Os termos de uso das duas lojas continuam permitindo o uso (o Prisma só lê a biblioteca da própria pessoa).
