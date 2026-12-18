import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'

const MIGRATION_PATH = new URL(
  '../supabase/migrations/0002_fasalya_notifications.sql',
  import.meta.url,
)
const SQL_TEST_PATH = new URL(
  '../supabase/tests/0002_notification_tests.sql',
  import.meta.url,
)

const migrationSql = readFileSync(MIGRATION_PATH, 'utf8')
const sqlTestSuite = readFileSync(SQL_TEST_PATH, 'utf8')

describe('Phase 7.2 Notifications Migration Static Security & Trigger Invariants', () => {
  it('defines public.notifications table with required constraints, unique dedupe key, and indexes', () => {
    assert.match(migrationSql, /create table if not exists public\.notifications/i)
    assert.match(migrationSql, /recipient_id uuid not null references auth\.users \(id\) on delete cascade/i)
    assert.match(
      migrationSql,
      /recipient_role text not null[\s\S]*check \(recipient_role in \('customer', 'farmer', 'admin', 'restaurant', 'retailer'\)\)/i,
    )
    assert.match(
      migrationSql,
      /email_status text not null default 'not_required'[\s\S]*check \(email_status in \('not_required', 'pending', 'sent', 'failed'\)\)/i,
    )
    assert.match(
      migrationSql,
      /constraint uq_notifications_recipient_dedupe unique \(recipient_id, dedupe_key\)/i,
    )
    assert.match(migrationSql, /idx_notifications_recipient_created/i)
    assert.match(migrationSql, /idx_notifications_recipient_unread/i)
  })

  it('covers every required notification event type and uses ON CONFLICT DO NOTHING deduplication', () => {
    const requiredEvents = [
      'order_confirmed',
      'order_status_updated',
      'order_item_status_updated',
      'order_cancelled',
      'farmer_new_order',
      'farmer_order_cancelled',
      'farmer_registered',
      'farmer_verification_updated',
      'bulk_inquiry_submitted',
      'bulk_inquiry_status_updated',
      'contact_inquiry_submitted',
      'contact_inquiry_status_updated',
    ]

    for (const eventType of requiredEvents) {
      assert.ok(
        migrationSql.includes(`'${eventType}'`),
        `Expected notification event_type "${eventType}" in 0002_fasalya_notifications.sql`,
      )
    }

    assert.match(migrationSql, /on conflict \(recipient_id, dedupe_key\) do nothing/i)
    assert.match(
      migrationSql,
      /farmer_new_order:' \|\| v_order\.id::text \|\| ':' \|\| new\.farmer_id::text/i,
    )
    assert.match(
      migrationSql,
      /farmer_order_cancelled:' \|\| v_order\.id::text \|\| ':' \|\| new\.farmer_id::text/i,
    )
  })

  it('resolves admins strictly from raw_app_meta_data without trusting user_metadata or hardcoded keys', () => {
    const executableSql = migrationSql
      .split(/\r?\n/)
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n')

    assert.match(executableSql, /raw_app_meta_data ->> 'role'/i)
    assert.match(executableSql, /raw_app_meta_data -> 'is_admin'/i)
    assert.match(executableSql, /banned_until is null or u\.banned_until <= pg_catalog\.now\(\)/i)
    assert.equal(/raw_user_meta_data|user_metadata/i.test(executableSql), false)
    assert.equal(/service_role_key|eyJ/i.test(executableSql), false)
  })

  it('enforces RLS, column-level update grants, SECURITY DEFINER search_path hardening, and Realtime publication', () => {
    assert.match(migrationSql, /alter table public\.notifications enable row level security/i)
    assert.match(migrationSql, /revoke all privileges on table public\.notifications from public, anon, authenticated/i)
    assert.match(migrationSql, /grant select on table public\.notifications to authenticated/i)
    assert.match(migrationSql, /grant update \(is_read\) on table public\.notifications to authenticated/i)
    assert.match(migrationSql, /create policy "notifications_select_own"/i)
    assert.match(migrationSql, /create policy "notifications_update_own"/i)
    assert.match(migrationSql, /create trigger trg_notifications_guard_update/i)
    assert.match(migrationSql, /alter publication supabase_realtime add table public\.notifications/i)

    // Every SECURITY DEFINER function in the migration must lock `search_path = ''`
    const securityDefinerBlocks = migrationSql.match(/security definer[\s\S]{0,80}set search_path = ''/gi) ?? []
    const allSecurityDefiner = migrationSql.match(/security definer/gi) ?? []
    assert.ok(allSecurityDefiner.length >= 9)
    assert.equal(securityDefinerBlocks.length, allSecurityDefiner.length)
  })

  it('includes a non-destructive ROLLBACK-wrapped PostgreSQL test suite in supabase/tests/0002_notification_tests.sql', () => {
    assert.match(sqlTestSuite, /begin;/i)
    assert.match(sqlTestSuite, /rollback;/i)
    assert.match(sqlTestSuite, /farmer_new_order/i)
    assert.match(sqlTestSuite, /Spoofed Admin/i)
    assert.match(sqlTestSuite, /notifications_update_own|mark_all_notifications_read/i)
  })
})
