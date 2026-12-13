create or replace function public.operator_dashboard()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not exists (select 1 from stayinko_private.help_operators where user_id=auth.uid()) then
  raise exception 'Operator access required' using errcode='42501';
 end if;
 return jsonb_build_object(
  'members',(select count(*) from auth.users),
  'monthly_posts',(select count(*) from public.community_posts
   where created_at >= (date_trunc('month',now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul')),
  'hidden_posts',(select count(*) from public.community_posts where moderation_hidden),
  'pending_reports',(select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc,q.id desc),'[]'::jsonb)
    from (select id,kind,reason,decision,created_at,original->>'title' title
      from stayinko_private.content_reports where decision='pending' order by created_at desc,id desc limit 4) q),
  'recent_reports',(select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc,q.id desc),'[]'::jsonb)
    from (select id,kind,reason,decision,created_at,original->>'title' title
      from stayinko_private.content_reports order by created_at desc,id desc limit 5) q),
  'reports',(select count(*) from stayinko_private.content_reports where decision='pending'),
  'reviews',(select count(*) from public.housing_listings l
   join stayinko_private.listing_review_documents d on d.listing_id=l.id
   where l.reviewed_at is null and not l.moderation_hidden and d.review_note is null),
  'help',(select count(*) from stayinko_private.help_requests where status in ('requested','accepted')),
  'deletions',(select count(*) from stayinko_private.account_deletion_requests),
  'recent',(select coalesce(jsonb_agg(to_jsonb(e) order by e.occurred_at desc,e.id desc),'[]'::jsonb)
    from (select id,action,outcome,occurred_at from stayinko_private.operator_activity_log
      order by occurred_at desc,id desc limit 5) e)
 );
end;
$$;
revoke all on function public.operator_dashboard() from public,anon;
grant execute on function public.operator_dashboard() to authenticated;
notify pgrst,'reload schema';


create function public.operator_report_by_id(p_id uuid)
returns table(id uuid,kind text,target_id uuid,reason text,original jsonb,created_at timestamptz,decision text,reviewed_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid()) then
  raise exception 'Operator access required' using errcode='42501';
 end if;
 return query select r.id,r.kind,r.target_id,r.reason,r.original,r.created_at,r.decision,r.reviewed_at
 from stayinko_private.content_reports r where r.id=p_id;
end;
$$;
revoke all on function public.operator_report_by_id(uuid) from public,anon;
grant execute on function public.operator_report_by_id(uuid) to authenticated;
notify pgrst,'reload schema';
