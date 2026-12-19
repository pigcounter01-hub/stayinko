-- 버그 헌팅: 매물·회원 신고 복구가 실제로 공개로 돌아가지 않는 문제.
-- 신고 처리(decide_content_report)에 자동 임시 숨김 복구를 연결한다.
-- - 자동 숨김된 글·댓글은 검토 대기 신고에서 바로 공개로 복구할 수 있다.
-- - 복구하면 cleared_at을 남겨 복구 전 신고만으로 다시 자동 숨김되지 않는다.
-- - 대기 신고를 모두 반려하면 자동 숨김도 함께 풀린다.
-- - 운영자가 숨김으로 결정한 건이 남아 있으면 복구해도 공개로 돌아가지 않는다.
create schema if not exists stayinko_private;
create table if not exists stayinko_private.auto_moderation_holds (
  kind text not null check(kind in ('post','reply')),
  target_id uuid not null, held_at timestamptz, cleared_at timestamptz,
  primary key(kind,target_id)
);
alter table stayinko_private.auto_moderation_holds enable row level security;
revoke all on stayinko_private.auto_moderation_holds from public,anon,authenticated;

drop function if exists public.decide_content_report(uuid,text);
drop function if exists public.decide_content_report(uuid,text,text);
create function public.decide_content_report(p_report uuid,p_decision text,p_note text default null)
returns boolean language plpgsql security definer set search_path='' as $body$
declare
  actor uuid:=auth.uid(); report stayinko_private.content_reports%rowtype;
  auto_held boolean; other_hidden boolean; pending_left boolean;
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=actor)
 then raise exception 'Access denied' using errcode='42501'; end if;
 if p_decision is null or p_decision not in ('dismissed','hidden','restored')
 then raise exception 'Invalid decision' using errcode='22023'; end if;
 update stayinko_private.content_reports r
    set decision=p_decision,reviewer_id=actor,reviewed_at=now(),
        decision_note=nullif(btrim(coalesce(p_note,'')),'')
  where r.id=p_report
    and ((p_decision in ('dismissed','hidden') and r.decision='pending')
         or (p_decision='restored' and (r.decision='hidden'
             or (r.decision='pending' and exists(
                   select 1 from stayinko_private.auto_moderation_holds hold
                    where hold.kind=r.kind and hold.target_id=r.target_id
                      and hold.held_at is not null)))))
  returning * into report;
 if not found then return false; end if;

 select exists(select 1 from stayinko_private.auto_moderation_holds hold
                where hold.kind=report.kind and hold.target_id=report.target_id
                  and hold.held_at is not null),
        exists(select 1 from stayinko_private.content_reports other
                where other.kind=report.kind and other.target_id=report.target_id
                  and other.decision='hidden'),
        exists(select 1 from stayinko_private.content_reports other
                where other.kind=report.kind and other.target_id=report.target_id
                  and other.decision='pending')
   into auto_held,other_hidden,pending_left;

 if p_decision='hidden' then
  if report.kind='post' and to_regclass('public.community_posts') is not null then
    execute 'update public.community_posts set moderation_hidden=true where id=$1' using report.target_id;
  elsif report.kind='listing' and to_regclass('public.housing_listings') is not null then
    execute 'update public.housing_listings set moderation_hidden=true,published=false where id=$1' using report.target_id;
  elsif report.kind='member' and to_regclass('public.member_profiles') is not null then
    execute 'update public.member_profiles set moderation_hidden=true,visibility=''private'' where member_id=$1' using report.target_id;
  elsif report.kind='reply' and to_regclass('public.community_replies') is not null then
    execute 'update public.community_replies set moderation_hidden=true where id=$1' using report.target_id;
  elsif report.kind='message' then
    if to_regclass('public.member_direct_messages') is not null then
      execute 'update public.member_direct_messages set moderation_hidden=true where id=$1' using report.target_id;
    end if;
    if to_regclass('public.listing_messages') is not null then
      execute 'update public.listing_messages set moderation_hidden=true where id=$1' using report.target_id;
    end if;
  end if;
 elsif (p_decision='restored' or (p_decision='dismissed' and auto_held and not pending_left))
       and not other_hidden then
  -- 매물은 게시 상태, 프로필은 공개 범위를 운영자가 임의로 되돌리지 않는다.
  if report.kind='post' and to_regclass('public.community_posts') is not null then
    execute 'update public.community_posts set moderation_hidden=false where id=$1' using report.target_id;
  elsif report.kind='listing' and to_regclass('public.housing_listings') is not null then
    execute 'update public.housing_listings set moderation_hidden=false,published=true where id=$1' using report.target_id;
  elsif report.kind='member' and to_regclass('public.member_profiles') is not null then
    execute 'update public.member_profiles set moderation_hidden=false,visibility=''members'' where member_id=$1' using report.target_id;
  elsif report.kind='reply' and to_regclass('public.community_replies') is not null then
    execute 'update public.community_replies set moderation_hidden=false where id=$1' using report.target_id;
  elsif report.kind='message' then
    if to_regclass('public.member_direct_messages') is not null then
      execute 'update public.member_direct_messages set moderation_hidden=false where id=$1' using report.target_id;
    end if;
    if to_regclass('public.listing_messages') is not null then
      execute 'update public.listing_messages set moderation_hidden=false where id=$1' using report.target_id;
    end if;
  end if;
  if auto_held then
    update stayinko_private.auto_moderation_holds
       set held_at=null,cleared_at=now()
     where kind=report.kind and target_id=report.target_id;
  end if;
 end if;

 if to_regclass('public.member_alerts') is not null then
   if exists(select 1 from information_schema.columns
              where table_schema='public' and table_name='member_alerts'
                and column_name='activity_key') then
     execute 'insert into public.member_alerts(recipient_id,kind,target_id,title,activity_key)'
             || ' values($1,''report_result'',$2,$3,$4) on conflict do nothing'
       using report.reporter_id,report.id,
             coalesce(nullif(report.original->>'title',''),'Reported content'),
             'report:'||report.id::text||':'||p_decision||':'
               ||extract(epoch from report.reviewed_at)::bigint::text;
   else
     execute 'insert into public.member_alerts(recipient_id,kind,target_id,title)'
             || ' values($1,''report_result'',$2,$3)'
       using report.reporter_id,report.id,
             coalesce(nullif(report.original->>'title',''),'Reported content');
   end if;
 end if;
 return true;
end
$body$;
revoke all on function public.decide_content_report(uuid,text,text)
  from public,anon,authenticated;
grant execute on function public.decide_content_report(uuid,text,text) to authenticated;
notify pgrst,'reload schema';
