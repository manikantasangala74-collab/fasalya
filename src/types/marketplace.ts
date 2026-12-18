export type {
  BulkInquiryInput,
  BulkInquiryRecord,
  BulkInquiryRecord as BulkInquiry,
  BulkInquirySegment,
  BulkInquiryStatus,
  BulkInquiryValidationIssue,
  ContactInquiryInput,
  ContactInquiryRecord,
  ContactInquiryRecord as ContactInquiry,
  ContactInquiryStatus,
  ContactInquiryValidationIssue,
} from '../services/inquiryUtils.ts'
export type {
  NotificationAsyncStatus,
  NotificationEmailStatus,
  NotificationEntityType,
  NotificationEventType,
  NotificationMetadata,
  NotificationPageResult,
  NotificationPaginationOptions,
  NotificationQueryOptions,
  NotificationRecipientRole,
  NotificationRecord,
  NotificationServiceErrorCode,
  SupabaseNotificationRow,
} from './notification.ts'

export type CategoryId = 'vegetables' | 'fruits' | 'grains'

export type PreferredCategory = CategoryId

export type CategoryFilter = 'all' | CategoryId

export type ProductUnit = 'kg' | 'gram' | 'quintal' | 'piece'

export type AvailabilityStatus = 'in-stock' | 'limited' | 'out-of-stock'

export type ProductListingStatus =
  | 'live'
  | 'paused'
  | 'pending_farmer'
  | 'rejected_farmer'

export type SortOption = 'featured' | 'price-asc' | 'price-desc'

export type AuthModalMode = 'login' | 'signup' | 'forgot' | 'recovery'

export type UserRole = 'buyer' | 'farmer'

export type AccountRole = 'customer' | 'farmer' | 'restaurant' | 'retailer'

export type BusinessAccountRole = 'restaurant' | 'retailer'

export type FarmerVerificationStatus = 'pending' | 'approved' | 'rejected'

export type BusinessVerificationStatus = 'none' | 'pending' | 'approved' | 'rejected'

export type BuyerSegment = 'household' | 'horeca' | 'retailer'

export type LanguageCode = 'en' | 'kn' | 'te' | 'hi'

export type AppView =
  | 'storefront'
  | 'bulk'
  | 'orders'
  | 'farmer'
  | 'profile'
  | 'admin'
  | 'privacy'
  | 'terms'
  | 'refund'
  | 'not-found'

export type ActiveTab = 'home' | 'categories' | 'bulk' | 'orders' | 'farmer'

export type OrderStatus =
  | 'confirmed'
  | 'packed'
  | 'out-for-delivery'
  | 'delivered'
  | 'cancelled'

export type PaymentMethod = 'cod'

export type PaymentStatus = 'pending' | 'paid'

export interface DeliveryLocation {
  id: string
  area: string
  city: string
  pincode: string
  etaMinutes: number
  hubName: string
}

export interface Category {
  id: CategoryId
  name: string
  shortName: string
  tagline: string
  itemCount: number
  originNote: string
  image: string
  imageAlt: string
}

export interface Product {
  id: string
  name: string
  category: CategoryId
  pricePerKg: number
  mrpPerKg: number
  bulkPricePerKg: number
  minBulkKg: number
  unit?: ProductUnit
  unitLabel: string
  farmerId?: string
  farmerName: string
  farmName?: string
  farmerVerified?: boolean
  location: string
  availability: AvailabilityStatus
  stockKg: number
  harvestDate?: string | null
  harvestWindow: string
  grade: string
  description: string
  image: string
  imageAlt: string
  isActive?: boolean
  isSamplePreview?: boolean
}

export interface CartItem {
  product: Product
  quantityKg: number
}

export interface OrderItemSnapshot {
  id?: string
  productId: string
  name: string
  quantityKg: number
  unitPrice: number
  pricingTier?: 'retail' | 'wholesale'
  itemStatus?: OrderStatus
  farmerName: string
  image: string
}

export interface OrderRecord {
  id: string
  orderNumber?: string
  createdAt: string
  buyerName: string
  buyerPhone?: string
  buyerSegment: BuyerSegment
  deliveryAddress: string
  deliveryAddressId?: string | null
  etaLabel: string
  status: OrderStatus
  paymentMethod?: PaymentMethod
  paymentStatus?: PaymentStatus
  currency?: string
  paidAt?: string | null
  items: OrderItemSnapshot[]
  totalAmount: number
  notes?: string
  isSamplePreview: boolean
}

export interface CustomerProfile {
  fullName: string
  phone: string
  email: string
  defaultSegment: BuyerSegment
  businessName: string
  savedAddress: string
  city: string
}

export interface BusinessAccountBase {
  userId?: string
  fullName: string
  businessName: string
  phone: string
  email: string
  city: string
  preferredLanguage?: LanguageCode
}

export interface RestaurantBusinessAccount extends BusinessAccountBase {
  role: 'restaurant'
  defaultSegment: 'horeca'
}

export interface RetailerBusinessAccount extends BusinessAccountBase {
  role: 'retailer'
  defaultSegment: 'retailer'
}

export type BusinessAccount =
  | RestaurantBusinessAccount
  | RetailerBusinessAccount

export interface BusinessRegistrationData {
  role: BusinessAccountRole
  fullName: string
  businessName: string
  phone: string
  email: string
  city: string
  password?: string
  preferredLanguage?: LanguageCode
}

export interface BulkInquiryFormData {
  buyerSegment: 'horeca' | 'retailer'
  businessName: string
  contactName: string
  contactPhone: string
  city: string
  dailyVolume: string
  preferredCategories: PreferredCategory[]
  notes: string
}

export interface FarmerProfile {
  farmerName: string
  farmName: string
  phone: string
  village?: string
  district: string
  state: string
  primaryCrops: string
  fpoMemberId: string
}

export interface AuthenticatedAccountInfo {
  userId: string
  email: string
  fullName: string
  phone: string
  role: AccountRole
  businessName: string
  city: string
  defaultSegment: BuyerSegment
  hasProfileRow: boolean
  hasFarmerProfile: boolean
  isAdmin?: boolean
  farmerProfileId?: string
  farmerVerificationStatus?: FarmerVerificationStatus
  isFarmerVerified?: boolean
  farmerRejectionReason?: string | null
  businessVerificationStatus?: BusinessVerificationStatus
  isBusinessVerified?: boolean
  businessRejectionReason?: string | null
  emailNotificationsEnabled?: boolean
  emailConsentUpdatedAt?: string | null
  lastSignInAt?: string | null
  createdAt?: string | null
}

export interface AdminFarmerApplication {
  id: string
  userId: string
  farmerName: string
  farmName: string
  phone: string
  village: string
  district: string
  state: string
  primaryCrops: string
  fpoMemberId: string
  verificationStatus: FarmerVerificationStatus
  isVerified: boolean
  verifiedAt: string | null
  rejectionReason: string | null
  createdAt: string
}

export interface AdminBusinessApplication {
  id: string
  role: BusinessAccountRole
  fullName: string
  email: string
  phone: string
  businessName: string
  city: string
  businessVerificationStatus: Exclude<BusinessVerificationStatus, 'none'>
  isBusinessVerified: boolean
  verifiedAt: string | null
  rejectionReason: string | null
  createdAt: string
}

export interface AdminVerificationStats {
  totalFarmers: number
  pendingFarmers: number
  approvedFarmers: number
  rejectedFarmers: number
}

export interface ValuePillar {
  id: string
  title: string
  description: string
  metric: string
  iconName: 'handshake' | 'leaf' | 'scale' | 'sprout'
}

export interface ProcessStep {
  stepNumber: string
  title: string
  description: string
  detail: string
}
