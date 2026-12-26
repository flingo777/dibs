-- Assign existing valid bookings a unique seat before opening the seat picker.
select pg_advisory_xact_lock(199100);
alter table fest.bookings add column seat integer check (seat between 1 and 100);
with numbered as (
  select id, row_number() over (order by created,id) as n from fest.bookings
  where ticket is not null or expires>clock_timestamp()
),
preferred as (
 select seat, row_number() over (
   order by abs((seat-1)/10-4)+abs((seat-1)%10-5),seat
 ) as n from generate_series(1,100) seat
)
update fest.bookings b set seat=p.seat from numbered a join preferred p using(n) where b.id=a.id;
create unique index assigned_ticket on fest.bookings(seat) where ticket is not null;
alter table fest.bookings add constraint ticket_has_seat check(ticket is null or seat is not null);

create or replace function public.fest_status() returns jsonb language sql security definer set search_path='' as $$
 select jsonb_build_object(
 'now',now(),'remaining',100-count(*),
 'taken',coalesce(jsonb_agg(seat),'[]'::jsonb),
 'staff',exists(select from fest.staff where uid=auth.uid()),
 'mine',(select to_jsonb(b) from fest.bookings b where uid=auth.uid()
 order by ticket nulls last,created desc limit 1))
 from fest.bookings where ticket is not null or expires>now()
$$;

drop function public.reserve();
create function public.reserve(requested integer default null) returns uuid language plpgsql security definer set search_path='' as $$
declare prior fest.bookings; t timestamptz; choice integer; result uuid;
begin
 if auth.uid() is null then raise exception 'Sign in first'; end if;
 if requested not between 1 and 100 then raise exception 'Invalid seat'; end if;
 perform pg_advisory_xact_lock(199100);
 t:=clock_timestamp();
 select * into prior from fest.bookings where uid=auth.uid() and (ticket is not null or expires>t);
 if found then
  if requested is not null and requested<>prior.seat then raise exception 'You already have a seat. Open My ticket.'; end if;
  return prior.id;
 end if;
 select n into choice from generate_series(1,100) n
 where (requested is null or n=requested)
 and not exists(select from fest.bookings where seat=n and (ticket is not null or expires>t))
 order by n limit 1;
 if choice is null then
  if requested is null then raise exception 'All seats are held or sold'; end if;
  raise exception 'This seat was just reserved. Please choose another.';
 end if;
 insert into fest.bookings(uid,expires,seat) values(auth.uid(),t+interval '5 minutes',choice) returning id into result;
 return result;
end $$;
revoke all on function public.reserve(integer) from public,anon;
grant execute on function public.reserve(integer) to authenticated;
create or replace function public.settle(oid text,pid text,valid boolean) returns text language plpgsql security definer set search_path='' as $$
declare b fest.bookings; reason text;
begin
 perform pg_advisory_xact_lock(199100);
 select * into strict b from fest.bookings where order_id=oid;
 if b.payment=pid then return 'confirmed'; end if;
 if exists(select from fest.exceptions where payment=pid) then return 'refund'; end if;
 if not valid then reason:='Wrong amount, currency or late payment';
 elsif b.ticket is not null then reason:='Duplicate charge';
 elsif b.seat is null or (
 exists(select from fest.bookings where id<>b.id and (uid=b.uid or seat=b.seat) and (ticket is not null or expires>clock_timestamp()))
 )
 then reason:='Hold expired and seat released';
 else
 update fest.bookings set payment=pid,ticket=gen_random_uuid() where id=b.id;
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
 return (select coalesce(jsonb_agg(jsonb_build_object('email',email,'seat',b.seat,'created',b.created,'payment',b.payment,'order',order_id,
 'state',case when checked is not null then 'Checked in' when ticket is not null then 'Paid' when expires>now() then 'Held' else 'Expired' end,
 'issues',(select jsonb_agg(to_jsonb(e)) from fest.exceptions e where booking=b.id)) order by b.created desc),'[]'::jsonb)
 from fest.bookings b join auth.users u on b.uid=u.id);
end $$;

