import { TRANSLATIONS } from '../i18n/translations'
import type { LanguageCode, ProcessStep } from '../types/marketplace'
import './HowItWorks.css'

interface HowItWorksProps {
  steps: ProcessStep[]
  language: LanguageCode
}

export function HowItWorks({ steps, language }: HowItWorksProps) {
  const t = TRANSLATIONS[language]

  return (
    <section className="how-it-works section-padding" id="how-it-works">
      <div className="container">
        <div className="section-header section-header--center">
          <span className="section-eyebrow">{t.howItWorksEyebrow}</span>
          <h2 className="section-title">{t.howItWorksTitle}</h2>
          <p className="section-subtitle">{t.howItWorksSubtitle}</p>
        </div>

        <div className="steps-grid">
          {steps.map((step, index) => {
            const localizedStep = t.steps[index] ?? step
            return (
              <article key={step.stepNumber} className="step-card">
                <div className="step-card__header">
                  <span className="step-card__number">{step.stepNumber}</span>
                  <span className="step-card__line" aria-hidden="true" />
                </div>
                <h3 className="step-card__title">{localizedStep.title}</h3>
                <p className="step-card__desc">{localizedStep.description}</p>
                <p className="step-card__detail">{localizedStep.detail}</p>
              </article>
            )
          })}
        </div>
      </div>
    </section>
  )
}
