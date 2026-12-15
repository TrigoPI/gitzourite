export const SUPPORTED_LANGUAGES = ["fr", "en"] as const

export type Language = (typeof SUPPORTED_LANGUAGES)[number]

/**
 * The app opens in French whatever the system's language, until the user
 * chooses another.
 */
export const DEFAULT_LANGUAGE: Language = "fr"

export function isLanguage(value: unknown): value is Language {
  return SUPPORTED_LANGUAGES.some((language) => language === value)
}
