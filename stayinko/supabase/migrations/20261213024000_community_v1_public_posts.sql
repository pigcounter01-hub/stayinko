alter table public.community_posts
  drop constraint community_post_details_category,
  add constraint community_post_details_category check (
    post_details='{}'::jsonb or coalesce(
      case post_details->>'kind'
        when 'room' then category='Places to stay'
          and post_details-array['kind','neighborhood','rent','deposit','available','utilities','min_months',
            'room_type','furnished','station','university','women_only','pets','smoking','status','post_language']='{}'::jsonb
          and (not post_details ? 'status' or (post_details->>'status') in ('available','reserved','taken'))
          and (not post_details ? 'room_type' or (post_details->>'room_type') in ('studio','coliving','women_only','officeTel','two_room','goshiwon','other'))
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
          and post_details-array['kind','neighborhood','moveIn','months','budget','deposit_limit','occupation','gender','post_language']='{}'::jsonb
          and jsonb_typeof(post_details->'neighborhood')='string'
          and char_length(btrim(post_details->>'neighborhood')) between 1 and 80
          and (not post_details ? 'deposit_limit' or (
            jsonb_typeof(post_details->'deposit_limit')='number'
            and (post_details->'deposit_limit') between '0'::jsonb and '100000000'::jsonb))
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
            post_details-array['kind','service','date','time','region','language','budget']='{}'::jsonb
            and (post_details->>'service') in ('hospital','airport','gov','translate','moving','other')
            and (not post_details ? 'time' or (post_details->>'time') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
            and (post_details->>'date') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
            and jsonb_typeof(post_details->'region')='string' and (post_details->>'region') ~ '[^[:space:]]'
            and jsonb_typeof(post_details->'language')='string' and (post_details->>'language') ~ '[^[:space:]]'
            and (not post_details ? 'budget' or (
              jsonb_typeof(post_details->'budget')='number' and (post_details->'budget') between '0'::jsonb and '100000000'::jsonb
            ))
          ))
        when 'question' then category='Questions & help' and post_details-'post_language'='{"kind":"question"}'::jsonb
        when 'general' then category='General' and post_details-'post_language'='{"kind":"general"}'::jsonb
        when 'offer' then category='Questions & help'
          and (post_details->>'service') in ('hospital','airport','gov','translate','tutoring','moving','other')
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
  drop constraint community_posts_media_check,
  add constraint community_posts_media_check check (
    case when jsonb_typeof(media)='array' then
      octet_length(media::text)<=6000 and jsonb_array_length(media)<=
        case when post_details ? 'kind' then 10 else 5 end
    else false end
  );

create function stayinko_private.validate_community_v1_post()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  kind text := new.post_details->>'kind';
  original_media jsonb := case when tg_op='UPDATE' then old.media else '[]'::jsonb end;
begin
  -- Check public metadata as well as the body, which the existing trigger checks.
  if exists (
    select from (
      select value from jsonb_each_text(new.post_details) d
      where jsonb_typeof(new.post_details->d.key) in ('string','array')
      union all
      select unnest(array[new.subject,new.region,new.area])
    ) public_text
    where value ~* $contact$(^|[^[:digit:]])(\+?82[ .-]?(\(0\)[ .-]?)?(1[016789]|[2-6][[:digit:]]?)|0(1[016789]|[2-6][[:digit:]]?))[ .-]?[[:digit:]]{3,4}[ .-]?[[:digit:]]{4}($|[^[:digit:]])|(^|[^[:digit:]])\+[1-9][[:digit:]]{0,2}([ ().-]?[[:digit:]]){7,14}($|[^[:digit:]])|(kakao(talk)?|카카오톡|카톡|whats[ -]?app|왓츠앱)[[:space:]]*(id|아이디|번호|[:：=@/])|(open\.kakao\.com|pf\.kakao\.com|(api\.)?whatsapp\.com|wa\.me)/$contact$
  ) then
    raise exception using errcode='PT422', message='Remove contact details and use in-app messages.';
  end if;

  if kind is not null and jsonb_typeof(new.media)='array' and exists (
    select 1 from jsonb_array_elements(new.media) photo
    where not original_media @> jsonb_build_array(photo)
      and (kind='looking' or coalesce(photo->>'type','') not in ('image/jpeg','image/png','image/webp'))
  ) then
    raise exception using errcode='PT422', message='Only photos allowed in Community posts.';
  end if;

  if kind='language' and (tg_op='INSERT' or old.post_details is distinct from new.post_details) then
    if coalesce(new.post_details->>'purpose','') not in ('conversation','exam','business') then
      raise exception using errcode='23514', message='Choose a language exchange purpose.';
    end if;
    if not exists (select from public.member_profiles p
      join storage.objects o on o.bucket_id='profile-photos' and o.name=p.photo_path
      where p.member_id=new.author_id) then
      raise exception using errcode='PT424', message='Add a profile photo before posting a language exchange.';
    end if;
  end if;

  if kind='offer' and (tg_op='INSERT' or old.media is distinct from new.media) and not exists (
    select from jsonb_array_elements(new.media) photo
    where photo->>'type' in ('image/jpeg','image/png','image/webp')
  ) then
    raise exception using errcode='PT425', message='Add at least one photo to offer help.';
  end if;
  return new;
end;
$$;

revoke all on function stayinko_private.validate_community_v1_post() from public,anon,authenticated;
create trigger validate_community_v1_post
before insert or update of subject,area,region,media,post_details on public.community_posts
for each row execute function stayinko_private.validate_community_v1_post();
notify pgrst,'reload schema';
