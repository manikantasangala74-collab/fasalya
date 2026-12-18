import { renderNotificationEmail } from './templates.ts'
import type {
  ClaimedEmailNotification,
  DispatchBatchOptions,
  DispatchBatchSummary,
  DispatchItemResult,
  EmailTransport,
  NotificationEmailRepository,
} from './types.ts'

const DEFAULT_BATCH_LIMIT = 25
const MAX_BATCH_LIMIT = 100
const DEFAULT_LEASE_RENEW_THRESHOLD_MS = 90_000
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function isValidUuid(value: string): boolean {
  return UUID_PATTERN.test(value.trim())
}

export function isValidEmailAddress(email: string | null | undefined): email is string {
  if (typeof email !== 'string') return false
  const trimmed = email.trim()
  return trimmed.length > 3 && trimmed.length <= 320 && EMAIL_PATTERN.test(trimmed)
}

export function normalizeBatchLimit(limit: number | undefined): number {
  if (limit === undefined) return DEFAULT_BATCH_LIMIT
  if (!Number.isFinite(limit)) {
    throw new Error('Dispatch batch limit must be a finite number.')
  }
  return Math.min(Math.max(Math.trunc(limit), 1), MAX_BATCH_LIMIT)
}

export function isLeaseOrTokenError(message: string): boolean {
  return (
    message.includes('Stale or invalid email claim token') ||
    message.includes('Expired email claim lease') ||
    message.includes('Maximum lease renewal limit reached')
  )
}

function resolveIdempotencyKey(job: ClaimedEmailNotification): string {
  const fromJob = (job.idempotency_key ?? '').trim()
  return fromJob || `fasalya-notif:${job.notification_id}`
}

async function processSingleClaimedJob(
  job: ClaimedEmailNotification,
  repo: NotificationEmailRepository,
  transport: EmailTransport,
  options: DispatchBatchOptions,
): Promise<DispatchItemResult> {
  const nowFn = options.now ?? Date.now
  const leaseRenewThresholdMs =
    options.leaseRenewThresholdMs ?? DEFAULT_LEASE_RENEW_THRESHOLD_MS

  let leaseRenewed = false

  try {
    // 1. Renew claim lease proactively when approaching the 5-minute expiry window.
    const leaseExpiresMs = Date.parse(job.lease_expires_at)
    if (
      Number.isNaN(leaseExpiresMs) ||
      leaseExpiresMs - nowFn() <= leaseRenewThresholdMs
    ) {
      await repo.renewLease(job.notification_id, job.claim_token)
      leaseRenewed = true
    }

    // 2. Recheck active claim token, unexpired lease, explicit user consent, verified email,
    //    and non-banned/non-deleted status right before calling Resend.
    const verified = await repo.verifyDispatch(job.notification_id, job.claim_token)

    if (!verified.can_send) {
      // `verify_claimed_email_dispatch()` has already cancelled the outbox job and
      // updated `public.notifications.email_status = 'not_required'`. Do not finalize again.
      return {
        notificationId: job.notification_id,
        eventType: job.event_type,
        outcome: 'skipped_revoked',
        emailStatus: 'not_required',
        leaseRenewed,
        reason:
          verified.skip_reason ??
          'Consent revoked or recipient ineligible before dispatch.',
      }
    }

    const targetEmail = (verified.recipient_email ?? '').trim()
    if (!isValidEmailAddress(targetEmail)) {
      const finalized = await repo.finalizeDelivery({
        notificationId: job.notification_id,
        claimToken: job.claim_token,
        outcome: 'failed_permanent',
        error: 'Verified recipient email address is invalid or malformed.',
      })
      return {
        notificationId: job.notification_id,
        eventType: job.event_type,
        outcome: 'failed_permanent',
        emailStatus: finalized.email_status,
        leaseRenewed,
        reason: 'Invalid recipient email address.',
      }
    }

    // 3. Render localized HTML & plain-text email content.
    const rendered = renderNotificationEmail(job, {
      recipientName: verified.recipient_name,
      preferredLanguage: verified.preferred_language,
      appBaseUrl: options.appBaseUrl,
    })

    // 4. Send idempotently via Resend (`fasalya-notif:<notification_id>`).
    const sendResult = await transport.send({
      from: options.fromEmail,
      to: targetEmail,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      idempotencyKey: resolveIdempotencyKey(job),
      replyTo: options.replyToEmail,
      tags: [
        { name: 'event_type', value: job.event_type },
        { name: 'recipient_role', value: job.recipient_role },
        { name: 'language', value: rendered.language },
      ],
    })

    // 5. Finalize claimed job with the fencing claim_token.
    if (sendResult.status === 'sent') {
      const finalized = await repo.finalizeDelivery({
        notificationId: job.notification_id,
        claimToken: job.claim_token,
        outcome: 'sent',
        providerId: sendResult.providerId,
      })

      return {
        notificationId: job.notification_id,
        eventType: job.event_type,
        outcome: 'sent',
        providerId: sendResult.providerId,
        emailStatus: finalized.email_status,
        leaseRenewed,
      }
    }

    if (sendResult.status === 'failed_permanent') {
      const finalized = await repo.finalizeDelivery({
        notificationId: job.notification_id,
        claimToken: job.claim_token,
        outcome: 'failed_permanent',
        error: sendResult.error,
      })

      return {
        notificationId: job.notification_id,
        eventType: job.event_type,
        outcome: 'failed_permanent',
        emailStatus: finalized.email_status,
        leaseRenewed,
        reason: sendResult.error,
      }
    }

    const finalized = await repo.finalizeDelivery({
      notificationId: job.notification_id,
      claimToken: job.claim_token,
      outcome: 'failed_retryable',
      error: sendResult.error,
      retryAfterSeconds: sendResult.retryAfterSeconds,
    })

    return {
      notificationId: job.notification_id,
      eventType: job.event_type,
      outcome:
        finalized.email_status === 'failed' ? 'failed_permanent' : 'retried',
      emailStatus: finalized.email_status,
      leaseRenewed,
      reason: sendResult.error,
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected dispatch error.'
    if (isLeaseOrTokenError(message)) {
      return {
        notificationId: job.notification_id,
        eventType: job.event_type,
        outcome: 'lease_or_token_rejected',
        leaseRenewed,
        reason: message,
      }
    }

    return {
      notificationId: job.notification_id,
      eventType: job.event_type,
      outcome: 'error',
      leaseRenewed,
      reason: message,
    }
  }
}

export async function dispatchPendingEmails(
  repo: NotificationEmailRepository,
  transport: EmailTransport,
  options: DispatchBatchOptions,
): Promise<DispatchBatchSummary> {
  const limit = normalizeBatchLimit(options.limit)
  const notificationId = options.notificationId?.trim() || null

  if (notificationId !== null && !isValidUuid(notificationId)) {
    throw new Error('notificationId must be a valid UUID.')
  }

  const fromEmail = options.fromEmail.trim()
  if (!fromEmail) {
    throw new Error('fromEmail is required.')
  }

  const claimedJobs = await repo.claimPending(limit, notificationId)

  const summary: DispatchBatchSummary = {
    claimed: claimedJobs.length,
    sent: 0,
    retried: 0,
    failedPermanent: 0,
    skippedRevoked: 0,
    leaseRenewed: 0,
    staleOrExpired: 0,
    errors: 0,
    items: [],
  }

  for (const job of claimedJobs) {
    const itemResult = await processSingleClaimedJob(job, repo, transport, {
      ...options,
      fromEmail,
    })
    summary.items.push(itemResult)

    if (itemResult.leaseRenewed) {
      summary.leaseRenewed += 1
    }

    switch (itemResult.outcome) {
      case 'sent':
        summary.sent += 1
        break
      case 'retried':
        summary.retried += 1
        break
      case 'failed_permanent':
        summary.failedPermanent += 1
        break
      case 'skipped_revoked':
        summary.skippedRevoked += 1
        break
      case 'lease_or_token_rejected':
        summary.staleOrExpired += 1
        break
      case 'error':
        summary.errors += 1
        break
    }
  }

  return summary
}
