alter table stayinko_private.listing_review_documents
 add column review_note text check(char_length(btrim(review_note)) between 5 and 1000);

alter table stayinko_private.operator_activity_log
 drop constraint operator_activity_log_action_check,
 drop constraint operator_activity_log_outcome_check,
 add check(action in('report_decision','listing_approval','help_status','account_deletion','premium_access','housing_review')),
 add check(outcome in('dismissed','hidden','approved','accepted','completed','granted','revoked','changes_requested'));

create or replace function public.submit_housing_review(p_listing uuid,p_path text,p_registration text)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.housing_listings where id=p_listing and owner_id=auth.uid() for update;
 if not found then raise exception 'Access denied' using errcode='42501'; end if;
 if (storage.foldername(p_path))[1] is distinct from auth.uid()::text or not exists (
   select 1 from storage.objects where bucket_id='housing-documents' and name=p_path
 ) then raise exception 'Evidence missing' using errcode='22023'; end if;
 insert into stayinko_private.listing_review_documents(listing_id,path,registration_number)
 values(p_listing,p_path,btrim(p_registration))
 on conflict(listing_id) do update set path=excluded.path,registration_number=excluded.registration_number,submitted_at=now(),review_note=null;
 update public.housing_listings set published=false,reviewed_at=null,reviewed_by=null where id=p_listing;
end;
$$;

create or replace function public.operator_housing_reviews()
returns table(id uuid,name text,city text,description text,registration_number text,path text,revision text)
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid()) then
  raise exception 'Access denied' using errcode='42501';
 end if;
 return query select l.id,l.name,l.city,l.description,d.registration_number,d.path,md5(to_jsonb(l)::text || d.registration_number || extract(epoch from d.submitted_at)::text)
 from public.housing_listings l join stayinko_private.listing_review_documents d on d.listing_id=l.id
 where d.review_note is null and l.reviewed_at is null and not l.moderation_hidden order by d.submitted_at,l.id limit 50;
end;
$$;

create or replace function public.approve_housing_listing(p_listing uuid,p_path text,p_revision text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid()) then
  raise exception 'Access denied' using errcode='42501';
 end if;
 perform 1 from public.housing_listings where id=p_listing for update;
 update public.housing_listings l set reviewed_at=now(),reviewed_by=auth.uid(),published=true
 where l.id=p_listing and l.reviewed_at is null and not l.moderation_hidden
 and exists(select 1 from stayinko_private.listing_review_documents d
  where d.review_note is null and d.listing_id=l.id and d.path=p_path and md5(to_jsonb(l)::text || d.registration_number || extract(epoch from d.submitted_at)::text)=p_revision);
 return found;
end;
$$;

create function public.request_housing_review_changes(p_listing uuid,p_path text,p_revision text,p_note text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid()) then
  raise exception 'Access denied' using errcode='42501';
 end if;
 if coalesce(char_length(btrim(p_note)),0) not between 5 and 1000 then
  raise exception 'Review note must be between 5 and 1000 characters' using errcode='22023';
 end if;
 perform 1 from public.housing_listings where id=p_listing for update;
 update stayinko_private.listing_review_documents d set review_note=btrim(p_note)
 from public.housing_listings l
 where l.id=p_listing and d.listing_id=l.id and d.path=p_path and d.review_note is null
 and l.reviewed_at is null and not l.moderation_hidden
 and md5(to_jsonb(l)::text || d.registration_number || extract(epoch from d.submitted_at)::text)=p_revision;
 if not found then return false; end if;
 insert into stayinko_private.operator_activity_log(operator_id,action,reference_id,outcome)
 values(auth.uid(),'housing_review',p_listing,'changes_requested');
 return true;
end;
$$;

create function public.my_housing_review_statuses(p_listings uuid[])
returns table(id uuid,status text,review_note text)
language sql stable security definer set search_path='' as $$
 select l.id,case when l.moderation_hidden then 'restricted'
                  when l.reviewed_at is not null then 'approved'
                  when d.review_note is not null then 'changes_requested'
                  when d.listing_id is null then 'evidence_needed'
                  else 'pending' end,d.review_note
 from public.housing_listings l left join stayinko_private.listing_review_documents d on d.listing_id=l.id
 where l.owner_id=auth.uid() and l.id=any(p_listings[1:100]);
$$;
revoke all on function public.request_housing_review_changes(uuid,text,text,text),
 public.my_housing_review_statuses(uuid[]) from public,anon;
grant execute on function public.request_housing_review_changes(uuid,text,text,text),
 public.my_housing_review_statuses(uuid[]) to authenticated;
notify pgrst,'reload schema';
