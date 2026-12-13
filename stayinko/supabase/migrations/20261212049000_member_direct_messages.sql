create table public.member_direct_threads (
 id uuid primary key default gen_random_uuid(),
 member_a uuid not null references public.member_profiles(member_id) on delete cascade,
 member_b uuid not null references public.member_profiles(member_id) on delete cascade,
 nickname_a text not null,
 nickname_b text not null,
 updated_at timestamptz not null default now(),
 unique(member_a,member_b), check(member_a<member_b)
);
create index member_direct_threads_a on public.member_direct_threads(member_a,updated_at desc,id);
create index member_direct_threads_b on public.member_direct_threads(member_b,updated_at desc,id);

create table public.member_direct_messages (
 id uuid primary key default gen_random_uuid(),
 thread_id uuid not null references public.member_direct_threads(id) on delete cascade,
 sender_id uuid not null references public.member_profiles(member_id) on delete cascade,
 request_id uuid not null,
 body text not null check(length(btrim(body)) between 1 and 2000),
 created_at timestamptz not null default now(),
 unique(thread_id,sender_id,request_id)
);
create index member_direct_messages_history on public.member_direct_messages(thread_id,created_at desc,id desc);
alter table public.member_direct_threads enable row level security;
alter table public.member_direct_messages enable row level security;
revoke all on public.member_direct_threads,public.member_direct_messages from public,anon,authenticated;
grant select(id,thread_id,sender_id,body,created_at) on public.member_direct_messages to authenticated;
create policy "Participants read direct messages" on public.member_direct_messages for select to authenticated using (
 exists(select 1 from public.member_direct_threads t where t.id=thread_id and (select auth.uid()) in (t.member_a,t.member_b))
);
grant select(id,member_a,member_b) on public.member_direct_threads to authenticated;
create policy "Participants see their direct threads" on public.member_direct_threads for select to authenticated
 using((select auth.uid()) in (member_a,member_b));

create function public.start_member_direct_thread(p_member uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); first_id uuid; second_id uuid; actor_label text; target_label text; thread uuid;
begin
 if actor is null or p_member is null or actor=p_member then raise exception 'Member unavailable' using errcode='22023'; end if;
 first_id:=least(actor,p_member);
 second_id:=greatest(actor,p_member);
 perform pg_advisory_xact_lock(hashtextextended(first_id::text||second_id::text,1984));
 if stayinko_private.members_are_blocked(actor,p_member) then raise exception 'Member unavailable' using errcode='42501'; end if;
 select id into thread from public.member_direct_threads where member_a=first_id and member_b=second_id;
 if found then return thread; end if;
 select nickname into actor_label from public.member_profiles where member_id=actor and not moderation_hidden;
 select nickname into target_label from public.member_profiles
 where member_id=p_member and visibility in ('members','public') and not moderation_hidden;
 if actor_label is null or target_label is null then raise exception 'Member unavailable' using errcode='42501'; end if;
 insert into public.member_direct_threads(member_a,member_b,nickname_a,nickname_b)
 values(first_id,second_id,case when actor=first_id then actor_label else target_label end,
 case when actor=first_id then target_label else actor_label end)
 returning id into thread;
 return thread;
end;
$$;

create function public.my_member_direct_threads(p_thread uuid default null)
returns table(id uuid,nickname text,can_send boolean)
language sql stable security definer set search_path='' as $$
 select t.id,case when t.member_a=auth.uid() then t.nickname_b else t.nickname_a end,
   not stayinko_private.members_are_blocked(t.member_a,t.member_b)
 from public.member_direct_threads t
 where auth.uid() in (t.member_a,t.member_b) and (p_thread is null or t.id=p_thread)
 order by t.updated_at desc,t.id desc limit 50;
$$;

create function public.send_member_direct_message(p_thread uuid,p_request uuid,p_body text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); thread public.member_direct_threads%rowtype; saved uuid; original_body text; message text:=btrim(p_body);
begin
 select * into thread from public.member_direct_threads where id=p_thread and actor in(member_a,member_b);
 if not found then raise exception 'Conversation unavailable' using errcode='42501'; end if;
 if p_request is null or message is null or length(message) not between 1 and 2000 then
  raise exception 'Invalid message' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(thread.member_a::text||thread.member_b::text,1984));
 select id,body into saved,original_body from public.member_direct_messages
 where thread_id=p_thread and sender_id=actor and request_id=p_request;
 if found then
  if original_body<>message then raise exception 'Message retry did not match' using errcode='22023'; end if;
  return saved;
 end if;
 if stayinko_private.members_are_blocked(thread.member_a,thread.member_b) then
  raise exception 'Conversation unavailable' using errcode='42501';
 end if;
 insert into public.member_direct_messages(thread_id,sender_id,request_id,body)
 values(p_thread,actor,p_request,message) returning id into saved;
 update public.member_direct_threads set updated_at=now() where id=p_thread;
 return saved;
end;
$$;
revoke all on function public.start_member_direct_thread(uuid),public.my_member_direct_threads(uuid),
 public.send_member_direct_message(uuid,uuid,text) from public,anon;
grant execute on function public.start_member_direct_thread(uuid),public.my_member_direct_threads(uuid),
 public.send_member_direct_message(uuid,uuid,text) to authenticated;
notify pgrst,'reload schema';
