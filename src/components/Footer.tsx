import { TRANSLATIONS } from '../i18n/translations'
import type { AppView, AuthModalMode, LanguageCode, UserRole } from '../types/marketplace'
import { FasalyaLogoMark } from './Icons'
import './Footer.css'

interface FooterProps {
  language: LanguageCode
  onNavigateView: (view: AppView) => void
  onOpenAuth: (mode: AuthModalMode, role?: UserRole) => void
  onNotify: (message: string) => void
}

export function Footer({
  language,
  onNavigateView,
  onOpenAuth,
  onNotify,
}: FooterProps) {
  const t = TRANSLATIONS[language]

  return (
    <footer className="site-footer">
      <div className="container">
        <div className="site-footer__grid">
          <div className="site-footer__brand">
            <button
              type="button"
              className="footer-logo"
              onClick={() => onNavigateView('storefront')}
            >
              <FasalyaLogoMark className="footer-logo__mark" />
              <span>FASALYA</span>
            </button>
            <p className="footer-tagline">{t.tagline}</p>
            <p className="footer-about">{t.footerAbout}</p>
            <p className="footer-about">{t.sampleDataNotice}</p>
          </div>

          <div className="footer-col">
            <h4>{t.footerNavTitle}</h4>
            <ul>
              <li>
                <button
                  type="button"
                  className="footer-link-btn"
                  onClick={() => onNavigateView('storefront')}
                >
                  {t.navStore}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  className="footer-link-btn"
                  onClick={() => onNavigateView('bulk')}
                >
                  {t.navBulk} {t.bulkDesktopSuffix}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  className="footer-link-btn"
                  onClick={() => onNavigateView('orders')}
                >
                  {t.navOrders}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  className="footer-link-btn"
                  onClick={() => onNavigateView('farmer')}
                >
                  {t.navFarmer}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  className="footer-link-btn"
                  onClick={() => onNavigateView('profile')}
                >
                  {t.navAccount}
                </button>
              </li>
            </ul>
          </div>

          <div className="footer-col">
            <h4>{t.footerSupportTitle}</h4>
            <ul>
              <li>
                <a href="#how-it-works">{t.footerHowOrdering}</a>
              </li>
              <li>
                <button
                  type="button"
                  className="footer-link-btn"
                  onClick={() => onNavigateView('bulk')}
                >
                  {t.footerBulkSupply}
                </button>
              </li>
              <li>
                <a href="mailto:support@fasalya.in">support@fasalya.in</a>
              </li>
              <li>
                <a href="tel:+912048509210">+91 20 4850 9210</a>
              </li>
            </ul>
          </div>

          <div className="footer-col">
            <h4>{t.footerFarmerTitle}</h4>
            <ul>
              <li>
                <button
                  type="button"
                  className="footer-link-btn"
                  onClick={() => onNavigateView('farmer')}
                >
                  {t.footerFarmerDash}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  className="footer-link-btn"
                  onClick={() => onOpenAuth('signup', 'farmer')}
                >
                  {t.footerFarmerReg}
                </button>
              </li>
              <li>
                <a href="mailto:farmers@fasalya.in">farmers@fasalya.in</a>
              </li>
            </ul>
          </div>

          <div className="footer-col">
            <h4>{t.footerLegalTitle}</h4>
            <ul>
              <li>
                <button
                  type="button"
                  className="footer-link-btn"
                  onClick={() => onNavigateView('privacy')}
                >
                  {t.legalPrivacyTitle}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  className="footer-link-btn"
                  onClick={() => onNavigateView('terms')}
                >
                  {t.legalTermsTitle}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  className="footer-link-btn"
                  onClick={() => onNavigateView('refund')}
                >
                  {t.legalRefundTitle}
                </button>
              </li>
            </ul>
          </div>
        </div>

        <div className="site-footer__bottom">
          <p className="site-footer__copy">{t.footerRights}</p>

          <div className="social-links" aria-label="Social media">
            <a
              href="#contact"
              aria-label="Instagram"
              className="social-link"
              onClick={(e) => {
                e.preventDefault()
                onNotify(t.toasts.socialHandle('Instagram', '@fasalya.india'))
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect x="3.5" y="3.5" width="17" height="17" rx="5" stroke="currentColor" strokeWidth="1.7" />
                <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="1.7" />
                <circle cx="17.2" cy="6.8" r="1" fill="currentColor" />
              </svg>
            </a>
            <a
              href="#contact"
              aria-label="LinkedIn"
              className="social-link"
              onClick={(e) => {
                e.preventDefault()
                onNotify(t.toasts.socialHandle('LinkedIn', 'FASALYA Agritech India'))
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect x="3.5" y="3.5" width="17" height="17" rx="3.5" stroke="currentColor" strokeWidth="1.7" />
                <path d="M8 10.5v6M8 7.5v.5M12 16.5v-4a2 2 0 0 1 4 0v4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
              </svg>
            </a>
            <a
              href="#contact"
              aria-label="X"
              className="social-link"
              onClick={(e) => {
                e.preventDefault()
                onNotify(t.toasts.socialHandle('X', '@fasalyaindia'))
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M5 4.5 19 19.5M19 4.5 5 19.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
              </svg>
            </a>
            <a
              href="#contact"
              aria-label="YouTube"
              className="social-link"
              onClick={(e) => {
                e.preventDefault()
                onNotify(t.toasts.socialHandle('YouTube', 'FASALYA Farm Stories'))
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect x="3" y="6" width="18" height="12" rx="4" stroke="currentColor" strokeWidth="1.7" />
                <path d="m10.5 9.5 4.5 2.5-4.5 2.5v-5Z" fill="currentColor" />
              </svg>
            </a>
          </div>
        </div>
      </div>
    </footer>
  )
}
