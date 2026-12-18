// Supabase Edge Function: `admin-farmer-verification`
// Server-side gateway for authorized admins (`user.app_metadata.role === 'admin'`)
// to inspect `farmer_profiles` / business `profiles` and invoke
// `public.verify_farmer_application()` and `public.verify_business_account()`.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import {
  handleAdminFarmerVerificationRequest,
  type CallerClientLike,
  type ServiceClientLike,
} from './handler.ts'

declare const Deno: {
  serve: (handler: (req: Request) => Promise<Response> | Response) => void
  env: {
    get: (key: string) => string | undefined
  }
}

Deno.serve(async (req: Request) =>
  handleAdminFarmerVerificationRequest(req, {
    env: {
      supabaseUrl: Deno.env.get('SUPABASE_URL'),
      supabaseAnonKey: Deno.env.get('SUPABASE_ANON_KEY'),
      serviceRoleKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
      allowedOrigins: Deno.env.get('ALLOWED_ORIGINS'),
      appBaseUrl: Deno.env.get('APP_BASE_URL'),
    },
    createCallerClient: (
      supabaseUrl: string,
      supabaseAnonKey: string,
      authHeader: string,
    ) =>
      createClient(supabaseUrl, supabaseAnonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { headers: { Authorization: authHeader } },
      }) as unknown as CallerClientLike,
    createServiceClient: (supabaseUrl: string, serviceRoleKey: string) =>
      createClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      }) as unknown as ServiceClientLike,
  }),
)
