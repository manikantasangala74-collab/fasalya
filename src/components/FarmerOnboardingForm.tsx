import { useState } from 'react'
import { TRANSLATIONS } from '../i18n/translations'
import { validateFarmerOnboardingForm } from '../services/farmerOnboardingService'
import type { FarmerProfile, LanguageCode } from '../types/marketplace'
import { CheckCircleIcon } from './Icons'

interface FarmerOnboardingFormProps {
  mode: 'register' | 'update' | 'preview'
  initialProfile: FarmerProfile
  language: LanguageCode
  submitting?: boolean
  submitError?: string | null
  submitSuccess?: string | null
  onClearFeedback?: () => void
  onCancel?: () => void
  onSubmit: (next: FarmerProfile) => Promise<boolean | void> | boolean | void
}

export function FarmerOnboardingForm({
  mode,
  initialProfile,
  language,
  submitting = false,
  submitError = null,
  submitSuccess = null,
  onClearFeedback,
  onCancel,
  onSubmit,
}: FarmerOnboardingFormProps) {
  const t = TRANSLATIONS[language]
  const [edits, setEdits] = useState<Partial<FarmerProfile> | null>(null)
  const [validationError, setValidationError] = useState<string | null>(null)

  const draft: FarmerProfile = edits
    ? { ...initialProfile, ...edits }
    : initialProfile

  const updateField = <K extends keyof FarmerProfile>(
    key: K,
    value: FarmerProfile[K],
  ) => {
    setEdits((prev) => ({ ...(prev ?? {}), [key]: value }))
    setValidationError(null)
    onClearFeedback?.()
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const issue = validateFarmerOnboardingForm(draft, mode !== 'preview')
    if (issue === 'required') {
      setValidationError(t.validation.requiredFarmerFields)
      return
    }
    if (issue === 'phone') {
      setValidationError(t.validation.invalidPhone)
      return
    }

    setValidationError(null)
    const result = await onSubmit(draft)
    if (result !== false) {
      setEdits(null)
    }
  }

  const displayedError = validationError ?? submitError
  const submitLabel = submitting
    ? t.farmerSubmitting
    : mode === 'register'
      ? t.btnSubmitFarmerReg
      : t.btnSaveFarmerProfile

  return (
    <form className="profile-form" onSubmit={(e) => void handleSubmit(e)} noValidate>
      <div className="profile-form-grid">
        <label className="form-field">
          <span>{t.labelFarmerName} *</span>
          <input
            type="text"
            required
            disabled={submitting}
            placeholder={t.placeholderFarmOrBuyerName.farmer}
            value={draft.farmerName}
            onChange={(e) => updateField('farmerName', e.target.value)}
          />
        </label>

        <label className="form-field">
          <span>{t.labelContactPhone} *</span>
          <input
            type="tel"
            required
            disabled={submitting}
            placeholder="+91 98765 43210"
            value={draft.phone}
            onChange={(e) => updateField('phone', e.target.value)}
          />
        </label>

        <label className="form-field">
          <span>{t.labelFarmOrFpoName} *</span>
          <input
            type="text"
            required
            disabled={submitting}
            placeholder={t.placeholderFarmName}
            value={draft.farmName}
            onChange={(e) => updateField('farmName', e.target.value)}
          />
        </label>

        <label className="form-field">
          <span>{t.labelVillage} *</span>
          <input
            type="text"
            required
            disabled={submitting}
            placeholder={t.placeholderVillage}
            value={draft.village ?? ''}
            onChange={(e) => updateField('village', e.target.value)}
          />
        </label>

        <label className="form-field">
          <span>{t.labelDistrict} *</span>
          <input
            type="text"
            required
            disabled={submitting}
            placeholder={t.placeholderDistrict}
            value={draft.district}
            onChange={(e) => updateField('district', e.target.value)}
          />
        </label>

        <label className="form-field">
          <span>{t.labelState} *</span>
          <input
            type="text"
            required
            disabled={submitting}
            placeholder={t.placeholderState}
            value={draft.state}
            onChange={(e) => updateField('state', e.target.value)}
          />
        </label>
      </div>

      <label className="form-field">
        <span>{t.labelFarmDetails} *</span>
        <input
          type="text"
          required
          disabled={submitting}
          placeholder={t.placeholderFarmDetails}
          value={draft.primaryCrops}
          onChange={(e) => updateField('primaryCrops', e.target.value)}
        />
      </label>

      <label className="form-field">
        <span>{t.labelFpoId}</span>
        <input
          type="text"
          disabled={submitting}
          placeholder={t.placeholderFpoId}
          value={draft.fpoMemberId}
          onChange={(e) => updateField('fpoMemberId', e.target.value)}
        />
      </label>

      {displayedError && (
        <p className="form-error-msg" role="alert">
          {displayedError}
        </p>
      )}

      {submitSuccess && (
        <p className="form-success-msg" role="status">
          {submitSuccess}
        </p>
      )}

      <div className="farmer-onboarding-actions">
        <button
          type="submit"
          className="btn btn-primary profile-save-btn"
          disabled={submitting}
        >
          <CheckCircleIcon className="profile-save-btn__icon" />
          {submitLabel}
        </button>

        {onCancel && (
          <button
            type="button"
            className="btn btn-secondary"
            disabled={submitting}
            onClick={onCancel}
          >
            {t.cancel}
          </button>
        )}
      </div>
    </form>
  )
}
