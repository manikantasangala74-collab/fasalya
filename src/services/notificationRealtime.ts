import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js'
import { isValidUuid } from './orderUtils.ts'

export type NotificationRealtimeEventType = 'INSERT' | 'UPDATE'

export interface NotificationRealtimePayload {
  eventType?: string
  new?: Record<string, unknown> | null
  old?: Record<string, unknown> | null
}

export interface NotificationRealtimeChannelLike {
  on: (
    type: 'postgres_changes',
    filter: {
      event: NotificationRealtimeEventType
      schema: 'public'
      table: 'notifications'
      filter: string
    },
    callback: (payload: NotificationRealtimePayload) => void,
  ) => NotificationRealtimeChannelLike
  subscribe: (
    callback?: (status: string, err?: Error) => void,
  ) => NotificationRealtimeChannelLike
  unsubscribe?: () => Promise<unknown> | unknown
}

export interface NotificationRealtimeClientLike {
  channel: (name: string) => NotificationRealtimeChannelLike
  removeChannel?: (channel: RealtimeChannel) => Promise<unknown> | unknown
}

export interface SubscribeToUserNotificationsParams {
  client: NotificationRealtimeClientLike | Pick<SupabaseClient, 'channel' | 'removeChannel'>
  userId: string | null | undefined
  onNotificationChange: (eventType: NotificationRealtimeEventType) => void
  onSubscriptionError?: (status: string, err?: Error) => void
}

export interface NotificationRealtimeSubscriptionHandle {
  channelName: string | null
  recipientFilter: string | null
  unsubscribe: () => void
}

/**
 * Builds the exact PostgREST/Realtime row filter scoping notification events to `userId`.
 */
export function buildUserNotificationsRealtimeFilter(userId: string): string {
  return `recipient_id=eq.${userId}`
}

/**
 * Subscribes to Supabase Realtime `postgres_changes` (`INSERT` and `UPDATE`) strictly
 * for the signed-in user's own notifications (`recipient_id=eq.<userId>`).
 * Returns an idempotent `unsubscribe()` handle that removes the channel on logout/unmount.
 */
export function subscribeToUserNotifications({
  client,
  userId,
  onNotificationChange,
  onSubscriptionError,
}: SubscribeToUserNotificationsParams): NotificationRealtimeSubscriptionHandle {
  const trimmedUserId = typeof userId === 'string' ? userId.trim() : ''
  if (!isValidUuid(trimmedUserId)) {
    return {
      channelName: null,
      recipientFilter: null,
      unsubscribe: () => {},
    }
  }

  let disposed = false
  const channelName = `notifications:user:${trimmedUserId}`
  const recipientFilter = buildUserNotificationsRealtimeFilter(trimmedUserId)

  const handlePayload = (
    eventType: NotificationRealtimeEventType,
    payload: NotificationRealtimePayload,
  ) => {
    if (disposed) return

    const rowRecipient =
      payload?.new && typeof payload.new.recipient_id === 'string'
        ? payload.new.recipient_id
        : payload?.old && typeof payload.old.recipient_id === 'string'
          ? payload.old.recipient_id
          : null

    // Defense-in-depth: never process a payload addressed to another user
    if (rowRecipient !== null && rowRecipient !== trimmedUserId) {
      return
    }

    onNotificationChange(eventType)
  }

  const channel = (client as NotificationRealtimeClientLike)
    .channel(channelName)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'notifications',
        filter: recipientFilter,
      },
      (payload) => handlePayload('INSERT', payload),
    )
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'notifications',
        filter: recipientFilter,
      },
      (payload) => handlePayload('UPDATE', payload),
    )
    .subscribe((status, err) => {
      if (disposed) return
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        onSubscriptionError?.(status, err)
      }
    })

  return {
    channelName,
    recipientFilter,
    unsubscribe: () => {
      if (disposed) return
      disposed = true
      if (typeof client.removeChannel === 'function') {
        void Promise.resolve(
          client.removeChannel(channel as unknown as RealtimeChannel),
        ).catch(() => {})
        return
      }
      if (typeof channel.unsubscribe === 'function') {
        void Promise.resolve(channel.unsubscribe()).catch(() => {})
      }
    },
  }
}
