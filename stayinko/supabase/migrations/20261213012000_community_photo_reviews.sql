create table stayinko_private.community_photo_reviews (
  path text primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  post_id uuid references public.community_posts(id) on delete set null,
  status text not null default 'pending' check(status in ('pending','approved','rejected')),
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null
);

alter table stayinko_private.community_photo_reviews enable row level security;
revoke all on stayinko_private.community_photo_reviews from public,anon,authenticated;
create index community_photo_review_post_idx on stayinko_private.community_photo_reviews(post_id);
create index community_photo_review_queue_idx on stayinko_private.community_photo_reviews(submitted_at,path)
  where status='pending' and post_id is not null;

create function stayinko_private.is_community_photo(p_path text,p_type text)
returns boolean language sql immutable set search_path='' as $$
  select coalesce(lower(p_type) like 'image/%',false)
    or coalesce(p_path ~* '\.(jpe?g|png|webp|gif)$',false);
$$;

-- Preserve the visibility of attachments published before photo review was introduced.
insert into stayinko_private.community_photo_reviews(path,owner_id,post_id,status,submitted_at)
select distinct on (file->>'path') file->>'path',p.author_id,p.id,'approved',p.created_at
from public.community_posts p
cross join lateral jsonb_array_elements(p.media) file
left join storage.objects o on o.bucket_id='community-media' and o.name=file->>'path'
where split_part(file->>'path','/',1)=p.author_id::text
  and (stayinko_private.is_community_photo(file->>'path',file->>'type')
    or stayinko_private.is_community_photo(o.name,o.metadata->>'mimetype'))
order by file->>'path', p.created_at, p.id;

create function stayinko_private.queue_community_photos()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into stayinko_private.community_photo_reviews(path,owner_id,post_id)
  select file->>'path',new.author_id,new.id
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

create trigger queue_community_photos after insert on public.community_posts
for each row execute function stayinko_private.queue_community_photos();

create function stayinko_private.can_read_community_photo(p_path text,p_type text)
returns boolean language sql stable security definer set search_path='' as $$
  select case (
    select r.status from stayinko_private.community_photo_reviews r where r.path=p_path
  )
    when 'approved' then true
    when 'pending' then false
    when 'rejected' then false
    else not stayinko_private.is_community_photo(p_path,p_type)
  end;
$$;

alter policy "Members read published or owned community media" on storage.objects
using (
  bucket_id='community-media' and (
    (storage.foldername(name))[1]=(select auth.uid())::text
    or (
      stayinko_private.can_read_community_photo(name,metadata->>'mimetype')
      and exists (
        select 1 from public.community_posts p
        where p.author_id::text=(storage.foldername(storage.objects.name))[1]
          and p.media @> jsonb_build_array(jsonb_build_object('path',storage.objects.name))
      )
    )
  )
);

create function stayinko_private.can_review_community_photo(p_path text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from stayinko_private.help_operators where user_id=auth.uid())
    and exists(select 1 from stayinko_private.community_photo_reviews where path=p_path and post_id is not null);
$$;

create policy "Operators preview community photos" on storage.objects for select to authenticated
using (bucket_id='community-media' and stayinko_private.can_review_community_photo(name));

create function public.my_community_photo_reviews(p_posts uuid[])
returns table(path text,status text)
language sql stable security definer set search_path='' as $$
  select r.path,r.status from stayinko_private.community_photo_reviews r
  where r.owner_id=auth.uid() and r.post_id=any(p_posts);
$$;

create function public.operator_community_photo_queue()
returns table(path text,post_id uuid,subject text,body text,submitted_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
  if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid()) then
    raise exception 'Operator access required' using errcode='42501';
  end if;
  return query
    select r.path,p.id,p.subject,p.body,r.submitted_at
    from stayinko_private.community_photo_reviews r
    join public.community_posts p on p.id=r.post_id
    where r.status='pending'
    order by r.submitted_at,r.path limit 50;
end;
$$;

create function public.operator_decide_community_photo(p_path text,p_approve boolean)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid()) then
    raise exception 'Operator access required' using errcode='42501';
  end if;
  if p_approve is null then
    raise exception 'Review decision required' using errcode='22023';
  end if;
  update stayinko_private.community_photo_reviews r
  set status=case when p_approve then 'approved' else 'rejected' end, reviewed_at=now(), reviewed_by=auth.uid()
  where r.path=p_path and r.post_id is not null and r.status='pending'
    and (not p_approve or exists(
      select 1 from storage.objects o where o.bucket_id='community-media' and o.name=r.path
    ));
  return found;
end;
$$;

revoke all on function stayinko_private.queue_community_photos(),
  stayinko_private.can_read_community_photo(text,text), stayinko_private.can_review_community_photo(text),
  public.my_community_photo_reviews(uuid[]), public.operator_community_photo_queue(),
  public.operator_decide_community_photo(text,boolean) from public,anon;
grant execute on function stayinko_private.can_read_community_photo(text,text),
  stayinko_private.can_review_community_photo(text), public.my_community_photo_reviews(uuid[]),
  public.operator_community_photo_queue(), public.operator_decide_community_photo(text,boolean) to authenticated;

create function stayinko_private.is_unused_community_upload_path(p_path text)
returns boolean language sql stable security definer set search_path='' as $$
  select not exists(select 1 from stayinko_private.community_photo_reviews where path=p_path);
$$;

revoke all on function stayinko_private.is_unused_community_upload_path(text) from public,anon;
grant execute on function stayinko_private.is_unused_community_upload_path(text) to authenticated;
alter policy "Members upload their own community media" on storage.objects
with check (
  bucket_id='community-media'
  and (storage.foldername(name))[1]=(select auth.uid())::text
  and stayinko_private.is_unused_community_upload_path(name)
);
