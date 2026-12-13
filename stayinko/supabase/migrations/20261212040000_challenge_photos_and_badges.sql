insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('challenge-photos','challenge-photos',false,4194304,array['image/jpeg','image/png','image/webp']);

alter table public.challenge_checkins
 add column photo_path text unique,
 drop constraint challenge_checkins_note_check,
 add constraint challenge_checkin_evidence_required check (
  length(btrim(note)) <= 500 and (length(btrim(note)) > 0 or photo_path is not null)
 );
grant select(photo_path) on public.challenge_checkins to authenticated;

create policy "Members add their own challenge photos" on storage.objects for insert to authenticated
 with check(bucket_id='challenge-photos' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "Members see their own challenge photos" on storage.objects for select to authenticated
 using(bucket_id='challenge-photos' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "Members remove unused challenge photos" on storage.objects for delete to authenticated
 using(bucket_id='challenge-photos' and (storage.foldername(name))[1]=(select auth.uid())::text
   and not exists(select 1 from public.challenge_checkins c where c.photo_path=storage.objects.name));

create table public.challenge_badges (
 challenge_id uuid not null references public.challenges(id) on delete cascade,
 member_id uuid not null references auth.users(id) on delete cascade,
 awarded_at timestamptz not null default now(),
 primary key(challenge_id,member_id)
);
alter table public.challenge_badges enable row level security;
revoke all on public.challenge_badges from public,anon,authenticated;
grant select(challenge_id,awarded_at) on public.challenge_badges to authenticated;
create policy "Members see their own badges" on public.challenge_badges for select to authenticated
 using(member_id=(select auth.uid()));

insert into public.challenge_badges(challenge_id,member_id)
select c.id,i.member_id from public.challenge_checkins i join public.challenges c on c.id=i.challenge_id
where i.checked_on between c.starts_on and c.ends_on
group by c.id,i.member_id,c.starts_on,c.ends_on
having count(*)=c.ends_on-c.starts_on+1;

create function stayinko_private.award_completed_challenge()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.challenge_badges(challenge_id,member_id)
 select c.id,new.member_id from public.challenges c
 where c.id=new.challenge_id and (
  select count(*) from public.challenge_checkins i
  where i.challenge_id=c.id and i.member_id=new.member_id and i.checked_on between c.starts_on and c.ends_on
 )=c.ends_on-c.starts_on+1
 on conflict(challenge_id,member_id) do nothing;
 return new;
end;
$$;
create trigger award_completed_challenge after insert on public.challenge_checkins
 for each row execute function stayinko_private.award_completed_challenge();

create function public.record_challenge_photo(p_challenge uuid,p_note text,p_photo text)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); today date:=(now() at time zone 'Asia/Seoul')::date;
begin
 perform 1 from public.challenge_participants where challenge_id=p_challenge
 and member_id=actor and active for update;
 if not found then raise exception 'Join the challenge first' using errcode='42501'; end if;
 if not exists(select 1 from public.challenges where id=p_challenge and today between starts_on and ends_on)
 then raise exception 'Outside the challenge dates' using errcode='22023'; end if;
 if p_photo is null or (storage.foldername(p_photo))[1] is distinct from actor::text
 or not exists(select 1 from storage.objects where bucket_id='challenge-photos' and name=p_photo)
 then raise exception 'Photo upload unavailable' using errcode='22023'; end if;
 insert into public.challenge_checkins(challenge_id,member_id,checked_on,note,photo_path)
 values(p_challenge,actor,today,btrim(coalesce(p_note,'')),p_photo) on conflict(challenge_id,member_id,checked_on) do nothing;
 return found;
end;
$$;
revoke all on function public.record_challenge_photo(uuid,text,text) from public,anon;
grant execute on function public.record_challenge_photo(uuid,text,text) to authenticated;
notify pgrst,'reload schema';
