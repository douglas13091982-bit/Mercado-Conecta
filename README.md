# Mercado Conecta

Etapa 2 do MVP para gestão de acesso às unidades parceiras. A conta administrativa cadastra mercados e funcionários. Cada funcionário entra com seu e-mail e vê a própria unidade. A fila do mercado está vazia nesta etapa. Pedidos em tempo real, códigos de coleta e alertas fazem parte das etapas seguintes.

## Ambiente local

Use Node 24, npm, Docker e Supabase CLI 2.x atualizado. O ambiente local usa somente as portas locais do Supabase CLI. O projeto remoto e as credenciais de produção ficam fora deste fluxo.

1. Execute `npm ci` e `supabase start` na raiz. O CLI aplica a migração e ativa o hook do arquivo `supabase/config.toml`.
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
| `npm test` | Validação de cadastros, perfis e respostas incompatíveis com a unidade |
| `npm run build` | TypeScript em modo estrito e pacote Vite |
| `npm run test:api` | Requer `supabase start` local. Verifica o link de login pelo Mailpit local, cria contas temporárias, tenta acesso entre unidades, verifica transferência, desativação, auditoria e restrição de cadastro |

O teste de integração recusa uma URL fora do Supabase CLI local. Use uma instância descartável. Os registros de auditoria ficam no banco local de teste. Nenhum segredo remoto é necessário.

## Homologação

Use um projeto dedicado ao Mercado Conecta. Revise a migração antes de aplicá-la. Mantenha o esquema `mc_private` fora dos esquemas expostos pela Data API. Habilite confirmação de e-mail e configure o hook **Before User Created** para `mc_private.check_signup`. O arquivo TOML configura o ambiente local. Em um projeto hospedado, confirme também as configurações no painel de Auth, a URL do site, as URLs permitidas de redirecionamento e o remetente de e-mail de teste. Não habilite provedores de login adicionais ou acesso anônimo.

O repositório não publica o aplicativo e não aplica migrações em bancos remotos. A publicação em produção depende da validação do responsável.
