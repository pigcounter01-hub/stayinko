alter table public.community_posts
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

create function stayinko_private.validate_community_public_post()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  if new.post_details->>'kind'='offer' and not exists (
    select 1 from auth.users u where u.id=new.author_id and u.email_confirmed_at is not null
  ) then
    raise exception using errcode='PT403', message='Verify your email before offering help.';
  end if;

  if new.body ~* $pattern$(^|[^[:digit:]])(\+?82[ .-]?(\(0\)[ .-]?)?(1[016789]|[2-6][[:digit:]]?)|0(1[016789]|[2-6][[:digit:]]?))[ .-]?[[:digit:]]{3,4}[ .-]?[[:digit:]]{4}($|[^[:digit:]])|(^|[^[:digit:]])\+[1-9][[:digit:]]{0,2}([ ().-]?[[:digit:]]){7,14}($|[^[:digit:]])|(kakao(talk)?|카카오톡|카톡|whats[ -]?app|왓츠앱)[[:space:]]*(id|아이디|번호|[:：=@/])|(open\.kakao\.com|pf\.kakao\.com|(api\.)?whatsapp\.com|wa\.me)/$pattern$ then
    raise exception using errcode='PT422', message='Remove contact details and use in-app messages.';
  end if;

  return new;
end;
$$;

revoke all on function stayinko_private.validate_community_public_post() from public,anon,authenticated;
create trigger validate_community_public_post
before insert or update of body,post_details on public.community_posts
for each row execute function stayinko_private.validate_community_public_post();
