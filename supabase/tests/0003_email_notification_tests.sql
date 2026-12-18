-- ============================================================================
-- FASALYA ("From Farmers to Every Home.")
-- Phase 7.5 Non-Destructive Email Consent, Retry, Lease & Fencing RPC Tests
-- Target Migration: supabase/migrations/0003_fasalya_email_notifications.sql
--
-- Usage (requires superuser / postgres session after applying 0001, 0002 & 0003):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/0003_email_notification_tests.sql
--
-- Safety:
-- - Executes inside a single BEGIN ... ROLLBACK transaction; zero test rows persist.
-- - Performs collision guards against auth.users and public.products.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. STATIC ACL, CONSENT GRANT & RPC PRIVILEGE ASSERTIONS
-- ----------------------------------------------------------------------------
do $$
declare
  v_forbidden_notif_cols text[] := array[
    'email_attempts',
    'email_next_retry_at',
    'email_processing_started_at',
    'email_lease_expires_at',
    'email_lease_renewals',
    'email_claim_token',
    'email_failure_type',
    'email_sent_at',
    'email_provider_id',
    'email_last_error',
    'claim_token',
    'last_error',
    'processing_started_at',
    'lease_expires_at',
    'next_retry_at',
    'provider_id'
  ];
  v_col text;
  v_priv text;
  v_table_privs text[] := array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'];
  v_internal_fns text[] := array[
    'trg_fn_enqueue_notification_email_job()',
    'is_email_notification_event(text)',
    'resolve_notification_email_status(uuid,text)',
    'claim_pending_email_notifications(integer,uuid)',
    'renew_claimed_email_lease(uuid,uuid)',
    'verify_claimed_email_dispatch(uuid,uuid)',
    'finalize_notification_email_delivery(uuid,uuid,text,text,text,integer)'
  ];
  v_sig text;
begin
  assert pg_catalog.has_column_privilege('authenticated', 'public.profiles', 'email_notifications_enabled', 'UPDATE'),
    'authenticated must be able to update own email_notifications_enabled consent';
  assert not pg_catalog.has_column_privilege('authenticated', 'public.profiles', 'email_consent_updated_at', 'UPDATE'),
    'authenticated must not directly update email_consent_updated_at';
  assert not pg_catalog.has_column_privilege('authenticated', 'public.profiles', 'role', 'UPDATE'),
    'authenticated must not directly update profiles.role';

  -- public.notifications must NOT expose any internal worker processing columns
  foreach v_col in array v_forbidden_notif_cols loop
    assert not exists (
      select 1
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'notifications'
        and column_name = v_col
    ), format('public.notifications must not expose internal worker column %s', v_col);
  end loop;

  assert not pg_catalog.has_column_privilege('authenticated', 'public.notifications', 'email_status', 'UPDATE'),
    'authenticated must not have UPDATE on notifications.email_status';

  -- public.notification_email_jobs must be completely inaccessible to anon and authenticated
  foreach v_priv in array v_table_privs loop
    assert not pg_catalog.has_table_privilege('anon', 'public.notification_email_jobs', v_priv),
      format('anon must not have %s on public.notification_email_jobs', v_priv);
    assert not pg_catalog.has_table_privilege('authenticated', 'public.notification_email_jobs', v_priv),
      format('authenticated must not have %s on public.notification_email_jobs', v_priv);
  end loop;

  assert pg_catalog.has_table_privilege('service_role', 'public.notification_email_jobs', 'SELECT')
     and pg_catalog.has_table_privilege('service_role', 'public.notification_email_jobs', 'INSERT')
     and pg_catalog.has_table_privilege('service_role', 'public.notification_email_jobs', 'UPDATE')
     and pg_catalog.has_table_privilege('service_role', 'public.notification_email_jobs', 'DELETE'),
    'service_role must hold table privileges on public.notification_email_jobs';

  foreach v_sig in array v_internal_fns loop
    assert not pg_catalog.has_function_privilege('anon', 'public.' || v_sig, 'EXECUTE'),
      format('anon must not execute %s', v_sig);
    assert not pg_catalog.has_function_privilege('authenticated', 'public.' || v_sig, 'EXECUTE'),
      format('authenticated must not execute %s', v_sig);
  end loop;

  assert pg_catalog.has_function_privilege('service_role', 'public.claim_pending_email_notifications(integer,uuid)', 'EXECUTE')
     and pg_catalog.has_function_privilege('service_role', 'public.renew_claimed_email_lease(uuid,uuid)', 'EXECUTE')
     and pg_catalog.has_function_privilege('service_role', 'public.verify_claimed_email_dispatch(uuid,uuid)', 'EXECUTE')
     and pg_catalog.has_function_privilege('service_role', 'public.finalize_notification_email_delivery(uuid,uuid,text,text,text,integer)', 'EXECUTE'),
    'service_role must hold EXECUTE on claim, renew, verify, and finalize email RPCs';
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. SIGNUP CONSENT DEFAULTS, METADATA TAMPERING BLOCK & EXPLICIT OPT-IN
-- ----------------------------------------------------------------------------
do $$
declare
  v_tag text := pg_catalog.substr(pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 12);
  v_cust_consented uuid := pg_catalog.gen_random_uuid();
  v_cust_opted_out uuid := pg_catalog.gen_random_uuid();
  v_cust_unverified uuid := pg_catalog.gen_random_uuid();
  v_farmer_consented uuid := pg_catalog.gen_random_uuid();
  v_admin_consented uuid := pg_catalog.gen_random_uuid();
  v_admin_unconsented uuid := pg_catalog.gen_random_uuid();
  v_spoof_role_user uuid := pg_catalog.gen_random_uuid();
  v_emails text[];
begin
  v_emails := array[
    format('etest-%s-cust1@fasalya.invalid', v_tag),
    format('etest-%s-cust2@fasalya.invalid', v_tag),
    format('etest-%s-unver@fasalya.invalid', v_tag),
    format('etest-%s-farm@fasalya.invalid', v_tag),
    format('etest-%s-adm1@fasalya.invalid', v_tag),
    format('etest-%s-adm2@fasalya.invalid', v_tag),
    format('etest-%s-spoof@fasalya.invalid', v_tag)
  ];

  if exists (
    select 1 from auth.users
    where id in (
      v_cust_consented, v_cust_opted_out, v_cust_unverified,
      v_farmer_consented, v_admin_consented, v_admin_unconsented, v_spoof_role_user
    )
       or email = any (v_emails)
  ) then
    raise exception 'Collision with existing auth.users records; aborting safely.';
  end if;

  if exists (
    select 1 from public.products where slug = 'etest-tom-' || v_tag
  ) then
    raise exception 'Collision with existing test product slug; aborting safely.';
  end if;

  perform pg_catalog.set_config('test.etag', v_tag, true);
  perform pg_catalog.set_config('test.cust_consented', v_cust_consented::text, true);
  perform pg_catalog.set_config('test.cust_opted_out', v_cust_opted_out::text, true);
  perform pg_catalog.set_config('test.cust_unverified', v_cust_unverified::text, true);
  perform pg_catalog.set_config('test.farmer_consented', v_farmer_consented::text, true);
  perform pg_catalog.set_config('test.admin_consented', v_admin_consented::text, true);
  perform pg_catalog.set_config('test.admin_unconsented', v_admin_unconsented::text, true);

  -- Even if signup `raw_user_meta_data` carries `email_notifications_enabled: true`,
  -- `handle_new_auth_user()` must NEVER silently opt users in during signup.
  insert into auth.users (
    id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, aud, role
  ) values
    (
      v_cust_consented,
      v_emails[1],
      pg_catalog.now(),
      '{}'::jsonb,
      jsonb_build_object('role', 'customer', 'full_name', 'Consented Buyer', 'email_notifications_enabled', true),
      'authenticated',
      'authenticated'
    ),
    (
      v_cust_opted_out,
      v_emails[2],
      pg_catalog.now(),
      '{}'::jsonb,
      jsonb_build_object('role', 'customer', 'full_name', 'OptOut Buyer'),
      'authenticated',
      'authenticated'
    ),
    (
      v_cust_unverified,
      v_emails[3],
      null,
      '{}'::jsonb,
      jsonb_build_object('role', 'customer', 'full_name', 'Unverified Buyer', 'email_notifications_enabled', true),
      'authenticated',
      'authenticated'
    ),
    (
      v_farmer_consented,
      v_emails[4],
      pg_catalog.now(),
      '{}'::jsonb,
      jsonb_build_object('role', 'customer', 'full_name', 'Consented Farmer'),
      'authenticated',
      'authenticated'
    ),
    (
      v_admin_consented,
      v_emails[5],
      pg_catalog.now(),
      jsonb_build_object('role', 'admin'),
      jsonb_build_object('full_name', 'Consented Admin'),
      'authenticated',
      'authenticated'
    ),
    (
      v_admin_unconsented,
      v_emails[6],
      pg_catalog.now(),
      jsonb_build_object('is_admin', true),
      jsonb_build_object('full_name', 'Silent Admin'),
      'authenticated',
      'authenticated'
    ),
    (
      v_spoof_role_user,
      v_emails[7],
      pg_catalog.now(),
      '{}'::jsonb,
      jsonb_build_object('role', 'farmer', 'business_name', 'Bistro', 'preferred_language', 'kn'),
      'authenticated',
      'authenticated'
    );

  -- All newly signed-up users MUST start opted out regardless of signup metadata
  assert (
    select count(*) = 7
    from public.profiles
    where id in (
      v_cust_consented, v_cust_opted_out, v_cust_unverified,
      v_farmer_consented, v_admin_consented, v_admin_unconsented, v_spoof_role_user
    )
      and email_notifications_enabled = false
      and email_consent_updated_at is null
  ), 'All signups must start with email_notifications_enabled = false and NULL consent timestamp';

  -- Preserve 0001 handle_new_auth_user() security: spoofed farmer role downgraded to customer, preferred_language preserved
  assert (
    select role = 'customer' and default_segment = 'household' and preferred_language = 'kn'
    from public.profiles where id = v_spoof_role_user
  ), 'Existing 0001 handle_new_auth_user() role & language rules must remain intact';

  -- Unverified user & admin opt in via privileged/explicit step; consented buyer opts in as authenticated user below
  update public.profiles set email_notifications_enabled = true where id in (v_cust_unverified, v_farmer_consented, v_admin_consented);

  -- Changing profiles.email must NEVER redirect verified auth.users.email
  update public.profiles
  set email = 'spoofed-attacker@fasalya.invalid'
  where id = v_cust_consented;
end;
$$;

-- Explicit authenticated user opt-in stamps server-controlled email_consent_updated_at
reset role;
set local role authenticated;
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.cust_consented'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_cust_consented uuid := pg_catalog.current_setting('test.cust_consented')::uuid;
  v_rejected boolean;
  v_ts1 timestamptz;
begin
  update public.profiles
  set email_notifications_enabled = true
  where id = v_cust_consented;

  select email_consent_updated_at into v_ts1
  from public.profiles where id = v_cust_consented;

  assert (
    select email_notifications_enabled = true and v_ts1 is not null
    from public.profiles where id = v_cust_consented
  ), 'Explicit authenticated opt-in must enable consent and stamp email_consent_updated_at';

  -- Existing 0001 guard_profile_sensitive_fields() role & segment protections remain active
  v_rejected := false;
  begin
    execute format('update public.profiles set default_segment = %L where id = %L', 'horeca', v_cust_consented);
  exception
    when raise_exception then
      v_rejected := (sqlerrm like 'Segment "horeca" is not permitted%');
  end;
  assert v_rejected, 'Existing guard_profile_sensitive_fields() segment restriction must remain enforced';
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. TRIGGER ENQUEUEING & CLIENT WRITE PROTECTION
-- ----------------------------------------------------------------------------
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.farmer_consented'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_fp public.farmer_profiles;
begin
  v_fp := public.register_as_farmer(
    'Consented Farmer', 'Email Test Farm ' || pg_catalog.current_setting('test.etag'), '+91-9811111111', 'Pune', 'Maharashtra', 'Tomatoes', 'FPO-E1'
  );
  perform pg_catalog.set_config('test.fp_id', v_fp.id::text, true);
end;
$$;

reset role;
set local role service_role;
do $$
declare
  v_fp_id uuid := pg_catalog.current_setting('test.fp_id')::uuid;
  v_admin_consented uuid := pg_catalog.current_setting('test.admin_consented')::uuid;
  v_admin_unconsented uuid := pg_catalog.current_setting('test.admin_unconsented')::uuid;
  v_farmer_consented uuid := pg_catalog.current_setting('test.farmer_consented')::uuid;
begin
  assert (
    select email_status from public.notifications
    where recipient_id = v_admin_consented and entity_id = v_fp_id and event_type = 'farmer_registered'
  ) = 'pending';

  assert (
    select email_status from public.notifications
    where recipient_id = v_admin_unconsented and entity_id = v_fp_id and event_type = 'farmer_registered'
  ) = 'not_required';

  perform public.approve_farmer_verification(v_fp_id, 'approved', v_admin_consented);

  assert (
    select email_status from public.notifications
    where recipient_id = v_farmer_consented and entity_id = v_fp_id and event_type = 'farmer_verification_updated'
  ) = 'pending';
end;
$$;

-- Verified farmer inserts test product cleanly under RLS before customer orders
reset role;
set local role authenticated;
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.farmer_consented'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_tag text := pg_catalog.current_setting('test.etag');
  v_fp_id uuid := pg_catalog.current_setting('test.fp_id')::uuid;
  v_prod_id uuid;
begin
  insert into public.products (
    farmer_id, name, slug, category, description,
    price_per_kg, mrp_per_kg, bulk_price_per_kg, min_bulk_kg,
    stock_kg, location, image_url
  ) values (
    v_fp_id, 'Email Test Tomatoes', 'etest-tom-' || v_tag, 'vegetables', 'Fresh', 40, 50, 32, 10, 100, 'Pune', 'https://example.com/e1.jpg'
  ) returning id into v_prod_id;

  perform pg_catalog.set_config('test.prod_id', v_prod_id::text, true);
end;
$$;

-- Place orders as consented, opted-out, and unverified buyers
reset role;
set local role authenticated;
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.cust_consented'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_prod_id uuid := pg_catalog.current_setting('test.prod_id')::uuid;
  v_order_id uuid;
begin
  v_order_id := public.create_checkout_order(
    jsonb_build_array(jsonb_build_object('product_id', v_prod_id, 'quantity_kg', 2)),
    'Consented Buyer', '+91-9800000001', 'household', null, 'Pune', null, null
  );
  perform pg_catalog.set_config('test.order_consented_id', v_order_id::text, true);
end;
$$;

select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.cust_opted_out'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_prod_id uuid := pg_catalog.current_setting('test.prod_id')::uuid;
  v_order_id uuid;
begin
  v_order_id := public.create_checkout_order(
    jsonb_build_array(jsonb_build_object('product_id', v_prod_id, 'quantity_kg', 2)),
    'OptOut Buyer', '+91-9800000002', 'household', null, 'Pune', null, null
  );
  perform pg_catalog.set_config('test.order_optout_id', v_order_id::text, true);
end;
$$;

select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.cust_unverified'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_prod_id uuid := pg_catalog.current_setting('test.prod_id')::uuid;
  v_order_id uuid;
begin
  v_order_id := public.create_checkout_order(
    jsonb_build_array(jsonb_build_object('product_id', v_prod_id, 'quantity_kg', 2)),
    'Unverified Buyer', '+91-9800000003', 'household', null, 'Pune', null, null
  );
  perform pg_catalog.set_config('test.order_unverified_id', v_order_id::text, true);
end;
$$;

select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.farmer_consented'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_order_id uuid := pg_catalog.current_setting('test.order_consented_id')::uuid;
  v_item_id uuid;
begin
  select id into v_item_id from public.order_items where order_id = v_order_id limit 1;
  perform public.farmer_update_order_item_status(v_item_id, 'packed');
end;
$$;

-- Verify client blocks & intact in-app read behavior
select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('test.cust_consented'), 'role', 'authenticated')::text,
  true
);

do $$
declare
  v_cust_consented uuid := pg_catalog.current_setting('test.cust_consented')::uuid;
  v_own_notif_id uuid;
  v_rejected boolean;
  v_read_row public.notifications;
begin
  select id into v_own_notif_id
  from public.notifications
  where recipient_id = v_cust_consented and event_type = 'order_confirmed'
  limit 1;
  perform pg_catalog.set_config('test.consented_order_notif_id', v_own_notif_id::text, true);

  v_read_row := public.mark_notification_read(v_own_notif_id);
  assert v_read_row.is_read = true and v_read_row.email_status = 'pending',
    'In-app read RPC must continue working without mutating pending email_status';

  -- Authenticated user can read own notification row, and row schema contains zero worker secrets
  assert (
    select count(*) = 1
    from public.notifications n
    where n.id = v_own_notif_id
      and not (to_jsonb(n) ? 'claim_token')
      and not (to_jsonb(n) ? 'last_error')
      and not (to_jsonb(n) ? 'provider_id')
      and not (to_jsonb(n) ? 'lease_expires_at')
  ), 'Authenticated SELECT on public.notifications must work without leaking internal worker fields';

  -- Authenticated client CANNOT read, insert, update, or delete public.notification_email_jobs
  v_rejected := false;
  begin
    execute format('select count(*) from public.notification_email_jobs where notification_id = %L', v_own_notif_id);
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'authenticated client must be blocked from SELECT on public.notification_email_jobs';

  v_rejected := false;
  begin
    execute format('insert into public.notification_email_jobs (notification_id) values (%L)', v_own_notif_id);
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'authenticated client must be blocked from INSERT on public.notification_email_jobs';

  v_rejected := false;
  begin
    execute format('update public.notification_email_jobs set status = %L where notification_id = %L', 'sent', v_own_notif_id);
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'authenticated client must be blocked from UPDATE on public.notification_email_jobs';

  v_rejected := false;
  begin
    execute format('delete from public.notification_email_jobs where notification_id = %L', v_own_notif_id);
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'authenticated client must be blocked from DELETE on public.notification_email_jobs';

  v_rejected := false;
  begin
    perform * from public.claim_pending_email_notifications(10, null);
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'authenticated client must be blocked from claim_pending_email_notifications()';

  v_rejected := false;
  begin
    perform * from public.renew_claimed_email_lease(v_own_notif_id, pg_catalog.gen_random_uuid());
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'authenticated client must be blocked from renew_claimed_email_lease()';

  v_rejected := false;
  begin
    perform * from public.verify_claimed_email_dispatch(v_own_notif_id, pg_catalog.gen_random_uuid());
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'authenticated client must be blocked from verify_claimed_email_dispatch()';

  v_rejected := false;
  begin
    perform public.finalize_notification_email_delivery(v_own_notif_id, pg_catalog.gen_random_uuid(), 'sent', 'spoof', null, null);
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'authenticated client must be blocked from finalize_notification_email_delivery()';

  v_rejected := false;
  begin
    execute format('update public.notifications set email_status = %L where id = %L', 'sent', v_own_notif_id);
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'authenticated client must be blocked from updating notifications.email_status';

  v_rejected := false;
  begin
    execute format('update public.profiles set email_consent_updated_at = %L where id = %L', '2000-01-01T00:00:00Z', v_cust_consented);
  exception
    when insufficient_privilege then
      v_rejected := (sqlstate = '42501');
  end;
  assert v_rejected, 'authenticated client must be blocked from updating profiles.email_consent_updated_at';
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. LEASE RENEWAL, EXPIRED CLAIMS, STALE TOKENS, RETRIES, PERMANENT FAILURE & REVOCATION
-- ----------------------------------------------------------------------------
reset role;
set local role service_role;
do $$
declare
  v_tag text := pg_catalog.current_setting('test.etag');
  v_cust_consented uuid := pg_catalog.current_setting('test.cust_consented')::uuid;
  v_cust_opted_out uuid := pg_catalog.current_setting('test.cust_opted_out')::uuid;
  v_cust_unverified uuid := pg_catalog.current_setting('test.cust_unverified')::uuid;
  v_farmer_consented uuid := pg_catalog.current_setting('test.farmer_consented')::uuid;
  v_admin_consented uuid := pg_catalog.current_setting('test.admin_consented')::uuid;
  v_order_consented_id uuid := pg_catalog.current_setting('test.order_consented_id')::uuid;
  v_order_optout_id uuid := pg_catalog.current_setting('test.order_optout_id')::uuid;
  v_order_unverified_id uuid := pg_catalog.current_setting('test.order_unverified_id')::uuid;
  v_notif_id uuid := pg_catalog.current_setting('test.consented_order_notif_id')::uuid;
  v_retry_notif_id uuid;
  v_perm_notif_id uuid;
  v_inquiry_id uuid;
  v_revoke_notif_id uuid;
  v_claim_rec record;
  v_renew_rec record;
  v_verify_rec record;
  v_token_stale uuid;
  v_token_fresh uuid;
  v_token_retry uuid;
  v_token_perm uuid;
  v_token_revoke uuid;
  v_reclaimed_count int;
  v_finalized public.notifications;
  v_rejected boolean;
  v_attempt int;
  v_renewal int;
begin
  assert (
    select email_status from public.notifications
    where recipient_id = v_cust_opted_out and entity_id = v_order_optout_id and event_type = 'order_confirmed'
  ) = 'not_required', 'Opted-out customer order_confirmed must stay not_required';

  assert not exists (
    select 1
    from public.notification_email_jobs j
    join public.notifications n on n.id = j.notification_id
    where n.recipient_id = v_cust_opted_out and n.entity_id = v_order_optout_id and n.event_type = 'order_confirmed'
  ), 'Opted-out customer notification must not create an outbox job';

  assert (
    select email_status from public.notifications
    where recipient_id = v_cust_unverified and entity_id = v_order_unverified_id and event_type = 'order_confirmed'
  ) = 'not_required', 'Unverified auth.users email must NEVER be queued as pending';

  assert exists (
    select 1
    from public.notification_email_jobs j
    where j.notification_id = v_notif_id and j.status = 'pending' and j.attempts = 0
  ), 'Consented verified notification must automatically enqueue a pending outbox job';

  -- A. Lease Claim + Bounded Renewal (max 3 renewals) + Stale Token Renewal Rejection
  select * into v_claim_rec from public.claim_pending_email_notifications(10, v_notif_id);
  assert v_claim_rec.notification_id = v_notif_id
     and v_claim_rec.claim_token is not null
     and v_claim_rec.lease_expires_at > pg_catalog.now()
     and v_claim_rec.idempotency_key = ('fasalya-notif:' || v_notif_id::text)
     and v_claim_rec.recipient_email = format('etest-%s-cust1@fasalya.invalid', v_tag)
     and v_claim_rec.email_attempts = 1;
  v_token_stale := v_claim_rec.claim_token;

  -- Active lease blocks concurrent claim
  select count(*) into v_reclaimed_count from public.claim_pending_email_notifications(10, v_notif_id);
  assert v_reclaimed_count = 0, 'Active lease must block concurrent claim';

  -- Stale/wrong token cannot renew active claim
  v_rejected := false;
  begin
    perform * from public.renew_claimed_email_lease(v_notif_id, pg_catalog.gen_random_uuid());
  exception
    when raise_exception then
      v_rejected := (sqlerrm like 'Stale or invalid email claim token%');
  end;
  assert v_rejected, 'Stale/wrong token must not renew claim lease';

  -- Bounded renewals: 3 renewals succeed; 4th renewal is rejected (cannot extend indefinitely)
  for v_renewal in 1..3 loop
    select * into v_renew_rec from public.renew_claimed_email_lease(v_notif_id, v_token_stale);
    assert v_renew_rec.lease_renewals = v_renewal and v_renew_rec.lease_expires_at > pg_catalog.now();
  end loop;

  v_rejected := false;
  begin
    perform * from public.renew_claimed_email_lease(v_notif_id, v_token_stale);
  exception
    when raise_exception then
      v_rejected := (sqlerrm like 'Maximum lease renewal limit reached%');
  end;
  assert v_rejected, 'Claim lease must NOT be extendable indefinitely beyond 3 renewals';

  -- B. Expired Lease Enforcement BEFORE Reclaim + Reclaim with New Fencing Token
  update public.notification_email_jobs
  set lease_expires_at = pg_catalog.now() - interval '1 second',
      processing_started_at = pg_catalog.now() - interval '6 minutes'
  where notification_id = v_notif_id;

  v_rejected := false;
  begin
    perform * from public.renew_claimed_email_lease(v_notif_id, v_token_stale);
  exception
    when raise_exception then
      v_rejected := (sqlerrm like 'Expired email claim lease%');
  end;
  assert v_rejected, 'Expired lease must reject renewal even before reclaim';

  v_rejected := false;
  begin
    perform * from public.verify_claimed_email_dispatch(v_notif_id, v_token_stale);
  exception
    when raise_exception then
      v_rejected := (sqlerrm like 'Expired email claim lease%');
  end;
  assert v_rejected, 'Expired lease must reject pre-dispatch verification even before reclaim';

  v_rejected := false;
  begin
    perform public.finalize_notification_email_delivery(v_notif_id, v_token_stale, 'sent', 'late_id', null, null);
  exception
    when raise_exception then
      v_rejected := (sqlerrm like 'Expired email claim lease%');
  end;
  assert v_rejected, 'Expired lease must reject finalization even before reclaim';

  -- Reclaim expired lease -> fresh claim token & reset renewal counter
  select * into v_claim_rec from public.claim_pending_email_notifications(10, v_notif_id);
  assert v_claim_rec.claim_token is not null
     and v_claim_rec.claim_token <> v_token_stale
     and v_claim_rec.lease_expires_at > pg_catalog.now()
     and v_claim_rec.email_attempts = 2;
  assert (select lease_renewals from public.notification_email_jobs where notification_id = v_notif_id) = 0;
  v_token_fresh := v_claim_rec.claim_token;

  -- Stale worker token rejected after reclaim by renew, verify, and finalize
  v_rejected := false;
  begin
    perform * from public.renew_claimed_email_lease(v_notif_id, v_token_stale);
  exception
    when raise_exception then
      v_rejected := (sqlerrm like 'Stale or invalid email claim token%');
  end;
  assert v_rejected, 'Stale token must be rejected on renew after reclaim';

  v_rejected := false;
  begin
    perform public.finalize_notification_email_delivery(v_notif_id, v_token_stale, 'failed_permanent', null, 'Stale fail', null);
  exception
    when raise_exception then
      v_rejected := (sqlerrm like 'Stale or invalid email claim token%');
  end;
  assert v_rejected, 'Stale token must not finalize active claim after reclaim';

  -- Active worker passes verify & finalizes sent; subsequent finalization rejected
  select * into v_verify_rec from public.verify_claimed_email_dispatch(v_notif_id, v_token_fresh);
  assert v_verify_rec.can_send = true
     and v_verify_rec.recipient_email = format('etest-%s-cust1@fasalya.invalid', v_tag);

  v_finalized := public.finalize_notification_email_delivery(v_notif_id, v_token_fresh, 'sent', 're_test_123', null, null);
  assert v_finalized.email_status = 'sent';
  assert (
    select status = 'sent'
       and sent_at is not null
       and lease_expires_at is null
       and claim_token is null
       and provider_id = 're_test_123'
    from public.notification_email_jobs where notification_id = v_notif_id
  );

  v_rejected := false;
  begin
    perform public.finalize_notification_email_delivery(v_notif_id, v_token_fresh, 'failed_permanent', null, 'Late fail', null);
  exception
    when raise_exception then
      v_rejected := (sqlerrm like 'Stale or invalid email claim token%');
  end;
  assert v_rejected, 'Already-sent notification must reject subsequent finalization';

  -- C. Retryable failure, exponential backoff & max 5 attempts
  select id into v_retry_notif_id
  from public.notifications
  where recipient_id = v_farmer_consented and entity_id = v_order_consented_id and event_type = 'farmer_new_order';

  select * into v_claim_rec from public.claim_pending_email_notifications(10, v_retry_notif_id);
  v_token_retry := v_claim_rec.claim_token;
  assert v_claim_rec.email_attempts = 1;

  v_finalized := public.finalize_notification_email_delivery(
    v_retry_notif_id, v_token_retry, 'failed_retryable', null, '429 Rate limit', 120
  );
  assert v_finalized.email_status = 'pending';
  assert (
    select status = 'pending'
       and failure_type = 'retryable'
       and next_retry_at > pg_catalog.now()
       and lease_expires_at is null
       and claim_token is null
    from public.notification_email_jobs where notification_id = v_retry_notif_id
  );

  select count(*) into v_reclaimed_count from public.claim_pending_email_notifications(10, v_retry_notif_id);
  assert v_reclaimed_count = 0, 'Retryable failure must not be reclaimed before next_retry_at';

  for v_attempt in 2..5 loop
    update public.notification_email_jobs
    set next_retry_at = pg_catalog.now() - interval '1 second'
    where notification_id = v_retry_notif_id;

    select * into v_claim_rec from public.claim_pending_email_notifications(10, v_retry_notif_id);
    assert v_claim_rec.email_attempts = v_attempt, format('Expected attempt %s', v_attempt);
    v_token_retry := v_claim_rec.claim_token;

    v_finalized := public.finalize_notification_email_delivery(
      v_retry_notif_id, v_token_retry, 'failed_retryable', null, '503 Temporary error', null
    );

    if v_attempt < 5 then
      assert v_finalized.email_status = 'pending';
      assert (select next_retry_at > pg_catalog.now() from public.notification_email_jobs where notification_id = v_retry_notif_id);
    else
      assert v_finalized.email_status = 'failed';
      assert (
        select status = 'failed'
           and attempts = 5
           and next_retry_at is null
           and claim_token is null
        from public.notification_email_jobs where notification_id = v_retry_notif_id
      ), 'Exhausting 5 attempts must move job terminally to failed';
    end if;
  end loop;

  select count(*) into v_reclaimed_count from public.claim_pending_email_notifications(10, v_retry_notif_id);
  assert v_reclaimed_count = 0, 'Exhausted notification must never be claimed again';

  -- D. Permanent failure never retries
  select id into v_perm_notif_id
  from public.notifications
  where recipient_id = v_cust_consented and entity_id = v_order_consented_id and event_type = 'order_status_updated';

  select * into v_claim_rec from public.claim_pending_email_notifications(10, v_perm_notif_id);
  v_token_perm := v_claim_rec.claim_token;

  v_finalized := public.finalize_notification_email_delivery(
    v_perm_notif_id, v_token_perm, 'failed_permanent', null, '550 Recipient address rejected', null
  );
  assert v_finalized.email_status = 'failed';
  assert (
    select status = 'failed'
       and failure_type = 'permanent'
       and attempts = 1
       and next_retry_at is null
       and claim_token is null
    from public.notification_email_jobs where notification_id = v_perm_notif_id
  );

  select count(*) into v_reclaimed_count from public.claim_pending_email_notifications(10, v_perm_notif_id);
  assert v_reclaimed_count = 0, 'Permanently failed notification must never be claimed again';

  -- E. Consent revoked AFTER claiming -> verify_claimed_email_dispatch aborts & marks cancelled / not_required
  insert into public.contact_inquiries (user_id, full_name, email, inquiry_type, message)
  values (null, 'Guest User', 'guest@fasalya.invalid', 'Customer Order Support', 'Need help')
  returning id into v_inquiry_id;

  select id into v_revoke_notif_id
  from public.notifications
  where recipient_id = v_admin_consented and entity_id = v_inquiry_id and event_type = 'contact_inquiry_submitted';

  select * into v_claim_rec from public.claim_pending_email_notifications(10, v_revoke_notif_id);
  v_token_revoke := v_claim_rec.claim_token;
  assert v_token_revoke is not null;

  update public.profiles set email_notifications_enabled = false where id = v_admin_consented;

  select * into v_verify_rec from public.verify_claimed_email_dispatch(v_revoke_notif_id, v_token_revoke);
  assert v_verify_rec.can_send = false and v_verify_rec.recipient_email is null,
    'Pre-dispatch check must block sending when consent was revoked after claim';

  assert (
    select email_status = 'not_required'
    from public.notifications where id = v_revoke_notif_id
  ), 'Revoked claimed notification must be marked not_required';

  assert (
    select status = 'cancelled'
       and claim_token is null
       and lease_expires_at is null
       and processing_started_at is null
       and last_error = 'Cancelled before dispatch: missing consent or unverified/inactive recipient.'
    from public.notification_email_jobs where notification_id = v_revoke_notif_id
  ), 'Revoked claimed outbox job must be released and marked cancelled';

  select count(*) into v_reclaimed_count from public.claim_pending_email_notifications(10, v_revoke_notif_id);
  assert v_reclaimed_count = 0;
end;
$$;

rollback;

-- ============================================================================
-- 5. DOCUMENTED TWO-SESSION CONCURRENCY TEST PROCEDURE (`SKIP LOCKED` + FENCING)
-- ============================================================================
-- Run manually against a disposable staging/local database with two separate
-- `psql` sessions to observe real row-level `FOR UPDATE OF j SKIP LOCKED`
-- against `public.notification_email_jobs`:
--
-- Precondition: Two pending consented notifications exist (`N1`, `N2`).
--
-- Session A:
--   BEGIN;
--   SET LOCAL ROLE service_role;
--   SELECT notification_id, claim_token, lease_expires_at
--   FROM public.claim_pending_email_notifications(1, NULL);
--   -- Claims N1 and holds FOR UPDATE row lock until COMMIT/ROLLBACK; keep txn open.
--
-- Session B (while Session A transaction is still uncommitted):
--   BEGIN;
--   SET LOCAL ROLE service_role;
--   SELECT notification_id, claim_token, lease_expires_at
--   FROM public.claim_pending_email_notifications(1, NULL);
--   -- Because of `FOR UPDATE OF j SKIP LOCKED`, Session B immediately skips locked N1
--   -- and claims N2 instead (disjoint notification_id, zero blocking).
--   COMMIT;
--
-- Session A (finish):
--   SELECT * FROM public.renew_claimed_email_lease('<N1>', '<token_A>');
--   SELECT * FROM public.verify_claimed_email_dispatch('<N1>', '<token_A>');
--   SELECT id, email_status FROM public.finalize_notification_email_delivery(
--     '<N1>', '<token_A>', 'sent', 're_manual_1', NULL, NULL
--   );
--   COMMIT;
--
-- Fencing verification (Session B trying to renew/finalize N1 with wrong token or after commit):
--   SET LOCAL ROLE service_role;
--   SELECT * FROM public.finalize_notification_email_delivery(
--     '<N1>', '<token_B>', 'failed_permanent', NULL, 'Cross-worker spoof', NULL
--   );
--   -- Expected: ERROR: Stale or invalid email claim token for notification <N1>.
-- ============================================================================
