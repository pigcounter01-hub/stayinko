-- 버그 헌팅: 탈퇴 회원의 프로필·게시물 사진 때문에 삭제가 영구히 막힘.
-- 운영자는 탈퇴 요청이 있는 회원의 폴더 파일만 지울 수 있다.
create schema if not exists stayinko_private;
create or replace function public.is_deletion_requested_member(p_member text)
returns boolean language plpgsql stable security definer set search_path='' as $$
begin
  if to_regclass('stayinko_private.account_deletion_requests') is null then
    return false;
  end if;
  return exists(select 1 from stayinko_private.account_deletion_requests r
                 where r.member_id::text=p_member);
end $$;
revoke all on function public.is_deletion_requested_member(text) from public,anon;
grant execute on function public.is_deletion_requested_member(text) to authenticated;
do $$
begin
  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists operator_delete_deletion_member_files on storage.objects';
    execute 'create policy operator_delete_deletion_member_files on storage.objects for delete to authenticated using ('
      || 'public.is_help_operator()'
      || ' and public.is_deletion_requested_member((storage.foldername(name))[1]))';
    execute 'drop policy if exists operator_list_deletion_member_files on storage.objects';
    execute 'create policy operator_list_deletion_member_files on storage.objects for select to authenticated using ('
      || 'public.is_help_operator()'
      || ' and public.is_deletion_requested_member((storage.foldername(name))[1]))';
  end if;
end; $$;
notify pgrst,'reload schema';
