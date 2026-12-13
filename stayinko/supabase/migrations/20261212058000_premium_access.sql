create table stayinko_private.premium_access (
 member_id uuid primary key references auth.users(id) on delete cascade,
 valid_through date not null
);
alter table stayinko_private.premium_access enable row level security;
revoke all on stayinko_private.premium_access from public,anon,authenticated;

alter table stayinko_private.operator_activity_log
 drop constraint operator_activity_log_action_check,
 drop constraint operator_activity_log_outcome_check,
 add check(action in('report_decision','listing_approval','help_status','account_deletion','premium_access')),
 add check(outcome in('dismissed','hidden','approved','accepted','completed','granted','revoked'));

create function public.my_premium_access()
returns table(valid_through date,is_active boolean)
language sql stable security definer set search_path='' as $$
 select a.valid_through,a.valid_through >= (now() at time zone 'Asia/Seoul')::date
 from stayinko_private.premium_access a where a.member_id=auth.uid();
$$;

create function public.operator_member_premium(p_member uuid)
returns date language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid()) then
  raise exception 'Operator access required' using errcode='42501';
 end if;
 return (select a.valid_through from stayinko_private.premium_access a where a.member_id=p_member);
end;
$$;

create function public.operator_set_member_premium(p_member uuid,p_through date)
returns boolean language plpgsql security definer set search_path='' as $$
declare
 today date := (now() at time zone 'Asia/Seoul')::date;
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid()) then
  raise exception 'Operator access required' using errcode='42501';
 end if;
 if p_through is null then
  delete from stayinko_private.premium_access where member_id=p_member;
 else
  if p_through not between today and today+366 then
   raise exception 'Premium date out of range' using errcode='22023';
  end if;
  insert into stayinko_private.premium_access(member_id,valid_through)
  select u.id,p_through from auth.users u where u.id=p_member and u.email_confirmed_at is not null
  on conflict(member_id) do update set valid_through=excluded.valid_through
  where premium_access.valid_through is distinct from excluded.valid_through;
 end if;
 if not found then return false; end if;
 insert into stayinko_private.operator_activity_log(operator_id,action,reference_id,outcome)
 values(auth.uid(),'premium_access',p_member,case when p_through is null then 'revoked' else 'granted' end);
 return true;
end;
$$;

create or replace function public.latest_sponsored_post()
returns table(brand text,headline text,body text) language sql stable security definer set search_path='' as $$
 select r.brand,s.headline,s.body
 from stayinko_private.sponsored_posts s join public.brand_partnership_requests r on r.id=s.request_id
 where r.status='accepted' and s.withdrawn_at is null
 and not exists(select 1 from public.my_premium_access() p where p.is_active)
 order by s.published_at desc,s.request_id limit 1;
$$;

revoke all on function public.my_premium_access(),public.operator_member_premium(uuid),public.operator_set_member_premium(uuid,date) from public,anon;
grant execute on function public.my_premium_access(),public.operator_member_premium(uuid),public.operator_set_member_premium(uuid,date) to authenticated;
notify pgrst,'reload schema';
