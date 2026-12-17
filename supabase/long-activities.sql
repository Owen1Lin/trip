-- 長期間活動（taiwan-v2-8 全功能版）。在 Supabase SQL Editor 執行一次，可重複執行。
-- event_date = 開始日，end_date = 結束日；單日活動 end_date 留空即可。
-- 需要既有的 public.muse_token_ok()。
begin;

alter table public.trip_activities
  add column if not exists end_date date;

alter table public.trip_activities
  drop constraint if exists trip_activities_end_date_check;
alter table public.trip_activities
  add constraint trip_activities_end_date_check
  check (end_date is null or (event_date is not null and end_date >= event_date));

-- 更新歐嗚的寫入 RPC，讓它能寫 end_date（讀取 RPC 用 to_jsonb，自動包含新欄位）。
create or replace function public.muse_upsert_activity(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.muse_token_ok() then raise exception 'unauthorized'; end if;
  insert into public.trip_activities (
    id, title, place, category, event_date, end_date, start_time, end_time,
    summary, notes, source_platform, source_url, lat, lng, status, created_by
  ) values (
    coalesce((p->>'id')::uuid, gen_random_uuid()),
    p->>'title',
    coalesce(p->>'place', ''),
    coalesce(nullif(p->>'category', ''), '自訂'),
    nullif(p->>'event_date', '')::date,
    nullif(p->>'end_date', '')::date,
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
    event_date = excluded.event_date, end_date = excluded.end_date,
    start_time = excluded.start_time, end_time = excluded.end_time,
    summary = excluded.summary, notes = excluded.notes,
    source_platform = excluded.source_platform, source_url = excluded.source_url,
    lat = excluded.lat, lng = excluded.lng, status = excluded.status
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.muse_upsert_activity(jsonb) from public;
grant execute on function public.muse_upsert_activity(jsonb) to anon;

commit;
