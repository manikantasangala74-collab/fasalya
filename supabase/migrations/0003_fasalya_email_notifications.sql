-- ============================================================================
-- FASALYA ("From Farmers to Every Home.")
-- Phase 7.5: Consent-Aware Email Outbox (`notification_email_jobs`), Retries & RPCs
-- Migration: 0003_fasalya_email_notifications.sql
--
-- Security & Reliability Summary:
-- 1. Strict Client Data Isolation:
--    All internal email delivery state (`claim_token`, `lease_expires_at`,
--    `lease_renewals`, `next_retry_at`, `attempts`, `failure_type`,
--    `provider_id`, `last_error`) lives in a private `service_role`-only table
--    `public.notification_email_jobs` with RLS enabled and ALL privileges revoked
--    from `PUBLIC`, `anon`, and `authenticated`. Authenticated users can NEVER
--    read or modify internal worker state on `public.notifications` or
--    `public.notification_email_jobs`.
-- 2. Strict Explicit Opt-In Consent:
--    `public.profiles.email_notifications_enabled` defaults strictly to `false`
--    (`email_consent_updated_at` defaults to `NULL`). `handle_new_auth_user()`
--    from migration 0001 is preserved untouched so signup metadata can NEVER
--    silently opt users into emails. Users opt in explicitly after signup via
--    authenticated `UPDATE (email_notifications_enabled)` on `public.profiles`,
--    where `guard_profile_sensitive_fields()` server-stamps consent timestamps.
-- 3. Verified Email Enforcement: `resolve_notification_email_status()` marks a
--    notification `email_status = 'pending'` ONLY for eligible email events when
--    `profiles.email_notifications_enabled = true` AND `auth.users` confirms an
--    active, unbanned user with a non-empty `email` and `email_confirmed_at`.
-- 4. Bounded Lease Safety & Renewal:
--    `claim_pending_email_notifications()` claims rows using
--    `FOR UPDATE OF j SKIP LOCKED`, grants a 5-minute lease
--    (`lease_expires_at = now() + interval '5 minutes'`), and mints a per-claim
--    fencing UUID (`claim_token`). Active workers can extend an unexpired lease
--    via `renew_claimed_email_lease()` ONLY with the active `claim_token`,
--    bounded to 3 renewals and a hard 15-minute ceiling from initial claim.
-- 5. Pre-Dispatch Consent Recheck & Bounded Retries:
--    `verify_claimed_email_dispatch()` rechecks active claim ownership,
--    unexpired lease, opt-in consent, verified email, and non-banned account
--    status immediately before external HTTP dispatch, safely cancelling the job
--    and setting `notifications.email_status = 'not_required'` if revoked.
--    Transient failures schedule exponential `next_retry_at` backoff up to 5
--    attempts; permanent or exhausted failures move terminally to `'failed'`.
-- 6. External HTTP Dispatch Race & Provider Idempotency:
--    Each notification exposes a deterministic `idempotency_key`
--    (`fasalya-notif:<id>`) for provider `Idempotency-Key` headers. Because
--    PostgreSQL transactions and external HTTP APIs cannot share a 2PC commit,
--    if a worker stalls past `lease_expires_at` or crashes after provider
--    acceptance before finalizing `'sent'`, a reclaiming worker sends the same
--    `idempotency_key`, which providers deduplicate within their key window.
-- 7. Non-Breaking In-App Preservation:
--    `public.notifications` columns, RLS policies, Realtime publication, and
--    `NotificationCentre` / `notificationService` remain completely compatible.
-- ============================================================================

-- ============================================================================
-- 1. EXPLICIT EMAIL CONSENT COLUMNS & PROFILE GUARD (0001 SIGNUP PRESERVED)
-- ============================================================================
alter table public.profiles
  add column if not exists email_notifications_enabled boolean not null default false,
  add column if not exists email_consent_updated_at timestamptz;

grant update (email_notifications_enabled) on table public.profiles to authenticated;

-- Preserves all `0001_fasalya_schema.sql` role and segment checks while
-- enforcing server-stamped `email_consent_updated_at` on consent changes.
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

-- ============================================================================
-- 2. PRIVATE `service_role`-ONLY EMAIL JOBS OUTBOX TABLE
--    Keeps `public.notifications` completely free of internal worker fields.
-- ============================================================================
create table if not exists public.notification_email_jobs (
  notification_id uuid primary key references public.notifications (id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'sent', 'failed', 'cancelled')),
  attempts integer not null default 0
    check (attempts >= 0),
  next_retry_at timestamptz,
  processing_started_at timestamptz,
  lease_expires_at timestamptz,
  lease_renewals integer not null default 0
    check (lease_renewals >= 0 and lease_renewals <= 3),
  claim_token uuid,
  failure_type text
    check (failure_type is null or failure_type in ('retryable', 'permanent')),
  sent_at timestamptz,
  provider_id text,
  last_error text,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create index if not exists idx_notification_email_jobs_claimable
  on public.notification_email_jobs (next_retry_at asc nulls first, created_at asc, notification_id asc)
  where status = 'pending' and sent_at is null;

drop trigger if exists trg_notification_email_jobs_updated_at on public.notification_email_jobs;
create trigger trg_notification_email_jobs_updated_at
  before update on public.notification_email_jobs
  for each row
  execute function public.handle_updated_at();

alter table public.notification_email_jobs enable row level security;

revoke all privileges on table public.notification_email_jobs from public, anon, authenticated;
grant all privileges on table public.notification_email_jobs to service_role;

-- Enqueue email job atomically whenever a notification is inserted with `email_status = 'pending'`.
create or replace function public.trg_fn_enqueue_notification_email_job()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email_status = 'pending' then
    insert into public.notification_email_jobs (notification_id, status)
    values (new.id, 'pending')
    on conflict (notification_id) do nothing;
  end if;
  return new;
end;
$$;

revoke all on function public.trg_fn_enqueue_notification_email_job() from public, anon, authenticated;

drop trigger if exists trg_notifications_enqueue_email_job on public.notifications;
create trigger trg_notifications_enqueue_email_job
  after insert on public.notifications
  for each row
  execute function public.trg_fn_enqueue_notification_email_job();

-- ============================================================================
-- 3. CONSENT & EMAIL ELIGIBILITY HELPERS (`SECURITY DEFINER`)
-- ============================================================================
create or replace function public.is_email_notification_event(p_event_type text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_event_type in (
    'order_confirmed',
    'order_status_updated',
    'order_item_status_updated',
    'order_cancelled',
    'farmer_new_order',
    'farmer_order_cancelled',
    'farmer_verification_updated',
    'farmer_registered',
    'bulk_inquiry_submitted',
    'contact_inquiry_submitted'
  );
$$;

revoke all on function public.is_email_notification_event(text) from public, anon, authenticated;

create or replace function public.resolve_notification_email_status(
  p_recipient_id uuid,
  p_event_type text
)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_recipient_id is not null
     and public.is_email_notification_event(p_event_type)
     and exists (
       select 1
       from auth.users u
       join public.profiles p on p.id = u.id
       where u.id = p_recipient_id
         and u.deleted_at is null
         and (u.banned_until is null or u.banned_until <= pg_catalog.now())
         and u.email is not null
         and nullif(pg_catalog.btrim(u.email), '') is not null
         and u.email_confirmed_at is not null
         and p.email_notifications_enabled = true
     )
    then 'pending'
    else 'not_required'
  end;
$$;

revoke all on function public.resolve_notification_email_status(uuid, text) from public, anon, authenticated;

-- Resolves active admin accounts exclusively from `auth.users.raw_app_meta_data`
-- and resolves email eligibility per admin using verified email + explicit consent.
create or replace function public.notify_admin_users(
  p_event_type text,
  p_title text,
  p_body text,
  p_entity_type text,
  p_entity_id uuid,
  p_metadata jsonb default '{}'::jsonb,
  p_dedupe_prefix text default null,
  p_email_status text default 'auto'
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id uuid;
  v_dedupe text;
  v_email_status text;
begin
  for v_admin_id in
    select u.id
    from auth.users u
    where u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= pg_catalog.now())
      and (
        coalesce(u.raw_app_meta_data ->> 'role', '') = 'admin'
        or (u.raw_app_meta_data -> 'is_admin') = 'true'::jsonb
        or pg_catalog.lower(coalesce(u.raw_app_meta_data ->> 'is_admin', '')) = 'true'
      )
  loop
    v_dedupe := case
      when p_dedupe_prefix is not null then p_dedupe_prefix || ':' || v_admin_id::text
      else null
    end;

    v_email_status := case
      when coalesce(p_email_status, 'auto') = 'auto'
        then public.resolve_notification_email_status(v_admin_id, p_event_type)
      else p_email_status
    end;

    perform public.insert_notification_safe(
      v_admin_id,
      'admin',
      p_event_type,
      p_title,
      p_body,
      p_entity_type,
      p_entity_id,
      p_metadata,
      v_dedupe,
      v_email_status
    );
  end loop;
end;
$$;

revoke all on function public.notify_admin_users(
  text, text, text, text, uuid, jsonb, text, text
) from public, anon, authenticated;

-- ============================================================================
-- 4. UPDATE EVENT TRIGGER FUNCTIONS TO ENQUEUE CONSENTED EMAILS ONLY
-- ============================================================================

-- A. Customer order confirmation & status / cancellation alerts
create or replace function public.trg_fn_notify_order_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recipient_role text;
  v_meta jsonb;
begin
  v_recipient_role := public.resolve_profile_notification_role(new.buyer_id);
  v_meta := pg_catalog.jsonb_build_object(
    'order_id', new.id,
    'order_number', new.order_number,
    'status', new.status,
    'buyer_segment', new.buyer_segment,
    'total_amount', new.total_amount
  );

  if tg_op = 'INSERT' then
    if new.status = 'confirmed' and new.total_amount > 0 then
      perform public.insert_notification_safe(
        new.buyer_id,
        v_recipient_role,
        'order_confirmed',
        pg_catalog.format('Order %s confirmed', new.order_number),
        pg_catalog.format(
          'Your FASALYA order %s (₹%s) is confirmed and sent to local farms.',
          new.order_number,
          new.total_amount
        ),
        'order',
        new.id,
        v_meta,
        'order_confirmed:' || new.id::text,
        public.resolve_notification_email_status(new.buyer_id, 'order_confirmed')
      );
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.status = 'confirmed' and old.total_amount = 0 and new.total_amount > 0 then
      perform public.insert_notification_safe(
        new.buyer_id,
        v_recipient_role,
        'order_confirmed',
        pg_catalog.format('Order %s confirmed', new.order_number),
        pg_catalog.format(
          'Your FASALYA order %s (₹%s) is confirmed and sent to local farms.',
          new.order_number,
          new.total_amount
        ),
        'order',
        new.id,
        v_meta,
        'order_confirmed:' || new.id::text,
        public.resolve_notification_email_status(new.buyer_id, 'order_confirmed')
      );
    end if;

    if new.status is distinct from old.status then
      if new.status = 'cancelled' then
        perform public.insert_notification_safe(
          new.buyer_id,
          v_recipient_role,
          'order_cancelled',
          pg_catalog.format('Order %s cancelled', new.order_number),
          pg_catalog.format(
            'Your order %s has been cancelled and reserved farm stock has been restored.',
            new.order_number
          ),
          'order',
          new.id,
          v_meta,
          'customer_order_cancelled:' || new.id::text,
          public.resolve_notification_email_status(new.buyer_id, 'order_cancelled')
        );
      elsif new.status in ('packed', 'out-for-delivery', 'delivered') then
        perform public.insert_notification_safe(
          new.buyer_id,
          v_recipient_role,
          'order_status_updated',
          pg_catalog.format('Order %s status: %s', new.order_number, new.status),
          pg_catalog.format(
            'Your order %s is now "%s".',
            new.order_number,
            new.status
          ),
          'order',
          new.id,
          v_meta,
          'customer_order_status:' || new.id::text || ':' || new.status,
          public.resolve_notification_email_status(new.buyer_id, 'order_status_updated')
        );
      end if;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.trg_fn_notify_order_lifecycle() from public, anon, authenticated;

-- B. Consolidated farmer new-order & cancellation alerts + non-duplicating item status alerts
create or replace function public.trg_fn_notify_order_item_events()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_farmer_user_id uuid;
  v_derived_status text;
  v_buyer_role text;
begin
  select * into v_order
  from public.orders o
  where o.id = new.order_id;

  if not found then
    return new;
  end if;

  select fp.user_id into v_farmer_user_id
  from public.farmer_profiles fp
  where fp.id = new.farmer_id;

  if tg_op = 'INSERT' then
    if v_farmer_user_id is not null then
      perform public.insert_notification_safe(
        v_farmer_user_id,
        'farmer',
        'farmer_new_order',
        pg_catalog.format('New order %s received', v_order.order_number),
        pg_catalog.format(
          'You received a new %s order (%s). Open Farmer Hub to pack and dispatch.',
          v_order.buyer_segment,
          v_order.order_number
        ),
        'order',
        v_order.id,
        pg_catalog.jsonb_build_object(
          'order_id', v_order.id,
          'order_number', v_order.order_number,
          'farmer_id', new.farmer_id,
          'buyer_segment', v_order.buyer_segment
        ),
        'farmer_new_order:' || v_order.id::text || ':' || new.farmer_id::text,
        public.resolve_notification_email_status(v_farmer_user_id, 'farmer_new_order')
      );
    end if;

    return new;
  end if;

  if tg_op = 'UPDATE' and new.item_status is distinct from old.item_status then
    if new.item_status = 'cancelled' then
      if v_farmer_user_id is not null then
        perform public.insert_notification_safe(
          v_farmer_user_id,
          'farmer',
          'farmer_order_cancelled',
          pg_catalog.format('Order %s cancelled by buyer', v_order.order_number),
          pg_catalog.format(
            'Order %s was cancelled before dispatch and produce stock has been restored.',
            v_order.order_number
          ),
          'order',
          v_order.id,
          pg_catalog.jsonb_build_object(
            'order_id', v_order.id,
            'order_number', v_order.order_number,
            'farmer_id', new.farmer_id
          ),
          'farmer_order_cancelled:' || v_order.id::text || ':' || new.farmer_id::text,
          public.resolve_notification_email_status(v_farmer_user_id, 'farmer_order_cancelled')
        );
      end if;

      return new;
    end if;

    if new.item_status in ('packed', 'out-for-delivery', 'delivered') then
      select
        case
          when pg_catalog.bool_and(oi.item_status = 'delivered') then 'delivered'
          when pg_catalog.bool_and(oi.item_status in ('out-for-delivery', 'delivered')) then 'out-for-delivery'
          when pg_catalog.bool_and(oi.item_status in ('packed', 'out-for-delivery', 'delivered')) then 'packed'
          else 'confirmed'
        end
      into v_derived_status
      from public.order_items oi
      where oi.order_id = v_order.id
        and oi.item_status <> 'cancelled';

      if v_derived_status is distinct from new.item_status then
        v_buyer_role := public.resolve_profile_notification_role(v_order.buyer_id);
        perform public.insert_notification_safe(
          v_order.buyer_id,
          v_buyer_role,
          'order_item_status_updated',
          pg_catalog.format('%s in %s: %s', new.product_name_snapshot, v_order.order_number, new.item_status),
          pg_catalog.format(
            '%s from your order %s is now "%s".',
            new.product_name_snapshot,
            v_order.order_number,
            new.item_status
          ),
          'order_item',
          new.id,
          pg_catalog.jsonb_build_object(
            'order_id', v_order.id,
            'order_number', v_order.order_number,
            'order_item_id', new.id,
            'product_name', new.product_name_snapshot,
            'status', new.item_status
          ),
          'customer_item_status:' || new.id::text || ':' || new.item_status,
          public.resolve_notification_email_status(v_order.buyer_id, 'order_item_status_updated')
        );
      end if;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.trg_fn_notify_order_item_events() from public, anon, authenticated;

-- C. Farmer registration (admin alerts) & verification decision (farmer alert)
create or replace function public.trg_fn_notify_farmer_profile_events()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_meta jsonb;
begin
  v_meta := pg_catalog.jsonb_build_object(
    'farmer_profile_id', new.id,
    'farmer_name', new.farmer_name,
    'farm_name', new.farm_name,
    'district', new.district,
    'state', new.state,
    'verification_status', new.verification_status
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

-- D. Bulk inquiry creation (admin alerts) & status change (submitter in-app alert)
create or replace function public.trg_fn_notify_bulk_inquiry_events()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recipient_role text;
  v_meta jsonb;
begin
  v_meta := pg_catalog.jsonb_build_object(
    'inquiry_id', new.id,
    'business_name', new.business_name,
    'buyer_segment', new.buyer_segment,
    'daily_volume', new.daily_volume,
    'city', new.city,
    'status', new.status
  );

  if tg_op = 'INSERT' then
    perform public.notify_admin_users(
      'bulk_inquiry_submitted',
      pg_catalog.format('New bulk inquiry: %s', new.business_name),
      pg_catalog.format(
        '%s (%s) requested %s.',
        new.business_name,
        new.buyer_segment,
        new.daily_volume
      ),
      'bulk_inquiry',
      new.id,
      v_meta,
      'admin_bulk_inquiry:' || new.id::text,
      'auto'
    );
    return new;
  end if;

  if tg_op = 'UPDATE'
     and new.status is distinct from old.status
     and new.user_id is not null then
    v_recipient_role := public.resolve_profile_notification_role(new.user_id);
    perform public.insert_notification_safe(
      new.user_id,
      v_recipient_role,
      'bulk_inquiry_status_updated',
      pg_catalog.format('Bulk inquiry %s: %s', new.business_name, new.status),
      pg_catalog.format(
        'Your bulk supply inquiry for "%s" is now "%s".',
        new.business_name,
        new.status
      ),
      'bulk_inquiry',
      new.id,
      v_meta,
      'bulk_inquiry_status:' || new.id::text || ':' || new.status,
      'not_required'
    );
  end if;

  return new;
end;
$$;

revoke all on function public.trg_fn_notify_bulk_inquiry_events() from public, anon, authenticated;

-- E. Contact inquiry creation (admin alerts) & status change (submitter in-app alert)
create or replace function public.trg_fn_notify_contact_inquiry_events()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recipient_role text;
  v_meta jsonb;
begin
  v_meta := pg_catalog.jsonb_build_object(
    'inquiry_id', new.id,
    'full_name', new.full_name,
    'inquiry_type', new.inquiry_type,
    'status', new.status
  );

  if tg_op = 'INSERT' then
    perform public.notify_admin_users(
      'contact_inquiry_submitted',
      pg_catalog.format('New support message: %s', new.full_name),
      pg_catalog.format(
        '%s submitted a "%s" inquiry.',
        new.full_name,
        new.inquiry_type
      ),
      'contact_inquiry',
      new.id,
      v_meta,
      'admin_contact_inquiry:' || new.id::text,
      'auto'
    );
    return new;
  end if;

  if tg_op = 'UPDATE'
     and new.status is distinct from old.status
     and new.user_id is not null then
    v_recipient_role := public.resolve_profile_notification_role(new.user_id);
    perform public.insert_notification_safe(
      new.user_id,
      v_recipient_role,
      'contact_inquiry_status_updated',
      pg_catalog.format('Support inquiry status: %s', new.status),
      pg_catalog.format(
        'Your "%s" inquiry status is now "%s".',
        new.inquiry_type,
        new.status
      ),
      'contact_inquiry',
      new.id,
      v_meta,
      'contact_inquiry_status:' || new.id::text || ':' || new.status,
      'not_required'
    );
  end if;

  return new;
end;
$$;

revoke all on function public.trg_fn_notify_contact_inquiry_events() from public, anon, authenticated;

-- ============================================================================
-- 5. ATOMIC `service_role`-ONLY CLAIM, LEASE RENEWAL, PRE-DISPATCH & FINALIZE RPCs
--    All worker state operates on `public.notification_email_jobs`.
-- ============================================================================
drop function if exists public.claim_pending_email_notifications(integer, uuid);
create or replace function public.claim_pending_email_notifications(
  p_limit integer default 25,
  p_notification_id uuid default null
)
returns table (
  notification_id uuid,
  claim_token uuid,
  lease_expires_at timestamptz,
  idempotency_key text,
  recipient_id uuid,
  recipient_email text,
  recipient_name text,
  recipient_role text,
  preferred_language text,
  event_type text,
  title text,
  body text,
  entity_type text,
  entity_id uuid,
  metadata jsonb,
  dedupe_key text,
  email_attempts integer,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_now timestamptz := pg_catalog.now();
begin
  -- Close out any expired-lease jobs that already consumed the 5-attempt budget
  with exhausted as (
    update public.notification_email_jobs j
    set
      status = 'failed',
      failure_type = coalesce(j.failure_type, 'retryable'),
      next_retry_at = null,
      processing_started_at = null,
      lease_expires_at = null,
      lease_renewals = 0,
      claim_token = null,
      last_error = coalesce(
        j.last_error,
        'Maximum email delivery attempts (5) reached after worker lease expiry.'
      )
    where j.status = 'pending'
      and j.sent_at is null
      and j.attempts >= 5
      and (p_notification_id is null or j.notification_id = p_notification_id)
      and (j.lease_expires_at is null or j.lease_expires_at <= v_now)
      and (
        j.processing_started_at is null
        or j.processing_started_at < v_now - interval '5 minutes'
      )
    returning j.notification_id
  )
  update public.notifications n
  set email_status = 'failed'
  from exhausted e
  where n.id = e.notification_id
    and n.email_status <> 'failed';

  -- Cancel pending jobs whose recipient no longer satisfies verified-email + opt-in consent
  with revoked as (
    update public.notification_email_jobs j
    set
      status = 'cancelled',
      next_retry_at = null,
      processing_started_at = null,
      lease_expires_at = null,
      lease_renewals = 0,
      claim_token = null,
      failure_type = null,
      last_error = 'Skipped: missing email consent or unverified/inactive recipient.'
    from public.notifications n
    where j.notification_id = n.id
      and j.status = 'pending'
      and j.sent_at is null
      and (p_notification_id is null or j.notification_id = p_notification_id)
      and (
        not public.is_email_notification_event(n.event_type)
        or not exists (
          select 1
          from auth.users u
          join public.profiles p on p.id = u.id
          where u.id = n.recipient_id
            and u.deleted_at is null
            and (u.banned_until is null or u.banned_until <= v_now)
            and u.email is not null
            and nullif(pg_catalog.btrim(u.email), '') is not null
            and u.email_confirmed_at is not null
            and p.email_notifications_enabled = true
        )
      )
    returning j.notification_id
  )
  update public.notifications n
  set email_status = 'not_required'
  from revoked r
  where n.id = r.notification_id
    and n.email_status <> 'not_required';

  return query
  with eligible as (
    select j.notification_id
    from public.notification_email_jobs j
    join public.notifications n on n.id = j.notification_id
    join auth.users u on u.id = n.recipient_id
    join public.profiles p on p.id = n.recipient_id
    where j.status = 'pending'
      and j.sent_at is null
      and j.attempts < 5
      and coalesce(j.failure_type, 'retryable') <> 'permanent'
      and (p_notification_id is null or j.notification_id = p_notification_id)
      and (j.next_retry_at is null or j.next_retry_at <= v_now)
      and (j.lease_expires_at is null or j.lease_expires_at <= v_now)
      and (
        j.processing_started_at is null
        or j.lease_expires_at is not null
        or j.processing_started_at < v_now - interval '5 minutes'
      )
      and public.is_email_notification_event(n.event_type)
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= v_now)
      and u.email is not null
      and nullif(pg_catalog.btrim(u.email), '') is not null
      and u.email_confirmed_at is not null
      and p.email_notifications_enabled = true
    order by j.next_retry_at asc nulls first, j.created_at asc, j.notification_id asc
    limit v_limit
    for update of j skip locked
  ),
  claimed as (
    update public.notification_email_jobs j
    set
      processing_started_at = v_now,
      lease_expires_at = v_now + interval '5 minutes',
      lease_renewals = 0,
      next_retry_at = null,
      claim_token = pg_catalog.gen_random_uuid(),
      attempts = j.attempts + 1
    from eligible e
    where j.notification_id = e.notification_id
    returning j.*
  )
  select
    c.notification_id,
    c.claim_token,
    c.lease_expires_at,
    ('fasalya-notif:' || c.notification_id::text) as idempotency_key,
    n.recipient_id,
    u.email::text as recipient_email,
    p.full_name::text as recipient_name,
    n.recipient_role,
    p.preferred_language::text as preferred_language,
    n.event_type,
    n.title,
    n.body,
    n.entity_type,
    n.entity_id,
    n.metadata,
    n.dedupe_key,
    c.attempts as email_attempts,
    n.created_at
  from claimed c
  join public.notifications n on n.id = c.notification_id
  join auth.users u on u.id = n.recipient_id
  join public.profiles p on p.id = n.recipient_id
  order by n.created_at asc, c.notification_id asc;
end;
$$;

revoke all on function public.claim_pending_email_notifications(integer, uuid) from public, anon, authenticated;
grant execute on function public.claim_pending_email_notifications(integer, uuid) to service_role;

-- Secure bounded lease renewal for an active worker holding the exact fencing token.
-- Enforces BOTH a maximum of 3 renewals per claim AND a hard 15-minute ceiling
-- from `processing_started_at`, preventing indefinite lease extension.
drop function if exists public.renew_claimed_email_lease(uuid, uuid);
create or replace function public.renew_claimed_email_lease(
  p_notification_id uuid,
  p_claim_token uuid
)
returns table (
  lease_expires_at timestamptz,
  lease_renewals integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.notification_email_jobs%rowtype;
  v_now timestamptz := pg_catalog.now();
  v_max_deadline timestamptz;
  v_next_expiry timestamptz;
begin
  if p_notification_id is null or p_claim_token is null then
    raise exception 'Notification ID and active claim token are required.';
  end if;

  select * into v_job
  from public.notification_email_jobs j
  where j.notification_id = p_notification_id
  for update;

  if not found then
    raise exception 'Email job for notification % not found.', p_notification_id;
  end if;

  if v_job.sent_at is not null
     or v_job.status <> 'pending'
     or v_job.claim_token is distinct from p_claim_token then
    raise exception 'Stale or invalid email claim token for notification %.', p_notification_id;
  end if;

  if v_job.lease_expires_at is null
     or v_job.lease_expires_at <= v_now then
    raise exception 'Expired email claim lease for notification %.', p_notification_id;
  end if;

  v_max_deadline := coalesce(v_job.processing_started_at, v_now) + interval '15 minutes';
  if v_job.lease_renewals >= 3 or v_max_deadline <= v_now then
    raise exception 'Maximum lease renewal limit reached for notification %.', p_notification_id;
  end if;

  v_next_expiry := least(v_now + interval '5 minutes', v_max_deadline);

  update public.notification_email_jobs j
  set
    lease_expires_at = v_next_expiry,
    lease_renewals = v_job.lease_renewals + 1
  where j.notification_id = p_notification_id
    and j.claim_token = p_claim_token
  returning j.lease_expires_at, j.lease_renewals
  into lease_expires_at, lease_renewals;

  return next;
end;
$$;

revoke all on function public.renew_claimed_email_lease(uuid, uuid) from public, anon, authenticated;
grant execute on function public.renew_claimed_email_lease(uuid, uuid) to service_role;

-- Immediate pre-dispatch consent, verified email, lease & fencing token recheck.
-- Called right before external HTTP dispatch so expired leases are rejected and
-- revoked consent aborts dispatch while cancelling the job and marking `not_required`.
drop function if exists public.verify_claimed_email_dispatch(uuid, uuid);
create or replace function public.verify_claimed_email_dispatch(
  p_notification_id uuid,
  p_claim_token uuid
)
returns table (
  can_send boolean,
  recipient_email text,
  recipient_name text,
  preferred_language text,
  skip_reason text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.notification_email_jobs%rowtype;
  v_notif public.notifications%rowtype;
  v_now timestamptz := pg_catalog.now();
  v_email text;
  v_name text;
  v_lang text;
begin
  if p_notification_id is null or p_claim_token is null then
    raise exception 'Notification ID and active claim token are required.';
  end if;

  select * into v_job
  from public.notification_email_jobs j
  where j.notification_id = p_notification_id
  for update;

  if not found then
    raise exception 'Email job for notification % not found.', p_notification_id;
  end if;

  if v_job.sent_at is not null
     or v_job.status <> 'pending'
     or v_job.claim_token is distinct from p_claim_token then
    raise exception 'Stale or invalid email claim token for notification %.', p_notification_id;
  end if;

  if v_job.lease_expires_at is null
     or v_job.lease_expires_at <= v_now then
    raise exception 'Expired email claim lease for notification %.', p_notification_id;
  end if;

  select * into v_notif
  from public.notifications n
  where n.id = p_notification_id;

  select u.email::text, p.full_name::text, p.preferred_language::text
  into v_email, v_name, v_lang
  from auth.users u
  join public.profiles p on p.id = u.id
  where u.id = v_notif.recipient_id
    and u.deleted_at is null
    and (u.banned_until is null or u.banned_until <= v_now)
    and u.email is not null
    and nullif(pg_catalog.btrim(u.email), '') is not null
    and u.email_confirmed_at is not null
    and p.email_notifications_enabled = true
    and public.is_email_notification_event(v_notif.event_type);

  if not found then
    update public.notification_email_jobs j
    set
      status = 'cancelled',
      next_retry_at = null,
      processing_started_at = null,
      lease_expires_at = null,
      lease_renewals = 0,
      claim_token = null,
      failure_type = null,
      last_error = 'Cancelled before dispatch: missing consent or unverified/inactive recipient.'
    where j.notification_id = p_notification_id
      and j.claim_token = p_claim_token
      and j.sent_at is null;

    update public.notifications n
    set email_status = 'not_required'
    where n.id = p_notification_id
      and n.email_status <> 'sent';

    return query
    select
      false,
      null::text,
      null::text,
      null::text,
      'Consent revoked or recipient ineligible before dispatch.'::text;
    return;
  end if;

  return query
  select true, v_email, v_name, v_lang, null::text;
end;
$$;

revoke all on function public.verify_claimed_email_dispatch(uuid, uuid) from public, anon, authenticated;
grant execute on function public.verify_claimed_email_dispatch(uuid, uuid) to service_role;

-- Fencing- and lease-checked finalizer supporting `sent`, `failed_retryable`
-- (exponential backoff up to 5 attempts), `failed_permanent`, and `not_required`.
drop function if exists public.finalize_notification_email_delivery(uuid, uuid, text, text, text, integer);
create or replace function public.finalize_notification_email_delivery(
  p_notification_id uuid,
  p_claim_token uuid,
  p_outcome text,
  p_provider_id text default null,
  p_error text default null,
  p_retry_after_seconds integer default null
)
returns public.notifications
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.notification_email_jobs%rowtype;
  v_updated public.notifications;
  v_now timestamptz := pg_catalog.now();
  v_backoff_seconds integer;
  v_clean_error text;
begin
  if p_notification_id is null or p_claim_token is null then
    raise exception 'Notification ID and active claim token are required.';
  end if;

  if p_outcome not in ('sent', 'failed_retryable', 'failed_permanent', 'not_required') then
    raise exception 'Invalid email delivery outcome: %.', p_outcome;
  end if;

  select * into v_job
  from public.notification_email_jobs j
  where j.notification_id = p_notification_id
  for update;

  if not found then
    raise exception 'Email job for notification % not found.', p_notification_id;
  end if;

  if v_job.sent_at is not null
     or v_job.status <> 'pending'
     or v_job.claim_token is distinct from p_claim_token then
    raise exception 'Stale or invalid email claim token for notification %.', p_notification_id;
  end if;

  if v_job.lease_expires_at is null
     or v_job.lease_expires_at <= v_now then
    raise exception 'Expired email claim lease for notification %.', p_notification_id;
  end if;

  v_clean_error := pg_catalog.left(
    coalesce(nullif(pg_catalog.btrim(p_error), ''), 'Email delivery failed.'),
    500
  );

  if p_outcome = 'sent' then
    update public.notification_email_jobs j
    set
      status = 'sent',
      sent_at = v_now,
      next_retry_at = null,
      processing_started_at = null,
      lease_expires_at = null,
      lease_renewals = 0,
      claim_token = null,
      failure_type = null,
      provider_id = coalesce(nullif(pg_catalog.btrim(p_provider_id), ''), j.provider_id),
      last_error = null
    where j.notification_id = p_notification_id
      and j.claim_token = p_claim_token;

    update public.notifications n
    set email_status = 'sent'
    where n.id = p_notification_id
    returning n.* into v_updated;

  elsif p_outcome = 'failed_retryable' then
    if v_job.attempts >= 5 then
      update public.notification_email_jobs j
      set
        status = 'failed',
        failure_type = 'retryable',
        next_retry_at = null,
        processing_started_at = null,
        lease_expires_at = null,
        lease_renewals = 0,
        claim_token = null,
        last_error = v_clean_error
      where j.notification_id = p_notification_id
        and j.claim_token = p_claim_token;

      update public.notifications n
      set email_status = 'failed'
      where n.id = p_notification_id
      returning n.* into v_updated;
    else
      v_backoff_seconds := least(
        3600,
        greatest(
          1,
          coalesce(
            p_retry_after_seconds,
            (60 * pg_catalog.power(2::numeric, greatest(v_job.attempts - 1, 0)))::integer
          )
        )
      );

      update public.notification_email_jobs j
      set
        status = 'pending',
        failure_type = 'retryable',
        next_retry_at = v_now + pg_catalog.make_interval(secs => v_backoff_seconds),
        processing_started_at = null,
        lease_expires_at = null,
        lease_renewals = 0,
        claim_token = null,
        last_error = v_clean_error
      where j.notification_id = p_notification_id
        and j.claim_token = p_claim_token;

      select n.* into v_updated
      from public.notifications n
      where n.id = p_notification_id;
    end if;

  elsif p_outcome = 'failed_permanent' then
    update public.notification_email_jobs j
    set
      status = 'failed',
      failure_type = 'permanent',
      next_retry_at = null,
      processing_started_at = null,
      lease_expires_at = null,
      lease_renewals = 0,
      claim_token = null,
      last_error = v_clean_error
    where j.notification_id = p_notification_id
      and j.claim_token = p_claim_token;

    update public.notifications n
    set email_status = 'failed'
    where n.id = p_notification_id
    returning n.* into v_updated;

  else
    update public.notification_email_jobs j
    set
      status = 'cancelled',
      failure_type = null,
      next_retry_at = null,
      processing_started_at = null,
      lease_expires_at = null,
      lease_renewals = 0,
      claim_token = null,
      last_error = pg_catalog.left(nullif(pg_catalog.btrim(p_error), ''), 500)
    where j.notification_id = p_notification_id
      and j.claim_token = p_claim_token;

    update public.notifications n
    set email_status = 'not_required'
    where n.id = p_notification_id
    returning n.* into v_updated;
  end if;

  return v_updated;
end;
$$;

revoke all on function public.finalize_notification_email_delivery(
  uuid, uuid, text, text, text, integer
) from public, anon, authenticated;
grant execute on function public.finalize_notification_email_delivery(
  uuid, uuid, text, text, text, integer
) to service_role;
