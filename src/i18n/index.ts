import type { LanguageCode, Product } from '../types/marketplace'
import { EN_TRANSLATIONS } from './en'
import { HI_TRANSLATIONS } from './hi'
import { KN_TRANSLATIONS } from './kn'
import { TE_TRANSLATIONS } from './te'
import type { LanguageOption, LocalizedProductContent, TranslationDictionary } from './types'

export const LANGUAGE_STORAGE_KEY = 'fasalya_selected_language'

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  { code: 'en', nativeLabel: 'English', shortCode: 'EN' },
  { code: 'kn', nativeLabel: 'ಕನ್ನಡ', shortCode: 'ಕ' },
  { code: 'te', nativeLabel: 'తెలుగు', shortCode: 'తె' },
  { code: 'hi', nativeLabel: 'हिन्दी', shortCode: 'हि' },
]

export const TRANSLATIONS: Record<LanguageCode, TranslationDictionary> = {
  en: EN_TRANSLATIONS,
  kn: KN_TRANSLATIONS,
  te: TE_TRANSLATIONS,
  hi: HI_TRANSLATIONS,
}

export function getInitialLanguage(): LanguageCode {
  if (typeof window === 'undefined') return 'en'
  try {
    const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY)
    if (saved === 'en' || saved === 'kn' || saved === 'te' || saved === 'hi') {
      return saved
    }
  } catch {
    // Ignore storage access errors in restricted browsing contexts
  }
  return 'en'
}

export function localizeDefaultToken(
  value: string,
  language: LanguageCode,
): string {
  const trimmed = value.trim()
  if (!trimmed) return value
  return TRANSLATIONS[language].commonDefaults[trimmed] ?? value
}

export function formatLocalizedEtaLabel(
  etaLabel: string,
  language: LanguageCode,
): string {
  if (!etaLabel) return ''
  const t = TRANSLATIONS[language]
  return etaLabel.replace(/\bETA\b/g, t.etaPrefix).replace(/\bmins\b/g, t.mins)
}

export function getLocalizedProduct(
  product: Product,
  language: LanguageCode,
): LocalizedProductContent {
  const translated = TRANSLATIONS[language].products[product.id]
  if (translated) return translated
  return {
    name: product.name,
    description: product.description,
    grade: localizeDefaultToken(product.grade, language),
    harvestWindow: localizeDefaultToken(product.harvestWindow, language),
    location: product.location,
  }
}

export type { LanguageOption, LocalizedProductContent, TranslationDictionary }
