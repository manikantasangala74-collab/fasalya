import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it } from 'node:test'

import { EN_TRANSLATIONS } from '../src/i18n/en.ts'
import { HI_TRANSLATIONS } from '../src/i18n/hi.ts'
import { KN_TRANSLATIONS } from '../src/i18n/kn.ts'
import { LEGAL_CONTENT } from '../src/i18n/legalContent.ts'
import { TE_TRANSLATIONS } from '../src/i18n/te.ts'
import {
  canNavigateToView,
  getActiveTabForAppView,
  getPathForAppView,
  parseAppViewFromPathname,
} from '../src/services/routingUtils.ts'
import {
  createEmptyCustomerProfile,
  createEmptyFarmerDraftProfile,
  isDemoSampleModeEnabled,
} from '../src/services/sampleModeUtils.ts'
import { buildCorsHeaders, resolveAllowedOrigins } from '../supabase/functions/_shared/cors.ts'
import { handleAdminFarmerVerificationRequest } from '../supabase/functions/admin-farmer-verification/handler.ts'
import { handleAdminInquiriesRequest } from '../supabase/functions/admin-inquiries/handler.ts'
import { handleDispatchHttpRequest } from '../supabase/functions/dispatch-notification-emails/handler.ts'

describe('Phase 12.1 Task 1 – Image optimization', () => {
  it('stores WebP marketplace images under 150 KB each with zero JPG assets remaining', () => {
    const imgDir = resolve(process.cwd(), 'src/assets/images')
    const files = readdirSync(imgDir)
    assert.ok(files.length >= 12)
    assert.equal(
      files.some((f) => /\.jpe?g$/i.test(f)),
      false,
      'Legacy JPEG files should be replaced by WebP assets',
    )
    for (const file of files) {
      assert.match(file, /\.webp$/i)
      const sizeBytes = statSync(resolve(imgDir, file)).size
      assert.ok(
        sizeBytes <= 150 * 1024,
        `Expected ${file} (${sizeBytes} bytes) to be <= 150 KB`,
      )
    }
  })
})

describe('Phase 12.1 Task 2 – Bundle lazy loading & error boundary', () => {
  it('lazy-loads secondary views and wraps them in ViewErrorBoundary and Suspense', () => {
    const appSrc = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8')
    for (const componentName of [
      'AdminDashboardView',
      'FarmerDashboardView',
      'ProfileView',
      'OrdersView',
      'BulkProcurementView',
      'LegalView',
      'NotFoundView',
    ]) {
      assert.match(
        appSrc,
        new RegExp(`const ${componentName} = lazy\\(`),
        `Expected ${componentName} to be lazy loaded`,
      )
    }
    assert.match(appSrc, /<ViewErrorBoundary/)
    assert.match(appSrc, /<Suspense/)
  })
})

describe('Phase 12.1 Task 3 & 7 – Sample-data safety and duplicate checkout fetch removal', () => {
  it('disables demo fallback unless VITE_ENABLE_DEMO_DATA=true and starts signed-out profiles blank', () => {
    assert.equal(isDemoSampleModeEnabled({ PROD: true }), false)
    assert.equal(isDemoSampleModeEnabled({ DEV: true }), false)
    assert.equal(isDemoSampleModeEnabled({ VITE_ENABLE_DEMO_DATA: 'false' }), false)
    assert.equal(isDemoSampleModeEnabled({ VITE_ENABLE_DEMO_DATA: 'true' }), true)

    const emptyCust = createEmptyCustomerProfile()
    assert.equal(emptyCust.fullName, '')
    assert.equal(emptyCust.email, '')
    const emptyFarmer = createEmptyFarmerDraftProfile()
    assert.equal(emptyFarmer.farmerName, '')
    assert.equal(emptyFarmer.farmName, '')
  })

  it('keeps Marketplace empty state distinct from filtered-empty and avoids duplicate post-checkout order fetch', () => {
    const marketSrc = readFileSync(
      resolve(process.cwd(), 'src/components/Marketplace.tsx'),
      'utf8',
    )
    assert.match(marketSrc, /products\.length === 0/)
    assert.match(marketSrc, /t\.emptyMarketplaceTitle/)

    const appSrc = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8')
    const fetchOrderMatches = appSrc.match(/orderService\.fetchBuyerOrders\(/g) ?? []
    assert.equal(
      fetchOrderMatches.length,
      2,
      'Expected fetchBuyerOrders only in session hydration and refreshBuyerOrders',
    )
  })
})

describe('Phase 12.1 Task 4 – URL routing & role guards', () => {
  it('maps clean URLs, trailing slashes, and unknown paths safely', () => {
    assert.equal(parseAppViewFromPathname('/'), 'storefront')
    assert.equal(parseAppViewFromPathname('/bulk'), 'bulk')
    assert.equal(parseAppViewFromPathname('/orders/'), 'orders')
    assert.equal(parseAppViewFromPathname('/farmer'), 'farmer')
    assert.equal(parseAppViewFromPathname('/profile'), 'profile')
    assert.equal(parseAppViewFromPathname('/admin'), 'admin')
    assert.equal(parseAppViewFromPathname('/privacy-policy'), 'privacy')
    assert.equal(parseAppViewFromPathname('/terms-of-service'), 'terms')
    assert.equal(parseAppViewFromPathname('/cancellation-refund-policy'), 'refund')
    assert.equal(parseAppViewFromPathname('/does-not-exist'), 'not-found')

    assert.equal(getPathForAppView('refund'), '/cancellation-refund-policy')
    assert.equal(getActiveTabForAppView('bulk'), 'bulk')
    assert.equal(getActiveTabForAppView('orders'), 'orders')
    assert.equal(getActiveTabForAppView('farmer'), 'farmer')
    assert.equal(getActiveTabForAppView('privacy'), 'home')

    assert.equal(canNavigateToView('admin', { authLoading: false, isAdmin: false }), false)
    assert.equal(canNavigateToView('admin', { authLoading: false, isAdmin: true }), true)
    assert.equal(canNavigateToView('admin', { authLoading: true, isAdmin: false }), true)
  })
})

describe('Phase 12.1 Task 5 – Edge Function CORS hardening', () => {
  it('uses explicit allowlisted origins without wildcard CORS across all 3 Edge Functions', async () => {
    const allowlist = resolveAllowedOrigins({
      allowedOrigins: 'https://staging.fasalya.in, https://evil.com/path, *',
      appBaseUrl: 'https://fasalya.in/app',
    })
    assert.deepEqual(allowlist, [
      'https://staging.fasalya.in',
      'https://evil.com',
      'https://fasalya.in',
    ])

    const prodAllow = buildCorsHeaders(
      new Request('https://example.supabase.co/fn', {
        headers: { Origin: 'https://fasalya.in' },
      }),
      { allowedOrigins: 'https://fasalya.in' },
      'authorization, content-type',
    )
    assert.equal(prodAllow.originAllowed, true)
    assert.equal(prodAllow.headers['Access-Control-Allow-Origin'], 'https://fasalya.in')

    const farmerPreflightRejected = await handleAdminFarmerVerificationRequest(
      new Request('https://example.supabase.co/fn', {
        method: 'OPTIONS',
        headers: { Origin: 'https://untrusted.example' },
      }),
      {
        env: {
          supabaseUrl: 'https://sylchafrtbmczdqzjoyz.supabase.co',
          supabaseAnonKey: 'anon',
          serviceRoleKey: 'service',
          allowedOrigins: 'https://fasalya.in',
        },
        createCallerClient: () => ({
          auth: { getUser: async () => ({ data: { user: null }, error: null }) },
        }),
        createServiceClient: () => {
          throw new Error('Should not be called on preflight')
        },
      },
    )
    assert.equal(farmerPreflightRejected.status, 403)
    assert.equal(
      farmerPreflightRejected.headers.get('Access-Control-Allow-Origin'),
      null,
    )

    const inquiriesPreflightAllowed = await handleAdminInquiriesRequest(
      new Request('https://example.supabase.co/fn', {
        method: 'OPTIONS',
        headers: { Origin: 'http://localhost:5174' },
      }),
      {
        env: {
          supabaseUrl: 'https://sylchafrtbmczdqzjoyz.supabase.co',
          supabaseAnonKey: 'anon',
          serviceRoleKey: 'service',
        },
        createCallerClient: () => ({
          auth: { getUser: async () => ({ data: { user: null }, error: null }) },
        }),
        createServiceClient: () => {
          throw new Error('Should not be called on preflight')
        },
      },
    )
    assert.equal(inquiriesPreflightAllowed.status, 200)
    assert.equal(
      inquiriesPreflightAllowed.headers.get('Access-Control-Allow-Origin'),
      'http://localhost:5174',
    )

    // Still requires JWT auth even from allowlisted origin
    const dispatchAllowedOriginNoAuth = await handleDispatchHttpRequest(
      new Request('https://example.supabase.co/fn', {
        method: 'POST',
        headers: { Origin: 'https://fasalya.in' },
      }),
      {
        env: {
          supabaseUrl: 'https://sylchafrtbmczdqzjoyz.supabase.co',
          supabaseAnonKey: 'anon',
          serviceRoleKey: 'service',
          resendApiKey: 're_test',
          fromEmail: 'FASALYA <noreply@fasalya.in>',
          allowedOrigins: 'https://fasalya.in',
        },
        verifyAdminJwt: async () => ({ user: null, error: 'Unauthorized' }),
        createRepository: () => {
          throw new Error('Not invoked')
        },
        createTransport: () => {
          throw new Error('Not invoked')
        },
      },
    )
    assert.equal(dispatchAllowedOriginNoAuth.status, 401)
    assert.equal(
      dispatchAllowedOriginNoAuth.headers.get('Access-Control-Allow-Origin'),
      'https://fasalya.in',
    )

    const postDisallowedOrigin = await handleAdminFarmerVerificationRequest(
      new Request('https://example.supabase.co/fn', {
        method: 'POST',
        headers: {
          Origin: 'https://evil.example',
          Authorization: 'Bearer test-jwt',
        },
        body: JSON.stringify({ action: 'list' }),
      }),
      {
        env: {
          supabaseUrl: 'https://sylchafrtbmczdqzjoyz.supabase.co',
          supabaseAnonKey: 'anon',
          serviceRoleKey: 'service',
          allowedOrigins: 'https://fasalya.in',
        },
        createCallerClient: () => ({
          auth: { getUser: async () => ({ data: { user: null }, error: null }) },
        }),
        createServiceClient: () => {
          throw new Error('Should not be called for disallowed origin')
        },
      },
    )
    assert.equal(postDisallowedOrigin.status, 403)
    assert.equal(
      postDisallowedOrigin.headers.get('Access-Control-Allow-Origin'),
      null,
    )
  })
})

describe('Phase 12.1 Task 6 & Phase 12.2 – Legal 4-language body & overlay boundaries', () => {
  it('provides localized legal labels, full 4-language body content, and owner-review disclosures across en, kn, te, and hi', () => {
    const appSrc = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8')
    const overlayMatches = appSrc.match(/variant="overlay"/g) ?? []
    assert.equal(
      overlayMatches.length,
      4,
      'Expected CartDrawer, ProductDetailModal, LocationModal, and AuthModal to be wrapped in overlay error boundaries',
    )

    const footerSrc = readFileSync(
      resolve(process.cwd(), 'src/components/Footer.tsx'),
      'utf8',
    )
    assert.match(footerSrc, /onNavigateView\('privacy'\)/)
    assert.match(footerSrc, /onNavigateView\('terms'\)/)
    assert.match(footerSrc, /onNavigateView\('refund'\)/)

    for (const lang of ['en', 'kn', 'te', 'hi'] as const) {
      for (const docKind of ['privacy', 'terms', 'refund'] as const) {
        const doc = LEGAL_CONTENT[lang][docKind]
        assert.ok(doc.sections.length >= 2, `Missing sections for ${lang}/${docKind}`)
        assert.ok(
          doc.sections.some((s) => Boolean(s.ownerNote?.label && s.ownerNote?.text)),
          `Missing owner review disclosure for ${lang}/${docKind}`,
        )
      }
    }

    for (const dict of [
      EN_TRANSLATIONS,
      KN_TRANSLATIONS,
      TE_TRANSLATIONS,
      HI_TRANSLATIONS,
    ]) {
      for (const value of [
        dict.emptyMarketplaceTitle,
        dict.emptyMarketplaceDesc,
        dict.emptyMarketplaceRefreshBtn,
        dict.catalogLoadErrorDesc,
        dict.footerLegalTitle,
        dict.legalDraftBadge,
        dict.legalDraftNotice,
        dict.legalPrivacyTitle,
        dict.legalTermsTitle,
        dict.legalRefundTitle,
        dict.notFoundTitle,
        dict.notFoundDesc,
        dict.notFoundBackBtn,
      ]) {
        assert.ok(value.trim().length > 0)
      }
    }
  })
})
