create or replace function public.community_member_feed(p_view text)
returns setof public.community_posts language sql stable security invoker set search_path='' as $$
 select p.* from public.community_posts p
 where (p_view='following' and exists (
   select 1 from public.member_follows f where f.follower_id=auth.uid() and f.followed_id=p.author_id
 )) or (p_view='saved' and exists (
   select 1 from public.saved_community_posts s where s.member_id=auth.uid() and s.post_id=p.id
 )) or (p_view='interests' and exists (
   select 1 from public.member_profiles profile
   where profile.member_id=auth.uid() and profile.interests && case p.category
     when 'Food' then array['Food']
     when 'Destinations' then array['Travel','Outdoors']
     when 'Places to stay' then array['Housing']
     when 'Things to see' then array['Travel','Culture','Outdoors']
     when 'Questions & help' then array['Local help','Language','Community']
     when 'General' then array['Community']
     else array[]::text[]
   end
 ))
 order by p.created_at desc,p.id desc limit 100;
$$;
notify pgrst,'reload schema';
