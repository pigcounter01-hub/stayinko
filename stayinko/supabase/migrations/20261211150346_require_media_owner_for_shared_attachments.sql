alter policy "Members read published or owned community media" on storage.objects
using (
  bucket_id='community-media' and (
    (storage.foldername(name))[1]=(select auth.uid())::text
    or exists (
      select 1 from public.community_posts p
      where p.author_id::text=(storage.foldername(storage.objects.name))[1]
        and p.media @> jsonb_build_array(jsonb_build_object('path',storage.objects.name))
    )
  )
);
