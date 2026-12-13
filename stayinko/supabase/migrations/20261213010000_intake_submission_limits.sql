create or replace function public.submit_help_request(p_service text, p_city text, p_date date, p_email text, p_consent boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  email text := lower(btrim(p_email));
  today date := (now() at time zone 'Asia/Seoul')::date;
  request_id uuid;
  daily_count bigint;
  recent_count bigint;
begin
  if p_consent is distinct from true or email is null or length(email) > 254
     or email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
     or p_date is null or p_date < today or p_date > today + 90
     or p_service is null or p_service not in ('airport','hospital','gov','translate')
     or p_city is null or p_city not in ('Seoul','Busan','Daejeon','Gwangju') then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(email, 0));
  select count(*),count(*) filter(where r.created_at > now()-interval '15 minutes')
  into daily_count,recent_count
  from stayinko_private.help_requests r
  where r.contact=email and r.created_at > now()-interval '24 hours';

  if daily_count >= 3 then
    raise exception 'Daily submission limit reached' using errcode='PT429',detail='daily_limit';
  end if;
  if recent_count >= 2 then
    raise exception 'Short submission limit reached' using errcode='PT429',detail='short_limit';
  end if;
  insert into stayinko_private.help_requests(service, city, preferred_date, contact)
  values (p_service, p_city, p_date, email) returning id into request_id;
  return request_id;
end;
$$;

create or replace function public.submit_housing_inquiry(p_area text,p_move_in date,p_months integer,p_budget integer,p_email text,p_consent boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare contact_email text := lower(btrim(p_email));
  today date := (now() at time zone 'Asia/Seoul')::date;
  reference uuid;
  daily_count bigint;
  recent_count bigint;
begin
  if p_area is null or p_area not in ('Sinchon','Ewha','Hongdae')
    or p_move_in is null or p_move_in not between today and today + 365
    or p_months is null or p_months not between 1 and 6
    or p_budget is null or p_budget not between 1 and 100000000
    or p_consent is distinct from true or contact_email is null
    or length(contact_email) > 254 or contact_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
  then raise exception 'Invalid inquiry' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(contact_email, 617));
  select count(*),count(*) filter(where r.created_at > now()-interval '15 minutes')
  into daily_count,recent_count
  from stayinko_private.housing_inquiries r
  where r.contact=contact_email and r.created_at > now()-interval '24 hours';

  if daily_count >= 3 then
    raise exception 'Daily submission limit reached' using errcode='PT429',detail='daily_limit';
  end if;
  if recent_count >= 2 then
    raise exception 'Short submission limit reached' using errcode='PT429',detail='short_limit';
  end if;
  insert into stayinko_private.housing_inquiries(area,move_in,months,budget,contact)
    values(p_area,p_move_in,p_months,p_budget,contact_email) returning id into reference;
  return reference;
end;
$$;

notify pgrst,'reload schema';
