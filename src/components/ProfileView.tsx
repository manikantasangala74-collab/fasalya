import { useState } from 'react'
import {
  LANGUAGE_OPTIONS,
  localizeDefaultToken,
  TRANSLATIONS,
} from '../i18n/translations'
import type {
  AppView,
  AuthenticatedAccountInfo,
  AuthModalMode,
  BuyerSegment,
  CustomerProfile,
  FarmerProfile,
  LanguageCode,
  UserRole,
} from '../types/marketplace'
import {
  formatDeliveryAddressSnapshot,
  validateDeliveryAddressInput,
  type DeliveryAddressInput,
  type DeliveryAddressRecord,
} from '../services/deliveryAddressUtils'
import { formatNotificationTimestamp } from '../services/notificationUtils'
import { getPermittedSegmentsForRole } from '../services/orderUtils'
import { FarmerOnboardingForm } from './FarmerOnboardingForm'
import { CheckCircleIcon, MapPinIcon, TrashIcon, UserFarmerIcon } from './Icons'
import './ProfileView.css'

interface ProfileViewProps {
  customerProfile: CustomerProfile
  farmerProfile: FarmerProfile
  authUser: AuthenticatedAccountInfo | null
  authLoading: boolean
  isSigningOut: boolean
  farmerSubmitting?: boolean
  farmerError?: string | null
  farmerSuccess?: string | null
  customerProfileSubmitting?: boolean
  customerProfileError?: string | null
  customerProfileSuccess?: string | null
  savedAddresses?: DeliveryAddressRecord[]
  addressesLoading?: boolean
  addressSubmitting?: boolean
  addressError?: string | null
  emailConsentUpdating?: boolean
  emailConsentError?: string | null
  emailConsentSuccess?: string | null
  language: LanguageCode
  onClearFarmerFeedback?: () => void
  onClearCustomerProfileFeedback?: () => void
  onClearAddressFeedback?: () => void
  onClearEmailConsentFeedback?: () => void
  onUpdateEmailConsent?: (nextEnabled: boolean) => Promise<boolean> | void
  onCreateAddress?: (input: DeliveryAddressInput) => Promise<boolean>
  onUpdateAddress?: (addressId: string, input: DeliveryAddressInput) => Promise<boolean>
  onSetDefaultAddress?: (addressId: string) => Promise<void> | void
  onDeleteAddress?: (addressId: string) => Promise<void> | void
  onUpdateCustomerProfile: (next: CustomerProfile) => Promise<boolean> | boolean | void
  onUpdateFarmerProfile: (next: FarmerProfile) => Promise<boolean | void> | void
  onLanguageChange: (lang: LanguageCode) => void
  onNavigateView: (view: AppView) => void
  onOpenAuth: (mode: AuthModalMode, role: UserRole) => void
  onSignOut: () => Promise<void>
}

interface AddressFormState {
  label: string
  recipientName: string
  phone: string
  addressLine: string
  area: string
  city: string
  state: string
  pincode: string
  isDefault: boolean
}

const EMPTY_ADDRESS_FORM: AddressFormState = {
  label: 'Home',
  recipientName: '',
  phone: '',
  addressLine: '',
  area: '',
  city: '',
  state: '',
  pincode: '',
  isDefault: false,
}

export function ProfileView({
  customerProfile,
  farmerProfile,
  authUser,
  authLoading,
  isSigningOut,
  farmerSubmitting = false,
  farmerError = null,
  farmerSuccess = null,
  customerProfileSubmitting = false,
  customerProfileError = null,
  customerProfileSuccess = null,
  savedAddresses = [],
  addressesLoading = false,
  addressSubmitting = false,
  addressError = null,
  emailConsentUpdating = false,
  emailConsentError = null,
  emailConsentSuccess = null,
  language,
  onClearFarmerFeedback,
  onClearCustomerProfileFeedback,
  onClearAddressFeedback,
  onClearEmailConsentFeedback,
  onUpdateEmailConsent,
  onCreateAddress,
  onUpdateAddress,
  onSetDefaultAddress,
  onDeleteAddress,
  onUpdateCustomerProfile,
  onUpdateFarmerProfile,
  onLanguageChange,
  onNavigateView,
  onOpenAuth,
  onSignOut,
}: ProfileViewProps) {
  const t = TRANSLATIONS[language]
  const [profileTab, setProfileTab] = useState<'customer' | 'farmer'>('customer')
  const [customerEdits, setCustomerEdits] = useState<Partial<CustomerProfile> | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [isAddressFormOpen, setIsAddressFormOpen] = useState(false)
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null)
  const [addressForm, setAddressForm] = useState<AddressFormState>(EMPTY_ADDRESS_FORM)
  const [addressValidationError, setAddressValidationError] = useState<string | null>(null)
  const [confirmDeleteAddressId, setConfirmDeleteAddressId] = useState<string | null>(null)

  const customerDraft: CustomerProfile = customerEdits
    ? { ...customerProfile, ...customerEdits }
    : customerProfile

  const summaryName = authUser
    ? profileTab === 'customer'
      ? customerProfile.fullName || authUser.fullName
      : farmerProfile.farmerName || authUser.fullName
    : profileTab === 'customer'
      ? customerProfile.fullName
      : farmerProfile.farmerName

  const summaryMeta = authUser
    ? profileTab === 'customer'
      ? `${authUser.email} • ${t.roleLabels[authUser.role]}`
      : farmerProfile.farmName
        ? `${farmerProfile.farmName} • ${farmerProfile.district}`
        : `${authUser.email} • ${t.roleLabels[authUser.role]}`
    : profileTab === 'customer'
      ? `${customerProfile.city} • ${t.segments[customerProfile.defaultSegment]}`
      : `${farmerProfile.farmName} • ${farmerProfile.district}`

  const updateCustomerField = <K extends keyof CustomerProfile>(
    key: K,
    value: CustomerProfile[K],
    clearError = false,
  ) => {
    setCustomerEdits((prev) => ({ ...(prev ?? {}), [key]: value }))
    onClearCustomerProfileFeedback?.()
    if (clearError) setErrorMsg(null)
  }

  const handleSaveCustomer = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (customerProfileSubmitting) return
    onClearCustomerProfileFeedback?.()
    if (!customerDraft.fullName.trim() || !customerDraft.phone.trim()) {
      setErrorMsg(t.validation.requiredNamePhone)
      return
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerDraft.email.trim())) {
      setErrorMsg(t.validation.invalidEmail)
      return
    }
    setErrorMsg(null)
    const saved = await onUpdateCustomerProfile(customerDraft)
    if (saved !== false) {
      setCustomerEdits(null)
    }
  }

  const farmerVerificationStatus = authUser?.hasFarmerProfile
    ? (authUser.farmerVerificationStatus ?? 'pending')
    : null

  const businessVerificationStatus =
    authUser && (authUser.role === 'restaurant' || authUser.role === 'retailer')
      ? authUser.businessVerificationStatus === 'approved' ||
        authUser.businessVerificationStatus === 'rejected'
        ? authUser.businessVerificationStatus
        : 'pending'
      : null

  const isBusinessVerified = Boolean(
    authUser?.isBusinessVerified && authUser.businessVerificationStatus === 'approved',
  )

  const permittedSegments: BuyerSegment[] = authUser
    ? getPermittedSegmentsForRole(authUser.role, isBusinessVerified)
    : ['household', 'horeca', 'retailer']

  const emailConsentEnabled = authUser?.emailNotificationsEnabled === true
  const emailConsentUpdatedLabel = authUser?.emailConsentUpdatedAt
    ? formatNotificationTimestamp(authUser.emailConsentUpdatedAt, language)
    : null

  const openNewAddressForm = () => {
    onClearAddressFeedback?.()
    setAddressValidationError(null)
    setEditingAddressId(null)
    setAddressForm({
      ...EMPTY_ADDRESS_FORM,
      recipientName: customerProfile.fullName || authUser?.fullName || '',
      phone: customerProfile.phone || authUser?.phone || '',
      city: customerProfile.city || authUser?.city || '',
      isDefault: savedAddresses.length === 0,
    })
    setIsAddressFormOpen(true)
  }

  const openEditAddressForm = (addr: DeliveryAddressRecord) => {
    onClearAddressFeedback?.()
    setAddressValidationError(null)
    setEditingAddressId(addr.id)
    setAddressForm({
      label: addr.label || 'Home',
      recipientName: addr.recipientName,
      phone: addr.phone,
      addressLine: addr.addressLine,
      area: addr.area,
      city: addr.city,
      state: addr.state,
      pincode: addr.pincode,
      isDefault: addr.isDefault,
    })
    setIsAddressFormOpen(true)
  }

  const handleSaveAddress = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    onClearAddressFeedback?.()
    const issue = validateDeliveryAddressInput(addressForm)
    if (issue === 'required') {
      setAddressValidationError(t.validation.requiredNamePhone)
      return
    }
    if (issue === 'phone') {
      setAddressValidationError(t.validation.invalidPhone)
      return
    }
    if (issue === 'pincode') {
      setAddressValidationError(t.validation.invalidPincode)
      return
    }
    setAddressValidationError(null)

    const payload: DeliveryAddressInput = {
      label: addressForm.label.trim() || 'Home',
      recipientName: addressForm.recipientName.trim(),
      phone: addressForm.phone.trim(),
      addressLine: addressForm.addressLine.trim(),
      area: addressForm.area.trim(),
      city: addressForm.city.trim(),
      state: addressForm.state.trim(),
      pincode: addressForm.pincode.trim(),
      isDefault: addressForm.isDefault,
    }

    const ok = editingAddressId
      ? await onUpdateAddress?.(editingAddressId, payload)
      : await onCreateAddress?.(payload)

    if (ok !== false) {
      setIsAddressFormOpen(false)
      setEditingAddressId(null)
    }
  }

  return (
    <section className="profile-view" id="profile-view">
      <div className="container">
        <div className="profile-view__header">
          <div>
            <span className="section-kicker">{t.profileEyebrow}</span>
            <h1>{t.profileTitle}</h1>
            <p>{t.profileSubtitle}</p>
          </div>

          <div className="profile-auth-actions">
            {authLoading ? (
              <span className="profile-auth-pill">{t.checkingSessionLabel}</span>
            ) : authUser ? (
              <>
                <span className="profile-auth-pill" title={authUser.email}>
                  <CheckCircleIcon className="profile-auth-pill__icon" />
                  <span>{authUser.email}</span>
                </span>
                <button
                  type="button"
                  className="btn btn-secondary profile-logout-btn"
                  onClick={() => void onSignOut()}
                  disabled={isSigningOut}
                >
                  {isSigningOut ? t.loggingOut : t.logoutBtn}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => onOpenAuth('login', profileTab === 'farmer' ? 'farmer' : 'buyer')}
                >
                  {t.loginModalBtn}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => onOpenAuth('signup', profileTab === 'farmer' ? 'farmer' : 'buyer')}
                >
                  {t.registerAccountBtn}
                </button>
              </>
            )}
          </div>
        </div>

        <div className="profile-layout">
          <aside className="profile-sidebar">
            <div className="profile-summary-card">
              <div className="profile-avatar">
                <UserFarmerIcon className="profile-avatar__icon" />
              </div>
              <div className="profile-summary-card__body">
                <strong>{summaryName}</strong>
                <span>{summaryMeta}</span>
              </div>
            </div>

            {authUser && (
              <div className="profile-nav-card profile-account-card">
                <h3>{t.accountInfoTitle}</h3>
                <dl className="profile-account-dl">
                  <div>
                    <dt>{t.labelFullName}</dt>
                    <dd>{authUser.fullName}</dd>
                  </div>
                  <div>
                    <dt>{t.labelAuthEmail}</dt>
                    <dd className="profile-account-dl__email">{authUser.email}</dd>
                  </div>
                  <div>
                    <dt>{t.labelAccountRole}</dt>
                    <dd>{t.roleLabels[authUser.role]}</dd>
                  </div>
                  {farmerVerificationStatus && (
                    <div>
                      <dt>{t.labelVerificationStatus}</dt>
                      <dd>
                        <span
                          className={`verification-badge verification-badge--${farmerVerificationStatus}`}
                        >
                          {t.farmerVerificationLabels[farmerVerificationStatus]}
                        </span>
                      </dd>
                    </div>
                  )}
                  {businessVerificationStatus && (
                    <div>
                      <dt>{t.adminTabBusinesses}</dt>
                      <dd>
                        <span
                          className={`verification-badge verification-badge--${businessVerificationStatus}`}
                        >
                          {t.businessVerificationLabels[businessVerificationStatus]}
                        </span>
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt>{t.labelSessionStatus}</dt>
                    <dd className="profile-session-status">{t.sessionActiveLabel}</dd>
                  </div>
                </dl>
              </div>
            )}

            <div className="profile-nav-card">
              <h3>{t.quickLinksTitle}</h3>
              <button
                type="button"
                className="profile-quick-link"
                onClick={() => onNavigateView('orders')}
              >
                {t.linkOrders}
              </button>
              <button
                type="button"
                className="profile-quick-link"
                onClick={() => onNavigateView('bulk')}
              >
                {t.linkBulk}
              </button>
              <button
                type="button"
                className="profile-quick-link"
                onClick={() => onNavigateView('farmer')}
              >
                {t.linkFarmer}
              </button>
              {authUser?.isAdmin && (
                <button
                  type="button"
                  className="profile-quick-link"
                  onClick={() => onNavigateView('admin')}
                >
                  {t.linkAdmin}
                </button>
              )}
            </div>

            <div className="profile-nav-card">
              <h3>{t.appLanguageTitle}</h3>
              <div className="profile-lang-grid">
                {LANGUAGE_OPTIONS.map((opt) => (
                  <button
                    key={opt.code}
                    type="button"
                    className={`qcom-tab ${language === opt.code ? 'qcom-tab--active' : ''}`}
                    onClick={() => onLanguageChange(opt.code)}
                  >
                    {opt.nativeLabel}
                  </button>
                ))}
              </div>
            </div>
          </aside>

          <div className="profile-main-card">
            <div className="profile-role-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={profileTab === 'customer'}
                className={`auth-tab ${profileTab === 'customer' ? 'auth-tab--active' : ''}`}
                onClick={() => {
                  setProfileTab('customer')
                  setErrorMsg(null)
                  onClearFarmerFeedback?.()
                }}
              >
                {t.tabCustomerProfile}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={profileTab === 'farmer'}
                className={`auth-tab ${profileTab === 'farmer' ? 'auth-tab--active' : ''}`}
                onClick={() => {
                  setProfileTab('farmer')
                  setErrorMsg(null)
                  onClearFarmerFeedback?.()
                }}
              >
                {t.tabFarmerProfile}
              </button>
            </div>

            {profileTab === 'customer' ? (
              <div>
              {businessVerificationStatus && (
                <div
                  className={`verification-banner verification-banner--${businessVerificationStatus}`}
                  role="status"
                >
                  <div className="verification-banner__header">
                    <strong>{t.businessVerificationLabels[businessVerificationStatus]}</strong>
                    <span
                      className={`verification-badge verification-badge--${businessVerificationStatus}`}
                    >
                      {t.roleLabels[authUser!.role]}
                    </span>
                  </div>
                  <p>
                    {businessVerificationStatus === 'approved'
                      ? t.businessApprovedNotice
                      : businessVerificationStatus === 'rejected'
                        ? t.businessRejectedNotice
                        : t.businessPendingNotice}
                  </p>
                  {businessVerificationStatus === 'rejected' &&
                    authUser?.businessRejectionReason && (
                      <p className="verification-banner__reason">
                        <strong>{t.adminRejectionReasonLabel}:</strong>{' '}
                        {authUser.businessRejectionReason}
                      </p>
                    )}
                </div>
              )}

              <form className="profile-form" onSubmit={(e) => void handleSaveCustomer(e)} noValidate>
                <div className="profile-form-grid">
                  <label className="form-field">
                    <span>{t.labelFullName}</span>
                    <input
                      type="text"
                      required
                      value={customerDraft.fullName}
                      onChange={(e) => updateCustomerField('fullName', e.target.value, true)}
                    />
                  </label>

                  <label className="form-field">
                    <span>{t.labelPhone}</span>
                    <input
                      type="tel"
                      required
                      value={customerDraft.phone}
                      onChange={(e) => updateCustomerField('phone', e.target.value, true)}
                    />
                  </label>

                  <label className="form-field">
                    <span>{t.labelEmail}</span>
                    <input
                      type="email"
                      required
                      value={customerDraft.email}
                      onChange={(e) => updateCustomerField('email', e.target.value, true)}
                    />
                  </label>

                  <label className="form-field">
                    <span>{t.labelAccountType}</span>
                    <select
                      value={
                        permittedSegments.includes(customerDraft.defaultSegment)
                          ? customerDraft.defaultSegment
                          : permittedSegments[0]
                      }
                      onChange={(e) =>
                        updateCustomerField('defaultSegment', e.target.value as BuyerSegment)
                      }
                    >
                      {permittedSegments.includes('household') && (
                        <option value="household">{t.optHousehold}</option>
                      )}
                      {permittedSegments.includes('horeca') && (
                        <option value="horeca">{t.optHoreca}</option>
                      )}
                      {permittedSegments.includes('retailer') && (
                        <option value="retailer">{t.optRetailer}</option>
                      )}
                    </select>
                  </label>

                  <label className="form-field">
                    <span>{t.labelBusinessName}</span>
                    <input
                      type="text"
                      value={customerDraft.businessName}
                      onChange={(e) => updateCustomerField('businessName', e.target.value)}
                    />
                  </label>

                  <label className="form-field">
                    <span>{t.labelCity}</span>
                    <input
                      type="text"
                      required
                      value={customerDraft.city}
                      onChange={(e) => updateCustomerField('city', e.target.value)}
                    />
                  </label>
                </div>

                <label className="form-field">
                  <span>{t.labelSavedAddress}</span>
                  <div className="address-input-wrap">
                    <MapPinIcon className="address-input-wrap__icon" />
                    <input
                      type="text"
                      required
                      value={customerDraft.savedAddress}
                      onChange={(e) => updateCustomerField('savedAddress', e.target.value)}
                    />
                  </div>
                </label>

                {(errorMsg || customerProfileError) && (
                  <p className="form-error-msg" role="alert">
                    {errorMsg ?? customerProfileError}
                  </p>
                )}

                {customerProfileSuccess && !errorMsg && !customerProfileError && (
                  <p className="form-success-msg" role="status">
                    {customerProfileSuccess}
                  </p>
                )}

                <button
                  type="submit"
                  className="btn btn-primary profile-save-btn"
                  disabled={customerProfileSubmitting}
                >
                  <CheckCircleIcon className="profile-save-btn__icon" />
                  {customerProfileSubmitting ? t.profileSaving : t.btnSaveBuyerProfile}
                </button>
              </form>

              {authUser && (
                <div className="profile-addresses-section">
                  <div className="profile-addresses-section__header">
                    <h3>{t.savedAddressesTitle}</h3>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={addressSubmitting}
                      onClick={openNewAddressForm}
                    >
                      + {t.addAddressBtn}
                    </button>
                  </div>

                  {isAddressFormOpen && (
                    <form
                      className="profile-address-form"
                      onSubmit={(e) => void handleSaveAddress(e)}
                      noValidate
                    >
                      <h4>{editingAddressId ? t.editAddressTitle : t.newAddressTitle}</h4>
                      <div className="profile-form-grid">
                        <label className="form-field">
                          <span>{t.labelAddressLabel}</span>
                          <input
                            type="text"
                            disabled={addressSubmitting}
                            placeholder={t.placeholderAddressLabel}
                            value={addressForm.label}
                            onChange={(e) =>
                              setAddressForm({ ...addressForm, label: e.target.value })
                            }
                          />
                        </label>
                        <label className="form-field">
                          <span>{t.labelRecipientName} *</span>
                          <input
                            type="text"
                            required
                            disabled={addressSubmitting}
                            value={addressForm.recipientName}
                            onChange={(e) => {
                              setAddressForm({ ...addressForm, recipientName: e.target.value })
                              setAddressValidationError(null)
                            }}
                          />
                        </label>
                        <label className="form-field">
                          <span>{t.labelPhone} *</span>
                          <input
                            type="tel"
                            required
                            disabled={addressSubmitting}
                            value={addressForm.phone}
                            onChange={(e) => {
                              setAddressForm({ ...addressForm, phone: e.target.value })
                              setAddressValidationError(null)
                            }}
                          />
                        </label>
                        <label className="form-field">
                          <span>{t.labelPincode} *</span>
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            required
                            disabled={addressSubmitting}
                            value={addressForm.pincode}
                            onChange={(e) => {
                              setAddressForm({ ...addressForm, pincode: e.target.value })
                              setAddressValidationError(null)
                            }}
                          />
                        </label>
                        <label className="form-field">
                          <span>{t.labelAddressLine} *</span>
                          <input
                            type="text"
                            required
                            disabled={addressSubmitting}
                            value={addressForm.addressLine}
                            onChange={(e) => {
                              setAddressForm({ ...addressForm, addressLine: e.target.value })
                              setAddressValidationError(null)
                            }}
                          />
                        </label>
                        <label className="form-field">
                          <span>{t.labelArea} *</span>
                          <input
                            type="text"
                            required
                            disabled={addressSubmitting}
                            value={addressForm.area}
                            onChange={(e) => {
                              setAddressForm({ ...addressForm, area: e.target.value })
                              setAddressValidationError(null)
                            }}
                          />
                        </label>
                        <label className="form-field">
                          <span>{t.labelCity} *</span>
                          <input
                            type="text"
                            required
                            disabled={addressSubmitting}
                            value={addressForm.city}
                            onChange={(e) => {
                              setAddressForm({ ...addressForm, city: e.target.value })
                              setAddressValidationError(null)
                            }}
                          />
                        </label>
                        <label className="form-field">
                          <span>{t.labelState}</span>
                          <input
                            type="text"
                            disabled={addressSubmitting}
                            value={addressForm.state}
                            onChange={(e) =>
                              setAddressForm({ ...addressForm, state: e.target.value })
                            }
                          />
                        </label>
                      </div>

                      <label className="profile-address-default-check">
                        <input
                          type="checkbox"
                          disabled={addressSubmitting}
                          checked={addressForm.isDefault}
                          onChange={(e) =>
                            setAddressForm({ ...addressForm, isDefault: e.target.checked })
                          }
                        />
                        <span>{t.setAsDefaultBtn}</span>
                      </label>

                      {(addressValidationError || addressError) && (
                        <p className="form-error-msg" role="alert">
                          {addressValidationError ?? addressError}
                        </p>
                      )}

                      <div className="farmer-onboarding-actions">
                        <button
                          type="submit"
                          className="btn btn-primary"
                          disabled={addressSubmitting}
                        >
                          {addressSubmitting ? t.authSubmitting : t.saveAddressBtn}
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          disabled={addressSubmitting}
                          onClick={() => {
                            setIsAddressFormOpen(false)
                            setEditingAddressId(null)
                            setAddressValidationError(null)
                            onClearAddressFeedback?.()
                          }}
                        >
                          {t.cancel}
                        </button>
                      </div>
                    </form>
                  )}

                  {!isAddressFormOpen && addressError && (
                    <p className="form-error-msg" role="alert">
                      {addressError}
                    </p>
                  )}

                  {addressesLoading ? (
                    <p className="profile-inline-notice">{t.authSubmitting}</p>
                  ) : savedAddresses.length === 0 ? (
                    <p className="profile-inline-notice">{t.noSavedAddressesNotice}</p>
                  ) : (
                    <div className="profile-address-list">
                      {savedAddresses.map((addr) => (
                        <div key={addr.id} className="profile-address-card">
                          <div className="profile-address-card__top">
                            <div>
                              <strong>{localizeDefaultToken(addr.label, language)}</strong>
                              {addr.isDefault && (
                                <span className="profile-default-pill">
                                  {t.defaultAddressBadge}
                                </span>
                              )}
                            </div>
                            <span>{addr.phone}</span>
                          </div>
                          <p className="profile-address-card__recipient">{addr.recipientName}</p>
                          <p className="profile-address-card__line">
                            {formatDeliveryAddressSnapshot(addr)}
                          </p>
                          <div className="profile-address-card__actions">
                            <button
                              type="button"
                              className="btn btn-secondary farmer-btn-sm"
                              disabled={addressSubmitting}
                              onClick={() => openEditAddressForm(addr)}
                            >
                              {t.edit}
                            </button>
                            {!addr.isDefault && (
                              <button
                                type="button"
                                className="btn btn-secondary farmer-btn-sm"
                                disabled={addressSubmitting}
                                onClick={() => void onSetDefaultAddress?.(addr.id)}
                              >
                                {t.setAsDefaultBtn}
                              </button>
                            )}
                            {confirmDeleteAddressId === addr.id ? (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-accent farmer-btn-sm"
                                  disabled={addressSubmitting}
                                  onClick={() => {
                                    void onDeleteAddress?.(addr.id)
                                    setConfirmDeleteAddressId(null)
                                  }}
                                >
                                  {t.confirmDelete}
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-secondary farmer-btn-sm"
                                  onClick={() => setConfirmDeleteAddressId(null)}
                                >
                                  {t.cancel}
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                className="farmer-delete-btn"
                                disabled={addressSubmitting}
                                onClick={() => setConfirmDeleteAddressId(addr.id)}
                              >
                                <TrashIcon className="farmer-delete-btn__icon" />
                                {t.delete}
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
            ) : (
              <div className="profile-farmer-section">
                {!authUser && !authLoading && (
                  <div className="profile-inline-notice profile-inline-notice--action">
                    <div>
                      <strong>{t.farmerSignInPromptTitle}</strong>
                      <p>{t.farmerSignInPromptDesc}</p>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => onOpenAuth('login', 'farmer')}
                    >
                      {t.farmerSignInCta}
                    </button>
                  </div>
                )}

                {authUser && !authUser.hasFarmerProfile && (
                  <div className="profile-inline-notice">
                    <strong>{t.farmerOnboardingTitle}</strong>
                    <p>{t.farmerOnboardingSubtitle}</p>
                  </div>
                )}

                {farmerVerificationStatus && (
                  <div
                    className={`verification-banner verification-banner--${farmerVerificationStatus}`}
                    role="status"
                  >
                    <div className="verification-banner__header">
                      <strong>
                        {farmerVerificationStatus === 'approved'
                          ? t.farmerApprovedBannerTitle
                          : farmerVerificationStatus === 'rejected'
                            ? t.farmerRejectedBannerTitle
                            : t.farmerPendingBannerTitle}
                      </strong>
                      <span
                        className={`verification-badge verification-badge--${farmerVerificationStatus}`}
                      >
                        {t.farmerVerificationLabels[farmerVerificationStatus]}
                      </span>
                    </div>
                    <p>
                      {farmerVerificationStatus === 'approved'
                        ? t.farmerApprovedBannerDesc
                        : farmerVerificationStatus === 'rejected'
                          ? t.farmerRejectedBannerDesc
                          : t.farmerPendingBannerDesc}
                    </p>
                    {farmerVerificationStatus === 'rejected' &&
                      authUser?.farmerRejectionReason && (
                        <p className="verification-banner__reason">
                          <strong>{t.adminRejectionReasonLabel}:</strong>{' '}
                          {authUser.farmerRejectionReason}
                        </p>
                      )}
                  </div>
                )}

                <FarmerOnboardingForm
                  key={`${authUser?.userId ?? 'guest'}-${authUser?.hasFarmerProfile ? 'update' : authUser ? 'register' : 'preview'}`}
                  mode={
                    !authUser
                      ? 'preview'
                      : authUser.hasFarmerProfile
                        ? 'update'
                        : 'register'
                  }
                  initialProfile={farmerProfile}
                  language={language}
                  submitting={farmerSubmitting}
                  submitError={farmerError}
                  submitSuccess={farmerSuccess}
                  onClearFeedback={onClearFarmerFeedback}
                  onSubmit={onUpdateFarmerProfile}
                />
              </div>
            )}

            <section
              className="profile-consent-card"
              aria-labelledby="profile-email-consent-heading"
            >
              <div className="profile-consent-card__header">
                <div className="profile-consent-card__title-row">
                  <h3 id="profile-email-consent-heading">{t.emailConsentTitle}</h3>
                  <span className="profile-consent-optional-pill">
                    {t.emailConsentOptionalBadge}
                  </span>
                </div>
                <span
                  className={`profile-consent-status-pill ${
                    emailConsentEnabled
                      ? 'profile-consent-status-pill--on'
                      : 'profile-consent-status-pill--off'
                  }`}
                >
                  {emailConsentEnabled
                    ? t.emailConsentStatusOn
                    : t.emailConsentStatusOff}
                </span>
              </div>

              <p className="profile-consent-card__desc">{t.emailConsentDesc}</p>

              {authUser ? (
                <div className="profile-consent-control">
                  <div className="profile-consent-control__info">
                    <span className="profile-consent-control__label">
                      {t.emailConsentToggleLabel}
                    </span>
                    <span className="profile-consent-control__meta">
                      {t.emailConsentDeliveryEmailLabel}{' '}
                      <strong>{authUser.email}</strong>
                    </span>
                    {emailConsentUpdatedLabel && (
                      <span className="profile-consent-control__meta">
                        {t.emailConsentUpdatedLabel} {emailConsentUpdatedLabel}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={emailConsentEnabled}
                    aria-label={t.emailConsentToggleLabel}
                    className={`profile-consent-switch ${
                      emailConsentEnabled ? 'profile-consent-switch--on' : ''
                    }`}
                    disabled={authLoading || emailConsentUpdating}
                    onClick={() => {
                      onClearEmailConsentFeedback?.()
                      void onUpdateEmailConsent?.(!emailConsentEnabled)
                    }}
                  >
                    <span className="profile-consent-switch__track" aria-hidden="true">
                      <span className="profile-consent-switch__thumb" />
                    </span>
                    <span className="profile-consent-switch__text">
                      {emailConsentUpdating
                        ? t.emailConsentSaving
                        : emailConsentEnabled
                          ? t.emailConsentStatusOn
                          : t.emailConsentStatusOff}
                    </span>
                  </button>
                </div>
              ) : (
                !authLoading && (
                  <div className="profile-inline-notice profile-inline-notice--action">
                    <p>{t.emailConsentSignInNotice}</p>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() =>
                        onOpenAuth('login', profileTab === 'farmer' ? 'farmer' : 'buyer')
                      }
                    >
                      {t.emailConsentSignInBtn}
                    </button>
                  </div>
                )
              )}

              {emailConsentError && (
                <p className="form-error-msg profile-consent-feedback" role="alert">
                  {emailConsentError}
                </p>
              )}

              {emailConsentSuccess && (
                <p className="profile-consent-success" role="status">
                  {emailConsentSuccess}
                </p>
              )}
            </section>
          </div>
        </div>
      </div>
    </section>
  )
}
