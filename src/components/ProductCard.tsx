import { getLocalizedProduct, TRANSLATIONS } from '../i18n/translations'
import { getLocalizedUnitText } from '../services/farmerProductUtils'
import { isSamplePreviewProduct } from '../services/orderUtils'
import type { AvailabilityStatus, LanguageCode, Product } from '../types/marketplace'
import { BoltIcon, CheckCircleIcon, MapPinIcon, MinusIcon, PlusIcon } from './Icons'
import './ProductCard.css'

interface ProductCardProps {
  product: Product
  language: LanguageCode
  etaMinutes: number
  quantityInCart: number
  onOpenDetail: (product: Product) => void
  onAddToCart: (product: Product) => void
  onUpdateQuantity: (productId: string, nextQty: number) => void
}

const STATUS_CLASSES: Record<AvailabilityStatus, string> = {
  'in-stock': 'qstatus--in',
  limited: 'qstatus--low',
  'out-of-stock': 'qstatus--out',
}

export function ProductCard({
  product,
  language,
  etaMinutes,
  quantityInCart,
  onOpenDetail,
  onAddToCart,
  onUpdateQuantity,
}: ProductCardProps) {
  const t = TRANSLATIONS[language]
  const localized = getLocalizedProduct(product, language)
  const unitText = getLocalizedUnitText(product, t.productUnits)
  const isOutOfStock = product.availability === 'out-of-stock' || product.stockKg === 0
  const isSampleItem = isSamplePreviewProduct(product)
  const farmerDisplay = product.farmName
    ? `${product.farmName} • ${product.farmerName}`
    : product.farmerName

  return (
    <article className={`qcard ${isOutOfStock ? 'qcard--soldout' : ''}`}>
      <button
        type="button"
        className="qcard__media"
        onClick={() => onOpenDetail(product)}
        aria-label={localized.name}
      >
        <img
          src={product.image}
          alt={localized.name}
          className="qcard__image"
          loading="lazy"
        />
        <span className="qcard__eta-pill">
          <BoltIcon className="qcard__eta-icon" />
          {etaMinutes} {t.mins}
        </span>
        <span className={`qstatus ${STATUS_CLASSES[product.availability]}`}>
          {t.availability[product.availability]}
        </span>
        {isSampleItem && (
          <span className="qcard__sample-pill">{t.sampleDataBadge}</span>
        )}
      </button>

      <div className="qcard__body">
        <div className="qcard__top-meta">
          <span className="qcard__unit">1 {unitText}</span>
          <span className="qcard__harvest">{localized.harvestWindow}</span>
        </div>

        <button
          type="button"
          className="qcard__title-btn"
          onClick={() => onOpenDetail(product)}
        >
          <h3 className="qcard__title">{localized.name}</h3>
        </button>

        <p className="qcard__farmer">
          <MapPinIcon className="qcard__pin" />
          <span>
            {farmerDisplay} • {localized.location}
          </span>
          {product.farmerVerified && (
            <span className="qcard__verified" title={t.verifiedFarmerTag}>
              <CheckCircleIcon className="qcard__verified-icon" />
            </span>
          )}
        </p>

        <div className="qcard__footer">
          <div className="qcard__pricing">
            <strong className="qcard__price">
              ₹{product.pricePerKg}
              <small className="qcard__per-unit">/{unitText}</small>
            </strong>
            {product.mrpPerKg > product.pricePerKg && (
              <span className="qcard__mrp">₹{product.mrpPerKg}</span>
            )}
          </div>

          {quantityInCart > 0 ? (
            <div className="qstepper" aria-label={localized.name}>
              <button
                type="button"
                className="qstepper__btn"
                onClick={() => onUpdateQuantity(product.id, quantityInCart - 1)}
                aria-label={`- ${localized.name}`}
              >
                <MinusIcon className="qstepper__icon" />
              </button>
              <span className="qstepper__val">{quantityInCart}</span>
              <button
                type="button"
                className="qstepper__btn"
                disabled={quantityInCart >= product.stockKg}
                onClick={() => onUpdateQuantity(product.id, quantityInCart + 1)}
                aria-label={`+ ${localized.name}`}
              >
                <PlusIcon className="qstepper__icon" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="qadd-btn"
              disabled={isOutOfStock}
              onClick={() => onAddToCart(product)}
            >
              {isOutOfStock ? t.outBtn : t.addBtn}
            </button>
          )}
        </div>
      </div>
    </article>
  )
}

export function ProductCardSkeleton() {
  return (
    <div className="qcard qcard--skeleton" aria-hidden="true">
      <div className="skeleton-box qcard__media" />
      <div className="qcard__body">
        <div className="skeleton-box skeleton-line skeleton-line--short" />
        <div className="skeleton-box skeleton-line skeleton-line--title" />
        <div className="skeleton-box skeleton-line skeleton-line--medium" />
        <div className="qcard__footer">
          <div className="skeleton-box skeleton-line skeleton-line--price" />
          <div className="skeleton-box skeleton-line skeleton-line--btn" />
        </div>
      </div>
    </div>
  )
}
