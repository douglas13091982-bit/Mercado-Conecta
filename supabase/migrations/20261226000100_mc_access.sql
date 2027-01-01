begin;

create schema mc_private;
revoke all on schema mc_private from public, anon, authenticated;
grant usage on schema mc_private to authenticated, supabase_auth_admin;

create table public.mc_units (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name = btrim(name) and length(name) between 1 and 55),
  area text not null check (area = btrim(area) and length(area) between 1 and 50),
  created_at timestamptz not null default now()
);
create unique index mc_unique_unit on public.mc_units (lower(name), lower(area));

-- Um vínculo por conta. A linha pode ser pré-cadastrada antes do primeiro login.
create table public.mc_members (
  id uuid primary key default gen_random_uuid(),
  auth_id uuid unique references auth.users(id) on delete restrict,
  name text not null check (name = btrim(name) and length(name) between 1 and 56),
  email text not null unique check (
    email = lower(btrim(email)) and length(email) <= 254
    and email ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
  ),
  role text not null default 'market',
  unit_id uuid references public.mc_units(id) on delete restrict,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint mc_role_scope check (
    (role = 'market' and unit_id is not null)
    or (role = 'admin' and unit_id is null)
  )
);
create index mc_team on public.mc_members(unit_id) where active;

-- Sem cópias de dados de contato ou de campos livres no histórico.
create table public.mc_audit (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default clock_timestamp(),
  actor_id uuid default auth.uid(),
  entity text not null check (entity in ('mc_units', 'mc_members')),
  entity_id uuid not null,
  action text not null,
  unit_id uuid,
  previous_unit_id uuid
);

alter table public.mc_units enable row level security;
alter table public.mc_members enable row level security;
alter table public.mc_audit enable row level security;
revoke all on public.mc_units, public.mc_members, public.mc_audit
  from public, anon, authenticated;
revoke all on sequence public.mc_audit_id_seq from public, anon, authenticated;
grant select on public.mc_units, public.mc_members, public.mc_audit to authenticated;
grant select, insert, update, delete on public.mc_units, public.mc_members, public.mc_audit to service_role;
grant insert(name, area), update(name, area) on public.mc_units to authenticated;
grant insert(name, email, unit_id, active), update(name, email, unit_id, active)
  on public.mc_members to authenticated;

-- Hook Before User Created. Somente o serviço Auth consulta a lista de ingressos.
grant usage on schema public to supabase_auth_admin;
grant select(email, active, auth_id) on public.mc_members to supabase_auth_admin;
create policy mc_allowlisted on public.mc_members for select to supabase_auth_admin
  using (active and auth_id is null);

create function mc_private.check_signup(event jsonb) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
begin
  if coalesce(event #>> '{user,app_metadata,provider}', 'email') = 'email'
     and exists (
       select 1 from public.mc_members
       where email = lower(btrim(event #>> '{user,email}')) and active and auth_id is null
     ) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 403, 'message', 'Cadastro indisponível. Consulte o administrador.'
  ));
end;
$$;
revoke execute on function mc_private.check_signup(jsonb) from public, anon, authenticated;
grant execute on function mc_private.check_signup(jsonb) to supabase_auth_admin;

-- A vinculação exige e-mail verificado. Nada vem de user_metadata ou de argumentos do cliente.
create function mc_private.bind_current_account() returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  principal uuid := auth.uid();
  confirmed_email text;
begin
  if principal is null then return false; end if;
  select lower(u.email) into confirmed_email
    from auth.users as u
    where u.id = principal and u.email_confirmed_at is not null
      and u.deleted_at is null and not coalesce(u.is_anonymous, false);
  if confirmed_email is null then return false; end if;
  if not exists (select 1 from public.mc_members where auth_id = principal) then
    update public.mc_members set auth_id = principal
      where email = confirmed_email and active and auth_id is null;
  end if;
  return exists (
    select 1 from public.mc_members
    where auth_id = principal and email = confirmed_email and active
  );
end;
$$;

create function public.mc_bind_account() returns boolean
language sql security invoker set search_path = '' as $$
  select mc_private.bind_current_account()
$$;

-- Consulta o estado atual em vez de reutilizar permissões gravadas no token.
create function mc_private.current_access()
returns table (member_id uuid, is_admin boolean, unit_id uuid)
language sql stable security definer set search_path = '' as $$
  select m.id, m.role = 'admin', m.unit_id
  from public.mc_members m join auth.users u on u.id = m.auth_id
  where m.auth_id = (select auth.uid()) and m.active
    and m.email = lower(u.email) and u.email_confirmed_at is not null
    and u.deleted_at is null and not coalesce(u.is_anonymous, false)
$$;

revoke execute on function mc_private.bind_current_account(), mc_private.current_access(),
  public.mc_bind_account() from public, anon, authenticated;
grant execute on function mc_private.bind_current_account(), mc_private.current_access(),
  public.mc_bind_account() to authenticated;

create policy mc_view_units on public.mc_units for select to authenticated using (
  (select a.is_admin from mc_private.current_access() a)
  or id = (select a.unit_id from mc_private.current_access() a)
);
create policy mc_add_units on public.mc_units for insert to authenticated
  with check ((select a.is_admin from mc_private.current_access() a));
create policy mc_edit_units on public.mc_units for update to authenticated
  using ((select a.is_admin from mc_private.current_access() a))
  with check ((select a.is_admin from mc_private.current_access() a));

create policy mc_view_members on public.mc_members for select to authenticated using (
  (select a.is_admin from mc_private.current_access() a)
  or id = (select a.member_id from mc_private.current_access() a)
);
create policy mc_add_members on public.mc_members for insert to authenticated
  with check (role = 'market' and auth_id is null and
    (select a.is_admin from mc_private.current_access() a));
create policy mc_edit_members on public.mc_members for update to authenticated
  using (role = 'market' and (select a.is_admin from mc_private.current_access() a))
  with check (role = 'market' and (select a.is_admin from mc_private.current_access() a));
create policy mc_view_audit on public.mc_audit for select to authenticated
  using ((select a.is_admin from mc_private.current_access() a));

-- Se o administrador trocar o e-mail, o titular anterior perde o vínculo na mesma transação.
create function mc_private.reset_identity() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if old.email is distinct from new.email then new.auth_id := null; end if;
  return new;
end;
$$;
revoke execute on function mc_private.reset_identity() from public, anon, authenticated;
create trigger mc_email_change before update of email on public.mc_members
  for each row execute function mc_private.reset_identity();

create function mc_private.write_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  event_name text;
  current_unit uuid;
  old_unit uuid;
begin
  if tg_table_name = 'mc_units' then
    current_unit := new.id;
    event_name := case when tg_op = 'INSERT' then 'unit_created' else 'unit_edited' end;
  else
    current_unit := new.unit_id;
    if tg_op = 'INSERT' then
      event_name := 'member_created';
    else
      old_unit := old.unit_id;
      event_name := case
        when old.email is distinct from new.email then 'email_changed'
        when old.auth_id is distinct from new.auth_id then 'account_bound'
        when old.active is distinct from new.active then
          case when new.active then 'member_enabled' else 'member_disabled' end
        when old.unit_id is distinct from new.unit_id then 'member_transferred'
        else 'member_edited'
      end;
    end if;
  end if;
  insert into public.mc_audit(entity, entity_id, action, unit_id, previous_unit_id)
    values (tg_table_name, new.id, event_name, current_unit, old_unit);
  return new;
end;
$$;
revoke execute on function mc_private.write_audit() from public, anon, authenticated;
create trigger mc_unit_audit after insert or update on public.mc_units
  for each row execute function mc_private.write_audit();
create trigger mc_member_audit after insert or update on public.mc_members
  for each row execute function mc_private.write_audit();
commit;
