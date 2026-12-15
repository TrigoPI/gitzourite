import i18n from "i18next"
import { initReactI18next } from "react-i18next"

import { branchesLocales } from "@/modules/branches/locales"
import { historyLocales } from "@/modules/history/locales"
import { integrationLocales } from "@/modules/integration/locales"
import { pullRequestsLocales } from "@/modules/pull-requests/locales"
import { repositoriesLocales } from "@/modules/repositories/locales"
import { stashesLocales } from "@/modules/stashes/locales"
import { tagsLocales } from "@/modules/tags/locales"
import { workingCopyLocales } from "@/modules/working-copy/locales"
import {
  DEFAULT_LANGUAGE,
  SUPPORTED_LANGUAGES,
  isLanguage,
  type Language,
} from "@/shared/ui/i18n/languages"
import { commonLocales } from "@/shared/ui/i18n/locales"
import {
  readStoredLanguage,
  writeStoredLanguage,
} from "@/shared/ui/lib/language-storage"

/**
 * One namespace per module, so a module's text is not a shared edit surface;
 * `common` holds what the shell and shared components show. Listed here, in
 * the bootstrap layer, because typing every namespace needs every module's
 * French bundle, and shared code may not import a module.
 */
const NAMESPACES = {
  common: commonLocales,
  repositories: repositoriesLocales,
  history: historyLocales,
  branches: branchesLocales,
  workingCopy: workingCopyLocales,
  integration: integrationLocales,
  pullRequests: pullRequestsLocales,
  tags: tagsLocales,
  stashes: stashesLocales,
}

type Namespace = keyof typeof NAMESPACES

declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: "common"
    // Typed from the French bundles: `t()` accepts only a key French has.
    resources: { [Name in Namespace]: (typeof NAMESPACES)[Name]["fr"] }
  }
}

function bundlesIn(language: Language): Record<string, object> {
  return Object.fromEntries(
    Object.entries(NAMESPACES).map(([name, locales]) => [
      name,
      locales[language],
    ])
  )
}

// Registered before `init`, which emits it, so the first render is already
// labelled: a French page left at lang="en" is read aloud with English
// pronunciation.
i18n.on("languageChanged", (language) => {
  document.documentElement.lang = language
})

void i18n.use(initReactI18next).init({
  resources: Object.fromEntries(
    SUPPORTED_LANGUAGES.map((language) => [language, bundlesIn(language)])
  ),
  lng: readStoredLanguage(),
  fallbackLng: DEFAULT_LANGUAGE,
  supportedLngs: [...SUPPORTED_LANGUAGES],
  ns: Object.keys(NAMESPACES),
  defaultNS: "common",
  // The bundles are in memory, so the first render already has its text
  // instead of waiting a tick for an asynchronous init.
  initAsync: false,
  interpolation: {
    // React already escapes what it renders.
    escapeValue: false,
  },
})

// Registered after `init`, which emits it too: only a language the user
// chooses is stored, so the default stays free to change for everyone else.
// Every control that switches the language goes through here.
i18n.on("languageChanged", (language) => {
  if (isLanguage(language)) {
    writeStoredLanguage(language)
  }
})
