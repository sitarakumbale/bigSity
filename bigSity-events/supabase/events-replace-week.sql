-- bigSity-events update: each weekly upload replaces that week's list
-- (events either of you starred as Interested are kept).
-- Paste into Supabase → SQL Editor → New query → Run. Safe to run more than once.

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
     and not exists (select 1 from event_interest i where i.event_id = ev.id);
  return n;
end $$;

revoke all on function public.ingest_events(text, date, jsonb) from public;
grant execute on function public.ingest_events(text, date, jsonb) to anon, authenticated;
