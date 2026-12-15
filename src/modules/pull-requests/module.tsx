import { RouteError } from "@/shared/ui/components/route-error"
import type { GitZouriteModule, ScreenHandle } from "@/shared/ui/module"

import { GitHubAccountFooter } from "./ui/components/github-account-footer"
import { PullRequestsProvider } from "./ui/components/pull-requests-provider"
import { PullRequestsSection } from "./ui/components/pull-requests-section"
import { PULL_REQUEST_PATH } from "./ui/hooks/pull-request-search"
import { usePullRequestDetailPanel } from "./ui/hooks/use-pull-request-detail-panel"
import { usePullRequestsPalette } from "./ui/hooks/use-pull-requests-palette"
import { usePullRequestsRefresh } from "./ui/hooks/use-pull-requests"
import { PullRequestPage } from "./ui/pages/pull-request-page"

export const pullRequestsModule: GitZouriteModule = {
  routes: [
    {
      // A pull request, in place of the graph, as a working-copy file's
      // diff is; its checks, reviews and files fill the detail panel, as a
      // commit's do.
      path: PULL_REQUEST_PATH,
      element: <PullRequestPage />,
      errorElement: <RouteError />,
      handle: {
        useDetailPanel: usePullRequestDetailPanel,
      } satisfies ScreenHandle,
    },
  ],
  Provider: PullRequestsProvider,
  usePaletteSection: usePullRequestsPalette,
  useRefresh: usePullRequestsRefresh,
  SidebarSection: PullRequestsSection,
  SidebarFooter: GitHubAccountFooter,
}
