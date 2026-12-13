create table public.member_profiles (
 member_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
 nickname text not null check (nickname ~ '^[a-zA-Z0-9_]{3,24}$'),
 bio text not null default '' check (length(bio)<=300),
 country text not null default '' check (length(country)<=60),
 city text not null default '' check (length(city)<=60),
 language text not null default 'en' check (language in ('en','ko')),
 interests text[] not null default '{}' check (
   cardinality(interests)<=8 and interests <@ array['Food','Travel','Housing','Local help','Language','Culture','Outdoors','Community']
 ),
 visibility text not null default 'private' check (visibility in ('private','members','public'))
);
create unique index member_profiles_nickname_ci on public.member_profiles(lower(nickname));
alter table public.member_profiles enable row level security;
revoke all on public.member_profiles from public,anon,authenticated;
grant select on public.member_profiles to anon,authenticated;
grant insert(nickname,bio,country,city,language,interests,visibility),
 update(nickname,bio,country,city,language,interests,visibility) on public.member_profiles to authenticated;
create policy "Public profile visibility" on public.member_profiles for select to anon,authenticated using (visibility='public');
create policy "Member profile visibility" on public.member_profiles for select to authenticated
 using (visibility='members' or member_id=(select auth.uid()));
create policy "Members create own profiles" on public.member_profiles for insert to authenticated
 with check (member_id=(select auth.uid()));
create policy "Members update own profiles" on public.member_profiles for update to authenticated
 using (member_id=(select auth.uid())) with check (member_id=(select auth.uid()));
notify pgrst,'reload schema';
