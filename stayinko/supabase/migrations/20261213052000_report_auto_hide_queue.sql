-- 운영자 신고 목록에 자동 임시 숨김 여부를 함께 보여준다.
-- 051000의 auto_moderation_holds가 없는 환경에서도 적용되게 먼저 만든다.
create schema if not exists stayinko_private;
create table if not exists stayinko_private.auto_moderation_holds (
  kind text not null check(kind in ('post','reply')),
  target_id uuid not null,
  held_at timestamptz,
  cleared_at timestamptz,
  primary key(kind,target_id)
);
alter table stayinko_private.auto_moderation_holds enable row level security;
revoke all on stayinko_private.auto_moderation_holds from public,anon,authenticated;

drop function if exists public.operator_content_reports(timestamptz,uuid,integer);
create function public.operator_content_reports(
  p_before_time timestamptz default null,p_before_id uuid default null,
  p_offset integer default 0)
returns table(id uuid,kind text,target_id uuid,reason text,original jsonb,
              created_at timestamptz,decision text,reviewed_at timestamptz,
              decision_note text,priority boolean,report_count integer,
              auto_hidden boolean)
language plpgsql stable security definer set search_path='' as $body$
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid())
 then raise exception 'Access denied' using errcode='42501'; end if;
 return query
   select r.id,r.kind,r.target_id,r.reason,r.original,r.created_at,r.decision,
          r.reviewed_at,r.decision_note,
          r.reason in ('fake_room','prepayment')
            or (r.reason='misleading' and r.original->'post_details'->>'kind'='room'),
          (select count(*)::integer from stayinko_private.content_reports same
            where same.kind=r.kind and same.target_id=r.target_id),
          exists(select 1 from stayinko_private.auto_moderation_holds hold
                  where hold.kind=r.kind and hold.target_id=r.target_id
                    and hold.held_at is not null)
     from stayinko_private.content_reports r
    order by (r.decision='pending') desc,
             (exists(select 1 from stayinko_private.auto_moderation_holds hold
                      where hold.kind=r.kind and hold.target_id=r.target_id
                        and hold.held_at is not null)) desc,
             (r.reason in ('fake_room','prepayment')
              or (r.reason='misleading' and r.original->'post_details'->>'kind'='room')) desc,
             case when r.decision='pending' then r.created_at end asc,
             r.reviewed_at desc nulls last,r.created_at desc,r.id desc
    limit 50 offset greatest(coalesce(p_offset,0),0);
end
$body$;
revoke all on function public.operator_content_reports(timestamptz,uuid,integer)
  from public,anon,authenticated;
grant execute on function public.operator_content_reports(timestamptz,uuid,integer)
  to authenticated;

drop function if exists public.operator_report_by_id(uuid);
create function public.operator_report_by_id(p_id uuid)
returns table(id uuid,kind text,target_id uuid,reason text,original jsonb,
              created_at timestamptz,decision text,reviewed_at timestamptz,
              decision_note text,priority boolean,report_count integer,
              auto_hidden boolean)
language plpgsql stable security definer set search_path='' as $body$
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid())
 then raise exception 'Operator access required' using errcode='42501'; end if;
 return query
   select r.id,r.kind,r.target_id,r.reason,r.original,r.created_at,r.decision,
          r.reviewed_at,r.decision_note,
          r.reason in ('fake_room','prepayment')
            or (r.reason='misleading' and r.original->'post_details'->>'kind'='room'),
          (select count(*)::integer from stayinko_private.content_reports same
            where same.kind=r.kind and same.target_id=r.target_id),
          exists(select 1 from stayinko_private.auto_moderation_holds hold
                  where hold.kind=r.kind and hold.target_id=r.target_id
                    and hold.held_at is not null)
     from stayinko_private.content_reports r where r.id=p_id;
end
$body$;
revoke all on function public.operator_report_by_id(uuid)
  from public,anon,authenticated;
grant execute on function public.operator_report_by_id(uuid) to authenticated;
notify pgrst,'reload schema';
