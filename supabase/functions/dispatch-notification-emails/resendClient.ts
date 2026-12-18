import type {
  EmailTransport,
  ResendSendRequest,
  ResendSendResult,
} from './types.ts'

const RESEND_API_ENDPOINT = 'https://api.resend.com/emails'
const DEFAULT_REQUEST_TIMEOUT_MS = 10_000
const MAX_RETRY_AFTER_SECONDS = 3_600
const MAX_ERROR_MESSAGE_LENGTH = 450

export interface ResendTransportConfig {
  apiKey: string
  endpoint?: string
  timeoutMs?: number
  fetchFn?: typeof fetch
}

function truncateError(raw: string): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim()
  if (!cleaned) {
    return 'Resend API request failed.'
  }
  return cleaned.length > MAX_ERROR_MESSAGE_LENGTH
    ? `${cleaned.slice(0, MAX_ERROR_MESSAGE_LENGTH - 3)}...`
    : cleaned
}

export function parseRetryAfterSeconds(headerValue: string | null): number | null {
  if (!headerValue) {
    return null
  }
  const trimmed = headerValue.trim()
  if (!trimmed) {
    return null
  }

  if (/^\d+$/.test(trimmed)) {
    const parsed = Number.parseInt(trimmed, 10)
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.min(parsed, MAX_RETRY_AFTER_SECONDS)
    }
    return null
  }

  const parsedDateMs = Date.parse(trimmed)
  if (!Number.isNaN(parsedDateMs)) {
    const deltaSeconds = Math.ceil((parsedDateMs - Date.now()) / 1000)
    if (deltaSeconds > 0) {
      return Math.min(deltaSeconds, MAX_RETRY_AFTER_SECONDS)
    }
  }

  return null
}

function extractResendErrorMessage(bodyText: string, status: number): string {
  if (!bodyText.trim()) {
    return `Resend API responded with HTTP ${status}.`
  }

  try {
    const parsed = JSON.parse(bodyText) as {
      message?: unknown
      name?: unknown
      error?: unknown
    }
    const name = typeof parsed.name === 'string' ? parsed.name.trim() : ''
    const message =
      typeof parsed.message === 'string'
        ? parsed.message.trim()
        : typeof parsed.error === 'string'
          ? parsed.error.trim()
          : ''

    if (name && message) {
      return truncateError(`HTTP ${status} (${name}): ${message}`)
    }
    if (message) {
      return truncateError(`HTTP ${status}: ${message}`)
    }
  } catch {
    // Fallback to raw text snippet below.
  }

  return truncateError(`HTTP ${status}: ${bodyText}`)
}

function sanitizeTagSegment(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 256)
  return cleaned || 'unknown'
}

export function createResendTransport(config: ResendTransportConfig): EmailTransport {
  const apiKey = config.apiKey.trim()
  if (!apiKey) {
    throw new Error('RESEND_API_KEY is required.')
  }

  const endpoint = config.endpoint ?? RESEND_API_ENDPOINT
  const timeoutMs = config.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS
  const fetchFn = config.fetchFn ?? fetch

  return {
    async send(request: ResendSendRequest): Promise<ResendSendResult> {
      const controller = new AbortController()
      const timer = setTimeout(() => {
        controller.abort()
      }, timeoutMs)

      try {
        const response = await fetchFn(endpoint, {
          method: 'POST',
          signal: controller.signal,
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            'Idempotency-Key': request.idempotencyKey,
          },
          body: JSON.stringify({
            from: request.from,
            to: [request.to],
            subject: request.subject,
            html: request.html,
            text: request.text,
            ...(request.replyTo ? { reply_to: request.replyTo } : {}),
            ...(request.tags && request.tags.length > 0
              ? {
                  tags: request.tags.map((tag) => ({
                    name: sanitizeTagSegment(tag.name),
                    value: sanitizeTagSegment(tag.value),
                  })),
                }
              : {}),
          }),
        })

        const rawBody = await response.text()

        if (response.ok) {
          let parsed: unknown
          try {
            parsed = rawBody ? JSON.parse(rawBody) : null
          } catch {
            return {
              status: 'failed_retryable',
              error: 'Resend returned a malformed JSON payload on 2xx response.',
              retryAfterSeconds: null,
              httpStatus: response.status,
            }
          }

          const providerId =
            parsed &&
            typeof parsed === 'object' &&
            typeof (parsed as { id?: unknown }).id === 'string'
              ? (parsed as { id: string }).id.trim()
              : ''

          if (!providerId) {
            return {
              status: 'failed_retryable',
              error: 'Resend 2xx response omitted provider message id.',
              retryAfterSeconds: null,
              httpStatus: response.status,
            }
          }

          return {
            status: 'sent',
            providerId,
          }
        }

        const errorMessage = extractResendErrorMessage(rawBody, response.status)
        const retryAfterSeconds = parseRetryAfterSeconds(
          response.headers.get('retry-after'),
        )

        // 400 / 404 / 422 represent invalid recipient, payload, or suppressed address -> permanent failure.
        // 401 / 403 indicate provider credential or sender-domain config errors -> retryable so
        // fixing Edge Function secrets does not permanently drop user notifications.
        if (
          response.status === 400 ||
          response.status === 404 ||
          response.status === 422
        ) {
          return {
            status: 'failed_permanent',
            error: errorMessage,
            httpStatus: response.status,
          }
        }

        return {
          status: 'failed_retryable',
          error: errorMessage,
          retryAfterSeconds,
          httpStatus: response.status,
        }
      } catch (err) {
        const isAbort =
          err instanceof Error &&
          (err.name === 'AbortError' ||
            err.message.toLowerCase().includes('aborted'))

        const message = isAbort
          ? `Resend request timed out after ${timeoutMs}ms.`
          : err instanceof Error
            ? truncateError(`Resend network error: ${err.message}`)
            : 'Unexpected Resend transport error.'

        return {
          status: 'failed_retryable',
          error: message,
          retryAfterSeconds: null,
        }
      } finally {
        clearTimeout(timer)
      }
    },
  }
}
