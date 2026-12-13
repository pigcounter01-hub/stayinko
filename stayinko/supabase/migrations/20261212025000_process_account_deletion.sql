create table stayinko_private.account_deletion_audit (
 id uuid primary key default gen_random_uuid(),
 requested_at timestamptz not null,
 completed_at timestamptz not null default now(),
 operator_id uuid references auth.users(id) on delete set null
);
alter table stayinko_private.account_deletion_audit enable row level security;
revoke all on stayinko_private.account_deletion_audit from public,anon,authenticated;

create function public.operator_complete_account_deletion(p_member uuid,p_requested_at timestamptz)
returns text language plpgsql security definer set search_path='' as $$
declare operator_id uuid := auth.uid();
declare contact_email text;
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=operator_id) then
  raise exception 'Access denied' using errcode='42501';
 end if;
 if not exists (
  select 1 from stayinko_private.account_deletion_requests
  where member_id=p_member and requested_at=p_requested_at for update
 ) then return 'request_unavailable'; end if;
 select lower(btrim(email)) into contact_email from auth.users where id=p_member for update;
 if not found then return 'request_unavailable'; end if;
 if exists(select 1 from stayinko_private.help_operators where user_id=p_member)
   or exists(select 1 from public.listing_reservations where p_member in(guest_id,host_id))
   or exists(select 1 from stayinko_private.content_reports where reporter_id=p_member)
   or exists(select 1 from stayinko_private.help_requests where lower(btrim(contact))=contact_email)
   or exists(select 1 from stayinko_private.housing_inquiries where lower(btrim(contact))=contact_email)
 then return 'retained_records'; end if;
 if exists(select 1 from storage.objects where (storage.foldername(name))[1]=p_member::text) then
  return 'storage_review_required';
 end if;

 delete from auth.users where id=p_member;
 insert into stayinko_private.account_deletion_audit(requested_at,operator_id) values(p_requested_at,operator_id);
 return 'completed';
exception when foreign_key_violation then
 return 'retained_records';
end;
$$;

revoke all on function public.operator_complete_account_deletion(uuid,timestamptz) from public,anon;
grant execute on function public.operator_complete_account_deletion(uuid,timestamptz) to authenticated;
notify pgrst,'reload schema';
