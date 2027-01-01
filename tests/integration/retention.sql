-- Executar apenas no Supabase CLI descartável. A transação não persiste dados.
begin;
do $$
declare
  u uuid:=gen_random_uuid();
  x uuid:=gen_random_uuid();
  y uuid:=gen_random_uuid();
  z uuid:=gen_random_uuid();
  job text;
begin
  select command into strict job from cron.job where jobname='mc_expire_pickup' and active;
  if job <> 'delete from mc_private.pickup where expires_at<=now()' then
    raise exception 'Revise a tarefa de retenção antes de executar o teste';
  end if;
  insert into public.mc_units(id,name,area) values (u,'Unidade de teste',u::text);
  insert into public.mc_orders(id,unit_id,number,items,status)
  select id,u,num,'[{"name":"Produto","state":"done","qty":1}]','code'
  from (values (x,'1'),(y,'2'),(z,'3')) as q(id,num);
  insert into mc_private.pickup(order_id,value) values (x,'01'),(y,'02'),(z,'03');
  update public.mc_orders set status='work' where id=z;
  if exists(select from mc_private.pickup where order_id=z) then
    raise exception 'A edição não invalidou a coleta';
  end if;
  update public.mc_orders set status='delivered',closed_at=now()-interval '24 hours' where id=x;
  update public.mc_orders set status='cancelled',closed_at=now()-interval '23 hours 59 minutes' where id=y;
  if not exists(select from mc_private.pickup where order_id=x and expires_at=now())
     or not exists(select from mc_private.pickup where order_id=y and expires_at=now()+interval '1 minute')
     then raise exception 'Prazo de retenção inválido'; end if;
  execute job;
  if exists(select from mc_private.pickup where order_id=x)
     or not exists(select from mc_private.pickup where order_id=y)
     then raise exception 'Falha na exclusão programada'; end if;
end
$$;
rollback;
