-- Only inventory and event-level attendance are public. No individual entry records.
create function public.fest_overview() returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
   'sold',coalesce(jsonb_agg(seat order by seat) filter(where ticket is not null),'[]'::jsonb),
   'held',coalesce(jsonb_agg(seat order by seat) filter(where ticket is null and expires>now()),'[]'::jsonb),
   'checked',count(*) filter(where checked is not null)
 ) from fest.bookings
$$;
revoke all on function public.fest_overview() from public;
grant execute on function public.fest_overview() to anon,authenticated;
