create table stayinko_private.sponsored_challenges (
 request_id uuid primary key references public.brand_partnership_requests(id) on delete cascade,
 challenge_id uuid not null unique references public.challenges(id) on delete cascade,
 linked_at timestamptz not null default now(),
 linked_by uuid references auth.users(id) on delete set null
);
alter table stayinko_private.sponsored_challenges enable row level security;
revoke all on stayinko_private.sponsored_challenges from public,anon,authenticated;

create function public.challenge_sponsors(p_challenges uuid[])
returns table(challenge_id uuid,brand text) language sql stable security definer set search_path='' as $$
 select s.challenge_id,r.brand
 from stayinko_private.sponsored_challenges s join public.brand_partnership_requests r on r.id=s.request_id
 where r.status='accepted' and s.challenge_id=any(p_challenges[1:50]);
$$;

create function public.operator_sponsor_challenge_options(p_request uuid)
returns table(challenge_id uuid,title text,is_linked boolean)
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid()) then
  raise exception 'Operator access required' using errcode='42501';
 end if;
 return query select c.id,c.title,coalesce(s.request_id=p_request,false)
 from public.brand_partnership_requests r join public.challenges c on c.creator_id=r.member_id
 left join stayinko_private.sponsored_challenges s on s.challenge_id=c.id
 where r.id=p_request and r.status='accepted' and (s.request_id is null or s.request_id=p_request)
 order by (s.request_id=p_request) desc nulls last,c.ends_on desc,c.id limit 50;
end;
$$;

create function public.operator_link_sponsored_challenge(p_request uuid,p_challenge uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid()) then
  raise exception 'Operator access required' using errcode='42501';
 end if;
 if p_challenge is null then
  delete from stayinko_private.sponsored_challenges where request_id=p_request;
  return found;
 end if;
 insert into stayinko_private.sponsored_challenges(request_id,challenge_id,linked_by)
 select r.id,c.id,auth.uid()
 from public.brand_partnership_requests r join public.challenges c on c.creator_id=r.member_id
 where r.id=p_request and r.status='accepted' and c.id=p_challenge
 on conflict(request_id) do update
 set challenge_id=excluded.challenge_id,linked_at=now(),linked_by=excluded.linked_by;
 return found;
end;
$$;
revoke all on function public.challenge_sponsors(uuid[]),public.operator_sponsor_challenge_options(uuid),public.operator_link_sponsored_challenge(uuid,uuid) from public,anon;
grant execute on function public.challenge_sponsors(uuid[]) to anon,authenticated;
grant execute on function public.operator_sponsor_challenge_options(uuid),public.operator_link_sponsored_challenge(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
