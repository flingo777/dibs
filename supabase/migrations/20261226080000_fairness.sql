-- All inventory writers use the same transaction lock, including promotions.
create table fest.waitlist (
 uid uuid primary key references auth.users on delete cascade,
 position bigint generated always as identity unique,
 joined timestamptz not null default clock_timestamp()
);
alter table fest.bookings add column offered boolean not null default false;
create index attendee_history on fest.bookings(uid,created desc);
create index active_inventory on fest.bookings(seat,expires) where ticket is null;

create function fest.eligible(person uuid) returns boolean language sql stable set search_path='' as $$
 select exists(select from auth.users u
   where u.id=person and u.email_confirmed_at is not null and u.email is not null)
$$;

create function fest.enforce_limit() returns trigger language plpgsql set search_path='' as $$
begin
 perform pg_advisory_xact_lock(199100);
 if new.parent_id is null then
   if not fest.eligible(new.uid) then raise exception 'Confirm your email address before booking.'; end if;
   if not new.offered and exists(select from fest.waitlist) then
     raise exception 'Released seats go to the waiting list first.';
   end if;
   if not new.offered and (select count(*) from fest.bookings where uid=new.uid and parent_id is null
      and created>clock_timestamp()-interval '1 minute')>=6 then
     raise exception 'Too many changes. Wait a minute before reserving again.';
   end if;
 end if;
 if (select count(*) from fest.bookings where uid=new.uid and (ticket is not null or expires>clock_timestamp()))>=4
 then raise exception 'Maximum four tickets per account, including existing tickets.'; end if;
 return new;
end $$;
create trigger booking_limit before insert on fest.bookings for each row execute function fest.enforce_limit();

-- Delayed confirmations must also respect holds acquired since the original expiry.
alter function public.settle(text,text,boolean) set schema fest;
revoke all on function fest.settle(text,text,boolean) from service_role;
create function public.settle(oid text,pid text,valid boolean) returns text language plpgsql security definer set search_path='' as $$
declare b fest.bookings; result text;
begin
 perform pg_advisory_xact_lock(199100);
 select * into strict b from fest.bookings where order_id=oid;
 if b.ticket is null and b.expires<=clock_timestamp() and
   (select count(*) from fest.bookings where uid=b.uid and
     (coalesce(parent_id,id)=b.id or ticket is not null or expires>clock_timestamp()))>4 then
   insert into fest.exceptions(payment,booking,reason) values(pid,b.id,'Account limit after hold expired') on conflict do nothing;
   return 'refund';
 end if;
 result:=fest.settle(oid,pid,valid);
 if result='confirmed' then
   if (select count(*) from fest.bookings where uid=b.uid and ticket is not null)>=4 then
     delete from fest.waitlist where uid=b.uid;
   end if;
   if (select count(*) from fest.bookings where ticket is not null)=100 then
     delete from fest.waitlist where position>0;
   end if;
 end if;
 return result;
end $$;
revoke all on function public.settle(text,text,boolean) from public,anon,authenticated;
grant execute on function public.settle(text,text,boolean) to service_role;

create function fest.promote() returns void language plpgsql security definer set search_path='' as $$
declare n integer; person uuid;
begin
 if not exists(select from fest.waitlist) or not pg_try_advisory_xact_lock(199100) then return; end if;
 for n in select s from generate_series(1,100) s where not exists(
   select from fest.bookings where seat=s and (ticket is not null or expires>now())) order by s
 loop
   loop
     select uid into person from fest.waitlist order by position limit 1;
     if not found then return; end if;
     delete from fest.waitlist where uid=person;
     exit when fest.eligible(person) and (select count(*) from fest.bookings where uid=person and ticket is not null)<4
       and not exists(select from fest.bookings where uid=person and ticket is null and expires>clock_timestamp());
   end loop;
   insert into fest.bookings(uid,seat,expires,offered) values(person,n,clock_timestamp()+interval '5 minutes',true);
 end loop;
end $$;
revoke all on function fest.promote() from public,anon,authenticated;

create function fest.signal_queue() returns void language sql set search_path='' as $$
 update public.fest_revision set revision=revision+1 where singleton=true
$$;

create function public.waitlist(joining boolean) returns void language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(199100);
 if joining is false then
   delete from fest.waitlist where uid=auth.uid();
   if found then perform fest.signal_queue(); end if;
   return;
 end if;
 if not fest.eligible(auth.uid()) then raise exception 'Confirm your email address first.'; end if;
 if exists(select from fest.waitlist where uid=auth.uid()) then return; end if;
 if (select count(*) from fest.bookings where uid=auth.uid() and parent_id is null
     and created>clock_timestamp()-interval '1 minute')>=6 then raise exception 'Wait a minute before joining again.'; end if;
 if (select count(*) from fest.bookings where uid=auth.uid() and ticket is not null)>=4 then raise exception 'Maximum four tickets per account.'; end if;
 if exists(select from fest.bookings where uid=auth.uid() and ticket is null and expires>clock_timestamp()) then raise exception 'You already have a hold.'; end if;
 if (select count(*) from fest.bookings where ticket is not null)=100 then raise exception 'Sold out.'; end if;
 if not exists(select from fest.waitlist) and (select count(*) from fest.bookings where ticket is not null or expires>clock_timestamp())<100 then
    raise exception 'Seats are available. Choose one on the map.';
 end if;
 if not exists(select from fest.waitlist) then perform fest.signal_queue(); end if;
 insert into fest.waitlist(uid) values(auth.uid());
 perform fest.promote();
end $$;
revoke all on function public.waitlist(boolean) from public,anon;
grant execute on function public.waitlist(boolean) to authenticated;
alter function public.fest_status() rename to inventory_status;
alter function public.inventory_status() set schema fest;
revoke all on function fest.inventory_status() from public,anon,authenticated;
create function public.fest_status() returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if exists(select from fest.waitlist) and (select count(*) from fest.bookings where ticket is not null or expires>now())<100 then
    perform fest.promote();
 end if;
 return fest.inventory_status() || public.fest_overview() || jsonb_build_object(
 'queue_size',case when exists(select from fest.staff where uid=auth.uid()) then (select count(*) from fest.waitlist) end,
 'queued',exists(select from fest.waitlist),
 'position',(select count(*) from fest.waitlist where position<=(select position from fest.waitlist where uid=auth.uid()) having count(*)>0));
end $$;
grant execute on function public.fest_status() to anon,authenticated;
