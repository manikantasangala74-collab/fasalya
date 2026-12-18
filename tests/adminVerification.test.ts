import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createAdminVerificationService } from '../src/services/adminVerificationCore.ts'
import {
  computeAdminVerificationStats,
  filterAdminBusinessApplications,
  filterAdminFarmerApplications,
  isAuthorizedAdminUser,
  mapAdminBusinessRow,
  mapAdminFarmerRow,
  validateVerificationDecision,
  type SupabaseAdminBusinessRow,
  type SupabaseAdminFarmerRow,
} from '../src/services/adminVerificationUtils.ts'
import { createFarmerProductService } from '../src/services/farmerProductCore.ts'
import type {
  PublicVerifiedFarmerRow,
  SupabaseProductRow,
} from '../src/services/farmerProductUtils.ts'

function createMockAdminClient(handler: (fnName: string, body: Record<string, unknown>) => unknown) {
  const calls: Array<{ fnName: string; body: Record<string, unknown> }> = []
  return {
    calls,
    client: {
      functions: {
        invoke(fnName: string, options?: { body?: Record<string, unknown> }) {
          const body = options?.body ?? {}
          calls.push({ fnName, body })
          return Promise.resolve({
            data: handler(fnName, body),
            error: null,
          })
        },
      },
    } as unknown as Parameters<typeof createAdminVerificationService>[0],
  }
}

const SAMPLE_ROWS: SupabaseAdminFarmerRow[] = [
  {
    id: 'fp-1',
    user_id: 'uid-f1',
    farmer_name: 'Ramesh Patil',
    farm_name: 'Godavari Fresh Farms',
    phone: '+91 98765 11111',
    district: 'Pimpalgaon, Nashik',
    state: 'Maharashtra',
    primary_crops: 'Tomatoes, Onions',
    fpo_member_id: 'MH-FPO-101',
    verification_status: 'pending',
    is_verified: false,
    verified_at: null,
    created_at: '2026-12-01T08:00:00Z',
  },
  {
    id: 'fp-2',
    user_id: 'uid-f2',
    farmer_name: 'Kavitha Gowda',
    farm_name: 'Cauvery Naturals',
    phone: '+91 98765 22222',
    district: 'Maddur, Mandya',
    state: 'Karnataka',
    primary_crops: 'Bananas, Spinach',
    fpo_member_id: 'KA-FPO-202',
    verification_status: 'approved',
    is_verified: true,
    verified_at: '2026-12-01T12:00:00Z',
    created_at: '2026-12-01T07:00:00Z',
  },
  {
    id: 'fp-3',
    user_id: 'uid-f3',
    farmer_name: 'Suresh Reddy',
    farm_name: 'Deccan Orchards',
    phone: '+91 98765 33333',
    district: 'Zaheerabad, Sangareddy',
    state: 'Telangana',
    primary_crops: 'Mangoes',
    fpo_member_id: null,
    verification_status: 'rejected',
    is_verified: false,
    verified_at: null,
    created_at: '2026-12-01T06:00:00Z',
  },
]

describe('Admin Farmer Verification Module', () => {
  it('restricts admin access strictly to server app_metadata claims', async () => {
    assert.equal(isAuthorizedAdminUser(null), false)
    assert.equal(
      isAuthorizedAdminUser({
        id: 'u1',
        user_metadata: { role: 'admin' }, // Self-editable metadata MUST be ignored
        app_metadata: { role: 'customer' },
      }),
      false,
    )
    assert.equal(
      isAuthorizedAdminUser({
        id: 'u2',
        app_metadata: { role: 'farmer' },
      }),
      false,
    )
    assert.equal(
      isAuthorizedAdminUser({
        id: 'u3',
        app_metadata: { role: 'admin' },
      }),
      true,
    )

    const mock = createMockAdminClient(() => ({ applications: SAMPLE_ROWS }))
    const service = createAdminVerificationService(mock.client)

    await assert.rejects(
      () =>
        service.listFarmerApplications({
          id: 'customer-1',
          user_metadata: { role: 'admin' },
          app_metadata: {},
        }),
      /Unauthorized/i,
    )

    await assert.rejects(
      () =>
        service.verifyFarmerApplication(
          { id: 'farmer-1', app_metadata: { role: 'farmer' } },
          { farmerProfileId: 'fp-1', decision: 'approved' },
        ),
      /Unauthorized/i,
    )

    // No Edge Function calls should have been dispatched for unauthorized users
    assert.equal(mock.calls.length, 0)
  })

  it('lists applications, computes stats, and filters by search and status', async () => {
    const adminUser = { id: 'admin-1', app_metadata: { role: 'admin' } }
    const mock = createMockAdminClient(() => ({ applications: SAMPLE_ROWS }))
    const service = createAdminVerificationService(mock.client)

    const apps = await service.listFarmerApplications(adminUser)
    assert.equal(apps.length, 3)
    assert.equal(apps[0].village, 'Pimpalgaon')
    assert.equal(apps[0].district, 'Nashik')
    assert.equal(apps[0].fpoMemberId, 'MH-FPO-101')

    const stats = computeAdminVerificationStats(apps)
    assert.deepEqual(stats, {
      totalFarmers: 3,
      pendingFarmers: 1,
      approvedFarmers: 1,
      rejectedFarmers: 1,
    })

    const pendingOnly = filterAdminFarmerApplications(apps, '', 'pending')
    assert.equal(pendingOnly.length, 1)
    assert.equal(pendingOnly[0].id, 'fp-1')

    const bySearch = filterAdminFarmerApplications(apps, 'Maddur', 'all')
    assert.equal(bySearch.length, 1)
    assert.equal(bySearch[0].farmerName, 'Kavitha Gowda')
  })

  it('requires rejection reason and invokes Edge Function for approve/reject', async () => {
    const adminUser = { id: 'admin-1', app_metadata: { role: 'admin' } }
    assert.equal(validateVerificationDecision('rejected', '   '), 'missing-reason')
    assert.equal(validateVerificationDecision('rejected', 'Invalid phone'), null)
    assert.equal(validateVerificationDecision('approved', undefined), null)

    const mock = createMockAdminClient((_fnName, body) => {
      if (body.decision === 'approved') {
        return {
          application: {
            ...SAMPLE_ROWS[0],
            verification_status: 'approved',
            is_verified: true,
            verified_at: '2026-12-03T12:00:00Z',
          },
        }
      }
      return {
        application: {
          ...SAMPLE_ROWS[0],
          verification_status: 'rejected',
          is_verified: false,
          verified_at: null,
        },
      }
    })
    const service = createAdminVerificationService(mock.client)

    await assert.rejects(
      () =>
        service.verifyFarmerApplication(adminUser, {
          farmerProfileId: 'fp-1',
          decision: 'rejected',
          rejectionReason: '',
        }),
      /rejection reason is required/i,
    )

    const approved = await service.verifyFarmerApplication(adminUser, {
      farmerProfileId: 'fp-1',
      decision: 'approved',
    })
    assert.equal(approved.verificationStatus, 'approved')
    assert.equal(approved.isVerified, true)

    const rejected = await service.verifyFarmerApplication(adminUser, {
      farmerProfileId: 'fp-1',
      decision: 'rejected',
      rejectionReason: 'FPO number could not be verified',
    })
    assert.equal(rejected.verificationStatus, 'rejected')
    assert.equal(rejected.isVerified, false)
  })

  it('refreshes public marketplace visibility only after farmer approval', async () => {
    let farmerRow: SupabaseAdminFarmerRow = { ...SAMPLE_ROWS[0] } // initially pending
    const productRow: SupabaseProductRow = {
      id: 'prod-1',
      farmer_id: farmerRow.id,
      name: 'Nashik Tomatoes',
      category: 'vegetables',
      description: 'Vine-ripened',
      price_per_kg: 38,
      mrp_per_kg: 45,
      bulk_price_per_kg: 32,
      min_bulk_kg: 10,
      unit_label: '1 kg',
      stock_kg: 50,
      availability: 'in-stock',
      location: 'Nashik, Maharashtra',
      harvest_date: null,
      harvest_window: 'Morning Pick',
      grade: 'Grade A',
      image_url: 'https://example.com/tomatoes.jpg',
      image_alt: 'Nashik Tomatoes',
      is_active: true,
    }

    const storeClient = {
      from(table: string) {
        return {
          select() {
            return this
          },
          eq() {
            return this
          },
          order() {
            if (table === 'products') {
              return Promise.resolve({
                data: farmerRow.is_verified ? [productRow] : [],
                error: null,
              })
            }
            return Promise.resolve({ data: [], error: null })
          },
          then<TResult1 = unknown, TResult2 = never>(
            onfulfilled?:
              | ((value: { data: PublicVerifiedFarmerRow[]; error: null }) =>
                  | TResult1
                  | PromiseLike<TResult1>)
              | null,
            onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
          ) {
            const verifiedRows: PublicVerifiedFarmerRow[] = farmerRow.is_verified
              ? [
                  {
                    id: farmerRow.id,
                    farmer_name: farmerRow.farmer_name,
                    farm_name: farmerRow.farm_name,
                    district: farmerRow.district,
                    state: farmerRow.state,
                    primary_crops: farmerRow.primary_crops,
                    is_verified: true,
                  },
                ]
              : []
            return Promise.resolve({ data: verifiedRows, error: null }).then(
              onfulfilled,
              onrejected,
            )
          },
        }
      },
      storage: {},
    } as unknown as Parameters<typeof createFarmerProductService>[0]

    const productService = createFarmerProductService(storeClient)

    // Before approval: pending farmer product stays hidden
    const beforeApproval = await productService.fetchPublicVerifiedProducts()
    assert.equal(beforeApproval.length, 0)

    // Admin approves farmer via Edge Function -> RPC
    const adminMock = createMockAdminClient(() => {
      farmerRow = {
        ...farmerRow,
        verification_status: 'approved',
        is_verified: true,
        verified_at: '2026-12-03T12:15:00Z',
      }
      return { application: farmerRow }
    })
    const adminService = createAdminVerificationService(adminMock.client)
    const approved = await adminService.verifyFarmerApplication(
      { id: 'admin-1', app_metadata: { role: 'admin' } },
      { farmerProfileId: 'fp-1', decision: 'approved' },
    )
    assert.equal(approved.isVerified, true)

    // After approval: eligible active product becomes visible publicly
    const afterApproval = await productService.fetchPublicVerifiedProducts()
    assert.equal(afterApproval.length, 1)
    assert.equal(afterApproval[0].name, 'Nashik Tomatoes')
    assert.equal(afterApproval[0].farmName, 'Godavari Fresh Farms')
    assert.equal(afterApproval[0].farmerVerified, true)

    // Mapped row keeps private fields isolated to admin service only & preserves rejectionReason
    const mapped = mapAdminFarmerRow({
      ...farmerRow,
      verification_status: 'rejected',
      is_verified: false,
      rejection_reason: 'FPO ID mismatch',
    })
    assert.equal(mapped.phone, '+91 98765 11111')
    assert.equal(mapped.rejectionReason, 'FPO ID mismatch')
  })

  it('lists and verifies restaurant & retailer business applications via server admin privileges', async () => {
    const bizRow: SupabaseAdminBusinessRow = {
      id: 'biz-1',
      role: 'restaurant',
      full_name: 'Rohan Kulkarni',
      email: 'kitchen@deccan.in',
      phone: '+91 98888 12345',
      business_name: 'Deccan Spice Kitchen',
      city: 'Pune',
      business_verification_status: 'pending',
      is_business_verified: false,
      business_verified_at: null,
      business_rejection_reason: null,
      created_at: '2026-12-06T06:00:00Z',
    }

    const mock = createMockAdminClient((_fn, body) => {
      if (body.action === 'list_businesses') {
        return { businesses: [bizRow] }
      }
      if (body.action === 'verify_business') {
        return {
          business: {
            ...bizRow,
            business_verification_status: body.decision,
            is_business_verified: body.decision === 'approved',
            business_rejection_reason: body.rejectionReason ?? null,
          },
        }
      }
      return {}
    })

    const service = createAdminVerificationService(mock.client)
    const adminUser = { id: 'admin-1', app_metadata: { role: 'admin' } }

    const list = await service.listBusinessApplications(adminUser)
    assert.equal(list.length, 1)
    assert.equal(list[0].businessVerificationStatus, 'pending')
    assert.equal(list[0].isBusinessVerified, false)
    assert.equal(filterAdminBusinessApplications(list, 'Deccan', 'pending').length, 1)

    await assert.rejects(
      () =>
        service.verifyBusinessApplication(adminUser, {
          profileId: 'biz-1',
          decision: 'rejected',
          rejectionReason: '   ',
        }),
      /rejection reason is required/i,
    )

    const rejected = await service.verifyBusinessApplication(adminUser, {
      profileId: 'biz-1',
      decision: 'rejected',
      rejectionReason: 'Missing FSSAI number',
    })
    assert.equal(rejected.businessVerificationStatus, 'rejected')
    assert.equal(rejected.isBusinessVerified, false)
    assert.equal(rejected.rejectionReason, 'Missing FSSAI number')

    const approved = await service.verifyBusinessApplication(adminUser, {
      profileId: 'biz-1',
      decision: 'approved',
    })
    assert.equal(approved.businessVerificationStatus, 'approved')
    assert.equal(approved.isBusinessVerified, true)
    assert.equal(approved.rejectionReason, null)
    assert.equal(mapAdminBusinessRow(bizRow).businessName, 'Deccan Spice Kitchen')
  })
})
