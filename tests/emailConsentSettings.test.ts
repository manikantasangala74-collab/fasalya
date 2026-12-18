import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { EN_TRANSLATIONS } from '../src/i18n/en.ts'
import { HI_TRANSLATIONS } from '../src/i18n/hi.ts'
import { KN_TRANSLATIONS } from '../src/i18n/kn.ts'
import { TE_TRANSLATIONS } from '../src/i18n/te.ts'
import {
  createEmailConsentService,
  type EmailConsentSupabaseClient,
} from '../src/services/emailConsentCore.ts'
import {
  DEFAULT_EMAIL_NOTIFICATIONS_ENABLED,
  isEmailConsentError,
  normalizeEmailConsentRow,
} from '../src/services/emailConsentUtils.ts'

function createMockConsentClient(options: {
  sessionUserId?: string | null
  authError?: { message: string } | null
  row?: {
    id?: string | null
    email_notifications_enabled?: boolean | null
    email_consent_updated_at?: string | null
  } | null
  dbError?: { message: string } | null
}) {
  const queries: Array<{
    op: 'select' | 'update'
    columns?: string
    payload?: Record<string, unknown>
    eqCol?: string
    eqVal?: unknown
  }> = []

  const client: EmailConsentSupabaseClient = {
    auth: {
      async getUser() {
        if (options.authError) {
          return { data: { user: null }, error: options.authError } as never
        }
        if (!options.sessionUserId) {
          return { data: { user: null }, error: null } as never
        }
        return {
          data: { user: { id: options.sessionUserId } },
          error: null,
        } as never
      },
    },
    from(table: string) {
      assert.equal(table, 'profiles')
      return {
        select(columns: string) {
          const record = { op: 'select' as const, columns }
          queries.push(record)
          return {
            eq(col: string, val: unknown) {
              Object.assign(record, { eqCol: col, eqVal: val })
              return {
                async maybeSingle() {
                  return {
                    data: options.dbError ? null : (options.row ?? null),
                    error: options.dbError ?? null,
                  }
                },
              }
            },
          }
        },
        update(payload: Record<string, unknown>) {
          const record: (typeof queries)[number] = {
            op: 'update',
            payload: { ...payload },
          }
          queries.push(record)
          return {
            eq(col: string, val: unknown) {
              Object.assign(record, { eqCol: col, eqVal: val })
              return {
                select(columns: string) {
                  Object.assign(record, { columns })
                  return {
                    async maybeSingle() {
                      if (options.dbError) {
                        return { data: null, error: options.dbError }
                      }
                      if (options.row === null) {
                        return { data: null, error: null }
                      }
                      return {
                        data: {
                          id: options.row?.id ?? options.sessionUserId ?? null,
                          email_notifications_enabled: Boolean(
                            payload.email_notifications_enabled,
                          ),
                          email_consent_updated_at: '2026-12-05T12:00:00.000Z',
                        },
                        error: null,
                      }
                    },
                  }
                },
              }
            },
          }
        },
      } as never
    },
  }

  return { client, queries }
}

test('normalizeEmailConsentRow defaults strictly to OFF unless explicitly true', () => {
  assert.equal(DEFAULT_EMAIL_NOTIFICATIONS_ENABLED, false)
  assert.deepEqual(normalizeEmailConsentRow(null), {
    enabled: false,
    updatedAt: null,
  })
  assert.deepEqual(normalizeEmailConsentRow(undefined), {
    enabled: false,
    updatedAt: null,
  })
  assert.deepEqual(normalizeEmailConsentRow({}), {
    enabled: false,
    updatedAt: null,
  })
  assert.deepEqual(
    normalizeEmailConsentRow({
      email_notifications_enabled: true,
      email_consent_updated_at: '2026-12-05T11:30:00Z',
    }),
    {
      enabled: true,
      updatedAt: '2026-12-05T11:30:00Z',
    },
  )
})

test('emailConsentService fetches and updates only authenticated user own consent without touching consent timestamp', async () => {
  const userId = '11111111-1111-4111-8111-111111111111'
  const otherUserId = '22222222-2222-4222-8222-222222222222'

  const { client, queries } = createMockConsentClient({
    sessionUserId: userId,
    row: {
      id: userId,
      email_notifications_enabled: false,
      email_consent_updated_at: null,
    },
  })

  const service = createEmailConsentService(client)

  const initial = await service.fetchOwnEmailConsent()
  assert.deepEqual(initial, { enabled: false, updatedAt: null })
  assert.equal(queries[0].op, 'select')
  assert.equal(queries[0].eqCol, 'id')
  assert.equal(queries[0].eqVal, userId)

  const enabledState = await service.updateOwnEmailConsent(true, userId)
  assert.equal(enabledState.enabled, true)
  assert.equal(enabledState.updatedAt, '2026-12-05T12:00:00.000Z')
  assert.equal(queries[1].op, 'update')
  assert.deepEqual(queries[1].payload, { email_notifications_enabled: true })
  assert.equal(queries[1].eqCol, 'id')
  assert.equal(queries[1].eqVal, userId)
  assert.equal('email_consent_updated_at' in (queries[1].payload ?? {}), false)

  const disabledState = await service.updateOwnEmailConsent(false, userId)
  assert.equal(disabledState.enabled, false)

  // Attempting to modify another user's consent must fail immediately without touching DB
  const queryCountBefore = queries.length
  await assert.rejects(
    () => service.updateOwnEmailConsent(true, otherUserId),
    (err: unknown) =>
      isEmailConsentError(err) && err.code === 'FORBIDDEN',
  )
  assert.equal(queries.length, queryCountBefore)
})

test('emailConsentService classifies unauthenticated, expired session, and DB errors cleanly', async () => {
  const unauthClient = createMockConsentClient({ sessionUserId: null }).client
  await assert.rejects(
    () => createEmailConsentService(unauthClient).updateOwnEmailConsent(true),
    (err: unknown) =>
      isEmailConsentError(err) && err.code === 'UNAUTHENTICATED',
  )

  const expiredClient = createMockConsentClient({
    authError: { message: 'JWT expired' },
  }).client
  await assert.rejects(
    () => createEmailConsentService(expiredClient).fetchOwnEmailConsent(),
    (err: unknown) =>
      isEmailConsentError(err) && err.code === 'SESSION_EXPIRED',
  )

  const dbErrClient = createMockConsentClient({
    sessionUserId: '11111111-1111-4111-8111-111111111111',
    dbError: { message: 'permission denied for table profiles' },
  }).client
  await assert.rejects(
    () => createEmailConsentService(dbErrClient).updateOwnEmailConsent(true),
    (err: unknown) =>
      isEmailConsentError(err) && err.code === 'DATABASE_ERROR',
  )
})

test('ProfileView, App, and i18n bundles wire multilingual consent controls while preserving default OFF and NotificationCentre', () => {
  const profileView = readFileSync(
    resolve(process.cwd(), 'src/components/ProfileView.tsx'),
    'utf8',
  )
  const appTsx = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8')

  assert.match(appTsx, /emailNotificationsEnabled:\s*false/)
  assert.match(appTsx, /profileRow\?\.email_notifications_enabled === true/)
  assert.match(appTsx, /emailConsentService\.updateOwnEmailConsent/)
  assert.match(profileView, /authUser\?\.emailNotificationsEnabled === true/)
  assert.match(profileView, /role="switch"/)
  assert.match(profileView, /t\.emailConsentTitle/)
  assert.match(profileView, /t\.emailConsentOptionalBadge/)
  assert.match(profileView, /t\.emailConsentStatusOff/)

  const requiredKeys = [
    'emailConsentTitle',
    'emailConsentOptionalBadge',
    'emailConsentDesc',
    'emailConsentToggleLabel',
    'emailConsentStatusOn',
    'emailConsentStatusOff',
    'emailConsentSaving',
    'emailConsentSignInNotice',
    'emailConsentSignInBtn',
    'emailConsentUpdatedLabel',
    'emailConsentDeliveryEmailLabel',
    'emailConsentSavedOn',
    'emailConsentSavedOff',
    'emailConsentSaveError',
  ] as const

  const bundles = {
    en: EN_TRANSLATIONS,
    kn: KN_TRANSLATIONS,
    te: TE_TRANSLATIONS,
    hi: HI_TRANSLATIONS,
  } as const

  for (const lang of ['en', 'kn', 'te', 'hi'] as const) {
    const bundle = bundles[lang]
    for (const key of requiredKeys) {
      assert.equal(
        typeof bundle[key],
        'string',
        `Missing ${key} in ${lang} translations`,
      )
      assert.ok(
        bundle[key].trim().length > 0,
        `Empty ${key} in ${lang} translations`,
      )
    }
  }
})
