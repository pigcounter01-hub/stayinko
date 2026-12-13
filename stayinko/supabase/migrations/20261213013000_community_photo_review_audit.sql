alter table stayinko_private.community_photo_reviews
  add column id uuid not null default gen_random_uuid() unique;

alter table stayinko_private.operator_activity_log
  drop constraint operator_activity_log_action_check,
  drop constraint operator_activity_log_outcome_check,
  add check(action in ('report_decision','listing_approval','help_status','account_deletion',
    'premium_access','housing_review','member_suspension','community_photo_review')),
  add check(outcome in ('dismissed','hidden','approved','accepted','completed',
    'granted','revoked','changes_requested','suspended','restored','rejected'));

insert into stayinko_private.operator_activity_log(operator_id,action,reference_id,outcome,occurred_at)
select reviewed_by,'community_photo_review',id,status,reviewed_at
from stayinko_private.community_photo_reviews
where reviewed_at is not null and status in ('approved','rejected');

create function stayinko_private.capture_community_photo_review()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into stayinko_private.operator_activity_log(operator_id,action,reference_id,outcome,occurred_at)
  values(new.reviewed_by,'community_photo_review',new.id,new.status,new.reviewed_at);
  return new;
end;
$$;

revoke all on function stayinko_private.capture_community_photo_review() from public,anon,authenticated;

create trigger log_community_photo_review
after update of status on stayinko_private.community_photo_reviews
for each row when (old.status='pending' and new.status in ('approved','rejected') and new.reviewed_at is not null)
execute function stayinko_private.capture_community_photo_review();
