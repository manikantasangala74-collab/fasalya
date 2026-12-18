import type {
  AvailabilityStatus,
  CategoryId,
  FarmerVerificationStatus,
  Product,
  ProductListingStatus,
  ProductUnit,
} from '../types/marketplace.ts'

export const PRODUCT_IMAGES_BUCKET = 'product-images'
export const MAX_PRODUCT_IMAGE_BYTES = 5 * 1024 * 1024 // 5 MB (matches storage.buckets limit)
export const ALLOWED_PRODUCT_IMAGE_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const

export interface SupabaseProductRow {
  id: string
  farmer_id: string
  name: string
  slug?: string | null
  category: string
  description: string
  price_per_kg: number | string
  mrp_per_kg: number | string
  bulk_price_per_kg: number | string
  min_bulk_kg: number
  unit_label: string
  stock_kg: number
  availability: string
  location: string
  harvest_date: string | null
  harvest_window: string
  grade: string
  image_url: string
  image_alt: string | null
  is_active: boolean
  created_at?: string
  updated_at?: string
}

export interface PublicVerifiedFarmerRow {
  id: string
  farmer_name: string
  farm_name: string
  district: string
  state: string
  primary_crops: string | null
  is_verified: boolean
}

export interface FarmerProductInput {
  name: string
  category: CategoryId
  description: string
  price: number
  mrp?: number
  bulkPrice?: number
  minBulkQty?: number
  unit: ProductUnit
  stockQty: number
  harvestDate?: string | null
  harvestWindow?: string
  grade?: string
  location: string
  imageUrl: string
  isActive?: boolean
}

export interface FarmerProductSavePayload {
  productId?: string
  input: Omit<FarmerProductInput, 'imageUrl'> & { imageUrl?: string }
  imageFile?: File | null
  previousImageUrl?: string
}

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

export function deriveAvailabilityFromStock(stockQty: number): AvailabilityStatus {
  const safeStock = Math.max(0, Math.floor(stockQty))
  if (safeStock <= 0) return 'out-of-stock'
  if (safeStock <= 25) return 'limited'
  return 'in-stock'
}

export function formatUnitLabel(unit: ProductUnit): string {
  return `1 ${unit}`
}

export function parseProductUnit(unitLabel?: string | null): ProductUnit {
  const normalized = (unitLabel ?? '').trim().toLowerCase()
  if (normalized.includes('gram')) return 'gram'
  if (normalized.includes('quintal')) return 'quintal'
  if (normalized.includes('piece') || normalized.includes('pcs')) return 'piece'
  return 'kg'
}

export function getLocalizedUnitText(
  product: Pick<Product, 'unit' | 'unitLabel'>,
  unitNames: Record<ProductUnit, string>,
): string {
  const resolvedUnit = product.unit ?? parseProductUnit(product.unitLabel)
  return unitNames[resolvedUnit] ?? product.unitLabel
}

export function normalizeCategory(value: string): CategoryId {
  if (value === 'fruits' || value === 'grains') return value
  return 'vegetables'
}

export function deriveProductListingStatus(
  verificationStatus: FarmerVerificationStatus | null | undefined,
  isActive = true,
): ProductListingStatus {
  if (verificationStatus === 'rejected') return 'rejected_farmer'
  if (verificationStatus !== 'approved') return 'pending_farmer'
  return isActive ? 'live' : 'paused'
}

export function validateProductImageFile(
  file: Pick<File, 'name' | 'type' | 'size'> | null | undefined,
): 'required' | 'invalid-type' | 'too-large' | null {
  if (!file) return 'required'
  if (
    !ALLOWED_PRODUCT_IMAGE_TYPES.includes(
      file.type as (typeof ALLOWED_PRODUCT_IMAGE_TYPES)[number],
    )
  ) {
    return 'invalid-type'
  }
  if (file.size <= 0 || file.size > MAX_PRODUCT_IMAGE_BYTES) {
    return 'too-large'
  }
  return null
}

export function buildFarmerStorageObjectPath(
  userId: string,
  fileName: string,
  mimeType: string,
  uniqueSuffix?: string,
): string {
  const cleanUserId = userId.trim()
  const extFromMime = MIME_TO_EXT[mimeType]
  const rawBase = fileName
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
  const suffix = uniqueSuffix ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const ext = extFromMime ?? 'jpg'
  return `${cleanUserId}/${suffix}-${rawBase || 'product'}.${ext}`
}

export function extractOwnedStoragePath(
  imageUrl: string,
  userId: string,
): string | null {
  const marker = `/storage/v1/object/public/${PRODUCT_IMAGES_BUCKET}/`
  const idx = imageUrl.indexOf(marker)
  if (idx === -1) return null
  const rawPath = decodeURIComponent(imageUrl.slice(idx + marker.length).split('?')[0] ?? '')
  if (!rawPath.startsWith(`${userId}/`)) {
    return null
  }
  return rawPath
}

export function validateFarmerProductInput(
  input: Pick<
    FarmerProductInput,
    'name' | 'location' | 'price' | 'stockQty' | 'imageUrl'
  >,
): 'name' | 'location' | 'price' | 'stock' | 'image' | null {
  if (!input.name.trim()) return 'name'
  if (!input.location.trim()) return 'location'
  if (!Number.isFinite(input.price) || input.price <= 0) return 'price'
  if (!Number.isFinite(input.stockQty) || input.stockQty < 0) return 'stock'
  if (!input.imageUrl.trim()) return 'image'
  return null
}

export function buildSupabaseProductPayload(
  farmerProfileId: string,
  input: FarmerProductInput,
  fallbackFarmerName: string,
) {
  const safePrice = Number(Math.max(0.01, input.price).toFixed(2))
  const safeMrp = Number(Math.max(safePrice, input.mrp ?? safePrice).toFixed(2))
  const safeBulk = Number(
    Math.max(0.01, input.bulkPrice && input.bulkPrice > 0 ? input.bulkPrice : safePrice).toFixed(2),
  )
  const safeMinBulk = Math.max(1, Math.floor(input.minBulkQty ?? 10))
  const safeStock = Math.max(0, Math.floor(input.stockQty))
  const normalizedName = input.name.trim()
  const cleanHarvestDate =
    input.harvestDate && input.harvestDate.trim() ? input.harvestDate.trim() : null

  return {
    farmer_id: farmerProfileId,
    name: normalizedName,
    category: normalizeCategory(input.category),
    description: input.description.trim() || 'Fresh farm-direct agricultural produce.',
    price_per_kg: safePrice,
    mrp_per_kg: safeMrp,
    bulk_price_per_kg: safeBulk,
    min_bulk_kg: safeMinBulk,
    unit_label: formatUnitLabel(input.unit),
    stock_kg: safeStock,
    availability: deriveAvailabilityFromStock(safeStock),
    location: input.location.trim(),
    harvest_date: cleanHarvestDate,
    harvest_window: (input.harvestWindow ?? '').trim() || 'Fresh Harvest',
    grade: (input.grade ?? '').trim() || 'Grade A',
    image_url: input.imageUrl.trim(),
    image_alt: `${normalizedName} - ${fallbackFarmerName}`,
    is_active: input.isActive ?? true,
  }
}

export function mapSupabaseProductRow(
  row: SupabaseProductRow,
  farmerInfo?: {
    farmerName?: string
    farmName?: string
    isVerified?: boolean
  },
): Product {
  const numericStock = Math.max(0, Math.floor(Number(row.stock_kg) || 0))
  const parsedUnit = parseProductUnit(row.unit_label)
  const resolvedAvailability = deriveAvailabilityFromStock(numericStock)

  return {
    id: row.id,
    name: row.name,
    category: normalizeCategory(row.category),
    pricePerKg: Number(row.price_per_kg),
    mrpPerKg: Number(row.mrp_per_kg),
    bulkPricePerKg: Number(row.bulk_price_per_kg),
    minBulkKg: Math.max(1, Math.floor(Number(row.min_bulk_kg) || 10)),
    unit: parsedUnit,
    unitLabel: row.unit_label || formatUnitLabel(parsedUnit),
    farmerId: row.farmer_id,
    farmerName: farmerInfo?.farmerName || 'Verified FASALYA Farmer',
    farmName: farmerInfo?.farmName || undefined,
    farmerVerified: Boolean(farmerInfo?.isVerified),
    location: row.location,
    availability:
      row.availability === 'in-stock' ||
      row.availability === 'limited' ||
      row.availability === 'out-of-stock'
        ? row.availability
        : resolvedAvailability,
    stockKg: numericStock,
    harvestDate: row.harvest_date ?? null,
    harvestWindow: row.harvest_window || 'Morning Pick',
    grade: row.grade || 'Grade A',
    description: row.description || '',
    image: row.image_url,
    imageAlt: row.image_alt || row.name,
    isActive: row.is_active,
    isSamplePreview: false,
  }
}

/**
 * Filters raw `products` rows against `public_farmer_profiles` so customer
 * storefronts only expose active products owned by approved & verified farmers.
 */
export function filterVerifiedMarketplaceProducts(
  productRows: SupabaseProductRow[],
  verifiedFarmers: PublicVerifiedFarmerRow[],
): Product[] {
  const verifiedMap = new Map<string, PublicVerifiedFarmerRow>()
  for (const farmer of verifiedFarmers) {
    if (farmer.is_verified) {
      verifiedMap.set(farmer.id, farmer)
    }
  }

  const visibleProducts: Product[] = []
  for (const row of productRows) {
    if (!row.is_active) continue
    const verifiedFarmer = verifiedMap.get(row.farmer_id)
    if (!verifiedFarmer) continue

    visibleProducts.push(
      mapSupabaseProductRow(row, {
        farmerName: verifiedFarmer.farmer_name,
        farmName: verifiedFarmer.farm_name,
        isVerified: true,
      }),
    )
  }

  return visibleProducts
}

export interface LiveFarmerListingAccessInput {
  hasFarmerProfile?: boolean
  farmerProfileId?: string | null
  farmerVerificationStatus?: FarmerVerificationStatus | null
  isFarmerVerified?: boolean
}

/**
 * Only farmers whose profile is approved and verified by an admin may publish or mutate listings.
 */
export function canManageLiveFarmerProducts(
  account: LiveFarmerListingAccessInput | null | undefined,
  options?: { requireProfileId?: boolean },
): boolean {
  if (!account?.hasFarmerProfile) return false
  if (options?.requireProfileId && !account.farmerProfileId) return false
  return (
    account.farmerVerificationStatus === 'approved' &&
    Boolean(account.isFarmerVerified)
  )
}
