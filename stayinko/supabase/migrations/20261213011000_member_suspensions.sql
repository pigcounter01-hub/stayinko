create table stayinko_private.member_suspensions (
 member_id uuid primary key references auth.users(id) on delete cascade,
 reason text not null check(char_length(btrim(reason)) between 5 and 500),
 ends_at timestamptz not null
);
alter table stayinko_private.member_suspensions enable row level security;
revoke all on stayinko_private.member_suspensions from public,anon,authenticated;

alter table stayinko_private.operator_activity_log
 drop constraint operator_activity_log_action_check,
 drop constraint operator_activity_log_outcome_check,
 add check(action in('report_decision','listing_approval','help_status','account_deletion','premium_access','housing_review','member_suspension')),
 add check(outcome in('dismissed','hidden','approved','accepted','completed','granted','revoked','changes_requested','suspended','restored'));

create function public.operator_member_suspension(p_member uuid)
returns table(reason text,ends_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid()) then
  raise exception 'Operator access required' using errcode='42501';
 end if;
 return query select s.reason,s.ends_at from stayinko_private.member_suspensions s
 where s.member_id=p_member and s.ends_at>now();
end;
$$;

create function public.operator_set_member_suspension(p_member uuid,p_through date,p_reason text)
returns boolean language plpgsql security definer set search_path='' as $$
declare
 today date := (now() at time zone 'Asia/Seoul')::date;
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid()) then
  raise exception 'Operator access required' using errcode='42501';
 end if;
 if exists(select 1 from stayinko_private.help_operators where user_id=p_member) then
  raise exception 'Operator accounts cannot be suspended' using errcode='22023';
 end if;
 if p_through is null then
  delete from stayinko_private.member_suspensions where member_id=p_member and ends_at>now();
 else
  if p_through not between today and today+366 or coalesce(char_length(btrim(p_reason)),0) not between 5 and 500 then
   raise exception 'Invalid reason or end date' using errcode='22023';
  end if;
  insert into stayinko_private.member_suspensions(member_id,reason,ends_at)
  values(p_member,btrim(p_reason),((p_through+1)::timestamp at time zone 'Asia/Seoul'))
  on conflict(member_id) do update set reason=excluded.reason,ends_at=excluded.ends_at
  where (member_suspensions.reason,member_suspensions.ends_at) is distinct from (excluded.reason,excluded.ends_at);
 end if;
 if not found then return false; end if;
 insert into stayinko_private.operator_activity_log(operator_id,action,reference_id,outcome)
 values(auth.uid(),'member_suspension',p_member,case when p_through is null then 'restored' else 'suspended' end);
 return true;
end;
$$;

create function stayinko_private.guard_suspended_member_write()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from stayinko_private.member_suspensions where member_id=auth.uid() and ends_at>now()) then
  raise exception 'Member writing is temporarily restricted' using errcode='PT423';
 end if;
 return new;
end;
$$;
revoke all on function stayinko_private.guard_suspended_member_write() from public,anon,authenticated;

create trigger guard_suspended_post before insert or update on public.community_posts
 for each row execute function stayinko_private.guard_suspended_member_write();
create trigger guard_suspended_reply before insert or update on public.community_replies
 for each row execute function stayinko_private.guard_suspended_member_write();
create trigger guard_suspended_listing_message before insert on public.listing_messages
 for each row execute function stayinko_private.guard_suspended_member_write();
create trigger guard_suspended_direct_message before insert on public.member_direct_messages
 for each row execute function stayinko_private.guard_suspended_member_write();
create trigger guard_suspended_meetup_chat before insert on public.meetup_chat_messages
 for each row execute function stayinko_private.guard_suspended_member_write();
create trigger guard_suspended_meetup_post before insert or update on public.meetup_board_posts
 for each row execute function stayinko_private.guard_suspended_member_write();

revoke all on function public.operator_member_suspension(uuid),public.operator_set_member_suspension(uuid,date,text) from public,anon;
grant execute on function public.operator_member_suspension(uuid),public.operator_set_member_suspension(uuid,date,text) to authenticated;
notify pgrst,'reload schema';
