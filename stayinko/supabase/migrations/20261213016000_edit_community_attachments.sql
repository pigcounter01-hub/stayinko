grant update(media) on public.community_posts to authenticated;

create or replace function stayinko_private.queue_community_photos()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' then
    update stayinko_private.community_photo_reviews r
    set post_id=(
      select p.id from public.community_posts p
      where p.author_id=new.author_id and p.id<>new.id
        and p.media @> jsonb_build_array(jsonb_build_object('path',r.path))
      order by p.created_at,p.id limit 1
    )
    where r.post_id=new.id
      and not new.media @> jsonb_build_array(jsonb_build_object('path',r.path));
  end if;

  insert into stayinko_private.community_photo_reviews(path,owner_id,post_id)
  select distinct file->>'path',new.author_id,new.id
  from jsonb_array_elements(new.media) file
  left join storage.objects o on o.bucket_id='community-media' and o.name=file->>'path'
  where split_part(file->>'path','/',1)=new.author_id::text
    and (stayinko_private.is_community_photo(file->>'path',file->>'type')
      or stayinko_private.is_community_photo(o.name,o.metadata->>'mimetype'))
  on conflict(path) do update set post_id=excluded.post_id
    where community_photo_reviews.post_id is null;
  return new;
end;
$$;

create trigger queue_edited_community_photos after update of media on public.community_posts
for each row when (old.media is distinct from new.media)
execute function stayinko_private.queue_community_photos();

create function stayinko_private.community_media_is_attached(p_path text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(
    select 1 from public.community_posts p
    where p.author_id::text=split_part(p_path,'/',1)
      and p.media @> jsonb_build_array(jsonb_build_object('path',p_path))
  );
$$;

revoke all on function stayinko_private.community_media_is_attached(text) from public,anon;
grant execute on function stayinko_private.community_media_is_attached(text) to authenticated;

alter policy "Members delete their own community media" on storage.objects using (
  bucket_id='community-media'
  and (storage.foldername(name))[1]=(select auth.uid())::text
  and not stayinko_private.is_report_attachment(bucket_id,name)
  and not stayinko_private.community_media_is_attached(name)
);
