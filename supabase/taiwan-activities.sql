-- Taiwan activities (v2). Run once in the Supabase SQL Editor.
-- Requires existing public.is_private_trip_member() and public.muse_token_ok().
begin;

create table if not exists public.trip_activities (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 1 and 150),
  place text not null default '',
  category text not null default '自訂'
    check (category in ('景點','購物','美食','交通','住宿','自訂')),
  event_date date,
  start_time time,
  end_time time,
  summary text not null default '',
  notes text not null default '',
  source_platform text not null default '',
  source_url text not null default '',
  lat double precision check (lat is null or (lat >= -90 and lat <= 90)),
  lng double precision check (lng is null or (lng >= -180 and lng <= 180)),
  status text not null default 'scheduled' check (status in ('scheduled','idea')),
  created_by text not null default 'member_muse',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status = 'idea' or event_date is not null),
  check (end_time is null or start_time is null or end_time > start_time)
);
create index if not exists trip_activities_date_idx
  on public.trip_activities (event_date, start_time);
create index if not exists trip_activities_status_idx
  on public.trip_activities (status);

alter table public.trip_activities enable row level security;
revoke all on public.trip_activities from anon, authenticated;
grant select, insert, update, delete on public.trip_activities to authenticated;
drop policy if exists "Members use taiwan activities" on public.trip_activities;
create policy "Members use taiwan activities" on public.trip_activities
  for all to authenticated
  using ((select public.is_private_trip_member()))
  with check ((select public.is_private_trip_member()));

create or replace function public.stamp_trip_activity_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = clock_timestamp();
  return new;
end;
$$;
drop trigger if exists stamp_trip_activity_update on public.trip_activities;
create trigger stamp_trip_activity_update
  before update on public.trip_activities
  for each row execute function public.stamp_trip_activity_update();

-- Token-protected RPCs for Muse (same pattern as muse_get_trip).
create or replace function public.muse_get_activities()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.muse_token_ok() then raise exception 'unauthorized'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(a) order by a.event_date nulls last, a.start_time nulls last, a.created_at)
    from public.trip_activities a
  ), '[]'::jsonb);
end;
$$;

create or replace function public.muse_upsert_activity(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.muse_token_ok() then raise exception 'unauthorized'; end if;
  insert into public.trip_activities (
    id, title, place, category, event_date, start_time, end_time,
    summary, notes, source_platform, source_url, lat, lng, status, created_by
  ) values (
    coalesce((p->>'id')::uuid, gen_random_uuid()),
    p->>'title',
    coalesce(p->>'place', ''),
    coalesce(nullif(p->>'category', ''), '自訂'),
    nullif(p->>'event_date', '')::date,
    nullif(p->>'start_time', '')::time,
    nullif(p->>'end_time', '')::time,
    coalesce(p->>'summary', ''),
    coalesce(p->>'notes', ''),
    coalesce(p->>'source_platform', ''),
    coalesce(p->>'source_url', ''),
    nullif(p->>'lat', '')::double precision,
    nullif(p->>'lng', '')::double precision,
    coalesce(nullif(p->>'status', ''), 'scheduled'),
    coalesce(nullif(p->>'created_by', ''), 'member_muse')
  )
  on conflict (id) do update set
    title = excluded.title, place = excluded.place, category = excluded.category,
    event_date = excluded.event_date, start_time = excluded.start_time,
    end_time = excluded.end_time, summary = excluded.summary, notes = excluded.notes,
    source_platform = excluded.source_platform, source_url = excluded.source_url,
    lat = excluded.lat, lng = excluded.lng, status = excluded.status
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.muse_get_activities() from public;
revoke all on function public.muse_upsert_activity(jsonb) from public;
grant execute on function public.muse_get_activities() to anon;
grant execute on function public.muse_upsert_activity(jsonb) to anon;

-- Realtime: publish row changes for activities and memories.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'trip_activities'
  ) then
    alter publication supabase_realtime add table public.trip_activities;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'trip_memories'
  ) then
    alter publication supabase_realtime add table public.trip_memories;
  end if;
end;
$$;

commit;
