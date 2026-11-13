# Edição de jogo — requisitos

As capturas de outro launcher (tela "Edit Game Details") serviram só de referência de campos. O layout fica livre: esta nota diz o que precisa existir na tela "Editar jogo", não como ela deve ser desenhada.

Legenda: "+" = botão para criar valor novo na hora. "Lista de vários valores" aceita mais de um item. "Lista de um valor" escolhe um item só.

## Geral

| Campo | Tipo | Cria valor novo (+) | Observações |
|---|---|---|---|
| Nome | texto | não | Aceita nomes longos |
| Nome de ordenação | texto | não | Vazio na referência |
| Data de lançamento | data | não | |
| Plataforma | lista de um valor | sim | |
| Série | lista de um valor | sim | |
| Classificação indicativa | lista de um valor | sim | |
| Gêneros | lista de vários valores | sim | |
| Região | lista de um valor | sim | Vazio na referência |
| Desenvolvedoras | lista de vários valores | sim | |
| Origem | lista de um valor | sim | Loja ou biblioteca de origem do jogo |
| Publicadoras | lista de vários valores | sim | |
| Status de conclusão | lista de um valor | sim | Padrão na referência: não jogado |
| Categorias | lista de vários valores | sim | Vazio na referência |
| Nota do usuário | número | não | Campo pequeno, vazio na referência |
| Recursos | lista de vários valores | sim | Ex.: taxa de quadros, salvamento em nuvem |
| Nota da crítica | número | não | Campo pequeno, vazio na referência |
| Tags | lista de vários valores | sim | |
| Nota da comunidade | número | não | Ex.: 75 |
| Descrição | texto longo | não | Campo grande com rolagem. Na referência o texto aparece com marcação HTML visível |

Total: 19 campos.

## Avançado

| Campo | Tipo | Cria valor novo (+) | Observações |
|---|---|---|---|
| Última partida | data | não | Com seletor de data |
| Tempo jogado | número | não | Ao lado, texto derivado do valor (ex.: "Não jogado" quando é 0) |
| Contagem de partidas | número | não | |
| Versão | texto | não | Vazio na referência |
| Manual | caminho de arquivo | não | Sem botão de escolher arquivo visível na referência |
| Ocultado | caixa de seleção | não | |
| Favorito | caixa de seleção | não | |
| Habilitar suporte a HDR | caixa de seleção | não | |
| Adicionado | data | não | Com seletor de data |
| Modificado | data | não | Só exibição na referência |
| Notas | texto longo | não | |
| ID do jogo | texto | não | Identificador na loja de origem |
| ID no banco de dados | texto | não | Identificador interno (formato UUID); exibido por inteiro |
| Biblioteca | texto | não | Só exibição na referência |

Total: 14 campos.

## Mídia

Cada imagem (ícone, capa, fundo) tem os mesmos botões: adicionar arquivo, colar URL, remover e buscar online. Cada uma mostra a resolução e uma prévia. Na referência, a resolução do ícone aparece em vermelho.

| Campo | Tipo | Cria valor novo (+) | Observações |
|---|---|---|---|
| Ícone | imagem | não | Resolução esperada: 512x512 px |
| Imagem de capa | imagem | não | Resolução esperada: 600x900 px |
| Imagem de fundo | imagem | não | Resolução esperada: 1920x620 px |
| URL da imagem de fundo | texto | não | Campo de URL visível ao lado da imagem de fundo |

Total: 4 campos.

## Links

Botão "Adicionar link" no topo da aba. Cada link tem nome e URL. Os links podem ser reordenados (subir e descer) e removidos. Na referência há links para comunidade, discussões, guias, notícias, página de loja, wiki e conquistas.

| Campo | Tipo | Cria valor novo (+) | Observações |
|---|---|---|---|
| Nome do link | texto | não | Por linha |
| URL | texto | não | Por linha |

Total: 2 campos, mais as ações por linha (subir, descer, remover).

## Instalação

| Campo | Tipo | Cria valor novo (+) | Observações |
|---|---|---|---|
| Pasta de instalação | caminho de pasta | não | Com botão de escolher pasta |
| Instalado | caixa de seleção | não | |
| Substituir estado de instalação | caixa de seleção | não | |
| Tamanho de instalação | número | não | Botão "Calcular" preenche o campo |
| Nome da ROM | texto | não | Coluna da tabela de ROMs |
| Caminho da ROM | caminho de arquivo | não | Coluna da tabela de ROMs |

Total: 6 campos. A tabela de ROMs tem botão "Adicionar ROM". Na referência há uma terceira coluna sem título, sem conteúdo visível; não foi listada.

## Ações

| Campo | Tipo | Cria valor novo (+) | Observações |
|---|---|---|---|
| Incluir ações de reprodução da integração com a biblioteca | caixa de seleção | não | Opção geral da aba; marcada na referência |
| Nome | texto | não | Por ação; padrão "Nova ação" |
| Ação de reprodução | caixa de seleção | não | Por ação; marcada por padrão |
| Tipo | lista de um valor | não | Por ação; na referência aparece "Arquivo" |
| Modo de rastreio | lista de um valor | não | Por ação; padrão "Padrão" |
| Caminho | caminho de arquivo | não | Por ação; com botão de escolher arquivo |
| Argumentos | texto | não | Por ação |
| Pasta de trabalho | caminho de pasta | não | Por ação; com botão de escolher pasta |

Total: 8 campos. Botão "Adicionar ação" no topo. Cada ação pode ser reordenada (subir e descer) e removida.

## Scripts

Três áreas, cada uma com caixa "Executar script global" (marcada por padrão na referência) e botão "Testar script".

| Campo | Tipo | Cria valor novo (+) | Observações |
|---|---|---|---|
| Script antes de iniciar o jogo | texto longo | não | |
| Script depois que o jogo for iniciado | texto longo | não | |
| Script depois de sair do jogo | texto longo | não | |
| Executar script global (antes de iniciar) | caixa de seleção | não | |
| Executar script global (depois de iniciar) | caixa de seleção | não | |
| Executar script global (depois de sair) | caixa de seleção | não | |

Total: 6 campos. Cada script tem seu botão "Testar script".

## Botões globais

| Botão | Onde aparece na referência | Observações |
|---|---|---|
| Baixar metadados | todas as abas | Fica no canto inferior esquerdo |
| Salvar | todas as abas | |
| Cancelar | todas as abas | |
| Abrir pasta de metadados | aba Mídia | O pedido falava em "pasta de mídia"; a captura diz "pasta de metadados" |
| Ajuda | abas Ações e Scripts | |

Total: 5 botões.

## Decisões da usuária (2026-11-13)

1. **Scripts:** entram, com script global nas configurações. Além disso, cada jogo pode abrir um ou mais `.exe` antes do jogo começar. Cada `.exe` tem a opção de ser fechado quando o jogo fechar.
2. **ROMs e emuladores:** ficam para depois, num plano próprio. Por agora, sem a tabela de ROMs e sem o tipo "Emulador" nas ações.
3. **Baixar metadados:** fontes Steam, SteamGridDB e IGDB. Dá para escolher campo a campo o que sobrescrever.
4. **Descrição:** os dois modos. A pessoa edita o HTML cru ou o texto formatado com prévia, e alterna entre eles.
5. **HDR:** entra, mas já existe na integração com o Prisma. A caixa usa essa opção, não cria outra.
6. **Tempo jogado, partidas e última partida:** podem ser editados à mão e sobrescrevem o que foi medido. O tempo é editado em campos separados de horas, minutos e segundos.
7. **Notas:** a da crítica vem do Metacritic e a da comunidade das avaliações da Steam (% positivas), as duas de 0 a 100. A nota da usuária também é de 0 a 100.
8. **Onde entra:** junto com o Plano 5 (visual Noite editorial).
