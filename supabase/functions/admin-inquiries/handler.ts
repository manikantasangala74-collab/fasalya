// Request handler and validation logic for `admin-inquiries` Edge Function.
// Separated from `index.ts` so HTTP validation, authorization, and error mapping
// can be unit-tested directly without remote Deno URL imports.

import {
  buildCorsHeaders,
  handleCorsPreflight,
} from '../_shared/cors.ts'

const ALLOWED_HEADERS =
  'authorization, x-client-info, apikey, content-type, x-retry-count'

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const VALID_BULK_STATUSES = [
  'new',
  'contacted',
  'quoted',
  'active_supply',
  'closed',
] as const

export const VALID_CONTACT_STATUSES = [
  'open',
  'in_progress',
  'resolved',
] as const

export const BULK_INQUIRY_COLUMNS =
  'id, user_id, buyer_segment, business_name, contact_name, contact_phone, city, daily_volume, preferred_categories, notes, status, created_at, updated_at'

export const CONTACT_INQUIRY_COLUMNS =
  'id, user_id, full_name, email, inquiry_type, message, status, created_at, updated_at'

export interface AdminUserLike {
  id: string
  app_metadata?: Record<string, unknown>
}

export interface CallerClientLike {
  auth: {
    getUser: () => PromiseLike<{
      data: { user: AdminUserLike | null }
      error: { message: string } | null
    }>
  }
}

export interface ServiceQueryResponseLike {
  data: unknown
  error: { message: string } | null
}

export interface ServiceClientLike {
  from: (table: string) => {
    select: (columns: string) => {
      order: (
        column: string,
        options: { ascending: boolean },
      ) => PromiseLike<ServiceQueryResponseLike>
    }
    update: (values: Record<string, unknown>) => {
      eq: (
        column: string,
        value: string,
      ) => {
        select: (columns: string) => {
          maybeSingle: () => PromiseLike<ServiceQueryResponseLike>
        }
      }
    }
  }
}

export interface AdminInquiriesDeps {
  env: {
    supabaseUrl?: string
    supabaseAnonKey?: string
    serviceRoleKey?: string
    allowedOrigins?: string
    appBaseUrl?: string
  }
  createCallerClient: (
    supabaseUrl: string,
    supabaseAnonKey: string,
    authHeader: string,
  ) => CallerClientLike
  createServiceClient: (
    supabaseUrl: string,
    serviceRoleKey: string,
  ) => ServiceClientLike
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

export function isServerAdmin(
  appMetadata: Record<string, unknown> | undefined,
): boolean {
  if (!appMetadata) return false
  return appMetadata.role === 'admin' || appMetadata.is_admin === true
}

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value)
}

function asTrimmedString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export async function handleAdminInquiriesRequest(
  req: Request,
  deps: AdminInquiriesDeps,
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

  const { supabaseUrl, supabaseAnonKey, serviceRoleKey } = deps.env

  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
    return reply(
      { error: 'Supabase environment configuration is incomplete.' },
      500,
    )
  }

  const authHeader = req.headers.get('Authorization')
  if (!authHeader || !authHeader.trim()) {
    return reply({ error: 'Missing Authorization header.' }, 401)
  }

  const callerClient = deps.createCallerClient(
    supabaseUrl,
    supabaseAnonKey,
    authHeader,
  )
  const {
    data: { user },
    error: authError,
  } = await callerClient.auth.getUser()

  if (authError || !user) {
    return reply({ error: 'Invalid or expired user session.' }, 401)
  }

  if (!isServerAdmin(user.app_metadata)) {
    return reply(
      { error: 'Forbidden: administrator authorization required.' },
      403,
    )
  }

  let parsedPayload: unknown
  try {
    parsedPayload = await req.json()
  } catch {
    return reply({ error: 'Invalid JSON request payload.' }, 400)
  }

  if (
    !parsedPayload ||
    typeof parsedPayload !== 'object' ||
    Array.isArray(parsedPayload)
  ) {
    return reply({ error: 'Request body must be a JSON object.' }, 400)
  }

  const payload = parsedPayload as {
    action?: unknown
    inquiryId?: unknown
    status?: unknown
  }

  const serviceClient = deps.createServiceClient(supabaseUrl, serviceRoleKey)

  try {
    if (payload.action === 'list') {
      const [bulkRes, contactRes] = await Promise.all([
        serviceClient
          .from('bulk_inquiries')
          .select(BULK_INQUIRY_COLUMNS)
          .order('created_at', { ascending: false }),
        serviceClient
          .from('contact_inquiries')
          .select(CONTACT_INQUIRY_COLUMNS)
          .order('created_at', { ascending: false }),
      ])

      if (bulkRes.error) {
        return reply({ error: bulkRes.error.message }, 400)
      }
      if (contactRes.error) {
        return reply({ error: contactRes.error.message }, 400)
      }

      return reply(
        {
          bulkInquiries: bulkRes.data ?? [],
          contactInquiries: contactRes.data ?? [],
        },
        200,
      )
    }

    if (payload.action === 'update_bulk_status') {
      const inquiryId = asTrimmedString(payload.inquiryId)
      const nextStatus = asTrimmedString(payload.status)

      if (!inquiryId) {
        return reply({ error: 'inquiryId is required.' }, 400)
      }

      if (!isValidUuid(inquiryId)) {
        return reply({ error: 'inquiryId must be a valid UUID.' }, 400)
      }

      if (!(VALID_BULK_STATUSES as readonly string[]).includes(nextStatus)) {
        return reply(
          {
            error:
              'Invalid bulk inquiry status. Must be new, contacted, quoted, active_supply, or closed.',
          },
          400,
        )
      }

      const { data, error } = await serviceClient
        .from('bulk_inquiries')
        .update({ status: nextStatus })
        .eq('id', inquiryId)
        .select(BULK_INQUIRY_COLUMNS)
        .maybeSingle()

      if (error) {
        return reply({ error: error.message }, 400)
      }
      if (!data) {
        return reply({ error: 'Bulk inquiry not found.' }, 404)
      }

      return reply({ bulkInquiry: data }, 200)
    }

    if (payload.action === 'update_contact_status') {
      const inquiryId = asTrimmedString(payload.inquiryId)
      const nextStatus = asTrimmedString(payload.status)

      if (!inquiryId) {
        return reply({ error: 'inquiryId is required.' }, 400)
      }

      if (!isValidUuid(inquiryId)) {
        return reply({ error: 'inquiryId must be a valid UUID.' }, 400)
      }

      if (!(VALID_CONTACT_STATUSES as readonly string[]).includes(nextStatus)) {
        return reply(
          {
            error:
              'Invalid contact inquiry status. Must be open, in_progress, or resolved.',
          },
          400,
        )
      }

      const { data, error } = await serviceClient
        .from('contact_inquiries')
        .update({ status: nextStatus })
        .eq('id', inquiryId)
        .select(CONTACT_INQUIRY_COLUMNS)
        .maybeSingle()

      if (error) {
        return reply({ error: error.message }, 400)
      }
      if (!data) {
        return reply({ error: 'Contact inquiry not found.' }, 404)
      }

      return reply({ contactInquiry: data }, 200)
    }

    return reply({ error: 'Unsupported action.' }, 400)
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unexpected server error.'
    return reply({ error: message }, 500)
  }
}
