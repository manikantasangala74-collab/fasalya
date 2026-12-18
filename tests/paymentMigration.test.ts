import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const repoRoot = process.cwd()

const migration0004 = readFileSync(
  resolve(repoRoot, 'supabase/migrations/0004_fasalya_payments.sql'),
  'utf8',
)
const testSql0004 = readFileSync(
  resolve(repoRoot, 'supabase/tests/0004_payment_tests.sql'),
  'utf8',
)

test('0004 migration configures COD-only payment columns and pending/paid statuses cleanly', () => {
  assert.match(migration0004, /payment_method text not null default 'cod'/i)
  assert.match(migration0004, /payment_status text not null default 'pending'/i)
  assert.match(migration0004, /currency text not null default 'INR'/i)
  assert.match(migration0004, /paid_at timestamptz/i)
  assert.match(migration0004, /check \(payment_method = 'cod'\)/i)
  assert.match(migration0004, /check \(payment_status in \('pending', 'paid'\)\)/i)
  assert.match(migration0004, /check \(currency = 'INR'\)/i)
})

test('0004 migration removes all Razorpay tables, webhook tables, and online payment RPCs', () => {
  assert.doesNotMatch(
    migration0004,
    /razorpay|payment_transactions|payment_webhook_events|awaiting_payment|refund_pending/i,
  )
  assert.doesNotMatch(testSql0004, /confirm_razorpay_order_payment|mark_razorpay_payment_failed/i)
})

test('0004 migration updates farmer_update_order_item_status to mark COD paid on delivery while preserving security', () => {
  assert.doesNotMatch(migration0004, /pg_catalog\.least\(/i)
  assert.doesNotMatch(migration0004, /pg_catalog\.greatest\(/i)
  assert.match(migration0004, /security definer\s+set search_path = ''/i)
  assert.match(
    migration0004,
    /when v_derived_order_status = 'delivered'\s+and payment_method = 'cod'\s+and payment_status = 'pending'\s+then 'paid'/i,
  )
  assert.match(
    migration0004,
    /revoke all on function public\.farmer_update_order_item_status\(uuid, text\) from public, anon;/i,
  )
  assert.match(
    migration0004,
    /grant execute on function public\.farmer_update_order_item_status\(uuid, text\) to authenticated;/i,
  )

  assert.match(testSql0004, /Multi-farmer partial delivery/i)
  assert.match(testSql0004, /rollback;/i)
})
