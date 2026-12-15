import { Trash2Icon } from "lucide-react"
import { useTranslation } from "react-i18next"

import { useActiveRepository } from "@/modules/repositories"
import type { GraphPinnedRow } from "@/shared/ui/hooks/use-graph-pinned-rows"
import { useContributedWorkInProgressActions } from "@/shared/ui/hooks/use-work-in-progress-menu-actions"
import type { MenuEntry } from "@/shared/ui/lib/menu-action"

import { changedFileCount } from "../../domain/working-copy-status"
import { StagingPanel } from "../components/staging-panel"
import { useStagingActions } from "./use-staging-actions"
import { useWorkingCopyStatus } from "./use-working-copy"

/** What the address names the work in progress by, while it is selected. */
export const WIP_ROW = "wip"

/**
 * The work in progress, pinned above the graph while the working copy has
 * changes; selected, the detail panel is the staging area. Its menu holds
 * the other modules' entries (Stash), then the discard of every change,
 * which asks first, as the staging area's trash button does.
 */
export function useWipRow(): readonly GraphPinnedRow[] {
  const { t, i18n } = useTranslation("workingCopy")
  const repository = useActiveRepository()
  const status = useWorkingCopyStatus(repository?.path ?? null)
  const staging = useStagingActions()
  const contributed = useContributedWorkInProgressActions()
  if (repository === null) {
    return []
  }
  const count = status.data === undefined ? 0 : changedFileCount(status.data)
  const discardAll: MenuEntry = {
    kind: "action",
    id: "working-copy:discard-all",
    label: t("wip.discardAll"),
    icon: Trash2Icon,
    disabledReason: staging.running === null ? null : t("wip.running"),
    run: staging.requestDiscardAll,
  }
  return [
    {
      id: WIP_ROW,
      repository: repository.path,
      inGraph: count > 0,
      title: t("wip.title"),
      summary: t("wip.summary", {
        count,
        formattedCount: new Intl.NumberFormat(i18n.language).format(count),
      }),
      menuLabel: t("wip.menu"),
      detailPanel: <StagingPanel />,
      menuEntries: [...contributed, discardAll],
    },
  ]
}
