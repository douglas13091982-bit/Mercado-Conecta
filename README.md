# Mercado Conecta

Painel independente para receber pedidos copiados do iFood, separar itens e liberar a retirada. O administrador usa o painel geral. A equipe trabalha no celular, com uma conta individual por funcionário.

**Para usar no Lovable, abra [LOVABLE.md](LOVABLE.md).** Sem configuração do Supabase, a página inicial carrega a demonstração aprovada, com dados fictícios em memória. A demonstração permite alternar entre perfis e reinicia ao atualizar a página. Não utilize pedidos reais nela.

## Operação

1. Cadastre uma unidade e um funcionário ativo. No celular, abra o painel com a conta da unidade. Clique em **Ativar alertas** nos dois aparelhos. Mantenha a página aberta e o volume audível.
2. Em **Novo pedido**, escolha a unidade, cole um pedido e clique em **Gerar lista**. O formato aceito atualmente é simples.

```text
#0123
2x Arroz 1 kg
1x Café 500 g
```

3. Revise o número, os produtos e as quantidades. Acrescente ou remova linhas, confira a ausência de dados pessoais e preços e envie. Só a lista revisada segue para o banco. As linhas desconhecidas ficam no aparelho. O número do pedido é único por unidade e dia de São Paulo. Um pedido aberto continua bloqueando o mesmo número depois da meia-noite.
4. O funcionário aceita, marca os produtos e informa eventuais faltas. O administrador atualiza o iFood e decide entre remoção, substituição ou cancelamento. Alterar a lista completa reinicia a conferência e invalida um código pendente.
5. Quando tudo estiver separado, o funcionário envia o código numérico. O administrador copia o código, confirma no iFood e registra a resposta. Se for recusado, o funcionário confere e reenvia. Só entregue a sacola quando aparecer **Pode entregar ao motoboy**. O administrador marca **Entregue** manualmente.

O sistema avisa após três minutos sem aceite. A fila usa Supabase Realtime e confere as revisões a cada três segundos. O som de novo pedido se repete a cada 15 segundos até o aceite. Navegadores podem suspender páginas em segundo plano. Ao recarregar ou reconectar, confira o botão de alertas. Não há reserva de pedidos offline nem envio de notificações com o aplicativo fechado.

## Dados e limites

- O servidor valida cada transição, a revisão do pedido e a permissão da conta. As tabelas de pedidos e eventos aceitam leitura conforme RLS. Alterações passam por funções que conferem a unidade e o perfil.
- O código não entra no registro de eventos, na transmissão Realtime nem no cache do aplicativo. A consulta do valor exige sessão autorizada e status pendente. O valor recusado ou invalidado por edição é removido. A entrega ou o cancelamento bloqueiam a consulta imediatamente. O pg_cron apaga os registros vencidos 24 horas após o encerramento, na primeira execução por minuto após o prazo.
- O filtro de texto rejeita padrões de preços, telefones, endereços e contatos. Confira manualmente nomes soltos e outros dados que possam se parecer com nomes de produtos. Não inclua informações do cliente nas sugestões de troca. Não configure captura de corpo das requisições ou gravação da tela no ambiente de operação.
- O histórico exibe os 100 encerramentos mais recentes. A fila aberta usa o limite padrão de resultados da API por consulta. Este MVP não integra a API do iFood, pagamentos, preços, catálogos, margens ou emissão fiscal.

## Ambiente local

Use Node 24, npm, Docker e Supabase CLI 2.x atualizado. O ambiente local usa somente as portas locais do Supabase CLI. O projeto remoto e as credenciais de produção ficam fora deste fluxo.

1. Execute `npm ci` e `supabase start` na raiz. O CLI aplica as migrações e ativa o hook do arquivo `supabase/config.toml`.
2. Copie `.env.example` para `.env.local`. Preencha `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` com os valores locais de `supabase status`. O cliente aceita uma chave publicável com prefixo `sb_publishable_`. Não use chaves secretas, de serviço ou de administrador no Vite.
3. No SQL Editor do Supabase local, pré-cadastre o primeiro administrador. Substitua o e-mail fictício apenas no editor.

```sql
insert into public.mc_members (name, email, role)
values ('Administrador', 'admin@example.invalid', 'admin');
```

4. Inicie `npm run dev` e abra `http://localhost:5173`. Solicite o acesso. Use a caixa de e-mails local indicada pelo CLI e abra o link no mesmo navegador que iniciou a solicitação.
5. Em **Mercados**, crie duas unidades. Em **Usuários**, cadastre um e-mail de teste para cada uma. Verifique cada perfil em uma sessão de navegador separada.

## Acesso e dados

- O administrador pré-cadastra endereços antes do primeiro acesso. O hook **Before User Created** consulta essa autorização. O acesso usa link por e-mail, com confirmação obrigatória e fluxo PKCE.
- A função `mc_bind_account` associa o endereço verificado ao identificador do Supabase Auth. Ela usa a sessão atual e não recebe identificadores fornecidos pelo navegador.
- A RLS de `mc_units`, `mc_members` e `mc_audit` consulta o vínculo ativo. A interface oculta ações administrativas do funcionário. O banco impõe as permissões mesmo nas chamadas REST diretas.
- O administrador pode transferir e desativar usuários de mercado. Trocar o e-mail desfaz o vínculo anterior. O banco registra autor, instante, ação e identificadores do registro. A inicialização pelo SQL Editor pode ter autor nulo. O histórico de autenticação permanece no Auth.
- O navegador verifica novamente o acesso ao recuperar o foco e a cada 30 segundos. Se a conexão cair, oculta a área de trabalho. A instalação como PWA exige HTTPS ou localhost. O service worker não mantém dados da API em cache.

## Validação

| Comando | Cobertura |
| --- | --- |
| `npm test` | Validação de cadastros, perfis, leitura de texto, atraso e bloqueio do código |
| `npm run build` | TypeScript em modo estrito e pacote Vite |
| `npm run test:api` | Requer `supabase start` local. Verifica o link de login pelo Mailpit local, cria contas temporárias, tenta acesso entre unidades, verifica transferência, desativação, auditoria e restrição de cadastro. Exercita duplicação, falta, edição, cancelamento, retirada, reenvio e Realtime com duas unidades |
| `node --test tests/ui/flow.test.mjs` | Com Chrome, Playwright, a porta 5173 livre e Supabase CLI local. Exercita duas sessões, incluindo celular de 360 px, revisão, substituição, recusa e reenvio do código, entrega e perda de conexão |

O arquivo `tests/integration/retention.sql` verifica o prazo de 24 horas e a limpeza com o comando registrado no pg_cron. Rode apenas no Supabase CLI descartável, com o cliente psql e interrupção em caso de erro. A transação termina com rollback.

Para executar a verificação de tela, instale o Playwright de teste com `npm install --no-save --package-lock=false --ignore-scripts playwright@1.56.1`. O teste gera uma compilação temporária com a chave pública do Supabase local. Gere outra compilação para usar um ambiente diferente.

O teste de integração recusa uma URL fora do Supabase CLI local. Use uma instância descartável. Os registros de auditoria ficam no banco local de teste. Nenhum segredo remoto é necessário.

## Homologação

Use um projeto dedicado ao Mercado Conecta. Revise as migrações antes de aplicá-las. Mantenha o esquema `mc_private` fora dos esquemas expostos pela Data API. Habilite confirmação de e-mail e configure o hook **Before User Created** para `mc_private.check_signup`. O arquivo TOML configura o ambiente local. Em um projeto hospedado, confirme também as configurações no painel de Auth, a URL do site, as URLs permitidas de redirecionamento e o remetente de e-mail de teste. Não habilite provedores de login adicionais ou acesso anônimo.

O repositório não publica o aplicativo e não aplica migrações em bancos remotos. A publicação em produção depende da validação do responsável.
