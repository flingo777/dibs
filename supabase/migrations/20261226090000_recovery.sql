create or replace function public.gate(token uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare result text;
begin
 if not exists(select from fest.staff where uid=auth.uid()) then raise exception 'Organizer access required'; end if;
 if token is not null then
 update fest.bookings set checked=clock_timestamp(),checked_by=auth.uid() where ticket=token and checked is null;
 if found then result:='Admit';
 elsif exists(select from fest.bookings where ticket=token) then result:='Already checked in';
 else result:='Invalid ticket'; end if;
 return jsonb_build_object('result',result,'seat',(select seat from fest.bookings where ticket=token),'checked',(select checked from fest.bookings where ticket=token),'email',(select email from auth.users u join fest.bookings b on b.uid=u.id where b.ticket=token));
 end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('hold_id',coalesce(b.parent_id,b.id),'email',email,'seat',b.seat,'created',b.created,'checked',b.checked,'checked_by',b.checked_by,'offered',b.offered,'payment',b.payment,'order',coalesce(order_id,(select root.order_id from fest.bookings root where root.id=b.parent_id)),
 'state',case when checked is not null then 'Checked in' when ticket is not null then 'Paid' when expires>now() then 'Held' else 'Expired' end,
 'issues',(select jsonb_agg(to_jsonb(e)) from fest.exceptions e where booking=b.id)) order by b.created desc),'[]'::jsonb)
 from fest.bookings b join auth.users u on b.uid=u.id);
end $$;

-- Lease work without writing inventory or broadcasting a revision on every poll.
create table fest.recovery (
 bid uuid primary key references fest.bookings on delete cascade,
 due timestamptz not null
);
create index recovery_orders on fest.bookings(created) where order_id is not null;
create index issues_by_booking on fest.exceptions(booking);
create function public.recovery_batch() returns setof text language sql security definer set search_path='' as $$
 with batch as (
   select b.id,b.order_id,b.expires from fest.bookings b left join fest.recovery r on r.bid=b.id
   where b.order_id is not null and (r.due is null or r.due<=now()) and (
     (b.ticket is null and b.expires>now()-interval '24 hours' and not exists(select from fest.exceptions where booking=b.id))
     or exists(select from fest.exceptions where booking=b.id and refund_status is distinct from 'SUCCESS'))
   order by coalesce(r.due,b.created) limit 20 for update of b skip locked
 ), leased as (
   insert into fest.recovery(bid,due)
   select id,now()+case when expires>now()-interval '20 minutes' then interval '1 minute'
     else interval '15 minutes' end from batch
   on conflict(bid) do update set due=excluded.due where fest.recovery.due<=now()
   returning bid
 )
 select order_id from batch join leased on id=bid
$$;
create function public.is_organizer(person uuid) returns boolean language sql security definer set search_path='' as $$
 select exists(select from fest.staff where uid=person)
$$;
revoke all on function public.recovery_batch(),public.is_organizer(uuid) from public,anon,authenticated;
grant execute on function public.recovery_batch(),public.is_organizer(uuid) to service_role;

-- The local test DB has no Supabase extensions. Hosted installs use Vault for both settings.
do $migration$
begin
 if exists(select from pg_available_extensions where name='pg_cron') then
   create extension if not exists pg_cron;
   perform cron.schedule('encore-queue','* * * * *','select fest.promote()');
   if exists(select from pg_available_extensions where name='pg_net') and to_regclass('vault.decrypted_secrets') is not null then
     create extension if not exists pg_net;
     perform cron.schedule('encore-payments','* * * * *',$job$
       select net.http_post(url:=endpoint.decrypted_secret,
          headers:=jsonb_build_object('Content-Type','application/json','x-recovery-key',key.decrypted_secret),
          body:='{}'::jsonb,timeout_milliseconds:=50000)
       from vault.decrypted_secrets endpoint cross join vault.decrypted_secrets key
       where endpoint.name='encore_payment_url' and key.name='encore_recovery_key'
     $job$);
   end if;
 end if;
end $migration$;

-- Multiple charges for the same order need distinct, repeatable refund keys.
alter table fest.exceptions add column refund_key uuid not null default gen_random_uuid();
create function public.refund_key_for(pid text) returns uuid language sql security definer set search_path='' as $$
 select refund_key from fest.exceptions where payment=pid
$$;
revoke all on function public.refund_key_for(text) from public,anon,authenticated;
grant execute on function public.refund_key_for(text) to service_role;
