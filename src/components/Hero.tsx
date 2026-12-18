import farmerPromoImg from '../assets/images/farmer-promo.webp'
import heroFarmImg from '../assets/images/hero-farm.webp'
import { TRANSLATIONS } from '../i18n/translations'
import type { LanguageCode } from '../types/marketplace'
import { ArrowRightIcon, BoltIcon } from './Icons'
import './Hero.css'

interface HeroProps {
  language: LanguageCode
  etaMinutes: number
  onOpenFarmerHub: () => void
}

export function Hero({ language, etaMinutes, onOpenFarmerHub }: HeroProps) {
  const t = TRANSLATIONS[language]

  return (
    <section className="qcom-banners" id="home" aria-label="Featured farm offers">
      <div className="container">
        <div className="banner-rail">
          <article className="promo-banner promo-banner--primary">
            <div className="promo-banner__content">
              <span className="promo-banner__pill">
                <BoltIcon className="promo-banner__pill-icon" />
                {etaMinutes} {t.mins} • {t.heroBadge}
              </span>
              <h1 className="promo-banner__title">{t.heroTitle}</h1>
              <p className="promo-banner__desc">{t.heroDesc}</p>
              <a href="#marketplace" className="promo-banner__btn promo-banner__btn--light">
                {t.heroCta}
                <ArrowRightIcon className="promo-banner__btn-icon" />
              </a>
            </div>
            <div className="promo-banner__media">
              <img
                src={heroFarmImg}
                alt="Freshly harvested baskets of Indian vegetables and wheat stalks on a sunlit farm table"
                className="promo-banner__img"
              />
            </div>
          </article>

          <article className="promo-banner promo-banner--secondary">
            <div className="promo-banner__content">
              <span className="promo-banner__pill promo-banner__pill--warm">
                {t.sellerBannerPill}
              </span>
              <h2 className="promo-banner__title promo-banner__title--dark">
                {t.sellerBannerTitle}
              </h2>
              <p className="promo-banner__desc promo-banner__desc--dark">
                {t.sellerBannerDesc}
              </p>
              <button
                type="button"
                className="promo-banner__btn promo-banner__btn--green"
                onClick={onOpenFarmerHub}
              >
                {t.sellerBannerCta}
                <ArrowRightIcon className="promo-banner__btn-icon" />
              </button>
            </div>
            <div className="promo-banner__media">
              <img
                src={farmerPromoImg}
                alt="Indian farmer smiling with a wooden crate of fresh harvest"
                className="promo-banner__img promo-banner__img--portrait"
              />
            </div>
          </article>
        </div>
      </div>
    </section>
  )
}
