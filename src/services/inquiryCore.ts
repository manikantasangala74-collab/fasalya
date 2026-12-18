import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  AccountRole,
  BusinessVerificationStatus,
  BuyerSegment,
  Product,
} from '../types/marketplace.ts'
import {
  buildBulkInquiryPayload,
  buildContactInquiryPayload,
  type BulkInquiryInput,
  type BulkInquiryRecord,
  type BulkInquiryValidationIssue,
  type ContactInquiryInput,
  type ContactInquiryRecord,
  type ContactInquiryValidationIssue,
  mapBulkInquiryRow,
  mapContactInquiryRow,
  normalizePreferredCategories,
  type SupabaseBulkInquiryRow,
  type SupabaseContactInquiryRow,
  validateBulkInquiryFields,
  validateContactInquiryFields,
} from './inquiryUtils.ts'
import {
  getEffectiveUnitPriceForSegment,
  getPermittedSegmentsForRole,
  resolveEffectiveBuyerSegment,
} from './orderUtils.ts'

export type {
  BulkInquiryInput,
  BulkInquiryRecord,
  BulkInquiryValidationIssue,
  ContactInquiryInput,
  ContactInquiryRecord,
  ContactInquiryValidationIssue,
}

export interface BulkProcurementEligibilityResult {
  eligibleForWholesalePricing: boolean
  allowedSegments: BuyerSegment[]
  effectiveSegment: BuyerSegment
  canSubmitBulkInquiry: boolean
  reason:
    | 'eligible'
    | 'unauthenticated'
    | 'non_business_role'
    | 'unverified_business'
    | 'segment_not_permitted'
}

export type WholesaleLotIneligibilityReason =
  | 'eligible'
  | 'inactive_product'
  | 'unverified_farmer'
  | 'insufficient_stock'
  | 'below_min_bulk_qty'
  | 'exceeds_available_stock'

export interface WholesaleLotEligibilityResult {
  eligible: boolean
  reason: WholesaleLotIneligibilityReason
  minBulkKg: number
  availableStockKg: number
  effectiveRequestedKg: number
  wholesaleUnitPrice: number
  retailUnitPrice: number
}

const BULK_INQUIRY_COLUMNS =
  'id, user_id, buyer_segment, business_name, contact_name, contact_phone, city, daily_volume, preferred_categories, notes, status, created_at, updated_at'

const CONTACT_INQUIRY_COLUMNS =
  'id, user_id, full_name, email, inquiry_type, message, status, created_at, updated_at'

const BULK_VALIDATION_ERRORS: Record<
  Exclude<BulkInquiryValidationIssue, null>,
  string
> = {
  segment: 'Please select Restaurant / HoReCa or Grocery Retailer.',
  business_name: 'Business or organization name is required.',
  contact_phone: 'Please enter a valid 10-to-15 digit contact phone number.',
  daily_volume: 'Please select or enter an expected daily volume.',
  preferred_categories:
    'Please select valid produce categories (vegetables, fruits, or grains).',
}

const CONTACT_VALIDATION_ERRORS: Record<
  Exclude<ContactInquiryValidationIssue, null>,
  string
> = {
  full_name: 'Full name is required.',
  email: 'Please enter a valid email address.',
  inquiry_type: 'Please select an inquiry type.',
  message: 'Please enter your message before submitting.',
}

export function validateBulkInquiry(input: Partial<BulkInquiryInput>): {
  valid: boolean
  issue: BulkInquiryValidationIssue
  errorMessage: string | null
} {
  const issue = validateBulkInquiryFields(input)
  return {
    valid: issue === null,
    issue,
    errorMessage: issue ? BULK_VALIDATION_ERRORS[issue] : null,
  }
}

export function validateContactInquiry(input: Partial<ContactInquiryInput>): {
  valid: boolean
  issue: ContactInquiryValidationIssue
  errorMessage: string | null
} {
  const issue = validateContactInquiryFields(input)
  return {
    valid: issue === null,
    issue,
    errorMessage: issue ? CONTACT_VALIDATION_ERRORS[issue] : null,
  }
}

/**
 * Evaluates wholesale checkout segment eligibility for an account while noting that
 * business onboarding RFQs remain open to prospective HoReCa and Retailer accounts.
 */
export function evaluateBulkProcurementEligibility(params: {
  isAuthenticated: boolean
  accountRole?: AccountRole | null
  isBusinessVerified?: boolean
  businessVerificationStatus?: BusinessVerificationStatus | null
  requestedSegment?: BuyerSegment
}): BulkProcurementEligibilityResult {
  if (!params.isAuthenticated || !params.accountRole) {
    return {
      eligibleForWholesalePricing: false,
      allowedSegments: ['household'],
      effectiveSegment: 'household',
      canSubmitBulkInquiry: true,
      reason: 'unauthenticated',
    }
  }

  const isBusinessRole =
    params.accountRole === 'restaurant' || params.accountRole === 'retailer'

  if (!isBusinessRole) {
    return {
      eligibleForWholesalePricing: false,
      allowedSegments: ['household'],
      effectiveSegment: 'household',
      canSubmitBulkInquiry: true,
      reason: 'non_business_role',
    }
  }

  const businessApproved =
    params.isBusinessVerified === true &&
    (params.businessVerificationStatus === undefined ||
      params.businessVerificationStatus === null ||
      params.businessVerificationStatus === 'approved')

  if (!businessApproved) {
    return {
      eligibleForWholesalePricing: false,
      allowedSegments: ['household'],
      effectiveSegment: 'household',
      canSubmitBulkInquiry: true,
      reason: 'unverified_business',
    }
  }

  const allowedSegments = getPermittedSegmentsForRole(params.accountRole, true)

  if (
    params.requestedSegment &&
    !allowedSegments.includes(params.requestedSegment)
  ) {
    return {
      eligibleForWholesalePricing: false,
      allowedSegments,
      effectiveSegment: resolveEffectiveBuyerSegment(params.accountRole, undefined, true),
      canSubmitBulkInquiry: true,
      reason: 'segment_not_permitted',
    }
  }

  const effectiveSegment = resolveEffectiveBuyerSegment(
    params.accountRole,
    params.requestedSegment,
    true,
  )

  return {
    eligibleForWholesalePricing:
      effectiveSegment === 'horeca' || effectiveSegment === 'retailer',
    allowedSegments,
    effectiveSegment,
    canSubmitBulkInquiry: true,
    reason: 'eligible',
  }
}

/**
 * Checks whether a produce listing qualifies for wholesale B2B procurement using its own
 * `minBulkKg` threshold (never a hardcoded 10 kg minimum).
 */
export function evaluateWholesaleLotEligibility(
  product: Product,
  requestedQuantity?: number,
): WholesaleLotEligibilityResult {
  const minBulkKg = Math.max(1, Math.floor(product.minBulkKg || 1))
  const availableStockKg = Math.max(0, Math.floor(product.stockKg || 0))
  const effectiveRequestedKg =
    requestedQuantity !== undefined
      ? Math.floor(requestedQuantity)
      : minBulkKg

  const { unitPrice: wholesaleUnitPrice } = getEffectiveUnitPriceForSegment(
    product,
    minBulkKg,
    'horeca',
  )

  const baseResult = {
    minBulkKg,
    availableStockKg,
    effectiveRequestedKg,
    wholesaleUnitPrice,
    retailUnitPrice: product.pricePerKg,
  }

  if (product.isActive === false) {
    return { eligible: false, reason: 'inactive_product', ...baseResult }
  }

  // Live DB products carry `farmerVerified === true`; reject any pending/rejected/unknown seller.
  if (product.farmerVerified !== true) {
    return { eligible: false, reason: 'unverified_farmer', ...baseResult }
  }

  if (
    product.availability === 'out-of-stock' ||
    availableStockKg < minBulkKg
  ) {
    return { eligible: false, reason: 'insufficient_stock', ...baseResult }
  }

  if (
    requestedQuantity !== undefined &&
    (!Number.isFinite(requestedQuantity) || effectiveRequestedKg < minBulkKg)
  ) {
    return { eligible: false, reason: 'below_min_bulk_qty', ...baseResult }
  }

  if (
    requestedQuantity !== undefined &&
    effectiveRequestedKg > availableStockKg
  ) {
    return {
      eligible: false,
      reason: 'exceeds_available_stock',
      ...baseResult,
    }
  }

  return { eligible: true, reason: 'eligible', ...baseResult }
}

export function createInquiryService(
  client: Pick<SupabaseClient, 'from' | 'auth'>,
) {
  async function resolveAuthenticatedUserId(): Promise<string | null> {
    const { data, error } = await client.auth.getUser()
    if (error || !data?.user?.id) {
      return null
    }
    return data.user.id
  }

  return {
    /**
     * Submits a B2B bulk inquiry to `public.bulk_inquiries`.
     * Reads `user_id` strictly from Supabase Auth (`null` when anonymous) so
     * callers can never spoof another user's identity.
     */
    async submitBulkInquiry(
      input: BulkInquiryInput,
    ): Promise<BulkInquiryRecord> {
      const validation = validateBulkInquiry(input)
      if (!validation.valid) {
        throw new Error(validation.errorMessage ?? 'Invalid bulk inquiry details.')
      }

      const authenticatedUserId = await resolveAuthenticatedUserId()
      const payload = buildBulkInquiryPayload(input, authenticatedUserId)

      if (authenticatedUserId) {
        const { data, error } = await client
          .from('bulk_inquiries')
          .insert(payload)
          .select(BULK_INQUIRY_COLUMNS)
          .single()

        if (error) {
          throw new Error(error.message)
        }

        return mapBulkInquiryRow(data as SupabaseBulkInquiryRow)
      }

      // `anon` has INSERT-only privilege without SELECT on `bulk_inquiries`
      const { error } = await client.from('bulk_inquiries').insert(payload)
      if (error) {
        throw new Error(error.message)
      }

      const nowIso = new Date().toISOString()
      return {
        id: 'anonymous-submission',
        userId: null,
        buyerSegment: payload.buyer_segment,
        businessName: payload.business_name,
        contactName: payload.contact_name ?? '',
        contactPhone: payload.contact_phone,
        city: payload.city ?? '',
        dailyVolume: payload.daily_volume,
        preferredCategories: normalizePreferredCategories(
          payload.preferred_categories,
        ),
        notes: payload.notes ?? '',
        status: 'new',
        createdAt: nowIso,
        updatedAt: nowIso,
      }
    },

    /**
     * Loads bulk procurement inquiries belonging strictly to the currently
     * authenticated user (`bulk_inquiries_select_own` RLS policy).
     */
    async fetchMyBulkInquiries(): Promise<BulkInquiryRecord[]> {
      const authenticatedUserId = await resolveAuthenticatedUserId()
      if (!authenticatedUserId) {
        return []
      }

      const { data, error } = await client
        .from('bulk_inquiries')
        .select(BULK_INQUIRY_COLUMNS)
        .eq('user_id', authenticatedUserId)
        .order('created_at', { ascending: false })

      if (error) {
        throw new Error(error.message)
      }

      return ((data ?? []) as SupabaseBulkInquiryRow[]).map(mapBulkInquiryRow)
    },

    /**
     * Submits a general/B2B inquiry to `public.contact_inquiries`.
     * Associates `user_id` strictly from Supabase Auth or `null` when anonymous.
     */
    async submitContactInquiry(
      input: ContactInquiryInput,
    ): Promise<ContactInquiryRecord> {
      const validation = validateContactInquiry(input)
      if (!validation.valid) {
        throw new Error(
          validation.errorMessage ?? 'Invalid contact inquiry details.',
        )
      }

      const authenticatedUserId = await resolveAuthenticatedUserId()
      const payload = buildContactInquiryPayload(input, authenticatedUserId)

      if (authenticatedUserId) {
        const { data, error } = await client
          .from('contact_inquiries')
          .insert(payload)
          .select(CONTACT_INQUIRY_COLUMNS)
          .single()

        if (error) {
          throw new Error(error.message)
        }

        return mapContactInquiryRow(data as SupabaseContactInquiryRow)
      }

      // `anon` has INSERT-only privilege without SELECT on `contact_inquiries`
      const { error } = await client.from('contact_inquiries').insert(payload)
      if (error) {
        throw new Error(error.message)
      }

      const nowIso = new Date().toISOString()
      return {
        id: 'anonymous-submission',
        userId: null,
        fullName: payload.full_name,
        email: payload.email,
        inquiryType: payload.inquiry_type,
        message: payload.message,
        status: 'open',
        createdAt: nowIso,
        updatedAt: nowIso,
      }
    },
  }
}
