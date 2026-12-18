import {
  DEFAULT_CUSTOMER_PROFILE,
  DEFAULT_FARMER_PROFILE,
  DELIVERY_LOCATIONS,
  INITIAL_ORDERS,
  PRODUCTS,
} from '../data/marketplaceData'
import type {
  BuyerSegment,
  CartItem,
  CustomerProfile,
  DeliveryLocation,
  FarmerProfile,
  OrderRecord,
  Product,
} from '../types/marketplace'
import { calculateSegmentCartSubtotal } from './orderUtils'

/**
 * Frontend-only sample data service boundary.
 * Replace each helper with `@supabase/supabase-js` queries once Supabase tables
 * (`products`, `orders`, `order_items`, `customer_profiles`, `farmer_profiles`, `delivery_hubs`)
 * and Row-Level Security policies are provisioned.
 */
export const marketplaceSampleService = {
  getInitialProducts(): Product[] {
    return PRODUCTS
  },

  getInitialOrders(): OrderRecord[] {
    return INITIAL_ORDERS
  },

  getDeliveryLocations(): DeliveryLocation[] {
    return DELIVERY_LOCATIONS
  },

  getDefaultCustomerProfile(): CustomerProfile {
    return DEFAULT_CUSTOMER_PROFILE
  },

  getDefaultFarmerProfile(): FarmerProfile {
    return DEFAULT_FARMER_PROFILE
  },

  calculateCartTotal(
    items: CartItem[],
    effectiveSegment: BuyerSegment = 'household',
  ): number {
    return calculateSegmentCartSubtotal(items, effectiveSegment)
  },
}
