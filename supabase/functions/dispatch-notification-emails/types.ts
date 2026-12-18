/**
 * Strong contracts for the `dispatch-notification-emails` Edge Function,
 * aligned with `public.notification_email_jobs` RPCs in `0003_fasalya_email_notifications.sql`.
 */

export type SupportedLanguage = 'en' | 'kn' | 'te' | 'hi'

export type EmailNotificationEventType =
  | 'order_confirmed'
  | 'order_status_updated'
  | 'order_item_status_updated'
  | 'order_cancelled'
  | 'farmer_new_order'
  | 'farmer_order_cancelled'
  | 'farmer_verification_updated'
  | 'farmer_registered'
  | 'bulk_inquiry_submitted'
  | 'contact_inquiry_submitted'

export interface ClaimedEmailNotification {
  notification_id: string
  claim_token: string
  lease_expires_at: string
  idempotency_key: string
  recipient_id: string
  recipient_email: string
  recipient_name: string | null
  recipient_role: string
  preferred_language: string | null
  event_type: string
  title: string
  body: string
  entity_type: string | null
  entity_id: string | null
  metadata: Record<string, unknown> | null
  dedupe_key: string | null
  email_attempts: number
  created_at: string
}

export interface RenewLeaseResult {
  lease_expires_at: string
  lease_renewals: number
}

export interface VerifyDispatchResult {
  can_send: boolean
  recipient_email: string | null
  recipient_name: string | null
  preferred_language: string | null
  skip_reason: string | null
}

export type DeliveryFinalizeOutcome =
  | 'sent'
  | 'failed_retryable'
  | 'failed_permanent'
  | 'not_required'

export interface FinalizeDeliveryInput {
  notificationId: string
  claimToken: string
  outcome: DeliveryFinalizeOutcome
  providerId?: string | null
  error?: string | null
  retryAfterSeconds?: number | null
}

export interface FinalizedNotificationSummary {
  id: string
  email_status: string
}

export interface RenderedEmailContent {
  subject: string
  html: string
  text: string
  language: SupportedLanguage
}

export interface ResendSendRequest {
  from: string
  to: string
  subject: string
  html: string
  text: string
  idempotencyKey: string
  replyTo?: string
  tags?: Array<{ name: string; value: string }>
}

export type ResendSendResult =
  | {
      status: 'sent'
      providerId: string
    }
  | {
      status: 'failed_retryable'
      error: string
      retryAfterSeconds: number | null
      httpStatus?: number
    }
  | {
      status: 'failed_permanent'
      error: string
      httpStatus?: number
    }

export interface NotificationEmailRepository {
  claimPending(
    limit: number,
    notificationId?: string | null,
  ): Promise<ClaimedEmailNotification[]>
  renewLease(notificationId: string, claimToken: string): Promise<RenewLeaseResult>
  verifyDispatch(
    notificationId: string,
    claimToken: string,
  ): Promise<VerifyDispatchResult>
  finalizeDelivery(
    input: FinalizeDeliveryInput,
  ): Promise<FinalizedNotificationSummary>
}

export interface EmailTransport {
  send(request: ResendSendRequest): Promise<ResendSendResult>
}

export interface DispatchBatchOptions {
  limit?: number
  notificationId?: string | null
  fromEmail: string
  replyToEmail?: string
  appBaseUrl?: string
  leaseRenewThresholdMs?: number
  maxLeaseRenewalsPerClaim?: number
  now?: () => number
}

export interface DispatchItemResult {
  notificationId: string
  eventType: string
  outcome:
    | 'sent'
    | 'retried'
    | 'failed_permanent'
    | 'skipped_revoked'
    | 'lease_or_token_rejected'
    | 'error'
  providerId?: string
  emailStatus?: string
  leaseRenewed: boolean
  reason?: string
}

export interface DispatchBatchSummary {
  claimed: number
  sent: number
  retried: number
  failedPermanent: number
  skippedRevoked: number
  leaseRenewed: number
  staleOrExpired: number
  errors: number
  items: DispatchItemResult[]
}
