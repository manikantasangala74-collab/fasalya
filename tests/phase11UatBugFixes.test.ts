import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { parseAuthRateLimitError } from '../src/services/authRateLimit.ts'
import { canManageLiveFarmerProducts } from '../src/services/farmerProductUtils.ts'
import {
  calculateRealizedFarmerEarnings,
  type FarmerIncomingOrderGroup,
} from '../src/services/orderUtils.ts'
import { EN_TRANSLATIONS } from '../src/i18n/en.ts'
import { HI_TRANSLATIONS } from '../src/i18n/hi.ts'
import { KN_TRANSLATIONS } from '../src/i18n/kn.ts'
import { TE_TRANSLATIONS } from '../src/i18n/te.ts'

describe('Phase 11.1 UAT Bug Fixes', () => {
  it('blocks pending and rejected farmers from publishing live products', () => {
    assert.equal(canManageLiveFarmerProducts(null), false)
    assert.equal(canManageLiveFarmerProducts(undefined), false)

    assert.equal(
      canManageLiveFarmerProducts({
        hasFarmerProfile: false,
        farmerVerificationStatus: 'approved',
        isFarmerVerified: true,
      }),
      false,
    )

    assert.equal(
      canManageLiveFarmerProducts({
        hasFarmerProfile: true,
        farmerProfileId: 'farmer-1',
        farmerVerificationStatus: 'pending',
        isFarmerVerified: false,
      }),
      false,
    )

    assert.equal(
      canManageLiveFarmerProducts({
        hasFarmerProfile: true,
        farmerProfileId: 'farmer-1',
        farmerVerificationStatus: 'pending',
        isFarmerVerified: true,
      }),
      false,
    )

    assert.equal(
      canManageLiveFarmerProducts({
        hasFarmerProfile: true,
        farmerProfileId: 'farmer-2',
        farmerVerificationStatus: 'rejected',
        isFarmerVerified: false,
      }),
      false,
    )

    assert.equal(
      canManageLiveFarmerProducts(
        {
          hasFarmerProfile: true,
          farmerProfileId: null,
          farmerVerificationStatus: 'approved',
          isFarmerVerified: true,
        },
        { requireProfileId: true },
      ),
      false,
    )

    assert.equal(
      canManageLiveFarmerProducts(
        {
          hasFarmerProfile: true,
          farmerProfileId: 'farmer-verified',
          farmerVerificationStatus: 'approved',
          isFarmerVerified: true,
        },
        { requireProfileId: true },
      ),
      true,
    )
  })

  it('extracts Auth cooldown seconds and handles non-rate-limit errors safely', () => {
    assert.deepEqual(
      parseAuthRateLimitError(
        new Error('For security purposes, you can only request this after 25 seconds.'),
      ),
      { isRateLimited: true, retryAfterSeconds: 25 },
    )

    assert.deepEqual(
      parseAuthRateLimitError({
        status: 429,
        code: 'over_email_send_rate_limit',
        message: 'Email rate limit exceeded',
      }),
      { isRateLimited: true, retryAfterSeconds: 60 },
    )

    assert.deepEqual(
      parseAuthRateLimitError(new Error('Invalid login credentials')),
      { isRateLimited: false, retryAfterSeconds: 0 },
    )
  })

  it('removes outdated Supabase-pending copy and provides complete EN/KN/TE/HI signup & verification messages', () => {
    const dictionaries = [
      EN_TRANSLATIONS,
      KN_TRANSLATIONS,
      TE_TRANSLATIONS,
      HI_TRANSLATIONS,
    ]

    for (const dict of dictionaries) {
      for (const value of [
        dict.sampleDataNotice,
        dict.ordersSubtitle,
        dict.authFootnote,
        dict.rfqSubtitle,
        dict.kpiPreviewMetric,
        dict.profileSubtitle,
        dict.farmerProductPendingNotice,
        dict.farmerProductRejectedNotice,
      ]) {
        assert.ok(value.trim().length > 0)
        assert.doesNotMatch(value, /Supabase backend pending|Supabase pending|will connect|drafted here|go live automatically/i)
      }

      assert.ok(dict.authSignupEmailVerifyNotice.trim().length > 0)
      assert.ok(dict.authSignupSignedInNotice.trim().length > 0)
      assert.ok(dict.authSignupFarmerContinueNotice.trim().length > 0)
      assert.ok(dict.authContinueToAppBtn.trim().length > 0)
      assert.ok(dict.authWaitCooldownBtn(15).includes('15'))
      assert.ok(dict.validation.userAlreadyRegistered.trim().length > 0)
      assert.ok(dict.validation.authRateLimitWithSeconds(30).includes('30'))
      assert.ok(dict.validation.authRateLimitGeneric.trim().length > 0)
      assert.ok(dict.placeholderFarmName.trim().length > 0)
      assert.ok(dict.placeholderDistrict.trim().length > 0)
      assert.ok(dict.placeholderState.trim().length > 0)
      assert.ok(dict.placeholderFpoId.trim().length > 0)
      assert.ok(dict.pauseListingBtn.trim().length > 0)
      assert.ok(dict.resumeListingBtn.trim().length > 0)
      assert.ok(dict.authCloseDialogAriaLabel.trim().length > 0)
      assert.notEqual(dict.authCloseDialogAriaLabel, dict.close)
      for (const token of [
        'Grade A',
        'Export Lot',
        'Morning Pick',
        'Fresh Harvest',
        'Picked 6 AM',
        'Orchard Lot',
        'Home',
      ]) {
        assert.ok(dict.commonDefaults[token]?.trim().length > 0)
      }
    }
  })

  it('excludes pending COD and cancelled orders from Farm Order Earnings until delivered/paid', () => {
    const groups: FarmerIncomingOrderGroup[] = [
      {
        orderId: 'ord-pending',
        orderNumber: 'FSL-PENDING',
        buyerName: 'Buyer A',
        buyerPhone: '9876543210',
        buyerSegment: 'household',
        deliveryAddressSnapshot: 'Pune',
        etaLabel: '18 mins',
        orderStatus: 'confirmed',
        paymentMethod: 'cod',
        paymentStatus: 'pending',
        currency: 'INR',
        paidAt: null,
        notes: '',
        createdAt: '2026-12-06T10:00:00Z',
        farmerSubtotal: 144,
        items: [
          {
            id: 'item-1',
            orderId: 'ord-pending',
            productId: 'p1',
            productName: 'Tomatoes',
            imageUrl: 'x',
            quantityKg: 3,
            unitPricePerKg: 48,
            pricingTier: 'retail',
            lineTotal: 144,
            itemStatus: 'confirmed',
            createdAt: '2026-12-06T10:00:00Z',
          },
        ],
      },
      {
        orderId: 'ord-cancelled',
        orderNumber: 'FSL-CANCEL',
        buyerName: 'Buyer B',
        buyerPhone: '9876543210',
        buyerSegment: 'household',
        deliveryAddressSnapshot: 'Pune',
        etaLabel: '18 mins',
        orderStatus: 'cancelled',
        paymentMethod: 'cod',
        paymentStatus: 'pending',
        currency: 'INR',
        paidAt: null,
        notes: '',
        createdAt: '2026-12-06T11:00:00Z',
        farmerSubtotal: 200,
        items: [
          {
            id: 'item-2',
            orderId: 'ord-cancelled',
            productId: 'p2',
            productName: 'Mangoes',
            imageUrl: 'y',
            quantityKg: 2,
            unitPricePerKg: 100,
            pricingTier: 'retail',
            lineTotal: 200,
            itemStatus: 'cancelled',
            createdAt: '2026-12-06T11:00:00Z',
          },
        ],
      },
      {
        orderId: 'ord-paid',
        orderNumber: 'FSL-PAID',
        buyerName: 'Buyer C',
        buyerPhone: '9876543210',
        buyerSegment: 'horeca',
        deliveryAddressSnapshot: 'Pune',
        etaLabel: '18 mins',
        orderStatus: 'delivered',
        paymentMethod: 'cod',
        paymentStatus: 'paid',
        currency: 'INR',
        paidAt: '2026-12-06T12:00:00Z',
        notes: '',
        createdAt: '2026-12-06T12:00:00Z',
        farmerSubtotal: 340,
        items: [
          {
            id: 'item-3',
            orderId: 'ord-paid',
            productId: 'p1',
            productName: 'Tomatoes',
            imageUrl: 'x',
            quantityKg: 10,
            unitPricePerKg: 34,
            pricingTier: 'wholesale',
            lineTotal: 340,
            itemStatus: 'delivered',
            createdAt: '2026-12-06T12:00:00Z',
          },
        ],
      },
    ]

    assert.equal(calculateRealizedFarmerEarnings(groups), 340)
  })
})
