import { TRANSLATIONS } from '../i18n/translations'
import type { ActiveTab, LanguageCode } from '../types/marketplace'
import {
  ArrowRightIcon,
  GridIcon,
  HomeIcon,
  ScaleIcon,
  ShoppingBagIcon,
  SproutIcon,
} from './Icons'
import './BottomNav.css'

interface BottomNavProps {
  activeTab: ActiveTab
  language: LanguageCode
  cartCount: number
  cartSubtotal: number
  onSelectTab: (tab: ActiveTab) => void
  onOpenCart: () => void
}

export function BottomNav({
  activeTab,
  language,
  cartCount,
  cartSubtotal,
  onSelectTab,
  onOpenCart,
}: BottomNavProps) {
  const t = TRANSLATIONS[language]

  return (
    <div className="mobile-bottom-dock">
      {cartCount > 0 && (
        <button
          type="button"
          className="floating-cart-bar"
          onClick={onOpenCart}
          aria-label={`${t.viewCart} (${cartCount} ${t.kg})`}
        >
          <div className="floating-cart-bar__left">
            <span className="floating-cart-bar__icon-wrap">
              <ShoppingBagIcon className="floating-cart-bar__icon" />
            </span>
            <div className="floating-cart-bar__meta">
              <strong>
                {cartCount} {t.kg} • ₹{cartSubtotal}
              </strong>
              <span>{t.farmDirectSavings}</span>
            </div>
          </div>
          <span className="floating-cart-bar__cta">
            {t.viewCart}
            <ArrowRightIcon className="floating-cart-bar__arrow" />
          </span>
        </button>
      )}

      <nav className="bottom-nav" aria-label="Mobile app navigation">
        <button
          type="button"
          className={`bottom-nav__item ${activeTab === 'home' ? 'bottom-nav__item--active' : ''}`}
          onClick={() => onSelectTab('home')}
        >
          <HomeIcon className="bottom-nav__icon" />
          <span>{t.navStore}</span>
        </button>

        <button
          type="button"
          className={`bottom-nav__item ${activeTab === 'categories' ? 'bottom-nav__item--active' : ''}`}
          onClick={() => onSelectTab('categories')}
        >
          <GridIcon className="bottom-nav__icon" />
          <span>{t.navCategories}</span>
        </button>

        <button
          type="button"
          className={`bottom-nav__item ${activeTab === 'bulk' ? 'bottom-nav__item--active' : ''}`}
          onClick={() => onSelectTab('bulk')}
        >
          <ScaleIcon className="bottom-nav__icon" />
          <span>{t.navBulk}</span>
        </button>

        <button
          type="button"
          className={`bottom-nav__item ${activeTab === 'orders' ? 'bottom-nav__item--active' : ''}`}
          onClick={() => onSelectTab('orders')}
        >
          <ShoppingBagIcon className="bottom-nav__icon" />
          <span>{t.navOrders}</span>
        </button>

        <button
          type="button"
          className={`bottom-nav__item ${activeTab === 'farmer' ? 'bottom-nav__item--active' : ''}`}
          onClick={() => onSelectTab('farmer')}
        >
          <SproutIcon className="bottom-nav__icon" />
          <span>{t.navFarmer}</span>
        </button>
      </nav>
    </div>
  )
}
