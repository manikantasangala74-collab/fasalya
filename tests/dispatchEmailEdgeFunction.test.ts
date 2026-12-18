import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { dispatchPendingEmails } from '../supabase/functions/dispatch-notification-emails/dispatcher.ts'
import {
  handleDispatchHttpRequest,
  type DispatchEnvConfig,
} from '../supabase/functions/dispatch-notification-emails/handler.ts'
import { createResendTransport } from '../supabase/functions/dispatch-notification-emails/resendClient.ts'
import { createSupabaseEmailRepository } from '../supabase/functions/dispatch-notification-emails/supabaseRepo.ts'
import { renderNotificationEmail } from '../supabase/functions/dispatch-notification-emails/templates.ts'
import type {
  ClaimedEmailNotification,
  FinalizeDeliveryInput,
  FinalizedNotificationSummary,
  NotificationEmailRepository,
  RenewLeaseResult,
  VerifyDispatchResult,
} from '../supabase/functions/dispatch-notification-emails/types.ts'

interface InMemoryJobState {
  claimed: ClaimedEmailNotification
  status: 'pending' | 'sent' | 'failed' | 'cancelled'
  attempts: number
  claimToken: string | null
  leaseExpiresAtMs: number | null
  leaseRenewals: number
  nextRetryAtMs: number | null
  providerId: string | null
  lastError: string | null
  consentEnabled: boolean
  emailVerified: boolean
  recipientEmail: string
  preferredLanguage: string
}

function makeUuid(suffix: number): string {
  return `10000000-0000-4000-8000-${String(suffix).padStart(12, '0')}`
}

function createJobState(
  idx: number,
  overrides: Partial<InMemoryJobState> & {
    event_type?: string
    metadata?: Record<string, unknown>
    preferred_language?: string
  } = {},
): InMemoryJobState {
  const notificationId = makeUuid(idx)
  const recipientId = makeUuid(100 + idx)
  const preferredLanguage =
    overrides.preferredLanguage ?? overrides.preferred_language ?? 'en'
  const recipientEmail =
    overrides.recipientEmail ?? `user${idx}@fasalya.invalid`

  return {
    claimed: {
      notification_id: notificationId,
      claim_token: `20000000-0000-4000-8000-${String(idx).padStart(12, '0')}`,
      lease_expires_at: new Date(1_700_000_300_000).toISOString(),
      idempotency_key: `fasalya-notif:${notificationId}`,
      recipient_id: recipientId,
      recipient_email: recipientEmail,
      recipient_name: `Test User ${idx}`,
      recipient_role: 'customer',
      preferred_language: preferredLanguage,
      event_type: overrides.event_type ?? 'order_confirmed',
      title: `Order FAS-100${idx} confirmed`,
      body: `Your order FAS-100${idx} is confirmed.`,
      entity_type: 'order',
      entity_id: makeUuid(200 + idx),
      metadata: overrides.metadata ?? {
        order_id: makeUuid(200 + idx),
        order_number: `FAS-100${idx}`,
        status: 'confirmed',
        buyer_segment: 'household',
        total_amount: 420,
      },
      dedupe_key: `order_confirmed:${notificationId}`,
      email_attempts: 0,
      created_at: new Date(1_700_000_000_000).toISOString(),
    },
    status: overrides.status ?? 'pending',
    attempts: overrides.attempts ?? 0,
    claimToken: null,
    leaseExpiresAtMs: null,
    leaseRenewals: overrides.leaseRenewals ?? 0,
    nextRetryAtMs: overrides.nextRetryAtMs ?? null,
    providerId: null,
    lastError: null,
    consentEnabled: overrides.consentEnabled ?? true,
    emailVerified: overrides.emailVerified ?? true,
    recipientEmail,
    preferredLanguage,
  }
}

function createStatefulMockRepo(
  jobs: InMemoryJobState[],
  nowFn: () => number,
  hooks?: {
    onBeforeVerify?: (job: InMemoryJobState) => void
  },
): NotificationEmailRepository {
  let tokenCounter = 1

  function findJob(notificationId: string): InMemoryJobState {
    const found = jobs.find((j) => j.claimed.notification_id === notificationId)
    if (!found) {
      throw new Error(`Email job for notification ${notificationId} not found.`)
    }
    return found
  }

  function assertActiveLease(job: InMemoryJobState, claimToken: string): void {
    if (
      job.status !== 'pending' ||
      job.claimToken !== claimToken
    ) {
      throw new Error(
        `Stale or invalid email claim token for notification ${job.claimed.notification_id}.`,
      )
    }
    if (job.leaseExpiresAtMs === null || job.leaseExpiresAtMs <= nowFn()) {
      throw new Error(
        `Expired email claim lease for notification ${job.claimed.notification_id}.`,
      )
    }
  }

  return {
    async claimPending(
      limit: number,
      notificationId?: string | null,
    ): Promise<ClaimedEmailNotification[]> {
      const now = nowFn()
      const eligible = jobs.filter(
        (j) =>
          j.status === 'pending' &&
          j.attempts < 5 &&
          (!notificationId || j.claimed.notification_id === notificationId) &&
          (j.nextRetryAtMs === null || j.nextRetryAtMs <= now) &&
          (j.leaseExpiresAtMs === null || j.leaseExpiresAtMs <= now) &&
          j.consentEnabled &&
          j.emailVerified,
      )

      return eligible.slice(0, limit).map((j) => {
        tokenCounter += 1
        j.attempts += 1
        j.claimToken = `90000000-0000-4000-8000-${String(tokenCounter).padStart(12, '0')}`
        if (j.leaseExpiresAtMs === null || j.leaseExpiresAtMs <= now) {
          j.leaseExpiresAtMs = now + 300_000
        }
        j.leaseRenewals = 0
        j.nextRetryAtMs = null
        return {
          ...j.claimed,
          claim_token: j.claimToken,
          lease_expires_at: new Date(j.leaseExpiresAtMs).toISOString(),
          email_attempts: j.attempts,
        }
      })
    },

    async renewLease(
      notificationId: string,
      claimToken: string,
    ): Promise<RenewLeaseResult> {
      const job = findJob(notificationId)
      assertActiveLease(job, claimToken)
      if (job.leaseRenewals >= 3) {
        throw new Error(
          `Maximum lease renewal limit reached for notification ${notificationId}.`,
        )
      }
      job.leaseRenewals += 1
      job.leaseExpiresAtMs = nowFn() + 300_000
      return {
        lease_expires_at: new Date(job.leaseExpiresAtMs).toISOString(),
        lease_renewals: job.leaseRenewals,
      }
    },

    async verifyDispatch(
      notificationId: string,
      claimToken: string,
    ): Promise<VerifyDispatchResult> {
      const job = findJob(notificationId)
      hooks?.onBeforeVerify?.(job)
      assertActiveLease(job, claimToken)

      if (!job.consentEnabled || !job.emailVerified) {
        job.status = 'cancelled'
        job.claimToken = null
        job.leaseExpiresAtMs = null
        return {
          can_send: false,
          recipient_email: null,
          recipient_name: null,
          preferred_language: null,
          skip_reason: 'Consent revoked or recipient ineligible before dispatch.',
        }
      }

      return {
        can_send: true,
        recipient_email: job.recipientEmail,
        recipient_name: job.claimed.recipient_name,
        preferred_language: job.preferredLanguage,
        skip_reason: null,
      }
    },

    async finalizeDelivery(
      input: FinalizeDeliveryInput,
    ): Promise<FinalizedNotificationSummary> {
      const job = findJob(input.notificationId)
      assertActiveLease(job, input.claimToken)

      if (input.outcome === 'sent') {
        job.status = 'sent'
        job.providerId = input.providerId ?? null
        job.claimToken = null
        job.leaseExpiresAtMs = null
        job.lastError = null
        return { id: input.notificationId, email_status: 'sent' }
      }

      if (input.outcome === 'failed_permanent') {
        job.status = 'failed'
        job.claimToken = null
        job.leaseExpiresAtMs = null
        job.lastError = input.error ?? 'Permanent failure'
        return { id: input.notificationId, email_status: 'failed' }
      }

      if (input.outcome === 'failed_retryable') {
        job.claimToken = null
        job.leaseExpiresAtMs = null
        job.lastError = input.error ?? 'Retryable failure'
        if (job.attempts >= 5) {
          job.status = 'failed'
          job.nextRetryAtMs = null
          return { id: input.notificationId, email_status: 'failed' }
        }
        job.status = 'pending'
        job.nextRetryAtMs = nowFn() + (input.retryAfterSeconds ?? 60) * 1000
        return { id: input.notificationId, email_status: 'pending' }
      }

      job.status = 'cancelled'
      job.claimToken = null
      job.leaseExpiresAtMs = null
      return { id: input.notificationId, email_status: 'not_required' }
    },
  }
}

test('Resend transport sends Idempotency-Key, Bearer secret, and classifies responses accurately', async () => {
  const capturedCalls: Array<{
    url: string
    headers: Record<string, string>
    body: Record<string, unknown>
  }> = []

  const transport = createResendTransport({
    apiKey: 're_test_secret_123',
    timeoutMs: 250,
    fetchFn: async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString()
      const headers = (init?.headers ?? {}) as Record<string, string>
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      capturedCalls.push({ url, headers, body })

      if (body.to && Array.isArray(body.to) && body.to[0] === 'ok@fasalya.invalid') {
        return new Response(JSON.stringify({ id: 're_email_900' }), { status: 200 })
      }
      if (body.to && Array.isArray(body.to) && body.to[0] === 'ratelimit@fasalya.invalid') {
        return new Response(
          JSON.stringify({ name: 'rate_limit_exceeded', message: 'Slow down' }),
          { status: 429, headers: { 'Retry-After': '120' } },
        )
      }
      if (body.to && Array.isArray(body.to) && body.to[0] === 'bad@fasalya.invalid') {
        return new Response(
          JSON.stringify({ name: 'validation_error', message: 'Invalid email domain' }),
          { status: 422 },
        )
      }
      if (body.to && Array.isArray(body.to) && body.to[0] === 'garbled@fasalya.invalid') {
        return new Response('NOT_JSON{{{', { status: 200 })
      }
      if (body.to && Array.isArray(body.to) && body.to[0] === 'timeout@fasalya.invalid') {
        const abortErr = new Error('The operation was aborted.')
        abortErr.name = 'AbortError'
        throw abortErr
      }
      return new Response('Upstream gateway error', { status: 503 })
    },
  })

  const baseReq = {
    from: 'FASALYA <notifications@fasalya.example>',
    subject: 'Test Subject',
    html: '<p>Hello</p>',
    text: 'Hello',
    idempotencyKey: 'fasalya-notif:abc',
  }

  const ok = await transport.send({ ...baseReq, to: 'ok@fasalya.invalid' })
  assert.deepEqual(ok, { status: 'sent', providerId: 're_email_900' })
  assert.equal(capturedCalls[0].url, 'https://api.resend.com/emails')
  assert.equal(capturedCalls[0].headers.Authorization, 'Bearer re_test_secret_123')
  assert.equal(capturedCalls[0].headers['Idempotency-Key'], 'fasalya-notif:abc')

  const limited = await transport.send({ ...baseReq, to: 'ratelimit@fasalya.invalid' })
  assert.equal(limited.status, 'failed_retryable')
  if (limited.status === 'failed_retryable') {
    assert.equal(limited.retryAfterSeconds, 120)
    assert.match(limited.error, /rate_limit_exceeded/i)
  }

  const perm = await transport.send({ ...baseReq, to: 'bad@fasalya.invalid' })
  assert.equal(perm.status, 'failed_permanent')
  if (perm.status === 'failed_permanent') {
    assert.match(perm.error, /validation_error/i)
  }

  const garbled = await transport.send({ ...baseReq, to: 'garbled@fasalya.invalid' })
  assert.equal(garbled.status, 'failed_retryable')

  const timedOut = await transport.send({ ...baseReq, to: 'timeout@fasalya.invalid' })
  assert.equal(timedOut.status, 'failed_retryable')
  if (timedOut.status === 'failed_retryable') {
    assert.match(timedOut.error, /timed out/i)
  }
})

test('Email templates render localized HTML and plain text for en, kn, te, hi and escape untrusted HTML', () => {
  const languages = ['en', 'kn', 'te', 'hi'] as const
  const events = [
    'order_confirmed',
    'order_status_updated',
    'order_item_status_updated',
    'order_cancelled',
    'farmer_new_order',
    'farmer_order_cancelled',
    'farmer_verification_updated',
    'farmer_registered',
    'bulk_inquiry_submitted',
    'contact_inquiry_submitted',
  ]

  for (const lang of languages) {
    for (const eventType of events) {
      const state = createJobState(1, {
        event_type: eventType,
        preferred_language: lang,
        metadata: {
          order_number: 'FAS-999',
          status: 'packed',
          total_amount: 1250,
          product_name: 'Fresh Tomatoes',
          farm_name: '<script>alert("xss")</script>Green Valley Farm',
          farmer_name: 'Ramesh',
          district: 'Mysuru',
          state: 'Karnataka',
          verification_status: 'approved',
          business_name: 'Kaveri Kitchen',
          daily_volume: '50 kg/day',
          full_name: 'Anita',
          inquiry_type: 'Support',
        },
      })

      const rendered = renderNotificationEmail(state.claimed, {
        recipientName: '<b>Buyer</b>',
        preferredLanguage: lang,
        appBaseUrl: 'https://fasalya.example/orders',
      })

      assert.equal(rendered.language, lang)
      assert.ok(rendered.subject.length > 0)
      assert.ok(rendered.text.includes('FASALYA'))
      assert.ok(rendered.html.includes('https://fasalya.example/orders'))
      assert.ok(!rendered.html.includes('<script>alert'))
      assert.ok(!rendered.html.includes('<b>Buyer</b>'))
    }
  }

  // javascript: action links must be dropped
  const xssLinkState = createJobState(2)
  const sanitized = renderNotificationEmail(xssLinkState.claimed, {
    appBaseUrl: 'javascript:alert(1)',
  })
  assert.ok(!sanitized.html.includes('javascript:'))
})

test('Dispatcher delivers email idempotently once and prevents duplicate sends on re-run', async () => {
  let nowMs = 1_700_000_000_000
  const job = createJobState(1)
  const repo = createStatefulMockRepo([job], () => nowMs)
  const sentKeys: string[] = []

  const transport = createResendTransport({
    apiKey: 're_test_key',
    fetchFn: async (_url, init) => {
      const headers = (init?.headers ?? {}) as Record<string, string>
      sentKeys.push(headers['Idempotency-Key'])
      return new Response(JSON.stringify({ id: 're_sent_101' }), { status: 200 })
    },
  })

  const firstRun = await dispatchPendingEmails(repo, transport, {
    fromEmail: 'FASALYA <no-reply@fasalya.invalid>',
    now: () => nowMs,
  })
  assert.equal(firstRun.claimed, 1)
  assert.equal(firstRun.sent, 1)
  assert.equal(firstRun.leaseRenewed, 0)
  assert.deepEqual(sentKeys, [`fasalya-notif:${job.claimed.notification_id}`])
  assert.equal(job.status, 'sent')
  assert.equal(job.providerId, 're_sent_101')

  // Second run must claim zero jobs and send zero duplicate emails
  nowMs += 60_000
  const secondRun = await dispatchPendingEmails(repo, transport, {
    fromEmail: 'FASALYA <no-reply@fasalya.invalid>',
    now: () => nowMs,
  })
  assert.equal(secondRun.claimed, 0)
  assert.equal(secondRun.sent, 0)
  assert.equal(sentKeys.length, 1)
})

test('Dispatcher retries transient failures with identical Idempotency-Key up to 5 attempts and stops on permanent error', async () => {
  let nowMs = 1_700_000_000_000
  const retryThenSend = createJobState(1)
  const alwaysRetry = createJobState(2)
  const permFail = createJobState(3)

  const repo = createStatefulMockRepo(
    [retryThenSend, alwaysRetry, permFail],
    () => nowMs,
  )

  const seenAttempts = new Map<string, number>()
  const transport = createResendTransport({
    apiKey: 're_test_key',
    fetchFn: async (_url, init) => {
      const headers = (init?.headers ?? {}) as Record<string, string>
      const key = headers['Idempotency-Key']
      const attempt = (seenAttempts.get(key) ?? 0) + 1
      seenAttempts.set(key, attempt)

      if (key === permFail.claimed.idempotency_key) {
        return new Response(
          JSON.stringify({ message: 'Mailbox unavailable' }),
          { status: 422 },
        )
      }
      if (key === retryThenSend.claimed.idempotency_key && attempt >= 2) {
        return new Response(JSON.stringify({ id: 're_recovered_2' }), { status: 200 })
      }
      return new Response(JSON.stringify({ message: 'Try again later' }), {
        status: 429,
        headers: { 'Retry-After': '30' },
      })
    },
  })

  // Attempt 1 across 3 jobs: permFail stops immediately, other 2 schedule retry
  const run1 = await dispatchPendingEmails(repo, transport, {
    fromEmail: 'FASALYA <no-reply@fasalya.invalid>',
    now: () => nowMs,
  })
  assert.equal(run1.claimed, 3)
  assert.equal(run1.failedPermanent, 1)
  assert.equal(run1.retried, 2)
  assert.equal(permFail.status, 'failed')

  // Immediately re-running before next_retry_at (30s) claims 0
  const runTooEarly = await dispatchPendingEmails(repo, transport, {
    fromEmail: 'FASALYA <no-reply@fasalya.invalid>',
    now: () => nowMs + 10_000,
  })
  assert.equal(runTooEarly.claimed, 0)

  // Attempt 2: retryThenSend succeeds with exact same idempotency key
  nowMs += 35_000
  const run2 = await dispatchPendingEmails(repo, transport, {
    fromEmail: 'FASALYA <no-reply@fasalya.invalid>',
    now: () => nowMs,
  })
  assert.equal(run2.claimed, 2)
  assert.equal(run2.sent, 1)
  assert.equal(run2.retried, 1)
  assert.equal(retryThenSend.status, 'sent')

  // Attempts 3..5 exhaust alwaysRetry terminally
  for (let i = 3; i <= 5; i += 1) {
    nowMs += 35_000
    const nextRun = await dispatchPendingEmails(repo, transport, {
      fromEmail: 'FASALYA <no-reply@fasalya.invalid>',
      now: () => nowMs,
    })
    assert.equal(nextRun.claimed, 1)
    if (i === 5) {
      assert.equal(nextRun.failedPermanent, 1)
      assert.equal(alwaysRetry.status, 'failed')
      assert.equal(alwaysRetry.attempts, 5)
    }
  }

  // Subsequent run must never claim exhausted job again
  nowMs += 100_000
  const runAfterExhausted = await dispatchPendingEmails(repo, transport, {
    fromEmail: 'FASALYA <no-reply@fasalya.invalid>',
    now: () => nowMs,
  })
  assert.equal(runAfterExhausted.claimed, 0)
})

test('Dispatcher renews approaching leases, aborts on consent revocation, and handles stale/expired claims safely', async () => {
  const nowMs = 1_700_000_000_000
  const needsRenew = createJobState(1)
  const revokedAfterClaim = createJobState(2)
  const stolenLease = createJobState(3)

  // Force needsRenew to appear near expiry right after claimPending returns
  let renewSpy = 0
  let sendCalls = 0

  const baseRepo = createStatefulMockRepo(
    [needsRenew, revokedAfterClaim, stolenLease],
    () => nowMs,
    {
      onBeforeVerify: (job) => {
        if (job.claimed.notification_id === revokedAfterClaim.claimed.notification_id) {
          job.consentEnabled = false
        }
        if (job.claimed.notification_id === stolenLease.claimed.notification_id) {
          job.claimToken = '99999999-9999-4999-8999-999999999999'
        }
      },
    },
  )

  const repo: NotificationEmailRepository = {
    async claimPending(limit, notificationId) {
      const rows = await baseRepo.claimPending(limit, notificationId)
      return rows.map((row) =>
        row.notification_id === needsRenew.claimed.notification_id
          ? { ...row, lease_expires_at: new Date(nowMs + 20_000).toISOString() }
          : row,
      )
    },
    async renewLease(notificationId, claimToken) {
      renewSpy += 1
      return baseRepo.renewLease(notificationId, claimToken)
    },
    verifyDispatch: baseRepo.verifyDispatch,
    finalizeDelivery: baseRepo.finalizeDelivery,
  }

  const transport = createResendTransport({
    apiKey: 're_test_key',
    fetchFn: async () => {
      sendCalls += 1
      return new Response(JSON.stringify({ id: `re_ok_${sendCalls}` }), {
        status: 200,
      })
    },
  })

  const summary = await dispatchPendingEmails(repo, transport, {
    fromEmail: 'FASALYA <no-reply@fasalya.invalid>',
    now: () => nowMs,
    leaseRenewThresholdMs: 90_000,
  })

  assert.equal(summary.claimed, 3)
  assert.equal(renewSpy, 1)
  assert.equal(summary.leaseRenewed, 1)
  assert.equal(summary.sent, 1)
  assert.equal(summary.skippedRevoked, 1)
  assert.equal(summary.staleOrExpired, 1)
  assert.equal(sendCalls, 1)
  assert.equal(revokedAfterClaim.status, 'cancelled')
})

test('Supabase repository adapter matches exact 0003 RPC names and parameter contracts', async () => {
  const rpcCalls: Array<{ fn: string; params: Record<string, unknown> }> = []
  const migration0003 = readFileSync(
    resolve(process.cwd(), 'supabase/migrations/0003_fasalya_email_notifications.sql'),
    'utf8',
  )

  const repo = createSupabaseEmailRepository({
    async rpc(fn, params = {}) {
      rpcCalls.push({ fn, params })
      if (fn === 'claim_pending_email_notifications') {
        return { data: [], error: null }
      }
      if (fn === 'renew_claimed_email_lease') {
        return {
          data: [{ lease_expires_at: '2026-12-05T12:00:00Z', lease_renewals: 1 }],
          error: null,
        }
      }
      if (fn === 'verify_claimed_email_dispatch') {
        return {
          data: [
            {
              can_send: true,
              recipient_email: 'u@fasalya.invalid',
              recipient_name: 'User',
              preferred_language: 'en',
              skip_reason: null,
            },
          ],
          error: null,
        }
      }
      return {
        data: { id: makeUuid(1), email_status: 'sent' },
        error: null,
      }
    },
  })

  await repo.claimPending(20, null)
  await repo.renewLease(makeUuid(1), makeUuid(2))
  await repo.verifyDispatch(makeUuid(1), makeUuid(2))
  const finalized = await repo.finalizeDelivery({
    notificationId: makeUuid(1),
    claimToken: makeUuid(2),
    outcome: 'sent',
    providerId: 're_1',
  })

  assert.equal(finalized.email_status, 'sent')
  assert.deepEqual(
    rpcCalls.map((c) => c.fn),
    [
      'claim_pending_email_notifications',
      'renew_claimed_email_lease',
      'verify_claimed_email_dispatch',
      'finalize_notification_email_delivery',
    ],
  )

  for (const call of rpcCalls) {
    assert.ok(
      migration0003.includes(`function public.${call.fn}`),
      `Missing RPC ${call.fn} in 0003 migration`,
    )
    for (const paramKey of Object.keys(call.params)) {
      assert.ok(
        migration0003.includes(paramKey),
        `Missing RPC parameter ${paramKey} in 0003 migration`,
      )
    }
  }
})

test('HTTP handler validates worker secrets, admin app_metadata, malformed bodies, and missing env', async () => {
  const baseEnv: DispatchEnvConfig = {
    supabaseUrl: 'https://example.supabase.co',
    supabaseAnonKey: 'anon_key_123',
    serviceRoleKey: 'service_role_key_123',
    resendApiKey: 're_key_123',
    fromEmail: 'FASALYA <notifications@fasalya.example>',
    dispatchSecret: 'worker_secret_xyz',
  }

  const job = createJobState(1)
  const makeDeps = (envOverrides: Partial<DispatchEnvConfig> = {}) => {
    let nowMs = 1_700_000_000_000
    const repo = createStatefulMockRepo([job], () => nowMs++)
    const transport = createResendTransport({
      apiKey: 're_key_123',
      fetchFn: async () =>
        new Response(JSON.stringify({ id: 're_http_1' }), { status: 200 }),
    })
    return {
      env: { ...baseEnv, ...envOverrides },
      verifyAdminJwt: async (jwt: string) => {
        if (jwt === 'valid-admin-jwt') {
          return {
            user: { id: makeUuid(999), app_metadata: { role: 'admin' } },
            error: null,
          }
        }
        if (jwt === 'spoofed-customer-jwt') {
          return {
            user: {
              id: makeUuid(998),
              app_metadata: { role: 'customer' },
            },
            error: null,
          }
        }
        return { user: null, error: 'Invalid JWT' }
      },
      createRepository: () => repo,
      createTransport: () => transport,
    }
  }

  // CORS preflight & method guard
  const optionsRes = await handleDispatchHttpRequest(
    new Request('https://fn.local/dispatch', { method: 'OPTIONS' }),
    makeDeps(),
  )
  assert.equal(optionsRes.status, 200)

  const getRes = await handleDispatchHttpRequest(
    new Request('https://fn.local/dispatch', { method: 'GET' }),
    makeDeps(),
  )
  assert.equal(getRes.status, 405)

  // Missing required secrets -> fail closed 500
  const missingResend = await handleDispatchHttpRequest(
    new Request('https://fn.local/dispatch', {
      method: 'POST',
      headers: { 'x-dispatch-secret': 'worker_secret_xyz' },
    }),
    makeDeps({ resendApiKey: '' }),
  )
  assert.equal(missingResend.status, 500)

  const invalidSender = await handleDispatchHttpRequest(
    new Request('https://fn.local/dispatch', {
      method: 'POST',
      headers: { 'x-dispatch-secret': 'worker_secret_xyz' },
    }),
    makeDeps({ fromEmail: 'invalid-no-at-sign' }),
  )
  assert.equal(invalidSender.status, 500)

  const missingAuthSecrets = await handleDispatchHttpRequest(
    new Request('https://fn.local/dispatch', { method: 'POST' }),
    makeDeps({ dispatchSecret: '', supabaseAnonKey: '' }),
  )
  assert.equal(missingAuthSecrets.status, 500)

  // Missing credentials -> 401
  const noAuth = await handleDispatchHttpRequest(
    new Request('https://fn.local/dispatch', { method: 'POST' }),
    makeDeps(),
  )
  assert.equal(noAuth.status, 401)

  // Wrong x-dispatch-secret must NEVER bypass via fallback even if admin Bearer present
  const wrongSecretWithAdmin = await handleDispatchHttpRequest(
    new Request('https://fn.local/dispatch', {
      method: 'POST',
      headers: {
        'x-dispatch-secret': 'wrong-secret',
        Authorization: 'Bearer valid-admin-jwt',
      },
    }),
    makeDeps(),
  )
  assert.equal(wrongSecretWithAdmin.status, 401)

  // Invalid Bearer JWT -> 401
  const badJwt = await handleDispatchHttpRequest(
    new Request('https://fn.local/dispatch', {
      method: 'POST',
      headers: { Authorization: 'Bearer unknown-jwt' },
    }),
    makeDeps(),
  )
  assert.equal(badJwt.status, 401)

  // Non-admin user JWT -> 403
  const customerJwt = await handleDispatchHttpRequest(
    new Request('https://fn.local/dispatch', {
      method: 'POST',
      headers: { Authorization: 'Bearer spoofed-customer-jwt' },
    }),
    makeDeps(),
  )
  assert.equal(customerJwt.status, 403)

  // Malformed JSON body -> 400
  const malformedJson = await handleDispatchHttpRequest(
    new Request('https://fn.local/dispatch', {
      method: 'POST',
      headers: { 'x-dispatch-secret': 'worker_secret_xyz' },
      body: '{bad json',
    }),
    makeDeps(),
  )
  assert.equal(malformedJson.status, 400)

  // Invalid limit / notificationId -> 400
  const badLimit = await handleDispatchHttpRequest(
    new Request('https://fn.local/dispatch', {
      method: 'POST',
      headers: { 'x-dispatch-secret': 'worker_secret_xyz' },
      body: JSON.stringify({ limit: 'ten' }),
    }),
    makeDeps(),
  )
  assert.equal(badLimit.status, 400)

  const badUuid = await handleDispatchHttpRequest(
    new Request('https://fn.local/dispatch', {
      method: 'POST',
      headers: { Authorization: 'Bearer worker_secret_xyz' },
      body: JSON.stringify({ notificationId: 'not-a-uuid' }),
    }),
    makeDeps(),
  )
  assert.equal(badUuid.status, 400)

  // Valid admin JWT dispatches and returns 200
  const okAdmin = await handleDispatchHttpRequest(
    new Request('https://fn.local/dispatch', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-admin-jwt' },
      body: JSON.stringify({ limit: 5 }),
    }),
    makeDeps(),
  )
  assert.equal(okAdmin.status, 200)
  const payload = (await okAdmin.json()) as { claimed: number; sent: number }
  assert.equal(payload.claimed, 1)
  assert.equal(payload.sent, 1)
})

test('dispatch-notification-emails Edge Function uses Deno-compatible imports, server secrets, and zero Node APIs', () => {
  const fnDir = resolve(process.cwd(), 'supabase/functions/dispatch-notification-emails')
  const entrypoint = readFileSync(resolve(fnDir, 'index.ts'), 'utf8')
  const handler = readFileSync(resolve(fnDir, 'handler.ts'), 'utf8')
  const resendClient = readFileSync(resolve(fnDir, 'resendClient.ts'), 'utf8')
  const templates = readFileSync(resolve(fnDir, 'templates.ts'), 'utf8')
  const dispatcher = readFileSync(resolve(fnDir, 'dispatcher.ts'), 'utf8')
  const supabaseRepo = readFileSync(resolve(fnDir, 'supabaseRepo.ts'), 'utf8')

  assert.match(entrypoint, /Deno\.env\.get\('RESEND_API_KEY'\)/)
  assert.match(entrypoint, /Deno\.env\.get\('SUPABASE_SERVICE_ROLE_KEY'\)/)
  assert.match(entrypoint, /Deno\.env\.get\('EMAIL_DISPATCH_SECRET'\)/)
  assert.match(entrypoint, /persistSession:\s*false/)
  assert.match(handler, /timingSafeEqual/)
  assert.match(handler, /app_metadata/)
  assert.match(resendClient, /sanitizeTagSegment/)

  for (const src of [entrypoint, handler, resendClient, templates, dispatcher, supabaseRepo]) {
    assert.doesNotMatch(src, /user_metadata/)
    assert.doesNotMatch(src, /from\s+['"]node:/)
  }
})
