-- ============================================================================
-- FASALYA ("From Farmers to Every Home.")
-- Phase 8.1 Non-Destructive Cash on Delivery (COD) Migration Tests
-- Target Migration: supabase/migrations/0004_fasalya_payments.sql
--
-- Usage (requires superuser / postgres session after applying 0001..0004):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/0004_payment_tests.sql
--
-- Safety:
-- - Runs inside a single BEGIN ... ROLLBACK transaction; zero test rows persist.
-- - Performs collision guards against auth.users and public.products.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. SCHEMA, CONSTRAINTS & LEAST-PRIVILEGE ASSERTIONS
-- ----------------------------------------------------------------------------
do $$
begin
  assert not exists (
    select 1 from information_schema.tables
    where table_schema = 'public'
      and table_name in ('payment_transactions', 'payment_webhook_events')
  ), 'COD-only schema must not create gateway transaction or webhook tables';

  assert exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'orders'
      and column_name = 'payment_method'
  ) and exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'orders'
      and column_name = 'payment_status'
  ) and exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'orders'
      and column_name = 'currency'
  ) and exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'orders'
      and column_name = 'paid_at'
  ), 'public.orders must include COD payment columns';

  -- Clients remain strictly read-only on public.orders & public.order_items
  assert not pg_catalog.has_table_privilege('anon', 'public.orders', 'SELECT,INSERT,UPDATE,DELETE');
  assert pg_catalog.has_table_privilege('authenticated', 'public.orders', 'SELECT');
  assert not pg_catalog.has_table_privilege('authenticated', 'public.orders', 'INSERT,UPDATE,DELETE');
  assert pg_catalog.has_table_privilege('authenticated', 'public.order_items', 'SELECT');
  assert not pg_catalog.has_table_privilege('authenticated', 'public.order_items', 'INSERT,UPDATE,DELETE');

  -- Existing checkout & fulfillment RPC ACLs preserved
  assert not pg_catalog.has_function_privilege('anon', 'public.create_checkout_order(jsonb,text,text,text,uuid,text,text,text)', 'EXECUTE');
  assert pg_catalog.has_function_privilege('authenticated', 'public.create_checkout_order(jsonb,text,text,text,uuid,text,text,text)', 'EXECUTE');
  assert not pg_catalog.has_function_privilege('anon', 'public.farmer_update_order_item_status(uuid,text)', 'EXECUTE');
  assert pg_catalog.has_function_privilege('authenticated', 'public.farmer_update_order_item_status(uuid,text)', 'EXECUTE');
  assert pg_catalog.has_function_privilege('authenticated', 'public.buyer_cancel_order(uuid)', 'EXECUTE');
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. SEED BUYER, TWO FARMERS & PRODUCE LISTINGS
-- ----------------------------------------------------------------------------
do $$
declare
  v_tag text := pg_catalog.substr(pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 12);
  v_buyer_id uuid := pg_catalog.gen_random_uuid();
  v_farmer1_uid uuid := pg_catalog.gen_random_uuid();
  v_farmer2_uid uuid := pg_catalog.gen_random_uuid();
  v_admin_uid uuid := pg_catalog.gen_random_uuid();
  v_emails text[];
begin
  v_emails := array[
    format('cod-%s-buyer@fasalya.invalid', v_tag),
    format('cod-%s-f1@fasalya.invalid', v_tag),
    format('cod-%s-f2@fasalya.invalid', v_tag),
    format('cod-%s-admin@fasalya.invalid', v_tag)
  ];

  if exists (
    select 1 from auth.users
    where id in (v_buyer_id, v_farmer1_uid, v_farmer2_uid, v_admin_uid)
       or email = any (v_emails)
  ) then
    raise exception 'Collision with existing auth.users records; aborting safely.';
  end if;

  if exists (
    select 1 from public.products
    where slug in ('cod-p1-' || v_tag, 'cod-p2-' || v_tag)
  ) then
    raise exception 'Collision with existing product slugs; aborting safely.';
  end if;

  perform pg_catalog.set_config('test.ctag', v_tag, true);
  perform pg_catalog.set_config('test.cbuyer', v_buyer_id::text, true);
  perform pg_catalog.set_config('test.cfarmer1', v_farmer1_uid::text, true);
  perform pg_catalog.set_config('test.cfarmer2', v_farmer2_uid::text, true);
  perform pg_catalog.set_config('test.cadmin', v_admin_uid::text, true);

  insert into auth.users (
    id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, aud, role
  ) values
    (v_buyer_id, v_emails[1], pg_catalog.now(), '{}'::jsonb, '{"role":"customer","full_name":"COD Buyer"}'::jsonb, 'authenticated', 'authenticated'),
    (v_farmer1_uid, v_emails[2], pg_catalog.now(), '{}'::jsonb, '{"role":"customer","full_name":"COD Farmer One"}'::jsonb, 'authenticated', 'authenticated'),
    (v_farmer2_uid, v_emails[3], pg_catalog.now(), '{}'::jsonb, '{"role":"customer","full_name":"COD Farmer Two"}'::jsonb, 'authenticated', 'authenticated'),
    (v_admin_uid, v_emails[4], pg_catalog.now(), '{"role":"admin"}'::jsonb, '{"full_name":"COD Admin"}'::jsonb, 'authenticated', 'authenticated');
end;
$$;

set local role authenticated;
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.cfarmer1'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_tag text := pg_catalog.current_setting('test.ctag');
  v_fp1 public.farmer_profiles;
begin
  v_fp1 := public.register_as_farmer(
    'COD Farmer One', 'Farm One ' || v_tag, '+91-9833333301', 'Mysuru', 'Karnataka', 'Tomatoes', 'FPO-C1'
  );
  perform pg_catalog.set_config('test.cfp1', v_fp1.id::text, true);
end;
$$;

select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.cfarmer2'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_tag text := pg_catalog.current_setting('test.ctag');
  v_fp2 public.farmer_profiles;
begin
  v_fp2 := public.register_as_farmer(
    'COD Farmer Two', 'Farm Two ' || v_tag, '+91-9833333302', 'Mandya', 'Karnataka', 'Carrots', 'FPO-C2'
  );
  perform pg_catalog.set_config('test.cfp2', v_fp2.id::text, true);
end;
$$;

reset role;
set local role service_role;
select public.approve_farmer_verification(
  pg_catalog.current_setting('test.cfp1')::uuid, 'approved', pg_catalog.current_setting('test.cadmin')::uuid
);
select public.approve_farmer_verification(
  pg_catalog.current_setting('test.cfp2')::uuid, 'approved', pg_catalog.current_setting('test.cadmin')::uuid
);

-- Verified farmers create their products under products_insert_own_farmer RLS
reset role;
set local role authenticated;
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.cfarmer1'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_tag text := pg_catalog.current_setting('test.ctag');
  v_fp1_id uuid := pg_catalog.current_setting('test.cfp1')::uuid;
  v_prod1 uuid;
begin
  insert into public.products (
    farmer_id, name, slug, category, description,
    price_per_kg, mrp_per_kg, bulk_price_per_kg, min_bulk_kg,
    stock_kg, location, image_url
  ) values (
    v_fp1_id, 'COD Tomatoes', 'cod-p1-' || v_tag, 'vegetables', 'Fresh',
    40, 50, 32, 10, 50, 'Mysuru', 'https://example.com/c1.jpg'
  ) returning id into v_prod1;

  perform pg_catalog.set_config('test.cprod1', v_prod1::text, true);
end;
$$;

select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.cfarmer2'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_tag text := pg_catalog.current_setting('test.ctag');
  v_fp2_id uuid := pg_catalog.current_setting('test.cfp2')::uuid;
  v_prod2 uuid;
begin
  insert into public.products (
    farmer_id, name, slug, category, description,
    price_per_kg, mrp_per_kg, bulk_price_per_kg, min_bulk_kg,
    stock_kg, location, image_url
  ) values (
    v_fp2_id, 'COD Carrots', 'cod-p2-' || v_tag, 'vegetables', 'Sweet',
    60, 70, 50, 10, 50, 'Mandya', 'https://example.com/c2.jpg'
  ) returning id into v_prod2;

  perform pg_catalog.set_config('test.cprod2', v_prod2::text, true);
end;
$$;

reset role;
set local role service_role;

-- Verify service-level constraint rejections for non-COD method or invalid payment_status
do $$
declare
  v_buyer_id uuid := pg_catalog.current_setting('test.cbuyer')::uuid;
  v_rejected boolean;
begin
  v_rejected := false;
  begin
    insert into public.orders (
      order_number, buyer_id, buyer_name, delivery_address_snapshot, payment_method
    ) values (
      'FSL-BAD-METHOD', v_buyer_id, 'Test', 'Addr', 'razorpay'
    );
  exception
    when check_violation then v_rejected := true;
  end;
  assert v_rejected, 'payment_method check must reject non-cod values';

  v_rejected := false;
  begin
    insert into public.orders (
      order_number, buyer_id, buyer_name, delivery_address_snapshot, payment_status
    ) values (
      'FSL-BAD-STATUS', v_buyer_id, 'Test', 'Addr', 'failed'
    );
  exception
    when check_violation then v_rejected := true;
  end;
  assert v_rejected, 'payment_status check must restrict to pending or paid';
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. SINGLE & MULTI-FARMER COD CHECKOUT, CLIENT WRITE DENIAL & DELIVERY PAY
-- ----------------------------------------------------------------------------
reset role;
set local role authenticated;
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.cbuyer'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_buyer_id uuid := pg_catalog.current_setting('test.cbuyer')::uuid;
  v_prod1 uuid := pg_catalog.current_setting('test.cprod1')::uuid;
  v_prod2 uuid := pg_catalog.current_setting('test.cprod2')::uuid;
  v_single_order_id uuid;
  v_multi_order_id uuid;
  v_cancel_order_id uuid;
  v_cancelled public.orders;
  v_rejected boolean;
begin
  -- Placing a COD order initializes status = confirmed, payment_method = cod, payment_status = pending
  v_single_order_id := public.create_checkout_order(
    jsonb_build_array(jsonb_build_object('product_id', v_prod1, 'quantity_kg', 3)),
    'COD Buyer', '+91-9800000011', 'household', null, 'Mysuru', null, null
  );
  perform pg_catalog.set_config('test.csingle_order', v_single_order_id::text, true);

  assert (
    select status = 'confirmed'
       and payment_method = 'cod'
       and payment_status = 'pending'
       and currency = 'INR'
       and total_amount = 120.00
       and paid_at is null
    from public.orders where id = v_single_order_id
  ), 'New COD checkout order must start confirmed with pending payment';

  -- Authenticated buyer CANNOT update payment_status directly
  v_rejected := false;
  begin
    execute format('update public.orders set payment_status = %L where id = %L', 'paid', v_single_order_id);
  exception
    when insufficient_privilege then v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'Buyer must be denied direct UPDATE on public.orders';

  -- Multi-farmer COD order (prod1 from Farmer 1, prod2 from Farmer 2)
  v_multi_order_id := public.create_checkout_order(
    jsonb_build_array(
      jsonb_build_object('product_id', v_prod1, 'quantity_kg', 2),
      jsonb_build_object('product_id', v_prod2, 'quantity_kg', 2)
    ),
    'COD Buyer', '+91-9800000011', 'household', null, 'Mysuru', null, null
  );
  perform pg_catalog.set_config('test.cmulti_order', v_multi_order_id::text, true);

  -- Cancel a separate COD order cleanly: stock restored, payment_status remains pending
  v_cancel_order_id := public.create_checkout_order(
    jsonb_build_array(jsonb_build_object('product_id', v_prod1, 'quantity_kg', 5)),
    'COD Buyer', '+91-9800000011', 'household', null, 'Mysuru', null, null
  );
  assert (select stock_kg = 40 from public.products where id = v_prod1);

  v_cancelled := public.buyer_cancel_order(v_cancel_order_id);
  assert v_cancelled.status = 'cancelled'
     and v_cancelled.payment_method = 'cod'
     and v_cancelled.payment_status = 'pending'
     and v_cancelled.paid_at is null;
  assert (select stock_kg = 45 from public.products where id = v_prod1);
end;
$$;

-- Farmer 1 advances single-farmer order -> payment_status stays pending until delivered, then becomes paid
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.cfarmer1'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_single_order_id uuid := pg_catalog.current_setting('test.csingle_order')::uuid;
  v_multi_order_id uuid := pg_catalog.current_setting('test.cmulti_order')::uuid;
  v_fp1 uuid := pg_catalog.current_setting('test.cfp1')::uuid;
  v_single_item uuid;
  v_multi_item1 uuid;
begin
  select id into v_single_item from public.order_items where order_id = v_single_order_id;
  perform public.farmer_update_order_item_status(v_single_item, 'packed');
  assert (select status = 'packed' and payment_status = 'pending' from public.orders where id = v_single_order_id);

  perform public.farmer_update_order_item_status(v_single_item, 'out-for-delivery');
  assert (select status = 'out-for-delivery' and payment_status = 'pending' from public.orders where id = v_single_order_id);

  perform public.farmer_update_order_item_status(v_single_item, 'delivered');
  assert (
    select status = 'delivered' and payment_status = 'paid' and paid_at is not null
    from public.orders where id = v_single_order_id
  ), 'Single-farmer COD order must mark payment_status = paid upon delivery';

  -- Multi-farmer partial delivery: Farmer 1 delivers item 1 while Farmer 2 item 2 is still confirmed
  select id into v_multi_item1 from public.order_items where order_id = v_multi_order_id and farmer_id = v_fp1;
  perform public.farmer_update_order_item_status(v_multi_item1, 'packed');
  perform public.farmer_update_order_item_status(v_multi_item1, 'out-for-delivery');
  perform public.farmer_update_order_item_status(v_multi_item1, 'delivered');

  assert (
    select status = 'confirmed' and payment_status = 'pending' and paid_at is null
    from public.orders where id = v_multi_order_id
  ), 'Partial delivery of multi-farmer order must keep payment_status = pending until all items deliver';
end;
$$;

-- Farmer 2 delivers remaining item -> multi-farmer order becomes delivered + paid!
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.cfarmer2'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_multi_order_id uuid := pg_catalog.current_setting('test.cmulti_order')::uuid;
  v_fp2 uuid := pg_catalog.current_setting('test.cfp2')::uuid;
  v_multi_item2 uuid;
begin
  select id into v_multi_item2 from public.order_items where order_id = v_multi_order_id and farmer_id = v_fp2;
  perform public.farmer_update_order_item_status(v_multi_item2, 'packed');
  perform public.farmer_update_order_item_status(v_multi_item2, 'out-for-delivery');
  perform public.farmer_update_order_item_status(v_multi_item2, 'delivered');

  assert (
    select status = 'delivered' and payment_status = 'paid' and paid_at is not null
    from public.orders where id = v_multi_order_id
  ), 'Multi-farmer COD order must mark payment_status = paid once all items deliver';
end;
$$;

rollback;
