import { createContext, useContext } from "react"

import type { MenuEntry } from "../lib/menu-action"

const NO_ENTRIES: readonly MenuEntry[] = []

/**
 * Every module's entries for the work in progress's menu in the graph, for
 * the repository shown. The app provides them from the modules'
 * `useWorkInProgressMenuActions`: shared/ cannot list the modules, and the
 * working copy may not import the modules that add entries.
 */
export const WorkInProgressMenuActionsContext =
  createContext<readonly MenuEntry[]>(NO_ENTRIES)

/** The other modules' entries for the work in progress's menu; none outside the app. */
export function useContributedWorkInProgressActions(): readonly MenuEntry[] {
  return useContext(WorkInProgressMenuActionsContext)
}
