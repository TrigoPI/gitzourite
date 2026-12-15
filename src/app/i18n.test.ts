import i18n from "i18next"
import { describe, expect, it, vi } from "vitest"

import { SUPPORTED_LANGUAGES } from "@/shared/ui/i18n/languages"
import { LANGUAGE_STORAGE_KEY } from "@/shared/ui/lib/language-storage"

import "./i18n"

/** Every leaf key of a bundle, as dotted paths. */
function keyPaths(node: unknown, prefix = ""): string[] {
  if (typeof node === "object" && node !== null) {
    return Object.entries(node).flatMap(([key, child]) =>
      keyPaths(child, prefix === "" ? key : `${prefix}.${key}`)
    )
  }
  return [prefix]
}

/** Every leaf text of a bundle; a leaf that is not a string counts as "". */
function leafTexts(node: unknown): string[] {
  if (typeof node === "object" && node !== null) {
    return Object.values(node).flatMap(leafTexts)
  }
  return [typeof node === "string" ? node : ""]
}

function namespaces(): string[] {
  return [i18n.options.ns ?? []].flat()
}

/**
 * Sets i18next up again, as a new run of the app does with what the last one
 * stored. i18next is one instance for the whole test file, so the listeners of
 * the run before are dropped, as the end of its process drops them.
 */
async function restart(): Promise<void> {
  i18n.off("languageChanged")
  vi.resetModules()
  await import("./i18n")
}

describe("i18n", () => {
  it("opens in French and labels the page so", () => {
    expect(i18n.language).toBe("fr")
    expect(document.documentElement.lang).toBe("fr")
  })

  it("relabels the page with the language it switches to", async () => {
    await i18n.changeLanguage("en")

    expect(document.documentElement.lang).toBe("en")
  })

  it("opens in the language chosen before a restart", async () => {
    await i18n.changeLanguage("en")

    await restart()

    expect(i18n.language).toBe("en")
    expect(document.documentElement.lang).toBe("en")
  })

  it("opens in French again once French is chosen back", async () => {
    await i18n.changeLanguage("en")
    await i18n.changeLanguage("fr")

    await restart()

    expect(i18n.language).toBe("fr")
  })

  it("stores nothing until a language is chosen", async () => {
    await restart()

    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBeNull()
  })

  // The type check catches a missing key at build time; this catches it in
  // the bundles as they load, both ways, and names the key.
  it.each(SUPPORTED_LANGUAGES)(
    "gives %s exactly the keys French has, in every namespace",
    (language) => {
      for (const namespace of namespaces()) {
        const french = keyPaths(i18n.getResourceBundle("fr", namespace))
        const other = keyPaths(i18n.getResourceBundle(language, namespace))

        expect(other.sort()).toEqual(french.sort())
      }
    }
  )

  it("leaves no text empty", () => {
    for (const language of SUPPORTED_LANGUAGES) {
      for (const namespace of namespaces()) {
        expect(
          leafTexts(i18n.getResourceBundle(language, namespace))
        ).not.toContain("")
      }
    }
  })
})
