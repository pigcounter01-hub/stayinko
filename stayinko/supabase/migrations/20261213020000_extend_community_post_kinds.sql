alter table public.community_posts
  add column sponsored boolean not null default false,
  drop constraint community_post_details_category,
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
        when 'offer' then category='Questions & help'
          and (post_details->>'service') in ('hospital','airport','gov','translate','tutoring','other')
          and jsonb_typeof(post_details->'hourly_price')='number'
          and (post_details->>'hourly_price') ~ '^[0-9]+$'
          and (post_details->'hourly_price') > '0'::jsonb
          and jsonb_typeof(post_details->'regions')='array' and post_details->'regions'<>'[]'::jsonb
          and not jsonb_path_exists(post_details->'regions', $path$strict $[*] ? (@.type() != "string" || @ like_regex "^[[:space:]]*$")$path$, '{}'::jsonb, true)
          and jsonb_typeof(post_details->'languages')='array' and post_details->'languages'<>'[]'::jsonb
          and not jsonb_path_exists(post_details->'languages', $path$strict $[*] ? (@.type() != "string" || @ like_regex "^[[:space:]]*$")$path$, '{}'::jsonb, true)
        when 'travel' then category in ('Destinations','Things to see')
          and jsonb_typeof(post_details->'region')='string' and (post_details->>'region') ~ '[^[:space:]]'
          and char_length(btrim(post_details->>'region')) between 1 and 80
        when 'food' then category='Food'
          and jsonb_typeof(post_details->'place_name')='string' and (post_details->>'place_name') ~ '[^[:space:]]'
          and char_length(btrim(post_details->>'place_name')) between 1 and 100
          and jsonb_typeof(post_details->'region')='string' and (post_details->>'region') ~ '[^[:space:]]'
          and char_length(btrim(post_details->>'region')) between 1 and 80
        when 'language' then category='General'
          and jsonb_typeof(post_details->'my_language')='string' and (post_details->>'my_language') ~ '[^[:space:]]'
          and char_length(btrim(post_details->>'my_language')) between 1 and 80
          and jsonb_typeof(post_details->'want_language')='string' and (post_details->>'want_language') ~ '[^[:space:]]'
          and char_length(btrim(post_details->>'want_language')) between 1 and 80
        when 'beauty' then category='General'
          and (post_details->>'service_type') in ('hair','nail','skin','clinic')
          and jsonb_typeof(post_details->'region')='string' and (post_details->>'region') ~ '[^[:space:]]'
          and char_length(btrim(post_details->>'region')) between 1 and 80
        else false end,false)
  ),
  add constraint community_post_sponsorship_category check (
    not sponsored or coalesce(post_details->>'kind' in ('food','beauty'),false)
  );

-- Sponsorship is managed through privileged publishing, outside member writes.
revoke insert(sponsored), update(sponsored) on public.community_posts from public,anon,authenticated;

create function public.search_community_feed(p_term text,p_category text)
returns setof public.community_posts
language sql stable security invoker set search_path=''
as $$
  with filters as (
    select lower(btrim(coalesce(p_term,''))) as term,
      coalesce(nullif(lower(btrim(p_category)),''),'all') as category
  )
  select p.* from public.community_posts p
  cross join filters f
  cross join lateral (
    select case
      when p.post_details->>'kind' in ('room','looking') then 'housing'
      when p.post_details->>'kind'='request' then 'help-wanted'
      when p.post_details->>'kind'='offer' then 'help-offered'
      when p.post_details->>'kind' in ('travel','food','language','beauty') then p.post_details->>'kind'
      when p.post_details->>'kind' in ('question','general') then 'qa'
      when p.category='Places to stay' or p.topic in ('Looking for a room','Offering a room','Housing advice') then 'housing'
      when p.category='Questions & help' then 'help-wanted'
      when p.category in ('Destinations','Things to see') then 'travel'
      when p.category='Food' then 'food'
      else 'qa'
    end as category
  ) mapped
  where length(f.term)<=100
    and (f.term='' or strpos(lower(concat_ws(' ',p.subject,p.body,p.category,p.topic,p.region,p.area,p.post_details::text)),f.term)>0)
    and (
      f.category='all' or mapped.category=f.category
      or (f.category='help' and mapped.category='help-wanted')
      or (f.category='life' and mapped.category in ('travel','food','language','beauty','qa'))
    )
  order by p.created_at desc,p.id desc limit 100;
$$;

revoke all on function public.search_community_feed(text,text) from public;
grant execute on function public.search_community_feed(text,text) to anon,authenticated;

create or replace function public.search_community_feed(p_term text)
returns setof public.community_posts
language sql stable security invoker set search_path=''
as $$
  select * from public.search_community_feed(p_term,'all')
  where length(btrim(p_term)) between 1 and 100;
$$;

notify pgrst,'reload schema';
