import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  createNotificationService,
  type NotificationSupabaseClient,
} from '../src/services/notificationCore.ts'
import {
  isNotificationServiceError,
  MAX_NOTIFICATION_PAGE_SIZE,
  NotificationServiceError,
} from '../src/services/notificationUtils.ts'
import type { SupabaseNotificationRow } from '../src/types/notification.ts'

const AUTH_USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const NOTIF_ID_1 = '11111111-1111-4111-8111-111111111111'
const NOTIF_ID_2 = '22222222-2222-4222-8222-222222222222'
const NOTIF_ID_3 = '33333333-3333-4333-8333-333333333333'
const ORDER_ID_1 = '44444444-4444-4444-8444-444444444444'

const SAMPLE_ROWS: SupabaseNotificationRow[] = [
  {
    id: NOTIF_ID_3,
    recipient_id: AUTH_USER_ID,
    recipient_role: 'customer',
    event_type: 'order_status_updated',
    title: 'Order FSL-2026-0003 status: packed',
    body: 'Your order FSL-2026-0003 is now "packed".',
    entity_type: 'order',
    entity_id: ORDER_ID_1,
    metadata: { order_id: ORDER_ID_1, status: 'packed' },
    dedupe_key: `customer_order_status:${ORDER_ID_1}:packed`,
    is_read: false,
    read_at: null,
    email_status: 'not_required',
    created_at: '2026-12-03T12:00:00Z',
  },
  {
    id: NOTIF_ID_2,
    recipient_id: AUTH_USER_ID,
    recipient_role: 'customer',
    event_type: 'order_confirmed',
    title: 'Order FSL-2026-0003 confirmed',
    body: 'Your FASALYA order FSL-2026-0003 is confirmed.',
    entity_type: 'order',
    entity_id: ORDER_ID_1,
    metadata: { order_id: ORDER_ID_1, total_amount: 340 },
    dedupe_key: `order_confirmed:${ORDER_ID_1}`,
    is_read: false,
    read_at: null,
    email_status: 'not_required',
    created_at: '2026-12-03T11:00:00Z',
  },
  {
    id: NOTIF_ID_1,
    recipient_id: AUTH_USER_ID,
    recipient_role: 'restaurant',
    event_type: 'bulk_inquiry_status_updated',
    title: 'Bulk inquiry Spice Courtyard: quoted',
    body: 'Your bulk supply inquiry is now "quoted".',
    entity_type: 'bulk_inquiry',
    entity_id: '55555555-5555-4555-8555-555555555555',
    metadata: { status: 'quoted' },
    dedupe_key: 'bulk_inquiry_status:55555555-5555-4555-8555-555555555555:quoted',
    is_read: true,
    read_at: '2026-12-03T10:15:00Z',
    email_status: 'not_required',
    created_at: '2026-12-03T10:00:00Z',
  },
]

interface RecordedQuery {
  table: string
  columns: string
  selectOptions?: { count?: string; head?: boolean }
  filters: Array<{ column: string; value: unknown }>
  orders: Array<{ column: string; ascending: boolean }>
  range?: { from: number; to: number }
}

interface RecordedRpc {
  fn: string
  args?: Record<string, unknown>
}

function createMockNotificationClient(options?: {
  authUserId?: string | null
  authError?: { message: string; status?: number; name?: string } | null
  rows?: SupabaseNotificationRow[]
  dbError?: { message: string; code?: string; status?: number } | null
  rpcResult?: {
    data?: unknown
    error?: { message: string; code?: string; status?: number } | null
  }
}) {
  const queries: RecordedQuery[] = []
  const rpcs: RecordedRpc[] = []
  const store = (options?.rows ?? SAMPLE_ROWS).map((row) => ({ ...row }))

  const client = {
    auth: {
      async getUser() {
        if (options?.authError) {
          return {
            data: { user: null },
            error: options.authError,
          }
        }
        return {
          data: {
            user: options?.authUserId === undefined
              ? { id: AUTH_USER_ID }
              : options.authUserId
                ? { id: options.authUserId }
                : null,
          },
          error: null,
        }
      },
    },
    from(table: string) {
      const recorded: RecordedQuery = {
        table,
        columns: '',
        filters: [],
        orders: [],
      }

      const executeQuery = async () => {
        queries.push(recorded)

        if (options?.dbError) {
          return {
            data: null,
            error: options.dbError,
            count: null,
          }
        }

        let filtered = [...store]
        for (const filter of recorded.filters) {
          filtered = filtered.filter(
            (row) => (row as Record<string, unknown>)[filter.column] === filter.value,
          )
        }

        if (recorded.orders.length > 0) {
          filtered.sort((a, b) => {
            for (const ord of recorded.orders) {
              const va = String((a as Record<string, unknown>)[ord.column] ?? '')
              const vb = String((b as Record<string, unknown>)[ord.column] ?? '')
              if (va === vb) continue
              return ord.ascending ? va.localeCompare(vb) : vb.localeCompare(va)
            }
            return 0
          })
        }

        const totalCount = filtered.length

        if (recorded.selectOptions?.head) {
          return {
            data: null,
            error: null,
            count: totalCount,
          }
        }

        const paged = recorded.range
          ? filtered.slice(recorded.range.from, recorded.range.to + 1)
          : filtered

        return {
          data: paged,
          error: null,
          count: totalCount,
        }
      }

      const builder = {
        select(
          columns: string,
          selectOptions?: { count?: string; head?: boolean },
        ) {
          recorded.columns = columns
          recorded.selectOptions = selectOptions
          return builder
        },
        eq(column: string, value: unknown) {
          recorded.filters.push({ column, value })
          return builder
        },
        order(column: string, opts?: { ascending?: boolean }) {
          recorded.orders.push({
            column,
            ascending: opts?.ascending ?? true,
          })
          return builder
        },
        range(from: number, to: number) {
          recorded.range = { from, to }
          return executeQuery()
        },
        then<TResult1 = unknown, TResult2 = never>(
          onfulfilled?: ((value: Awaited<ReturnType<typeof executeQuery>>) => TResult1 | PromiseLike<TResult1>) | null,
          onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
        ) {
          return executeQuery().then(onfulfilled, onrejected)
        },
      }

      return builder
    },
    async rpc(fn: string, args?: Record<string, unknown>) {
      rpcs.push({ fn, args })
      if (options?.rpcResult) {
        return {
          data: options.rpcResult.data ?? null,
          error: options.rpcResult.error ?? null,
        }
      }
      if (fn === 'mark_notification_read') {
        const targetId = String(args?.p_notification_id ?? '')
        const match = store.find((item) => item.id === targetId)
        if (!match) {
          return {
            data: null,
            error: { message: 'Notification not found or unauthorized.' },
          }
        }
        const updated: SupabaseNotificationRow = {
          ...match,
          is_read: true,
          read_at: match.read_at ?? '2026-12-03T12:30:00Z',
        }
        return { data: updated, error: null }
      }
      if (fn === 'mark_all_notifications_read') {
        const unreadCount = store.filter((item) => !item.is_read).length
        return { data: unreadCount, error: null }
      }
      return { data: null, error: { message: `Unknown RPC: ${fn}` } }
    },
  }

  return {
    client: client as unknown as NotificationSupabaseClient,
    queries,
    rpcs,
  }
}

describe('Phase 7.3 Notification Service Layer', () => {
  it('fetches signed-in notifications newest first relying on session RLS', async () => {
    const { client, queries } = createMockNotificationClient()
    const service = createNotificationService(client)

    const result = await service.getNotifications()

    assert.equal(queries.length, 1)
    assert.equal(queries[0].table, 'notifications')
    assert.deepEqual(queries[0].filters, [])
    assert.deepEqual(queries[0].orders, [
      { column: 'created_at', ascending: false },
      { column: 'id', ascending: false },
    ])
    assert.deepEqual(queries[0].range, { from: 0, to: 19 })
    assert.equal(result.page, 1)
    assert.equal(result.pageSize, 20)
    assert.equal(result.totalCount, 3)
    assert.equal(result.hasMore, false)
    assert.deepEqual(
      result.items.map((item) => item.id),
      [NOTIF_ID_3, NOTIF_ID_2, NOTIF_ID_1],
    )
    assert.equal(result.items[0].recipientRole, 'customer')
    assert.equal(result.items[0].eventType, 'order_status_updated')
    assert.equal(result.items[0].isRead, false)
    assert.equal(result.items[2].isRead, true)
    assert.equal(result.items[2].recipientRole, 'restaurant')
  })

  it('supports pagination, hasMore computation, pageSize clamping, and unread filtering', async () => {
    const { client, queries } = createMockNotificationClient()
    const service = createNotificationService(client)

    const page1 = await service.getNotifications({ page: 1, pageSize: 2 })
    assert.equal(page1.items.length, 2)
    assert.equal(page1.totalCount, 3)
    assert.equal(page1.hasMore, true)
    assert.deepEqual(queries[0].range, { from: 0, to: 1 })

    const page2 = await service.getNotifications({ page: 2, pageSize: 2 })
    assert.equal(page2.items.length, 1)
    assert.equal(page2.totalCount, 3)
    assert.equal(page2.hasMore, false)
    assert.deepEqual(queries[1].range, { from: 2, to: 3 })
    assert.equal(page2.items[0].id, NOTIF_ID_1)

    const clamped = await service.getNotifications({ page: 1, pageSize: 500 })
    assert.equal(clamped.pageSize, MAX_NOTIFICATION_PAGE_SIZE)
    assert.deepEqual(queries[2].range, {
      from: 0,
      to: MAX_NOTIFICATION_PAGE_SIZE - 1,
    })

    const unreadPage = await service.getUnreadNotifications({ page: 1, pageSize: 10 })
    assert.deepEqual(queries[3].filters, [{ column: 'is_read', value: false }])
    assert.equal(unreadPage.totalCount, 2)
    assert.deepEqual(
      unreadPage.items.map((item) => item.id),
      [NOTIF_ID_3, NOTIF_ID_2],
    )

    await assert.rejects(
      () => service.getNotifications({ page: 0 }),
      (err: unknown) =>
        isNotificationServiceError(err) && err.code === 'INVALID_INPUT',
    )
  })

  it('fetches unread notification count efficiently with HEAD count query', async () => {
    const { client, queries } = createMockNotificationClient()
    const service = createNotificationService(client)

    const count = await service.getUnreadNotificationCount()

    assert.equal(count, 2)
    assert.equal(queries.length, 1)
    assert.equal(queries[0].columns, 'id')
    assert.deepEqual(queries[0].selectOptions, { count: 'exact', head: true })
    assert.deepEqual(queries[0].filters, [{ column: 'is_read', value: false }])
  })

  it('marks one notification as read and all notifications as read via secure RPCs', async () => {
    const { client, rpcs } = createMockNotificationClient()
    const service = createNotificationService(client)

    const updated = await service.markNotificationAsRead(NOTIF_ID_2)
    assert.equal(updated.id, NOTIF_ID_2)
    assert.equal(updated.isRead, true)
    assert.equal(updated.readAt, '2026-12-03T12:30:00Z')
    assert.deepEqual(rpcs[0], {
      fn: 'mark_notification_read',
      args: { p_notification_id: NOTIF_ID_2 },
    })

    const markedCount = await service.markAllNotificationsAsRead()
    assert.equal(markedCount, 2)
    assert.deepEqual(rpcs[1], {
      fn: 'mark_all_notifications_read',
      args: undefined,
    })

    await assert.rejects(
      () => service.markNotificationAsRead('not-a-uuid'),
      (err: unknown) =>
        isNotificationServiceError(err) && err.code === 'INVALID_INPUT',
    )
    assert.equal(rpcs.length, 2)
  })

  it('handles empty notification results and cleanly unauthenticated read calls', async () => {
    const emptyMock = createMockNotificationClient({ rows: [] })
    const emptyService = createNotificationService(emptyMock.client)

    const emptyPage = await emptyService.getNotifications()
    assert.deepEqual(emptyPage, {
      items: [],
      page: 1,
      pageSize: 20,
      totalCount: 0,
      hasMore: false,
    })
    assert.equal(await emptyService.getUnreadNotificationCount(), 0)
    assert.equal((await emptyService.getUnreadNotifications()).items.length, 0)

    const guestMock = createMockNotificationClient({ authUserId: null })
    const guestService = createNotificationService(guestMock.client)

    assert.equal((await guestService.getNotifications()).totalCount, 0)
    assert.equal((await guestService.getUnreadNotifications()).totalCount, 0)
    assert.equal(await guestService.getUnreadNotificationCount(), 0)
    // Unauthenticated reads must return empty without hitting PostgREST
    assert.equal(guestMock.queries.length, 0)

    // Unauthenticated writes must reject with UNAUTHENTICATED before calling RPC
    await assert.rejects(
      () => guestService.markNotificationAsRead(NOTIF_ID_2),
      (err: unknown) =>
        err instanceof NotificationServiceError && err.code === 'UNAUTHENTICATED',
    )
    await assert.rejects(
      () => guestService.markAllNotificationsAsRead(),
      (err: unknown) =>
        err instanceof NotificationServiceError && err.code === 'UNAUTHENTICATED',
    )
    assert.equal(guestMock.rpcs.length, 0)
  })

  it('classifies expired sessions and authentication errors safely', async () => {
    const expiredAuthMock = createMockNotificationClient({
      authError: { message: 'JWT expired', status: 401 },
    })
    const expiredAuthService = createNotificationService(expiredAuthMock.client)

    await assert.rejects(
      () => expiredAuthService.getNotifications(),
      (err: unknown) =>
        isNotificationServiceError(err) && err.code === 'SESSION_EXPIRED',
    )
    await assert.rejects(
      () => expiredAuthService.getUnreadNotificationCount(),
      (err: unknown) =>
        isNotificationServiceError(err) && err.code === 'SESSION_EXPIRED',
    )
    await assert.rejects(
      () => expiredAuthService.markNotificationAsRead(NOTIF_ID_2),
      (err: unknown) =>
        isNotificationServiceError(err) && err.code === 'SESSION_EXPIRED',
    )
    assert.equal(expiredAuthMock.queries.length, 0)
    assert.equal(expiredAuthMock.rpcs.length, 0)

    const missingSessionMock = createMockNotificationClient({
      authError: { message: 'Auth session missing!', status: 400 },
    })
    const missingSessionService = createNotificationService(
      missingSessionMock.client,
    )

    await assert.rejects(
      () => missingSessionService.getUnreadNotifications(),
      (err: unknown) =>
        isNotificationServiceError(err) && err.code === 'UNAUTHENTICATED',
    )
  })

  it('propagates database and PostgREST JWT expiration errors cleanly', async () => {
    const dbErrorMock = createMockNotificationClient({
      dbError: { message: 'permission denied for table notifications', code: '42501' },
    })
    const dbErrorService = createNotificationService(dbErrorMock.client)

    await assert.rejects(
      () => dbErrorService.getNotifications(),
      (err: unknown) =>
        isNotificationServiceError(err) &&
        err.code === 'DATABASE_ERROR' &&
        err.message.includes('permission denied'),
    )
    await assert.rejects(
      () => dbErrorService.getUnreadNotificationCount(),
      (err: unknown) =>
        isNotificationServiceError(err) && err.code === 'DATABASE_ERROR',
    )

    const postgrestExpiredMock = createMockNotificationClient({
      dbError: { message: 'JWT expired', code: 'PGRST301', status: 401 },
    })
    const postgrestExpiredService = createNotificationService(
      postgrestExpiredMock.client,
    )

    await assert.rejects(
      () => postgrestExpiredService.getNotifications(),
      (err: unknown) =>
        isNotificationServiceError(err) && err.code === 'SESSION_EXPIRED',
    )

    const malformedRowMock = createMockNotificationClient({
      rows: [
        {
          ...SAMPLE_ROWS[0],
          event_type: 'unknown_event',
        },
      ],
    })
    const malformedService = createNotificationService(malformedRowMock.client)

    await assert.rejects(
      () => malformedService.getNotifications(),
      (err: unknown) =>
        isNotificationServiceError(err) && err.code === 'DATABASE_ERROR',
    )
  })

  it('handles RPC errors and invalid RPC payloads safely', async () => {
    const notFoundMock = createMockNotificationClient({
      rpcResult: {
        error: { message: 'Notification not found or unauthorized.', code: 'P0001' },
      },
    })
    const notFoundService = createNotificationService(notFoundMock.client)

    await assert.rejects(
      () => notFoundService.markNotificationAsRead(NOTIF_ID_2),
      (err: unknown) =>
        isNotificationServiceError(err) &&
        err.code === 'RPC_ERROR' &&
        err.message === 'Notification not found or unauthorized.',
    )

    const badPayloadMock = createMockNotificationClient({
      rpcResult: { data: -5, error: null },
    })
    const badPayloadService = createNotificationService(badPayloadMock.client)

    await assert.rejects(
      () => badPayloadService.markAllNotificationsAsRead(),
      (err: unknown) =>
        isNotificationServiceError(err) && err.code === 'RPC_ERROR',
    )

    const expiredRpcMock = createMockNotificationClient({
      rpcResult: {
        error: { message: 'Authentication required to update notification read status.', code: 'P0001' },
      },
    })
    const expiredRpcService = createNotificationService(expiredRpcMock.client)

    await assert.rejects(
      () => expiredRpcService.markAllNotificationsAsRead(),
      (err: unknown) =>
        isNotificationServiceError(err) && err.code === 'UNAUTHENTICATED',
    )
  })
})
