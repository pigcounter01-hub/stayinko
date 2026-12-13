create table stayinko_private.housing_inquiries (
  id uuid primary key default gen_random_uuid(),
  area text not null check (area in ('Sinchon','Ewha','Hongdae')),
  move_in date not null,
  months integer not null check (months between 1 and 6),
  budget integer not null check (budget between 1 and 100000000),
  contact text not null,
  created_at timestamptz not null default now()
);
alter table stayinko_private.housing_inquiries enable row level security;
revoke all on stayinko_private.housing_inquiries from public, anon, authenticated;
create index on stayinko_private.housing_inquiries (contact, created_at);
create index on stayinko_private.housing_inquiries (created_at desc, id desc);

create function public.submit_housing_inquiry(p_area text,p_move_in date,p_months integer,p_budget integer,p_email text,p_consent boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare contact_email text := lower(btrim(p_email));
  today date := (now() at time zone 'Asia/Seoul')::date;
  reference uuid;
begin
  if p_area is null or p_area not in ('Sinchon','Ewha','Hongdae')
    or p_move_in is null or p_move_in not between today and today + 365
    or p_months is null or p_months not between 1 and 6
    or p_budget is null or p_budget not between 1 and 100000000
    or p_consent is distinct from true or contact_email is null
    or length(contact_email) > 254 or contact_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
  then raise exception 'Invalid inquiry' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(contact_email, 617));
  if (select count(*) from stayinko_private.housing_inquiries where contact=contact_email
      and created_at > now()-interval '1 day') >= 3
  then raise exception 'Inquiry limit reached' using errcode='P0001'; end if;
  insert into stayinko_private.housing_inquiries(area,move_in,months,budget,contact)
    values(p_area,p_move_in,p_months,p_budget,contact_email) returning id into reference;
  return reference;
end;
$$;

create function public.operator_housing_inquiries(p_before_time timestamptz default null,p_before_id uuid default null)
returns table(id uuid,area text,move_in date,months integer,budget integer,contact text,created_at timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid())
  then raise exception 'Access denied' using errcode='42501'; end if;
  return query select h.id,h.area,h.move_in,h.months,h.budget,h.contact,h.created_at
  from stayinko_private.housing_inquiries h
  where p_before_time is null or (h.created_at,h.id)<(p_before_time,p_before_id)
  order by h.created_at desc,h.id desc limit 50;
end;
$$;
revoke all on function public.submit_housing_inquiry(text,date,integer,integer,text,boolean) from public,anon,authenticated;
revoke all on function public.operator_housing_inquiries(timestamptz,uuid) from public,anon,authenticated;
grant execute on function public.submit_housing_inquiry(text,date,integer,integer,text,boolean) to anon,authenticated;
grant execute on function public.operator_housing_inquiries(timestamptz,uuid) to authenticated;
notify pgrst, 'reload schema';
