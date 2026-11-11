# plataforma-entregas
Plataforma web que conecta estabelecimentos e entregadores.

## Rota Conecta

O projeto contém a API Express na pasta `backend` e o site Next.js na pasta
`frontend`.

## Entregas por endereço e navegação

O estabelecimento informa até cinco destinos (cada um com nome, endereço
completo e telefone opcional). A coleta usa o endereço e a localização do perfil
do estabelecimento. O entregador aceita a oferta, confirma a coleta e conclui
os destinos em sequência. O Waze abre uma busca por endereço em cada etapa; o
motorista deve confirmar o resultado encontrado no Waze.

### Piloto de preço e ofertas em São Carlos

A tarifa é calculada pela distância de carro da rota da coleta até os destinos,
na ordem informada. A tabela-piloto usa R$ 5,50 até 1 km; R$ 5,80 acima de 1 km
até 2 km; e soma R$ 1,00 por quilômetro iniciado depois de 2 km, até 25 km.
Cada parada depois da primeira adiciona R$ 4,50. Corridas acima de 25 km ou
endereços que não sejam identificados em São Carlos, SP não podem ser criados.

O estabelecimento recebe o orçamento antes de confirmar a corrida. Da taxa
total, 80% são destinados ao entregador e 20% ficam com o estabelecimento; a
plataforma não recebe comissão. O estabelecimento paga diretamente ao entregador
por Pix ou dinheiro e registra o acerto. O registro é declaratório e não
comprova a movimentação bancária. Registros antigos não são recalculados; a nova
divisão vale para corridas criadas com esta versão.

As ofertas são enviadas ao mesmo tempo para entregadores disponíveis a até 25 km
da coleta; o primeiro aceite confirmado fica com a corrida e invalida as outras
ofertas. O motoboy vê a distância aproximada até a coleta em linha reta e a
distância de rota da corrida. Cada oferta expira em dois minutos; o
estabelecimento pode solicitar uma nova busca.

O piloto usa o plano gratuito do LocationIQ para localizar endereços e calcular
rotas. O plano anuncia até 5.000 consultas por dia e 60 por minuto; consulte
[preços e condições atuais](https://locationiq.com/pricing). A API aplica
intervalo entre consultas e cache, mas o plano gratuito não oferece garantia de
disponibilidade. Cadastre uma conta em LocationIQ e configure a chave como
`LOCATIONIQ_API_KEY` no ambiente privado do backend (no Render, em
**Environment**); nunca coloque a chave no frontend, no Git ou em mensagens.
O plano gratuito exige atribuição com link para LocationIQ na interface.

Os endereços e coordenadas de coleta e destinos são enviados ao LocationIQ para
geocodificação e cálculo de rota; nomes e telefones não são enviados. Antes de
operar em escala, reveja a política de privacidade, informe claramente o
compartilhamento de endereços e avalie um plano com disponibilidade apropriada.

O painel separa Corridas, Financeiro, Suporte e Perfil. O suporte permite
conversas privadas em formato de chamado, atualizadas periodicamente; não é chat
em tempo real. O pagamento continua direto entre as partes: não há carteira,
saldo custodiado, saque nem transferência processada pela plataforma.

Não há conta de cliente nesta versão. O telefone do cliente é opcional e,
quando informado, fica acessível ao estabelecimento e ao entregador atribuído
à corrida. Os atalhos de ligação e WhatsApp apenas abrem o aplicativo com uma
mensagem inicial; não enviam mensagens automaticamente. Avise o cliente sobre
o compartilhamento do contato antes de cadastrar o telefone.

Cada destino recebe um código aleatório de seis dígitos. O estabelecimento deve
compartilhá-lo com o cliente por seu canal habitual; na entrega, o cliente
informa o código ao motoboy, que o registra no site para concluir a parada.
Cinco tentativas incorretas bloqueiam o código, e o estabelecimento pode gerar
outro. O código é armazenado como hash e não é exibido ao entregador.

O cadastro de entregadores ainda não coleta nem armazena CNH ou imagem de
documentos. Antes de validar idade ou CNH, deve ser escolhido e integrado um
provedor especializado de verificação, com os requisitos de privacidade,
segurança e retenção definidos. Não use dados reais de documentos na
demonstração.

### Atualização do banco existente

Antes de publicar esta versão, execute uma única vez
`backend/sql/migration_paradas_notificacoes.sql` no banco `rota_conecta`. A
migração cria a tabela de destinos, preenche um destino para cada entrega antiga
e cria a tabela de inscrições push. Não execute novamente o schema inicial sobre
o banco com dados.

Para habilitar os códigos de confirmação e o registro de repasse, execute também
uma única vez `backend/sql/migration_comprovante_pagamento.sql` no banco
`rota_conecta`, depois da migração anterior e antes de publicar esta versão.
Entregas existentes ficam com repasse pendente; para destinos antigos ainda
pendentes, o estabelecimento deve gerar um código novo antes da próxima entrega.

Para acompanhar etapas e registrar problemas, execute uma única vez
`backend/sql/migration_operacao_entregas.sql` depois das migrações anteriores e
antes de publicar esta versão. O histórico começa na publicação; não é possível
reconstruir horários antigos que não foram registrados.

Para habilitar as conversas de suporte, execute uma única vez
`backend/sql/migration_suporte.sql` depois das demais migrações e antes de
publicar esta versão.

Para habilitar o painel geral de lojas e motoboys, execute uma única vez
`backend/sql/migration_administracao.sql` no banco `rota_conecta`, depois das
demais migrações e antes de publicar esta versão. Bancos novos já recebem a
tabela pelo `schema.sql`.

O painel administrativo fica disponível somente para contas cujo tipo seja
`admin`. O cadastro público não permite criar administradores. Para conceder
esse acesso, use uma conexão autorizada ao banco e altere somente o e-mail
confiável escolhido:

```sql
UPDATE usuarios
SET tipo = 'admin'
WHERE email = 'SEU_EMAIL'
  AND tipo IN ('estabelecimento', 'entregador');
```

O painel reúne indicadores, lista e busca de lojas e motoboys, permite bloquear
ou reativar contas com justificativa e mantém histórico da ação e de quem a
realizou. Bloquear um motoboy também o deixa indisponível para novas ofertas.
O administrador também vê e responde às conversas de suporte e acompanha
ocorrências; senhas nunca são exibidas. O histórico de ações administrativas é
carregado para até 200 registros mais recentes.

### Fluxo de operação e teste

1. Use contas e dados fictícios; o estabelecimento cria a corrida e compartilha
   o PIN de cada destino com o cliente pelo canal habitual.
2. O entregador aceita a corrida, usa os contatos exibidos após a atribuição,
   confirma a coleta e solicita o PIN ao cliente em cada destino.
3. Após a última confirmação por PIN, o estabelecimento faz o Pix ou paga em
   dinheiro diretamente ao entregador (80% da taxa) e registra o acerto. Os
   20% restantes da taxa ficam com o estabelecimento.
   O registro é declaratório, não valida uma transação bancária.
4. Se houver problema, estabelecimento ou entregador seleciona a corrida,
   escolhe uma categoria e envia um relato. A administração pode marcar o caso
   em análise ou registrar a resolução.
5. Teste o fluxo em um celular real com corridas fictícias, links `tel:`, PIN
   correto e incorreto, bloqueio após cinco tentativas, rede lenta e notificações.
   O layout se adapta a telas menores; os avisos push ainda dependem do navegador
   e do sistema operacional.

O site não processa pagamentos nem rastreia a localização ao vivo. Antes de
operar com clientes reais, revise termos de uso, política de privacidade,
retenção de dados, responsabilidades e procedimentos de disputa com orientação
adequada ao negócio. Compartilhe dados de contato somente entre as partes
envolvidas na corrida.

### Notificações push do entregador

O envio push não usa um serviço pago externo, mas exige chaves VAPID próprias.
Gere-as localmente na pasta `backend` com `npx web-push generate-vapid-keys` e
configure `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` e `VAPID_SUBJECT` no ambiente
privado do Render. Não coloque a chave privada no repositório nem a envie por
mensagem. Sem essas variáveis, a assinatura push fica indisponível e as ofertas
continuam aparecendo quando o entregador abre/atualiza o site.

O entregador precisa ativar as notificações no navegador e aceitar a permissão.
O sistema operacional controla som e apresentação; não há garantia de toque
contínuo, especialmente com o aparelho em modo silencioso ou economia de
bateria. No iPhone, notificações web exigem iOS compatível e o site adicionado à
Tela de Início. Uma aplicação móvel nativa seria necessária para um alerta de
corrida mais confiável em segundo plano.

## Consulta administrativa de entregas

Usuários autenticados com o tipo `admin` podem consultar uma tabela com as
entregas mais recentes, incluindo data, status, identificador, estabelecimento
solicitante e entregador atribuído. A consulta carrega até 100 registros por
vez; a interface permite filtrar por período e status, navegar pelas páginas
de resultados e desligar a atualização automática. Cada linha corresponde a
uma entrega; não há agrupamento nem campo de quantidade nesta versão.

## Variáveis para publicação

- API (`backend`): `PORT`, `JWT_SECRET`, `CORS_ORIGINS`,
  `DELIVERY_OFFER_RADIUS_KM` e `DELIVERY_OFFER_TIMEOUT_MINUTES`, além das
  variáveis de banco.
  A API aceita `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD` e `DB_NAME`; também
  reconhece `MYSQLHOST`, `MYSQLPORT`, `MYSQLUSER`, `MYSQLPASSWORD` e
  `MYSQLDATABASE`. Para provedores que exigem TLS, configure `DB_SSL=true`.
- Site (`frontend`): `NEXT_PUBLIC_API_URL`, definido com a URL HTTPS pública da
  API antes de compilar/publicar o frontend.

Configure segredos somente no arquivo local ignorado pelo Git ou no painel
privado do provedor. Nunca publique `.env`, senhas ou chaves JWT. Não use o banco
MariaDB instalado no computador como banco de produção.

## Demonstração grátis (não produção)

O arquivo `render.yaml` prepara a API para o plano gratuito do Render. O banco
MySQL não é criado por esse arquivo; as credenciais devem ser configuradas
privadamente no serviço depois de criar um banco MySQL compatível. A conexão
TLS é ativada com `DB_SSL=true`.

1. Crie um banco de teste MySQL compatível e execute
   `backend/sql/schema.sql` no banco vazio. Esse script cria somente a estrutura;
   não copia contas ou pedidos do banco local.
2. No Render, conecte o repositório privado e crie o serviço pela Blueprint
   `render.yaml`. Preencha `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD` e
   `DB_NAME` com os dados do banco de teste. O serviço envia ofertas a
   entregadores disponíveis em até 25 km e as ofertas expiram em dois minutos.
   Serviços Render existentes devem remover `DELIVERY_COURIER_SHARE` em
   **Environment**; a divisão é 80/20 no código e não usa essa variável. Deixe
   `JWT_SECRET` ser gerado pelo Render. Não coloque senhas no GitHub.
3. No Vercel, importe o mesmo repositório privado e defina a pasta raiz como
   `frontend`. Configure `NEXT_PUBLIC_API_URL` com a URL HTTPS pública da API
   do Render e publique o site.
4. Copie a origem HTTPS do site e configure `CORS_ORIGINS` no Render com essa
   origem exata; depois, publique novamente a API.
5. Teste `https://<api-do-render>/api/health`,
   `https://<api-do-render>/api/teste-banco` e os fluxos usando contas de
   demonstração.

**Limites importantes:** Vercel Hobby é para uso pessoal e não comercial; o
Render Free pode suspender serviços ociosos, demora para acordar e a
documentação desaconselha seu uso em produção. O TiDB Cloud Starter gratuito
tem cotas e pode bloquear novas conexões ao excedê-las. Use somente dados
fictícios nesta demonstração. Para uma empresa em operação, contrate planos
adequados, configure backups e teste a restauração antes de guardar dados reais.
