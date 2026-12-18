import type { SupabaseClient } from '@supabase/supabase-js'
import {
  EMAIL_CONSENT_COLUMNS,
  EmailConsentError,
  isExpiredAuthMessage,
  normalizeEmailConsentRow,
  type EmailConsentState,
  type SupabaseProfileConsentRow,
} from './emailConsentUtils.ts'

export type EmailConsentSupabaseClient = Pick<SupabaseClient, 'from'> & {
  auth: Pick<SupabaseClient['auth'], 'getUser'>
}

export function createEmailConsentService(client: EmailConsentSupabaseClient) {
  async function resolveAuthenticatedUserId(): Promise<string> {
    const { data, error } = await client.auth.getUser()

    if (error) {
      if (isExpiredAuthMessage(error.message ?? '')) {
        throw new EmailConsentError(
          'SESSION_EXPIRED',
          'Your session has expired. Please sign in again.',
        )
      }
      throw new EmailConsentError(
        'UNAUTHENTICATED',
        error.message || 'Please sign in to manage email preferences.',
      )
    }

    const userId = data.user?.id?.trim()
    if (!userId) {
      throw new EmailConsentError(
        'UNAUTHENTICATED',
        'Please sign in to manage email preferences.',
      )
    }

    return userId
  }

  return {
    async fetchOwnEmailConsent(): Promise<EmailConsentState> {
      const userId = await resolveAuthenticatedUserId()

      const { data, error } = await client
        .from('profiles')
        .select(EMAIL_CONSENT_COLUMNS)
        .eq('id', userId)
        .maybeSingle()

      if (error) {
        throw new EmailConsentError(
          isExpiredAuthMessage(error.message ?? '')
            ? 'SESSION_EXPIRED'
            : 'DATABASE_ERROR',
          error.message || 'Failed to load email notification preference.',
        )
      }

      const row = (data ?? null) as SupabaseProfileConsentRow | null
      if (row?.id && row.id !== userId) {
        throw new EmailConsentError(
          'FORBIDDEN',
          'Profile identity mismatch while reading email consent.',
        )
      }

      return normalizeEmailConsentRow(row)
    },

    async updateOwnEmailConsent(
      enabled: boolean,
      targetUserId?: string,
    ): Promise<EmailConsentState> {
      if (typeof enabled !== 'boolean') {
        throw new EmailConsentError(
          'INVALID_INPUT',
          'Email notification preference must be enabled or disabled.',
        )
      }

      const authenticatedUserId = await resolveAuthenticatedUserId()

      if (
        targetUserId !== undefined &&
        targetUserId.trim() !== authenticatedUserId
      ) {
        throw new EmailConsentError(
          'FORBIDDEN',
          'You cannot update another user’s email notification preference.',
        )
      }

      const { data, error } = await client
        .from('profiles')
        .update({ email_notifications_enabled: enabled })
        .eq('id', authenticatedUserId)
        .select(EMAIL_CONSENT_COLUMNS)
        .maybeSingle()

      if (error) {
        throw new EmailConsentError(
          isExpiredAuthMessage(error.message ?? '')
            ? 'SESSION_EXPIRED'
            : 'DATABASE_ERROR',
          error.message || 'Failed to save email notification preference.',
        )
      }

      const row = (data ?? null) as SupabaseProfileConsentRow | null
      if (!row) {
        throw new EmailConsentError(
          'PROFILE_NOT_FOUND',
          'Profile record not found for your account.',
        )
      }

      if (row.id && row.id !== authenticatedUserId) {
        throw new EmailConsentError(
          'FORBIDDEN',
          'Profile identity mismatch while updating email consent.',
        )
      }

      return normalizeEmailConsentRow(row)
    },
  }
}
