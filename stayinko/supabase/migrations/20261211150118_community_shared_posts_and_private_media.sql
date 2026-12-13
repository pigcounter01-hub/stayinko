create table public.community_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  category text not null default 'General' check (
    category in ('Destinations', 'Places to stay', 'Things to see', 'Food', 'Questions & help', 'General')
  ),
  subject text not null default '' check (char_length(subject) <= 100),
  body text not null check (char_length(body) <= 4000),
  topic text not null default '' check (char_length(topic) <= 80),
  region text not null default '' check (char_length(region) <= 80),
  area text not null default '' check (char_length(area) <= 80),
  recommendation text not null default '' check (char_length(recommendation) <= 2048),
  media jsonb not null default '[]' check (jsonb_typeof(media) = 'array' and jsonb_array_length(media) <= 5 and octet_length(media::text) <= 6000),
  created_at timestamptz not null default now(),
  check (body ~ '[^[:space:]]' or jsonb_array_length(media) > 0)
);

create index community_posts_created_at_idx on public.community_posts (created_at desc, id desc);
create index community_posts_author_id_idx on public.community_posts (author_id);
alter table public.community_posts enable row level security;

revoke all on public.community_posts from public, anon, authenticated;
grant select, delete on public.community_posts to authenticated;
grant insert (category, subject, body, topic, region, area, recommendation, media), update (category, subject, body)
  on public.community_posts to authenticated;

create policy "Members can read community posts"
  on public.community_posts for select to anon, authenticated
  using (true);

create policy "Members can create their own posts"
  on public.community_posts for insert to authenticated
  with check (author_id = (select auth.uid()));

create policy "Members can update their own posts"
  on public.community_posts for update to authenticated
  using (author_id = (select auth.uid()))
  with check (author_id = (select auth.uid()));

create policy "Members can delete their own posts"
  on public.community_posts for delete to authenticated
  using (author_id = (select auth.uid()));

grant select on public.community_posts to anon;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('community-media','community-media',false,26214400,array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime'])
on conflict (id) do nothing;
create policy "Members upload their own community media" on storage.objects for insert to authenticated
with check (bucket_id='community-media' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "Members read published or owned community media" on storage.objects for select to authenticated
using (bucket_id='community-media' and ((storage.foldername(name))[1]=(select auth.uid())::text or exists (select 1 from public.community_posts p where p.media @> jsonb_build_array(jsonb_build_object('path',storage.objects.name)))));
create policy "Members delete their own community media" on storage.objects for delete to authenticated
using (bucket_id='community-media' and (storage.foldername(name))[1]=(select auth.uid())::text);
notify pgrst, 'reload schema';
