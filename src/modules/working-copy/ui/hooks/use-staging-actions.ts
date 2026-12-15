import { createContext, useContext } from "react"

import type { FileChange } from "../../domain/working-copy-status"

/** The staging operation running, so its control can say so. */
export type StagingOperation =
  | { readonly kind: "stage"; readonly path: string }
  | { readonly kind: "unstage"; readonly path: string }
  | { readonly kind: "discard"; readonly path: string }
  | { readonly kind: "stage-all" }
  | { readonly kind: "unstage-all" }
  | { readonly kind: "discard-all" }

/**
 * The staging operations the panel and the palette share. One at a time
 * for the whole window: two would race on the same index.
 */
export interface StagingActions {
  readonly stage: (change: FileChange) => void
  readonly unstage: (change: FileChange) => void
  readonly stageAll: () => void
  readonly unstageAll: () => void
  /** Asks to confirm discarding one unstaged change, which then runs. */
  readonly requestDiscard: (change: FileChange) => void
  /** Asks to confirm discarding every change, which then runs. */
  readonly requestDiscardAll: () => void
  readonly running: StagingOperation | null
}

// The provider lives in working-copy-provider.tsx, so that each file
// exports either components or hooks, which Fast Refresh needs.
export const StagingActionsContext = createContext<StagingActions | null>(null)

export function useStagingActions(): StagingActions {
  const actions = useContext(StagingActionsContext)
  if (actions === null) {
    throw new Error(
      "useStagingActions must be used inside <WorkingCopyProvider>"
    )
  }
  return actions
}
