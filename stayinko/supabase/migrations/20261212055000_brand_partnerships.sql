create table public.brand_partnership_requests (
 id uuid primary key default gen_random_uuid(),
 member_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 brand text not null check(char_length(btrim(brand)) between 2 and 80),
 proposal text not null check(char_length(btrim(proposal)) between 20 and 2000),
 status text not null default 'pending' check(status in ('pending','accepted','declined')),
 created_at timestamptz not null default now(),
 reviewed_at timestamptz,
 reviewed_by uuid references auth.users(id) on delete set null
);
create unique index brand_partnership_one_pending
 on public.brand_partnership_requests(member_id) where status='pending';
alter table public.brand_partnership_requests enable row level security;
revoke all on public.brand_partnership_requests from public,anon,authenticated;
grant select(id,brand,proposal,status,created_at,reviewed_at),
 insert(brand,proposal) on public.brand_partnership_requests to authenticated;
create policy "Members read their partnership requests" on public.brand_partnership_requests
 for select to authenticated using(member_id=auth.uid());
create policy "Members submit their partnership requests" on public.brand_partnership_requests
 for insert to authenticated with check(member_id=auth.uid() and status='pending');

create function public.operator_brand_partnerships(p_status text)
returns table(id uuid,brand text,proposal text,contact_email text,created_at timestamptz,reviewed_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid()) then
  raise exception 'Operator access required' using errcode='42501';
 end if;
 return query select r.id,r.brand,r.proposal,u.email::text,r.created_at,r.reviewed_at
 from public.brand_partnership_requests r join auth.users u on u.id=r.member_id where r.status=p_status
 order by case when p_status='pending' then r.created_at end,
          r.reviewed_at desc nulls last,r.id limit 30;
end;
$$;

create function public.operator_review_brand_partnership(p_id uuid,p_status text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid()) then
  raise exception 'Operator access required' using errcode='42501';
 end if;
 if p_status is null or p_status not in ('accepted','declined') then
  raise exception 'Invalid decision' using errcode='22023';
 end if;
 update public.brand_partnership_requests
 set status=p_status,reviewed_at=now(),reviewed_by=auth.uid()
 where id=p_id and status='pending';
 return found;
end;
$$;
revoke all on function public.operator_brand_partnerships(text),public.operator_review_brand_partnership(uuid,text) from public,anon;
grant execute on function public.operator_brand_partnerships(text),public.operator_review_brand_partnership(uuid,text) to authenticated;
notify pgrst,'reload schema';
