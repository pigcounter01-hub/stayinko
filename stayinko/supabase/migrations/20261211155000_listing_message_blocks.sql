create table stayinko_private.listing_message_blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
alter table stayinko_private.listing_message_blocks enable row level security;
revoke all on stayinko_private.listing_message_blocks from public,anon,authenticated;

create function public.listing_message_permissions(p_thread uuid)
returns table(blocked_by_me boolean, can_send boolean)
language sql stable security definer set search_path='' as $block$
  select exists(select 1 from stayinko_private.listing_message_blocks b
      where b.blocker_id=viewer.id and b.blocked_id=viewer.peer),
    not exists(select 1 from stayinko_private.listing_message_blocks b
      where (b.blocker_id=viewer.id and b.blocked_id=viewer.peer)
         or (b.blocker_id=viewer.peer and b.blocked_id=viewer.id))
  from (
     select auth.uid() as id, case when c.guest_id=auth.uid() then c.host_id else c.guest_id end as peer
     from public.listing_conversations c
     where c.id=p_thread and auth.uid() in (c.guest_id,c.host_id)
  ) viewer;
$block$;

create function public.set_listing_message_block(p_thread uuid,p_block boolean)
returns void language plpgsql security definer set search_path='' as $block$
declare actor uuid:=auth.uid(); peer uuid;
begin
  select case when c.guest_id=actor then c.host_id else c.guest_id end into peer
  from public.listing_conversations c where c.id=p_thread and actor in (c.guest_id,c.host_id);
  if peer is null or p_block is null then raise exception 'Conversation unavailable' using errcode='42501'; end if;
  if p_block then
    insert into stayinko_private.listing_message_blocks(blocker_id,blocked_id) values(actor,peer) on conflict do nothing;
  else
    delete from stayinko_private.listing_message_blocks where blocker_id=actor and blocked_id=peer;
  end if;
end
$block$;

revoke all on function public.listing_message_permissions(uuid) from public,anon,authenticated;
revoke all on function public.set_listing_message_block(uuid,boolean) from public,anon,authenticated;
grant execute on function public.listing_message_permissions(uuid),public.set_listing_message_block(uuid,boolean) to authenticated;
alter policy "Participants send messages as themselves" on public.listing_messages
with check (sender_id=(select auth.uid()) and exists(
  select 1 from public.listing_message_permissions(listing_messages.conversation_id) p where p.can_send
));
notify pgrst,'reload schema';
