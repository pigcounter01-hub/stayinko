alter table public.member_alerts drop constraint member_alerts_kind_check,
 add constraint member_alerts_kind_check check(kind in (
  'message','reservation_requested','reservation_accepted','reservation_declined','reservation_cancelled',
  'post_like','post_reply','member_follow','meetup_approved'
 )),
 add column activity_key text,
 add constraint member_alerts_unique_activity unique(recipient_id,kind,activity_key);

create table public.member_alert_mutes (
 member_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 kind text not null check(kind in('post_like','post_reply','member_follow','meetup_approved')),
 primary key(member_id,kind)
);
alter table public.member_alert_mutes enable row level security;
revoke all on public.member_alert_mutes from public,anon,authenticated;
grant select,delete on public.member_alert_mutes to authenticated;
grant insert(kind) on public.member_alert_mutes to authenticated;
create policy "Members manage their own alert preferences" on public.member_alert_mutes for all to authenticated
 using(member_id=(select auth.uid())) with check(member_id=(select auth.uid()));

create function public.set_member_alert_mute(p_kind text,p_muted boolean)
returns void language plpgsql security invoker set search_path='' as $$
begin
 if auth.uid() is null or p_muted is null then raise exception 'Invalid notification preference' using errcode='42501'; end if;
 if p_muted then
  insert into public.member_alert_mutes(kind) values(p_kind) on conflict do nothing;
 else
  delete from public.member_alert_mutes where member_id=auth.uid() and kind=p_kind;
 end if;
end;
$$;
revoke all on function public.set_member_alert_mute(text,boolean) from public,anon;
grant execute on function public.set_member_alert_mute(text,boolean) to authenticated;

create function stayinko_private.push_activity_alert(p_recipient uuid,p_actor uuid,p_kind text,p_target uuid,p_title text,p_key text)
returns void language sql security definer set search_path='' as $$
 insert into public.member_alerts(recipient_id,kind,target_id,title,activity_key)
 select p_recipient,p_kind,p_target,p_title,p_key
 where p_recipient is not null and p_recipient is distinct from p_actor
   and not exists(select 1 from public.member_alert_mutes where member_id=p_recipient and kind=p_kind)
 on conflict(recipient_id,kind,activity_key) do nothing;
$$;

create function stayinko_private.notify_community_activity()
returns trigger language plpgsql security definer set search_path='' as $$
declare post public.community_posts%rowtype; parent_author uuid;
begin
 select * into post from public.community_posts where id=new.post_id and not moderation_hidden;
 if not found then return new; end if;
 if tg_table_name='community_likes' then
  perform stayinko_private.push_activity_alert(post.author_id,new.user_id,'post_like',post.id,
    coalesce(nullif(post.subject,''),'Community post'),post.id::text||':'||new.user_id::text);
 else
  perform stayinko_private.push_activity_alert(post.author_id,new.author_id,'post_reply',post.id,
    coalesce(nullif(post.subject,''),'Community post'),new.id::text);
  if new.parent_id is not null then
   select author_id into parent_author from public.community_replies where id=new.parent_id;
   perform stayinko_private.push_activity_alert(parent_author,new.author_id,'post_reply',post.id,
     coalesce(nullif(post.subject,''),'Community post'),new.id::text);
  end if;
 end if;
 return new;
end;
$$;

create function stayinko_private.notify_member_follow()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform stayinko_private.push_activity_alert(new.followed_id,new.follower_id,'member_follow',new.followed_id,
   'Someone followed your profile',new.follower_id::text);
 return new;
end;
$$;

create function stayinko_private.notify_meetup_approval()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.status='pending' and new.status='accepted' then
  perform stayinko_private.push_activity_alert(new.member_id,auth.uid(),'meetup_approved',new.meetup_id,
   (select title from public.meetups where id=new.meetup_id),
   new.meetup_id::text||':'||extract(epoch from new.requested_at)::text);
 end if;
 return new;
end;
$$;

revoke all on function stayinko_private.push_activity_alert(uuid,uuid,text,uuid,text,text),
 stayinko_private.notify_community_activity(),stayinko_private.notify_member_follow(),
 stayinko_private.notify_meetup_approval() from public,anon,authenticated;
create trigger community_like_activity_alert after insert on stayinko_private.community_likes
 for each row execute function stayinko_private.notify_community_activity();
create trigger community_reply_activity_alert after insert on public.community_replies
 for each row execute function stayinko_private.notify_community_activity();
create trigger member_follow_activity_alert after insert on public.member_follows
 for each row execute function stayinko_private.notify_member_follow();
create trigger meetup_approval_activity_alert after update of status on public.meetup_memberships
 for each row execute function stayinko_private.notify_meetup_approval();
notify pgrst,'reload schema';
