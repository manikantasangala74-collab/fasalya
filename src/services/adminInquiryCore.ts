import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  BulkInquiryRecord,
  BulkInquiryStatus,
  ContactInquiryRecord,
  ContactInquiryStatus,
} from '../types/marketplace.ts'
import {
  isValidBulkInquiryStatus,
  isValidContactInquiryStatus,
} from './adminInquiryUtils.ts'
import {
  type AdminSupabaseUserLike,
  isAuthorizedAdminUser,
} from './adminVerificationUtils.ts'
import {
  mapBulkInquiryRow,
  mapContactInquiryRow,
  type SupabaseBulkInquiryRow,
  type SupabaseContactInquiryRow,
} from './inquiryUtils.ts'

export const ADMIN_INQUIRIES_FUNCTION = 'admin-inquiries'

export interface AdminInquiriesListResult {
  bulkInquiries: BulkInquiryRecord[]
  contactInquiries: ContactInquiryRecord[]
}

interface AdminEdgeInquiriesListResponse {
  bulkInquiries?: SupabaseBulkInquiryRow[]
  contactInquiries?: SupabaseContactInquiryRow[]
  error?: string
}

interface AdminEdgeBulkStatusResponse {
  bulkInquiry?: SupabaseBulkInquiryRow
  error?: string
}

interface AdminEdgeContactStatusResponse {
  contactInquiry?: SupabaseContactInquiryRow
  error?: string
}

export function createAdminInquiryService(
  client: Pick<SupabaseClient, 'functions'>,
) {
  return {
    /**
     * Loads all customer bulk & contact inquiries through the server-authorized Edge Function.
     * Non-admin users are rejected both client-side and server-side (`app_metadata` check).
     */
    async listAllInquiries(
      currentUser: AdminSupabaseUserLike | null | undefined,
    ): Promise<AdminInquiriesListResult> {
      if (!isAuthorizedAdminUser(currentUser)) {
        throw new Error(
          'Unauthorized: administrator privileges are required to view customer inquiries.',
        )
      }

      const { data, error } =
        await client.functions.invoke<AdminEdgeInquiriesListResponse>(
          ADMIN_INQUIRIES_FUNCTION,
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

      return {
        bulkInquiries: (data?.bulkInquiries ?? []).map(mapBulkInquiryRow),
        contactInquiries: (data?.contactInquiries ?? []).map(mapContactInquiryRow),
      }
    },

    /**
     * Updates a bulk inquiry status via the server-authorized Edge Function.
     */
    async updateBulkInquiryStatus(
      currentUser: AdminSupabaseUserLike | null | undefined,
      params: {
        inquiryId: string
        status: BulkInquiryStatus
      },
    ): Promise<BulkInquiryRecord> {
      if (!isAuthorizedAdminUser(currentUser)) {
        throw new Error(
          'Unauthorized: only administrators can update bulk inquiry status.',
        )
      }

      const inquiryId = params.inquiryId.trim()
      if (!inquiryId) {
        throw new Error('Inquiry ID is required.')
      }

      if (!isValidBulkInquiryStatus(params.status)) {
        throw new Error(
          `Invalid bulk inquiry status "${String(params.status)}". Allowed values: new, contacted, quoted, active_supply, closed.`,
        )
      }

      const { data, error } =
        await client.functions.invoke<AdminEdgeBulkStatusResponse>(
          ADMIN_INQUIRIES_FUNCTION,
          {
            body: {
              action: 'update_bulk_status',
              inquiryId,
              status: params.status,
            },
          },
        )

      if (error) {
        throw new Error(error.message)
      }
      if (data?.error) {
        throw new Error(data.error)
      }
      if (!data?.bulkInquiry) {
        throw new Error('Empty response returned from admin inquiries endpoint.')
      }

      return mapBulkInquiryRow(data.bulkInquiry)
    },

    /**
     * Updates a contact inquiry status via the server-authorized Edge Function.
     */
    async updateContactInquiryStatus(
      currentUser: AdminSupabaseUserLike | null | undefined,
      params: {
        inquiryId: string
        status: ContactInquiryStatus
      },
    ): Promise<ContactInquiryRecord> {
      if (!isAuthorizedAdminUser(currentUser)) {
        throw new Error(
          'Unauthorized: only administrators can update contact inquiry status.',
        )
      }

      const inquiryId = params.inquiryId.trim()
      if (!inquiryId) {
        throw new Error('Inquiry ID is required.')
      }

      if (!isValidContactInquiryStatus(params.status)) {
        throw new Error(
          `Invalid contact inquiry status "${String(params.status)}". Allowed values: open, in_progress, resolved.`,
        )
      }

      const { data, error } =
        await client.functions.invoke<AdminEdgeContactStatusResponse>(
          ADMIN_INQUIRIES_FUNCTION,
          {
            body: {
              action: 'update_contact_status',
              inquiryId,
              status: params.status,
            },
          },
        )

      if (error) {
        throw new Error(error.message)
      }
      if (data?.error) {
        throw new Error(data.error)
      }
      if (!data?.contactInquiry) {
        throw new Error('Empty response returned from admin inquiries endpoint.')
      }

      return mapContactInquiryRow(data.contactInquiry)
    },
  }
}
