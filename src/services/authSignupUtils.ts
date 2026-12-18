import type {
  AccountRole,
  BuyerSegment,
  LanguageCode,
  UserRole,
} from '../types/marketplace.ts'

export type SignupBuyerAccountType = 'customer' | 'restaurant' | 'retailer'

export const SIGNUP_ACCOUNT_TYPES: readonly SignupBuyerAccountType[] = [
  'customer',
  'restaurant',
  'retailer',
]

export type SignupValidationIssue =
  | 'email_required'
  | 'invalid_email'
  | 'password_required'
  | 'password_too_short'
  | 'full_name_required'
  | 'business_name_required'
  | 'district_required'
  | 'disallowed_role'

export interface SignupInputParams {
  flowRole: UserRole
  accountType: unknown
  fullName: string
  email: string
  password: string
  businessName?: string
  district?: string
}

export interface SignupValidationResult {
  valid: boolean
  issue: SignupValidationIssue | null
}

export interface SignupMetadataPayload {
  full_name: string
  role: SignupBuyerAccountType
  preferred_language: LanguageCode
  business_name?: string
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function isAllowedSignupAccountType(
  value: unknown,
): value is SignupBuyerAccountType {
  return value === 'customer' || value === 'restaurant' || value === 'retailer'
}

/**
 * Resolves the only roles permitted via client signup (`customer`, `restaurant`, `retailer`).
 * Farmer accounts always sign up as `customer` first and onboard via `register_as_farmer()`,
 * and `farmer` or `admin` can never be self-assigned through signup metadata.
 */
export function resolveSafeSignupRole(
  accountType: unknown,
  flowRole: UserRole = 'buyer',
): SignupBuyerAccountType {
  if (flowRole === 'farmer') {
    return 'customer'
  }
  return isAllowedSignupAccountType(accountType) ? accountType : 'customer'
}

export function isBusinessSignupAccountType(
  accountType: unknown,
  flowRole: UserRole = 'buyer',
): boolean {
  if (flowRole === 'farmer') return false
  return accountType === 'restaurant' || accountType === 'retailer'
}

export function validateSignupInput(
  params: SignupInputParams,
): SignupValidationResult {
  const normalizedEmail = params.email.trim().toLowerCase()
  if (!normalizedEmail) {
    return { valid: false, issue: 'email_required' }
  }
  if (!EMAIL_REGEX.test(normalizedEmail)) {
    return { valid: false, issue: 'invalid_email' }
  }
  if (!params.password) {
    return { valid: false, issue: 'password_required' }
  }
  if (params.password.length < 6) {
    return { valid: false, issue: 'password_too_short' }
  }
  if (!params.fullName.trim()) {
    return { valid: false, issue: 'full_name_required' }
  }

  if (params.flowRole === 'farmer') {
    if (!(params.district ?? '').trim()) {
      return { valid: false, issue: 'district_required' }
    }
    return { valid: true, issue: null }
  }

  if (!isAllowedSignupAccountType(params.accountType)) {
    return { valid: false, issue: 'disallowed_role' }
  }

  if (
    isBusinessSignupAccountType(params.accountType, params.flowRole) &&
    !(params.businessName ?? '').trim()
  ) {
    return { valid: false, issue: 'business_name_required' }
  }

  return { valid: true, issue: null }
}

/**
 * Builds the `options.data` metadata object consumed by `handle_new_auth_user()` in PostgreSQL.
 */
export function buildSignupMetadata(params: {
  flowRole: UserRole
  accountType: unknown
  fullName: string
  businessName?: string
  language: LanguageCode
}): SignupMetadataPayload {
  const safeRole = resolveSafeSignupRole(params.accountType, params.flowRole)
  const metadata: SignupMetadataPayload = {
    full_name: params.fullName.trim(),
    role: safeRole,
    preferred_language: params.language,
  }

  if (safeRole === 'restaurant' || safeRole === 'retailer') {
    const trimmedBusiness = (params.businessName ?? '').trim()
    if (trimmedBusiness) {
      metadata.business_name = trimmedBusiness
    }
  }

  return metadata
}

export function normalizeAccountRole(value: unknown): AccountRole {
  if (
    value === 'customer' ||
    value === 'farmer' ||
    value === 'restaurant' ||
    value === 'retailer'
  ) {
    return value
  }
  return 'customer'
}

/**
 * Hydrates account role from `public.profiles.role`, falling back safely to allowed
 * client signup metadata (`customer`, `restaurant`, `retailer`) during initial session seed.
 * Never trusts `farmer` or `admin` from client-mutable `user_metadata`.
 */
export function resolveAccountRoleFromSessionAndProfile(
  userMetadata: Record<string, unknown> | null | undefined,
  profileRole?: unknown,
): AccountRole {
  if (profileRole !== undefined && profileRole !== null) {
    return normalizeAccountRole(profileRole)
  }

  const metaRole = userMetadata?.role
  if (metaRole === 'restaurant' || metaRole === 'retailer') {
    return metaRole
  }
  return 'customer'
}

export function normalizeSegmentForAccountRole(
  value: unknown,
  role: AccountRole,
  isBusinessVerified = false,
): BuyerSegment {
  if (!isBusinessVerified) {
    return 'household'
  }
  if (role === 'restaurant') {
    return value === 'household' ? 'household' : 'horeca'
  }
  if (role === 'retailer') {
    return value === 'household' ? 'household' : 'retailer'
  }
  return 'household'
}
