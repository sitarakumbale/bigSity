-- bigSity database setup.
-- Paste this whole file into Supabase → SQL Editor → New query → Run. Safe to run once on a new project.
--
-- Model: a "household" is one shared list for two people. Each person rates for themselves only,
-- can remove only the dishes they added, and friends get a read-only link (no sign-in).

create extension if not exists pgcrypto;

-- ---------- tables ----------
create table public.households (
  id uuid primary key default gen_random_uuid(),
  invite_code text unique not null default upper(substr(md5(gen_random_uuid()::text), 1, 6)),
  share_token uuid unique not null default gen_random_uuid(),
  share_enabled boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.members (
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 40),
  joined_at timestamptz not null default now(),
  primary key (household_id, user_id),
  unique (user_id) -- one shared list per person
);

create table public.restaurants (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  kind text not null default 'restaurant' check (kind in ('restaurant', 'cafe', 'bar')),
  cuisine text not null default '' check (char_length(cuisine) <= 60),
  price smallint not null default 0 check (price between 0 and 4),
  hood text not null default '' check (char_length(hood) <= 80),
  address text not null default '' check (char_length(address) <= 200),
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  osm_id text,
  website text not null default '' check (char_length(website) <= 500),
  gmaps_url text not null default '' check (char_length(gmaps_url) <= 1000),
  status text not null default 'want' check (status in ('want', 'been')),
  notes text not null default '' check (char_length(notes) <= 4000),
  visited date,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index restaurants_household_idx on public.restaurants(household_id);

create table public.ratings (
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  value numeric(2, 1) not null check (value between 0.5 and 5 and value * 2 = floor(value * 2)),
  updated_at timestamptz not null default now(),
  primary key (restaurant_id, user_id)
);

create table public.dishes (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  note text not null default '' check (char_length(note) <= 300),
  added_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index dishes_restaurant_idx on public.dishes(restaurant_id);

-- keep updated_at fresh
create function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
create trigger restaurants_touch before update on public.restaurants
  for each row execute function public.touch_updated_at();
create trigger ratings_touch before update on public.ratings
  for each row execute function public.touch_updated_at();

-- ---------- who is in which list ----------
create function public.my_household() returns uuid
language sql stable security definer set search_path = public as $$
  select household_id from members where user_id = auth.uid()
$$;

create function public.in_my_household(p_restaurant uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from restaurants r where r.id = p_restaurant and r.household_id = my_household())
$$;

-- ---------- permissions (row level security) ----------
alter table public.households enable row level security;
alter table public.members enable row level security;
alter table public.restaurants enable row level security;
alter table public.ratings enable row level security;
alter table public.dishes enable row level security;

create policy "see my household" on public.households for select using (id = my_household());
create policy "change my household's sharing" on public.households for update
  using (id = my_household()) with check (id = my_household());

create policy "see people in my household" on public.members for select using (household_id = my_household());
create policy "change my own name" on public.members for update
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "see places" on public.restaurants for select using (household_id = my_household());
create policy "add places" on public.restaurants for insert with check (household_id = my_household());
create policy "edit places" on public.restaurants for update
  using (household_id = my_household()) with check (household_id = my_household());
create policy "delete places" on public.restaurants for delete using (household_id = my_household());

create policy "see ratings" on public.ratings for select using (in_my_household(restaurant_id));
create policy "rate as yourself" on public.ratings for insert
  with check (user_id = auth.uid() and in_my_household(restaurant_id));
create policy "change only your rating" on public.ratings for update
  using (user_id = auth.uid()) with check (user_id = auth.uid() and in_my_household(restaurant_id));
create policy "clear only your rating" on public.ratings for delete using (user_id = auth.uid());

create policy "see dishes" on public.dishes for select using (in_my_household(restaurant_id));
create policy "add dishes as yourself" on public.dishes for insert
  with check (added_by = auth.uid() and in_my_household(restaurant_id));
create policy "remove only your dishes" on public.dishes for delete using (added_by = auth.uid());

-- Only these columns can be changed directly (everything else goes through the functions below).
revoke update on public.members from anon, authenticated;
grant update (display_name) on public.members to authenticated;
revoke update on public.households from anon, authenticated;
grant update (share_enabled) on public.households to authenticated;
revoke update on public.dishes from anon, authenticated;

-- ---------- starting or joining a list ----------
create function public.create_household(p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare hid uuid;
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  if exists (select 1 from members where user_id = auth.uid()) then
    raise exception 'You already have a list.';
  end if;
  insert into households default values returning id into hid;
  insert into members (household_id, user_id, display_name) values (hid, auth.uid(), left(coalesce(trim(p_name), ''), 40));
  return hid;
end $$;

create function public.join_household(p_code text, p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare hid uuid;
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  if exists (select 1 from members where user_id = auth.uid()) then
    raise exception 'You already have a list.';
  end if;
  select id into hid from households where invite_code = upper(trim(p_code));
  if hid is null then raise exception 'That invite code didn''t match a list.'; end if;
  if (select count(*) from members where household_id = hid) >= 2 then
    raise exception 'That list already has two people.';
  end if;
  insert into members (household_id, user_id, display_name) values (hid, auth.uid(), left(coalesce(trim(p_name), ''), 40));
  return hid;
end $$;

-- New view-only link for friends (the old one stops working).
create function public.reset_share_link() returns uuid
language sql security definer set search_path = public as $$
  update households set share_token = gen_random_uuid() where id = my_household() returning share_token
$$;

-- ---------- friends' read-only view (no sign-in) ----------
-- Returns the list without private notes. Only works while sharing is switched on.
create function public.get_shared_list(p_token uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'people', (select json_agg(json_build_object('id', m.user_id, 'name', m.display_name) order by m.joined_at)
               from members m where m.household_id = h.id),
    'restaurants', coalesce((select json_agg(json_build_object(
        'id', r.id, 'name', r.name, 'kind', r.kind, 'cuisine', r.cuisine, 'price', r.price,
        'hood', r.hood, 'address', r.address, 'lat', r.lat, 'lng', r.lng, 'website', r.website,
        'status', r.status, 'visited', r.visited, 'created_at', r.created_at,
        'ratings', (select coalesce(json_object_agg(x.user_id, x.value), '{}'::json) from ratings x where x.restaurant_id = r.id),
        'dishes', (select coalesce(json_agg(json_build_object('name', d.name, 'note', d.note, 'by', d.added_by) order by d.created_at), '[]'::json)
                   from dishes d where d.restaurant_id = r.id)
      )) from restaurants r where r.household_id = h.id), '[]'::json)
  )
  from households h where h.share_token = p_token and h.share_enabled
$$;

revoke all on function public.get_shared_list(uuid) from public;
grant execute on function public.get_shared_list(uuid) to anon, authenticated;
revoke all on function public.create_household(text), public.join_household(text, text), public.reset_share_link() from public, anon;
grant execute on function public.create_household(text), public.join_household(text, text), public.reset_share_link() to authenticated;

-- ---------- table access for signed-in users (row rules above still apply) ----------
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

-- ---------- live updates between your phones ----------
alter publication supabase_realtime add table public.restaurants, public.ratings, public.dishes, public.members;
