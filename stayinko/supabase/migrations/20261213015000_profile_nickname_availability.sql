create function public.profile_nickname_available(p_nickname text)
returns boolean
language sql stable security definer set search_path=''
as $$
  select auth.uid() is not null
    and coalesce(btrim(p_nickname) ~ '^[a-zA-Z0-9_]{3,24}$',false)
    and not exists (
      select 1 from public.member_profiles p
      where lower(p.nickname)=lower(btrim(p_nickname)) and p.member_id<>auth.uid()
    );
$$;

revoke all on function public.profile_nickname_available(text) from public,anon;
grant execute on function public.profile_nickname_available(text) to authenticated;
