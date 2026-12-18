import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it } from 'node:test'

import { EN_TRANSLATIONS } from '../src/i18n/en.ts'
import { HI_TRANSLATIONS } from '../src/i18n/hi.ts'
import { KN_TRANSLATIONS } from '../src/i18n/kn.ts'
import { TE_TRANSLATIONS } from '../src/i18n/te.ts'
import { createNotificationService } from '../src/services/notificationCore.ts'
import {
  formatNotificationDisplayContent,
  mapNotificationRow,
} from '../src/services/notificationUtils.ts'
import {
  NOTIFICATION_ENTITY_TYPES,
  NOTIFICATION_EVENT_TYPES,
} from '../src/types/notification.ts'

const REPO_ROOT = resolve('.')

describe('Migration 0006: Business Verification Notifications & Verified Farmer Policy', () => {
  it('defines business notification triggers, dedupe keys, rejection reasons, and verified farmer insert policy', () => {
    const migrationSql = readFileSync(
      resolve(
        REPO_ROOT,
        'supabase/migrations/0006_fasalya_business_notifications_and_farmer_policy.sql',
      ),
      'utf8',
    )

    assert.match(migrationSql, /'business_registered'/)
    assert.match(migrationSql, /'business_verification_updated'/)
    assert.match(migrationSql, /'profile'/)
    assert.match(migrationSql, /create or replace function public\.trg_fn_notify_business_profile_events\(\)/)
    assert.match(migrationSql, /security definer\s+set search_path = ''/i)
    assert.match(migrationSql, /public\.notify_admin_users\(/)
    assert.match(migrationSql, /public\.insert_notification_safe\(/)
    assert.match(migrationSql, /business_rejection_reason/)
    assert.match(
      migrationSql,
      /new\.business_verification_status is not distinct from old\.business_verification_status/,
    )
    assert.match(migrationSql, /admin_business_registered:/)
    assert.match(migrationSql, /business_verification:/)

    assert.match(migrationSql, /drop policy if exists "products_insert_own_farmer" on public\.products;/)
    assert.match(migrationSql, /farmer_id = public\.current_farmer_profile_id\(\)/)
    assert.match(migrationSql, /and public\.is_farmer_verified\(farmer_id\)/)
  })

  it('includes a non-destructive ROLLBACK-wrapped SQL test suite in supabase/tests/0006', () => {
    const sqlTest = readFileSync(
      resolve(
        REPO_ROOT,
        'supabase/tests/0006_business_notifications_and_farmer_policy_tests.sql',
      ),
      'utf8',
    )
    assert.match(sqlTest, /^\s*begin;/im)
    assert.match(sqlTest, /\brollback;\s*$/i)
    assert.match(sqlTest, /business_registered/)
    assert.match(sqlTest, /business_verification_updated/)
    assert.match(sqlTest, /Missing GSTIN certificate/)
    assert.match(sqlTest, /Unrelated profile updates must not emit duplicate/)
    assert.match(sqlTest, /Pending farmer must be blocked/)
    assert.match(sqlTest, /Rejected farmer must be blocked/)
    assert.match(sqlTest, /Approved farmer must be able to insert products/)
  })
})

describe('Application Business Notification Types, Mapping & Translations', () => {
  it('registers business_registered, business_verification_updated, and profile entity type', () => {
    assert.ok(NOTIFICATION_EVENT_TYPES.includes('business_registered'))
    assert.ok(NOTIFICATION_EVENT_TYPES.includes('business_verification_updated'))
    assert.ok(NOTIFICATION_ENTITY_TYPES.includes('profile'))
  })

  it('maps business notification rows and isolates recipient notifications in NotificationService', async () => {
    const rows = [
      {
        id: '11111111-1111-4111-8111-111111111111',
        recipient_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        recipient_role: 'admin',
        event_type: 'business_registered',
        title: 'New business verification request: Deccan Kitchen',
        body: 'Deccan Kitchen submitted for verification.',
        entity_type: 'profile',
        entity_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        metadata: {
          profile_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          role: 'restaurant',
          business_name: 'Deccan Kitchen',
          full_name: 'Chef Rao',
        },
        dedupe_key: 'admin_business_registered:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        is_read: false,
        read_at: null,
        email_status: 'not_required',
        created_at: '2026-12-06T10:00:00Z',
      },
      {
        id: '22222222-2222-4222-8222-222222222222',
        recipient_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        recipient_role: 'retailer',
        event_type: 'business_verification_updated',
        title: 'Business verification update: Nandi Mart',
        body: 'Rejected: Missing FSSAI license.',
        entity_type: 'profile',
        entity_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        metadata: {
          profile_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          role: 'retailer',
          business_name: 'Nandi Mart',
          business_verification_status: 'rejected',
          rejection_reason: 'Missing FSSAI license',
        },
        dedupe_key: 'business_verification:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb:rejected',
        is_read: false,
        read_at: null,
        email_status: 'not_required',
        created_at: '2026-12-06T10:05:00Z',
      },
    ]

    const mappedAdmin = mapNotificationRow(rows[0])
    const mappedBiz = mapNotificationRow(rows[1])
    assert.equal(mappedAdmin.eventType, 'business_registered')
    assert.equal(mappedAdmin.entityType, 'profile')
    assert.equal(mappedBiz.eventType, 'business_verification_updated')
    assert.equal(mappedBiz.metadata.rejection_reason, 'Missing FSSAI license')

    const mockClient = {
      auth: {
        getUser: async () => ({
          data: { user: { id: rows[1].recipient_id } },
          error: null,
        }),
      },
      from: () => ({
        select: () => ({
          order: () => ({
            order: () => ({
              range: async () => ({ data: [rows[1]], count: 1, error: null }),
            }),
          }),
        }),
      }),
      rpc: async () => ({ data: null, error: null }),
    } as unknown as Parameters<typeof createNotificationService>[0]

    const page = await createNotificationService(mockClient).getNotifications()
    assert.equal(page.items.length, 1)
    assert.equal(page.items[0].recipientId, rows[1].recipient_id)
    assert.equal(page.items[0].eventType, 'business_verification_updated')
  })

  it('localizes admin request, business approval, and business rejection with reason across en, kn, te, and hi', () => {
    const dictionaries = [
      { lang: 'en', t: EN_TRANSLATIONS.notifications },
      { lang: 'kn', t: KN_TRANSLATIONS.notifications },
      { lang: 'te', t: TE_TRANSLATIONS.notifications },
      { lang: 'hi', t: HI_TRANSLATIONS.notifications },
    ]

    const adminNotif = {
      eventType: 'business_registered' as const,
      title: 'Fallback',
      body: 'Fallback',
      metadata: {
        business_name: 'Malnad Spice Kitchen',
        full_name: 'Asha Shetty',
        role: 'restaurant',
      },
    }

    const approvedNotif = {
      eventType: 'business_verification_updated' as const,
      title: 'Fallback',
      body: 'Fallback',
      metadata: {
        business_name: 'Malnad Spice Kitchen',
        business_verification_status: 'approved',
      },
    }

    const rejectedNotif = {
      eventType: 'business_verification_updated' as const,
      title: 'Fallback',
      body: 'Fallback',
      metadata: {
        business_name: 'Nandi Fresh Mart',
        business_verification_status: 'rejected',
        rejection_reason: 'Missing GSTIN document',
      },
    }

    const titlesByLang: Record<string, string> = {}

    for (const { lang, t } of dictionaries) {
      const reqCopy = formatNotificationDisplayContent(adminNotif, t)
      const appCopy = formatNotificationDisplayContent(approvedNotif, t)
      const rejCopy = formatNotificationDisplayContent(rejectedNotif, t)

      assert.ok(reqCopy.title.includes('Malnad Spice Kitchen'))
      assert.ok(reqCopy.body.includes('Asha Shetty'))
      assert.ok(appCopy.title.includes('Malnad Spice Kitchen'))
      assert.ok(appCopy.body.includes('Malnad Spice Kitchen'))
      assert.ok(rejCopy.title.includes('Nandi Fresh Mart'))
      assert.ok(
        rejCopy.body.includes('Missing GSTIN document'),
        `Expected ${lang} rejection body to include rejection reason`,
      )
      titlesByLang[lang] = appCopy.title
    }

    assert.notEqual(titlesByLang.en, titlesByLang.kn)
    assert.notEqual(titlesByLang.en, titlesByLang.te)
    assert.notEqual(titlesByLang.en, titlesByLang.hi)
  })

  it('wires formatNotificationDisplayContent in NotificationCentre.tsx', () => {
    const src = readFileSync(
      resolve(REPO_ROOT, 'src/components/NotificationCentre.tsx'),
      'utf8',
    )
    assert.match(src, /formatNotificationDisplayContent/)
  })
})
