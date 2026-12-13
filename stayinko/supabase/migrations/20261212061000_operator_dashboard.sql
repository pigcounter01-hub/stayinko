create function public.operator_dashboard()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not exists (select 1 from stayinko_private.help_operators where user_id=auth.uid()) then
  raise exception 'Operator access required' using errcode='42501';
 end if;
 return jsonb_build_object(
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
