create function stayinko_private.is_report_attachment(p_bucket text, p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select case p_bucket
    when 'community-media' then exists (
      select 1 from stayinko_private.content_reports r
      where r.kind = 'post'
        and (r.original -> 'media') @> jsonb_build_array(jsonb_build_object('path',p_path))
    )
    when 'housing-photos' then exists (
      select 1 from stayinko_private.content_reports r
      where r.kind = 'listing' and (r.original -> 'photos') ? p_path
    )
    else false
  end;
$$;

create function stayinko_private.can_review_report_attachment(p_bucket text, p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from stayinko_private.help_operators where user_id = auth.uid()
  ) and stayinko_private.is_report_attachment(p_bucket,p_path);
$$;
revoke all on function stayinko_private.is_report_attachment(text,text),
  stayinko_private.can_review_report_attachment(text,text) from public,anon;
grant execute on function stayinko_private.is_report_attachment(text,text),
  stayinko_private.can_review_report_attachment(text,text) to authenticated;

create policy "Operators read preserved report attachments"
on storage.objects for select to authenticated
using (stayinko_private.can_review_report_attachment(bucket_id,name));

alter policy "Members delete their own community media" on storage.objects using (
  bucket_id = 'community-media'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and not stayinko_private.is_report_attachment(bucket_id,name)
);
alter policy "Hosts remove their listing photos" on storage.objects using (
  bucket_id = 'housing-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and not stayinko_private.is_report_attachment(bucket_id,name)
);
