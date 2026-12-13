create function public.operator_member_summary()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid())
 then raise exception 'Operator access required' using errcode='42501'; end if;
 return jsonb_build_object(
  'accounts',(select count(*) from auth.users),
  'confirmed',(select count(*) from auth.users where email_confirmed_at is not null),
  'profiles_hidden',(select count(*) from public.member_profiles where moderation_hidden),
  'deletion_requests',(select count(*) from stayinko_private.account_deletion_requests)
 );
end;
$$;

create function public.operator_find_members(p_term text default '',p_before_time timestamptz default null,p_before_id uuid default null)
returns table(member_id uuid,nickname text,joined_at timestamptz,email_confirmed boolean,profile_state text,deletion_requested boolean)
language plpgsql stable security definer set search_path='' as $$
declare term text:=lower(left(btrim(coalesce(p_term,'')),100));
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid())
 then raise exception 'Operator access required' using errcode='42501'; end if;
 return query
 select u.id,p.nickname,coalesce(u.created_at,'epoch'::timestamptz),u.email_confirmed_at is not null,
  case when p.member_id is null then 'missing' when p.moderation_hidden then 'hidden' else p.visibility end,
  d.member_id is not null
 from auth.users u
 left join public.member_profiles p on p.member_id=u.id
 left join stayinko_private.account_deletion_requests d on d.member_id=u.id
 where (term='' or strpos(lower(coalesce(p.nickname,'')),term)>0 or u.id::text=term)
 and (p_before_time is null or (coalesce(u.created_at,'epoch'::timestamptz),u.id)<(p_before_time,p_before_id))
 order by coalesce(u.created_at,'epoch'::timestamptz) desc,u.id desc limit 30;
end;
$$;

revoke all on function public.operator_member_summary(),public.operator_find_members(text,timestamptz,uuid) from public,anon;
grant execute on function public.operator_member_summary(),public.operator_find_members(text,timestamptz,uuid) to authenticated;
notify pgrst,'reload schema';
