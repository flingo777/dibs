-- PostgREST enforces safe updates inside booking triggers as well.
create or replace function fest.signal_change() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.fest_revision set revision = revision + 1 where singleton = true;
  return null;
end $$;
