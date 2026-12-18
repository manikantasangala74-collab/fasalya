import type {
  CartItem,
  CustomerProfile,
  FarmerProfile,
  OrderRecord,
} from '../types/marketplace.ts'

export interface SampleModeEnvLike {
  DEV?: boolean
  PROD?: boolean
  VITE_ENABLE_DEMO_DATA?: string
}

/**
 * Sample catalog listings and in-memory guest preview orders are strictly
 * opt-in via `VITE_ENABLE_DEMO_DATA=true`. Production and default staging runs
 * must never present sample products or mock orders as live data.
 */
export function isDemoSampleModeEnabled(
  env: SampleModeEnvLike | undefined,
): boolean {
  if (!env) return false
  return String(env.VITE_ENABLE_DEMO_DATA ?? '').trim().toLowerCase() === 'true'
}

export function createEmptyCustomerProfile(): CustomerProfile {
  return {
    fullName: '',
    phone: '',
    email: '',
    defaultSegment: 'household',
    businessName: '',
    savedAddress: '',
    city: '',
  }
}

export function createEmptyFarmerDraftProfile(): FarmerProfile {
  return {
    farmerName: '',
    farmName: '',
    phone: '',
    district: '',
    state: '',
    primaryCrops: '',
    fpoMemberId: '',
  }
}

export function buildGuestDemoPreviewOrder(input: {
  buyerName: string
  deliveryAddressSnapshot: string
  etaMinutes: number
  cartItems: CartItem[]
  totalAmount: number
  notes?: string
}): OrderRecord {
  const randomSuffix = Math.floor(1100 + Math.random() * 8800)
  return {
    id: `FSL-${new Date().getFullYear()}-${randomSuffix}`,
    createdAt: 'Just now',
    buyerName: input.buyerName,
    buyerSegment: 'household',
    deliveryAddress: input.deliveryAddressSnapshot,
    etaLabel: `ETA ${input.etaMinutes} mins`,
    status: 'confirmed',
    paymentMethod: 'cod',
    paymentStatus: 'pending',
    currency: 'INR',
    paidAt: null,
    items: input.cartItems.map((item) => ({
      productId: item.product.id,
      name: item.product.name,
      quantityKg: item.quantityKg,
      unitPrice: item.product.pricePerKg,
      farmerName: item.product.farmerName,
      image: item.product.image,
    })),
    totalAmount: input.totalAmount,
    notes: input.notes || undefined,
    isSamplePreview: true,
  }
}
