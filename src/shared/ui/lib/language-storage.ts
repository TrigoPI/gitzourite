import {
  DEFAULT_LANGUAGE,
  isLanguage,
  type Language,
} from "@/shared/ui/i18n/languages"

export const LANGUAGE_STORAGE_KEY = "gitzourite.language"

// A per-user display preference, stored as the theme is and for the same
// reasons (theme-storage.ts): blocked or full storage must not blank the app.
export function readStoredLanguage(): Language {
  try {
    const stored = localStorage.getItem(LANGUAGE_STORAGE_KEY)
    return isLanguage(stored) ? stored : DEFAULT_LANGUAGE
  } catch {
    return DEFAULT_LANGUAGE
  }
}

export function writeStoredLanguage(language: Language): void {
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, language)
  } catch {
    // The choice still holds in i18next for this session; it just does not
    // survive a restart, which is all a blocked storage allows.
  }
}
