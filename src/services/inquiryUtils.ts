import type { CategoryId } from '../types/marketplace.ts'

export type BulkInquirySegment = 'horeca' | 'retailer'
export type BulkInquiryStatus =
  | 'new'
  | 'contacted'
  | 'quoted'
  | 'active_supply'
  | 'closed'
export type ContactInquiryStatus = 'open' | 'in_progress' | 'resolved'

export interface SupabaseBulkInquiryRow {
  id: string
  user_id: string | null
  buyer_segment: string
  business_name: string
  contact_name: string | null
  contact_phone: string
  city: string | null
  daily_volume: string
  preferred_categories: string[] | null
  notes: string | null
  status: string
  created_at: string
  updated_at: string
}

export interface BulkInquiryRecord {
  id: string
  userId: string | null
  buyerSegment: BulkInquirySegment
  businessName: string
  contactName: string
  contactPhone: string
  city: string
  dailyVolume: string
  preferredCategories: CategoryId[]
  notes: string
  status: BulkInquiryStatus
  createdAt: string
  updatedAt: string
}

export interface BulkInquiryInput {
  buyerSegment: BulkInquirySegment
  businessName: string
  contactName?: string
  contactPhone: string
  city?: string
  dailyVolume: string
  preferredCategories?: string[]
  notes?: string
}

export type BulkInquiryValidationIssue =
  | 'segment'
  | 'business_name'
  | 'contact_phone'
  | 'daily_volume'
  | 'preferred_categories'
  | null

export interface SupabaseContactInquiryRow {
  id: string
  user_id: string | null
  full_name: string
  email: string
  inquiry_type: string
  message: string
  status: string
  created_at: string
  updated_at: string
}

export interface ContactInquiryRecord {
  id: string
  userId: string | null
  fullName: string
  email: string
  inquiryType: string
  message: string
  status: ContactInquiryStatus
  createdAt: string
  updatedAt: string
}

export interface ContactInquiryInput {
  fullName: string
  email: string
  inquiryType: string
  message: string
}

export type ContactInquiryValidationIssue =
  | 'full_name'
  | 'email'
  | 'inquiry_type'
  | 'message'
  | null

const VALID_CATEGORIES: readonly CategoryId[] = ['vegetables', 'fruits', 'grains']
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const DEFAULT_BULK_STATUS_LABELS: Record<BulkInquiryStatus, string> = {
  new: 'New Request',
  contacted: 'Team Contacted',
  quoted: 'Quote Shared',
  active_supply: 'Active Supply',
  closed: 'Closed',
}

const DEFAULT_CONTACT_STATUS_LABELS: Record<ContactInquiryStatus, string> = {
  open: 'Open',
  in_progress: 'In Progress',
  resolved: 'Resolved',
}

export function isValidInquiryPhone(phone: string): boolean {
  const digits = phone.replace(/\D/g, '')
  return digits.length >= 10 && digits.length <= 15
}

export function isValidInquiryEmail(email: string): boolean {
  return EMAIL_REGEX.test(email.trim())
}

export function normalizePreferredCategories(categories: unknown): CategoryId[] {
  if (!Array.isArray(categories)) return []
  const unique: CategoryId[] = []
  for (const item of categories) {
    if (
      typeof item === 'string' &&
      (VALID_CATEGORIES as readonly string[]).includes(item) &&
      !unique.includes(item as CategoryId)
    ) {
      unique.push(item as CategoryId)
    }
  }
  return unique
}

export function validatePreferredCategories(
  categories: unknown,
  requireAtLeastOne = true,
): boolean {
  if (!Array.isArray(categories)) {
    return !requireAtLeastOne
  }
  for (const item of categories) {
    if (
      typeof item !== 'string' ||
      !(VALID_CATEGORIES as readonly string[]).includes(item)
    ) {
      return false
    }
  }
  const normalized = normalizePreferredCategories(categories)
  if (requireAtLeastOne && normalized.length === 0) {
    return false
  }
  return true
}

export function validateBulkInquiryFields(
  input: Partial<BulkInquiryInput>,
): BulkInquiryValidationIssue {
  if (input.buyerSegment !== 'horeca' && input.buyerSegment !== 'retailer') {
    return 'segment'
  }
  if (!(input.businessName ?? '').trim()) {
    return 'business_name'
  }
  if (!isValidInquiryPhone(input.contactPhone ?? '')) {
    return 'contact_phone'
  }
  if (!(input.dailyVolume ?? '').trim()) {
    return 'daily_volume'
  }
  if (
    input.preferredCategories !== undefined &&
    !validatePreferredCategories(input.preferredCategories, true)
  ) {
    return 'preferred_categories'
  }
  return null
}

export function validateContactInquiryFields(
  input: Partial<ContactInquiryInput>,
): ContactInquiryValidationIssue {
  if (!(input.fullName ?? '').trim()) {
    return 'full_name'
  }
  if (!isValidInquiryEmail(input.email ?? '')) {
    return 'email'
  }
  if (!(input.inquiryType ?? '').trim()) {
    return 'inquiry_type'
  }
  if (!(input.message ?? '').trim()) {
    return 'message'
  }
  return null
}

export function normalizeBulkInquiryStatus(value: unknown): BulkInquiryStatus {
  if (
    value === 'new' ||
    value === 'contacted' ||
    value === 'quoted' ||
    value === 'active_supply' ||
    value === 'closed'
  ) {
    return value
  }
  return 'new'
}

export function normalizeContactInquiryStatus(
  value: unknown,
): ContactInquiryStatus {
  if (value === 'open' || value === 'in_progress' || value === 'resolved') {
    return value
  }
  return 'open'
}

export function getBulkInquiryStatusLabel(
  status: BulkInquiryStatus,
  overrides?: Partial<Record<BulkInquiryStatus, string>>,
): string {
  return overrides?.[status] ?? DEFAULT_BULK_STATUS_LABELS[status]
}

export function getContactInquiryStatusLabel(
  status: ContactInquiryStatus,
  overrides?: Partial<Record<ContactInquiryStatus, string>>,
): string {
  return overrides?.[status] ?? DEFAULT_CONTACT_STATUS_LABELS[status]
}

export function mapBulkInquiryRow(
  row: SupabaseBulkInquiryRow,
): BulkInquiryRecord {
  return {
    id: row.id,
    userId: row.user_id,
    buyerSegment: row.buyer_segment === 'retailer' ? 'retailer' : 'horeca',
    businessName: row.business_name,
    contactName: row.contact_name ?? '',
    contactPhone: row.contact_phone,
    city: row.city ?? '',
    dailyVolume: row.daily_volume,
    preferredCategories: normalizePreferredCategories(row.preferred_categories),
    notes: row.notes ?? '',
    status: normalizeBulkInquiryStatus(row.status),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function mapContactInquiryRow(
  row: SupabaseContactInquiryRow,
): ContactInquiryRecord {
  return {
    id: row.id,
    userId: row.user_id,
    fullName: row.full_name,
    email: row.email,
    inquiryType: row.inquiry_type,
    message: row.message,
    status: normalizeContactInquiryStatus(row.status),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function buildBulkInquiryPayload(
  input: BulkInquiryInput,
  authenticatedUserId: string | null,
) {
  return {
    user_id: authenticatedUserId ?? null,
    buyer_segment: input.buyerSegment,
    business_name: input.businessName.trim(),
    contact_name: (input.contactName ?? '').trim() || null,
    contact_phone: input.contactPhone.trim(),
    city: (input.city ?? '').trim() || null,
    daily_volume: input.dailyVolume.trim(),
    preferred_categories: normalizePreferredCategories(
      input.preferredCategories ?? [],
    ),
    notes: (input.notes ?? '').trim() || null,
  }
}

export function buildContactInquiryPayload(
  input: ContactInquiryInput,
  authenticatedUserId: string | null,
) {
  return {
    user_id: authenticatedUserId ?? null,
    full_name: input.fullName.trim(),
    email: input.email.trim().toLowerCase(),
    inquiry_type: input.inquiryType.trim(),
    message: input.message.trim(),
  }
}
