import { useEffect, useState } from 'react'
import { getLocalizedProduct, TRANSLATIONS } from '../i18n/translations'
import { getLocalizedUnitText } from '../services/farmerProductUtils'
import { evaluateWholesaleLotEligibility } from '../services/inquiryCore'
import type { LanguageCode, Product } from '../types/marketplace'
import {
  BoltIcon,
  CheckCircleIcon,
  CloseIcon,
  MapPinIcon,
  MinusIcon,
  PlusIcon,
  UserFarmerIcon,
} from './Icons'
import './ProductDetailModal.css'

interface ProductDetailModalProps {
  product: Product
  language: LanguageCode
  etaMinutes: number
  isBusinessWholesaleEligible?: boolean
  onClose: () => void
  onAddQuantityToCart: (product: Product, quantityKg: number) => void
}

export function ProductDetailModal({
  product,
  language,
  etaMinutes,
  isBusinessWholesaleEligible = false,
  onClose,
  onAddQuantityToCart,
}: ProductDetailModalProps) {
  const t = TRANSLATIONS[language]
  const localized = getLocalizedProduct(product, language)
  const unitText = getLocalizedUnitText(product, t.productUnits)
  const [selectedKg, setSelectedKg] = useState<number>(1)

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  const isOutOfStock = product.availability === 'out-of-stock' || product.stockKg === 0
  const wholesaleLotCheck = evaluateWholesaleLotEligibility(product, selectedKg)
  const isBulkPricing =
    Boolean(isBusinessWholesaleEligible) && wholesaleLotCheck.eligible
  const activeUnitPrice = isBulkPricing ? product.bulkPricePerKg : product.pricePerKg
  const presets = [1, 5, product.minBulkKg, 25].filter(
    (qty, index, arr) =>
      arr.indexOf(qty) === index && qty <= Math.max(product.stockKg, 1),
  )

  const handleAdd = () => {
    if (isOutOfStock) return
    onAddQuantityToCart(product, selectedKg)
    onClose()
  }

  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div
        className="pdetail-modal"
        role="dialog"
        aria-modal="true"
        aria-label={localized.name}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="drawer-close-btn pdetail-modal__close"
          onClick={onClose}
          aria-label={t.close}
        >
          <CloseIcon className="drawer-close-btn__icon" />
        </button>

        <div className="pdetail-modal__grid">
          <div className="pdetail-modal__media">
            <img
              src={product.image}
              alt={localized.name}
              className="pdetail-modal__img"
            />
            <span className="pdetail-modal__eta">
              <BoltIcon className="pdetail-modal__eta-icon" />
              {t.estPrefix} {etaMinutes} {t.mins}
            </span>
          </div>

          <div className="pdetail-modal__body">
            <div className="pdetail-modal__badges">
              <span className="pdetail-badge">{localized.grade}</span>
              <span className="pdetail-badge pdetail-badge--warm">
                {localized.harvestWindow}
              </span>
              {product.harvestDate && (
                <span className="pdetail-badge">{product.harvestDate}</span>
              )}
              {product.farmerVerified && (
                <span className="pdetail-badge">{t.verifiedFarmerTag}</span>
              )}
            </div>

            <h2 className="pdetail-modal__title">{localized.name}</h2>
            <p className="pdetail-modal__desc">{localized.description}</p>

            <div className="pdetail-farmer-box">
              <div>
                <UserFarmerIcon className="pdetail-farmer-box__icon" />
                <span>
                  {t.growerLabel}{' '}
                  <strong>
                    {product.farmName
                      ? `${product.farmerName} (${product.farmName})`
                      : product.farmerName}
                  </strong>
                </span>
              </div>
              <div>
                <MapPinIcon className="pdetail-farmer-box__icon" />
                <span>
                  {t.originLabel} <strong>{localized.location}</strong>
                </span>
              </div>
              <div>
                <CheckCircleIcon className="pdetail-farmer-box__icon" />
                <span>
                  {t.availableStockLabel}{' '}
                  <strong>
                    {isOutOfStock
                      ? t.outOfStockLabel
                      : `${product.stockKg} ${unitText}`}
                  </strong>
                </span>
              </div>
            </div>

            <div className="pdetail-pricing-tiers">
              <div className={`tier-card ${!isBulkPricing ? 'tier-card--active' : ''}`}>
                <span>
                  {t.retailTierLabel} (1–{Math.max(1, product.minBulkKg - 1)} {unitText})
                </span>
                <strong>
                  ₹{product.pricePerKg} / {unitText}
                </strong>
              </div>
              <div className={`tier-card ${isBulkPricing ? 'tier-card--active' : ''}`}>
                <span>
                  {t.bulkTierLabel} ({product.minBulkKg}+ {unitText})
                </span>
                <strong>
                  {isBusinessWholesaleEligible
                    ? `₹${product.bulkPricePerKg} / ${unitText}`
                    : t.businessAccountRequired}
                </strong>
              </div>
            </div>

            {!isOutOfStock && (
              <>
                <div className="pdetail-presets" aria-label={unitText}>
                  {presets.map((qty) => (
                    <button
                      key={qty}
                      type="button"
                      className={`preset-pill ${selectedKg === qty ? 'preset-pill--active' : ''}`}
                      onClick={() => setSelectedKg(qty)}
                    >
                      {qty} {unitText}
                    </button>
                  ))}
                </div>

                <div className="pdetail-modal__footer">
                  <div className="qstepper">
                    <button
                      type="button"
                      className="qstepper__btn"
                      onClick={() => setSelectedKg((prev) => Math.max(1, prev - 1))}
                      aria-label={`- ${unitText}`}
                    >
                      <MinusIcon className="qstepper__icon" />
                    </button>
                    <span className="qstepper__val">
                      {selectedKg} {unitText}
                    </span>
                    <button
                      type="button"
                      className="qstepper__btn"
                      disabled={selectedKg >= product.stockKg}
                      onClick={() =>
                        setSelectedKg((prev) => Math.min(product.stockKg, prev + 1))
                      }
                      aria-label={`+ ${unitText}`}
                    >
                      <PlusIcon className="qstepper__icon" />
                    </button>
                  </div>

                  <button
                    type="button"
                    className="btn btn-primary pdetail-modal__add-btn"
                    onClick={handleAdd}
                  >
                    {t.addQtyPrefix} {selectedKg} {unitText} • ₹{activeUnitPrice * selectedKg}
                  </button>
                </div>
              </>
            )}

            {isOutOfStock && (
              <div className="pdetail-soldout-note">{t.soldOutNotice}</div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
