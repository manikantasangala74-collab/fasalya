import { LEGAL_CONTENT, type LegalDocKind } from '../i18n/legalContent'
import { TRANSLATIONS } from '../i18n/translations'
import type { AppView, LanguageCode } from '../types/marketplace'
import './LegalView.css'

export type { LegalDocKind }

interface LegalViewProps {
  docKind: LegalDocKind
  language: LanguageCode
  onNavigateView: (view: AppView) => void
}

export function LegalView({
  docKind,
  language,
  onNavigateView,
}: LegalViewProps) {
  const t = TRANSLATIONS[language]
  const docContent = LEGAL_CONTENT[language][docKind]

  const title =
    docKind === 'privacy'
      ? t.legalPrivacyTitle
      : docKind === 'terms'
        ? t.legalTermsTitle
        : t.legalRefundTitle

  const subtitle =
    docKind === 'privacy'
      ? t.legalPrivacySubtitle
      : docKind === 'terms'
        ? t.legalTermsSubtitle
        : t.legalRefundSubtitle

  return (
    <section className="legal-view" id={`legal-${docKind}`}>
      <div className="container">
        <article className="legal-card">
          <div className="legal-draft-banner" role="note">
            <strong>{t.legalDraftBadge}:</strong> {t.legalDraftNotice}
          </div>

          <div className="legal-tabs" role="tablist" aria-label={t.footerLegalTitle}>
            <button
              type="button"
              role="tab"
              aria-selected={docKind === 'privacy'}
              className={`qcom-tab ${docKind === 'privacy' ? 'qcom-tab--active' : ''}`}
              onClick={() => onNavigateView('privacy')}
            >
              {t.legalPrivacyTitle}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={docKind === 'terms'}
              className={`qcom-tab ${docKind === 'terms' ? 'qcom-tab--active' : ''}`}
              onClick={() => onNavigateView('terms')}
            >
              {t.legalTermsTitle}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={docKind === 'refund'}
              className={`qcom-tab ${docKind === 'refund' ? 'qcom-tab--active' : ''}`}
              onClick={() => onNavigateView('refund')}
            >
              {t.legalRefundTitle}
            </button>
          </div>

          <header className="legal-header">
            <span className="section-kicker">{t.legalDraftBadge}</span>
            <h1>{title}</h1>
            <p className="legal-subtitle">{subtitle}</p>
          </header>

          {docContent.sections.map((section) => (
            <section key={section.heading} className="legal-section">
              <h2>{section.heading}</h2>

              {section.paragraphs?.map((paragraph, idx) => (
                <p key={idx}>{paragraph}</p>
              ))}

              {section.bullets && (
                <ul>
                  {section.bullets.map((item, idx) => (
                    <li key={idx}>
                      {item.label ? (
                        <>
                          <strong>{item.label}:</strong> {item.text}
                        </>
                      ) : (
                        item.text
                      )}
                    </li>
                  ))}
                </ul>
              )}

              {section.ownerNote && (
                <p className="legal-owner-note">
                  <strong>{section.ownerNote.label}</strong> {section.ownerNote.text}
                </p>
              )}
            </section>
          ))}

          <div className="legal-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onNavigateView('storefront')}
            >
              {t.notFoundBackBtn}
            </button>
          </div>
        </article>
      </div>
    </section>
  )
}
