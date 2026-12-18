-- ============================================================================
-- FASALYA ("From Farmers to Every Home.")
-- Non-Destructive Database Privilege, RLS, Storage & Role Test Suite
-- Target Migration: supabase/migrations/0001_fasalya_schema.sql
--
-- Usage (requires superuser / postgres session against a migrated DB):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/0001_permission_tests.sql
--
-- Safety:
-- - Runs inside a single BEGIN ... ROLLBACK transaction so zero test data persists.
-- - Generates unique per-run UUIDs and run-scoped emails/slugs so existing user
--   and catalog records are never modified or collided with.
-- - Single-transaction execution CANNOT prove concurrent overselling protection;
--   see Section 8 at the bottom for the two-session concurrency test procedure.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. STATIC ACL & PRIVILEGE MATRIX ASSERTIONS
-- Inspects PostgreSQL ACL catalogs (`pg_namespace`, `pg_class`, `pg_proc` with
-- `pg_catalog.aclexplode(...)`, where `grantee = 0` represents `PUBLIC`) and
-- checks explicit role grants without relying on default privileges.
-- ----------------------------------------------------------------------------
do $$
declare
  v_tables text[] := array[
    'profiles',
    'farmer_profiles',
    'products',
    'delivery_addresses',
    'orders',
    'order_items',
    'bulk_inquiries',
    'contact_inquiries'
  ];
  v_functions text[] := array[
    'handle_updated_at',
    'guard_profile_sensitive_fields',
    'handle_new_auth_user',
    'guard_farmer_verification_fields',
    'list_verified_farmer_profiles',
    'register_as_farmer',
    'update_farmer_profile',
    'approve_farmer_verification',
    'sync_product_availability',
    'current_farmer_profile_id',
    'is_farmer_verified',
    'is_order_buyer',
    'is_farmer_in_order',
    'create_checkout_order',
    'farmer_update_order_item_status',
    'buyer_cancel_order'
  ];
  v_tbl text;
  v_fn text;
  v_priv text;
begin
  -- Schema `public`: verify PUBLIC (grantee = 0) has no CREATE privilege
  assert not exists (
    select 1
    from pg_catalog.pg_namespace n
    cross join lateral pg_catalog.aclexplode(
      coalesce(n.nspacl, pg_catalog.acldefault('n', n.nspowner))
    ) a
    where n.nspname = 'public'
      and a.grantee = 0
      and a.privilege_type = 'CREATE'
  ), 'PUBLIC (grantee = 0) must not have CREATE on schema public';

  assert not pg_catalog.has_schema_privilege('anon', 'public', 'CREATE'),
    'anon must not have CREATE on schema public';
  assert not pg_catalog.has_schema_privilege('authenticated', 'public', 'CREATE'),
    'authenticated must not have CREATE on schema public';

  assert pg_catalog.has_schema_privilege('anon', 'public', 'USAGE'),
    'anon requires USAGE on schema public';
  assert pg_catalog.has_schema_privilege('authenticated', 'public', 'USAGE'),
    'authenticated requires USAGE on schema public';
  assert pg_catalog.has_schema_privilege('service_role', 'public', 'USAGE'),
    'service_role requires USAGE on schema public';

  -- Tables: verify PUBLIC (grantee = 0) holds ZERO privileges via ACL catalog
  -- inspection, and anon/authenticated hold no TRUNCATE/REFERENCES/TRIGGER.
  foreach v_tbl in array v_tables loop
    assert not exists (
      select 1
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      cross join lateral pg_catalog.aclexplode(
        coalesce(c.relacl, pg_catalog.acldefault('r', c.relowner))
      ) a
      where n.nspname = 'public'
        and c.relname = v_tbl
        and a.grantee = 0
    ), format('PUBLIC (grantee = 0) must hold zero ACL privileges on public.%s', v_tbl);

    assert not pg_catalog.has_table_privilege('anon', 'public.' || v_tbl, 'TRUNCATE'),
      format('anon must not have TRUNCATE on %s', v_tbl);
    assert not pg_catalog.has_table_privilege('authenticated', 'public.' || v_tbl, 'TRUNCATE'),
      format('authenticated must not have TRUNCATE on %s', v_tbl);

    assert not pg_catalog.has_table_privilege('anon', 'public.' || v_tbl, 'REFERENCES'),
      format('anon must not have REFERENCES on %s', v_tbl);
    assert not pg_catalog.has_table_privilege('authenticated', 'public.' || v_tbl, 'REFERENCES'),
      format('authenticated must not have REFERENCES on %s', v_tbl);

    assert not pg_catalog.has_table_privilege('anon', 'public.' || v_tbl, 'TRIGGER'),
      format('anon must not have TRIGGER on %s', v_tbl);
    assert not pg_catalog.has_table_privilege('authenticated', 'public.' || v_tbl, 'TRIGGER'),
      format('authenticated must not have TRIGGER on %s', v_tbl);

    foreach v_priv in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
      assert pg_catalog.has_table_privilege('service_role', 'public.' || v_tbl, v_priv),
        format('service_role requires %s privilege on %s', v_priv, v_tbl);
    end loop;
  end loop;

  -- View `public_farmer_profiles`: verify PUBLIC (grantee = 0) holds ZERO privileges
  assert not exists (
    select 1
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    cross join lateral pg_catalog.aclexplode(
      coalesce(c.relacl, pg_catalog.acldefault('r', c.relowner))
    ) a
    where n.nspname = 'public'
      and c.relname = 'public_farmer_profiles'
      and a.grantee = 0
  ), 'PUBLIC (grantee = 0) must hold zero ACL privileges on public.public_farmer_profiles';

  -- Functions: verify PUBLIC (grantee = 0) has no EXECUTE on any public function
  foreach v_fn in array v_functions loop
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
    ), format('PUBLIC (grantee = 0) must not hold EXECUTE on public.%s()', v_fn);
  end loop;

  -- PROFILES matrix
  assert not pg_catalog.has_table_privilege('anon', 'public.profiles', 'SELECT,INSERT,UPDATE,DELETE'),
    'anon must have no privileges on profiles';
  assert pg_catalog.has_table_privilege('authenticated', 'public.profiles', 'SELECT'),
    'authenticated must be able to SELECT own profile';
  assert not pg_catalog.has_table_privilege('authenticated', 'public.profiles', 'INSERT'),
    'authenticated must not INSERT directly into profiles';
  assert not pg_catalog.has_table_privilege('authenticated', 'public.profiles', 'DELETE'),
    'authenticated must not DELETE from profiles';
  assert not pg_catalog.has_column_privilege('authenticated', 'public.profiles', 'role', 'UPDATE'),
    'authenticated must not have column UPDATE privilege on profiles.role';
  assert not pg_catalog.has_column_privilege('authenticated', 'public.profiles', 'id', 'UPDATE'),
    'authenticated must not have column UPDATE privilege on profiles.id';
  assert pg_catalog.has_column_privilege('authenticated', 'public.profiles', 'full_name', 'UPDATE')
     and pg_catalog.has_column_privilege('authenticated', 'public.profiles', 'phone', 'UPDATE')
     and pg_catalog.has_column_privilege('authenticated', 'public.profiles', 'email', 'UPDATE')
     and pg_catalog.has_column_privilege('authenticated', 'public.profiles', 'business_name', 'UPDATE')
     and pg_catalog.has_column_privilege('authenticated', 'public.profiles', 'preferred_language', 'UPDATE')
     and pg_catalog.has_column_privilege('authenticated', 'public.profiles', 'default_segment', 'UPDATE')
     and pg_catalog.has_column_privilege('authenticated', 'public.profiles', 'city', 'UPDATE'),
    'authenticated must have UPDATE on permitted profile columns';

  -- FARMER_PROFILES & PUBLIC_FARMER_PROFILES matrix
  assert not pg_catalog.has_table_privilege('anon', 'public.farmer_profiles', 'SELECT,INSERT,UPDATE,DELETE'),
    'anon must have no privileges on private farmer_profiles';
  assert pg_catalog.has_table_privilege('authenticated', 'public.farmer_profiles', 'SELECT'),
    'authenticated must be able to SELECT own farmer_profiles';
  assert not pg_catalog.has_table_privilege('authenticated', 'public.farmer_profiles', 'INSERT'),
    'authenticated must not INSERT directly into farmer_profiles';
  assert not pg_catalog.has_table_privilege('authenticated', 'public.farmer_profiles', 'UPDATE'),
    'authenticated must not UPDATE farmer_profiles directly';
  assert not pg_catalog.has_table_privilege('authenticated', 'public.farmer_profiles', 'DELETE'),
    'authenticated must not DELETE from farmer_profiles';

  assert pg_catalog.has_table_privilege('anon', 'public.public_farmer_profiles', 'SELECT'),
    'anon must be able to SELECT public_farmer_profiles view';
  assert pg_catalog.has_table_privilege('authenticated', 'public.public_farmer_profiles', 'SELECT'),
    'authenticated must be able to SELECT public_farmer_profiles view';
  assert pg_catalog.has_table_privilege('service_role', 'public.public_farmer_profiles', 'SELECT'),
    'service_role must be able to SELECT public_farmer_profiles view';
  assert not pg_catalog.has_table_privilege('anon', 'public.public_farmer_profiles', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),
    'anon must only have SELECT on public_farmer_profiles';
  assert not pg_catalog.has_table_privilege('authenticated', 'public.public_farmer_profiles', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),
    'authenticated must only have SELECT on public_farmer_profiles';
  assert not pg_catalog.has_table_privilege('service_role', 'public.public_farmer_profiles', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),
    'service_role must only have SELECT on public_farmer_profiles';

  -- PRODUCTS matrix
  assert pg_catalog.has_table_privilege('anon', 'public.products', 'SELECT'),
    'anon must be able to SELECT products';
  assert not pg_catalog.has_table_privilege('anon', 'public.products', 'INSERT,UPDATE,DELETE'),
    'anon must not write to products';
  foreach v_priv in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
    assert pg_catalog.has_table_privilege('authenticated', 'public.products', v_priv),
      format('authenticated must have %s on products (RLS-controlled)', v_priv);
  end loop;

  -- DELIVERY_ADDRESSES matrix
  assert not pg_catalog.has_table_privilege('anon', 'public.delivery_addresses', 'SELECT,INSERT,UPDATE,DELETE'),
    'anon must have no privileges on delivery_addresses';
  foreach v_priv in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
    assert pg_catalog.has_table_privilege('authenticated', 'public.delivery_addresses', v_priv),
      format('authenticated must have %s on delivery_addresses', v_priv);
  end loop;

  -- ORDERS & ORDER_ITEMS matrix
  assert not pg_catalog.has_table_privilege('anon', 'public.orders', 'SELECT,INSERT,UPDATE,DELETE'),
    'anon must have no privileges on orders';
  assert pg_catalog.has_table_privilege('authenticated', 'public.orders', 'SELECT'),
    'authenticated must be able to SELECT orders';
  assert not pg_catalog.has_table_privilege('authenticated', 'public.orders', 'INSERT,UPDATE,DELETE'),
    'authenticated must not directly INSERT/UPDATE/DELETE orders';

  assert not pg_catalog.has_table_privilege('anon', 'public.order_items', 'SELECT,INSERT,UPDATE,DELETE'),
    'anon must have no privileges on order_items';
  assert pg_catalog.has_table_privilege('authenticated', 'public.order_items', 'SELECT'),
    'authenticated must be able to SELECT order_items';
  assert not pg_catalog.has_table_privilege('authenticated', 'public.order_items', 'INSERT,UPDATE,DELETE'),
    'authenticated must not directly INSERT/UPDATE/DELETE order_items';

  -- BULK_INQUIRIES & CONTACT_INQUIRIES matrix
  assert pg_catalog.has_table_privilege('anon', 'public.bulk_inquiries', 'INSERT'),
    'anon must be able to INSERT bulk_inquiries';
  assert not pg_catalog.has_table_privilege('anon', 'public.bulk_inquiries', 'SELECT,UPDATE,DELETE'),
    'anon must not SELECT/UPDATE/DELETE bulk_inquiries';
  assert pg_catalog.has_table_privilege('authenticated', 'public.bulk_inquiries', 'INSERT'),
    'authenticated must be able to INSERT bulk_inquiries';
  assert pg_catalog.has_table_privilege('authenticated', 'public.bulk_inquiries', 'SELECT'),
    'authenticated must be able to SELECT own bulk_inquiries';
  assert not pg_catalog.has_table_privilege('authenticated', 'public.bulk_inquiries', 'UPDATE,DELETE'),
    'authenticated must not UPDATE/DELETE bulk_inquiries';

  assert pg_catalog.has_table_privilege('anon', 'public.contact_inquiries', 'INSERT'),
    'anon must be able to INSERT contact_inquiries';
  assert not pg_catalog.has_table_privilege('anon', 'public.contact_inquiries', 'SELECT,UPDATE,DELETE'),
    'anon must not SELECT/UPDATE/DELETE contact_inquiries';
  assert pg_catalog.has_table_privilege('authenticated', 'public.contact_inquiries', 'INSERT'),
    'authenticated must be able to INSERT contact_inquiries';
  assert pg_catalog.has_table_privilege('authenticated', 'public.contact_inquiries', 'SELECT'),
    'authenticated must be able to SELECT own contact_inquiries';
  assert not pg_catalog.has_table_privilege('authenticated', 'public.contact_inquiries', 'UPDATE,DELETE'),
    'authenticated must not UPDATE/DELETE contact_inquiries';

  -- FUNCTION EXECUTE matrix
  assert not pg_catalog.has_function_privilege('anon', 'public.register_as_farmer(text,text,text,text,text,text,text)', 'EXECUTE'),
    'anon must not execute register_as_farmer';
  assert pg_catalog.has_function_privilege('authenticated', 'public.register_as_farmer(text,text,text,text,text,text,text)', 'EXECUTE'),
    'authenticated must execute register_as_farmer';
  assert not pg_catalog.has_function_privilege('anon', 'public.update_farmer_profile(text,text,text,text,text,text,text)', 'EXECUTE'),
    'anon must not execute update_farmer_profile';
  assert pg_catalog.has_function_privilege('authenticated', 'public.update_farmer_profile(text,text,text,text,text,text,text)', 'EXECUTE'),
    'authenticated must execute update_farmer_profile';
  assert not pg_catalog.has_function_privilege('anon', 'public.approve_farmer_verification(uuid,text,uuid)', 'EXECUTE'),
    'anon must not execute approve_farmer_verification';
  assert not pg_catalog.has_function_privilege('authenticated', 'public.approve_farmer_verification(uuid,text,uuid)', 'EXECUTE'),
    'authenticated must not execute approve_farmer_verification';
  assert pg_catalog.has_function_privilege('service_role', 'public.approve_farmer_verification(uuid,text,uuid)', 'EXECUTE'),
    'service_role must execute approve_farmer_verification';

  assert not pg_catalog.has_function_privilege('anon', 'public.create_checkout_order(jsonb,text,text,text,uuid,text,text,text)', 'EXECUTE'),
    'anon must not execute create_checkout_order';
  assert pg_catalog.has_function_privilege('authenticated', 'public.create_checkout_order(jsonb,text,text,text,uuid,text,text,text)', 'EXECUTE'),
    'authenticated must execute create_checkout_order';
  assert not pg_catalog.has_function_privilege('anon', 'public.farmer_update_order_item_status(uuid,text)', 'EXECUTE'),
    'anon must not execute farmer_update_order_item_status';
  assert pg_catalog.has_function_privilege('authenticated', 'public.farmer_update_order_item_status(uuid,text)', 'EXECUTE'),
    'authenticated must execute farmer_update_order_item_status';
  assert not pg_catalog.has_function_privilege('anon', 'public.buyer_cancel_order(uuid)', 'EXECUTE'),
    'anon must not execute buyer_cancel_order';
  assert pg_catalog.has_function_privilege('authenticated', 'public.buyer_cancel_order(uuid)', 'EXECUTE'),
    'authenticated must execute buyer_cancel_order';

  assert pg_catalog.has_function_privilege('anon', 'public.is_farmer_verified(uuid)', 'EXECUTE')
     and pg_catalog.has_function_privilege('anon', 'public.list_verified_farmer_profiles()', 'EXECUTE')
     and pg_catalog.has_function_privilege('authenticated', 'public.list_verified_farmer_profiles()', 'EXECUTE')
     and pg_catalog.has_function_privilege('service_role', 'public.list_verified_farmer_profiles()', 'EXECUTE'),
    'anon, authenticated, and service_role need public marketplace helper execute privileges';
  assert not pg_catalog.has_function_privilege('anon', 'public.current_farmer_profile_id()', 'EXECUTE')
     and not pg_catalog.has_function_privilege('anon', 'public.is_order_buyer(uuid)', 'EXECUTE')
     and not pg_catalog.has_function_privilege('anon', 'public.is_farmer_in_order(uuid)', 'EXECUTE'),
    'anon must not execute authenticated-only RLS helpers';
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. SEED ISOLATED PER-RUN TEST IDENTITIES (never touches existing rows)
-- ----------------------------------------------------------------------------
do $$
declare
  v_run_tag text := pg_catalog.substr(pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 12);
  v_customer_id uuid := pg_catalog.gen_random_uuid();
  v_farmer1_id uuid := pg_catalog.gen_random_uuid();
  v_farmer2_id uuid := pg_catalog.gen_random_uuid();
  v_retailer_id uuid := pg_catalog.gen_random_uuid();
  v_restaurant_id uuid := pg_catalog.gen_random_uuid();
  v_customer_email text := format('permtest-%s-customer@fasalya.invalid', v_run_tag);
  v_farmer1_email text := format('permtest-%s-farmer1@fasalya.invalid', v_run_tag);
  v_farmer2_email text := format('permtest-%s-farmer2@fasalya.invalid', v_run_tag);
  v_retailer_email text := format('permtest-%s-retailer@fasalya.invalid', v_run_tag);
  v_restaurant_email text := format('permtest-%s-restaurant@fasalya.invalid', v_run_tag);
begin
  -- Fail safely if any generated identity or email unexpectedly exists
  if exists (
    select 1 from auth.users
    where id in (v_customer_id, v_farmer1_id, v_farmer2_id, v_retailer_id, v_restaurant_id)
       or email in (v_customer_email, v_farmer1_email, v_farmer2_email, v_retailer_email, v_restaurant_email)
  ) then
    raise exception 'Collision with existing auth.users records; aborting safely without modification.';
  end if;

  if exists (
    select 1 from public.products where slug = 'country-tomatoes-' || v_run_tag
  ) then
    raise exception 'Collision with existing test product slug; aborting safely.';
  end if;

  perform pg_catalog.set_config('test.run_tag', v_run_tag, true);
  perform pg_catalog.set_config('test.customer_id', v_customer_id::text, true);
  perform pg_catalog.set_config('test.farmer1_id', v_farmer1_id::text, true);
  perform pg_catalog.set_config('test.farmer2_id', v_farmer2_id::text, true);
  perform pg_catalog.set_config('test.retailer_id', v_retailer_id::text, true);
  perform pg_catalog.set_config('test.restaurant_id', v_restaurant_id::text, true);
  perform pg_catalog.set_config('test.tomato_slug', 'country-tomatoes-' || v_run_tag, true);
  perform pg_catalog.set_config('test.farm1_name', 'Cauvery Heritage ' || v_run_tag, true);

  insert into auth.users (id, email, raw_user_meta_data, aud, role)
  values
    (
      v_customer_id,
      v_customer_email,
      jsonb_build_object('role', 'customer', 'full_name', 'Asha Customer'),
      'authenticated',
      'authenticated'
    ),
    (
      v_farmer1_id,
      v_farmer1_email,
      -- Attempt passing 'farmer' in metadata; handle_new_auth_user must ignore and default to 'customer'
      jsonb_build_object('role', 'farmer', 'full_name', 'Ramesh Gowda'),
      'authenticated',
      'authenticated'
    ),
    (
      v_farmer2_id,
      v_farmer2_email,
      jsonb_build_object('role', 'customer', 'full_name', 'Kavitha Reddy'),
      'authenticated',
      'authenticated'
    ),
    (
      v_retailer_id,
      v_retailer_email,
      jsonb_build_object('role', 'retailer', 'full_name', 'Nandi Fresh Mart', 'business_name', 'Nandi Fresh Mart'),
      'authenticated',
      'authenticated'
    ),
    (
      v_restaurant_id,
      v_restaurant_email,
      jsonb_build_object('role', 'restaurant', 'full_name', 'Malgudi Spice Kitchen', 'business_name', 'Malgudi Spice Kitchen'),
      'authenticated',
      'authenticated'
    );

  -- Verify handle_new_auth_user() did NOT allow farmer self-assignment from signup metadata
  assert (select role from public.profiles where id = v_customer_id) = 'customer';
  assert (select role from public.profiles where id = v_farmer1_id) = 'customer',
    'Signup metadata role=farmer must be downgraded to customer until register_as_farmer()';
  assert (select role from public.profiles where id = v_retailer_id) = 'retailer';
  assert (select default_segment from public.profiles where id = v_retailer_id) = 'household',
    'Unverified retailer signup must remain in household segment until verified';
  assert (select is_business_verified from public.profiles where id = v_retailer_id) = false;
  assert (select role from public.profiles where id = v_restaurant_id) = 'restaurant';
  assert (select default_segment from public.profiles where id = v_restaurant_id) = 'household',
    'Unverified restaurant signup must remain in household segment until verified';
  assert (select is_business_verified from public.profiles where id = v_restaurant_id) = false;
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. FARMER ONBOARDING, APPROVAL, AND PRODUCT STOCK SYNC TESTS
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
  v_farmer1_id uuid := pg_catalog.current_setting('test.farmer1_id')::uuid;
  v_farm1_name text := pg_catalog.current_setting('test.farm1_name');
  v_tomato_slug text := pg_catalog.current_setting('test.tomato_slug');
  v_fp public.farmer_profiles;
  v_prod_id uuid;
  v_rejected boolean;
begin
  -- Blocked: direct INSERT into farmer_profiles
  v_rejected := false;
  begin
    insert into public.farmer_profiles (user_id, farmer_name, farm_name, phone, district, state)
    values (v_farmer1_id, 'Ramesh', 'Green Valley', '9999999999', 'Mandya', 'Karnataka');
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'Direct farmer_profiles INSERT must fail with SQLSTATE 42501';

  -- Allowed: onboard via register_as_farmer()
  v_fp := public.register_as_farmer(
    'Ramesh Gowda',
    'Cauvery Organic ' || pg_catalog.current_setting('test.run_tag'),
    '+91-9876543210',
    'Mandya',
    'Karnataka',
    'Tomatoes, Spinach',
    'FPO-KA-101'
  );
  assert v_fp.verification_status = 'pending' and v_fp.is_verified = false,
    'Newly registered farmer must start pending and unverified';
  assert (select role from public.profiles where id = v_farmer1_id) = 'farmer',
    'register_as_farmer must upgrade profile role to farmer';

  -- Blocked: farmer cannot self-approve via approve_farmer_verification()
  v_rejected := false;
  begin
    perform public.approve_farmer_verification(v_fp.id, 'approved', null);
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'Authenticated farmer calling approve_farmer_verification must fail with SQLSTATE 42501';

  -- Blocked: farmer cannot directly UPDATE farmer_profiles
  v_rejected := false;
  begin
    update public.farmer_profiles set farm_name = 'Hacked Farm' where id = v_fp.id;
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'Direct farmer_profiles UPDATE must fail with SQLSTATE 42501';

  -- Allowed: farmer updates allowed fields via update_farmer_profile()
  v_fp := public.update_farmer_profile(
    'Ramesh Gowda',
    v_farm1_name,
    '+91-9876543210',
    'Mandya',
    'Karnataka',
    'Tomatoes, Carrots',
    'FPO-KA-101'
  );
  assert v_fp.farm_name = v_farm1_name and v_fp.is_verified = false;

  -- Blocked while pending: unverified farmer cannot insert directly into products (0006 policy)
  v_rejected := false;
  begin
    insert into public.products (
      farmer_id, name, slug, category, description,
      price_per_kg, mrp_per_kg, bulk_price_per_kg, min_bulk_kg,
      stock_kg, location, image_url
    ) values (
      v_fp.id, 'Country Tomatoes', v_tomato_slug, 'vegetables', 'Vine-ripened Mandya tomatoes',
      40.00, 48.00, 32.00, 10,
      5, 'Mandya, Karnataka', 'https://example.com/tomatoes.jpg'
    );
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'Pending farmer inserting into public.products must fail with SQLSTATE 42501';
end;
$$;

-- Unverified farmer must NOT appear in public_farmer_profiles or anon products
reset role;
set local role anon;
select pg_catalog.set_config('request.jwt.claims', '{}', true);

do $$
begin
  assert not exists (
    select 1 from public.public_farmer_profiles where farm_name = pg_catalog.current_setting('test.farm1_name')
  ), 'Pending farmer must not be visible in public_farmer_profiles';

  assert not exists (
    select 1 from public.products where slug = pg_catalog.current_setting('test.tomato_slug')
  ), 'Unverified farmer product must not be visible to anon';
end;
$$;

-- Service role approves Farmer 1
reset role;
set local role service_role;
do $$
declare
  v_fp_id uuid;
begin
  select id into v_fp_id from public.farmer_profiles
  where user_id = pg_catalog.current_setting('test.farmer1_id')::uuid;

  perform public.approve_farmer_verification(v_fp_id, 'approved', null);
end;
$$;

-- Now verified, Farmer 1 creates product and exercises stock/availability transitions
reset role;
set local role authenticated;
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.farmer1_id'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_fp_id uuid;
  v_tomato_slug text := pg_catalog.current_setting('test.tomato_slug');
  v_prod_id uuid;
begin
  select id into v_fp_id from public.farmer_profiles
  where user_id = pg_catalog.current_setting('test.farmer1_id')::uuid;

  insert into public.products (
    farmer_id, name, slug, category, description,
    price_per_kg, mrp_per_kg, bulk_price_per_kg, min_bulk_kg,
    stock_kg, location, image_url
  ) values (
    v_fp_id, 'Country Tomatoes', v_tomato_slug, 'vegetables', 'Vine-ripened Mandya tomatoes',
    40.00, 48.00, 32.00, 10,
    5, 'Mandya, Karnataka', 'https://example.com/tomatoes.jpg'
  )
  returning id into v_prod_id;

  assert (select availability from public.products where id = v_prod_id) = 'limited',
    'Stock 5 must set availability = limited';

  -- Farmer restocks 5 -> 50: must transition limited -> in-stock
  update public.products set stock_kg = 50 where id = v_prod_id;
  assert (select availability from public.products where id = v_prod_id) = 'in-stock',
    'Stock 50 must transition availability from limited to in-stock';

  -- Farmer depletes to 0 -> out-of-stock, then restocks 100 -> in-stock
  update public.products set stock_kg = 0 where id = v_prod_id;
  assert (select availability from public.products where id = v_prod_id) = 'out-of-stock',
    'Stock 0 must set availability = out-of-stock';

  update public.products set stock_kg = 100 where id = v_prod_id;
  assert (select availability from public.products where id = v_prod_id) = 'in-stock',
    'Restocked product (100 kg) must return to in-stock';
end;
$$;

-- Seed Farmer 2 (pending) so cross-farmer isolation can be verified
reset role;
set local role authenticated;
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.farmer2_id'), 'role', 'authenticated')::text,
  true
);
select public.register_as_farmer(
  'Kavitha Reddy', 'Anantapur Mango Orchard', '+91-9123456780', 'Anantapur', 'Andhra Pradesh', 'Mangoes', 'FPO-AP-202'
);

-- Farmer 2 cannot update or delete Farmer 1's product
do $$
declare
  v_tomato_slug text := pg_catalog.current_setting('test.tomato_slug');
  v_rows int;
begin
  update public.products set price_per_kg = 999.00 where slug = v_tomato_slug;
  get diagnostics v_rows = row_count;
  assert v_rows = 0, 'Farmer 2 must not be able to update Farmer 1 product';

  delete from public.products where slug = v_tomato_slug;
  get diagnostics v_rows = row_count;
  assert v_rows = 0, 'Farmer 2 must not be able to delete Farmer 1 product';
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. ANON ROLE TESTS
-- ----------------------------------------------------------------------------
reset role;
set local role anon;
select pg_catalog.set_config('request.jwt.claims', '{}', true);

do $$
declare
  v_customer_id uuid := pg_catalog.current_setting('test.customer_id')::uuid;
  v_tomato_slug text := pg_catalog.current_setting('test.tomato_slug');
  v_farm1_name text := pg_catalog.current_setting('test.farm1_name');
  v_rejected boolean;
begin
  -- Allowed: read approved product and public_farmer_profiles
  assert exists (
    select 1 from public.products where slug = v_tomato_slug
  ), 'Verified farmer active product must be visible to anon';

  assert exists (
    select 1 from public.public_farmer_profiles where farm_name = v_farm1_name
  ), 'Approved farmer must be visible in public_farmer_profiles';

  -- Allowed: submit anonymous bulk & contact inquiries (user_id IS NULL)
  insert into public.bulk_inquiries (
    user_id, buyer_segment, business_name, contact_name, contact_phone, city, daily_volume
  ) values (
    null, 'horeca', 'Udupi Palace', 'Suresh', '+91-9000011111', 'Bengaluru', '50 kg/day'
  );

  insert into public.contact_inquiries (
    user_id, full_name, email, inquiry_type, message
  ) values (
    null, 'Visitor', 'visitor@example.com', 'general', 'Interested in farm delivery'
  );

  -- Blocked: spoof another user_id in inquiry insert
  v_rejected := false;
  begin
    insert into public.bulk_inquiries (
      user_id, buyer_segment, business_name, contact_phone, daily_volume
    ) values (
      v_customer_id, 'horeca', 'Spoofed Biz', '+91-9000011112', '10 kg'
    );
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'Anon inserting bulk_inquiries with spoofed user_id must fail with SQLSTATE 42501';

  -- Blocked: anon cannot write products or SELECT private tables
  v_rejected := false;
  begin
    update public.products set price_per_kg = 1.00 where slug = v_tomato_slug;
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'Anon updating products must fail with SQLSTATE 42501';

  v_rejected := false;
  begin
    perform 1 from public.farmer_profiles;
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'Anon selecting farmer_profiles must fail with SQLSTATE 42501';

  v_rejected := false;
  begin
    perform 1 from public.bulk_inquiries;
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'Anon selecting bulk_inquiries must fail with SQLSTATE 42501';

  v_rejected := false;
  begin
    perform 1 from public.contact_inquiries;
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'Anon selecting contact_inquiries must fail with SQLSTATE 42501';

  v_rejected := false;
  begin
    perform 1 from public.orders;
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'Anon selecting orders must fail with SQLSTATE 42501';
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. AUTHENTICATED CUSTOMER ROLE TESTS (Profile Guard, Checkout, Cancel)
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
  v_tomato_slug text := pg_catalog.current_setting('test.tomato_slug');
  v_prod_id uuid;
  v_addr_id uuid;
  v_order_id uuid;
  v_order public.orders;
  v_item public.order_items;
  v_rejected boolean;
begin
  -- Blocked: update profiles.role (column privilege)
  v_rejected := false;
  begin
    execute format('update public.profiles set role = %L where id = %L', 'farmer', v_customer_id);
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'Updating profiles.role must fail with SQLSTATE 42501';

  -- Blocked: customer claiming retailer segment in profiles.default_segment (trigger guard)
  v_rejected := false;
  begin
    update public.profiles set default_segment = 'retailer'
    where id = v_customer_id;
  exception
    when raise_exception then
      v_rejected := (sqlstate = 'P0001' and sqlerrm like 'Segment "retailer" is not permitted for account role "customer"%');
  end;
  assert v_rejected, 'Customer claiming retailer default_segment must be rejected by trigger (SQLSTATE P0001)';

  -- Allowed: update permitted profile columns
  update public.profiles
  set full_name = 'Asha K', preferred_language = 'kn', city = 'Bengaluru'
  where id = v_customer_id;

  -- Allowed: manage own delivery address
  insert into public.delivery_addresses (
    user_id, label, recipient_name, phone, address_line, area, city, state, pincode, is_default
  ) values (
    v_customer_id, 'Home', 'Asha K', '+91-9888877777',
    '12, 4th Cross', 'Indiranagar', 'Bengaluru', 'Karnataka', '560038', true
  )
  returning id into v_addr_id;

  -- Blocked: direct INSERT into orders
  v_rejected := false;
  begin
    insert into public.orders (order_number, buyer_id, buyer_name, delivery_address_snapshot, total_amount)
    values ('FAKE-' || pg_catalog.current_setting('test.run_tag'), v_customer_id, 'Asha K', 'Bengaluru', 1.00);
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'Direct orders INSERT must fail with SQLSTATE 42501';

  select id into v_prod_id from public.products where slug = v_tomato_slug;

  -- Blocked: customer claiming wholesale horeca segment on checkout
  v_rejected := false;
  begin
    perform public.create_checkout_order(
      jsonb_build_array(jsonb_build_object('product_id', v_prod_id, 'quantity_kg', 12)),
      'Asha K', '+91-9888877777', 'horeca', v_addr_id, null, null, null
    );
  exception
    when raise_exception then
      v_rejected := (sqlstate = 'P0001' and sqlerrm like 'Customer accounts cannot claim%');
  end;
  assert v_rejected, 'Customer claiming horeca checkout segment must fail with SQLSTATE P0001';

  -- Allowed: household checkout ALWAYS uses retail price (even when >= min_bulk_kg = 10)
  -- Orders 80 kg * 40.00 = 3200.00, deducts stock 100 -> 20 (limited)
  v_order_id := public.create_checkout_order(
    jsonb_build_array(jsonb_build_object('product_id', v_prod_id, 'quantity_kg', 80)),
    'Asha K', '+91-9888877777', 'household', v_addr_id, null, null, 'Leave at gate'
  );

  select * into v_order from public.orders where id = v_order_id;
  select * into v_item from public.order_items where order_id = v_order_id;

  assert v_order.buyer_segment = 'household';
  assert v_order.total_amount = 3200.00, format('Expected household retail total 3200.00, got %s', v_order.total_amount);
  assert v_item.pricing_tier = 'retail' and v_item.unit_price_per_kg = 40.00,
    'Household customer >= min_bulk_kg must still use retail price_per_kg';
  assert (select stock_kg from public.products where id = v_prod_id) = 20;
  assert (select availability from public.products where id = v_prod_id) = 'limited';

  -- Customer cancels order -> stock restored 20 -> 100, availability restored to in-stock
  v_order := public.buyer_cancel_order(v_order_id);
  assert v_order.status = 'cancelled';
  assert (select stock_kg from public.products where id = v_prod_id) = 100;
  assert (select availability from public.products where id = v_prod_id) = 'in-stock';
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. AUTHENTICATED RETAILER ROLE TESTS (Wholesale Pricing & Cross-Tenant Isolation)
-- ----------------------------------------------------------------------------
reset role;
set local role service_role;
select public.verify_business_account(
  pg_catalog.current_setting('test.retailer_id')::uuid,
  'approved',
  null,
  null
);
select public.verify_business_account(
  pg_catalog.current_setting('test.restaurant_id')::uuid,
  'approved',
  null,
  null
);

reset role;
set local role authenticated;
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.retailer_id'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_retailer_id uuid := pg_catalog.current_setting('test.retailer_id')::uuid;
  v_tomato_slug text := pg_catalog.current_setting('test.tomato_slug');
  v_prod_id uuid;
  v_order_id uuid;
  v_order public.orders;
  v_item public.order_items;
  v_rejected boolean;
begin
  -- Retailer cannot read Customer's delivery addresses or orders
  assert not exists (select 1 from public.delivery_addresses),
    'Retailer must not see customer delivery_addresses';
  assert not exists (select 1 from public.orders),
    'Retailer must not see customer orders';

  -- Retailer cannot spoof horeca segment
  select id into v_prod_id from public.products where slug = v_tomato_slug;
  v_rejected := false;
  begin
    perform public.create_checkout_order(
      jsonb_build_array(jsonb_build_object('product_id', v_prod_id, 'quantity_kg', 10)),
      'Nandi Fresh Mart', '+91-9777766666', 'horeca', null, 'Shop 5, KR Market, Bengaluru', null, null
    );
  exception
    when raise_exception then
      v_rejected := (sqlstate = 'P0001' and sqlerrm like 'Retailer accounts cannot claim%');
  end;
  assert v_rejected, 'Retailer claiming horeca segment must fail with SQLSTATE P0001';

  -- Allowed: retailer ordering below min_bulk_kg (5 < 10) uses retail price_per_kg (40.00 * 5 = 200.00)
  v_order_id := public.create_checkout_order(
    jsonb_build_array(jsonb_build_object('product_id', v_prod_id, 'quantity_kg', 5)),
    'Nandi Fresh Mart', '+91-9777766666', 'retailer', null, 'Shop 5, KR Market, Bengaluru', null, 'Small sample'
  );

  select * into v_order from public.orders where id = v_order_id;
  select * into v_item from public.order_items where order_id = v_order_id;

  assert v_order.buyer_segment = 'retailer';
  assert v_order.total_amount = 200.00, format('Expected retail total 200.00 below min_bulk_kg, got %s', v_order.total_amount);
  assert v_item.pricing_tier = 'retail' and v_item.unit_price_per_kg = 40.00,
    'Retailer ordering below min_bulk_kg must use retail price_per_kg';

  -- Allowed: retailer bulk order (>= 10 kg) gets bulk_price_per_kg (32.00 * 15 = 480.00)
  v_order_id := public.create_checkout_order(
    jsonb_build_array(jsonb_build_object('product_id', v_prod_id, 'quantity_kg', 15)),
    'Nandi Fresh Mart', '+91-9777766666', 'retailer', null, 'Shop 5, KR Market, Bengaluru', null, 'Morning crate'
  );

  select * into v_order from public.orders where id = v_order_id;
  select * into v_item from public.order_items where order_id = v_order_id;

  assert v_order.buyer_segment = 'retailer';
  assert v_order.total_amount = 480.00, format('Expected wholesale total 480.00, got %s', v_order.total_amount);
  assert v_item.pricing_tier = 'wholesale' and v_item.unit_price_per_kg = 32.00;
  perform pg_catalog.set_config('test.retailer_bulk_order_id', v_order_id::text, true);

  -- Allowed: retailer submits and reads own bulk_inquiry; cannot see anonymous inquiries
  insert into public.bulk_inquiries (
    user_id, buyer_segment, business_name, contact_name, contact_phone, city, daily_volume
  ) values (
    v_retailer_id, 'retailer', 'Nandi Fresh Mart', 'Mohan', '+91-9777766666', 'Bengaluru', '120 kg/day'
  );
  assert exists (
    select 1 from public.bulk_inquiries where user_id = v_retailer_id
  ), 'Retailer must be able to read own bulk_inquiries';
  assert not exists (
    select 1 from public.bulk_inquiries where user_id is null
  ), 'Retailer must not see anonymous bulk_inquiries';

  -- Blocked: authenticated TRUNCATE on any table
  v_rejected := false;
  begin
    execute 'truncate table public.products';
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'Authenticated TRUNCATE must fail with SQLSTATE 42501';
end;
$$;

-- Restaurant (HoReCa) checkout pricing & segment checks
reset role;
set local role authenticated;
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.restaurant_id'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_tomato_slug text := pg_catalog.current_setting('test.tomato_slug');
  v_prod_id uuid;
  v_order_id uuid;
  v_order public.orders;
  v_item public.order_items;
  v_rejected boolean;
begin
  select id into v_prod_id from public.products where slug = v_tomato_slug;

  -- Blocked: restaurant cannot spoof retailer segment
  v_rejected := false;
  begin
    perform public.create_checkout_order(
      jsonb_build_array(jsonb_build_object('product_id', v_prod_id, 'quantity_kg', 10)),
      'Malgudi Spice Kitchen', '+91-9666655555', 'retailer', null, 'Church Street, Bengaluru', null, null
    );
  exception
    when raise_exception then
      v_rejected := (sqlstate = 'P0001' and sqlerrm like 'Restaurant accounts cannot claim%');
  end;
  assert v_rejected, 'Restaurant claiming retailer segment must fail with SQLSTATE P0001';

  -- Allowed: HoReCa ordering below min_bulk_kg (4 < 10) uses retail price_per_kg (40.00 * 4 = 160.00)
  v_order_id := public.create_checkout_order(
    jsonb_build_array(jsonb_build_object('product_id', v_prod_id, 'quantity_kg', 4)),
    'Malgudi Spice Kitchen', '+91-9666655555', 'horeca', null, 'Church Street, Bengaluru', null, 'Urgent prep'
  );

  select * into v_order from public.orders where id = v_order_id;
  select * into v_item from public.order_items where order_id = v_order_id;

  assert v_order.buyer_segment = 'horeca';
  assert v_order.total_amount = 160.00, format('Expected HoReCa retail total 160.00 below min_bulk_kg, got %s', v_order.total_amount);
  assert v_item.pricing_tier = 'retail' and v_item.unit_price_per_kg = 40.00,
    'Restaurant ordering below min_bulk_kg must use retail price_per_kg';

  -- Allowed: HoReCa ordering at min_bulk_kg (10 >= 10) uses bulk_price_per_kg (32.00 * 10 = 320.00)
  v_order_id := public.create_checkout_order(
    jsonb_build_array(jsonb_build_object('product_id', v_prod_id, 'quantity_kg', 10)),
    'Malgudi Spice Kitchen', '+91-9666655555', 'horeca', null, 'Church Street, Bengaluru', null, 'Dinner service'
  );

  select * into v_order from public.orders where id = v_order_id;
  select * into v_item from public.order_items where order_id = v_order_id;

  assert v_order.buyer_segment = 'horeca';
  assert v_order.total_amount = 320.00, format('Expected HoReCa wholesale total 320.00, got %s', v_order.total_amount);
  assert v_item.pricing_tier = 'wholesale' and v_item.unit_price_per_kg = 32.00;
end;
$$;

-- Farmer 1 fulfills Retailer's bulk order item; Farmer 2 cannot see/modify it
-- and Farmer 2 personal orders always use household retail pricing
reset role;
set local role authenticated;
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.farmer1_id'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_retailer_bulk_order_id uuid := pg_catalog.current_setting('test.retailer_bulk_order_id')::uuid;
  v_item public.order_items;
  v_order_status text;
begin
  select oi.* into v_item
  from public.order_items oi
  where oi.order_id = v_retailer_bulk_order_id
  limit 1;

  v_item := public.farmer_update_order_item_status(v_item.id, 'packed');
  assert v_item.item_status = 'packed';

  select status into v_order_status from public.orders where id = v_item.order_id;
  assert v_order_status = 'packed', 'Single-item order status should advance to packed';

  perform pg_catalog.set_config('test.retailer_order_item_id', v_item.id::text, true);
end;
$$;

-- Switch to Farmer 2: must not see or update Farmer 1's order item;
-- personal order by Farmer 2 uses household retail pricing even when >= min_bulk_kg
reset role;
set local role authenticated;
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.farmer2_id'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_other_item_id uuid := pg_catalog.current_setting('test.retailer_order_item_id')::uuid;
  v_tomato_slug text := pg_catalog.current_setting('test.tomato_slug');
  v_prod_id uuid;
  v_order_id uuid;
  v_order public.orders;
  v_item public.order_items;
  v_rejected boolean;
begin
  assert not exists (select 1 from public.order_items),
    'Farmer 2 must not see Farmer 1 order items';

  v_rejected := false;
  begin
    perform public.farmer_update_order_item_status(v_other_item_id, 'delivered');
  exception
    when raise_exception then
      v_rejected := (sqlstate = 'P0001' and sqlerrm like 'Order item not found or does not belong to your farm.%');
  end;
  assert v_rejected, 'Farmer 2 updating Farmer 1 order item must fail with SQLSTATE P0001';

  select id into v_prod_id from public.products where slug = v_tomato_slug;

  -- Blocked: farmer cannot place orders under horeca or retailer segment
  v_rejected := false;
  begin
    perform public.create_checkout_order(
      jsonb_build_array(jsonb_build_object('product_id', v_prod_id, 'quantity_kg', 12)),
      'Kavitha Reddy', '+91-9123456780', 'retailer', null, 'Anantapur, Andhra Pradesh', null, null
    );
  exception
    when raise_exception then
      v_rejected := (sqlstate = 'P0001' and sqlerrm like 'Farmer accounts can only place personal orders%');
  end;
  assert v_rejected, 'Farmer claiming retailer checkout segment must fail with SQLSTATE P0001';

  -- Allowed: farmer personal order (>= min_bulk_kg = 10) uses household retail price (40.00 * 12 = 480.00)
  v_order_id := public.create_checkout_order(
    jsonb_build_array(jsonb_build_object('product_id', v_prod_id, 'quantity_kg', 12)),
    'Kavitha Reddy', '+91-9123456780', 'household', null, 'Anantapur, Andhra Pradesh', null, 'Home kitchen'
  );

  select * into v_order from public.orders where id = v_order_id;
  select * into v_item from public.order_items where order_id = v_order_id;

  assert v_order.buyer_segment = 'household';
  assert v_order.total_amount = 480.00, format('Expected farmer personal retail total 480.00, got %s', v_order.total_amount);
  assert v_item.pricing_tier = 'retail' and v_item.unit_price_per_kg = 40.00,
    'Farmer personal order >= min_bulk_kg must use household retail price_per_kg';
end;
$$;

-- ----------------------------------------------------------------------------
-- 7. STORAGE BUCKET (`product-images`) & POLICY METADATA CHECKS
-- NOTE: Direct SQL DML on `storage.objects` is intentionally omitted because it
-- does not exercise Supabase Storage API endpoints or public URL routing.
-- Likewise, these SQL catalog checks verify bucket settings and RLS policy
-- definitions only — they do NOT prove that public image downloads succeed at
-- runtime. Execute `supabase/tests/STORAGE_API_SMOKE_TEST.md` against the
-- Storage API to verify uploads, listing restrictions, and public URL reads.
-- ----------------------------------------------------------------------------

-- 7a. Bucket configuration & RLS policy metadata verification
reset role;
do $$
declare
  v_bucket storage.buckets%rowtype;
  v_select_qual text;
begin
  select * into v_bucket
  from storage.buckets
  where id = 'product-images';

  assert found, 'Bucket product-images must exist';
  assert v_bucket.name = 'product-images';
  assert v_bucket.public = true, 'Bucket product-images must remain public for known product image URLs';
  assert v_bucket.file_size_limit = 5242880, 'Bucket file_size_limit must be 5 MB (5242880 bytes)';
  assert v_bucket.allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'],
    'Bucket allowed_mime_types must match JPEG/PNG/WebP allowlist';

  -- Broad anonymous/public bucket listing policy must NOT exist
  assert not exists (
    select 1
    from pg_catalog.pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname = 'product_images_public_select'
  ), 'Broad product_images_public_select policy must be removed from storage.objects';

  assert not exists (
    select 1
    from pg_catalog.pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and cmd in ('SELECT', 'ALL')
      and (
        'anon'::name = any(roles)
        or 'public'::name = any(roles)
      )
      and (
        coalesce(qual, '') ilike '%product-images%'
        or coalesce(qual, '') not ilike '%bucket_id%'
      )
  ), 'No storage.objects SELECT or ALL policy for anon/public may expose product-images bucket listings';

  -- Authenticated farmer SELECT-own policy must exist and scope to farmer folder
  select qual into v_select_qual
  from pg_catalog.pg_policies
  where schemaname = 'storage'
    and tablename = 'objects'
    and policyname = 'product_images_farmer_select_own'
    and cmd = 'SELECT'
    and 'authenticated'::name = any(roles)
    and not ('anon'::name = any(roles))
    and not ('public'::name = any(roles));

  assert found, 'Policy product_images_farmer_select_own must exist for authenticated role only (excluding anon and public)';
  assert v_select_qual like '%product-images%'
     and v_select_qual like '%current_farmer_profile_id%'
     and v_select_qual like '%auth.uid()%',
    'product_images_farmer_select_own must restrict reads to farmer profile and auth.uid() folder';

  -- Farmer write policies must remain present for authenticated role
  assert exists (
    select 1 from pg_catalog.pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'product_images_farmer_insert' and cmd = 'INSERT'
      and 'authenticated'::name = any(roles)
  ), 'Policy product_images_farmer_insert must exist';

  assert exists (
    select 1 from pg_catalog.pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'product_images_farmer_update' and cmd = 'UPDATE'
      and 'authenticated'::name = any(roles)
  ), 'Policy product_images_farmer_update must exist';

  assert exists (
    select 1 from pg_catalog.pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'product_images_farmer_delete' and cmd = 'DELETE'
      and 'authenticated'::name = any(roles)
  ), 'Policy product_images_farmer_delete must exist';
end;
$$;

rollback;

-- ============================================================================
-- 8. TWO-SESSION CONCURRENCY TEST PROCEDURE (SIMULTANEOUS CHECKOUT)
-- ============================================================================
-- IMPORTANT:
-- Single-transaction suites (`BEGIN; ... ROLLBACK;`) execute all statements
-- serially inside one backend session and hold no competing transaction locks.
-- Therefore, a single-transaction test CANNOT prove protection against
-- concurrent overselling, lost stock updates, or lock-order deadlocks.
--
-- To verify simultaneous checkout locking (`SELECT ... FOR UPDATE` on
-- `public.products`) and atomic rollback under contention, run the following
-- two-session test against a staging/local Supabase database using two
-- concurrent `psql` terminals.
--
-- ----------------------------------------------------------------------------
-- Step 0 (Setup Session): Create two test buyers + one verified product with
--         stock_kg = 10 (`<TEST_PRODUCT_ID>`). Record the UUIDs printed.
-- ----------------------------------------------------------------------------
--   /* Run in Setup psql */
--   BEGIN;
--   -- Insert disposable auth.users rows for Buyer A, Buyer B, and Farmer,
--   -- onboard Farmer + approve verification, and insert a product with
--   -- stock_kg = 10. COMMIT this staging fixture in a disposable local DB,
--   -- then record <BUYER_A_UUID>, <BUYER_B_UUID>, and <PRODUCT_UUID>.
--
-- ----------------------------------------------------------------------------
-- Step 1 (Session A - psql #1): Start checkout for 8 kg and PAUSE before COMMIT
-- ----------------------------------------------------------------------------
--   BEGIN;
--   SET LOCAL ROLE authenticated;
--   SELECT pg_catalog.set_config(
--     'request.jwt.claims',
--     '{"sub":"<BUYER_A_UUID>","role":"authenticated"}',
--     true
--   );
--
--   -- Locks `<PRODUCT_UUID>` FOR UPDATE and decrements stock_kg 10 -> 2 (uncommitted)
--   SELECT public.create_checkout_order(
--     jsonb_build_array(jsonb_build_object('product_id', '<PRODUCT_UUID>', 'quantity_kg', 8)),
--     'Concurrent Buyer A', '+91-9000000001', 'household', null, 'Bengaluru', null, null
--   );
--   -- DO NOT COMMIT YET! Keep Session A open while starting Session B.
--
-- ----------------------------------------------------------------------------
-- Step 2 (Session B - psql #2): Attempt simultaneous checkout for 6 kg
-- ----------------------------------------------------------------------------
--   BEGIN;
--   SET LOCAL ROLE authenticated;
--   SELECT pg_catalog.set_config(
--     'request.jwt.claims',
--     '{"sub":"<BUYER_B_UUID>","role":"authenticated"}',
--     true
--   );
--
--   -- Expected while Session A is open: BLOCKS on `FOR UPDATE` row lock on `<PRODUCT_UUID>`.
--   SELECT public.create_checkout_order(
--     jsonb_build_array(jsonb_build_object('product_id', '<PRODUCT_UUID>', 'quantity_kg', 6)),
--     'Concurrent Buyer B', '+91-9000000002', 'household', null, 'Bengaluru', null, null
--   );
--
-- ----------------------------------------------------------------------------
-- Step 3 (Session A - psql #1): Commit Session A
-- ----------------------------------------------------------------------------
--   COMMIT;
--
-- ----------------------------------------------------------------------------
-- Step 4 (Expected Outcome in Session B - psql #2 & Verification):
-- ----------------------------------------------------------------------------
--   1. Immediately upon Session A COMMIT, Session B unblocks, observes the
--      committed `stock_kg = 2` (NOT stale 10), and FAILS with SQLSTATE P0001:
--      `Insufficient stock for "...": requested 6 kg, available 2 kg.`
--   2. Run `ROLLBACK;` in Session B.
--   3. Verify invariants in psql:
--      - `stock_kg` for `<PRODUCT_UUID>` is exactly `2` (never negative `-4`),
--        and `availability = 'limited'`.
--      - Exactly ONE order exists (`Concurrent Buyer A`), and ZERO orphan orders
--        or `order_items` were created for `Concurrent Buyer B`.
--   4. Optional deadlock check: Repeat Step 1/2 with Buyer A ordering `[Prod1, Prod2]`
--      and Buyer B ordering `[Prod2, Prod1]`; `create_checkout_order()` sorts by
--      `product_id`, so neither session raises `deadlock_detected` (`40P01`).
--   5. Cleanup: Delete the staging fixture rows after verification (local DB only).
-- ============================================================================
