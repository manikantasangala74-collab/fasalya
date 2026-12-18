export const DEFAULT_EMAIL_NOTIFICATIONS_ENABLED = false

export const EMAIL_CONSENT_COLUMNS =
  'id, email_notifications_enabled, email_consent_updated_at'

export type EmailConsentErrorCode =
  | 'UNAUTHENTICATED'
  | 'SESSION_EXPIRED'
  | 'FORBIDDEN'
  | 'INVALID_INPUT'
  | 'PROFILE_NOT_FOUND'
  | 'DATABASE_ERROR'

export interface EmailConsentState {
  enabled: boolean
  updatedAt: string | null
}

export interface SupabaseProfileConsentRow {
  id?: string | null
  email_notifications_enabled?: boolean | null
  email_consent_updated_at?: string | null
}

export class EmailConsentError extends Error {
  readonly code: EmailConsentErrorCode
  readonly status?: number

  constructor(
    code: EmailConsentErrorCode,
    message: string,
    status?: number,
  ) {
    super(message)
    this.name = 'EmailConsentError'
    this.code = code
    this.status = status
  }
}

export function isEmailConsentError(
  error: unknown,
): error is EmailConsentError {
  return error instanceof EmailConsentError
}

export function normalizeEmailConsentRow(
  row: SupabaseProfileConsentRow | null | undefined,
): EmailConsentState {
  if (!row) {
    return {
      enabled: DEFAULT_EMAIL_NOTIFICATIONS_ENABLED,
      updatedAt: null,
    }
  }

  return {
    enabled: row.email_notifications_enabled === true,
    updatedAt:
      typeof row.email_consent_updated_at === 'string' &&
      row.email_consent_updated_at.trim()
        ? row.email_consent_updated_at
        : null,
  }
}

export function isExpiredAuthMessage(message: string): boolean {
  const normalized = message.toLowerCase()
  return (
    normalized.includes('jwt expired') ||
    normalized.includes('token has expired') ||
    normalized.includes('session expired') ||
    normalized.includes('refresh_token_not_found') ||
    normalized.includes('invalid jwt')
  )
}
