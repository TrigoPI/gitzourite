import { createContext, useContext } from "react"

import type { MergeMethod } from "../../domain/merge"
import type { PullRequestDetail } from "../../domain/pull-request"
import type { PullRequestTarget } from "./use-pull-requests"

/** A merge dialog to open: on which pull request, as the user saw it. */
export interface MergeStart {
  readonly target: PullRequestTarget
  /**
   * The pull request as shown when the dialog opened: its head is the one
   * merged, so a push made since is refused rather than merged unseen.
   */
  readonly pullRequest: PullRequestDetail
  /**
   * The method it opens on, as picked from the merge button's menu; null:
   * the repository's preferred one.
   */
  readonly method: MergeMethod | null
}

/**
 * What the detail panel's Merge button and the palette share: one merge
 * dialog for the window, so a merge running is running everywhere.
 */
export interface MergeActions {
  /**
   * Opens the dialog; the keyboard goes back to `opener` once it closes
   * (null: where it was), since a click does not focus a button in every
   * webview.
   */
  readonly startMerge: (start: MergeStart, opener: HTMLElement | null) => void
  readonly merging: boolean
}

// The provider is in components/pull-requests-provider.tsx, so that each
// file exports either components or hooks, which Fast Refresh needs.
export const MergeActionsContext = createContext<MergeActions | null>(null)

export function useMergeActions(): MergeActions {
  const actions = useContext(MergeActionsContext)
  if (actions === null) {
    throw new Error(
      "useMergeActions must be used inside <PullRequestsProvider>"
    )
  }
  return actions
}
