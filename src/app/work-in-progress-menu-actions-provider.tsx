import type { ReactNode } from "react"

import { WorkInProgressMenuActionsContext } from "@/shared/ui/hooks/use-work-in-progress-menu-actions"

import { GITZOURITE_MODULES } from "./modules"

/**
 * Every module's entries for the work in progress's menu, in the
 * registry's order. The registry is a fixed list, so each module's hook
 * runs on every render in the same order, as the rules of hooks require.
 */
export function WorkInProgressMenuActionsProvider({
  children,
}: {
  readonly children: ReactNode
}) {
  const entries = GITZOURITE_MODULES.flatMap((module) =>
    module.useWorkInProgressMenuActions === undefined
      ? []
      : module.useWorkInProgressMenuActions()
  )
  return (
    <WorkInProgressMenuActionsContext value={entries}>
      {children}
    </WorkInProgressMenuActionsContext>
  )
}
