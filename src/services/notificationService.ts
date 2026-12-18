import { supabase } from '../lib/supabase.ts'
import type {
  NotificationAsyncStatus,
  NotificationEmailStatus,
  NotificationEntityType,
  NotificationEventType,
  NotificationMetadata,
  NotificationPageResult,
  NotificationPaginationOptions,
  NotificationQueryOptions,
  NotificationRecipientRole,
  NotificationRecord,
  NotificationServiceErrorCode,
  SupabaseNotificationRow,
} from '../types/notification.ts'
import { createNotificationService } from './notificationCore.ts'
import {
  DEFAULT_NOTIFICATION_PAGE_SIZE,
  isNotificationServiceError,
  MAX_NOTIFICATION_PAGE_SIZE,
  NotificationServiceError,
} from './notificationUtils.ts'

export type {
  NotificationAsyncStatus,
  NotificationEmailStatus,
  NotificationEntityType,
  NotificationEventType,
  NotificationMetadata,
  NotificationPageResult,
  NotificationPaginationOptions,
  NotificationQueryOptions,
  NotificationRecipientRole,
  NotificationRecord,
  NotificationServiceErrorCode,
  SupabaseNotificationRow,
}

export {
  DEFAULT_NOTIFICATION_PAGE_SIZE,
  isNotificationServiceError,
  MAX_NOTIFICATION_PAGE_SIZE,
  NotificationServiceError,
}

export const notificationService = createNotificationService(supabase)

export const getNotifications = (options?: NotificationQueryOptions) =>
  notificationService.getNotifications(options)

export const getUnreadNotifications = (options?: NotificationPaginationOptions) =>
  notificationService.getUnreadNotifications(options)

export const getUnreadNotificationCount = () =>
  notificationService.getUnreadNotificationCount()

export const markNotificationAsRead = (notificationId: string) =>
  notificationService.markNotificationAsRead(notificationId)

export const markAllNotificationsAsRead = () =>
  notificationService.markAllNotificationsAsRead()
