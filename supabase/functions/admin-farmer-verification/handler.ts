// Request handler and validation logic for `admin-farmer-verification` Edge Function.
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
      in: (
        column: string,
        values: string[],
      ) => {
        order: (
          column: string,
          options: { ascending: boolean },
        ) => PromiseLike<ServiceQueryResponseLike>
      }
    }
  }
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<ServiceQueryResponseLike>
}

export interface AdminFarmerVerificationDeps {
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

export async function handleAdminFarmerVerificationRequest(
  req: Request,
  deps: AdminFarmerVerificationDeps,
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
    farmerProfileId?: unknown
    profileId?: unknown
    decision?: unknown
    rejectionReason?: unknown
  }

  const serviceClient = deps.createServiceClient(supabaseUrl, serviceRoleKey)

  try {
    if (payload.action === 'list') {
      const { data, error } = await serviceClient
        .from('farmer_profiles')
        .select(
          'id, user_id, farmer_name, farm_name, phone, district, state, primary_crops, fpo_member_id, verification_status, is_verified, verified_at, rejection_reason, created_at',
        )
        .order('created_at', { ascending: false })

      if (error) {
        return reply({ error: error.message }, 400)
      }

      return reply({ applications: data ?? [] }, 200)
    }

    if (payload.action === 'verify') {
      const farmerProfileId = asTrimmedString(payload.farmerProfileId)
      const decision = payload.decision
      const rejectionReason = asTrimmedString(payload.rejectionReason)

      if (!farmerProfileId) {
        return reply({ error: 'farmerProfileId is required.' }, 400)
      }

      if (!isValidUuid(farmerProfileId)) {
        return reply(
          { error: 'farmerProfileId must be a valid UUID.' },
          400,
        )
      }

      if (decision !== 'approved' && decision !== 'rejected') {
        return reply(
          { error: 'Decision must be approved or rejected.' },
          400,
        )
      }

      if (decision === 'rejected' && !rejectionReason) {
        return reply({ error: 'A rejection reason is required.' }, 400)
      }

      const { data, error } = await serviceClient.rpc(
        'verify_farmer_application',
        {
          p_farmer_profile_id: farmerProfileId,
          p_decision: decision,
          p_verifier_id: user.id,
          p_rejection_reason: decision === 'rejected' ? rejectionReason : null,
        },
      )

      if (error) {
        return reply({ error: error.message }, 400)
      }

      const updatedRow = Array.isArray(data) ? data[0] : data
      if (!updatedRow) {
        return reply({ error: 'Farmer profile not found.' }, 404)
      }

      return reply(
        {
          application: updatedRow,
          rejectionReason: decision === 'rejected' ? rejectionReason : null,
        },
        200,
      )
    }

    if (payload.action === 'list_businesses') {
      const { data, error } = await serviceClient
        .from('profiles')
        .select(
          'id, role, full_name, email, phone, business_name, city, business_verification_status, is_business_verified, business_verified_at, business_rejection_reason, created_at',
        )
        .in('role', ['restaurant', 'retailer'])
        .order('created_at', { ascending: false })

      if (error) {
        return reply({ error: error.message }, 400)
      }

      return reply({ businesses: data ?? [] }, 200)
    }

    if (payload.action === 'verify_business') {
      const profileId = asTrimmedString(payload.profileId)
      const decision = payload.decision
      const rejectionReason = asTrimmedString(payload.rejectionReason)

      if (!profileId) {
        return reply({ error: 'profileId is required.' }, 400)
      }

      if (!isValidUuid(profileId)) {
        return reply({ error: 'profileId must be a valid UUID.' }, 400)
      }

      if (decision !== 'approved' && decision !== 'rejected') {
        return reply(
          { error: 'Decision must be approved or rejected.' },
          400,
        )
      }

      if (decision === 'rejected' && !rejectionReason) {
        return reply({ error: 'A rejection reason is required.' }, 400)
      }

      const { data, error } = await serviceClient.rpc(
        'verify_business_account',
        {
          p_profile_id: profileId,
          p_decision: decision,
          p_verifier_id: user.id,
          p_rejection_reason: decision === 'rejected' ? rejectionReason : null,
        },
      )

      if (error) {
        return reply({ error: error.message }, 400)
      }

      const updatedRow = Array.isArray(data) ? data[0] : data
      if (!updatedRow) {
        return reply({ error: 'Business profile not found.' }, 404)
      }

      return reply(
        {
          business: updatedRow,
          rejectionReason: decision === 'rejected' ? rejectionReason : null,
        },
        200,
      )
    }

    return reply({ error: 'Unsupported action.' }, 400)
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unexpected server error.'
    return reply({ error: message }, 500)
  }
}
