create schema fest;
create table fest.staff (uid uuid primary key references auth.users);
create table fest.bookings (
 id uuid primary key default gen_random_uuid(),
 uid uuid not null references auth.users,
 created timestamptz default clock_timestamp(),
 expires timestamptz not null,
 order_id text unique,
 payment text unique,
 ticket uuid unique,
 checked timestamptz,
 checked_by uuid,
 check ((payment is null) = (ticket is null))
);
create unique index one_ticket on fest.bookings(uid) where ticket is not null;
create index holds on fest.bookings(expires);
create table fest.exceptions (
 payment text primary key, booking uuid references fest.bookings,
 reason text not null, refund text
);

create function public.fest_status() returns jsonb language sql security definer set search_path='' as $$
 select jsonb_build_object(
 'now',now(),'remaining',100-count(*) filter(where ticket is not null or expires>now()),
 'staff',exists(select from fest.staff where uid=auth.uid()),
 'mine',(select to_jsonb(b) from fest.bookings b where uid=auth.uid()
 order by ticket nulls last,created desc limit 1))
 from fest.bookings
$$;

create function public.reserve() returns uuid language plpgsql security definer set search_path='' as $$
declare existing uuid; t timestamptz;
begin
 if auth.uid() is null then raise exception 'Sign in first'; end if;
 perform pg_advisory_xact_lock(199100);
 t:=clock_timestamp();
 select id into existing from fest.bookings where uid=auth.uid() and (ticket is not null or expires>t);
 if found then return existing; end if;
 if (select count(*) from fest.bookings where ticket is not null or expires>t)>=100 then raise exception 'All seats are held or sold'; end if;
 insert into fest.bookings(uid,expires) values(auth.uid(),t+interval '5 minutes') returning id into existing;
 return existing;
end $$;

-- Only the verified payment service can call this function.
create function public.settle(oid text,pid text,valid boolean) returns text language plpgsql security definer set search_path='' as $$
declare b fest.bookings; reason text;
begin
 perform pg_advisory_xact_lock(199100);
 select * into strict b from fest.bookings where order_id=oid;
 if b.payment=pid then return 'confirmed'; end if;
 if exists(select from fest.exceptions where payment=pid) then return 'refund'; end if;
 if not valid then reason:='Amount or currency mismatch';
 elsif b.ticket is not null then reason:='Duplicate charge';
 elsif b.expires<=clock_timestamp() and (
 exists(select from fest.bookings where uid=b.uid and (ticket is not null or expires>clock_timestamp()))
 or (select count(*) from fest.bookings where ticket is not null or expires>clock_timestamp())>=100)
 then reason:='Hold expired and seat released';
 else
 update fest.bookings set payment=pid,ticket=gen_random_uuid() where id=b.id;
 return 'confirmed';
 end if;
 insert into fest.exceptions values(pid,b.id,reason,null);
 return 'refund';
end $$;

create function public.gate(token uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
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
 return (select coalesce(jsonb_agg(jsonb_build_object('email',email,'created',b.created,'payment',b.payment,'order',order_id,
 'state',case when checked is not null then 'Checked in' when ticket is not null then 'Paid' when expires>now() then 'Held' else 'Expired' end,
 'issues',(select jsonb_agg(to_jsonb(e)) from fest.exceptions e where booking=b.id)) order by b.created desc),'[]'::jsonb)
 from fest.bookings b join auth.users u on b.uid=u.id);
end $$;

create function public.payment_record(bid uuid,oid text default null) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if oid is not null then
 update fest.bookings set order_id=oid where id=bid and order_id is null and expires>clock_timestamp();
 end if;
 return (select to_jsonb(b) from fest.bookings b where id=bid);
end $$;
create function public.log_refund(pid text,ref text) returns void language sql security definer set search_path='' as $$
 update fest.exceptions set refund=ref where payment=pid
$$;
revoke all on function public.reserve(),public.gate(uuid),public.settle(text,text,boolean),public.payment_record(uuid,text),public.log_refund(text,text) from public, anon, authenticated;
grant execute on function public.reserve(),public.gate(uuid) to authenticated;
grant execute on function public.fest_status() to anon,authenticated;
grant execute on function public.settle(text,text,boolean),public.payment_record(uuid,text),public.log_refund(text,text) to service_role;
