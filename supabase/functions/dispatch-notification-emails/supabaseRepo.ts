import type {
  ClaimedEmailNotification,
  FinalizeDeliveryInput,
  FinalizedNotificationSummary,
  NotificationEmailRepository,
  RenewLeaseResult,
  VerifyDispatchResult,
} from './types.ts'

export interface SupabaseRpcCaller {
  rpc: (
    fn: string,
    params?: Record<string, unknown>,
  ) => PromiseLike<{
    data: unknown
    error: { message: string } | null
  }>
}

function firstRow<T>(data: unknown): T | null {
  if (Array.isArray(data)) {
    return (data[0] as T | undefined) ?? null
  }
  if (data && typeof data === 'object') {
    return data as T
  }
  return null
}

export function createSupabaseEmailRepository(
  serviceClient: SupabaseRpcCaller,
): NotificationEmailRepository {
  return {
    async claimPending(
      limit: number,
      notificationId: string | null = null,
    ): Promise<ClaimedEmailNotification[]> {
      const { data, error } = await serviceClient.rpc(
        'claim_pending_email_notifications',
        {
          p_limit: limit,
          p_notification_id: notificationId,
        },
      )

      if (error) {
        throw new Error(`claim_pending_email_notifications failed: ${error.message}`)
      }

      return Array.isArray(data) ? (data as ClaimedEmailNotification[]) : []
    },

    async renewLease(
      notificationId: string,
      claimToken: string,
    ): Promise<RenewLeaseResult> {
      const { data, error } = await serviceClient.rpc(
        'renew_claimed_email_lease',
        {
          p_notification_id: notificationId,
          p_claim_token: claimToken,
        },
      )

      if (error) {
        throw new Error(error.message)
      }

      const row = firstRow<RenewLeaseResult>(data)
      if (!row) {
        throw new Error('renew_claimed_email_lease returned an empty result.')
      }

      return row
    },

    async verifyDispatch(
      notificationId: string,
      claimToken: string,
    ): Promise<VerifyDispatchResult> {
      const { data, error } = await serviceClient.rpc(
        'verify_claimed_email_dispatch',
        {
          p_notification_id: notificationId,
          p_claim_token: claimToken,
        },
      )

      if (error) {
        throw new Error(error.message)
      }

      const row = firstRow<VerifyDispatchResult>(data)
      if (!row) {
        throw new Error('verify_claimed_email_dispatch returned an empty result.')
      }

      return row
    },

    async finalizeDelivery(
      input: FinalizeDeliveryInput,
    ): Promise<FinalizedNotificationSummary> {
      const { data, error } = await serviceClient.rpc(
        'finalize_notification_email_delivery',
        {
          p_notification_id: input.notificationId,
          p_claim_token: input.claimToken,
          p_outcome: input.outcome,
          p_provider_id: input.providerId ?? null,
          p_error: input.error ?? null,
          p_retry_after_seconds: input.retryAfterSeconds ?? null,
        },
      )

      if (error) {
        throw new Error(error.message)
      }

      const row = firstRow<FinalizedNotificationSummary>(data)
      if (!row) {
        throw new Error(
          'finalize_notification_email_delivery returned an empty result.',
        )
      }

      return row
    },
  }
}
