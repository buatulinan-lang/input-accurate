-- Input Accurate MFlash — Supabase PostgreSQL Schema & Row Level Security
-- Safe to run multiple times (idempotent). Uses prefix `mflash_*` to avoid colliding with `inacc_*` tables.

-- 1. Core tables
create table if not exists public.mflash_users (
  id text primary key,
  uid text unique not null,
  email text not null,
  role text not null default 'CREW_STORE',
  active boolean not null default true,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_mflash_users_uid on public.mflash_users (uid);
create index if not exists idx_mflash_users_email on public.mflash_users (lower(email));

create table if not exists public.mflash_staff_profiles (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mflash_inventory (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mflash_suppliers (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mflash_catalog_requests (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mflash_purchase_orders (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mflash_service_orders (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mflash_scrap_orders (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mflash_notifications (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mflash_accurate_secrets (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mflash_branches (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mflash_meta (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Security helper functions (SECURITY DEFINER with fixed search_path)
create or replace function public.mflash_is_superadmin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    auth.uid() is not null
    and (
      lower(coalesce(auth.jwt() ->> 'email', '')) in (
        'tuankucing@gmail.com',
        'ibrahim@mflash.id',
        'prana.hadi@mflash.id'
      )
      or exists (
        select 1
        from public.mflash_users u
        where u.uid = auth.uid()::text
          and u.active = true
          and u.role = 'SUPERADMIN'
      )
    );
$$;

create or replace function public.mflash_is_active_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    auth.uid() is not null
    and (
      public.mflash_is_superadmin()
      or exists (
        select 1
        from public.mflash_users u
        where u.uid = auth.uid()::text
          and u.active = true
      )
    );
$$;

create or replace function public.mflash_has_role(target_role text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    auth.uid() is not null
    and (
      public.mflash_is_superadmin()
      or exists (
        select 1
        from public.mflash_users u
        where u.uid = auth.uid()::text
          and u.active = true
          and u.role = target_role
      )
    );
$$;

-- 3. Enable Row Level Security on all tables
alter table public.mflash_users enable row level security;
alter table public.mflash_staff_profiles enable row level security;
alter table public.mflash_inventory enable row level security;
alter table public.mflash_suppliers enable row level security;
alter table public.mflash_catalog_requests enable row level security;
alter table public.mflash_purchase_orders enable row level security;
alter table public.mflash_service_orders enable row level security;
alter table public.mflash_scrap_orders enable row level security;
alter table public.mflash_notifications enable row level security;
alter table public.mflash_accurate_secrets enable row level security;
alter table public.mflash_branches enable row level security;
alter table public.mflash_meta enable row level security;

-- 4. RLS Policies (drop-if-exists for idempotency)

-- mflash_users
drop policy if exists "mflash_users_select" on public.mflash_users;
create policy "mflash_users_select" on public.mflash_users
  for select to authenticated
  using (uid = auth.uid()::text or public.mflash_is_superadmin());

drop policy if exists "mflash_users_insert_self_or_superadmin" on public.mflash_users;
create policy "mflash_users_insert_self_or_superadmin" on public.mflash_users
  for insert to authenticated
  with check (
    public.mflash_is_superadmin()
    or (
      uid = auth.uid()::text
      and id = auth.uid()::text
      and role in ('CREW_STORE', 'STORE_LEADER')
      and active = true
    )
  );

drop policy if exists "mflash_users_update" on public.mflash_users;
create policy "mflash_users_update" on public.mflash_users
  for update to authenticated
  using (public.mflash_is_superadmin() or uid = auth.uid()::text)
  with check (
    public.mflash_is_superadmin()
    or (
      uid = auth.uid()::text
      and role = (select u.role from public.mflash_users u where u.uid = auth.uid()::text)
      and active = (select u.active from public.mflash_users u where u.uid = auth.uid()::text)
    )
  );

-- mflash_staff_profiles
drop policy if exists "mflash_staff_profiles_select" on public.mflash_staff_profiles;
create policy "mflash_staff_profiles_select" on public.mflash_staff_profiles
  for select to authenticated
  using (public.mflash_is_active_staff());

drop policy if exists "mflash_staff_profiles_insert" on public.mflash_staff_profiles;
create policy "mflash_staff_profiles_insert" on public.mflash_staff_profiles
  for insert to authenticated
  with check (public.mflash_is_superadmin());

drop policy if exists "mflash_staff_profiles_update" on public.mflash_staff_profiles;
create policy "mflash_staff_profiles_update" on public.mflash_staff_profiles
  for update to authenticated
  using (public.mflash_is_superadmin())
  with check (public.mflash_is_superadmin());

-- mflash_inventory
drop policy if exists "mflash_inventory_select" on public.mflash_inventory;
create policy "mflash_inventory_select" on public.mflash_inventory
  for select to authenticated
  using (public.mflash_is_active_staff());

drop policy if exists "mflash_inventory_insert" on public.mflash_inventory;
create policy "mflash_inventory_insert" on public.mflash_inventory
  for insert to authenticated
  with check (public.mflash_is_active_staff());

drop policy if exists "mflash_inventory_update" on public.mflash_inventory;
create policy "mflash_inventory_update" on public.mflash_inventory
  for update to authenticated
  using (public.mflash_is_active_staff())
  with check (public.mflash_is_active_staff());

-- mflash_suppliers
drop policy if exists "mflash_suppliers_select" on public.mflash_suppliers;
create policy "mflash_suppliers_select" on public.mflash_suppliers
  for select to authenticated
  using (public.mflash_is_active_staff());

drop policy if exists "mflash_suppliers_insert" on public.mflash_suppliers;
create policy "mflash_suppliers_insert" on public.mflash_suppliers
  for insert to authenticated
  with check (public.mflash_is_active_staff());

drop policy if exists "mflash_suppliers_update" on public.mflash_suppliers;
create policy "mflash_suppliers_update" on public.mflash_suppliers
  for update to authenticated
  using (public.mflash_is_active_staff())
  with check (public.mflash_is_active_staff());

-- mflash_catalog_requests
drop policy if exists "mflash_catalog_requests_select" on public.mflash_catalog_requests;
create policy "mflash_catalog_requests_select" on public.mflash_catalog_requests
  for select to authenticated
  using (public.mflash_is_active_staff());

drop policy if exists "mflash_catalog_requests_insert" on public.mflash_catalog_requests;
create policy "mflash_catalog_requests_insert" on public.mflash_catalog_requests
  for insert to authenticated
  with check (public.mflash_is_active_staff());

drop policy if exists "mflash_catalog_requests_update" on public.mflash_catalog_requests;
create policy "mflash_catalog_requests_update" on public.mflash_catalog_requests
  for update to authenticated
  using (public.mflash_is_active_staff())
  with check (public.mflash_is_active_staff());

-- mflash_purchase_orders
drop policy if exists "mflash_purchase_orders_select" on public.mflash_purchase_orders;
create policy "mflash_purchase_orders_select" on public.mflash_purchase_orders
  for select to authenticated
  using (public.mflash_is_active_staff());

drop policy if exists "mflash_purchase_orders_insert" on public.mflash_purchase_orders;
create policy "mflash_purchase_orders_insert" on public.mflash_purchase_orders
  for insert to authenticated
  with check (public.mflash_is_active_staff());

drop policy if exists "mflash_purchase_orders_update" on public.mflash_purchase_orders;
create policy "mflash_purchase_orders_update" on public.mflash_purchase_orders
  for update to authenticated
  using (public.mflash_is_active_staff())
  with check (public.mflash_is_active_staff());

-- mflash_service_orders
drop policy if exists "mflash_service_orders_select" on public.mflash_service_orders;
create policy "mflash_service_orders_select" on public.mflash_service_orders
  for select to authenticated
  using (public.mflash_is_active_staff());

drop policy if exists "mflash_service_orders_insert" on public.mflash_service_orders;
create policy "mflash_service_orders_insert" on public.mflash_service_orders
  for insert to authenticated
  with check (public.mflash_is_active_staff());

drop policy if exists "mflash_service_orders_update" on public.mflash_service_orders;
create policy "mflash_service_orders_update" on public.mflash_service_orders
  for update to authenticated
  using (public.mflash_is_active_staff())
  with check (public.mflash_is_active_staff());

-- mflash_scrap_orders
drop policy if exists "mflash_scrap_orders_select" on public.mflash_scrap_orders;
create policy "mflash_scrap_orders_select" on public.mflash_scrap_orders
  for select to authenticated
  using (public.mflash_is_active_staff());

drop policy if exists "mflash_scrap_orders_insert" on public.mflash_scrap_orders;
create policy "mflash_scrap_orders_insert" on public.mflash_scrap_orders
  for insert to authenticated
  with check (public.mflash_is_active_staff());

drop policy if exists "mflash_scrap_orders_update" on public.mflash_scrap_orders;
create policy "mflash_scrap_orders_update" on public.mflash_scrap_orders
  for update to authenticated
  using (public.mflash_is_active_staff())
  with check (public.mflash_is_active_staff());

-- mflash_notifications
drop policy if exists "mflash_notifications_select" on public.mflash_notifications;
create policy "mflash_notifications_select" on public.mflash_notifications
  for select to authenticated
  using (public.mflash_is_active_staff());

drop policy if exists "mflash_notifications_insert" on public.mflash_notifications;
create policy "mflash_notifications_insert" on public.mflash_notifications
  for insert to authenticated
  with check (public.mflash_is_active_staff());

drop policy if exists "mflash_notifications_update" on public.mflash_notifications;
create policy "mflash_notifications_update" on public.mflash_notifications
  for update to authenticated
  using (public.mflash_is_active_staff())
  with check (public.mflash_is_active_staff());

-- mflash_accurate_secrets (LOCKED FROM BROWSER CLIENTS — Accurate tokens managed strictly server-side via inacc-api)
drop policy if exists "mflash_accurate_secrets_select" on public.mflash_accurate_secrets;
create policy "mflash_accurate_secrets_select" on public.mflash_accurate_secrets
  for select to authenticated
  using (false);

drop policy if exists "mflash_accurate_secrets_insert" on public.mflash_accurate_secrets;
create policy "mflash_accurate_secrets_insert" on public.mflash_accurate_secrets
  for insert to authenticated
  with check (false);

drop policy if exists "mflash_accurate_secrets_update" on public.mflash_accurate_secrets;
create policy "mflash_accurate_secrets_update" on public.mflash_accurate_secrets
  for update to authenticated
  using (false)
  with check (false);

-- mflash_branches
drop policy if exists "mflash_branches_select" on public.mflash_branches;
create policy "mflash_branches_select" on public.mflash_branches
  for select to authenticated
  using (public.mflash_is_active_staff());

drop policy if exists "mflash_branches_insert" on public.mflash_branches;
create policy "mflash_branches_insert" on public.mflash_branches
  for insert to authenticated
  with check (public.mflash_is_superadmin());

drop policy if exists "mflash_branches_update" on public.mflash_branches;
create policy "mflash_branches_update" on public.mflash_branches
  for update to authenticated
  using (public.mflash_is_superadmin())
  with check (public.mflash_is_superadmin());

-- mflash_meta
drop policy if exists "mflash_meta_select" on public.mflash_meta;
create policy "mflash_meta_select" on public.mflash_meta
  for select to authenticated
  using (public.mflash_is_active_staff());

drop policy if exists "mflash_meta_insert" on public.mflash_meta;
create policy "mflash_meta_insert" on public.mflash_meta
  for insert to authenticated
  with check (public.mflash_is_active_staff());

drop policy if exists "mflash_meta_update" on public.mflash_meta;
create policy "mflash_meta_update" on public.mflash_meta
  for update to authenticated
  using (public.mflash_is_active_staff())
  with check (public.mflash_is_active_staff());

-- 5. Enable Supabase Realtime publication for live operational updates
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'mflash_users',
    'mflash_staff_profiles',
    'mflash_inventory',
    'mflash_suppliers',
    'mflash_catalog_requests',
    'mflash_purchase_orders',
    'mflash_service_orders',
    'mflash_scrap_orders',
    'mflash_notifications',
    'mflash_branches'
  ]
  loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    exception
      when duplicate_object then null;
      when undefined_object then null;
    end;
  end loop;
end $$;
