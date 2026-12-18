import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  NotificationPageResult,
  NotificationPaginationOptions,
  NotificationQueryOptions,
  NotificationRecord,
  SupabaseNotificationRow,
} from '../types/notification.ts'
import {
  classifyAuthError,
  classifyPostgrestOrRpcError,
  emptyNotificationPage,
  isValidNotificationId,
  mapNotificationRow,
  NOTIFICATION_COLUMNS,
  normalizeNotificationPagination,
  NotificationServiceError,
} from './notificationUtils.ts'

export type NotificationSupabaseClient = Pick<SupabaseClient, 'from' | 'rpc'> & {
  auth: Pick<SupabaseClient['auth'], 'getUser'>
}

export function createNotificationService(client: NotificationSupabaseClient) {
  /**
   * Resolves the current Supabase Auth user strictly from the active session.
   * Never accepts or trusts a user ID supplied by UI callers.
   */
  async function resolveAuthenticatedUser(options: {
    requireAuth: true
  }): Promise<{ id: string }>
  async function resolveAuthenticatedUser(options: {
    requireAuth: false
  }): Promise<{ id: string } | null>
  async function resolveAuthenticatedUser(options: {
    requireAuth: boolean
  }): Promise<{ id: string } | null> {
    const { data, error } = await client.auth.getUser()

    if (error) {
      throw classifyAuthError(error)
    }

    const userId = data?.user?.id
    if (!userId) {
      if (options.requireAuth) {
        throw new NotificationServiceError(
          'UNAUTHENTICATED',
          'Authentication required to update notification read status.',
        )
      }
      return null
    }

    return { id: userId }
  }

  async function fetchNotificationPage(
    options?: NotificationQueryOptions,
  ): Promise<NotificationPageResult> {
    const { page, pageSize, from, to } = normalizeNotificationPagination(options)
    const user = await resolveAuthenticatedUser({ requireAuth: false })

    if (!user) {
      return emptyNotificationPage(page, pageSize)
    }

    let query = client
      .from('notifications')
      .select(NOTIFICATION_COLUMNS, { count: 'exact' })

    if (options?.unreadOnly) {
      query = query.eq('is_read', false)
    }

    const { data, error, count } = await query
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, to)

    if (error) {
      throw classifyPostgrestOrRpcError(error, 'database')
    }

    const items = ((data ?? []) as SupabaseNotificationRow[]).map(
      mapNotificationRow,
    )
    const totalCount =
      typeof count === 'number' && Number.isFinite(count)
        ? Math.max(0, count)
        : from + items.length
    const hasMore =
      typeof count === 'number' && Number.isFinite(count)
        ? from + items.length < totalCount
        : items.length === pageSize

    return {
      items,
      page,
      pageSize,
      totalCount,
      hasMore,
    }
  }

  return {
    /**
     * Fetches the signed-in user's notifications, newest first, with pagination.
     * Relies on the active Supabase session and `notifications_select_own` RLS.
     */
    async getNotifications(
      options?: NotificationQueryOptions,
    ): Promise<NotificationPageResult> {
      return fetchNotificationPage(options)
    },

    /**
     * Retrieves unread notifications for the signed-in user, newest first,
     * with pagination.
     */
    async getUnreadNotifications(
      options?: NotificationPaginationOptions,
    ): Promise<NotificationPageResult> {
      return fetchNotificationPage({
        ...options,
        unreadOnly: true,
      })
    },

    /**
     * Fetches the signed-in user's unread notification count using a zero-row
     * HEAD count query backed by `idx_notifications_recipient_unread`.
     */
    async getUnreadNotificationCount(): Promise<number> {
      const user = await resolveAuthenticatedUser({ requireAuth: false })
      if (!user) {
        return 0
      }

      const { count, error } = await client
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('is_read', false)

      if (error) {
        throw classifyPostgrestOrRpcError(error, 'database')
      }

      return typeof count === 'number' && Number.isFinite(count)
        ? Math.max(0, count)
        : 0
    },

    /**
     * Marks a single notification belonging to the signed-in user as read
     * through the `mark_notification_read(uuid)` SECURITY DEFINER RPC.
     */
    async markNotificationAsRead(
      notificationId: string,
    ): Promise<NotificationRecord> {
      const trimmedId =
        typeof notificationId === 'string' ? notificationId.trim() : ''
      if (!isValidNotificationId(trimmedId)) {
        throw new NotificationServiceError(
          'INVALID_INPUT',
          'A valid notification ID is required.',
        )
      }

      await resolveAuthenticatedUser({ requireAuth: true })

      const { data, error } = await client.rpc('mark_notification_read', {
        p_notification_id: trimmedId,
      })

      if (error) {
        throw classifyPostgrestOrRpcError(error, 'rpc')
      }

      const row = (Array.isArray(data) ? data[0] : data) as
        | SupabaseNotificationRow
        | null
        | undefined

      if (!row) {
        throw new NotificationServiceError(
          'RPC_ERROR',
          'Notification not found or unauthorized.',
        )
      }

      return mapNotificationRow(row)
    },

    /**
     * Marks all unread notifications belonging to the signed-in user as read
     * through the `mark_all_notifications_read()` SECURITY DEFINER RPC.
     */
    async markAllNotificationsAsRead(): Promise<number> {
      await resolveAuthenticatedUser({ requireAuth: true })

      const { data, error } = await client.rpc('mark_all_notifications_read')

      if (error) {
        throw classifyPostgrestOrRpcError(error, 'rpc')
      }

      const parsedCount =
        typeof data === 'number'
          ? data
          : typeof data === 'string' && data.trim() !== ''
            ? Number(data)
            : Number.NaN

      if (!Number.isFinite(parsedCount) || parsedCount < 0) {
        throw new NotificationServiceError(
          'RPC_ERROR',
          'Unexpected response returned from mark_all_notifications_read RPC.',
        )
      }

      return Math.floor(parsedCount)
    },
  }
}
