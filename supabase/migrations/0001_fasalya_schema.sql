-- ============================================================================
-- FASALYA ("From Farmers to Every Home.")
-- Hardened Supabase PostgreSQL Schema, RLS Policies, Atomic Checkout RPCs,
-- Safe Public Views, and Storage Policies
-- Migration: 0001_fasalya_schema.sql
--
-- Security Hardening Summary:
-- 1. Farmer Onboarding: Direct INSERT/UPDATE on `farmer_profiles` is revoked
--    from clients. Onboarding uses `register_as_farmer()` (pending state) and
--    updates use `update_farmer_profile()`; verification is admin-only.
-- 2. SECURITY DEFINER Hardening: All SECURITY DEFINER functions set
--    `search_path = ''`, schema-qualify all objects, and enforce least-privilege
--    EXECUTE grants (`PUBLIC`/`anon` revoked unless required by storefront).
-- 3. Public Farmer View: `public_farmer_profiles` uses `security_invoker = true`
--    + `security_barrier = true` over `list_verified_farmer_profiles()`,
--    showing ONLY approved, verified farmers with zero phone/FPO/user_id leaks.
-- 4. Order Concurrency: `create_checkout_order`, `farmer_update_order_item_status`,
--    and `buyer_cancel_order` follow a strict `orders -> order_items -> products`
--    lock order (`FOR UPDATE`), rechecking statuses after lock acquisition.
-- 5. Buyer Segment Validation: `create_checkout_order` and profile guards verify
--    `buyer_segment` (`household`, `horeca`, `retailer`) against `profiles.role`.
-- 6. Storage Security: `product-images` bucket allows public reads and restricts
--    uploads/edits/deletes to onboarded farmers under `<auth.uid()>/...`.
--
-- IMPORTANT: Never expose Supabase `service_role` keys in frontend code.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- Shared Trigger Function: Keep `updated_at` current (`TIMESTAMPTZ` is UTC)
-- ----------------------------------------------------------------------------
create or replace function public.handle_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

revoke all on function public.handle_updated_at() from public, anon, authenticated;

-- ============================================================================
-- 1. PROFILES
-- 1:1 with `auth.users`. Supports Customer, Restaurant, Retailer, and Farmer.
-- ============================================================================
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role text not null default 'customer'
    check (role in ('customer', 'farmer', 'restaurant', 'retailer')),
  full_name text not null,
  phone text,
  email text,
  business_name text,
  default_segment text not null default 'household'
    check (default_segment in ('household', 'horeca', 'retailer')),
  preferred_language text not null default 'en'
    check (preferred_language in ('en', 'kn', 'te', 'hi')),
  city text,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create index if not exists idx_profiles_role on public.profiles (role);
create index if not exists idx_profiles_city on public.profiles (city);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row
  execute function public.handle_updated_at();

-- Defense-in-depth trigger: Prevent authenticated clients from mutating `role`
-- or claiming an unauthorized `default_segment` for their role.
create or replace function public.guard_profile_sensitive_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if new.role is distinct from old.role then
      raise exception 'Direct profile role updates are not permitted. Use the farmer onboarding workflow.';
    end if;

    if new.default_segment is distinct from old.default_segment then
      if (old.role = 'customer' and new.default_segment <> 'household')
         or (old.role = 'restaurant' and new.default_segment not in ('horeca', 'household'))
         or (old.role = 'retailer' and new.default_segment not in ('retailer', 'household'))
         or (old.role = 'farmer' and new.default_segment <> 'household') then
        raise exception 'Segment "%" is not permitted for account role "%".', new.default_segment, old.role;
      end if;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.guard_profile_sensitive_fields() from public, anon, authenticated;

drop trigger if exists trg_profiles_guard_role on public.profiles;
create trigger trg_profiles_guard_role
  before update on public.profiles
  for each row
  execute function public.guard_profile_sensitive_fields();

-- Signup provisioning: Never trust `raw_user_meta_data` for `'farmer'` role.
-- Farmer onboarding must go through `register_as_farmer()` and admin approval.
--
-- DEMO-ONLY BUSINESS ROLE NOTICE (College Project Demonstration):
-- The `'restaurant'` and `'retailer'` signup roles are accepted directly from
-- client signup metadata as self-declared roles without administrative business
-- verification (no GSTIN, trade license, or manual approval check). This is NOT
-- production-ready business verification. A real deployment must require
-- administrative business verification before granting `'horeca'` or `'retailer'`
-- wholesale pricing and bulk procurement eligibility.
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  requested_role text;
  safe_role text;
  meta_lang text;
begin
  requested_role := coalesce(new.raw_user_meta_data ->> 'role', 'customer');
  if requested_role in ('customer', 'restaurant', 'retailer') then
    safe_role := requested_role;
  else
    safe_role := 'customer';
  end if;

  meta_lang := coalesce(new.raw_user_meta_data ->> 'preferred_language', 'en');
  if meta_lang not in ('en', 'kn', 'te', 'hi') then
    meta_lang := 'en';
  end if;

  insert into public.profiles (
    id,
    role,
    full_name,
    phone,
    email,
    business_name,
    default_segment,
    preferred_language
  )
  values (
    new.id,
    safe_role,
    coalesce(
      nullif(pg_catalog.btrim(new.raw_user_meta_data ->> 'full_name'), ''),
      pg_catalog.split_part(coalesce(new.email, 'FASALYA User'), '@', 1)
    ),
    coalesce(new.phone, new.raw_user_meta_data ->> 'phone'),
    new.email,
    new.raw_user_meta_data ->> 'business_name',
    case
      when safe_role = 'restaurant' then 'horeca'
      when safe_role = 'retailer' then 'retailer'
      else 'household'
    end,
    meta_lang
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

revoke all on function public.handle_new_auth_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_auth_user();

-- ============================================================================
-- 2. FARMER PROFILES (Private Base Table + Secure Onboarding/Update RPCs)
-- Direct client INSERT/UPDATE is revoked; onboarding and farm edits go
-- exclusively through `register_as_farmer()` and `update_farmer_profile()`.
-- ============================================================================
create table if not exists public.farmer_profiles (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  user_id uuid not null unique references public.profiles (id) on delete cascade,
  farmer_name text not null,
  farm_name text not null,
  phone text not null,
  district text not null,
  state text not null,
  primary_crops text,
  fpo_member_id text,
  verification_status text not null default 'pending'
    check (verification_status in ('pending', 'approved', 'rejected')),
  is_verified boolean not null default false,
  verified_at timestamptz,
  verified_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create index if not exists idx_farmer_profiles_user_id on public.farmer_profiles (user_id);
create index if not exists idx_farmer_profiles_district_state on public.farmer_profiles (district, state);
create index if not exists idx_farmer_profiles_verification on public.farmer_profiles (verification_status, is_verified);

drop trigger if exists trg_farmer_profiles_updated_at on public.farmer_profiles;
create trigger trg_farmer_profiles_updated_at
  before update on public.farmer_profiles
  for each row
  execute function public.handle_updated_at();

-- Defense-in-depth trigger: Prevent non-privileged contexts from modifying
-- verification columns directly.
create or replace function public.guard_farmer_verification_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.verification_status := 'pending';
      new.is_verified := false;
      new.verified_at := null;
      new.verified_by := null;
    elsif tg_op = 'UPDATE' then
      if new.verification_status is distinct from old.verification_status
         or new.is_verified is distinct from old.is_verified
         or new.verified_at is distinct from old.verified_at
         or new.verified_by is distinct from old.verified_by
         or new.user_id is distinct from old.user_id then
        raise exception 'Farmer verification fields can only be updated by authorized verification processes.';
      end if;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.guard_farmer_verification_fields() from public, anon, authenticated;

drop trigger if exists trg_farmer_profiles_guard_verification on public.farmer_profiles;
create trigger trg_farmer_profiles_guard_verification
  before insert or update on public.farmer_profiles
  for each row
  execute function public.guard_farmer_verification_fields();

-- Secure Public Projection Function + Invoker View:
-- Exposes ONLY approved & verified farmers and omits `phone`, `fpo_member_id`,
-- `user_id`, `verified_by`, and `verified_at`.
create or replace function public.list_verified_farmer_profiles()
returns table (
  id uuid,
  farmer_name text,
  farm_name text,
  district text,
  state text,
  primary_crops text,
  is_verified boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    fp.id,
    fp.farmer_name,
    fp.farm_name,
    fp.district,
    fp.state,
    fp.primary_crops,
    fp.is_verified
  from public.farmer_profiles fp
  where fp.verification_status = 'approved'
    and fp.is_verified = true;
$$;

revoke all on function public.list_verified_farmer_profiles() from public;
grant execute on function public.list_verified_farmer_profiles() to anon, authenticated, service_role;

create or replace view public.public_farmer_profiles
with (security_invoker = true, security_barrier = true) as
select
  id,
  farmer_name,
  farm_name,
  district,
  state,
  primary_crops,
  is_verified
from public.list_verified_farmer_profiles();

revoke all on public.public_farmer_profiles from public, anon, authenticated, service_role;
grant select on public.public_farmer_profiles to anon, authenticated, service_role;

-- Sanctioned Farmer Registration RPC:
-- Creates a `pending` (unverified) farmer profile and upgrades `profiles.role`
-- to `'farmer'`. Fails if the user is already registered as a farmer.
create or replace function public.register_as_farmer(
  p_farmer_name text,
  p_farm_name text,
  p_phone text,
  p_district text,
  p_state text,
  p_primary_crops text default null,
  p_fpo_member_id text default null
)
returns public.farmer_profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_existing_id uuid;
  v_profile public.farmer_profiles;
begin
  if v_uid is null then
    raise exception 'Authentication required to register as a farmer.';
  end if;

  if nullif(pg_catalog.btrim(p_farmer_name), '') is null
     or nullif(pg_catalog.btrim(p_farm_name), '') is null
     or nullif(pg_catalog.btrim(p_phone), '') is null
     or nullif(pg_catalog.btrim(p_district), '') is null
     or nullif(pg_catalog.btrim(p_state), '') is null then
    raise exception 'Farmer name, farm name, phone, district, and state are required.';
  end if;

  select fp.id into v_existing_id
  from public.farmer_profiles fp
  where fp.user_id = v_uid
  for update;

  if found then
    raise exception 'Farmer profile already exists. Use update_farmer_profile() to edit farm details.';
  end if;

  insert into public.farmer_profiles (
    user_id,
    farmer_name,
    farm_name,
    phone,
    district,
    state,
    primary_crops,
    fpo_member_id,
    verification_status,
    is_verified
  )
  values (
    v_uid,
    pg_catalog.btrim(p_farmer_name),
    pg_catalog.btrim(p_farm_name),
    pg_catalog.btrim(p_phone),
    pg_catalog.btrim(p_district),
    pg_catalog.btrim(p_state),
    nullif(pg_catalog.btrim(p_primary_crops), ''),
    nullif(pg_catalog.btrim(p_fpo_member_id), ''),
    'pending',
    false
  )
  returning * into v_profile;

  update public.profiles
  set
    role = 'farmer',
    default_segment = 'household'
  where id = v_uid;

  return v_profile;
end;
$$;

revoke all on function public.register_as_farmer(text, text, text, text, text, text, text) from public, anon;
grant execute on function public.register_as_farmer(text, text, text, text, text, text, text) to authenticated;

-- Sanctioned Farmer Profile Update RPC:
-- Allows an onboarded farmer to update only their own non-verification details.
create or replace function public.update_farmer_profile(
  p_farmer_name text,
  p_farm_name text,
  p_phone text,
  p_district text,
  p_state text,
  p_primary_crops text default null,
  p_fpo_member_id text default null
)
returns public.farmer_profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.farmer_profiles;
begin
  if v_uid is null then
    raise exception 'Authentication required to update a farmer profile.';
  end if;

  if nullif(pg_catalog.btrim(p_farmer_name), '') is null
     or nullif(pg_catalog.btrim(p_farm_name), '') is null
     or nullif(pg_catalog.btrim(p_phone), '') is null
     or nullif(pg_catalog.btrim(p_district), '') is null
     or nullif(pg_catalog.btrim(p_state), '') is null then
    raise exception 'Farmer name, farm name, phone, district, and state are required.';
  end if;

  update public.farmer_profiles
  set
    farmer_name = pg_catalog.btrim(p_farmer_name),
    farm_name = pg_catalog.btrim(p_farm_name),
    phone = pg_catalog.btrim(p_phone),
    district = pg_catalog.btrim(p_district),
    state = pg_catalog.btrim(p_state),
    primary_crops = nullif(pg_catalog.btrim(p_primary_crops), ''),
    fpo_member_id = nullif(pg_catalog.btrim(p_fpo_member_id), '')
  where user_id = v_uid
  returning * into v_profile;

  if not found then
    raise exception 'Farmer profile not found. Complete farmer registration first.';
  end if;

  return v_profile;
end;
$$;

revoke all on function public.update_farmer_profile(text, text, text, text, text, text, text) from public, anon;
grant execute on function public.update_farmer_profile(text, text, text, text, text, text, text) to authenticated;

-- Admin / Backend-Only Verification Approval RPC (NOT executable by clients)
create or replace function public.approve_farmer_verification(
  p_farmer_profile_id uuid,
  p_decision text,
  p_verifier_id uuid default null
)
returns public.farmer_profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_updated public.farmer_profiles;
begin
  if p_decision not in ('approved', 'rejected', 'pending') then
    raise exception 'Invalid verification status: %', p_decision;
  end if;

  update public.farmer_profiles
  set
    verification_status = p_decision,
    is_verified = (p_decision = 'approved'),
    verified_at = case when p_decision = 'approved' then pg_catalog.now() else null end,
    verified_by = case when p_decision = 'approved' then p_verifier_id else null end
  where id = p_farmer_profile_id
  returning * into v_updated;

  if not found then
    raise exception 'Farmer profile not found.';
  end if;

  return v_updated;
end;
$$;

revoke all on function public.approve_farmer_verification(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.approve_farmer_verification(uuid, text, uuid) to service_role;

-- ============================================================================
-- 3. PRODUCTS
-- Vegetables, fruits, grains and crops listed by onboarded farmers.
-- ============================================================================
create table if not exists public.products (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  farmer_id uuid not null references public.farmer_profiles (id) on delete cascade,
  name text not null,
  slug text unique,
  category text not null
    check (category in ('vegetables', 'fruits', 'grains')),
  description text not null default '',
  price_per_kg numeric(10, 2) not null check (price_per_kg > 0),
  mrp_per_kg numeric(10, 2) not null check (mrp_per_kg >= price_per_kg),
  bulk_price_per_kg numeric(10, 2) not null check (bulk_price_per_kg > 0),
  min_bulk_kg integer not null default 10 check (min_bulk_kg >= 1),
  unit_label text not null default '1 kg',
  stock_kg integer not null default 0 check (stock_kg >= 0),
  availability text not null default 'in-stock'
    check (availability in ('in-stock', 'limited', 'out-of-stock')),
  location text not null,
  harvest_date date,
  harvest_window text not null default 'Morning Pick',
  grade text not null default 'Grade A',
  image_url text not null,
  image_alt text,
  is_active boolean not null default true,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create index if not exists idx_products_farmer_id on public.products (farmer_id);
create index if not exists idx_products_category on public.products (category);
create index if not exists idx_products_availability on public.products (availability);
create index if not exists idx_products_active_created on public.products (is_active, created_at desc);

create or replace function public.sync_product_availability()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.stock_kg <= 0 then
    new.stock_kg := 0;
    new.availability := 'out-of-stock';
  elsif new.stock_kg <= 25 then
    new.availability := 'limited';
  else
    new.availability := 'in-stock';
  end if;
  return new;
end;
$$;

revoke all on function public.sync_product_availability() from public, anon, authenticated;

drop trigger if exists trg_products_sync_availability on public.products;
create trigger trg_products_sync_availability
  before insert or update on public.products
  for each row
  execute function public.sync_product_availability();

drop trigger if exists trg_products_updated_at on public.products;
create trigger trg_products_updated_at
  before update on public.products
  for each row
  execute function public.handle_updated_at();

-- ============================================================================
-- 4. DELIVERY ADDRESSES
-- Saved buyer delivery locations with pincode, city, hub, and ETA metadata.
-- ============================================================================
create table if not exists public.delivery_addresses (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  label text not null default 'Home',
  recipient_name text not null,
  phone text not null,
  address_line text not null,
  area text not null,
  city text not null,
  state text,
  pincode text not null check (pincode ~ '^[0-9]{6}$'),
  hub_name text,
  estimated_eta_minutes integer not null default 18
    check (estimated_eta_minutes > 0),
  is_default boolean not null default false,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create index if not exists idx_delivery_addresses_user_id on public.delivery_addresses (user_id);
create index if not exists idx_delivery_addresses_pincode on public.delivery_addresses (pincode);

drop trigger if exists trg_delivery_addresses_updated_at on public.delivery_addresses;
create trigger trg_delivery_addresses_updated_at
  before update on public.delivery_addresses
  for each row
  execute function public.handle_updated_at();

-- ============================================================================
-- 5. ORDERS
-- Created exclusively by `create_checkout_order()` so totals, segments, and
-- ownership cannot be forged by clients.
-- ============================================================================
create table if not exists public.orders (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  order_number text not null unique,
  buyer_id uuid not null references public.profiles (id) on delete restrict,
  delivery_address_id uuid references public.delivery_addresses (id) on delete set null,
  buyer_name text not null,
  buyer_phone text,
  buyer_segment text not null default 'household'
    check (buyer_segment in ('household', 'horeca', 'retailer')),
  delivery_address_snapshot text not null,
  eta_label text,
  status text not null default 'confirmed'
    check (status in ('confirmed', 'packed', 'out-for-delivery', 'delivered', 'cancelled')),
  total_amount numeric(12, 2) not null default 0 check (total_amount >= 0),
  notes text,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create index if not exists idx_orders_buyer_id on public.orders (buyer_id, created_at desc);
create index if not exists idx_orders_status on public.orders (status);
create index if not exists idx_orders_segment on public.orders (buyer_segment);

drop trigger if exists trg_orders_updated_at on public.orders;
create trigger trg_orders_updated_at
  before update on public.orders
  for each row
  execute function public.handle_updated_at();

-- ============================================================================
-- 6. ORDER ITEMS
-- Immutable price and product snapshots per order line, owned per farmer.
-- ============================================================================
create table if not exists public.order_items (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  product_id uuid references public.products (id) on delete set null,
  farmer_id uuid not null references public.farmer_profiles (id) on delete restrict,
  product_name_snapshot text not null,
  farmer_name_snapshot text not null,
  image_url_snapshot text,
  quantity_kg integer not null check (quantity_kg > 0),
  unit_price_per_kg numeric(10, 2) not null check (unit_price_per_kg > 0),
  pricing_tier text not null default 'retail'
    check (pricing_tier in ('retail', 'wholesale')),
  line_total numeric(12, 2) generated always as (quantity_kg * unit_price_per_kg) stored,
  item_status text not null default 'confirmed'
    check (item_status in ('confirmed', 'packed', 'out-for-delivery', 'delivered', 'cancelled')),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create index if not exists idx_order_items_order_id on public.order_items (order_id);
create index if not exists idx_order_items_farmer_id on public.order_items (farmer_id);
create index if not exists idx_order_items_product_id on public.order_items (product_id);

drop trigger if exists trg_order_items_updated_at on public.order_items;
create trigger trg_order_items_updated_at
  before update on public.order_items
  for each row
  execute function public.handle_updated_at();

-- ============================================================================
-- 7. BULK INQUIRIES
-- Wholesale & recurring procurement requests from HoReCa and Retailers.
-- ============================================================================
create table if not exists public.bulk_inquiries (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  user_id uuid references public.profiles (id) on delete set null,
  buyer_segment text not null
    check (buyer_segment in ('horeca', 'retailer')),
  business_name text not null,
  contact_name text,
  contact_phone text not null,
  city text,
  daily_volume text not null,
  preferred_categories text[] not null default '{}',
  notes text,
  status text not null default 'new'
    check (status in ('new', 'contacted', 'quoted', 'active_supply', 'closed')),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create index if not exists idx_bulk_inquiries_user_id on public.bulk_inquiries (user_id);
create index if not exists idx_bulk_inquiries_segment_status on public.bulk_inquiries (buyer_segment, status);

drop trigger if exists trg_bulk_inquiries_updated_at on public.bulk_inquiries;
create trigger trg_bulk_inquiries_updated_at
  before update on public.bulk_inquiries
  for each row
  execute function public.handle_updated_at();

-- ============================================================================
-- 8. CONTACT INQUIRIES
-- Customer, B2B, and farmer support messages submitted from Contact section.
-- ============================================================================
create table if not exists public.contact_inquiries (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  user_id uuid references public.profiles (id) on delete set null,
  full_name text not null,
  email text not null,
  inquiry_type text not null,
  message text not null,
  status text not null default 'open'
    check (status in ('open', 'in_progress', 'resolved')),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create index if not exists idx_contact_inquiries_user_id on public.contact_inquiries (user_id);
create index if not exists idx_contact_inquiries_status on public.contact_inquiries (status, created_at desc);

drop trigger if exists trg_contact_inquiries_updated_at on public.contact_inquiries;
create trigger trg_contact_inquiries_updated_at
  before update on public.contact_inquiries
  for each row
  execute function public.handle_updated_at();

-- ============================================================================
-- RLS HELPER FUNCTIONS (`SECURITY DEFINER` + `SET search_path = ''`)
-- ============================================================================
create or replace function public.current_farmer_profile_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select fp.id
  from public.farmer_profiles fp
  where fp.user_id = auth.uid()
  limit 1;
$$;

revoke all on function public.current_farmer_profile_id() from public, anon;
grant execute on function public.current_farmer_profile_id() to authenticated;

-- Preserved for public marketplace RLS queries (`products_select_verified_public`)
create or replace function public.is_farmer_verified(p_farmer_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.farmer_profiles fp
    where fp.id = p_farmer_id
      and fp.is_verified = true
      and fp.verification_status = 'approved'
  );
$$;

revoke all on function public.is_farmer_verified(uuid) from public;
grant execute on function public.is_farmer_verified(uuid) to anon, authenticated;

create or replace function public.is_order_buyer(p_order_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.orders o
    where o.id = p_order_id
      and o.buyer_id = auth.uid()
  );
$$;

revoke all on function public.is_order_buyer(uuid) from public, anon;
grant execute on function public.is_order_buyer(uuid) to authenticated;

create or replace function public.is_farmer_in_order(p_order_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.order_items oi
    where oi.order_id = p_order_id
      and oi.farmer_id = public.current_farmer_profile_id()
  );
$$;

revoke all on function public.is_farmer_in_order(uuid) from public, anon;
grant execute on function public.is_farmer_in_order(uuid) to authenticated;

-- ============================================================================
-- ATOMIC CHECKOUT RPC (`create_checkout_order`)
-- - Validates `p_buyer_segment` strictly against `profiles.role`.
-- - Reads authoritative prices (`price_per_kg` / `bulk_price_per_kg`) from DB.
-- - Locks products in deterministic UUID order (`FOR UPDATE`) to avoid deadlocks.
-- - Deducts stock and rolls back automatically on any validation failure.
-- ============================================================================
create or replace function public.create_checkout_order(
  p_items jsonb,
  p_buyer_name text,
  p_buyer_phone text default null,
  p_buyer_segment text default null,
  p_delivery_address_id uuid default null,
  p_delivery_address_snapshot text default null,
  p_eta_label text default null,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_buyer_id uuid := auth.uid();
  v_buyer_profile public.profiles%rowtype;
  v_effective_segment text;
  v_order_id uuid;
  v_order_number text;
  v_address_snapshot text;
  v_eta_label text;
  v_total_amount numeric(12, 2) := 0;
  v_item record;
  v_product public.products%rowtype;
  v_farmer_name text;
  v_unit_price numeric(10, 2);
  v_pricing_tier text;
  v_addr public.delivery_addresses%rowtype;
begin
  if v_buyer_id is null then
    raise exception 'Authentication required to place an order.';
  end if;

  select * into v_buyer_profile
  from public.profiles
  where id = v_buyer_id;

  if not found then
    raise exception 'Buyer profile not found.';
  end if;

  v_effective_segment := coalesce(
    nullif(pg_catalog.btrim(p_buyer_segment), ''),
    v_buyer_profile.default_segment
  );

  if v_effective_segment not in ('household', 'horeca', 'retailer') then
    raise exception 'Invalid buyer segment: %', v_effective_segment;
  end if;

  -- Enforce segment authorization against the buyer's verified account role
  if v_buyer_profile.role = 'customer' and v_effective_segment <> 'household' then
    raise exception 'Customer accounts cannot claim a restaurant or retailer business segment.';
  elsif v_buyer_profile.role = 'farmer' and v_effective_segment <> 'household' then
    raise exception 'Farmer accounts can only place personal orders under the household segment.';
  elsif v_buyer_profile.role = 'restaurant' and v_effective_segment not in ('horeca', 'household') then
    raise exception 'Restaurant accounts cannot claim the retailer segment.';
  elsif v_buyer_profile.role = 'retailer' and v_effective_segment not in ('retailer', 'household') then
    raise exception 'Retailer accounts cannot claim the restaurant/HoReCa segment.';
  end if;

  if nullif(pg_catalog.btrim(p_buyer_name), '') is null then
    raise exception 'Buyer name is required.';
  end if;

  if p_items is null
     or pg_catalog.jsonb_typeof(p_items) <> 'array'
     or pg_catalog.jsonb_array_length(p_items) = 0 then
    raise exception 'Order must contain at least one item.';
  end if;

  -- Resolve delivery address securely
  if p_delivery_address_id is not null then
    select * into v_addr
    from public.delivery_addresses
    where id = p_delivery_address_id
      and user_id = v_buyer_id;

    if not found then
      raise exception 'Delivery address not found or unauthorized.';
    end if;

    v_address_snapshot := pg_catalog.concat_ws(', ', v_addr.address_line, v_addr.area, v_addr.city, v_addr.pincode);
    v_eta_label := coalesce(
      nullif(pg_catalog.btrim(p_eta_label), ''),
      pg_catalog.format('ETA %s mins', v_addr.estimated_eta_minutes)
    );
  else
    v_address_snapshot := nullif(pg_catalog.btrim(p_delivery_address_snapshot), '');
    if v_address_snapshot is null then
      raise exception 'A delivery address is required.';
    end if;
    v_eta_label := coalesce(nullif(pg_catalog.btrim(p_eta_label), ''), 'ETA 20 mins');
  end if;

  v_order_number := pg_catalog.format(
    'FSL-%s-%s',
    extract(year from pg_catalog.timezone('utc', pg_catalog.now()))::integer,
    pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 6))
  );

  insert into public.orders (
    order_number,
    buyer_id,
    delivery_address_id,
    buyer_name,
    buyer_phone,
    buyer_segment,
    delivery_address_snapshot,
    eta_label,
    status,
    total_amount,
    notes
  )
  values (
    v_order_number,
    v_buyer_id,
    p_delivery_address_id,
    pg_catalog.btrim(p_buyer_name),
    nullif(pg_catalog.btrim(p_buyer_phone), ''),
    v_effective_segment,
    v_address_snapshot,
    v_eta_label,
    'confirmed',
    0,
    nullif(pg_catalog.btrim(p_notes), '')
  )
  returning id into v_order_id;

  -- Consolidate duplicate product IDs & lock deterministically by product_id
  for v_item in
    select
      (elem ->> 'product_id')::uuid as product_id,
      sum((elem ->> 'quantity_kg')::integer) as quantity_kg
    from pg_catalog.jsonb_array_elements(p_items) as elem
    group by (elem ->> 'product_id')::uuid
    order by (elem ->> 'product_id')::uuid
  loop
    if v_item.quantity_kg is null or v_item.quantity_kg <= 0 then
      raise exception 'Requested quantity must be greater than zero.';
    end if;

    select * into v_product
    from public.products
    where id = v_item.product_id
    for update;

    if not found then
      raise exception 'Product % does not exist.', v_item.product_id;
    end if;

    if not v_product.is_active then
      raise exception 'Product "%" is no longer active.', v_product.name;
    end if;

    if not public.is_farmer_verified(v_product.farmer_id) then
      raise exception 'Seller for "%" is pending verification.', v_product.name;
    end if;

    if v_product.availability = 'out-of-stock' or v_product.stock_kg < v_item.quantity_kg then
      raise exception 'Insufficient stock for "%": requested % kg, available % kg.',
        v_product.name, v_item.quantity_kg, v_product.stock_kg;
    end if;

    select fp.farmer_name into v_farmer_name
    from public.farmer_profiles fp
    where fp.id = v_product.farmer_id;

    -- Apply wholesale pricing only for HoReCa / Retailer segments meeting bulk threshold;
    -- household buyers and personal farmer orders always use retail `price_per_kg`.
    if v_effective_segment in ('horeca', 'retailer')
       and v_item.quantity_kg >= v_product.min_bulk_kg then
      v_unit_price := v_product.bulk_price_per_kg;
      v_pricing_tier := 'wholesale';
    else
      v_unit_price := v_product.price_per_kg;
      v_pricing_tier := 'retail';
    end if;

    update public.products
    set stock_kg = stock_kg - v_item.quantity_kg
    where id = v_product.id;

    insert into public.order_items (
      order_id,
      product_id,
      farmer_id,
      product_name_snapshot,
      farmer_name_snapshot,
      image_url_snapshot,
      quantity_kg,
      unit_price_per_kg,
      pricing_tier,
      item_status
    )
    values (
      v_order_id,
      v_product.id,
      v_product.farmer_id,
      v_product.name,
      coalesce(v_farmer_name, 'FASALYA Grower'),
      v_product.image_url,
      v_item.quantity_kg,
      v_unit_price,
      v_pricing_tier,
      'confirmed'
    );

    v_total_amount := v_total_amount + (v_item.quantity_kg * v_unit_price);
  end loop;

  update public.orders
  set total_amount = v_total_amount
  where id = v_order_id;

  return v_order_id;
end;
$$;

revoke all on function public.create_checkout_order(jsonb, text, text, text, uuid, text, text, text) from public, anon;
grant execute on function public.create_checkout_order(jsonb, text, text, text, uuid, text, text, text) to authenticated;

-- ============================================================================
-- FARMER & BUYER ORDER STATUS RPCs
-- Consistent lock order across both functions: `orders -> order_items -> products`.
-- ============================================================================
create or replace function public.farmer_update_order_item_status(
  p_order_item_id uuid,
  p_next_status text
)
returns public.order_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_farmer_id uuid := public.current_farmer_profile_id();
  v_target_order_id uuid;
  v_order public.orders%rowtype;
  v_item public.order_items%rowtype;
  v_derived_order_status text;
begin
  if v_farmer_id is null then
    raise exception 'Only registered farmers can update item fulfillment status.';
  end if;

  if p_next_status not in ('packed', 'out-for-delivery', 'delivered') then
    raise exception 'Invalid target fulfillment status: %.', p_next_status;
  end if;

  -- Lookup parent order_id first without taking an out-of-order lock
  select oi.order_id into v_target_order_id
  from public.order_items oi
  where oi.id = p_order_item_id
    and oi.farmer_id = v_farmer_id;

  if not found then
    raise exception 'Order item not found or does not belong to your farm.';
  end if;

  -- Step 1: Lock parent order row FIRST (consistent lock hierarchy)
  select * into v_order
  from public.orders o
  where o.id = v_target_order_id
  for update;

  if not found then
    raise exception 'Parent order not found.';
  end if;

  -- Recheck parent order status after acquiring lock
  if v_order.status = 'cancelled' then
    raise exception 'Cannot update fulfillment because this order has been cancelled.';
  end if;

  -- Step 2: Lock all order_items for this order deterministically by id
  perform 1
  from public.order_items oi
  where oi.order_id = v_order.id
  order by oi.id
  for update;

  -- Re-fetch target item after locks are held
  select * into v_item
  from public.order_items oi
  where oi.id = p_order_item_id
    and oi.farmer_id = v_farmer_id;

  if not found then
    raise exception 'Order item not found or unauthorized.';
  end if;

  if v_item.item_status = 'cancelled' then
    raise exception 'Cannot update a cancelled order item.';
  end if;

  if not (
    (v_item.item_status = 'confirmed' and p_next_status = 'packed')
    or (v_item.item_status = 'packed' and p_next_status = 'out-for-delivery')
    or (v_item.item_status = 'out-for-delivery' and p_next_status = 'delivered')
  ) then
    raise exception 'Invalid status transition from % to %.', v_item.item_status, p_next_status;
  end if;

  update public.order_items
  set item_status = p_next_status
  where id = v_item.id
  returning * into v_item;

  -- Synchronize parent order status from all non-cancelled items
  select
    case
      when pg_catalog.bool_and(oi.item_status = 'delivered') then 'delivered'
      when pg_catalog.bool_and(oi.item_status in ('out-for-delivery', 'delivered')) then 'out-for-delivery'
      when pg_catalog.bool_and(oi.item_status in ('packed', 'out-for-delivery', 'delivered')) then 'packed'
      else 'confirmed'
    end
  into v_derived_order_status
  from public.order_items oi
  where oi.order_id = v_order.id
    and oi.item_status <> 'cancelled';

  if v_derived_order_status is not null then
    update public.orders
    set status = v_derived_order_status
    where id = v_order.id
      and status <> 'cancelled';
  end if;

  return v_item;
end;
$$;

revoke all on function public.farmer_update_order_item_status(uuid, text) from public, anon;
grant execute on function public.farmer_update_order_item_status(uuid, text) to authenticated;

create or replace function public.buyer_cancel_order(p_order_id uuid)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
  v_has_progressed_item boolean;
  v_item record;
begin
  if v_uid is null then
    raise exception 'Authentication required to cancel an order.';
  end if;

  -- Step 1: Lock parent order row FIRST (consistent lock hierarchy)
  select * into v_order
  from public.orders o
  where o.id = p_order_id
    and o.buyer_id = v_uid
  for update;

  if not found then
    raise exception 'Order not found or unauthorized.';
  end if;

  -- Recheck order status after acquiring lock
  if v_order.status <> 'confirmed' then
    raise exception 'Only orders in confirmed state can be cancelled.';
  end if;

  -- Step 2: Lock all order_items deterministically by id and recheck item statuses
  perform 1
  from public.order_items oi
  where oi.order_id = v_order.id
  order by oi.id
  for update;

  select pg_catalog.bool_or(oi.item_status <> 'confirmed')
  into v_has_progressed_item
  from public.order_items oi
  where oi.order_id = v_order.id
    and oi.item_status <> 'cancelled';

  if coalesce(v_has_progressed_item, false) then
    raise exception 'Cannot cancel order because one or more items have already been packed or dispatched.';
  end if;

  -- Step 3: Lock products deterministically by product_id and restore stock atomically
  for v_item in
    select oi.product_id, sum(oi.quantity_kg) as quantity_kg
    from public.order_items oi
    where oi.order_id = v_order.id
      and oi.item_status = 'confirmed'
      and oi.product_id is not null
    group by oi.product_id
    order by oi.product_id
  loop
    perform 1
    from public.products p
    where p.id = v_item.product_id
    for update;

    update public.products
    set stock_kg = stock_kg + v_item.quantity_kg
    where id = v_item.product_id;
  end loop;

  update public.order_items
  set item_status = 'cancelled'
  where order_id = v_order.id;

  update public.orders
  set status = 'cancelled'
  where id = v_order.id
  returning * into v_order;

  return v_order;
end;
$$;

revoke all on function public.buyer_cancel_order(uuid) from public, anon;
grant execute on function public.buyer_cancel_order(uuid) to authenticated;

-- ============================================================================
-- SCHEMA & TABLE PRIVILEGES (EXPLICIT LEAST-PRIVILEGE, NO DEFAULT TRUST)
-- ============================================================================
revoke create on schema public from public, anon, authenticated;
grant usage on schema public to anon, authenticated, service_role;

-- Enable Row Level Security on all tables
alter table public.profiles enable row level security;
alter table public.farmer_profiles enable row level security;
alter table public.products enable row level security;
alter table public.delivery_addresses enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.bulk_inquiries enable row level security;
alter table public.contact_inquiries enable row level security;

-- 1. Revoke ALL default/inherited table privileges (including TRUNCATE,
--    REFERENCES, TRIGGER, INSERT, UPDATE, DELETE, SELECT) from PUBLIC, anon,
--    and authenticated across all tables before granting minimum privileges.
revoke all privileges on table
  public.profiles,
  public.farmer_profiles,
  public.products,
  public.delivery_addresses,
  public.orders,
  public.order_items,
  public.bulk_inquiries,
  public.contact_inquiries
from public, anon, authenticated;

-- 2. Minimum required table & column privileges per role:

-- PROFILES: authenticated can SELECT and UPDATE permitted profile columns only
grant select on table public.profiles to authenticated;
grant update (
  full_name,
  phone,
  email,
  business_name,
  default_segment,
  preferred_language,
  city
) on table public.profiles to authenticated;

-- FARMER_PROFILES: authenticated can SELECT own farmer profile only;
-- all registration and updates go through register_as_farmer() / update_farmer_profile()
grant select on table public.farmer_profiles to authenticated;

-- PRODUCTS: anon can SELECT; authenticated can SELECT, INSERT, UPDATE, DELETE (RLS-controlled)
grant select on table public.products to anon;
grant select, insert, update, delete on table public.products to authenticated;

-- DELIVERY_ADDRESSES: authenticated can SELECT, INSERT, UPDATE, DELETE own records
grant select, insert, update, delete on table public.delivery_addresses to authenticated;

-- ORDERS & ORDER_ITEMS: authenticated can SELECT only; all writes use secure RPCs
grant select on table public.orders to authenticated;
grant select on table public.order_items to authenticated;

-- BULK_INQUIRIES & CONTACT_INQUIRIES: anon & authenticated can INSERT;
-- authenticated can SELECT own inquiries
grant insert on table public.bulk_inquiries to anon, authenticated;
grant select on table public.bulk_inquiries to authenticated;

grant insert on table public.contact_inquiries to anon, authenticated;
grant select on table public.contact_inquiries to authenticated;

-- SERVICE_ROLE: Full privileges on base tables & sequences; SELECT-only on public view
grant all privileges on table
  public.profiles,
  public.farmer_profiles,
  public.products,
  public.delivery_addresses,
  public.orders,
  public.order_items,
  public.bulk_inquiries,
  public.contact_inquiries
to service_role;
grant select on public.public_farmer_profiles to service_role;
grant all privileges on all sequences in schema public to service_role;

-- ----------------------------------------------------------------------------
-- RLS Policies: profiles
-- ----------------------------------------------------------------------------
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "profiles_insert_own" on public.profiles;

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- ----------------------------------------------------------------------------
-- RLS Policies: farmer_profiles (Read-only for owning farmer; public reads
-- go through `public.public_farmer_profiles` view)
-- ----------------------------------------------------------------------------
drop policy if exists "farmer_profiles_select_public" on public.farmer_profiles;
drop policy if exists "farmer_profiles_insert_own" on public.farmer_profiles;
drop policy if exists "farmer_profiles_update_own" on public.farmer_profiles;
drop policy if exists "farmer_profiles_select_own" on public.farmer_profiles;
create policy "farmer_profiles_select_own"
  on public.farmer_profiles for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- ----------------------------------------------------------------------------
-- RLS Policies: products
-- Separate public verified policy from owner policy so `anon` never invokes
-- `current_farmer_profile_id()`.
-- ----------------------------------------------------------------------------
drop policy if exists "products_select_public_or_owner" on public.products;
drop policy if exists "products_select_verified_public" on public.products;
create policy "products_select_verified_public"
  on public.products for select
  to anon, authenticated
  using (is_active = true and public.is_farmer_verified(farmer_id));

drop policy if exists "products_select_own_farmer" on public.products;
create policy "products_select_own_farmer"
  on public.products for select
  to authenticated
  using (farmer_id = public.current_farmer_profile_id());

drop policy if exists "products_insert_own_farmer" on public.products;
create policy "products_insert_own_farmer"
  on public.products for insert
  to authenticated
  with check (farmer_id = public.current_farmer_profile_id());

drop policy if exists "products_update_own_farmer" on public.products;
create policy "products_update_own_farmer"
  on public.products for update
  to authenticated
  using (farmer_id = public.current_farmer_profile_id())
  with check (farmer_id = public.current_farmer_profile_id());

drop policy if exists "products_delete_own_farmer" on public.products;
create policy "products_delete_own_farmer"
  on public.products for delete
  to authenticated
  using (farmer_id = public.current_farmer_profile_id());

-- ----------------------------------------------------------------------------
-- RLS Policies: delivery_addresses
-- ----------------------------------------------------------------------------
drop policy if exists "delivery_addresses_select_own" on public.delivery_addresses;
create policy "delivery_addresses_select_own"
  on public.delivery_addresses for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "delivery_addresses_insert_own" on public.delivery_addresses;
create policy "delivery_addresses_insert_own"
  on public.delivery_addresses for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "delivery_addresses_update_own" on public.delivery_addresses;
create policy "delivery_addresses_update_own"
  on public.delivery_addresses for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "delivery_addresses_delete_own" on public.delivery_addresses;
create policy "delivery_addresses_delete_own"
  on public.delivery_addresses for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- ----------------------------------------------------------------------------
-- RLS Policies: orders & order_items (Read-only via RLS; writes via RPCs)
-- ----------------------------------------------------------------------------
drop policy if exists "orders_select_buyer_or_involved_farmer" on public.orders;
create policy "orders_select_buyer_or_involved_farmer"
  on public.orders for select
  to authenticated
  using (
    (select auth.uid()) = buyer_id
    or public.is_farmer_in_order(id)
  );

drop policy if exists "order_items_select_buyer_or_farmer" on public.order_items;
create policy "order_items_select_buyer_or_farmer"
  on public.order_items for select
  to authenticated
  using (
    public.is_order_buyer(order_id)
    or farmer_id = public.current_farmer_profile_id()
  );

-- ----------------------------------------------------------------------------
-- RLS Policies: bulk_inquiries & contact_inquiries
-- ----------------------------------------------------------------------------
drop policy if exists "bulk_inquiries_insert_anyone" on public.bulk_inquiries;
create policy "bulk_inquiries_insert_anyone"
  on public.bulk_inquiries for insert
  to anon, authenticated
  with check (user_id is null or (select auth.uid()) = user_id);

drop policy if exists "bulk_inquiries_select_own" on public.bulk_inquiries;
create policy "bulk_inquiries_select_own"
  on public.bulk_inquiries for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "contact_inquiries_insert_anyone" on public.contact_inquiries;
create policy "contact_inquiries_insert_anyone"
  on public.contact_inquiries for insert
  to anon, authenticated
  with check (user_id is null or (select auth.uid()) = user_id);

drop policy if exists "contact_inquiries_select_own" on public.contact_inquiries;
create policy "contact_inquiries_select_own"
  on public.contact_inquiries for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- ============================================================================
-- 9. SUPABASE STORAGE: PRODUCT IMAGES BUCKET & POLICIES
-- Bucket: `product-images` (`public = true` so known public product image URLs
-- can be fetched directly without exposing anonymous bucket listing). Storage
-- object SELECT/INSERT/UPDATE/DELETE via RLS is restricted strictly to
-- onboarded farmers within their own `<auth.uid()>/...` folder path.
-- ============================================================================
insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'product-images',
  'product-images',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "product_images_public_select"
on storage.objects;

drop policy if exists "product_images_farmer_select_own"
on storage.objects;

create policy "product_images_farmer_select_own"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'product-images'
  and public.current_farmer_profile_id() is not null
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

drop policy if exists "product_images_farmer_insert" on storage.objects;
create policy "product_images_farmer_insert"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'product-images'
    and public.current_farmer_profile_id() is not null
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

drop policy if exists "product_images_farmer_update" on storage.objects;
create policy "product_images_farmer_update"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'product-images'
    and public.current_farmer_profile_id() is not null
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  )
  with check (
    bucket_id = 'product-images'
    and public.current_farmer_profile_id() is not null
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

drop policy if exists "product_images_farmer_delete" on storage.objects;
create policy "product_images_farmer_delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'product-images'
    and public.current_farmer_profile_id() is not null
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );
