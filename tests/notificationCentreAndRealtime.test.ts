import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { createNotificationService } from '../src/services/notificationCore.ts'
import {
  buildUserNotificationsRealtimeFilter,
  subscribeToUserNotifications,
  type NotificationRealtimeClientLike,
  type NotificationRealtimePayload,
} from '../src/services/notificationRealtime.ts'
import {
  appendNotificationPageItems,
  formatNotificationTimestamp,
  formatUnreadBadgeCount,
  markAllLocalNotificationsRead,
  mergeNotificationRecord,
  sortNotificationsNewestFirst,
} from '../src/services/notificationUtils.ts'
import type { LanguageCode } from '../src/types/marketplace.ts'
import type { NotificationRecord } from '../src/types/notification.ts'

const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

function makeNotification(overrides: Partial<NotificationRecord> = {}): NotificationRecord {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    recipientId: USER_A,
    recipientRole: 'customer',
    eventType: 'order_confirmed',
    title: 'Order FSL-2026-0001 confirmed',
    body: 'Your order is confirmed.',
    entityType: 'order',
    entityId: '99999999-9999-4999-8999-999999999999',
    metadata: {},
    dedupeKey: 'order_confirmed:1',
    isRead: false,
    readAt: null,
    emailStatus: 'not_required',
    createdAt: '2026-12-04T10:00:00Z',
    ...overrides,
  }
}

function createMockRealtimeClient() {
  const createdChannels: Array<{
    name: string
    listeners: Array<{
      filter: {
        event: 'INSERT' | 'UPDATE'
        schema: string
        table: string
        filter: string
      }
      callback: (payload: NotificationRealtimePayload) => void
    }>
    subscribed: boolean
    unsubscribedCount: number
    statusCallback?: (status: string, err?: Error) => void
  }> = []
  const removedChannelNames: string[] = []

  const client: NotificationRealtimeClientLike = {
    channel(name: string) {
      const record = {
        name,
        listeners: [] as Array<{
          filter: {
            event: 'INSERT' | 'UPDATE'
            schema: string
            table: string
            filter: string
          }
          callback: (payload: NotificationRealtimePayload) => void
        }>,
        subscribed: false,
        unsubscribedCount: 0,
        statusCallback: undefined as ((status: string, err?: Error) => void) | undefined,
      }
      createdChannels.push(record)

      const channelObj = {
        on(
          _type: 'postgres_changes',
          filter: {
            event: 'INSERT' | 'UPDATE'
            schema: string
            table: string
            filter: string
          },
          callback: (payload: NotificationRealtimePayload) => void,
        ) {
          record.listeners.push({ filter, callback })
          return channelObj
        },
        subscribe(cb?: (status: string, err?: Error) => void) {
          record.subscribed = true
          record.statusCallback = cb
          cb?.('SUBSCRIBED')
          return channelObj
        },
        unsubscribe() {
          record.unsubscribedCount += 1
          return Promise.resolve('ok')
        },
      }
      return channelObj
    },
    removeChannel(ch) {
      const idx = createdChannels.findIndex((item) => item.subscribed && !removedChannelNames.includes(item.name))
      if (idx >= 0) {
        removedChannelNames.push(createdChannels[idx].name)
      }
      void ch
      return Promise.resolve('ok')
    },
  }

  return {
    client,
    createdChannels,
    removedChannelNames,
    emit(channelIndex: number, event: 'INSERT' | 'UPDATE', payload: NotificationRealtimePayload) {
      const target = createdChannels[channelIndex]
      assert.ok(target, `Expected channel at index ${channelIndex}`)
      for (const listener of target.listeners) {
        if (listener.filter.event === event) {
          listener.callback(payload)
        }
      }
    },
  }
}

describe('Phase 7.4 Notification Centre UI Helpers & Translations', () => {
  it('formats unread count badge with 99+ cap and handles non-positive values', () => {
    assert.equal(formatUnreadBadgeCount(0), '0')
    assert.equal(formatUnreadBadgeCount(-3), '0')
    assert.equal(formatUnreadBadgeCount(Number.NaN), '0')
    assert.equal(formatUnreadBadgeCount(1), '1')
    assert.equal(formatUnreadBadgeCount(99), '99')
    assert.equal(formatUnreadBadgeCount(100), '99+')
    assert.equal(formatUnreadBadgeCount(420), '99+')
  })

  it('sorts newest first, updates single/all local read states, and deduplicates Load More pages', () => {
    const older = makeNotification({
      id: '11111111-1111-4111-8111-111111111111',
      createdAt: '2026-12-04T09:00:00Z',
    })
    const middle = makeNotification({
      id: '22222222-2222-4222-8222-222222222222',
      createdAt: '2026-12-04T10:00:00Z',
    })
    const newest = makeNotification({
      id: '33333333-3333-4333-8333-333333333333',
      createdAt: '2026-12-04T11:00:00Z',
    })

    const sorted = sortNotificationsNewestFirst([older, newest, middle])
    assert.deepEqual(
      sorted.map((n) => n.id),
      [newest.id, middle.id, older.id],
    )

    const mergedRead = mergeNotificationRecord(sorted, {
      ...middle,
      isRead: true,
      readAt: '2026-12-04T11:05:00Z',
    })
    assert.equal(mergedRead[1].isRead, true)
    assert.equal(mergedRead[0].isRead, false)

    const appended = appendNotificationPageItems([newest, middle], [middle, older])
    assert.deepEqual(
      appended.map((n) => n.id),
      [newest.id, middle.id, older.id],
    )

    const allRead = markAllLocalNotificationsRead(appended, '2026-12-04T12:00:00Z')
    assert.equal(allRead.every((n) => n.isRead && Boolean(n.readAt)), true)
  })

  it('provides localized notification strings in en, kn, te, and hi and formats timestamps', () => {
    const languages: LanguageCode[] = ['en', 'kn', 'te', 'hi']
    const requiredKeys = [
      'bellAriaLabel:',
      'title:',
      'unreadSummary:',
      'allCaughtUp:',
      'refreshBtn:',
      'closeAriaLabel:',
      'markAllReadBtn:',
      'markingAllRead:',
      'markReadBtn:',
      'markingRead:',
      'statusUnread:',
      'statusRead:',
      'loadMoreBtn:',
      'loadingMore:',
      'loadingLabel:',
      'emptyTitle:',
      'emptyDesc:',
      'signInRequiredTitle:',
      'signInRequiredDesc:',
      'signInBtn:',
      'errorTitle:',
      'retryBtn:',
      'sessionExpiredNotice:',
      'markReadToast:',
      'markAllReadToast:',
    ]
    const titles: Record<string, string> = {}

    for (const lang of languages) {
      const content = readFileSync(
        new URL(`../src/i18n/${lang}.ts`, import.meta.url),
        'utf8',
      )
      assert.match(content, /notifications:\s*\{/)
      for (const key of requiredKeys) {
        assert.ok(content.includes(key), `Expected ${lang}.ts to define notifications.${key}`)
      }
      const titleMatch = content.match(/notifications:\s*\{[\s\S]*?\btitle:\s*'([^']+)'/)
      assert.ok(titleMatch?.[1], `Expected localized notifications.title in ${lang}.ts`)
      titles[lang] = titleMatch[1]

      const formattedTime = formatNotificationTimestamp('2026-12-04T10:30:00Z', lang)
      assert.ok(formattedTime.length > 0)
    }

    assert.notEqual(titles.en, titles.kn)
    assert.notEqual(titles.en, titles.te)
    assert.notEqual(titles.en, titles.hi)
  })
})

describe('Phase 7.4 Supabase Realtime Notification Lifecycle', () => {
  it('never subscribes when unauthenticated or given an invalid user ID', () => {
    const mock = createMockRealtimeClient()

    const nullHandle = subscribeToUserNotifications({
      client: mock.client,
      userId: null,
      onNotificationChange: () => {},
    })
    const invalidHandle = subscribeToUserNotifications({
      client: mock.client,
      userId: 'not-a-uuid',
      onNotificationChange: () => {},
    })

    assert.equal(nullHandle.channelName, null)
    assert.equal(nullHandle.recipientFilter, null)
    assert.equal(invalidHandle.channelName, null)
    assert.equal(mock.createdChannels.length, 0)

    // Calling unsubscribe on noop handles must remain safe
    nullHandle.unsubscribe()
    invalidHandle.unsubscribe()
  })

  it('subscribes strictly to recipient_id=eq.<userId> for INSERT & UPDATE and ignores other users', () => {
    const mock = createMockRealtimeClient()
    const events: string[] = []

    const handle = subscribeToUserNotifications({
      client: mock.client,
      userId: USER_A,
      onNotificationChange: (eventType) => events.push(eventType),
    })

    assert.equal(handle.channelName, `notifications:user:${USER_A}`)
    assert.equal(handle.recipientFilter, buildUserNotificationsRealtimeFilter(USER_A))
    assert.equal(mock.createdChannels.length, 1)
    assert.equal(mock.createdChannels[0].subscribed, true)
    assert.deepEqual(
      mock.createdChannels[0].listeners.map((l) => l.filter),
      [
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `recipient_id=eq.${USER_A}`,
        },
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'notifications',
          filter: `recipient_id=eq.${USER_A}`,
        },
      ],
    )

    mock.emit(0, 'INSERT', {
      eventType: 'INSERT',
      new: { id: 'n1', recipient_id: USER_A },
    })
    mock.emit(0, 'UPDATE', {
      eventType: 'UPDATE',
      new: { id: 'n1', recipient_id: USER_A, is_read: true },
    })
    // Cross-user payload safety check must ignore foreign recipient_id
    mock.emit(0, 'INSERT', {
      eventType: 'INSERT',
      new: { id: 'n2', recipient_id: USER_B },
    })

    assert.deepEqual(events, ['INSERT', 'UPDATE'])

    handle.unsubscribe()
  })

  it('cleans up subscription on logout/unmount, ignores post-dispose events, and re-subscribes on user change', async () => {
    const mock = createMockRealtimeClient()
    const errorStatuses: string[] = []
    let refreshedCount = 0

    // Simulate auth switch lifecycle: USER_A -> null (logout) -> USER_B
    const handleA = subscribeToUserNotifications({
      client: mock.client,
      userId: USER_A,
      onNotificationChange: () => {
        refreshedCount += 1
      },
      onSubscriptionError: (status) => errorStatuses.push(status),
    })

    mock.createdChannels[0].statusCallback?.('CHANNEL_ERROR', new Error('Realtime dropped'))
    assert.deepEqual(errorStatuses, ['CHANNEL_ERROR'])

    // Logout cleanup
    handleA.unsubscribe()
    handleA.unsubscribe() // idempotent cleanup

    assert.deepEqual(mock.removedChannelNames, [`notifications:user:${USER_A}`])

    // Post-unsubscribe events must never fire callbacks
    mock.emit(0, 'INSERT', { eventType: 'INSERT', new: { recipient_id: USER_A } })
    assert.equal(refreshedCount, 0)

    // Subsequent login as USER_B binds strictly to USER_B
    const handleB = subscribeToUserNotifications({
      client: mock.client,
      userId: USER_B,
      onNotificationChange: () => {
        refreshedCount += 1
      },
    })

    assert.equal(mock.createdChannels.length, 2)
    assert.equal(mock.createdChannels[1].name, `notifications:user:${USER_B}`)
    mock.emit(1, 'UPDATE', { eventType: 'UPDATE', new: { recipient_id: USER_B } })
    assert.equal(refreshedCount, 1)

    // Unmount cleanup
    handleB.unsubscribe()
    assert.deepEqual(mock.removedChannelNames, [
      `notifications:user:${USER_A}`,
      `notifications:user:${USER_B}`,
    ])

    // Confirm Phase 7.3 service still returns 0/empty when auth becomes null on logout
    const signedOutService = createNotificationService({
      auth: {
        getUser: async () => ({ data: { user: null }, error: null }),
      },
      from: () => {
        throw new Error('Must not query notifications when signed out')
      },
      rpc: () => {
        throw new Error('Must not invoke RPC when signed out')
      },
    } as unknown as Parameters<typeof createNotificationService>[0])

    assert.equal(await signedOutService.getUnreadNotificationCount(), 0)
    assert.equal((await signedOutService.getNotifications()).items.length, 0)
  })
})

describe('Phase 7.4 Header, NotificationCentre & App Integration Invariants', () => {
  it('wires BellIcon, 99+ unread badge, NotificationCentre drawer, and Realtime cleanup cleanly', () => {
    const headerSrc = readFileSync(
      new URL('../src/components/Header.tsx', import.meta.url),
      'utf8',
    )
    const centreSrc = readFileSync(
      new URL('../src/components/NotificationCentre.tsx', import.meta.url),
      'utf8',
    )
    const appSrc = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')

    assert.match(headerSrc, /BellIcon/)
    assert.match(headerSrc, /formatUnreadBadgeCount/)
    assert.match(headerSrc, /onOpenNotifications/)

    assert.match(centreSrc, /formatNotificationTimestamp/)
    assert.match(centreSrc, /onMarkAsRead/)
    assert.match(centreSrc, /onMarkAllAsRead/)
    assert.match(centreSrc, /onLoadMore/)
    assert.match(centreSrc, /sessionExpired/)

    assert.match(appSrc, /subscribeToUserNotifications/)
    assert.match(appSrc, /realtimeSubscription\.unsubscribe\(\)/)
    assert.match(appSrc, /activeNotificationUserRef\.current/)
    assert.match(appSrc, /<NotificationCentre/)
  })
})
