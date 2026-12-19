-- 버그 헌팅: 증빙 없는 방 글 우회, 승인 후 내용 교체, 외부 이미지·링크,
-- 제외 대상 인용. 조건부·멱등.
create schema if not exists stayinko_private;
create or replace function stayinko_private.guard_community_post_integrity()
returns trigger language plpgsql security definer set search_path='' as $body$
declare elem jsonb; src text;
begin
  -- housing 주제 신규 글은 kind가 있어야 한다 (증빙 심사 우회 방지).
  if tg_op='INSERT' and new.category='Places to stay'
     and coalesce(new.post_details->>'kind','') not in ('room','looking') then
    raise exception 'Room posts need a post type' using errcode='22023';
  end if;
  -- 외부 이미지 URL은 사진 심사를 우회하므로 막는다.
  if jsonb_typeof(new.media)='array'
     and (tg_op='INSERT' or new.media is distinct from old.media) then
    for elem in select value from jsonb_array_elements(new.media) loop
      src := coalesce(elem->>'src',elem->>'poster','');
      if src ~* '^https?://' then
        raise exception 'External media links are not allowed' using errcode='PT422';
      end if;
    end loop;
  end if;
  -- 추천 링크에 연락처·선입금 문구가 있으면 막는다.
  if coalesce(new.recommendation,'')<>''
     and (tg_op='INSERT' or new.recommendation is distinct from old.recommendation) and exists(
       select 1 from pg_proc where pronamespace='stayinko_private'::regnamespace
        and proname='has_blocked_public_content')
     and stayinko_private.has_blocked_public_content(new.recommendation) is not null then
    raise exception using errcode='PT422',
      message='Remove contact details and use in-app messages.';
  end if;
  -- 인용 원문은 공개 중이어야 한다 (스폰서·마감·비공개 방 글 제외).
  if tg_op='INSERT' and new.quote_id is not null and not exists(
       select 1 from public.community_posts p where p.id=new.quote_id
        and not p.moderation_hidden and not coalesce(p.sponsored,false)
        and coalesce(p.post_details->>'status','available')<>'taken'
        and (coalesce(p.post_details->>'kind','')<>'room'
             or p.review_status='approved')) then
    raise exception 'Original post unavailable' using errcode='22023';
  end if;
  -- 승인된 방 글의 핵심 내용을 바꾸면 재심사로 되돌린다.
  if tg_op='UPDATE' and old.review_status='approved'
     and coalesce(new.post_details->>'kind','')='room'
     and new.review_status='approved'
     and (new.subject is distinct from old.subject
       or new.body is distinct from old.body
       or (new.media is distinct from old.media and not (not exists(
             select 1 from jsonb_array_elements(coalesce(old.media,'[]'::jsonb)) o
              where not exists(select 1 from jsonb_array_elements(coalesce(new.media,'[]'::jsonb)) n
                                where coalesce(n->>'path',n->>'src')=coalesce(o->>'path',o->>'src')))
           and jsonb_array_length(coalesce(new.media,'[]'::jsonb))
               = jsonb_array_length(coalesce(old.media,'[]'::jsonb))))
       or (new.post_details - 'status') is distinct from (old.post_details - 'status')) then
    new.review_status := 'pending';
    new.reviewed_at := null;
  end if;
  return new;
end $body$;
revoke all on function stayinko_private.guard_community_post_integrity()
  from public,anon,authenticated;
do $$
begin
  if to_regclass('public.community_posts') is not null
     and exists(select 1 from information_schema.columns where table_schema='public'
       and table_name='community_posts' and column_name='review_status')
     and exists(select 1 from information_schema.columns where table_schema='public'
       and table_name='community_posts' and column_name='quote_id') then
    drop trigger if exists guard_community_post_integrity on public.community_posts;
    create trigger guard_community_post_integrity
      before insert or update on public.community_posts
      for each row execute function stayinko_private.guard_community_post_integrity();
  end if;
end; $$;
notify pgrst,'reload schema';
