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
 return (select coalesce(jsonb_agg(jsonb_build_object('hold_id',coalesce(b.parent_id,b.id),'email',email,'seat',b.seat,'created',b.created,'payment',b.payment,'order',coalesce(order_id,(select root.order_id from fest.bookings root where root.id=b.parent_id)),
 'state',case when checked is not null then 'Checked in' when ticket is not null then 'Paid' when expires>now() then 'Held' else 'Expired' end,
 'issues',(select jsonb_agg(to_jsonb(e)) from fest.exceptions e where booking=b.id)) order by b.created desc),'[]'::jsonb)
 from fest.bookings b join auth.users u on b.uid=u.id);
end $$;

-- A replacement gets a fresh ID so stale edits and checkout requests cannot
-- modify the new group. Preserve the attendee and original deadline.
create function public.organizer_hold(bid uuid, requested integer[]) returns uuid
language plpgsql security definer set search_path='' as $$
declare original fest.bookings; picks integer[]; replacement uuid;
begin
 if not exists(select from fest.staff where uid=auth.uid()) then
   raise exception 'Organizer access required';
 end if;
 perform pg_advisory_xact_lock(199100);
 select * into original from fest.bookings where id=bid and parent_id is null
   and order_id is null and ticket is null and expires>clock_timestamp();
 if not found then raise exception 'Hold changed, expired or entered checkout. Refresh bookings.'; end if;
 if requested is null or cardinality(requested)>100 then raise exception 'Invalid seats'; end if;
 select array_agg(distinct n order by n) into picks from unnest(requested) n where n between 1 and 100;
 if coalesce(cardinality(picks),0)<>cardinality(requested) then raise exception 'Invalid or duplicate seats'; end if;
 update fest.bookings set expires=clock_timestamp() where id=bid or parent_id=bid;
 if cardinality(requested)=0 then return null; end if;
 if exists(select from fest.bookings where seat=any(picks) and (ticket is not null or expires>clock_timestamp())) then
   raise exception 'A seat was just taken. Review your selection.';
 end if;
 if original.expires<=clock_timestamp() then raise exception 'Hold expired'; end if;
 insert into fest.bookings(uid,seat,expires) values(original.uid,picks[1],original.expires) returning id into replacement;
 insert into fest.bookings(uid,seat,expires,parent_id)
 select original.uid,n,original.expires,replacement from unnest(picks) n where n<>picks[1];
 return replacement;
end $$;
revoke all on function public.organizer_hold(uuid,integer[]) from public,anon;
grant execute on function public.organizer_hold(uuid,integer[]) to authenticated;
