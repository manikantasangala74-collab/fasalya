import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

const repoRoot = process.cwd()

const migration0003 = readFileSync(
  resolve(repoRoot, 'supabase/migrations/0003_fasalya_email_notifications.sql'),
  'utf8',
)
const testSql0003 = readFileSync(
  resolve(repoRoot, 'supabase/tests/0003_email_notification_tests.sql'),
  'utf8',
)
const notificationUtils = readFileSync(
  resolve(repoRoot, 'src/services/notificationUtils.ts'),
  'utf8',
)

function collectFiles(dir: string): string[] {
  const results: string[] = []
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry)
    const st = statSync(fullPath)
    if (st.isDirectory()) {
      results.push(...collectFiles(fullPath))
    } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry)) {
      results.push(fullPath)
    }
  }
  return results
}

test('0003 migration moves internal email-delivery worker state to service_role-only outbox table', () => {
  assert.match(
    migration0003,
    /email_notifications_enabled boolean not null default false/i,
  )
  assert.match(migration0003, /email_consent_updated_at timestamptz/i)
  assert.match(
    migration0003,
    /create table if not exists public\.notification_email_jobs/i,
  )
  assert.match(
    migration0003,
    /alter table public\.notification_email_jobs enable row level security/i,
  )
  assert.match(
    migration0003,
    /revoke all privileges on table public\.notification_email_jobs from public, anon, authenticated/i,
  )
  assert.match(
    migration0003,
    /grant all privileges on table public\.notification_email_jobs to service_role/i,
  )

  // public.notifications must NOT gain any internal worker processing columns
  assert.doesNotMatch(
    migration0003,
    /alter table public\.notifications\s+add column/i,
  )
  assert.match(migration0003, /trg_notifications_enqueue_email_job/i)
  assert.match(migration0003, /trg_fn_enqueue_notification_email_job/i)
})

test('0003 migration uses valid PostgreSQL syntax and preserves consent, locking, lease & fencing guarantees', () => {
  assert.doesNotMatch(migration0003, /pg_catalog\.least\(/i)
  assert.doesNotMatch(migration0003, /pg_catalog\.greatest\(/i)

  assert.match(migration0003, /for update of j skip locked/i)
  assert.match(migration0003, /lease_renewals\s*<=\s*3/i)
  assert.match(migration0003, /claim_pending_email_notifications\s*\(/i)
  assert.match(migration0003, /renew_claimed_email_lease\s*\(/i)
  assert.match(migration0003, /verify_claimed_email_dispatch\s*\(/i)
  assert.match(migration0003, /finalize_notification_email_delivery\s*\(/i)

  const securityDefinerSearchPathMatches = migration0003.match(
    /security definer\s+set search_path = ''/gi,
  )
  assert.ok(
    securityDefinerSearchPathMatches &&
      securityDefinerSearchPathMatches.length >= 12,
    `Expected at least 12 hardened SECURITY DEFINER functions, found ${securityDefinerSearchPathMatches?.length ?? 0}`,
  )

  const normalizedSql = migration0003.replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')')
  for (const rpc of [
    'claim_pending_email_notifications(integer, uuid)',
    'renew_claimed_email_lease(uuid, uuid)',
    'verify_claimed_email_dispatch(uuid, uuid)',
    'finalize_notification_email_delivery(uuid, uuid, text, text, text, integer)',
  ]) {
    assert.ok(
      normalizedSql.includes(`revoke all on function public.${rpc} from public, anon, authenticated;`),
      `Missing REVOKE on ${rpc}`,
    )
    assert.ok(
      normalizedSql.includes(`grant execute on function public.${rpc} to service_role;`),
      `Missing GRANT to service_role on ${rpc}`,
    )
  }
})

test('0003 SQL test suite enforces internal worker table isolation and notifications schema hygiene', () => {
  assert.match(testSql0003, /information_schema\.columns/i)
  assert.match(
    testSql0003,
    /has_table_privilege\('authenticated',\s*'public\.notification_email_jobs'/i,
  )
  assert.match(
    testSql0003,
    /authenticated client must be blocked from SELECT on public\.notification_email_jobs/i,
  )
  assert.match(
    testSql0003,
    /authenticated client must be blocked from INSERT on public\.notification_email_jobs/i,
  )
  assert.match(
    testSql0003,
    /authenticated client must be blocked from UPDATE on public\.notification_email_jobs/i,
  )
  assert.match(
    testSql0003,
    /authenticated client must be blocked from DELETE on public\.notification_email_jobs/i,
  )
  assert.match(
    testSql0003,
    /Authenticated SELECT on public\.notifications must work without leaking internal worker fields/i,
  )
})

test('frontend code exposes zero service_role secrets and never queries internal email job table', () => {
  const srcFiles = collectFiles(resolve(repoRoot, 'src'))
  for (const file of srcFiles) {
    const content = readFileSync(file, 'utf8')
    assert.doesNotMatch(
      content,
      /SUPABASE_SERVICE_ROLE_KEY|VITE_.*SERVICE_ROLE|RESEND_API_KEY|POSTMARK_SERVER_TOKEN|SENDGRID_API_KEY|notification_email_jobs/i,
      `Forbidden secret or internal email table reference found in ${file}`,
    )
  }
  assert.doesNotMatch(
    notificationUtils,
    /claim_token|last_error|lease_expires_at|next_retry_at|provider_id/i,
  )
})
