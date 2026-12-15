import { describe, expect, it, vi } from "vitest"

import {
  LANGUAGE_STORAGE_KEY,
  readStoredLanguage,
  writeStoredLanguage,
} from "./language-storage"

describe("the stored language", () => {
  it("is French when nothing is stored", () => {
    expect(readStoredLanguage()).toBe("fr")
  })

  it("is the last one written", () => {
    writeStoredLanguage("en")

    expect(readStoredLanguage()).toBe("en")
  })

  it("is French when the stored value is not a language the app speaks", () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, "de")

    expect(readStoredLanguage()).toBe("fr")
  })

  it("is French, and writing it fails quietly, when storage is blocked", () => {
    const blocked = () => {
      throw new DOMException("The operation is insecure.", "SecurityError")
    }
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked)
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked)

    expect(() => {
      writeStoredLanguage("en")
    }).not.toThrow()
    expect(readStoredLanguage()).toBe("fr")
  })
})
