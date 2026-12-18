import { supabase } from '../lib/supabase.ts'
import { createAdminVerificationService } from './adminVerificationCore.ts'

export const adminVerificationService = createAdminVerificationService(supabase)
