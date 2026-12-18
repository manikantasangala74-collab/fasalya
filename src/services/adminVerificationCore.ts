import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  AdminBusinessApplication,
  AdminFarmerApplication,
} from '../types/marketplace.ts'
import {
  type AdminSupabaseUserLike,
  isAuthorizedAdminUser,
  mapAdminBusinessRow,
  mapAdminFarmerRow,
  type SupabaseAdminBusinessRow,
  type SupabaseAdminFarmerRow,
  validateVerificationDecision,
  type VerificationDecision,
} from './adminVerificationUtils.ts'

export const ADMIN_VERIFICATION_FUNCTION = 'admin-farmer-verification'

interface AdminEdgeListResponse {
  applications?: SupabaseAdminFarmerRow[]
  error?: string
}

interface AdminEdgeDecisionResponse {
  application?: SupabaseAdminFarmerRow
  error?: string
}

interface AdminEdgeBusinessListResponse {
  businesses?: SupabaseAdminBusinessRow[]
  error?: string
}

interface AdminEdgeBusinessDecisionResponse {
  business?: SupabaseAdminBusinessRow
  error?: string
}

export function createAdminVerificationService(
  client: Pick<SupabaseClient, 'functions'>,
) {
  return {
    /**
     * Loads all farmer applications via the server-authorized Edge Function.
     * Non-admin accounts are rejected both client-side and server-side.
     */
    async listFarmerApplications(
      currentUser: AdminSupabaseUserLike | null | undefined,
    ): Promise<AdminFarmerApplication[]> {
      if (!isAuthorizedAdminUser(currentUser)) {
        throw new Error(
          'Unauthorized: administrator privileges are required to view farmer applications.',
        )
      }

      const { data, error } =
        await client.functions.invoke<AdminEdgeListResponse>(
          ADMIN_VERIFICATION_FUNCTION,
          {
            body: { action: 'list' },
          },
        )

      if (error) {
        throw new Error(error.message)
      }
      if (data?.error) {
        throw new Error(data.error)
      }

      const rows = data?.applications ?? []
      return rows.map(mapAdminFarmerRow)
    },

    /**
     * Submits a farmer approval or rejection via the server-authorized Edge Function,
     * which verifies admin identity and executes `public.approve_farmer_verification`.
     */
    async verifyFarmerApplication(
      currentUser: AdminSupabaseUserLike | null | undefined,
      params: {
        farmerProfileId: string
        decision: VerificationDecision
        rejectionReason?: string
      },
    ): Promise<AdminFarmerApplication> {
      if (!isAuthorizedAdminUser(currentUser)) {
        throw new Error(
          'Unauthorized: only administrators can approve or reject farmer registrations.',
        )
      }

      if (!params.farmerProfileId.trim()) {
        throw new Error('Farmer profile ID is required.')
      }

      const validationIssue = validateVerificationDecision(
        params.decision,
        params.rejectionReason,
      )
      if (validationIssue === 'missing-reason') {
        throw new Error('A rejection reason is required when rejecting a farmer.')
      }

      const { data, error } =
        await client.functions.invoke<AdminEdgeDecisionResponse>(
          ADMIN_VERIFICATION_FUNCTION,
          {
            body: {
              action: 'verify',
              farmerProfileId: params.farmerProfileId,
              decision: params.decision,
              rejectionReason:
                params.decision === 'rejected'
                  ? params.rejectionReason?.trim()
                  : undefined,
            },
          },
        )

      if (error) {
        throw new Error(error.message)
      }
      if (data?.error) {
        throw new Error(data.error)
      }
      if (!data?.application) {
        throw new Error('Empty response returned from admin verification endpoint.')
      }

      return mapAdminFarmerRow(data.application)
    },

    /**
     * Loads restaurant & retailer accounts awaiting or having business verification.
     */
    async listBusinessApplications(
      currentUser: AdminSupabaseUserLike | null | undefined,
    ): Promise<AdminBusinessApplication[]> {
      if (!isAuthorizedAdminUser(currentUser)) {
        throw new Error(
          'Unauthorized: administrator privileges are required to view business applications.',
        )
      }

      const { data, error } =
        await client.functions.invoke<AdminEdgeBusinessListResponse>(
          ADMIN_VERIFICATION_FUNCTION,
          {
            body: { action: 'list_businesses' },
          },
        )

      if (error) {
        throw new Error(error.message)
      }
      if (data?.error) {
        throw new Error(data.error)
      }

      const rows = data?.businesses ?? []
      return rows.map(mapAdminBusinessRow)
    },

    /**
     * Approves or rejects a restaurant/retailer account for wholesale bulk pricing.
     */
    async verifyBusinessApplication(
      currentUser: AdminSupabaseUserLike | null | undefined,
      params: {
        profileId: string
        decision: VerificationDecision
        rejectionReason?: string
      },
    ): Promise<AdminBusinessApplication> {
      if (!isAuthorizedAdminUser(currentUser)) {
        throw new Error(
          'Unauthorized: only administrators can approve or reject business accounts.',
        )
      }

      if (!params.profileId.trim()) {
        throw new Error('Business profile ID is required.')
      }

      const validationIssue = validateVerificationDecision(
        params.decision,
        params.rejectionReason,
      )
      if (validationIssue === 'missing-reason') {
        throw new Error('A rejection reason is required when rejecting a business account.')
      }

      const { data, error } =
        await client.functions.invoke<AdminEdgeBusinessDecisionResponse>(
          ADMIN_VERIFICATION_FUNCTION,
          {
            body: {
              action: 'verify_business',
              profileId: params.profileId,
              decision: params.decision,
              rejectionReason:
                params.decision === 'rejected'
                  ? params.rejectionReason?.trim()
                  : undefined,
            },
          },
        )

      if (error) {
        throw new Error(error.message)
      }
      if (data?.error) {
        throw new Error(data.error)
      }
      if (!data?.business) {
        throw new Error('Empty response returned from business verification endpoint.')
      }

      return mapAdminBusinessRow(data.business)
    },
  }
}
