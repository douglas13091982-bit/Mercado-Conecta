begin;
-- O código não participa da publicação Realtime nem da tabela de eventos.
create table mc_private.pickup (
  order_id uuid primary key references public.mc_orders(id) on delete cascade,
  value text not null check (value ~ '^[0-9]{1,32}$'),
  expires_at timestamptz
);
alter table mc_private.pickup enable row level security;
revoke all on mc_private.pickup from public,anon,authenticated,service_role;
create index mc_expired on mc_private.pickup(expires_at) where expires_at is not null;

create function mc_private.expire_pickup() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.closed_at is not null then
    update mc_private.pickup set expires_at=new.closed_at+interval '24 hours' where order_id=new.id;
  elsif old.status='code' and new.status in ('work','ready') then
    delete from mc_private.pickup where order_id=new.id;
  end if;
  return new;
end;
$$;
revoke execute on function mc_private.expire_pickup() from public,anon,authenticated;
create trigger mc_withdraw after update of status on public.mc_orders
  for each row execute function mc_private.expire_pickup();

create function mc_private.change_pickup(p_id uuid,p_revision int,p_action text,p_value text)
returns text language plpgsql security definer set search_path='' as $$
declare
  a record; o public.mc_orders%rowtype; v_name text; label text; result text;
begin
  select * into a from mc_private.current_access();
  if not found or auth.uid() is null then raise exception 'MC_DENIED'; end if;
  select * into o from public.mc_orders where id=p_id and (a.is_admin or unit_id=a.unit_id) for update;
  if not found then raise exception 'MC_DENIED'; end if;
  if p_revision is distinct from o.revision then raise exception 'MC_STALE'; end if;
  if o.closed_at is not null then raise exception 'MC_STATE'; end if;
  select name into v_name from public.mc_members where id=a.member_id;
  if p_action='read' and o.status='code' then
    select value into result from mc_private.pickup where order_id=o.id and expires_at is null;
    if not found then raise exception 'MC_STATE'; end if;
    label:='Código consultado';
  elsif p_action='send' and not a.is_admin and o.status='ready' then
    if coalesce(p_value,'') !~ '^[0-9]{1,32}$' then raise exception 'MC_CODE'; end if;
    if exists(select from jsonb_array_elements(o.items) as i where i->>'state' is distinct from 'done')
      then raise exception 'MC_STATE'; end if;
    insert into mc_private.pickup(order_id,value) values(o.id,p_value);
    o.status:='code';o.code_at:=now();o.refused:=false;label:='Código de coleta enviado';
  elsif p_action='refuse' and a.is_admin and o.status='code' then
    o.status:='ready';o.refused:=true;o.code_at:=null;label:='Código não aceito. Nova conferência solicitada';
  elsif p_action='confirm' and a.is_admin and o.status='code' then
    o.status:='authorized';label:='Retirada confirmada no iFood';
  elsif p_action='deliver' and a.is_admin and o.status='authorized' then
    o.status:='delivered';o.closed_at:=now();label:='Entrega registrada pelo administrador';
  else
    raise exception 'MC_STATE';
  end if;
  if p_action<>'read' then
    update public.mc_orders set status=o.status,revision=revision+1,
      code_at=o.code_at,refused=o.refused,closed_at=o.closed_at where id=o.id;
  end if;
  insert into public.mc_events(order_id,actor_id,actor_name,description)
    values(o.id,auth.uid(),v_name,label);
  return result;
end;
$$;
create function public.mc_pickup(p_id uuid,p_revision int,p_action text,p_value text default null)
returns text language sql security invoker set search_path='' as $$
  select mc_private.change_pickup(p_id,p_revision,p_action,p_value)
$$;
revoke execute on function public.mc_pickup(uuid,int,text,text),
  mc_private.change_pickup(uuid,int,text,text) from public,anon,authenticated;
grant execute on function public.mc_pickup(uuid,int,text,text),
  mc_private.change_pickup(uuid,int,text,text) to authenticated;

create extension if not exists pg_cron;
select cron.schedule('mc_expire_pickup','* * * * *',
  $job$delete from mc_private.pickup where expires_at<=now()$job$);
commit;
