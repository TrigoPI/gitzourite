import type { LucideIcon } from "lucide-react"
import type { ComponentType, ReactElement, ReactNode } from "react"
import type { RouteObject } from "react-router"

import type { BranchMenuActions } from "./hooks/use-branch-menu-actions"
import type { CommitMenuActions } from "./hooks/use-commit-menu-actions"
import type { GraphPinnedRow } from "./hooks/use-graph-pinned-rows"
import type { GraphStashes } from "./hooks/use-graph-stashes"
import type { MenuEntry } from "./lib/menu-action"

/**
 * A letter that, with Cmd (or Ctrl), runs a palette entry from anywhere in
 * the window.
 */
export type ShortcutLetter = "o" | "w"

/** An entry of the command palette, calling the same handler as its button. */
export interface PaletteCommand {
  /** Unique across the palette, stable across renders. */
  readonly id: string
  readonly label: string
  readonly icon: LucideIcon
  readonly shortcut?: ShortcutLetter
  readonly run: () => void
}

/** A module's block of palette entries, under its own heading. */
export interface PaletteSection {
  readonly heading: string
  readonly commands: readonly PaletteCommand[]
}

/** What the shell's detail panel shows while something is selected. */
export interface DetailPanel {
  readonly content: ReactElement
  /**
   * Clears the selection the panel shows, so it goes, and hands the graph
   * the keyboard: the panel's close button and Escape inside it.
   */
  readonly close: () => void
}

/**
 * What a screen route may declare in its `handle`: what fills the shell's
 * detail panel while the screen shows. A hook, so the panel follows the
 * screen's selection: null while nothing is selected, and the shell then
 * leaves the panel out for the screen to take the room. A screen that
 * declares none has no detail panel.
 */
export interface ScreenHandle {
  readonly useDetailPanel: () => DetailPanel | null
}

function isScreenHandle(handle: unknown): handle is ScreenHandle {
  return (
    typeof handle === "object" &&
    handle !== null &&
    "useDetailPanel" in handle &&
    typeof handle.useDetailPanel === "function"
  )
}

/** A matched route, as the router lists it from the root down. */
interface RouteMatch {
  readonly id: string
  readonly handle: unknown
}

/** The screen route that declares the detail panel, and its route's id. */
interface MatchedScreen {
  readonly id: string
  readonly handle: ScreenHandle
}

/** The deepest matched route that declares a detail panel, if any. */
export function matchedScreen(
  matches: readonly RouteMatch[]
): MatchedScreen | null {
  for (const { id, handle } of matches.toReversed()) {
    if (isScreenHandle(handle)) {
      return { id, handle }
    }
  }
  return null
}

/**
 * What a module registers. The registry in app/modules.ts is one list that
 * the router and the palette read, so adding a module edits nothing shared.
 */
export interface GitZouriteModule {
  /** Screens of the centre panel, inside the shell. */
  readonly routes: readonly RouteObject[]
  /**
   * Wraps the whole shell: what the module's toolbar controls, screens and
   * palette entries share, such as a dialog any of them opens.
   */
  readonly Provider?: ComponentType<{ readonly children: ReactNode }>
  /**
   * The module's palette entries. A hook, so an entry can follow the
   * module's state and call the same handler as its button.
   */
  readonly usePaletteSection?: () => PaletteSection
  /**
   * What the toolbar's Refresh reads again of the module's data, for the
   * repository shown. A hook, so it can reach the module's state; the
   * shell runs every module's in turn and waits for all.
   */
  readonly useRefresh?: () => () => Promise<void>
  /**
   * The module's part of the sidebar while a repository is open, below the
   * part of the module registered before it.
   */
  readonly SidebarSection?: ComponentType
  /**
   * What the module pins at the foot of the sidebar while a repository is
   * open, below the scrolling sections, in the registry's order. It renders
   * nothing when it has nothing to say.
   */
  readonly SidebarFooter?: ComponentType
  /**
   * The rows the module pins above the graph's commits, for the
   * repository shown. A hook, so the rows follow the module's state.
   */
  readonly useGraphPinnedRows?: () => readonly GraphPinnedRow[]
  /**
   * The stashes the module knows, which the graph lists as rows of their
   * own: their detail panel and their menu. A hook, so they follow the
   * module's state.
   */
  readonly useGraphStashes?: () => GraphStashes
  /**
   * What the module adds to a branch's context menu, after the branches
   * module's own entries. A hook, so the entries follow the module's state;
   * the menu works the same with no module adding any.
   */
  readonly useBranchMenuActions?: () => BranchMenuActions
  /**
   * What the module adds to the context menu of the commits selected in
   * the graph. A hook, so the entries follow the module's state; with no
   * module adding any, the graph opens no menu.
   */
  readonly useCommitMenuActions?: () => CommitMenuActions
  /**
   * What the module adds to the work in progress's menu in the graph, for
   * the repository shown, before the working copy's own entries. A hook,
   * so the entries follow the module's state.
   */
  readonly useWorkInProgressMenuActions?: () => readonly MenuEntry[]
  /**
   * What the module shows in the work in progress's panel, above the
   * working copy's own lists, for the repository shown. It renders nothing
   * when it has nothing to say; the panel works the same with none.
   */
  readonly WorkInProgressSection?: ComponentType
  /**
   * A bar the shell shows above the centre screen while a repository is
   * open, for what needs the user whatever the screen: an operation
   * stopped on conflicts. It renders nothing when all is well.
   */
  readonly Banner?: ComponentType
}
