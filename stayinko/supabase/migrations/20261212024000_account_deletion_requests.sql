create table stayinko_private.account_deletion_requests (
 member_id uuid primary key references auth.users(id) on delete cascade,
 requested_at timestamptz not null default now()
);
alter table stayinko_private.account_deletion_requests enable row level security;

create function public.set_account_deletion_request(p_requested boolean)
returns timestamptz language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid();
begin
 if actor is null then raise exception 'Sign-in required' using errcode='42501'; end if;
 if p_requested is null then raise exception 'Invalid request' using errcode='22023'; end if;
 if p_requested then
  insert into stayinko_private.account_deletion_requests(member_id) values(actor)
  on conflict(member_id) do nothing;
 else
  delete from stayinko_private.account_deletion_requests where member_id=actor;
 end if;
 return (select requested_at from stayinko_private.account_deletion_requests where member_id=actor);
end;
$$;

create function public.account_deletion_request()
returns timestamptz language sql stable security definer set search_path='' as $$
 select requested_at from stayinko_private.account_deletion_requests where member_id=auth.uid();
$$;

create function public.operator_account_deletion_requests()
returns table(member_id uuid,requested_at timestamptz)
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid()) then
  raise exception 'Access denied' using errcode='42501';
 end if;
 return query select r.member_id,r.requested_at from stayinko_private.account_deletion_requests r
 order by r.requested_at,r.member_id limit 100;
end;
$$;

revoke all on function public.set_account_deletion_request(boolean),public.account_deletion_request(),
 public.operator_account_deletion_requests() from public,anon;
grant execute on function public.set_account_deletion_request(boolean),public.account_deletion_request(),
 public.operator_account_deletion_requests() to authenticated;
notify pgrst,'reload schema';
