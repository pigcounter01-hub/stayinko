begin;

create or replace function public.help_request_status(p_reference uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select status
  from stayinko_private.help_requests
  where id = p_reference;
$$;

revoke all on function public.help_request_status(uuid) from public, anon, authenticated;
grant execute on function public.help_request_status(uuid) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
