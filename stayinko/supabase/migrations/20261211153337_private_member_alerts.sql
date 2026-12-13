create table public.member_alerts (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('message','reservation_requested','reservation_accepted','reservation_declined','reservation_cancelled')),
  target_id uuid not null,
  title text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.member_alerts(recipient_id, created_at desc, id desc);
create index on public.member_alerts(recipient_id) where read_at is null;
alter table public.member_alerts enable row level security;
revoke all on public.member_alerts from public,anon,authenticated;
grant select on public.member_alerts to authenticated;
grant update(read_at) on public.member_alerts to authenticated;
create policy "Members read their own alerts" on public.member_alerts for select to authenticated
using (recipient_id=(select auth.uid()));
create policy "Members mark their own alerts read" on public.member_alerts for update to authenticated
using (recipient_id=(select auth.uid())) with check (recipient_id=(select auth.uid()));

create function stayinko_private.notify_new_listing_message()
returns trigger language plpgsql security definer set search_path='' as $body$
begin
 insert into public.member_alerts(recipient_id,kind,target_id,title)
 select case when new.sender_id=c.guest_id then c.host_id else c.guest_id end,
        'message',c.id,c.listing_title
 from public.listing_conversations c where c.id=new.conversation_id and new.sender_id in (c.guest_id,c.host_id);
 return new;
end
$body$;
revoke all on function stayinko_private.notify_new_listing_message() from public,anon,authenticated;
create trigger listing_message_alert after insert on public.listing_messages
for each row execute function stayinko_private.notify_new_listing_message();

create function stayinko_private.notify_listing_reservation()
returns trigger language plpgsql security definer set search_path='' as $body$
declare actor uuid:=auth.uid(); recipient uuid;
begin
 if tg_op='INSERT' then
  recipient:=new.host_id;
 elsif old.status is distinct from new.status then
  recipient:=case when actor=new.host_id then new.guest_id when actor=new.guest_id then new.host_id end;
 end if;
 if recipient is not null then
  insert into public.member_alerts(recipient_id,kind,target_id,title)
  values(recipient,'reservation_'||new.status,new.id,new.listing_title);
 end if;
 return new;
end
$body$;
revoke all on function stayinko_private.notify_listing_reservation() from public,anon,authenticated;
create trigger listing_reservation_alert after insert or update of status on public.listing_reservations
for each row execute function stayinko_private.notify_listing_reservation();
notify pgrst,'reload schema';
