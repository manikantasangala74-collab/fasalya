import { supabase } from '../lib/supabase.ts'
import {
  createFarmerProductService,
  type FarmerProductInput,
  type PublicVerifiedFarmerRow,
  type SupabaseProductRow,
} from './farmerProductCore.ts'

export type { FarmerProductInput, PublicVerifiedFarmerRow, SupabaseProductRow }

export const farmerProductService = createFarmerProductService(supabase)
