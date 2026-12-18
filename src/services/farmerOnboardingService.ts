import { supabase } from '../lib/supabase'
import type { FarmerProfile, FarmerVerificationStatus } from '../types/marketplace'

export interface SupabaseFarmerRow {
  id?: string
  user_id?: string
  farmer_name: string
  farm_name: string
  phone: string
  district: string
  state: string
  primary_crops: string | null
  fpo_member_id: string | null
  verification_status: string
  is_verified: boolean
}

export interface FarmerOnboardingResult {
  farmerProfileId?: string
  farmerProfile: FarmerProfile
  verificationStatus: FarmerVerificationStatus
  isVerified: boolean
}

export function combineVillageAndDistrict(
  village: string | undefined,
  district: string,
): string {
  const cleanVillage = (village ?? '').trim()
  const cleanDistrict = district.trim()
  if (!cleanVillage) return cleanDistrict
  if (!cleanDistrict) return cleanVillage
  if (cleanDistrict.toLowerCase().includes(cleanVillage.toLowerCase())) {
    return cleanDistrict
  }
  return `${cleanVillage}, ${cleanDistrict}`
}

export function splitVillageAndDistrict(rawDistrict?: string | null): {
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

export function normalizeVerificationStatus(value: unknown): FarmerVerificationStatus {
  if (value === 'approved' || value === 'rejected' || value === 'pending') {
    return value
  }
  return 'pending'
}

export function isValidPhoneNumber(phone: string): boolean {
  const digits = phone.replace(/\D/g, '')
  return digits.length >= 10 && digits.length <= 15
}

export function validateFarmerOnboardingForm(
  profile: FarmerProfile,
  requireAllOnboardingFields = true,
): 'required' | 'phone' | null {
  if (
    !profile.farmerName.trim() ||
    !profile.farmName.trim() ||
    !profile.phone.trim() ||
    !profile.district.trim() ||
    !profile.state.trim()
  ) {
    return 'required'
  }

  if (
    requireAllOnboardingFields &&
    (!(profile.village ?? '').trim() || !profile.primaryCrops.trim())
  ) {
    return 'required'
  }

  if (!isValidPhoneNumber(profile.phone)) {
    return 'phone'
  }

  return null
}

export function mapFarmerRowToState(row: SupabaseFarmerRow): FarmerOnboardingResult {
  const { village, district } = splitVillageAndDistrict(row.district)
  return {
    farmerProfileId: row.id,
    farmerProfile: {
      farmerName: row.farmer_name,
      farmName: row.farm_name,
      phone: row.phone,
      village,
      district,
      state: row.state,
      primaryCrops: row.primary_crops ?? '',
      fpoMemberId: row.fpo_member_id ?? '',
    },
    verificationStatus: normalizeVerificationStatus(row.verification_status),
    isVerified: Boolean(row.is_verified),
  }
}

/**
 * Registers an authenticated user as a pending farmer via the hardened
 * `register_as_farmer()` RPC or updates farm details via `update_farmer_profile()`.
 * Verification status remains controlled exclusively by backend admins.
 */
export async function submitFarmerOnboarding(
  mode: 'register' | 'update',
  profile: FarmerProfile,
): Promise<FarmerOnboardingResult> {
  const rpcName = mode === 'register' ? 'register_as_farmer' : 'update_farmer_profile'
  const payload = {
    p_farmer_name: profile.farmerName.trim(),
    p_farm_name: profile.farmName.trim(),
    p_phone: profile.phone.trim(),
    p_district: combineVillageAndDistrict(profile.village, profile.district),
    p_state: profile.state.trim(),
    p_primary_crops: profile.primaryCrops.trim() || null,
    p_fpo_member_id: profile.fpoMemberId.trim() || null,
  }

  const { data, error } = await supabase.rpc(rpcName, payload)
  if (error) {
    throw new Error(error.message)
  }

  const row = (Array.isArray(data) ? data[0] : data) as SupabaseFarmerRow | null
  if (!row) {
    throw new Error('Unexpected empty response from farmer onboarding RPC.')
  }

  return mapFarmerRowToState(row)
}
