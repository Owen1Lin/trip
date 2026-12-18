-- Visited places: allow trip_activities.status = 'visited' for saved places
-- that Come and Winnie have already been to. Safe to run more than once.
begin;

alter table public.trip_activities
  drop constraint if exists trip_activities_status_check;
alter table public.trip_activities
  add constraint trip_activities_status_check
  check (status in ('scheduled', 'idea', 'visited'));

alter table public.trip_activities
  drop constraint if exists trip_activities_check;
alter table public.trip_activities
  add constraint trip_activities_check
  check (status in ('idea', 'visited') or event_date is not null);

commit;
