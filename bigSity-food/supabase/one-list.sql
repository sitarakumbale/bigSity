-- bigSity: one fixed shared list.
-- Everyone who signs in joins the same list automatically (two people max).
-- Nobody can start a separate list anymore.
-- Paste into Supabase → SQL Editor → New query → Run. Safe to run more than once.

-- 1. Remove the throwaway test account Claude made on 2026-12-29, and its list.
delete from public.households
  where id in (select m.household_id from public.members m
               join auth.users u on u.id = m.user_id
               where u.email = 'bigsity-test-1229@example.com');
delete from auth.users where email = 'bigsity-test-1229@example.com';

-- 2. Remove any lists that nobody belongs to (left over from earlier sign-up attempts).
delete from public.households h
  where not exists (select 1 from public.members m where m.household_id = h.id);

-- 3. Join "the" list: the one with people in it (or create it, for the very first person).
create or replace function public.join_bigsity(p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare hid uuid;
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;

  -- Already in? Just update the name if one was given.
  select household_id into hid from members where user_id = auth.uid();
  if hid is not null then
    if nullif(trim(p_name), '') is not null then
      update members set display_name = left(trim(p_name), 40) where user_id = auth.uid();
    end if;
    return hid;
  end if;

  -- The one list: whichever has the most people, oldest first.
  select h.id into hid from households h
    order by (select count(*) from members m where m.household_id = h.id) desc, h.created_at
    limit 1;

  if hid is null then
    insert into households default values returning id into hid;
  elsif (select count(*) from members where household_id = hid) >= 2 then
    raise exception 'This bigSity already has two people.';
  end if;

  insert into members (household_id, user_id, display_name)
    values (hid, auth.uid(), left(coalesce(trim(p_name), ''), 40));
  return hid;
end $$;

revoke all on function public.join_bigsity(text) from public, anon;
grant execute on function public.join_bigsity(text) to authenticated;

-- 4. Turn off the old "start a new list" / "join with a code" functions.
revoke execute on function public.create_household(text), public.join_household(text, text) from authenticated;
