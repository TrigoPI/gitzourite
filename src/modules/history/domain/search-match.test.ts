import { describe, expect, it } from "vitest"

import { parseCommitSha, type CommitSha } from "./commit"
import { matchParts, shortShaParts } from "./search-match"

describe("matchParts", () => {
  it("splits a text around every match, in the case it is written in", () => {
    expect(matchParts("Fix the fix of a prefix", "fix")).toEqual([
      { text: "Fix", matched: true },
      { text: " the ", matched: false },
      { text: "fix", matched: true },
      { text: " of a pre", matched: false },
      { text: "fix", matched: true },
    ])
  })

  it("ignores the spaces around what is searched, as the search does", () => {
    expect(matchParts("by Zoe", "  ZOE ")).toEqual([
      { text: "by ", matched: false },
      { text: "Zoe", matched: true },
    ])
  })

  it("keeps a text whole when nothing is searched or nothing matches", () => {
    const whole = [{ text: "Add tabs", matched: false }]

    expect(matchParts("Add tabs", "")).toEqual(whole)
    expect(matchParts("Add tabs", "   ")).toEqual(whole)
    expect(matchParts("Add tabs", "menu")).toEqual(whole)
  })

  it("takes the text literally, never as a pattern", () => {
    expect(matchParts("a.b axb", "a.b")).toEqual([
      { text: "a.b", matched: true },
      { text: " axb", matched: false },
    ])
    for (const text of ["(", "[a", "\\", "a{2", "c++", "$1", "^", "a-b", "/"]) {
      expect(matchParts(`x${text}y`, text)).toEqual([
        { text: "x", matched: false },
        { text, matched: true },
        { text: "y", matched: false },
      ])
    }
  })

  it("marks the right letters after one whose lower case is longer", () => {
    expect(matchParts("İstanbul fix", "fix")).toEqual([
      { text: "İstanbul ", matched: false },
      { text: "fix", matched: true },
    ])
  })
})

describe("shortShaParts", () => {
  const sha = shaOf("a74e6c3".padEnd(40, "0"))
  const whole = [{ text: "a74e6c3", matched: false }]

  it("marks the start of the id the text gives, in any case", () => {
    expect(shortShaParts(sha, " A74E ")).toEqual([
      { text: "a74e", matched: true },
      { text: "6c3", matched: false },
    ])
  })

  it("marks the whole short id when the text gives as much or more", () => {
    const marked = [{ text: "a74e6c3", matched: true }]

    expect(shortShaParts(sha, "a74e6c3")).toEqual(marked)
    expect(shortShaParts(sha, sha)).toEqual(marked)
  })

  it("marks nothing for a text too short to name a commit, or another id", () => {
    expect(shortShaParts(sha, "")).toEqual(whole)
    expect(shortShaParts(sha, "a74")).toEqual(whole)
    expect(shortShaParts(sha, "74e6")).toEqual(whole)
  })
})

function shaOf(text: string): CommitSha {
  const sha = parseCommitSha(text)
  if (sha === null) throw new Error("fixture")
  return sha
}
