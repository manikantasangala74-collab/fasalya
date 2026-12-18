import { useState } from 'react'
import { formatLocalizedEtaLabel, TRANSLATIONS } from '../i18n/translations'
import type { LanguageCode, OrderRecord, OrderStatus } from '../types/marketplace'
import { ArrowRightIcon, CheckCircleIcon, CloseIcon, MapPinIcon } from './Icons'
import './OrdersView.css'

interface OrdersViewProps {
  orders: OrderRecord[]
  ordersLoading?: boolean
  cancellingOrderId?: string | null
  orderActionError?: string | null
  language: LanguageCode
  onReorder: (order: OrderRecord) => void
  onCancelOrder?: (orderId: string) => Promise<boolean | void> | void
  onBrowseMarketplace: () => void
}

const ORDER_STEPS: OrderStatus[] = [
  'confirmed',
  'packed',
  'out-for-delivery',
  'delivered',
]

const ORDER_LOCALE_MAP: Record<LanguageCode, string> = {
  en: 'en-IN',
  kn: 'kn-IN',
  te: 'te-IN',
  hi: 'hi-IN',
}

function formatOrderTimestamp(raw: string, language: LanguageCode): string {
  if (!raw || raw.length < 18 || !raw.includes('T')) return raw
  const parsed = new Date(raw)
  if (Number.isNaN(parsed.getTime())) return raw
  return parsed.toLocaleString(ORDER_LOCALE_MAP[language], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function OrdersView({
  orders,
  ordersLoading = false,
  cancellingOrderId = null,
  orderActionError = null,
  language,
  onReorder,
  onCancelOrder,
  onBrowseMarketplace,
}: OrdersViewProps) {
  const t = TRANSLATIONS[language]
  const [filter, setFilter] = useState<'all' | 'active' | 'delivered' | 'cancelled'>('all')
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null)

  const activeCount = orders.filter(
    (o) => o.status !== 'delivered' && o.status !== 'cancelled',
  ).length
  const deliveredCount = orders.filter((o) => o.status === 'delivered').length
  const cancelledCount = orders.filter((o) => o.status === 'cancelled').length

  const filteredOrders = orders.filter((order) => {
    if (filter === 'active') {
      return order.status !== 'delivered' && order.status !== 'cancelled'
    }
    if (filter === 'delivered') return order.status === 'delivered'
    if (filter === 'cancelled') return order.status === 'cancelled'
    return true
  })

  const getLocalizedProductName = (productId: string, fallback: string) =>
    t.products[productId]?.name ?? fallback

  const getLocalizedEta = (order: OrderRecord) => {
    if (order.id === 'FSL-2026-1042') return t.sampleEtaDelivered
    if (order.id === 'FSL-2026-1058') return t.sampleEtaArriving
    if (order.id === 'FSL-2026-1061') return t.sampleEtaPending
    if (!order.etaLabel) return ''
    return formatLocalizedEtaLabel(order.etaLabel, language)
  }

  return (
    <section className="orders-view" id="orders-history">
      <div className="container">
        <div className="orders-view__header">
          <div>
            <span className="section-kicker">{t.ordersEyebrow}</span>
            <h1>{t.ordersTitle}</h1>
            <p>{t.ordersSubtitle}</p>
          </div>

          <div className="orders-filter-tabs" role="tablist" aria-label={t.ordersTitle}>
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'all'}
              className={`qcom-tab ${filter === 'all' ? 'qcom-tab--active' : ''}`}
              onClick={() => setFilter('all')}
            >
              {t.filterAll} ({orders.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'active'}
              className={`qcom-tab ${filter === 'active' ? 'qcom-tab--active' : ''}`}
              onClick={() => setFilter('active')}
            >
              {t.filterActive} ({activeCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'delivered'}
              className={`qcom-tab ${filter === 'delivered' ? 'qcom-tab--active' : ''}`}
              onClick={() => setFilter('delivered')}
            >
              {t.filterDelivered} ({deliveredCount})
            </button>
            {cancelledCount > 0 && (
              <button
                type="button"
                role="tab"
                aria-selected={filter === 'cancelled'}
                className={`qcom-tab ${filter === 'cancelled' ? 'qcom-tab--active' : ''}`}
                onClick={() => setFilter('cancelled')}
              >
                {t.filterCancelled} ({cancelledCount})
              </button>
            )}
          </div>
        </div>

        {orderActionError && (
          <p className="form-error-msg orders-error-banner" role="alert">
            {orderActionError}
          </p>
        )}

        {ordersLoading ? (
          <div className="qcom-empty">
            <p>{t.authSubmitting}</p>
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="qcom-empty">
            <h3>{t.ordersEmptyTitle}</h3>
            <p>{t.ordersEmptyDesc}</p>
            <button type="button" className="btn btn-primary" onClick={onBrowseMarketplace}>
              {t.exploreFreshBtn}
            </button>
          </div>
        ) : (
          <div className="orders-list">
            {filteredOrders.map((order) => {
              const currentStepIdx = ORDER_STEPS.indexOf(order.status)
              const displayOrderNumber = order.orderNumber || order.id
              const etaText = getLocalizedEta(order)
              const canCancel =
                !order.isSamplePreview &&
                order.status === 'confirmed' &&
                Boolean(onCancelOrder)
              const isCancellingThis = cancellingOrderId === order.id
              const paymentStatus =
                order.paymentStatus ??
                (order.isSamplePreview && order.status === 'delivered'
                  ? 'paid'
                  : 'pending')

              return (
                <article key={order.id} className="order-card">
                  <div className="order-card__top">
                    <div>
                      <div className="order-card__id-row">
                        <strong>{displayOrderNumber}</strong>
                        <span className="order-segment-badge">
                          {t.segments[order.buyerSegment]}
                        </span>
                        <span
                          className={`order-status-pill order-status-pill--${order.status}`}
                        >
                          {t.orderStatuses[order.status]}
                        </span>
                        <span className="order-payment-method-badge">
                          {t.codMethodTitle}
                        </span>
                        <span
                          className={`order-payment-pill order-payment-pill--${paymentStatus}`}
                        >
                          {t.paymentStatusLabel}: {t.paymentStatuses[paymentStatus]}
                        </span>
                        {order.isSamplePreview && (
                          <span className="sample-pill">{t.sampleDataBadge}</span>
                        )}
                      </div>
                      <p className="order-card__time">
                        {formatOrderTimestamp(order.createdAt, language)}
                        {etaText ? ` • ${etaText}` : ''}
                        {order.status !== 'cancelled' && paymentStatus === 'pending'
                          ? ` • ${t.codCollectOnDeliveryHint}`
                          : ''}
                      </p>
                    </div>

                    <div className="order-card__total">
                      <span>{t.totalLabel}</span>
                      <strong>₹{order.totalAmount}</strong>
                    </div>
                  </div>

                  {order.status === 'cancelled' ? (
                    <div className="order-cancelled-banner" role="status">
                      <CloseIcon className="order-cancelled-banner__icon" />
                      <span>{t.cancelledNotice}</span>
                    </div>
                  ) : (
                    <div className="order-progress" aria-label={t.orderStatuses[order.status]}>
                      {ORDER_STEPS.map((stepId, index) => {
                        const reached = index <= currentStepIdx
                        return (
                          <div
                            key={stepId}
                            className={`order-progress__step ${
                              reached ? 'order-progress__step--done' : ''
                            }`}
                          >
                            <span className="order-progress__dot">
                              {reached && <CheckCircleIcon className="order-progress__check" />}
                            </span>
                            <span className="order-progress__label">
                              {t.orderStatuses[stepId]}
                            </span>
                          </div>
                        )
                      })}
                    </div>
                  )}

                  <div className="order-card__items">
                    {order.items.map((item) => {
                      const localizedItemName = getLocalizedProductName(
                        item.productId,
                        item.name,
                      )
                      return (
                        <div key={item.id ?? item.productId} className="order-item-row">
                          <img
                            src={item.image}
                            alt={localizedItemName}
                            className="order-item-row__img"
                          />
                          <div className="order-item-row__info">
                            <strong>{localizedItemName}</strong>
                            <span>
                              {item.quantityKg} {t.kg} × ₹{item.unitPrice}
                              {t.perKg} • {item.farmerName}
                              {item.pricingTier
                                ? ` • ${
                                    item.pricingTier === 'wholesale'
                                      ? t.wholesaleTag
                                      : t.retailTag
                                  }`
                                : ''}
                            </span>
                          </div>
                          <strong className="order-item-row__line-total">
                            ₹{item.quantityKg * item.unitPrice}
                          </strong>
                        </div>
                      )
                    })}
                  </div>

                  <div className="order-card__footer">
                    <div className="order-card__address">
                      <MapPinIcon className="order-card__pin" />
                      <span>{order.deliveryAddress}</span>
                    </div>

                    <div className="order-card__actions">
                      {canCancel && (
                        confirmCancelId === order.id ? (
                          <div className="order-cancel-confirm">
                            <button
                              type="button"
                              className="btn btn-accent"
                              disabled={isCancellingThis}
                              onClick={() => {
                                void Promise.resolve(onCancelOrder?.(order.id)).then(
                                  (ok) => {
                                    if (ok !== false) {
                                      setConfirmCancelId(null)
                                    }
                                  },
                                )
                              }}
                            >
                              {isCancellingThis
                                ? t.cancellingOrder
                                : t.confirmCancelOrderBtn}
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              disabled={isCancellingThis}
                              onClick={() => setConfirmCancelId(null)}
                            >
                              {t.cancel}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-secondary order-cancel-btn"
                            onClick={() => setConfirmCancelId(order.id)}
                          >
                            {t.cancelOrderBtn}
                          </button>
                        )
                      )}

                      <button
                        type="button"
                        className="btn btn-secondary order-card__reorder"
                        onClick={() => onReorder(order)}
                      >
                        {t.reorderBtn}
                        <ArrowRightIcon className="order-card__arrow" />
                      </button>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
}
