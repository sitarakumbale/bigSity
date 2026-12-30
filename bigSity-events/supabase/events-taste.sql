-- bigSity-events: learn what Sitara and Henri like.
-- Logs "Add to calendar" taps, and lets the weekly task read recent likes
-- (Interested marks + calendar adds) through a key-protected function.
-- Paste into Supabase → SQL Editor → New query → Run. Safe to run more than once.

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

-- Keep events someone added to a calendar when a week's list is replaced.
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
  -- unless someone starred them or added them to a calendar.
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

do $$ begin
  alter publication supabase_realtime add table public.event_calendar_adds;
exception when duplicate_object then null; end $$;
