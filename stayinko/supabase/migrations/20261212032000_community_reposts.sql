alter table public.community_posts
 add column quote_id uuid references public.community_posts(id) on delete set null,
 add column is_repost boolean not null default false,
 drop constraint community_posts_check,
 add constraint community_posts_has_content check (
  body ~ '[^[:space:]]' or jsonb_array_length(media)>0 or is_repost
 );
create index community_posts_quote_idx on public.community_posts(quote_id) where quote_id is not null;
grant insert(quote_id) on public.community_posts to authenticated;
create function stayinko_private.validate_community_repost()
returns trigger language plpgsql set search_path='' as $$
begin
 if new.quote_id is not null then
  if not exists(select 1 from public.community_posts where id=new.quote_id and not moderation_hidden)
  then raise exception 'Original post unavailable' using errcode='22023'; end if;
  new.is_repost := true;
 end if;
 return new;
end;
$$;
create trigger validate_community_repost before insert on public.community_posts
 for each row execute function stayinko_private.validate_community_repost();
notify pgrst,'reload schema';
