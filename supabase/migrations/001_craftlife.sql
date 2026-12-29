create table public.admin_users (
 user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.admin_users enable row level security;
revoke all on public.admin_users from anon, authenticated;
grant select on public.admin_users to authenticated;
create policy "admin reads own membership" on public.admin_users for select to authenticated using (user_id = auth.uid());

create table public.models (
 slug text primary key check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
 data jsonb not null check (data->>'slug' = slug),
 owner_id uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 published boolean not null default false
);
alter table public.models enable row level security;
grant select on public.models to anon, authenticated;
grant insert, update on public.models to authenticated;
create policy "public published models" on public.models for select using (published);
create policy "admin reads own models" on public.models for select to authenticated using (owner_id = auth.uid() and exists (select 1 from public.admin_users where user_id=auth.uid()));
create policy "admin inserts own models" on public.models for insert to authenticated with check (owner_id = auth.uid() and exists (select 1 from public.admin_users where user_id=auth.uid()));
create policy "admin modifies own models" on public.models for update to authenticated using (owner_id = auth.uid() and exists (select 1 from public.admin_users where user_id=auth.uid())) with check (owner_id = auth.uid() and exists (select 1 from public.admin_users where user_id=auth.uid()));
insert into storage.buckets (id,name,public,file_size_limit) values ('model-assets','model-assets',true,52428800) on conflict(id) do nothing;
create policy "admin uploads owned assets" on storage.objects for insert to authenticated with check (bucket_id='model-assets' and (storage.foldername(name))[1]=auth.uid()::text and exists (select 1 from public.admin_users where user_id=auth.uid()));
create policy "admin reads owned assets" on storage.objects for select to authenticated using (bucket_id='model-assets' and (storage.foldername(name))[1]=auth.uid()::text and exists (select 1 from public.admin_users where user_id=auth.uid()));
create policy "admin removes owned assets" on storage.objects for delete to authenticated using (bucket_id='model-assets' and (storage.foldername(name))[1]=auth.uid()::text and exists (select 1 from public.admin_users where user_id=auth.uid()));

