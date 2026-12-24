-- 모든 글(방 있어요/구해요/질문/생활정보)에 사진·숏츠(짧은 동영상)·글 첨부.
-- 동영상도 사진과 같은 심사 흐름을 탄다: 승인 전에는 작성자·운영자만 본다.
-- 적용 순서: 이 마이그레이션을 운영 DB에 먼저 적용한 뒤 프론트를 배포한다.

-- 기존에 이미 공개돼 있던 동영상 첨부는 가시성을 유지한다(승인 처리).
insert into stayinko_private.community_photo_reviews(path,owner_id,post_id,status,submitted_at)
select distinct on (file->>'path') file->>'path',p.author_id,p.id,'approved',p.created_at
from public.community_posts p
cross join lateral jsonb_array_elements(p.media) file
where split_part(file->>'path','/',1)=p.author_id::text
  and (coalesce(lower(file->>'type') like 'video/%',false)
    or coalesce(file->>'path' ~* '\.(mp4|webm|mov)$',false))
on conflict(path) do nothing;

-- 심사 대상 판정을 사진에서 사진+동영상으로 넓힌다. 함수 이름은 기존
-- 정책·트리거가 참조하므로 그대로 둔다.
create or replace function stayinko_private.is_community_photo(p_path text,p_type text)
returns boolean language sql immutable set search_path='' as $$
  select coalesce(lower(p_type) like 'image/%',false)
    or coalesce(lower(p_type) like 'video/%',false)
    or coalesce(p_path ~* '\.(jpe?g|png|webp|gif|mp4|webm|mov)$',false);
$$;

-- 방 글 새 첨부 허용 형식에 숏츠 동영상(MP4/WebM/MOV)을 추가한다.
create or replace function stayinko_private.track_community_post_edit()
returns trigger language plpgsql security invoker set search_path=''
as $$
declare
  original_media jsonb := case when tg_op='UPDATE' then old.media else '[]'::jsonb end;
begin
  if new.post_details->>'kind'='room' and exists (
    select 1 from jsonb_array_elements(new.media) photo
    where not original_media @> jsonb_build_array(photo)
      and coalesce(photo->>'type','') not in (
        'image/jpeg','image/png','image/webp',
        'video/mp4','video/webm','video/quicktime')
  ) then
    raise exception using errcode='PT422',
      message='Room posts accept JPG, PNG, or WebP photos and MP4, WebM, or MOV short videos.';
  end if;
  if tg_op='UPDATE' and (old.category,old.subject,old.body,old.topic,old.area,old.region,old.media,old.post_details)
    is distinct from (new.category,new.subject,new.body,new.topic,new.area,new.region,new.media,new.post_details)
  then
    new.edited_at := statement_timestamp();
  end if;
  return new;
end;
$$;

revoke all on function stayinko_private.track_community_post_edit() from public,anon,authenticated;

-- 버킷 제한을 명시한다: 파일당 25MB, 사진+동영상 형식만.
update storage.buckets
set file_size_limit=26214400,
    allowed_mime_types=array['image/jpeg','image/png','image/webp','image/gif',
      'video/mp4','video/webm','video/quicktime']
where id='community-media';

notify pgrst,'reload schema';
