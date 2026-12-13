alter table stayinko_private.content_reports drop constraint content_reports_kind_check,
 add constraint content_reports_kind_check check(kind in('post','listing','member'));

alter table public.member_profiles add column moderation_hidden boolean not null default false;
alter policy "Public profile visibility" on public.member_profiles using(visibility='public' and not moderation_hidden);
alter policy "Member profile visibility" on public.member_profiles
 using((visibility='members' and not moderation_hidden) or member_id=(select auth.uid()));

create function stayinko_private.keep_moderated_profile_hidden()
returns trigger language plpgsql set search_path='' as $$
begin
 if new.moderation_hidden and new.visibility<>'private' then
  raise exception 'Profile was hidden by a moderator' using errcode='42501';
 end if;
 return new;
end;
$$;
create trigger keep_moderated_profile_hidden before update on public.member_profiles
 for each row execute function stayinko_private.keep_moderated_profile_hidden();

create or replace function public.submit_content_report(p_kind text,p_target uuid,p_reason text)
returns boolean language plpgsql security definer set search_path='' as $body$
declare actor uuid:=auth.uid(); snapshot jsonb;
begin
 if actor is null then raise exception 'Sign-in required' using errcode='42501'; end if;
 if p_reason is null or p_reason not in ('spam','misleading','harassment','privacy','other') then raise exception 'Invalid reason' using errcode='22023'; end if;
 if p_kind='post' then
   select jsonb_build_object('title',p.subject,'body',p.body,'category',p.category,'media',p.media)
     into snapshot from public.community_posts p where p.id=p_target and not p.moderation_hidden;
 elsif p_kind='listing' then
   select jsonb_build_object('title',h.name,'body',h.description,'city',h.city,'price',h.price,'deposit',h.deposit,'photos',h.photo_paths)
     into snapshot from public.housing_listings h where h.id=p_target and h.published and not h.moderation_hidden;
 elsif p_kind='member' then
   select jsonb_build_object('title',p.nickname,'body',p.bio,'city',p.city,'country',p.country,'photo_path',p.photo_path)
   into snapshot from public.member_profiles p
   where p.member_id=p_target and p.member_id<>actor and not p.moderation_hidden and p.visibility in ('members','public');
 end if;
 if snapshot is null then raise exception 'Content unavailable' using errcode='22023'; end if;
 insert into stayinko_private.content_reports(reporter_id,kind,target_id,reason,original)
 values(actor,p_kind,p_target,p_reason,snapshot) on conflict(reporter_id,kind,target_id) do nothing;
 return found;
end
$body$;

create or replace function public.decide_content_report(p_report uuid,p_decision text)
returns boolean language plpgsql security definer set search_path='' as $body$
declare actor uuid:=auth.uid(); report stayinko_private.content_reports%rowtype;
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=actor)
 then raise exception 'Access denied' using errcode='42501'; end if;
 if p_decision is null or p_decision not in ('dismissed','hidden') then raise exception 'Invalid decision' using errcode='22023'; end if;
 update stayinko_private.content_reports set decision=p_decision,reviewer_id=actor,reviewed_at=now()
 where id=p_report and decision='pending' returning * into report;
 if not found then return false; end if;
 if p_decision='hidden' then
  if report.kind='post' then update public.community_posts set moderation_hidden=true where id=report.target_id;
  elsif report.kind='member' then
    update public.member_profiles set moderation_hidden=true,visibility='private' where member_id=report.target_id;
  else update public.housing_listings set moderation_hidden=true,published=false where id=report.target_id;
  end if;
 end if;
 return true;
end
$body$;

create or replace function stayinko_private.is_report_attachment(p_bucket text, p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select case p_bucket
    when 'community-media' then exists (
      select 1 from stayinko_private.content_reports r
      where r.kind = 'post'
        and (r.original -> 'media') @> jsonb_build_array(jsonb_build_object('path',p_path))
    )
    when 'housing-photos' then exists (
      select 1 from stayinko_private.content_reports r
      where r.kind = 'listing' and (r.original -> 'photos') ? p_path
    )
    when 'profile-photos' then exists (
      select 1 from stayinko_private.content_reports r
      where r.kind='member' and r.original ->> 'photo_path'=p_path
    )
    else false
  end;
$$;

alter policy "Members remove unused profile photos" on storage.objects using (
 bucket_id='profile-photos' and (storage.foldername(name))[1]=(select auth.uid())::text
 and not exists(select 1 from public.member_profiles p where p.photo_path=storage.objects.name)
 and not stayinko_private.is_report_attachment(bucket_id,name)
);
notify pgrst,'reload schema';
