# Mamute Café: autoatendimento

Sistema para os clientes do Mamute Café fazerem pedidos pelo celular (QR Code na mesa) ou por um tablet, e a Beta receber os pedidos no computador do caixa.

## O que tem

| Página | Para quem | O que faz |
|---|---|---|
| `index.html` | Clientes | Cardápio com fotos e categorias, carrinho com observações, nome do cliente, mesa (pelo QR Code), tablet do balcão ou viagem, e acompanhamento do pedido (recebido, em preparo, pronto, entregue). |
| `caixa.html` | Beta (com senha) | **Pedidos** chegando na hora com aviso sonoro; **Cardápio** para incluir, editar, excluir ou marcar item como esgotado, com foto; **Relatório** de vendas por período (com planilha CSV); **QR Codes** prontos para imprimir; **Ajustes** (número de mesas, pausar pedidos). |

- O pagamento é registrado só no caixa, em qualquer etapa do pedido: botão "Pagar" no cartão do pedido. Formas: Pix, Débito, Crédito, Dinheiro (com cálculo de troco), Vale-Refeição e Vale-Alimentação. Cada pagamento pode usar 2 formas. A conta pode ser dividida entre pessoas, por itens ou por valor, e vários pedidos do mesmo cliente ou mesa podem ser pagos juntos. O relatório mostra os totais por forma de pagamento.
- Se a Beta avançar um pedido por engano, o botão "← Voltar" leva o pedido para a etapa anterior.
- Alterar pedido: a Beta altera itens, nome e local de qualquer pedido ainda não entregue (botão "Alterar"). O cliente altera pelo celular enquanto o pedido estiver em Novos (ajustável em Ajustes); o caixa toca o aviso e marca o pedido como alterado.
- Impressão: botão 🖨 no pedido e "Imprimir conta" no pagamento, em cupom de 80 mm para impressora térmica. Em Ajustes > Impressora há o cupom de teste, a impressão automática e o passo a passo de configuração.
- Os pedidos são numerados por dia (#1, #2, #3…), recomeçando a cada dia.
- Os preços são sempre conferidos no banco de dados, então o cliente não consegue alterar valores.

## Testar agora (modo demonstração)

Enquanto o arquivo `config.js` estiver vazio, o sistema roda em **modo demonstração**: os dados ficam só no navegador, sem precisar de cadastro em nada.

1. Abra o site (no computador, pode ser pelo GitHub Pages, veja abaixo, ou com qualquer servidor local).
2. Em uma aba, abra `caixa.html` e entre com qualquer e-mail e senha.
3. Em outra aba do **mesmo navegador**, abra `index.html?mesa=3` e faça um pedido.
4. O pedido aparece no caixa com som.

No modo demonstração, pedidos feitos em outro aparelho **não** chegam ao caixa. Para isso, é preciso configurar o Supabase (abaixo).

## Colocar para funcionar de verdade (gratuito)

O sistema usa dois serviços gratuitos:

- **GitHub Pages**: publica o site (endereço tipo `https://SEU-USUARIO.github.io/Mamute_Cafe/`).
- **Supabase**: guarda o cardápio, as fotos e os pedidos, e avisa o caixa na hora.

### 1. Criar o banco de dados no Supabase

1. Crie uma conta em https://supabase.com e clique em **New project**. Escolha a região **South America (São Paulo)** e anote a senha do banco.
2. No menu lateral, abra **SQL Editor**, clique em **New query**, cole todo o conteúdo do arquivo [`supabase/schema.sql`](supabase/schema.sql) e clique em **Run**. Isso cria as tabelas, as regras de segurança, o espaço das fotos e os 5 itens de teste.
3. Abra **Authentication > Users > Add user > Create new user**. Coloque o e-mail e a senha que a Beta vai usar no caixa e marque **Auto Confirm User**.
4. Volte ao **SQL Editor** e rode esta linha, trocando pelo e-mail desse usuário:
   ```sql
   insert into public.admins (email, user_id) select lower(email), id from auth.users where email = 'email@exemplo.com';
   ```
5. Em **Authentication > Sign In / Providers**: deixe **Allow new users to sign up** ligado e, em **Email**, desligue **Confirm email**. Isso permite criar os próximos usuários direto no caixa (aba **Ajustes > Usuários do caixa**). Só entra no painel quem estiver nessa lista, então contas criadas por outras pessoas não têm acesso a nada.

### 2. Ligar o site ao Supabase

1. No Supabase, abra **Project Settings > API** (ou **Data API / API Keys**) e copie a **Project URL** e a chave **anon public** (ou **publishable**).
2. No GitHub, abra o arquivo `config.js`, clique no lápis (editar) e cole os dois valores entre as aspas:
   ```js
   SUPABASE_URL: "https://xxxxxxxx.supabase.co",
   SUPABASE_KEY: "eyJhbGciOi...",
   ```
3. Clique em **Commit changes**.

Essas duas informações podem ficar públicas: a segurança vem das regras do banco. **Nunca** coloque a chave `service_role` / `secret` aqui.

### 3. Publicar o site no GitHub Pages

1. No repositório, abra **Settings > Pages**.
2. Em **Source**, escolha **Deploy from a branch**, branch **main**, pasta **/ (root)**, e clique em **Save**.
3. Em 1 ou 2 minutos o endereço aparece no topo da página, por exemplo `https://SEU-USUARIO.github.io/Mamute_Cafe/`.

### 4. Usar no dia a dia

- **Caixa**: abra `https://SEU-USUARIO.github.io/Mamute_Cafe/caixa.html` no computador, entre com o e-mail e a senha da Beta e clique em **🔔 Ativar som** se o botão aparecer. Deixe a aba aberta.
- **QR Codes**: na aba **QR Codes** do caixa, clique em **Imprimir QR Codes**. Cada mesa tem o seu, e há um de "Para viagem" para o balcão.
- **Tablet do balcão**: abra no tablet `https://SEU-USUARIO.github.io/Mamute_Cafe/?balcao` e salve na tela inicial. O cliente informa só o nome (sem mesa). Depois de enviar, a tela mostra o número do pedido e volta sozinha ao cardápio em 20 segundos, pronta para o próximo cliente. Se alguém largar um pedido pela metade, ele é limpo após 2 minutos sem uso.
- **QR Code da mesa**: o número da mesa já vai automaticamente; o cliente só informa o nome.
- **Mais mesas**: em **Ajustes**, mude o número de mesas e imprima os QR Codes novos.
- **Itens de teste**: depois de cadastrar o cardápio real, exclua os 5 itens de teste em **Cardápio**.

### Observações sobre o plano gratuito

- O Supabase gratuito pausa o projeto depois de 7 dias **sem nenhum uso**. Com o café funcionando todo dia isso não acontece; se acontecer, basta entrar no painel do Supabase e clicar em **Restore**.
- O espaço gratuito de fotos (1 GB) é mais que suficiente: as fotos são reduzidas automaticamente antes do envio.

## Estrutura dos arquivos

```
index.html        cardápio do cliente
caixa.html        painel do caixa
config.js         dados do Supabase (preencher)
css/              estilos (cores do logo)
js/api.js         acesso aos dados (Supabase ou demonstração)
js/cliente.js     lógica do cardápio
js/caixa.js       lógica do painel
supabase/schema.sql  banco de dados, segurança e itens de teste
vendor/           bibliotecas (supabase-js e gerador de QR Code)
```

Não precisa instalar nada nem "compilar": são arquivos estáticos.
