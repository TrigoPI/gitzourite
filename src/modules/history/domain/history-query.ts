import type { CommitSummary } from "./commit"
import type { RefVisibility } from "./refs"

/** Which commits the history shows. */
export interface HistoryQuery extends RefVisibility {
  /** Blank shows every commit; otherwise a flat list of the matches. */
  readonly text: string
}

export const DEFAULT_HISTORY_QUERY: HistoryQuery = {
  remotes: true,
  tags: true,
  text: "",
}

/** Whether the query is a search, whose results have no graph. */
export function isSearch(query: HistoryQuery): boolean {
  return query.text.trim() !== ""
}

/** One page of the history, newest first. */
export interface HistoryPage {
  readonly commits: readonly CommitSummary[]
  /** Whether a page follows this one. */
  readonly hasMore: boolean
  /** How many commits a search matches on all its pages; null without one. */
  readonly matchCount: number | null
}
