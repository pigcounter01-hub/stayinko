insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('housing-documents','housing-documents',false,8388608,array['application/pdf','image/jpeg','image/png']);

create table stayinko_private.listing_review_documents (
 listing_id uuid primary key references public.housing_listings(id) on delete cascade,
 path text not null unique,
 registration_number text not null check (length(registration_number) between 3 and 80),
 submitted_at timestamptz not null default now()
);
alter table stayinko_private.listing_review_documents enable row level security;

create function stayinko_private.can_read_housing_document(p_path text)
returns boolean language sql stable security definer set search_path='' as $$
 select (storage.foldername(p_path))[1]=auth.uid()::text
 or (
  exists(select 1 from stayinko_private.help_operators where user_id=auth.uid())
  and exists(select 1 from stayinko_private.listing_review_documents where path=p_path)
 );
$$;
revoke all on function stayinko_private.can_read_housing_document(text) from public,anon;
grant execute on function stayinko_private.can_read_housing_document(text) to authenticated;
create policy "Hosts upload private housing evidence" on storage.objects for insert to authenticated
with check (bucket_id='housing-documents' and (storage.foldername(name))[1]=auth.uid()::text);
create policy "Owners and operators read housing evidence" on storage.objects for select to authenticated
using (bucket_id='housing-documents' and stayinko_private.can_read_housing_document(name));

create function public.submit_housing_review(p_listing uuid,p_path text,p_registration text)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.housing_listings where id=p_listing and owner_id=auth.uid() for update;
 if not found then raise exception 'Access denied' using errcode='42501'; end if;
 if (storage.foldername(p_path))[1] is distinct from auth.uid()::text or not exists (
   select 1 from storage.objects where bucket_id='housing-documents' and name=p_path
 ) then raise exception 'Evidence missing' using errcode='22023'; end if;
 insert into stayinko_private.listing_review_documents(listing_id,path,registration_number)
 values(p_listing,p_path,btrim(p_registration))
 on conflict(listing_id) do update set path=excluded.path,registration_number=excluded.registration_number,submitted_at=now();
 update public.housing_listings set published=false,reviewed_at=null,reviewed_by=null where id=p_listing;
end;
$$;

create function public.operator_housing_reviews()
returns table(id uuid,name text,city text,description text,registration_number text,path text,revision text)
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid()) then
  raise exception 'Access denied' using errcode='42501';
 end if;
 return query select l.id,l.name,l.city,l.description,d.registration_number,d.path,md5(to_jsonb(l)::text || d.registration_number)
 from public.housing_listings l join stayinko_private.listing_review_documents d on d.listing_id=l.id
 where l.reviewed_at is null and not l.moderation_hidden order by d.submitted_at,l.id limit 50;
end;
$$;

drop function public.approve_housing_listing(uuid);
create function public.approve_housing_listing(p_listing uuid,p_path text,p_revision text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid()) then
  raise exception 'Access denied' using errcode='42501';
 end if;
 perform 1 from public.housing_listings where id=p_listing for update;
 update public.housing_listings l set reviewed_at=now(),reviewed_by=auth.uid(),published=true
 where l.id=p_listing and l.reviewed_at is null and not l.moderation_hidden
 and exists(select 1 from stayinko_private.listing_review_documents d
  where d.listing_id=l.id and d.path=p_path and md5(to_jsonb(l)::text || d.registration_number)=p_revision);
 return found;
end;
$$;

revoke all on function public.submit_housing_review(uuid,text,text),
 public.operator_housing_reviews(),public.approve_housing_listing(uuid,text,text) from public,anon;
grant execute on function public.submit_housing_review(uuid,text,text),
 public.operator_housing_reviews(),public.approve_housing_listing(uuid,text,text) to authenticated;
notify pgrst,'reload schema';
