-- Realtime carries one revision, never booking, payment or attendee data.
create table public.fest_revision (
  singleton boolean primary key default true check (singleton),
  revision bigint not null default 0
);
insert into public.fest_revision default values;
alter table public.fest_revision enable row level security;
revoke all on public.fest_revision from public, anon, authenticated;
grant select on public.fest_revision to anon, authenticated;
create policy watch_inventory on public.fest_revision for select to anon, authenticated using (true);
do $$
begin
  if exists(select from pg_publication where pubname='supabase_realtime') then
    alter publication supabase_realtime add table public.fest_revision;
  end if;
end $$;

create function fest.signal_change() returns trigger language plpgsql security definer set search_path='' as $$
begin
  update public.fest_revision set revision=revision+1;
  return null;
end $$;
create trigger inventory_changed after insert or update or delete on fest.bookings
for each statement execute function fest.signal_change();
create trigger refunds_changed after insert or update or delete on fest.exceptions
for each statement execute function fest.signal_change();

alter table fest.exceptions add column refund_status text;
create function public.track_refund(pid text, ref text, status text)
returns void language sql security definer set search_path='' as $$
  update fest.exceptions set refund=ref, refund_status=status
  where payment=pid and refund_status is distinct from 'SUCCESS'
    and (refund,refund_status) is distinct from (ref,status)
$$;
revoke all on function public.track_refund(text,text,text) from public,anon,authenticated;
grant execute on function public.track_refund(text,text,text) to service_role;

-- Preserve the existing per-user view and provide a clock deadline for silent expiries.
alter function public.fest_status() set schema fest;
revoke all on function fest.fest_status() from public,anon,authenticated;
create function public.fest_status() returns jsonb language sql security definer set search_path='' as $$
 select fest.fest_status() || jsonb_build_object(
  'next_expiry',(select min(expires) from fest.bookings where ticket is null and expires>now()),
  'orders',coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',b.id,'seats',fest.seats_for(b.id),'created',b.created,'order_id',b.order_id,
      'issues',(select jsonb_agg(to_jsonb(e)) from fest.exceptions e where e.booking=b.id)
    ) order by b.created desc)
    from fest.bookings b where b.uid=auth.uid() and b.parent_id is null and b.order_id is not null
      and (b.ticket is null or exists(select from fest.exceptions e where e.booking=b.id))
  ),'[]'::jsonb))
$$;
grant execute on function public.fest_status() to anon,authenticated;
