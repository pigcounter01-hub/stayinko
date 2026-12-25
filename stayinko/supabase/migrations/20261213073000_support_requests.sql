begin;

create schema if not exists stayinko_private;
revoke all on schema stayinko_private from public, anon, authenticated;

create table if not exists stayinko_private.support_requests (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('inquiry','error')),
  message text not null check (char_length(message) between 10 and 2000),
  contact text not null,
  created_at timestamptz not null default now(),
  status text not null default 'requested' check (status in ('requested','accepted','completed'))
);
create index if not exists support_requests_member_created_idx
  on stayinko_private.support_requests (member_id, created_at);
alter table stayinko_private.support_requests enable row level security;

create or replace function public.submit_support_request(p_kind text, p_message text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  member uuid := auth.uid();
  body text := btrim(p_message);
  email text;
  request_id uuid;
begin
  if member is null then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('inquiry','error')
     or body is null or char_length(body) < 10 or char_length(body) > 2000 then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(member::text, 0));
  if (select count(*) from stayinko_private.support_requests
      where member_id = member and created_at > now() - interval '1 day') >= 5 then
    raise exception 'Request limit reached' using errcode = 'P0001';
  end if;
  select u.email into email from auth.users u where u.id = member;
  insert into stayinko_private.support_requests(member_id, kind, message, contact)
  values (member, p_kind, body, coalesce(email, ''))
  returning id into request_id;
  return request_id;
end;
$$;

create or replace function public.operator_support_requests()
returns table(id uuid, kind text, message text, contact text, created_at timestamptz, status text)
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from stayinko_private.help_operators where user_id = auth.uid()) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  return query select r.id, r.kind, r.message, r.contact, r.created_at, r.status
  from stayinko_private.support_requests r
  order by r.created_at desc, r.id desc limit 50;
end;
$$;

create or replace function public.advance_support_request(p_id uuid, p_expected text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from stayinko_private.help_operators where user_id = auth.uid()) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  update stayinko_private.support_requests
  set status = case p_expected when 'requested' then 'accepted' when 'accepted' then 'completed' end
  where id = p_id and status = p_expected and status in ('requested','accepted');
  return found;
end;
$$;

revoke execute on function public.submit_support_request(text,text) from public, anon, authenticated;
revoke execute on function public.operator_support_requests() from public, anon, authenticated;
revoke execute on function public.advance_support_request(uuid,text) from public, anon, authenticated;
grant execute on function public.submit_support_request(text,text) to authenticated;
grant execute on function public.operator_support_requests() to authenticated;
grant execute on function public.advance_support_request(uuid,text) to authenticated;

commit;
