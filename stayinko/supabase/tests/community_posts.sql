-- Run on a disposable development database after applying the migration.
-- Every write below is rolled back.
begin;

insert into auth.users (id, email)
values
  ('2bb74395-c045-451c-bce4-777a8ba99010', 'stayinko-rls-a@example.invalid'),
  ('205e08fe-a2dc-4bbd-8784-ce7477a37634', 'stayinko-rls-b@example.invalid');

set local role authenticated;
select set_config('request.jwt.claim.sub', '2bb74395-c045-451c-bce4-777a8ba99010', true);

do $$
declare new_post uuid; owner uuid; updated_count int;
begin
  insert into public.community_posts (subject, body)
  values ('StayInKo RLS fixture', 'A community post')
  returning id, author_id into new_post, owner;
  if owner <> auth.uid() then raise exception 'Author should come from the authenticated session'; end if;

  update public.community_posts set body = 'Edited by owner' where id = new_post;
  get diagnostics updated_count = row_count;
  if updated_count <> 1 then raise exception 'Owner should be able to edit their post'; end if;

  begin
    insert into public.community_posts (author_id, body)
    values ('205e08fe-a2dc-4bbd-8784-ce7477a37634', 'Forged author');
    raise exception 'Author ID override was allowed';
  exception when insufficient_privilege then null;
  end;

  begin
    update public.community_posts set author_id = '205e08fe-a2dc-4bbd-8784-ce7477a37634' where id = new_post;
    raise exception 'Author transfer was allowed';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.community_posts (body) values (E'  \t\n');
    raise exception 'Whitespace-only post was allowed';
  exception when check_violation then null;
  end;

  perform set_config('stayinko.test_post_id', new_post::text, true);
end $$;

select set_config('request.jwt.claim.sub', '205e08fe-a2dc-4bbd-8784-ce7477a37634', true);
do $$
declare post_id uuid := current_setting('stayinko.test_post_id')::uuid; changed int;
begin
  if not exists (select from public.community_posts where id = post_id and body = 'Edited by owner') then
    raise exception 'A second member should be able to read the post';
  end if;

  update public.community_posts set body = 'Tampered by another member' where id = post_id;
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'A second member was allowed to edit the post'; end if;

  delete from public.community_posts where id = post_id;
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'A second member was allowed to delete the post'; end if;
end $$;

reset role;
set local role anon;
do $$
begin
  begin
    perform id from public.community_posts limit 1;
    raise exception 'Anonymous read was allowed';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '2bb74395-c045-451c-bce4-777a8ba99010', true);
do $$
declare changed int;
begin
  delete from public.community_posts where id = current_setting('stayinko.test_post_id')::uuid;
  get diagnostics changed = row_count;
  if changed <> 1 then raise exception 'Owner should be able to delete their post'; end if;
end $$;

rollback;
