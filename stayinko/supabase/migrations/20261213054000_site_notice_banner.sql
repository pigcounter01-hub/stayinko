-- 운영자 공지 배너: 홈 상단 공지를 운영자가 켜고 끄며 영어·한국어 문구를
-- 함께 입력한다. 읽기는 누구나(켜져 있을 때만), 수정은 운영자만 가능하다.
-- 조건부·멱등: help_operators가 없는 환경에서도 적용이 깨지지 않는다.
create schema if not exists stayinko_private;
create table if not exists stayinko_private.help_operators (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table stayinko_private.help_operators enable row level security;
revoke all on stayinko_private.help_operators from public,anon,authenticated;

create table if not exists stayinko_private.site_notice (
  id boolean primary key default true check(id),
  enabled boolean not null default false,
  message_en text not null default '' check(char_length(message_en) <= 300),
  message_ko text not null default '' check(char_length(message_ko) <= 300),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table stayinko_private.site_notice enable row level security;
revoke all on stayinko_private.site_notice from public,anon,authenticated;
insert into stayinko_private.site_notice(id) values(true) on conflict(id) do nothing;

-- 공개 읽기: 꺼져 있으면 빈 결과라 프런트에 아무것도 뜨지 않는다.
create or replace function public.get_site_notice()
returns table(message_en text,message_ko text)
language sql stable security definer set search_path='' as $body$
  select message_en,message_ko from stayinko_private.site_notice
   where id and enabled and btrim(message_en) <> '' and btrim(message_ko) <> '';
$body$;
revoke all on function public.get_site_notice() from public,anon,authenticated;
grant execute on function public.get_site_notice() to anon,authenticated;

-- 운영자 읽기: 꺼진 상태와 현재 문구까지 본다.
create or replace function public.operator_site_notice()
returns table(enabled boolean,message_en text,message_ko text,updated_at timestamptz)
language plpgsql stable security definer set search_path='' as $body$
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid())
 then raise exception 'Access denied' using errcode='42501'; end if;
 return query select n.enabled,n.message_en,n.message_ko,n.updated_at
                from stayinko_private.site_notice n where n.id;
end
$body$;
revoke all on function public.operator_site_notice() from public,anon,authenticated;
grant execute on function public.operator_site_notice() to authenticated;

-- 운영자 수정: 켤 때는 영어·한국어 문구가 모두 있어야 한다.
create or replace function public.set_site_notice(
  p_enabled boolean,p_message_en text,p_message_ko text)
returns boolean language plpgsql security definer set search_path='' as $body$
declare actor uuid:=auth.uid();
  en text:=btrim(coalesce(p_message_en,'')); ko text:=btrim(coalesce(p_message_ko,''));
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=actor)
 then raise exception 'Access denied' using errcode='42501'; end if;
 if char_length(en) > 300 or char_length(ko) > 300
    or (coalesce(p_enabled,false) and (en='' or ko='')) then
   raise exception 'Invalid notice' using errcode='22023';
 end if;
 insert into stayinko_private.site_notice(id,enabled,message_en,message_ko,updated_by,updated_at)
 values(true,coalesce(p_enabled,false),en,ko,actor,now())
 on conflict(id) do update
   set enabled=excluded.enabled,message_en=excluded.message_en,
       message_ko=excluded.message_ko,updated_by=excluded.updated_by,
       updated_at=excluded.updated_at;
 return true;
end
$body$;
revoke all on function public.set_site_notice(boolean,text,text)
  from public,anon,authenticated;
grant execute on function public.set_site_notice(boolean,text,text) to authenticated;
notify pgrst,'reload schema';
