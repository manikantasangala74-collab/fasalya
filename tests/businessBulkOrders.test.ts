import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  createInquiryService,
  evaluateBulkProcurementEligibility,
  evaluateWholesaleLotEligibility,
  validateBulkInquiry,
  validateContactInquiry,
} from '../src/services/inquiryCore.ts'
import {
  getBulkInquiryStatusLabel,
  getContactInquiryStatusLabel,
  mapBulkInquiryRow,
  mapContactInquiryRow,
  normalizePreferredCategories,
  validatePreferredCategories,
  type SupabaseBulkInquiryRow,
  type SupabaseContactInquiryRow,
} from '../src/services/inquiryUtils.ts'
import { getEffectiveUnitPriceForSegment } from '../src/services/orderUtils.ts'
import type { Product } from '../src/types/marketplace.ts'

const BASE_VERIFIED_PRODUCT: Product = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Heirloom Tomatoes',
  category: 'vegetables',
  pricePerKg: 52,
  mrpPerKg: 65,
  bulkPricePerKg: 40,
  minBulkKg: 25, // Non-10kg threshold to verify zero hardcoded 10kg assumption
  unit: 'kg',
  unitLabel: '1 kg',
  farmerId: 'fp-verified-1',
  farmerName: 'Ramesh Patil',
  farmName: 'Godavari Organics',
  farmerVerified: true,
  location: 'Nashik, MH',
  availability: 'in-stock',
  stockKg: 60,
  harvestWindow: 'Morning Pick',
  grade: 'Grade A',
  description: 'Farm direct wholesale crate',
  image: 'https://example.com/tomatoes.jpg',
  imageAlt: 'Heirloom Tomatoes',
  isActive: true,
}

function createMockInquiryClient(options?: {
  authenticatedUserId?: string | null
  bulkRows?: SupabaseBulkInquiryRow[]
  insertError?: { message: string } | null
}) {
  const ops: Array<{
    table: string
    action: string
    payload?: unknown
    filters?: Record<string, unknown>
    usedSelect: boolean
  }> = []
  const storedBulkRows: SupabaseBulkInquiryRow[] = [...(options?.bulkRows ?? [])]

  const client = {
    auth: {
      getUser() {
        const uid = options?.authenticatedUserId ?? null
        return Promise.resolve({
          data: { user: uid ? { id: uid } : null },
          error: null,
        })
      },
    },
    from(table: string) {
      const state: {
        action: string
        payload?: unknown
        filters: Record<string, unknown>
        usedSelect: boolean
      } = {
        action: 'select',
        filters: {},
        usedSelect: false,
      }

      const chain = {
        select() {
          state.usedSelect = true
          return chain
        },
        insert(payload: unknown) {
          state.action = 'insert'
          state.payload = payload
          return chain
        },
        eq(col: string, val: unknown) {
          state.filters[col] = val
          return chain
        },
        order() {
          ops.push({
            table,
            action: state.action,
            filters: { ...state.filters },
            usedSelect: state.usedSelect,
          })
          const rows = state.filters.user_id
            ? storedBulkRows.filter((row) => row.user_id === state.filters.user_id)
            : storedBulkRows
          return Promise.resolve({
            data: rows,
            error: null,
          })
        },
        single() {
          ops.push({
            table,
            action: state.action,
            payload: state.payload,
            filters: { ...state.filters },
            usedSelect: state.usedSelect,
          })
          if (options?.insertError) {
            return Promise.resolve({ data: null, error: options.insertError })
          }
          const payload = state.payload as Record<string, unknown>
          const nowIso = '2026-12-03T13:00:00Z'
          if (table === 'bulk_inquiries') {
            const inserted = {
              id: `bulk-uuid-${storedBulkRows.length + 1}`,
              status: 'new',
              created_at: nowIso,
              updated_at: nowIso,
              ...payload,
            } as SupabaseBulkInquiryRow
            storedBulkRows.unshift(inserted)
            return Promise.resolve({
              data: inserted,
              error: null,
            })
          }
          return Promise.resolve({
            data: {
              id: 'contact-uuid-1',
              status: 'open',
              created_at: nowIso,
              updated_at: nowIso,
              ...payload,
            },
            error: null,
          })
        },
        then<TResult1 = unknown, TResult2 = never>(
          onfulfilled?:
            | ((value: { data: unknown; error: { message: string } | null }) =>
                | TResult1
                | PromiseLike<TResult1>)
            | null,
          onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
        ) {
          ops.push({
            table,
            action: state.action,
            payload: state.payload,
            filters: { ...state.filters },
            usedSelect: state.usedSelect,
          })
          return Promise.resolve({
            data: null,
            error: options?.insertError ?? null,
          }).then(onfulfilled, onrejected)
        },
      }
      return chain
    },
  } as unknown as Parameters<typeof createInquiryService>[0]

  return { client, ops }
}

describe('Phase 6 Inquiry Validation & Mappers', () => {
  it('validates bulk inquiry fields, preferred categories, and phone numbers', () => {
    assert.deepEqual(
      normalizePreferredCategories(['vegetables', 'invalid', 'fruits', 'vegetables']),
      ['vegetables', 'fruits'],
    )
    assert.equal(validatePreferredCategories(['vegetables', 'grains']), true)
    assert.equal(validatePreferredCategories([]), false)
    assert.equal(validatePreferredCategories(['dairy']), false)

    assert.equal(
      validateBulkInquiry({
        buyerSegment: 'horeca',
        businessName: 'Udupi Palace Kitchen',
        contactPhone: '+91 98765 43210',
        dailyVolume: '25-50 kg / day',
        preferredCategories: ['vegetables', 'grains'],
      }).valid,
      true,
    )

    assert.equal(
      validateBulkInquiry({
        buyerSegment: 'horeca',
        businessName: '   ',
        contactPhone: '+91 98765 43210',
        dailyVolume: '25-50 kg / day',
        preferredCategories: ['vegetables'],
      }).issue,
      'business_name',
    )

    assert.equal(
      validateBulkInquiry({
        buyerSegment: 'retailer',
        businessName: 'FreshMart',
        contactPhone: '12345',
        dailyVolume: '50+ kg / day',
        preferredCategories: ['fruits'],
      }).issue,
      'contact_phone',
    )

    assert.equal(
      validateBulkInquiry({
        buyerSegment: 'retailer',
        businessName: 'FreshMart',
        contactPhone: '9876543210',
        dailyVolume: '',
        preferredCategories: ['fruits'],
      }).issue,
      'daily_volume',
    )

    assert.equal(
      validateBulkInquiry({
        buyerSegment: 'horeca',
        businessName: 'Green Leaf Hotel',
        contactPhone: '9876543210',
        dailyVolume: '25-50 kg / day',
        preferredCategories: ['invalid-category'],
      }).issue,
      'preferred_categories',
    )
  })

  it('validates contact inquiry required fields and email format', () => {
    assert.equal(
      validateContactInquiry({
        fullName: 'Asha Kulkarni',
        email: 'asha@example.com',
        inquiryType: 'Restaurant & Hotel Bulk',
        message: 'Need daily morning tomato supply.',
      }).valid,
      true,
    )

    assert.equal(
      validateContactInquiry({
        fullName: '',
        email: 'asha@example.com',
        inquiryType: 'Customer Order Support',
        message: 'Hello',
      }).issue,
      'full_name',
    )

    assert.equal(
      validateContactInquiry({
        fullName: 'Asha',
        email: 'not-an-email',
        inquiryType: 'Customer Order Support',
        message: 'Hello',
      }).issue,
      'email',
    )

    assert.equal(
      validateContactInquiry({
        fullName: 'Asha',
        email: 'asha@example.com',
        inquiryType: '',
        message: 'Hello',
      }).issue,
      'inquiry_type',
    )

    assert.equal(
      validateContactInquiry({
        fullName: 'Asha',
        email: 'asha@example.com',
        inquiryType: 'Customer Order Support',
        message: '   ',
      }).issue,
      'message',
    )
  })

  it('maps Supabase inquiry rows and resolves status labels', () => {
    const bulkRow: SupabaseBulkInquiryRow = {
      id: 'b-1',
      user_id: 'u-1',
      buyer_segment: 'retailer',
      business_name: 'Sahyadri Supermart',
      contact_name: 'Manoj Desai',
      contact_phone: '+91 98220 11223',
      city: 'Pune',
      daily_volume: '50-150 kg / day',
      preferred_categories: ['vegetables', 'fruits', 'unknown'],
      notes: 'Deliver before 7 AM',
      status: 'active_supply',
      created_at: '2026-12-03T09:00:00Z',
      updated_at: '2026-12-03T09:30:00Z',
    }
    const mappedBulk = mapBulkInquiryRow(bulkRow)
    assert.equal(mappedBulk.buyerSegment, 'retailer')
    assert.deepEqual(mappedBulk.preferredCategories, ['vegetables', 'fruits'])
    assert.equal(mappedBulk.status, 'active_supply')
    assert.equal(getBulkInquiryStatusLabel(mappedBulk.status), 'Active Supply')

    const contactRow: SupabaseContactInquiryRow = {
      id: 'c-1',
      user_id: null,
      full_name: 'Priya Nair',
      email: 'priya@example.com',
      inquiry_type: 'Grocery Shop Procurement',
      message: 'Rate sheet request',
      status: 'in_progress',
      created_at: '2026-12-03T10:00:00Z',
      updated_at: '2026-12-03T10:15:00Z',
    }
    const mappedContact = mapContactInquiryRow(contactRow)
    assert.equal(mappedContact.userId, null)
    assert.equal(mappedContact.status, 'in_progress')
    assert.equal(getContactInquiryStatusLabel(mappedContact.status), 'In Progress')
  })
})

describe('Phase 6 Wholesale & Bulk Procurement Eligibility', () => {
  it('checks product active state, verified farmer, available stock vs min_bulk_kg, and requested quantity', () => {
    // Eligible with custom 25kg minBulkKg
    const eligible = evaluateWholesaleLotEligibility(BASE_VERIFIED_PRODUCT, 25)
    assert.equal(eligible.eligible, true)
    assert.equal(eligible.minBulkKg, 25)
    assert.equal(eligible.wholesaleUnitPrice, 40)

    // Product with 5kg minBulkKg and 7kg stock MUST be eligible (no hardcoded 10kg minimum)
    const smallLotProduct: Product = {
      ...BASE_VERIFIED_PRODUCT,
      minBulkKg: 5,
      stockKg: 7,
      availability: 'limited',
    }
    const smallLot = evaluateWholesaleLotEligibility(smallLotProduct, 5)
    assert.equal(smallLot.eligible, true)
    assert.equal(smallLot.minBulkKg, 5)

    // Below min_bulk_kg rejected
    const belowMin = evaluateWholesaleLotEligibility(BASE_VERIFIED_PRODUCT, 20)
    assert.equal(belowMin.eligible, false)
    assert.equal(belowMin.reason, 'below_min_bulk_qty')

    // Exceeds available stock rejected
    const overStock = evaluateWholesaleLotEligibility(BASE_VERIFIED_PRODUCT, 61)
    assert.equal(overStock.eligible, false)
    assert.equal(overStock.reason, 'exceeds_available_stock')

    // Available stock below min_bulk_kg rejected as insufficient_stock
    const insufficientStock = evaluateWholesaleLotEligibility({
      ...BASE_VERIFIED_PRODUCT,
      stockKg: 18,
    })
    assert.equal(insufficientStock.eligible, false)
    assert.equal(insufficientStock.reason, 'insufficient_stock')

    // Inactive product rejected
    const inactive = evaluateWholesaleLotEligibility(
      { ...BASE_VERIFIED_PRODUCT, isActive: false },
      30,
    )
    assert.equal(inactive.eligible, false)
    assert.equal(inactive.reason, 'inactive_product')

    // Unverified farmer rejected
    const unverified = evaluateWholesaleLotEligibility(
      { ...BASE_VERIFIED_PRODUCT, farmerVerified: false },
      30,
    )
    assert.equal(unverified.eligible, false)
    assert.equal(unverified.reason, 'unverified_farmer')
  })

  it('evaluates bulk procurement role eligibility cleanly', () => {
    const guest = evaluateBulkProcurementEligibility({
      isAuthenticated: false,
      accountRole: null,
      requestedSegment: 'horeca',
    })
    assert.equal(guest.eligibleForWholesalePricing, false)
    assert.equal(guest.effectiveSegment, 'household')
    assert.equal(guest.canSubmitBulkInquiry, true)

    const customer = evaluateBulkProcurementEligibility({
      isAuthenticated: true,
      accountRole: 'customer',
      requestedSegment: 'horeca',
    })
    assert.equal(customer.eligibleForWholesalePricing, false)
    assert.equal(customer.effectiveSegment, 'household')
    assert.equal(customer.reason, 'non_business_role')

    const unverifiedRestaurant = evaluateBulkProcurementEligibility({
      isAuthenticated: true,
      accountRole: 'restaurant',
      isBusinessVerified: false,
      businessVerificationStatus: 'pending',
      requestedSegment: 'horeca',
    })
    assert.equal(unverifiedRestaurant.eligibleForWholesalePricing, false)
    assert.equal(unverifiedRestaurant.effectiveSegment, 'household')
    assert.equal(unverifiedRestaurant.reason, 'unverified_business')
    assert.equal(unverifiedRestaurant.canSubmitBulkInquiry, true)

    const restaurant = evaluateBulkProcurementEligibility({
      isAuthenticated: true,
      accountRole: 'restaurant',
      isBusinessVerified: true,
      businessVerificationStatus: 'approved',
      requestedSegment: 'horeca',
    })
    assert.equal(restaurant.eligibleForWholesalePricing, true)
    assert.equal(restaurant.effectiveSegment, 'horeca')

    const restaurantAskingRetailer = evaluateBulkProcurementEligibility({
      isAuthenticated: true,
      accountRole: 'restaurant',
      isBusinessVerified: true,
      businessVerificationStatus: 'approved',
      requestedSegment: 'retailer',
    })
    assert.equal(restaurantAskingRetailer.reason, 'segment_not_permitted')
    assert.equal(restaurantAskingRetailer.effectiveSegment, 'horeca')
  })
})

describe('Phase 6 Inquiry Service Persistence & Auth Identity Isolation', () => {
  it('saves authenticated bulk and contact inquiries bound strictly to auth.uid()', async () => {
    const mock = createMockInquiryClient({ authenticatedUserId: 'auth-user-99' })
    const service = createInquiryService(mock.client)

    // Even if an attacker injects an extra `userId` property on an untrusted object, it is ignored
    const untrustedInput = {
      buyerSegment: 'horeca' as const,
      businessName: 'Royal Courtyard Hotel',
      contactName: 'Kiran Rao',
      contactPhone: '+91 99887 76655',
      city: 'Bengaluru',
      dailyVolume: '25-50 kg / day',
      preferredCategories: ['vegetables', 'fruits'],
      notes: 'Need Grade A carrots',
      userId: 'spoofed-other-user-id',
    }

    const bulkSaved = await service.submitBulkInquiry(untrustedInput)
    assert.equal(bulkSaved.userId, 'auth-user-99')
    assert.equal(bulkSaved.status, 'new')
    assert.equal(mock.ops[0].usedSelect, true)
    assert.equal(
      (mock.ops[0].payload as Record<string, unknown>).user_id,
      'auth-user-99',
    )

    const contactSaved = await service.submitContactInquiry({
      fullName: 'Kiran Rao',
      email: 'KIRAN@EXAMPLE.COM',
      inquiryType: 'Restaurant & Hotel Bulk',
      message: 'Please share GST onboarding steps.',
    })
    assert.equal(contactSaved.userId, 'auth-user-99')
    assert.equal(contactSaved.email, 'kiran@example.com')
    assert.equal(mock.ops[1].usedSelect, true)
  })

  it('uses user_id = null without SELECT for anonymous submissions and scopes fetchMyBulkInquiries', async () => {
    const anonMock = createMockInquiryClient({ authenticatedUserId: null })
    const anonService = createInquiryService(anonMock.client)

    const anonBulk = await anonService.submitBulkInquiry({
      buyerSegment: 'retailer',
      businessName: 'City Mart',
      contactPhone: '+91 9876543210',
      dailyVolume: '10-25 kg / day',
      preferredCategories: ['grains'],
    })
    assert.equal(anonBulk.userId, null)
    assert.equal(anonMock.ops[0].usedSelect, false)
    assert.equal((anonMock.ops[0].payload as Record<string, unknown>).user_id, null)

    const anonContact = await anonService.submitContactInquiry({
      fullName: 'Guest Visitor',
      email: 'guest@example.com',
      inquiryType: 'Customer Order Support',
      message: 'Delivery coverage question',
    })
    assert.equal(anonContact.userId, null)
    assert.equal(anonMock.ops[1].usedSelect, false)

    // Anonymous caller fetching own inquiries returns empty without error
    const anonList = await anonService.fetchMyBulkInquiries()
    assert.deepEqual(anonList, [])

    const authMock = createMockInquiryClient({
      authenticatedUserId: 'auth-user-42',
      bulkRows: [
        {
          id: 'bulk-1',
          user_id: 'auth-user-42',
          buyer_segment: 'horeca',
          business_name: 'Spice Kitchen',
          contact_name: null,
          contact_phone: '9876543210',
          city: 'Pune',
          daily_volume: '25-50 kg / day',
          preferred_categories: ['vegetables'],
          notes: null,
          status: 'quoted',
          created_at: '2026-12-03T11:00:00Z',
          updated_at: '2026-12-03T11:30:00Z',
        },
      ],
    })
    const authService = createInquiryService(authMock.client)
    const myInquiries = await authService.fetchMyBulkInquiries()
    assert.equal(myInquiries.length, 1)
    assert.equal(myInquiries[0].status, 'quoted')
    assert.equal(authMock.ops[0].filters?.user_id, 'auth-user-42')
  })

  it('refreshes authenticated user bulk inquiry list right after form submission and resolves all 5 statuses', async () => {
    const mock = createMockInquiryClient({ authenticatedUserId: 'auth-user-77' })
    const service = createInquiryService(mock.client)

    const initialList = await service.fetchMyBulkInquiries()
    assert.equal(initialList.length, 0)

    const submitted = await service.submitBulkInquiry({
      buyerSegment: 'retailer',
      businessName: 'Nanda Fresh Mart',
      contactName: 'Ramesh Nanda',
      contactPhone: '+91 98450 12345',
      city: 'Bengaluru',
      dailyVolume: '50-150 kg / day',
      preferredCategories: ['vegetables', 'fruits', 'grains'],
      notes: 'Deliver before 6:30 AM at loading bay',
    })
    assert.equal(submitted.businessName, 'Nanda Fresh Mart')
    assert.equal(submitted.status, 'new')

    const refreshedList = await service.fetchMyBulkInquiries()
    assert.equal(refreshedList.length, 1)
    assert.equal(refreshedList[0].businessName, 'Nanda Fresh Mart')
    assert.deepEqual(refreshedList[0].preferredCategories, [
      'vegetables',
      'fruits',
      'grains',
    ])

    for (const status of [
      'new',
      'contacted',
      'quoted',
      'active_supply',
      'closed',
    ] as const) {
      assert.ok(getBulkInquiryStatusLabel(status).length > 0)
    }
  })

  it('surfaces Supabase insert failures for contact inquiries and enforces business-only wholesale pricing', async () => {
    const failingMock = createMockInquiryClient({
      authenticatedUserId: 'auth-user-55',
      insertError: { message: 'new row violates row-level security policy' },
    })
    const failingService = createInquiryService(failingMock.client)

    await assert.rejects(
      () =>
        failingService.submitContactInquiry({
          fullName: 'Anita Deshmukh',
          email: 'anita@example.com',
          inquiryType: 'Customer Order Support',
          message: 'Need invoice copy',
        }),
      /row-level security policy/,
    )

    // Role pricing checks across guest, customer, farmer, restaurant, and retailer
    const lotWith5KgMin: Product = {
      ...BASE_VERIFIED_PRODUCT,
      minBulkKg: 5,
      stockKg: 8,
      pricePerKg: 52,
      bulkPricePerKg: 40,
    }
    const lotCheck = evaluateWholesaleLotEligibility(lotWith5KgMin, 5)
    assert.equal(lotCheck.eligible, true)
    assert.equal(lotCheck.minBulkKg, 5)

    for (const nonBusiness of [
      { isAuthenticated: false, accountRole: null },
      { isAuthenticated: true, accountRole: 'customer' as const },
      { isAuthenticated: true, accountRole: 'farmer' as const },
    ]) {
      const eligibility = evaluateBulkProcurementEligibility(nonBusiness)
      assert.equal(eligibility.eligibleForWholesalePricing, false)
      assert.equal(eligibility.effectiveSegment, 'household')
      const pricing = getEffectiveUnitPriceForSegment(
        lotWith5KgMin,
        25,
        eligibility.effectiveSegment,
      )
      assert.equal(pricing.pricingTier, 'retail')
      assert.equal(pricing.unitPrice, 52)
    }

    for (const unverifiedBiz of [
      { isAuthenticated: true, accountRole: 'restaurant' as const, isBusinessVerified: false },
      { isAuthenticated: true, accountRole: 'retailer' as const, isBusinessVerified: false },
    ]) {
      const eligibility = evaluateBulkProcurementEligibility(unverifiedBiz)
      assert.equal(eligibility.eligibleForWholesalePricing, false)
      assert.equal(eligibility.effectiveSegment, 'household')
      assert.equal(eligibility.reason, 'unverified_business')
      assert.deepEqual(
        getEffectiveUnitPriceForSegment(lotWith5KgMin, 5, eligibility.effectiveSegment),
        { unitPrice: 52, pricingTier: 'retail' },
      )
    }

    const restaurantEligibility = evaluateBulkProcurementEligibility({
      isAuthenticated: true,
      accountRole: 'restaurant',
      isBusinessVerified: true,
      businessVerificationStatus: 'approved',
    })
    assert.equal(restaurantEligibility.eligibleForWholesalePricing, true)
    assert.equal(restaurantEligibility.effectiveSegment, 'horeca')
    assert.deepEqual(
      getEffectiveUnitPriceForSegment(
        lotWith5KgMin,
        5,
        restaurantEligibility.effectiveSegment,
      ),
      { unitPrice: 40, pricingTier: 'wholesale' },
    )

    const retailerEligibility = evaluateBulkProcurementEligibility({
      isAuthenticated: true,
      accountRole: 'retailer',
      isBusinessVerified: true,
      businessVerificationStatus: 'approved',
    })
    assert.equal(retailerEligibility.eligibleForWholesalePricing, true)
    assert.equal(retailerEligibility.effectiveSegment, 'retailer')
    assert.deepEqual(
      getEffectiveUnitPriceForSegment(
        lotWith5KgMin,
        5,
        retailerEligibility.effectiveSegment,
      ),
      { unitPrice: 40, pricingTier: 'wholesale' },
    )
  })
})
