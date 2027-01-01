begin;

create table public.mc_orders (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.mc_units(id),
  number text not null check (number ~ '^[0-9]{1,16}$'),
  status text not null default 'sent'
    check (status in ('sent','work','missing','ready','code','authorized','delivered','cancelled')),
  items jsonb not null check (jsonb_typeof(items)='array' and jsonb_array_length(items) between 1 and 200),
  revision int not null default 1,
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  code_at timestamptz,
  refused boolean not null default false,
  check ((closed_at is not null) = (status in ('delivered','cancelled')))
);
create unique index mc_number_daily on public.mc_orders
  (unit_id, (number::bigint), ((created_at at time zone 'America/Sao_Paulo')::date));
create unique index mc_number_open on public.mc_orders(unit_id,(number::bigint)) where closed_at is null;
create index mc_queue on public.mc_orders(unit_id, created_at desc);
create index mc_recent on public.mc_orders(created_at desc);
create table public.mc_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.mc_orders(id) on delete cascade,
  actor_id uuid not null,
  actor_name text not null,
  happened_at timestamptz not null default clock_timestamp(),
  description text not null
);
create index mc_order_history on public.mc_events(order_id,id);
alter table public.mc_orders enable row level security;
alter table public.mc_events enable row level security;
revoke all on public.mc_orders,public.mc_events from public,anon,authenticated;
revoke all on sequence public.mc_events_id_seq from public,anon,authenticated;
grant select on public.mc_orders,public.mc_events to authenticated;
grant select,delete on public.mc_orders to service_role;
create policy mc_read_queue on public.mc_orders for select to authenticated using (
  (select a.is_admin from mc_private.current_access() a)
  or unit_id=(select a.unit_id from mc_private.current_access() a)
);
create policy mc_read_history on public.mc_events for select to authenticated using (
  exists(select 1 from public.mc_orders o where o.id=order_id)
);

create function mc_private.product_label(p text) returns text
language plpgsql immutable set search_path='' as $$
begin
  if p is null or length(btrim(p)) not between 1 and 120 or
     p ~* '(@|https?:|[<>]|[[:cntrl:]]|R\s*\$|\d[\d ().+-]{6,}\d|\d+[.,]\d{2}(\s|$)|(^|\s)(av|r|rod)\.|\m(nome|cliente|endere[cç]o|telefone|fone|contato|whatsapp|celular|cpf|cep|rua|avenida|travessa|bairro|apto|complemento|apartamento|destinat[aá]rio|pagamento|pre[cç]o|subtotal|total|observa[cç][aã]o)\M)' then
    raise exception 'MC_PRODUCT';
  end if;
  return btrim(p);
end;
$$;

create function mc_private.clean_items(p jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare result jsonb:='[]'; item jsonb;
begin
  if jsonb_typeof(p) is distinct from 'array' or jsonb_array_length(p) not between 1 and 200 then
    raise exception 'MC_PRODUCT';
  end if;
  for item in select value from jsonb_array_elements(p) loop
    if jsonb_typeof(item->'name') is distinct from 'string' or coalesce(item->>'qty','') !~ '^[1-9][0-9]{0,3}$'
      then raise exception 'MC_PRODUCT'; end if;
    result:=result || jsonb_build_array(jsonb_build_object(
      'name',mc_private.product_label(item->>'name'),'qty',(item->>'qty')::int,'state','open'));
  end loop;
  return result;
end;
$$;
revoke execute on function mc_private.product_label(text), mc_private.clean_items(jsonb)
  from public,anon,authenticated;

-- A revisão evita sobrescrever alterações de outro funcionário.
create function mc_private.change_order(p_action text,p_id uuid,p_revision int,p_data jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  a record; o public.mc_orders%rowtype; target uuid;
  idx int; item jsonb; suggestion text; label text; v_name text; num text;
begin
  select * into a from mc_private.current_access();
  if not found or auth.uid() is null then raise exception 'MC_DENIED'; end if;
  select name into v_name from public.mc_members where id=a.member_id;
  if p_action='create' then
    if not a.is_admin then raise exception 'MC_DENIED'; end if;
    target:=(p_data->>'unit_id')::uuid;
    num:=p_data->>'number';
    if num is null or num !~ '^[0-9]{1,16}$' then raise exception 'MC_NUMBER'; end if;
    if not exists(select 1 from public.mc_members m where m.unit_id=target and m.active and m.role='market')
      then raise exception 'MC_NO_STAFF'; end if;
    insert into public.mc_orders(unit_id,number,items)
      values(target,num,mc_private.clean_items(p_data->'items')) returning * into o;
    label:='Pedido enviado ao mercado';
  else
    select * into o from public.mc_orders where id=p_id and (a.is_admin or unit_id=a.unit_id) for update;
    if not found then raise exception 'MC_DENIED'; end if;
    if p_revision is distinct from o.revision then raise exception 'MC_STALE'; end if;
    if o.closed_at is not null then raise exception 'MC_STATE'; end if;

    if p_action in ('check','missing','replace','remove') then
      if coalesce(p_data->>'index','') !~ '^[0-9]{1,3}$' then raise exception 'MC_ITEM'; end if;
      idx:=(p_data->>'index')::int;
      item:=o.items->idx;
      if item is null then raise exception 'MC_ITEM'; end if;
    end if;

    if a.is_admin and p_action='cancel' and o.status<>'authorized' then
      o.status:='cancelled';o.closed_at:=now();o.refused:=false;label:='Pedido cancelado';
    elsif a.is_admin and p_action='edit' and o.status in ('sent','work','missing','ready','code') then
      o.items:=mc_private.clean_items(p_data->'items');
      if o.status<>'sent' then o.status:='work'; end if;
      o.refused:=false; o.code_at:=null;label:='Lista alterada. Nova conferência necessária';
    elsif not a.is_admin and p_action='accept' and o.status='sent' then
      o.status:='work';label:='Pedido aceito';
    elsif not a.is_admin and o.status in ('work','missing','ready')
      and p_action in ('check','missing') and item->>'state'<>'missing' then
      if p_action='check' then
        if jsonb_typeof(p_data->'done') is distinct from 'boolean' then raise exception 'MC_ITEM'; end if;
        if (p_data->>'done')::boolean then
          item:=item||'{"state":"done"}'::jsonb; label:='Item '||(idx+1)||' separado';
        else
          item:=item||'{"state":"open"}'::jsonb; label:='Item '||(idx+1)||' desmarcado';
        end if;
      else
        item:=item||'{"state":"missing"}'::jsonb;
        suggestion:=btrim(p_data->>'suggestion');
        if coalesce(suggestion,'')<>'' then
          item:=item||jsonb_build_object('suggestion',mc_private.product_label(suggestion));
        end if;
        label:='Falta informada no item '||(idx+1);
      end if;
      o.items:=jsonb_set(o.items,array[idx::text],item);
    elsif a.is_admin and p_action in ('replace','remove') and o.status='missing'
          and item->>'state'='missing' and p_data->'adjusted'='true'::jsonb then
      if p_action='remove' then
        if jsonb_array_length(o.items)=1 then raise exception 'MC_LAST'; end if;
        o.items:=o.items-idx;label:='Item '||(idx+1)||' removido após ajuste no iFood';
      else
        item:=mc_private.clean_items(jsonb_build_array(p_data->'item'))->0;
        o.items:=jsonb_set(o.items,array[idx::text],item);
        label:='Item '||(idx+1)||' substituído após ajuste no iFood';
      end if;
    else
      raise exception 'MC_STATE';
    end if;
    if p_action in ('check','missing','remove','replace') then
      o.status:=case when o.items @> '[{"state":"missing"}]'::jsonb then 'missing'
        when o.items @> '[{"state":"open"}]'::jsonb then 'work' else 'ready' end;
    end if;
    update public.mc_orders set items=o.items, status=o.status,revision=revision+1,
      code_at=o.code_at,refused=o.refused,closed_at=o.closed_at where id=o.id;
  end if;
  insert into public.mc_events(order_id,actor_id,actor_name,description)
    values(o.id,auth.uid(),v_name,label);
  return o.id;
exception when unique_violation then raise exception 'MC_DUPLICATE';
end;
$$;
create function public.mc_change(p_action text,p_id uuid,p_revision int,p_data jsonb)
returns uuid language sql security invoker set search_path='' as $$
  select mc_private.change_order(p_action,p_id,p_revision,p_data)
$$;
revoke execute on function public.mc_change(text,uuid,int,jsonb),
  mc_private.change_order(text,uuid,int,jsonb) from public,anon,authenticated;
grant execute on function public.mc_change(text,uuid,int,jsonb),
  mc_private.change_order(text,uuid,int,jsonb) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname='supabase_realtime') and not exists (
    select 1 from pg_publication_tables where pubname='supabase_realtime' and tablename='mc_orders'
      and schemaname='public'
  ) then
    alter publication supabase_realtime add table public.mc_orders;
  end if;
end;
$$;
commit;
