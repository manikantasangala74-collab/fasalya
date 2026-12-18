import { TRANSLATIONS } from '../i18n/translations'
import type { LanguageCode } from '../types/marketplace'
import './LegalView.css'

interface NotFoundViewProps {
  language: LanguageCode
  onBackToStorefront: () => void
}

export function NotFoundView({
  language,
  onBackToStorefront,
}: NotFoundViewProps) {
  const t = TRANSLATIONS[language]

  return (
    <section className="legal-view" id="not-found">
      <div className="container">
        <div className="not-found-card" role="region" aria-label={t.notFoundTitle}>
          <span className="section-kicker">404</span>
          <h1>{t.notFoundTitle}</h1>
          <p>{t.notFoundDesc}</p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={onBackToStorefront}
          >
            {t.notFoundBackBtn}
          </button>
        </div>
      </div>
    </section>
  )
}
