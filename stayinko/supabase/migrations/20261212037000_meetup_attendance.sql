alter table public.meetup_events add column completed_at timestamptz;

create table stayinko_private.meetup_attendance (
 event_id uuid not null references public.meetup_events(id) on delete cascade,
 member_id uuid not null references public.member_profiles(member_id) on delete cascade,
 recorded_at timestamptz not null default now(),
 primary key(event_id,member_id)
);
alter table stayinko_private.meetup_attendance enable row level security;

create table public.meetup_event_reviews (
 event_id uuid not null references public.meetup_events(id) on delete cascade,
 member_id uuid not null default auth.uid() references public.member_profiles(member_id) on delete cascade,
 rating smallint not null check(rating between 1 and 5),
 body text not null check(length(btrim(body)) between 1 and 500),
 created_at timestamptz not null default now(),
 primary key(event_id,member_id)
);
alter table public.meetup_event_reviews enable row level security;
revoke all on public.meetup_event_reviews,stayinko_private.meetup_attendance from public,anon,authenticated;
grant select(event_id,rating,body,created_at) on public.meetup_event_reviews to anon,authenticated;
create policy "Read meetup reviews" on public.meetup_event_reviews for select to anon,authenticated using(true);

create function public.organizer_event_roster(p_event uuid)
returns table(member_id uuid,nickname text,attended boolean)
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from public.meetup_events e join public.meetups m on m.id=e.meetup_id where e.id=p_event and m.organizer_id=auth.uid())
 then raise exception 'Organizer access required' using errcode='42501'; end if;
 return query select p.member_id,p.nickname,a.member_id is not null
 from stayinko_private.meetup_rsvps r join public.member_profiles p on p.member_id=r.member_id
 left join stayinko_private.meetup_attendance a on a.event_id=r.event_id and a.member_id=r.member_id
 where r.event_id=p_event order by lower(p.nickname) limit 500;
end;
$$;

create function public.record_meetup_attendance(p_event uuid,p_members uuid[])
returns boolean language plpgsql security definer set search_path='' as $$
declare event public.meetup_events%rowtype;
begin
 select e.* into event from public.meetup_events e join public.meetups m on m.id=e.meetup_id
 where e.id=p_event and m.organizer_id=auth.uid() for update of e;
 if not found then raise exception 'Organizer access required' using errcode='42501'; end if;
 if event.completed_at is not null then return false; end if;
 if event.starts_at>now() or p_members is null or cardinality(p_members)>event.capacity
 or exists(select 1 from unnest(p_members) as member(id) where not exists(
   select 1 from stayinko_private.meetup_rsvps r where r.event_id=p_event and r.member_id=member.id
 )) then raise exception 'Invalid attendance list' using errcode='22023'; end if;
 insert into stayinko_private.meetup_attendance(event_id,member_id)
 select distinct p_event,id from unnest(p_members) as member(id);
 update public.meetup_events set completed_at=now() where id=p_event;
 return true;
end;
$$;

create function public.my_meetup_attendance(p_event uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from stayinko_private.meetup_attendance where event_id=p_event and member_id=auth.uid());
$$;

create function public.review_meetup_event(p_event uuid,p_rating smallint,p_body text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.my_meetup_attendance(p_event) then raise exception 'Attendance required' using errcode='42501'; end if;
 insert into public.meetup_event_reviews(event_id,member_id,rating,body)
 values(p_event,auth.uid(),p_rating,btrim(p_body));
end;
$$;

create function public.meetup_event_completion(p_meetup uuid)
returns table(event_id uuid,completed boolean)
language sql stable security definer set search_path='' as $$
 select e.id,e.completed_at is not null
 from public.meetup_events e where e.meetup_id=p_meetup and public.has_meetup_board_access(p_meetup)
 order by e.starts_at,e.id limit 50;
$$;
revoke all on function public.organizer_event_roster(uuid),public.record_meetup_attendance(uuid,uuid[]),
 public.my_meetup_attendance(uuid),public.review_meetup_event(uuid,smallint,text),public.meetup_event_completion(uuid) from public,anon;
grant execute on function public.organizer_event_roster(uuid),public.record_meetup_attendance(uuid,uuid[]),
 public.my_meetup_attendance(uuid),public.review_meetup_event(uuid,smallint,text),public.meetup_event_completion(uuid) to authenticated;
notify pgrst,'reload schema';
