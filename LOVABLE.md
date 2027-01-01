# Como abrir o Mercado Conecta no Lovable

## 1. Importar o ZIP

1. Abra o [painel do Lovable](https://lovable.dev/). A importação cria um projeto separado para Mercado Conecta. No campo inicial, clique em **+**, **Import project to Lovable** e, em **Everything else**, escolha **Upload code**.
2. Selecione **Mercado-Conecta-Lovable.zip** sem descompactar. Confira o aviso sobre créditos e clique em **Start import**. O Lovable pode adaptar o código durante a importação. [Documentação e condições de uso](https://docs.lovable.dev/features/projects/import-project).
3. Aguarde o relatório de migração e confira **Still needed**. Não há registros, contas ou chaves a importar. Antes de aceitar recursos pagos, confira o custo. Não vincule nenhum projeto ou repositório do Menu Chef.

## 2. Explorar o painel

A abertura sem configuração usa a demonstração com dados fictícios. A página de exemplo também fica em `/demonstracao.html`. Escolha **Administrador** ou **Mercado** na mesma aba para acompanhar um pedido. Recarregar descarta a simulação. Nenhum cadastro feito ali dá acesso ao sistema real.

Na operação entre aparelhos é preciso um banco compartilhado com autenticação e tempo real. As tabelas começam vazias. Use um ambiente de testes dedicado. Se a importação oferecer um backend gerenciado, verifique a compatibilidade com Supabase, as permissões e o agendamento da limpeza antes de ativá-lo. Evite configurar dois bancos ao mesmo tempo.

## 3. Preparar o ambiente de testes com Supabase

1. Confirme que o projeto escolhido é exclusivo do Mercado Conecta e que a conta tem uma opção gratuita disponível. Não aceite cobrança sem autorização.
2. Confira quais migrações o importador já aplicou. Aplique **só as pendentes**, em ordem, com o CLI ou no editor SQL do projeto. A pasta `supabase/migrations` contém as três etapas.
   - `20261226000100_mc_access.sql` cria unidades, perfis, políticas de acesso e auditoria.
   - `20270101022725_mc_orders.sql` cria pedidos, histórico e publicação Realtime.
   - `20270101022727_mc_pickup.sql` cria o armazenamento privado e a rotina de limpeza dos códigos.
3. Mantenha `mc_private` fora dos esquemas expostos pela Data API. Verifique em Authentication que o provedor de e-mail e a confirmação de e-mail estão ativos, que o acesso anônimo está inativo e que o hook **Before User Created** aponta para `mc_private.check_signup`. O cadastro pelo link fica restrito à lista de e-mails pré-cadastrados. Ajuste o envio de e-mail para entrega aos usuários de teste. Informe a URL da prévia como Site URL e inclua a URL exata com barra final nas URLs de redirecionamento.
4. Em configurações de ambiente, preencha `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` com a URL e a chave pública do projeto. Use a chave com prefixo `sb_publishable_`. Nunca cole chaves de serviço ou credenciais no chat, no código, no ZIP ou no GitHub. Recompile após configurar.
5. No editor SQL do ambiente de testes, substitua o endereço de exemplo pelo seu e-mail em minúsculas e execute uma vez. Faça isso apenas no banco.

```sql
insert into public.mc_members (name, email, role)
values ('Administrador', 'admin@example.invalid', 'admin');
```

6. Confira a publicação e o agendamento com estas consultas. Ambas devem retornar uma linha. A segunda deve mostrar `active = true`.

```sql
select tablename from pg_publication_tables
where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'mc_orders';

select jobname, active from cron.job where jobname = 'mc_expire_pickup';
```

7. Abra o endereço da prévia em uma aba própria, peça o link de acesso e abra o e-mail no mesmo navegador. Em **Mercados**, crie a primeira unidade. Em **Usuários**, cadastre o e-mail de teste de um funcionário. Esse funcionário solicita o próprio link no celular.

## 4. Conferir antes de liberar para um parceiro

Use duas contas e um pedido fictício. Ative o som nos dois aparelhos. Confira a fila em até cinco segundos, falta, reenvio de código, confirmação e entrega manual. Repita com outra unidade para validar o isolamento. Teste uma queda de conexão. Veja no [README](README.md) o exemplo de pedido e os testes. Só publique depois da validação.

## Texto opcional para a conversa do Lovable

> Confira o projeto Mercado Conecta em homologação. Preserve a interface em português e as três migrações. Confira a autenticação por link, a RLS por unidade, as funções de pedido e coleta, o Realtime e a exclusão de códigos por pg_cron. Mostre o que ainda falta configurar e informe possíveis custos antes de ativar serviços. Mantenha a demonstração separada dos dados reais. Não publique, não conecte o Menu Chef e não use credenciais no código.
