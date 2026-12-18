-- ============================================================================
-- FASALYA ("From Farmers to Every Home.")
-- Phase 7.2 Non-Destructive Notification Triggers, RLS, Deduplication & Role Tests
-- Target Migration: supabase/migrations/0002_fasalya_notifications.sql
--
-- Usage (requires superuser / postgres session after applying 0001 & 0002):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/0002_notification_tests.sql
--
-- Safety:
-- - Runs inside a single BEGIN ... ROLLBACK transaction so zero test data persists.
-- - Performs pre-seed collision checks against auth.users and public.products.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. STATIC ACL, COLUMN GRANT & FUNCTION PRIVILEGE ASSERTIONS
-- ----------------------------------------------------------------------------
do $$
declare
  v_internal_functions text[] := array[
    'guard_notification_update',
    'resolve_profile_notification_role',
    'insert_notification_safe',
    'notify_admin_users',
    'trg_fn_notify_order_lifecycle',
    'trg_fn_notify_order_item_events',
    'trg_fn_notify_farmer_profile_events',
    'trg_fn_notify_bulk_inquiry_events',
    'trg_fn_notify_contact_inquiry_events'
  ];
  v_all_functions text[] := array[
    'guard_notification_update',
    'resolve_profile_notification_role',
    'insert_notification_safe',
    'notify_admin_users',
    'trg_fn_notify_order_lifecycle',
    'trg_fn_notify_order_item_events',
    'trg_fn_notify_farmer_profile_events',
    'trg_fn_notify_bulk_inquiry_events',
    'trg_fn_notify_contact_inquiry_events',
    'mark_notification_read',
    'mark_all_notifications_read'
  ];
  v_fn text;
  v_priv text;
begin
  -- Verify PUBLIC (grantee = 0) has zero ACL privileges on public.notifications
  assert not exists (
    select 1
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    cross join lateral pg_catalog.aclexplode(
      coalesce(c.relacl, pg_catalog.acldefault('r', c.relowner))
    ) a
    where n.nspname = 'public'
      and c.relname = 'notifications'
      and a.grantee = 0
  ), 'PUBLIC (grantee = 0) must hold zero privileges on public.notifications';

  -- Anon has zero table privileges
  assert not pg_catalog.has_table_privilege('anon', 'public.notifications', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),
    'anon must hold zero privileges on public.notifications';

  -- Authenticated has SELECT + column UPDATE (is_read ONLY); zero INSERT/DELETE/UPDATE(read_at)
  assert pg_catalog.has_table_privilege('authenticated', 'public.notifications', 'SELECT'),
    'authenticated must have SELECT on notifications';
  assert not pg_catalog.has_table_privilege('authenticated', 'public.notifications', 'INSERT'),
    'authenticated must not have INSERT on notifications';
  assert not pg_catalog.has_table_privilege('authenticated', 'public.notifications', 'DELETE'),
    'authenticated must not have DELETE on notifications';
  assert pg_catalog.has_column_privilege('authenticated', 'public.notifications', 'is_read', 'UPDATE'),
    'authenticated must have UPDATE on notifications.is_read';

  foreach v_priv in array array['id', 'recipient_id', 'recipient_role', 'event_type', 'title', 'body', 'entity_type', 'entity_id', 'metadata', 'dedupe_key', 'read_at', 'email_status', 'created_at'] loop
    assert not pg_catalog.has_column_privilege('authenticated', 'public.notifications', v_priv, 'UPDATE'),
      format('authenticated must not have UPDATE on notifications.%s', v_priv);
  end loop;

  -- Verify PUBLIC (grantee = 0) has no EXECUTE on any Phase 7 function
  foreach v_fn in array v_all_functions loop
    assert not exists (
      select 1
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      cross join lateral pg_catalog.aclexplode(
        coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))
      ) a
      where n.nspname = 'public'
        and p.proname = v_fn
        and a.grantee = 0
    ), format('PUBLIC must not have EXECUTE on public.%s()', v_fn);
  end loop;

  -- Verify internal trigger/helper functions cannot be executed by anon or authenticated
  foreach v_fn in array v_internal_functions loop
    assert not pg_catalog.has_function_privilege('anon', 'public.' || v_fn || case
      when v_fn = 'resolve_profile_notification_role' then '(uuid)'
      when v_fn = 'insert_notification_safe' then '(uuid,text,text,text,text,text,uuid,jsonb,text,text)'
      when v_fn = 'notify_admin_users' then '(text,text,text,text,uuid,jsonb,text,text)'
      else '()'
    end, 'EXECUTE'), format('anon must not execute %s', v_fn);

    assert not pg_catalog.has_function_privilege('authenticated', 'public.' || v_fn || case
      when v_fn = 'resolve_profile_notification_role' then '(uuid)'
      when v_fn = 'insert_notification_safe' then '(uuid,text,text,text,text,text,uuid,jsonb,text,text)'
      when v_fn = 'notify_admin_users' then '(text,text,text,text,uuid,jsonb,text,text)'
      else '()'
    end, 'EXECUTE'), format('authenticated must not execute %s', v_fn);
  end loop;

  assert pg_catalog.has_function_privilege('authenticated', 'public.mark_notification_read(uuid)', 'EXECUTE')
     and pg_catalog.has_function_privilege('authenticated', 'public.mark_all_notifications_read()', 'EXECUTE')
     and not pg_catalog.has_function_privilege('anon', 'public.mark_notification_read(uuid)', 'EXECUTE')
     and not pg_catalog.has_function_privilege('anon', 'public.mark_all_notifications_read()', 'EXECUTE'),
    'Only authenticated role may execute mark_notification_read RPCs';
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. SEED ISOLATED TEST IDENTITIES WITH COLLISION GUARDS
-- ----------------------------------------------------------------------------
do $$
declare
  v_tag text := pg_catalog.substr(pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 12);
  v_customer_id uuid := pg_catalog.gen_random_uuid();
  v_farmer1_id uuid := pg_catalog.gen_random_uuid();
  v_farmer2_id uuid := pg_catalog.gen_random_uuid();
  v_admin_role_id uuid := pg_catalog.gen_random_uuid();
  v_admin_flag_id uuid := pg_catalog.gen_random_uuid();
  v_deleted_admin_id uuid := pg_catalog.gen_random_uuid();
  v_banned_admin_id uuid := pg_catalog.gen_random_uuid();
  v_fake_admin_id uuid := pg_catalog.gen_random_uuid();
  v_emails text[];
begin
  v_emails := array[
    format('ntest-%s-cust@fasalya.invalid', v_tag),
    format('ntest-%s-farm1@fasalya.invalid', v_tag),
    format('ntest-%s-farm2@fasalya.invalid', v_tag),
    format('ntest-%s-admin1@fasalya.invalid', v_tag),
    format('ntest-%s-admin2@fasalya.invalid', v_tag),
    format('ntest-%s-deleted@fasalya.invalid', v_tag),
    format('ntest-%s-banned@fasalya.invalid', v_tag),
    format('ntest-%s-fake@fasalya.invalid', v_tag)
  ];

  if exists (
    select 1 from auth.users
    where id in (
      v_customer_id, v_farmer1_id, v_farmer2_id,
      v_admin_role_id, v_admin_flag_id, v_deleted_admin_id, v_banned_admin_id, v_fake_admin_id
    )
       or email = any (v_emails)
  ) then
    raise exception 'Collision with existing auth.users records; aborting safely without modification.';
  end if;

  if exists (
    select 1 from public.products
    where slug in ('ntest-tom-' || v_tag, 'ntest-car-' || v_tag, 'ntest-mng-' || v_tag)
  ) then
    raise exception 'Collision with existing test product slugs; aborting safely without modification.';
  end if;

  perform pg_catalog.set_config('test.tag', v_tag, true);
  perform pg_catalog.set_config('test.customer_id', v_customer_id::text, true);
  perform pg_catalog.set_config('test.farmer1_id', v_farmer1_id::text, true);
  perform pg_catalog.set_config('test.farmer2_id', v_farmer2_id::text, true);
  perform pg_catalog.set_config('test.admin_role_id', v_admin_role_id::text, true);
  perform pg_catalog.set_config('test.admin_flag_id', v_admin_flag_id::text, true);
  perform pg_catalog.set_config('test.deleted_admin_id', v_deleted_admin_id::text, true);
  perform pg_catalog.set_config('test.banned_admin_id', v_banned_admin_id::text, true);
  perform pg_catalog.set_config('test.fake_admin_id', v_fake_admin_id::text, true);

  insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data, deleted_at, banned_until, aud, role)
  values
    (v_customer_id, v_emails[1], '{}'::jsonb, jsonb_build_object('role', 'customer', 'full_name', 'Neha Customer'), null, null, 'authenticated', 'authenticated'),
    (v_farmer1_id, v_emails[2], '{}'::jsonb, jsonb_build_object('role', 'customer', 'full_name', 'Ramesh Farmer'), null, null, 'authenticated', 'authenticated'),
    (v_farmer2_id, v_emails[3], '{}'::jsonb, jsonb_build_object('role', 'customer', 'full_name', 'Sita Grower'), null, null, 'authenticated', 'authenticated'),
    (v_admin_role_id, v_emails[4], jsonb_build_object('role', 'admin'), jsonb_build_object('full_name', 'Admin Role'), null, null, 'authenticated', 'authenticated'),
    (v_admin_flag_id, v_emails[5], jsonb_build_object('is_admin', true), jsonb_build_object('full_name', 'Admin Flag'), null, null, 'authenticated', 'authenticated'),
    (v_deleted_admin_id, v_emails[6], jsonb_build_object('role', 'admin'), jsonb_build_object('full_name', 'Deleted Admin'), pg_catalog.now() - interval '1 day', null, 'authenticated', 'authenticated'),
    (v_banned_admin_id, v_emails[7], jsonb_build_object('is_admin', true), jsonb_build_object('full_name', 'Banned Admin'), null, pg_catalog.now() + interval '7 days', 'authenticated', 'authenticated'),
    (v_fake_admin_id, v_emails[8], '{}'::jsonb, jsonb_build_object('role', 'admin', 'is_admin', true, 'full_name', 'Spoofed Admin'), null, null, 'authenticated', 'authenticated');
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. RUNTIME ANON ROLE RESTRICTIONS ON NOTIFICATIONS
-- ----------------------------------------------------------------------------
reset role;
set local role anon;
select pg_catalog.set_config('request.jwt.claims', '{}', true);

do $$
declare
  v_rejected boolean;
  v_customer_id uuid := pg_catalog.current_setting('test.customer_id')::uuid;
begin
  v_rejected := false;
  begin
    perform 1 from public.notifications;
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'anon runtime SELECT on public.notifications must fail with SQLSTATE 42501';

  v_rejected := false;
  begin
    insert into public.notifications (recipient_id, recipient_role, event_type, title, body)
    values (v_customer_id, 'customer', 'order_confirmed', 'Fake', 'Fake');
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'anon runtime INSERT on public.notifications must fail with SQLSTATE 42501';

  v_rejected := false;
  begin
    update public.notifications set is_read = true;
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'anon runtime UPDATE on public.notifications must fail with SQLSTATE 42501';

  v_rejected := false;
  begin
    delete from public.notifications;
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'anon runtime DELETE on public.notifications must fail with SQLSTATE 42501';

  v_rejected := false;
  begin
    perform public.mark_all_notifications_read();
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'anon calling mark_all_notifications_read must fail with SQLSTATE 42501';
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. FARMER REGISTRATION -> ADMIN ALERTS & VERIFICATION -> FARMER ALERTS
-- ----------------------------------------------------------------------------
reset role;
set local role authenticated;
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.farmer1_id'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_tag text := pg_catalog.current_setting('test.tag');
  v_fp1 public.farmer_profiles;
begin
  v_fp1 := public.register_as_farmer(
    'Ramesh Farmer', 'Sahyadri Farm ' || v_tag, '+91-9888811111', 'Pune', 'Maharashtra', 'Tomatoes, Carrots', 'FPO-1'
  );
  perform pg_catalog.set_config('test.fp1_id', v_fp1.id::text, true);
end;
$$;

-- Onboard Farmer 2 (multi-farmer fulfillment tests)
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.farmer2_id'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_tag text := pg_catalog.current_setting('test.tag');
  v_fp2 public.farmer_profiles;
begin
  v_fp2 := public.register_as_farmer(
    'Sita Grower', 'Ratnagiri Orchard ' || v_tag, '+91-9877722222', 'Ratnagiri', 'Maharashtra', 'Mangoes', 'FPO-2'
  );
  perform pg_catalog.set_config('test.fp2_id', v_fp2.id::text, true);
end;
$$;

-- Verify active raw_app_meta_data admins received alerts; deleted/banned/fake did NOT
reset role;
set local role service_role;
do $$
declare
  v_fp1_id uuid := pg_catalog.current_setting('test.fp1_id')::uuid;
  v_fp2_id uuid := pg_catalog.current_setting('test.fp2_id')::uuid;
  v_admin_role_id uuid := pg_catalog.current_setting('test.admin_role_id')::uuid;
  v_admin_flag_id uuid := pg_catalog.current_setting('test.admin_flag_id')::uuid;
  v_deleted_admin_id uuid := pg_catalog.current_setting('test.deleted_admin_id')::uuid;
  v_banned_admin_id uuid := pg_catalog.current_setting('test.banned_admin_id')::uuid;
  v_fake_admin_id uuid := pg_catalog.current_setting('test.fake_admin_id')::uuid;
  v_farmer1_id uuid := pg_catalog.current_setting('test.farmer1_id')::uuid;
  v_farmer2_id uuid := pg_catalog.current_setting('test.farmer2_id')::uuid;
begin
  assert (
    select count(*) from public.notifications
    where entity_id = v_fp1_id and event_type = 'farmer_registered' and recipient_id = v_admin_role_id
  ) = 1, 'Active admin (role=admin) must receive farmer_registered alert';

  assert (
    select count(*) from public.notifications
    where entity_id = v_fp1_id and event_type = 'farmer_registered' and recipient_id = v_admin_flag_id
  ) = 1, 'Active admin (is_admin=true) must receive farmer_registered alert';

  assert (
    select count(*) from public.notifications
    where recipient_id in (v_deleted_admin_id, v_banned_admin_id, v_fake_admin_id)
  ) = 0, 'Deleted, banned, and spoofed user_metadata admins must NEVER receive admin notifications';

  -- Approve Farmer 1; reject then approve Farmer 2 -> verifies both rejected & approved alerts
  perform public.approve_farmer_verification(v_fp1_id, 'approved', v_admin_role_id);
  perform public.approve_farmer_verification(v_fp2_id, 'rejected', v_admin_role_id);
  perform public.approve_farmer_verification(v_fp2_id, 'approved', v_admin_role_id);

  assert (
    select count(*) from public.notifications
    where recipient_id = v_farmer1_id and entity_id = v_fp1_id and event_type = 'farmer_verification_updated'
  ) = 1;

  assert (
    select count(*) from public.notifications
    where recipient_id = v_farmer2_id and entity_id = v_fp2_id and event_type = 'farmer_verification_updated'
  ) = 2, 'Farmer 2 should receive distinct notifications for rejected then approved decisions';
end;
$$;

-- Verified Farmers 1 and 2 insert their test products cleanly under RLS
reset role;
set local role authenticated;
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.farmer1_id'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_tag text := pg_catalog.current_setting('test.tag');
  v_fp1_id uuid := pg_catalog.current_setting('test.fp1_id')::uuid;
  v_p1 uuid;
  v_p2 uuid;
begin
  insert into public.products (
    farmer_id, name, slug, category, description,
    price_per_kg, mrp_per_kg, bulk_price_per_kg, min_bulk_kg,
    stock_kg, location, image_url
  ) values
    (v_fp1_id, 'Tomatoes', 'ntest-tom-' || v_tag, 'vegetables', 'Fresh', 40, 50, 32, 10, 100, 'Pune', 'https://example.com/1.jpg')
    returning id into v_p1;

  insert into public.products (
    farmer_id, name, slug, category, description,
    price_per_kg, mrp_per_kg, bulk_price_per_kg, min_bulk_kg,
    stock_kg, location, image_url
  ) values
    (v_fp1_id, 'Carrots', 'ntest-car-' || v_tag, 'vegetables', 'Sweet', 50, 60, 40, 10, 100, 'Pune', 'https://example.com/2.jpg')
    returning id into v_p2;

  perform pg_catalog.set_config('test.prod1_id', v_p1::text, true);
  perform pg_catalog.set_config('test.prod2_id', v_p2::text, true);
end;
$$;

select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.farmer2_id'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_tag text := pg_catalog.current_setting('test.tag');
  v_fp2_id uuid := pg_catalog.current_setting('test.fp2_id')::uuid;
  v_p3 uuid;
begin
  insert into public.products (
    farmer_id, name, slug, category, description,
    price_per_kg, mrp_per_kg, bulk_price_per_kg, min_bulk_kg,
    stock_kg, location, image_url
  ) values
    (v_fp2_id, 'Mangoes', 'ntest-mng-' || v_tag, 'fruits', 'Alphonso', 180, 220, 150, 10, 100, 'Ratnagiri', 'https://example.com/3.jpg')
    returning id into v_p3;

  perform pg_catalog.set_config('test.prod3_id', v_p3::text, true);
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. SINGLE-FARMER CONSOLIDATION, MULTI-FARMER LIFECYCLE & CANCELLATION DEDUP
-- ----------------------------------------------------------------------------
reset role;
set local role authenticated;
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.customer_id'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_customer_id uuid := pg_catalog.current_setting('test.customer_id')::uuid;
  v_farmer1_id uuid := pg_catalog.current_setting('test.farmer1_id')::uuid;
  v_p1 uuid := pg_catalog.current_setting('test.prod1_id')::uuid;
  v_p2 uuid := pg_catalog.current_setting('test.prod2_id')::uuid;
  v_p3 uuid := pg_catalog.current_setting('test.prod3_id')::uuid;
  v_order_single_id uuid;
  v_order_multi_id uuid;
  v_order_cancel_id uuid;
begin
  -- Order 1: 2 items from SAME farmer (Farmer 1)
  v_order_single_id := public.create_checkout_order(
    jsonb_build_array(
      jsonb_build_object('product_id', v_p1, 'quantity_kg', 2),
      jsonb_build_object('product_id', v_p2, 'quantity_kg', 3)
    ),
    'Asha Buyer', '+91-9811122233', 'household', null, '10 MG Road, Pune 411001', null, null
  );
  perform pg_catalog.set_config('test.order_single_id', v_order_single_id::text, true);

  assert (
    select count(*) from public.notifications
    where recipient_id = v_customer_id and entity_id = v_order_single_id and event_type = 'order_confirmed'
  ) = 1, 'Customer must receive exactly 1 order_confirmed notification';

  -- Customer CANNOT see farmer notifications via RLS
  assert (
    select count(*) from public.notifications where recipient_id = v_farmer1_id
  ) = 0, 'Customer must not see farmer notifications via RLS';

  -- Order 2: Multi-farmer order (Farmer 1 Tomatoes + Farmer 2 Mangoes)
  v_order_multi_id := public.create_checkout_order(
    jsonb_build_array(
      jsonb_build_object('product_id', v_p1, 'quantity_kg', 2),
      jsonb_build_object('product_id', v_p3, 'quantity_kg', 4)
    ),
    'Asha Buyer', '+91-9811122233', 'household', null, '10 MG Road, Pune 411001', null, null
  );
  perform pg_catalog.set_config('test.order_multi_id', v_order_multi_id::text, true);

  assert (
    select count(*) from public.notifications
    where recipient_id = v_customer_id and entity_id = v_order_multi_id and event_type = 'order_confirmed'
  ) = 1;

  -- Order 3: Multi-farmer order cancelled by customer -> notifies customer & BOTH farmers
  v_order_cancel_id := public.create_checkout_order(
    jsonb_build_array(
      jsonb_build_object('product_id', v_p1, 'quantity_kg', 1),
      jsonb_build_object('product_id', v_p3, 'quantity_kg', 1)
    ),
    'Asha Buyer', '+91-9811122233', 'household', null, '10 MG Road, Pune 411001', null, null
  );
  perform pg_catalog.set_config('test.order_cancel_id', v_order_cancel_id::text, true);
  perform public.buyer_cancel_order(v_order_cancel_id);

  assert (
    select count(*) from public.notifications
    where recipient_id = v_customer_id and entity_id = v_order_cancel_id and event_type = 'order_cancelled'
  ) = 1, 'Customer must receive 1 order_cancelled notification';
end;
$$;

-- Farmer 1 & Farmer 2 execute multi-farmer fulfillment across packed -> out-for-delivery -> delivered
reset role;
set local role service_role;
do $$
declare
  v_farmer1_id uuid := pg_catalog.current_setting('test.farmer1_id')::uuid;
  v_farmer2_id uuid := pg_catalog.current_setting('test.farmer2_id')::uuid;
  v_fp1_id uuid := pg_catalog.current_setting('test.fp1_id')::uuid;
  v_fp2_id uuid := pg_catalog.current_setting('test.fp2_id')::uuid;
  v_order_single_id uuid := pg_catalog.current_setting('test.order_single_id')::uuid;
  v_order_multi_id uuid := pg_catalog.current_setting('test.order_multi_id')::uuid;
  v_order_cancel_id uuid := pg_catalog.current_setting('test.order_cancel_id')::uuid;
  v_meta jsonb;
  v_f1_multi_item uuid;
  v_f2_multi_item uuid;
begin
  -- Verify Order 1 consolidated metadata omits first-item-only product_name/quantity_kg
  assert (
    select count(*) from public.notifications
    where recipient_id = v_farmer1_id and entity_id = v_order_single_id and event_type = 'farmer_new_order'
  ) = 1, 'Multi-item Order 1 from Farmer 1 must consolidate into 1 farmer_new_order notification';

  select metadata into v_meta
  from public.notifications
  where recipient_id = v_farmer1_id and entity_id = v_order_single_id and event_type = 'farmer_new_order';

  assert v_meta is not null
     and not (v_meta ? 'product_name')
     and not (v_meta ? 'quantity_kg')
     and (v_meta ? 'order_id') and (v_meta ? 'order_number') and (v_meta ? 'farmer_id'),
    'Consolidated farmer_new_order metadata must stay order-level without first-item product_name/quantity_kg';

  -- Both Farmer 1 and Farmer 2 received 1 alert for Order 2 and 1 cancellation for Order 3
  assert (select count(*) from public.notifications where recipient_id = v_farmer1_id and entity_id = v_order_multi_id and event_type = 'farmer_new_order') = 1;
  assert (select count(*) from public.notifications where recipient_id = v_farmer2_id and entity_id = v_order_multi_id and event_type = 'farmer_new_order') = 1;
  assert (select count(*) from public.notifications where recipient_id = v_farmer1_id and entity_id = v_order_cancel_id and event_type = 'farmer_order_cancelled') = 1;
  assert (select count(*) from public.notifications where recipient_id = v_farmer2_id and entity_id = v_order_cancel_id and event_type = 'farmer_order_cancelled') = 1;

  select id into v_f1_multi_item from public.order_items where order_id = v_order_multi_id and farmer_id = v_fp1_id;
  select id into v_f2_multi_item from public.order_items where order_id = v_order_multi_id and farmer_id = v_fp2_id;
  perform pg_catalog.set_config('test.f1_multi_item', v_f1_multi_item::text, true);
  perform pg_catalog.set_config('test.f2_multi_item', v_f2_multi_item::text, true);
end;
$$;

-- Stage 1: Farmer 1 packs item -> partial customer item alert (order remains confirmed)
reset role;
set local role authenticated;
select pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.farmer1_id'), 'role', 'authenticated')::text, true);
select public.farmer_update_order_item_status(pg_catalog.current_setting('test.f1_multi_item')::uuid, 'packed');

reset role;
set local role service_role;
do $$
declare
  v_customer_id uuid := pg_catalog.current_setting('test.customer_id')::uuid;
  v_order_multi_id uuid := pg_catalog.current_setting('test.order_multi_id')::uuid;
  v_f1_multi_item uuid := pg_catalog.current_setting('test.f1_multi_item')::uuid;
begin
  assert (select count(*) from public.notifications where recipient_id = v_customer_id and entity_id = v_f1_multi_item and event_type = 'order_item_status_updated' and metadata ->> 'status' = 'packed') = 1,
    'Partial item packed in multi-farmer order must notify customer once via order_item_status_updated';
  assert (select count(*) from public.notifications where recipient_id = v_customer_id and entity_id = v_order_multi_id and event_type = 'order_status_updated') = 0,
    'Order-level packed notification must not fire until all active items reach packed';
end;
$$;

-- Stage 2: Farmer 2 packs item -> order syncs to packed -> order_status_updated fires (no duplicate item alert)
reset role;
set local role authenticated;
select pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.farmer2_id'), 'role', 'authenticated')::text, true);
select public.farmer_update_order_item_status(pg_catalog.current_setting('test.f2_multi_item')::uuid, 'packed');

-- Stage 3 & 4: out-for-delivery (partial by Farmer 1, then synced by Farmer 2)
select pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.farmer1_id'), 'role', 'authenticated')::text, true);
select public.farmer_update_order_item_status(pg_catalog.current_setting('test.f1_multi_item')::uuid, 'out-for-delivery');

select pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.farmer2_id'), 'role', 'authenticated')::text, true);
select public.farmer_update_order_item_status(pg_catalog.current_setting('test.f2_multi_item')::uuid, 'out-for-delivery');

-- Stage 5 & 6: delivered (partial by Farmer 1, then synced by Farmer 2)
select pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.farmer1_id'), 'role', 'authenticated')::text, true);
select public.farmer_update_order_item_status(pg_catalog.current_setting('test.f1_multi_item')::uuid, 'delivered');

select pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.farmer2_id'), 'role', 'authenticated')::text, true);
select public.farmer_update_order_item_status(pg_catalog.current_setting('test.f2_multi_item')::uuid, 'delivered');

reset role;
set local role service_role;
do $$
declare
  v_customer_id uuid := pg_catalog.current_setting('test.customer_id')::uuid;
  v_order_multi_id uuid := pg_catalog.current_setting('test.order_multi_id')::uuid;
  v_f1_multi_item uuid := pg_catalog.current_setting('test.f1_multi_item')::uuid;
  v_f2_multi_item uuid := pg_catalog.current_setting('test.f2_multi_item')::uuid;
begin
  assert (select count(*) from public.notifications where recipient_id = v_customer_id and entity_id = v_order_multi_id and event_type = 'order_status_updated' and metadata ->> 'status' = 'packed') = 1;
  assert (select count(*) from public.notifications where recipient_id = v_customer_id and entity_id = v_order_multi_id and event_type = 'order_status_updated' and metadata ->> 'status' = 'out-for-delivery') = 1;
  assert (select count(*) from public.notifications where recipient_id = v_customer_id and entity_id = v_order_multi_id and event_type = 'order_status_updated' and metadata ->> 'status' = 'delivered') = 1;

  assert (select count(*) from public.notifications where recipient_id = v_customer_id and entity_id = v_f1_multi_item and event_type = 'order_item_status_updated') = 3,
    'Farmer 1 partial updates should emit 3 item-level notifications (packed, out-for-delivery, delivered)';
  assert (select count(*) from public.notifications where recipient_id = v_customer_id and entity_id = v_f2_multi_item and event_type = 'order_item_status_updated') = 0,
    'Synchronizing Farmer 2 updates must not duplicate item-level alerts alongside order_status_updated';
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. AUTHENTICATED & ANONYMOUS INQUIRIES + DUPLICATE PREVENTION
-- ----------------------------------------------------------------------------
do $$
declare
  v_customer_id uuid := pg_catalog.current_setting('test.customer_id')::uuid;
  v_admin_role_id uuid := pg_catalog.current_setting('test.admin_role_id')::uuid;
  v_order_multi_id uuid := pg_catalog.current_setting('test.order_multi_id')::uuid;
  v_auth_bulk_id uuid;
  v_auth_contact_id uuid;
  v_anon_bulk_id uuid;
  v_anon_contact_id uuid;
begin
  -- Authenticated inquiries -> admin alert + submitter status alert
  insert into public.bulk_inquiries (user_id, buyer_segment, business_name, contact_phone, daily_volume)
  values (v_customer_id, 'horeca', 'Green Bistro', '+919999988888', '25-50 kg / day')
  returning id into v_auth_bulk_id;

  insert into public.contact_inquiries (user_id, full_name, email, inquiry_type, message)
  values (v_customer_id, 'Neha Customer', 'neha@example.com', 'Customer Order Support', 'Hello support')
  returning id into v_auth_contact_id;

  update public.bulk_inquiries set status = 'quoted' where id = v_auth_bulk_id;
  update public.contact_inquiries set status = 'resolved' where id = v_auth_contact_id;

  assert (select count(*) from public.notifications where recipient_id = v_admin_role_id and entity_id = v_auth_bulk_id and event_type = 'bulk_inquiry_submitted') = 1;
  assert (select count(*) from public.notifications where recipient_id = v_admin_role_id and entity_id = v_auth_contact_id and event_type = 'contact_inquiry_submitted') = 1;
  assert (select count(*) from public.notifications where recipient_id = v_customer_id and entity_id = v_auth_bulk_id and event_type = 'bulk_inquiry_status_updated') = 1;
  assert (select count(*) from public.notifications where recipient_id = v_customer_id and entity_id = v_auth_contact_id and event_type = 'contact_inquiry_status_updated') = 1;

  -- Anonymous inquiries (user_id = null) -> admin alert; status update creates ZERO user alerts
  insert into public.bulk_inquiries (user_id, buyer_segment, business_name, contact_phone, daily_volume)
  values (null, 'retailer', 'Anon Supermart', '+919888877777', '10-25 kg / day')
  returning id into v_anon_bulk_id;

  insert into public.contact_inquiries (user_id, full_name, email, inquiry_type, message)
  values (null, 'Anon Guest', 'guest@example.com', 'Grocery Shop Procurement', 'Rate card query')
  returning id into v_anon_contact_id;

  update public.bulk_inquiries set status = 'contacted' where id = v_anon_bulk_id;
  update public.contact_inquiries set status = 'in_progress' where id = v_anon_contact_id;

  assert (select count(*) from public.notifications where recipient_id = v_admin_role_id and entity_id = v_anon_bulk_id and event_type = 'bulk_inquiry_submitted') = 1;
  assert (select count(*) from public.notifications where recipient_id = v_admin_role_id and entity_id = v_anon_contact_id and event_type = 'contact_inquiry_submitted') = 1;
  assert (select count(*) from public.notifications where entity_id = v_anon_bulk_id and event_type = 'bulk_inquiry_status_updated') = 0,
    'Anonymous bulk inquiry status change must not emit user notifications';
  assert (select count(*) from public.notifications where entity_id = v_anon_contact_id and event_type = 'contact_inquiry_status_updated') = 0,
    'Anonymous contact inquiry status change must not emit user notifications';

  -- Duplicate dedupe_key test 1: realistic trigger re-entry on bulk_inquiries ('quoted' -> 'contacted' -> 'quoted')
  -- `trg_bulk_inquiries_notify_events` (SECURITY DEFINER) invokes `insert_notification_safe()` with the same dedupe_key.
  update public.bulk_inquiries set status = 'contacted' where id = v_auth_bulk_id;
  update public.bulk_inquiries set status = 'quoted' where id = v_auth_bulk_id;

  assert (
    select count(*) from public.notifications
    where recipient_id = v_customer_id
      and entity_id = v_auth_bulk_id
      and event_type = 'bulk_inquiry_status_updated'
      and metadata ->> 'status' = 'quoted'
  ) = 1, 'Re-entering bulk inquiry status must deduplicate via trigger dedupe_key';

  -- Duplicate dedupe_key test 2: unique constraint & ON CONFLICT suppression under permitted service_role table privileges
  declare
    v_dup_rejected boolean := false;
  begin
    begin
      insert into public.notifications (
        recipient_id, recipient_role, event_type, title, body, entity_type, entity_id, metadata, dedupe_key, email_status
      ) values (
        v_customer_id, 'customer', 'order_confirmed', 'Dup', 'Dup body', 'order', v_order_multi_id,
        '{}'::jsonb, 'order_confirmed:' || v_order_multi_id::text, 'not_required'
      );
    exception
      when unique_violation then
        v_dup_rejected := (sqlstate = '23505');
    end;
    assert v_dup_rejected, 'uq_notifications_recipient_dedupe must reject unguarded duplicate (recipient_id, dedupe_key)';

    insert into public.notifications (
      recipient_id, recipient_role, event_type, title, body, entity_type, entity_id, metadata, dedupe_key, email_status
    ) values (
      v_customer_id, 'customer', 'order_confirmed', 'Dup', 'Dup body', 'order', v_order_multi_id,
      '{}'::jsonb, 'order_confirmed:' || v_order_multi_id::text, 'not_required'
    )
    on conflict (recipient_id, dedupe_key) do nothing;

    assert (
      select count(*) from public.notifications
      where recipient_id = v_customer_id and entity_id = v_order_multi_id and event_type = 'order_confirmed'
    ) = 1, 'ON CONFLICT (recipient_id, dedupe_key) DO NOTHING must suppress duplicate notifications';
  end;
end;
$$;

-- Duplicate dedupe_key test 3: verify internal insert_notification_safe() in privileged owner context
reset role;
do $$
declare
  v_customer_id uuid := pg_catalog.current_setting('test.customer_id')::uuid;
  v_order_multi_id uuid := pg_catalog.current_setting('test.order_multi_id')::uuid;
begin
  if pg_catalog.has_function_privilege(
    current_user,
    'public.insert_notification_safe(uuid,text,text,text,text,text,uuid,jsonb,text,text)',
    'EXECUTE'
  ) then
    perform public.insert_notification_safe(
      v_customer_id, 'customer', 'order_confirmed', 'Dup', 'Dup body', 'order', v_order_multi_id, '{}'::jsonb,
      'order_confirmed:' || v_order_multi_id::text, 'not_required'
    );
    assert (
      select count(*) from public.notifications
      where recipient_id = v_customer_id and entity_id = v_order_multi_id and event_type = 'order_confirmed'
    ) = 1, 'insert_notification_safe() must deduplicate on (recipient_id, dedupe_key)';
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- 7. AUTHENTICATED INSERT/DELETE BLOCK, read_at SECURITY & mark_notification_read
-- ----------------------------------------------------------------------------
reset role;
set local role authenticated;
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.farmer1_id'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_farmer_notif_id uuid;
begin
  select id into v_farmer_notif_id from public.notifications limit 1;
  assert v_farmer_notif_id is not null;
  perform pg_catalog.set_config('test.farmer_notif_id', v_farmer_notif_id::text, true);
end;
$$;

select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.customer_id'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_customer_id uuid := pg_catalog.current_setting('test.customer_id')::uuid;
  v_farmer1_id uuid := pg_catalog.current_setting('test.farmer1_id')::uuid;
  v_farmer_notif_id uuid := pg_catalog.current_setting('test.farmer_notif_id')::uuid;
  v_own_notif1 uuid;
  v_own_notif2 uuid;
  v_saved_read_at timestamptz;
  v_updated_row public.notifications;
  v_rejected boolean;
  v_rows int;
begin
  select id into v_own_notif1 from public.notifications where recipient_id = v_customer_id order by created_at, id limit 1;
  select id into v_own_notif2 from public.notifications where recipient_id = v_customer_id order by created_at, id offset 1 limit 1;

  -- Blocked: direct INSERT & DELETE by authenticated
  v_rejected := false;
  begin
    insert into public.notifications (recipient_id, recipient_role, event_type, title, body)
    values (v_customer_id, 'customer', 'order_confirmed', 'Spoof', 'Spoof');
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'Authenticated direct INSERT on notifications must fail with SQLSTATE 42501';

  v_rejected := false;
  begin
    delete from public.notifications where id = v_own_notif1;
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'Authenticated direct DELETE on notifications must fail with SQLSTATE 42501';

  -- Blocked: cross-user direct UPDATE affects 0 rows
  update public.notifications set is_read = true where recipient_id = v_farmer1_id;
  get diagnostics v_rows = row_count;
  assert v_rows = 0, 'Authenticated user must not update another user notification';

  -- Blocked: direct UPDATE on read_at or title fails with SQLSTATE 42501
  v_rejected := false;
  begin
    execute format('update public.notifications set read_at = %L where id = %L', '1999-01-01T00:00:00Z', v_own_notif1);
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'Authenticated user updating read_at directly must fail with SQLSTATE 42501';

  v_rejected := false;
  begin
    execute format('update public.notifications set title = %L where id = %L', 'Hacked Title', v_own_notif1);
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'Authenticated user updating notifications.title must fail with SQLSTATE 42501';

  -- Allowed: direct is_read=true sets server read_at; unchanged is_read=true preserves read_at; is_read=false resets read_at
  update public.notifications set is_read = true where id = v_own_notif1 returning read_at into v_saved_read_at;
  assert v_saved_read_at is not null, 'Setting is_read = true must populate server read_at';

  update public.notifications set is_read = true where id = v_own_notif1 returning read_at into v_saved_read_at;
  assert v_saved_read_at = (select read_at from public.notifications where id = v_own_notif1),
    'Unchanged is_read = true must preserve existing read_at';

  update public.notifications set is_read = false where id = v_own_notif1;
  assert (select not is_read and read_at is null from public.notifications where id = v_own_notif1),
    'Resetting is_read = false must reset read_at to NULL';

  -- Allowed: mark_notification_read on own notification
  v_updated_row := public.mark_notification_read(v_own_notif2);
  assert v_updated_row.id = v_own_notif2 and v_updated_row.is_read = true and v_updated_row.read_at is not null,
    'mark_notification_read must set is_read = true and read_at on own notification';

  -- Blocked: mark_notification_read on another user's notification
  v_rejected := false;
  begin
    perform public.mark_notification_read(v_farmer_notif_id);
  exception
    when raise_exception then
      v_rejected := (sqlstate = 'P0001' and sqlerrm like 'Notification not found or unauthorized.%');
  end;
  assert v_rejected, 'mark_notification_read on another user notification must raise SQLSTATE P0001';

  -- Allowed: mark all remaining unread notifications read
  perform public.mark_all_notifications_read();
  assert (select count(*) from public.notifications where recipient_id = v_customer_id and is_read = false) = 0,
    'mark_all_notifications_read must mark all unread user notifications read';
end;
$$;

rollback;
