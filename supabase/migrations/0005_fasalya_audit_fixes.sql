-- ============================================================================
-- FASALYA ("From Farmers to Every Home.")
-- Phase 9: End-to-End Audit Security & Integrity Fixes
-- Migration: 0005_fasalya_audit_fixes.sql
--
-- Security & Functional Summary:
-- 1. Business Verification Mechanism (`public.profiles`):
--    - Adds `business_verification_status` ('none' | 'pending' | 'approved' | 'rejected'),
--      `is_business_verified`, `business_verified_at`, `business_verified_by`, and
--      `business_rejection_reason` to `public.profiles`.
--    - Self-declared `'restaurant'` and `'retailer'` signups start in `'pending'`
--      status (`is_business_verified = false`, `default_segment = 'household'`) and
--      cannot unlock wholesale pricing or claim `'horeca'`/`'retailer'` segments until
--      approved via admin/`service_role` RPC `public.verify_business_account()`.
--    - Preserves normal `'customer'` registration and checkout unchanged.
-- 2. Farmer Rejection Reason Persistence (`public.farmer_profiles`):
--    - Adds `rejection_reason` to `public.farmer_profiles`.
--    - Hardens `guard_farmer_verification_fields()` so clients cannot mutate
--      `rejection_reason`.
--    - Preserves `approve_farmer_verification(uuid, text, uuid)` signature for backward
--      compatibility and adds `verify_farmer_application(uuid, text, uuid, text)` for
--      storing/clearing `rejection_reason` and embedding it into farmer notifications.
-- 3. Preserves All Phase 1-8 Features, COD Payments, RLS & Service-Role Security.
-- ============================================================================

-- ============================================================================
-- 1. BUSINESS VERIFICATION COLUMNS & BACKFILL ON `public.profiles`
-- ============================================================================
alter table public.profiles
  add column if not exists business_verification_status text not null default 'none',
  add column if not exists is_business_verified boolean not null default false,
  add column if not exists business_verified_at timestamptz,
  add column if not exists business_verified_by uuid references auth.users (id) on delete set null,
  add column if not exists business_rejection_reason text;

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint c
    join pg_catalog.pg_class t on t.oid = c.conrelid
    join pg_catalog.pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'profiles'
      and c.conname = 'profiles_business_verification_status_check'
  ) then
    alter table public.profiles
      add constraint profiles_business_verification_status_check
        check (business_verification_status in ('none', 'pending', 'approved', 'rejected'));
  end if;
end;
$$;

create index if not exists idx_profiles_business_verification
  on public.profiles (role, business_verification_status, is_business_verified)
  where role in ('restaurant', 'retailer');

-- Backfill existing profiles safely: unverified business signups reset to pending + household
update public.profiles
set
  business_verification_status = case
    when role in ('restaurant', 'retailer') and is_business_verified = true then 'approved'
    when role in ('restaurant', 'retailer') then 'pending'
    else 'none'
  end,
  is_business_verified = case
    when role in ('restaurant', 'retailer') and is_business_verified = true then true
    else false
  end,
  default_segment = case
    when role = 'restaurant' and is_business_verified = true then 'horeca'
    when role = 'retailer' and is_business_verified = true then 'retailer'
    else 'household'
  end,
  business_rejection_reason = case
    when role in ('restaurant', 'retailer') then business_rejection_reason
    else null
  end;

-- ============================================================================
-- 2. FARMER REJECTION REASON ON `public.farmer_profiles`
-- ============================================================================
alter table public.farmer_profiles
  add column if not exists rejection_reason text;

-- ============================================================================
-- 3. HARDENED PROFILE TRIGGERS & SIGNUP PROVISIONING
-- ============================================================================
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

    if new.business_verification_status is distinct from old.business_verification_status
       or new.is_business_verified is distinct from old.is_business_verified
       or new.business_verified_at is distinct from old.business_verified_at
       or new.business_verified_by is distinct from old.business_verified_by
       or new.business_rejection_reason is distinct from old.business_rejection_reason then
      raise exception 'Business verification fields can only be updated by authorized verification processes.';
    end if;

    if new.default_segment is distinct from old.default_segment then
      if new.default_segment <> 'household' then
        if old.role = 'restaurant' and new.default_segment = 'horeca' then
          if not old.is_business_verified or old.business_verification_status <> 'approved' then
            raise exception 'Business verification is required before using the HoReCa wholesale segment.';
          end if;
        elsif old.role = 'retailer' and new.default_segment = 'retailer' then
          if not old.is_business_verified or old.business_verification_status <> 'approved' then
            raise exception 'Business verification is required before using the Retailer wholesale segment.';
          end if;
        else
          raise exception 'Segment "%" is not permitted for account role "%".', new.default_segment, old.role;
        end if;
      end if;
    end if;

    if new.email_notifications_enabled is distinct from old.email_notifications_enabled then
      new.email_consent_updated_at := pg_catalog.now();
    else
      new.email_consent_updated_at := old.email_consent_updated_at;
    end if;
  elsif new.email_notifications_enabled is distinct from old.email_notifications_enabled
        and new.email_consent_updated_at is not distinct from old.email_consent_updated_at then
    new.email_consent_updated_at := pg_catalog.now();
  end if;
  return new;
end;
$$;

revoke all on function public.guard_profile_sensitive_fields() from public, anon, authenticated;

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
  v_business_status text;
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

  v_business_status := case
    when safe_role in ('restaurant', 'retailer') then 'pending'
    else 'none'
  end;

  insert into public.profiles (
    id,
    role,
    full_name,
    phone,
    email,
    business_name,
    default_segment,
    preferred_language,
    business_verification_status,
    is_business_verified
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
    nullif(pg_catalog.btrim(new.raw_user_meta_data ->> 'business_name'), ''),
    'household',
    meta_lang,
    v_business_status,
    false
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

revoke all on function public.handle_new_auth_user() from public, anon, authenticated;

-- ============================================================================
-- 4. HARDENED FARMER VERIFICATION GUARD & ADMIN RPCs
-- ============================================================================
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
      new.rejection_reason := null;
    elsif tg_op = 'UPDATE' then
      if new.verification_status is distinct from old.verification_status
         or new.is_verified is distinct from old.is_verified
         or new.verified_at is distinct from old.verified_at
         or new.verified_by is distinct from old.verified_by
         or new.rejection_reason is distinct from old.rejection_reason
         or new.user_id is distinct from old.user_id then
        raise exception 'Farmer verification fields can only be updated by authorized verification processes.';
      end if;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.guard_farmer_verification_fields() from public, anon, authenticated;

-- Ensure farmer onboarding clears any prior unverified/business state cleanly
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
    is_verified,
    rejection_reason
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
    false,
    null
  )
  returning * into v_profile;

  update public.profiles
  set
    role = 'farmer',
    default_segment = 'household',
    business_verification_status = 'none',
    is_business_verified = false,
    business_verified_at = null,
    business_verified_by = null,
    business_rejection_reason = null
  where id = v_uid;

  return v_profile;
end;
$$;

revoke all on function public.register_as_farmer(text, text, text, text, text, text, text) from public, anon;
grant execute on function public.register_as_farmer(text, text, text, text, text, text, text) to authenticated;

-- Service-role RPC storing/clearing farmer rejection_reason atomically
create or replace function public.verify_farmer_application(
  p_farmer_profile_id uuid,
  p_decision text,
  p_verifier_id uuid default null,
  p_rejection_reason text default null
)
returns public.farmer_profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clean_reason text := nullif(pg_catalog.btrim(p_rejection_reason), '');
  v_updated public.farmer_profiles;
begin
  if p_decision not in ('approved', 'rejected', 'pending') then
    raise exception 'Invalid verification status: %', p_decision;
  end if;

  if p_decision = 'rejected' and v_clean_reason is null then
    raise exception 'A rejection reason is required when rejecting a farmer.';
  end if;

  update public.farmer_profiles
  set
    verification_status = p_decision,
    is_verified = (p_decision = 'approved'),
    verified_at = case when p_decision = 'approved' then pg_catalog.now() else null end,
    verified_by = case when p_decision = 'approved' then p_verifier_id else null end,
    rejection_reason = case when p_decision = 'rejected' then v_clean_reason else null end
  where id = p_farmer_profile_id
  returning * into v_updated;

  if not found then
    raise exception 'Farmer profile not found.';
  end if;

  return v_updated;
end;
$$;

revoke all on function public.verify_farmer_application(uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.verify_farmer_application(uuid, text, uuid, text) to service_role;

-- Keep legacy 3-argument RPC signature intact and clear rejection_reason unless rejected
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
    verified_by = case when p_decision = 'approved' then p_verifier_id else null end,
    rejection_reason = case when p_decision = 'rejected' then rejection_reason else null end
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

-- Service-role RPC for Admin verification of restaurant & retailer accounts
create or replace function public.verify_business_account(
  p_profile_id uuid,
  p_decision text,
  p_verifier_id uuid default null,
  p_rejection_reason text default null
)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clean_reason text := nullif(pg_catalog.btrim(p_rejection_reason), '');
  v_existing public.profiles%rowtype;
  v_updated public.profiles;
begin
  if p_decision not in ('approved', 'rejected', 'pending') then
    raise exception 'Invalid business verification status: %', p_decision;
  end if;

  if p_decision = 'rejected' and v_clean_reason is null then
    raise exception 'A rejection reason is required when rejecting a business account.';
  end if;

  select * into v_existing
  from public.profiles
  where id = p_profile_id
  for update;

  if not found then
    raise exception 'Business profile not found.';
  end if;

  if v_existing.role not in ('restaurant', 'retailer') then
    raise exception 'Only restaurant or retailer accounts can undergo business verification.';
  end if;

  update public.profiles
  set
    business_verification_status = p_decision,
    is_business_verified = (p_decision = 'approved'),
    business_verified_at = case when p_decision = 'approved' then pg_catalog.now() else null end,
    business_verified_by = case when p_decision = 'approved' then p_verifier_id else null end,
    business_rejection_reason = case when p_decision = 'rejected' then v_clean_reason else null end,
    default_segment = case
      when p_decision = 'approved' and v_existing.role = 'restaurant' then 'horeca'
      when p_decision = 'approved' and v_existing.role = 'retailer' then 'retailer'
      else 'household'
    end
  where id = p_profile_id
  returning * into v_updated;

  return v_updated;
end;
$$;

revoke all on function public.verify_business_account(uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.verify_business_account(uuid, text, uuid, text) to service_role;

-- ============================================================================
-- 5. INCLUDE REJECTION REASON IN FARMER NOTIFICATION TRIGGER (PRESERVES 0003)
-- ============================================================================
create or replace function public.trg_fn_notify_farmer_profile_events()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_meta jsonb;
  v_clean_reason text := nullif(pg_catalog.btrim(new.rejection_reason), '');
begin
  v_meta := pg_catalog.jsonb_build_object(
    'farmer_profile_id', new.id,
    'farmer_name', new.farmer_name,
    'farm_name', new.farm_name,
    'district', new.district,
    'state', new.state,
    'verification_status', new.verification_status,
    'rejection_reason', new.rejection_reason
  );

  if tg_op = 'INSERT' then
    perform public.notify_admin_users(
      'farmer_registered',
      pg_catalog.format('New farmer registration: %s', new.farm_name),
      pg_catalog.format(
        '%s (%s, %s) applied for farmer verification.',
        new.farmer_name,
        new.district,
        new.state
      ),
      'farmer_profile',
      new.id,
      v_meta,
      'admin_farmer_registered:' || new.id::text,
      'auto'
    );
    return new;
  end if;

  if tg_op = 'UPDATE'
     and new.verification_status is distinct from old.verification_status
     and new.verification_status in ('approved', 'rejected') then
    perform public.insert_notification_safe(
      new.user_id,
      'farmer',
      'farmer_verification_updated',
      case
        when new.verification_status = 'approved'
          then pg_catalog.format('Farm verified: %s', new.farm_name)
        else pg_catalog.format('Verification update: %s', new.farm_name)
      end,
      case
        when new.verification_status = 'approved'
          then pg_catalog.format(
            'Your farm "%s" is now verified! Active listings are visible to customers.',
            new.farm_name
          )
        when v_clean_reason is not null
          then pg_catalog.format(
            'Your verification for "%s" requires updates: %s',
            new.farm_name,
            v_clean_reason
          )
        else pg_catalog.format(
          'Your verification for "%s" requires updates before listings can go live.',
          new.farm_name
        )
      end,
      'farmer_profile',
      new.id,
      v_meta,
      'farmer_verification:' || new.id::text || ':' || new.verification_status,
      public.resolve_notification_email_status(new.user_id, 'farmer_verification_updated')
    );
  end if;

  return new;
end;
$$;

revoke all on function public.trg_fn_notify_farmer_profile_events() from public, anon, authenticated;

-- ============================================================================
-- 6. ENFORCE VERIFIED BUSINESS REQUIREMENT IN `create_checkout_order()`
-- Preserves exact 8-parameter signature, COD columns, and lock order.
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
  v_business_verified boolean := false;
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

  v_business_verified := (
    coalesce(v_buyer_profile.is_business_verified, false) = true
    and v_buyer_profile.business_verification_status = 'approved'
  );

  v_effective_segment := coalesce(
    nullif(pg_catalog.btrim(p_buyer_segment), ''),
    v_buyer_profile.default_segment
  );

  if v_effective_segment not in ('household', 'horeca', 'retailer') then
    raise exception 'Invalid buyer segment: %', v_effective_segment;
  end if;

  -- Enforce segment authorization against account role AND verified business status
  if v_buyer_profile.role = 'customer' and v_effective_segment <> 'household' then
    raise exception 'Customer accounts cannot claim a restaurant or retailer business segment.';
  elsif v_buyer_profile.role = 'farmer' and v_effective_segment <> 'household' then
    raise exception 'Farmer accounts can only place personal orders under the household segment.';
  elsif v_buyer_profile.role = 'restaurant' and v_effective_segment not in ('horeca', 'household') then
    raise exception 'Restaurant accounts cannot claim the retailer segment.';
  elsif v_buyer_profile.role = 'retailer' and v_effective_segment not in ('retailer', 'household') then
    raise exception 'Retailer accounts cannot claim the restaurant/HoReCa segment.';
  end if;

  if v_effective_segment in ('horeca', 'retailer') and not v_business_verified then
    raise exception 'Business account verification is required before using wholesale pricing.';
  end if;

  if nullif(pg_catalog.btrim(p_buyer_name), '') is null then
    raise exception 'Buyer name is required.';
  end if;

  if p_items is null
     or pg_catalog.jsonb_typeof(p_items) <> 'array'
     or pg_catalog.jsonb_array_length(p_items) = 0 then
    raise exception 'Order must contain at least one item.';
  end if;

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
    payment_method,
    payment_status,
    currency,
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
    'cod',
    'pending',
    'INR',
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

    -- Apply wholesale pricing strictly for verified restaurant/retailer accounts meeting min_bulk_kg
    if v_effective_segment in ('horeca', 'retailer')
       and v_business_verified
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
