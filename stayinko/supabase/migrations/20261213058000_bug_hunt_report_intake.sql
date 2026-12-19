-- 버그 헌팅: 비공개 방 글·댓글 신고로 제목이 새는 문제, DM 신고 제목.
create schema if not exists stayinko_private;
create or replace function public.submit_content_report(p_kind text,p_target uuid,p_reason text)
returns boolean language plpgsql security definer set search_path='' as $body$
declare actor uuid:=auth.uid(); snapshot jsonb;
begin
 if actor is null then raise exception 'Sign-in required' using errcode='42501'; end if;
 if p_reason is null or p_reason not in ('spam','misleading','fake_room','prepayment','harassment','privacy','other')
 then raise exception 'Invalid reason' using errcode='22023'; end if;
 if p_kind='post' and to_regclass('public.community_posts') is not null then
   execute 'select jsonb_build_object(''title'',p.subject,''body'',p.body,''category'',p.category,'
           || '''media'',p.media,''author_id'',p.author_id,''post_details'',p.post_details)'
           || ' from public.community_posts p where p.id=$1 and not p.moderation_hidden'
           || ' and p.author_id<>$2'
           || ' and (coalesce(p.post_details->>''kind'','''')<>''room'''
           || '      or (p.review_status=''approved'' and p.room_reconfirmed_at > now() - interval ''14 days''))'
     into snapshot using p_target,actor;
 elsif p_kind='listing' and to_regclass('public.housing_listings') is not null then
   execute 'select jsonb_build_object(''title'',h.name,''body'',h.description,''city'',h.city,'
           || '''price'',h.price,''deposit'',h.deposit,''photos'',h.photo_paths,''author_id'',h.owner_id)'
           || ' from public.housing_listings h where h.id=$1 and h.published and not h.moderation_hidden'
           || ' and h.owner_id<>$2'
     into snapshot using p_target,actor;
 elsif p_kind='member' and to_regclass('public.member_profiles') is not null then
   execute 'select jsonb_build_object(''title'',p.nickname,''body'',p.bio,''city'',p.city,'
           || '''country'',p.country,''photo_path'',p.photo_path)'
           || ' from public.member_profiles p where p.member_id=$1 and p.member_id<>$2'
           || ' and not p.moderation_hidden and p.visibility in (''members'',''public'')'
     into snapshot using p_target,actor;
 elsif p_kind='reply' and to_regclass('public.community_replies') is not null then
   execute 'select jsonb_build_object(''title'',p.subject,''body'',r.body,''post_id'',r.post_id,'
           || '''author_id'',r.author_id)'
           || ' from public.community_replies r join public.community_posts p on p.id=r.post_id'
           || ' where r.id=$1 and r.author_id<>$2 and not r.moderation_hidden'
           || ' and not p.moderation_hidden'
           || ' and (coalesce(p.post_details->>''kind'','''')<>''room'''
           || '      or (p.review_status=''approved'' and p.room_reconfirmed_at > now() - interval ''14 days''))'
     into snapshot using p_target,actor;
 elsif p_kind='message' then
   if to_regclass('public.member_direct_messages') is not null then
     execute 'select jsonb_build_object(''title'',case when m.sender_id=t.member_a then t.nickname_a else t.nickname_b end,''body'',m.body,'
             || '''source'',''direct'',''thread_id'',m.thread_id,''author_id'',m.sender_id)'
             || ' from public.member_direct_messages m'
             || ' join public.member_direct_threads t on t.id=m.thread_id'
             || ' where m.id=$1 and m.sender_id<>$2 and $2 in (t.member_a,t.member_b)'
             || ' and not m.moderation_hidden'
       into snapshot using p_target,actor;
   end if;
   if snapshot is null and to_regclass('public.listing_messages') is not null then
     execute 'select jsonb_build_object(''title'',c.listing_title,''body'',m.body,'
             || '''source'',''listing'',''thread_id'',m.conversation_id,''author_id'',m.sender_id)'
             || ' from public.listing_messages m'
             || ' join public.listing_conversations c on c.id=m.conversation_id'
             || ' where m.id=$1 and m.sender_id<>$2 and $2 in (c.guest_id,c.host_id)'
             || ' and not m.moderation_hidden'
       into snapshot using p_target,actor;
   end if;
 end if;
 if snapshot is null then raise exception 'Content unavailable' using errcode='22023'; end if;
 insert into stayinko_private.content_reports(reporter_id,kind,target_id,reason,original)
 values(actor,p_kind,p_target,p_reason,snapshot) on conflict(reporter_id,kind,target_id) do nothing;
 return found;
end
$body$;
revoke all on function public.submit_content_report(text,uuid,text) from public,anon,authenticated;
grant execute on function public.submit_content_report(text,uuid,text) to authenticated;

notify pgrst,'reload schema';
