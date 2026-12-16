-- 貼給歐嗚收件匣 (inbox). Run once in the Supabase SQL Editor.
-- Requires existing public.is_private_trip_member() and public.muse_token_ok().
begin;

create table if not exists public.trip_inbox (
  id uuid primary key default gen_random_uuid(),
  content text not null default '' check (length(content) <= 5000),
  image_data text check (image_data is null or length(image_data) <= 2000000),
  submitted_by text not null default '',
  status text not null default 'pending' check (status in ('pending','done','failed')),
  result_note text not null default '',
  created_at timestamptz not null default now(),
  processed_at timestamptz,
  check (length(btrim(content)) > 0 or image_data is not null)
);
create index if not exists trip_inbox_status_idx
  on public.trip_inbox (status, created_at);

alter table public.trip_inbox enable row level security;
revoke all on public.trip_inbox from anon, authenticated;
grant select, insert, update, delete on public.trip_inbox to authenticated;
drop policy if exists "Members use inbox" on public.trip_inbox;
create policy "Members use inbox" on public.trip_inbox
  for all to authenticated
  using ((select public.is_private_trip_member()))
  with check ((select public.is_private_trip_member()));

-- Token-protected RPCs for 歐嗚 (same pattern as muse_get_activities).
create or replace function public.muse_get_inbox()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.muse_token_ok() then raise exception 'unauthorized'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(i) order by i.created_at)
    from public.trip_inbox i
    where i.status = 'pending'
  ), '[]'::jsonb);
end;
$$;

create or replace function public.muse_update_inbox(p jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_found boolean;
begin
  if not public.muse_token_ok() then raise exception 'unauthorized'; end if;
  update public.trip_inbox set
    status = coalesce(nullif(p->>'status', ''), status),
    result_note = coalesce(p->>'result_note', result_note),
    processed_at = clock_timestamp()
  where id = (p->>'id')::uuid
  returning true into v_found;
  return coalesce(v_found, false);
end;
$$;

revoke all on function public.muse_get_inbox() from public;
revoke all on function public.muse_update_inbox(jsonb) from public;
grant execute on function public.muse_get_inbox() to anon;
grant execute on function public.muse_update_inbox(jsonb) to anon;

-- Realtime: publish inbox changes so status updates appear instantly.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'trip_inbox'
  ) then
    alter publication supabase_realtime add table public.trip_inbox;
  end if;
end;
$$;

commit;
