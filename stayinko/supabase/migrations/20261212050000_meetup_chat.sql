create table public.meetup_chat_messages (
 id uuid primary key default gen_random_uuid(),
 meetup_id uuid not null references public.meetups(id) on delete cascade,
 sender_id uuid not null references public.member_profiles(member_id) on delete cascade,
 request_id uuid not null,
 body text not null check(length(btrim(body)) between 1 and 2000),
 created_at timestamptz not null default now(),
 unique(meetup_id,sender_id,request_id)
);
create index meetup_chat_history on public.meetup_chat_messages(meetup_id,created_at desc,id desc);
alter table public.meetup_chat_messages enable row level security;
revoke all on public.meetup_chat_messages from public,anon,authenticated;
grant select(id,meetup_id,sender_id,body,created_at) on public.meetup_chat_messages to authenticated;
create policy "Approved members read visible meetup chat" on public.meetup_chat_messages for select to authenticated
 using(public.has_meetup_board_access(meetup_id) and public.community_member_visible(sender_id));

create function public.send_meetup_chat(p_meetup uuid,p_request uuid,p_body text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); message text:=btrim(p_body); saved uuid; original_body text;
begin
 if actor is null or not public.has_meetup_board_access(p_meetup) then
  raise exception 'Meetup membership required' using errcode='42501';
 end if;
 if p_request is null or message is null or length(message) not between 1 and 2000 then
  raise exception 'Invalid message' using errcode='22023';
 end if;
 if not exists(select 1 from public.meetups where id=p_meetup and organizer_id=actor) then
  perform 1 from public.meetup_memberships
   where meetup_id=p_meetup and member_id=actor and status='accepted' for share;
  if not found then raise exception 'Meetup membership required' using errcode='42501'; end if;
 end if;
 insert into public.meetup_chat_messages(meetup_id,sender_id,request_id,body)
 values(p_meetup,actor,p_request,message) on conflict(meetup_id,sender_id,request_id) do nothing
 returning id into saved;
 if saved is not null then return saved; end if;
 select id,body into saved,original_body from public.meetup_chat_messages
 where meetup_id=p_meetup and sender_id=actor and request_id=p_request;
 if original_body is distinct from message then
  raise exception 'Message retry did not match' using errcode='22023';
 end if;
 return saved;
end;
$$;

revoke all on function public.send_meetup_chat(uuid,uuid,text) from public,anon;
grant execute on function public.send_meetup_chat(uuid,uuid,text) to authenticated;
notify pgrst,'reload schema';
