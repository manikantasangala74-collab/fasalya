/**
 * Strongly typed domain and database models for FASALYA notifications,
 * aligned strictly with `public.notifications` across migrations `0002` and `0006`.
 */

export const NOTIFICATION_RECIPIENT_ROLES = [
  'customer',
  'farmer',
  'admin',
  'restaurant',
  'retailer',
] as const

export type NotificationRecipientRole =
  (typeof NOTIFICATION_RECIPIENT_ROLES)[number]

export const NOTIFICATION_EVENT_TYPES = [
  'order_confirmed',
  'order_status_updated',
  'order_item_status_updated',
  'order_cancelled',
  'farmer_new_order',
  'farmer_order_cancelled',
  'farmer_registered',
  'farmer_verification_updated',
  'business_registered',
  'business_verification_updated',
  'bulk_inquiry_submitted',
  'bulk_inquiry_status_updated',
  'contact_inquiry_submitted',
  'contact_inquiry_status_updated',
] as const

export type NotificationEventType =
  (typeof NOTIFICATION_EVENT_TYPES)[number]

export const NOTIFICATION_ENTITY_TYPES = [
  'order',
  'order_item',
  'farmer_profile',
  'profile',
  'bulk_inquiry',
  'contact_inquiry',
] as const

export type NotificationEntityType =
  (typeof NOTIFICATION_ENTITY_TYPES)[number]

export const NOTIFICATION_EMAIL_STATUSES = [
  'not_required',
  'pending',
  'sent',
  'failed',
] as const

export type NotificationEmailStatus =
  (typeof NOTIFICATION_EMAIL_STATUSES)[number]

export type NotificationMetadata = Record<string, unknown>

export interface SupabaseNotificationRow {
  id: string
  recipient_id: string
  recipient_role: NotificationRecipientRole | string
  event_type: NotificationEventType | string
  title: string
  body: string
  entity_type: NotificationEntityType | string | null
  entity_id: string | null
  metadata: NotificationMetadata | null
  dedupe_key: string | null
  is_read: boolean
  read_at: string | null
  email_status: NotificationEmailStatus | string
  created_at: string
}

export interface NotificationRecord {
  id: string
  recipientId: string
  recipientRole: NotificationRecipientRole
  eventType: NotificationEventType
  title: string
  body: string
  entityType: NotificationEntityType | null
  entityId: string | null
  metadata: NotificationMetadata
  dedupeKey: string | null
  isRead: boolean
  readAt: string | null
  emailStatus: NotificationEmailStatus
  createdAt: string
}

export interface NotificationPaginationOptions {
  page?: number
  pageSize?: number
}

export interface NotificationQueryOptions extends NotificationPaginationOptions {
  unreadOnly?: boolean
}

export interface NotificationPageResult {
  items: NotificationRecord[]
  page: number
  pageSize: number
  totalCount: number
  hasMore: boolean
}

export type NotificationServiceErrorCode =
  | 'UNAUTHENTICATED'
  | 'SESSION_EXPIRED'
  | 'INVALID_INPUT'
  | 'DATABASE_ERROR'
  | 'RPC_ERROR'

export type NotificationAsyncStatus =
  | 'idle'
  | 'loading'
  | 'success'
  | 'empty'
  | 'error'
