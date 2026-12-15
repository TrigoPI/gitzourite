import { shortSha, type CommitSha } from "./commit"

/** A piece of a text, and whether it is what the search looks for. */
export interface TextPart {
  readonly text: string
  readonly matched: boolean
}

// A shorter text names no commit (src-tauri/src/git/commit.rs).
const SHA_PREFIX_MIN_LENGTH = 4

const PATTERN_CHARACTERS = /[\\^$.*+?()[\]{}|/]/g

/**
 * `text` in pieces, those equal to `searched` marked: taken literally, in any
 * case and without the spaces around it, as the history's search takes it.
 */
export function matchParts(
  text: string,
  searched: string
): readonly TextPart[] {
  const wanted = searched.trim()
  if (wanted === "") {
    return [{ text, matched: false }]
  }
  // A pattern rather than two lowercased texts: lowercasing can change a
  // text's length, which would move every mark after it.
  const pattern = new RegExp(
    `(${wanted.replace(PATTERN_CHARACTERS, "\\$&")})`,
    "iu"
  )
  // Split on a captured group, every second piece is a match.
  return partsOf(
    text
      .split(pattern)
      .map((piece, index) => ({ text: piece, matched: index % 2 === 1 }))
  )
}

/** The short id of `sha` in pieces, the start of it `searched` gives marked. */
export function shortShaParts(
  sha: CommitSha,
  searched: string
): readonly TextPart[] {
  const wanted = searched.trim().toLowerCase()
  const short = shortSha(sha)
  const given =
    wanted.length >= SHA_PREFIX_MIN_LENGTH && sha.startsWith(wanted)
      ? wanted.length
      : 0
  return partsOf([
    { text: short.slice(0, given), matched: true },
    { text: short.slice(given), matched: false },
  ])
}

function partsOf(parts: readonly TextPart[]): readonly TextPart[] {
  return parts.filter(({ text }) => text !== "")
}
