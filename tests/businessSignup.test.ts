import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  buildSignupMetadata,
  isAllowedSignupAccountType,
  isBusinessSignupAccountType,
  normalizeSegmentForAccountRole,
  resolveAccountRoleFromSessionAndProfile,
  resolveSafeSignupRole,
  SIGNUP_ACCOUNT_TYPES,
  validateSignupInput,
} from '../src/services/authSignupUtils.ts'

describe('Phase 6 Restaurant & Retailer Signup Metadata and Validation', () => {
  it('builds safe Supabase signup metadata for customer, restaurant, and retailer accounts', () => {
    const customerMeta = buildSignupMetadata({
      flowRole: 'buyer',
      accountType: 'customer',
      fullName: 'Priya Nair',
      businessName: 'Should Be Ignored',
      language: 'en',
    })
    assert.deepEqual(customerMeta, {
      full_name: 'Priya Nair',
      role: 'customer',
      preferred_language: 'en',
    })

    const restaurantMeta = buildSignupMetadata({
      flowRole: 'buyer',
      accountType: 'restaurant',
      fullName: 'Rohan Kulkarni',
      businessName: '  GreenLeaf Bistro  ',
      language: 'hi',
    })
    assert.deepEqual(restaurantMeta, {
      full_name: 'Rohan Kulkarni',
      role: 'restaurant',
      preferred_language: 'hi',
      business_name: 'GreenLeaf Bistro',
    })

    const retailerMeta = buildSignupMetadata({
      flowRole: 'buyer',
      accountType: 'retailer',
      fullName: 'Suresh Gowda',
      businessName: 'Annapurna Supermart',
      language: 'kn',
    })
    assert.deepEqual(retailerMeta, {
      full_name: 'Suresh Gowda',
      role: 'retailer',
      preferred_language: 'kn',
      business_name: 'Annapurna Supermart',
    })
  })

  it('requires Business Name when Restaurant or Retailer is selected and keeps name/email/password checks', () => {
    const missingRestaurantBusiness = validateSignupInput({
      flowRole: 'buyer',
      accountType: 'restaurant',
      fullName: 'Rohan Kulkarni',
      email: 'kitchen@greenleaf.in',
      password: 'password123',
      businessName: '   ',
    })
    assert.equal(missingRestaurantBusiness.valid, false)
    assert.equal(missingRestaurantBusiness.issue, 'business_name_required')

    const missingRetailerBusiness = validateSignupInput({
      flowRole: 'buyer',
      accountType: 'retailer',
      fullName: 'Suresh Gowda',
      email: 'store@annapurna.in',
      password: 'password123',
      businessName: '',
    })
    assert.equal(missingRetailerBusiness.valid, false)
    assert.equal(missingRetailerBusiness.issue, 'business_name_required')

    const validCustomer = validateSignupInput({
      flowRole: 'buyer',
      accountType: 'customer',
      fullName: 'Priya Nair',
      email: 'priya@example.com',
      password: 'password123',
      businessName: '',
    })
    assert.equal(validCustomer.valid, true)

    const validRetailer = validateSignupInput({
      flowRole: 'buyer',
      accountType: 'retailer',
      fullName: 'Suresh Gowda',
      email: 'store@annapurna.in',
      password: 'password123',
      businessName: 'Annapurna Kirana',
    })
    assert.equal(validRetailer.valid, true)

    assert.equal(
      validateSignupInput({
        flowRole: 'buyer',
        accountType: 'restaurant',
        fullName: '   ',
        email: 'kitchen@greenleaf.in',
        password: 'password123',
        businessName: 'GreenLeaf Bistro',
      }).issue,
      'full_name_required',
    )

    assert.equal(
      validateSignupInput({
        flowRole: 'buyer',
        accountType: 'restaurant',
        fullName: 'Rohan',
        email: 'invalid-email',
        password: 'password123',
        businessName: 'GreenLeaf Bistro',
      }).issue,
      'invalid_email',
    )

    assert.equal(
      validateSignupInput({
        flowRole: 'buyer',
        accountType: 'restaurant',
        fullName: 'Rohan',
        email: 'kitchen@greenleaf.in',
        password: '123',
        businessName: 'GreenLeaf Bistro',
      }).issue,
      'password_too_short',
    )
  })

  it('prevents selecting or self-assigning farmer or admin roles in client signup', () => {
    assert.deepEqual(SIGNUP_ACCOUNT_TYPES, ['customer', 'restaurant', 'retailer'])
    assert.equal(isAllowedSignupAccountType('farmer'), false)
    assert.equal(isAllowedSignupAccountType('admin'), false)
    assert.equal(isBusinessSignupAccountType('restaurant', 'farmer'), false)

    assert.equal(
      validateSignupInput({
        flowRole: 'buyer',
        accountType: 'farmer',
        fullName: 'Attempt Farmer',
        email: 'f@example.com',
        password: 'password123',
        businessName: 'Farm',
      }).issue,
      'disallowed_role',
    )

    assert.equal(
      validateSignupInput({
        flowRole: 'buyer',
        accountType: 'admin',
        fullName: 'Attempt Admin',
        email: 'a@example.com',
        password: 'password123',
        businessName: 'HQ',
      }).issue,
      'disallowed_role',
    )

    assert.equal(resolveSafeSignupRole('admin', 'buyer'), 'customer')
    assert.equal(resolveSafeSignupRole('farmer', 'buyer'), 'customer')
    assert.equal(resolveSafeSignupRole('restaurant', 'farmer'), 'customer')

    const farmerFlowMeta = buildSignupMetadata({
      flowRole: 'farmer',
      accountType: 'restaurant',
      fullName: 'Deshmukh Organics',
      businessName: 'Ignored',
      language: 'en',
    })
    assert.equal(farmerFlowMeta.role, 'customer')
    assert.equal(farmerFlowMeta.business_name, undefined)
  })

  it('hydrates restaurant -> horeca and retailer -> retailer segments safely without trusting farmer/admin metadata', () => {
    assert.equal(
      resolveAccountRoleFromSessionAndProfile({ role: 'restaurant' }),
      'restaurant',
    )
    assert.equal(
      resolveAccountRoleFromSessionAndProfile({ role: 'retailer' }),
      'retailer',
    )
    assert.equal(
      resolveAccountRoleFromSessionAndProfile({ role: 'farmer' }),
      'customer',
    )
    assert.equal(
      resolveAccountRoleFromSessionAndProfile({ role: 'admin' }),
      'customer',
    )
    assert.equal(
      resolveAccountRoleFromSessionAndProfile({ role: 'restaurant' }, 'farmer'),
      'farmer',
    )

    // Unverified restaurant/retailer signups must stay in household until verified
    assert.equal(normalizeSegmentForAccountRole(undefined, 'restaurant', false), 'household')
    assert.equal(normalizeSegmentForAccountRole('horeca', 'restaurant', false), 'household')
    assert.equal(normalizeSegmentForAccountRole(undefined, 'retailer', false), 'household')
    assert.equal(normalizeSegmentForAccountRole('retailer', 'retailer', false), 'household')

    // Verified business accounts unlock their respective B2B wholesale segment
    assert.equal(normalizeSegmentForAccountRole(undefined, 'restaurant', true), 'horeca')
    assert.equal(normalizeSegmentForAccountRole('horeca', 'restaurant', true), 'horeca')
    assert.equal(normalizeSegmentForAccountRole('retailer', 'restaurant', true), 'horeca')
    assert.equal(normalizeSegmentForAccountRole('household', 'restaurant', true), 'household')

    assert.equal(normalizeSegmentForAccountRole(undefined, 'retailer', true), 'retailer')
    assert.equal(normalizeSegmentForAccountRole('retailer', 'retailer', true), 'retailer')
    assert.equal(normalizeSegmentForAccountRole('horeca', 'retailer', true), 'retailer')
    assert.equal(normalizeSegmentForAccountRole('household', 'retailer', true), 'household')

    assert.equal(normalizeSegmentForAccountRole('horeca', 'customer', true), 'household')
    assert.equal(normalizeSegmentForAccountRole('retailer', 'farmer', true), 'household')
  })
})
