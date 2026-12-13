create table public.housing_listings (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 name text not null check (length(btrim(name)) between 1 and 100),
 city text not null check (city in ('Seoul','Busan','Daejeon','Gwangju')),
 type text not null check (type in ('studio','coliving','women_only','officeTel')),
 price integer not null check (price between 1 and 100000000),
 deposit integer not null check (deposit between 0 and 1000000000),
 station text not null default '' check (length(station) <= 80),
 min_months smallint not null default 1 check (min_months between 1 and 36),
 university text not null default '' check (length(university) <= 80),
 description text not null check (length(btrim(description)) between 1 and 2000),
 short_stay boolean not null default false,
 published boolean not null default true,
 created_at timestamptz not null default now()
);
create index on public.housing_listings(created_at desc,id desc) where published;
create index on public.housing_listings(owner_id,created_at desc);
alter table public.housing_listings enable row level security;
revoke all on public.housing_listings from public,anon,authenticated;
grant select (id,name,city,type,price,deposit,station,min_months,university,description,short_stay,published,created_at) on public.housing_listings to anon,authenticated;
grant select (owner_id) on public.housing_listings to authenticated;
grant insert (name,city,type,price,deposit,station,min_months,university,description,short_stay,published),
update (name,city,type,price,deposit,station,min_months,university,description,short_stay,published)
on public.housing_listings to authenticated;
create policy "Read published listings" on public.housing_listings for select to anon,authenticated using (published);
create policy "Read own hidden listings" on public.housing_listings for select to authenticated using (owner_id=(select auth.uid()));
create policy "Create own listings" on public.housing_listings for insert to authenticated with check (owner_id=(select auth.uid()));
create policy "Update own listings" on public.housing_listings for update to authenticated using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()));
notify pgrst,'reload schema';
