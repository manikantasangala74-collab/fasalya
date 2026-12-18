// Supabase Edge Function: `dispatch-notification-emails`
// Server-side outbox worker that atomically claims pending notification email jobs,
// renews approaching leases, rechecks explicit consent & verified auth.users email right
// before dispatch, sends via Resend using `Idempotency-Key: fasalya-notif:<id>`,
// and finalizes outcomes through `service_role`-only PostgreSQL RPCs.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { handleDispatchHttpRequest } from './handler.ts'
import { createResendTransport } from './resendClient.ts'
import { createSupabaseEmailRepository } from './supabaseRepo.ts'

declare const Deno: {
  serve: (handler: (req: Request) => Promise<Response> | Response) => void
  env: {
    get: (key: string) => string | undefined
  }
}

Deno.serve(async (req: Request) => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')

  return handleDispatchHttpRequest(req, {
    env: {
      supabaseUrl,
      supabaseAnonKey,
      serviceRoleKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
      resendApiKey: Deno.env.get('RESEND_API_KEY'),
      fromEmail: Deno.env.get('RESEND_FROM_EMAIL'),
      replyToEmail: Deno.env.get('RESEND_REPLY_TO_EMAIL'),
      appBaseUrl: Deno.env.get('APP_BASE_URL'),
      allowedOrigins: Deno.env.get('ALLOWED_ORIGINS'),
      dispatchSecret: Deno.env.get('EMAIL_DISPATCH_SECRET'),
    },
    verifyAdminJwt: async (jwt: string) => {
      if (!supabaseUrl || !supabaseAnonKey) {
        return { user: null, error: 'Auth configuration incomplete.' }
      }
      const callerClient = createClient(
        supabaseUrl.trim(),
        supabaseAnonKey.trim(),
        {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
          },
          global: { headers: { Authorization: `Bearer ${jwt}` } },
        },
      )
      const {
        data: { user },
        error,
      } = await callerClient.auth.getUser(jwt)
      if (error || !user) {
        return { user: null, error: error?.message ?? 'Unauthorized.' }
      }
      return {
        user: {
          id: user.id,
          app_metadata: (user.app_metadata ?? undefined) as
            | Record<string, unknown>
            | undefined,
        },
        error: null,
      }
    },
    createRepository: (url: string, key: string) =>
      createSupabaseEmailRepository(
        createClient(url, key, {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
          },
        }),
      ),
    createTransport: (apiKey: string) => createResendTransport({ apiKey }),
  })
})
