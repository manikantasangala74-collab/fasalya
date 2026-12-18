import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it } from 'node:test'

import {
  handleAdminFarmerVerificationRequest,
  type AdminFarmerVerificationDeps,
  type AdminUserLike,
} from '../supabase/functions/admin-farmer-verification/handler.ts'
import {
  handleAdminInquiriesRequest,
  type AdminInquiriesDeps,
} from '../supabase/functions/admin-inquiries/handler.ts'

const VALID_ADMIN_ID = '11111111-1111-4111-8111-111111111111'
const VALID_FARMER_PROFILE_ID = '22222222-2222-4222-8222-222222222222'
const VALID_BUSINESS_PROFILE_ID = '33333333-3333-4333-8333-333333333333'
const VALID_INQUIRY_ID = '44444444-4444-4444-8444-444444444444'

function makeRequest(
  body: string,
  options: { method?: string; authHeader?: string | null } = {},
): Request {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }
  if (options.authHeader !== null) {
    headers.Authorization = options.authHeader ?? 'Bearer test-jwt-token'
  }
  return new Request('https://example.supabase.co/functions/v1/test', {
    method: options.method ?? 'POST',
    headers,
    body: (options.method ?? 'POST') === 'POST' ? body : undefined,
  })
}

function createFarmerVerificationDeps(options: {
  user?: AdminUserLike | null
  authError?: { message: string } | null
  onRpc?: (fn: string, args: Record<string, unknown>) => { data: unknown; error: { message: string } | null }
} = {}) {
  let serviceClientCreated = 0
  const rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = []

  const deps: AdminFarmerVerificationDeps = {
    env: {
      supabaseUrl: 'https://sylchafrtbmczdqzjoyz.supabase.co',
      supabaseAnonKey: 'anon-test-key',
      serviceRoleKey: 'service-test-key',
    },
    createCallerClient: () => ({
      auth: {
        getUser: async () => ({
          data: {
            user:
              options.user !== undefined
                ? options.user
                : { id: VALID_ADMIN_ID, app_metadata: { role: 'admin' } },
          },
          error: options.authError ?? null,
        }),
      },
    }),
    createServiceClient: () => {
      serviceClientCreated += 1
      return {
        from: () => ({
          select: () => ({
            order: async () => ({ data: [], error: null }),
            in: () => ({
              order: async () => ({ data: [], error: null }),
            }),
          }),
        }),
        rpc: async (fn, args) => {
          rpcCalls.push({ fn, args })
          if (options.onRpc) {
            return options.onRpc(fn, args)
          }
          return { data: [{ id: VALID_FARMER_PROFILE_ID }], error: null }
        },
      }
    },
  }

  return {
    deps,
    getServiceClientCreated: () => serviceClientCreated,
    rpcCalls,
  }
}

function createInquiriesDeps(options: {
  user?: AdminUserLike | null
  authError?: { message: string } | null
  onUpdate?: (
    table: string,
    values: Record<string, unknown>,
    id: string,
  ) => { data: unknown; error: { message: string } | null }
} = {}) {
  let serviceClientCreated = 0
  const updateCalls: Array<{
    table: string
    values: Record<string, unknown>
    id: string
  }> = []

  const deps: AdminInquiriesDeps = {
    env: {
      supabaseUrl: 'https://sylchafrtbmczdqzjoyz.supabase.co',
      supabaseAnonKey: 'anon-test-key',
      serviceRoleKey: 'service-test-key',
    },
    createCallerClient: () => ({
      auth: {
        getUser: async () => ({
          data: {
            user:
              options.user !== undefined
                ? options.user
                : { id: VALID_ADMIN_ID, app_metadata: { role: 'admin' } },
          },
          error: options.authError ?? null,
        }),
      },
    }),
    createServiceClient: () => {
      serviceClientCreated += 1
      return {
        from: (table) => ({
          select: () => ({
            order: async () => ({ data: [], error: null }),
          }),
          update: (values) => ({
            eq: (_column, value) => ({
              select: () => ({
                maybeSingle: async () => {
                  updateCalls.push({ table, values, id: value })
                  if (options.onUpdate) {
                    return options.onUpdate(table, values, value)
                  }
                  return { data: { id: value, ...values }, error: null }
                },
              }),
            }),
          }),
        }),
      }
    },
  }

  return {
    deps,
    getServiceClientCreated: () => serviceClientCreated,
    updateCalls,
  }
}

describe('Edge Function: admin-farmer-verification', () => {
  it('enforces auth and trusted app_metadata before creating service client', async () => {
    const missingAuth = createFarmerVerificationDeps()
    const missingRes = await handleAdminFarmerVerificationRequest(
      makeRequest(JSON.stringify({ action: 'list' }), { authHeader: null }),
      missingAuth.deps,
    )
    assert.equal(missingRes.status, 401)
    assert.equal(missingAuth.getServiceClientCreated(), 0)

    const spoofedAdmin = createFarmerVerificationDeps({
      user: {
        id: VALID_ADMIN_ID,
        app_metadata: { role: 'customer' },
      },
    })
    const forbiddenRes = await handleAdminFarmerVerificationRequest(
      makeRequest(JSON.stringify({ action: 'list' })),
      spoofedAdmin.deps,
    )
    assert.equal(forbiddenRes.status, 403)
    assert.equal(spoofedAdmin.getServiceClientCreated(), 0)
  })

  it('returns HTTP 400 on malformed JSON or non-object payloads instead of HTTP 500', async () => {
    for (const rawBody of ['{broken-json', '', '["list"]', 'null']) {
      const ctx = createFarmerVerificationDeps()
      const res = await handleAdminFarmerVerificationRequest(
        makeRequest(rawBody),
        ctx.deps,
      )
      assert.equal(res.status, 400, `Expected 400 for body: ${rawBody}`)
      assert.equal(ctx.getServiceClientCreated(), 0)
      const json = (await res.json()) as { error?: string }
      assert.ok(json.error)
    }
  })

  it('returns HTTP 400 for invalid farmerProfileId and profileId UUIDs before RPCs run', async () => {
    for (const badId of ['fp-1', '12345', 'not-a-uuid', '22222222-2222-4222-8222-22222222222Z']) {
      const farmerCtx = createFarmerVerificationDeps()
      const farmerRes = await handleAdminFarmerVerificationRequest(
        makeRequest(
          JSON.stringify({
            action: 'verify',
            farmerProfileId: badId,
            decision: 'approved',
          }),
        ),
        farmerCtx.deps,
      )
      assert.equal(farmerRes.status, 400)
      assert.equal(farmerCtx.rpcCalls.length, 0)

      const businessCtx = createFarmerVerificationDeps()
      const businessRes = await handleAdminFarmerVerificationRequest(
        makeRequest(
          JSON.stringify({
            action: 'verify_business',
            profileId: badId,
            decision: 'approved',
          }),
        ),
        businessCtx.deps,
      )
      assert.equal(businessRes.status, 400)
      assert.equal(businessCtx.rpcCalls.length, 0)
    }
  })

  it('accepts valid UUIDs for verify and verify_business and invokes expected RPCs', async () => {
    const ctx = createFarmerVerificationDeps()

    const farmerRes = await handleAdminFarmerVerificationRequest(
      makeRequest(
        JSON.stringify({
          action: 'verify',
          farmerProfileId: `  ${VALID_FARMER_PROFILE_ID}  `,
          decision: 'rejected',
          rejectionReason: 'Incomplete FPO details',
        }),
      ),
      ctx.deps,
    )
    assert.equal(farmerRes.status, 200)
    assert.deepEqual(ctx.rpcCalls[0], {
      fn: 'verify_farmer_application',
      args: {
        p_farmer_profile_id: VALID_FARMER_PROFILE_ID,
        p_decision: 'rejected',
        p_verifier_id: VALID_ADMIN_ID,
        p_rejection_reason: 'Incomplete FPO details',
      },
    })

    const businessRes = await handleAdminFarmerVerificationRequest(
      makeRequest(
        JSON.stringify({
          action: 'verify_business',
          profileId: VALID_BUSINESS_PROFILE_ID,
          decision: 'approved',
        }),
      ),
      ctx.deps,
    )
    assert.equal(businessRes.status, 200)
    assert.deepEqual(ctx.rpcCalls[1], {
      fn: 'verify_business_account',
      args: {
        p_profile_id: VALID_BUSINESS_PROFILE_ID,
        p_decision: 'approved',
        p_verifier_id: VALID_ADMIN_ID,
        p_rejection_reason: null,
      },
    })
  })
})

describe('Edge Function: admin-inquiries', () => {
  it('enforces auth and trusted app_metadata before creating service client', async () => {
    const missingAuth = createInquiriesDeps()
    const missingRes = await handleAdminInquiriesRequest(
      makeRequest(JSON.stringify({ action: 'list' }), { authHeader: null }),
      missingAuth.deps,
    )
    assert.equal(missingRes.status, 401)
    assert.equal(missingAuth.getServiceClientCreated(), 0)

    const nonAdmin = createInquiriesDeps({
      user: {
        id: VALID_ADMIN_ID,
        app_metadata: { role: 'farmer' },
      },
    })
    const forbiddenRes = await handleAdminInquiriesRequest(
      makeRequest(JSON.stringify({ action: 'list' })),
      nonAdmin.deps,
    )
    assert.equal(forbiddenRes.status, 403)
    assert.equal(nonAdmin.getServiceClientCreated(), 0)
  })

  it('returns HTTP 400 on malformed JSON or non-object payloads instead of HTTP 500', async () => {
    for (const rawBody of ['{"action":', '', '["list"]', '42']) {
      const ctx = createInquiriesDeps()
      const res = await handleAdminInquiriesRequest(
        makeRequest(rawBody),
        ctx.deps,
      )
      assert.equal(res.status, 400, `Expected 400 for body: ${rawBody}`)
      assert.equal(ctx.getServiceClientCreated(), 0)
      const json = (await res.json()) as { error?: string }
      assert.ok(json.error)
    }
  })

  it('returns HTTP 400 for invalid inquiryId UUIDs before database updates run', async () => {
    for (const badId of ['inq-1', 'abc', '44444444-4444-4444-8444-44444444444']) {
      const bulkCtx = createInquiriesDeps()
      const bulkRes = await handleAdminInquiriesRequest(
        makeRequest(
          JSON.stringify({
            action: 'update_bulk_status',
            inquiryId: badId,
            status: 'contacted',
          }),
        ),
        bulkCtx.deps,
      )
      assert.equal(bulkRes.status, 400)
      assert.equal(bulkCtx.updateCalls.length, 0)

      const contactCtx = createInquiriesDeps()
      const contactRes = await handleAdminInquiriesRequest(
        makeRequest(
          JSON.stringify({
            action: 'update_contact_status',
            inquiryId: badId,
            status: 'resolved',
          }),
        ),
        contactCtx.deps,
      )
      assert.equal(contactRes.status, 400)
      assert.equal(contactCtx.updateCalls.length, 0)
    }
  })

  it('accepts valid inquiryId UUIDs for bulk and contact updates', async () => {
    const ctx = createInquiriesDeps()

    const bulkRes = await handleAdminInquiriesRequest(
      makeRequest(
        JSON.stringify({
          action: 'update_bulk_status',
          inquiryId: ` ${VALID_INQUIRY_ID} `,
          status: 'quoted',
        }),
      ),
      ctx.deps,
    )
    assert.equal(bulkRes.status, 200)
    assert.deepEqual(ctx.updateCalls[0], {
      table: 'bulk_inquiries',
      values: { status: 'quoted' },
      id: VALID_INQUIRY_ID,
    })

    const contactRes = await handleAdminInquiriesRequest(
      makeRequest(
        JSON.stringify({
          action: 'update_contact_status',
          inquiryId: VALID_INQUIRY_ID,
          status: 'resolved',
        }),
      ),
      ctx.deps,
    )
    assert.equal(contactRes.status, 200)
    assert.deepEqual(ctx.updateCalls[1], {
      table: 'contact_inquiries',
      values: { status: 'resolved' },
      id: VALID_INQUIRY_ID,
    })
  })
})

describe('Edge Function entrypoints client and doc checks', () => {
  it('configures persistSession: false and autoRefreshToken: false on caller and service clients', () => {
    const farmerEntry = readFileSync(
      resolve('supabase/functions/admin-farmer-verification/index.ts'),
      'utf8',
    )
    const inquiryEntry = readFileSync(
      resolve('supabase/functions/admin-inquiries/index.ts'),
      'utf8',
    )

    for (const source of [farmerEntry, inquiryEntry]) {
      const authMatches = source.match(
        /auth:\s*\{\s*persistSession:\s*false,\s*autoRefreshToken:\s*false\s*\}/g,
      )
      assert.equal(
        authMatches?.length,
        2,
        'Expected both caller and service Supabase clients to disable session persistence and token auto-refresh.',
      )
    }

    assert.equal(farmerEntry.includes('approve_farmer_verification'), false)
    assert.equal(farmerEntry.includes('verify_farmer_application'), true)
  })
})
