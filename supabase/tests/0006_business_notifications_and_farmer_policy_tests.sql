-- ============================================================================
-- FASALYA ("From Farmers to Every Home.")
-- Phase 10 Non-Destructive Business Notification & Verified Farmer Policy Tests
-- Target Migration:
--   supabase/migrations/0006_fasalya_business_notifications_and_farmer_policy.sql
--
-- Safety:
-- - Runs inside a single BEGIN ... ROLLBACK transaction; zero test rows persist.
-- - Tests:
--   1. Notification constraints & trigger privilege hardening
--   2. Admin notification on restaurant/retailer signup (`business_registered`)
--      and exclusion of non-admins / fake `user_metadata` admins / customer signups
--   3. Business applicant approval notification (`business_verification_updated`)
--   4. Business applicant rejection notification including rejection reason
--   5. Zero duplicate notifications on unrelated profile updates or repeated
--      identical verification updates
--   6. Existing notification RLS isolation remains intact
--   7. Pending and rejected farmers CANNOT insert rows into `public.products`
--   8. Approved farmer CAN insert products cleanly and publish/sell via checkout
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. SCHEMA CONSTRAINTS & SECURITY PRIVILEGES ASSERTIONS
-- ----------------------------------------------------------------------------
do $$
begin
  assert not pg_catalog.has_function_privilege(
    'anon',
    'public.trg_fn_notify_business_profile_events()',
    'EXECUTE'
  );
  assert not pg_catalog.has_function_privilege(
    'authenticated',
    'public.trg_fn_notify_business_profile_events()',
    'EXECUTE'
  );

  assert exists (
    select 1
    from pg_catalog.pg_constraint c
    join pg_catalog.pg_class t on t.oid = c.conrelid
    join pg_catalog.pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'notifications'
      and c.conname = 'notifications_event_type_check'
      and pg_catalog.pg_get_constraintdef(c.oid) like '%business_registered%'
      and pg_catalog.pg_get_constraintdef(c.oid) like '%business_verification_updated%'
  ), 'notifications_event_type_check must permit business_registered and business_verification_updated';

  assert exists (
    select 1
    from pg_catalog.pg_policies
    where schemaname = 'public'
      and tablename = 'products'
      and policyname = 'products_insert_own_farmer'
      and with_check like '%is_farmer_verified%'
  ), 'products_insert_own_farmer policy must require is_farmer_verified(farmer_id)';
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. SEED USERS: CUSTOMER, RESTAURANT, RETAILER, 3 FARMERS, ADMIN, SPOOF ADMIN
-- ----------------------------------------------------------------------------
do $$
declare
  v_tag text := pg_catalog.substr(pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 12);
  v_cust_id uuid := pg_catalog.gen_random_uuid();
  v_rest_id uuid := pg_catalog.gen_random_uuid();
  v_ret_id uuid := pg_catalog.gen_random_uuid();
  v_pending_f_id uuid := pg_catalog.gen_random_uuid();
  v_rejected_f_id uuid := pg_catalog.gen_random_uuid();
  v_approved_f_id uuid := pg_catalog.gen_random_uuid();
  v_admin_id uuid := pg_catalog.gen_random_uuid();
  v_fake_admin_id uuid := pg_catalog.gen_random_uuid();
begin
  perform pg_catalog.set_config('test.mtag', v_tag, true);
  perform pg_catalog.set_config('test.mcust', v_cust_id::text, true);
  perform pg_catalog.set_config('test.mrest', v_rest_id::text, true);
  perform pg_catalog.set_config('test.mret', v_ret_id::text, true);
  perform pg_catalog.set_config('test.mpending_f', v_pending_f_id::text, true);
  perform pg_catalog.set_config('test.mrejected_f', v_rejected_f_id::text, true);
  perform pg_catalog.set_config('test.mapproved_f', v_approved_f_id::text, true);
  perform pg_catalog.set_config('test.madmin', v_admin_id::text, true);
  perform pg_catalog.set_config('test.mfake_admin', v_fake_admin_id::text, true);

  insert into auth.users (
    id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, aud, role
  ) values
    (v_admin_id, format('m6-%s-admin@fasalya.invalid', v_tag), pg_catalog.now(), '{"role":"admin"}'::jsonb, '{"full_name":"Real Admin"}'::jsonb, 'authenticated', 'authenticated'),
    (v_fake_admin_id, format('m6-%s-fake@fasalya.invalid', v_tag), pg_catalog.now(), '{"role":"customer"}'::jsonb, '{"role":"admin","is_admin":true,"full_name":"Spoofed Admin"}'::jsonb, 'authenticated', 'authenticated'),
    (v_cust_id, format('m6-%s-cust@fasalya.invalid', v_tag), pg_catalog.now(), '{}'::jsonb, '{"role":"customer","full_name":"M6 Customer"}'::jsonb, 'authenticated', 'authenticated'),
    (v_rest_id, format('m6-%s-rest@fasalya.invalid', v_tag), pg_catalog.now(), '{}'::jsonb, '{"role":"restaurant","full_name":"M6 Chef","business_name":"Malnad Spice Kitchen"}'::jsonb, 'authenticated', 'authenticated'),
    (v_ret_id, format('m6-%s-ret@fasalya.invalid', v_tag), pg_catalog.now(), '{}'::jsonb, '{"role":"retailer","full_name":"M6 Grocer","business_name":"Nandi Fresh Mart"}'::jsonb, 'authenticated', 'authenticated'),
    (v_pending_f_id, format('m6-%s-pf@fasalya.invalid', v_tag), pg_catalog.now(), '{}'::jsonb, '{"role":"customer","full_name":"Pending Grower"}'::jsonb, 'authenticated', 'authenticated'),
    (v_rejected_f_id, format('m6-%s-rf@fasalya.invalid', v_tag), pg_catalog.now(), '{}'::jsonb, '{"role":"customer","full_name":"Rejected Grower"}'::jsonb, 'authenticated', 'authenticated'),
    (v_approved_f_id, format('m6-%s-af@fasalya.invalid', v_tag), pg_catalog.now(), '{}'::jsonb, '{"role":"customer","full_name":"Approved Grower"}'::jsonb, 'authenticated', 'authenticated');

  -- --------------------------------------------------------------------------
  -- Assert admin received business_registered notifications for restaurant &
  -- retailer signups, NOT for customer signup, and fake admin received zero
  -- --------------------------------------------------------------------------
  assert (
    select count(*) from public.notifications
    where recipient_id = v_admin_id
      and event_type = 'business_registered'
      and entity_id in (v_rest_id, v_ret_id)
  ) = 2, 'Server admin must receive 2 business_registered alerts for restaurant + retailer signups';

  assert (
    select count(*) from public.notifications
    where recipient_id = v_admin_id
      and event_type = 'business_registered'
      and entity_id = v_cust_id
  ) = 0, 'Customer signup must not emit business_registered alert';

  assert (
    select count(*) from public.notifications
    where recipient_id = v_fake_admin_id
  ) = 0, 'Spoofed user_metadata admin must receive zero admin notifications';
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. APPROVE RESTAURANT & REJECT RETAILER -> CHECK NOTIFICATIONS & REASON
-- ----------------------------------------------------------------------------
reset role;
set local role service_role;
do $$
declare
  v_admin_id uuid := pg_catalog.current_setting('test.madmin')::uuid;
  v_rest_id uuid := pg_catalog.current_setting('test.mrest')::uuid;
  v_ret_id uuid := pg_catalog.current_setting('test.mret')::uuid;
  v_notif_rest public.notifications%rowtype;
  v_notif_ret public.notifications%rowtype;
begin
  perform public.verify_business_account(v_rest_id, 'approved', v_admin_id, null);
  perform public.verify_business_account(v_ret_id, 'rejected', v_admin_id, 'Missing GSTIN certificate');

  select * into v_notif_rest
  from public.notifications
  where recipient_id = v_rest_id
    and event_type = 'business_verification_updated';

  assert v_notif_rest.id is not null, 'Approved business must receive notification';
  assert v_notif_rest.recipient_role = 'restaurant';
  assert v_notif_rest.entity_type = 'profile';
  assert v_notif_rest.entity_id = v_rest_id;
  assert (v_notif_rest.metadata ->> 'business_verification_status') = 'approved';

  select * into v_notif_ret
  from public.notifications
  where recipient_id = v_ret_id
    and event_type = 'business_verification_updated';

  assert v_notif_ret.id is not null, 'Rejected business must receive notification';
  assert v_notif_ret.recipient_role = 'retailer';
  assert v_notif_ret.body like '%Missing GSTIN certificate%', 'Rejection notification body must contain rejection reason';
  assert (v_notif_ret.metadata ->> 'rejection_reason') = 'Missing GSTIN certificate';
  assert (v_notif_ret.metadata ->> 'business_verification_status') = 'rejected';

  -- Repeated identical approval call must NOT insert a duplicate notification
  perform public.verify_business_account(v_rest_id, 'approved', v_admin_id, null);
  assert (
    select count(*) from public.notifications
    where recipient_id = v_rest_id
      and event_type = 'business_verification_updated'
  ) = 1, 'Repeated verification status must not create duplicate notifications';

  perform pg_catalog.set_config('test.mret_notif_id', v_notif_ret.id::text, true);
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. UNRELATED PROFILE UPDATES MUST NOT TRIGGER DUPLICATE NOTIFICATIONS + RLS
-- ----------------------------------------------------------------------------
reset role;
set local role authenticated;
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.mrest'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_rest_id uuid := pg_catalog.current_setting('test.mrest')::uuid;
  v_ret_notif_id uuid := pg_catalog.current_setting('test.mret_notif_id')::uuid;
  v_rls_blocked boolean := false;
begin
  -- Unrelated profile updates (phone, city, language, email consent)
  update public.profiles
  set
    phone = '+91 98765 99999',
    city = 'Mysuru',
    preferred_language = 'kn',
    email_notifications_enabled = true
  where id = v_rest_id;

  assert (
    select count(*) from public.notifications
    where recipient_id = v_rest_id
  ) = 1, 'Unrelated profile updates must not emit duplicate or extra notifications';

  -- RLS isolation: restaurant sees ONLY its own notifications
  assert (
    select count(*) from public.notifications
  ) = 1, 'RLS must restrict authenticated SELECT strictly to own notifications';

  -- Restaurant cannot mark retailer notification read
  begin
    perform public.mark_notification_read(v_ret_notif_id);
  exception
    when others then
      v_rls_blocked := true;
  end;
  assert v_rls_blocked, 'Cross-user mark_notification_read must fail';
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. FARMER REGISTRATION & VERIFIED-ONLY `products_insert_own_farmer` CHECKS
-- ----------------------------------------------------------------------------
reset role;
set local role authenticated;
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.mpending_f'), 'role', 'authenticated')::text,
  true
);
do $$
declare
  v_fp public.farmer_profiles;
  v_blocked boolean := false;
begin
  v_fp := public.register_as_farmer(
    'Pending Grower', 'Pending Green Farm', '+91 98111 00001', 'Mandya', 'Karnataka', 'Tomatoes', 'FPO-P1'
  );
  perform pg_catalog.set_config('test.mpending_fp', v_fp.id::text, true);

  -- Pending farmer MUST NOT be allowed to insert products directly
  begin
    insert into public.products (
      farmer_id, name, category, description,
      price_per_kg, mrp_per_kg, bulk_price_per_kg, min_bulk_kg,
      stock_kg, location, image_url
    ) values (
      v_fp.id, 'Blocked Pending Produce', 'vegetables', 'Should fail RLS',
      40, 50, 32, 10, 20, 'Mandya', 'https://example.com/pending.jpg'
    );
  exception
    when insufficient_privilege then
      v_blocked := true;
  end;
  assert v_blocked, 'Pending farmer must be blocked by products_insert_own_farmer RLS policy';
end;
$$;

-- Register rejected farmer + approved farmer
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.mrejected_f'), 'role', 'authenticated')::text,
  true
);
do $$
declare
  v_fp public.farmer_profiles;
begin
  v_fp := public.register_as_farmer(
    'Rejected Grower', 'Rejected Farm', '+91 98111 00002', 'Kolar', 'Karnataka', 'Carrots', 'FPO-R1'
  );
  perform pg_catalog.set_config('test.mrejected_fp', v_fp.id::text, true);
end;
$$;

select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.mapproved_f'), 'role', 'authenticated')::text,
  true
);
do $$
declare
  v_fp public.farmer_profiles;
begin
  v_fp := public.register_as_farmer(
    'Approved Grower', 'Approved Harvest Farm', '+91 98111 00003', 'Nashik', 'Maharashtra', 'Tomatoes', 'FPO-A1'
  );
  perform pg_catalog.set_config('test.mapproved_fp', v_fp.id::text, true);
end;
$$;

-- Admin rejects rejected_fp and approves approved_fp
reset role;
set local role service_role;
do $$
declare
  v_admin_id uuid := pg_catalog.current_setting('test.madmin')::uuid;
  v_rejected_fp uuid := pg_catalog.current_setting('test.mrejected_fp')::uuid;
  v_approved_fp uuid := pg_catalog.current_setting('test.mapproved_fp')::uuid;
begin
  perform public.verify_farmer_application(v_rejected_fp, 'rejected', v_admin_id, 'Invalid land doc');
  perform public.verify_farmer_application(v_approved_fp, 'approved', v_admin_id, null);
end;
$$;

-- Rejected farmer CANNOT insert own product (or spoof approved farmer's ID)
reset role;
set local role authenticated;
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.mrejected_f'), 'role', 'authenticated')::text,
  true
);
do $$
declare
  v_rejected_fp uuid := pg_catalog.current_setting('test.mrejected_fp')::uuid;
  v_approved_fp uuid := pg_catalog.current_setting('test.mapproved_fp')::uuid;
  v_own_blocked boolean := false;
  v_spoof_blocked boolean := false;
begin
  begin
    insert into public.products (
      farmer_id, name, category, description,
      price_per_kg, mrp_per_kg, bulk_price_per_kg, min_bulk_kg,
      stock_kg, location, image_url
    ) values (
      v_rejected_fp, 'Blocked Rejected Produce', 'vegetables', 'Should fail RLS',
      40, 50, 32, 10, 20, 'Kolar', 'https://example.com/rejected.jpg'
    );
  exception
    when insufficient_privilege then
      v_own_blocked := true;
  end;
  assert v_own_blocked, 'Rejected farmer must be blocked by products_insert_own_farmer RLS policy';

  begin
    insert into public.products (
      farmer_id, name, category, description,
      price_per_kg, mrp_per_kg, bulk_price_per_kg, min_bulk_kg,
      stock_kg, location, image_url
    ) values (
      v_approved_fp, 'Spoofed Farmer Produce', 'vegetables', 'Should fail ownership check',
      40, 50, 32, 10, 20, 'Kolar', 'https://example.com/spoof.jpg'
    );
  exception
    when insufficient_privilege then
      v_spoof_blocked := true;
  end;
  assert v_spoof_blocked, 'Farmer must not insert products under another verified farmer profile';
end;
$$;

-- Approved farmer CAN insert product cleanly and verified wholesale checkout works
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.mapproved_f'), 'role', 'authenticated')::text,
  true
);
do $$
declare
  v_approved_fp uuid := pg_catalog.current_setting('test.mapproved_fp')::uuid;
  v_prod_id uuid;
begin
  insert into public.products (
    farmer_id, name, category, description,
    price_per_kg, mrp_per_kg, bulk_price_per_kg, min_bulk_kg,
    stock_kg, location, image_url, is_active
  ) values (
    v_approved_fp, 'Verified Nashik Tomatoes', 'vegetables', 'Approved farm harvest',
    60, 72, 42, 10, 100, 'Nashik, Maharashtra', 'https://example.com/approved.jpg', true
  )
  returning id into v_prod_id;

  assert v_prod_id is not null, 'Approved farmer must be able to insert products';
  perform pg_catalog.set_config('test.mapproved_prod', v_prod_id::text, true);
end;
$$;

-- Approved restaurant checks out using the approved farmer product -> wholesale works
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.mrest'), 'role', 'authenticated')::text,
  true
);
do $$
declare
  v_prod_id uuid := pg_catalog.current_setting('test.mapproved_prod')::uuid;
  v_order_id uuid;
begin
  v_order_id := public.create_checkout_order(
    jsonb_build_array(jsonb_build_object('product_id', v_prod_id, 'quantity_kg', 10)),
    'M6 Chef', '+91 98765 99999', 'horeca', null, '12 MG Road, Mysuru', null, null
  );
  assert (
    select total_amount from public.orders where id = v_order_id
  ) = 420.00, 'Verified business checkout with approved farmer product must compute wholesale total';
end;
$$;

rollback;
