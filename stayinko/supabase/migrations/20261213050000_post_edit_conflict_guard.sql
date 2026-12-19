-- 동시 수정 충돌 방지: community_posts.edited_at을 수정 때마다 갱신해
-- 프런트가 처음 연 시점의 edited_at과 비교(낙관적 잠금)할 수 있게 한다.
-- 조건부·멱등하게 작성해 전제 테이블이 없는 환경에서도 적용된다.

do $$
begin
  if to_regclass('public.community_posts') is null then
    return;
  end if;
  alter table public.community_posts
    add column if not exists edited_at timestamptz;
end;
$$;

create schema if not exists stayinko_private;

create or replace function stayinko_private.touch_community_post_edited_at()
returns trigger
language plpgsql set search_path=''
as $$
begin
  new.edited_at := statement_timestamp();
  return new;
end;
$$;
revoke all on function stayinko_private.touch_community_post_edited_at()
  from public, anon, authenticated;

do $$
begin
  if to_regclass('public.community_posts') is not null
     and exists(select 1 from information_schema.columns
                 where table_schema='public' and table_name='community_posts'
                   and column_name='edited_at') then
    drop trigger if exists touch_community_post_edited_at
      on public.community_posts;
    create trigger touch_community_post_edited_at
      before update on public.community_posts
      for each row
      execute function stayinko_private.touch_community_post_edited_at();
  end if;
end;
$$;

notify pgrst, 'reload schema';
