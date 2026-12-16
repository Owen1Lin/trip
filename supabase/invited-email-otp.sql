-- Apply after private-space.sql. Existing members, trip data and Google login remain intact.
-- Add invitations with a privileged SQL Editor session, for example:
-- insert into public.private_trip_members (email, display_name, actor)
-- values ('friend@example.com', '朋友', 'member_friend');
-- Removing a row revokes access on the next membership check and every RLS request.
begin;

alter table public.private_trip_members
  drop constraint if exists private_trip_members_email_check;
alter table public.private_trip_members
  add constraint private_trip_members_email_check
  check (email = lower(email) and length(email) <= 254
    and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$');

alter table public.private_trip_members
  drop constraint if exists private_trip_members_actor_check;
alter table public.private_trip_members
  add constraint private_trip_members_actor_check
  check (actor ~ '^(owen|winnie|member_[a-z0-9_]{2,32})$');

alter table public.private_trip_members
  drop constraint if exists private_trip_members_display_name_check;
alter table public.private_trip_members
  add constraint private_trip_members_display_name_check
  check (length(btrim(display_name)) between 1 and 40);

-- Both Google OAuth and an actual email OTP sign-in must match a verified
-- auth.users address and an explicitly invited row. A verified but uninvited
-- Auth user therefore has no access to the shared snapshot or import jobs.
create or replace function public.is_private_trip_member()
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and exists (
      select 1
      from public.private_trip_members m
      join auth.users u on u.id = auth.uid() and lower(u.email) = m.email
      where m.email = lower(auth.jwt() ->> 'email')
        and u.email_confirmed_at is not null
        and (
          (coalesce((auth.jwt() -> 'amr') @> '[{"method":"oauth"}]'::jsonb, false)
            and exists (select 1 from auth.identities i
              where i.user_id = u.id and i.provider = 'google'
                and lower(i.identity_data ->> 'email') = m.email))
          or
          coalesce((auth.jwt() -> 'amr') @> '[{"method":"otp"}]'::jsonb, false)
        )
    );
$$;
revoke all on function public.is_private_trip_member() from public, anon;
grant execute on function public.is_private_trip_member() to authenticated;

-- A member can identify activity authors without seeing other members' email.
-- The base table remains readable only for the caller's own member row.
create or replace function public.private_trip_member_directory()
returns table(actor text, display_name text)
language sql stable security definer set search_path = '' as $$
  select m.actor, m.display_name from public.private_trip_members m
  where public.is_private_trip_member()
  order by m.actor;
$$;
revoke all on function public.private_trip_member_directory() from public, anon;
grant execute on function public.private_trip_member_directory() to authenticated;

commit;
