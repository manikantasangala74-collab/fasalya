import { supabase } from '../lib/supabase.ts'
import { createEmailConsentService } from './emailConsentCore.ts'
import {
  DEFAULT_EMAIL_NOTIFICATIONS_ENABLED,
  EmailConsentError,
  isEmailConsentError,
  type EmailConsentErrorCode,
  type EmailConsentState,
} from './emailConsentUtils.ts'

export type {
  EmailConsentErrorCode,
  EmailConsentState,
}

export {
  DEFAULT_EMAIL_NOTIFICATIONS_ENABLED,
  EmailConsentError,
  isEmailConsentError,
}

const consentService = createEmailConsentService(supabase)

export const emailConsentService = {
  fetchOwnEmailConsent: consentService.fetchOwnEmailConsent,
  updateOwnEmailConsent: consentService.updateOwnEmailConsent,
}
