import { supabase } from '../lib/supabase.ts'
import { createAdminInquiryService } from './adminInquiryCore.ts'

export const adminInquiryService = createAdminInquiryService(supabase)
