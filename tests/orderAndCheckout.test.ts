import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it } from 'node:test'
import { EN_TRANSLATIONS } from '../src/i18n/en.ts'
import { HI_TRANSLATIONS } from '../src/i18n/hi.ts'
import { KN_TRANSLATIONS } from '../src/i18n/kn.ts'
import { TE_TRANSLATIONS } from '../src/i18n/te.ts'
import { createDeliveryAddressService } from '../src/services/deliveryAddressCore.ts'
import {
  buildDeliveryAddressPayload,
  formatDeliveryAddressSnapshot,
  isValidPincode,
  validateDeliveryAddressInput,
  type SupabaseDeliveryAddressRow,
} from '../src/services/deliveryAddressUtils.ts'
import { createOrderService } from '../src/services/orderCore.ts'
import {
  buildCreateCheckoutOrderRpcArgs,
  calculateSegmentCartSavings,
  calculateSegmentCartSubtotal,
  getEffectiveUnitPriceForSegment,
  getNextFarmerFulfillmentStatus,
  getPermittedSegmentsForRole,
  groupFarmerOrderItemsByOrder,
  isSamplePreviewProduct,
  normalizePaymentMethod,
  normalizePaymentStatus,
  partitionCartItemsForLiveCheckout,
  resolveEffectiveBuyerSegment,
  stripSampleCartItems,
  validateCheckoutItemsAndConsolidate,
  type SupabaseOrderItemRow,
  type SupabaseOrderRow,
} from '../src/services/orderUtils.ts'
import type { CartItem, Product } from '../src/types/marketplace.ts'

const SAMPLE_DB_PRODUCT_A: Product = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Vine Tomatoes',
  category: 'vegetables',
  pricePerKg: 48,
  mrpPerKg: 60,
  bulkPricePerKg: 36,
  minBulkKg: 10,
  unit: 'kg',
  unitLabel: '1 kg',
  farmerId: 'fp-1',
  farmerName: 'Ramesh Patil',
  farmName: 'Godavari Fresh',
  farmerVerified: true,
  location: 'Nashik, MH',
  availability: 'in-stock',
  stockKg: 35,
  harvestWindow: 'Morning Pick',
  grade: 'Grade A',
  description: 'Fresh harvest',
  image: 'https://example.com/tomatoes.jpg',
  imageAlt: 'Vine Tomatoes',
  isActive: true,
}

const SAMPLE_DB_PRODUCT_B: Product = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Alphonso Mangoes',
  category: 'fruits',
  pricePerKg: 220,
  mrpPerKg: 260,
  bulkPricePerKg: 185,
  minBulkKg: 5,
  unit: 'kg',
  unitLabel: '1 kg',
  farmerId: 'fp-2',
  farmerName: 'Vikram Sawant',
  farmName: 'Konkan Orchards',
  farmerVerified: true,
  location: 'Ratnagiri, MH',
  availability: 'limited',
  stockKg: 12,
  harvestWindow: 'Dawn Pick',
  grade: 'Premium',
  description: 'Naturally ripened',
  image: 'https://example.com/mangoes.jpg',
  imageAlt: 'Alphonso Mangoes',
  isActive: true,
}

describe('Delivery Address Service & Validation', () => {
  it('validates required address fields, phone digits, and 6-digit PIN codes', () => {
    assert.equal(isValidPincode('411045'), true)
    assert.equal(isValidPincode('41104'), false)
    assert.equal(isValidPincode('4110456'), false)
    assert.equal(isValidPincode('41104A'), false)

    assert.equal(
      validateDeliveryAddressInput({
        recipientName: '',
        phone: '+91 9876543210',
        addressLine: 'Flat 12',
        area: 'Baner',
        city: 'Pune',
        pincode: '411045',
      }),
      'required',
    )

    assert.equal(
      validateDeliveryAddressInput({
        recipientName: 'Priya',
        phone: '12345',
        addressLine: 'Flat 12',
        area: 'Baner',
        city: 'Pune',
        pincode: '411045',
      }),
      'phone',
    )

    assert.equal(
      validateDeliveryAddressInput({
        recipientName: 'Priya',
        phone: '+91 9876543210',
        addressLine: 'Flat 12',
        area: 'Baner',
        city: 'Pune',
        pincode: '4110',
      }),
      'pincode',
    )

    const payload = buildDeliveryAddressPayload('user-uuid-1', {
      label: 'Home',
      recipientName: 'Priya Nair',
      phone: '+91 98765 43210',
      addressLine: '402 Green Valley',
      area: 'Baner',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411045',
      isDefault: true,
    })

    assert.equal(payload.user_id, 'user-uuid-1')
    assert.equal(payload.pincode, '411045')
    assert.equal(payload.is_default, true)
  })

  it('supports listing, creating default, updating, setting default, and deleting addresses', async () => {
    const ops: Array<{ action: string; filters: Record<string, unknown>; payload?: unknown }> = []

    const sampleRow: SupabaseDeliveryAddressRow = {
      id: 'addr-1',
      user_id: 'uid-1',
      label: 'Home',
      recipient_name: 'Priya Nair',
      phone: '+91 9876543210',
      address_line: '402 Green Valley',
      area: 'Baner',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411045',
      hub_name: 'Wakad Hub',
      estimated_eta_minutes: 18,
      is_default: true,
      created_at: '2026-12-03T10:00:00Z',
      updated_at: '2026-12-03T10:00:00Z',
    }

    const client = {
      from(table: string) {
        assert.equal(table, 'delivery_addresses')
        const state: { action: string; payload?: unknown; filters: Record<string, unknown> } = {
          action: 'select',
          filters: {},
        }
        const chain = {
          select() {
            return chain
          },
          insert(payload: unknown) {
            state.action = 'insert'
            state.payload = payload
            return chain
          },
          update(payload: unknown) {
            state.action = 'update'
            state.payload = payload
            return chain
          },
          delete() {
            state.action = 'delete'
            return chain
          },
          eq(col: string, val: unknown) {
            state.filters[col] = val
            return chain
          },
          order() {
            return chain
          },
          single() {
            ops.push({ ...state, filters: { ...state.filters } })
            return Promise.resolve({ data: sampleRow, error: null })
          },
          then<TResult1 = unknown, TResult2 = never>(
            onfulfilled?:
              | ((value: { data: unknown; error: null }) => TResult1 | PromiseLike<TResult1>)
              | null,
            onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
          ) {
            ops.push({ ...state, filters: { ...state.filters } })
            return Promise.resolve({
              data: state.action === 'select' ? [sampleRow] : null,
              error: null,
            }).then(onfulfilled, onrejected)
          },
        }
        return chain
      },
    } as unknown as Parameters<typeof createDeliveryAddressService>[0]

    const service = createDeliveryAddressService(client)

    const listed = await service.listDeliveryAddresses('uid-1')
    assert.equal(listed.length, 1)
    assert.equal(listed[0].pincode, '411045')
    assert.equal(
      formatDeliveryAddressSnapshot(listed[0]),
      '402 Green Valley, Baner, Pune, Maharashtra, 411045',
    )

    const created = await service.createDeliveryAddress('uid-1', {
      recipientName: 'Priya Nair',
      phone: '+91 9876543210',
      addressLine: '402 Green Valley',
      area: 'Baner',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411045',
      isDefault: true,
    })
    assert.equal(created.isDefault, true)
    assert.equal(ops.some((op) => op.action === 'update' && op.filters.is_default === true), true)

    await service.setDefaultDeliveryAddress('addr-1', 'uid-1')
    await service.deleteDeliveryAddress('addr-1', 'uid-1')
    assert.equal(
      ops.some((op) => op.action === 'delete' && op.filters.id === 'addr-1' && op.filters.user_id === 'uid-1'),
      true,
    )
  })
})

describe('Order Service, Segment Pricing & RPC Security', () => {
  it('applies FASALYA segment pricing rules and role restrictions', () => {
    const bulkCart: CartItem[] = [{ product: SAMPLE_DB_PRODUCT_A, quantityKg: 15 }]

    // Household & Farmer always use retail price even when quantity >= minBulkKg (10)
    assert.deepEqual(
      getEffectiveUnitPriceForSegment(SAMPLE_DB_PRODUCT_A, 15, 'household'),
      { unitPrice: 48, pricingTier: 'retail' },
    )
    assert.equal(calculateSegmentCartSubtotal(bulkCart, 'household'), 720)
    assert.equal(calculateSegmentCartSavings(bulkCart, 'household'), 180) // (60 - 48) * 15

    // HoReCa & Retailer qualify for bulkPricePerKg at minBulkKg+
    assert.deepEqual(
      getEffectiveUnitPriceForSegment(SAMPLE_DB_PRODUCT_A, 15, 'horeca'),
      { unitPrice: 36, pricingTier: 'wholesale' },
    )
    assert.deepEqual(
      getEffectiveUnitPriceForSegment(SAMPLE_DB_PRODUCT_A, 9, 'retailer'),
      { unitPrice: 48, pricingTier: 'retail' },
    )
    assert.equal(calculateSegmentCartSubtotal(bulkCart, 'retailer'), 540)

    // Unverified business accounts remain strictly restricted to household segment
    assert.deepEqual(getPermittedSegmentsForRole('restaurant', false), ['household'])
    assert.deepEqual(getPermittedSegmentsForRole('retailer', false), ['household'])
    assert.equal(resolveEffectiveBuyerSegment('restaurant', 'horeca', false), 'household')
    assert.equal(resolveEffectiveBuyerSegment('retailer', 'retailer', false), 'household')

    // Permitted segment mapping by account role when business is verified
    assert.deepEqual(getPermittedSegmentsForRole('customer', true), ['household'])
    assert.deepEqual(getPermittedSegmentsForRole('farmer', true), ['household'])
    assert.deepEqual(getPermittedSegmentsForRole('restaurant', true), ['horeca', 'household'])
    assert.deepEqual(getPermittedSegmentsForRole('retailer', true), ['retailer', 'household'])

    assert.equal(resolveEffectiveBuyerSegment('customer', 'horeca', true), 'household')
    assert.equal(resolveEffectiveBuyerSegment('farmer', 'retailer', true), 'household')
    assert.equal(resolveEffectiveBuyerSegment('restaurant', 'horeca', true), 'horeca')

    // Sample preview cart item isolation & stripping on guest -> auth transition
    const sampleCartItem: CartItem = {
      product: { ...SAMPLE_DB_PRODUCT_A, id: 'prod-nashik-tomatoes', isSamplePreview: true },
      quantityKg: 2,
    }
    const mixedCart: CartItem[] = [sampleCartItem, { product: SAMPLE_DB_PRODUCT_A, quantityKg: 3 }]
    assert.equal(isSamplePreviewProduct(sampleCartItem.product), true)
    assert.equal(isSamplePreviewProduct(SAMPLE_DB_PRODUCT_A), false)
    const partitioned = partitionCartItemsForLiveCheckout(mixedCart)
    assert.equal(partitioned.sampleItems.length, 1)
    assert.equal(partitioned.liveItems.length, 1)
    const stripped = stripSampleCartItems(mixedCart)
    assert.equal(stripped.removedCount, 1)
    assert.equal(stripped.remaining.length, 1)
    assert.equal(stripped.remaining[0].product.id, SAMPLE_DB_PRODUCT_A.id)
  })

  it('rejects out-of-stock, unverified, inactive, sample IDs, and over-stock quantities before RPC', () => {
    assert.throws(
      () =>
        validateCheckoutItemsAndConsolidate([
          { product: { ...SAMPLE_DB_PRODUCT_A, id: 'prod-nashik-tomatoes' }, quantityKg: 1 },
        ]),
      /sample preview/i,
    )

    assert.throws(
      () =>
        validateCheckoutItemsAndConsolidate([
          { product: { ...SAMPLE_DB_PRODUCT_A, isActive: false }, quantityKg: 1 },
        ]),
      /no longer active/i,
    )

    assert.throws(
      () =>
        validateCheckoutItemsAndConsolidate([
          { product: { ...SAMPLE_DB_PRODUCT_A, farmerVerified: false }, quantityKg: 1 },
        ]),
      /not verified/i,
    )

    assert.throws(
      () =>
        validateCheckoutItemsAndConsolidate([
          {
            product: { ...SAMPLE_DB_PRODUCT_B, availability: 'out-of-stock', stockKg: 0 },
            quantityKg: 1,
          },
        ]),
      /out of stock/i,
    )

    // Combined duplicate rows must not exceed stockKg (12)
    assert.throws(
      () =>
        validateCheckoutItemsAndConsolidate([
          { product: SAMPLE_DB_PRODUCT_B, quantityKg: 7 },
          { product: SAMPLE_DB_PRODUCT_B, quantityKg: 6 },
        ]),
      /Insufficient stock/i,
    )
  })

  it('submits create_checkout_order RPC with server-authoritative payload (no prices sent)', async () => {
    const rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = []
    const tableWrites: string[] = []

    const mockOrderRow: SupabaseOrderRow = {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      order_number: 'FSL-2026-AB12CD',
      buyer_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      delivery_address_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      buyer_name: 'Priya Nair',
      buyer_phone: '+91 9876543210',
      buyer_segment: 'household',
      delivery_address_snapshot: '402 Green Valley, Baner, Pune, 411045',
      eta_label: 'ETA 18 mins',
      status: 'confirmed',
      total_amount: 480,
      notes: 'Ring bell',
      created_at: '2026-12-03T12:00:00Z',
    }

    const mockOrderItemRow: SupabaseOrderItemRow = {
      id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      order_id: mockOrderRow.id,
      product_id: SAMPLE_DB_PRODUCT_A.id,
      farmer_id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      product_name_snapshot: 'Vine Tomatoes',
      farmer_name_snapshot: 'Ramesh Patil',
      image_url_snapshot: 'https://example.com/tomatoes.jpg',
      quantity_kg: 10,
      unit_price_per_kg: 48,
      pricing_tier: 'retail',
      line_total: 480,
      item_status: 'confirmed',
      created_at: '2026-12-03T12:00:00Z',
    }

    const client = {
      from(table: string) {
        return {
          select() {
            return this
          },
          insert() {
            tableWrites.push(`${table}.insert`)
            return this
          },
          update() {
            tableWrites.push(`${table}.update`)
            return this
          },
          delete() {
            tableWrites.push(`${table}.delete`)
            return this
          },
          eq() {
            return this
          },
          in() {
            return this
          },
          order() {
            if (table === 'orders') {
              return Promise.resolve({ data: [mockOrderRow], error: null })
            }
            if (table === 'order_items') {
              return Promise.resolve({ data: [mockOrderItemRow], error: null })
            }
            return Promise.resolve({ data: [], error: null })
          },
        }
      },
      rpc(fn: string, args: Record<string, unknown>) {
        rpcCalls.push({ fn, args })
        if (fn === 'create_checkout_order') {
          return Promise.resolve({ data: mockOrderRow.id, error: null })
        }
        if (fn === 'buyer_cancel_order') {
          return Promise.resolve({
            data: { ...mockOrderRow, status: 'cancelled' },
            error: null,
          })
        }
        if (fn === 'farmer_update_order_item_status') {
          return Promise.resolve({
            data: { ...mockOrderItemRow, item_status: args.p_next_status },
            error: null,
          })
        }
        return Promise.resolve({ data: null, error: null })
      },
    } as unknown as Parameters<typeof createOrderService>[0]

    const service = createOrderService(client)

    const unverifiedBizArgs = buildCreateCheckoutOrderRpcArgs({
      items: [{ product: SAMPLE_DB_PRODUCT_A, quantityKg: 15 }],
      accountRole: 'restaurant',
      isBusinessVerified: false,
      requestedSegment: 'horeca',
      buyerName: 'Deccan Kitchen',
      deliveryAddressId: mockOrderRow.delivery_address_id,
    })
    assert.equal(unverifiedBizArgs.p_buyer_segment, 'household')

    const verifiedBizArgs = buildCreateCheckoutOrderRpcArgs({
      items: [{ product: SAMPLE_DB_PRODUCT_A, quantityKg: 15 }],
      accountRole: 'restaurant',
      isBusinessVerified: true,
      requestedSegment: 'horeca',
      buyerName: 'Deccan Kitchen',
      deliveryAddressId: mockOrderRow.delivery_address_id,
    })
    assert.equal(verifiedBizArgs.p_buyer_segment, 'horeca')

    const rpcArgs = buildCreateCheckoutOrderRpcArgs({
      items: [{ product: SAMPLE_DB_PRODUCT_A, quantityKg: 10 }],
      accountRole: 'customer',
      requestedSegment: 'horeca', // customer cannot elevate to horeca
      buyerName: 'Priya Nair',
      buyerPhone: '+91 9876543210',
      deliveryAddressId: mockOrderRow.delivery_address_id,
      etaLabel: 'ETA 18 mins',
      notes: 'Ring bell',
    })

    assert.equal(rpcArgs.p_buyer_segment, 'household')
    assert.deepEqual(rpcArgs.p_items, [
      { product_id: SAMPLE_DB_PRODUCT_A.id, quantity_kg: 10 },
    ])
    assert.equal('total_amount' in rpcArgs, false)

    const orderId = await service.createCheckoutOrder({
      items: [{ product: SAMPLE_DB_PRODUCT_A, quantityKg: 10 }],
      accountRole: 'customer',
      requestedSegment: 'horeca',
      buyerName: 'Priya Nair',
      deliveryAddressId: mockOrderRow.delivery_address_id,
    })
    assert.equal(orderId, mockOrderRow.id)
    assert.equal(rpcCalls[0].fn, 'create_checkout_order')
    assert.equal(tableWrites.length, 0)

    const buyerOrders = await service.fetchBuyerOrders(mockOrderRow.buyer_id)
    assert.equal(buyerOrders.length, 1)
    assert.equal(buyerOrders[0].orderNumber, 'FSL-2026-AB12CD')
    assert.equal(buyerOrders[0].items[0].pricingTier, 'retail')

    const cancelled = await service.cancelBuyerOrder(mockOrderRow.id)
    assert.equal(cancelled.status, 'cancelled')
    assert.equal(rpcCalls[1].fn, 'buyer_cancel_order')

    const farmerOrders = await service.fetchFarmerIncomingOrders(
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    )
    assert.equal(farmerOrders.length, 1)
    assert.equal(farmerOrders[0].farmerSubtotal, 480)

    assert.equal(getNextFarmerFulfillmentStatus('confirmed'), 'packed')
    assert.equal(getNextFarmerFulfillmentStatus('packed'), 'out-for-delivery')
    assert.equal(getNextFarmerFulfillmentStatus('out-for-delivery'), 'delivered')
    assert.equal(getNextFarmerFulfillmentStatus('delivered'), null)
    assert.equal(getNextFarmerFulfillmentStatus('cancelled'), null)

    const updatedItem = await service.updateFarmerOrderItemStatus(
      mockOrderItemRow.id,
      'packed',
    )
    assert.equal(updatedItem.item_status, 'packed')
    assert.equal(tableWrites.length, 0)

    // Cancelled farmer items are excluded from farmerSubtotal
    const groupedWithCancelled = groupFarmerOrderItemsByOrder(
      [{ ...mockOrderItemRow, item_status: 'cancelled' }],
      [mockOrderRow],
    )
    assert.equal(groupedWithCancelled[0].farmerSubtotal, 0)
  })

  it('maps COD payment method and reflects pending until DB updates payment_status to paid', async () => {
    assert.equal(normalizePaymentMethod(undefined), 'cod')
    assert.equal(normalizePaymentMethod('anything'), 'cod')
    assert.equal(normalizePaymentStatus(undefined), 'pending')
    assert.equal(normalizePaymentStatus('pending'), 'pending')
    assert.equal(normalizePaymentStatus('paid'), 'paid')

    const pendingOrderRow: SupabaseOrderRow = {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      order_number: 'FSL-2026-COD1',
      buyer_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      delivery_address_id: null,
      buyer_name: 'Priya Nair',
      buyer_phone: '+91 9876543210',
      buyer_segment: 'household',
      delivery_address_snapshot: '402 Green Valley, Pune',
      eta_label: 'ETA 20 mins',
      status: 'confirmed',
      payment_method: 'cod',
      payment_status: 'pending',
      currency: 'INR',
      paid_at: null,
      total_amount: 480,
      notes: null,
      created_at: '2026-12-06T04:00:00Z',
    }

    const paidOrderRow: SupabaseOrderRow = {
      ...pendingOrderRow,
      status: 'delivered',
      payment_status: 'paid',
      paid_at: '2026-12-06T05:10:00Z',
    }

    const itemRow: SupabaseOrderItemRow = {
      id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      order_id: pendingOrderRow.id,
      product_id: SAMPLE_DB_PRODUCT_A.id,
      farmer_id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      product_name_snapshot: 'Vine Tomatoes',
      farmer_name_snapshot: 'Ramesh Patil',
      image_url_snapshot: 'https://example.com/tomatoes.jpg',
      quantity_kg: 10,
      unit_price_per_kg: 48,
      pricing_tier: 'retail',
      line_total: 480,
      item_status: 'confirmed',
      created_at: '2026-12-06T04:00:00Z',
    }

    let currentOrderRow = pendingOrderRow
    const tableWrites: string[] = []

    const client = {
      from(table: string) {
        return {
          select() {
            return this
          },
          update() {
            tableWrites.push(`${table}.update`)
            return this
          },
          eq() {
            return this
          },
          in() {
            return this
          },
          order() {
            if (table === 'orders') {
              return Promise.resolve({ data: [currentOrderRow], error: null })
            }
            if (table === 'order_items') {
              return Promise.resolve({ data: [itemRow], error: null })
            }
            return Promise.resolve({ data: [], error: null })
          },
        }
      },
      rpc() {
        return Promise.resolve({ data: itemRow, error: null })
      },
    } as unknown as Parameters<typeof createOrderService>[0]

    const service = createOrderService(client)

    const initialBuyer = await service.fetchBuyerOrders(pendingOrderRow.buyer_id)
    const initialFarmer = await service.fetchFarmerIncomingOrders(itemRow.farmer_id)
    assert.equal(initialBuyer[0].paymentMethod, 'cod')
    assert.equal(initialBuyer[0].paymentStatus, 'pending')
    assert.equal(initialBuyer[0].paidAt, null)
    assert.equal(initialFarmer[0].paymentMethod, 'cod')
    assert.equal(initialFarmer[0].paymentStatus, 'pending')

    // After farmer marks final item delivered and DB flips payment_status -> paid
    currentOrderRow = paidOrderRow
    const deliveredBuyer = await service.fetchBuyerOrders(pendingOrderRow.buyer_id)
    const deliveredFarmer = await service.fetchFarmerIncomingOrders(itemRow.farmer_id)
    assert.equal(deliveredBuyer[0].paymentStatus, 'paid')
    assert.equal(deliveredBuyer[0].paidAt, '2026-12-06T05:10:00Z')
    assert.equal(deliveredFarmer[0].paymentStatus, 'paid')
    assert.equal(tableWrites.length, 0)
  })

  it('wires COD-only UI across CartDrawer, OrdersView, FarmerDashboardView, and all 4 languages without Razorpay', () => {
    const cartDrawer = readFileSync(resolve(process.cwd(), 'src/components/CartDrawer.tsx'), 'utf8')
    const ordersView = readFileSync(resolve(process.cwd(), 'src/components/OrdersView.tsx'), 'utf8')
    const farmerView = readFileSync(resolve(process.cwd(), 'src/components/FarmerDashboardView.tsx'), 'utf8')

    assert.match(cartDrawer, /value="cod"/)
    assert.match(cartDrawer, /t\.codMethodTitle/)
    assert.match(cartDrawer, /t\.placeCodOrderBtn/)
    assert.match(ordersView, /t\.codMethodTitle/)
    assert.match(ordersView, /t\.paymentStatuses\[paymentStatus\]/)
    assert.match(farmerView, /t\.paymentStatuses\[group\.paymentStatus\]/)

    for (const src of [cartDrawer, ordersView, farmerView]) {
      assert.doesNotMatch(src, /razorpay/i)
    }

    for (const bundle of [
      EN_TRANSLATIONS,
      KN_TRANSLATIONS,
      TE_TRANSLATIONS,
      HI_TRANSLATIONS,
    ]) {
      assert.ok(bundle.codMethodTitle.trim().length > 0)
      assert.ok(bundle.codMethodOnlyDesc.trim().length > 0)
      assert.ok(bundle.paymentStatuses.pending.trim().length > 0)
      assert.ok(bundle.paymentStatuses.paid.trim().length > 0)
      assert.ok(bundle.placeCodOrderBtn.trim().length > 0)
      assert.ok(bundle.profileSaveSuccessDb.trim().length > 0)
      assert.ok(bundle.profileSaveError.trim().length > 0)
      assert.ok(bundle.sampleCheckoutBlockedTitle.trim().length > 0)
      assert.ok(bundle.removeSampleItemsBtn.trim().length > 0)
      assert.ok(bundle.businessPendingNotice.trim().length > 0)
    }

    // Checkout phone uses nullish coalescing so users can clear & replace authUser.phone
    assert.match(cartDrawer, /newAddressDraft\.phone \?\? authUser\?\.phone/)
    assert.doesNotMatch(cartDrawer, /newAddressDraft\.phone \|\| authUser\.phone/)
    assert.match(cartDrawer, /sampleCheckoutBlocked/)
  })
})
