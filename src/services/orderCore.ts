import type { SupabaseClient } from '@supabase/supabase-js'
import {
  buildCreateCheckoutOrderRpcArgs,
  type BuyerOrderRecord,
  type CheckoutOrderSubmissionInput,
  type FarmerIncomingOrderGroup,
  type FarmerNextFulfillmentStatus,
  groupFarmerOrderItemsByOrder,
  isValidUuid,
  mapSupabaseOrdersToBuyerOrders,
  type SupabaseOrderItemRow,
  type SupabaseOrderRow,
} from './orderUtils.ts'

export type {
  BuyerOrderRecord,
  CheckoutOrderSubmissionInput,
  FarmerIncomingOrderGroup,
  FarmerNextFulfillmentStatus,
  SupabaseOrderItemRow,
  SupabaseOrderRow,
}

const ORDER_COLUMNS =
  'id, order_number, buyer_id, delivery_address_id, buyer_name, buyer_phone, buyer_segment, delivery_address_snapshot, eta_label, status, payment_method, payment_status, currency, paid_at, total_amount, notes, created_at, updated_at'

const ORDER_ITEM_COLUMNS =
  'id, order_id, product_id, farmer_id, product_name_snapshot, farmer_name_snapshot, image_url_snapshot, quantity_kg, unit_price_per_kg, pricing_tier, line_total, item_status, created_at, updated_at'

export function createOrderService(
  client: Pick<SupabaseClient, 'from' | 'rpc'>,
) {
  return {
    /**
     * Submits a transactional checkout order exclusively via the `create_checkout_order`
     * RPC. Returns the created order UUID from PostgreSQL.
     */
    async createCheckoutOrder(
      input: CheckoutOrderSubmissionInput,
    ): Promise<string> {
      const rpcArgs = buildCreateCheckoutOrderRpcArgs(input)

      const { data, error } = await client.rpc(
        'create_checkout_order',
        rpcArgs,
      )

      if (error) {
        throw new Error(error.message)
      }

      if (typeof data !== 'string' || !data.trim()) {
        throw new Error('Unexpected empty order ID returned from checkout RPC.')
      }

      return data
    },

    /**
     * Fetches orders and immutable order line snapshots belonging to the signed-in buyer.
     */
    async fetchBuyerOrders(buyerId: string): Promise<BuyerOrderRecord[]> {
      if (!isValidUuid(buyerId)) {
        throw new Error('Valid buyer session is required to load orders.')
      }

      const { data: orderData, error: ordersError } = await client
        .from('orders')
        .select(ORDER_COLUMNS)
        .eq('buyer_id', buyerId)
        .order('created_at', { ascending: false })

      if (ordersError) {
        throw new Error(ordersError.message)
      }

      const orderRows = (orderData ?? []) as SupabaseOrderRow[]
      if (orderRows.length === 0) {
        return []
      }

      const orderIds = orderRows.map((o) => o.id)
      const { data: itemData, error: itemsError } = await client
        .from('order_items')
        .select(ORDER_ITEM_COLUMNS)
        .in('order_id', orderIds)
        .order('created_at', { ascending: true })

      if (itemsError) {
        throw new Error(itemsError.message)
      }

      return mapSupabaseOrdersToBuyerOrders(
        orderRows,
        (itemData ?? []) as SupabaseOrderItemRow[],
      )
    },

    /**
     * Cancels a confirmed buyer order via `buyer_cancel_order` RPC, restoring stock atomically.
     */
    async cancelBuyerOrder(orderId: string): Promise<SupabaseOrderRow> {
      if (!isValidUuid(orderId)) {
        throw new Error('A valid order ID is required to cancel an order.')
      }

      const { data, error } = await client.rpc('buyer_cancel_order', {
        p_order_id: orderId,
      })

      if (error) {
        throw new Error(error.message)
      }

      const row = (Array.isArray(data) ? data[0] : data) as SupabaseOrderRow | null
      if (!row) {
        throw new Error('Order could not be loaded after cancellation.')
      }

      return row
    },

    /**
     * Fetches incoming order items strictly owned by the signed-in farmer (`farmer_id`),
     * paired with parent delivery/buyer metadata accessible via RLS.
     */
    async fetchFarmerIncomingOrders(
      farmerProfileId: string,
    ): Promise<FarmerIncomingOrderGroup[]> {
      if (!isValidUuid(farmerProfileId)) {
        throw new Error('A valid farmer profile ID is required to load incoming orders.')
      }

      const { data: itemData, error: itemsError } = await client
        .from('order_items')
        .select(ORDER_ITEM_COLUMNS)
        .eq('farmer_id', farmerProfileId)
        .order('created_at', { ascending: false })

      if (itemsError) {
        throw new Error(itemsError.message)
      }

      const farmerItems = (itemData ?? []) as SupabaseOrderItemRow[]
      if (farmerItems.length === 0) {
        return []
      }

      const orderIds = Array.from(new Set(farmerItems.map((item) => item.order_id)))
      const { data: orderData, error: ordersError } = await client
        .from('orders')
        .select(ORDER_COLUMNS)
        .in('id', orderIds)
        .order('created_at', { ascending: false })

      if (ordersError) {
        throw new Error(ordersError.message)
      }

      return groupFarmerOrderItemsByOrder(
        farmerItems,
        (orderData ?? []) as SupabaseOrderRow[],
      )
    },

    /**
     * Advances fulfillment of one farmer-owned `order_items` row via the hardened
     * `farmer_update_order_item_status` RPC (`packed -> out-for-delivery -> delivered`).
     */
    async updateFarmerOrderItemStatus(
      orderItemId: string,
      nextStatus: FarmerNextFulfillmentStatus,
    ): Promise<SupabaseOrderItemRow> {
      if (!isValidUuid(orderItemId)) {
        throw new Error('A valid order item ID is required.')
      }

      const { data, error } = await client.rpc(
        'farmer_update_order_item_status',
        {
          p_order_item_id: orderItemId,
          p_next_status: nextStatus,
        },
      )

      if (error) {
        throw new Error(error.message)
      }

      const row = (Array.isArray(data) ? data[0] : data) as SupabaseOrderItemRow | null
      if (!row) {
        throw new Error('Updated order item could not be returned.')
      }

      return row
    },
  }
}
