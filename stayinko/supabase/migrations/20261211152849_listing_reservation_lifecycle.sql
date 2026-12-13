create table public.listing_reservations (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.housing_listings(id),
  guest_id uuid not null references auth.users(id),
  host_id uuid not null references auth.users(id),
  listing_title text not null,
  stay daterange not null check (not isempty(stay) and not lower_inf(stay) and not upper_inf(stay)),
  status text not null default 'requested' check (status in ('requested','accepted','declined','cancelled')),
  created_at timestamptz not null default now(),
  check (guest_id <> host_id)
);
create index on public.listing_reservations(guest_id,created_at desc);
create index on public.listing_reservations(host_id,created_at desc);
create index on public.listing_reservations(listing_id) where status='accepted';
create unique index on public.listing_reservations(listing_id,guest_id,stay)
  where status in ('requested','accepted');

alter table public.listing_reservations enable row level security;
revoke all on public.listing_reservations from public,anon,authenticated;
grant select on public.listing_reservations to authenticated;
create policy "Participants see reservation" on public.listing_reservations
  for select to authenticated using ((select auth.uid()) in (guest_id,host_id));

create function public.request_listing_reservation(p_listing uuid,p_move_in date,p_move_out date)
returns uuid language plpgsql security definer set search_path='' as $reservation$
declare
  member uuid := auth.uid();
  listing public.housing_listings%rowtype;
  booking_id uuid;
  dates daterange;
  today date := (now() at time zone 'Asia/Seoul')::date;
begin
  if member is null then raise exception 'Sign-in required' using errcode='42501'; end if;
  select * into listing from public.housing_listings where id=p_listing and published;
  if not found or listing.owner_id=member then raise exception 'Listing unavailable' using errcode='22023'; end if;
  if p_move_in is null or p_move_out is null or p_move_in < today
    or p_move_in > today + 365 or p_move_out <= p_move_in
    or p_move_out > (p_move_in + interval '36 months')::date
    or (not listing.short_stay and p_move_out < (p_move_in + make_interval(months=>listing.min_months))::date)
  then raise exception 'Invalid dates' using errcode='22023'; end if;
  dates := daterange(p_move_in,p_move_out,'[)');
  perform pg_advisory_xact_lock(hashtextextended(p_listing::text,631));
  select id into booking_id from public.listing_reservations
    where listing_id=p_listing and guest_id=member and stay=dates and status in ('requested','accepted');
  if booking_id is not null then return booking_id; end if;
  if exists(select 1 from public.listing_reservations where listing_id=p_listing and status='accepted' and stay && dates)
  then raise exception 'Dates are already reserved' using errcode='P0001'; end if;
  insert into public.listing_reservations(listing_id,guest_id,host_id,listing_title,stay)
    values(p_listing,member,listing.owner_id,listing.name,dates) returning id into booking_id;
  return booking_id;
end
$reservation$;

create function public.change_listing_reservation(p_reservation uuid,p_new_status text)
returns boolean language plpgsql security definer set search_path='' as $reservation$
declare
  member uuid := auth.uid();
  booking public.listing_reservations%rowtype;
begin
  select * into booking from public.listing_reservations where id=p_reservation and member in (guest_id,host_id);
  if not found then raise exception 'Reservation unavailable' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(booking.listing_id::text,631));
  select * into booking from public.listing_reservations where id=p_reservation;
  if p_new_status in ('accepted','declined') and member=booking.host_id and booking.status='requested' then
    if p_new_status='accepted' and (
      not exists(select 1 from public.housing_listings where id=booking.listing_id and published)
      or lower(booking.stay) < (now() at time zone 'Asia/Seoul')::date
      or exists(select 1 from public.listing_reservations where listing_id=booking.listing_id and status='accepted' and stay && booking.stay)
    ) then raise exception 'Dates are unavailable' using errcode='P0001'; end if;
  elsif p_new_status='cancelled' and booking.status in ('requested','accepted') then
    if lower(booking.stay) <= (now() at time zone 'Asia/Seoul')::date and booking.status='accepted' then
      raise exception 'Stay has already started' using errcode='22023';
    end if;
  else
    return false;
  end if;
  update public.listing_reservations set status=p_new_status where id=booking.id;
  return true;
end
$reservation$;

revoke all on function public.request_listing_reservation(uuid,date,date) from public,anon,authenticated;
revoke all on function public.change_listing_reservation(uuid,text) from public,anon,authenticated;
grant execute on function public.request_listing_reservation(uuid,date,date) to authenticated;
grant execute on function public.change_listing_reservation(uuid,text) to authenticated;
notify pgrst,'reload schema';
