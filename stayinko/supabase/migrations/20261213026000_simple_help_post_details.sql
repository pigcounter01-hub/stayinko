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
          and post_details-array['kind','service','region','date','language','budget','when','where']='{}'::jsonb
          and (post_details->>'service') in ('hospital','airport','gov','translate','moving','other')
          and (
            (jsonb_typeof(post_details->'region')='string'
              and char_length(btrim(post_details->>'region')) between 1 and 180)
            or (jsonb_typeof(post_details->'where')='string'
              and char_length(btrim(post_details->>'where')) between 1 and 80)
          )
          and (not post_details ? 'region' or (
            jsonb_typeof(post_details->'region')='string'
            and char_length(btrim(post_details->>'region')) between 1 and 180
          ))
          and (not post_details ? 'where' or (
            jsonb_typeof(post_details->'where')='string'
            and char_length(btrim(post_details->>'where')) between 1 and 80
          ))
          and (not post_details ? 'date' or (post_details->>'date') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
          and (not post_details ? 'when' or (post_details->>'when') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$')
          and (not post_details ? 'language' or (
            jsonb_typeof(post_details->'language')='string'
            and char_length(btrim(post_details->>'language')) between 1 and 80
          ))
          and (not post_details ? 'budget' or (
            jsonb_typeof(post_details->'budget')='number'
            and (post_details->>'budget') ~ '^[0-9]+$'
            and (post_details->'budget') between '0'::jsonb and '100000000'::jsonb
          ))
        when 'question' then category='Questions & help' and post_details='{"kind":"question"}'::jsonb
        when 'general' then category='General' and post_details='{"kind":"general"}'::jsonb
        when 'offer' then category='Questions & help'
          and (post_details->>'service') in ('hospital','airport','gov','translate','tutoring','other')
          and (
            (jsonb_typeof(post_details->'region')='string'
              and char_length(btrim(post_details->>'region')) between 1 and 180)
            or (jsonb_typeof(post_details->'regions')='array' and post_details->'regions'<>'[]'::jsonb
              and not jsonb_path_exists(post_details->'regions', $path$strict $[*] ? (@.type() != "string" || @ like_regex "^[[:space:]]*$")$path$, '{}'::jsonb, true))
          )
          and (not post_details ? 'region' or (
            jsonb_typeof(post_details->'region')='string'
            and char_length(btrim(post_details->>'region')) between 1 and 180
          ))
          and (not post_details ? 'regions' or (
            jsonb_typeof(post_details->'regions')='array' and post_details->'regions'<>'[]'::jsonb
            and not jsonb_path_exists(post_details->'regions', $path$strict $[*] ? (@.type() != "string" || @ like_regex "^[[:space:]]*$")$path$, '{}'::jsonb, true)
          ))
          and (not post_details ? 'hourly_price' or (
            jsonb_typeof(post_details->'hourly_price')='number'
            and (post_details->>'hourly_price') ~ '^[0-9]+$'
            and (post_details->'hourly_price') between '1'::jsonb and '100000000'::jsonb
          ))
          and (not post_details ? 'languages' or (
            jsonb_typeof(post_details->'languages')='array' and post_details->'languages'<>'[]'::jsonb
            and not jsonb_path_exists(post_details->'languages', $path$strict $[*] ? (@.type() != "string" || @ like_regex "^[[:space:]]*$")$path$, '{}'::jsonb, true)
          ))
          and (not post_details ? 'days' or (
            jsonb_typeof(post_details->'days')='string'
            and char_length(btrim(post_details->>'days')) between 1 and 120
          ))
        when 'travel' then category in ('Destinations','Things to see')
          and (not post_details ? 'region' or (
            jsonb_typeof(post_details->'region')='string'
            and char_length(btrim(post_details->>'region')) between 1 and 80
          ))
        when 'food' then category='Food'
          and (not post_details ? 'place_name' or (
            jsonb_typeof(post_details->'place_name')='string'
            and char_length(btrim(post_details->>'place_name')) between 1 and 100
          ))
          and (not post_details ? 'region' or (
            jsonb_typeof(post_details->'region')='string'
            and char_length(btrim(post_details->>'region')) between 1 and 80
          ))
        when 'language' then category='General'
          and (not post_details ? 'my_language' or (
            jsonb_typeof(post_details->'my_language')='string'
            and char_length(btrim(post_details->>'my_language')) between 1 and 80
          ))
          and (not post_details ? 'want_language' or (
            jsonb_typeof(post_details->'want_language')='string'
            and char_length(btrim(post_details->>'want_language')) between 1 and 80
          ))
          and (not post_details ? 'region' or (
            jsonb_typeof(post_details->'region')='string'
            and char_length(btrim(post_details->>'region')) between 1 and 80
          ))
        when 'beauty' then category='General'
          and (post_details->>'service_type') in ('hair','nail','skin','clinic')
          and jsonb_typeof(post_details->'region')='string' and (post_details->>'region') ~ '[^[:space:]]'
          and char_length(btrim(post_details->>'region')) between 1 and 80
        else false end,false)
  );
