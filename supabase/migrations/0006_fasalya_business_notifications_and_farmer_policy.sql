-- ============================================================================
-- FASALYA ("From Farmers to Every Home.")
-- Phase 10 Remediation: Business Verification Notifications & Verified-Only
-- Product Insertion Policy
-- Migration: 0006_fasalya_business_notifications_and_farmer_policy.sql
--
-- Security & Functional Summary:
-- 1. Business Verification Notifications (`public.notifications` + `public.profiles`):
--    - Extends `public.notifications` `event_type` check constraint with
--      `'business_registered'` and `'business_verification_updated'` and
--      `entity_type` check constraint with `'profile'`.
--    - Adds `SECURITY DEFINER` trigger `trg_profiles_notify_business_events` on
--      `public.profiles`:
--        * Notifies server-verified admins (`notify_admin_users`) when a
--          `'restaurant'` or `'retailer'` profile enters `'pending'` business
--          verification (signup or transition into `'pending'`).
--        * Notifies the business applicant when `business_verification_status`
--          transitions to `'approved'` or `'rejected'`, embedding
--          `business_rejection_reason` in both `body` and `metadata` when present.
--        * Emits zero notifications for unrelated profile updates (`phone`,
--          `city`, `full_name`, `email_notifications_enabled`, etc.) and uses
--          deterministic `dedupe_key` values with `ON CONFLICT DO NOTHING`.
--    - Preserves `public.notifications` RLS policies and read-only guardrails.
-- 2. Verified-Only Farmer Product Insertion (`public.products`):
--    - Tightens `products_insert_own_farmer` RLS `WITH CHECK` policy so only
--      verified farmers (`public.is_farmer_verified(farmer_id)`) owning the
--      farmer profile can insert rows into `public.products`. Pending and
--      rejected farmers are blocked from inserting products directly via PostgREST.
--    - Preserves public marketplace visibility (`products_select_verified_public`)
--      and checkout verification guards (`create_checkout_order`).
-- ============================================================================

-- ============================================================================
-- 1. EXTEND `public.notifications` CHECK CONSTRAINTS SAFELY
-- ============================================================================
do $$
declare
  v_constraint record;
begin
  for v_constraint in
    select c.conname
    from pg_catalog.pg_constraint c
    join pg_catalog.pg_class t on t.oid = c.conrelid
    join pg_catalog.pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'notifications'
      and c.contype = 'c'
      and (
        pg_catalog.pg_get_constraintdef(c.oid) like '%event_type%'
        or pg_catalog.pg_get_constraintdef(c.oid) like '%entity_type%'
      )
  loop
    execute pg_catalog.format(
      'alter table public.notifications drop constraint if exists %I',
      v_constraint.conname
    );
  end loop;
end;
$$;

alter table public.notifications
  add constraint notifications_event_type_check
    check (
      event_type in (
        'order_confirmed',
        'order_status_updated',
        'order_item_status_updated',
        'order_cancelled',
        'farmer_new_order',
        'farmer_order_cancelled',
        'farmer_registered',
        'farmer_verification_updated',
        'business_registered',
        'business_verification_updated',
        'bulk_inquiry_submitted',
        'bulk_inquiry_status_updated',
        'contact_inquiry_submitted',
        'contact_inquiry_status_updated'
      )
    ),
  add constraint notifications_entity_type_check
    check (
      entity_type is null
      or entity_type in (
        'order',
        'order_item',
        'farmer_profile',
        'profile',
        'bulk_inquiry',
        'contact_inquiry'
      )
    );

-- ============================================================================
-- 2. BUSINESS VERIFICATION NOTIFICATION TRIGGER ON `public.profiles`
-- ============================================================================
create or replace function public.trg_fn_notify_business_profile_events()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_business_label text;
  v_clean_reason text;
  v_meta jsonb;
  v_recipient_role text;
begin
  if new.role not in ('restaurant', 'retailer') then
    return new;
  end if;

  if tg_op = 'UPDATE'
     and new.business_verification_status is not distinct from old.business_verification_status then
    return new;
  end if;

  v_business_label := coalesce(
    nullif(pg_catalog.btrim(new.business_name), ''),
    nullif(pg_catalog.btrim(new.full_name), ''),
    'Business Account'
  );
  v_clean_reason := nullif(pg_catalog.btrim(new.business_rejection_reason), '');

  v_meta := pg_catalog.jsonb_build_object(
    'profile_id', new.id,
    'role', new.role,
    'business_name', v_business_label,
    'full_name', new.full_name,
    'city', new.city,
    'business_verification_status', new.business_verification_status,
    'rejection_reason', v_clean_reason
  );

  -- Admin alert when a restaurant or retailer enters pending verification
  if new.business_verification_status = 'pending'
     and (
       tg_op = 'INSERT'
       or old.business_verification_status is distinct from 'pending'
     ) then
    perform public.notify_admin_users(
      'business_registered',
      pg_catalog.format('New business verification request: %s', v_business_label),
      pg_catalog.format(
        '%s (%s) submitted a %s account for wholesale verification.',
        v_business_label,
        new.full_name,
        new.role
      ),
      'profile',
      new.id,
      v_meta,
      'admin_business_registered:' || new.id::text,
      'auto'
    );
    return new;
  end if;

  -- Business applicant notification when approved or rejected
  if tg_op = 'UPDATE'
     and new.business_verification_status in ('approved', 'rejected') then
    v_recipient_role := case
      when new.role in ('restaurant', 'retailer') then new.role
      else 'customer'
    end;

    perform public.insert_notification_safe(
      new.id,
      v_recipient_role,
      'business_verification_updated',
      case
        when new.business_verification_status = 'approved'
          then pg_catalog.format('Business verified: %s', v_business_label)
        else pg_catalog.format('Business verification update: %s', v_business_label)
      end,
      case
        when new.business_verification_status = 'approved'
          then pg_catalog.format(
            'Your business account "%s" is now verified! Wholesale bulk pricing is unlocked on eligible bulk lots.',
            v_business_label
          )
        when v_clean_reason is not null
          then pg_catalog.format(
            'Wholesale verification for "%s" was not approved: %s. Normal retail orders remain available.',
            v_business_label,
            v_clean_reason
          )
        else pg_catalog.format(
          'Wholesale verification for "%s" requires updates before wholesale pricing can be enabled. Normal retail orders remain available.',
          v_business_label
        )
      end,
      'profile',
      new.id,
      v_meta,
      'business_verification:' || new.id::text || ':' || new.business_verification_status,
      public.resolve_notification_email_status(new.id, 'business_verification_updated')
    );
  end if;

  return new;
end;
$$;

revoke all on function public.trg_fn_notify_business_profile_events() from public, anon, authenticated;

drop trigger if exists trg_profiles_notify_business_events on public.profiles;
create trigger trg_profiles_notify_business_events
  after insert or update on public.profiles
  for each row
  execute function public.trg_fn_notify_business_profile_events();

-- ============================================================================
-- 3. REQUIRE VERIFIED FARMER FOR DIRECT `public.products` INSERTIONS
-- ============================================================================
drop policy if exists "products_insert_own_farmer" on public.products;
create policy "products_insert_own_farmer"
  on public.products for insert
  to authenticated
  with check (
    farmer_id = public.current_farmer_profile_id()
    and public.is_farmer_verified(farmer_id)
  );
