create table stayinko_private.community_submission_limits (
 member_id uuid not null references auth.users(id) on delete cascade,
 action text not null check(action in ('post','reply','report')),
 accepted_at timestamptz[] not null,
 primary key(member_id,action)
);
alter table stayinko_private.community_submission_limits enable row level security;
revoke all on stayinko_private.community_submission_limits from public,anon,authenticated;

create function stayinko_private.limit_community_submission()
returns trigger language plpgsql security definer set search_path='' as $$
declare actor uuid; action_key text; maximum integer; accepted_time timestamptz:=clock_timestamp();
declare cutoff timestamptz;
begin
 case tg_table_name
  when 'community_posts' then
   actor:=new.author_id; action_key:='post'; maximum:=8; cutoff:=accepted_time-interval '5 minutes';
  when 'community_replies' then
   actor:=new.author_id; action_key:='reply'; maximum:=20; cutoff:=accepted_time-interval '5 minutes';
  when 'content_reports' then
   actor:=new.reporter_id; action_key:='report'; maximum:=15; cutoff:=accepted_time-interval '1 hour';
  else raise exception 'Unsupported submission type';
 end case;

 insert into stayinko_private.community_submission_limits as limits(member_id,action,accepted_at)
 values(actor,action_key,array[accepted_time])
 on conflict(member_id,action) do update
 set accepted_at=array(
   select moment from unnest(limits.accepted_at) as previous(moment) where moment>cutoff
 )||accepted_time
 where (select count(*) from unnest(limits.accepted_at) as previous(moment) where moment>cutoff)<maximum;

 if not found then
  raise exception 'Too many submissions. Wait before trying again.' using errcode='PT429';
 end if;
 return new;
end;
$$;
revoke all on function stayinko_private.limit_community_submission() from public,anon,authenticated;
create trigger community_post_submission_limit after insert on public.community_posts
 for each row execute function stayinko_private.limit_community_submission();
create trigger community_reply_submission_limit after insert on public.community_replies
 for each row execute function stayinko_private.limit_community_submission();
create trigger community_report_submission_limit after insert on stayinko_private.content_reports
 for each row execute function stayinko_private.limit_community_submission();
