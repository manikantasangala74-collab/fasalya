import type {
  BulkInquiryRecord,
  BulkInquiryStatus,
  ContactInquiryRecord,
  ContactInquiryStatus,
} from '../types/marketplace.ts'

export const VALID_BULK_INQUIRY_STATUSES: readonly BulkInquiryStatus[] = [
  'new',
  'contacted',
  'quoted',
  'active_supply',
  'closed',
]

export const VALID_CONTACT_INQUIRY_STATUSES: readonly ContactInquiryStatus[] = [
  'open',
  'in_progress',
  'resolved',
]

export type AdminInquiryTypeFilter = 'all' | 'bulk' | 'contact'

export type AdminInquiryStatusFilter =
  | 'all'
  | BulkInquiryStatus
  | ContactInquiryStatus

export interface AdminInquiryStats {
  totalInquiries: number
  bulkCount: number
  contactCount: number
  openOrNewCount: number
}

export function isValidBulkInquiryStatus(
  value: unknown,
): value is BulkInquiryStatus {
  return (
    typeof value === 'string' &&
    (VALID_BULK_INQUIRY_STATUSES as readonly string[]).includes(value)
  )
}

export function isValidContactInquiryStatus(
  value: unknown,
): value is ContactInquiryStatus {
  return (
    typeof value === 'string' &&
    (VALID_CONTACT_INQUIRY_STATUSES as readonly string[]).includes(value)
  )
}

export function computeAdminInquiryStats(
  bulkInquiries: BulkInquiryRecord[],
  contactInquiries: ContactInquiryRecord[],
): AdminInquiryStats {
  const newBulk = bulkInquiries.filter((item) => item.status === 'new').length
  const openContact = contactInquiries.filter(
    (item) => item.status === 'open',
  ).length

  return {
    totalInquiries: bulkInquiries.length + contactInquiries.length,
    bulkCount: bulkInquiries.length,
    contactCount: contactInquiries.length,
    openOrNewCount: newBulk + openContact,
  }
}

export function filterAdminBulkInquiries(
  inquiries: BulkInquiryRecord[],
  searchQuery: string,
  statusFilter: AdminInquiryStatusFilter,
): BulkInquiryRecord[] {
  const query = searchQuery.trim().toLowerCase()

  return inquiries.filter((item) => {
    if (statusFilter !== 'all') {
      if (!isValidBulkInquiryStatus(statusFilter) || item.status !== statusFilter) {
        return false
      }
    }

    if (!query) return true

    const haystack = [
      item.id,
      item.businessName,
      item.contactName,
      item.contactPhone,
      item.city,
      item.buyerSegment,
      item.dailyVolume,
      item.preferredCategories.join(' '),
      item.notes,
      item.status,
    ]
      .join(' ')
      .toLowerCase()

    return haystack.includes(query)
  })
}

export function filterAdminContactInquiries(
  inquiries: ContactInquiryRecord[],
  searchQuery: string,
  statusFilter: AdminInquiryStatusFilter,
): ContactInquiryRecord[] {
  const query = searchQuery.trim().toLowerCase()

  return inquiries.filter((item) => {
    if (statusFilter !== 'all') {
      if (
        !isValidContactInquiryStatus(statusFilter) ||
        item.status !== statusFilter
      ) {
        return false
      }
    }

    if (!query) return true

    const haystack = [
      item.id,
      item.fullName,
      item.email,
      item.inquiryType,
      item.message,
      item.status,
    ]
      .join(' ')
      .toLowerCase()

    return haystack.includes(query)
  })
}
