import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it } from 'node:test'

import { EN_TRANSLATIONS } from '../src/i18n/en.ts'
import { HI_TRANSLATIONS } from '../src/i18n/hi.ts'
import { KN_TRANSLATIONS } from '../src/i18n/kn.ts'
import { TE_TRANSLATIONS } from '../src/i18n/te.ts'

describe('Phase 13.2 Final UI Polish', () => {
  it('uses business-specific verification filter labels across all 4 languages in AdminDashboardView', () => {
    const adminSrc = readFileSync(
      resolve(process.cwd(), 'src/components/AdminDashboardView.tsx'),
      'utf8',
    )

    // Ensure Business Verification tab uses t.businessVerificationLabels and never reuses farmerVerificationLabels
    const bizSectionStart = adminSrc.indexOf(": adminTab === 'businesses' ? (")
    assert.ok(bizSectionStart > -1)
    const bizSectionSlice = adminSrc.slice(bizSectionStart, bizSectionStart + 2500)
    assert.match(bizSectionSlice, /t\.businessVerificationLabels\.pending/)
    assert.match(bizSectionSlice, /t\.businessVerificationLabels\.approved/)
    assert.match(bizSectionSlice, /t\.businessVerificationLabels\.rejected/)
    assert.doesNotMatch(bizSectionSlice, /t\.farmerVerificationLabels/)

    for (const [lang, dict] of [
      ['en', EN_TRANSLATIONS],
      ['kn', KN_TRANSLATIONS],
      ['te', TE_TRANSLATIONS],
      ['hi', HI_TRANSLATIONS],
    ] as const) {
      assert.ok(
        dict.businessVerificationLabels.approved.trim().length > 0,
        `Missing business approved label in ${lang}`,
      )
      assert.notEqual(
        dict.businessVerificationLabels.approved,
        dict.farmerVerificationLabels.approved,
        `Expected distinct business approved label vs farmer approved label in ${lang}`,
      )
    }
  })

  it('toggles NotificationCentre closed when header bell is clicked while preserving Escape and close button', () => {
    const appSrc = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8')
    const headerSrc = readFileSync(
      resolve(process.cwd(), 'src/components/Header.tsx'),
      'utf8',
    )
    const centreSrc = readFileSync(
      resolve(process.cwd(), 'src/components/NotificationCentre.tsx'),
      'utf8',
    )
    const indexCss = readFileSync(
      resolve(process.cwd(), 'src/index.css'),
      'utf8',
    )

    assert.match(
      appSrc,
      /const handleOpenNotifications = useCallback\(\(\) => \{\s*if \(isNotificationsOpen\) \{\s*setIsNotificationsOpen\(false\)\s*return\s*\}/,
    )
    assert.match(headerSrc, /onClick=\{onOpenNotifications\}/)
    assert.match(headerSrc, /aria-expanded=\{isNotificationsOpen\}/)
    assert.match(centreSrc, /event\.key === 'Escape'/)
    assert.match(centreSrc, /onClick=\{onClose\}/)
    assert.match(indexCss, /\.drawer-backdrop\s*\{[\s\S]*?position:\s*fixed;/)
    assert.match(indexCss, /\.modal-backdrop\s*\{[\s\S]*?position:\s*fixed;/)
    assert.match(indexCss, /\.drawer-close-btn\s*\{[\s\S]*?width:\s*36px;/)
    assert.match(indexCss, /\.drawer-close-btn__icon\s*\{[\s\S]*?width:\s*20px;/)
    assert.match(indexCss, /@keyframes\s+slideLeft\s*\{/)
  })

  it('uses an accessible PageLoadingFallback instead of notification loading text during route lazy-loading', () => {
    const fallbackSrc = readFileSync(
      resolve(process.cwd(), 'src/components/PageLoadingFallback.tsx'),
      'utf8',
    )
    const appSrc = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8')

    assert.match(fallbackSrc, /role="status"/)
    assert.match(fallbackSrc, /aria-live="polite"/)
    assert.match(fallbackSrc, /aria-busy="true"/)
    assert.match(fallbackSrc, /aria-hidden="true"/)

    assert.match(appSrc, /<PageLoadingFallback label=\{t\.pageLoadingLabel\} \/>/)
    assert.doesNotMatch(
      appSrc,
      /<Suspense[\s\S]{0,240}t\.notifications\.loadingLabel/,
    )

    for (const [lang, dict] of [
      ['en', EN_TRANSLATIONS],
      ['kn', KN_TRANSLATIONS],
      ['te', TE_TRANSLATIONS],
      ['hi', HI_TRANSLATIONS],
    ] as const) {
      assert.ok(
        dict.pageLoadingLabel.trim().length > 0,
        `Missing pageLoadingLabel in ${lang}`,
      )
      assert.notEqual(
        dict.pageLoadingLabel,
        dict.notifications.loadingLabel,
        `pageLoadingLabel should not match notifications.loadingLabel in ${lang}`,
      )
    }
  })

  it('blocks unauthenticated FarmerDashboardView preview controls and guest checkout textarea outside demo mode', () => {
    const farmerSrc = readFileSync(
      resolve(process.cwd(), 'src/components/FarmerDashboardView.tsx'),
      'utf8',
    )
    const cartSrc = readFileSync(
      resolve(process.cwd(), 'src/components/CartDrawer.tsx'),
      'utf8',
    )
    const appSrc = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8')

    assert.match(farmerSrc, /allowGuestPreview = false/)
    assert.match(farmerSrc, /const isGuestPreview = allowGuestPreview && !authUser && !authLoading/)
    assert.match(appSrc, /products=\{authAccount \? farmerProducts : demoSampleMode \? products : \[\]\}/)
    assert.match(appSrc, /allowGuestPreview=\{demoSampleMode\}/)

    assert.match(cartSrc, /\) : !requiresAuthForCheckout \? \(/)
    assert.match(cartSrc, /: requiresAuthForCheckout\s*\?\s*t\.checkoutAuthRequiredBtn/)
  })
})
