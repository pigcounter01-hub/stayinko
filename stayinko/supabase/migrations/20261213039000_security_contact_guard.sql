-- 보안 점검: 외부 연락처·선입금 유도 차단 확대와 증빙 버킷 비공개 강제.
--
-- 기존 차단은 community_posts.body의 전화번호·카카오톡·왓츠앱만 봤다.
-- 제목·지역·post_details·첨부 파일 이름, 댓글, 회원 메시지, 숙소 메시지,
-- 프로필, 숙소 설명, 도움 후기에는 이메일·메신저 아이디·외부 링크·선입금
-- 요구를 넣을 수 있었고, 전각 문자·구분자 변형·한글 숫자 표기로도 우회됐다.
-- 프런트(dist/community-layout.js)와 같은 규칙을 DB 트리거로 강제한다.
-- 기존 행은 소급 검사하지 않는다. 관련 필드가 바뀔 때만 검사한다.
--
-- 증빙 버킷은 on conflict do nothing으로 만들어져, 먼저 공개로 만들어진
-- 환경에서는 비공개가 강제되지 않았다. 공개 여부·용량·형식과 storage
-- 정책(본인 폴더 업로드/열람/삭제, 운영자는 등록된 증빙만 열람)을
-- 이 파일 기준으로 다시 맞춘다. 조건부·멱등하게 작성해 두 번 적용해도 된다.

create schema if not exists stayinko_private;

-- 막아야 하면 'contact' 또는 'prepayment', 아니면 null.
create or replace function stayinko_private.has_blocked_public_content(p_text text)
returns text
language plpgsql immutable set search_path=''
as $$
declare
  normalized text;
  digitized text;
  compact text;
  sentence text;
  pass integer;
begin
  if p_text is null or btrim(p_text) = '' then
    return null;
  end if;
  -- 전각 문자와 보이지 않는 문자를 정규화한다.
  normalized := translate(p_text,
    '０１２３４５６７８９＠．：／－＿（）',
    '0123456789@.:/-_()');
  normalized := regexp_replace(normalized, E'[\u200B-\u200D\uFEFF]', '', 'g');
  -- 한글 숫자 표기는 전화번호 검사에만 쓴다(아이디 같은 낱말 보호).
  digitized := translate(normalized, '공영일이삼사오육칠팔구', '00123456789');
  -- 숫자 사이 구분자를 지워 "010 - 1234 - 5678" 표기도 전화번호로 본다.
  compact := digitized;
  for pass in 1..16 loop
    compact := regexp_replace(compact,
      '([0-9])[[:space:].\-_/(),·]+([0-9])', '\1\2', 'g');
    exit when compact !~ '[0-9][[:space:].\-_/(),·]+[0-9]';
  end loop;

  -- 선입금 요구. 경고 문장("선입금을 요구하는 사람은 신고하세요",
  -- "Never send a deposit before…")은 요구가 아니므로 제외한다.
  for sentence in
    select part from regexp_split_to_table(normalized, '[.!?\n]+') as part
  loop
    if sentence ~* '(선입금|계약금|예약금|보증금|입금)[^.!?]{0,24}(요구|요청)[^.!?]{0,24}(신고|차단|주의)'
       or sentence ~* '(선입금|계약금|예약금|보증금|입금)[^.!?]{0,12}(하지[[:space:]]?마|하면[[:space:]]?안)'
       or sentence ~* '\y(never|do not|don''t)[[:space:]]+(send|pay|transfer|wire)\y' then
      continue;
    end if;
    if sentence ~ '(선입금|계약금|예약금|보증금|입금)[^.!?]{0,16}(먼저|미리|지금|오늘|보내|입금|송금|해[[:space:]]?주세요|하세요|해야|필요|부탁)'
       or sentence ~ '(먼저|미리)[^.!?]{0,16}(선입금|계약금|예약금|보증금|입금|송금|보내)'
       or sentence ~ '계좌[[:space:]]?(번호|로)[^.!?]{0,16}(입금|송금|보내|알려)'
       or sentence ~* '\y(send|pay|transfer|wire)\y[^.!?]{0,32}\y(deposit|payment|money)\y[^.!?]{0,24}\y(first|before|in advance|now|today)\y'
       or sentence ~* '\y(deposit|advance payment|prepayment)\y[^.!?]{0,24}\y(first|required|before|in advance)\y'
       or sentence ~* '\ypay in advance\y' then
      return 'prepayment';
    end if;
  end loop;

  if compact ~ '(^|[^0-9])(\+?82\(?0?\)?(1[016789]|[2-6][0-9]?)|0(1[016789]|[2-6][0-9]?))[0-9]{7,8}($|[^0-9])'
     or compact ~ '(^|[^0-9])\+[1-9][0-9]{7,14}($|[^0-9])'
     or normalized ~* '[a-z0-9._%+-]+[[:space:]]*(@|\(at\)|\[at\]|[[:space:]]at[[:space:]])[[:space:]]*[a-z0-9-]+([[:space:]]*(\.|\(dot\)|\[dot\]|[[:space:]]dot[[:space:]])[[:space:]]*[a-z]{2,})+'
     or normalized ~* '(kakao[[:space:]]?talk|kakao|카카오톡|카톡|whats[[:space:]]?app|왓츠앱|telegram|텔레그램|line|라인|instagram|인스타그램|인스타|facebook|페이스북|discord|디스코드|wechat|위챗|signal|시그널)[[:space:]]*(id|아이디|번호|계정|[:=@/]|으로[[:space:]]*(연락|문의|메시지)|로[[:space:]]*(연락|문의|메시지)|연락|문의|추가|친구|dm|message|contact|add[[:space:]]+me)'
     or normalized ~* '(kakao[[:space:]]?talk|kakao|카카오톡|카톡|whats[[:space:]]?app|왓츠앱|telegram|텔레그램|instagram|인스타그램|인스타|discord|디스코드|wechat|위챗)([a-z0-9._]{2,}|[[:space:]]+@?[a-z0-9._]*[0-9][a-z0-9._]*)'
     or normalized ~* '(https?://|www\.)[^[:space:]]+|[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|net|org|io|me|kr|co|gg|ly|gl|do|link|site|app|xyz|top|info|biz)(/[^[:space:]]*)?' then
    return 'contact';
  end if;
  return null;
end;
$$;
revoke all on function stayinko_private.has_blocked_public_content(text)
  from public, anon, authenticated;

-- 댓글·메시지·프로필·숙소·후기 공통 가드. 관련 필드가 바뀔 때만 검사한다.
create or replace function stayinko_private.guard_blocked_public_content()
returns trigger
language plpgsql security definer set search_path=''
as $$
declare
  fields text[];
  values_text text;
  blocked text;
begin
  fields := case tg_table_name
    when 'member_profiles' then array['nickname','bio','country','city']
    when 'housing_listings' then array['name','city','station','university','description']
    else array['body']
  end;
  if tg_op = 'UPDATE' and not exists (
    select 1 from unnest(fields) as field
     where to_jsonb(new) ->> field is distinct from to_jsonb(old) ->> field
  ) then
    return new;
  end if;
  select string_agg(to_jsonb(new) ->> field, chr(10))
    into values_text
    from unnest(fields) as field;
  blocked := stayinko_private.has_blocked_public_content(values_text);
  if blocked = 'prepayment' then
    raise exception using errcode = 'PT422',
      message = 'Advance payment requests are not allowed. Keep payment until you see the room and sign a contract.';
  elsif blocked = 'contact' then
    raise exception using errcode = 'PT422',
      message = 'Remove contact details and use in-app messages.';
  end if;
  return new;
end;
$$;
revoke all on function stayinko_private.guard_blocked_public_content()
  from public, anon, authenticated;

do $$
declare
  target text;
begin
  foreach target in array array[
    'community_replies','member_direct_messages','listing_messages',
    'help_reviews','member_profiles','housing_listings'
  ] loop
    if to_regclass('public.' || target) is not null then
      execute format(
        'drop trigger if exists guard_blocked_public_content on public.%I', target);
      execute format(
        'create trigger guard_blocked_public_content '
        || 'before insert or update on public.%I '
        || 'for each row execute function '
        || 'stayinko_private.guard_blocked_public_content()', target);
    end if;
  end loop;
end;
$$;

-- 커뮤니티 글: 제목·본문·주제·지역·동네·post_details 값·첨부 파일 이름까지
-- 검사한다. 도움 제공 글의 이메일 인증 조건은 기존과 같다.
create or replace function stayinko_private.validate_community_public_post()
returns trigger
language plpgsql security definer set search_path=''
as $$
declare
  values_text text;
  blocked text;
begin
  if new.post_details ->> 'kind' = 'offer' and not exists (
    select 1 from auth.users u
     where u.id = new.author_id and u.email_confirmed_at is not null
  ) then
    raise exception using errcode = 'PT403',
      message = 'Verify your email before offering help.';
  end if;

  values_text := concat_ws(chr(10),
    new.subject, new.body, new.topic, new.region, new.area);
  if jsonb_typeof(new.post_details) = 'object' then
    values_text := values_text || chr(10) || coalesce((
      select string_agg(value, chr(10)) from jsonb_each_text(new.post_details)
    ), '');
  end if;
  if jsonb_typeof(new.media) = 'array' then
    values_text := values_text || chr(10) || coalesce((
      select string_agg(elem ->> 'name', chr(10))
        from jsonb_array_elements(new.media) as elem
    ), '');
  end if;

  blocked := stayinko_private.has_blocked_public_content(values_text);
  if blocked = 'prepayment' then
    raise exception using errcode = 'PT422',
      message = 'Advance payment requests are not allowed. Keep payment until you see the room and sign a contract.';
  elsif blocked = 'contact' then
    raise exception using errcode = 'PT422',
      message = 'Remove contact details and use in-app messages.';
  end if;
  return new;
end;
$$;
revoke all on function stayinko_private.validate_community_public_post()
  from public, anon, authenticated;

do $$
begin
  if to_regclass('public.community_posts') is not null then
    drop trigger if exists validate_community_public_post
      on public.community_posts;
    create trigger validate_community_public_post
      before insert or update of subject, body, topic, region, area, media,
        post_details
      on public.community_posts
      for each row
      execute function stayinko_private.validate_community_public_post();
  end if;
end;
$$;

-- 증빙 버킷 비공개 강제와 storage 정책 재확정.
-- 본인 폴더이거나, 운영자이면서 등록된 증빙 문서일 때만 읽을 수 있다.
do $$
declare
  checks text := 'false';
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
    values ('housing-documents', 'housing-documents', false, 8388608,
            array['application/pdf','image/jpeg','image/png'])
    on conflict (id) do update
      set public = false,
          file_size_limit = 8388608,
          allowed_mime_types = array['application/pdf','image/jpeg','image/png'];
  end if;
  if to_regclass('storage.objects') is null then
    return;
  end if;
  if to_regclass('stayinko_private.listing_review_documents') is not null then
    checks := checks
      || ' or exists(select 1 from stayinko_private.listing_review_documents where path=p_path)';
  end if;
  if to_regclass('stayinko_private.room_post_review_documents') is not null then
    checks := checks
      || ' or exists(select 1 from stayinko_private.room_post_review_documents where path=p_path)';
  end if;
  execute format(
    'create or replace function stayinko_private.can_read_housing_document(p_path text)'
    || ' returns boolean language sql stable security definer set search_path='''' as $fn$'
    || ' select (storage.foldername(p_path))[1]=auth.uid()::text'
    || ' or (exists(select 1 from stayinko_private.help_operators where user_id=auth.uid())'
    || ' and (%s))'
    || ' $fn$', checks);
  execute 'revoke all on function stayinko_private.can_read_housing_document(text) from public, anon';
  execute 'grant execute on function stayinko_private.can_read_housing_document(text) to authenticated';

  drop policy if exists "Hosts upload private housing evidence" on storage.objects;
  create policy "Hosts upload private housing evidence" on storage.objects
    for insert to authenticated
    with check (bucket_id = 'housing-documents'
                and (storage.foldername(name))[1] = auth.uid()::text);
  drop policy if exists "Owners and operators read housing evidence" on storage.objects;
  create policy "Owners and operators read housing evidence" on storage.objects
    for select to authenticated
    using (bucket_id = 'housing-documents'
           and stayinko_private.can_read_housing_document(name));
  drop policy if exists "Owners and operators delete housing evidence" on storage.objects;
  execute format(
    'create policy "Owners and operators delete housing evidence" on storage.objects'
    || ' for delete to authenticated'
    || ' using (bucket_id = ''housing-documents'''
    || ' and ((storage.foldername(name))[1] = auth.uid()::text'
    || ' or (exists (select 1 from stayinko_private.help_operators'
    || ' where user_id = auth.uid()) and (%s))))',
    replace(checks, 'p_path', 'name'));
end;
$$;

notify pgrst, 'reload schema';
