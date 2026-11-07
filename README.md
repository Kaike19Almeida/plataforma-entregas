# plataforma-entregas
Plataforma web que conecta estabelecimentos e entregadores.

## Rota Conecta

O projeto contém a API Express na pasta `backend` e o site Next.js na pasta
`frontend`.

## Entregas por endereço e navegação

O estabelecimento informa o endereço completo do cliente e define o valor total
da entrega. O entregador recebe a oferta e, depois de aceitá-la, pode abrir no
Waze o endereço de coleta. Após confirmar a coleta no sistema, o destino do link
muda para o endereço do cliente. A navegação acontece no Waze; o site não
acompanha o trajeto ao vivo nem calcula distância por endereço nesta versão.

O GPS do estabelecimento continua sendo usado para localizar o ponto de coleta
e oferecer a entrega a entregadores disponíveis próximos. O GPS do entregador
serve para a seleção de ofertas e não é atualizado continuamente pelo site. O
repasse ao entregador segue o percentual configurado em
`DELIVERY_COURIER_SHARE`.

O cadastro de entregadores ainda não coleta nem armazena CNH ou imagem de
documentos. Antes de validar idade ou CNH, deve ser escolhido e integrado um
provedor especializado de verificação, com os requisitos de privacidade,
segurança e retenção definidos. Não use dados reais de documentos na
demonstração.

## Consulta administrativa de entregas

Usuários autenticados com o tipo `admin` podem consultar uma tabela com as
entregas mais recentes, incluindo data, status, identificador, estabelecimento
solicitante e entregador atribuído. A consulta carrega até 100 registros por
vez; a interface permite filtrar por período e status, navegar pelas páginas
de resultados e desligar a atualização automática. Cada linha corresponde a
uma entrega; não há agrupamento nem campo de quantidade nesta versão.

## Variáveis para publicação

- API (`backend`): `PORT`, `JWT_SECRET`, `CORS_ORIGINS` e as variáveis de banco.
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
   `DB_NAME` com os dados do banco de teste. Deixe `JWT_SECRET` ser gerado pelo
   Render. Não coloque senhas no GitHub.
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
