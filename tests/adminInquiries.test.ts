import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  ADMIN_INQUIRIES_FUNCTION,
  createAdminInquiryService,
} from '../src/services/adminInquiryCore.ts'
import {
  computeAdminInquiryStats,
  filterAdminBulkInquiries,
  filterAdminContactInquiries,
  isValidBulkInquiryStatus,
  isValidContactInquiryStatus,
  VALID_BULK_INQUIRY_STATUSES,
  VALID_CONTACT_INQUIRY_STATUSES,
} from '../src/services/adminInquiryUtils.ts'
import type { AdminSupabaseUserLike } from '../src/services/adminVerificationUtils.ts'
import type {
  SupabaseBulkInquiryRow,
  SupabaseContactInquiryRow,
} from '../src/services/inquiryUtils.ts'

const ADMIN_USER: AdminSupabaseUserLike = {
  id: 'admin-1',
  app_metadata: { role: 'admin' },
  user_metadata: {},
}

const SPOOFED_USER_META_ADMIN: AdminSupabaseUserLike = {
  id: 'attacker-1',
  app_metadata: { role: 'customer' },
  user_metadata: { role: 'admin', is_admin: true },
}

const SAMPLE_BULK_ROWS: SupabaseBulkInquiryRow[] = [
  {
    id: 'bulk-101',
    user_id: 'u-rest-1',
    buyer_segment: 'horeca',
    business_name: 'Spice Courtyard Hotel',
    contact_name: 'Rohan Kulkarni',
    contact_phone: '+91 98220 11122',
    city: 'Pune',
    daily_volume: '50-150 kg / day',
    preferred_categories: ['vegetables', 'fruits'],
    notes: 'Require 5:30 AM kitchen gate dispatch',
    status: 'new',
    created_at: '2026-12-03T08:00:00Z',
    updated_at: '2026-12-03T08:00:00Z',
  },
  {
    id: 'bulk-102',
    user_id: null,
    buyer_segment: 'retailer',
    business_name: 'Annapurna Supermart',
    contact_name: 'Meena Patil',
    contact_phone: '9845012345',
    city: 'Bengaluru',
    daily_volume: '25-50 kg / day',
    preferred_categories: ['grains'],
    notes: 'GST rate sheet requested',
    status: 'quoted',
    created_at: '2026-12-02T10:00:00Z',
    updated_at: '2026-12-02T14:00:00Z',
  },
]

const SAMPLE_CONTACT_ROWS: SupabaseContactInquiryRow[] = [
  {
    id: 'contact-201',
    user_id: null,
    full_name: 'Asha Menon',
    email: 'asha@example.com',
    inquiry_type: 'Customer Order Support',
    message: 'Need GST invoice copy for order FSL-2026-4411.',
    status: 'open',
    created_at: '2026-12-03T09:15:00Z',
    updated_at: '2026-12-03T09:15:00Z',
  },
  {
    id: 'contact-202',
    user_id: 'u-farmer-5',
    full_name: 'Suresh Deshmukh',
    email: 'suresh@example.in',
    inquiry_type: 'Farmer / FPO Onboarding',
    message: 'Registered 12 growers from Nashik cluster.',
    status: 'resolved',
    created_at: '2026-12-01T11:30:00Z',
    updated_at: '2026-12-02T09:00:00Z',
  },
]

function createMockAdminInquiryClient(options?: {
  edgeError?: string
  serverHttpError?: string
}) {
  const bulkStore = SAMPLE_BULK_ROWS.map((row) => ({ ...row }))
  const contactStore = SAMPLE_CONTACT_ROWS.map((row) => ({ ...row }))
  const invocations: Array<{ fnName: string; body: Record<string, unknown> }> = []

  const client = {
    functions: {
      async invoke<T>(
        fnName: string,
        invokeOptions?: { body?: unknown },
      ): Promise<{ data: T | null; error: { message: string } | null }> {
        const body = (invokeOptions?.body ?? {}) as Record<string, unknown>
        invocations.push({ fnName, body })

        if (options?.serverHttpError) {
          return { data: null, error: { message: options.serverHttpError } }
        }
        if (options?.edgeError) {
          return { data: { error: options.edgeError } as T, error: null }
        }

        if (body.action === 'list') {
          return {
            data: {
              bulkInquiries: bulkStore,
              contactInquiries: contactStore,
            } as T,
            error: null,
          }
        }

        if (body.action === 'update_bulk_status') {
          const idx = bulkStore.findIndex((item) => item.id === body.inquiryId)
          if (idx < 0) {
            return { data: { error: 'Bulk inquiry not found.' } as T, error: null }
          }
          bulkStore[idx] = {
            ...bulkStore[idx],
            status: String(body.status),
            updated_at: '2026-12-03T19:40:00Z',
          }
          return { data: { bulkInquiry: bulkStore[idx] } as T, error: null }
        }

        if (body.action === 'update_contact_status') {
          const idx = contactStore.findIndex((item) => item.id === body.inquiryId)
          if (idx < 0) {
            return { data: { error: 'Contact inquiry not found.' } as T, error: null }
          }
          contactStore[idx] = {
            ...contactStore[idx],
            status: String(body.status),
            updated_at: '2026-12-03T19:40:00Z',
          }
          return { data: { contactInquiry: contactStore[idx] } as T, error: null }
        }

        return { data: { error: 'Unsupported action.' } as T, error: null }
      },
    },
  }

  return { client, invocations }
}

describe('Phase 6 Admin Bulk & Contact Inquiry Management', () => {
  it('blocks unauthorized users and user_metadata admin spoofing before invoking Edge Function', async () => {
    const mock = createMockAdminInquiryClient()
    const service = createAdminInquiryService(mock.client)

    for (const nonAdmin of [
      null,
      undefined,
      { id: 'c1', app_metadata: { role: 'customer' }, user_metadata: {} },
      { id: 'r1', app_metadata: { role: 'restaurant' }, user_metadata: {} },
      { id: 'f1', app_metadata: { role: 'farmer' }, user_metadata: {} },
      SPOOFED_USER_META_ADMIN,
    ]) {
      await assert.rejects(() => service.listAllInquiries(nonAdmin), /Unauthorized/)
      await assert.rejects(
        () =>
          service.updateBulkInquiryStatus(nonAdmin, {
            inquiryId: 'bulk-101',
            status: 'contacted',
          }),
        /Unauthorized/,
      )
      await assert.rejects(
        () =>
          service.updateContactInquiryStatus(nonAdmin, {
            inquiryId: 'contact-201',
            status: 'resolved',
          }),
        /Unauthorized/,
      )
    }

    assert.equal(mock.invocations.length, 0)
  })

  it('retrieves both bulk and contact inquiries through admin-inquiries Edge Function and computes stats/filters', async () => {
    const mock = createMockAdminInquiryClient()
    const service = createAdminInquiryService(mock.client)

    const result = await service.listAllInquiries(ADMIN_USER)
    assert.equal(mock.invocations.length, 1)
    assert.equal(mock.invocations[0].fnName, ADMIN_INQUIRIES_FUNCTION)
    assert.equal(mock.invocations[0].body.action, 'list')
    assert.equal(result.bulkInquiries.length, 2)
    assert.equal(result.contactInquiries.length, 2)
    assert.equal(result.bulkInquiries[0].businessName, 'Spice Courtyard Hotel')
    assert.deepEqual(result.bulkInquiries[0].preferredCategories, [
      'vegetables',
      'fruits',
    ])
    assert.equal(result.contactInquiries[0].email, 'asha@example.com')

    const stats = computeAdminInquiryStats(
      result.bulkInquiries,
      result.contactInquiries,
    )
    assert.deepEqual(stats, {
      totalInquiries: 4,
      bulkCount: 2,
      contactCount: 2,
      openOrNewCount: 2,
    })

    assert.equal(
      filterAdminBulkInquiries(result.bulkInquiries, 'bengaluru', 'all').length,
      1,
    )
    assert.equal(
      filterAdminBulkInquiries(result.bulkInquiries, '', 'quoted').length,
      1,
    )
    assert.equal(
      filterAdminContactInquiries(result.contactInquiries, 'nashik', 'all').length,
      1,
    )
    assert.equal(
      filterAdminContactInquiries(result.contactInquiries, '', 'open').length,
      1,
    )
  })

  it('updates bulk and contact inquiry statuses cleanly for every valid database status', async () => {
    const mock = createMockAdminInquiryClient()
    const service = createAdminInquiryService(mock.client)

    assert.deepEqual(VALID_BULK_INQUIRY_STATUSES, [
      'new',
      'contacted',
      'quoted',
      'active_supply',
      'closed',
    ])
    assert.deepEqual(VALID_CONTACT_INQUIRY_STATUSES, [
      'open',
      'in_progress',
      'resolved',
    ])

    for (const status of VALID_BULK_INQUIRY_STATUSES) {
      const updated = await service.updateBulkInquiryStatus(ADMIN_USER, {
        inquiryId: 'bulk-101',
        status,
      })
      assert.equal(updated.status, status)
    }

    for (const status of VALID_CONTACT_INQUIRY_STATUSES) {
      const updated = await service.updateContactInquiryStatus(ADMIN_USER, {
        inquiryId: 'contact-201',
        status,
      })
      assert.equal(updated.status, status)
    }
  })

  it('rejects invalid statuses, missing IDs, and propagates Edge Function authorization errors', async () => {
    const mock = createMockAdminInquiryClient()
    const service = createAdminInquiryService(mock.client)

    assert.equal(isValidBulkInquiryStatus('open'), false)
    assert.equal(isValidBulkInquiryStatus('active_supply'), true)
    assert.equal(isValidContactInquiryStatus('new'), false)
    assert.equal(isValidContactInquiryStatus('in_progress'), true)

    await assert.rejects(
      () =>
        service.updateBulkInquiryStatus(ADMIN_USER, {
          inquiryId: 'bulk-101',
          status: 'open' as never,
        }),
      /Invalid bulk inquiry status/,
    )
    await assert.rejects(
      () =>
        service.updateContactInquiryStatus(ADMIN_USER, {
          inquiryId: 'contact-201',
          status: 'closed' as never,
        }),
      /Invalid contact inquiry status/,
    )
    await assert.rejects(
      () =>
        service.updateBulkInquiryStatus(ADMIN_USER, {
          inquiryId: '   ',
          status: 'contacted',
        }),
      /Inquiry ID is required/,
    )
    assert.equal(mock.invocations.length, 0)

    const forbiddenServer = createAdminInquiryService(
      createMockAdminInquiryClient({
        edgeError: 'Forbidden: administrator authorization required.',
      }).client,
    )
    await assert.rejects(
      () => forbiddenServer.listAllInquiries(ADMIN_USER),
      /Forbidden/,
    )
  })
})
