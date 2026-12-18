-- ============================================================================
-- FASALYA ("From Farmers to Every Home.")
-- Phase 8.1: Cash on Delivery (COD) Payment Support
-- Migration: 0004_fasalya_payments.sql
--
-- Security & Backward-Compatibility Summary:
-- 1. COD-Only Payment Columns on `public.orders`:
--    Adds `payment_method` (constrained strictly to `'cod'`), `payment_status`
--    (constrained strictly to `'pending' | 'paid'`), `currency` (`'INR'`), and
--    `paid_at` (`timestamptz`) with safe defaults so all existing and newly
--    checked-out orders initialize automatically to `status = 'confirmed'`,
--    `payment_method = 'cod'`, `payment_status = 'pending'`, and `currency = 'INR'`.
-- 2. Preserves All Phase 1–7.5 Features & RLS:
--    - `public.create_checkout_order(...)` keeps its exact 8-parameter
--      signature and behavior unchanged.
--    - `public.orders` and `public.order_items` remain `SELECT`-only to
--      `authenticated` (`orders_select_buyer_or_involved_farmer`,
--      `order_items_select_buyer_or_farmer`); clients can never directly tamper
--      with `payment_method`, `payment_status`, or `paid_at`.
--    - Existing `0002`/`0003` notification triggers remain completely intact.
-- 3. Automatic COD Collection on Final Delivery:
--    Updates `public.farmer_update_order_item_status()` (preserving its exact
--    signature, grants, lock hierarchy `orders -> order_items -> products`,
--    and transition checks) so when all non-cancelled items of an order reach
--    `'delivered'`, `orders.payment_status` becomes `'paid'` and `paid_at`
--    is stamped server-side.
-- ============================================================================

-- ============================================================================
-- 1. ADD COD-ONLY PAYMENT COLUMNS & CONSTRAINTS ON `public.orders`
-- ============================================================================
alter table public.orders
  add column if not exists payment_method text not null default 'cod',
  add column if not exists payment_status text not null default 'pending',
  add column if not exists currency text not null default 'INR',
  add column if not exists paid_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint c
    join pg_catalog.pg_class t on t.oid = c.conrelid
    join pg_catalog.pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public' and t.relname = 'orders' and c.conname = 'orders_payment_method_check'
  ) then
    alter table public.orders
      add constraint orders_payment_method_check
        check (payment_method = 'cod');
  end if;

  if not exists (
    select 1 from pg_catalog.pg_constraint c
    join pg_catalog.pg_class t on t.oid = c.conrelid
    join pg_catalog.pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public' and t.relname = 'orders' and c.conname = 'orders_payment_status_check'
  ) then
    alter table public.orders
      add constraint orders_payment_status_check
        check (payment_status in ('pending', 'paid'));
  end if;

  if not exists (
    select 1 from pg_catalog.pg_constraint c
    join pg_catalog.pg_class t on t.oid = c.conrelid
    join pg_catalog.pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public' and t.relname = 'orders' and c.conname = 'orders_currency_check'
  ) then
    alter table public.orders
      add constraint orders_currency_check
        check (currency = 'INR');
  end if;
end;
$$;

-- Sync any historically delivered orders cleanly to paid COD status if still pending
update public.orders
set
  payment_status = 'paid',
  paid_at = coalesce(paid_at, updated_at, created_at)
where status = 'delivered'
  and payment_method = 'cod'
  and payment_status = 'pending';

-- ============================================================================
-- 2. UPDATE `farmer_update_order_item_status()` TO MARK COD `paid` ON DELIVERY
-- ============================================================================
create or replace function public.farmer_update_order_item_status(
  p_order_item_id uuid,
  p_next_status text
)
returns public.order_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_farmer_id uuid := public.current_farmer_profile_id();
  v_target_order_id uuid;
  v_order public.orders%rowtype;
  v_item public.order_items%rowtype;
  v_derived_order_status text;
  v_now timestamptz := pg_catalog.now();
begin
  if v_farmer_id is null then
    raise exception 'Only registered farmers can update item fulfillment status.';
  end if;

  if p_next_status not in ('packed', 'out-for-delivery', 'delivered') then
    raise exception 'Invalid target fulfillment status: %.', p_next_status;
  end if;

  -- Lookup parent order_id first without taking an out-of-order lock
  select oi.order_id into v_target_order_id
  from public.order_items oi
  where oi.id = p_order_item_id
    and oi.farmer_id = v_farmer_id;

  if not found then
    raise exception 'Order item not found or does not belong to your farm.';
  end if;

  -- Step 1: Lock parent order row FIRST (consistent lock hierarchy)
  select * into v_order
  from public.orders o
  where o.id = v_target_order_id
  for update;

  if not found then
    raise exception 'Parent order not found.';
  end if;

  -- Recheck parent order status after acquiring lock
  if v_order.status = 'cancelled' then
    raise exception 'Cannot update fulfillment because this order has been cancelled.';
  end if;

  -- Step 2: Lock all order_items for this order deterministically by id
  perform 1
  from public.order_items oi
  where oi.order_id = v_order.id
  order by oi.id
  for update;

  -- Re-fetch target item after locks are held
  select * into v_item
  from public.order_items oi
  where oi.id = p_order_item_id
    and oi.farmer_id = v_farmer_id;

  if not found then
    raise exception 'Order item not found or unauthorized.';
  end if;

  if v_item.item_status = 'cancelled' then
    raise exception 'Cannot update a cancelled order item.';
  end if;

  if not (
    (v_item.item_status = 'confirmed' and p_next_status = 'packed')
    or (v_item.item_status = 'packed' and p_next_status = 'out-for-delivery')
    or (v_item.item_status = 'out-for-delivery' and p_next_status = 'delivered')
  ) then
    raise exception 'Invalid status transition from % to %.', v_item.item_status, p_next_status;
  end if;

  update public.order_items
  set item_status = p_next_status
  where id = v_item.id
  returning * into v_item;

  -- Synchronize parent order status from all non-cancelled items,
  -- and mark COD payment as `paid` once the entire order reaches `delivered`.
  select
    case
      when pg_catalog.bool_and(oi.item_status = 'delivered') then 'delivered'
      when pg_catalog.bool_and(oi.item_status in ('out-for-delivery', 'delivered')) then 'out-for-delivery'
      when pg_catalog.bool_and(oi.item_status in ('packed', 'out-for-delivery', 'delivered')) then 'packed'
      else 'confirmed'
    end
  into v_derived_order_status
  from public.order_items oi
  where oi.order_id = v_order.id
    and oi.item_status <> 'cancelled';

  if v_derived_order_status is not null then
    update public.orders
    set
      status = v_derived_order_status,
      payment_status = case
        when v_derived_order_status = 'delivered'
         and payment_method = 'cod'
         and payment_status = 'pending'
          then 'paid'
        else payment_status
      end,
      paid_at = case
        when v_derived_order_status = 'delivered'
         and payment_method = 'cod'
         and paid_at is null
          then v_now
        else paid_at
      end
    where id = v_order.id
      and status <> 'cancelled';
  end if;

  return v_item;
end;
$$;

revoke all on function public.farmer_update_order_item_status(uuid, text) from public, anon;
grant execute on function public.farmer_update_order_item_status(uuid, text) to authenticated;
