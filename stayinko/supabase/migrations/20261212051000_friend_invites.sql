create table stayinko_private.friend_invite_codes (
 member_id uuid primary key references auth.users(id) on delete cascade,
 code uuid not null unique default gen_random_uuid(),
 created_at timestamptz not null default now()
);
create table stayinko_private.friend_referrals (
 invitee_id uuid primary key references auth.users(id) on delete cascade,
 inviter_id uuid not null references auth.users(id) on delete cascade,
 accepted_at timestamptz not null default now(),
 check(invitee_id<>inviter_id)
);
create index friend_referrals_inviter on stayinko_private.friend_referrals(inviter_id);
alter table stayinko_private.friend_invite_codes enable row level security;
alter table stayinko_private.friend_referrals enable row level security;
revoke all on stayinko_private.friend_invite_codes,stayinko_private.friend_referrals from public,anon,authenticated;

create function public.my_friend_invite()
returns table(code uuid,accepted_count bigint)
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if not exists(select 1 from auth.users u where u.id=actor and u.email_confirmed_at is not null) then
  raise exception 'Confirm your email first' using errcode='42501';
 end if;
 insert into stayinko_private.friend_invite_codes(member_id) values(actor)
 on conflict(member_id) do nothing;
 return query select c.code,(select count(*) from stayinko_private.friend_referrals r where r.inviter_id=actor)
 from stayinko_private.friend_invite_codes c where c.member_id=actor;
end;
$$;

create function public.accept_friend_invite(p_code uuid)
returns text language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); inviter uuid; existing uuid;
begin
 if not exists(select 1 from auth.users u where u.id=actor and u.email_confirmed_at is not null) then
  raise exception 'Confirm your email first' using errcode='42501';
 end if;
 select member_id into inviter from stayinko_private.friend_invite_codes where code=p_code;
 if not found or inviter=actor or stayinko_private.members_are_blocked(actor,inviter) then return 'unavailable'; end if;
 select inviter_id into existing from stayinko_private.friend_referrals where invitee_id=actor;
 if found then return case when existing=inviter then 'accepted' else 'already_linked' end; end if;
 if not exists(select 1 from auth.users u where u.id=actor and u.created_at>=now()-interval '7 days') then
  return 'window_closed';
 end if;
 insert into stayinko_private.friend_referrals(invitee_id,inviter_id) values(actor,inviter)
 on conflict(invitee_id) do nothing;
 select inviter_id into existing from stayinko_private.friend_referrals where invitee_id=actor;
 return case when existing=inviter then 'accepted' else 'already_linked' end;
end;
$$;

revoke all on function public.my_friend_invite(),public.accept_friend_invite(uuid) from public,anon;
grant execute on function public.my_friend_invite(),public.accept_friend_invite(uuid) to authenticated;
notify pgrst,'reload schema';
