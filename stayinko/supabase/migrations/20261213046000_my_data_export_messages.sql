-- 내 데이터 내려받기 분할 적용 3/6: 회원·숙소 메시지 섹션.
-- 044000 도우미 함수 뒤에 순서대로 적용한다. 조건부·멱등이며,
-- 마지막 049000 전까지 export_my_data()가 없어 프런트는 폴백으로 동작한다.
-- 증빙 파일·경로·등록번호와 다른 회원 개인정보는 포함하지 않는다.

create schema if not exists stayinko_private;

create or replace function stayinko_private.export_my_messages(p_member uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  member uuid := p_member;
  section jsonb;
  parts jsonb := '{}'::jsonb;
begin
  -- 회원 메시지: 대화별로 묶고 상대는 닉네임만 남긴다.
  section := '[]'::jsonb;
  if to_regclass('public.member_direct_threads') is not null
     and to_regclass('public.member_direct_messages') is not null then
    select coalesce(jsonb_agg(thread order by thread ->> 'updated_at',
                              thread ->> 'id'), '[]'::jsonb)
      into section
      from (
        select jsonb_build_object(
          'id', t.id,
          'with_nickname', coalesce(
            nullif(case when t.member_a = member
                        then t.nickname_b else t.nickname_a end, ''),
            stayinko_private.export_member_nickname(
              case when t.member_a = member
                   then t.member_b else t.member_a end)),
          'updated_at', t.updated_at,
          'messages', coalesce((
            select jsonb_agg(jsonb_build_object(
                     'id', m.id,
                     'from_me', m.sender_id = member,
                     'body', m.body,
                     'moderation_hidden', m.moderation_hidden,
                     'created_at', m.created_at)
                   order by m.created_at, m.id)
              from public.member_direct_messages m
             where m.thread_id = t.id), '[]'::jsonb)) as thread
          from public.member_direct_threads t
         where member in (t.member_a, t.member_b)
      ) mine;
  end if;
  parts := parts || jsonb_build_object('member_messages', section);

  -- 숙소 메시지: 숙소 제목과 상대 닉네임만 남긴다.
  section := '[]'::jsonb;
  if to_regclass('public.listing_conversations') is not null
     and to_regclass('public.listing_messages') is not null then
    select coalesce(jsonb_agg(thread order by thread ->> 'created_at',
                              thread ->> 'id'), '[]'::jsonb)
      into section
      from (
        select jsonb_build_object(
          'id', c.id,
          'listing_id', c.listing_id,
          'listing_title', c.listing_title,
          'my_role', case when c.guest_id = member then 'guest'
                          else 'host' end,
          'with_nickname', stayinko_private.export_member_nickname(
            case when c.guest_id = member then c.host_id
                 else c.guest_id end),
          'created_at', c.created_at,
          'messages', coalesce((
            select jsonb_agg(jsonb_build_object(
                     'id', m.id,
                     'from_me', m.sender_id = member,
                     'body', m.body,
                     'moderation_hidden', m.moderation_hidden,
                     'created_at', m.created_at)
                   order by m.created_at, m.id)
              from public.listing_messages m
             where m.conversation_id = c.id), '[]'::jsonb)) as thread
          from public.listing_conversations c
         where member in (c.guest_id, c.host_id)
      ) mine;
  end if;
  parts := parts || jsonb_build_object('listing_messages', section);
  return parts;
end;
$$;
revoke all on function stayinko_private.export_my_messages(uuid)
  from public, anon, authenticated;

notify pgrst, 'reload schema';
