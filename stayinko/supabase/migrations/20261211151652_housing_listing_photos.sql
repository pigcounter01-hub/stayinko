alter table public.housing_listings add column photo_paths text[] not null default '{}' check (cardinality(photo_paths) <= 5);
grant select(photo_paths) on public.housing_listings to anon,authenticated;
grant insert(photo_paths), update(photo_paths) on public.housing_listings to authenticated;
create index housing_listings_photo_paths_idx on public.housing_listings using gin(photo_paths);
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('housing-photos','housing-photos',false,8388608,array['image/jpeg','image/png','image/webp']);
create policy "Hosts upload their listing photos" on storage.objects for insert to authenticated
with check (bucket_id='housing-photos' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "Members read listing photos" on storage.objects for select to authenticated
using (bucket_id='housing-photos' and (
  (storage.foldername(name))[1]=(select auth.uid())::text or exists (
    select 1 from public.housing_listings h
    where h.published and h.owner_id::text=(storage.foldername(storage.objects.name))[1]
      and h.photo_paths @> array[storage.objects.name]
  )
));
create policy "Hosts remove their listing photos" on storage.objects for delete to authenticated
using (bucket_id='housing-photos' and (storage.foldername(name))[1]=(select auth.uid())::text);
notify pgrst,'reload schema';
