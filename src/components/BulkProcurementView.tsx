import { useState } from 'react'
import { getLocalizedProduct, TRANSLATIONS } from '../i18n/translations'
import { getLocalizedUnitText } from '../services/farmerProductUtils'
import {
  evaluateBulkProcurementEligibility,
  evaluateWholesaleLotEligibility,
  validateBulkInquiry,
  type BulkInquiryValidationIssue,
} from '../services/inquiryCore'
import {
  submitBulkInquiry,
  type BulkInquiryRecord,
} from '../services/inquiryService'
import type {
  AuthenticatedAccountInfo,
  AuthModalMode,
  BuyerSegment,
  CategoryId,
  LanguageCode,
  Product,
  UserRole,
} from '../types/marketplace'
import { ArrowRightIcon, CheckCircleIcon, MapPinIcon } from './Icons'
import './BulkProcurementView.css'

interface BulkProcurementViewProps {
  products: Product[]
  language: LanguageCode
  authUser: AuthenticatedAccountInfo | null
  bulkInquiries: BulkInquiryRecord[]
  bulkInquiriesLoading: boolean
  bulkInquiriesError: string | null
  onRefreshBulkInquiries: () => void
  onOpenAuth: (mode: AuthModalMode, role?: UserRole) => void
  onAddBulkToCart: (product: Product, quantityKg: number, segment: BuyerSegment) => void
  onOpenProductDetail: (product: Product) => void
  onNotify: (message: string) => void
}

const PREFERRED_CATEGORY_IDS: readonly CategoryId[] = [
  'vegetables',
  'fruits',
  'grains',
]

function formatInquiryDate(isoDate: string, language: LanguageCode): string {
  const parsed = new Date(isoDate)
  if (Number.isNaN(parsed.getTime())) {
    return isoDate
  }
  const localeMap: Record<LanguageCode, string> = {
    en: 'en-IN',
    kn: 'kn-IN',
    te: 'te-IN',
    hi: 'hi-IN',
  }
  return parsed.toLocaleDateString(localeMap[language], {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

export function BulkProcurementView({
  products,
  language,
  authUser,
  bulkInquiries,
  bulkInquiriesLoading,
  bulkInquiriesError,
  onRefreshBulkInquiries,
  onOpenAuth,
  onAddBulkToCart,
  onOpenProductDetail,
  onNotify,
}: BulkProcurementViewProps) {
  const t = TRANSLATIONS[language]
  const [segmentOverride, setSegmentOverride] = useState<'horeca' | 'retailer' | null>(
    null,
  )
  const segment: 'horeca' | 'retailer' =
    segmentOverride ?? (authUser?.role === 'retailer' ? 'retailer' : 'horeca')
  const [businessName, setBusinessName] = useState('')
  const [contactName, setContactName] = useState('')
  const [contactPhone, setContactPhone] = useState('')
  const [city, setCity] = useState('')
  const [dailyVolumeIdx, setDailyVolumeIdx] = useState(1)
  const [preferredCategories, setPreferredCategories] = useState<CategoryId[]>([
    'vegetables',
  ])
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [validationIssue, setValidationIssue] = useState<
    NonNullable<BulkInquiryValidationIssue> | 'contact_phone_required' | null
  >(null)
  const [submitErrorMsg, setSubmitErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  const validationErrorMap: Record<
    NonNullable<BulkInquiryValidationIssue> | 'contact_phone_required',
    string
  > = {
    segment: `${t.labelOrderType}: ${t.validation.requiredField}`,
    business_name: `${t.labelBulkBusinessName}: ${t.validation.requiredField}`,
    contact_phone_required: `${t.labelContactPhone}: ${t.validation.requiredField}`,
    contact_phone: t.validation.invalidInquiryPhone,
    daily_volume: `${t.labelDailyVolume}: ${t.validation.requiredField}`,
    preferred_categories: `${t.labelPreferredCategories}: ${t.validation.requiredField}`,
  }
  const errorMsg = submitErrorMsg ?? (validationIssue ? validationErrorMap[validationIssue] : null)

  const procurementEligibility = evaluateBulkProcurementEligibility({
    isAuthenticated: Boolean(authUser),
    accountRole: authUser?.role,
    isBusinessVerified: authUser?.isBusinessVerified,
    businessVerificationStatus: authUser?.businessVerificationStatus,
    requestedSegment: segment,
  })
  const canCheckoutWholesale = procurementEligibility.eligibleForWholesalePricing

  const wholesaleLots = products
    .map((product) => {
      const minBulkKg = Math.max(1, Math.floor(product.minBulkKg || 1))
      const packQty =
        segment === 'retailer' && product.stockKg >= Math.max(minBulkKg, 25)
          ? Math.max(minBulkKg, 25)
          : minBulkKg
      const eligibility = evaluateWholesaleLotEligibility(product, packQty)
      return { product, packQty, eligibility }
    })
    .filter((entry) => entry.eligibility.eligible)

  const getCategoryLabel = (categoryId: CategoryId): string => {
    if (categoryId === 'vegetables') return t.freshVegetables
    if (categoryId === 'fruits') return t.freshFruits
    return t.grainsAndCrops
  }

  const togglePreferredCategory = (categoryId: CategoryId) => {
    setValidationIssue(null)
    setSubmitErrorMsg(null)
    setSuccessMsg(null)
    setPreferredCategories((prev) =>
      prev.includes(categoryId)
        ? prev.filter((item) => item !== categoryId)
        : [...prev, categoryId],
    )
  }

  const clearFeedback = () => {
    if (validationIssue) setValidationIssue(null)
    if (submitErrorMsg) setSubmitErrorMsg(null)
    if (successMsg) setSuccessMsg(null)
  }

  const handleBulkScheduleSubmit = async (
    event: React.FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault()
    if (submitting) return

    setValidationIssue(null)
    setSubmitErrorMsg(null)
    setSuccessMsg(null)

    const selectedVolume = t.rfqVolumes[dailyVolumeIdx] ?? t.rfqVolumes[0] ?? ''

    if (!contactPhone.trim()) {
      setValidationIssue('contact_phone_required')
      return
    }

    const validation = validateBulkInquiry({
      buyerSegment: segment,
      businessName,
      contactName,
      contactPhone,
      city,
      dailyVolume: selectedVolume,
      preferredCategories,
      notes,
    })

    if (!validation.valid) {
      if (validation.issue) {
        setValidationIssue(validation.issue)
      } else {
        setSubmitErrorMsg(t.submissionFailedLabel)
      }
      return
    }

    setSubmitting(true)
    try {
      await submitBulkInquiry({
        buyerSegment: segment,
        businessName,
        contactName,
        contactPhone,
        city,
        dailyVolume: selectedVolume,
        preferredCategories,
        notes,
      })

      setBusinessName('')
      setContactName('')
      setContactPhone('')
      setCity('')
      setDailyVolumeIdx(1)
      setPreferredCategories(['vegetables'])
      setNotes('')
      setSuccessMsg(t.submissionSuccessLabel)
      onNotify(t.submissionSuccessLabel)

      if (authUser) {
        onRefreshBulkInquiries()
      }
    } catch (error) {
      const detail =
        error instanceof Error && error.message.trim()
          ? `${t.submissionFailedLabel}: ${error.message}`
          : t.submissionFailedLabel
      setSubmitErrorMsg(detail)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="bulk-view" id="bulk-procurement">
      <div className="container">
        <div className="bulk-hero-card">
          <div>
            <span className="bulk-hero-card__eyebrow">{t.bulkEyebrow}</span>
            <h1>
              {segment === 'horeca' ? t.horecaHeroTitle : t.retailerHeroTitle}
            </h1>
            <p>
              {segment === 'horeca' ? t.horecaHeroDesc : t.retailerHeroDesc}
            </p>
          </div>

          <div className="bulk-segment-switch" role="tablist" aria-label={t.bulkEyebrow}>
            <button
              type="button"
              role="tab"
              aria-selected={segment === 'horeca'}
              className={`bulk-segment-btn ${segment === 'horeca' ? 'bulk-segment-btn--active' : ''}`}
              onClick={() => {
                setSegmentOverride('horeca')
                clearFeedback()
              }}
            >
              {t.tabHoreca}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={segment === 'retailer'}
              className={`bulk-segment-btn ${segment === 'retailer' ? 'bulk-segment-btn--active' : ''}`}
              onClick={() => {
                setSegmentOverride('retailer')
                clearFeedback()
              }}
            >
              {t.tabRetailer}
            </button>
          </div>
        </div>

        <div className="bulk-benefits-row">
          {(segment === 'horeca' ? t.horecaPerks : t.retailerPerks).map((perk) => (
            <div key={perk} className="bulk-benefit-pill">
              <CheckCircleIcon className="bulk-benefit-pill__icon" />
              <span>{perk}</span>
            </div>
          ))}
          <div className="bulk-benefit-pill">
            <CheckCircleIcon className="bulk-benefit-pill__icon" />
            <span>{t.bulkTierPerk}</span>
          </div>
        </div>

        {!canCheckoutWholesale && (
          <div className="bulk-business-banner" role="status">
            <div>
              <strong>
                {procurementEligibility.reason === 'unverified_business'
                  ? authUser?.businessVerificationStatus === 'rejected'
                    ? t.businessVerificationLabels.rejected
                    : t.businessVerificationLabels.pending
                  : t.businessAccountRequired}
              </strong>
              <p>
                {procurementEligibility.reason === 'unverified_business'
                  ? authUser?.businessVerificationStatus === 'rejected'
                    ? `${t.businessRejectedNotice}${
                        authUser.businessRejectionReason
                          ? ` (${t.adminRejectionReasonLabel}: ${authUser.businessRejectionReason})`
                          : ''
                      }`
                    : t.businessWholesalePendingNotice
                  : `${t.roleRestaurantHotel} / ${t.roleLabels.retailer}`}
              </p>
            </div>
            {!authUser && (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => onOpenAuth('signup', 'buyer')}
              >
                {t.registerAccountBtn}
              </button>
            )}
          </div>
        )}

        {wholesaleLots.length === 0 ? (
          <div className="bulk-empty-notice" role="status">
            <p>{t.bulkNoEligibleLots}</p>
          </div>
        ) : (
          <div className="bulk-grid">
            {wholesaleLots.map(({ product, packQty, eligibility }) => {
              const localized = getLocalizedProduct(product, language)
              const unitText = getLocalizedUnitText(product, t.productUnits)
              const savingsPct = Math.round(
                ((product.pricePerKg - eligibility.wholesaleUnitPrice) /
                  product.pricePerKg) *
                  100,
              )

              return (
                <article key={product.id} className="bulk-card">
                  <button
                    type="button"
                    className="bulk-card__media"
                    onClick={() => onOpenProductDetail(product)}
                  >
                    <img
                      src={product.image}
                      alt={localized.name}
                      className="bulk-card__img"
                      loading="lazy"
                    />
                    {canCheckoutWholesale && savingsPct > 0 && (
                      <span className="bulk-card__discount">
                        {t.saveBulkBadgePrefix} {savingsPct}% {t.saveBulkBadgeSuffix}
                      </span>
                    )}
                  </button>

                  <div className="bulk-card__body">
                    <span className="bulk-card__grade">{localized.grade}</span>
                    <h3 className="bulk-card__title">{localized.name}</h3>
                    <p className="bulk-card__origin">
                      <MapPinIcon className="bulk-card__pin" />
                      <span>
                        {product.farmerName} • {localized.location} ({eligibility.availableStockKg}{' '}
                        {unitText} {t.availShort})
                      </span>
                    </p>

                    <div className="bulk-card__rates">
                      <div>
                        <span>{t.retailRateLabel}</span>
                        {canCheckoutWholesale ? (
                          <s>
                            ₹{product.pricePerKg} / {unitText}
                          </s>
                        ) : (
                          <strong>
                            ₹{product.pricePerKg} / {unitText}
                          </strong>
                        )}
                      </div>
                      <div>
                        <span>
                          {canCheckoutWholesale
                            ? segment === 'horeca'
                              ? t.horecaRateLabel
                              : t.wholesaleRateLabel
                            : t.minBulkQuantityLabel}
                        </span>
                        <strong>
                          {canCheckoutWholesale
                            ? `₹${eligibility.wholesaleUnitPrice} / ${unitText}`
                            : `${eligibility.minBulkKg} ${unitText}`}
                        </strong>
                      </div>
                    </div>

                    {canCheckoutWholesale ? (
                      <button
                        type="button"
                        className="btn btn-primary bulk-card__cta"
                        onClick={() =>
                          onAddBulkToCart(
                            product,
                            packQty,
                            procurementEligibility.effectiveSegment,
                          )
                        }
                      >
                        {t.addLotPrefix} {packQty} {unitText} • ₹
                        {eligibility.wholesaleUnitPrice * packQty}
                        <ArrowRightIcon className="bulk-card__arrow" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-outline bulk-card__cta bulk-card__cta--restricted"
                        disabled
                      >
                        {t.businessAccountRequired}
                      </button>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        )}

        <form className="bulk-rfq-card" onSubmit={handleBulkScheduleSubmit} noValidate>
          <div className="bulk-rfq-card__header">
            <div>
              <h3>{segment === 'horeca' ? t.rfqHorecaTitle : t.rfqRetailerTitle}</h3>
              <p>{t.rfqSubtitle}</p>
            </div>

            <div className="bulk-rfq-segment-tabs" role="radiogroup" aria-label={t.labelOrderType}>
              <button
                type="button"
                role="radio"
                aria-checked={segment === 'horeca'}
                className={`bulk-rfq-segment-pill ${
                  segment === 'horeca' ? 'bulk-rfq-segment-pill--active' : ''
                }`}
                onClick={() => {
                  setSegmentOverride('horeca')
                  clearFeedback()
                }}
                disabled={submitting}
              >
                {t.roleRestaurantHotel}
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={segment === 'retailer'}
                className={`bulk-rfq-segment-pill ${
                  segment === 'retailer' ? 'bulk-rfq-segment-pill--active' : ''
                }`}
                onClick={() => {
                  setSegmentOverride('retailer')
                  clearFeedback()
                }}
                disabled={submitting}
              >
                {t.roleLabels.retailer}
              </button>
            </div>
          </div>

          <div className="bulk-rfq-fields">
            <label className="bulk-rfq-field">
              <span>{t.labelBulkBusinessName} *</span>
              <input
                type="text"
                required
                disabled={submitting}
                placeholder={
                  segment === 'horeca'
                    ? t.rfqHorecaNamePlaceholder
                    : t.rfqRetailerNamePlaceholder
                }
                value={businessName}
                onChange={(e) => {
                  setBusinessName(e.target.value)
                  clearFeedback()
                }}
              />
            </label>

            <label className="bulk-rfq-field">
              <span>{t.labelContactName}</span>
              <input
                type="text"
                disabled={submitting}
                placeholder={t.placeholderFarmOrBuyerName.buyer}
                value={contactName}
                onChange={(e) => {
                  setContactName(e.target.value)
                  clearFeedback()
                }}
              />
            </label>

            <label className="bulk-rfq-field">
              <span>{t.labelContactPhone} *</span>
              <input
                type="tel"
                required
                disabled={submitting}
                placeholder={t.rfqPhonePlaceholder}
                value={contactPhone}
                onChange={(e) => {
                  setContactPhone(e.target.value)
                  clearFeedback()
                }}
              />
            </label>

            <label className="bulk-rfq-field">
              <span>{t.labelCity}</span>
              <input
                type="text"
                disabled={submitting}
                placeholder={t.locationCities['pune-baner']?.city ?? 'Pune'}
                value={city}
                onChange={(e) => {
                  setCity(e.target.value)
                  clearFeedback()
                }}
              />
            </label>

            <label className="bulk-rfq-field">
              <span>{t.labelDailyVolume} *</span>
              <select
                value={dailyVolumeIdx}
                disabled={submitting}
                onChange={(e) => {
                  setDailyVolumeIdx(Number(e.target.value))
                  clearFeedback()
                }}
                aria-label={t.labelDailyVolume}
              >
                {t.rfqVolumes.map((vol, idx) => (
                  <option key={vol} value={idx}>
                    {vol}
                  </option>
                ))}
              </select>
            </label>

            <div className="bulk-rfq-field bulk-rfq-field--categories">
              <span>{t.labelPreferredCategories} *</span>
              <div className="bulk-category-chips" role="group" aria-label={t.labelPreferredCategories}>
                {PREFERRED_CATEGORY_IDS.map((categoryId) => {
                  const selected = preferredCategories.includes(categoryId)
                  return (
                    <button
                      key={categoryId}
                      type="button"
                      aria-pressed={selected}
                      disabled={submitting}
                      className={`bulk-category-chip ${
                        selected ? 'bulk-category-chip--active' : ''
                      }`}
                      onClick={() => togglePreferredCategory(categoryId)}
                    >
                      {getCategoryLabel(categoryId)}
                    </button>
                  )
                })}
              </div>
            </div>

            <label className="bulk-rfq-field bulk-rfq-field--full">
              <span>{t.labelBulkNotes}</span>
              <textarea
                rows={2}
                disabled={submitting}
                placeholder={t.placeholderDeliveryNotes}
                value={notes}
                onChange={(e) => {
                  setNotes(e.target.value)
                  clearFeedback()
                }}
              />
            </label>
          </div>

          <div className="bulk-rfq-actions">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
            >
              {submitting ? t.authSubmitting : t.btnSubmitInquiry}
            </button>
          </div>

          {errorMsg && (
            <p className="form-error-msg bulk-rfq-feedback" role="alert">
              {errorMsg}
            </p>
          )}

          {successMsg && (
            <p className="form-success-msg bulk-rfq-feedback" role="status">
              {successMsg}
            </p>
          )}
        </form>

        {authUser && (
          <section className="bulk-inquiries-card" aria-label={t.myBulkInquiriesTitle}>
            <div className="bulk-inquiries-card__header">
              <h3>{t.myBulkInquiriesTitle}</h3>
              {!bulkInquiriesLoading && !bulkInquiriesError && (
                <span className="bulk-inquiries-count">
                  {bulkInquiries.length}
                </span>
              )}
            </div>

            {bulkInquiriesLoading && (
              <p className="bulk-inquiries__state" role="status">
                {t.bulkInquiriesLoading}
              </p>
            )}

            {!bulkInquiriesLoading && bulkInquiriesError && (
              <p className="form-error-msg" role="alert">
                {bulkInquiriesError}
              </p>
            )}

            {!bulkInquiriesLoading && !bulkInquiriesError && bulkInquiries.length === 0 && (
              <p className="bulk-inquiries__empty">{t.bulkInquiriesEmpty}</p>
            )}

            {!bulkInquiriesLoading && !bulkInquiriesError && bulkInquiries.length > 0 && (
              <div className="bulk-inquiries-list">
                {bulkInquiries.map((inquiry) => (
                  <article key={inquiry.id} className="bulk-inquiry-item">
                    <div className="bulk-inquiry-item__top">
                      <div>
                        <h4>{inquiry.businessName}</h4>
                        <p className="bulk-inquiry-item__meta">
                          <span>{formatInquiryDate(inquiry.createdAt, language)}</span>
                          <span>•</span>
                          <span>{t.segments[inquiry.buyerSegment]}</span>
                          {inquiry.city && (
                            <>
                              <span>•</span>
                              <span>{inquiry.city}</span>
                            </>
                          )}
                        </p>
                      </div>

                      <span
                        className={`bulk-status-badge bulk-status-badge--${inquiry.status}`}
                        aria-label={`${t.labelInquiryStatus}: ${t.bulkInquiryStatuses[inquiry.status]}`}
                      >
                        {t.bulkInquiryStatuses[inquiry.status]}
                      </span>
                    </div>

                    <div className="bulk-inquiry-item__details">
                      <div className="bulk-inquiry-detail">
                        <span>{t.labelDailyVolume}:</span>
                        <strong>{inquiry.dailyVolume}</strong>
                      </div>
                      {inquiry.contactName && (
                        <div className="bulk-inquiry-detail">
                          <span>{t.labelContactName}:</span>
                          <strong>{inquiry.contactName}</strong>
                        </div>
                      )}
                    </div>

                    {inquiry.preferredCategories.length > 0 && (
                      <div className="bulk-inquiry-item__categories">
                        {inquiry.preferredCategories.map((cat) => (
                          <span key={cat} className="bulk-inquiry-cat-tag">
                            {getCategoryLabel(cat)}
                          </span>
                        ))}
                      </div>
                    )}

                    {inquiry.notes && (
                      <p className="bulk-inquiry-item__notes">{inquiry.notes}</p>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </section>
  )
}
