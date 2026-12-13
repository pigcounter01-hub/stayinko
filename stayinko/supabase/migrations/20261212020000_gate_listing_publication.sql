alter table public.housing_listings
  alter column published set default false,
  add column reviewed_at timestamptz,
  add column reviewed_by uuid references auth.users(id) on delete set null;
grant select (reviewed_at) on public.housing_listings to authenticated;

update public.housing_listings set published = false where published;

create function stayinko_private.enforce_listing_review()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if (to_jsonb(new) - array['published','reviewed_at','reviewed_by','moderation_hidden'])
      is distinct from (to_jsonb(old) - array['published','reviewed_at','reviewed_by','moderation_hidden']) then
      new.reviewed_at := null;
      new.reviewed_by := null;
      new.published := false;
    end if;
  end if;
  if new.published and new.reviewed_at is null then
    raise exception 'Listing requires operator approval' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger enforce_listing_review before insert or update on public.housing_listings
  for each row execute function stayinko_private.enforce_listing_review();

create function public.approve_housing_listing(p_listing uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from stayinko_private.help_operators where user_id = auth.uid()) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  update public.housing_listings
    set reviewed_at = now(), reviewed_by = auth.uid(), published = true
    where id = p_listing and reviewed_at is null and not moderation_hidden;
  return found;
end;
$$;
revoke all on function public.approve_housing_listing(uuid) from public, anon, authenticated;
grant execute on function public.approve_housing_listing(uuid) to authenticated;
notify pgrst,'reload schema';
