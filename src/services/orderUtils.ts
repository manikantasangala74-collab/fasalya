import type {
  AccountRole,
  BuyerSegment,
  CartItem,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Product,
} from '../types/marketplace.ts'

export type DbOrderStatus = OrderStatus | 'cancelled'
export type PricingTier = 'retail' | 'wholesale'
export type FarmerNextFulfillmentStatus = 'packed' | 'out-for-delivery' | 'delivered'

export interface SupabaseOrderRow {
  id: string
  order_number: string
  buyer_id: string
  delivery_address_id: string | null
  buyer_name: string
  buyer_phone: string | null
  buyer_segment: string
  delivery_address_snapshot: string
  eta_label: string | null
  status: string
  payment_method?: string | null
  payment_status?: string | null
  currency?: string | null
  paid_at?: string | null
  total_amount: number | string
  notes: string | null
  created_at: string
  updated_at?: string
}

export interface SupabaseOrderItemRow {
  id: string
  order_id: string
  product_id: string | null
  farmer_id: string
  product_name_snapshot: string
  farmer_name_snapshot: string
  image_url_snapshot: string | null
  quantity_kg: number
  unit_price_per_kg: number | string
  pricing_tier: string
  line_total: number | string
  item_status: string
  created_at: string
  updated_at?: string
}

export interface BuyerOrderItem {
  id: string
  orderId: string
  productId: string | null
  farmerId: string
  productName: string
  farmerName: string
  imageUrl: string
  quantityKg: number
  unitPricePerKg: number
  pricingTier: PricingTier
  lineTotal: number
  itemStatus: DbOrderStatus
}

export interface BuyerOrderRecord {
  id: string
  orderNumber: string
  buyerId: string
  deliveryAddressId: string | null
  buyerName: string
  buyerPhone: string
  buyerSegment: BuyerSegment
  deliveryAddressSnapshot: string
  etaLabel: string
  status: DbOrderStatus
  paymentMethod: PaymentMethod
  paymentStatus: PaymentStatus
  currency: string
  paidAt: string | null
  totalAmount: number
  notes: string
  createdAt: string
  items: BuyerOrderItem[]
}

export interface FarmerIncomingOrderItem {
  id: string
  orderId: string
  productId: string | null
  productName: string
  imageUrl: string
  quantityKg: number
  unitPricePerKg: number
  pricingTier: PricingTier
  lineTotal: number
  itemStatus: DbOrderStatus
  createdAt: string
}

export interface FarmerIncomingOrderGroup {
  orderId: string
  orderNumber: string
  buyerName: string
  buyerPhone: string
  buyerSegment: BuyerSegment
  deliveryAddressSnapshot: string
  etaLabel: string
  orderStatus: DbOrderStatus
  paymentMethod: PaymentMethod
  paymentStatus: PaymentStatus
  currency: string
  paidAt: string | null
  notes: string
  createdAt: string
  farmerSubtotal: number
  items: FarmerIncomingOrderItem[]
}

export interface CheckoutOrderSubmissionInput {
  items: CartItem[]
  accountRole: AccountRole
  isBusinessVerified?: boolean
  requestedSegment?: BuyerSegment
  buyerName: string
  buyerPhone?: string | null
  deliveryAddressId?: string | null
  deliveryAddressSnapshot?: string | null
  etaLabel?: string | null
  notes?: string | null
}

export interface CheckoutRpcItemPayload {
  product_id: string
  quantity_kg: number
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isValidUuid(value: string | null | undefined): boolean {
  return Boolean(value && UUID_REGEX.test(value.trim()))
}

export function normalizeDbOrderStatus(value: unknown): DbOrderStatus {
  if (
    value === 'confirmed' ||
    value === 'packed' ||
    value === 'out-for-delivery' ||
    value === 'delivered' ||
    value === 'cancelled'
  ) {
    return value
  }
  return 'confirmed'
}

export function normalizeBuyerSegment(value: unknown): BuyerSegment {
  if (value === 'horeca' || value === 'retailer') return value
  return 'household'
}

export function normalizePaymentMethod(_value?: unknown): PaymentMethod {
  void _value
  return 'cod'
}

export function normalizePaymentStatus(value: unknown): PaymentStatus {
  return value === 'paid' ? 'paid' : 'pending'
}

export function isSamplePreviewProduct(
  product: Pick<Product, 'id' | 'isSamplePreview'>,
): boolean {
  return !isValidUuid(product.id) || product.isSamplePreview === true
}

export function partitionCartItemsForLiveCheckout(items: CartItem[]): {
  liveItems: CartItem[]
  sampleItems: CartItem[]
} {
  const liveItems: CartItem[] = []
  const sampleItems: CartItem[] = []
  for (const item of items) {
    if (isSamplePreviewProduct(item.product)) {
      sampleItems.push(item)
    } else {
      liveItems.push(item)
    }
  }
  return { liveItems, sampleItems }
}

export function stripSampleCartItems(items: CartItem[]): {
  remaining: CartItem[]
  removedCount: number
} {
  const { liveItems, sampleItems } = partitionCartItemsForLiveCheckout(items)
  return {
    remaining: liveItems,
    removedCount: sampleItems.length,
  }
}

export function getPermittedSegmentsForRole(
  role: AccountRole,
  isBusinessVerified = false,
): BuyerSegment[] {
  if (!isBusinessVerified) {
    return ['household']
  }
  if (role === 'restaurant') return ['horeca', 'household']
  if (role === 'retailer') return ['retailer', 'household']
  return ['household']
}

export function resolveEffectiveBuyerSegment(
  role: AccountRole,
  requestedSegment?: BuyerSegment,
  isBusinessVerified = false,
): BuyerSegment {
  const permitted = getPermittedSegmentsForRole(role, isBusinessVerified)
  if (requestedSegment && permitted.includes(requestedSegment)) {
    return requestedSegment
  }
  return permitted[0]
}

/**
 * Mirrors `create_checkout_order` pricing rules:
 * only `'horeca'` and `'retailer'` receive `bulkPricePerKg` at `minBulkKg`+;
 * `'household'` customers and personal `'farmer'` orders always pay `pricePerKg`.
 */
export function getEffectiveUnitPriceForSegment(
  product: Pick<Product, 'pricePerKg' | 'bulkPricePerKg' | 'minBulkKg'>,
  quantityKg: number,
  effectiveSegment: BuyerSegment,
): { unitPrice: number; pricingTier: PricingTier } {
  if (
    (effectiveSegment === 'horeca' || effectiveSegment === 'retailer') &&
    quantityKg >= product.minBulkKg
  ) {
    return { unitPrice: product.bulkPricePerKg, pricingTier: 'wholesale' }
  }
  return { unitPrice: product.pricePerKg, pricingTier: 'retail' }
}

export function calculateSegmentCartSubtotal(
  items: CartItem[],
  effectiveSegment: BuyerSegment,
): number {
  return items.reduce((sum, item) => {
    const { unitPrice } = getEffectiveUnitPriceForSegment(
      item.product,
      item.quantityKg,
      effectiveSegment,
    )
    return sum + unitPrice * item.quantityKg
  }, 0)
}

export function calculateSegmentCartSavings(
  items: CartItem[],
  effectiveSegment: BuyerSegment,
): number {
  const mrpTotal = items.reduce(
    (sum, item) => sum + item.product.mrpPerKg * item.quantityKg,
    0,
  )
  const subtotal = calculateSegmentCartSubtotal(items, effectiveSegment)
  return Math.max(0, Number((mrpTotal - subtotal).toFixed(2)))
}

export function getNextFarmerFulfillmentStatus(
  currentStatus: DbOrderStatus,
): FarmerNextFulfillmentStatus | null {
  if (currentStatus === 'confirmed') return 'packed'
  if (currentStatus === 'packed') return 'out-for-delivery'
  if (currentStatus === 'out-for-delivery') return 'delivered'
  return null
}

export function isValidFarmerStatusTransition(
  currentStatus: DbOrderStatus,
  nextStatus: FarmerNextFulfillmentStatus,
): boolean {
  return getNextFarmerFulfillmentStatus(currentStatus) === nextStatus
}

export function validateCheckoutItemsAndConsolidate(
  items: CartItem[],
): CheckoutRpcItemPayload[] {
  if (!items || items.length === 0) {
    throw new Error('Your cart is empty. Add produce before checking out.')
  }

  const consolidated = new Map<
    string,
    { product: Product; quantityKg: number }
  >()

  for (const item of items) {
    if (isSamplePreviewProduct(item.product)) {
      throw new Error(
        `"${item.product.name}" is a sample preview item and cannot be checked out as a live database order.`,
      )
    }
    if (item.product.isActive === false) {
      throw new Error(`Product "${item.product.name}" is no longer active.`)
    }
    if (item.product.farmerVerified === false) {
      throw new Error(`Seller for "${item.product.name}" is not verified yet.`)
    }
    if (
      item.product.availability === 'out-of-stock' ||
      item.product.stockKg <= 0
    ) {
      throw new Error(`"${item.product.name}" is currently out of stock.`)
    }

    const intQty = Math.floor(item.quantityKg)
    if (!Number.isFinite(intQty) || intQty <= 0) {
      throw new Error(`Quantity for "${item.product.name}" must be at least 1.`)
    }

    const existing = consolidated.get(item.product.id)
    const nextQty = (existing?.quantityKg ?? 0) + intQty
    if (nextQty > item.product.stockKg) {
      throw new Error(
        `Insufficient stock for "${item.product.name}": requested ${nextQty}, available ${item.product.stockKg}.`,
      )
    }

    consolidated.set(item.product.id, {
      product: item.product,
      quantityKg: nextQty,
    })
  }

  return Array.from(consolidated.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([productId, entry]) => ({
      product_id: productId,
      quantity_kg: entry.quantityKg,
    }))
}

/**
 * Builds RPC arguments containing only item IDs, quantities, segment, and buyer address
 * details—never prices or totals, which remain computed authoritatively in Postgres.
 */
export function buildCreateCheckoutOrderRpcArgs(
  input: CheckoutOrderSubmissionInput,
) {
  if (!input.buyerName.trim()) {
    throw new Error('Recipient or business contact name is required.')
  }

  const hasAddressId = Boolean(input.deliveryAddressId?.trim())
  if (hasAddressId && !isValidUuid(input.deliveryAddressId)) {
    throw new Error('Invalid saved delivery address selection.')
  }
  if (!hasAddressId && !(input.deliveryAddressSnapshot ?? '').trim()) {
    throw new Error('A delivery address is required to place an order.')
  }

  const pItems = validateCheckoutItemsAndConsolidate(input.items)
  const effectiveSegment = resolveEffectiveBuyerSegment(
    input.accountRole,
    input.requestedSegment,
    Boolean(input.isBusinessVerified),
  )

  return {
    p_items: pItems,
    p_buyer_name: input.buyerName.trim(),
    p_buyer_phone: (input.buyerPhone ?? '').trim() || null,
    p_buyer_segment: effectiveSegment,
    p_delivery_address_id: hasAddressId ? input.deliveryAddressId!.trim() : null,
    p_delivery_address_snapshot: hasAddressId
      ? null
      : (input.deliveryAddressSnapshot ?? '').trim(),
    p_eta_label: (input.etaLabel ?? '').trim() || null,
    p_notes: (input.notes ?? '').trim() || null,
  }
}

export function mapOrderItemRowToBuyerItem(
  row: SupabaseOrderItemRow,
): BuyerOrderItem {
  return {
    id: row.id,
    orderId: row.order_id,
    productId: row.product_id,
    farmerId: row.farmer_id,
    productName: row.product_name_snapshot,
    farmerName: row.farmer_name_snapshot,
    imageUrl: row.image_url_snapshot ?? '',
    quantityKg: Number(row.quantity_kg) || 0,
    unitPricePerKg: Number(row.unit_price_per_kg) || 0,
    pricingTier: row.pricing_tier === 'wholesale' ? 'wholesale' : 'retail',
    lineTotal: Number(row.line_total) || 0,
    itemStatus: normalizeDbOrderStatus(row.item_status),
  }
}

export function mapSupabaseOrdersToBuyerOrders(
  orderRows: SupabaseOrderRow[],
  itemRows: SupabaseOrderItemRow[],
): BuyerOrderRecord[] {
  const itemsByOrder = new Map<string, BuyerOrderItem[]>()
  for (const row of itemRows) {
    const mapped = mapOrderItemRowToBuyerItem(row)
    const bucket = itemsByOrder.get(row.order_id) ?? []
    bucket.push(mapped)
    itemsByOrder.set(row.order_id, bucket)
  }

  return orderRows.map((order) => ({
    id: order.id,
    orderNumber: order.order_number,
    buyerId: order.buyer_id,
    deliveryAddressId: order.delivery_address_id,
    buyerName: order.buyer_name,
    buyerPhone: order.buyer_phone ?? '',
    buyerSegment: normalizeBuyerSegment(order.buyer_segment),
    deliveryAddressSnapshot: order.delivery_address_snapshot,
    etaLabel: order.eta_label ?? '',
    status: normalizeDbOrderStatus(order.status),
    paymentMethod: normalizePaymentMethod(order.payment_method),
    paymentStatus: normalizePaymentStatus(order.payment_status),
    currency:
      typeof order.currency === 'string' && order.currency.trim()
        ? order.currency.trim().toUpperCase()
        : 'INR',
    paidAt:
      typeof order.paid_at === 'string' && order.paid_at.trim()
        ? order.paid_at
        : null,
    totalAmount: Number(order.total_amount) || 0,
    notes: order.notes ?? '',
    createdAt: order.created_at,
    items: itemsByOrder.get(order.id) ?? [],
  }))
}

export function groupFarmerOrderItemsByOrder(
  farmerItemRows: SupabaseOrderItemRow[],
  parentOrderRows: SupabaseOrderRow[],
): FarmerIncomingOrderGroup[] {
  const orderMap = new Map<string, SupabaseOrderRow>()
  for (const order of parentOrderRows) {
    orderMap.set(order.id, order)
  }

  const groupMap = new Map<string, FarmerIncomingOrderGroup>()

  for (const itemRow of farmerItemRows) {
    const parent = orderMap.get(itemRow.order_id)
    if (!parent) continue

    const mappedItem: FarmerIncomingOrderItem = {
      id: itemRow.id,
      orderId: itemRow.order_id,
      productId: itemRow.product_id,
      productName: itemRow.product_name_snapshot,
      imageUrl: itemRow.image_url_snapshot ?? '',
      quantityKg: Number(itemRow.quantity_kg) || 0,
      unitPricePerKg: Number(itemRow.unit_price_per_kg) || 0,
      pricingTier: itemRow.pricing_tier === 'wholesale' ? 'wholesale' : 'retail',
      lineTotal: Number(itemRow.line_total) || 0,
      itemStatus: normalizeDbOrderStatus(itemRow.item_status),
      createdAt: itemRow.created_at,
    }

    const existing = groupMap.get(parent.id)
    if (existing) {
      existing.items.push(mappedItem)
      if (mappedItem.itemStatus !== 'cancelled') {
        existing.farmerSubtotal = Number(
          (existing.farmerSubtotal + mappedItem.lineTotal).toFixed(2),
        )
      }
    } else {
      groupMap.set(parent.id, {
        orderId: parent.id,
        orderNumber: parent.order_number,
        buyerName: parent.buyer_name,
        buyerPhone: parent.buyer_phone ?? '',
        buyerSegment: normalizeBuyerSegment(parent.buyer_segment),
        deliveryAddressSnapshot: parent.delivery_address_snapshot,
        etaLabel: parent.eta_label ?? '',
        orderStatus: normalizeDbOrderStatus(parent.status),
        paymentMethod: normalizePaymentMethod(parent.payment_method),
        paymentStatus: normalizePaymentStatus(parent.payment_status),
        currency:
          typeof parent.currency === 'string' && parent.currency.trim()
            ? parent.currency.trim().toUpperCase()
            : 'INR',
        paidAt:
          typeof parent.paid_at === 'string' && parent.paid_at.trim()
            ? parent.paid_at
            : null,
        notes: parent.notes ?? '',
        createdAt: parent.created_at,
        farmerSubtotal:
          mappedItem.itemStatus === 'cancelled' ? 0 : mappedItem.lineTotal,
        items: [mappedItem],
      })
    }
  }

  return Array.from(groupMap.values()).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  )
}

/**
 * Calculates realized farmer earnings strictly from delivered or COD-paid orders/items,
 * excluding pending COD orders and cancelled items/orders.
 */
export function calculateRealizedFarmerEarnings(
  incomingOrders: FarmerIncomingOrderGroup[],
): number {
  const total = incomingOrders.reduce((sum, group) => {
    if (group.orderStatus === 'cancelled') return sum

    if (group.paymentStatus === 'paid') {
      const paidItemsTotal = group.items.reduce(
        (acc, item) => (item.itemStatus === 'cancelled' ? acc : acc + item.lineTotal),
        0,
      )
      return sum + (group.items.length > 0 ? paidItemsTotal : group.farmerSubtotal)
    }

    const deliveredItemsTotal = group.items.reduce(
      (acc, item) => (item.itemStatus === 'delivered' ? acc + item.lineTotal : acc),
      0,
    )
    return sum + deliveredItemsTotal
  }, 0)

  return Number(total.toFixed(2))
}
