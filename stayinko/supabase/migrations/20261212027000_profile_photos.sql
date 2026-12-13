insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('profile-photos','profile-photos',false,4194304,array['image/jpeg','image/png','image/webp']);

alter table public.member_profiles add column photo_path text check (
 photo_path is null or (
  (storage.foldername(photo_path))[1]=member_id::text
  and photo_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}$'
 )
);
grant insert(photo_path), update(photo_path) on public.member_profiles to authenticated;
grant select(photo_path) on public.member_profiles to anon,authenticated;

create policy "Members upload their own profile photos" on storage.objects for insert to authenticated
 with check (bucket_id='profile-photos' and (storage.foldername(name))[1]=(select auth.uid())::text);

create policy "Visible profile photos and owner uploads" on storage.objects for select to anon,authenticated
 using (bucket_id='profile-photos' and (
   (storage.foldername(name))[1]=(select auth.uid())::text
   or exists(select 1 from public.member_profiles p where p.photo_path=storage.objects.name)
 ));

create policy "Members remove unused profile photos" on storage.objects for delete to authenticated
 using (bucket_id='profile-photos' and (storage.foldername(name))[1]=(select auth.uid())::text
   and not exists(select 1 from public.member_profiles p where p.photo_path=storage.objects.name));

notify pgrst,'reload schema';
