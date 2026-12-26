-- Existing rows are single-seat orders. New groups share one parent order
-- and payment reference, but each seat keeps its own random QR and scan state.
select pg_advisory_xact_lock(199100);
drop index fest.one_ticket;
alter table fest.bookings add column parent_id uuid references fest.bookings(id);
create index group_members on fest.bookings(parent_id);
alter table fest.bookings drop constraint bookings_payment_key;
create unique index unique_payment_order on fest.bookings(payment) where parent_id is null;

create function fest.seats_for(root uuid) returns integer[]
language sql stable set search_path='' as $$
 select array_agg(seat order by seat) from fest.bookings where id=root or parent_id=root
$$;

create or replace function public.fest_status() returns jsonb language sql security definer set search_path='' as $$
 select jsonb_build_object(
 'now',now(),'remaining',100-count(*),
 'taken',coalesce(jsonb_agg(seat),'[]'::jsonb),
 'staff',exists(select from fest.staff where uid=auth.uid()),
 'tickets',coalesce((select jsonb_agg(jsonb_build_object('seat',seat,'ticket',ticket,'checked',checked) order by created desc,seat)
    from fest.bookings where uid=auth.uid() and ticket is not null),'[]'::jsonb),
 'mine',(select to_jsonb(b)||jsonb_build_object('seats',fest.seats_for(b.id))
    from fest.bookings b where uid=auth.uid() and parent_id is null
    order by created desc limit 1))
 from fest.bookings where ticket is not null or expires>now()
$$;

create function public.reserve_many(requested integer[]) returns uuid
language plpgsql security definer set search_path='' as $$
declare prior uuid; t timestamptz; picks integer[]; root uuid;
begin
 if auth.uid() is null then raise exception 'Sign in first'; end if;
 if requested is null or cardinality(requested) not between 1 and 100 then raise exception 'Select available seats'; end if;
 select array_agg(distinct n order by n) into picks from unnest(requested) n where n between 1 and 100;
 if cardinality(picks) is distinct from cardinality(requested) then raise exception 'Invalid or duplicate seats'; end if;
 perform pg_advisory_xact_lock(199100);
 t:=clock_timestamp();
 select id into prior from fest.bookings where uid=auth.uid() and parent_id is null and ticket is null and expires>t;
 if found then
  if fest.seats_for(prior)<>picks then raise exception 'You already have a hold. Open My tickets to review it.'; end if;
  return prior;
 end if;
 if exists(select from fest.bookings where seat=any(picks) and (ticket is not null or expires>t)) then
  raise exception 'One or more seats were just reserved. Review your selection.';
 end if;
 insert into fest.bookings(uid,seat,expires) values(auth.uid(),picks[1],t+interval '5 minutes') returning id into root;
 insert into fest.bookings(uid,seat,expires,parent_id)
 select auth.uid(),n,t+interval '5 minutes',root from unnest(picks) n where n<>picks[1];
 return root;
end $$;

-- Keep single-seat clients on the same lock and inventory.
create or replace function public.reserve(requested integer default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare prior uuid;
begin
 if requested is null then
  perform pg_advisory_xact_lock(199100);
  select id into prior from fest.bookings where uid=auth.uid() and parent_id is null and ticket is null and expires>clock_timestamp();
  if found then return prior; end if;
  select n into requested from generate_series(1,100) n
   where not exists(select from fest.bookings where seat=n and (ticket is not null or expires>clock_timestamp()))
   order by n limit 1;
  if requested is null then raise exception 'All seats are held or sold'; end if;
 end if;
 return public.reserve_many(array[requested]);
end $$;

create function public.release_hold(bid uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(199100);
 if not exists(select from fest.bookings where id=bid and uid=auth.uid() and parent_id is null
  and order_id is null and ticket is null and expires>clock_timestamp()) then
  raise exception 'Hold already expired or checkout started. Check My tickets.';
 end if;
 update fest.bookings set expires=now() where id=bid or parent_id=bid;
end $$;
revoke all on function public.reserve_many(integer[]), public.release_hold(uuid) from public, anon;
grant execute on function public.reserve_many(integer[]), public.release_hold(uuid) to authenticated;

create or replace function public.payment_record(bid uuid,oid text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if oid is not null then
  perform pg_advisory_xact_lock(199100);
  update fest.bookings set order_id=oid where id=bid and parent_id is null and order_id is null and expires>clock_timestamp();
 end if;
 return (select to_jsonb(b)||jsonb_build_object('seats',fest.seats_for(b.id))
   from fest.bookings b where id=bid and parent_id is null);
end $$;

create or replace function public.settle(oid text,pid text,valid boolean) returns text
language plpgsql security definer set search_path='' as $$
declare b fest.bookings; reason text;
begin
 perform pg_advisory_xact_lock(199100);
 select * into strict b from fest.bookings where order_id=oid and parent_id is null;
 if b.payment=pid then return 'confirmed'; end if;
 if exists(select from fest.exceptions where payment=pid) then return 'refund'; end if;
 if valid is not true then reason:='Wrong amount, currency or late payment';
 elsif b.ticket is not null then reason:='Duplicate charge';
 elsif b.seat is null or exists(
   select from fest.bookings other where other.seat=any(fest.seats_for(b.id))
   and coalesce(other.parent_id,other.id)<>b.id and (other.ticket is not null or other.expires>clock_timestamp())
 ) then reason:='One or more seats released and rebooked';
 else
  update fest.bookings set payment=pid,ticket=gen_random_uuid() where id=b.id or parent_id=b.id;
  return 'confirmed';
 end if;
 insert into fest.exceptions values(pid,b.id,reason,null);
 return 'refund';
end $$;

create or replace function public.gate(token uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare result text;
begin
 if not exists(select from fest.staff where uid=auth.uid()) then raise exception 'Organizer access required'; end if;
 if token is not null then
 update fest.bookings set checked=clock_timestamp(),checked_by=auth.uid() where ticket=token and checked is null;
 if found then result:='Admit';
 elsif exists(select from fest.bookings where ticket=token) then result:='Already checked in';
 else result:='Invalid ticket'; end if;
 return jsonb_build_object('result',result,'email',(select email from auth.users u join fest.bookings b on b.uid=u.id where b.ticket=token));
 end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('email',email,'seat',b.seat,'created',b.created,'payment',b.payment,'order',coalesce(order_id,(select root.order_id from fest.bookings root where root.id=b.parent_id)),
 'state',case when checked is not null then 'Checked in' when ticket is not null then 'Paid' when expires>now() then 'Held' else 'Expired' end,
 'issues',(select jsonb_agg(to_jsonb(e)) from fest.exceptions e where booking=b.id)) order by b.created desc),'[]'::jsonb)
 from fest.bookings b join auth.users u on b.uid=u.id);
end $$;
