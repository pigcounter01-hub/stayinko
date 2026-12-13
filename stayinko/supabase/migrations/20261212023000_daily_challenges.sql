create table public.challenges (
 id uuid primary key default gen_random_uuid(),
 title text not null check (length(btrim(title)) between 1 and 80),
 daily_goal text not null check (length(btrim(daily_goal)) between 1 and 240),
 starts_on date not null,
 ends_on date not null,
 creator_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 check (ends_on between starts_on and starts_on + 89)
);
create table public.challenge_participants (
 challenge_id uuid references public.challenges(id) on delete cascade,
 member_id uuid references auth.users(id) on delete cascade,
 active boolean not null default true,
 primary key(challenge_id,member_id)
);
create table public.challenge_checkins (
 challenge_id uuid not null,
 member_id uuid not null,
 checked_on date not null,
 note text not null check (length(btrim(note)) between 1 and 500),
 primary key(challenge_id,member_id,checked_on),
 foreign key(challenge_id,member_id) references public.challenge_participants on delete cascade
);

alter table public.challenges enable row level security;
alter table public.challenge_participants enable row level security;
alter table public.challenge_checkins enable row level security;
revoke all on public.challenges,public.challenge_participants,public.challenge_checkins from public,anon,authenticated;
grant select(id,title,daily_goal,starts_on,ends_on) on public.challenges to anon,authenticated;
grant insert(title,daily_goal,starts_on,ends_on) on public.challenges to authenticated;
grant select(challenge_id,active) on public.challenge_participants to authenticated;
grant select(challenge_id,checked_on,note) on public.challenge_checkins to authenticated;
create policy "Public challenge catalog" on public.challenges for select to anon,authenticated using(true);
create policy "Members create challenges" on public.challenges for insert to authenticated with check (
 creator_id = auth.uid() and starts_on >= (now() at time zone 'Asia/Seoul')::date
);
create policy "Members read own participation" on public.challenge_participants for select to authenticated using(member_id = auth.uid());
create policy "Members read own check-ins" on public.challenge_checkins for select to authenticated using(member_id = auth.uid());

create function public.set_challenge_participation(p_challenge uuid,p_active boolean)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid();
begin
 if actor is null then raise exception 'Sign-in required' using errcode='42501'; end if;
 if p_active is null or not exists (
  select 1 from public.challenges where id=p_challenge
  and (not p_active or ends_on >= (now() at time zone 'Asia/Seoul')::date)
 ) then raise exception 'Challenge unavailable' using errcode='22023'; end if;
 insert into public.challenge_participants(challenge_id,member_id,active)
 values(p_challenge,actor,p_active)
 on conflict(challenge_id,member_id) do update set active=excluded.active;
end;
$$;

create function public.record_challenge_checkin(p_challenge uuid,p_note text)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); today date := (now() at time zone 'Asia/Seoul')::date;
begin
 perform 1 from public.challenge_participants where challenge_id=p_challenge
 and member_id=actor and active for update;
 if not found then raise exception 'Join the challenge first' using errcode='42501'; end if;
 if not exists (select 1 from public.challenges where id=p_challenge and today between starts_on and ends_on)
 then raise exception 'Outside the challenge dates' using errcode='22023'; end if;
 insert into public.challenge_checkins(challenge_id,member_id,checked_on,note)
 values(p_challenge,actor,today,btrim(p_note)) on conflict do nothing;
 return found;
end;
$$;

revoke all on function public.set_challenge_participation(uuid,boolean),public.record_challenge_checkin(uuid,text) from public,anon;
grant execute on function public.set_challenge_participation(uuid,boolean),public.record_challenge_checkin(uuid,text) to authenticated;
notify pgrst,'reload schema';
