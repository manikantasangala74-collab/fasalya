import { supabase } from '../lib/supabase.ts'
import {
  type BuyerOrderRecord,
  type CheckoutOrderSubmissionInput,
  createOrderService,
  type FarmerIncomingOrderGroup,
  type FarmerNextFulfillmentStatus,
  type SupabaseOrderItemRow,
  type SupabaseOrderRow,
} from './orderCore.ts'

export type {
  BuyerOrderRecord,
  CheckoutOrderSubmissionInput,
  FarmerIncomingOrderGroup,
  FarmerNextFulfillmentStatus,
  SupabaseOrderItemRow,
  SupabaseOrderRow,
}

export const orderService = createOrderService(supabase)
