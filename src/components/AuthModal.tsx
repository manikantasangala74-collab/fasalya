import { useEffect, useState } from 'react'
import { TRANSLATIONS } from '../i18n/translations'
import type { AuthModalMode, LanguageCode, UserRole } from '../types/marketplace'
import { supabase } from '../lib/supabase'
import { parseAuthRateLimitError } from '../services/authRateLimit'
import {
  buildSignupMetadata,
  isBusinessSignupAccountType,
  SIGNUP_ACCOUNT_TYPES,
  type SignupBuyerAccountType,
  validateSignupInput,
} from '../services/authSignupUtils'
import { CloseIcon, FasalyaLogoMark } from './Icons'
import './AuthModal.css'

interface AuthModalProps {
  initialMode: AuthModalMode
  initialRole: UserRole
  language: LanguageCode
  onClose: () => void
  onSuccess: (message: string) => void
}

type SignupConfirmationState = {
  kind: 'verify_email' | 'signed_in' | 'farmer_next_step'
  email: string
}

export function AuthModal({
  initialMode,
  initialRole,
  language,
  onClose,
  onSuccess,
}: AuthModalProps) {
  const t = TRANSLATIONS[language]

  const [mode, setMode] = useState<AuthModalMode>(initialMode)
  const [role, setRole] = useState<UserRole>(initialRole)
  const [buyerAccountType, setBuyerAccountType] =
    useState<SignupBuyerAccountType>('customer')
  const [fullName, setFullName] = useState('')
  const [businessName, setBusinessName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [district, setDistrict] = useState('')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [infoMsg, setInfoMsg] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [cooldownSeconds, setCooldownSeconds] = useState(0)
  const [signupConfirmation, setSignupConfirmation] =
    useState<SignupConfirmationState | null>(null)

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !loading) onClose()
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose, loading])

  useEffect(() => {
    if (cooldownSeconds <= 0) return
    const timer = window.setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [cooldownSeconds])

  const resolveAuthError = (
    error: unknown,
  ): { message: string; cooldownSeconds: number } => {
    const rateLimit = parseAuthRateLimitError(error)
    if (rateLimit.isRateLimited) {
      return {
        message:
          rateLimit.retryAfterSeconds > 0
            ? t.validation.authRateLimitWithSeconds(rateLimit.retryAfterSeconds)
            : t.validation.authRateLimitGeneric,
        cooldownSeconds: rateLimit.retryAfterSeconds,
      }
    }

    const raw = error instanceof Error ? error.message : ''
    const lower = raw.toLowerCase()
    if (lower.includes('invalid login credentials')) {
      return { message: t.validation.invalidLoginCredentials, cooldownSeconds: 0 }
    }
    if (lower.includes('email not confirmed')) {
      return { message: t.validation.emailNotConfirmed, cooldownSeconds: 0 }
    }
    if (
      lower.includes('already registered') ||
      lower.includes('already been registered') ||
      lower.includes('user_already_exists')
    ) {
      return { message: t.validation.userAlreadyRegistered, cooldownSeconds: 0 }
    }
    return { message: raw || t.validation.authGenericError, cooldownSeconds: 0 }
  }

  const switchMode = (nextMode: AuthModalMode) => {
    setMode(nextMode)
    setErrorMsg(null)
    setInfoMsg(null)
    setSignupConfirmation(null)
  }

  const isCooldownBlocked =
    (mode === 'signup' || mode === 'forgot') && cooldownSeconds > 0

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (loading) return

    setErrorMsg(null)
    setInfoMsg(null)

    if (isCooldownBlocked) {
      setErrorMsg(t.validation.authRateLimitWithSeconds(cooldownSeconds))
      return
    }

    if (mode === 'recovery') {
      if (!password || password.length < 6) {
        setErrorMsg(t.validation.passwordTooShort)
        return
      }
      if (password !== confirmPassword) {
        setErrorMsg(t.validation.passwordMismatch)
        return
      }

      setLoading(true)
      try {
        const { error } = await supabase.auth.updateUser({ password })
        if (error) throw error

        onSuccess(t.toasts.authPasswordUpdated)
        onClose()
      } catch (error) {
        const resolved = resolveAuthError(error)
        setErrorMsg(resolved.message)
      } finally {
        setLoading(false)
      }
      return
    }

    const normalizedEmail = email.trim().toLowerCase()

    if (!normalizedEmail) {
      setErrorMsg(mode === 'forgot' ? t.validation.invalidEmail : t.validation.requiredEmailPassword)
      return
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setErrorMsg(t.validation.invalidEmail)
      return
    }

    if (mode === 'forgot') {
      setLoading(true)
      try {
        const redirectTo =
          typeof window !== 'undefined' ? window.location.origin : undefined
        const { error } = await supabase.auth.resetPasswordForEmail(
          normalizedEmail,
          redirectTo ? { redirectTo } : undefined,
        )
        if (error) throw error

        setInfoMsg(t.authResetSentNotice)
        setCooldownSeconds((prev) => Math.max(prev, 30))
        onSuccess(t.toasts.authResetEmailSent)
      } catch (error) {
        const resolved = resolveAuthError(error)
        setErrorMsg(resolved.message)
        if (resolved.cooldownSeconds > 0) {
          setCooldownSeconds(resolved.cooldownSeconds)
        }
      } finally {
        setLoading(false)
      }
      return
    }

    if (mode === 'login') {
      if (!password) {
        setErrorMsg(t.validation.requiredEmailPassword)
        return
      }

      if (password.length < 6) {
        setErrorMsg(t.validation.passwordTooShort)
        return
      }
    } else {
      const signupCheck = validateSignupInput({
        flowRole: role,
        accountType: buyerAccountType,
        fullName,
        email: normalizedEmail,
        password,
        businessName,
        district,
      })

      if (!signupCheck.valid) {
        const errorMap: Record<NonNullable<typeof signupCheck.issue>, string> = {
          email_required: t.validation.requiredEmailPassword,
          invalid_email: t.validation.invalidEmail,
          password_required: t.validation.requiredEmailPassword,
          password_too_short: t.validation.passwordTooShort,
          full_name_required: t.validation.requiredNamePhone,
          business_name_required: `${t.labelBulkBusinessName}: ${t.validation.requiredField}`,
          district_required: t.validation.requiredDistrictState,
          disallowed_role: t.validation.authGenericError,
        }
        setErrorMsg(
          signupCheck.issue ? errorMap[signupCheck.issue] : t.validation.authGenericError,
        )
        return
      }
    }

    setLoading(true)

    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        })

        if (error) throw error

        onSuccess(t.toasts.authLoginSuccess)
        onClose()
        return
      }

      const signupMetadata = buildSignupMetadata({
        flowRole: role,
        accountType: buyerAccountType,
        fullName,
        businessName,
        language,
      })

      const { data, error } = await supabase.auth.signUp({
        email: normalizedEmail,
        password,
        options: {
          data: signupMetadata,
        },
      })

      if (error) throw error

      if (!data.session) {
        onSuccess(t.toasts.authSignupConfirmEmail)
        setCooldownSeconds((prev) => Math.max(prev, 60))
        setSignupConfirmation({ kind: 'verify_email', email: normalizedEmail })
      } else if (role === 'farmer') {
        onSuccess(t.toasts.authSignupFarmerNextStep)
        setSignupConfirmation({ kind: 'farmer_next_step', email: normalizedEmail })
      } else {
        onSuccess(t.toasts.authSignupSuccess)
        setSignupConfirmation({ kind: 'signed_in', email: normalizedEmail })
      }
    } catch (error) {
      const resolved = resolveAuthError(error)
      setErrorMsg(resolved.message)
      if (resolved.cooldownSeconds > 0) {
        setCooldownSeconds(resolved.cooldownSeconds)
      }
    } finally {
      setLoading(false)
    }
  }

  const modalTitle =
    mode === 'forgot'
      ? t.authForgotTitle
      : mode === 'recovery'
        ? t.authRecoveryTitle
        : mode === 'login'
          ? t.authWelcomeBack
          : role === 'farmer'
            ? t.authRegisterFarm
            : t.authCreateBuyer

  const modalSubtitle =
    mode === 'forgot'
      ? t.authForgotSubtitle
      : mode === 'recovery'
        ? t.authRecoverySubtitle
        : role === 'farmer'
          ? t.authSubtitleFarmer
          : t.authSubtitleBuyer

  const submitLabel = loading
    ? t.authSubmitting
    : isCooldownBlocked
      ? t.authWaitCooldownBtn(cooldownSeconds)
      : mode === 'forgot'
        ? t.btnSendResetLink
        : mode === 'recovery'
          ? t.btnUpdatePassword
          : mode === 'login'
            ? t.btnContinueAccount
            : role === 'farmer'
              ? t.btnContinueFarmer
              : t.btnCreateFreeAccount

  return (
    <div className="modal-backdrop" onClick={loading ? undefined : onClose} role="presentation">
      <div
        className="auth-modal"
        role="dialog"
        aria-modal="true"
        aria-label={modalTitle}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="auth-modal__header">
          <div className="auth-modal__brand">
            <FasalyaLogoMark className="auth-modal__logo" />
            <span>FASALYA</span>
          </div>

          <button
            type="button"
            className="drawer-close-btn"
            onClick={onClose}
            aria-label={t.authCloseDialogAriaLabel}
            disabled={loading}
          >
            <CloseIcon className="drawer-close-btn__icon" />
          </button>
        </div>

        {(mode === 'login' || mode === 'signup') && (
          <div className="auth-modal__tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              className={`auth-tab ${mode === 'login' ? 'auth-tab--active' : ''}`}
              onClick={() => switchMode('login')}
            >
              {t.authLoginTab}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              className={`auth-tab ${mode === 'signup' ? 'auth-tab--active' : ''}`}
              onClick={() => switchMode('signup')}
            >
              {t.authSignupTab}
            </button>
          </div>
        )}

        <h2 className="auth-modal__title">{modalTitle}</h2>

        <p className="auth-modal__subtitle">{modalSubtitle}</p>

        {mode === 'signup' && !signupConfirmation && (
          <div className="role-switch" aria-label={t.labelAccountRole}>
            <button
              type="button"
              className={`role-pill ${role === 'buyer' ? 'role-pill--active' : ''}`}
              onClick={() => {
                setRole('buyer')
                setErrorMsg(null)
              }}
            >
              {t.roleCustomerBusiness}
            </button>

            <button
              type="button"
              className={`role-pill ${role === 'farmer' ? 'role-pill--active' : ''}`}
              onClick={() => {
                setRole('farmer')
                setErrorMsg(null)
              }}
            >
              {t.roleFarmerSeller}
            </button>
          </div>
        )}

        {mode === 'signup' && role === 'buyer' && !signupConfirmation && (
          <div className="auth-account-type">
            <span className="auth-account-type__label">{t.labelAccountType}</span>
            <div className="account-type-switch" role="radiogroup" aria-label={t.labelAccountType}>
              {SIGNUP_ACCOUNT_TYPES.map((option) => {
                const optionLabel =
                  option === 'customer'
                    ? t.roleLabels.customer
                    : option === 'restaurant'
                      ? t.optHoreca
                      : t.roleLabels.retailer

                const isSelected = buyerAccountType === option
                return (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    className={`account-type-pill ${
                      isSelected ? 'account-type-pill--active' : ''
                    }`}
                    onClick={() => {
                      setBuyerAccountType(option)
                      setErrorMsg(null)
                    }}
                  >
                    {optionLabel}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {signupConfirmation ? (
          <div className="auth-signup-confirmation" role="status">
            <p className="form-success-msg">
              {signupConfirmation.kind === 'verify_email'
                ? t.authSignupEmailVerifyNotice
                : signupConfirmation.kind === 'farmer_next_step'
                  ? t.authSignupFarmerContinueNotice
                  : t.authSignupSignedInNotice}
            </p>
            <p className="auth-signup-confirmation__email">
              <strong>{t.labelAuthEmail}:</strong> {signupConfirmation.email}
            </p>
            <div className="auth-signup-confirmation__actions">
              {signupConfirmation.kind === 'verify_email' ? (
                <>
                  <button
                    type="button"
                    className="btn btn-primary auth-form__submit"
                    onClick={() => switchMode('login')}
                  >
                    {t.backToLoginLink}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary auth-form__submit"
                    onClick={onClose}
                  >
                    {t.close}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary auth-form__submit"
                  onClick={onClose}
                >
                  {t.authContinueToAppBtn}
                </button>
              )}
            </div>
          </div>
        ) : (
          <form className="auth-form" onSubmit={handleSubmit} noValidate>
          {mode === 'signup' && (
            <label className="form-field">
              <span>
                {role === 'farmer' ? t.labelFarmOrFarmerName : t.labelFullName}
              </span>
              <input
                type="text"
                required
                value={fullName}
                placeholder={
                  role === 'farmer'
                    ? t.placeholderFarmOrBuyerName.farmer
                    : t.placeholderFarmOrBuyerName.buyer
                }
                onChange={(e) => setFullName(e.target.value)}
              />
            </label>
          )}

          {mode === 'signup' && isBusinessSignupAccountType(buyerAccountType, role) && (
            <label className="form-field">
              <span>{t.labelBulkBusinessName} *</span>
              <input
                type="text"
                required
                value={businessName}
                placeholder={
                  buyerAccountType === 'restaurant'
                    ? t.rfqHorecaNamePlaceholder
                    : t.rfqRetailerNamePlaceholder
                }
                onChange={(e) => {
                  setBusinessName(e.target.value)
                  if (errorMsg) setErrorMsg(null)
                }}
              />
            </label>
          )}

          {mode !== 'recovery' && (
            <label className="form-field">
              <span>{t.labelEmail}</span>
              <input
                type="email"
                required
                autoComplete="email"
                placeholder="name@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
          )}

          {(mode === 'login' || mode === 'signup') && (
            <label className="form-field">
              <span>{t.labelPassword}</span>
              <input
                type="password"
                required
                minLength={6}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                placeholder={t.placeholderPassword}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          )}

          {mode === 'login' && (
            <div className="auth-form__utility-row">
              <button
                type="button"
                className="auth-text-link"
                onClick={() => switchMode('forgot')}
                disabled={loading}
              >
                {t.forgotPasswordLink}
              </button>
            </div>
          )}

          {mode === 'recovery' && (
            <>
              <label className="form-field">
                <span>{t.labelNewPassword}</span>
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  placeholder={t.placeholderNewPassword}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>

              <label className="form-field">
                <span>{t.labelConfirmPassword}</span>
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  placeholder={t.placeholderConfirmPassword}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </label>
            </>
          )}

          {mode === 'signup' && role === 'farmer' && (
            <label className="form-field">
              <span>{t.labelDistrictState}</span>
              <input
                type="text"
                required
                placeholder={t.placeholderDistrictState}
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
              />
            </label>
          )}

          {errorMsg && (
            <p className="form-error-msg" role="alert">
              {errorMsg}
            </p>
          )}

          {infoMsg && (
            <p className="form-success-msg" role="status">
              {infoMsg}
            </p>
          )}

          <button
            type="submit"
            className="btn btn-primary auth-form__submit"
            disabled={loading || isCooldownBlocked}
          >
            {submitLabel}
          </button>

          {mode === 'forgot' && (
            <button
              type="button"
              className="auth-text-link auth-back-link"
              onClick={() => switchMode('login')}
              disabled={loading}
            >
              {t.backToLoginLink}
            </button>
          )}
          </form>
        )}

        <p className="auth-modal__footnote">{t.authSupabaseFootnote}</p>
      </div>
    </div>
  )
}