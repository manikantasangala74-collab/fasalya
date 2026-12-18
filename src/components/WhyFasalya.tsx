import { TRANSLATIONS } from '../i18n/translations'
import type { LanguageCode, ValuePillar } from '../types/marketplace'
import { HandshakeIcon, LeafIcon, ScaleIcon, SproutIcon } from './Icons'
import './WhyFasalya.css'

interface WhyFasalyaProps {
  pillars: ValuePillar[]
  language: LanguageCode
}

function PillarIcon({ iconName }: { iconName: ValuePillar['iconName'] }) {
  switch (iconName) {
    case 'handshake':
      return <HandshakeIcon className="pillar-card__icon" />
    case 'leaf':
      return <LeafIcon className="pillar-card__icon" />
    case 'scale':
      return <ScaleIcon className="pillar-card__icon" />
    case 'sprout':
      return <SproutIcon className="pillar-card__icon" />
  }
}

export function WhyFasalya({ pillars, language }: WhyFasalyaProps) {
  const t = TRANSLATIONS[language]

  return (
    <section className="why-fasalya section-padding" id="about">
      <div className="container">
        <div className="why-fasalya__layout">
          <div className="why-fasalya__intro">
            <span className="section-eyebrow">{t.whyFasalyaEyebrow}</span>
            <h2 className="section-title">{t.whyFasalyaTitle}</h2>
            <p className="section-subtitle">{t.whyFasalyaSubtitle}</p>

            <div className="why-fasalya__stat-box">
              <div>
                <strong>{t.statHigherValue}</strong>
                <span>{t.statHigherLabel}</span>
              </div>
              <div>
                <strong>{t.statTurnaroundValue}</strong>
                <span>{t.statTurnaroundLabel}</span>
              </div>
            </div>
          </div>

          <div className="why-fasalya__grid">
            {pillars.map((pillar, index) => {
              const localizedPillar = t.pillars[index] ?? pillar
              return (
                <article key={pillar.id} className="pillar-card">
                  <div className="pillar-card__top">
                    <div className="pillar-card__icon-wrap">
                      <PillarIcon iconName={pillar.iconName} />
                    </div>
                    <span className="pillar-card__metric">{localizedPillar.metric}</span>
                  </div>
                  <h3 className="pillar-card__title">{localizedPillar.title}</h3>
                  <p className="pillar-card__desc">{localizedPillar.description}</p>
                </article>
              )
            })}
          </div>
        </div>
      </div>
    </section>
  )
}
