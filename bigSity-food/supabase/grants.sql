-- bigSity: let signed-in users reach the tables.
-- Newer Supabase projects don't grant this automatically. The row-level security rules in
-- schema.sql still decide exactly which rows each person can see or change.
-- Paste into Supabase → SQL Editor → New query → Run. Safe to run more than once.

grant usage on schema public to authenticated;

grant select on public.households to authenticated;
grant update (share_enabled) on public.households to authenticated;

grant select on public.members to authenticated;
grant update (display_name) on public.members to authenticated;

grant select, insert, update, delete on public.restaurants to authenticated;
grant select, insert, update, delete on public.ratings to authenticated;
grant select, insert, delete on public.dishes to authenticated;

-- Friends' link works without signing in, through this one function only.
grant execute on function public.get_shared_list(uuid) to anon, authenticated;
grant execute on function public.create_household(text), public.join_household(text, text), public.reset_share_link() to authenticated;
grant execute on function public.my_household(), public.in_my_household(uuid) to authenticated;
