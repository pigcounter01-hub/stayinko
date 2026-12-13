alter table public.community_posts
  drop constraint community_post_details_category,
  add constraint community_post_details_category check (
    post_details='{}'::jsonb or coalesce(
      case post_details->>'kind'
        when 'room' then category='Places to stay'
          and post_details-array['kind','neighborhood','rent','deposit','available','utilities','min_months',
            'room_type','furnished','station','university','women_only','pets','smoking','status']='{}'::jsonb
          and (not post_details ? 'status' or (post_details->>'status') in ('available','reserved','taken'))
          and (not post_details ? 'room_type' or (post_details->>'room_type') in ('studio','coliving','women_only','officeTel','other'))
          and (not post_details ? 'min_months' or (
            jsonb_typeof(post_details->'min_months')='number' and (post_details->>'min_months') ~ '^[0-9]+$'
            and (post_details->'min_months') between '1'::jsonb and '120'::jsonb
          ))
          and (not post_details ? 'utilities' or jsonb_typeof(post_details->'utilities')='boolean')
          and (not post_details ? 'furnished' or jsonb_typeof(post_details->'furnished')='boolean')
          and (not post_details ? 'women_only' or jsonb_typeof(post_details->'women_only')='boolean')
          and (not post_details ? 'pets' or jsonb_typeof(post_details->'pets')='boolean')
          and (not post_details ? 'smoking' or jsonb_typeof(post_details->'smoking')='boolean')
          and (not post_details ? 'station' or jsonb_typeof(post_details->'station')='string')
          and (not post_details ? 'university' or jsonb_typeof(post_details->'university')='string')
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
          and ((post_details-array['kind','service','when','where']='{}'::jsonb
          and (post_details->>'service') in ('hospital','airport','gov','translate')
          and (post_details->>'when') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$'
          and jsonb_typeof(post_details->'where')='string'
          and char_length(btrim(post_details->>'where')) between 1 and 80
          ) or (
            post_details-array['kind','service','date','region','language','budget']='{}'::jsonb
            and (post_details->>'service') in ('hospital','airport','gov','translate','moving','other')
            and (post_details->>'date') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
            and jsonb_typeof(post_details->'region')='string' and (post_details->>'region') ~ '[^[:space:]]'
            and jsonb_typeof(post_details->'language')='string' and (post_details->>'language') ~ '[^[:space:]]'
            and (not post_details ? 'budget' or (
              jsonb_typeof(post_details->'budget')='number' and (post_details->'budget') between '0'::jsonb and '100000000'::jsonb
            ))
          ))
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
  );


alter table public.community_posts
  add column edited_at timestamptz,
  drop constraint community_posts_media_check,
  add constraint community_posts_media_check check (
    case when jsonb_typeof(media)='array' then
      octet_length(media::text)<=6000 and jsonb_array_length(media)<=
        case when post_details->>'kind'='room' then 10 else 5 end
    else false end
  );

create function stayinko_private.track_community_post_edit()
returns trigger language plpgsql security invoker set search_path=''
as $$
declare
  original_media jsonb := case when tg_op='UPDATE' then old.media else '[]'::jsonb end;
begin
  if new.post_details->>'kind'='room' and exists (
    select 1 from jsonb_array_elements(new.media) photo
    where not original_media @> jsonb_build_array(photo)
      and coalesce(photo->>'type','') not in ('image/jpeg','image/png','image/webp')
  ) then
    raise exception using errcode='PT422', message='Room posts accept JPG, PNG, or WebP photos.';
  end if;
  if tg_op='UPDATE' and (old.category,old.subject,old.body,old.topic,old.area,old.region,old.media,old.post_details)
    is distinct from (new.category,new.subject,new.body,new.topic,new.area,new.region,new.media,new.post_details)
  then
    new.edited_at := statement_timestamp();
  end if;
  return new;
end;
$$;

revoke all on function stayinko_private.track_community_post_edit() from public,anon,authenticated;
create trigger track_community_post_edit
before insert or update of category,subject,body,topic,area,region,media,post_details on public.community_posts
for each row when (jsonb_typeof(new.media)='array')
execute function stayinko_private.track_community_post_edit();

create or replace function public.search_community_feed(p_term text,p_category text)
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
  where (p.post_details->>'status') is distinct from 'taken'
    and length(f.term)<=100
    and (f.term='' or strpos(lower(concat_ws(' ',p.subject,p.body,p.category,p.topic,p.region,p.area,p.post_details::text)),f.term)>0)
    and (
      f.category='all' or mapped.category=f.category
      or (f.category='help' and mapped.category='help-wanted')
      or (f.category='life' and mapped.category in ('travel','food','language','beauty','qa'))
    )
  order by p.created_at desc,p.id desc limit 100;
$$;

notify pgrst,'reload schema';
