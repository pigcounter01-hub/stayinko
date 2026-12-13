begin;

create schema if not exists stayinko_private;
revoke all on schema stayinko_private from public, anon, authenticated;

create table stayinko_private.help_operators (
  user_id uuid primary key references auth.users(id) on delete cascade
);
create table stayinko_private.help_requests (
  id uuid primary key default gen_random_uuid(),
  service text not null check (service in ('airport','hospital','gov','translate')),
  city text not null check (city in ('Seoul','Busan','Daejeon','Gwangju')),
  preferred_date date not null,
  contact text not null,
  created_at timestamptz not null default now(),
  status text not null default 'requested' check (status in ('requested','accepted','completed'))
);
create index on stayinko_private.help_requests (contact, created_at);
alter table stayinko_private.help_operators enable row level security;
alter table stayinko_private.help_requests enable row level security;

create function public.submit_help_request(p_service text, p_city text, p_date date, p_email text, p_consent boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  email text := lower(btrim(p_email));
  today date := (now() at time zone 'Asia/Seoul')::date;
  request_id uuid;
begin
  if p_consent is distinct from true or email is null or length(email) > 254
     or email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
     or p_date is null or p_date < today or p_date > today + 90
     or p_service is null or p_service not in ('airport','hospital','gov','translate')
     or p_city is null or p_city not in ('Seoul','Busan','Daejeon','Gwangju') then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(email, 0));
  if (select count(*) from stayinko_private.help_requests
      where contact = email and created_at > now() - interval '1 day') >= 3 then
    raise exception 'Request limit reached' using errcode = 'P0001';
  end if;
  insert into stayinko_private.help_requests(service, city, preferred_date, contact)
  values (p_service, p_city, p_date, email) returning id into request_id;
  return request_id;
end;
$$;

create function public.operator_help_requests(p_before_time timestamptz default null, p_before_id uuid default null)
returns table(id uuid, service text, city text, preferred_date date, contact text, created_at timestamptz, status text)
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from stayinko_private.help_operators where user_id = auth.uid()) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  return query select r.id, r.service, r.city, r.preferred_date, r.contact, r.created_at, r.status
  from stayinko_private.help_requests r
  where p_before_time is null or (r.created_at, r.id) < (p_before_time, p_before_id)
  order by r.created_at desc, r.id desc limit 50;
end;
$$;

create function public.advance_help_request(p_id uuid, p_expected text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from stayinko_private.help_operators where user_id = auth.uid()) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  update stayinko_private.help_requests
  set status = case p_expected when 'requested' then 'accepted' when 'accepted' then 'completed' end
  where id = p_id and status = p_expected and status in ('requested','accepted');
  return found;
end;
$$;

revoke execute on function public.submit_help_request(text,text,date,text,boolean) from public, anon, authenticated;
revoke execute on function public.operator_help_requests(timestamptz,uuid) from public, anon, authenticated;
revoke execute on function public.advance_help_request(uuid,text) from public, anon, authenticated;
grant execute on function public.submit_help_request(text,text,date,text,boolean) to anon, authenticated;
grant execute on function public.operator_help_requests(timestamptz,uuid) to authenticated;
grant execute on function public.advance_help_request(uuid,text) to authenticated;

commit;
