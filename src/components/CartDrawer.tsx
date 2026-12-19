import { useEffect, useState } from 'react'
import {
  getLocalizedProduct,
  localizeDefaultToken,
  TRANSLATIONS,
} from '../i18n/translations'
import {
  formatDeliveryAddressSnapshot,
  validateDeliveryAddressInput,
  type DeliveryAddressInput,
  type DeliveryAddressRecord,
} from '../services/deliveryAddressUtils'
import { getLocalizedUnitText } from '../services/farmerProductUtils'
import {
  calculateSegmentCartSavings,
  calculateSegmentCartSubtotal,
  getEffectiveUnitPriceForSegment,
  getPermittedSegmentsForRole,
  partitionCartItemsForLiveCheckout,
  resolveEffectiveBuyerSegment,
} from '../services/orderUtils'
import type {
  AuthenticatedAccountInfo,
  AuthModalMode,
  BuyerSegment,
  CartItem,
  DeliveryLocation,
  LanguageCode,
  UserRole,
} from '../types/marketplace'
import {
  ArrowRightIcon,
  CloseIcon,
  MapPinIcon,
  MinusIcon,
  PlusIcon,
  ShoppingBagIcon,
  TrashIcon,
} from './Icons'
import './CartDrawer.css'

export interface CheckoutConfirmDetails {
  buyerName: string
  buyerPhone?: string
  buyerSegment: BuyerSegment
  deliveryAddressId?: string | null
  deliveryAddressSnapshot: string
  notes: string
}

interface CartDrawerProps {
  isOpen: boolean
  items: CartItem[]
  location: DeliveryLocation
  language: LanguageCode
  defaultBuyerName: string
  defaultSegment: BuyerSegment
  authUser: AuthenticatedAccountInfo | null
  savedAddresses: DeliveryAddressRecord[]
  allowGuestDemoCheckout?: boolean
  checkoutSubmitting?: boolean
  checkoutError?: string | null
  onClearCheckoutError?: () => void
  onOpenAuth?: (mode: AuthModalMode, role: UserRole) => void
  onSaveNewAddress?: (input: DeliveryAddressInput) => Promise<DeliveryAddressRecord | null>
  onClose: () => void
  onUpdateQuantity: (productId: string, nextQty: number) => void
  onRemoveItem: (productId: string) => void
  onRemoveSampleItems?: () => void
  onClearCart: () => void
  onPlaceOrder: (details: CheckoutConfirmDetails) => Promise<boolean | void> | void
}

export function CartDrawer({
  isOpen,
  items,
  location,
  language,
  defaultBuyerName,
  defaultSegment,
  authUser,
  savedAddresses,
  allowGuestDemoCheckout = false,
  checkoutSubmitting = false,
  checkoutError = null,
  onClearCheckoutError,
  onOpenAuth,
  onSaveNewAddress,
  onClose,
  onUpdateQuantity,
  onRemoveItem,
  onRemoveSampleItems,
  onClearCart,
  onPlaceOrder,
}: CartDrawerProps) {
  const t = TRANSLATIONS[language]
  const localizedLoc = t.locationCities[location.id] ?? {
    area: location.area,
    city: location.city,
    hubName: location.hubName,
  }
  const [step, setStep] = useState<'cart' | 'checkout'>('cart')
  const [buyerNameOverride, setBuyerNameOverride] = useState<string | null>(null)
  const [segmentOverride, setSegmentOverride] = useState<BuyerSegment | null>(null)
  const [selectedAddressChoice, setSelectedAddressChoice] = useState<string | null>(null)
  const [guestAddressOverride, setGuestAddressOverride] = useState<string | null>(null)
  const [newAddressDraft, setNewAddressDraft] = useState<{
    label: string
    phone: string | null
    addressLine: string
    area: string
    city: string
    state: string
    pincode: string
    saveToProfile: boolean
  }>({
    label: '',
    phone: null,
    addressLine: '',
    area: '',
    city: '',
    state: '',
    pincode: '',
    saveToProfile: true,
  })
  const [notes, setNotes] = useState('')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    if (!isOpen) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !checkoutSubmitting) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [checkoutSubmitting, isOpen, onClose])

  if (!isOpen) return null

  const isBusinessVerified = Boolean(
    authUser?.isBusinessVerified && authUser.businessVerificationStatus === 'approved',
  )

  const permittedSegments: BuyerSegment[] = authUser
    ? getPermittedSegmentsForRole(authUser.role, isBusinessVerified)
    : ['household']

  const effectiveSegment: BuyerSegment = authUser
    ? resolveEffectiveBuyerSegment(
        authUser.role,
        segmentOverride ?? defaultSegment,
        isBusinessVerified,
      )
    : 'household'

  const checkoutNewPhone = newAddressDraft.phone ?? authUser?.phone ?? ''

  const defaultSavedAddress =
    savedAddresses.find((a) => a.isDefault) ?? savedAddresses[0] ?? null

  const activeAddressChoice =
    selectedAddressChoice &&
    (selectedAddressChoice === 'new' ||
      savedAddresses.some((a) => a.id === selectedAddressChoice))
      ? selectedAddressChoice
      : defaultSavedAddress
        ? defaultSavedAddress.id
        : 'new'

  const selectedSavedAddress =
    activeAddressChoice !== 'new'
      ? (savedAddresses.find((a) => a.id === activeAddressChoice) ?? null)
      : null

  const buyerName =
    buyerNameOverride ??
    (selectedSavedAddress?.recipientName ||
      defaultBuyerName ||
      authUser?.fullName ||
      '')

  const guestAddressText =
    guestAddressOverride ??
    `${localizedLoc.area}, ${localizedLoc.city} ${location.pincode}`

  const subtotal = calculateSegmentCartSubtotal(items, effectiveSegment)
  const totalSavings = calculateSegmentCartSavings(items, effectiveSegment)
  const totalKg = items.reduce((sum, item) => sum + item.quantityKg, 0)

  const { liveItems, sampleItems } = partitionCartItemsForLiveCheckout(items)
  const hasLiveDbProducts = liveItems.length > 0
  const hasSamplePreviewItems = sampleItems.length > 0
  const requiresAuthForCheckout =
    !authUser && (hasLiveDbProducts || !allowGuestDemoCheckout)
  const sampleCheckoutBlocked = Boolean(authUser) && hasSamplePreviewItems

  const handleCheckoutSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    onClearCheckoutError?.()

    if (requiresAuthForCheckout) {
      setErrorMsg(t.checkoutAuthRequiredDesc)
      return
    }

    if (sampleCheckoutBlocked) {
      setErrorMsg(t.sampleCheckoutBlockedDesc)
      return
    }

    if (!buyerName.trim()) {
      setErrorMsg(t.validation.requiredNamePhone)
      return
    }

    if (!authUser) {
      if (!guestAddressText.trim()) {
        setErrorMsg(t.validation.requiredNamePhone)
        return
      }
      setErrorMsg(null)
      const ok = await onPlaceOrder({
        buyerName: buyerName.trim(),
        buyerSegment: effectiveSegment,
        deliveryAddressId: null,
        deliveryAddressSnapshot: guestAddressText.trim(),
        notes: notes.trim(),
      })
      if (ok !== false) {
        setStep('cart')
        setNotes('')
      }
      return
    }

    // Signed-in real checkout via create_checkout_order RPC
    if (selectedSavedAddress) {
      setErrorMsg(null)
      const ok = await onPlaceOrder({
        buyerName: buyerName.trim(),
        buyerPhone: selectedSavedAddress.phone || authUser.phone,
        buyerSegment: effectiveSegment,
        deliveryAddressId: selectedSavedAddress.id,
        deliveryAddressSnapshot: formatDeliveryAddressSnapshot(selectedSavedAddress),
        notes: notes.trim(),
      })
      if (ok !== false) {
        setStep('cart')
        setNotes('')
      }
      return
    }

    const addressInput: DeliveryAddressInput = {
      label: newAddressDraft.label.trim() || 'Home',
      recipientName: buyerName.trim(),
      phone: checkoutNewPhone.trim(),
      addressLine: newAddressDraft.addressLine.trim(),
      area: newAddressDraft.area.trim(),
      city: newAddressDraft.city.trim(),
      state: newAddressDraft.state.trim(),
      pincode: newAddressDraft.pincode.trim(),
      hubName: localizedLoc.hubName,
      estimatedEtaMinutes: location.etaMinutes,
      isDefault: savedAddresses.length === 0,
    }

    const addressIssue = validateDeliveryAddressInput(addressInput)
    if (addressIssue === 'required') {
      setErrorMsg(t.validation.requiredNamePhone)
      return
    }
    if (addressIssue === 'phone') {
      setErrorMsg(t.validation.invalidPhone)
      return
    }
    if (addressIssue === 'pincode') {
      setErrorMsg(t.validation.invalidPincode)
      return
    }

    let resolvedAddressId: string | null = null
    let resolvedSnapshot = [
      addressInput.addressLine,
      addressInput.area,
      addressInput.city,
      addressInput.state,
      addressInput.pincode,
    ]
      .filter(Boolean)
      .join(', ')

    if (newAddressDraft.saveToProfile && onSaveNewAddress) {
      const saved = await onSaveNewAddress(addressInput)
      if (!saved) {
        return
      }
      resolvedAddressId = saved.id
      resolvedSnapshot = formatDeliveryAddressSnapshot(saved)
      setSelectedAddressChoice(saved.id)
    }

    setErrorMsg(null)
    const ok = await onPlaceOrder({
      buyerName: buyerName.trim(),
      buyerPhone: addressInput.phone,
      buyerSegment: effectiveSegment,
      deliveryAddressId: resolvedAddressId,
      deliveryAddressSnapshot: resolvedSnapshot,
      notes: notes.trim(),
    })

    if (ok !== false) {
      setStep('cart')
      setNotes('')
      setNewAddressDraft({
        label: '',
        phone: null,
        addressLine: '',
        area: '',
        city: '',
        state: '',
        pincode: '',
        saveToProfile: true,
      })
    }
  }

  return (
    <div
      className="drawer-backdrop"
      onClick={() => {
        if (!checkoutSubmitting) onClose()
      }}
      role="presentation"
    >
      <aside
        className="cart-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={t.cartTitle}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="cart-drawer__header">
          <div>
            <h2>{step === 'cart' ? t.cartTitle : t.checkoutTitle}</h2>
            <p>
              {items.length === 0
                ? t.cartEmptySubtitle
                : `${totalKg} ${t.kg} • ${t.etaPrefix} ${location.etaMinutes} ${t.mins} (${localizedLoc.hubName})`}
            </p>
          </div>
          <button
            type="button"
            className="drawer-close-btn"
            disabled={checkoutSubmitting}
            onClick={onClose}
            aria-label={t.close}
          >
            <CloseIcon className="drawer-close-btn__icon" />
          </button>
        </div>

        <div className="cart-drawer__body">
          {items.length === 0 ? (
            <div className="cart-drawer__empty">
              <div className="cart-drawer__empty-icon-wrap">
                <ShoppingBagIcon className="cart-drawer__empty-icon" />
              </div>
              <h3>{t.cartEmptyTitle}</h3>
              <p>{t.cartEmptyDesc}</p>
              <a href="#marketplace" className="btn btn-primary" onClick={onClose}>
                {t.browseMarketplaceBtn}
              </a>
            </div>
          ) : step === 'cart' ? (
            <ul className="cart-list">
              {items.map((item) => {
                const localized = getLocalizedProduct(item.product, language)
                const unitText = getLocalizedUnitText(item.product, t.productUnits)
                const { unitPrice, pricingTier } = getEffectiveUnitPriceForSegment(
                  item.product,
                  item.quantityKg,
                  effectiveSegment,
                )

                return (
                  <li key={item.product.id} className="cart-item">
                    <img
                      src={item.product.image}
                      alt={localized.name}
                      className="cart-item__img"
                    />
                    <div className="cart-item__info">
                      <h4>{localized.name}</h4>
                      <p className="cart-item__farmer">
                        {item.product.farmerName} • ₹{unitPrice} / {unitText}
                        {pricingTier === 'wholesale' ? ` (${t.bulkRateTag})` : ''}
                      </p>
                      <div className="cart-item__controls">
                        <div className="qty-stepper">
                          <button
                            type="button"
                            className="qty-stepper__btn"
                            onClick={() =>
                              onUpdateQuantity(item.product.id, item.quantityKg - 1)
                            }
                            aria-label={`- ${localized.name}`}
                          >
                            <MinusIcon className="qty-stepper__icon" />
                          </button>
                          <span className="qty-stepper__value">
                            {item.quantityKg} {unitText}
                          </span>
                          <button
                            type="button"
                            className="qty-stepper__btn"
                            disabled={item.quantityKg >= item.product.stockKg}
                            onClick={() =>
                              onUpdateQuantity(item.product.id, item.quantityKg + 1)
                            }
                            aria-label={`+ ${localized.name}`}
                          >
                            <PlusIcon className="qty-stepper__icon" />
                          </button>
                        </div>

                        <strong className="cart-item__subtotal">
                          ₹{unitPrice * item.quantityKg}
                        </strong>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="cart-item__remove"
                      onClick={() => onRemoveItem(item.product.id)}
                      aria-label={`${t.delete} ${localized.name}`}
                    >
                      <TrashIcon className="cart-item__remove-icon" />
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <form
              id="checkout-review-form"
              className="checkout-form"
              onSubmit={(e) => void handleCheckoutSubmit(e)}
              noValidate
            >
              <div className="checkout-hub-banner">
                <MapPinIcon className="checkout-hub-banner__icon" />
                <div>
                  <strong>
                    {t.dispatchingFrom} {localizedLoc.hubName}
                  </strong>
                  <span>
                    {t.etaArrivalPrefix}
                    {location.etaMinutes} {t.mins}
                  </span>
                </div>
              </div>

              {requiresAuthForCheckout && (
                <div className="checkout-auth-gate" role="alert">
                  <strong>{t.checkoutAuthRequiredTitle}</strong>
                  <p>{t.checkoutAuthRequiredDesc}</p>
                  {onOpenAuth && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => {
                        onClose()
                        onOpenAuth('login', 'buyer')
                      }}
                    >
                      {t.checkoutAuthRequiredBtn}
                    </button>
                  )}
                </div>
              )}

              {sampleCheckoutBlocked && (
                <div className="checkout-auth-gate" role="alert">
                  <strong>{t.sampleCheckoutBlockedTitle}</strong>
                  <p>{t.sampleCheckoutBlockedDesc}</p>
                  {onRemoveSampleItems && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => {
                        setErrorMsg(null)
                        onClearCheckoutError?.()
                        onRemoveSampleItems()
                      }}
                    >
                      {t.removeSampleItemsBtn}
                    </button>
                  )}
                </div>
              )}

              <label className="form-field">
                <span>{t.labelOrderType}</span>
                <select
                  disabled={checkoutSubmitting || requiresAuthForCheckout}
                  value={effectiveSegment}
                  onChange={(e) => {
                    setSegmentOverride(e.target.value as BuyerSegment)
                    setErrorMsg(null)
                    onClearCheckoutError?.()
                  }}
                >
                  {permittedSegments.includes('household') && (
                    <option value="household">{t.optHomeDelivery}</option>
                  )}
                  {permittedSegments.includes('horeca') && (
                    <option value="horeca">{t.optHotelKitchen}</option>
                  )}
                  {permittedSegments.includes('retailer') && (
                    <option value="retailer">{t.optGroceryRetailer}</option>
                  )}
                </select>
              </label>

              <label className="form-field">
                <span>
                  {effectiveSegment === 'household'
                    ? t.labelRecipientName
                    : t.labelBusinessContactName}
                </span>
                <input
                  type="text"
                  required
                  disabled={checkoutSubmitting || requiresAuthForCheckout}
                  value={buyerName}
                  onChange={(e) => {
                    setBuyerNameOverride(e.target.value)
                    setErrorMsg(null)
                    onClearCheckoutError?.()
                  }}
                />
              </label>

              {authUser ? (
                <>
                  <label className="form-field">
                    <span>{t.checkoutSelectAddress}</span>
                    <select
                      disabled={checkoutSubmitting}
                      value={activeAddressChoice}
                      onChange={(e) => {
                        setSelectedAddressChoice(e.target.value)
                        setErrorMsg(null)
                        onClearCheckoutError?.()
                      }}
                    >
                      {savedAddresses.map((addr) => (
                        <option key={addr.id} value={addr.id}>
                          {localizeDefaultToken(addr.label, language)} — {addr.area}, {addr.city} (
                          {addr.pincode})
                        </option>
                      ))}
                      <option value="new">+ {t.checkoutNewAddressOption}</option>
                    </select>
                  </label>

                  {selectedSavedAddress ? (
                    <div className="checkout-saved-card">
                      <strong>
                        {localizeDefaultToken(selectedSavedAddress.label, language)} •{' '}
                        {selectedSavedAddress.recipientName}
                      </strong>
                      <p>{formatDeliveryAddressSnapshot(selectedSavedAddress)}</p>
                      <small>{selectedSavedAddress.phone}</small>
                    </div>
                  ) : (
                    <div className="checkout-new-address">
                      <div className="checkout-new-address__row">
                        <label className="form-field">
                          <span>{t.labelAddressLabel}</span>
                          <input
                            type="text"
                            disabled={checkoutSubmitting}
                            placeholder={t.placeholderAddressLabel}
                            value={newAddressDraft.label}
                            onChange={(e) =>
                              setNewAddressDraft({
                                ...newAddressDraft,
                                label: e.target.value,
                              })
                            }
                          />
                        </label>
                        <label className="form-field">
                          <span>{t.labelPhone} *</span>
                          <input
                            type="tel"
                            required
                            disabled={checkoutSubmitting}
                            value={checkoutNewPhone}
                            onChange={(e) => {
                              setNewAddressDraft({
                                ...newAddressDraft,
                                phone: e.target.value,
                              })
                              setErrorMsg(null)
                            }}
                          />
                        </label>
                      </div>

                      <label className="form-field">
                        <span>{t.labelAddressLine} *</span>
                        <input
                          type="text"
                          required
                          disabled={checkoutSubmitting}
                          value={newAddressDraft.addressLine}
                          onChange={(e) => {
                            setNewAddressDraft({
                              ...newAddressDraft,
                              addressLine: e.target.value,
                            })
                            setErrorMsg(null)
                          }}
                        />
                      </label>

                      <div className="checkout-new-address__row">
                        <label className="form-field">
                          <span>{t.labelArea} *</span>
                          <input
                            type="text"
                            required
                            disabled={checkoutSubmitting}
                            value={newAddressDraft.area}
                            onChange={(e) => {
                              setNewAddressDraft({
                                ...newAddressDraft,
                                area: e.target.value,
                              })
                              setErrorMsg(null)
                            }}
                          />
                        </label>
                        <label className="form-field">
                          <span>{t.labelCity} *</span>
                          <input
                            type="text"
                            required
                            disabled={checkoutSubmitting}
                            value={newAddressDraft.city}
                            onChange={(e) => {
                              setNewAddressDraft({
                                ...newAddressDraft,
                                city: e.target.value,
                              })
                              setErrorMsg(null)
                            }}
                          />
                        </label>
                      </div>

                      <div className="checkout-new-address__row">
                        <label className="form-field">
                          <span>{t.labelState}</span>
                          <input
                            type="text"
                            disabled={checkoutSubmitting}
                            value={newAddressDraft.state}
                            onChange={(e) =>
                              setNewAddressDraft({
                                ...newAddressDraft,
                                state: e.target.value,
                              })
                            }
                          />
                        </label>
                        <label className="form-field">
                          <span>{t.labelPincode} *</span>
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            required
                            disabled={checkoutSubmitting}
                            value={newAddressDraft.pincode}
                            onChange={(e) => {
                              setNewAddressDraft({
                                ...newAddressDraft,
                                pincode: e.target.value,
                              })
                              setErrorMsg(null)
                            }}
                          />
                        </label>
                      </div>

                      <label className="profile-address-default-check">
                        <input
                          type="checkbox"
                          disabled={checkoutSubmitting}
                          checked={newAddressDraft.saveToProfile}
                          onChange={(e) =>
                            setNewAddressDraft({
                              ...newAddressDraft,
                              saveToProfile: e.target.checked,
                            })
                          }
                        />
                        <span>{t.checkoutSaveNewAddressToggle}</span>
                      </label>
                    </div>
                  )}
                </>
              ) : !requiresAuthForCheckout ? (
                <label className="form-field">
                  <span>{t.labelDeliveryAddress}</span>
                  <textarea
                    rows={2}
                    required
                    value={guestAddressText}
                    onChange={(e) => {
                      setGuestAddressOverride(e.target.value)
                      setErrorMsg(null)
                    }}
                  />
                </label>
              ) : null}

              <div className="checkout-payment-card" role="radiogroup" aria-label={t.paymentMethodLabel}>
                <div className="checkout-payment-card__header">
                  <span className="checkout-payment-card__section-label">
                    {t.paymentMethodLabel}
                  </span>
                  <span className="checkout-cod-badge">{t.codBadgeShort}</span>
                </div>
                <label className="checkout-cod-option">
                  <input type="radio" name="paymentMethod" value="cod" checked readOnly />
                  <div>
                    <strong>{t.codMethodTitle}</strong>
                    <span>{t.codMethodOnlyDesc}</span>
                  </div>
                </label>
              </div>

              <label className="form-field">
                <span>{t.labelDeliveryNotes}</span>
                <input
                  type="text"
                  disabled={checkoutSubmitting}
                  placeholder={t.placeholderDeliveryNotes}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </label>

              {(errorMsg || checkoutError) && (
                <p className="form-error-msg" role="alert">
                  {errorMsg ?? checkoutError}
                </p>
              )}

              <div className="checkout-notice">
                <strong>{authUser ? t.checkoutTitle : t.checkoutNoticeTitle}</strong>{' '}
                {t.checkoutNoticeBody}
              </div>
            </form>
          )}
        </div>

        {items.length > 0 && (
          <div className="cart-drawer__footer">
            <div className="cart-summary-row">
              <span>
                {t.harvestTotalLabel} ({totalKg} {t.kg})
              </span>
              <strong>₹{subtotal}</strong>
            </div>
            {totalSavings > 0 && (
              <p className="cart-savings-line">
                {t.savingsLinePrefix} ₹{totalSavings} {t.savingsLineSuffix}
              </p>
            )}

            {step === 'cart' ? (
              <div className="cart-drawer__actions">
                <button type="button" className="btn btn-secondary" onClick={onClearCart}>
                  {t.clear}
                </button>
                <button
                  type="button"
                  className="btn btn-primary cart-drawer__checkout"
                  onClick={() => {
                    onClearCheckoutError?.()
                    setErrorMsg(null)
                    setStep('checkout')
                  }}
                >
                  {t.reviewCheckoutBtn}
                  <ArrowRightIcon className="cart-checkout-arrow" />
                </button>
              </div>
            ) : (
              <div className="cart-drawer__actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={checkoutSubmitting}
                  onClick={() => setStep('cart')}
                >
                  {t.back}
                </button>
                <button
                  type="submit"
                  form="checkout-review-form"
                  disabled={checkoutSubmitting || requiresAuthForCheckout || sampleCheckoutBlocked}
                  className="btn btn-primary cart-drawer__checkout"
                >
                  {checkoutSubmitting
                    ? t.placingOrderBtn
                    : requiresAuthForCheckout
                      ? t.checkoutAuthRequiredBtn
                      : authUser
                        ? `${t.placeCodOrderBtn} • ₹${subtotal}`
                        : `${t.confirmOrderBtn} • ₹${subtotal}`}
                </button>
              </div>
            )}
          </div>
        )}
      </aside>
    </div>
  )
}
