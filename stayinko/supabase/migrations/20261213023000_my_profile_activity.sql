begin;

alter table public.member_profiles
  add column origin_city text not null default '' check (length(origin_city)<=60),
  add column affiliation text not null default '' check (length(affiliation)<=100),
  add column spoken_languages text not null default '' check (length(spoken_languages)<=100),
  add column email_verified boolean not null default false;
grant insert(origin_city,affiliation,spoken_languages), update(origin_city,affiliation,spoken_languages)
  on public.member_profiles to authenticated;

create function stayinko_private.sync_profile_email_verification()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if TG_TABLE_SCHEMA='auth' then
    update public.member_profiles set email_verified=(new.email_confirmed_at is not null)
    where member_id=new.id;
  else
    new.email_verified := exists (
      select from auth.users where id=new.member_id and email_confirmed_at is not null
    );
  end if;
  return new;
end;
$$;
revoke all on function stayinko_private.sync_profile_email_verification() from public,anon,authenticated;
create trigger profile_email_on_insert before insert on public.member_profiles
for each row execute function stayinko_private.sync_profile_email_verification();
create trigger profile_email_on_confirmation after update of email_confirmed_at on auth.users
for each row execute function stayinko_private.sync_profile_email_verification();
update public.member_profiles p set email_verified=true
where exists (select from auth.users u where u.id=p.member_id and u.email_confirmed_at is not null);

create table public.member_message_reads (
  member_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  channel text not null check (channel in ('direct','housing')),
  message_id uuid not null,
  primary key(member_id,channel,message_id)
);
alter table public.member_message_reads enable row level security;
revoke all on public.member_message_reads from public,anon,authenticated;
grant select,insert(channel,message_id) on public.member_message_reads to authenticated;
create policy "Read own message receipts" on public.member_message_reads for select to authenticated
using (member_id=(select auth.uid()));
create policy "Record visible received messages" on public.member_message_reads for insert to authenticated
with check (member_id=(select auth.uid()) and (
  (channel='direct' and exists (select from public.member_direct_messages m where m.id=message_id and m.sender_id<>member_id))
  or (channel='housing' and exists (select from public.listing_messages m where m.id=message_id and m.sender_id<>member_id))
));

create function public.my_unread_messages()
returns jsonb language sql stable security invoker set search_path='' as $$
select jsonb_build_object(
  'direct',(select count(*) from public.member_direct_messages m
    where m.sender_id<>auth.uid() and not exists
    (select from public.member_message_reads r where r.channel='direct' and r.message_id=m.id)),
  'housing',(select count(*) from public.listing_messages m
    where m.sender_id<>auth.uid() and not exists
    (select from public.member_message_reads r where r.channel='housing' and r.message_id=m.id))
);
$$;
revoke all on function public.my_unread_messages() from public,anon,authenticated;
grant execute on function public.my_unread_messages() to authenticated;

alter table stayinko_private.help_requests drop constraint help_requests_status_check,
  add constraint help_requests_status_check check (status in ('requested','accepted','completed','cancelled'));

alter table stayinko_private.operator_activity_log drop constraint operator_activity_log_outcome_check,
  add constraint operator_activity_log_outcome_check check
    (outcome in ('dismissed','hidden','approved','accepted','completed','granted','revoked','changes_requested','suspended','restored','rejected','cancelled'));

create function public.cancel_operator_help_request(p_id uuid,p_expected text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if not exists (select from stayinko_private.help_operators where user_id=auth.uid()) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  update stayinko_private.help_requests set status='cancelled'
  where id=p_id and status=p_expected and status in ('requested','accepted');
  if not found then return false; end if;
  insert into stayinko_private.operator_activity_log(operator_id,action,reference_id,outcome)
  values (auth.uid(),'help_status',p_id,'cancelled');
  return true;
end;
$$;
revoke all on function public.cancel_operator_help_request(uuid,text) from public,anon,authenticated;
grant execute on function public.cancel_operator_help_request(uuid,text) to authenticated;

notify pgrst,'reload schema';
commit;
