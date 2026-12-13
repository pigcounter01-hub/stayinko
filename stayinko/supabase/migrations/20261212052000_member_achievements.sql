create function public.my_member_achievements()
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
  'first_post',exists(select 1 from public.community_posts p
    where p.author_id=auth.uid() and not p.moderation_hidden and not p.is_repost),
  'first_attendance',exists(select 1 from stayinko_private.meetup_attendance a where a.member_id=auth.uid()),
  'first_challenge',exists(select 1 from public.challenge_badges b where b.member_id=auth.uid()),
  'first_referral',exists(select 1 from stayinko_private.friend_referrals r where r.inviter_id=auth.uid())
 );
$$;
revoke all on function public.my_member_achievements() from public,anon;
grant execute on function public.my_member_achievements() to authenticated;
notify pgrst,'reload schema';
