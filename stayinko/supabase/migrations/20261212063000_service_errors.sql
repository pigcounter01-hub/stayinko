create table stayinko_private.service_error_counts (
 bucket_at timestamptz not null,
 operation text not null check(operation in ('login','post_create','housing_create')),
 status smallint not null check(status=0 or status between 500 and 599),
 occurrences integer not null default 1 check(occurrences between 1 and 1000),
 primary key(bucket_at,operation,status)
);
alter table stayinko_private.service_error_counts enable row level security;
revoke all on stayinko_private.service_error_counts from public,anon,authenticated;

create function public.record_service_error(p_operation text,p_status smallint)
returns void language plpgsql security definer set search_path='' as $$
begin
 if p_operation is null or p_status is null or p_operation not in ('login','post_create','housing_create')
  or (p_status<>0 and p_status not between 500 and 599) then
  raise exception 'Invalid service error event' using errcode='22023';
 end if;
 if p_operation<>'login' and auth.uid() is null then
  raise exception 'Sign-in required' using errcode='42501';
 end if;
 delete from stayinko_private.service_error_counts where bucket_at < now()-interval '30 days';
 insert into stayinko_private.service_error_counts(bucket_at,operation,status)
 values(date_trunc('minute',now()),p_operation,p_status)
 on conflict(bucket_at,operation,status) do update
 set occurrences=service_error_counts.occurrences+1
 where service_error_counts.occurrences<1000;
end;
$$;

create function public.operator_service_errors()
returns table(bucket_at timestamptz,operation text,status smallint,occurrences integer)
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid()) then
  raise exception 'Operator access required' using errcode='42501';
 end if;
 return query select e.bucket_at,e.operation,e.status,e.occurrences from stayinko_private.service_error_counts e
 where e.bucket_at >= now()-interval '30 days'
 order by e.bucket_at desc,e.operation,e.status limit 50;
end;
$$;
revoke all on function public.record_service_error(text,smallint),public.operator_service_errors() from public,anon,authenticated;
grant execute on function public.record_service_error(text,smallint) to anon,authenticated;
grant execute on function public.operator_service_errors() to authenticated;
notify pgrst,'reload schema';
