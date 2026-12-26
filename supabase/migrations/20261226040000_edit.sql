-- Replace the whole group in one transaction. A conflict rolls back the release.
create function public.change_hold(bid uuid, requested integer[]) returns uuid
language plpgsql security definer set search_path='' as $$
declare deadline timestamptz; replacement uuid;
begin
  perform pg_advisory_xact_lock(199100);
  select expires into deadline from fest.bookings where id=bid and uid=auth.uid();
  perform public.release_hold(bid);
  replacement := public.reserve_many(requested);
  if deadline <= clock_timestamp() then raise exception 'Your hold expired'; end if;
  update fest.bookings set expires=deadline where id=replacement or parent_id=replacement;
  return replacement;
end $$;
revoke all on function public.change_hold(uuid,integer[]) from public,anon;
grant execute on function public.change_hold(uuid,integer[]) to authenticated;
