alter table public.community_posts add column moderation_hidden boolean not null default false;
alter table public.housing_listings add column moderation_hidden boolean not null default false;
alter policy "Members can read community posts" on public.community_posts using (not moderation_hidden);
alter policy "Read published listings" on public.housing_listings using (published and not moderation_hidden);
alter policy "Visitors read community replies" on public.community_replies using (exists(
 select 1 from public.community_posts p where p.id=community_replies.post_id and not p.moderation_hidden
));
alter policy "Members create their own replies" on public.community_replies with check (
 author_id=(select auth.uid()) and exists(select 1 from public.community_posts p where p.id=community_replies.post_id and not p.moderation_hidden)
);

create table stayinko_private.content_reports (
 id uuid primary key default gen_random_uuid(),
 reporter_id uuid not null references auth.users(id) on delete cascade,
 kind text not null check(kind in ('post','listing')),
 target_id uuid not null,
 reason text not null check(reason in ('spam','misleading','harassment','privacy','other')),
 original jsonb not null,
 created_at timestamptz not null default now(),
 decision text not null default 'pending' check(decision in ('pending','dismissed','hidden')),
 reviewer_id uuid references auth.users(id) on delete set null,
 reviewed_at timestamptz,
 unique(reporter_id,kind,target_id)
);
create index on stayinko_private.content_reports(created_at desc,id desc);
alter table stayinko_private.content_reports enable row level security;
revoke all on stayinko_private.content_reports from public,anon,authenticated;

create function public.submit_content_report(p_kind text,p_target uuid,p_reason text)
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
 end if;
 if snapshot is null then raise exception 'Content unavailable' using errcode='22023'; end if;
 insert into stayinko_private.content_reports(reporter_id,kind,target_id,reason,original)
 values(actor,p_kind,p_target,p_reason,snapshot) on conflict(reporter_id,kind,target_id) do nothing;
 return found;
end
$body$;

create function public.operator_content_reports(p_before_time timestamptz default null,p_before_id uuid default null)
returns table(id uuid,kind text,target_id uuid,reason text,original jsonb,created_at timestamptz,decision text,reviewed_at timestamptz)
language plpgsql security definer set search_path='' as $body$
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid())
 then raise exception 'Access denied' using errcode='42501'; end if;
 return query select r.id,r.kind,r.target_id,r.reason,r.original,r.created_at,r.decision,r.reviewed_at
 from stayinko_private.content_reports r
 where p_before_time is null or (r.created_at,r.id)<(p_before_time,p_before_id)
 order by r.created_at desc,r.id desc limit 50;
end
$body$;

create function public.decide_content_report(p_report uuid,p_decision text)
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
  else update public.housing_listings set moderation_hidden=true,published=false where id=report.target_id;
  end if;
 end if;
 return true;
end
$body$;

create function stayinko_private.keep_moderated_listing_hidden()
returns trigger language plpgsql set search_path='' as $body$
begin
 if new.moderation_hidden and new.published then raise exception 'Listing was taken down' using errcode='42501'; end if;
 return new;
end
$body$;
create trigger keep_moderated_listing_hidden before update on public.housing_listings
for each row execute function stayinko_private.keep_moderated_listing_hidden();

revoke all on function public.submit_content_report(text,uuid,text) from public,anon,authenticated;
revoke all on function public.operator_content_reports(timestamptz,uuid) from public,anon,authenticated;
revoke all on function public.decide_content_report(uuid,text) from public,anon,authenticated;
grant execute on function public.submit_content_report(text,uuid,text) to authenticated;
grant execute on function public.operator_content_reports(timestamptz,uuid) to authenticated;
grant execute on function public.decide_content_report(uuid,text) to authenticated;
notify pgrst,'reload schema';
