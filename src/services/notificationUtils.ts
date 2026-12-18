import type { TranslationDictionary } from '../i18n/types.ts'
import type { LanguageCode } from '../types/marketplace.ts'
import {
  NOTIFICATION_EMAIL_STATUSES,
  NOTIFICATION_ENTITY_TYPES,
  NOTIFICATION_EVENT_TYPES,
  NOTIFICATION_RECIPIENT_ROLES,
  type NotificationEmailStatus,
  type NotificationEntityType,
  type NotificationEventType,
  type NotificationMetadata,
  type NotificationPageResult,
  type NotificationPaginationOptions,
  type NotificationRecipientRole,
  type NotificationRecord,
  type NotificationServiceErrorCode,
  type SupabaseNotificationRow,
} from '../types/notification.ts'
import { isValidUuid } from './orderUtils.ts'

export const DEFAULT_NOTIFICATION_PAGE_SIZE = 20
export const MAX_NOTIFICATION_PAGE_SIZE = 100

export const NOTIFICATION_COLUMNS =
  'id, recipient_id, recipient_role, event_type, title, body, entity_type, entity_id, metadata, dedupe_key, is_read, read_at, email_status, created_at'

export class NotificationServiceError extends Error {
  readonly code: NotificationServiceErrorCode
  readonly status?: number

  constructor(
    code: NotificationServiceErrorCode,
    message: string,
    status?: number,
  ) {
    super(message)
    this.name = 'NotificationServiceError'
    this.code = code
    this.status = status
  }
}

export function isNotificationServiceError(
  error: unknown,
): error is NotificationServiceError {
  return error instanceof NotificationServiceError
}

export function isNotificationRecipientRole(
  value: unknown,
): value is NotificationRecipientRole {
  return (
    typeof value === 'string' &&
    (NOTIFICATION_RECIPIENT_ROLES as readonly string[]).includes(value)
  )
}

export function isNotificationEventType(
  value: unknown,
): value is NotificationEventType {
  return (
    typeof value === 'string' &&
    (NOTIFICATION_EVENT_TYPES as readonly string[]).includes(value)
  )
}

export function isNotificationEntityType(
  value: unknown,
): value is NotificationEntityType {
  return (
    typeof value === 'string' &&
    (NOTIFICATION_ENTITY_TYPES as readonly string[]).includes(value)
  )
}

export function isNotificationEmailStatus(
  value: unknown,
): value is NotificationEmailStatus {
  return (
    typeof value === 'string' &&
    (NOTIFICATION_EMAIL_STATUSES as readonly string[]).includes(value)
  )
}

export function isValidNotificationId(id: string): boolean {
  return typeof id === 'string' && isValidUuid(id.trim())
}

export function normalizeNotificationMetadata(
  raw: unknown,
): NotificationMetadata {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return { ...(raw as NotificationMetadata) }
  }
  return {}
}

export function normalizeNotificationPagination(
  options?: NotificationPaginationOptions,
): {
  page: number
  pageSize: number
  from: number
  to: number
} {
  if (options?.page !== undefined) {
    if (!Number.isFinite(options.page) || options.page < 1) {
      throw new NotificationServiceError(
        'INVALID_INPUT',
        'Notification page number must be 1 or greater.',
      )
    }
  }

  if (options?.pageSize !== undefined) {
    if (!Number.isFinite(options.pageSize) || options.pageSize < 1) {
      throw new NotificationServiceError(
        'INVALID_INPUT',
        'Notification page size must be at least 1.',
      )
    }
  }

  const page = Math.floor(options?.page ?? 1)
  const pageSize = Math.min(
    MAX_NOTIFICATION_PAGE_SIZE,
    Math.floor(options?.pageSize ?? DEFAULT_NOTIFICATION_PAGE_SIZE),
  )
  const from = (page - 1) * pageSize
  const to = from + pageSize - 1

  return { page, pageSize, from, to }
}

export function emptyNotificationPage(
  page = 1,
  pageSize = DEFAULT_NOTIFICATION_PAGE_SIZE,
): NotificationPageResult {
  return {
    items: [],
    page,
    pageSize,
    totalCount: 0,
    hasMore: false,
  }
}

export function mapNotificationRow(
  row: SupabaseNotificationRow,
): NotificationRecord {
  if (!row || typeof row !== 'object' || !row.id || !row.recipient_id) {
    throw new NotificationServiceError(
      'DATABASE_ERROR',
      'Received malformed notification record from Supabase.',
    )
  }

  if (!isNotificationRecipientRole(row.recipient_role)) {
    throw new NotificationServiceError(
      'DATABASE_ERROR',
      `Unexpected notification recipient_role "${String(row.recipient_role)}".`,
    )
  }

  if (!isNotificationEventType(row.event_type)) {
    throw new NotificationServiceError(
      'DATABASE_ERROR',
      `Unexpected notification event_type "${String(row.event_type)}".`,
    )
  }

  if (row.entity_type !== null && !isNotificationEntityType(row.entity_type)) {
    throw new NotificationServiceError(
      'DATABASE_ERROR',
      `Unexpected notification entity_type "${String(row.entity_type)}".`,
    )
  }

  if (!isNotificationEmailStatus(row.email_status)) {
    throw new NotificationServiceError(
      'DATABASE_ERROR',
      `Unexpected notification email_status "${String(row.email_status)}".`,
    )
  }

  return {
    id: row.id,
    recipientId: row.recipient_id,
    recipientRole: row.recipient_role,
    eventType: row.event_type,
    title: row.title,
    body: row.body,
    entityType: row.entity_type,
    entityId: row.entity_id ?? null,
    metadata: normalizeNotificationMetadata(row.metadata),
    dedupeKey: row.dedupe_key ?? null,
    isRead: Boolean(row.is_read),
    readAt: row.read_at ?? null,
    emailStatus: row.email_status,
    createdAt: row.created_at,
  }
}

function isExpiredSessionSignal(
  message: string,
  code?: string,
): boolean {
  const normalized = `${code ?? ''} ${message}`.toLowerCase()
  return (
    normalized.includes('jwt expired') ||
    normalized.includes('token is expired') ||
    normalized.includes('token has expired') ||
    normalized.includes('session_not_found') ||
    normalized.includes('session expired') ||
    normalized.includes('session from session_id claim') ||
    normalized.includes('refresh_token_not_found') ||
    normalized.includes('pgrst301')
  )
}

function isUnauthenticatedSignal(
  message: string,
  code?: string,
  status?: number,
): boolean {
  const normalized = `${code ?? ''} ${message}`.toLowerCase()
  return (
    status === 401 ||
    normalized.includes('auth session missing') ||
    normalized.includes('authentication required') ||
    normalized.includes('invalid jwt') ||
    normalized.includes('not authenticated')
  )
}

export function classifyAuthError(error: {
  message?: string
  status?: number
  name?: string
}): NotificationServiceError {
  const message = error.message?.trim() || 'Authentication error.'
  if (isExpiredSessionSignal(message, error.name)) {
    return new NotificationServiceError(
      'SESSION_EXPIRED',
      'Your session has expired. Please sign in again.',
      error.status,
    )
  }

  return new NotificationServiceError(
    'UNAUTHENTICATED',
    message,
    error.status,
  )
}

export function classifyPostgrestOrRpcError(
  error: { message?: string; code?: string; status?: number },
  kind: 'database' | 'rpc',
): NotificationServiceError {
  const message =
    error.message?.trim() ||
    (kind === 'rpc'
      ? 'Notification action failed.'
      : 'Failed to load notifications.')

  if (isExpiredSessionSignal(message, error.code)) {
    return new NotificationServiceError(
      'SESSION_EXPIRED',
      'Your session has expired. Please sign in again.',
      error.status,
    )
  }

  if (isUnauthenticatedSignal(message, error.code, error.status)) {
    return new NotificationServiceError(
      'UNAUTHENTICATED',
      'Please sign in to access notifications.',
      error.status,
    )
  }

  return new NotificationServiceError(
    kind === 'rpc' ? 'RPC_ERROR' : 'DATABASE_ERROR',
    message,
    error.status,
  )
}

const NOTIFICATION_LOCALE_MAP: Record<LanguageCode, string> = {
  en: 'en-IN',
  kn: 'kn-IN',
  te: 'te-IN',
  hi: 'hi-IN',
}

/**
 * Formats unread notification counts for the header badge, capping above 99 as `99+`.
 */
export function formatUnreadBadgeCount(unreadCount: number): string {
  if (!Number.isFinite(unreadCount) || unreadCount <= 0) {
    return '0'
  }
  const normalized = Math.floor(unreadCount)
  return normalized > 99 ? '99+' : String(normalized)
}

/**
 * Formats notification timestamps consistently in the user's selected language.
 */
export function formatNotificationTimestamp(
  isoDate: string,
  language: LanguageCode,
): string {
  const parsed = new Date(isoDate)
  if (Number.isNaN(parsed.getTime())) {
    return isoDate
  }
  return parsed.toLocaleString(NOTIFICATION_LOCALE_MAP[language], {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export function sortNotificationsNewestFirst(
  items: readonly NotificationRecord[],
): NotificationRecord[] {
  return [...items].sort((a, b) => {
    const timeDiff = Date.parse(b.createdAt) - Date.parse(a.createdAt)
    if (!Number.isNaN(timeDiff) && timeDiff !== 0) {
      return timeDiff
    }
    const createdCompare = b.createdAt.localeCompare(a.createdAt)
    if (createdCompare !== 0) {
      return createdCompare
    }
    return b.id.localeCompare(a.id)
  })
}

export function mergeNotificationRecord(
  items: readonly NotificationRecord[],
  updated: NotificationRecord,
): NotificationRecord[] {
  const exists = items.some((item) => item.id === updated.id)
  if (!exists) {
    return sortNotificationsNewestFirst([updated, ...items])
  }
  return sortNotificationsNewestFirst(
    items.map((item) => (item.id === updated.id ? updated : item)),
  )
}

export function appendNotificationPageItems(
  existing: readonly NotificationRecord[],
  incoming: readonly NotificationRecord[],
): NotificationRecord[] {
  const byId = new Map<string, NotificationRecord>()
  for (const item of existing) {
    byId.set(item.id, item)
  }
  for (const item of incoming) {
    byId.set(item.id, item)
  }
  return sortNotificationsNewestFirst(Array.from(byId.values()))
}

export function markAllLocalNotificationsRead(
  items: readonly NotificationRecord[],
  readAtIso = new Date().toISOString(),
): NotificationRecord[] {
  return items.map((item) =>
    item.isRead
      ? item
      : {
          ...item,
          isRead: true,
          readAt: item.readAt ?? readAtIso,
        },
  )
}

function asNonEmptyString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * Formats localized notification titles & bodies for supported client-translated
 * events (such as business verification alerts) while falling back safely to DB copy.
 */
export function formatNotificationDisplayContent(
  item: Pick<NotificationRecord, 'eventType' | 'title' | 'body' | 'metadata'>,
  notificationsT: TranslationDictionary['notifications'],
): { title: string; body: string } {
  const bn = notificationsT.businessNotifications
  const meta = item.metadata ?? {}

  if (item.eventType === 'business_registered') {
    const businessName =
      asNonEmptyString(meta.business_name) ||
      asNonEmptyString(meta.full_name) ||
      'Business Account'
    const ownerName = asNonEmptyString(meta.full_name) || businessName
    const roleLabel =
      meta.role === 'retailer' ? bn.roleRetailer : bn.roleRestaurant

    return {
      title: bn.adminRequestTitle(businessName),
      body: bn.adminRequestBody(businessName, ownerName, roleLabel),
    }
  }

  if (item.eventType === 'business_verification_updated') {
    const businessName =
      asNonEmptyString(meta.business_name) ||
      asNonEmptyString(meta.full_name) ||
      'Business Account'
    const status = asNonEmptyString(meta.business_verification_status)
    const reason = asNonEmptyString(meta.rejection_reason)

    if (status === 'approved') {
      return {
        title: bn.approvedTitle(businessName),
        body: bn.approvedBody(businessName),
      }
    }

    if (status === 'rejected') {
      return {
        title: bn.rejectedTitle(businessName),
        body: reason
          ? bn.rejectedBodyWithReason(businessName, reason)
          : bn.rejectedBodyNoReason(businessName),
      }
    }
  }

  return {
    title: item.title,
    body: item.body,
  }
}
