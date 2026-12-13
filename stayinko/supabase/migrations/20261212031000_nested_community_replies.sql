alter table public.community_replies
 add column parent_id uuid,
 add constraint community_replies_post_id_id_unique unique (post_id,id),
 add constraint community_replies_parent_same_post foreign key (post_id,parent_id)
   references public.community_replies(post_id,id) on delete cascade,
 add constraint community_replies_not_own_parent check (id<>parent_id);
create index community_replies_thread_order on public.community_replies(post_id,parent_id,created_at desc,id desc);
grant select(parent_id) on public.community_replies to anon,authenticated;
grant insert(parent_id) on public.community_replies to authenticated;

create function stayinko_private.require_top_level_reply_parent()
returns trigger language plpgsql set search_path='' as $$
begin
 if new.parent_id is not null and not exists (
   select 1 from public.community_replies
   where post_id=new.post_id and id=new.parent_id and parent_id is null
 ) then raise exception 'Comment unavailable for replies' using errcode='22023'; end if;
 return new;
end;
$$;
create trigger community_replies_check_parent before insert on public.community_replies
 for each row execute function stayinko_private.require_top_level_reply_parent();
notify pgrst,'reload schema';
