import { formatUnreadBadgeCount } from '../services/notificationUtils'
import { LANGUAGE_OPTIONS, TRANSLATIONS } from '../i18n/translations'
import type {
  AppView,
  DeliveryLocation,
  LanguageCode,
} from '../types/marketplace'
import {
  BellIcon,
  BoltIcon,
  ChevronDownIcon,
  CloseIcon,
  FasalyaLogoMark,
  SearchIcon,
  ShoppingBagIcon,
  UserFarmerIcon,
} from './Icons'
import './Header.css'

interface HeaderProps {
  location: DeliveryLocation
  language: LanguageCode
  activeView: AppView
  searchQuery: string
  cartCount: number
  cartSubtotal: number
  ordersCount: number
  unreadNotificationsCount?: number
  isNotificationsOpen?: boolean
  authUserLabel?: string | null
  isAuthenticated?: boolean
  isAdmin?: boolean
  onLanguageChange: (lang: LanguageCode) => void
  onNavigateView: (view: AppView) => void
  onSearchChange: (value: string) => void
  onOpenLocation: () => void
  onOpenCart: () => void
  onOpenNotifications?: () => void
}

export function Header({
  location,
  language,
  activeView,
  searchQuery,
  cartCount,
  cartSubtotal,
  ordersCount,
  unreadNotificationsCount = 0,
  isNotificationsOpen = false,
  authUserLabel,
  isAuthenticated = false,
  isAdmin = false,
  onLanguageChange,
  onNavigateView,
  onSearchChange,
  onOpenLocation,
  onOpenCart,
  onOpenNotifications,
}: HeaderProps) {
  const t = TRANSLATIONS[language]
  const unreadBadgeText =
    isAuthenticated && unreadNotificationsCount > 0
      ? formatUnreadBadgeCount(unreadNotificationsCount)
      : null
  const localizedLocation = t.locationCities[location.id] ?? {
    area: location.area,
    city: location.city,
    hubName: location.hubName,
  }

  const handleQuickTagClick = (query: string) => {
    onNavigateView('storefront')
    onSearchChange(query)
    window.setTimeout(() => {
      const marketplaceEl = document.getElementById('marketplace')
      marketplaceEl?.scrollIntoView({ behavior: 'smooth' })
    }, 60)
  }

  const handleSearchInput = (value: string) => {
    onSearchChange(value)
    if (value.trim().length > 0 && activeView !== 'storefront') {
      onNavigateView('storefront')
    }
  }

  return (
    <header className="qcom-header" id="top">
      <div className="container qcom-header__inner">
        <div className="qcom-header__top">
          <div className="qcom-header__left">
            <button
              type="button"
              className="qcom-logo"
              onClick={() => onNavigateView('storefront')}
              aria-label="FASALYA Home"
            >
              <FasalyaLogoMark className="qcom-logo__mark" />
              <div className="qcom-logo__text">
                <span className="qcom-logo__name">FASALYA</span>
                <span className="qcom-logo__tagline">{t.tagline}</span>
              </div>
            </button>

            <div className="qcom-header__divider" aria-hidden="true" />

            <button
              type="button"
              className="delivery-selector"
              onClick={onOpenLocation}
              aria-label={`${t.selectLocationTitle}: ${localizedLocation.area}, ${location.etaMinutes} ${t.mins}`}
            >
              <span className="delivery-eta">
                <BoltIcon className="delivery-eta__icon" />
                {t.deliveryIn} {location.etaMinutes} {t.mins}
              </span>
              <span className="delivery-address">
                <span className="delivery-address__text">
                  {localizedLocation.area}, {localizedLocation.city}
                </span>
                <ChevronDownIcon className="delivery-address__chevron" />
              </span>
            </button>
          </div>

          <div className="qcom-search qcom-search--desktop">
            <SearchIcon className="qcom-search__icon" />
            <input
              type="search"
              className="qcom-search__input"
              placeholder={t.searchPlaceholder}
              value={searchQuery}
              onChange={(e) => handleSearchInput(e.target.value)}
              aria-label={t.searchPlaceholder}
            />
            {searchQuery && (
              <button
                type="button"
                className="qcom-search__clear"
                onClick={() => onSearchChange('')}
                aria-label={t.clear}
              >
                <CloseIcon className="qcom-search__clear-icon" />
              </button>
            )}
          </div>

          <div className="qcom-header__right">
            <select
              className="lang-select"
              value={language}
              onChange={(e) => onLanguageChange(e.target.value as LanguageCode)}
              aria-label={t.appLanguageTitle}
              title={t.appLanguageTitle}
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.nativeLabel}
                </option>
              ))}
            </select>

            <button
              type="button"
              className={`notification-bell-btn ${
                isNotificationsOpen ? 'notification-bell-btn--active' : ''
              } ${unreadBadgeText ? 'notification-bell-btn--has-unread' : ''}`}
              onClick={onOpenNotifications}
              aria-label={t.notifications.bellAriaLabel(
                isAuthenticated ? unreadNotificationsCount : 0,
              )}
              aria-expanded={isNotificationsOpen}
              aria-haspopup="dialog"
              title={t.notifications.title}
            >
              <BellIcon className="notification-bell-btn__icon" />
              {unreadBadgeText && (
                <span className="notification-bell-btn__badge" aria-hidden="true">
                  {unreadBadgeText}
                </span>
              )}
            </button>

            <button
              type="button"
              className={`profile-btn ${activeView === 'profile' ? 'profile-btn--active' : ''} ${
                isAuthenticated ? 'profile-btn--signed-in' : ''
              }`}
              onClick={() => onNavigateView('profile')}
              aria-label={authUserLabel ? `${t.navAccount}: ${authUserLabel}` : t.navAccount}
              title={authUserLabel ? `${t.signedInBadge}: ${authUserLabel}` : t.profileTitle}
            >
              <UserFarmerIcon className="profile-btn__icon" />
              <span className="profile-btn__label">{authUserLabel || t.navAccount}</span>
            </button>

            <button
              type="button"
              className={`desktop-cart-btn ${cartCount > 0 ? 'desktop-cart-btn--filled' : ''}`}
              onClick={onOpenCart}
              aria-label={`${t.myCart} (${cartCount} ${t.kg})`}
            >
              <ShoppingBagIcon className="desktop-cart-btn__icon" />
              {cartCount > 0 ? (
                <span className="desktop-cart-btn__text">
                  <strong>
                    {cartCount} {t.kg}
                  </strong>{' '}
                  • ₹{cartSubtotal}
                </span>
              ) : (
                <span className="desktop-cart-btn__text">{t.myCart}</span>
              )}
            </button>
          </div>
        </div>

        <nav className="desktop-workspace-nav" aria-label="FASALYA workspace">
          <button
            type="button"
            className={`workspace-pill ${activeView === 'storefront' ? 'workspace-pill--active' : ''}`}
            onClick={() => onNavigateView('storefront')}
          >
            {t.navStore}
          </button>
          <button
            type="button"
            className={`workspace-pill ${activeView === 'bulk' ? 'workspace-pill--active' : ''}`}
            onClick={() => onNavigateView('bulk')}
          >
            {t.navBulk} {t.bulkDesktopSuffix}
          </button>
          <button
            type="button"
            className={`workspace-pill ${activeView === 'orders' ? 'workspace-pill--active' : ''}`}
            onClick={() => onNavigateView('orders')}
          >
            {t.navOrders} ({ordersCount})
          </button>
          <button
            type="button"
            className={`workspace-pill ${activeView === 'farmer' ? 'workspace-pill--active' : ''}`}
            onClick={() => onNavigateView('farmer')}
          >
            {t.navFarmer}
          </button>
          <button
            type="button"
            className={`workspace-pill ${activeView === 'profile' ? 'workspace-pill--active' : ''}`}
            onClick={() => onNavigateView('profile')}
          >
            {t.navAccount}
          </button>
          {isAdmin && (
            <button
              type="button"
              className={`workspace-pill ${activeView === 'admin' ? 'workspace-pill--active' : ''}`}
              onClick={() => onNavigateView('admin')}
            >
              {t.navAdmin}
            </button>
          )}
        </nav>

        <div className="qcom-header__search-row">
          <div className="qcom-search">
            <SearchIcon className="qcom-search__icon" />
            <input
              type="search"
              className="qcom-search__input"
              placeholder={t.searchPlaceholder}
              value={searchQuery}
              onChange={(e) => handleSearchInput(e.target.value)}
              aria-label={t.searchPlaceholder}
            />
            {searchQuery && (
              <button
                type="button"
                className="qcom-search__clear"
                onClick={() => onSearchChange('')}
                aria-label={t.clear}
              >
                <CloseIcon className="qcom-search__clear-icon" />
              </button>
            )}
          </div>
        </div>

        {activeView === 'storefront' && (
          <div className="quick-search-strip" aria-label={t.popularLabel}>
            <span className="quick-search-strip__label">{t.popularLabel}</span>
            <div className="quick-search-strip__chips">
              {t.popularTags.map((tag) => (
                <button
                  key={tag.query}
                  type="button"
                  className={`quick-chip ${
                    searchQuery.toLowerCase() === tag.query.toLowerCase() ||
                    searchQuery.toLowerCase() === tag.label.toLowerCase()
                      ? 'quick-chip--active'
                      : ''
                  }`}
                  onClick={() => handleQuickTagClick(tag.label)}
                >
                  {tag.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </header>
  )
}
