import type { RouteObject } from "react-router"

import {
  RouteNotFound,
  StandaloneRouteError,
} from "@/shared/ui/components/route-error"
import { Toaster } from "@/shared/ui/components/ui/sonner"

import { AppLayout } from "./app-layout"
import { BranchMenuActionsProvider } from "./branch-menu-actions-provider"
import { CommitMenuActionsProvider } from "./commit-menu-actions-provider"
import { GraphPinnedRowsProvider } from "./graph-pinned-rows-provider"
import { GraphStashesProvider } from "./graph-stashes-provider"
import { ModuleProviders } from "./module-providers"
import { GITZOURITE_MODULES } from "./modules"
import { ReloadRepositoryProvider } from "./reload-repository-provider"
import { WorkInProgressMenuActionsProvider } from "./work-in-progress-menu-actions-provider"
import { WorkInProgressSectionsProvider } from "./work-in-progress-sections-provider"

/**
 * The shell and every module's screens. Each screen route has its own error
 * boundary, so a failing screen keeps the toolbar and panels around it; only
 * a crash of the shell itself takes the window.
 */
export function createAppRoutes(): RouteObject[] {
  return [
    {
      path: "/",
      element: (
        <ReloadRepositoryProvider>
          <ModuleProviders>
            {/* Around the pinned rows: the work in progress's row carries
                the other modules' entries in its menu. */}
            <WorkInProgressMenuActionsProvider>
              <GraphPinnedRowsProvider>
                <GraphStashesProvider>
                  <BranchMenuActionsProvider>
                    <CommitMenuActionsProvider>
                      <WorkInProgressSectionsProvider>
                        <AppLayout />
                        {/* Inside every module's provider: a toast's action
                          is rendered here, and may reach any module's
                          context through shared/. */}
                        <Toaster />
                      </WorkInProgressSectionsProvider>
                    </CommitMenuActionsProvider>
                  </BranchMenuActionsProvider>
                </GraphStashesProvider>
              </GraphPinnedRowsProvider>
            </WorkInProgressMenuActionsProvider>
          </ModuleProviders>
        </ReloadRepositoryProvider>
      ),
      errorElement: <StandaloneRouteError />,
      children: [
        ...GITZOURITE_MODULES.flatMap((module) => module.routes),
        { path: "*", element: <RouteNotFound /> },
      ],
    },
  ]
}
