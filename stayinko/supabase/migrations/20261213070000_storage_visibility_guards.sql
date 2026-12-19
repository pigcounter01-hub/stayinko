-- 사진 읽기 정책을 대상 공개 범위와 맞춘다.
-- 비공개·회원 전용 프로필 사진, 숨긴 매물 사진, 비공개 방 글 사진은
-- 경로를 알아도 남이 읽을 수 없어야 한다.
do $$
begin
  if to_regclass('storage.objects') is null then return; end if;

  if to_regclass('public.member_profiles') is not null
     and exists(select 1 from information_schema.columns
                 where table_schema='public' and table_name='member_profiles'
                   and column_name='visibility')
     and exists(select 1 from information_schema.columns
                 where table_schema='public' and table_name='member_profiles'
                   and column_name='moderation_hidden') then
    execute 'drop policy if exists "Visible profile photos and owner uploads" on storage.objects';
    execute 'create policy "Visible profile photos and owner uploads" on storage.objects'
      || ' for select to anon, authenticated using (bucket_id=''profile-photos'' and ('
      || '(storage.foldername(name))[1]=auth.uid()::text'
      || ' or exists(select 1 from public.member_profiles p where p.photo_path=objects.name'
      || '   and not p.moderation_hidden'
      || '   and (p.visibility=''public'''
      || '        or (p.visibility=''members'' and auth.uid() is not null)))))';
  end if;

  if to_regclass('public.housing_listings') is not null
     and exists(select 1 from information_schema.columns
                 where table_schema='public' and table_name='housing_listings'
                   and column_name='moderation_hidden')
     and exists(select 1 from information_schema.columns
                 where table_schema='public' and table_name='housing_listings'
                   and column_name='photo_paths') then
    execute 'grant select(moderation_hidden) on public.housing_listings to authenticated';
    execute 'drop policy if exists "Members read listing photos" on storage.objects';
    execute 'create policy "Members read listing photos" on storage.objects'
      || ' for select to authenticated using (bucket_id=''housing-photos'' and ('
      || '(storage.foldername(name))[1]=auth.uid()::text'
      || ' or exists(select 1 from public.housing_listings h'
      || '   where h.published and not h.moderation_hidden'
      || '     and h.owner_id::text=(storage.foldername(objects.name))[1]'
      || '     and h.photo_paths @> array[objects.name])))';
  end if;

  if to_regclass('public.community_posts') is not null
     and exists(select 1 from information_schema.columns
                 where table_schema='public' and table_name='community_posts'
                   and column_name='review_status')
     and exists(select 1 from information_schema.columns
                 where table_schema='public' and table_name='community_posts'
                   and column_name='room_reconfirmed_at') then
    execute 'drop policy if exists "Members read published or owned community media" on storage.objects';
    execute 'create policy "Members read published or owned community media" on storage.objects'
      || ' for select to authenticated using (bucket_id=''community-media'' and ('
      || '(storage.foldername(name))[1]=auth.uid()::text'
      || ' or (stayinko_private.can_read_community_photo(name,metadata->>''mimetype'')'
      || '     and exists(select 1 from public.community_posts p'
      || '       where p.author_id::text=(storage.foldername(objects.name))[1]'
      || '         and p.media @> jsonb_build_array(jsonb_build_object(''path'',objects.name))'
      || '         and not p.moderation_hidden'
      || '         and (coalesce(p.post_details->>''kind'','''')<>''room'''
      || '              or p.author_id=auth.uid()'
      || '              or (p.review_status=''approved'''
      || '                  and p.room_reconfirmed_at > now() - interval ''14 days''))))))';
  end if;
end;
$$;
notify pgrst,'reload schema';
