import { RouteError } from "@/shared/ui/components/route-error"
import type { GitZouriteModule, ScreenHandle } from "@/shared/ui/module"

import { StashesProvider } from "./ui/components/stashes-provider"
import { StashesSection } from "./ui/components/stashes-section"
import { STASH_PATH } from "./ui/hooks/stash-search"
import { useStashDiffDetailPanel } from "./ui/hooks/use-stash-diff-detail-panel"
import { useStashesInGraph } from "./ui/hooks/use-graph-stashes"
import { useStashesPalette } from "./ui/hooks/use-stashes-palette"
import { useStashesRefresh } from "./ui/hooks/use-stashes"
import { useStashesWipMenuActions } from "./ui/hooks/use-stashes-wip-menu-actions"
import { StashDiffPage } from "./ui/pages/stash-diff-page"

export const stashesModule: GitZouriteModule = {
  routes: [
    {
      // A stash's file's diff, in place of the graph; the stash stays in
      // the detail panel.
      path: STASH_PATH,
      element: <StashDiffPage />,
      errorElement: <RouteError />,
      handle: {
        useDetailPanel: useStashDiffDetailPanel,
      } satisfies ScreenHandle,
    },
  ],
  Provider: StashesProvider,
  usePaletteSection: useStashesPalette,
  useRefresh: useStashesRefresh,
  SidebarSection: StashesSection,
  useGraphStashes: useStashesInGraph,
  useWorkInProgressMenuActions: useStashesWipMenuActions,
}
