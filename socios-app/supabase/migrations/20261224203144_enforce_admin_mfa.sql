-- Admin access requires a Supabase-verified second factor, including direct API calls.
-- Own-profile reads remain available so administrators can enroll before gaining access.
-- Member/organizer roles and server-only notification workers are unchanged.
begin;
create or replace function club_private.approved_role()
returns text language sql stable security definer set search_path = '' as $$
  select p.role::text
  from public.profiles p
  where p.id = auth.uid() and p.status = 'approved'
    and (p.role <> 'admin' or coalesce(auth.jwt()->>'aal', 'aal1') = 'aal2');
$$;
revoke all on function club_private.approved_role() from public, anon;
grant execute on function club_private.approved_role() to authenticated;
-- Subscriptions can deliver private administrator notices.
drop policy if exists push_require_approved_session on public.club_push_subscriptions;
create policy push_require_approved_session on public.club_push_subscriptions
as restrictive for all to authenticated
using ((select club_private.approved_role()) is not null)
with check ((select club_private.approved_role()) is not null);
commit;
