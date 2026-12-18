import {
  buildCorsHeaders,
  handleCorsPreflight,
} from '../_shared/cors.ts'
import { dispatchPendingEmails } from './dispatcher.ts'
import type { EmailTransport, NotificationEmailRepository } from './types.ts'

const ALLOWED_HEADERS =
  'authorization, x-client-info, apikey, content-type, x-retry-count, x-dispatch-secret'

export interface DispatchEnvConfig {
  supabaseUrl?: string
  supabaseAnonKey?: string
  serviceRoleKey?: string
  resendApiKey?: string
  fromEmail?: string
  replyToEmail?: string
  appBaseUrl?: string
  allowedOrigins?: string
  dispatchSecret?: string
}

export interface DispatchHttpDependencies {
  env: DispatchEnvConfig
  verifyAdminJwt: (jwt: string) => Promise<{
    user: { id: string; app_metadata?: Record<string, unknown> } | null
    error: string | null
  }>
  createRepository: (supabaseUrl: string, serviceRoleKey: string) => NotificationEmailRepository
  createTransport: (resendApiKey: string) => EmailTransport
}

export function jsonResponse(
  body: unknown,
  status = 200,
  corsHeaders: Record<string, string> = {
    'Access-Control-Allow-Headers': ALLOWED_HEADERS,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  },
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
    },
  })
}

export function timingSafeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder()
  const bytesA = encoder.encode(a)
  const bytesB = encoder.encode(b)
  const maxLen = Math.max(bytesA.length, bytesB.length)
  let diff = bytesA.length ^ bytesB.length

  for (let i = 0; i < maxLen; i += 1) {
    diff |= (bytesA[i] ?? 0) ^ (bytesB[i] ?? 0)
  }

  return diff === 0
}

export function isServerAdmin(
  appMetadata: Record<string, unknown> | undefined,
): boolean {
  if (!appMetadata) return false
  return appMetadata.role === 'admin' || appMetadata.is_admin === true
}

export function extractBearerToken(headerValue: string | null): string | null {
  if (!headerValue) return null
  const match = /^Bearer\s+(.+)$/i.exec(headerValue.trim())
  return match ? match[1].trim() : null
}

function isBasicSenderAddress(value: string): boolean {
  const trimmed = value.trim()
  return trimmed.includes('@') && !/[\r\n]/.test(trimmed)
}

export async function authorizeDispatchRequest(
  req: Request,
  env: {
    supabaseAnonKey?: string
    dispatchSecret?: string
  },
  verifyAdminJwt: DispatchHttpDependencies['verifyAdminJwt'],
): Promise<
  { authorized: true } | { authorized: false; status: number; error: string }
> {
  const rawHeaderSecret = req.headers.get('x-dispatch-secret')
  if (rawHeaderSecret !== null) {
    const trimmedHeaderSecret = rawHeaderSecret.trim()
    if (
      !env.dispatchSecret ||
      !trimmedHeaderSecret ||
      !timingSafeEqual(trimmedHeaderSecret, env.dispatchSecret)
    ) {
      return {
        authorized: false,
        status: 401,
        error: 'Invalid email dispatch secret header.',
      }
    }
    return { authorized: true }
  }

  const bearerToken = extractBearerToken(req.headers.get('Authorization'))
  if (!bearerToken) {
    return {
      authorized: false,
      status: 401,
      error: 'Missing or invalid email dispatch authorization.',
    }
  }

  if (env.dispatchSecret && timingSafeEqual(bearerToken, env.dispatchSecret)) {
    return { authorized: true }
  }

  if (!env.supabaseAnonKey) {
    return {
      authorized: false,
      status: 401,
      error: 'Invalid email dispatch credentials.',
    }
  }

  const { user, error } = await verifyAdminJwt(bearerToken)
  if (error || !user) {
    return {
      authorized: false,
      status: 401,
      error: 'Invalid or expired authorization credentials.',
    }
  }

  if (!isServerAdmin(user.app_metadata)) {
    return {
      authorized: false,
      status: 403,
      error: 'Forbidden: worker secret or administrator authorization required.',
    }
  }

  return { authorized: true }
}

export async function handleDispatchHttpRequest(
  req: Request,
  deps: DispatchHttpDependencies,
): Promise<Response> {
  const corsEnv = {
    allowedOrigins: deps.env.allowedOrigins,
    appBaseUrl: deps.env.appBaseUrl,
  }
  if (req.method === 'OPTIONS') {
    return handleCorsPreflight(req, corsEnv, ALLOWED_HEADERS)
  }

  const { headers: corsHeaders, originAllowed } = buildCorsHeaders(
    req,
    corsEnv,
    ALLOWED_HEADERS,
  )
  const reply = (body: unknown, status = 200) =>
    jsonResponse(body, status, corsHeaders)

  if (!originAllowed) {
    return reply({ error: 'Origin not allowed.' }, 403)
  }

  if (req.method !== 'POST') {
    return reply({ error: 'Method not allowed.' }, 405)
  }

  const supabaseUrl = deps.env.supabaseUrl?.trim()
  const supabaseAnonKey = deps.env.supabaseAnonKey?.trim()
  const serviceRoleKey = deps.env.serviceRoleKey?.trim()
  const resendApiKey = deps.env.resendApiKey?.trim()
  const fromEmail = deps.env.fromEmail?.trim()
  const replyToEmail = deps.env.replyToEmail?.trim()
  const appBaseUrl = deps.env.appBaseUrl?.trim()
  const dispatchSecret = deps.env.dispatchSecret?.trim()

  if (!supabaseUrl || !serviceRoleKey || !resendApiKey || !fromEmail) {
    return reply(
      { error: 'Email dispatch server secrets are incomplete.' },
      500,
    )
  }

  if (!isBasicSenderAddress(fromEmail)) {
    return reply(
      { error: 'RESEND_FROM_EMAIL configuration is invalid.' },
      500,
    )
  }

  if (!dispatchSecret && !supabaseAnonKey) {
    return reply(
      { error: 'Email dispatch authorization secrets are incomplete.' },
      500,
    )
  }

  const authResult = await authorizeDispatchRequest(
    req,
    { supabaseAnonKey, dispatchSecret },
    deps.verifyAdminJwt,
  )

  if (!authResult.authorized) {
    return reply({ error: authResult.error }, authResult.status)
  }

  let limit: number | undefined
  let notificationId: string | null = null

  try {
    const rawBody = await req.text()
    if (rawBody.trim()) {
      const parsed = JSON.parse(rawBody) as unknown
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return reply({ error: 'JSON body must be an object.' }, 400)
      }

      const obj = parsed as { limit?: unknown; notificationId?: unknown }

      if (obj.limit !== undefined) {
        if (typeof obj.limit !== 'number' || !Number.isFinite(obj.limit)) {
          return reply({ error: 'limit must be a valid number.' }, 400)
        }
        limit = obj.limit
      }

      if (obj.notificationId !== undefined && obj.notificationId !== null) {
        if (typeof obj.notificationId !== 'string') {
          return reply(
            { error: 'notificationId must be a UUID string.' },
            400,
          )
        }
        notificationId = obj.notificationId
      }
    }
  } catch {
    return reply({ error: 'Invalid JSON request payload.' }, 400)
  }

  const repo = deps.createRepository(supabaseUrl, serviceRoleKey)
  const transport = deps.createTransport(resendApiKey)

  try {
    const summary = await dispatchPendingEmails(repo, transport, {
      limit,
      notificationId,
      fromEmail,
      replyToEmail,
      appBaseUrl,
    })

    const hasPartialFailureOnly =
      summary.sent === 0 && (summary.errors > 0 || summary.staleOrExpired > 0)
    return reply(summary, hasPartialFailureOnly ? 502 : 200)
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unexpected server error.'
    const isClientInputError =
      message.includes('must be a valid') || message.includes('must be a finite')
    return reply({ error: message }, isClientInputError ? 400 : 500)
  }
}
