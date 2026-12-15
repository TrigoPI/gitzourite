import { createContext, useContext, type ReactElement } from "react"

import type { MenuEntry } from "../lib/menu-action"

/**
 * A row a module pins above the commits of the graph, as the working
 * copy's work in progress: the graph lists it, selects it like a commit,
 * and shows its detail panel while it is selected. The graph does not
 * know what it stands for, so it works without the module behind it.
 */
export interface GraphPinnedRow {
  /** Unique among pinned rows; the address names it while selected. */
  readonly id: string
  /** The repository it belongs to; another repository's graph omits it. */
  readonly repository: string
  /**
   * Whether the graph lists it now. One it does not list may still be
   * selected (from the palette), and its panel then says why it is empty.
   */
  readonly inGraph: boolean
  /** What it is, as the graph labels it: "// WIP". */
  readonly title: string
  /** What it holds, in a few words: "3 files changed". */
  readonly summary: string
  /** What the detail panel shows while it is selected. */
  readonly detailPanel: ReactElement
  /** How its context menu is named. */
  readonly menuLabel: string
  /** Its context menu in the graph; none opens while it is empty. */
  readonly menuEntries: readonly MenuEntry[]
}

const NO_ROWS: readonly GraphPinnedRow[] = []

/**
 * Every module's pinned rows. The app provides them from the modules'
 * `useGraphPinnedRows`: shared/ cannot list the modules, and the history
 * may not import the modules that pin rows.
 */
export const GraphPinnedRowsContext =
  createContext<readonly GraphPinnedRow[]>(NO_ROWS)

/** The rows pinned above the graph's commits; none outside the app. */
export function usePinnedRows(): readonly GraphPinnedRow[] {
  return useContext(GraphPinnedRowsContext)
}
