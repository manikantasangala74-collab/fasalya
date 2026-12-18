import { supabase } from '../lib/supabase.ts'
import {
  createDeliveryAddressService,
  type DeliveryAddressInput,
  type DeliveryAddressRecord,
  type SupabaseDeliveryAddressRow,
} from './deliveryAddressCore.ts'

export type {
  DeliveryAddressInput,
  DeliveryAddressRecord,
  SupabaseDeliveryAddressRow,
}

export const deliveryAddressService = createDeliveryAddressService(supabase)
