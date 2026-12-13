alter table public.community_posts
  add column post_details jsonb not null default '{}'
    check (jsonb_typeof(post_details)='object' and octet_length(post_details::text)<=1500),
  add constraint community_post_details_category check (
    post_details='{}'::jsonb or coalesce(
      case post_details->>'kind'
        when 'room' then category='Places to stay'
          and post_details-array['kind','neighborhood','rent','deposit','available']='{}'::jsonb
          and jsonb_typeof(post_details->'neighborhood')='string'
          and char_length(btrim(post_details->>'neighborhood')) between 1 and 80
          and jsonb_typeof(post_details->'rent')='number'
          and (post_details->'rent') between '1'::jsonb and '100000000'::jsonb
          and jsonb_typeof(post_details->'deposit')='number'
          and (post_details->'deposit') between '0'::jsonb and '100000000'::jsonb
          and (post_details->>'available') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
        when 'looking' then category='Places to stay'
          and post_details-array['kind','neighborhood','moveIn','months','budget']='{}'::jsonb
          and jsonb_typeof(post_details->'neighborhood')='string'
          and char_length(btrim(post_details->>'neighborhood')) between 1 and 80
          and (post_details->>'moveIn') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
          and jsonb_typeof(post_details->'months')='number'
          and (post_details->'months') between '1'::jsonb and '120'::jsonb
          and jsonb_typeof(post_details->'budget')='number'
          and (post_details->'budget') between '1'::jsonb and '100000000'::jsonb
        when 'request' then category='Questions & help'
          and post_details-array['kind','service','when','where']='{}'::jsonb
          and (post_details->>'service') in ('hospital','airport','gov','translate')
          and (post_details->>'when') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$'
          and jsonb_typeof(post_details->'where')='string'
          and char_length(btrim(post_details->>'where')) between 1 and 80
        when 'question' then category='Questions & help' and post_details='{"kind":"question"}'::jsonb
        when 'general' then category='General' and post_details='{"kind":"general"}'::jsonb
        else false end,false)
  );
grant insert(post_details), update(post_details,topic,area,region) on public.community_posts to authenticated;

create function public.search_community_feed(p_term text)
returns setof public.community_posts
language sql stable security invoker set search_path=''
as $$
  select p.* from public.community_posts p
  where length(btrim(p_term)) between 1 and 100
    and strpos(lower(concat_ws(' ',p.subject,p.body,p.category,p.topic,p.region,p.area,p.post_details::text)),
      lower(btrim(p_term)))>0
  order by p.created_at desc,p.id desc limit 100;
$$;

revoke all on function public.search_community_feed(text) from public;
grant execute on function public.search_community_feed(text) to anon,authenticated;
notify pgrst,'reload schema';
