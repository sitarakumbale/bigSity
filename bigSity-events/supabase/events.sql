-- bigSity-events database setup.
-- Adds: events (filled weekly by the scheduled search), "Interested" marks per person,
-- each person's calendar email, and a locked-down upload function for the weekly task.
-- Run once in Supabase → SQL Editor. (The upload key is added separately, from a file on your computer.)

-- ---------- events ----------
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  section text not null check (section in ('learn', 'goout')),
  category text not null default '' check (char_length(category) <= 60),
  emoji text not null default '' check (char_length(emoji) <= 16),
  title text not null check (char_length(title) between 1 and 200),
  starts_at timestamptz not null,
  ends_at timestamptz,
  venue text not null default '' check (char_length(venue) <= 200),
  neighborhood text not null default '' check (char_length(neighborhood) <= 80),
  address text not null default '' check (char_length(address) <= 200),
  speaker text not null default '' check (char_length(speaker) <= 300),
  price_text text not null default '' check (char_length(price_text) <= 60),
  price_max numeric check (price_max >= 0),
  url text not null check (url ~ '^https?://' and char_length(url) <= 1000),
  description text not null default '' check (char_length(description) <= 1200),
  book_by date,
  splurge boolean not null default false,
  splurge_reason text not null default '' check (char_length(splurge_reason) <= 300),
  week_start date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (household_id, url, starts_at)
);
create index if not exists events_household_start_idx on public.events(household_id, starts_at);

create table if not exists public.event_interest (
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

-- each person's calendar email, for "add to both calendars"
alter table public.members add column if not exists calendar_email text not null default ''
  check (char_length(calendar_email) <= 200);
grant update (display_name, calendar_email) on public.members to authenticated;

-- ---------- who can see/change what ----------
alter table public.events enable row level security;
alter table public.event_interest enable row level security;

drop policy if exists "see events" on public.events;
create policy "see events" on public.events for select using (household_id = my_household());

create or replace function public.event_in_my_household(p_event uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from events e where e.id = p_event and e.household_id = my_household())
$$;

drop policy if exists "see interest" on public.event_interest;
drop policy if exists "mark interest as yourself" on public.event_interest;
drop policy if exists "unmark your interest" on public.event_interest;
create policy "see interest" on public.event_interest for select using (event_in_my_household(event_id));
create policy "mark interest as yourself" on public.event_interest for insert
  with check (user_id = auth.uid() and event_in_my_household(event_id));
create policy "unmark your interest" on public.event_interest for delete using (user_id = auth.uid());

grant select on public.events to authenticated;
grant select, insert, delete on public.event_interest to authenticated;
grant execute on function public.event_in_my_household(uuid) to authenticated;

-- ---------- upload keys (only the upload function can read these) ----------
create table if not exists public.ingest_keys (
  key_hash text primary key,
  label text not null default '',
  created_at timestamptz not null default now()
);
alter table public.ingest_keys enable row level security; -- no policies: nobody can read it directly
revoke all on public.ingest_keys from anon, authenticated;

-- ---------- calendar adds + taste signals ----------
create table if not exists public.event_calendar_adds (
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  app text not null default '' check (char_length(app) <= 20),
  created_at timestamptz not null default now(),
  primary key (event_id, user_id, created_at)
);
alter table public.event_calendar_adds enable row level security;
drop policy if exists "see calendar adds" on public.event_calendar_adds;
drop policy if exists "log your calendar adds" on public.event_calendar_adds;
create policy "see calendar adds" on public.event_calendar_adds for select using (event_in_my_household(event_id));
create policy "log your calendar adds" on public.event_calendar_adds for insert
  with check (user_id = auth.uid() and event_in_my_household(event_id));
grant select, insert on public.event_calendar_adds to authenticated;

-- What they've liked lately (last ~6 months), for the weekly search. Same upload key as ingest_events.
create or replace function public.taste_signals(p_key text) returns json
language plpgsql stable security definer set search_path = public, extensions as $$
declare out json;
begin
  if not exists (select 1 from ingest_keys where key_hash = encode(digest(p_key, 'sha256'), 'hex')) then
    raise exception 'Not allowed.';
  end if;
  select coalesce(json_agg(x order by x.starts_at desc), '[]'::json) into out from (
    select e.title, e.section, e.category, e.venue, e.neighborhood, e.price_text, e.price_max, e.starts_at,
           (select count(*) from event_interest i where i.event_id = e.id) as interested,
           (select count(*) from event_calendar_adds c where c.event_id = e.id) as calendar_adds
    from events e
    where e.starts_at > now() - interval '180 days'
      and (exists (select 1 from event_interest i where i.event_id = e.id)
           or exists (select 1 from event_calendar_adds c where c.event_id = e.id))
    limit 300
  ) x;
  return out;
end $$;
revoke all on function public.taste_signals(text) from public;
grant execute on function public.taste_signals(text) to anon, authenticated;


-- ---------- the weekly task uploads through this ----------
create or replace function public.ingest_events(p_key text, p_week date, p_events jsonb) returns integer
language plpgsql security definer set search_path = public, extensions as $$
declare hid uuid; n integer;
begin
  if not exists (select 1 from ingest_keys where key_hash = encode(digest(p_key, 'sha256'), 'hex')) then
    raise exception 'Not allowed.';
  end if;
  if jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 200 then
    raise exception 'Expected a list of up to 200 events.';
  end if;

  -- the one shared list
  select h.id into hid from households h
    order by (select count(*) from members m where m.household_id = h.id) desc, h.created_at
    limit 1;
  if hid is null then raise exception 'No list yet. Sign in to the app first.'; end if;

  insert into events (household_id, section, category, emoji, title, starts_at, ends_at, venue, neighborhood,
                      address, speaker, price_text, price_max, url, description, book_by, splurge, splurge_reason, week_start)
  select hid, e.section, coalesce(e.category, ''), coalesce(e.emoji, ''), e.title, e.starts_at, e.ends_at,
         coalesce(e.venue, ''), coalesce(e.neighborhood, ''), coalesce(e.address, ''), coalesce(e.speaker, ''),
         coalesce(e.price_text, ''), e.price_max, e.url, coalesce(e.description, ''), e.book_by,
         coalesce(e.splurge, false), coalesce(e.splurge_reason, ''), p_week
  from jsonb_to_recordset(p_events) as e(
    section text, category text, emoji text, title text, starts_at timestamptz, ends_at timestamptz,
    venue text, neighborhood text, address text, speaker text, price_text text, price_max numeric,
    url text, description text, book_by date, splurge boolean, splurge_reason text)
  on conflict (household_id, url, starts_at) do update set
    section = excluded.section, category = excluded.category, emoji = excluded.emoji, title = excluded.title,
    ends_at = excluded.ends_at, venue = excluded.venue, neighborhood = excluded.neighborhood,
    address = excluded.address, speaker = excluded.speaker, price_text = excluded.price_text,
    price_max = excluded.price_max, description = excluded.description, book_by = excluded.book_by,
    splurge = excluded.splurge, splurge_reason = excluded.splurge_reason, updated_at = now();
  get diagnostics n = row_count;

  -- Each upload is the complete list for that week: drop this week's events that aren't in it,
  -- unless someone starred them as Interested.
  delete from events ev
   where ev.household_id = hid and ev.week_start = p_week
     and not exists (select 1 from jsonb_to_recordset(p_events) as k(url text, starts_at timestamptz)
                      where k.url = ev.url and k.starts_at = ev.starts_at)
     and not exists (select 1 from event_interest i where i.event_id = ev.id)
     and not exists (select 1 from event_calendar_adds c where c.event_id = ev.id);
  return n;
end $$;

revoke all on function public.ingest_events(text, date, jsonb) from public;
grant execute on function public.ingest_events(text, date, jsonb) to anon, authenticated;

-- ---------- live updates ----------
do $$ begin
  alter publication supabase_realtime add table public.events, public.event_interest;
exception when duplicate_object then null; end $$;
