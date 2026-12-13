create table public.listing_conversations (
 id uuid primary key default gen_random_uuid(),
 listing_id uuid not null references public.housing_listings(id) on delete cascade,
 guest_id uuid not null references auth.users(id) on delete cascade,
 host_id uuid not null references auth.users(id) on delete cascade,
 listing_title text not null,
 created_at timestamptz not null default now(),
 check(guest_id <> host_id),
 unique(listing_id,guest_id)
);
create index on public.listing_conversations(host_id,created_at desc);
create index on public.listing_conversations(guest_id,created_at desc);
create table public.listing_messages (
 id uuid primary key default gen_random_uuid(),
 conversation_id uuid not null references public.listing_conversations(id) on delete cascade,
 sender_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 body text not null check(length(btrim(body)) between 1 and 2000),
 created_at timestamptz not null default now()
);
create index on public.listing_messages(conversation_id,created_at desc,id desc);
alter table public.listing_conversations enable row level security;
alter table public.listing_messages enable row level security;
revoke all on public.listing_conversations,public.listing_messages from public,anon,authenticated;
grant select on public.listing_conversations,public.listing_messages to authenticated;
grant insert(conversation_id,body) on public.listing_messages to authenticated;
create policy "Participants view their conversations" on public.listing_conversations for select to authenticated
using ((select auth.uid()) in (guest_id,host_id));
create policy "Participants view their messages" on public.listing_messages for select to authenticated
using (exists(select 1 from public.listing_conversations c where c.id=listing_messages.conversation_id and (select auth.uid()) in (c.guest_id,c.host_id)));
create policy "Participants send messages as themselves" on public.listing_messages for insert to authenticated
with check (sender_id=(select auth.uid()) and exists(select 1 from public.listing_conversations c where c.id=listing_messages.conversation_id and (select auth.uid()) in (c.guest_id,c.host_id)));

create function public.start_listing_conversation(p_listing uuid)
returns uuid language plpgsql security definer set search_path='' as $body$
declare member uuid := auth.uid(); host uuid; title text; thread uuid;
begin
 if member is null then raise exception 'Sign-in required' using errcode='42501'; end if;
 select owner_id,name into host,title from public.housing_listings where id=p_listing and published;
 if host is null or member=host then raise exception 'Listing is unavailable for messaging' using errcode='22023'; end if;
 insert into public.listing_conversations(listing_id,guest_id,host_id,listing_title)
 values(p_listing,member,host,title) on conflict(listing_id,guest_id) do nothing returning id into thread;
 if thread is null then
  select id into thread from public.listing_conversations where listing_id=p_listing and guest_id=member;
 end if;
 return thread;
end
$body$;
revoke all on function public.start_listing_conversation(uuid) from public,anon,authenticated;
grant execute on function public.start_listing_conversation(uuid) to authenticated;
notify pgrst,'reload schema';
