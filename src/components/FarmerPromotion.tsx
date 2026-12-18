import farmerPromoImg from '../assets/images/farmer-promo.webp'
import { TRANSLATIONS } from '../i18n/translations'
import type { LanguageCode } from '../types/marketplace'
import { ArrowRightIcon, CheckCircleIcon } from './Icons'
import './FarmerPromotion.css'

interface FarmerPromotionProps {
  language: LanguageCode
  onStartSelling: () => void
}

export function FarmerPromotion({ language, onStartSelling }: FarmerPromotionProps) {
  const t = TRANSLATIONS[language]

  return (
    <section className="farmer-promo section-padding" id="farmer-seller">
      <div className="container">
        <div className="farmer-promo__card">
          <div className="farmer-promo__content">
            <span className="farmer-promo__eyebrow">{t.farmerPromoEyebrow}</span>
            <h2 className="farmer-promo__title">{t.farmerPromoTitle}</h2>
            <p className="farmer-promo__desc">{t.farmerPromoDesc}</p>

            <ul className="farmer-promo__perks">
              {t.farmerPerks.map((perk) => (
                <li key={perk} className="farmer-promo__perk">
                  <CheckCircleIcon className="farmer-promo__perk-icon" />
                  <span>{perk}</span>
                </li>
              ))}
            </ul>

            <div className="farmer-promo__actions">
              <button type="button" className="btn btn-accent" onClick={onStartSelling}>
                {t.startSelling}
                <ArrowRightIcon className="farmer-promo__cta-icon" />
              </button>
              <span className="farmer-promo__note">{t.zeroOnboardingFee}</span>
            </div>
          </div>

          <div className="farmer-promo__media">
            <img
              src={farmerPromoImg}
              alt={t.farmerPromoTitle}
              className="farmer-promo__image"
              loading="lazy"
            />
          </div>
        </div>
      </div>
    </section>
  )
}
