begin;

create table public.community_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  category text not null default 'General' check (
    category in ('Destinations', 'Places to stay', 'Things to see', 'Food', 'Questions & help', 'General')
  ),
  subject text not null default '' check (char_length(subject) <= 100),
  body text not null check (body ~ '[^[:space:]]' and char_length(body) <= 4000),
  created_at timestamptz not null default now()
);

create index community_posts_created_at_idx on public.community_posts (created_at desc, id desc);
create index community_posts_author_id_idx on public.community_posts (author_id);
alter table public.community_posts enable row level security;

revoke all on public.community_posts from public, anon, authenticated;
grant select, delete on public.community_posts to authenticated;
grant insert (category, subject, body), update (category, subject, body)
  on public.community_posts to authenticated;

create policy "Members can read community posts"
  on public.community_posts for select to authenticated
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

commit;
