create table stayinko_private.sponsored_posts (
 request_id uuid primary key references public.brand_partnership_requests(id) on delete cascade,
 headline text not null check(char_length(btrim(headline)) between 4 and 100),
 body text not null check(char_length(btrim(body)) between 10 and 500),
 withdrawn_at timestamptz,
 published_at timestamptz not null default now(),
 updated_by uuid references auth.users(id) on delete set null
);
alter table stayinko_private.sponsored_posts enable row level security;
revoke all on stayinko_private.sponsored_posts from public,anon,authenticated;

create function public.latest_sponsored_post()
returns table(brand text,headline text,body text) language sql stable security definer set search_path='' as $$
 select r.brand,s.headline,s.body
 from stayinko_private.sponsored_posts s join public.brand_partnership_requests r on r.id=s.request_id
 where r.status='accepted' and s.withdrawn_at is null
 order by s.published_at desc,s.request_id limit 1;
$$;

create function public.operator_save_sponsored_post(p_request uuid,p_headline text,p_body text,p_withdraw boolean)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid()) then
  raise exception 'Operator access required' using errcode='42501';
 end if;
 if p_withdraw is true then
  update stayinko_private.sponsored_posts
  set withdrawn_at=now(),updated_by=auth.uid() where request_id=p_request and withdrawn_at is null;
  return found;
 end if;
 insert into stayinko_private.sponsored_posts(request_id,headline,body,updated_by)
 select id,btrim(p_headline),btrim(p_body),auth.uid()
 from public.brand_partnership_requests where id=p_request and status='accepted'
 on conflict(request_id) do update
 set headline=excluded.headline,body=excluded.body,withdrawn_at=null,published_at=now(),updated_by=excluded.updated_by;
 return found;
end;
$$;

create function public.operator_sponsored_post(p_request uuid)
returns table(headline text,body text,is_public boolean) language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid()) then
  raise exception 'Operator access required' using errcode='42501';
 end if;
 return query select s.headline,s.body,s.withdrawn_at is null
 from stayinko_private.sponsored_posts s where s.request_id=p_request;
end;
$$;
revoke all on function public.latest_sponsored_post(),public.operator_save_sponsored_post(uuid,text,text,boolean),public.operator_sponsored_post(uuid) from public,anon;
grant execute on function public.latest_sponsored_post() to anon,authenticated;
grant execute on function public.operator_save_sponsored_post(uuid,text,text,boolean),public.operator_sponsored_post(uuid) to authenticated;
notify pgrst,'reload schema';
