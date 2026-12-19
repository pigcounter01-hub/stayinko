-- 탈퇴 신청 여부는 운영자만 확인할 수 있다.
-- 일반 회원이 남의 회원 id로 조회해 탈퇴 상태를 알아낼 수 없게 막는다.
-- 스토리지 정책은 운영자 확인과 함께 쓰므로 그대로 동작한다.
create schema if not exists stayinko_private;
create table if not exists stayinko_private.help_operators (
  user_id uuid primary key
);
alter table stayinko_private.help_operators enable row level security;
revoke all on stayinko_private.help_operators from public,anon,authenticated;

create or replace function public.is_deletion_requested_member(p_member text)
returns boolean language plpgsql stable security definer set search_path='' as $$
begin
  if not exists(select 1 from stayinko_private.help_operators
                 where user_id=auth.uid()) then
    return false;
  end if;
  if to_regclass('stayinko_private.account_deletion_requests') is null then
    return false;
  end if;
  return exists(select 1 from stayinko_private.account_deletion_requests r
                 where r.member_id::text=p_member);
end $$;
revoke all on function public.is_deletion_requested_member(text) from public,anon;
grant execute on function public.is_deletion_requested_member(text) to authenticated;
notify pgrst,'reload schema';
