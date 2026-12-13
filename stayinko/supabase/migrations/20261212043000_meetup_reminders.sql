alter table public.member_alerts drop constraint member_alerts_kind_check,
 add constraint member_alerts_kind_check check(kind in (
  'message','reservation_requested','reservation_accepted','reservation_declined','reservation_cancelled',
  'post_like','post_reply','member_follow','meetup_approved','meetup_reminder'
 ));
alter table public.member_alert_mutes drop constraint member_alert_mutes_kind_check,
 add constraint member_alert_mutes_kind_check check(kind in (
  'post_like','post_reply','member_follow','meetup_approved','meetup_reminder'
 ));

create function public.refresh_my_meetup_reminders()
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if actor is null then raise exception 'Sign-in required' using errcode='42501'; end if;
 delete from public.member_alerts a
 where a.recipient_id=actor and a.kind='meetup_reminder' and not exists(
   select 1 from stayinko_private.meetup_rsvps r join public.meetup_events e on e.id=r.event_id
   where r.member_id=actor and e.id::text=a.activity_key
    and e.completed_at is null and e.starts_at>now() and e.starts_at<=now()+interval '24 hours'
 );
 if exists(select 1 from public.member_alert_mutes where member_id=actor and kind='meetup_reminder') then
  return;
 end if;
 insert into public.member_alerts(recipient_id,kind,target_id,title,activity_key)
 select actor,'meetup_reminder',e.meetup_id,e.title,e.id::text
 from stayinko_private.meetup_rsvps r join public.meetup_events e on e.id=r.event_id
 where r.member_id=actor and e.completed_at is null and e.starts_at>now() and e.starts_at<=now()+interval '24 hours'
 for key share of r
 on conflict(recipient_id,kind,activity_key) do nothing;
end;
$$;
revoke all on function public.refresh_my_meetup_reminders() from public,anon;
grant execute on function public.refresh_my_meetup_reminders() to authenticated;

create function stayinko_private.remove_cancelled_meetup_reminder()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from public.member_alerts where recipient_id=old.member_id and kind='meetup_reminder' and activity_key=old.event_id::text;
 return old;
end;
$$;
revoke all on function stayinko_private.remove_cancelled_meetup_reminder() from public,anon,authenticated;
create trigger remove_cancelled_meetup_reminder after delete on stayinko_private.meetup_rsvps
 for each row execute function stayinko_private.remove_cancelled_meetup_reminder();
notify pgrst,'reload schema';
