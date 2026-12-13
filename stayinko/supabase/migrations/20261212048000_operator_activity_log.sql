create table stayinko_private.operator_activity_log (
 id uuid primary key default gen_random_uuid(),
 operator_id uuid references auth.users(id) on delete set null,
 action text not null check(action in('report_decision','listing_approval','help_status','account_deletion')),
 reference_id uuid not null,
 outcome text not null check(outcome in('dismissed','hidden','approved','accepted','completed')),
 occurred_at timestamptz not null default now()
);
create index operator_activity_log_order on stayinko_private.operator_activity_log(occurred_at desc,id desc);
alter table stayinko_private.operator_activity_log enable row level security;
revoke all on stayinko_private.operator_activity_log from public,anon,authenticated;

insert into stayinko_private.operator_activity_log(operator_id,action,reference_id,outcome,occurred_at)
select reviewer_id,'report_decision',id,decision,reviewed_at
 from stayinko_private.content_reports where reviewed_at is not null and decision in ('dismissed','hidden')
union all
select reviewed_by,'listing_approval',id,'approved',reviewed_at
 from public.housing_listings where reviewed_at is not null
union all
select operator_id,'account_deletion',id,'completed',completed_at
 from stayinko_private.account_deletion_audit;

create function stayinko_private.capture_operator_activity()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 case tg_table_name
 when 'content_reports' then
  if old.decision is distinct from new.decision and new.reviewed_at is not null then
   insert into stayinko_private.operator_activity_log(operator_id,action,reference_id,outcome,occurred_at)
   values(new.reviewer_id,'report_decision',new.id,new.decision,new.reviewed_at);
  end if;
 when 'housing_listings' then
  if old.reviewed_at is distinct from new.reviewed_at and new.reviewed_at is not null then
   insert into stayinko_private.operator_activity_log(operator_id,action,reference_id,outcome,occurred_at)
   values(new.reviewed_by,'listing_approval',new.id,'approved',new.reviewed_at);
  end if;
 when 'help_requests' then
  if old.status is distinct from new.status and new.status in ('accepted','completed') then
   insert into stayinko_private.operator_activity_log(operator_id,action,reference_id,outcome)
   values(auth.uid(),'help_status',new.id,new.status);
  end if;
 when 'account_deletion_audit' then
  insert into stayinko_private.operator_activity_log(operator_id,action,reference_id,outcome,occurred_at)
  values(new.operator_id,'account_deletion',new.id,'completed',new.completed_at);
 end case;
 return new;
end;
$$;
revoke all on function stayinko_private.capture_operator_activity() from public,anon,authenticated;
create trigger log_operator_report_decision after update of decision on stayinko_private.content_reports
 for each row execute function stayinko_private.capture_operator_activity();
create trigger log_operator_listing_approval after update of reviewed_at on public.housing_listings
 for each row execute function stayinko_private.capture_operator_activity();
create trigger log_operator_help_status after update of status on stayinko_private.help_requests
 for each row execute function stayinko_private.capture_operator_activity();
create trigger log_operator_account_deletion after insert on stayinko_private.account_deletion_audit
 for each row execute function stayinko_private.capture_operator_activity();

create function public.operator_activity_log(p_action text default null,p_before_time timestamptz default null,p_before_id uuid default null)
returns table(id uuid,operator_id uuid,action text,reference_id uuid,outcome text,occurred_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid())
 then raise exception 'Operator access required' using errcode='42501'; end if;
 return query select l.id,l.operator_id,l.action,l.reference_id,l.outcome,l.occurred_at
 from stayinko_private.operator_activity_log l
 where (p_action is null or l.action=p_action)
 and (p_before_time is null or (l.occurred_at,l.id)<(p_before_time,p_before_id))
 order by l.occurred_at desc,l.id desc limit 50;
end;
$$;
revoke all on function public.operator_activity_log(text,timestamptz,uuid) from public,anon;
grant execute on function public.operator_activity_log(text,timestamptz,uuid) to authenticated;
notify pgrst,'reload schema';
