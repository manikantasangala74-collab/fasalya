import { useState } from 'react'
import { TRANSLATIONS } from '../i18n/translations'
import { validateContactInquiry } from '../services/inquiryCore'
import { submitContactInquiry } from '../services/inquiryService'
import type { LanguageCode } from '../types/marketplace'
import { MailIcon, MapPinIcon, PhoneIcon } from './Icons'
import './ContactSection.css'

interface ContactSectionProps {
  language: LanguageCode
  onNotify: (message: string) => void
}

export function ContactSection({ language, onNotify }: ContactSectionProps) {
  const t = TRANSLATIONS[language]
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [inquiryType, setInquiryType] = useState(t.inquiryTypes[0].value)
  const [message, setMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  const clearFeedback = () => {
    if (errorMsg) setErrorMsg(null)
    if (successMsg) setSuccessMsg(null)
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submitting) return

    setErrorMsg(null)
    setSuccessMsg(null)

    const trimmedEmail = email.trim()
    const validation = validateContactInquiry({
      fullName: name,
      email: trimmedEmail,
      inquiryType,
      message,
    })

    if (!validation.valid) {
      const errorMap: Record<NonNullable<typeof validation.issue>, string> = {
        full_name: `${t.labelFullName}: ${t.validation.requiredField}`,
        email: !trimmedEmail
          ? `${t.labelEmail}: ${t.validation.requiredField}`
          : t.validation.invalidEmail,
        inquiry_type: `${t.labelInquiryType}: ${t.validation.requiredField}`,
        message: t.validation.requiredMessage,
      }
      setErrorMsg(
        validation.issue
          ? errorMap[validation.issue]
          : t.submissionFailedLabel,
      )
      return
    }

    setSubmitting(true)
    try {
      await submitContactInquiry({
        fullName: name,
        email: trimmedEmail,
        inquiryType,
        message,
      })

      setName('')
      setEmail('')
      setMessage('')
      setSuccessMsg(t.submissionSuccessLabel)
      onNotify(t.submissionSuccessLabel)
    } catch (error) {
      const detail =
        error instanceof Error && error.message.trim()
          ? `${t.submissionFailedLabel}: ${error.message}`
          : t.submissionFailedLabel
      setErrorMsg(detail)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="contact-section section-padding" id="contact">
      <div className="container">
        <div className="contact-section__grid">
          <div className="contact-section__info">
            <span className="section-eyebrow">{t.contactEyebrow}</span>
            <h2 className="section-title">{t.contactTitle}</h2>
            <p className="section-subtitle">{t.contactSubtitle}</p>

            <div className="contact-cards">
              <div className="contact-card">
                <MailIcon className="contact-card__icon" />
                <div>
                  <strong>{t.emailSupportLabel}</strong>
                  <span>support@fasalya.in</span>
                </div>
              </div>

              <div className="contact-card">
                <PhoneIcon className="contact-card__icon" />
                <div>
                  <strong>{t.helplineLabel}</strong>
                  <span>{t.helplineHours}</span>
                </div>
              </div>

              <div className="contact-card">
                <MapPinIcon className="contact-card__icon" />
                <div>
                  <strong>{t.opsHubLabel}</strong>
                  <span>{t.opsHubAddress}</span>
                </div>
              </div>
            </div>
          </div>

          <form className="contact-form" onSubmit={handleSubmit} noValidate>
            <h3 className="contact-form__heading">{t.sendInquiryHeading}</h3>

            <div className="contact-form__row">
              <label className="form-field">
                <span>{t.labelFullName}</span>
                <input
                  type="text"
                  required
                  disabled={submitting}
                  placeholder={t.placeholderFarmOrBuyerName.buyer}
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value)
                    clearFeedback()
                  }}
                />
              </label>

              <label className="form-field">
                <span>{t.labelEmail}</span>
                <input
                  type="email"
                  required
                  disabled={submitting}
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value)
                    clearFeedback()
                  }}
                />
              </label>
            </div>

            <label className="form-field">
              <span>{t.labelInquiryType}</span>
              <select
                value={inquiryType}
                disabled={submitting}
                onChange={(e) => {
                  setInquiryType(e.target.value)
                  clearFeedback()
                }}
              >
                {t.inquiryTypes.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="form-field">
              <span>{t.labelMessage}</span>
              <textarea
                rows={3}
                required
                disabled={submitting}
                placeholder={t.placeholderMessage}
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value)
                  clearFeedback()
                }}
              />
            </label>

            {errorMsg && (
              <p className="form-error-msg" role="alert">
                {errorMsg}
              </p>
            )}

            {successMsg && (
              <p className="form-success-msg" role="status">
                {successMsg}
              </p>
            )}

            <button
              type="submit"
              className="btn btn-primary contact-form__submit"
              disabled={submitting}
            >
              {submitting ? t.authSubmitting : t.btnSubmitInquiry}
            </button>
          </form>
        </div>
      </div>
    </section>
  )
}
