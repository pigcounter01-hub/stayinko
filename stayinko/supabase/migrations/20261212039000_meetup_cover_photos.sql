insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('meetup-covers','meetup-covers',false,4194304,array['image/jpeg','image/png','image/webp']);

alter table public.meetups add column cover_path text check (
 cover_path is null or ((storage.foldername(cover_path))[1]=organizer_id::text
 and cover_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}$')
);

create policy "Organizers upload meetup covers" on storage.objects for insert to authenticated
 with check(bucket_id='meetup-covers' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "Visitors see attached meetup covers" on storage.objects for select to anon,authenticated
 using(bucket_id='meetup-covers' and (
   (storage.foldername(name))[1]=(select auth.uid())::text
   or exists(select 1 from public.meetups m where m.cover_path=storage.objects.name)
 ));
create policy "Organizers remove unused meetup covers" on storage.objects for delete to authenticated
 using(bucket_id='meetup-covers' and (storage.foldername(name))[1]=(select auth.uid())::text
   and not exists(select 1 from public.meetups m where m.cover_path=storage.objects.name));

create function public.set_meetup_cover(p_meetup uuid,p_previous text,p_cover text)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid();
begin
 if actor is null or not exists(select 1 from public.meetups where id=p_meetup and organizer_id=actor)
 then raise exception 'Organizer access required' using errcode='42501'; end if;
 if p_cover is not null and (
   (storage.foldername(p_cover))[1] is distinct from actor::text
   or not exists(select 1 from storage.objects where bucket_id='meetup-covers' and name=p_cover)
 ) then raise exception 'Cover upload unavailable' using errcode='22023'; end if;
 update public.meetups set cover_path=p_cover
 where id=p_meetup and organizer_id=actor and cover_path is not distinct from p_previous;
 return found;
end;
$$;
revoke all on function public.set_meetup_cover(uuid,text,text) from public,anon;
grant execute on function public.set_meetup_cover(uuid,text,text) to authenticated;
notify pgrst,'reload schema';
