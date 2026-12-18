-- ============================================================================
-- FASALYA ("From Farmers to Every Home.")
-- Phase 7.2: Secure In-App Notifications, Triggers, RLS, and Realtime
-- Migration: 0002_fasalya_notifications.sql
--
-- Security Summary:
-- 1. Least-Privilege Access: Revokes ALL from PUBLIC, anon, authenticated;
--    grants only SELECT and column-restricted UPDATE (is_read) on
--    `public.notifications` to authenticated users. Clients never have INSERT
--    or DELETE privileges and cannot modify `read_at` directly.
-- 2. Row-Level Security: Authenticated users can SELECT and update read state
--    ONLY on rows where `recipient_id = auth.uid()`.
-- 3. Immutable Payload Guard: BEFORE UPDATE trigger blocks client mutations
--    to any column other than `is_read`, sets `read_at = now()` when marked read,
--    resets `read_at = null` when marked unread, and preserves `read_at` otherwise.
-- 4. Duplicate Prevention: Unique `(recipient_id, dedupe_key)` constraint +
--    `ON CONFLICT DO NOTHING` prevents duplicate notifications and consolidates
--    multi-item same-farmer orders into a single farmer alert.
-- 5. Server-Verified Admin Resolution: Resolves admins strictly from
--    `auth.users.raw_app_meta_data` (`role = 'admin'` or `is_admin = true`),
--    never reading client-mutable `raw_user_meta_data`.
-- 6. Preserves 0001 RPCs: Uses AFTER triggers cleanly without modifying
--    `create_checkout_order`, `farmer_update_order_item_status`, or
--    `buyer_cancel_order` lock hierarchies.
-- ============================================================================

-- ============================================================================
-- 1. NOTIFICATIONS TABLE & INDEXES
-- ============================================================================
create table if not exists public.notifications (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  recipient_id uuid not null references auth.users (id) on delete cascade,
  recipient_role text not null
    check (recipient_role in ('customer', 'farmer', 'admin', 'restaurant', 'retailer')),
  event_type text not null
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
        'bulk_inquiry_submitted',
        'bulk_inquiry_status_updated',
        'contact_inquiry_submitted',
        'contact_inquiry_status_updated'
      )
    ),
  title text not null,
  body text not null,
  entity_type text
    check (
      entity_type is null
      or entity_type in (
        'order',
        'order_item',
        'farmer_profile',
        'bulk_inquiry',
        'contact_inquiry'
      )
    ),
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  dedupe_key text,
  is_read boolean not null default false,
  read_at timestamptz,
  email_status text not null default 'not_required'
    check (email_status in ('not_required', 'pending', 'sent', 'failed')),
  created_at timestamptz not null default pg_catalog.now(),
  constraint uq_notifications_recipient_dedupe unique (recipient_id, dedupe_key)
);

create index if not exists idx_notifications_recipient_created
  on public.notifications (recipient_id, created_at desc);

create index if not exists idx_notifications_recipient_unread
  on public.notifications (recipient_id, created_at desc)
  where is_read = false;

create index if not exists idx_notifications_email_pending
  on public.notifications (email_status, created_at)
  where email_status = 'pending';

-- ============================================================================
-- 2. CLIENT UPDATE GUARD TRIGGER (Read-State Only)
-- ============================================================================
create or replace function public.guard_notification_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if new.id is distinct from old.id
       or new.recipient_id is distinct from old.recipient_id
       or new.recipient_role is distinct from old.recipient_role
       or new.event_type is distinct from old.event_type
       or new.title is distinct from old.title
       or new.body is distinct from old.body
       or new.entity_type is distinct from old.entity_type
       or new.entity_id is distinct from old.entity_id
       or new.metadata is distinct from old.metadata
       or new.dedupe_key is distinct from old.dedupe_key
       or new.email_status is distinct from old.email_status
       or new.created_at is distinct from old.created_at then
      raise exception 'Notification content, recipient, and metadata fields cannot be modified.';
    end if;

    if new.is_read is distinct from old.is_read then
      if new.is_read then
        new.read_at := pg_catalog.now();
      else
        new.read_at := null;
      end if;
    else
      new.read_at := old.read_at;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.guard_notification_update() from public, anon, authenticated;

drop trigger if exists trg_notifications_guard_update on public.notifications;
create trigger trg_notifications_guard_update
  before update on public.notifications
  for each row
  execute function public.guard_notification_update();

-- ============================================================================
-- 3. INTERNAL NOTIFICATION HELPERS (`SECURITY DEFINER`, `set search_path = ''`)
-- ============================================================================
create or replace function public.resolve_profile_notification_role(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select p.role
      from public.profiles p
      where p.id = p_user_id
        and p.role in ('customer', 'farmer', 'restaurant', 'retailer')
    ),
    'customer'
  );
$$;

revoke all on function public.resolve_profile_notification_role(uuid) from public, anon, authenticated;

create or replace function public.insert_notification_safe(
  p_recipient_id uuid,
  p_recipient_role text,
  p_event_type text,
  p_title text,
  p_body text,
  p_entity_type text,
  p_entity_id uuid,
  p_metadata jsonb default '{}'::jsonb,
  p_dedupe_key text default null,
  p_email_status text default 'not_required'
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_recipient_id is null then
    return;
  end if;

  insert into public.notifications (
    recipient_id,
    recipient_role,
    event_type,
    title,
    body,
    entity_type,
    entity_id,
    metadata,
    dedupe_key,
    email_status
  )
  values (
    p_recipient_id,
    p_recipient_role,
    p_event_type,
    p_title,
    p_body,
    p_entity_type,
    p_entity_id,
    coalesce(p_metadata, '{}'::jsonb),
    p_dedupe_key,
    coalesce(p_email_status, 'not_required')
  )
  on conflict (recipient_id, dedupe_key) do nothing;
end;
$$;

revoke all on function public.insert_notification_safe(
  uuid, text, text, text, text, text, uuid, jsonb, text, text
) from public, anon, authenticated;

-- Resolves active admin accounts exclusively from server-managed `auth.users.raw_app_meta_data`.
create or replace function public.notify_admin_users(
  p_event_type text,
  p_title text,
  p_body text,
  p_entity_type text,
  p_entity_id uuid,
  p_metadata jsonb default '{}'::jsonb,
  p_dedupe_prefix text default null,
  p_email_status text default 'not_required'
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id uuid;
  v_dedupe text;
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
      p_email_status
    );
  end loop;
end;
$$;

revoke all on function public.notify_admin_users(
  text, text, text, text, uuid, jsonb, text, text
) from public, anon, authenticated;

-- ============================================================================
-- 4. EVENT TRIGGER FUNCTIONS
-- ============================================================================

-- A. Customer order confirmation (after `total_amount` is finalized) &
--    order status / cancellation notifications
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
    -- `create_checkout_order()` inserts with total_amount = 0 first and then
    -- updates total_amount once order items are totaled; direct inserts > 0 notify immediately.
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
        'not_required'
      );
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    -- Finalized checkout total from `create_checkout_order()`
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
        'not_required'
      );
    end if;

    -- Overall order status progression or cancellation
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
          'not_required'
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
          'not_required'
        );
      end if;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.trg_fn_notify_order_lifecycle() from public, anon, authenticated;

drop trigger if exists trg_orders_notify_lifecycle on public.orders;
create trigger trg_orders_notify_lifecycle
  after insert or update of status, total_amount on public.orders
  for each row
  execute function public.trg_fn_notify_order_lifecycle();

-- B. Consolidated farmer new-order & cancellation alerts + non-duplicating
--    partial multi-seller item status alerts for customers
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
    -- Consolidated alert: unique dedupe_key (`farmer_new_order:<order_id>:<farmer_id>`)
    -- ensures a farmer receives at most one notification per order regardless of item count.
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
        'not_required'
      );
    end if;

    return new;
  end if;

  if tg_op = 'UPDATE' and new.item_status is distinct from old.item_status then
    if new.item_status = 'cancelled' then
      -- Consolidated per-farmer cancellation alert; buyer receives single notification from `orders`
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
          'not_required'
        );
      end if;

      return new;
    end if;

    if new.item_status in ('packed', 'out-for-delivery', 'delivered') then
      -- Check whether parent `orders.status` is about to synchronize to this same stage.
      -- If all non-cancelled items have reached this stage, skip the item-level notification
      -- so `trg_orders_notify_lifecycle` emits a single deduplicated order notification.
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
          'not_required'
        );
      end if;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.trg_fn_notify_order_item_events() from public, anon, authenticated;

drop trigger if exists trg_order_items_notify_events on public.order_items;
create trigger trg_order_items_notify_events
  after insert or update of item_status on public.order_items
  for each row
  execute function public.trg_fn_notify_order_item_events();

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
      'not_required'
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
      'not_required'
    );
  end if;

  return new;
end;
$$;

revoke all on function public.trg_fn_notify_farmer_profile_events() from public, anon, authenticated;

drop trigger if exists trg_farmer_profiles_notify_events on public.farmer_profiles;
create trigger trg_farmer_profiles_notify_events
  after insert or update of verification_status on public.farmer_profiles
  for each row
  execute function public.trg_fn_notify_farmer_profile_events();

-- D. Bulk inquiry creation (admin alerts) & status change (submitter alert)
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
      'not_required'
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

drop trigger if exists trg_bulk_inquiries_notify_events on public.bulk_inquiries;
create trigger trg_bulk_inquiries_notify_events
  after insert or update of status on public.bulk_inquiries
  for each row
  execute function public.trg_fn_notify_bulk_inquiry_events();

-- E. Contact inquiry creation (admin alerts) & status change (submitter alert)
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
      'not_required'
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

drop trigger if exists trg_contact_inquiries_notify_events on public.contact_inquiries;
create trigger trg_contact_inquiries_notify_events
  after insert or update of status on public.contact_inquiries
  for each row
  execute function public.trg_fn_notify_contact_inquiry_events();

-- ============================================================================
-- 5. AUTHENTICATED READ-STATE CONVENIENCE RPCS
-- ============================================================================
create or replace function public.mark_notification_read(p_notification_id uuid)
returns public.notifications
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_updated public.notifications;
begin
  if v_uid is null then
    raise exception 'Authentication required to update notification read status.';
  end if;

  update public.notifications
  set
    is_read = true,
    read_at = coalesce(read_at, pg_catalog.now())
  where id = p_notification_id
    and recipient_id = v_uid
  returning * into v_updated;

  if not found then
    raise exception 'Notification not found or unauthorized.';
  end if;

  return v_updated;
end;
$$;

revoke all on function public.mark_notification_read(uuid) from public, anon;
grant execute on function public.mark_notification_read(uuid) to authenticated;

create or replace function public.mark_all_notifications_read()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_count integer;
begin
  if v_uid is null then
    raise exception 'Authentication required to update notification read status.';
  end if;

  update public.notifications
  set
    is_read = true,
    read_at = coalesce(read_at, pg_catalog.now())
  where recipient_id = v_uid
    and is_read = false;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.mark_all_notifications_read() from public, anon;
grant execute on function public.mark_all_notifications_read() to authenticated;

-- ============================================================================
-- 6. LEAST-PRIVILEGE TABLE GRANTS & ROW-LEVEL SECURITY
-- ============================================================================
alter table public.notifications enable row level security;

revoke all privileges on table public.notifications from public, anon, authenticated;

grant select on table public.notifications to authenticated;
grant update (is_read) on table public.notifications to authenticated;
grant all privileges on table public.notifications to service_role;

drop policy if exists "notifications_select_own" on public.notifications;
create policy "notifications_select_own"
  on public.notifications for select
  to authenticated
  using ((select auth.uid()) = recipient_id);

drop policy if exists "notifications_update_own" on public.notifications;
create policy "notifications_update_own"
  on public.notifications for update
  to authenticated
  using ((select auth.uid()) = recipient_id)
  with check ((select auth.uid()) = recipient_id);

-- ============================================================================
-- 7. SUPABASE REALTIME PUBLICATION (RLS-ENFORCED)
-- ============================================================================
do $$
begin
  if exists (
    select 1
    from pg_catalog.pg_publication
    where pubname = 'supabase_realtime'
  ) then
    if not exists (
      select 1
      from pg_catalog.pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'notifications'
    ) then
      execute 'alter publication supabase_realtime add table public.notifications';
    end if;
  end if;
end;
$$;
