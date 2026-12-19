-- 목록 더보기: 회원 대화 목록에 p_limit/p_offset을 추가한다.
-- 기본값이라 기존 호출은 그대로 동작한다. 차단 검사는 063000과 같다.
-- 적용 순서: DB 먼저, 프런트 나중. 전제 테이블이 없으면 건너뛴다.

do $$
begin
  if to_regclass('public.member_direct_threads') is null
     or to_regclass('public.member_profiles') is null
     or to_regclass('public.member_blocks') is null then
    return;
  end if;
  create schema if not exists stayinko_private;
  create table if not exists stayinko_private.listing_message_blocks (
    blocker_id uuid not null, blocked_id uuid not null,
    primary key(blocker_id,blocked_id), check(blocker_id<>blocked_id));
  alter table stayinko_private.listing_message_blocks enable row level security;
  revoke all on stayinko_private.listing_message_blocks
    from public,anon,authenticated;
  execute $fn$
    create or replace function stayinko_private.message_blocked(p_a uuid,p_b uuid)
    returns boolean language sql stable security definer set search_path='' as $body$
     select p_a is not null and p_b is not null and (
       exists(select 1 from public.member_blocks
        where (blocker_id=p_a and blocked_id=p_b)
           or (blocker_id=p_b and blocked_id=p_a))
       or exists(select 1 from stayinko_private.listing_message_blocks
        where (blocker_id=p_a and blocked_id=p_b)
           or (blocker_id=p_b and blocked_id=p_a)));
    $body$;
    revoke all on function stayinko_private.message_blocked(uuid,uuid)
      from public,anon,authenticated;
    drop function if exists public.my_member_direct_threads(uuid);
    drop function if exists public.my_member_direct_threads(uuid,integer,integer);
    create function public.my_member_direct_threads(
      p_thread uuid default null,
      p_limit integer default 50,p_offset integer default 0)
    returns table(id uuid,nickname text,can_send boolean)
    language sql stable security definer set search_path='' as $body$
     select t.id,
            coalesce(p.nickname,
              case when t.member_a=auth.uid() then t.nickname_b else t.nickname_a end),
            not stayinko_private.message_blocked(t.member_a,t.member_b)
     from public.member_direct_threads t
     left join public.member_profiles p
       on p.member_id=case when t.member_a=auth.uid() then t.member_b else t.member_a end
     where auth.uid() in (t.member_a,t.member_b)
       and (p_thread is null or t.id=p_thread)
     order by t.updated_at desc,t.id desc
     limit least(greatest(coalesce(p_limit,50),1),100)
     offset greatest(coalesce(p_offset,0),0)
    $body$;
    revoke all on function public.my_member_direct_threads(uuid,integer,integer)
      from public,anon;
    grant execute on function public.my_member_direct_threads(uuid,integer,integer)
      to authenticated;
  $fn$;
end;
$$;

notify pgrst,'reload schema';
