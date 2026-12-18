import type {
  AdminBusinessApplication,
  AdminFarmerApplication,
  AdminVerificationStats,
  BusinessAccountRole,
  FarmerVerificationStatus,
} from '../types/marketplace.ts'

export type AdminStatusFilter = 'all' | FarmerVerificationStatus
export type VerificationDecision = 'approved' | 'rejected'

export interface AdminSupabaseUserLike {
  id: string
  app_metadata?: Record<string, unknown> | null
  user_metadata?: Record<string, unknown> | null
}

export interface SupabaseAdminFarmerRow {
  id: string
  user_id: string
  farmer_name: string
  farm_name: string
  phone: string
  district: string
  state: string
  primary_crops: string | null
  fpo_member_id: string | null
  verification_status: string
  is_verified: boolean
  verified_at: string | null
  rejection_reason?: string | null
  created_at: string
}

export interface SupabaseAdminBusinessRow {
  id: string
  role: string
  full_name: string
  email: string | null
  phone: string | null
  business_name: string | null
  city: string | null
  business_verification_status: string
  is_business_verified: boolean
  business_verified_at: string | null
  business_rejection_reason: string | null
  created_at: string
}

/**
 * Checks admin authorization exclusively from server-managed Supabase `app_metadata`.
 * Client-editable `user_metadata` is deliberately ignored so users can never self-assign admin.
 */
export function isAuthorizedAdminUser(
  user: AdminSupabaseUserLike | null | undefined,
): boolean {
  if (!user || !user.app_metadata || typeof user.app_metadata !== 'object') {
    return false
  }
  return (
    user.app_metadata.role === 'admin' || user.app_metadata.is_admin === true
  )
}

export function splitDistrictAndVillage(rawDistrict?: string | null): {
  village: string
  district: string
} {
  const clean = (rawDistrict ?? '').trim()
  if (!clean) return { village: '', district: '' }
  const lastComma = clean.lastIndexOf(',')
  if (lastComma <= 0 || lastComma === clean.length - 1) {
    return { village: '', district: clean }
  }
  return {
    village: clean.slice(0, lastComma).trim(),
    district: clean.slice(lastComma + 1).trim(),
  }
}

export function normalizeAdminStatus(value: unknown): FarmerVerificationStatus {
  if (value === 'approved' || value === 'rejected' || value === 'pending') {
    return value
  }
  return 'pending'
}

export function mapAdminFarmerRow(
  row: SupabaseAdminFarmerRow,
): AdminFarmerApplication {
  const { village, district } = splitDistrictAndVillage(row.district)
  return {
    id: row.id,
    userId: row.user_id,
    farmerName: row.farmer_name,
    farmName: row.farm_name,
    phone: row.phone,
    village,
    district,
    state: row.state,
    primaryCrops: row.primary_crops ?? '',
    fpoMemberId: row.fpo_member_id ?? '',
    verificationStatus: normalizeAdminStatus(row.verification_status),
    isVerified: Boolean(row.is_verified),
    verifiedAt: row.verified_at ?? null,
    rejectionReason:
      typeof row.rejection_reason === 'string' && row.rejection_reason.trim()
        ? row.rejection_reason.trim()
        : null,
    createdAt: row.created_at,
  }
}

export function normalizeBusinessRole(value: unknown): BusinessAccountRole {
  return value === 'retailer' ? 'retailer' : 'restaurant'
}

export function mapAdminBusinessRow(
  row: SupabaseAdminBusinessRow,
): AdminBusinessApplication {
  const status = normalizeAdminStatus(row.business_verification_status)
  return {
    id: row.id,
    role: normalizeBusinessRole(row.role),
    fullName: row.full_name,
    email: row.email ?? '',
    phone: row.phone ?? '',
    businessName: row.business_name?.trim() || row.full_name,
    city: row.city ?? '',
    businessVerificationStatus: status,
    isBusinessVerified: Boolean(row.is_business_verified),
    verifiedAt: row.business_verified_at ?? null,
    rejectionReason:
      typeof row.business_rejection_reason === 'string' &&
      row.business_rejection_reason.trim()
        ? row.business_rejection_reason.trim()
        : null,
    createdAt: row.created_at,
  }
}

export function filterAdminBusinessApplications(
  businesses: AdminBusinessApplication[],
  searchQuery: string,
  statusFilter: AdminStatusFilter,
): AdminBusinessApplication[] {
  const query = searchQuery.trim().toLowerCase()

  return businesses.filter((app) => {
    if (statusFilter !== 'all' && app.businessVerificationStatus !== statusFilter) {
      return false
    }
    if (!query) return true

    const haystack = [
      app.businessName,
      app.fullName,
      app.email,
      app.phone,
      app.city,
      app.role,
    ]
      .join(' ')
      .toLowerCase()

    return haystack.includes(query)
  })
}

export function computeAdminVerificationStats(
  applications: AdminFarmerApplication[],
): AdminVerificationStats {
  let pendingFarmers = 0
  let approvedFarmers = 0
  let rejectedFarmers = 0

  for (const app of applications) {
    if (app.verificationStatus === 'approved') {
      approvedFarmers += 1
    } else if (app.verificationStatus === 'rejected') {
      rejectedFarmers += 1
    } else {
      pendingFarmers += 1
    }
  }

  return {
    totalFarmers: applications.length,
    pendingFarmers,
    approvedFarmers,
    rejectedFarmers,
  }
}

export function filterAdminFarmerApplications(
  applications: AdminFarmerApplication[],
  searchQuery: string,
  statusFilter: AdminStatusFilter,
): AdminFarmerApplication[] {
  const query = searchQuery.trim().toLowerCase()

  return applications.filter((app) => {
    if (statusFilter !== 'all' && app.verificationStatus !== statusFilter) {
      return false
    }
    if (!query) return true

    const haystack = [
      app.farmerName,
      app.farmName,
      app.phone,
      app.village,
      app.district,
      app.state,
      app.primaryCrops,
      app.fpoMemberId,
    ]
      .join(' ')
      .toLowerCase()

    return haystack.includes(query)
  })
}

export function validateVerificationDecision(
  decision: VerificationDecision,
  rejectionReason?: string,
): 'missing-reason' | null {
  if (decision === 'rejected' && !(rejectionReason ?? '').trim()) {
    return 'missing-reason'
  }
  return null
}
