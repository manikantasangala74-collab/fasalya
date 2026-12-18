export interface AuthCooldownInfo {
  isRateLimited: boolean
  retryAfterSeconds: number
}

const DEFAULT_RATE_LIMIT_COOLDOWN_SECONDS = 60
const MAX_COOLDOWN_SECONDS = 300

/**
 * Extracts Supabase Auth cooldown/rate-limit metadata from HTTP status, error codes, or messages.
 */
export function parseAuthRateLimitError(error: unknown): AuthCooldownInfo {
  const status =
    typeof error === 'object' && error !== null && 'status' in error
      ? Number((error as { status?: unknown }).status)
      : NaN
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '').toLowerCase()
      : ''
  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message?: unknown }).message ?? '')
        : ''
  const lower = rawMessage.toLowerCase()

  const secondsMatch = lower.match(/(?:after|in)\s+(\d+)\s+seconds?/)
  const parsedSeconds = secondsMatch ? Number.parseInt(secondsMatch[1], 10) : NaN

  const isRateLimited =
    status === 429 ||
    code.includes('rate_limit') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests') ||
    lower.includes('over_email_send_rate_limit') ||
    Number.isFinite(parsedSeconds)

  if (!isRateLimited) {
    return { isRateLimited: false, retryAfterSeconds: 0 }
  }

  const retryAfterSeconds =
    Number.isFinite(parsedSeconds) && parsedSeconds > 0
      ? Math.min(MAX_COOLDOWN_SECONDS, parsedSeconds)
      : DEFAULT_RATE_LIMIT_COOLDOWN_SECONDS

  return { isRateLimited: true, retryAfterSeconds }
}
