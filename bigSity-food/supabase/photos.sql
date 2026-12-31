-- bigSity: photos. Run once in the Supabase SQL Editor (safe to run again).
--
-- Photos live in a private storage folder called "photos", one sub-folder per list:
--   <list id>/<place id>/<random id>.jpg   (full size, about 1600px)
--   <list id>/<place id>/<random id>-t.jpg (small, for tiles)
-- You two can see, add and delete photos in your list's folder.
-- Friends with the view-only link can see them only while sharing is turned on.

-- ---------- the storage folder ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 5242880, array['image/jpeg', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- ---------- which photo belongs to which place ----------
create table if not exists public.photos (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  path text not null unique,
  thumb_path text not null,
  added_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists photos_restaurant_idx on public.photos(restaurant_id);

alter table public.photos enable row level security;
drop policy if exists "see photos" on public.photos;
drop policy if exists "add photos as yourself" on public.photos;
drop policy if exists "remove photos in my list" on public.photos;
create policy "see photos" on public.photos for select using (in_my_household(restaurant_id));
create policy "add photos as yourself" on public.photos for insert with check (
  added_by = auth.uid() and in_my_household(restaurant_id)
  and path like my_household()::text || '/' || restaurant_id::text || '/%'
  and thumb_path like my_household()::text || '/' || restaurant_id::text || '/%');
-- Either of you can remove a photo (the app only offers it on your own; deleting a place removes its photos).
create policy "remove photos in my list" on public.photos for delete using (in_my_household(restaurant_id));

grant select, insert, delete on public.photos to authenticated;

-- ---------- storage rules ----------
-- Is this file in the folder of a list whose view-only link is turned on?
create or replace function public.photo_is_shared(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from households h where h.id::text = split_part(p_name, '/', 1) and h.share_enabled)
$$;
revoke all on function public.photo_is_shared(text) from public;
grant execute on function public.photo_is_shared(text) to anon, authenticated;

drop policy if exists "bigsity: see our photos" on storage.objects;
drop policy if exists "bigsity: add our photos" on storage.objects;
drop policy if exists "bigsity: delete our photos" on storage.objects;
drop policy if exists "bigsity: friends see shared photos" on storage.objects;
create policy "bigsity: see our photos" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and split_part(name, '/', 1) = public.my_household()::text);
create policy "bigsity: add our photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and split_part(name, '/', 1) = public.my_household()::text);
create policy "bigsity: delete our photos" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and split_part(name, '/', 1) = public.my_household()::text);
create policy "bigsity: friends see shared photos" on storage.objects for select to anon
  using (bucket_id = 'photos' and public.photo_is_shared(name));

-- ---------- the friends' link now includes photos ----------
create or replace function public.get_shared_list(p_token uuid) returns json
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
                   from dishes d where d.restaurant_id = r.id),
        'photos', (select coalesce(json_agg(json_build_object('path', p.path, 'thumb', p.thumb_path, 'by', p.added_by, 'at', p.created_at) order by p.created_at desc), '[]'::json)
                   from photos p where p.restaurant_id = r.id)
      )) from restaurants r where r.household_id = h.id), '[]'::json)
  )
  from households h where h.share_token = p_token and h.share_enabled
$$;
revoke all on function public.get_shared_list(uuid) from public;
grant execute on function public.get_shared_list(uuid) to anon, authenticated;

-- ---------- live updates between your phones ----------
do $$ begin
  alter publication supabase_realtime add table public.photos;
exception when duplicate_object then null; end $$;
