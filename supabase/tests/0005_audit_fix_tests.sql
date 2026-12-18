-- ============================================================================
-- FASALYA ("From Farmers to Every Home.")
-- Phase 9 Non-Destructive Audit Security & Integrity Tests
-- Target Migration: supabase/migrations/0005_fasalya_audit_fixes.sql
--
-- Safety:
-- - Runs inside a single BEGIN ... ROLLBACK transaction; zero test rows persist.
-- - Tests:
--   1. Least-privilege ACLs on `verify_farmer_application` & `verify_business_account`
--   2. Restaurant/Retailer self-registration defaults to pending/unverified household
--   3. Unverified or rejected businesses cannot claim wholesale segments or mutate flags
--   4. Unverified business can still place normal retail household COD orders
--   5. Service-role business approval unlocks wholesale pricing cleanly
--   6. Normal customer registration & household COD checkout remain unchanged
--   7. Farmer rejection_reason is stored, protected from farmer tampering, surfaced in
--      notifications, and cleared upon subsequent approval
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. PRIVILEGE MATRIX & SCHEMA ASSERTIONS
-- ----------------------------------------------------------------------------
do $$
begin
  assert exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'business_verification_status'
  ) and exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'is_business_verified'
  ) and exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'business_rejection_reason'
  ), 'public.profiles must include business verification columns';

  assert exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'farmer_profiles' and column_name = 'rejection_reason'
  ), 'public.farmer_profiles must include rejection_reason column';

  assert not pg_catalog.has_function_privilege('anon', 'public.verify_farmer_application(uuid,text,uuid,text)', 'EXECUTE');
  assert not pg_catalog.has_function_privilege('authenticated', 'public.verify_farmer_application(uuid,text,uuid,text)', 'EXECUTE');
  assert pg_catalog.has_function_privilege('service_role', 'public.verify_farmer_application(uuid,text,uuid,text)', 'EXECUTE');

  assert not pg_catalog.has_function_privilege('anon', 'public.verify_business_account(uuid,text,uuid,text)', 'EXECUTE');
  assert not pg_catalog.has_function_privilege('authenticated', 'public.verify_business_account(uuid,text,uuid,text)', 'EXECUTE');
  assert pg_catalog.has_function_privilege('service_role', 'public.verify_business_account(uuid,text,uuid,text)', 'EXECUTE');

  -- Backward-compatible 3-arg farmer verification RPC preserved
  assert pg_catalog.has_function_privilege('service_role', 'public.approve_farmer_verification(uuid,text,uuid)', 'EXECUTE');
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. SEED CUSTOMER, RESTAURANT, RETAILER, FARMER & ADMIN USERS
-- ----------------------------------------------------------------------------
do $$
declare
  v_tag text := pg_catalog.substr(pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 12);
  v_cust_id uuid := pg_catalog.gen_random_uuid();
  v_rest_id uuid := pg_catalog.gen_random_uuid();
  v_ret_id uuid := pg_catalog.gen_random_uuid();
  v_farmer_id uuid := pg_catalog.gen_random_uuid();
  v_admin_id uuid := pg_catalog.gen_random_uuid();
begin
  perform pg_catalog.set_config('test.atag', v_tag, true);
  perform pg_catalog.set_config('test.acust', v_cust_id::text, true);
  perform pg_catalog.set_config('test.arest', v_rest_id::text, true);
  perform pg_catalog.set_config('test.aret', v_ret_id::text, true);
  perform pg_catalog.set_config('test.afarmer', v_farmer_id::text, true);
  perform pg_catalog.set_config('test.aadmin', v_admin_id::text, true);

  insert into auth.users (
    id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, aud, role
  ) values
    (v_cust_id, format('audit-%s-cust@fasalya.invalid', v_tag), pg_catalog.now(), '{}'::jsonb, '{"role":"customer","full_name":"Audit Customer"}'::jsonb, 'authenticated', 'authenticated'),
    (v_rest_id, format('audit-%s-rest@fasalya.invalid', v_tag), pg_catalog.now(), '{}'::jsonb, '{"role":"restaurant","full_name":"Audit Chef","business_name":"Deccan Kitchen"}'::jsonb, 'authenticated', 'authenticated'),
    (v_ret_id, format('audit-%s-ret@fasalya.invalid', v_tag), pg_catalog.now(), '{}'::jsonb, '{"role":"retailer","full_name":"Audit Grocer","business_name":"City Fresh Mart"}'::jsonb, 'authenticated', 'authenticated'),
    (v_farmer_id, format('audit-%s-farm@fasalya.invalid', v_tag), pg_catalog.now(), '{}'::jsonb, '{"role":"customer","full_name":"Audit Grower"}'::jsonb, 'authenticated', 'authenticated'),
    (v_admin_id, format('audit-%s-admin@fasalya.invalid', v_tag), pg_catalog.now(), '{"role":"admin"}'::jsonb, '{"full_name":"Audit Admin"}'::jsonb, 'authenticated', 'authenticated');

  -- Self-declared restaurant/retailer start pending & unverified in household segment
  assert (
    select role = 'restaurant'
       and business_verification_status = 'pending'
       and is_business_verified = false
       and default_segment = 'household'
    from public.profiles where id = v_rest_id
  ), 'Restaurant signup must start pending verification in household segment';

  assert (
    select role = 'retailer'
       and business_verification_status = 'pending'
       and is_business_verified = false
       and default_segment = 'household'
    from public.profiles where id = v_ret_id
  ), 'Retailer signup must start pending verification in household segment';

  assert (
    select role = 'customer'
       and business_verification_status = 'none'
       and is_business_verified = false
       and default_segment = 'household'
    from public.profiles where id = v_cust_id
  ), 'Customer signup must remain unaffected';
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. FARMER REJECTION REASON & VERIFICATION LIFECYCLE
-- ----------------------------------------------------------------------------
set local role authenticated;
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.afarmer'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_fp public.farmer_profiles;
  v_rejected boolean;
begin
  v_fp := public.register_as_farmer(
    'Audit Grower',
    'Sahyadri Farm',
    '+91 9876543210',
    'Nashik',
    'Maharashtra',
    'Tomatoes, Carrots',
    null
  );
  perform pg_catalog.set_config('test.afp_id', v_fp.id::text, true);
  assert v_fp.rejection_reason is null;

  -- Blocked: farmer cannot set verification_status or rejection_reason via RLS
  v_rejected := false;
  begin
    update public.farmer_profiles set rejection_reason = 'fake' where id = v_fp.id;
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'Direct farmer update on farmer_profiles must fail';
end;
$$;

-- Service role rejects farmer with reason -> farmer reads reason & notification -> later approves & clears reason
reset role;
set local role service_role;
do $$
declare
  v_fp_id uuid := pg_catalog.current_setting('test.afp_id')::uuid;
  v_admin_id uuid := pg_catalog.current_setting('test.aadmin')::uuid;
  v_farmer_uid uuid := pg_catalog.current_setting('test.afarmer')::uuid;
  v_fp public.farmer_profiles;
  v_notif public.notifications;
  v_rejected boolean := false;
begin
  -- Empty rejection reason must fail
  begin
    perform public.verify_farmer_application(v_fp_id, 'rejected', v_admin_id, '   ');
  exception
    when raise_exception then
      v_rejected := (sqlstate = 'P0001');
  end;
  assert v_rejected, 'Rejecting farmer without reason must raise P0001';

  v_fp := public.verify_farmer_application(v_fp_id, 'rejected', v_admin_id, 'Please provide valid FPO ID and village landmark.');
  assert v_fp.verification_status = 'rejected';
  assert v_fp.is_verified = false;
  assert v_fp.rejection_reason = 'Please provide valid FPO ID and village landmark.';

  select * into v_notif
  from public.notifications
  where recipient_id = v_farmer_uid
    and event_type = 'farmer_verification_updated'
  order by created_at desc
  limit 1;

  assert found, 'Farmer rejection notification must exist';
  assert v_notif.body like '%Please provide valid FPO ID and village landmark.%',
    format('Notification body must include rejection reason, got: %s', v_notif.body);
  assert v_notif.metadata ->> 'rejection_reason' = 'Please provide valid FPO ID and village landmark.';

  -- Now approve -> rejection_reason must be cleared
  v_fp := public.verify_farmer_application(v_fp_id, 'approved', v_admin_id, null);
  assert v_fp.verification_status = 'approved';
  assert v_fp.is_verified = true;
  assert v_fp.rejection_reason is null, 'Approval must clear previous rejection_reason';
end;
$$;

-- Seed active verified product for checkout pricing checks
reset role;
set local role authenticated;
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.afarmer'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_fp_id uuid := pg_catalog.current_setting('test.afp_id')::uuid;
  v_prod_id uuid;
begin
  insert into public.products (
    farmer_id, name, category, price_per_kg, mrp_per_kg, bulk_price_per_kg, min_bulk_kg,
    stock_kg, location, harvest_window, grade, image_url, is_active
  ) values (
    v_fp_id, 'Audit Tomatoes', 'vegetables', 50.00, 60.00, 35.00, 10,
    200, 'Nashik, MH', 'Morning Pick', 'Grade A', 'https://example.com/t.jpg', true
  )
  returning id into v_prod_id;
  perform pg_catalog.set_config('test.aprod_id', v_prod_id::text, true);
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. UNVERIFIED BUSINESS RESTRICTIONS vs NORMAL CHECKOUT vs APPROVED BUSINESS
-- ----------------------------------------------------------------------------
reset role;
set local role authenticated;
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.arest'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_rest_id uuid := pg_catalog.current_setting('test.arest')::uuid;
  v_prod_id uuid := pg_catalog.current_setting('test.aprod_id')::uuid;
  v_order_id uuid;
  v_order public.orders;
  v_item public.order_items;
  v_rejected boolean;
begin
  -- Blocked: unverified restaurant cannot mutate verification fields or default_segment to horeca
  v_rejected := false;
  begin
    update public.profiles set is_business_verified = true where id = v_rest_id;
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'Authenticated business cannot self-verify';

  v_rejected := false;
  begin
    update public.profiles set default_segment = 'horeca' where id = v_rest_id;
  exception
    when raise_exception then
      v_rejected := (sqlstate = 'P0001');
  end;
  assert v_rejected, 'Unverified restaurant cannot switch default_segment to horeca';

  -- Blocked: unverified restaurant cannot place horeca wholesale order even when qty >= min_bulk_kg
  v_rejected := false;
  begin
    perform public.create_checkout_order(
      jsonb_build_array(jsonb_build_object('product_id', v_prod_id, 'quantity_kg', 20)),
      'Deccan Kitchen', '+91 9888811111', 'horeca', null, 'MG Road, Pune', null, null
    );
  exception
    when raise_exception then
      v_rejected := (sqlstate = 'P0001' and sqlerrm like 'Business account verification is required%');
  end;
  assert v_rejected, 'Unverified restaurant must be blocked from horeca wholesale checkout';

  -- Allowed: unverified restaurant CAN place normal household COD order at retail price (50 * 20 = 1000)
  v_order_id := public.create_checkout_order(
    jsonb_build_array(jsonb_build_object('product_id', v_prod_id, 'quantity_kg', 20)),
    'Audit Chef', '+91 9888811111', 'household', null, 'MG Road, Pune', null, 'Retail fallback'
  );
  select * into v_order from public.orders where id = v_order_id;
  select * into v_item from public.order_items where order_id = v_order_id;
  assert v_order.buyer_segment = 'household';
  assert v_order.total_amount = 1000.00;
  assert v_item.pricing_tier = 'retail' and v_item.unit_price_per_kg = 50.00;
end;
$$;

-- Reject retailer -> verify retailer blocks wholesale -> approve restaurant -> unlocks wholesale
reset role;
set local role service_role;
do $$
declare
  v_rest_id uuid := pg_catalog.current_setting('test.arest')::uuid;
  v_ret_id uuid := pg_catalog.current_setting('test.aret')::uuid;
  v_admin_id uuid := pg_catalog.current_setting('test.aadmin')::uuid;
  v_profile public.profiles;
begin
  v_profile := public.verify_business_account(v_ret_id, 'rejected', v_admin_id, 'Trade license unreadable');
  assert v_profile.business_verification_status = 'rejected';
  assert v_profile.is_business_verified = false;
  assert v_profile.business_rejection_reason = 'Trade license unreadable';

  v_profile := public.verify_business_account(v_rest_id, 'approved', v_admin_id, null);
  assert v_profile.business_verification_status = 'approved';
  assert v_profile.is_business_verified = true;
  assert v_profile.default_segment = 'horeca';
  assert v_profile.business_rejection_reason is null;
end;
$$;

-- Approved restaurant now receives wholesale bulk pricing (35 * 20 = 700)
reset role;
set local role authenticated;
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.arest'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_prod_id uuid := pg_catalog.current_setting('test.aprod_id')::uuid;
  v_order_id uuid;
  v_order public.orders;
  v_item public.order_items;
begin
  v_order_id := public.create_checkout_order(
    jsonb_build_array(jsonb_build_object('product_id', v_prod_id, 'quantity_kg', 20)),
    'Deccan Kitchen', '+91 9888811111', 'horeca', null, 'MG Road, Pune', null, 'Verified wholesale'
  );
  select * into v_order from public.orders where id = v_order_id;
  select * into v_item from public.order_items where order_id = v_order_id;
  assert v_order.buyer_segment = 'horeca';
  assert v_order.total_amount = 700.00;
  assert v_order.payment_method = 'cod' and v_order.payment_status = 'pending';
  assert v_item.pricing_tier = 'wholesale' and v_item.unit_price_per_kg = 35.00;
end;
$$;

-- Normal customer checkout remains completely unaffected (retail price 50 * 15 = 750)
reset role;
set local role authenticated;
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.acust'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_prod_id uuid := pg_catalog.current_setting('test.aprod_id')::uuid;
  v_order_id uuid;
  v_order public.orders;
  v_item public.order_items;
begin
  v_order_id := public.create_checkout_order(
    jsonb_build_array(jsonb_build_object('product_id', v_prod_id, 'quantity_kg', 15)),
    'Audit Customer', '+91 9777700000', 'household', null, 'Baner, Pune', null, null
  );
  select * into v_order from public.orders where id = v_order_id;
  select * into v_item from public.order_items where order_id = v_order_id;
  assert v_order.buyer_segment = 'household';
  assert v_order.total_amount = 750.00;
  assert v_item.pricing_tier = 'retail' and v_item.unit_price_per_kg = 50.00;
end;
$$;

rollback;
